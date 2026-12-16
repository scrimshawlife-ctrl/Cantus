import { materials, seq } from './catalog.mjs';
// Small, real symmetric eigenproblem for a shear tower with lumped floor masses.
// Jacobi rotations annihilate the largest off-diagonal remaining term.
export function symmetricModes(matrix) {
    const a = matrix.map((row) => row.slice()),
        n = a.length;
    const vectors = seq(n).map((i) => seq(n).map((j) => Number(i === j)));
    for (let sweep = 0; sweep < 100 * n * n; sweep++) {
        let p = 0,
            q = 1,
            max = 0;
        for (let i = 0; i < n; i++)
            for (let j = i + 1; j < n; j++)
                if (Math.abs(a[i][j]) > max) {
                    p = i;
                    q = j;
                    max = Math.abs(a[i][j]);
                }
        if (max < 1e-13)
            return a
                .map((row, i) => ({ value: row[i], vector: vectors.map((v) => v[i]) }))
                .sort((x, y) => x.value - y.value);
        const phi = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
        const c = Math.cos(phi),
            s = Math.sin(phi);
        for (const v of vectors) {
            const x = v[p],
                y = v[q];
            v[p] = c * x - s * y;
            v[q] = s * x + c * y;
        }
        const x = a[p][p],
            y = a[q][q],
            v = a[p][q];
        a[p][p] = c * c * x - 2 * c * s * v + s * s * y;
        a[q][q] = s * s * x + 2 * c * s * v + c * c * y;
        a[p][q] = a[q][p] = 0;
        for (let j = 0; j < n; j++)
            if (j !== p && j !== q) {
                const u = a[j][p],
                    w = a[j][q];
                a[j][p] = a[p][j] = c * u - s * w;
                a[j][q] = a[q][j] = s * u + c * w;
            }
    }
    throw Error('Unresolved vibration modes');
}
export const eigenvalues = (matrix) => symmetricModes(matrix).map((m) => m.value);
const average = (values) => values.reduce((a, b) => a + b, 0) / values.length;
const dot = (u, v) => u.reduce((s, x, i) => s + x * v[i], 0);
export const mac = (u, v) => dot(u, v) ** 2 / (dot(u, u) * dot(v, v));

// Horizontal compliance under unit loads at floors i and j. Integrate the
// product of unit bending moments and the product of unit shear forces.
// Ratios remove the overall stiffness scale. Floor weights stand in for
// masses because gravitational acceleration cancels in all period ratios.
export function tierModes({ core, tiers }, weights, beta) {
    const z = tiers.map((v) => v / tiers.at(-1));
    const C = seq(5).map((i) =>
        seq(5).map((j) => {
            let sum = 0;
            for (let k = 0; k <= Math.min(i, j); k++) {
                const a = z[k],
                    d = z[k + 1] - a,
                    x = z[i + 1] - a,
                    y = z[j + 1] - a,
                    area = (core[k] / core[0]) ** 2;
                sum += d / area + (beta * d * (x * y - ((x + y) * d) / 2 + (d * d) / 3)) / area ** 2;
            }
            return Math.sqrt(weights[i] * weights[j]) * sum;
        }),
    );
    const modes = symmetricModes(C).reverse();
    return modes.map(({ value, vector }) => ({
        period: 1.11 * Math.sqrt(value / modes[0].value),
        shape: vector.map((x, i) => x / Math.sqrt(weights[i])),
    }));
}
export function towerStudy(geometry, centreWeight = 0) {
    // JTCCM Table 3, equivalent tower weights in kN. The separately listed
    // central post and finial are not assumed rigidly attached in the base case.
    const weights = [876, 691, 589, 488, 422 + centreWeight];
    let lo = 0,
        hi = 10000;
    const trial = (beta) => tierModes(geometry, weights, beta);
    const target = 0.42;
    if (trial(lo)[1].period < target || trial(hi)[1].period > target)
        throw Error('Second period outside shear–bending family');
    for (let n = 0; n < 46; n++) {
        const beta = (lo + hi) / 2;
        if (trial(beta)[1].period > target) lo = beta;
        else hi = beta;
    }
    const model = trial(hi);
    // Nabunken 1999 p. 35 Fig. 4, lower group, grey points. Approximate
    // horizontal offsets from each zero line at five instrument levels.
    const measured = [
        [9, 24, 34, 57, 86],
        [-8, -46, -84, -12, 80],
        [-24, 85, 6, -49, -37],
    ];
    const shapes = measured.map((m, i) => {
        const v = model[i].shape;
        const peak = (a) => Math.max(...a.map(Math.abs));
        const sign = Math.sign(dot(m, v)) || 1;
        // Extremes from every combination of ±3 px digitisation offsets.
        const edge = seq(32).map((bits) =>
            mac(
                v,
                m.map((x, j) => x + (bits & (1 << j) ? 3 : -3)),
            ),
        );
        return {
            frequency: [0.9, 2.5, 4.2][i],
            pixels: m,
            measured: m.map((x) => x / peak(m)),
            predicted: v.map((x) => (sign * x) / peak(v)),
            mac: mac(m, v),
            offsetRange: [Math.min(...edge), Math.max(...edge)],
        };
    });
    return { weights, centreWeight, beta: hi, periods: model.map((x) => x.period), shapes };
}

