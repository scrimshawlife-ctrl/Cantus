import assert from 'node:assert/strict';
import os from 'node:os';
import { test } from 'node:test';
import { Field, Structure, rectangularMode, roomModeFrequency } from '../fields.mjs';

const TAU = 2 * Math.PI;
const TONE = {
    rms: 0.43,
    fundamental: 132,
    centroid: 460,
    confidence: 0.98,
    sustain: 0.9,
    coherence: 0.91,
    consonance: 0.74,
    bands: [0.8, 0.6, 0.3, 0.2, 0.1, 0.1, 0.05, 0.01],
};
const ROCKS = [
    { u: 0.5, v: 0.5, w: 0.5, r: 0.18 },
    { u: 0.29, v: 0.58, w: 0.59, r: 0.1 },
];
const CONFIG = {
    profile: 'interactive',
    level: 3,
    boundary: 'reflect',
    seed: 42,
    damping: 0.25,
    sources: 2,
    phase: Math.PI / 4,
};

function close(actual, expected, tolerance) {
    assert.ok(
        Math.abs(actual - expected) <= tolerance,
        `${actual} differs from ${expected} by over ${tolerance}`,
    );
}

function run(field, ticks, features = TONE, obstacles = []) {
    for (let i = 0; i < ticks; i++) field.step(features, obstacles);
    return field;
}

function bounded(sample) {
    assert.ok(sample.pressure >= -1 && sample.pressure <= 1);
    assert.ok(sample.phase >= -Math.PI && sample.phase <= Math.PI);
    for (const key of ['energy', 'node', 'antinode', 'coherence', 'persistence']) {
        assert.ok(sample[key] >= 0 && sample[key] <= 1, `${key} was ${sample[key]}`);
    }
    assert.equal(sample.gradient.length, 3);
    assert.ok(sample.gradient.every((value) => value >= -1 && value <= 1));
}

test('rectangular pressure modes satisfy the Helmholtz relation and edge conditions', () => {
    const mode = [1, 3, 2];
    const at = [0.38, 0.28, 0.32];
    const h = 0.0005;
    const dimensions = [24, 48, 22];
    close(roomModeFrequency([0, 1, 0]), 343 / 96, 1e-14);
    for (const boundary of ['reflect', 'fixed']) {
        const evaluate = (point) => rectangularMode(mode, ...point, boundary);
        const center = evaluate(at);
        const laplacian = dimensions.reduce((sum, dimension, i) => {
            const a = at.slice(),
                b = at.slice();
            a[i] -= h;
            b[i] += h;
            return sum + (evaluate(a) + evaluate(b) - 2 * center) / (h * dimension) ** 2;
        }, 0);
        close(laplacian, -1 * ((TAU * roomModeFrequency(mode)) / 343) ** 2 * center, 2e-7);
        for (let axis = 0; axis < dimensions.length; axis++) {
            for (const edge of [0, 1]) {
                const a = at.slice(),
                    b = at.slice();
                a[axis] = edge - h;
                b[axis] = edge + h;
                if (boundary === 'reflect') close(evaluate(a), evaluate(b), 1e-13);
                else {
                    a[axis] = edge;
                    close(evaluate(a), 0, 1e-13);
                }
            }
        }
    }
});

test('level 1 is the reported mode superposition at grid points', () => {
    const field = run(new Field({ ...CONFIG, level: 1, boundary: 'fixed' }), 170);
    const [nu, nv, nw] = field.metrics.resolution;
    const point = [5 / (nu - 1), 7 / (nv - 1), 4 / (nw - 1)];
    const expected = field.modes.reduce(
        (sum, { indices, contribution }) =>
            sum + contribution * rectangularMode(indices, ...point, 'fixed'),
        0,
    );
    close(field.sample(...point).pressure, expected, 1e-7);
    for (const edge of [0, 1]) {
        close(field.sample(0.4, edge, 0.37).pressure, 0, 1e-8);
        close(field.sample(0.4, 0.63, edge).pressure, 0, 1e-8);
    }
});

