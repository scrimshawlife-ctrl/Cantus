// Run after npm run build. Inspect the shipped file and its exported project.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { calibrationWave } from './native-project.mjs';
import { launchOfflineBrowser, openInstrument } from './offline-browser.mjs';

const browser = await launchOfflineBrowser();
const results = [];
try {
    for (const [name, seconds, stereo] of [['opposite.wav', 4, true], ['six-minutes.wav', 360, false]]) {
        const p = await browser.newPage({ acceptDownloads: true });
        const errors = [];
        p.on('pageerror', e => errors.push(e.message));
        p.on('request', r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
        try {
            await p.context().setOffline(true);
            await p.addInitScript(() => {
                const connect = AudioNode.prototype.connect;
                AudioNode.prototype.connect = function (to, ...args) {
                    if (to === this.context.destination) {
                        const meter = this.context.createAnalyser();
                        meter.fftSize = 4096;
                        connect.call(this, meter);
                        window.outputMeter = meter;
                    }
                    return connect.call(this, to, ...args);
                };
            });
            await openInstrument(p, process.argv.includes('--qa') ? 'Cantus.qa.html' : 'Cantus Live.html');
            const transfer = await p.evaluateHandle(({ name, seconds, stereo, encoded }) => {
                const one = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
                const samples = new Int16Array(one.buffer, 44);
                const channels = stereo ? 2 : 1;
                const wav = new Uint8Array(44 + samples.byteLength * seconds * channels);
                wav.set(one.subarray(0, 44));
                const view = new DataView(wav.buffer);
                view.setUint32(4, wav.length - 8, true);
                view.setUint16(22, channels, true);
                view.setUint32(28, samples.length * 2 * channels, true);
                view.setUint16(32, 2 * channels, true);
                view.setUint32(40, wav.length - 44, true);
                const pcm = new Int16Array(wav.buffer, 44);
                if (stereo) {
                    for (let i = 0; i < pcm.length / 2; i++) {
                        pcm[2 * i] = samples[i % samples.length];
                        pcm[2 * i + 1] = -pcm[2 * i];
                    }
                } else {
                    for (let i = 0; i < seconds; i++) pcm.set(samples, i * samples.length);
                }
                const transfer = new DataTransfer();
                transfer.items.add(new File([wav], name, { type: 'audio/wav' }));
                return transfer;
            }, { name, seconds, stereo, encoded: calibrationWave().toString('base64') });
            await p.locator('#hall').dispatchEvent('drop', { dataTransfer: transfer });
            const action = key => p.locator('[data-cx="' + key + '"]').first().click();
            await p.locator('.cx-source-title').filter({ hasText: name }).waitFor({ timeout: 90000 });
            const slider = p.locator('input[data-cx-seek]').first();
            const duration = Number(await slider.getAttribute('max'));
            assert.equal(await p.evaluate(() => !!window.outputMeter), false);
            if (seconds > 301) {
                await slider.evaluate(el => {
                    el.value = '350';
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                });
            }
            await action('audio-toggle');
            let rms;
            try {
                rms = await p.waitForFunction(() => {
                    const meter = window.outputMeter;
                    if (!meter) return false;
                    const data = new Float32Array(meter.fftSize);
                    meter.getFloatTimeDomainData(data);
                    const level = Math.sqrt(data.reduce((n, v) => n + v * v, 0) / data.length);
                    return Number.isFinite(level) && level > 1e-5 ? level : false;
                }, null, { timeout: 10000 }).then(handle => handle.jsonValue());
            } catch (err) {
                const diag = await p.evaluate(() => {
                    const m = window.outputMeter;
                    const btn = document.querySelector('[data-cx="audio-toggle"]');
                    return {
                        hasMeter: !!m,
                        ctxState: m?.context?.state ?? null,
                        ctxTime: m?.context?.currentTime ?? null,
                        btnText: btn?.textContent ?? null,
                        btnDisabled: btn?.disabled ?? null,
                        banner: document.querySelector('.cx-banner')?.textContent ?? null,
                        world: window.__cantusQA?.getMetrics?.() ?? null,
                        listener: window.__cantusQA?.getListenerStats?.() ?? null,
                    };
                }).catch((e) => ({ evalError: e.message }));
                console.error('recording-browser timeout diag:', JSON.stringify({ name, diag, errors }));
                throw err;
            }
            if (rms) await action('audio-toggle');
            const time = Number(await slider.inputValue());
            const download = p.waitForEvent('download');
            await action('save-project');
            const files = unzipSync(await readFile(await (await download).path()));
            const project = JSON.parse(new TextDecoder().decode(files['Design.json']));
            const source = project.analysis.source;
            results.push({ name, duration, time, rms, source, errors });
        } finally {
            await p.close();
        }
    }
} finally {
    await browser.close();
}
console.log(JSON.stringify(results));
for (const { name, duration, time, rms, source, errors } of results) {
    assert.equal(duration, name === 'opposite.wav' ? 4 : 360);
    assert.equal(source.duration, duration);
    assert.equal(source.sampleRate, 24000);
    assert.notEqual(source.classification, 'silent', name);
    assert.ok(rms > 0, name);
    if (duration > 301) assert.ok(time >= 350, 'seek beyond five minutes');
    assert.deepEqual(errors, []);
}