// Quasi-static tapered cantilever compliance and inertia for unit motion
// at the top. Treat the entablature as a rigid translating beam. End
// supports carry half of each adjacent contracted bay. Corner return
// stiffness is unknown, so bracket free and equal-stiffness returns.
export function colonnade(g) {
    const columns = g.members.filter((x) => x.style === 'doric' && x.h > 10);
    const { rho, E } = materials[columns[0].m],
        { h, r } = columns[0];
    const n = 256,
        dz = h / n;
    let compliance = 0;
    const curvature = seq(n).map((i) => {
        const z = (i + 0.5) * dz,
            R = r * (1 - (0.21 * z) / h),
            I = (Math.PI * R ** 4) / 4;
        const k = (h - z) / (E * I);
        compliance += k * (h - z) * dz;
        return { k, R };
    });
    let drift = 0,
        slope = 0,
        inertia = 0;
    for (const { k, R } of curvature) {
        const mid = drift + 0.5 * dz * slope + (k * dz * dz) / 8;
        inertia += rho * Math.PI * R ** 2 * dz * (mid / compliance) ** 2;
        drift += slope * dz + (k * dz * dz) / 2;
        slope += k * dz;
    }
    function side(axis, edge, sign) {
        const outer = Math.max(...columns.map((c) => sign * c[edge]));
        const x = columns
            .filter((c) => Math.abs(sign * c[edge] - outer) < 0.00001)
            .map((c) => c[axis])
            .sort((a, b) => a - b);
        const lengths = x.slice(1).map((v, i) => v - x[i]);
        const tributary = x.map((_, i) => ((lengths[i - 1] || 0) + (lengths[i] || 0)) / 2);
        const mass = tributary.reduce((m, L) => m + inertia + L * rho * 3.295 * 1.9, 0);
        const hz = [0, 1].map(
            (ret) => Math.sqrt((x.length + 2 * ret) / (mass * compliance)) / (2 * Math.PI),
        );
        return { lengths, tributary, mass, hz };
    }
    return {
        compliance,
        inertia,
        west: side('x', 'z', -1),
        east: side('x', 'z', 1),
        north: side('z', 'x', 1),
    };
}

// Equal path length, so fit transit time (slowness), not arithmetic speed.
export function stoneStudy(lines, rho, factor) {
    const samples = lines.flat();
    const time = (v) => 100 / v; // 100 mm, km/s = mm/µs
    const fittedUs = average(samples.map(time)),
        speed = 100 / fittedUs;
    const blocks = [
        ['M1-3577', [1.2, 1.3, 1.35, 1.45, 1.3, 1.35, 1.45, 1.5, 1.3, 1.2, 1.1, 1]],
        ['M2-3502', [1.25, 1, 0.75, 0.6, 0.45, 0.3, 0.2, 0.15, 0.1]],
        ['M3-3553', [1.2, 1, 0.8, 0.6, 0.45, 0.9, 0.75, 0.6, 0.45, 0.3]],
    ];
    const specimens = blocks.map(([block, values]) => ({
        block,
        values,
        meanUs: average(values.map(time)),
        maeUs: average(values.map((v) => Math.abs(time(v) - fittedUs))),
        biasUs: fittedUs - average(values.map(time)),
    }));
    return {
        samples,
        fittedUs,
        speed,
        modulusGPa: (rho * factor * speed ** 2) / 1000,
        specimens,
        crack: [0.2, 0.15, 0.1, 0.08, 0.05, 0.03, 0.02, 0.01, 0],
    };
}