test('sample gradient follows the local interpolated energy in normalized coordinates', () => {
    const field = run(new Field(CONFIG), 172);
    const position = [0.427, 0.535, 0.615];
    const measured = field.sample(...position).gradient;
    for (let i = 0; i < position.length; i++) {
        const lower = position.slice(),
            upper = position.slice();
        lower[i] -= 1e-5;
        upper[i] += 1e-5;
        const expected = ((field.sample(...upper).energy - field.sample(...lower).energy) / 2e-5) * 3.4;
        close(measured[i], Math.max(-1, Math.min(1, expected)), 1e-8);
    }
});

test('mirrored in-phase sources reinforce even modes and opposite-phase sources cancel at the midplane', () => {
    for (const level of [1, 2, 3, 4]) {
        const even = run(new Field({ ...CONFIG, level, phase: 0 }), 175);
        const odd = run(new Field({ ...CONFIG, level, phase: Math.PI }), 175);
        const point = [0.31, 0.67, 0.59];
        close(
            even.sample(...point).pressure,
            even.sample(1 - point[0], point[1], point[2]).pressure,
            3e-7,
        );
        close(
            odd.sample(...point).pressure,
            -odd.sample(1 - point[0], point[1], point[2]).pressure,
            3e-7,
        );
        close(odd.sample(0.5, 0.55, 0.5).energy, 0, 1e-12);
        assert.ok(even.sample(0.5, 0.55, 0.5).energy > 0.0001);
    }
});

// Exercise the actual stencil with manufactured eigenmodes, independent of the drive mapping.
function discreteEigenError(profile, level, boundary) {
    const field = new Field({ ...CONFIG, profile, level, boundary });
    const [n, , h] = field.metrics.resolution;
    const indices = h === 1 ? [2, 3, 0] : [2, 3, 1];
    let i = 0;
    for (let z = 0; z < h; z++) {
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++, i++) {
                const point = [x / (n - 1), y / (n - 1), h === 1 ? 0 : z / (h - 1)];
                field.wave[i] =
                    h === 1 && boundary === 'fixed'
                        ? Math.sin(Math.PI * indices[0] * point[0]) *
                          Math.sin(Math.PI * indices[1] * point[1])
                        : rectangularMode(indices, ...point, boundary);
            }
        }
    }
    const initial = field.wave.slice();
    field.previous.set(initial);
    const waveDt = 1 / 60;
    const regularizer = (TAU * 0.45 * waveDt) ** 2;
    const loss = 0.06;
    const weights = field.weights;
    const discrete = [n - 1, n - 1, Math.max(1, h - 1)].reduce(
        (sum, divisor, axis) =>
            sum + 4 * weights[axis] * Math.sin((indices[axis] * Math.PI) / (2 * divisor)) ** 2,
        0,
    );
    field.advanceWave(0, 0, loss);
    let product = 0,
        norm = 0,
        maxResidual = 0;
    for (let j = 0; j < field.wave.length; j++) {
        const expected = initial[j] * (1 - (discrete + regularizer) / (1 + loss));
        maxResidual = Math.max(maxResidual, Math.abs(field.wave[j] - expected));
        product += (initial[j] - field.wave[j]) * initial[j];
        norm += initial[j] ** 2;
    }
    assert.ok(maxResidual < 1.1e-7, `stencil eigenmode residual ${maxResidual}`);
    const measured = (((1 + loss) * product) / norm - regularizer) / waveDt ** 2;
    const continuum = (TAU * roomModeFrequency(indices, 24)) ** 2;
    return Math.abs(measured - continuum) / continuum;
}

test('centered 2D and 3D stencils match discrete eigenvalues and refine toward the continuum', (t) => {
    for (const [level, boundary] of [
        [2, 'fixed'],
        [3, 'reflect'],
    ]) {
        const errors = ['interactive', 'high', 'cinematic'].map((profile) =>
            discreteEigenError(profile, level, boundary),
        );
        assert.ok(errors[0] > 0.01 && errors[0] < 0.055);
        assert.ok(errors[1] < errors[0] * 0.55);
        assert.ok(errors[2] < errors[1] * 0.65);
        t.diagnostic(
            `L${level} ${boundary} continuum eigenvalue error ${errors.map((value) => (value * 100).toFixed(3) + '%').join(', ')}`,
        );
    }
});

