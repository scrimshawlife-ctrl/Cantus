// @ts-check
// Match isolated printing shapes in local staff units. Treat staff
// pixels as unknown, not as part of the symbol. No score-specific lexicon.
import { shapes } from './symbols.mjs';
import { center as C, stripFor, staffAt, connectsStaves } from './staff.mjs';

const STAFF_SPACE = 12;
const masks = new Map();

function stencil(key, scale) {
    const id = key + '-' + scale;
    if (masks.has(id)) return masks.get(id);
    const [w, baseline, ...packed] = shapes[key],
        runs = [];
    const width = Math.round(scale * w);
    for (let y = 0; y < Math.round(scale * packed.length); y++) {
        const bits = packed[Math.min(packed.length - 1, Math.floor((y + 0.5) / scale))];
        let start = -1;
        for (let x = 0; x <= width; x++) {
            const bit = x < width && Math.floor(bits / 2 ** Math.floor((x + 0.5) / scale)) % 2;
            if (bit && start < 0) start = x;
            else if (!bit && start >= 0) {
                runs.push([start, x, y - Math.round(scale * baseline)]);
                start = -1;
            }
        }
    }
    const mask = {
        runs,
        width,
        top: Math.round(baseline * scale),
        bottom: Math.round((packed.length - baseline) * scale),
    };
    masks.set(id, mask);
    return mask;
}

function raster(input) {
    const { pixels: p, clean: c = p, width: w } = input;
    const stride = w + 1,
        rows = new Uint16Array((C * 2 + 1) * stride),
        cleanRows = new Uint16Array((C * 2 + 1) * stride);
    for (let j = 0; j <= 2 * C; j++) {
        const off = w * j;
        const rOff = j * stride;
        for (let i = 0; i < w; i++) {
            rows[rOff + i + 1] = rows[rOff + i] + p[off + i];
            cleanRows[rOff + i + 1] = cleanRows[rOff + i] + c[off + i];
        }
    }
    const sum = (x, y, end) =>
        y >= 0 && y <= 2 * C
            ? rows[y * stride + Math.max(0, Math.min(w, end))] -
              rows[y * stride + Math.min(w, Math.max(0, x))]
            : 0;
    const cleanSum = (x, y, end) =>
        y >= 0 && y <= 2 * C
            ? cleanRows[y * stride + Math.max(0, Math.min(w, end))] -
              cleanRows[y * stride + Math.min(w, Math.max(0, x))]
            : 0;
    const ignore = (y) => Math.abs(y - C) <= 25 && (y + 1) % 12 <= 2;
    const pixel = (x, y) => (x >= 0 && x < w && y >= 0 && y <= C * 2 ? p[w * y + x] : 0);
    const cleanPixel = (x, y) => (x >= 0 && x < w && y >= 0 && y <= C * 2 ? c[w * y + x] : 0);

    // Dice overlap on non-staff ink. Penalize additional ink within
    // the rectangle around an isolated printing symbol.
    function match(key, x, y, scale = 1) {
        const m = stencil(key, scale);
        if (x < 0 || x + m.width > w || y < m.top || y + m.bottom > 2 * C) return 0;
        let ink = 0,
            both = 0,
            total = 0;
        for (let t = y - m.top; t < y + m.bottom; t++)
            if (!ignore(t)) ink += sum(x - 1, t, x + m.width + 1);
        if (ink < 10) return 0;
        for (const [a, b, j] of m.runs) {
            if (ignore(y + j)) continue;
            both += sum(x + a, y + j, x + b);
            total += b - a;
        }
        return (2 * both) / (total + ink);
    }

    // Dice overlap on the staff-line-removed strip (preserves strokes crossing staff lines).
    function matchClean(key, x, y, scale = 1) {
        const m = stencil(key, scale);
        if (x < 0 || x + m.width > w || y < m.top || y + m.bottom > 2 * C) return 0;
        let ink = 0,
            both = 0,
            total = 0;
        for (let t = y - m.top; t < y + m.bottom; t++)
            ink += cleanSum(x - 1, t, x + m.width + 1);
        if (ink < 10) return 0;
        for (const [a, b, j] of m.runs) {
            both += cleanSum(x + a, y + j, x + b);
            total += b - a;
        }
        return (2 * both) / (total + ink);
    }

    return { sum, cleanSum, pixel, cleanPixel, ignore, match, matchClean, w };
}

