import test from 'node:test';
import assert from 'node:assert/strict';
import { Hall } from '../form.mjs';
import { meshHall } from '../mesh.mjs';

const rich = { rms: 0.19, coherence: 0.82, consonance: 0.88, sustain: 0.8, fundamental: 196 };
const silence = { rms: 0 };
const vibrant = {
    energy: 0.66,
    persistence: 0.79,
    node: 0.68,
    antinode: 0.69,
    phase: 0.82,
    coherence: 0.81,
    gradient: [0.45, 0, 0],
};
const brightField = { sample: () => vibrant };
const quietField = { sample: () => ({}) };
const simulate = (h, n, features = rich, field = brightField, states = []) => {
    for (let i = 0; i < n; i++) h.step(features, field, states);
    return h;
};
const seed = () => new Hall({ seed: 194, grammar: 'vault', growth: 1, decay: 1 });
const triangleCount = (mesh) => Object.values(mesh).reduce((n, a) => n + a.length / 9, 0);

test('short attacks, sustained formation, growing boundaries, and reproducible provenance', () => {
    const h = seed(),
        before = { ...h.room };
    simulate(h, 1);
    assert.ok(h.bays.every((b) => b.growth < 0.005 && !b.branches.some((r) => r.active)));
    simulate(h, 149);
    const progress = h.bays.map((b) => b.growth);
    assert.ok(Math.min(...progress) > 0.015 && Math.max(...progress) < 0.42);
    assert.ok(Math.max(...progress) - Math.min(...progress) > 0.12);
    simulate(h, 1050);
    assert.ok(h.bays.every((b) => b.growth > 0.97 && b.branches.every((r) => r.active)));
    assert.ok(h.room.density > before.density + 0.4 && h.room.openness < before.openness - 0.3);
    assert.ok(h.room.height > before.height + 8 && h.obstacles.length > 18);
    for (const name of ['seed', 'accrete', 'branch', 'bifurcate', 'fuse', 'knit', 'stabilize']) {
        assert.ok(
            h.events.some((e) => e.rule === name),
            name,
        );
    }
    for (const b of h.bays)
        for (const other of b.connections) {
            assert.ok(h.bays[other].connections.includes(b.id));
            assert.equal(Math.abs(other - b.id), 1);
        }
    assert.ok(h.events.every((e) => Number.isInteger(e.bay) && Number.isFinite(e.time)));
    const replay = simulate(seed(), 1200);
    assert.deepEqual(h.bays, replay.bays);
    assert.deepEqual(h.events, replay.events);
});

test('moving the persistent field moves the dominant crown at equal RMS; stress reinforces off-axis branches', () => {
    const field = (dominantRight) => ({
        sample(u) {
            const side = dominantRight ? u > 0.6 : u < 0.4;
            return side
                ? vibrant
                : {
                      energy: 0.004,
                      coherence: 0.01,
                      antinode: 0,
                      node: 0,
                      persistence: 0,
                      gradient: [0, 0, 0],
                  };
        },
    });
    const west = simulate(seed(), 1050, rich, field(false));
    const east = simulate(seed(), 1050, rich, field(true));
    assert.ok(east.bays[4].branches[2].mass - west.bays[4].branches[2].mass > 0.55);
    assert.ok(west.bays[4].branches[0].active && !east.bays[4].branches[0].active);
    assert.ok(Math.abs(west.bays[4].bend - east.bays[4].bend) > 0.6);
    const bare = simulate(seed(), 1200, rich, quietField);
    assert.ok(bare.bays[4].growth < 0.45);
    assert.equal(bare.bays[4].connections.length, 0);
    const stressed = Array(9).fill({ stress: 0.82, frequency: 205 });
    const low = simulate(seed(), 200),
        high = simulate(seed(), 200, rich, brightField, stressed);
    assert.ok(high.bays[4].branches[0].mass > low.bays[4].branches[0].mass + 0.04);
});