test('2D is height-independent, 3D varies with height, and boundary settings affect the solution', () => {
    const plan = run(new Field({ ...CONFIG, level: 2 }), 101);
    const volume = run(new Field(CONFIG), 101);
    assert.deepEqual(plan.sample(0.6, 0.5, 0.23), plan.sample(0.6, 0.5, 0.71));
    assert.equal(plan.sample(0.6, 0.5, 0.71).gradient[2], 0);
    const low = volume.slice(0.23),
        high = volume.slice(0.71);
    const difference = Math.sqrt(
        low.reduce((sum, sample, i) => sum + (sample.pressure - high[i].pressure) ** 2, 0) / low.length,
    );
    assert.ok(difference > 0.015);
    const fixed = run(new Field({ ...CONFIG, boundary: 'fixed' }), 101);
    const absorb = run(new Field({ ...CONFIG, boundary: 'absorb' }), 101);
    const wall = (field) => field.slice().filter((_, i) => i % field.n === 0);
    const wallEnergy = (field) => wall(field).reduce((sum, cell) => sum + cell.energy, 0);
    assert.equal(wallEnergy(fixed), 0);
    assert.ok(wallEnergy(volume) > 0.03);
    assert.ok(wallEnergy(absorb) < wallEnergy(volume) * 0.6);
});

test('level 4 modifies pressure inside and beyond a geometry mask and notices its removal', () => {
    const free = run(new Field({ ...CONFIG, level: 4 }), 210);
    const solid = run(new Field({ ...CONFIG, level: 4 }), 210, TONE, ROCKS);
    close(solid.sample(0.5, 0.5, 0.5).pressure, 0, 1e-8);
    close(solid.sample(0.5, 0.5, 0.5).node, 0, 1e-8);
    assert.ok(free.sample(0.5, 0.5, 0.5).energy > 0.001);
    let squaredDifference = 0;
    let openCount = 0;
    for (let i = 0; i < solid.grid.open.length; i++) {
        if (solid.grid.open[i] !== 1) continue;
        squaredDifference += (free.wave[i] - solid.wave[i]) ** 2;
        openCount++;
    }
    assert.ok(Math.sqrt(squaredDifference / openCount) > 0.005);
    run(solid, 210);
    run(free, 210);
    close(solid.sample(0.5, 0.5, 0.5).pressure, free.sample(0.5, 0.5, 0.5).pressure, 2e-5);
});

test('field persistence follows a sustained tone and settles after silence', () => {
    for (const level of [1, 2, 3, 4]) {
        const field = new Field({ ...CONFIG, level });
        assert.equal(field.sample(0.4, 0.3, 0.5).node, 0);
        run(field, 5, TONE, ROCKS);
        const shortMemory = Math.max(...field.slice().map((sample) => sample.persistence));
        run(field, 195, TONE, ROCKS);
        assert.ok(Math.max(...field.slice().map((sample) => sample.persistence)) > shortMemory + 0.12);
        assert.ok(field.metrics.meanEnergy > 0.001);
        run(field, 300, { onset: 1 }, ROCKS);
        assert.ok(field.metrics.meanEnergy < 1e-11);
        assert.ok(Math.max(...field.slice().map((sample) => sample.persistence)) < 0.12);
        assert.ok(field.sample(0.4, 0.3, 0.5).node < 1e-4);
    }
});

test('seeded replay responds to evolving audio features, config, and geometry', () => {
    const a = { ...CONFIG, level: 4 };
    const b = { ...a };
    const first = new Field(a),
        second = new Field(b);
    for (let tick = 0; tick < 240; tick++) {
        a.phase = b.phase = (tick % 31) * 0.2;
        a.material = b.material = tick < 120 ? 'bronze' : 'slate';
        const features =
            tick % 41 < 5
                ? null
                : { ...TONE, fundamental: 60 + tick * 2, onset: tick % 23 === 0 ? 1 : 0 };
        const obstacles = [{ u: 0.4 + tick * 0.001, v: 0.56, w: 0.53, r: 0.12 }];
        first.step(features, obstacles);
        second.step(features, obstacles);
    }
    assert.deepEqual(first.slice(0.61), second.slice(0.61));
    assert.deepEqual(first.metrics, second.metrics);
    const originalSeed = run(new Field(a), 120);
    const alternative = run(new Field({ ...a, seed: 43 }), 120);
    assert.notDeepEqual(originalSeed.slice(0.61), alternative.slice(0.61));
    const width = first.n;
    for (const [x, y] of [
        [1, 2],
        [4, 1],
        [9, 8],
    ]) {
        assert.deepEqual(
            first.slice(0.35)[y * width + x],
            first.sample(x / (width - 1), y / (width - 1), 0.35),
        );
    }
});