function leftSide(t) {
    for (let x = 0; x < t.w - 14; x++) {
        let hits = 0;
        for (let y = C - 24; y <= C + 24; y += 12) {
            let count = 0;
            for (let j = -3; j <= 3; j++) count = Math.max(count, t.sum(x, y + j, x + 12));
            if (count >= 9) hits++;
        }
        if (hits >= 4) return x + 2;
    }
    return 0;
}

function clefOf(t) {
    const origin = leftSide(t);
    let tail = 0;
    for (let y = C + 30; y <= C + 46; y++) if (t.sum(origin + 3, y, origin + 35) > 1) tail++;
    const prefer = tail >= 8 ? 'treble' : 'bass';
    let best = { name: null, x: 0, end: 0, fit: 0, rank: 0, tail, origin };
    for (const [name, y] of /** @type {Array<[string, number]>} */ ([
        ['treble', C + 12],
        ['bass', C - 12],
        ['alto', C],
    ])) {
        for (const scale of [0.85, 0.94, 1, 1.1, 1.2]) {
            const width = stencil(name, scale).width;
            for (let x = Math.max(0, origin - 3); x <= Math.min(t.w / 3, origin + 22); x++) {
                for (let dy = -5; dy <= 6; dy++) {
                    const fit = t.match(name, x, y + dy, scale);
                    const rank = fit + (name === prefer ? 0.19 : 0);
                    if (rank > (best.rank || 0) && (name !== 'alto' || fit > 0.76))
                        best = { name, x, end: x + width, fit, rank, tail, origin };
                }
            }
        }
    }
    return best.fit >= 0.39 ? best : { name: null, x: 0, end: 0, fit: best.fit, rank: 0, tail, origin };
}

function stem(t, x, y) {
    let best = { dir: 0, height: 0, col: 0, altSide: false };
    for (const dir of [-1, 1]) {
        for (let k = 4; k <= 9; k++) {
            const col = x - k * dir;
            let hits = 0,
                miss = 0,
                h = 0;
            for (let j = 2; j <= 64; j++) {
                const v = y + j * dir;
                if (t.pixel(col, v) || t.pixel(col + 1, v)) {
                    h = j;
                    hits++;
                    miss = 0;
                } else if (++miss >= 3) break;
            }
            if (h >= 19 && hits / h > 0.76 && h > best.height)
                best = { dir, height: h, col, altSide: false };
        }
    }
    if (best.dir) return best;
    // Allow opposite-side shared stems for displaced second intervals in chords;
    // validated later against a primary-side chord-mate on the same stem column.
    let alt = { dir: 0, height: 0, col: 0, altSide: false };
    for (const dir of [-1, 1]) {
        for (let k = 4; k <= 9; k++) {
            const col = x + k * dir;
            let hits = 0,
                miss = 0,
                h = 0;
            for (let j = 2; j <= 64; j++) {
                const v = y + j * dir;
                if (t.pixel(col, v) || t.pixel(col + 1, v)) {
                    h = j;
                    hits++;
                    miss = 0;
                } else if (++miss >= 3) break;
            }
            if (h >= 19 && hits / h > 0.76 && h > alt.height)
                alt = { dir, height: h, col, altSide: true };
        }
    }
    return alt;
}

