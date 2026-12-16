import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const b = await chromium.launch({
    executablePath: process.env.CANTUS_CHROME || undefined,
    args: [
        '--enable-gpu',
        '--ignore-gpu-blocklist',
        '--disable-background-networking',
        '--enable-precise-memory-info',
    ],
});
try {
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text().slice(0, 100));
    });
    await p.goto(pathToFileURL(resolve('Cantus.qa.html')).href + '?studies');
    await p.waitForSelector('#loading', { state: 'hidden' });
    await p.evaluate(() => cantus.changeStudy(5, {}, 0));
    await p.click('#play');
    await p.waitForFunction(() => cantus.running && cantus.sim.tick > 1);
    const log = await p.evaluate(async () => {
        const c = cantus,
            t0 = performance.now();
        let previous = t0,
            previousSample = t0,
            sample = 0,
            frames = 0,
            deltas = [],
            total = 0,
            worst = 0,
            over = 0;
        const samples = [];
        const start = c.audio.ctx.playbackStats?.underrunEvents ?? null;
        while (previous - t0 < 180000) {
            const t = await new Promise(requestAnimationFrame);
            if (t <= previous) continue;
            const dt = t - previous;
            worst = Math.max(worst, dt);
            if (dt > 34) over++;
            frames++;
            total++;
            deltas.push(dt);
            previous = t;
            if (!c.running) throw Error('Playback ended before the soak interval');
            if (t - t0 >= (sample + 1) * 15000) {
                sample++;
                deltas.sort((a, b) => a - b);
                const a = c.sim;
                const row = {
                    wallSeconds: +((t - t0) / 1000).toFixed(3),
                    tick: a.tick,
                    scoreSeconds: +a.score.toFixed(3),
                    fps: +((frames * 1000) / (t - previousSample)).toFixed(2),
                    p95: +deltas[Math.floor(0.95 * deltas.length)].toFixed(2),
                    heapMiB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(2),
                    geometries: c.view3d.renderer.info.memory.geometries,
                    triangles: c.view3d.triangles,
                    events: a.hall.events.length,
                    finite: a.field.wave.every(Number.isFinite),
                    active: c.audio.voices.size,
                    workerDepth: Number(c.queue.busy) + Number(!!c.queue.pending),
                    qualityScale: c.view3d.scale,
                };
                samples.push(row);
                frames = 0;
                deltas = [];
                previousSample = t;
            }
        }
        const underruns = start === null ? null : c.audio.ctx.playbackStats.underrunEvents - start;
        c.stop();
        return { study: 6, profile: 'interactive', total, worst, over34ms: over, underruns, samples };
    });
    await mkdir('reports', { recursive: true });
    await writeFile('reports/soak.json', JSON.stringify({ ...log, errors }, null, 2) + '\n');
    console.log(log.total, log.over34ms, log.underruns, log.samples.at(-1));
    assert.equal(log.samples.length, 12);
    assert.ok(
        log.samples.every(
            (s) => s.finite && s.events <= 256 && s.workerDepth <= 2 && s.geometries < 16,
        ),
    );
    assert.ok(log.samples.at(-1).tick > 5300);
    assert.deepEqual(errors, []);
} finally {
    await b.close();
}
