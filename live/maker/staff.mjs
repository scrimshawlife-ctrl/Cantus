// @ts-check
// Printed five-line staves. Pixel measurements are relative to each local
// interline, not the nominal scanner DPI or the PDF media box.
const cap = (x, a, b) => Math.min(b, Math.max(a, x));
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];

/**
 * Sauvola adaptive local thresholding using O(1) integral images (sum + sum-of-squares).
 * T(x,y) = mu(x,y) * [1 + k * (sigma(x,y) / R - 1)], k = 0.2, R = 128.
 * @param {Uint8Array} gray
 * @param {number} w
 * @param {number} h
 * @returns {Uint8Array}
 */
export function threshold(gray, w, h) {
    const radius = cap(Math.round(w / 32), 18, 70);
    const k = 0.2;
    const R = 128;
    const stride = w + 1;
    const sum = new Float64Array(stride * (h + 1));
    const sumSq = new Float64Array(stride * (h + 1));
    for (let y = 0; y < h; y++) {
        let rowSum = 0;
        let rowSq = 0;
        const gOff = y * w;
        const prevOff = y * stride;
        const curOff = (y + 1) * stride;
        for (let x = 0; x < w; x++) {
            const v = gray[gOff + x];
            rowSum += v;
            rowSq += v * v;
            sum[curOff + x + 1] = sum[prevOff + x + 1] + rowSum;
            sumSq[curOff + x + 1] = sumSq[prevOff + x + 1] + rowSq;
        }
    }
    const ink = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
        const y0 = Math.max(0, y - radius);
        const y1 = Math.min(h, y + radius + 1);
        const rows = y1 - y0;
        const y0s = y0 * stride;
        const y1s = y1 * stride;
        const gRow = y * w;
        for (let x = 0; x < w; x++) {
            const x0 = Math.max(0, x - radius);
            const x1 = Math.min(w, x + radius + 1);
            const n = rows * (x1 - x0);
            const s = sum[y1s + x1] - sum[y0s + x1] - sum[y1s + x0] + sum[y0s + x0];
            const s2 = sumSq[y1s + x1] - sumSq[y0s + x1] - sumSq[y1s + x0] + sumSq[y0s + x0];
            const mean = s / n;
            const variance = Math.max(0, s2 / n - mean * mean);
            const sigma = Math.sqrt(variance);
            const t = mean * (1 + k * (sigma / R - 1));
            const i = gRow + x;
            ink[i] = gray[i] < t ? 1 : 0;
        }
    }
    return ink;
}

function skew(bin, w, h) {
    const x = [],
        y = [];
    // Sample the upper edges of dark runs. A correctly aligned staff
    // concentrates these edges into just five rows.
    for (let i = 1; i < h - 1; i++)
        for (let j = Math.floor(w * 0.045) + (i % 3); j < w * 0.955; j += 3) {
            const k = i * w + j;
            if (bin[k] && !bin[k - w] && (bin[k + 1] || bin[k - 1])) {
                x.push(j - w / 2);
                y.push(i);
            }
        }
    if (x.length < 60) return 0;
    const stride = Math.max(1, Math.ceil(x.length / 32000));
    const pad = Math.ceil(0.1 * w) + 5,
        counts = new Int32Array(h + 2 * pad);
    let strongest = -1,
        gradient = 0;
    const sample = (lo, hi, delta) => {
        for (let v = lo; v <= hi; v += delta) {
            counts.fill(0);
            for (let i = 0; i < x.length; i += stride) counts[Math.round(y[i] - x[i] * v) + pad]++;
            let score = 0;
            for (let i = 1; i < counts.length; i++) score += counts[i] * (counts[i] + counts[i - 1]);
            if (score > strongest) {
                strongest = score;
                gradient = v;
            }
        }
    };
    sample(-0.15, 0.15, 1.8 / w);
    sample(gradient - 2 / w, gradient + 2 / w, 0.2 / w);
    return gradient;
}

