import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Concert, demos, readSession, readSpectrum, asOBJ, HZ, controller } from '../concert.mjs';
import { roomAcoustics, scoreFrame, SILENCE } from '../audio.mjs';
import { meshHall } from '../mesh.mjs';
import { createHash } from 'node:crypto';
const digest = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const roundTrip = (c) => new Concert(readSession(JSON.parse(JSON.stringify(c.archive())))).run(c.tick);
const freeze = (c) => digest([c.hall.bays, c.hall.events, c.states, c.field.slice(), c.hall.room]);
const initial = (patch = {}) => ({ ...demos[1].config, ...patch });

test('MIDI control accepts the four mapped CCs only and never note or SysEx traffic', () => {
    assert.deepEqual(controller([176, 1, 127]), { wet: 1 });
    assert.deepEqual(controller([191, 11, 0]), { growth: 0.3 });
    assert.equal(controller([176, 10, 127]).phase, 2 * Math.PI);
    assert.equal(controller([176, 74, 127]).damping, 1);
    for (const bytes of [
        [144, 60, 127],
        [240, 1, 123],
        [176, 3, 10],
        [176, 11, 140],
    ])
        assert.equal(controller(bytes), null);
});
test('a side chapel has a different acoustic return than the nave at the same station', () => {
    const c = new Concert().run(1200);
    const rt = (x) => {
        const listener = { x, y: 1.8, z: -14, yaw: 0 };
        return roomAcoustics(c.config, c.acousticRoom(listener), listener).rt60;
    };
    assert.ok(rt(0) > rt(8.8) + 0.08);
    assert.equal(c.acousticRoom().occluders.length, c.hall.obstacles.length);
});

