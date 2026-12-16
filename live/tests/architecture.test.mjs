import assert from 'node:assert/strict';
import test from 'node:test';
import { places, bands, settings, materials, rand32 } from '../atlas/catalog.mjs';
import { build } from '../atlas/buildings.mjs';
import { Fabric, dist } from '../atlas/fabric.mjs';
import { paths, trace, air, cast } from '../atlas/paths.mjs';
import {
    advance,
    coefficients,
    evaluate,
    calibrate,
    analyzeImpulse,
    descriptors,
} from '../atlas/decay.mjs';
import { responseAt, mechanics, initialMemory, evolve, optimize } from '../atlas/design.mjs';
import { impulse } from '../atlas/kernel.mjs';
import { wave } from '../atlas/wave.mjs';
import { microphones } from '../atlas/york.mjs';
import { octave } from '../atlas/octave.mjs';
import { createHash } from 'node:crypto';
const close = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) < t, a + ' != ' + b);
const finite = (x) => Number.isFinite(x);
const wallBox = () => {
    const g = new Fabric({ id: 'york' }, false);
    g.rect(10, 10);
    g.cell('Chamber', 500);
    g.floor(0, 0, 10, 10);
    g.plane(0, 0, 10, 10, 5, 'stone', 'roof');
    for (const s of [-5, 5]) {
        g.wall([-5, s], [5, s], 0, 5);
        g.wall([s, -5], [s, 5], 0, 5);
    }
    return g;
};
test('all families produce distinct walkable masks, surfaces, volumes and responses', () => {
    const hashes = new Set(),
        impacts = new Set();
    for (const { id } of places) {
        const g = build({ id });
        assert.ok(g.members.length || id === 'epidaurus');
        for (const v of Object.values(g.buffers)) {
            assert.equal(v.length % 9, 0);
            assert.ok(v.every(finite));
        }
        for (const f of g.faces) {
            assert.ok(f.area > 0 && materials[f.m]);
            close(Math.hypot(...f.n), 1);
        }
        for (const q of g.cells) assert(q.volume > 0 && q.loss >= 0);
        const mask = [];
        for (let x = -72; x < 72; x += 0.5)
            for (let z = -72; z < 72; z += 0.5) mask.push(Number(g.walkable(x, z)));
        hashes.add(createHash('sha256').update(Buffer.from(mask)).digest('hex'));
        for (let i = 0; i < 3; i++) {
            const p = g.pose(i);
            assert(g.walkable(p.x, p.z));
            const r = evaluate(g, p);
            assert(r.response.every((q) => finite(q.energy) && q.energy >= 0));
            if (i === 0) impacts.add(r.response[2].energy.toPrecision(6));
        }
    }
    assert.equal(hashes.size, 12);
    assert.equal(impacts.size, 12);
});
test('edits, living phases and historical alternatives keep all stations clear', () => {
    for (const { id } of places)
        for (const mode of ['reference', 'hypothesis', 'custom', 'living'])
            for (const p of [-1, 1]) {
                const g = build(
                    {
                        mode,
                        id,
                        growth: p > 0 ? 1 : 0,
                        width: 1 + p * 0.2,
                        rise: 1 + p * 0.26,
                        door: p > 0 ? 1 : 0,
                        opening: 1 - p * 0.45,
                    },
                    false,
                );
                assert.equal(g.stations.length, 3);
                assert(g.stations.every((s) => g.walkable(s.x, s.z)));
            }
});
test('recorded hierarchy, octagonal centre, raked seats and true sky aperture', () => {
    const k = build({ id: 'karnak' }, false);
    assert.equal(k.members.length, 134);
    assert.equal(k.members.filter((c) => c.h >= 20).length, 12);
    const a = build({ id: 'athens' }, false);
    assert.equal(a.members.filter((c) => c.h === 10.433).length, 46);
    const y = build({ id: 'york' }, false);
    assert(y.walkable(0, 0));
    assert(microphones.every((p) => y.walkable(p.x, p.z)));
    const r = build({ id: 'rome' }, false);
    assert.equal(cast(r, [0, 1, 0], [0, 70, 0]), null);
    assert(cast(build({ id: 'rome', mode: 'hypothesis' }, false), [0, 1, 0], [0, 70, 0]));
    const t = build({ id: 'epidaurus' }, false);
    assert(t.ground(0, -48) > t.ground(0, -23));
    assert.equal(t.faces.filter((f) => f.role === 'riser').length, 55 * 48);
    const v = build({ id: 'hampi' }, false);
    assert.equal(cast(v, [0, 2, 0], [55, 2, 0]), null);
});
test('finite image paths agree with analytic distances and reciprocal exchange', () => {
    const g = wallBox(),
        S = [-1, 1.5, 0],
        L = [2, 1.5, 0],
        r = paths(g, S, L),
        rev = paths(g, L, S);
    const single = r.events.filter((e) => !e.first && e.hit);
    assert.equal(single.length, 6);
    close(single[0].length, Math.sqrt(18));
    close(r.events[0].delay, 3 / air(g.c).speed, 1e-8);
    assert(r.events.some((e) => e.first));
    assert.equal(r.events.length, rev.events.length);
    for (let j = 0; j < r.events.length; j++) close(r.events[j].length, rev.events[j].length);
    assert(air(settings({ temp: 30 })).speed > air(settings({ temp: 10 })).speed);
});
test('a closed door removes all cross-portal energy and blocks the moving body', () => {
    for (const id of ['york', 'rome', 'cordoba', 'athens']) {
        const station = id === 'athens' ? 1 : 2,
            source = id === 'york' ? 1 : 0;
        const f = (door) => build({ id, source, station, mode: 'custom', door }, false);
        const shut = evaluate(f(0)),
            open = evaluate(f(1));
        assert(open.route.visible, id);
        assert(!shut.route.visible, id);
        assert.equal(shut.route.events.length, 0, id);
        assert.equal(shut.response[2].energy, 0, id);
    }
    const g = build({ id: 'york', mode: 'custom', door: 0 }, false),
        p = g.pose(1);
    g.move(p, 0, 30);
    assert.equal(g.zone(p.x, p.z), 0);
});
test('coupling conserves energy without loss, never gains energy when passive', () => {
    const g = build({ id: 'pattadakal' }, false),
        cf = coefficients(g, 2),
        v = new Float64Array([0, 1, 0, 0, 0]);
    const sum = () => v.reduce((x, y) => x + y, 0);
    advance(v, { ...cf, loss: cf.loss.map(() => 0) }, 0.5);
    close(sum(), 1);
    assert(v.every((x) => x > 0));
    const prev = sum();
    advance(v, cf, 0.4);
    assert(sum() < prev && v.every((x) => x >= 0));
    const rays = trace(g, g.source(), 256, 8);
    for (let j = 0; j < 6; j++) close(rays.escaped[j] + rays.loss[j] + rays.residual[j], 1);
});
test('3D pressure field obeys the Courant bound, time of flight and reciprocity', () => {
    const g = wallBox(),
        S = [-2, 1.4, 0],
        L = [2, 1.4, 0],
        opt = { duration: 0.08, cells: 80000, dx: 0.24 },
        a = wave(g, S, L, opt),
        b = wave(g, L, S, opt);
    assert(a.cfl < 1 / Math.sqrt(3));
    assert(a.signal.every(finite));
    assert(a.peak > 0 && a.peak < 1);
    close(a.arrival, dist(S, L) / air(g.c).speed, 0.003);
    assert.equal(a.N, b.N);
    for (let i = 0; i < a.signal.length; i++) close(a.signal[i], b.signal[i], 0.00001);
    const sealed = wallBox();
    sealed.wall([0, -5], [0, 5], 0, 5);
    assert.equal(wave(sealed, S, L, opt).peak, 0);
});
test('decay fits and recorder calibration exclude insufficient range', () => {
    const h = Float64Array.from({ length: 3000 }, (_, i) => 10 ** ((-6 * i * 0.001) / 1.5));
    close(descriptors(h, 0.001).t30, 1.5, 0.005);
    assert.equal(descriptors(h, 0.001, 37).t30, null);
    assert.throws(() => analyzeImpulse(new Float32Array(16000), 16000), /silent/);
    const random = rand32(5),
        r = Float32Array.from({ length: 96000 }, (_, i) => (random() - 0.5) * 10 ** ((-3 * i) / 48000));
    const response = analyzeImpulse(r, 48000);
    close(response.t30[3], 1, 0.07);
    for (const f of bands) assert(octave(r.subarray(0, 5000), 48000, f).every(finite));
});
test('measured averages fit only documented rooms and rendered tails are stable', () => {
    for (const id of ['pattadakal', 'york']) {
        const g = build({ id }, false),
            p = g.pose(),
            fit = calibrate(g, p);
        for (let j = 0; j < 6; j++) close(fit.after[j], fit.target[j], 0.02);
        const result = evaluate(g, p, fit, true),
            a = impulse(result, p.yaw, 48000, 1),
            b = impulse(result, p.yaw, 48000, 1);
        assert.deepEqual(a.channels, b.channels);
        assert(a.channels.every((v) => v.every(finite)));
        const measured = analyzeImpulse(a.channels[0], 48000);
        close(measured.t30[2], fit.target[2], 0.43);
    }
    const h = build({ id: 'hampi' }, false);
    assert.throws(() => calibrate(h, h.pose()), /measured response/);
});
test('member compliance is material-specific and falls away from resonance', () => {
    const modes = new Set();
    for (const id of ['kanheri', 'rome', 'epidaurus', 'nara']) {
        const s = mechanics(build({ id }, false)),
            m = s.member;
        modes.add(s.family);
        assert(responseAt(m, m.frequency) > responseAt(m, m.frequency * 3));
        assert.equal(responseAt(m, 320, 0), 0);
    }
    assert.equal(modes.size, 4);
});
test('growth is causal, energy dependent, bounded and deterministic', () => {
    function run(type, rms) {
        const c = settings({ id: 'pattadakal', mode: 'living', station: 2, growth: 0.1 }),
            m = initialMemory(c);
        for (let i = 0; i < 18; i++) {
            const g = build({ ...c, growth: m.value }, false),
                sim = evaluate(g);
            evolve(
                c,
                m,
                { rms, bands: Array(8).fill(0.1), fundamental: 120 },
                sim,
                mechanics(g),
                0.5,
                type,
            );
        }
        return m;
    }
    const active = run('live', 0.16),
        off = run('off', 0.16),
        frozen = run('frozen', 0.16);
    assert(active.value > off.value && active.value <= 1);
    assert(Math.abs(frozen.value - active.value) > 1e-6);
    assert.deepEqual(active, run('live', 0.16));
    assert(run('live', 0).value < 0.1);
});
test('inverse design returns applicable alternatives and identifies unmet aims', () => {
    const target = { t30: 2.5, c80: 1 },
        r = optimize({ id: 'york' }, target);
    assert.equal(r.options.length, 3);
    assert(r.options[0].score < r.base.score);
    assert(r.count > 30);
    for (const p of r.options) {
        const g = build(p.cfg, false);
        assert.equal(g.c.mode, 'custom');
        assert(p.variation.length === 2);
    }
    assert.throws(() => optimize({ source: 0, station: 0 }, target), /away/);
});
test('untrusted project settings cannot introduce unsupported modes or infinite coordinates', () => {
    const c = settings({ id: 'none', width: Infinity, source: -1, mode: 'bogus', temp: 1e30 });
    assert.equal(c.id, 'pattadakal');
    assert.equal(c.width, 1);
    assert.equal(c.source, 0);
    assert.equal(c.temp, 40);
});
test('the selected construction changes member stiffness and the exposed acoustic faces', () => {
    const ref = build({ id: 'york', support: 'wood', ceiling: 'wood' }, false);
    assert.equal(ref.c.support, 'original');
    const g = build(
        { id: 'york', mode: 'custom', support: 'wood', ceiling: 'wood', finish: 'carpet' },
        false,
    );
    assert(g.members.every((m) => m.m === 'wood'));
    assert(g.faces.filter((f) => f.role === 'roof').every((f) => f.m === 'wood'));
    assert.notEqual(mechanics(g).member.frequency, mechanics(ref).member.frequency);
    assert(evaluate(g).response[4].t30 < evaluate(ref).response[4].t30);
});
test('every living grammar adds finite acoustic surfaces in the construction sequence', () => {
    for (const { id } of places) {
        const start = build({ id, mode: 'living', growth: 0.01 }, false),
            end = build({ id, mode: 'living', growth: 0.96 }, false);
        assert(end.assembly.total > 0 && end.assembly.complete > start.assembly.complete, id);
        assert(end.faces.length > start.faces.length, id);
    }
});
test('source directivity, air absorption and a moving receiver affect predicted arrivals', () => {
    const one = build({ id: 'cordoba', pattern: 'cardioid', orientation: 0 }, false);
    const two = build({ id: 'cordoba', pattern: 'cardioid', orientation: 180 }, false);
    const back = evaluate(one),
        front = evaluate(two);
    assert(front.route.events[0].gains[2] > back.route.events[0].gains[2]);
    assert(air(one.c).db[5] > air(one.c).db[2]);
    assert.notEqual(front.route.direct, evaluate(two, two.pose(2)).route.direct);
});
test('a qualified pressure response changes the audition kernel, a rejected grid does not', () => {
    const g = build({ id: 'york' }, false);
    const sim = evaluate(g, g.pose(), null, true),
        p = wave(g, sim.S, sim.L, { cells: 45000, duration: 0.38 });
    const ref = { fine: p, overlap: p.limit, qualified: true };
    const dry = impulse(sim, 0, 44100, 1),
        mix = impulse(sim, 0, 44100, 1, ref);
    assert(mix.usedWave);
    const difference = dry.channels[0].reduce((s, x, i) => s + (x - mix.channels[0][i]) ** 2, 0);
    assert(difference > 1e-10);
    assert.deepEqual(dry, impulse(sim, 0, 44100, 1, { ...ref, qualified: false }));
});
