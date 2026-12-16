import assert from 'node:assert/strict';
import test from 'node:test';
import {
    materials as metals,
    simplySupported,
    defaults,
    laboratory,
    response,
    plateProperties,
    spectrum,
    slots,
} from '../maker/plate.mjs';
import { audioSpectrum } from '../maker/input.mjs';
import { families, designDefaults, generate } from '../maker/building.mjs';
import { sections, sheet, dxf, cut } from '../maker/drawings.mjs';

const near = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);
test('Simply supported plate reproduces four published BE39 frequencies and scaling laws', () => {
    const { frequency } = simplySupported(4.5, 3, 0.02, { E: 30e9, rho: 8000, nu: 0.3 });
    for (const [m, n, hz] of [
        [1, 1, 2.955],
        [2, 1, 5.682],
        [1, 2, 9.091],
        [3, 1, 10.228],
    ])
        near(frequency(m, n), hz, 0.00051);
    const q = plateProperties(defaults),
        f = q.frequency(1, 1);
    near(f, 37.82568545);
    near(plateProperties({ ...defaults, mm: 4 }).frequency(1, 1), 2 * f);
    near(simplySupported(1.2, 0.9, 0.002, metals.aluminium).frequency(1, 1), f / 4);
    assert.throws(() => plateProperties({ ...defaults, mm: 0 }));
});
test('Plate boundaries are fixed, centre force suppresses even modes, modal truncation converges', () => {
    const plate = { ...defaults, u: 0.5, v: 0.5 },
        drive = laboratory(235);
    const r = response(plate, drive),
        fine = response(plate, drive, 36);
    for (let i = 0; i <= 96; i++)
        for (const [a, b] of [
            [0, i],
            [96, i],
            [i, 0],
            [i, 96],
        ])
            assert.equal(r.at(a / 96, b / 96), 0);
    assert(r.summary.top.every((t) => t.n % 2 && t.m % 2));
    const diff = Math.max(...r.field.map((v, i) => Math.abs(v - fine.field[i])));
    assert(diff < 0.01, 'Maximum field difference ' + diff);
    assert.throws(() => response(plate, laboratory(1e6)));
    const flipped = response({ ...plate, u: 0.3 }, drive),
        mirror = response({ ...plate, u: 0.7 }, drive);
    near(flipped.at(0.24, 0.72), mirror.at(0.76, 0.72));
});
test('An out-of-phase pair retains the test frequency and silent files fail', async () => {
    const tone = Float32Array.from(
        { length: 24000 },
        (_, i) => 0.2 * Math.sin((2 * Math.PI * i * 231) / 24000),
    );
    const result = await audioSpectrum([tone, tone.map((q) => -q)], 24000);
    near(result.entries[0].hz, 231, 0.51);
    assert(result.entries[0].frames.reduce((a, b) => a + b, 0) > 0.9);
    await assert.rejects(() => audioSpectrum([new Float32Array(24000)], 24000), /No measurable/);
});
test('The time profile affects geometry even when the integrated spectrum is identical', () => {
    const ordered = (reverse) =>
        response(
            defaults,
            spectrum(
                'Recording',
                2,
                [210, 510].map((hz, i) => [
                    hz,
                    Array.from({ length: slots }, (_, j) =>
                        Number(j < slots / 2 === (Boolean(i) === reverse)),
                    ),
                ]),
            ),
        );
    const a = ordered(false),
        b = ordered(true);
    assert.deepEqual(a.field, b.field);
    assert.notDeepEqual(generate(a, designDefaults).rules.rows, generate(b, designDefaults).rules.rows);
});
test('Every building has a response-dependent mesh, full scale cuts and deterministic outputs', () => {
    const drive = laboratory(),
        a = response(defaults, drive),
        b = response(defaults, laboratory(118));
    assert.equal(families.length, 13);
    for (const { id } of families) {
        const c = { ...designDefaults, id };
        const m = generate(a, c),
            v = sections(m),
            other = generate(b, c);
        near(m.bounds.size[0], c.span, 1e-4);
        assert.equal(
            Object.values(m.buffers).every((a) => a.length % 9 === 0 && a.every(Number.isFinite)),
            true,
        );
        assert(
            Object.entries(m.buffers).some(([key, buf]) =>
                buf.some((p, i) => Math.abs(p - other.buffers[key]?.[i]) > 0.001),
            ),
            id,
        );
        if (m.rules.xGrid)
            for (const x of [m.rules.xGrid, m.rules.zGrid]) {
                assert.equal(x[0], 0);
                assert.equal(x.at(-1), 1);
                assert(x.every((y, i) => !i || y > x[i - 1]));
            }
        for (const view of v) {
            assert(
                view.lines.some((q) => q.layer.startsWith('CUT_')),
                id + ' ' + view.name,
            );
            const text = dxf(view);
            assert(!/NaN|Infinity/.test(text));
            assert(text.includes('$INSUNITS\r\n70\r\n4'));
            assert.equal(text.split('\r\nLINE\r\n').length - 1, view.lines.length);
        }
        const s = sheet(m, v, a, c, defaults, drive);
        assert(!/NaN|Infinity|undefined/.test(s));
        assert.match(s, /594mm/);
        if (id === 'hall') {
            assert.equal(m.members.length, 16);
            assert.deepEqual(generate(a, c).buffers, m.buffers);
            assert(m.rules.rows.every((q) => q.x[1] - q.x[0] > 8));
            assert.notDeepEqual(m.rules.rows, generate(a, { ...c, target: 'active' }).rules.rows);
        }
    }
});
test('Cut coordinates interpolate the triangles, with no duplicate on an exactly coincident vertex', () => {
    const lines = cut({ test: [0, 0, 0, 2, 2, 0, 0, 2, 4] }, 1, 1, (x, y, z) => [x, z]);
    assert.deepEqual(lines, [{ layer: 'CUT_test', a: [1, 0], b: [0, 2] }]);
    assert.equal(cut({ test: [0, 0, 0, 2, 2, 0, 0, 2, 4] }, 1, 0, (x, y, z) => [x, z]).length, 0);
});
