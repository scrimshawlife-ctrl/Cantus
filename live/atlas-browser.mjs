import { launchOfflineBrowser, openInstrument } from './tests/offline-browser.mjs';
import { createRequire } from 'node:module';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import finite from '../docs/validation/finite.json' with { type: 'json' };
import combined from '../docs/validation/ensemble.json' with { type: 'json' };
import { surveys } from './atlas/surveys.mjs';
import { places } from './atlas/catalog.mjs';
const browser = await launchOfflineBrowser();
const qa = {
    browser: browser.version(),
    errors: [],
    layout: [],
    network: [],
    geometry: [],
    axes: [],
};
const root = 'reports/atlas';
await mkdir(root, { recursive: true });
const setup = async (w, h, entry, axe = false) => {
    const p = await browser.newPage({ viewport: { width: w, height: h }, acceptDownloads: true });
    p.setDefaultTimeout(12000);
    p.on('console', (e) => {
        if (e.type() === 'error') qa.errors.push(e.text().slice(0, 300));
    });
    p.on('pageerror', (e) => qa.errors.push(e.message));
    p.on('request', (req) => {
        if (/^https?:/.test(req.url())) qa.network.push(req.url());
    });
    if (axe)
        await p.addInitScript({
            path: createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
        });
    await openInstrument(p, entry);
    return p;
};
const shot = async (p, name) => {
    await p.waitForTimeout(160);
    await p.screenshot({ path: root + '/' + name + '.jpg', quality: 91 });
};
const makeNoise = () => {
    const rate = 24000,
        n = 3 * rate,
        d = Buffer.alloc(44 + 2 * n);
    d.write('RIFF');
    d.writeUInt32LE(36 + 2 * n, 4);
    d.write('WAVEfmt ', 8);
    d.writeUInt32LE(16, 16);
    d.writeUInt16LE(1, 20);
    d.writeUInt16LE(1, 22);
    d.writeUInt32LE(rate, 24);
    d.writeUInt32LE(2 * rate, 28);
    d.writeUInt16LE(2, 32);
    d.writeUInt16LE(16, 34);
    d.write('data', 36);
    d.writeUInt32LE(2 * n, 40);
    let z = 671;
    for (let i = 0; i < n; i++) {
        z = (Math.imul(z, 1664525) + 1013904223) >>> 0;
        d.writeInt16LE(
            Math.round((z / 4294967296 - 0.5) * 44000 * 10 ** ((-3 * i) / (rate * 1.25))),
            44 + 2 * i,
        );
    }
    return { name: 'test-response.wav', mimeType: 'audio/wav', buffer: d };
};
try {
    const noScript = await browser.newPage({ javaScriptEnabled: false });
    await noScript.goto(pathToFileURL(path.resolve('Cantus Live.html')).href);
    const instructions = await noScript.locator('#loading').innerText();
    assert.match(instructions, /JavaScript/);
    assert.doesNotMatch(instructions, /Preparing|\.cmd\b/);
    await noScript.close();
    const unsupported = await browser.newPage();
    await unsupported.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
            return kind === 'webgl2' ? null : get.call(this, kind, ...args);
        };
    });
    await unsupported.goto(pathToFileURL(path.resolve('Cantus Live.html')).href);
    const advice = await unsupported.locator('#loading small').innerText();
    assert.match(advice, /WebGL 2/);
    assert.doesNotMatch(advice, /\.cmd\b/);
    const create = unsupported.locator('[data-do="create"]').first();
    assert.ok(await create.isVisible(), 'A missing graphics driver must not block creation');
    await create.click();
    const thumbnail = () =>
        unsupported.locator('#cm-world').evaluate((canvas) => {
            const context = canvas.getContext('2d');
            const image = context.getImageData(0, 0, canvas.width, canvas.height);
            let painted = 0;
            for (let i = 3; i < image.data.length; i += 4) if (image.data[i]) painted++;
            return painted;
        });
    const whole = await thumbnail();
    assert.ok(whole > 2000, 'The CPU renderer must paint the model');
    await unsupported.locator('[data-cm=clip]').click();
    const cut = await thumbnail();
    assert.ok(cut > 500 && cut < whole, 'Cutaway must remove the upper part of the model');
    const exported = unsupported.waitForEvent('download');
    await unsupported.locator('[data-cm=glb]').click();
    assert.equal((await readFile(await (await exported).path())).readUInt32LE(), 0x46546c67);
    await unsupported.close();
    const p = await setup(1366, 820, 'Cantus.qa.html');
    const click = (action) =>
            p
                .locator('[data-do="' + action + '"]')
                .first()
                .click(),
        select = (key, v) => p.locator('[data-key="' + key + '"]').selectOption(String(v));
    qa.gpu = await p.evaluate(() => cantus.view3d.gpu);
    console.log('Browser', qa.browser, 'WebGL renderer', qa.gpu);
    await shot(p, 'entry');
    await click('collection');
    await shot(p, 'library');
    for (const { id } of places) {
        await click('choose-' + id);
        await p.waitForFunction((id) => cantus.studio.c.id === id, id);
        const row = await p.evaluate(() => {
            const s = cantus.studio;
            const t = s.art.triangles;
            return {
                id: s.c.id,
                triangles: t,
                stations: s.g.stations.length,
                acousticFaces: s.g.faces.length,
                cells: s.g.cells.length,
                arrivals: s.solution.route.events.length,
            };
        });
        qa.geometry.push(row);
        await shot(p, id);
        if (surveys[id]) {
            await click('physics');
            await click('evidence');
            assert.ok((await p.locator('#aContent').innerText()).includes(surveys[id].scope));
            const profile = await p.locator('[data-do=survey-fit]').count();
            assert.equal(
                !!profile,
                ['pattadakal', 'hampi', 'cordoba', 'paris', 'istanbul'].includes(id),
            );
            if (id === 'paris') await shot(p, 'survey-comparison');
            if (!profile) {
                if (id === 'epidaurus') await shot(p, 'spatial-comparison');
                await click('survey-load');
                const last = await p
                    .locator('[data-key=probe] option')
                    .last()
                    .getAttribute('value');
                await select('probe', Number(last));
                const state = await p.evaluate(() => {
                    const s = cantus.studio;
                    return [
                        s.c.probe,
                        s.fit === null,
                        s.g.probe.L.every((v, i) => s.solution.L[i] === v),
                        s.g.probe.S.every((v, i) => s.solution.S[i] === v),
                    ];
                });
                assert.deepEqual(state, [Number(last), true, true, true]);
                if (id === 'epidaurus') {
                    await shot(p, 'spatial-seat');
                    assert.equal(await p.evaluate(() => cantus.studio.g.probe.degrees), 45);
                    await click('evidence');
                    await click('edge-map');
                    const rawParameter = async () =>
                        p.evaluate(() => {
                            const s = cantus.studio;
                            return [
                                s.c.sampling,
                                s.solution.calibration,
                                s.g.probe.seat,
                                s.solution.L[1] - s.g.ground(s.solution.L[0], s.solution.L[2]),
                            ];
                        });
                    const initial = await rawParameter();
                    assert.deepEqual(initial.slice(0, 3), ['ensemble', null, 1]);
                    assert(Math.abs(initial[3] - 0.8) < 1e-6);
                    await click('edge-miss');
                    assert.equal((await rawParameter())[2], combined.s2.t20.worst[0]);
                    assert.match(await p.locator('#aStats').innerText(), /Uncalibrated/);
                    await p
                        .locator('#aStats')
                        .evaluate((el) => el.scrollIntoView({ block: 'start' }));
                    await shot(p, 'ensemble-seat');
                    await click('evidence');
                    await click('finite-map');
                    assert.deepEqual((await rawParameter()).slice(0, 3), ['finite', null, 1]);
                    await click('edge-miss');
                    assert.equal((await rawParameter())[2], finite.s2.t20.worst[0]);
                    assert.match(await p.locator('#aStats').innerText(), /finite returns/i);
                    await shot(p, 'finite-seat');
                    await select('sampling', 'edges');
                    const edge = await rawParameter();
                    assert.equal(edge[1], null);
                    assert(Math.abs(edge[3] - 0.8) < 1e-6);
                    await select('sampling', 'directional');
                    assert.equal((await rawParameter())[0], 'directional');
                    await select('campaign', 's1');
                    await select('probe', 10);
                    await select('sampling', 'ensemble');
                    await p.evaluate(() => {
                        const s = cantus.studio;
                        s.restore(s.snapshot());
                    });
                    assert.deepEqual((await rawParameter()).slice(0, 3), ['ensemble', null, 11]);
                    await click('evidence');
                    await click('offset-map');
                    await select('probe', 227);
                    const mark = await p.evaluate(() => {
                        const s = cantus.studio;
                        const old = s.snapshot();
                        s.restore(old);
                        return [
                            s.c.campaign,
                            s.g.probe.seat,
                            s.solution.S,
                            s.c.temp,
                            s.c.rh,
                            s.c.pattern,
                        ];
                    });
                    assert.deepEqual(mark, ['s2', 228, [-5.75, 1.5, 3.55], 14, 86, 'omni']);
                    assert.match(await p.locator('#aContent').innerText(), /Point 228/);
                    await shot(p, 'offset-seat');
                    assert.equal(await p.evaluate(() => cantus.studio.c.sampling), 'aperture');
                    await click('previous-miss');
                    assert.equal(await p.evaluate(() => cantus.studio.g.probe.seat), 209);
                    assert.match(await p.locator('#aContent').innerText(), /T20 slope check/);
                    await click('largest-miss');
                    await select('sampling', 'calibrated');
                    const adjusted = await p.evaluate(() => {
                        const s = cantus.studio;
                        s.restore(s.snapshot());
                        const q = s.solution.calibration;
                        const signed = [s.g.probe.seat, q.raw, q.time, s.solution.response[2].c80];
                        s.pose.x += 0.1;
                        s.solve();
                        signed.push(s.solution.calibration);
                        return signed;
                    });
                    assert.equal(adjusted[0], 95);
                    assert(Math.abs(adjusted[1] - 1.638371) < 1e-5);
                    assert(Math.abs(adjusted[2] - 1.040115) < 1e-5);
                    assert.equal(adjusted[4], null);
                    assert.match(
                        await p.locator('#aStats').innerText(),
                        /Map calibration inactive/,
                    );
                    await click('calibrated-miss');
                    assert.equal(await p.evaluate(() => cantus.studio.g.probe.seat), 204);
                    assert.match(await p.locator('#aStats').innerText(), /Map calibration active/);
                    await shot(p, 'calibrated-seat');
                    // Point 204 is also in the adaptive outlier cycle. Return to the
                    // original seat explicitly before comparing the same band.
                    await select('probe', 94);
                    assert.equal(
                        await p.evaluate(() => cantus.studio.solution.response[2].c80),
                        adjusted[3],
                    );
                    await select('sampling', 'dense');
                    const dense = await p.evaluate(() => {
                        const a = cantus.studio.solution.response;
                        return (a[2].t20 + a[3].t20) / 2;
                    });
                    assert(Math.abs(dense - 1.308907) < 1e-5);
                    assert.equal(await p.evaluate(() => cantus.studio.g.probe.seat), 95);
                    await select('probe', 227);
                    await select('sampling', 'pooled');
                    const check = await p.evaluate(() => {
                        const s = cantus.studio;
                        s.restore(s.snapshot());
                        return [s.c.sampling, s.c.probe, s.g.poolCache.filter(Boolean).length];
                    });
                    assert.deepEqual(check, ['pooled', 227, 3]);
                    assert.match(await p.locator('#aContent').innerText(), /sector withheld/);
                    await select('sampling', 'single');
                    await select('campaign', 's1');
                    await select('probe', 140);
                    assert.deepEqual(await p.evaluate(() => cantus.studio.solution.S), [0, 1.5, 0]);
                }
                if (['rome', 'kanheri'].includes(id)) {
                    await click('evidence');
                    await shot(p, id + '-spectrum');
                    await click('spectrum-fit');
                    const profile = await p.evaluate(() => {
                        const s = cantus.studio;
                        const metric = s.fit.metric;
                        const value = s.solution.response[5][metric];
                        s.restore(s.snapshot());
                        return [
                            s.fit.kind,
                            s.fit.id,
                            s.c.probe,
                            value,
                            s.solution.response[5][metric],
                        ];
                    });
                    assert.deepEqual(profile.slice(0, 3), ['spectrum', id, 0]);
                    assert.ok(profile[3] > 0 && profile[3] === profile[4]);
                    await select('airModel', 'white');
                    const changed = await p.evaluate(() => {
                        const s = cantus.studio;
                        return [s.fit === null, s.c.airModel, s.g.bandAir[5].length];
                    });
                    assert.deepEqual(changed, [true, 'white', 48]);
                    await click('evidence');
                    await click('spectrum-fit');
                    await click('unfit');
                    assert.notEqual(
                        profile[3],
                        await p.evaluate(
                            () =>
                                cantus.studio.solution.response[5][
                                    cantus.studio.c.id === 'rome' ? 't30' : 't10'
                                ],
                        ),
                    );
                }
                if (id === 'rome') {
                    await click('evidence');
                    await click('curve-fit');
                    await select('probe', 17);
                    assert.equal(
                        await p.evaluate(() => {
                            const s = cantus.studio;
                            s.restore(s.snapshot());
                            return s.fit?.kind;
                        }),
                        'curve',
                    );
                    await shot(p, 'rotunda-fit');
                    await click('unfit');
                    await select('recess', 'mesh');
                    assert.equal(await p.evaluate(() => cantus.studio.c.recess), 'mesh');
                }
                if (id === 'kanheri') {
                    await select('stupa', 'tall');
                    assert.equal(await p.evaluate(() => cantus.studio.g.cave.height), 6.7);
                }

                await select('probe', -1);
            }
            if (profile) {
                await click('survey-fit');
                await select('probe', 1);
                const loaded = await p.evaluate(() => {
                    const s = cantus.studio;
                    const state = s.snapshot();
                    s.restore(state);
                    return [
                        s.c.mode,
                        s.fit.kind,
                        s.g.faces.length,
                        s.c.probe,
                        JSON.stringify(s.solution.S) === JSON.stringify(s.g.probe.S),
                        s.pose.y === s.g.probe.L[1],
                    ];
                });
                assert.equal(loaded[0], surveys[id].mode || 'reference');
                assert.equal(loaded[1], 'survey');
                assert.deepEqual(loaded.slice(3), [1, true, true]);
                await click('unfit');
                assert.equal(await p.evaluate(() => cantus.studio.fit), null);
            }
            await click('close');
            if (surveys[id].mode) {
                await shot(p, id + '-survey');
                await click('building');
                await select('mode', 'reference');
                await click('close');
            }
        }
        await click('view-orbit');
        await p.waitForTimeout(46);
        await click('view-section');
        await p.waitForTimeout(40);
        await click('view-walk');
        await click('collection');
    }
    await click('choose-york');
    await click('physics');
    // York Centre shares R02's floor coordinates. A real selection in
    // each direction must still change the listening height.
    await select('station', 1);
    const checkYork = async (station, survey, y) => {
        assert.equal(await p.locator('[data-key=station]').inputValue(), String(station));
        assert.equal(await p.locator('[data-key=survey]').inputValue(), String(survey));
        assert.equal(await p.evaluate(() => cantus.studio.pose.y), y);
    };
    await checkYork(1, -1, 1.6);
    await select('survey', 1);
    await checkYork(-1, 1, 1.2);
    await select('station', 1);
    await checkYork(1, -1, 1.6);
    await click('york');
    await select('survey', 8);
    await select('source', 1);
    assert.equal(await p.evaluate(() => cantus.studio.fit.kind), 'york-training');
    await p.locator('[data-key=paths]').check();
    await click('wave');
    await p.waitForFunction(() => !!cantus.studio.reference, null, { timeout: 35000 });
    qa.wave = await p.evaluate(() => {
        const s = cantus.studio.reference;
        return [s.agreement, s.overlap, s.qualified];
    });
    if (await p.locator('[data-key=hybrid]').count()) await p.locator('[data-key=hybrid]').check();
    await p.locator('#aStats').scrollIntoViewIfNeeded();
    await shot(p, 'readings');
    await click('close');
    await click('toggle');
    await p.waitForFunction(() => cantus.running && !!cantus.audio.graph?.branch);
    assert.equal(await p.evaluate(() => cantus.studio.usedWave), true);
    await p.evaluate(() => {
        const ctx = cantus.audio.ctx,
            an = ctx.createAnalyser();
        an.fftSize = 2048;
        cantus.audio.output.connect(an);
        window.peakTest = an;
    });
    await p.waitForTimeout(900);
    qa.peak = await p.evaluate(() => {
        const x = new Float32Array(2048);
        peakTest.getFloatTimeDomainData(x);
        return Math.max(...x.map(Math.abs));
    });
    assert(qa.peak > 1e-6 && qa.peak <= 0.65, 'No finite playback at York');
    await p.keyboard.down('w');
    await p.waitForTimeout(350);
    await p.keyboard.up('w');
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => cantus.studio.hybrid), false);
    await p.waitForFunction(() => cantus.studio.usedWave === false);
    await click('toggle');
    await click('physics');
    await p.locator('[data-key=ir]').setInputFiles(makeNoise());
    await p.waitForFunction(() => cantus.studio.measured?.t30[2] > 0);
    qa.decoded = await p.evaluate(() => cantus.studio.measured.t30);
    await click('measured');
    await click('close');
    await click('toggle');
    await p.waitForTimeout(500);
    await click('toggle');
    await click('design');
    await click('search');
    await p.waitForFunction(() => !!cantus.studio.search);
    qa.optimized = await p.evaluate(() => cantus.studio.search.options.map((p) => p.score));
    await click('apply-0');
    await click('archive');
    const get = async (k, ext) => {
        const saved = p.waitForEvent('download');
        await click(k);
        const d = await saved;
        const dest = root + '/test.' + ext;
        await d.saveAs(dest);
        return dest;
    };
    const project = await get('save', 'json'),
        gltf = await get('glb', 'glb'),
        report = await get('report', 'report.json');
    const glb = await readFile(gltf);
    assert.equal(glb.readUInt32LE(), 0x46546c67);
    assert.equal(glb.readUInt32LE(8), glb.length);
    qa.glb = glb.length;
    assert.equal(JSON.parse(await readFile(report, 'utf8')).estimate.response.length, 6);
    await click('pin');
    await click('close');
    await click('next');
    await click('archive');
    await click('swap');
    assert.equal(await p.evaluate(() => cantus.studio.c.id), 'york');
    await p.locator('[data-key=open]').setInputFiles(project);
    await p.waitForFunction(() => !cantus.studio.pane);
    await click('building');
    await click('live');
    await p.waitForFunction(() => cantus.studio.state.steps >= 4);
    qa.growth = await p.evaluate(() => cantus.studio.state.log.slice(-4));
    // A step taken before playback reaches the analyser lowers growth. Report
    // the series so a failure shows whether the first steps were silent.
    const growthSeries = qa.growth.map((s) => +s.growth.toFixed(5));
    assert(
        qa.growth.at(-1).growth > qa.growth[0].growth,
        'York growth did not rise over four steps: ' + JSON.stringify(growthSeries),
    );
    const size = () =>
        p.evaluate(() => {
            const target = cantus.studio.art.target;
            return [target.width, target.height];
        });
    const growing = await size();
    await click('close');
    await click('toggle');
    await p.waitForFunction(() => !cantus.running && !cantus.studio.reducedPreview);
    const paused = await size();
    assert.deepEqual(paused, [1366, 820]);
    console.log('York preview pixels, growing and paused', growing, paused);
    await click('classic');
    await p.locator('#architecture').click();
    await p.locator('#aName').waitFor();
    await click('source');
    await p.locator('[data-key=permission]').check();
    await p.locator('[data-key=file]').setInputFiles(makeNoise());
    await p.waitForFunction(() => cantus.audio.mode === 'file');
    await p.waitForTimeout(300);
    await click('toggle');
    await p.close();
    console.log('QA', qa.wave, qa.peak, qa.glb);
    console.log('York growth over four steps', growthSeries);
    const pub = await setup(1366, 820, 'Cantus Live.html', true);
    assert.equal(await pub.evaluate(() => !!window.cantus), false);
    for (const [width, height] of [
        [1366, 820],
        [390, 844],
        [320, 667],
        [812, 375],
    ]) {
        await pub.setViewportSize({ width, height });
        for (const menu of [
            'entry',
            'collection',
            'building',
            'physics',
            'evidence',
            'design',
            'archive',
            'source',
            'walk',
        ]) {
            if (menu === 'evidence') await pub.locator('.aNav [data-do=building]').click();
            if (menu !== 'entry')
                await pub
                    .locator('[data-do="' + menu + '"]')
                    .first()
                    .click();
            const problems = await pub.evaluate(() =>
                [
                    ...document.querySelectorAll(
                        '#studio .aTop,#studio .aTitle,#studio .aNav,#studio .aDrawer,#aContent,#studio .aPlans button',
                    ),
                ]
                    .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 3)
                    .map((e) => [e.className, e.clientWidth, e.scrollWidth]),
            );
            if (problems.length) qa.layout.push([width, menu, problems]);
            if (width === 390 && ['entry', 'collection', 'physics', 'evidence'].includes(menu))
                await shot(pub, 'mobile-' + menu);
            if (width === 390 || width === 1366) {
                const issues = await pub.evaluate(async () =>
                    (
                        await axe.run(document, {
                            runOnly: {
                                type: 'tag',
                                values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
                            },
                        })
                    ).violations.map((v) => [v.id, v.nodes.slice(0, 6).map((n) => n.target)]),
                );
                if (issues.length) qa.axes.push({ width, menu, issues });
            }
            if (menu !== 'entry') await pub.locator('[data-do=close]').click();
        }
    }
    await pub.close();
    assert.equal(qa.geometry.length, 12);
    assert.deepEqual(qa.errors, []);
    assert.deepEqual(qa.network, []);
    assert.deepEqual(qa.layout, []);
    assert.deepEqual(qa.axes, []);
} finally {
    await writeFile(root + '/browser.json', JSON.stringify(qa, null, 2));
    await browser.close();
    console.log(
        JSON.stringify({ errors: qa.errors, layout: qa.layout, axes: qa.axes }).slice(0, 1100),
    );
}