function peakLines(a, w) {
    const peaks = [];
    for (let y = 1; y < a.length - 1; y++) {
        if (a[y] < 0.078 * w || a[y] < a[y - 1] || a[y] <= a[y + 1]) continue;
        let max = a[y],
            lo = y,
            hi = y;
        while (lo > 0 && a[lo - 1] > max * 0.66 && y - lo < 6) lo--;
        while (hi < a.length - 1 && a[hi + 1] > max * 0.66 && hi - y < 6) hi++;
        let weight = 0,
            moment = 0;
        for (let j = lo; j <= hi; j++) {
            weight += a[j];
            moment += j * a[j];
        }
        const p = { y: moment / weight, p: max / w },
            q = peaks.at(-1);
        if (q && p.y - q.y < 3) {
            if (q.p < p.p) peaks[peaks.length - 1] = p;
        } else peaks.push(p);
    }
    return peaks;
}

function quintets(peaks, w, a) {
    const result = [];
    for (let j = 0; j < peaks.length; j++)
        for (let k = j + 4; k < Math.min(j + 22, peaks.length); k++) {
            const first = peaks[j].y,
                d = (peaks[k].y - first) / 4;
            if (d < 4.5 || d > w / 12) continue;
            const group = [peaks[j]];
            for (let m = 1; m < 4; m++) {
                const expected = first + m * d,
                    tolerance = Math.max(1.6, d * 0.145);
                let best = 0,
                    candidate = null;
                for (let p = j + 1; p < k; p++) {
                    const dist = Math.abs(peaks[p].y - expected);
                    if (dist > tolerance) continue;
                    const merit = peaks[p].p * (1 - (0.38 * dist) / tolerance);
                    if (merit > best) {
                        best = merit;
                        candidate = peaks[p];
                    }
                }
                if (!candidate) break;
                group.push(candidate);
            }
            if (group.length !== 4) continue;
            group.push(peaks[k]);
            const gap = group.reduce((acc, p, i) => acc + (i - 2) * p.y, 0) / 10;
            const mid = group.reduce((acc, p) => acc + p.y / 5, 0);
            let quality = 0,
                deviation = 0;
            for (let i = 0; i < 5; i++) {
                quality += group[i].p / 5;
                deviation = Math.max(deviation, Math.abs(group[i].y - mid - (i - 2) * gap));
            }
            // Penalize interleaved line trains and false quintets spanning
            // several systems. The spaces should contain much less ink.
            let penalty = 0;
            for (let m = -2; m < 2; m++) {
                const lo = mid + (m + 0.28) * gap,
                    hi = mid + (m + 0.72) * gap;
                let peak = 0;
                for (let t = Math.ceil(lo); t <= hi; t++) peak = Math.max(peak, a[t] / w);
                penalty += peak * 0.2;
            }
            quality -= penalty;
            if (
                quality > (gap < 8 ? 0.087 : 0.123) &&
                deviation < Math.max(1.45, 0.14 * gap) &&
                gap >= 4.5
            )
                result.push({
                    mid,
                    gap,
                    quality: quality * (1 - deviation / gap) * Math.min(1, w / (gap * 45)),
                });
        }
    return result.sort((a, b) => b.quality - a.quality);
}

