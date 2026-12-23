// Pilot-only browser verification. Requires `node live/build.mjs --rust-pilot --qa`.
// Usage: node live/tests/rust-zip-browser.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { launchOfflineBrowser } from './offline-browser.mjs';

const document = resolve(process.argv[2] || 'Cantus.pilot.qa.html');
const outDir = resolve('reports/rust-pilot');
await mkdir(outDir, { recursive: true });
const browser = await launchOfflineBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
const network = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 300));
});
page.on('request', (request) => {
    if (/^https?:/.test(request.url())) network.push(request.url());
});
page.setDefaultTimeout(30000);
await page.context().setOffline(true);

try {
    await page.goto(pathToFileURL(document).href + '#example');
    await page.waitForFunction(() => Boolean(globalThis.__cantusQA?.worldView));
    await page.evaluate(async () => {
        await __cantusQA.worldView.ready;
    });

    const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.match(policy, /script-src[^;]*'wasm-unsafe-eval'/);
    assert.doesNotMatch(policy, /'unsafe-eval'/);
    assert.match(policy, /connect-src 'none'/);

    const exportOnce = async (backend, injectFailure = false) =>
        page.evaluate(
            ({ backend, injectFailure }) => {
                const stats = globalThis.__CANTUS_ZIP_STATS__;
                stats.rust = 0;
                stats.js = 0;
                stats.fallbackReason = null;
                globalThis.__CANTUS_ZIP_BACKEND__ = backend;
                if (injectFailure) {
                    globalThis.__CANTUS_RUST_ZIP__ = () => {
                        throw Error('simulated Rust kernel failure');
                    };
                } else {
                    delete globalThis.__CANTUS_RUST_ZIP__;
                }
                const pkg = __cantusQA.exportCurrentZip();
                const bytes = pkg.zipBytes;
                let binary = '';
                for (let i = 0; i < bytes.length; i += 0x8000) {
                    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
                }
                return {
                    base64: btoa(binary),
                    bytes: bytes.length,
                    revisionId: pkg.revision.revisionId,
                    files: pkg.manifest,
                    stats: { ...stats },
                    policy: document.querySelector('meta[http-equiv="Content-Security-Policy"]').content,
                };
            },
            { backend, injectFailure },
        );

    // First call includes lazy Wasm decode/compile. Warm it before timing.
    const first = await exportOnce('rust');
    assert.equal(first.stats.rust, 1, `Rust backend was not used: ${first.stats.fallbackReason}`);
    assert.equal(first.stats.js, 0);
    const rustZip = Buffer.from(first.base64, 'base64');
    assert.equal(rustZip.length, first.bytes);
    assert.ok(rustZip.length > 100000);
    const rustEntries = unzipSync(new Uint8Array(rustZip));
    assert.ok(rustEntries['Design.json'] && rustEntries['Building.glb']);

    // The JS path still runs when explicitly selected.
    const js = await exportOnce('js');
    assert.equal(js.stats.js, 1);
    assert.equal(js.stats.rust, 0);
    const jsZip = Buffer.from(js.base64, 'base64');
    const jsEntries = unzipSync(new Uint8Array(jsZip));
    assert.deepEqual(Object.keys(jsEntries), Object.keys(rustEntries));
    for (const name of Object.keys(jsEntries)) {
        assert.ok(Buffer.from(jsEntries[name]).equals(Buffer.from(rustEntries[name])), `entry differs: ${name}`);
    }
    assert.equal(js.revisionId, first.revisionId);

    // A thrown Wasm call must not break export: automatic mode falls back to JS.
    const fallback = await exportOnce('auto', true);
    assert.equal(fallback.stats.rust, 0);
    assert.equal(fallback.stats.js, 1);
    assert.match(fallback.stats.fallbackReason, /simulated Rust kernel failure/);
    const fallbackEntries = unzipSync(Buffer.from(fallback.base64, 'base64'));
    assert.ok(Buffer.from(fallbackEntries['Design.json']).equals(Buffer.from(rustEntries['Design.json'])));

    // Automatic mode after restoring the module uses Rust again.
    const automatic = await exportOnce('auto');
    assert.equal(automatic.stats.rust, 1);
    assert.equal(automatic.stats.js, 0);

    // Timed warm exports, alternating backends. These are observations for the
    // pilot report, not CI pass/fail thresholds.
    const trials = { rust: [], js: [] };
    for (let i = 0; i < 16; i++) {
        for (const backend of i % 2 ? ['rust', 'js'] : ['js', 'rust']) {
            const measured = await page.evaluate((backend) => {
                globalThis.__CANTUS_ZIP_BACKEND__ = backend;
                const t = performance.now();
                __cantusQA.exportCurrentZip();
                return {
                    totalMs: performance.now() - t,
                    zipMs: globalThis.__CANTUS_ZIP_STATS__.lastMs,
                    actualBackend: globalThis.__CANTUS_ZIP_STATS__.lastBackend,
                };
            }, backend);
            assert.equal(measured.actualBackend, backend);
            trials[backend].push(measured);
        }
    }
    const stat = (values) => {
        const sorted = [...values].sort((a, b) => a - b);
        const q = (fraction) => Math.round(sorted[Math.floor((sorted.length - 1) * fraction)] * 100) / 100;
        return { p50: q(0.5), p95: q(0.95), min: q(0), max: q(1), mean: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 };
    };
    const summary = {};
    for (const key of ['rust', 'js']) {
        summary[key] = {
            samplesTotalMs: trials[key].map((entry) => Math.round(entry.totalMs * 100) / 100),
            samplesZipMs: trials[key].map((entry) => Math.round(entry.zipMs * 100) / 100),
            totalMs: stat(trials[key].map((entry) => entry.totalMs)),
            zipMs: stat(trials[key].map((entry) => entry.zipMs)),
        };
    }
    summary.totalP50ImprovementPct = Math.round((1 - summary.rust.totalMs.p50 / summary.js.totalMs.p50) * 1000) / 10;
    summary.totalP95ImprovementPct = Math.round((1 - summary.rust.totalMs.p95 / summary.js.totalMs.p95) * 1000) / 10;
    summary.zipP50Speedup = Math.round((summary.js.zipMs.p50 / summary.rust.zipMs.p50) * 100) / 100;
    await writeFile(resolve(outDir, 'browser-rust.zip'), rustZip);
    const report = {
        browser: await browser.version(),
        document: document.split(/[\\/]/).at(-1),
        documentBytes: (await readFile(document)).byteLength,
        rust: { bytes: rustZip.length, sha256: createHash('sha256').update(rustZip).digest('hex') },
        js: { bytes: jsZip.length, sha256: createHash('sha256').update(jsZip).digest('hex') },
        entriesCompared: Object.keys(rustEntries).length,
        csp: policy,
        offlineFallback: fallback.stats,
        timings: summary,
        errors,
        network,
    };
    await writeFile(resolve(outDir, 'browser.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
    assert.deepEqual(network, [], 'pilot must make no HTTP(S) requests');
    assert.deepEqual(errors, [], 'pilot must log no console/page errors');
} finally {
    await browser.close();
}
