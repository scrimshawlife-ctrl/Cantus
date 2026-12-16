import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

await mkdir('reports', { recursive: true });
const browser = await chromium.launch({
    executablePath: process.env.CANTUS_CHROME || undefined,
    args: ['--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-networking'],
});
const out = {
    browser: browser.version(),
    scenes: [],
    profiles: [],
    errors: [],
    requests: [],
    accessibility: [],
};
const file = (name) => pathToFileURL(path.resolve(name)).href + '?studies';
const errors = (page) => {
    page.on('pageerror', (e) => out.errors.push(e.message));
    page.on('console', (m) => {
        if (m.type() === 'error') out.errors.push(m.text().slice(0, 280));
    });
    page.on('request', (r) => {
        if (/^https?:/.test(r.url())) out.requests.push(r.url().split('?')[0]);
    });
    page.setDefaultTimeout(10000);
};
const gpu = async () => {
    try {
        const { stdout } = await promisify(execFile)(
            'nvidia-smi',
            ['--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader,nounits'],
            { windowsHide: true, timeout: 3000 },
        );
        return stdout.trim().split(',').map(Number);
    } catch {
        return null;
    }
};
try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    errors(p);
    const open = async (name) => {
        await p.goto(file(name));
        await p.locator('#loading').waitFor({ state: 'hidden' });
        await p.waitForTimeout(200);
    };
    await open('Cantus.qa.html');
    const click = (s) => p.locator(s).click();
    const snapshot = async (name) => p.screenshot({ path: 'reports/' + name + '.png' });
    const ready = () =>
        p.waitForFunction(() => !cantus.busy && !cantus.queue.busy && !cantus.queue.pending);
    const describe = () =>
        p.evaluate(() => ({
            tick: cantus.sim.tick,
            geometry: cantus.view3d.triangles,
            mode: cantus.sim.source,
            stats: cantus.summary(),
        }));
    out.gpu = await p.evaluate(() => cantus.view3d.gpu);
    await snapshot('entry');
    for (let i = 0; i < 8; i++) {
        await p.evaluate((i) => cantus.changeStudy(i), i);
        await ready();
        await p.waitForTimeout(80);
        out.scenes.push(await describe());
        assert.ok(out.scenes[i].geometry > 0);
        if (i === 0 || i === 2 || i === 3 || i === 6) await snapshot('study-' + (i + 1));
    }
    await p.evaluate(() => cantus.changeStudy(1));
    await ready();
    await click('nav [data-panel=lab]');
    await snapshot('laboratory');
    await p.selectOption('#plot', 'structure');
    await p.selectOption('#mode', '6');
    await click('#compare');
    await p.waitForFunction(() => document.querySelector('#compareText')?.textContent.includes('RMS'));
    out.comparison = await p.textContent('#compareText');
    await click('#close');
    await click('[data-panel=compose]');
    await p.selectOption('#material', 'bronze');
    await click('#undo');
    await ready();
    assert.equal(await p.inputValue('#material'), 'ivory');
    await click('#close');
    await click('#play');
    await p.waitForFunction(() => cantus.sim.tick > 1214);
    await click('#play');
    assert.equal(await p.evaluate(() => cantus.running), false);
    await click('[data-panel=archive]');
    await click('#save');
    const saved = await p.evaluate(() => JSON.stringify(cantus.sim.hall.bays));
    for (const id of ['session', 'obj', 'png']) {
        const start = performance.now();
        const [d] = await Promise.all([p.waitForEvent('download'), click('#' + id)]);
        await d.saveAs('reports/' + d.suggestedFilename());
        out[id + 'DownloadMs'] = +(performance.now() - start).toFixed(1);
    }
    await click('#replay');
    await p.waitForFunction(() => cantus.sim.tick > 0 && cantus.sim.tick < 90);
    await p.evaluate(() => cantus.stop());
    await click('[data-panel=archive]');
    await click('#load');
    await ready();
    assert.equal(await p.evaluate(() => JSON.stringify(cantus.sim.hall.bays)), saved);
    await click('[data-panel=archive]');
    await p.setInputFiles('#import', {
        name: 'broken.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{"format":"cantus/1","ticks":99999999}'),
    });
    await p.waitForFunction(() => document.querySelector('#notice').textContent.includes('Invalid'));
    assert.equal(await p.evaluate(() => JSON.stringify(cantus.sim.hall.bays)), saved);
    await p.setInputFiles('#import', 'reports/Cantus-study.json');
    // Wait for File.text() and archive commit before inspecting the mesh queue.
    await p.locator('#panel').waitFor({ state: 'hidden' });
    await ready();
    assert.equal(await p.evaluate(() => JSON.stringify(cantus.sim.hall.bays)), saved);
    if (process.env.CANTUS_SPECTRUM) {
        await click('[data-panel=archive]');
        await p.setInputFiles('#import', process.env.CANTUS_SPECTRUM);
        await p.waitForFunction(() => cantus.sim.source === 'spectrum');
        out.classic = await describe();
        await click('#reset');
        await p.waitForFunction(() => cantus.sim.tick > 4 && cantus.sim.tick < 300);
        await p.evaluate(() => cantus.stop());
    }
    await click('[data-panel=performance]');
    assert.ok((await p.isDisabled('#mic')) && (await p.isDisabled('#recording')));
    // Machine-made 330 Hz anti-phase input for file workflow. No user audio.
    const wave = Buffer.alloc(44 + 48000 * 4 * 3);
    wave.write('RIFF');
    wave.writeUInt32LE(wave.length - 8, 4);
    wave.write('WAVEfmt ', 8);
    wave.writeUInt32LE(16, 16);
    wave.writeUInt16LE(1, 20);
    wave.writeUInt16LE(2, 22);
    wave.writeUInt32LE(48000, 24);
    wave.writeUInt32LE(192000, 28);
    wave.writeUInt16LE(4, 32);
    wave.writeUInt16LE(16, 34);
    wave.write('data', 36);
    wave.writeUInt32LE(wave.length - 44, 40);
    for (let i = 0; i < 144000; i++) {
        const x = Math.round(Math.sin((i * 330 * Math.PI) / 24000) * 4200);
        wave.writeInt16LE(x, 44 + 4 * i);
        wave.writeInt16LE(-x, 46 + 4 * i);
    }
    await p.check('#rights');
    await p.setInputFiles('#recording', { name: 'tone.wav', mimeType: 'audio/wav', buffer: wave });
    await p.waitForFunction(() => cantus.sim.source === 'file' && cantus.sim.tick > 19);
    out.fileHz = await p.evaluate(() => cantus.sim.f.fundamental);
    assert.ok(Math.abs(out.fileHz - 330) < 1);
    await click('[data-panel=performance]');
    await click('#quiet');
    await p.waitForTimeout(450);
    await p.evaluate(() => cantus.stop());
    await click('[data-panel=compose]');
    await click('#undo');
    await ready();
    assert.equal(await p.evaluate(() => cantus.sim.source), 'file');
    await click('#close');
    await p.evaluate(() => cantus.changeStudy(1));
    await ready();
    await p.keyboard.down('w');
    await p.waitForTimeout(420);
    await p.keyboard.up('w');
    assert.ok(await p.evaluate(() => cantus.pose.z < -2.5));
    await p.keyboard.press('Home');
    await p.keyboard.press('h');
    assert.ok(await p.isVisible('#restore'));
    await p.keyboard.press('h');
    for (const profile of ['interactive', 'high', 'cinematic']) {
        const width = profile === 'interactive' ? 1280 : 1920;
        await p.setViewportSize({ width, height: (width * 9) / 16 });
        await p.evaluate((profile) => cantus.changeStudy(1, { profile }, 34), profile);
        await ready();
        await click('#play');
        await p.waitForTimeout(720);
        if (profile === 'interactive') await snapshot('playing');
        const samples = [];
        let active = true;
        const poll = (async () => {
            while (active) {
                const x = await gpu();
                if (x) samples.push(x);
                await new Promise((r) => setTimeout(r, 650));
            }
        })();
        const data = await p.evaluate(async () => {
            const a = window.cantus;
            const q = () => new Promise(requestAnimationFrame);
            const start = await q(),
                samples = [],
                tick = a.sim.tick;
            const stats = a.audio.ctx.playbackStats;
            const silences = () => stats?.underrunEvents ?? null;
            const startUnder = silences();
            let prev = start;
            const pos = a.pose.z;
            const ts = performance.now();
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
            while (a.pose.z === pos && performance.now() - ts < 700) await q();
            document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true }));
            const walkMs = performance.now() - ts;
            const expected = a.view3d.revision;
            const began = performance.now();
            while (a.view3d.revision === expected && performance.now() - began < 500) await q();
            const growthRefreshMs = performance.now() - began;
            const first = (prev = await q());
            while (prev - first < 4000) {
                const t = await q();
                if (t > prev) samples.push(t - prev);
                prev = t;
            }
            samples.sort((a, b) => a - b);
            const at = (v) => +samples[Math.floor((samples.length - 1) * v)].toFixed(2);
            const canvas = a.view3d.canvas;
            return {
                frames: samples.length,
                totalMs: Math.round(prev - first),
                fps: +((1000 * samples.length) / (prev - first)).toFixed(2),
                frameP50Ms: at(0.5),
                frameP95Ms: at(0.95),
                frameP99Ms: at(0.99),
                worstMs: at(1),
                keyToCameraMs: +walkMs.toFixed(2),
                nextMeshMs: +growthRefreshMs.toFixed(2),
                actualResolution: [canvas.width, canvas.height],
                triangles: a.view3d.triangles,
                heapMiB: performance.memory
                    ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2)
                    : null,
                tickAdvance: a.sim.tick - tick,
                context: a.audio.ctx.state,
                baseLatency: a.audio.ctx.baseLatency,
                deviceLatency: a.audio.ctx.outputLatency ?? null,
                underruns: startUnder === null ? null : silences() - startUnder,
            };
        });
        active = false;
        await poll;
        out.profiles.push({ profile, width, ...data, deviceGPUPercentAndMiB: samples });
        console.log(profile, JSON.stringify(data));
        assert.ok(data.tickAdvance > 100 && data.context === 'running' && data.keyToCameraMs < 600);
        await p.evaluate(() => cantus.stop());
        await p.evaluate(() => cantus.navigate('crossing'));
        await p.waitForTimeout(130);
        await snapshot('crossing-' + profile);
    }
    await p.close();
    const release = await browser.newPage({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
    });
    errors(release);
    await release.addInitScript({
        path: createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
    });
    await release.goto(file('Cantus Live.html'));
    await release.waitForSelector('#loading', { state: 'hidden' });
    assert.ok(await release.evaluate(() => !window.cantus));
    await release.screenshot({ path: 'reports/phone.png' });
    for (const menu of [
        'explore',
        'compose',
        'lab',
        'archive',
        'performance',
        'walk',
        'help',
        'studies',
    ]) {
        if (menu !== 'explore')
            await release
                .locator('[data-panel=' + menu + ']')
                .first()
                .click();
        if (menu === 'help') assert.ok(await release.isChecked('#calm'));
        const result = await release.evaluate(async () => {
            const issues = (
                await axe.run(document, {
                    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
                })
            ).violations;
            const overflow = [...document.querySelectorAll('header,nav,#transport,#panel,#inside')]
                .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 2)
                .map((n) => n.id || n.tagName);
            return {
                overflow,
                issues: issues.map((x) => ({
                    id: x.id,
                    impact: x.impact,
                    targets: x.nodes.map((a) => a.target),
                })),
            };
        });
        out.accessibility.push({ menu, ...result });
        if (menu !== 'explore') await release.locator('#close').click();
    }
    await release.locator('#reset').click();
    await release.waitForTimeout(900);
    await release.locator('#play').click();
    await release.close();
    assert.deepEqual(out.requests, []);
    assert.deepEqual(out.errors, []);
    assert.ok(
        out.accessibility.every((a) => !a.overflow.length && !a.issues.length),
        JSON.stringify(out.accessibility),
    );
} finally {
    await browser.close();
    await writeFile('reports/browser.json', JSON.stringify(out, null, 2) + '\n');
    console.log('Errors', out.errors);
}