// Filled and hollow heads share an outer contour. Exclude stem columns
// from the vertical clearance test so that chords can share a stem.
function heads(t, start) {
    const candidates = [];
    for (let step = -11; step <= 11; step++) {
        const y = C - 6 * step,
            ledger = Math.abs(step) > 4;
        // Staff lines are already removed by vertical run-length filtering in cleanSum;
        // still ignore ledger lines outside the 5-line staff.
        const ignore = (k) => ledger && Math.abs(k - C) % 12 === 0;
        const row = [];
        for (let x = Math.max(10, start); x < t.w - 11; x++) {
            let ink = 0,
                side = 0,
                n = 0;
            for (let j = -4; j <= 4; j += 2)
                if (!ignore(y + j)) {
                    ink += t.cleanSum(x - 5, y + j, x + 6);
                    n += 11;
                }
            if (ink < n * 0.32) continue;
            // Match a slightly tilted ellipse and its immediate background.
            let outer = 0,
                inside = 0,
                core = 0,
                edge = 0,
                surround = 0,
                atCore = 0,
                atEdge = 0;
            for (let j = -6; j <= 6; j++) {
                const k = y + j;
                if (ignore(k)) continue;
                const dx = Math.round(-0.5 * j),
                    half = Math.round(6.6 * Math.sqrt(Math.max(0, 1 - (j / 6.3) ** 2)));
                const a = x + dx - half,
                    b = x + dx + half + 1;
                const v = t.cleanSum(a, k, b);
                inside += v;
                outer += b - a;
                const r = Math.abs(j) <= 3 ? Math.round(4.5 * Math.sqrt(1 - (j / 4) ** 2)) : 0;
                if (r) {
                    const g = t.cleanSum(x + dx - r, k, x + dx + r + 1);
                    core += g;
                    atCore += 2 * r + 1;
                    edge += v - g;
                    atEdge += b - a - 2 * r - 1;
                } else {
                    edge += v;
                    atEdge += b - a;
                }
                side += t.cleanSum(x - 11, k, x + 12) - v;
                surround += 23 - b + a;
            }
            let top = 0,
                bottom = 0,
                nc = 0;
            for (let j = 7; j <= 10; j++) {
                if (!ignore(y - j)) {
                    top += t.cleanSum(x - 3, y - j, x + 4);
                    nc += 7;
                }
                if (!ignore(y + j)) {
                    bottom += t.cleanSum(x - 3, y + j, x + 4);
                    nc += 7;
                }
            }
            const density = inside / outer,
                fill = core / atCore,
                ring = edge / atEdge;
            const crowd = (top + bottom) / Math.max(1, nc);
            const isolation = side / surround;
            if (isolation > (fill < 0.58 ? 0.67 : 0.56) || density < 0.33) continue;
            const black = fill > 0.72 && density > 0.645;
            let score = black ? 0.6 * density + 0.4 * fill - 0.36 * isolation - 0.23 * crowd : 0;
            let kind = 'black';
            if (!black && fill < 0.71 && ring > 0.34) {
                const half = t.matchClean('half', x - 7, y),
                    whole = t.matchClean('whole', x - 10, y);
                score = Math.max(half, whole) - (fill < 0.58 ? 0.12 : 0.17) * crowd;
                kind = whole > half ? 'whole' : 'half';
            }
            if (score > 0.505) row.push({ x, y, step, kind, score, fill, crowd, iso: isolation });
        }
        let last = -20;
        const occupied = [];
        for (const h of row.sort((a, b) => b.score - a.score)) {
            if (
                Math.abs(last - h.x) < 0.72 * STAFF_SPACE ||
                occupied.some((j) => Math.abs(j - h.x) < 0.72 * STAFF_SPACE)
            )
                continue;
            last = h.x;
            occupied.push(last);
            // A thick final bar can have an apparent oval at a line crossing.
            if (Math.abs(h.step) <= 4) {
                let stripe = 0;
                for (let y = C - 23; y <= C + 23; y++)
                    if (t.sum(h.x - 4, y, h.x + 5) >= 4) stripe++;
                if (stripe >= 44) continue;
            }
            const a = stem(t, h.x, h.y);
            if (h.kind === 'black') {
                let band = 0;
                for (let k = -5; k <= 5; k++) {
                    const y = h.y + k;
                    if (
                        t.cleanSum(h.x + 5, y, h.x + 23) >= 16 ||
                        t.cleanSum(h.x - 22, y, h.x - 4) >= 16
                    )
                        band++;
                }
                if (band >= 5 || h.iso > 0.5) continue;
            }
            if (Math.abs(h.step) >= 6) {
                const sign = Math.sign(h.step);
                let ledger = 0,
                    previous = 24,
                    lastLedger = 0;
                // Staff engravers often leave extra room above the fifth
                // line. Count the local ledger strokes before assigning pitch.
                for (let k = 31; k <= Math.abs(h.y - C) + 4; k++) {
                    const count = t.sum(h.x - 12, C - sign * k, h.x + 13);
                    if (count >= 18 && k - previous >= 8) {
                        if (k - previous > 19) break;
                        let z = k;
                        while (z < k + 5 && t.sum(h.x - 12, C - sign * (z + 1), h.x + 13) >= 18)
                            z++;
                        previous = lastLedger = Math.round((k + z) / 2);
                        ledger++;
                        k = z;
                    }
                }
                if (!ledger || Math.abs(h.y - C) - lastLedger > 11) continue;
                h.step = sign * (4 + 2 * ledger + Number(Math.abs(h.y - C) - lastLedger > 3));
            }
            if (h.kind === 'whole' && h.score < 0.675) continue;
            if (h.kind === 'half' && h.score < (h.fill < 0.63 ? 0.58 : 0.605)) continue;
            if (h.kind === 'black' && h.score < 0.59) continue;
            if (h.kind !== 'whole' && (!a.dir || a.altSide) && h.score < 0.79 && !a.altSide)
                continue;
            candidates.push({ ...h, ...a });
        }
    }
    const primary = candidates.filter((c) => !c.altSide && c.dir);
    const verified = candidates.filter((c) => {
        if (!c.altSide) return true;
        if (c.kind === 'whole' || c.score >= 0.79) return true;
        return primary.some(
            (p) =>
                p.dir === c.dir &&
                Math.abs(p.col - c.col) <= 2 &&
                Math.abs(p.step - c.step) <= 4,
        );
    });
    const found = [];
    for (const q of verified.sort((a, b) => b.score - a.score)) {
        const suppressed = found.some((p) => {
            const dx = Math.abs(p.x - q.x);
            const dy = Math.abs(p.y - q.y);
            // Alternating-side second-interval exception: keep tight diatonic seconds
            // offset on opposite sides of a stem, while suppressing same-x double hits.
            if (Math.abs(p.step - q.step) === 1) return dx < 0.35 * STAFF_SPACE;
            return dx < 0.72 * STAFF_SPACE && dy < 0.48 * STAFF_SPACE;
        });
        if (suppressed) continue;
        found.push(q);
    }
    return found.sort((a, b) => a.x - b.x || a.y - b.y);
}

