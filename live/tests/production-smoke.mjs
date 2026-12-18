import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { until } from './native-driver.mjs';
import { calibrationWave } from './native-project.mjs';
import { deliver } from './file-events.mjs';

const site = 'https://cantus.zer0state.com';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function releaseFiles() {
    const response = await fetch(site + '/download/SHA256SUMS.txt', {
        redirect: 'error', signal: AbortSignal.timeout(30000),
    });
    assert.equal(response.status, 200);
    const lines = (await response.text()).trim().split(/\r?\n/);
    assert.equal(lines.length, 2);
    const entries = new Map(lines.map(line => {
        assert.match(line, /^[a-f0-9]{64}  .+$/);
        return [line.slice(66), line.slice(0, 64)];
    }));
    return [['Cantus-Live', 'Cantus Live.html'], ['Cantus-macOS.zip', 'Cantus-macOS.zip']]
        .map(([route, name]) => {
            assert.ok(entries.has(name), 'Missing checksum for ' + name);
            return [route, name, entries.get(name)];
        });
}

export async function production(browser, driver, folder, downloads, openOffline) {
    const files = await releaseFiles();
    let version = process.env.CANTUS_EXPECT_REVISION;
    const { navigate, execute, click, travel } = driver;
    const wait = (test, label) => until(() => execute('return !!(' + test + ')'), label, 30000);
    const home = async () => {
        await wait('location.origin === "' + site + '" && location.pathname === "/" && document.querySelector("main img")?.naturalWidth > 0', 'homepage');
        const footer = await execute('return Array.from(document.querySelectorAll("footer code"), x => x.textContent)');
        version ||= footer.find(text => /^[0-9a-f]{7,40}$/.test(text));
        assert.match(version, /^[0-9a-f]{7,40}$/);
        assert.ok(footer.includes(version), 'Unexpected version ' + footer);
    };
    const ready = () => wait('document.querySelector("#aName, #loading [data-do=create]")', 'library or no-WebGL creator');
    const creator = () => wait('document.querySelector("#cm[open]")', 'creator');
    const requireUrl = async path => assert.equal(await execute('return location.href'), site + path);
    await navigate(site + '/');
    await home();
    console.log('Production start', site, browser, version);
    if (process.env.CANTUS_INTEL_MAC === 'true') {
        const renderer = await execute(`
            const gl = document.createElement('canvas').getContext('webgl2');
            if (!gl || gl.isContextLost()) return 'unavailable';
            const debug = gl.getExtension('WEBGL_debug_renderer_info');
            const name = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL || gl.RENDERER);
            gl.getExtension('WEBGL_lose_context')?.loseContext();
            return name;
        `);
        console.log('Intel Mac WebGL 2 renderer', renderer);
    }
    const cards = await execute('return Array.from(document.querySelectorAll(".card code"), x => x.textContent)');
    for (const [, , expected] of files) assert.ok(cards.includes(expected), 'Release hash missing from homepage');
    const openLive = async hash => {
        await click('a[href="/live/' + hash + '"]');
        await ready();
        await requireUrl('/live/' + hash);
        assert.equal(await execute('return typeof window.cantus'), 'undefined');
    };
    await openLive('#example');
    const full = await execute('return !!document.querySelector("#aName")');
    if (process.env.CANTUS_REQUIRE_3D === 'true')
        assert.ok(full, 'Expected the 3D library on this runner');
    if (full) {
        await wait('document.querySelector("#world-experience:not([hidden])") && /BWV 846/.test(document.querySelector(".cx-source-title")?.textContent)', 'example');
        await click('.cx-home[data-cx=explore-buildings]');
        await wait('!document.querySelector("#world-experience:not([hidden])") && document.querySelector("#aName")', 'explore buildings');
        await verifyLibrary(driver);
    } else assert.match(await execute('return document.querySelector("#loading").innerText'), /WebGL 2/);
    console.log('Production example passed', full ? '3D and library' : 'WebGL 2 unavailable message');
    await navigate(site + '/');
    await home();
    await openLive('#create');
    await creator();
    await travel('back');
    await home();
    await requireUrl('/');
    await travel('forward');
    await creator();
    await requireUrl('/live/#create');
    await travel('back');
    await home();
    console.log('Production homepage, Create, Back to homepage, Forward to Create passed');
    await openLive('');
    console.log('Graphics', JSON.stringify(await execute(`
        const gl = document.querySelector('#hall')?.getContext('webgl2');
        if (!gl) return { webgl2: false };
        const debug = gl.getExtension('WEBGL_debug_renderer_info');
        return { webgl2: true, lost: gl.isContextLost(),
            renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL || gl.RENDERER),
            precision: [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].map(s =>
                gl.getShaderPrecisionFormat(s, gl.HIGH_FLOAT)?.precision ?? null) };
    `)));
    await verifyFragments(browser, execute, click, travel);
    await navigate(site + '/');
    await home();
    if (!full) {
        // Probe a fresh canvas on the static homepage, outside Cantus Live.
        for (const preference of ['default', 'high-performance', 'low-power']) {
            const result = await execute(`
                const canvas = document.createElement('canvas');
                const gl = canvas.getContext('webgl2', {powerPreference: arguments[0]});
                if (!gl) return {webgl2: false};
                gl.clearColor(1, 0, 0, 1);
                gl.clear(gl.COLOR_BUFFER_BIT);
                const pixel = new Uint8Array(4);
                gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
                const info = {lost: gl.isContextLost(), pixel: Array.from(pixel),
                    precision: gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision ?? null};
                gl.getExtension('WEBGL_lose_context')?.loseContext();
                return info;
            `, preference);
            console.log('Independent WebGL 2 probe', preference, JSON.stringify(result));
        }
    }
    await click('nav a[href="#download"]');
    await wait('location.hash === "#download"', 'download section');
    const saved = [];
    for (const [route, name, expected] of files) {
        const link = 'a[href="/download/' + route + '"]';
        await requireUrl('/#download');
        assert.equal(await execute('return document.querySelector(arguments[0]).download', link), name);
        const prior = new Set(await readdir(downloads));
        if (driver.download) await driver.download(link, name);
        else await click(link);
        const file = await until(async () => {
            const candidates = (await readdir(downloads)).filter(f => !prior.has(f) && /^Cantus[ .-]/.test(f) && /\.(html|zip)$/.test(f));
            for (const candidate of candidates) {
                const data = await readFile(join(downloads, candidate));
                if (digest(data) !== expected) continue;
                console.log('Production download', candidate, data.length, expected);
                return data;
            }
        }, name + ' saved from homepage');
        saved.push(file);
    }
    const [html, zip] = saved;
    await home();
    const contents = unzipSync(zip);
    const sums = Buffer.from(contents['Cantus/SHA256SUMS.txt']).toString().trim().split(/\r?\n/);
    assert.ok(sums.length > 0);
    assert.equal(new Set(sums.map(line => line.slice(66))).size, sums.length);
    assert.equal(Object.keys(contents).length, sums.length + 1);
    for (const line of sums) {
        assert.match(line, /^[a-f0-9]{64}  .+$/);
        const sha = line.slice(0, 64), file = line.slice(66);
        assert.notEqual(file, 'SHA256SUMS.txt');
        assert.equal(digest(contents['Cantus/' + file]), sha, file);
    }
    assert.deepEqual(Buffer.from(contents['Cantus/Cantus Live.html']), html);
    console.log('Production archive passed', sums.length, 'inner hashes and identical Live document');
    for (const [name, content] of [['standalone', html], ['macOS', contents['Cantus/Cantus Live.html']]]) {
        const path = join(folder, name + '.html');
        await writeFile(path, content);
        await openOffline(path);
        await ready();
        assert.equal(await execute('return location.protocol === "file:" || location.hostname === "127.0.0.1"'), true);
        await click('[data-do=create]');
        await creator();
        await deliver(execute, [{ name: 'Measurement.wav', bytes: contents['Cantus/Try/Measurement.wav'] }], true);
        await wait('document.querySelector("#cm-label")?.textContent === "Measurement.wav" && !document.querySelector("#cm-file").disabled', 'offline input ' + name);
        assert.deepEqual(await execute('return performance.getEntriesByType("resource").filter(r => /^https?:/.test(r.name)).map(r => r.name)'), []);
        console.log('Production offline document passed', name, await execute('return location.protocol'), 'creator and Measurement.wav');
    }
    console.log('Production PASS', site, version, browser, full ? '3D' : 'creator fallback');
}