test('all configurations are bounded under profile changes, malformed inputs and extreme drive', () => {
    const config = { ...CONFIG, level: 4 };
    const field = new Field(config);
    const hot = {
        rms: 6,
        fundamental: 1e308,
        centroid: 1e308,
        confidence: 6,
        flux: Infinity,
        entropy: 'high',
        sustain: NaN,
        onset: 1,
        coherence: 6,
        bands: [-5, 3, Infinity],
    };
    const obstacles = [
        null,
        { u: NaN, v: 0.5, w: 0.5, r: 5 },
        { u: 0.5, v: 0.5, w: 0.5, r: Infinity },
        ...ROCKS,
    ];
    for (const profile of ['interactive', 'high', 'cinematic']) {
        config.profile = profile;
        for (const boundary of ['fixed', 'reflect', 'absorb']) {
            config.boundary = boundary;
            run(field, 180, hot, obstacles);
            assert.ok(field.metrics.cflSquared < 0.35);
            field.slice().forEach(bounded);
            bounded(field.sample(Infinity, -42, undefined));
            assert.equal(field.sample(-10, 0.7, 0.4).pressure, field.sample(0, 0.7, 0.4).pressure);
        }
    }
    config.level = NaN;
    config.profile = 'constructor';
    config.boundary = 'unknown';
    run(field, 30, null, 'invalid');
    assert.equal(field.n, 13);
    assert.equal(field.metrics.meanEnergy, 0);
});

test('ten simulated minutes of changing inputs leave a bounded field and structure', () => {
    const config = { ...CONFIG, level: 4, damping: 0 };
    const field = new Field(config);
    const structure = new Structure(config);
    const load = new Float64Array(9);
    const obstacles = [{ ...ROCKS[0] }, ROCKS[1]];
    let random = 741957;
    function noise() {
        random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
        return random / 4294967296;
    }
    for (let tick = 0; tick < 18_000; tick++) {
        const sweep = (tick % 420) / 419;
        const burst = tick % 62 === 0;
        const silent = tick % 1200 >= 1120;
        config.phase = (TAU * (tick % 240)) / 240;
        obstacles[0].u = 0.5 + 0.24 * Math.sin((TAU * tick) / 600);
        const drive = silent
            ? {}
            : {
                  ...TONE,
                  rms: burst ? 1 : 0.05 + 0.65 * noise(),
                  fundamental: 55 * 17 ** sweep,
                  confidence: noise(),
                  entropy: noise(),
                  onset: Number(burst),
              };
        field.step(drive, obstacles);
        for (let i = 0; i < load.length; i++) load[i] = silent ? 0 : 2 * noise() - 1;
        const stations = structure.step(load);
        if (tick % 180 === 0) {
            assert.ok(field.wave.every((value) => Number.isFinite(value) && Math.abs(value) < 3.5));
            field.slice(sweep).forEach(bounded);
            assert.ok(
                stations.every(({ q, stress }) => q >= -1 && q <= 1 && stress >= 0 && stress <= 1),
            );
        }
    }
    run(field, 450, {}, obstacles);
    for (let i = 0; i < 450; i++) structure.step([]);
    assert.ok(field.metrics.meanEnergy < 1e-13);
    assert.ok(structure.state.every(({ q, stress }) => Math.abs(q) < 1e-8 && stress < 1e-8));
});

test('uniform structural load matches the exact damped step response and decay', () => {
    const structure = new Structure({ material: 'ivory', damping: 0.25 });
    const load = 0.4;
    const omega = TAU * structure.state[0].frequency;
    const qEq = (structure.driveAcceleration * load) / omega ** 2;
    const damping = structure.dampingRatio;
    const alpha = damping * omega;
    const omegaD = omega * Math.sqrt(1 - damping ** 2);
    for (let tick = 1; tick <= 96; tick++) {
        const t = tick / 30;
        const expected =
            qEq *
            (1 -
                Math.exp(-alpha * t) *
                    (Math.cos(omegaD * t) + (alpha * Math.sin(omegaD * t)) / omegaD));
        const state = structure.step(new Float64Array(9).fill(load));
        assert.equal(state, structure.state);
        for (const station of state) close(station.q, expected, 3e-14);
    }
    for (let i = 0; i < 300; i++) structure.step([]);
    assert.ok(structure.state.every(({ q, stress }) => Math.abs(q) < 1e-8 && stress < 1e-8));
});