function signFit(t, x, y, key) {
    let best = 0;
    for (const scale of [0.84, 1, 1.16]) {
        const xx = x - Math.floor(stencil(key, scale).width / 2);
        for (let dy = -3; dy <= 3; dy += 2) best = Math.max(best, t.match(key, xx, y + dy, scale));
    }
    // A sharp needs two tall, separate verticals. A flat has one
    // long upright to the left of its bowl. Reject beams and stems.
    let both = 0,
        left = 0,
        right = 0,
        gap = 0;
    for (let dy = -12; dy <= 12; dy++) {
        const L = t.sum(x - 5, y + dy, x - 1) > 0,
            R = t.sum(x + 1, y + dy, x + 6) > 0;
        both += L && R ? 1 : 0;
        left += Number(L);
        right += Number(R);
        gap += 1 - t.pixel(x, y + dy);
    }
    if (key === 'sharp' && (both < 20 || gap < 4)) return 0;
    if (key === 'flat' && (left < 16 || right > 23)) return 0;
    return best;
}

function keyOf(t, clef) {
    if (!clef.name) return { end: 0, value: 0, quality: 0 };
    let best = { end: Math.max(clef.end, clef.origin + 43), value: 0, quality: 0 };
    const shift = clef.name === 'bass' ? -2 : clef.name === 'alto' ? -1 : 0;
    for (const key of ['sharp', 'flat']) {
        const positions = key === 'sharp' ? [4, 1, 5, 2, -1, 3, 0] : [0, 3, -1, 2, -2, 1, -3];
        let x = clef.origin + (clef.name === 'bass' ? 37 : 40);
        const parts = [];
        for (const step of positions) {
            const y = C - (step + shift) * 6;
            let score = 0,
                pos = 0;
            for (let i = x; i <= Math.min(t.w - 9, x + (parts.length ? 11 : 27)); i++) {
                const v = signFit(t, i, y, key);
                if (v > score) {
                    pos = i;
                    score = v;
                }
            }
            if (score < (parts.length ? 0.55 : 0.59) || (parts.length >= 3 && score < 0.635)) break;
            parts.push({ pos, score });
            x = pos + 8;
        }
        const quality = parts.reduce((v, p) => v + p.score - 0.4, 0);
        if (quality > best.quality && (parts.length >= 2 || (parts.length === 1 && parts[0].score > 0.715)))
            best = { value: (key === 'sharp' ? 1 : -1) * parts.length, end: x, quality, parts };
    }
    return best;
}