test('hysteresis, silence, erosion, bounded history and regeneration', () => {
    const h = simulate(seed(), 900);
    const g = h.bays[4].growth;
    simulate(h, 60, silence, quietField);
    assert.equal(h.bays[4].growth, g);
    simulate(h, 15000, silence, quietField);
    assert.equal(h.bays[4].growth, 0);
    assert.ok(h.bays.every((b) => b.connections.length === 0 && b.branches.every((r) => !r.active)));
    assert.ok(h.events.some((e) => e.rule === 'prune') && h.events.some((e) => e.rule === 'unfuse'));
    for (let cycle = 0; cycle < 2; cycle++) {
        simulate(h, 1200);
        simulate(h, 15000, silence, quietField);
    }
    simulate(h, 1200);
    assert.equal(h.events.length, 256);
    assert.equal(h.bays[4].growth, 1);
    const preserved = simulate(seed(), 1200);
    preserved.config.decay = 0;
    simulate(preserved, 1200, silence, quietField);
    assert.equal(preserved.bays[0].growth, 1);
});

test('the nave, both aisles and each chapel share a route with clearance', () => {
    const h = simulate(seed(), 1000);
    for (let z = 0; z >= -46.9; z -= 0.1) assert.ok(h.walkable(0, z));
    for (const b of h.bays) {
        for (let x = -10.95; x <= 10.95; x += 0.15) assert.ok(h.walkable(x, b.center));
        assert.equal(h.walkable(b.span, b.center + 48 / 18), false);
    }
    for (const x of [-8.1, 8.1]) for (let z = 0; z > -46.9; z -= 0.17) assert.ok(h.walkable(x, z));
    assert.equal(h.walkable(12, -12), false);
    assert.equal(h.walkable(0, -47.9), false);
    assert.equal(h.walkable(NaN, 0), false);
});

function assertTriangleStream(arr, material) {
    assert.ok(arr instanceof Float32Array && arr.length % 9 === 0);
    for (let i = 0; i < arr.length; i += 9) {
        const ax = arr[i],
            ay = arr[i + 1],
            az = arr[i + 2];
        const ux = arr[i + 3] - ax,
            uy = arr[i + 4] - ay,
            uz = arr[i + 5] - az;
        const vx = arr[i + 6] - ax,
            vy = arr[i + 7] - ay,
            vz = arr[i + 8] - az;
        const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
        if (!(area > 1e-10))
            assert.fail('Invalid ' + material + ' triangle ' + i / 9 + ' area ' + area);
    }
}

test('finite nondegenerate geometry at seed, growing, and mature stages; worker transfers', () => {
    const h = seed();
    for (const steps of [0, 150, 180, 1200]) {
        simulate(h, steps);
        const snapshot = structuredClone({ bays: h.bays });
        const mesh = meshHall(snapshot, h.config);
        for (const [k, pts] of Object.entries(mesh)) assertTriangleStream(pts, k);
        const n = triangleCount(mesh);
        assert.equal(meshHall(snapshot, h.config), mesh);
        structuredClone(mesh, { transfer: Object.values(mesh).map((a) => a.buffer) });
        assert.equal(mesh.stone.byteLength, 0);
        assert.equal(triangleCount(meshHall(snapshot, h.config)), n);
    }
});

test('all six grammars stay within all profile triangle budgets at maximum branch mass', () => {
    const h = seed();
    for (const b of h.bays) {
        b.growth = 1;
        b.stress = 1;
        for (const r of b.branches) {
            r.mass = 1;
            r.active = true;
        }
        if (b.id < 8) b.connections.push(b.id + 1);
    }
    const silhouettes = [];
    for (const [profile, budget] of Object.entries({
        interactive: 100000,
        high: 230000,
        cinematic: 500000,
    })) {
        for (const grammar of ['vault', 'groin', 'fan', 'forest', 'shell', 'catenary']) {
            const mesh = meshHall(h, { profile, grammar });
            assert.ok(
                triangleCount(mesh) < budget,
                grammar + ' ' + profile + ' ' + triangleCount(mesh),
            );
            if (profile === 'interactive') {
                let height = 0;
                for (let k = 1; k < mesh.stone.length; k += 3) height = Math.max(height, mesh.stone[k]);
                silhouettes.push([grammar, Math.round(height * 20)]);
            }
        }
    }
    assert.ok(new Set(silhouettes.map((v) => v[1])).size >= 5);
});

