import assert from 'node:assert/strict';
import test from 'node:test';
import { Studio } from '../atlas/studio.mjs';
import { Gallery } from '../atlas/view.mjs';
import { build } from '../atlas/buildings.mjs';

test('slow growth frames yield to input, preserve pending work and restore full detail', () => {
    for (const end of ['pause', 'change room']) {
        const calls = [];
        const s = Object.assign(Object.create(Studio.prototype), {
            on: true,
            c: { mode: 'living' },
            lastGrowth: 0,
            art: { draw: (p, l, o, scale = 1) => calls.push(scale) },
        });
        const tick = (now, running = true) => s.frame(now, { running, tick: 1 });
        s.dirty = true;
        tick(0);
        s.dirty = true;
        tick(350);
        assert.equal(s.dirty, true);
        assert.deepEqual(calls, [1]);
        tick(375);
        assert.ok(calls[1] > 0 && calls[1] < 1);
        assert.equal(s.dirty, false);
        if (end === 'change room') s.c.mode = 'reference';
        tick(405, end !== 'pause');
        assert.deepEqual(calls.slice(2), [1]);
        assert.equal(s.dirty, false);
    }
});

test('fast growth, idle intervals and static studies keep native resolution', () => {
    for (const mode of ['living', 'reference', 'custom']) {
        const calls = [];
        const s = Object.assign(Object.create(Studio.prototype), {
            on: true,
            c: { mode },
            lastGrowth: 0,
            art: { draw: (p, l, o, scale = 1) => calls.push(scale) },
        });
        for (const time of [0, 16, 32, 1040, 1056]) {
            s.dirty = time !== 32;
            s.frame(time, { running: true, tick: 1 });
        }
        assert.deepEqual(calls, [1, 1, 1, 1]);
    }
});

test('rebuilding a living room keeps unchanged materials and releases obsolete resources', () => {
    const gallery = new Gallery({ shadowMap: {} });
    gallery.set(build({ id: 'york', mode: 'living', growth: 0.1 }));
    const original = new Map(gallery.object.children.map((mesh) => [mesh.name, mesh.material]));
    let released = 0;
    const discarded = new Set();
    for (const mesh of gallery.object.children) {
        mesh.geometry.addEventListener('dispose', () => released++);
        mesh.material.addEventListener('dispose', () => discarded.add(mesh.name));
    }
    const next = build({ id: 'york', mode: 'living', growth: 0.4 });
    const [missing] = original.keys();
    delete next.buffers[missing];
    gallery.set(next);
    assert.equal(released, original.size);
    assert.deepEqual([...discarded], [missing]);
    assert.ok(gallery.object.children.length > 0);
    for (const mesh of gallery.object.children) {
        if (original.has(mesh.name)) assert.equal(mesh.material, original.get(mesh.name));
        assert.equal(mesh.geometry.attributes.position.array, next.buffers[mesh.name]);
    }
});