test('structural modes resonate, transmit load to neighboring stations, and change with material', () => {
    function response(frequency) {
        const structure = new Structure({ material: 'bronze' });
        let square = 0;
        for (let i = 0; i < 450; i++) {
            const force = Math.cos((TAU * frequency * i) / 30) * 0.3;
            const sample = structure.step(new Array(9).fill(force))[0];
            if (i >= 240) square += sample.q ** 2;
        }
        return Math.sqrt(square / 210);
    }
    const candidates = Array.from({ length: 13 }, (_, i) => 1.9 + i * 0.1);
    const peak = candidates
        .map((frequency) => [frequency, response(frequency)])
        .sort((a, b) => b[1] - a[1])[0];
    close(peak[0], 2.6, 0.15);
    assert.ok(peak[1] > 3 * response(0.65));
    const config = { material: 'ivory', damping: 0.2 };
    const structure = new Structure(config);
    const pulse = [1, 0, 0, 0, 0, 0, 0, 0, 0];
    const initial = structure.step(pulse);
    assert.ok(initial[0].q > 0);
    let neighborPeak = 0;
    for (let i = 0; i < 25; i++)
        neighborPeak = Math.max(neighborPeak, Math.abs(structure.step(null)[1].q));
    assert.ok(neighborPeak > 0.005);
    config.material = 'bronze';
    for (let i = 0; i < 600; i++) structure.step([Infinity, NaN, 300, -300, -0.1, 0, 0, 0, 1]);
    assert.ok(
        structure.state.every(
            ({ q, stress, frequency }, i) =>
                q >= -1 && q <= 1 && stress >= 0 && stress <= 1 && frequency > initial[i].frequency,
        ),
    );
});

test('field and structure timing sample', { skip: process.env.CANTUS_FIELD_BENCH !== '1' }, (t) => {
    t.diagnostic(`${process.version} on ${os.type()} ${os.arch()} (${os.cpus()[0]?.model})`);
    const obs = Array.from({ length: 64 }, (_, index) => ({
        u: 0.12 + (0.75 * (index % 8)) / 7,
        v: 0.1 + (0.8 * Math.floor(index / 8)) / 7,
        w: 0.22 + (0.52 * ((index * 3) % 19)) / 18,
        r: 0.027 + 0.008 * (index % 3),
    }));
    for (const profile of ['interactive', 'high', 'cinematic']) {
        for (const level of [1, 2, 3, 4]) {
            const field = run(new Field({ ...CONFIG, profile, level }), 450, TONE, obs);
            const samples = [];
            let elapsed = 0;
            for (let i = 0; i < 900; i++) {
                const start = performance.now();
                field.step(TONE, obs);
                const duration = performance.now() - start;
                samples.push(duration);
                elapsed += duration;
            }
            samples.sort((a, b) => a - b);
            const sliceStart = performance.now();
            for (let i = 0; i < 90; i++) field.slice((i % 10) / 9);
            const sliceTime = (performance.now() - sliceStart) / 90;
            t.diagnostic(
                `${profile} L${level}: ${field.metrics.resolution.join('x')}, CFL²=${field.metrics.cflSquared.toFixed(4)}, ` +
                    `step mean ${(elapsed / 900).toFixed(4)}, median ${samples[450].toFixed(4)}, ` +
                    `p95 ${samples[854].toFixed(4)}, slice mean ${sliceTime.toFixed(4)} ms`,
            );
        }
    }
    const structure = new Structure(CONFIG),
        load = new Array(9).fill(0.5);
    for (let i = 0; i < 900; i++) structure.step(load);
    const start = performance.now();
    for (let i = 0; i < 8000; i++) structure.step(load);
    t.diagnostic(`structure step mean ${((performance.now() - start) / 8000).toFixed(4)} ms`);
});
