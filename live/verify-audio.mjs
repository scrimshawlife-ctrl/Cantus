import http from 'node:http';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const [option, output] = process.argv.slice(2);
if (option !== undefined && (option !== '--record' || !output)) {
    throw new Error('Usage: node live/verify-audio.mjs [--record score-return.webm]');
}

function diagnosticWav(hz, channels, duration) {
    const rate = 48000;
    const frames = Math.round(rate * duration);
    const align = channels * 2;
    const bytes = Buffer.alloc(44 + frames * align);
    bytes.write('RIFF', 0);
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16);
    bytes.writeUInt16LE(1, 20);
    bytes.writeUInt16LE(channels, 22);
    bytes.writeUInt32LE(rate, 24);
    bytes.writeUInt32LE(rate * align, 28);
    bytes.writeUInt16LE(align, 32);
    bytes.writeUInt16LE(16, 34);
    bytes.write('data', 36);
    bytes.writeUInt32LE(frames * align, 40);
    for (let frame = 0; frame < frames; frame++) {
        const sample = Math.round(8500 * Math.sin((2 * Math.PI * hz * frame) / rate));
        for (let channel = 0; channel < channels; channel++) {
            bytes.writeInt16LE(channel ? -sample : sample, 44 + frame * align + channel * 2);
        }
    }
    return bytes;
}

