import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createGroupedFDN, workletSource } from '../maker/grouped-fdn.mjs';
import { createListener, listenerPose, roomNetwork } from '../maker/listener.mjs';
import { WorldView } from '../maker/world-view.mjs';
import { webKit } from '../web-kit.mjs';

test('seed 0x48fd • even moving 48 portals cannot sustain a silent delay window', () => {
    let seed = 0x48fd;
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
    const config = {
        source: 15,
        groups: Array.from({ length: 16 }, (_, i) => ({ scale: 1.55, rt: 5, damping: i % 2 ? 0.03 : 0.48 })),
        edges: Array.from({ length: 48 }, (_, i) => ({ a: i % 16, b: (i + 1 + 4 * (i >> 4)) % 16 })),
    };
    for (const rate of [8000, 192000]) {
        const span = (Math.round(rate * 1.55 * 0.0419) | 1) + 1;
        const fdn = createGroupedFDN(rate, config, { listener: 15 });
        const input = new Float32Array(97);
        const left = input.slice(), right = input.slice();
        let peak = 0;
        for (let pass = 0; pass < 5; pass++) {
            const before = fdn.energy();
            for (let i = 0; i < span; i += input.length) {
                const size = Math.min(input.length, span - i);
                const transfers = config.edges.map(() => next() >>> 31 ? 0.85 : 0);
                fdn.update({ listener: next() >>> 28, local: 0.65, transfers });
                if (!pass) {
                    for (let j = 0; j < input.length; j++) input[j] = (next() / 2 ** 31 - 1) * 8;
                    input.set([Infinity, NaN, -Infinity]);
                }
                fdn.process(pass ? null : input, left.subarray(0, size), right.subarray(0, size));
                for (let j = 0; j < size; j++) peak = Math.max(peak, Math.abs(left[j]), Math.abs(right[j]));
            }
            const after = fdn.energy();
            assert.ok(after > 0 && after < 16 * 64 * span);
            if (pass) assert.ok(after <= before * (0.965 ** 2 + 1e-6), `rate ${rate} window ${pass}`);
        }
        assert.ok(peak > 0 && peak <= 1);
    }
});

test('the source survives the 16-group limit and omitted rooms never borrow a portal', () => {
    const cells = Array.from({ length: 18 }, (_, i) => ({
        id: 'room-' + i, boundsXZ: [3 * i, 3 * i + 2, 0, 2], volumeM3: 100 + i,
    }));
    const at = i => [3 * i + 1, 1, 1];
    for (const [count, source] of [[16, 15], [17, 0], [18, 17]]) {
        const portals = [1, 15].map(i => ({
            cellA: cells[source].id, cellB: cells[i].id, openingId: 'door-' + i, areaM2: 1,
        }));
        const model = { acoustics: { cells: cells.slice(0, count), sourceDefault: at(source), portals } };
        const config = roomNetwork(model);
        assert.equal(config.groups.length, 16);
        assert.equal(config.groups[config.source].scale, Math.cbrt((100 + source) / 300));
        assert.deepEqual(config.edges.map(e => [e.a, e.b]), [[config.source, 1]]);
        for (let i = 0; i < count; i++) {
            const state = listenerPose(model, config, at(i), { wetLevelDb: -6 });
            assert.equal(state.cellId, cells[i].id);
            assert.equal(state.listener === config.source, i === source);
            assert.equal(state.local === 0, i === source);
            assert.ok(state.listener >= 0 && state.listener < 16);
            if (i >= 15 && i !== source) assert.equal(state.listener, 15);
        }
    }
});

test('nonfinite motion and response data never escape as audio control values', () => {
    const model = { acoustics: {
        cells: [{ id: 'near', boundsXZ: [0, 1, 0, 1], volumeM3: 12 },
            { id: 'far', boundsXZ: [10, 12, 0, 1], volumeM3: 40 }],
        sourceDefault: [11, 1, 0],
    } };
    const config = roomNetwork(model);
    for (const x of [NaN, Infinity, -Infinity, Number.MAX_VALUE, -Number.MAX_VALUE, 0]) {
        const state = listenerPose(model, config, { x, z: -x, yaw: x, pitch: -x }, {
            source: { position: [-x, x, x] }, directVisible: false, wetLevelDb: x,
            events: [{ gains: [0, 0, 0, x] }],
        });
        assert.ok(state.direction.every(Number.isFinite));
        assert.ok(state.cutoff >= 580 && state.cutoff <= 16680);
        assert.ok(state.direct >= 0 && state.direct <= 0.78);
        assert.ok(state.local >= 0 && state.local <= 0.65);
    }
});

// Only the browser graph is stubbed. The fallback processes a real impulse
// through the same kernel used inside the Blob module.
function audioContext(addModule) {
    const param = () => ({
        setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {},
    });
    const node = () => ({
        connect(target) { return target; }, disconnect() {}, start() {}, stop() {},
        getFloatTimeDomainData() {}, getByteFrequencyData() {},
        gain: param(), frequency: param(), Q: param(), positionX: param(), positionY: param(), positionZ: param(),
    });
    return {
        sampleRate: 8000, currentTime: 0, destination: node(), audioWorklet: { addModule }, async resume() {},
        createBuffer: (_, n, rate) => ({ duration: n / rate, getChannelData: () => new Float32Array(n) }),
        createScriptProcessor() { return this.field = node(); },
        createBufferSource: node, createGain: node, createBiquadFilter: node, createPanner: node,
        createWaveShaper: node, createChannelSplitter: node, createAnalyser: node,
    };
}