export function pagoda({ core, tiers, roofs }, fundamental = 1.11) {
    const m = roofs.map((v) => v * v);
    const k = core.map((v, i) => (v * v) / (tiers[i + 1] - tiers[i]) ** 3);
    const matrix = seq(5).map((i) =>
        seq(5).map((j) => {
            const stiffness =
                i === j ? k[i] + (k[i + 1] || 0) : Math.abs(i - j) === 1 ? -k[Math.max(i, j)] : 0;
            return stiffness / Math.sqrt(m[i] * m[j]);
        }),
    );
    const modes = eigenvalues(matrix);
    return modes.map((v) => fundamental * Math.sqrt(modes[0] / v));
}
// 17th Geological Society of Greece congress (2025), Table 2. E0
// inferred from ultrasonic measurements of ancient Pentelic specimens.
// kN/m³ is unit weight. Use the authors' stated 2710–2720 kg/m³ here.
// A local dynamic modulus does not set airborne absorption or joint stiffness.
export function marbleStudy(referenceHz) {
    const axes = {
        normal: [
            [10.2, 15.45],
            [8.26, 14.8],
            [9.78, 12.67],
            [5.55, 15.28],
            [7.78, 8.32],
            [9.34, 11.76],
            [7.47, 13.47],
        ],
        parallel: [
            [15.76, 19.44],
            [14.17, 26.49],
            [27.61, 29.76],
            [11.43, 22.47],
        ],
    };
    const intervals = {};
    for (const [axis, ranges] of Object.entries(axes)) {
        const span = [Math.min(...ranges.flat()), Math.max(...ranges.flat())];
        const hz = span.map(
            (e, i) =>
                referenceHz *
                Math.sqrt((((e * 1e9) / materials.marble.E) * materials.marble.rho) / [2720, 2710][i]),
        );
        intervals[axis] = { ranges, span, hz };
    }
    return intervals;
}
export function structureCheck(g) {
    const row = (label, unit, predicted, observed, role) => ({
        label,
        unit,
        predicted,
        observed,
        role,
    });
    if (g.c.id === 'nara') {
        const tower = towerStudy(g.pagoda),
            heavy = towerStudy(g.pagoda, 112);
        return {
            method: 'Five equivalent floor weights. Shear and bending compliance fit the first two periods. Compare the third period and three floor shapes retrospectively. MAC is squared shape correlation without subtracting a mean. A perfect shape scores 1. Central post coupling remains unknown.',
            tower,
            heavy,
            legacy: pagoda(g.pagoda),
            rows: [
                ...[1.11, 0.42, 0.24].map((v, i) =>
                    row('Mode ' + (i + 1), 's', tower.periods[i], v, i < 2 ? 'fit' : 'higher mode'),
                ),
                ...tower.shapes.map((s, i) =>
                    row('Shape ' + (i + 1), 'MAC', s.mac, 1, 'ideal agreement'),
                ),
            ],
        };
    }
    if (g.c.id === 'athens') {
        const frame = colonnade(g),
            rigid = frame.west.hz[0];
        const factors = [3.3, 2.4].map((v) => (v / rigid) ** 2);
        const transfer = (key, i, ret = 0) => frame[key].hz[ret] * Math.sqrt(factors[i]);
        return {
            method: 'Tapered Doric shafts carry a rigid translating entablature. West peaks set two stiffness factors. East and north reuse those factors with their own bay widths and column counts. North transverse motion had no clear peak. Corner restraint and drum joints remain uncertain.',
            frame,
            factors,
            rigidHz: rigid,
            marble: marbleStudy(rigid),
            opening: g.perimeterOpening,
            restrained: [transfer('east', 0, 1), transfer('east', 1, 1), transfer('north', 0, 1)],
            rows: [
                row('West in plane', 'Hz', transfer('west', 0), 3.3, 'fit'),
                row('West transverse', 'Hz', transfer('west', 1), 2.4, 'fit'),
                row('East in plane', 'Hz', transfer('east', 0), 3.7, 'transfer'),
                row('East transverse', 'Hz', transfer('east', 1), 2.7, 'transfer'),
                row('North in plane', 'Hz', transfer('north', 0), 3.7, 'transfer'),
            ],
        };
    }
    if (g.c.id === 'karnak') {
        const { E, rho } = materials[g.skin],
            nu = 0.23;
        const factor = ((1 + nu) * (1 - 2 * nu)) / (1 - nu);
        const speed = Math.sqrt(E / (rho * factor)) / 1000;
        const lines = [
            [1.4, 1.45, 1.55, 1.6],
            [1.6, 1.5, 1.4, 1.3, 1.2, 1.1],
            [0.9, 0.8, 0.6, 0.45, 0.3, 0.2],
        ];
        const values = lines.flat(),
            stone = stoneStudy(lines, rho, factor);
        return {
            method: 'P-wave speed for an isotropic solid, assumed Poisson ratio 0.23. Compare the nominal intact stone prior with direct 10 cm paths on weathered Karnak block M1-3615. L1–L3 are different lines on one loose block. The inferred dynamic moduli are a sensitivity range, never assigned to the standing columns.',
            stone,
            // Separate temple within the Karnak complex. Sensitivity only.
            proxy: {
                density: [1500, 1870],
                porosity: [0.18, 0.25],
                modulus: [1500, 1870].map((v) => (stone.modulusGPa * v) / rho),
            },
            dynamicGPa: [Math.min(...values), Math.max(...values)].map(
                (v) => (rho * v * v * factor) / 1000,
            ),
            rows: [
                ...lines.map((line, i) =>
                    row(
                        'Block L' + (i + 1),
                        'km/s',
                        speed,
                        line.reduce((a, b) => a + b) / line.length,
                        'different fabric',
                    ),
                ),
                ...stone.specimens.map((s) =>
                    row(s.block, 'µs', stone.fittedUs, s.meanUs, 'transfer · 10 cm'),
                ),
            ],
        };
    }
    return null;
}