async function verifyFragments(browser, execute, click, travel) {
    const state = () => execute(`
        const find = sel => document.querySelector(sel);
        return {
            path: location.pathname, hash: location.hash, count: Number(document.documentElement.dataset.hashCount),
            creator: !!find('#cm[open]'), world: !!find('#world-experience:not([hidden])'),
            library: !!find('#aName'), source: find('.cx-source-title')?.textContent || '',
            label: find('#cm-label')?.textContent || '', busy: !!find('#cm-file:disabled'),
            loading: find('#loading')?.innerText || '',
            error: document.documentElement.dataset.navigationError || ''
        };`);
    const full = await execute(`
        if (typeof window.cantus !== 'undefined') throw Error('Expected the release build');
        const data = document.documentElement.dataset;
        data.hashCount = '0';
        window.addEventListener('hashchange', () => data.hashCount = String(Number(data.hashCount) + 1));
        for (const k of ['error', 'unhandledrejection'])
            window.addEventListener(k, e => data.navigationError = String(e.message || e.reason));
        return !!document.querySelector('#aName');`);
    let count = 0;
    const steps = [];
    async function expect(name, expected) {
        let last;
        try {
            await until(async () => {
                last = await state();
                assert.equal(last.error, '');
                return last.count === count && Object.keys(expected).every(k => last[k] === expected[k]);
            }, name, 25000);
        } catch (err) {
            console.error('Fragment failure', name, expected, last);
            throw err;
        }
        steps.push(name);
    }
    // WebKit skips entries created by script without user activation for toolbar Back.
    // Give the driver an actual same-document link for entries to traverse, then
    // remove it. All other hash changes below still exercise JS-only navigation.
    async function followLink(hash) {
        await execute(`
            const link = document.createElement('a');
            link.id = 'smoke-link';
            link.href = arguments[0];
            link.textContent = arguments[0];
            link.style.cssText = 'position:fixed;top:40px;left:40px;z-index:2147483647;padding:12px;background:white;color:black;pointer-events:auto;';
            document.body.append(link);
        `, hash);
        try {
            await click('#smoke-link');
        } finally {
            await execute("document.getElementById('smoke-link')?.remove()");
        }
    }
    async function change(hash, expected, history = '') {
        count++;
        if (history === 'link') await followLink(hash);
        else if (history) await travel(history);
        else await execute('window.location.hash = arguments[0]', hash);
        await expect((history || 'hash') + ' ' + (hash || 'base'), { path: '/live/', hash, ...expected });
    }
    const initial = await state();
    console.log('Fragment start', browser, full ? 'walk' : 'creator fallback');
    if (!full) assert.match(initial.loading, /WebGL 2/);
    await change('#create', { creator: true }, 'link');
    await change('', { creator: false }, 'back');
    await change('#create', { creator: true }, 'forward');
    await change('#example', { creator: false, world: full });
    if (full) assert.match((await state()).source, /BWV 846/);
    await change('#CREATE', { creator: true, world: full }, 'link');
    await change('#example', { creator: false, world: full }, 'back');
    await change('', { creator: false, world: false, library: full });

    const create = full ? '.aNav [data-do=create]' : '#loading [data-do=create]';
    // Close and reopen before the browser delivers the first close event.
    await change('#create', { creator: true });
    await execute(`
        document.querySelector('#cm [data-cm=close]').click();
        document.querySelector(arguments[0]).click();
    `, create);
    await change('#example', { creator: true, world: false });
    await change('', { creator: true, world: false });
    await expect('manual reopen protected', { creator: true, world: false });
    await click('[data-cm=close]');

    // Use a real FileList so Safari can read the calibration fixture.
    await click(create);
    const name = 'measurement.wav';
    await deliver(execute, [{ name, bytes: calibrationWave() }], true);
    await expect('recording loaded', { creator: true, label: name, busy: false });
    await change('#example', { creator: true, label: name, world: false });
    if (full) {
        await click('[data-cm=walk]');
        await expect('walk recording', { creator: false, world: true, source: name });
        await change('#create', { creator: true, world: true });
        await change('#example', { creator: false, world: true, source: name });
        await change('#other', { creator: false, world: true, source: name });
        await change('', { creator: false, world: true, source: name });
    } else {
        await change('#other', { creator: true, label: name });
        await change('', { creator: true, label: name });
    }
    console.log('Fragment PASS ' + JSON.stringify({ browser, full, count, steps }));
}