export function symbols(page, s) {
    const t = raster(stripFor(page, s));
    const clef = clefOf(t);
    const notes = heads(t, Math.max(clef.end + 3, clef.name ? clef.origin + 39 : 0));
    return { clef, notes, t, key: keyOf(t, clef) };
}

function bars(t) {
    const items = [];
    for (let x = 2; x < t.w - 2; x++) {
        let ink = 0;
        for (let y = C - 24; y <= C + 24; y++) ink += t.pixel(x, y) || t.pixel(x + 1, y);
        if (ink >= 47 && t.sum(x - 2, C - 28, x + 3) === 0 && t.sum(x - 2, C + 28, x + 3) === 0) {
            if (!items.length || x - items.at(-1) > 5) items.push(x);
        }
    }
    return items;
}

// A single augmentation dot is a small, separate blob in the open
// space following the note. Reject continuous lines and nearby stems.
function dotted(t, h) {
    const y = h.y % 12 === 0 ? h.y - 6 : h.y;
    for (let x = h.x + 11; x <= Math.min(t.w - 6, h.x + 22); x++) {
        let ink = 0,
            outside = 0,
            rows = 0;
        for (let j = -3; j <= 3; j++) {
            const count = t.cleanSum(x - 3, y + j, x + 4);
            ink += count;
            rows += Number(count >= 3);
            outside += t.cleanPixel(x - 5, y + j) + t.cleanPixel(x + 5, y + j);
        }
        if (ink >= 12 && ink <= 44 && rows >= 3 && outside <= 2 && t.cleanSum(x - 2, y, x + 3) >= 3)
            return true;
    }
    return false;
}

/**
 * Count stem-tip flags (0 = none, 1 = 8th, 2 = 16th, 3 = 32nd).
 * @param {ReturnType<typeof raster>} t
 * @param {any} h
 * @returns {number}
 */
function flagCount(t, h) {
    const maxK = Math.min(h.height - 10, 38);
    if (maxK < 10) return 0;
    let neck = 0,
        tail = 0;
    let run = 0,
        gap = 0,
        bands = 0;
    for (let k = 0; k <= maxK; k++) {
        const y = h.y + h.dir * (h.height - k);
        const near = t.cleanSum(h.col + 2, y, h.col + 9);
        const outer = t.cleanSum(h.col + 9, y, h.col + 19);
        if (k >= 1 && k < 17 && near >= 3) neck++;
        if (k >= 5 && k < 34 && outer >= 2 && t.cleanSum(h.col + 2, y, h.col + 6) <= 1) tail++;
        if (near >= 2) {
            if (run === 0 && gap >= 2) {
                // previous band ended and separated by clear white gap
            }
            run++;
            gap = 0;
        } else {
            if (run >= 2) {
                bands++;
                run = 0;
            } else if (run > 0) {
                run = 0;
            }
            gap++;
        }
    }
    if (run >= 2) bands++;
    if (bands >= 2 && tail >= 4) return Math.min(3, bands);
    if ((bands >= 1 || neck >= 3) && tail >= 4) return 1;
    return 0;
}

function value(t, h) {
    if (h.kind === 'whole') return h.dir ? 2 : 4;
    if (h.kind === 'half') return 2;
    // Measure beam bands along the stem using staff-line-removed ink
    // so multi-beam 16th and 32nd groups are resolved accurately.
    let beams = 0;
    for (const dir of h.dir ? [h.dir] : [-1, 1]) {
        const col = h.col ?? (h.x - dir * 6);
        for (const side of [-1, 1]) {
            const x = col + (side > 0 ? 3 : -15);
            let from = 0,
                extra = 0;
            const bands = [];
            const end = Math.min(72, Math.max(h.height + 17, 55));
            const startK = Math.max(8, h.height - 40);
            for (let k = startK; k <= end + 1; k++) {
                const y = h.y + dir * k;
                const rowInk = t.cleanSum(x, y, x + 12);
                const rawExtra = !t.ignore(y) && t.sum(x, y, x + 12) >= 7;
                if (k <= end && rowInk >= 7) {
                    if (!from) from = k;
                    if (rawExtra || rowInk >= 8) extra++;
                } else if (from) {
                    if (k - from >= 3 && extra >= 2) bands.push((from + k - 1) / 2);
                    from = extra = 0;
                }
            }
            for (let j = 0; j < bands.length; j++) {
                const reach = bands[j];
                if (reach < 20 || (h.height >= 28 && Math.abs(reach - h.height) > 15)) continue;
                let support = 0;
                for (let k = 3; k < reach; k++)
                    if (t.sum(col - 2, h.y + dir * k, col + 4) > 0) support++;
                if (support < 0.55 * reach) continue;
                let n = 1;
                while (
                    j >= n &&
                    bands[j - n + 1] - bands[j - n] <= 16 &&
                    bands[j - n + 1] - bands[j - n] >= 5
                )
                    n++;
                beams = Math.max(beams, n);
            }
        }
    }
    if (!beams && h.dir) {
        const flags = flagCount(t, h);
        if (flags > 0) return 1 / 2 ** Math.min(3, flags);
    }
    return 1 / 2 ** Math.min(3, beams);
}