test('a saturated vault retains its stock and retunes its aperture and height across registers', () => {
    const hall = simulate(seed(), 1200);
    const states = Array.from({ length: 9 }, (_, i) => ({ stress: 0.3, frequency: 184 + 7 * i }));
    simulate(
        hall,
        450,
        { ...rich, fundamental: 98, confidence: 1, centroid: 195 },
        brightField,
        states,
    );
    const low = hall.bays[4].voicing;
    const lowHeight = hall.room.height;
    const lowMesh = meshHall(hall, hall.config);
    simulate(
        hall,
        450,
        { ...rich, fundamental: 784, confidence: 1, centroid: 2800 },
        brightField,
        states,
    );
    assert.ok(hall.bays.every((b) => b.growth === 1));
    assert.ok(hall.bays[4].voicing - low > 1);
    assert.ok(hall.room.height - lowHeight > 1.25);
    const highMesh = meshHall(hall, hall.config);
    assert.equal(lowMesh.glass.length, highMesh.glass.length);
    assert.notDeepEqual(lowMesh.glass, highMesh.glass);
});

test('acoustic and modal frequency retain separate units, and realistic stress reinforces the crown', () => {
    const measured = Array(9).fill({ stress: 0.021, frequency: 32.75 });
    const none = Array(9).fill({ stress: 0, frequency: 32.75 });
    const input = { ...rich, fundamental: 247.133 };
    const modest = {
        sample: () => ({
            energy: 0.015,
            node: 0.37,
            antinode: 0.35,
            persistence: 0.11,
            coherence: 0.14,
        }),
    };
    const coupled = simulate(seed(), 1200, input, modest, measured);
    const ablated = simulate(seed(), 1200, input, modest, none);
    assert.ok(coupled.bays[4].branches[0].mass - ablated.bays[4].branches[0].mass > 0.1);
    const formation = coupled.events.find((e) => e.rule === 'seed');
    assert.equal(formation.frequency, 247.133);
    assert.equal(formation.modeFrequency, 32.75);
    const coupledMesh = meshHall(coupled, coupled.config);
    const plainMesh = meshHall(ablated, ablated.config);
    assert.ok(coupledMesh.stone.length > plainMesh.stone.length);
});

test('three spatial grammars have independent silhouettes, terminal windows and developing triangle streams', () => {
    const h = seed(),
        signatures = [];
    for (const grammar of ['forest', 'groin', 'fan']) {
        for (const g of [0, 0.3, 0.59, 1]) {
            for (const b of h.bays) {
                b.growth = g;
                b.stress = 0.03;
                for (const branch of b.branches) {
                    branch.mass = g * 0.68;
                    branch.active = branch.mass > 0.19;
                }
            }
            h.config.grammar = grammar;
            h.updateRoom();
            const mesh = meshHall(h, h.config);
            for (const [material, stream] of Object.entries(mesh))
                assertTriangleStream(stream, material);
            if (g === 1) {
                let apseGlass = 0;
                for (let i = 2; i < mesh.glass.length; i += 3) if (mesh.glass[i] < -47.1) apseGlass++;
                signatures.push([Math.round(h.room.openness * 100), apseGlass, triangleCount(mesh)]);
            }
        }
    }
    for (const i of [0, 1, 2]) assert.equal(new Set(signatures.map((s) => s[i])).size, 3);
});