test('all eight demonstrations reconstruct from a seed and produce distinct growth traces', () => {
    const results = new Set();
    for (const d of demos) {
        const c = new Concert({ demo: d.id }).run(HZ * (d.start || 12));
        assert.equal(freeze(c), freeze(roundTrip(c)), d.title);
        assert.ok(c.hall.events.length > 0);
        results.add(digest(c.hall.bays));
    }
    assert.equal(results.size, 8);
});
test('timed parameter mutations and deterministic retuning are replayed before the right sample', () => {
    const a = new Concert().run(117);
    a.edit({ phase: 2.9, boundary: 'fixed', tempo: 1.27 });
    a.run(27);
    a.edit({ material: 'slate', level: 2 });
    a.run(63);
    a.edit({ growth: 0.44 });
    a.edit({ sources: 1 });
    assert.equal(freeze(a), freeze(roundTrip(a)));
    a.run(80);
    assert.equal(freeze(a), freeze(roundTrip(a)));
});
test('archive never trusts supplied geometry or permits unbounded loops, invalid settings or source changes', () => {
    const a = new Concert().run(80).archive();
    for (const change of [
        { ticks: 54001 },
        { ticks: -1 },
        { ticks: null },
        { ticks: 3.3 },
        { format: 'cantus/9' },
        { demo: 8 },
        { changes: [{ at: 3, patch: { source: 'mic' } }] },
        { changes: [{ at: 3, patch: { level: 8 } }] },
        { changes: [{ at: 3, patch: { wet: NaN } }] },
        { changes: [{ at: 3, patch: { grammar: '<svg>' } }] },
        {
            changes: [
                { at: 4, patch: {} },
                { at: 4, patch: {} },
            ],
        },
        { initial: initial({ seed: 5.1 }) },
        { initial: initial({ constructor: 'a' }) },
        { initial: initial({ profile: '__proto__' }) },
        { frames: [[0]] },
    ]) {
        assert.throws(() => readSession({ ...a, ...change }));
    }
    const b = readSession({ ...a, topology: '<img>', events: '<script>' });
    assert.equal('events' in b, false);
    assert.equal('topology' in b, false);
});
test('mic or file features are quantized before use, round-trip after silence and never include paths', () => {
    const c = new Concert({ initial: initial({ source: 'mic' }) });
    for (let t = 0; t < 120; t++)
        c.step({ ...scoreFrame(t / HZ, c.config), url: 'private-audio-path', pcm: [1] });
    c.edit({ quiet: true });
    c.run(50);
    assert.equal(c.tick, 170);
    const a = c.archive();
    assert.ok(!JSON.stringify(a).includes('private-audio-path'));
    assert.equal(freeze(c), freeze(roundTrip(c)));
    assert.throws(() =>
        readSession({ ...a, changes: [...a.changes, { at: 123, patch: { quiet: false } }] }),
    );
    assert.throws(() => readSession({ ...a, frames: a.frames.slice(1) }));
    assert.throws(() => readSession({ ...a, frames: a.frames.map(() => [0.1]) }));
});
test('classic CSV import is bounded and produces measurable growth', () => {
    const f = Array.from({ length: 120 }, (_, i) => [i, i + 1, ...Array(32).fill(184)].join(','));
    const csv = ['from_s,to_s,Hz', ...f].join('\n');
    const frames = readSpectrum(csv);
    const a = new Concert({ initial: initial({ source: 'spectrum' }), frames }).run(420);
    assert.ok(a.hall.bays[0].growth > 0.2);
    assert.equal(freeze(a), freeze(roundTrip(a)));
    for (const s of [
        'a',
        csv.replace('184', '-1'),
        csv.replace('184', 'Infinity'),
        csv.replace('2,3', '2,1'),
    ])
        assert.throws(() => readSpectrum(s));
});
test('sound, field, modal response and geometry each have an observable effect under controlled ablation', () => {
    const c = new Concert({ initial: initial({ source: 'tone', level: 1, hz: 247 }) });
    const muted = new Concert({ initial: initial({ source: 'silence' }) });
    const structureOff = new Concert({ initial: c.initial });
    structureOff.structure.step = () =>
        Array.from({ length: 9 }, () => ({ q: 0, stress: 0, frequency: 0 }));
    const other = new Concert({ initial: { ...c.initial, hz: 431 } });
    const bare = roomAcoustics(c.config, c.acousticRoom(), { x: 0, y: 2, z: -7, yaw: 0 });
    for (const x of [c, muted, structureOff, other]) x.run(650);
    const mature = roomAcoustics(c.config, c.acousticRoom(), { x: 0, y: 2, z: -7, yaw: 0 });
    assert.equal(muted.hall.events.length, 0);
    assert.ok(c.hall.bays[0].growth > 0.1);
    assert.ok(Math.abs(mature.rt60 - bare.rt60) > 0.04);
    assert.notEqual(
        digest(c.hall.bays.map((b) => b.branches)),
        digest(structureOff.hall.bays.map((b) => b.branches)),
    );
    assert.notEqual(digest(c.hall.bays.map((b) => b.bend)), digest(other.hall.bays.map((b) => b.bend)));
    const before = c.hall.bays[0].growth;
    c.edit({ quiet: true });
    c.run(300);
    assert.ok(c.hall.bays[0].growth < before && c.hall.bays[0].growth > 0);
    assert.equal(c.f, SILENCE);
});
test('OBJ emits all returned surfaces with one-based indices and finite coordinates', () => {
    const c = new Concert().run(960);
    const mesh = meshHall(c.hall, c.config);
    const parts = asOBJ(mesh);
    let vertices = 0,
        faces = 0;
    for (const part of parts)
        for (const line of part.split('\n')) {
            if (line.startsWith('v ')) vertices++;
            if (line.startsWith('f ')) {
                const f = line.split(' ').slice(1).map(Number);
                assert.deepEqual(f, [faces * 3 + 1, faces * 3 + 2, faces * 3 + 3]);
                faces++;
            }
        }
    assert.equal(vertices, 3 * faces);
    assert.equal(
        vertices,
        Object.values(mesh).reduce((s, a) => s + a.length / 3, 0),
    );
    assert.throws(() => asOBJ({ stone: new Float32Array([NaN]) }));
});