function refine(s, ink, w, h) {
    const { gap, mid } = s;
    const step = Math.max(4, Math.round(gap * 3)),
        samples = [];
    function measure(start, estimate) {
        const expected = estimate || mid;
        const stop = Math.min(w, start + step);
        const rows = [];
        for (let j = -2; j <= 2; j++) {
            const y = expected + j * gap;
            const r = Math.max(2, Math.round(0.32 * gap));
            let best = 0,
                index = 0;
            const profile = [];
            for (let k = -r; k <= r; k++) {
                const row = Math.round(y) + k;
                let count = 0;
                if (row >= 0 && row < h) for (let x = start; x < stop; x++) count += ink[row * w + x];
                profile.push(count);
                if (count > best) {
                    best = count;
                    index = k + r;
                }
            }
            let mass = 0,
                moment = 0;
            for (let k = 0; k < profile.length; k++)
                if (Math.abs(k - index) <= Math.max(1, gap * 0.13) && profile[k] > 0.55 * best) {
                    mass += profile[k];
                    moment += profile[k] * (Math.round(y) + k - r);
                }
            if (best >= step * 0.37 && mass > 0) rows.push({ j, offset: moment / mass - y });
        }
        if (rows.length >= 3) {
            const offset = median(rows.map((p) => p.offset));
            const deltas = rows.flatMap((p, j) =>
                rows.slice(j + 1).map((q) => (q.offset - p.offset) / (q.j - p.j)),
            );
            const local = cap(median(deltas), -0.05 * gap, 0.05 * gap);
            return { x: (start + stop) / 2, y: expected + offset, d: gap + local };
        }
    }
    // Follow gentle curvature from the centre towards both margins.
    // Reacquire the global line estimate after a break in the staff.
    const origin = Math.floor(w / step / 2) * step;
    for (const dir of [-1, 1]) {
        let estimate = mid,
            miss = 0;
        for (let x = origin + (dir > 0 ? step : 0); x >= 0 && x < w; x += dir * step) {
            const q = measure(x, estimate);
            if (q && Math.abs(q.y - mid) < gap * 1.4) {
                samples.push(q);
                estimate = q.y;
                miss = 0;
            } else if (++miss >= 2) estimate = mid;
        }
    }
    samples.sort((a, b) => a.x - b.x);
    // Isolated dark margin fragments cannot define staff endpoints.
    let anchors = [],
        cluster = [];
    for (const sample of samples) {
        if (cluster.length && sample.x - cluster.at(-1).x > step * 3.5) cluster = [];
        cluster.push(sample);
        if (cluster.length > anchors.length) anchors = cluster;
    }
    if (anchors.length < 3) return null;
    const x0 = cap(Math.round(anchors[0].x - step / 2 - 1.75 * gap), 0, w - 1);
    const x1 = cap(Math.round(anchors.at(-1).x + step / 2 + 1.5 * gap), 0, w - 1);
    if (x1 - x0 < gap * 9 || x1 - x0 < w * 0.16 || anchors.length * step < 0.45 * (x1 - x0))
        return null;
    return { ...s, x0, x1, anchors };
}

export function staffAt(staff, x) {
    const a = staff.anchors;
    let lo = 0,
        hi = a.length - 1;
    while (hi - lo > 1) {
        const mid = (hi + lo) >> 1;
        if (a[mid].x < x) lo = mid;
        else hi = mid;
    }
    const p = a[lo],
        q = a[hi],
        k = cap((x - p.x) / (q.x - p.x), 0, 1);
    return { y: p.y + k * (q.y - p.y), d: p.d + k * (q.d - p.d) };
}

/**
 * Estimate median staff-line thickness in pixels from vertical runs across the 5 lines.
 * @param {Uint8Array} ink
 * @param {number} w
 * @param {number} h
 * @param {any} staff
 * @returns {number}
 */
export function estimateStaffLineThickness(ink, w, h, staff) {
    const samples = [];
    const span = Math.max(1, staff.x1 - staff.x0);
    const stepX = Math.max(1, Math.floor(span / 120));
    const maxLine = Math.max(4, Math.round(0.35 * staff.gap));
    for (let x = Math.max(0, staff.x0); x <= Math.min(w - 1, staff.x1); x += stepX) {
        const at = staffAt(staff, x);
        for (let j = -2; j <= 2; j++) {
            const yc = Math.round(at.y + j * at.d);
            let yHit = -1;
            for (let dy = 0; dy <= 2; dy++) {
                const yp = yc + dy;
                if (yp >= 0 && yp < h && ink[yp * w + x]) {
                    yHit = yp;
                    break;
                }
                if (dy > 0) {
                    const ym = yc - dy;
                    if (ym >= 0 && ym < h && ink[ym * w + x]) {
                        yHit = ym;
                        break;
                    }
                }
            }
            if (yHit < 0) continue;
            let top = yHit;
            while (top > 0 && ink[(top - 1) * w + x] && yHit - top <= maxLine) top--;
            let bot = yHit;
            while (bot < h - 1 && ink[(bot + 1) * w + x] && bot - top + 1 <= maxLine) bot++;
            const run = bot - top + 1;
            if (run <= maxLine) samples.push(run);
        }
    }
    if (samples.length < 10) return Math.max(1, Math.round(0.11 * staff.gap));
    return Math.max(1, median(samples));
}