function alteration(t, h) {
    let best = 0.697,
        mark = null;
    for (let x = h.x - 24; x < h.x - 10; x++) {
        for (const [key, v] of [
            ['sharp', 1],
            ['flat', -1],
            ['natural', 0],
        ]) {
            const score = signFit(t, x, h.y, key);
            if (score > best) {
                best = score;
                mark = v;
            }
        }
    }
    return mark;
}

function timeDigit(t, x, notes) {
    // Stacked time digits leave a broad ink footprint on both
    // sides of the middle line. One numeral can look like a hollow head.
    let above = 0,
        below = 0;
    for (let dy = 2; dy <= 22; dy++)
        if (!t.ignore(C - dy)) {
            above += t.sum(x - 10, C - dy, x + 11);
            below += t.sum(x - 10, C + dy, x + 11);
        }

    const near = notes.filter((h) => Math.abs(h.x - x) < 7);
    if (near.some((n) => n.height > 45 || n.score > 0.81)) return false;
    return (
        (above > 137 && below > 137) ||
        (near.length >= 2 &&
            near.every((h) => h.score < 0.77) &&
            near.some((h) => h.step > 0) &&
            near.some((h) => h.step < 0) &&
            near.every((h) => Math.abs(h.step) <= 5) &&
            !near.some((h) => h.height > 40))
    );
}

/**
 * Detect whole, half, quarter, eighth, and sixteenth rests in rectified staff space.
 * @param {ReturnType<typeof raster>} t
 * @param {number} start
 * @param {any[]} notes
 * @param {number[]} barlines
 * @param {boolean} hasClef
 */
