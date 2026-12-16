// Distances and angles from the Patras measurement_positions.pdf and Psarras et al. Table 1.
// The tenth spoke is estimated from the drawing. No acoustic outcomes enter the positions.
export const development = [1, 2, 4, 6];
export const theatreLayout = {
    orchestra: 10.15,
    r: 12.2,
    gap: 1.9,
    step: (58.98 - 12.2 - 1.9) / 55,
    rise: 0.342,
    upper: 0.442,
};

// The two outer arcs are internally tangent to the central seating circle.
// Distances are in metres, bearings measured from the auditorium axis.
const extension = 3.5;
const deviation = (bearing) => Math.max(0, Math.abs(bearing) - (75 * Math.PI) / 180);
export function wingRadius(radius, bearing) {
    const a = deviation(bearing);
    if (!a) return radius;
    return (
        Math.sqrt((radius + extension) ** 2 - (extension * Math.sin(a)) ** 2) - extension * Math.cos(a)
    );
}
export function rowCoordinate(x, z) {
    const radius = Math.hypot(x, z),
        d = deviation(Math.atan2(x, -z));
    if (!d) return radius;
    return (
        Math.sqrt(radius * radius + extension * extension + 2 * extension * radius * Math.cos(d)) -
        extension
    );
}
// The input comes from the published position drawing. No readings are
// needed to create or evaluate the two source layouts.
export function mapGrid() {
    const points = [];
    for (let i = 0; i < 14; i++) {
        const inner = i < 8;
        const radius = inner ? 15 + 3.5 * i : 43 + 2.5 * (i - 8);
        for (let j = 0; j < (inner ? 12 : 22); j++)
            points.push({ radius, degrees: inner ? -99 + 18 * j : -94.5 + 9 * j });
    }
    return points;
}
export function level(layout, radius) {
    const { r, step, rise, upper, gap } = layout;
    if (radius < r) return 0;
    const high = radius >= r + 34 * step + gap;
    const i = Math.min(high ? 55 : 34, 1 + Math.floor((radius - r - (high ? gap : 0)) / step));
    return Math.min(34, i) * rise + Math.max(0, i - 34) * upper;
}
export function patrasPairs(height = 1.2, slant = false, table = false) {
    return Array.from({ length: 10 }, (_, i) => {
        const distance = [15.63, 29.42, 47.59, 57.6][Math.floor(i / 3)];
        const degrees = i === 9 ? (table ? 45 : 38) : [5, 45, 85][i % 3],
            a = (degrees * Math.PI) / 180;
        let d = distance;
        if (slant) {
            // Slant distances may fall between discrete rows. Minimise the range residual.
            let min = Infinity;
            for (let u = theatreLayout.r; u <= distance + 0.01; u += 0.005) {
                const e = Math.abs(Math.hypot(u, level(theatreLayout, u) + height - 1.5) - distance);
                if (e < min) {
                    min = e;
                    d = u;
                }
            }
        }
        const round = (v) => +v.toFixed(7);
        return {
            receiver: i + 1,
            degrees,
            distance,
            training: development.includes(i + 1),
            S: [0, 1.5, 0],
            L: [d * Math.sin(a), level(theatreLayout, d) + height, -d * Math.cos(a)].map(round),
        };
    });
}