test('worklet rejection, synchronous failure and constructor failure free the Blob and use local DSP', async t => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'AudioWorkletNode');
    t.after(() => {
        if (original) Object.defineProperty(globalThis, 'AudioWorkletNode', original);
        else delete globalThis.AudioWorkletNode;
    });
    let constructions = 0;
    globalThis.AudioWorkletNode = class {
        constructor() { constructions++; throw Error('node unavailable'); }
    };
    for (const failure of ['reject', 'throw', 'constructor']) {
        const urls = [];
        const ctx = audioContext(url => {
            urls.push(url);
            if (failure === 'throw') throw Error('module unavailable');
            if (failure === 'reject') return Promise.reject(Error('module rejected'));
            return Promise.resolve();
        });
        const listener = createListener(ctx);
        const samples = new Float32Array(1024);
        samples[0] = 1;
        try {
            for (let start = 0; start < 2; start++) {
                await listener.play({ rate: 8000, samples });
                assert.equal(listener.stats().backend, 'ScriptProcessor');
                const channels = [new Float32Array(1024), new Float32Array(1024)];
                ctx.field.onaudioprocess({
                    inputBuffer: { getChannelData: () => samples },
                    outputBuffer: { getChannelData: i => channels[i] },
                });
                for (const data of channels) assert.ok(data.every(Number.isFinite) && data.some(v => v !== 0));
            }
            assert.equal(urls.length, 1);
            assert.match(urls[0], /^blob:/);
            assert.equal(resolveObjectURL(urls[0]), undefined);
        } finally {
            listener.dispose();
        }
    }
    assert.equal(constructions, 1);
});

test('a pause during context startup cancels the pending graph', async () => {
    const ctx = audioContext();
    let resume;
    ctx.resume = () => new Promise(resolve => { resume = resolve; });
    const listener = createListener(ctx);
    try {
        const start = listener.play({ rate: 8000, samples: Float32Array.of(1, 0) });
        listener.pause();
        resume();
        await start;
        assert.equal(listener.stats().playing, false);
        assert.equal(ctx.field, undefined);
    } finally {
        listener.dispose();
    }
});

test('a stale device callback cannot release the replacement or schedule a second retry', async () => {
    const calls = [], released = [];
    const gpu = { dispose: () => released.push('gpu') }, gl = { dispose: () => released.push('gl') };
    const view = Object.assign(Object.create(WorldView.prototype), {
        renderer: gpu, rendererKind: 'webgpu', scene: {},
        async _initialize(force) {
            calls.push(force);
            await Promise.resolve();
            this.renderer = gl;
            return this.rendererKind = 'webgl2';
        },
    });
    view._failRenderer(gpu, 'lost');
    view._failRenderer(gpu, 'duplicate');
    await view.ready;
    view._failRenderer(gpu, 'stale');
    assert.equal(view.renderer, gl);
    view._failRenderer(gl, 'lost');
    assert.equal(view.rendererKind, 'headless');
    assert.deepEqual(calls, [true]);
    assert.deepEqual(released, ['gpu', 'gl']);
});

test('the source template pins both script directives to the embedded UTF-8 bytes and permits only narrow Wasm compilation', async () => {
    const [build, template, css, atelier, maker, experienceCss] = await Promise.all([
        'build.mjs', 'layout.html', 'style.css', 'atlas/studio.css', 'maker/designer.css', 'maker/experience.css',
    ].map(name => readFile(new URL('../' + name, import.meta.url), 'utf8')));
    // Run the actual string assembly with a small script. No entry point,
    // filesystem output, generated document or esbuild step is needed here.
    const start = build.indexOf('const hash ='), end = build.indexOf('await writeFile(', start);
    assert.ok(start >= 0 && end > start);
    const js = "// Écho · $& $$ 'sha256-HASH'\n" + workletSource();
    const html = runInNewContext(build.slice(start, end) + '\nhtml', {
        createHash, template, css, atelier, maker, experienceCss, js,
        cantusLicense: '', license: '', noticesText: '', versions: {},
        rustPilot: true, qaBuild: false, isolatedOutput: false,
        rustLicenseText: '',
    });
    const policies = [...html.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/gi)];
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.equal(policies.length, 1);
    assert.equal(scripts.length, 1);
    assert.ok(policies[0].index < html.indexOf('<style>') && policies[0].index < scripts[0].index);
    assert.equal(scripts[0][1], '');
    assert.equal(scripts[0][2], js);
    const pin = "'sha256-" + createHash('sha256').update(js, 'utf8').digest('base64') + "'";
    const entries = policies[0][1].split(';').map(s => s.trim().split(/\s+/));
    assert.deepEqual(entries.map(parts => parts.join(' ')).sort(), [
        "default-src 'none'", "connect-src 'none'", "base-uri 'none'", "form-action 'none'",
        'script-src ' + pin + " 'wasm-unsafe-eval'", 'script-src-elem ' + pin + " blob: 'wasm-unsafe-eval'", 'worker-src blob:',
        "style-src 'unsafe-inline'", 'img-src data: blob:', 'font-src data: blob:', 'media-src blob:',
    ].sort());
    assert.doesNotMatch(policies[0][1], /(^|\s)'unsafe-eval'/);
    assert.match(policies[0][1], /connect-src 'none'/);
    assert.doesNotMatch(template, /\s(?:src|srcset|href|action)\s*=/i);
    for (const styles of [css, atelier, maker, experienceCss]) assert.doesNotMatch(styles, /@import|url\s*\(|<\/style/i);
    const page = Buffer.from(html);
    const files = webKit(page, { macZip: Buffer.alloc(0), image: Buffer.alloc(0), version: 'test', commit: 'test' });
    for (const path of ['live/index.html', 'download/Cantus-Live']) assert.deepEqual(files[path], page);
});