function rests(t, start, notes, barlines, hasClef) {
    const candidates = [];
    const nearSymbol = (cx) =>
        notes.some((n) => Math.abs(n.x - cx) < 11) ||
        barlines.some((b) => Math.abs(b - cx) < 9) ||
        (hasClef && cx < start + 39 && timeDigit(t, cx, notes));

    // 1. Whole rest (hangs below line 4: C - 12..C - 6) & Half rest (sits on line 3: C - 6..C)
    for (let x = Math.max(10, start); x < t.w - 18; x++) {
        // Measure horizontal black run in upper half (whole) or lower half (half) of space 3.
        const isWholeCol = (cx) => {
            let h = 0;
            for (let y = C - 10; y <= C - 7; y++) h += t.cleanPixel(cx, y);
            return h >= 3;
        };
        const isHalfCol = (cx) => {
            let h = 0;
            for (let y = C - 5; y <= C - 2; y++) h += t.cleanPixel(cx, y);
            return h >= 3;
        };
        if (isWholeCol(x) && !isWholeCol(x - 1)) {
            let wRect = 0;
            while (x + wRect < t.w - 4 && isWholeCol(x + wRect) && wRect <= 24) wRect++;
            if (wRect >= 10 && wRect <= 22) {
                const cx = x + wRect / 2;
                if (!nearSymbol(cx)) {
                    let topInk = 0,
                        botGap = 0,
                        aboveGap = 0,
                        sideInk = 0;
                    for (let y = C - 10; y <= C - 7; y++) topInk += t.cleanSum(x, y, x + wRect);
                    for (let y = C - 4; y <= C - 2; y++) botGap += t.cleanSum(x, y, x + wRect);
                    for (let y = C - 20; y <= C - 15; y++) aboveGap += t.cleanSum(x, y, x + wRect);
                    for (let y = C - 10; y <= C - 2; y++)
                        sideInk +=
                            t.cleanSum(x - 4, y, x - 1) +
                            t.cleanSum(x + wRect + 1, y, x + wRect + 4);
                    const density = topInk / (4 * wRect);
                    const botRatio = botGap / (3 * wRect);
                    const aboveRatio = aboveGap / (6 * wRect);
                    if (density >= 0.72 && botRatio <= 0.15 && aboveRatio <= 0.12 && sideInk <= 4) {
                        const conf = Math.min(0.98, 0.78 + 0.2 * density - 0.3 * botRatio);
                        candidates.push({
                            x: cx,
                            y: C - 9,
                            beats: 4,
                            kind: 'whole',
                            confidence: conf,
                            uncertain: conf < 0.72,
                        });
                    }
                }
            }
        }
        if (isHalfCol(x) && !isHalfCol(x - 1)) {
            let wRect = 0;
            while (x + wRect < t.w - 4 && isHalfCol(x + wRect) && wRect <= 24) wRect++;
            if (wRect >= 10 && wRect <= 22) {
                const cx = x + wRect / 2;
                if (!nearSymbol(cx)) {
                    let botInk = 0,
                        topGap = 0,
                        belowGap = 0,
                        sideInk = 0;
                    for (let y = C - 5; y <= C - 2; y++) botInk += t.cleanSum(x, y, x + wRect);
                    for (let y = C - 10; y <= C - 8; y++) topGap += t.cleanSum(x, y, x + wRect);
                    for (let y = C + 3; y <= C + 9; y++) belowGap += t.cleanSum(x, y, x + wRect);
                    for (let y = C - 10; y <= C - 2; y++)
                        sideInk +=
                            t.cleanSum(x - 4, y, x - 1) +
                            t.cleanSum(x + wRect + 1, y, x + wRect + 4);
                    const density = botInk / (4 * wRect);
                    const topRatio = topGap / (3 * wRect);
                    const belowRatio = belowGap / (7 * wRect);
                    if (density >= 0.72 && topRatio <= 0.15 && belowRatio <= 0.12 && sideInk <= 4) {
                        const conf = Math.min(0.98, 0.78 + 0.2 * density - 0.3 * topRatio);
                        candidates.push({
                            x: cx,
                            y: C - 3,
                            beats: 2,
                            kind: 'half',
                            confidence: conf,
                            uncertain: conf < 0.72,
                        });
                    }
                }
            }
        }
    }

    // 2. Stencil-matched rests: quarter ('rest'), eighth ('eighthRest'), sixteenth ('sixteenthRest')
    const stencilRests = [
        { key: 'rest', kind: 'quarter', beats: 1, minFit: 0.56 },
        { key: 'eighthRest', kind: 'eighth', beats: 0.5, minFit: 0.58 },
        { key: 'sixteenthRest', kind: 'sixteenth', beats: 0.25, minFit: 0.58 },
    ];
    for (let x = Math.max(10, start); x < t.w - 15; x++) {
        for (const spec of stencilRests) {
            let bestFit = 0,
                bestW = 12,
                bestY = C;
            for (const scale of [0.9, 1, 1.1]) {
                const m = stencil(spec.key, scale);
                for (let dy = -3; dy <= 3; dy += 2) {
                    const fit = t.matchClean(spec.key, x, C + dy, scale);
                    if (fit > bestFit) {
                        bestFit = fit;
                        bestW = m.width;
                        bestY = C + dy;
                    }
                }
            }
            if (bestFit < spec.minFit) continue;
            const cx = x + bestW / 2;
            if (nearSymbol(cx)) continue;
            // Guard against confusing sharp/flat/natural accidentals or barlines with rests.
            if (
                spec.key === 'rest' &&
                Math.max(
                    signFit(t, cx, C, 'sharp'),
                    signFit(t, cx, C, 'flat'),
                    signFit(t, cx, C, 'natural'),
                ) >= bestFit
            )
                continue;
            // Distinguish eighthRest (1 upper lobe) vs sixteenthRest (upper + lower lobes)
            if (spec.key === 'eighthRest' || spec.key === 'sixteenthRest') {
                let lowerLobe = 0;
                for (let y = C + 3; y <= C + 8; y++)
                    lowerLobe += t.cleanSum(x, y, x + Math.ceil(bestW * 0.45));
                if (spec.key === 'eighthRest' && lowerLobe > 12) continue;
                if (spec.key === 'sixteenthRest' && lowerLobe < 10) continue;
            }
            candidates.push({
                x: cx,
                y: bestY,
                beats: spec.beats,
                kind: spec.kind,
                confidence: bestFit,
                uncertain: bestFit < 0.715,
            });
        }
    }

    const found = [];
    for (const q of candidates.sort((a, b) => b.confidence - a.confidence)) {
        if (found.some((p) => Math.abs(p.x - q.x) < 12)) continue;
        found.push(q);
    }
    return found.sort((a, b) => a.x - b.x);
}