/**
 * Remove staff lines using vertical run-length filtering:
 * only erase pixels whose vertical black run <= 1.6 * staffLineThickness,
 * preserving crossing noteheads, stems, beams, and slurs.
 * @param {Uint8Array} ink
 * @param {number} w
 * @param {number} h
 * @param {any[] | null} [staffs]
 * @param {number | null} [thicknessOverride]
 * @returns {Uint8Array}
 */
export function removeStaffLines(ink, w, h, staffs = null, thicknessOverride = null) {
    const out = ink.slice();
    const erasePixel = (x, y, maxRun) => {
        if (!ink[y * w + x]) return;
        const limit = Math.floor(maxRun);
        let top = y;
        while (top > 0 && ink[(top - 1) * w + x] && y - top < limit + 1) top--;
        let bot = y;
        while (bot < h - 1 && ink[(bot + 1) * w + x] && bot - top + 1 <= limit) bot++;
        if (bot - top + 1 <= maxRun) out[y * w + x] = 0;
    };
    if (!staffs || !staffs.length) {
        if (!(thicknessOverride > 0)) return out;
        const maxRun = 1.6 * thicknessOverride;
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) erasePixel(x, y, maxRun);
        return out;
    }
    for (const staff of staffs) {
        const thickness =
            thicknessOverride && thicknessOverride > 0
                ? thicknessOverride
                : staff.lineThickness || estimateStaffLineThickness(ink, w, h, staff);
        const maxRun = 1.6 * thickness;
        const band = Math.max(2, Math.ceil(0.8 * thickness + 1));
        const xStart = Math.max(0, staff.x0 - 2);
        const xEnd = Math.min(w - 1, staff.x1 + 2);
        for (let x = xStart; x <= xEnd; x++) {
            const at = staffAt(staff, x);
            for (let j = -2; j <= 2; j++) {
                const yc = Math.round(at.y + j * at.d);
                const y0 = Math.max(0, yc - band);
                const y1 = Math.min(h - 1, yc + band);
                for (let y = y0; y <= y1; y++) erasePixel(x, y, maxRun);
            }
        }
    }
    return out;
}

