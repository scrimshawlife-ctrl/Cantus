// From the repository root after npm run package:web, run node live/tests/native-zoom.mjs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const output = resolve('artifacts/cantus-2030/zoom');
const viewport = { width: 1440, height: 900 };
const files = new Map(await Promise.all(['/', '/live/', '/assets/cathedral.jpg'].map(async path => {
    const file = path.endsWith('/') ? path + 'index.html' : path;
    return [path, await readFile(join('dist/web', file))];
})));
const server = createServer(({ url }, res) => {
    if (url === '/favicon.ico') return res.writeHead(204).end();
    if (url === '/baseline') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html>');
    if (!files.has(url)) return res.writeHead(404).end();
    const type = url.endsWith('.jpg') ? 'image/jpeg' : 'text/html; charset=utf-8';
    res.writeHead(200, { 'Content-Type': type }).end(files.get(url));
});

// Chromium remembers zoom per origin. Set it on a blank page so both app routes boot at 200%.
async function tabZoom(worker, url, factor) {
    return worker.evaluate(async ({ url, factor }) => {
        const tabs = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
        const tab = tabs.find(t => t.url === url);
        if (!tab) throw Error('No matching loopback tab');
        if (factor) await chrome.tabs.setZoom(tab.id, factor);
        return chrome.tabs.getZoom(tab.id);
    }, { url, factor });
}

function measure() {
    const { scrollWidth, clientWidth } = document.documentElement;
    return {
        innerWidth, innerHeight, devicePixelRatio, scrollWidth, clientWidth,
        overflow: scrollWidth > clientWidth,
        images: document.images.length,
    };
}

const report = { method: 'chrome.tabs.setZoom/getZoom', viewport, pages: [], passed: false };
await mkdir(output, { recursive: true });
const temp = await mkdtemp(join(tmpdir(), 'cantus-zoom-'));
let context;
try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const extension = join(temp, 'extension');
    await mkdir(extension);
    const manifest = {
        manifest_version: 3, name: 'Cantus loopback zoom test', version: '1',
        host_permissions: ['http://127.0.0.1/*'], background: { service_worker: 'worker.js' },
    };
    await Promise.all([
        writeFile(join(extension, 'manifest.json'), JSON.stringify(manifest)),
        writeFile(join(extension, 'worker.js'), 'chrome.runtime.onInstalled.addListener(() => {});'),
    ]);
    context = await chromium.launchPersistentContext(join(temp, 'profile'), {
        channel: 'chromium', headless: true, viewport,
        ignoreDefaultArgs: ['--disable-extensions'],
        args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-networking',
            '--disable-extensions-except=' + extension, '--load-extension=' + extension],
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
    const [page] = context.pages();
    await page.goto(origin + '/baseline');
    report.userAgent = await page.evaluate(() => navigator.userAgent);
    report.baseline = { zoom: await tabZoom(worker, page.url()), ...await page.evaluate(measure) };
    assert.equal(report.baseline.zoom, 1);
    assert.equal(report.baseline.innerWidth, viewport.width);
    assert.equal(await tabZoom(worker, page.url(), 2), 2);
    await page.waitForFunction(width => innerWidth === width, viewport.width / 2);

    for (const route of ['/', '/live/']) {
        const row = {
            route, sha256: createHash('sha256').update(files.get(route)).digest('hex'),
            requests: [], externalRequests: [], consoleErrors: [], pageErrors: [],
        };
        report.pages.push(row);
        const tab = await context.newPage();
        tab.on('console', msg => { if (msg.type() === 'error') row.consoleErrors.push(msg.text()); });
        tab.on('pageerror', e => row.pageErrors.push(e.message));
        await tab.route(/^https?:/, handler => {
            const url = new URL(handler.request().url());
            if (url.origin !== origin) {
                row.externalRequests.push(url.href);
                return handler.abort();
            }
            row.requests.push(url.pathname);
            return handler.continue();
        });
        const response = await tab.goto(origin + route);
        assert.equal(response.status(), 200);
        if (route === '/live/') await tab.locator('#loading').waitFor({ state: 'hidden' });
        await tab.locator(route === '/' ? 'main h1' : '#hall').waitFor();
        row.brokenImages = await tab.evaluate(async () => {
            await document.fonts.ready;
            const broken = [];
            for (const image of document.images) {
                image.scrollIntoView({ behavior: 'instant' });
                const decoded = await image.decode().then(() => true, () => false);
                if (!decoded || !image.complete || !image.naturalWidth) broken.push(image.src);
            }
            scrollTo({ top: 0, behavior: 'instant' });
            return broken;
        });
        await tab.waitForLoadState('networkidle');
        row.zoom = await tabZoom(worker, tab.url());
        Object.assign(row, await tab.evaluate(measure));
        row.screenshot = route === '/' ? 'home-200.png' : 'live-200.png';
        await tab.screenshot({ path: join(output, row.screenshot) });
        await tab.close();
        console.log(JSON.stringify(row));
    }
    for (const row of report.pages) {
        assert.equal(row.zoom, 2, row.route);
        assert.equal(row.innerWidth, report.baseline.innerWidth / 2, row.route);
        assert.equal(row.innerHeight, report.baseline.innerHeight / 2, row.route);
        assert.equal(row.devicePixelRatio, report.baseline.devicePixelRatio * 2, row.route);
        assert.equal(row.overflow, false, row.route);
        for (const key of ['brokenImages', 'externalRequests', 'consoleErrors', 'pageErrors'])
            assert.deepEqual(row[key], [], row.route + ' ' + key);
    }
    report.passed = true;
} catch (e) {
    report.failure = e.message;
    throw e;
} finally {
    try {
        await context?.close();
    } finally {
        server.close();
        await rm(temp, { recursive: true, force: true, maxRetries: 5 });
        await writeFile(join(output, 'capture.json'), JSON.stringify(report, null, 2) + '\n');
    }
}