export function analyzePage(page) {
    const preliminary = page.staffs.map((s) => symbols(page, s));
    const votes = new Map();
    for (const { key } of preliminary) votes.set(key.value, 1 + (votes.get(key.value) || 0));
    const common = Array.from(votes).sort((a, b) => b[1] - a[1])[0];
    const rows = [];
    for (let index = 0; index < preliminary.length; index++) {
        const raw = page.staffs[index];
        const { notes, t, clef, key } = preliminary[index];
        // Text, ruled borders and cover lettering can create peaks without
        // five sustained lines. Check the rectified lines against the spaces.
        let separation = 0;
        for (let x = 0; x < t.w - 12; x += 12) {
            for (let y = C - 24; y <= C + 24; y += 12)
                separation += Math.max(...[-2, -1, 0, 1, 2].map((d) => t.sum(x, y + d, x + 12))) / 5;
            for (let y = C - 18; y <= C + 18; y += 12) separation -= t.sum(x, y, x + 12) / 4;
        }
        if (separation < 0.37 * t.w) continue;
        const joined = connectsStaves(page, rows.at(-1), raw);
        const name = clef.name || (joined ? 'bass' : 'treble');
        const inherited =
            common &&
            common[1] >= Math.max(2, preliminary.length * 0.4) &&
            common[0] !== key.value &&
            key.quality < 0.94;
        const count = inherited ? common[0] : key.value;
        const first = clef.name ? clef.origin + (name === 'bass' ? 43 : 48) : 0;
        const start = Math.max(first + Math.abs(count) * 12, count === key.value ? key.end : 0);
        const clean = notes.filter(
            (h) => h.x >= start && !(clef.name && h.x < start + 39 && timeDigit(t, h.x, notes)),
        );
        const bar = bars(t);
        const kept = [];
        for (const h of clean) {
            const x = raw.x0 + (h.x * raw.gap) / 12;
            const at = staffAt(raw, x);
            const y = at.y + ((h.y - C) * at.d) / 12;
            const length = value(t, h);
            const beats = length >= 0.25 && dotted(t, h) ? length * 1.5 : length;
            const accidental = alteration(t, h);
            const uncertain =
                inherited ||
                raw.estimate === true ||
                h.score < 0.715 ||
                (h.kind === 'black' && !h.dir) ||
                Math.abs(h.step) > 8 ||
                clef.fit < 0.45;
            kept.push({
                x: Math.round(x),
                y: Math.round(y),
                step: h.step,
                beats,
                accidental,
                uncertain,
                confidence: Number(h.score.toFixed(3)),
            });
        }
        const detectedRests = rests(t, start, notes, bar, !!clef.name).map((r) => {
            const x = raw.x0 + (r.x * raw.gap) / 12;
            const at = staffAt(raw, x);
            const y = at.y + ((r.y - C) * at.d) / 12;
            return {
                x: Math.round(x),
                y: Math.round(y),
                beats: r.beats,
                kind: r.kind,
                uncertain: r.uncertain,
                confidence: Number(r.confidence.toFixed(3)),
            };
        });
        if (
            (!kept.length && (!detectedRests.length || !clef.name)) ||
            (!clef.name && !clean.some((n) => n.dir && n.score > 0.68))
        )
            continue;
        rows.push({
            ...raw,
            clef: name,
            joined,
            key: count,
            autoKey: inherited,
            weakClef: !clef.name || clef.fit < 0.51,
            bars: bar.map((x) => raw.x0 + (x * raw.gap) / 12),
            notes: kept,
            rests: detectedRests,
            enabled: true,
        });
    }
    return { width: page.w, height: page.h, slope: page.slope, rows };
}
