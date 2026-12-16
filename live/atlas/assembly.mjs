import { polar, dist } from './fabric.mjs';
import { clamp, TAU } from './catalog.mjs';
// These interventions are confined to Living. The reference shell stays immutable.
// Added members have finite acoustic faces. Each grows out of an existing support.
export function assemble(g) {
    const { id, growth } = g.c,
        { w, h, o } = g.params;
    const segments = [];
    const add = (a, b, thickness, m, label) => segments.push({ a, b, thickness, m, label });
    if (id === 'rome' || id === 'york') {
        const rot = id === 'rome',
            R = rot ? 21.65 * w : (6.95 * w) / (2 * Math.tan(Math.PI / 8)),
            H = rot ? 21.65 : 14.6,
            rise = (rot ? R : 5.7) * h,
            n = rot ? 28 : 16;
        for (let j = 0; j < n; j++) {
            const t = ((j + 0.5) * TAU) / n;
            const curve = (p) => {
                const a = rot ? Math.acos((4.45 * o + 0.23) / R) * p : 0;
                const r = rot ? R * Math.cos(a) : R * (1 - p);
                const y = H + (rot ? Math.sin(a) : p * (2 - p)) * rise;
                return polar(r, t, y - (rot ? 0.42 : 0.29));
            };
            segments.push({
                curve,
                a: curve(0),
                b: curve(1),
                m: rot ? 'trim' : 'cedar',
                thickness: rot ? 0.24 : 0.13,
                label: 'meridian',
            });
        }
    } else if (id === 'epidaurus') {
        // Lower and upper banks gain a sequence of supported stone steps, with no overhead enclosure.
        const rise = 0.337 * h,
            step = 0.825 * w;
        for (let i = 0; i < 32; i++) {
            const t = Math.PI - 0.595 * Math.PI + ((i + 0.5) / 32) * 1.19 * Math.PI;
            const p = (j) => polar(11.2 + (j + 0.5) * step + 1.9, t, (j + 1) * rise + 0.06);
            add(p(34), p(54), 0.14, 'trim', 'stair cheek');
        }
    } else if (id === 'kanheri') {
        for (let i = 0; i < 15; i++) {
            const z = -12.8 + 6.075 * w + ((25.6 - 6.075 * w) * (i + 0.5)) / 15;
            const curve = (t) => [
                (6.075 * w - 0.19) * Math.cos(t * Math.PI),
                6.38 + (4.16 * h - 0.27) * Math.sin(t * Math.PI),
                z,
            ];
            segments.push({
                curve,
                a: curve(0),
                b: curve(1),
                thickness: 0.116,
                m: 'wood',
                label: 'cavity rib',
            });
        }
    } else {
        const available = g.members.filter((m) => !m.y && m.h > 2.9),
            limit = g.c.id === 'karnak' ? 15 : 10;
        const registered = new Set();
        for (const [i, m] of available.entries()) {
            const near = available
                .map((p, j) => ({ j, p, d: Math.hypot(p.x - m.x, p.z - m.z) }))
                .filter(
                    (q) =>
                        q.d > 1.5 &&
                        q.d < limit &&
                        Math.abs(m.h - q.p.h) < 0.2 &&
                        (Math.abs(q.p.x - m.x) < 0.02 || Math.abs(q.p.z - m.z) < 0.02),
                );
            near.sort((a, b) => a.d - b.d);
            for (const { p, j, d } of near.slice(0, 2)) {
                const token = [Math.min(i, j), Math.max(i, j)].join('/');
                if (registered.has(token)) continue;
                registered.add(token);
                const y = m.h - 0.15,
                    r = clamp(m.r * 0.42, 0.08, 0.3),
                    lift = clamp(d * 0.18, 0.25, Math.max(0.28, m.h - 2.55));
                const start = [m.x, y - lift, m.z],
                    stop = [p.x, y - lift, p.z],
                    middle = [(m.x + p.x) / 2, y, (m.z + p.z) / 2];
                const mat = g.kind === 'timber' ? 'cedar' : g.trim;
                add(start, middle, r, mat, 'brace');
                add(stop, middle, r, mat, 'brace');
            }
        }
    }
    const S = g.source();
    segments.sort((a, b) => dist(a.a, S) - dist(b.a, S));
    for (let i = 0; i < segments.length; i++) {
        const item = segments[i],
            progress = clamp((growth - (i / segments.length) * 0.84) / 0.16);
        if (progress < 0.012) continue;
        const { curve, a, b, thickness, m } = item;
        if (curve)
            for (let j = 0; j < 12; j++)
                g.beam(
                    curve((progress * j) / 12),
                    curve((progress * (j + 1)) / 12),
                    thickness,
                    m,
                    true,
                );
        else
            g.beam(
                a,
                a.map((v, k) => v + (b[k] - v) * progress),
                thickness,
                m,
                true,
            );
    }
    g.assembly = {
        total: segments.length,
        complete: segments.filter((_, i) => growth >= 0.16 + (i / segments.length) * 0.84).length,
        kind: segments[0]?.label ?? 'support',
    };
}