const files = new Map(
    await Promise.all(
        ['audio.mjs', 'dsp.mjs'].map(async (name) => [
            '/' + name,
            await fs.readFile(new URL('./' + name, import.meta.url)),
        ]),
    ),
);
const server = http.createServer((req, res) => {
    if (files.has(req.url)) {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end(files.get(req.url));
    } else {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<button id=start>Play the test</button>');
    }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const executablePath = process.env.CANTUS_CHROME || undefined;
const scratch = await fs.mkdtemp(join(tmpdir(), 'cantus-verify-audio-'));
const capture = join(scratch, 'microphone.wav');
let browser;
try {
    await fs.writeFile(capture, diagnosticWav(220, 1, 1));
    browser = await chromium.launch({
        executablePath,
        headless: true,
        args: [
            '--disable-background-networking',
            '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream',
            '--use-file-for-fake-audio-capture=' + capture,
        ],
    });
    const browserContext = await browser.newContext();
    await browserContext.grantPermissions(['microphone'], { origin });
    const page = await browserContext.newPage();
    page.on('pageerror', (error) => console.log('pageerror', error.message));
    await page.goto(origin);
    const evaluated = page.evaluate(
        async (bytes) => {
            const { AudioEngine } = await import('/audio.mjs');
            const score = { source: 'score', volume: 1, wet: 0.76, tempo: 1 };
            const engine = new AudioEngine();
            const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
            const placed = { x: -7, y: 1.6, z: -10, yaw: 0 };
            engine.update(score, { openness: 0.12, density: 0.2, feedback: 0.6 }, placed);
            const scoreOK = await new Promise((resolve) => {
                const button = document.querySelector('#start');
                button.addEventListener('click', () => resolve(engine.play(score)), { once: true });
                button.dataset.ready = 'true';
            });
            const meter = engine.ctx.createAnalyser();
            const data = new Float32Array(meter.fftSize);
            engine.output.connect(meter);
            let peak = 0;
            for (let step = 0; step < 10; step++) {
                await wait(60);
                meter.getFloatTimeDomainData(data);
                for (const sample of data) peak = Math.max(peak, Math.abs(sample));
            }
            const position = engine.position();
            engine.update({ ...score, tempo: 1.4 }, {}, { ...placed, yaw: Math.PI });
            const moved = engine.position();
            const pan = engine.stats.pan;
            await wait(230);
            const acceleratedBy = engine.position() - moved;
            engine.pause();
            const frozen = engine.position();
            await wait(150);
            const stationary = engine.position();
            const micOK = await engine.play({ source: 'mic' });
            let micRms = 0;
            const stream = engine.stream;
            for (let n = 0; n < 32; n++) {
                await wait(30);
                micRms = Math.max(micRms, engine.read().rms);
            }
            meter.getFloatTimeDomainData(data);
            const micOutput = data.reduce((maximum, sample) => Math.max(maximum, Math.abs(sample)), 0);
            engine.pause();
            const micReleased = stream?.getTracks().every((track) => track.readyState === 'ended');

            const file = new File(
                [Uint8Array.from(atob(bytes), (character) => character.charCodeAt(0))],
                'test.wav',
                { type: 'audio/wav' },
            );
            const fileOK = await engine.play({ source: 'file', volume: 0.8, wet: 0.4 }, 0, file);
            await wait(260);
            const fileFrame = engine.read();
            const filePosition = engine.position();
            await wait(400);
            const ended = engine.ended;
            const finalPosition = engine.position();
            engine.dispose();

            const PublicAudioContext = globalThis.AudioContext;
            function acousticCase(config, room, listener, length) {
                const offline = new OfflineAudioContext(2, Math.round(length * 48000), 48000);
                globalThis.AudioContext = function () {
                    return offline;
                };
                const unit = new AudioEngine();
                unit.config = config;
                unit.connectWebAudio();
                unit.mode = 'score';
                unit.update(config, room, listener);
                unit.applyAcoustics(true);
                globalThis.AudioContext = PublicAudioContext;
                return { offline, unit };
            }
            const cases = {};
            const input = (config) => {
                const { offline, unit } = acousticCase(config, {}, placed, 5);
                const sample = offline.createBuffer(1, 128, 48000);
                sample.getChannelData(0)[0] = 1;
                const src = offline.createBufferSource();
                src.buffer = sample;
                src.connect(unit.graph.entry);
                src.start(0.1);
                return { offline, unit };
            };
            for (const [name, config] of Object.entries({
                dry: { ...score, wet: 0 },
                bronze: { ...score, material: 'bronze' },
                slate: { ...score, material: 'slate' },
            })) {
                const { offline, unit } = input(config);
                const buffer = await offline.startRendering();
                const channels = [buffer.getChannelData(0), buffer.getChannelData(1)];
                const energy = (start, end) => {
                    let sum = 0;
                    for (const channel of channels)
                        for (let i = Math.floor(start * 48000); i < Math.floor(end * 48000); i++)
                            sum += channel[i] ** 2;
                    return sum;
                };
                const level = Math.max(
                    ...channels.map((c) => c.reduce((max, value) => Math.max(max, Math.abs(value)), 0)),
                );
                cases[name] = {
                    rt60: unit.stats.rt60,
                    pan: unit.stats.pan,
                    direct: energy(0, 0.23),
                    tail: energy(0.3, 1.2),
                    terminal: energy(4, 5),
                    late: energy(1.2, 2),
                    peak: level,
                };
            }
            return {
                scoreOK,
                peak,
                position,
                moved,
                acceleratedBy,
                pan,
                frozen,
                stationary,
                micOK,
                micRms,
                micOutput,
                micReleased,
                fileOK,
                fileRms: fileFrame.rms,
                fileHz: fileFrame.fundamental,
                filePosition,
                ended,
                finalPosition,
                cases,
            };
        },
        diagnosticWav(330, 2, 0.5).toString('base64'),
    );
    await page.locator('#start[data-ready=true]').click();
    const result = await evaluated;
    console.log(JSON.stringify(result, null, 2));
    assert.ok(result.scoreOK && result.peak > 0.025 && result.peak < 0.65);
    assert.ok(Math.abs(result.moved - result.position) < 0.08 && result.acceleratedBy > 0.25);
    assert.ok(result.pan < -0.3 && result.frozen === result.stationary);
    assert.ok(result.micOK && result.micRms > 0.003 && result.micOutput < 0.0001 && result.micReleased);
    assert.ok(
        result.fileOK && result.fileRms > 0.12 && Math.abs(result.fileHz - 330) < 1 && result.ended,
    );
    assert.ok(result.cases.bronze.tail > result.cases.dry.tail * 3);
    assert.ok(result.cases.bronze.tail > result.cases.slate.tail * 1.2);
    assert.ok(result.cases.bronze.terminal < result.cases.bronze.tail * 0.000001);
    if (output) {
        const encoded = await page.evaluate(async () => {
            const { AudioEngine } = await import('/audio.mjs');
            const unit = new AudioEngine();
            const score = { source: 'score', tempo: 1, wet: 0.57, volume: 1, material: 'bronze' };
            unit.update(score, {}, { x: -2, y: 1.65, z: -11, yaw: 0 });
            unit.connectWebAudio();
            const destination = unit.ctx.createMediaStreamDestination();
            unit.output.connect(destination);
            const recorder = new MediaRecorder(destination.stream, {
                mimeType: 'audio/webm;codecs=opus',
                audioBitsPerSecond: 192000,
            });
            const chunks = [];
            recorder.ondataavailable = (event) => chunks.push(event.data);
            const stopped = new Promise((resolve) => {
                recorder.onstop = resolve;
            });
            recorder.start();
            if (!(await unit.play(score))) throw Error(unit.error);
            await new Promise((resolve) => setTimeout(resolve, 9000));
            recorder.stop();
            await stopped;
            unit.dispose();
            const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
            let binary = '';
            for (let i = 0; i < bytes.length; i += 8192)
                binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
            return btoa(binary);
        });
        await fs.writeFile(output, Buffer.from(encoded, 'base64'));
    }
} finally {
    await browser?.close();
    server.close();
    await fs.rm(capture, { force: true });
    await fs.rmdir(scratch);
}
