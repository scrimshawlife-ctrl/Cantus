// The walker's time law includes pauses at thresholds. A point on the route
// maps to its first arrival, even when the listener holds there for a while.
export function routeProgress(tour, x, z) {
    if (!tour?.samples.length || !(tour.durationSec > 0) || ![x, z].every(Number.isFinite)) return 0;
    let nearest = Infinity;
    let distance = 0;
    for (let i = 1; i < tour.samples.length; i++) {
        const a = tour.samples[i - 1], b = tour.samples[i];
        const dx = b.x - a.x, dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        const d = (a.x + dx * t - x) ** 2 + (a.z + dz * t - z) ** 2;
        if (d < nearest) {
            nearest = d;
            distance = a.s + (b.s - a.s) * t;
        }
    }
    let lo = 0, hi = 1;
    for (let i = 0; i < 28; i++) {
        const mid = (lo + hi) / 2;
        if (tour.distanceAtTime(mid * tour.durationSec).s < distance) lo = mid;
        else hi = mid;
    }
    return lo;
}

export function scoreStops(model, tour) {
    if (!(tour?.durationSec > 0)) return [];
    const bays = new Map();
    for (const op of model?.openings || []) {
        if (!Number.isInteger(op.bayIndex) || !Array.isArray(op.center)) continue;
        const [x,,z] = op.center;
        const parts = bays.get(op.bayIndex) || [];
        parts.push(routeProgress(tour, x, z));
        bays.set(op.bayIndex, parts);
    }
    const stops = tour.stations.map(s => ({
        name: s.name || s.id,
        progress: Math.min(1, Math.max(0, s.tArrive / tour.durationSec)),
    }));
    for (const [index, parts] of bays) {
        stops.push({ name: 'Bay ' + (index + 1), bayIndex: index,
            progress: parts.reduce((a,b) => a + b, 0) / parts.length });
    }
    return stops.sort((a,b) => a.progress - b.progress);
}

export function nearestStop(stops, progress) {
    if (!stops.length) return -1;
    let closest = 0;
    for (let i = 1; i < stops.length; i++) {
        if (Math.abs(progress - stops[i].progress) < Math.abs(progress - stops[closest].progress)) closest = i;
    }
    return closest;
}
