// Graßhoff & Berndt, Decoding the Pantheon Columns (2014), Table 1.
// Lower and upper shaft radii in mm. A1, B1 and C1 were not in that
// table. Model those with the published averages, excluding A8 and B3.
import { unit } from './fabric.mjs';
const measured = {
    A2: [738, 648],
    A3: [730, 632],
    A4: [733, 640],
    A5: [741, 655],
    A6: [741, 654],
    A7: [735, 643],
    A8: [760, 672],
    B3: [753, 663],
    B6: [725, 642],
    B8: [736, 637],
    C3: [729, 637],
    C6: [718, 627],
    C8: [739, 649],
};
export const shaftLength = 11.7,
    base = 0.73,
    porticoHeight = base + shaftLength + 1.47;
export function profile(id) {
    const [lower, upper] = (measured[id] || [733, 642]).map((x) => x / 1000);
    // One compressed circular construction, tangent to the shaft at the base.
    // The original profiles belong to multiple construction families.
    const d = lower - upper,
        scale = shaftLength / 16,
        radius = (scale * scale + d * d) / (2 * d);
    const at = (t) => lower - radius + Math.sqrt(radius ** 2 - (scale * t) ** 2);
    return { id, lower, upper, measured: !!measured[id], at };
}
export function portico(g, R) {
    const rows = [
        ['A', 14, [1, 2, 3, 4, 5, 6, 7, 8]],
        ['B', 8, [1, 3, 6, 8]],
        ['C', 3, [1, 3, 6, 8]],
    ];
    const faces = 16,
        geometry = [];
    let volume = 0;
    for (const [row, offset, indices] of rows)
        for (const i of indices) {
            const x = 4 * i - 18,
                z = R + offset;
            const { id, lower, upper, measured, at } = profile(row + i);
            const m = g.c.support === 'original' ? 'granite' : g.c.support;
            g.members.push({
                x,
                y: 0,
                z,
                h: porticoHeight,
                r: lower,
                m,
                style: 'classical',
                shaftId: id,
            });
            const part = (y, h, a, b, stone) => {
                const start = g.faces.length;
                g.ring(x, z, y, a, b, h, stone, faces, true);
                for (const f of g.faces.slice(start))
                    f.strip = { width: a + b, axis: unit([f.n[2], 0, -f.n[0]]) };
                volume += (faces * Math.sin((2 * Math.PI) / faces) * h * (a * a + a * b + b * b)) / 6;
            };
            part(0, 0.37, 1.02, 1.02, 'marble');
            part(0.37, base - 0.37, 1.02, lower, 'marble');
            const sections = 8;
            const samples = Array.from({ length: sections + 1 }, (_, k) => at(k / sections));
            for (let k = 0; k < sections; k++)
                part(
                    base + (shaftLength * k) / sections,
                    shaftLength / sections,
                    samples[k],
                    samples[k + 1],
                    m,
                );
            part(base + shaftLength, 1.25, upper, 1.02, 'marble');
            part(porticoHeight - 0.22, 0.22, 1.02, 1.02, 'marble');
            geometry.push({ id, x, z, lower, upper, measured, length: shaftLength, samples });
        }
    return { geometry, volume };
}
