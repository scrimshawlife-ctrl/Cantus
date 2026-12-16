// Energy residence (seconds of stored energy per unit impulse). This is
// the integral over all space and time, not a local decay slope or flight
// time. Both methods use a point source at a proposed microphone position.
import { air, alpha, scatter, cast } from './paths.mjs';
import { add, mul, sub, dot, unit } from './fabric.mjs';
import { rand32 } from './catalog.mjs';

// Solve -Aᵀ r = 1, where the column generator A acts on stored energies.
// This calculation never calls the time stepper or the decay estimator.
export function residence({ loss, transfer, V }) {
    const n = V.length;
    const a = loss.map((v, i) => [...V.map((_, j) => (i === j ? v : 0)), 1]);
    for (const { a: i, b: j, K } of transfer) {
        for (const [x, y] of [
            [i, j],
            [j, i],
        ]) {
            a[x][x] += K / V[x];
            a[x][y] -= K / V[x];
        }
    }
    for (let i = 0; i < n; i++) {
        const pivot = a[i][i];
        if (!(pivot > 1e-14)) throw Error('No finite residence time');
        for (let j = i; j <= n; j++) a[i][j] /= pivot;
        for (let k = 0; k < n; k++)
            if (k !== i) {
                const f = a[k][i];
                for (let j = i; j <= n; j++) a[k][j] -= f * a[i][j];
            }
    }
    return a.map((row) => row[n]);
}

// Independently integrate path survival with continuous air absorption.
// The last free segment lies somewhere between the final surface and the
// outer mesh box. Show both conventions without selecting a preferred one.
export function rayResidence(g, S, count = 1024, seed = 471, band = 2) {
    const { speed, db } = air(g.c),
        k = (db[band] * Math.LN10) / 10,
        random = rand32(seed);
    const sphere = () => {
        const y = 2 * random() - 1,
            a = 2 * Math.PI * random(),
            r = Math.sqrt(1 - y * y);
        return [r * Math.sin(a), y, r * Math.cos(a)];
    };
    const vertices = g.faces.flatMap((f) => f.p);
    const box = S.map((_, i) => {
        const coords = vertices.map((v) => v[i]);
        return [Math.min(...coords), Math.max(...coords)];
    });
    const area = (d) => (k > 0 ? -Math.expm1(-k * d) / (k * speed) : d / speed);
    let mean = 0,
        upper = 0,
        squares = 0,
        cap = 0,
        escapes = 0;
    for (let ray = 0; ray < count; ray++) {
        let p = S,
            d = sphere(),
            power = 1,
            time = 0,
            end = 0;
        for (let j = 0; j < 1024 && power > 1e-6; j++) {
            const reach = 3 * g.scale;
            const h = cast(g, p, add(p, mul(d, reach)));
            if (!h) {
                const limit = Math.min(
                    ...d.map((v, i) =>
                        Math.abs(v) < 1e-12 ? Infinity : (box[i][v > 0 ? 1 : 0] - p[i]) / v,
                    ),
                );
                end = power * area(Math.max(0, limit));
                escapes++;
                power = 0;
                break;
            }
            const distance = h.t * reach;
            time += power * area(distance);
            power *= (1 - alpha(g, h.face.m, band)) * Math.exp(-k * distance);
            const n = dot(h.face.n, d) < 0 ? h.face.n : mul(h.face.n, -1);
            d =
                random() < scatter(h.face.m, band)
                    ? unit(add(n, sphere()))
                    : sub(d, mul(n, 2 * dot(n, d)));
            p = add(h.point, mul(n, 0.0003));
        }
        cap += power;
        mean += time;
        upper += time + end;
        squares += time * time;
    }
    return {
        count,
        seed,
        escapes,
        short: mean / count,
        long: upper / count,
        sem: Math.sqrt(Math.max(0, squares / count - (mean / count) ** 2) / (count - 1)),
        remaining: cap / count,
    };
}