/**
 * Check whether two consecutive staves are joined by a left barline or grand-staff brace.
 * Accepts >= 72% vertical ink continuity with gap tolerance <= 3 px.
 * @param {{ ink: Uint8Array, w: number, h: number }} page
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
export function connectsStaves(page, a, b) {
    if (!a || b.mid - a.mid > 24 * b.gap) return false;
    const lo = Math.max(0, Math.max(a.x0, b.x0));
    const hi = Math.min(page.w - 1, Math.min(a.x1, b.x1));
    let linked = 0;
    for (let x = lo; x < hi; x += x - lo < 5 * b.gap ? 1 : 2) {
        const p = staffAt(a, x),
            q = staffAt(b, x);
        const start = Math.max(0, Math.round(p.y + p.d)),
            end = Math.min(page.h, Math.round(q.y - q.d));
        const span = end - start;
        if (span < 8) continue;
        let n = 0;
        let gapRun = 0;
        let bridged = 0;
        let bestBridged = 0;
        let seenInk = false;
        for (let y = start; y < end; y++) {
            const j = y * page.w + x;
            const hit = !!(
                page.ink[j] ||
                (x + 1 < page.w && page.ink[j + 1]) ||
                (x - 1 >= 0 && page.ink[j - 1])
            );
            if (hit) {
                n++;
                bridged += seenInk && gapRun <= 3 ? gapRun + 1 : 1;
                if (bridged > bestBridged) bestBridged = bridged;
                gapRun = 0;
                seenInk = true;
            } else if (seenInk) {
                gapRun++;
                if (gapRun > 3) {
                    bridged = 0;
                    seenInk = false;
                }
            }
        }
        if (n >= 0.72 * span && bestBridged >= 0.72 * span) linked++;
        if (linked >= 2 || (linked && x - lo < 5 * b.gap)) return true;
    }
    return false;
}

export function findStaffs(gray, w, h) {
    if (w < 90 || h < 44 || w * h > 9000000 || gray.length !== w * h)
        throw Error('Page dimensions are unsupported.');
    const bin = threshold(gray, w, h),
        slope = skew(bin, w, h);
    const ink = new Uint8Array(w * h),
        profile = new Int32Array(h);
    for (let x = 0; x < w; x++) {
        const dy = Math.round((x - w / 2) * slope);
        for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) {
            const v = bin[(y + dy) * w + x];
            ink[y * w + x] = v;
            profile[y] += v;
        }
    }
    const candidates = quintets(peakLines(profile, w), w, profile);
    if (candidates.length > 2) {
        const support = (q) =>
            candidates.reduce(
                (v, t) => v + (t.gap / q.gap > 0.92 && t.gap / q.gap < 1.08 ? t.quality ** 3 : 0),
                0,
            );
        const top = candidates.slice(0, 28).sort((a, b) => support(b) - support(a))[0];
        const good = (q) => q.gap / top.gap > 0.7 && q.gap / top.gap < 1.35;
        if (support(top) > 0.05) {
            for (let i = candidates.length - 1; i >= 0; i--)
                if (!good(candidates[i])) candidates.splice(i, 1);
            // One fine staff line can disappear in a low-resolution scan.
            // When several staves agree on the scale, also consider four
            // strong peaks and a weaker one on that same five-line grid.
            const gap = median(
                candidates.filter((q) => Math.abs(q.gap / top.gap - 1) < 0.08).map((q) => q.gap),
            );
            const r = Math.max(1, Math.round(0.14 * gap));
            const peak = (y) => {
                let n = 0;
                for (let i = -r; i <= r; i++) n = Math.max(n, profile[Math.round(y) + i] || 0);
                return n / w;
            };
            for (let mid = Math.ceil(2 * gap); mid < h - 2 * gap; mid++) {
                if (
                    candidates.some(
                        (q) => !q.estimate && q.quality > 0.195 && Math.abs(q.mid - mid) < 4 * gap,
                    )
                )
                    continue;
                const lines = [-2, -1, 0, 1, 2].map((j) => peak(mid + j * gap)).sort((a, b) => a - b);
                if (lines[1] < 0.21 || lines[0] < 0.06) continue;
                const spaces = [-1.5, -0.5, 0.5, 1.5].map((j) => peak(mid + j * gap));
                const quality =
                    lines.reduce((a, b) => a + b / 5, 0) - spaces.reduce((a, b) => a + b * 0.21, 0);
                if (quality > 0.115) candidates.push({ mid, gap, quality, estimate: true });
            }
            candidates.sort((a, b) => b.quality - a.quality);
        }
    }
    const staffs = [];
    for (const q of candidates.slice(0, 160)) {
        if (staffs.some((s) => Math.abs(s.mid - q.mid) < 2.4 * (q.gap + s.gap))) continue;
        const staff = refine(q, ink, w, h);
        if (staff) {
            staff.lineThickness = estimateStaffLineThickness(ink, w, h, staff);
            staffs.push(staff);
        }
    }
    staffs.sort((a, b) => a.mid - b.mid);
    const cleanInk = removeStaffLines(ink, w, h, staffs);
    return { w, h, slope, ink, cleanInk, staffs };
}

// Rectify just the music strip. In local units, y=108 is the middle
// line and 12 pixels are one line interval.
export const center = 108;
export function stripFor(page, staff) {
    const { ink, cleanInk, w, h } = page;
    const width = Math.ceil((12 * (staff.x1 - staff.x0)) / staff.gap);
    const pixels = new Uint8Array(width * (2 * center + 1));
    const clean = cleanInk ? new Uint8Array(width * (2 * center + 1)) : null;
    for (let i = 0; i < width; i++) {
        const x = Math.min(w - 1, Math.round(staff.x0 + (i * staff.gap) / 12));
        const at = staffAt(staff, x);
        for (let j = 0; j <= 2 * center; j++) {
            const row = Math.round(at.y + ((j - center) * at.d) / 12);
            if (row >= 0 && row < h) {
                const src = row * w + x;
                const dst = j * width + i;
                pixels[dst] = ink[src];
                if (clean) clean[dst] = cleanInk[src];
            }
        }
    }
    return { pixels, clean: clean || pixels, width };
}
