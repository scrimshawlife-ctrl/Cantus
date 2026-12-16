// One annular test row and its nearest neighbours are excluded in every direction.
// The radial interpolation stays on the listener's bearing and source map.
export function donorModel(records, site, buffer = 1) {
    const rings = [...new Set(records.map((r) => r.radius))].sort((a, b) => a - b);
    const rank = (r) => rings.indexOf(r.radius);
    if (rank(site) < 0 || !Number.isInteger(buffer) || buffer < 0) return null;
    const admissible = records.filter(
        (r) => Number.isFinite(r.t20) && r.t20 > 0 && Math.abs(rank(r) - rank(site)) > buffer,
    );
    const same = admissible.filter((r) => r.degrees === site.degrees);
    if (!same.length) return null;
    const point = site.radius;
    const lo = same.filter((r) => r.radius < point).sort((a, b) => b.radius - a.radius)[0];
    const hi = same.filter((r) => r.radius > point).sort((a, b) => a.radius - b.radius)[0];
    const donors = lo && hi ? [lo, hi] : [lo || hi];
    const t = lo && hi ? (point - lo.radius) / (hi.radius - lo.radius) : 0;
    const value = (1 - t) * donors[0].t20 + t * donors.at(-1).t20;
    return { target: value, radii: donors.map((r) => r.radius) };
}

// Tilt only scattered energy after the first 80 ms. Retain every arrival,
// the total in each band, and the original decay beyond the capped window.
export function reshape(x, cut, dt, beta) {
    const result = x.slice();
    if (beta === 0) return result;
    let before = 0,
        after = 0;
    for (let j = cut; j < x.length; j++) {
        if (!x[j]) continue;
        before += x[j];
        result[j] *= Math.exp(beta * Math.min(0.5, (j - cut) * dt));
        after += result[j];
    }
    if (after > 0) for (let j = cut; j < x.length; j++) result[j] *= before / after;
    return result;
}
// Fit a shared rate in inverse seconds for the two measured octave bands.
// No slope is reconstructed from an invalid pair. Discrete crossings can
// make the regression nonmonotonic, so retain the best actual evaluation.
export function matchTail(scattered, route, dt, target, read) {
    const cut = Math.round(route.direct / route.speed / dt) + Math.round(0.08 / dt);
    const raw = read(scattered);
    let best = { beta: 0, time: raw };
    if (!Number.isFinite(raw) || !Number.isFinite(target) || target <= 0)
        return { ...best, cut, field: scattered, raw };
    const direction = Math.sign(target - raw);
    const at = (beta) => {
        const h = scattered.slice();
        for (const i of [2, 3]) h[i] = reshape(scattered[i], cut, dt, beta);
        const time = read(h);
        if (Number.isFinite(time) && Math.abs(time - target) < Math.abs(best.time - target))
            best = { beta, time };
        return time;
    };
    let left = 0;
    for (const bound of [1, 2, 4, 6]) {
        if (Math.abs(best.time - target) < 0.001) break;
        let right = direction * bound;
        const end = at(right);
        if (Number.isFinite(end) && direction * (end - target) >= 0) {
            for (let j = 0; j < 11; j++) {
                const mid = 0.5 * (left + right);
                const value = at(mid);
                if (!Number.isFinite(value) || direction * (value - target) > 0) right = mid;
                else left = mid;
            }
            break;
        }
        if (Number.isFinite(end)) left = right;
    }
    const field = scattered.slice();
    for (const i of [2, 3]) field[i] = reshape(scattered[i], cut, dt, best.beta);
    return { ...best, cut, field, raw };
}