export async function productionChrome(browser) {
    const folder = await mkdtemp(join(tmpdir(), 'Cantus-Smoke-'));
    const p = await browser.newPage({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
    try {
        const errors = [];
        p.on('pageerror', e => errors.push(e.message));
        p.setDefaultTimeout(40000);
        const driver = {
            execute: (body, ...args) => p.evaluate('(function(){' + body + '}).apply(null,' + JSON.stringify(args) + ')'),
            click: selector => p.locator(selector).first().click(),
            navigate: url => p.goto(url),
            travel: direction => direction === 'back' ? p.goBack() : p.goForward(),
            download: async (selector, name) => {
                const [item] = await Promise.all([p.waitForEvent('download'), driver.click(selector)]);
                assert.equal(item.suggestedFilename(), name);
                await item.saveAs(join(folder, name));
            },
        };
        const label = (process.env.CANTUS_CHROME ? 'Google Chrome ' : 'Chromium ') + browser.version();
        await production(label, driver, folder, folder, async path => {
            await p.context().setOffline(true);
            await p.goto(pathToFileURL(path).href);
        });
        assert.deepEqual(errors, []);
    } finally {
        await p.close();
        await rm(folder, { recursive: true, force: true });
    }
}

async function verifyLibrary({ execute, click }) {
    let previous = '';
    for (const mode of ['walk', 'orbit', 'section', 'walk']) {
        if (previous) await click('[data-do="view-' + mode + '"]');
        const frame = await until(async () => {
            const pixels = await execute(`
                const button = document.querySelector('[data-do="view-' + arguments[0] + '"]');
                if (button?.getAttribute('aria-pressed') !== 'true') return '';
                const canvas = document.querySelector('#hall');
                const gl = canvas.getContext('webgl2');
                if (!canvas.clientWidth || !gl || gl.isContextLost()) return '';
                const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
                if (!w || !h) return '';
                const row = new Uint8Array(w * 4);
                gl.readPixels(0, Math.floor(h / 2), w, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
                if (new Set(new Uint32Array(row.buffer)).size <= 8) return '';
                return Array.from(row).join(',');
            `, mode);
            return pixels && pixels !== previous && pixels;
        }, 'distinct rendered library pixels in ' + mode, 30000);
        previous = frame;
        console.log('Verified rendered WebGL 2 library pixels', mode, digest(frame).slice(0, 12));
    }
}

export async function checkLibrary(driver) {
    await driver.navigate(site + '/');
    const revision = await driver.execute('return document.querySelector("footer code").textContent');
    assert.match(revision, /^[a-f0-9]{7,40}$/);
    if (process.env.CANTUS_EXPECT_REVISION) assert.equal(revision, process.env.CANTUS_EXPECT_REVISION);
    await driver.navigate(site + '/live/');
    assert.equal(await driver.execute('return location.href'), site + '/live/');
    assert.equal(await driver.execute('return !!document.querySelector("#aName")'), true);
    await verifyLibrary(driver);
    console.log('Library 3D PASS', revision, driver.capabilities.browserName, driver.capabilities.browserVersion);
}
