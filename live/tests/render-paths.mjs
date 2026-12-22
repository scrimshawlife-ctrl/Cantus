// Standalone real-browser regression. Run from repository root.
// node live/tests/render-paths.mjs [--require-webgpu] [--software]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const software = process.argv.includes('--software') || process.env.CANTUS_TEST_GL === 'software';
const script = (await build({
    bundle: true, format: 'iife', write: false, minify: true,
    stdin: {
        resolveDir: process.cwd(),
        contents: `
            import { createWorldView } from './live/maker/world-view.mjs';
            import { generateBuildingModel, returningCourtExampleRecipe, PROPOSAL_IDS } from './live/maker/proposals.mjs';
            window.world = i => generateBuildingModel(null, { ...returningCourtExampleRecipe(), proposalId: PROPOSAL_IDS[i] });
            window.display = document.querySelector('canvas');
            window.view = createWorldView(display, { model: world(0), bindInputs: false, reducedMotion: true });
            view.resize(1280, 720);
        `,
    },
})).outputFiles[0].text;
const hash = createHash('sha256').update(script).digest('base64');
const html = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; script-src 'sha256-${hash}'"><canvas></canvas><script>${script}</script>`;
const browser = await chromium.launch({
    ...(process.env.CANTUS_CHROME ? { executablePath: process.env.CANTUS_CHROME } : { channel: 'chromium' }),
    args: ['--enable-gpu', '--ignore-gpu-blocklist',
        ...(software ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])],
});

async function check(mode) {
    const page = await browser.newPage();
    const failures = [];
    page.on('pageerror', e => failures.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') failures.push(msg.text()); });
    await page.route('**/*', route => {
        if (route.request().url() === 'https://cantus.invalid/') return route.fulfill({ contentType: 'text/html', body: html });
        failures.push(route.request().url());
        return route.abort();
    });
    await page.addInitScript(mode => {
        if (mode === 'no-gpu') Object.defineProperty(navigator, 'gpu', { value: undefined });
        if (mode === 'stalled') Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: () => new Promise(() => {}) } });
        if (mode === 'no-adapter') Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => null } });
    }, mode);
    await page.goto('https://cantus.invalid/');
    const initial = await page.evaluate(async () => { await view.ready; return view.getMetrics(); });
    if (mode !== 'preferred') assert.equal(initial.renderer, 'webgl2');
    else if (process.argv.includes('--require-webgpu')) assert.equal(initial.renderer, 'webgpu');
    if (mode === 'stalled') assert.match(initial.fallbackReason, /timed out/);
    assert.ok(initial.ibl);
    assert.equal(initial.gtao, initial.renderer === 'webgpu');

    const results = await page.evaluate(async () => {
        const checksums = [];
        const frame = () => new Promise(requestAnimationFrame);
        const capture = async () => {
            view.renderFrame();
            await frame();
            const pixels = display.getContext('2d').getImageData(0, 0, display.width, display.height);
            return pixels.data.reduce((a, b) => a + b, 0);
        };
        for (let i = 0; i < 3; i++) {
            if (i) view.setModel(world(i));
            const samples = [];
            for (const mode of ['none', 'radiance', 'chladni']) {
                view.setOverlay(mode);
                view.setPlayback(0, 0.02, 110);
                samples.push(await capture());
                if (mode === 'none') continue;
                view.setPlayback(0.125, 0.24, 440);
                samples.push(await capture());
            }
            checksums.push(samples);
        }
        view.setOverlay('none');
        view.setModel(world(0));
        view.goToCamera('CAM-03-ENTRY-GALLERY');
        view.start();
        for (let i = 0; i < 20; i++) await frame();
        const start = await frame();
        let end;
        for (let i = 0; i < 99; i++) end = await frame();
        view.stop();
        const blob = await view.studioStill();
        const bitmap = await createImageBitmap(blob);
        const validStill = bitmap.width === display.width && bitmap.height === display.height && blob.type === 'image/png';
        bitmap.close();
        const result = {
            backend: view.rendererKind, vendor: view.renderer.backend.device?.adapterInfo?.vendor,
            fps: 99000 / (end - start), width: display.width, height: display.height,
            bytes: blob.size, validStill, checksums,
        };
        view.setLightingMode('overcast');
        view.setQuality('low');
        view.renderFrame();
        if (view.rendererKind === 'webgpu') {
            const lost = view.renderer.onDeviceLost;
            lost({ message: 'injected device loss' });
            lost({ message: 'stale notification' });
            await frame();
            await view.ready;
            view.renderFrame();
        }
        result.finalBackend = view.rendererKind;
        result.sameCanvas = view.canvas === display;
        view.dispose();
        return result;
    });
    await page.close();
    console.log(mode, results);
    assert.deepEqual(failures, []);
    assert.equal(results.finalBackend, 'webgl2');
    assert.ok(results.sameCanvas && results.validStill);
    for (const row of results.checksums) assert.equal(new Set(row).size, 5);
}

try {
    for (const mode of software ? ['no-gpu'] : ['preferred', 'no-adapter', 'no-gpu', 'stalled']) await check(mode);
} finally {
    await browser.close();
}
