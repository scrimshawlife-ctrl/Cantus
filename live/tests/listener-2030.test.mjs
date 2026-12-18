import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { evaluateRoomAcoustics } from '../maker/acoustics.mjs';
import { createListener, listenerPose, roomNetwork } from '../maker/listener.mjs';
import { createGroupedFDN } from '../maker/grouped-fdn.mjs';

const model = generateBuildingModel(analyzeEvents(demonstrationForces(), { kind: 'BWV 846' }), returningCourtExampleRecipe());
const network = roomNetwork(model);
const block = () => new Float32Array(128);
const power = data => data.reduce((sum, v) => sum + v * v, 0);
const energy = data => data.reduce((sum, v) => sum + power(v), 0);

test('entry, crossing and lantern read different cells with head-relative direct sound', () => {
    const locations = [[-4, 1.6, 12], [0, 1.6, -10], [-15, 1.6, -3.5]];
    const poses = locations.map(p => listenerPose(model, network, p, evaluateRoomAcoustics(model, { pose: p })));
    assert.deepEqual(poses.map(p => p.cellId), ['cell-entry-south', 'cell-north-bright', 'cell-lantern']);
    assert.ok(new Set(poses.map(p => p.direct)).size > 1);
    assert.ok(poses[0].local > 0 && poses[1].local > 0 && poses[2].local === 0);
    const test = { x: -13, y: 1.6, z: -9.5 };
    const response = evaluateRoomAcoustics(model, { pose: test, sourcePos: [-13, 1.6, -4] });
    const a = listenerPose(model, network, test, response);
    const b = listenerPose(model, network, { ...test, yaw: Math.PI / 2 }, response);
    assert.ok(a.occluded && a.cutoff < 16000);
    assert.ok(Math.abs(a.direction[2] + b.direction[0]) < 1e-8);
    assert.equal(network.groups.length, model.acoustics.cells.length);
    assert.ok(network.edges.length > 5);
    const sealed = listenerPose(model, network, test, response, { sealed: true });
    assert.ok(sealed.transfers.some((v, i) => v === 0 && a.transfers[i] > 0));
});

test('seed 0x2030 • hostile samples and moving portals remain bounded, silent storage decays', () => {
    let seed = 0x2030;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    for (const rate of [8000, 44100, 48000, 96000]) {
        const config = structuredClone(network);
        config.groups[0].rt = Infinity;
        config.groups[1].damping = NaN;
        config.groups[2].rt = 999;
        const filter = createGroupedFDN(rate, config, { listener: 0 });
        const input = block(), left = block(), right = block();
        let peak = 0;
        for (let i = 0; i < 190; i++) {
            for (let j = 0; j < input.length; j++) input[j] = (random() - 0.5) * 8;
            input.set([NaN, Infinity, -Infinity, 1e32]);
            filter.update({ listener: random() * 9, local: i % 2 ? 1e5 : NaN,
                transfers: config.edges.map(() => random() > 0.3 ? random() : NaN) });
            filter.process(input, left, right);
            for (const data of [left, right]) for (const v of data) peak = Math.max(peak, Math.abs(v));
        }
        assert.ok(peak > 0 && peak <= 1);
        const start = filter.energy();
        let last = start;
        for (let i = 0; i < 50; i++) {
            filter.update({ listener: i % 9, transfers: config.edges.map(() => random()) });
            for (let j = 0; j < 16; j++) filter.process(null, left, right);
            const next = filter.energy();
            assert.ok(next <= last * (1 + 1e-6), `rate ${rate} block ${i}: ${next} > ${last}`);
            last = next;
        }
        assert.ok(last < start * 0.1);
    }
});

test('isolated room receives no pressure until the aperture opens, stereo field and tail persist across motion', () => {
    const groups = network.groups.slice(0, 2);
    const config = { groups, source: 0, edges: [{ a: 0, b: 1 }] };
    const run = transfer => {
        const filter = createGroupedFDN(24000, config, { listener: 1, transfers: [transfer] });
        const input = new Float32Array(12000);
        input[0] = 1;
        const output = [input.slice().fill(0), input.slice().fill(0)];
        filter.process(input, ...output);
        return output;
    };
    assert.equal(energy(run(0)), 0);
    const [l, r] = run(0.5);
    assert.ok(power(l) > 0 && power(r) > 0);
    assert.notDeepEqual(l, r);
    const filter = createGroupedFDN(48000, config, { listener: 0, transfers: [0.2] });
    filter.process(block().fill(0.25), block(), block());
    const before = filter.energy();
    filter.update({ listener: 1, transfers: [0.8] });
    assert.ok(before > 0 && filter.energy() === before);
});

test('minified offline processor is self-contained and sample-identical to the fallback', async () => {
    const { outputFiles } = await build({
        entryPoints: [fileURLToPath(new URL('../maker/grouped-fdn.mjs', import.meta.url))],
        bundle: true, minify: true, target: 'es2022', write: false, format: 'iife', globalName: 'fdn',
    });
    let Processor;
    const code = runInNewContext(outputFiles[0].text + '\nfdn.workletSource()', {});
    runInNewContext(code, {
        sampleRate: 48000, AudioWorkletProcessor: class { port = {}; },
        registerProcessor(name, fn) { assert.equal(name, 'cantus-cell-field'); Processor = fn; },
    });
    const pose = { listener: network.source, transfers: network.edges.map(e => e.transfer) };
    const live = new Processor({ processorOptions: { config: network, pose } });
    const local = createGroupedFDN(48000, network, pose);
    const input = block(), a = [block(), block()], b = [block(), block()];
    input[0] = 1;
    let sum = 0;
    for (let i = 0; i < 80; i++) {
        if (i === 15) {
            const next = { ...pose, listener: 3 };
            live.port.onmessage({ data: next });
            local.update(next);
        }
        assert.ok(live.process([[input]], [a]));
        local.process(input, ...b);
        assert.deepEqual(a, b);
        sum += energy(a);
        input.fill(0);
    }
    assert.ok(sum > 0);
    live.port.onmessage({ data: null });
    assert.equal(live.process([], []), false);
});

test('manual start only, silence and invalid source never route audio', async () => {
    const listener = createListener({});
    listener.setModel(model);
    await listener.play('silence');
    assert.equal(listener.stats().rms, 0);
    assert.equal(listener.stats().playing, false);
    await assert.rejects(listener.play('score'));
    listener.dispose();
});
