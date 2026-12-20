import { comparePage } from './tests/print-reference.mjs';
import { launchOfflineBrowser, openInstrument } from './tests/offline-browser.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { target, pdfTarget } from './tests/print-fixture.mjs';
import { shapes } from './maker/symbols.mjs';
import { scannedPDF } from './tests/scanned-pdf.mjs';
import { generate } from './maker/building.mjs';
import { response } from './maker/plate.mjs';
import { dxf, sections } from './maker/drawings.mjs';

const b = await launchOfflineBrowser();
const errors = [];
try {
    const p = await b.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
    p.setDefaultTimeout(45000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => {
        if (/^https?:/.test(r.url())) errors.push('External ' + r.url());
    });
    await p.context().setOffline(true);
    await openInstrument(p);
    await p.locator('[data-do=create]').first().click();
    const button = (name) => p.locator('[data-cm=' + name + ']');
    const editor = (name) => p.locator('#cs-' + name);
    const picker = p.locator('#cm-file');
    const status = () => p.locator('#cm-status').innerText();
    const state = () =>
        p.evaluate(() => {
            const m = cantus.studio.maker;
            return {
                ready: m.ready,
                drive: m.drive,
                bounds: m.model.bounds.size,
                rows: m.printed?.map((pg) => pg.rows.length),
                model: m.model.members.length,
            };
        });
    const file = (name, mimeType, buffer) => ({ name, mimeType, buffer: Buffer.from(buffer) });
    const pdf = (...pages) => file('test.pdf', 'application/pdf', pdfTarget(pages));
    const wait = () =>
        p.waitForFunction(() => !cantus.studio.maker.busy, null, { timeout: 120000 });
    const upload = async (input) => {
        await picker.setInputFiles(input);
        await wait();
        return state();
    };
    const chart = target();
    const blank = target({ head: false });
    const bitmap = async (data, mime) => {
        const result = await p.evaluate(
            ({ pixels, w, h, mime }) => {
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d'),
                    rgba = ctx.createImageData(w, h),
                    bytes = atob(pixels);
                for (let i = 0; i < bytes.length; i++) {
                    rgba.data.fill(bytes.charCodeAt(i), i * 4, i * 4 + 3);
                    rgba.data[4 * i + 3] = 255;
                }
                ctx.putImageData(rgba, 0, 0);
                return canvas.toDataURL(mime, 0.96);
            },
            {
                pixels: Buffer.from(data.gray).toString('base64'),
                w: data.width,
                h: data.height,
                mime,
            },
        );
        assert.ok(result.startsWith('data:' + mime + ';'));
        return file('staff.' + mime.slice(6), mime, Buffer.from(result.split(',')[1], 'base64'));
    };
    const [png, jpg, webp, empty] = await Promise.all([
        bitmap(chart, 'image/png'),
        bitmap(target({ skew: 0.036 }), 'image/jpeg'),
        bitmap(chart, 'image/webp'),
        bitmap(blank, 'image/png'),
    ]);
    const scan = await upload(
        file(
            'scanned.pdf',
            'application/pdf',
            scannedPDF(target({ width: 947, height: 243, skew: 0.036 })),
        ),
    );
    assert.deepEqual(scan.rows, [1]);
    assert.equal(scan.drive.entries[0].hz, 440);
    // Simulate a browser that revokes the handle when the file picker is reset.
    await picker.evaluate((input) => {
        const read = File.prototype.arrayBuffer;
        input.addEventListener(
            'change',
            () => {
                const selected = input.files[0];
                selected.arrayBuffer = async () => {
                    await Promise.resolve();
                    if (input.files[0] !== selected)
                        throw Error('File selection released before read');
                    return read.call(selected);
                };
            },
            { capture: true, once: true },
        );
    });
    const a = await upload(pdf(blank, chart));
    assert.equal(await picker.inputValue(), '');
    assert.ok(a.ready);
    assert.equal(a.drive.kind, 'Printed score', await status());
    assert.deepEqual(a.rows, [0, 1]);
    assert.equal(a.drive.entries.length, 1);
    assert.equal(a.drive.entries[0].hz, 440);
    assert.equal(a.drive.seconds, 0.5);
    assert.deepEqual(a.drive.scan.skipped, [1]);
    assert.equal(a.drive.scan.uncertain, 1);
    // WebKit can reject a selected File's direct read with NotReadableError.
    // Exercise the second API with the picker, PDF worker and original bytes.
    await picker.evaluate((input) => {
        input.addEventListener(
            'change',
            () => {
                const file = input.files[0];
                file.arrayBuffer = async () => {
                    throw new DOMException('The I/O read operation failed.', 'NotReadableError');
                };
            },
            { capture: true, once: true },
        );
    });
    const recovered = await upload({ ...pdf(blank, chart), name: 'Recovered.pdf' });
    assert.equal(await p.locator('#cm-label').textContent(), 'Recovered.pdf', await status());
    assert.deepEqual(recovered.drive, a.drive);
    const review = async () => {
        await button('review').click();
        await p.locator('#cs[open]').waitFor();
    };
    await review();
    assert.equal(await editor('page').inputValue(), '1');
    await editor('prev').click();
    assert.equal(await editor('add').isDisabled(), true);
    await editor('next').click();
    assert.equal(await editor('pitch').textContent(), 'A4');
    await editor('clef').selectOption('bass');
    assert.equal(await editor('pitch').textContent(), 'C3');
    await editor('key').selectOption('2');
    assert.equal(await editor('pitch').textContent(), 'C♯3');
    await editor('acc').selectOption('0');
    assert.equal(await editor('pitch').textContent(), 'C3');
    await editor('discard').click();
    assert.deepEqual(await state(), a);
    await review();
    await editor('up').click();
    await editor('beats').selectOption('2');
    assert.equal(await editor('pitch').textContent(), 'B4');
    await editor('apply').click();
    const changed = await state();
    assert.ok(changed.ready);
    assert.ok(Math.abs(changed.drive.entries[0].hz - 493.8833) < 0.001);
    assert.equal(changed.drive.seconds, 1);
    assert.equal(changed.drive.scan.uncertain, 0);
    assert.notDeepEqual(changed.bounds, a.bounds);
    await review();
    await editor('remove').click();
    await editor('apply').click();
    assert.match(await editor('error').innerText(), /at least one/);
    await editor('add').click();
    const rect = await editor('overlay').boundingBox();
    await editor('overlay').click({ position: { x: rect.width / 2, y: rect.height / 2 } });
    assert.equal(await editor('pitch').textContent(), 'B4');
    await editor('discard').click();
    const waitDownload = p.waitForEvent('download');
    await button('all').click();
    const out = await waitDownload,
        files = unzipSync(await readFile(await out.path()));
    await wait();
    assert.equal(Object.keys(files).length, 10);
    assert.equal(Buffer.from(files['Building.glb']).toString('ascii', 0, 4), 'glTF');
    const text = (name) => new TextDecoder().decode(files[name]);
    assert.match(text('Blueprint.svg'), /Printed score/i);
    const json = JSON.parse(text('Design.json'));
    assert.deepEqual(json.drive, changed.drive);
    assert.doesNotMatch(text('Design.json'), /preview|data:image|test\.pdf|Recovered\.pdf|anchors/);
    const model = generate(response(json.plate, json.drive), json.design);
    const cuts = sections(model);
    for (const [i, key] of ['Plan', 'Section-A', 'Section-B'].entries())
        assert.equal(text(key + '.dxf'), dxf(cuts[i]));
    const restored = await upload(file('Design.json', 'application/json', files['Design.json']));
    assert.deepEqual(restored.drive, changed.drive);
    assert.deepEqual(restored.bounds, changed.bounds);
    assert.equal(await button('review').isHidden(), true);
    for (const image of [png, jpg, webp]) {
        const current = await upload(image);
        assert.equal(current.drive.entries[0].hz, 440, await status());
        assert.deepEqual(current.bounds, a.bounds);
        assert.deepEqual(current.rows, [1]);
        assert.equal(await button('review').isVisible(), true);
    }
    const batch = await upload([png, empty, pdf(blank, chart), jpg]);
    assert.deepEqual(batch.rows, [1, 0, 0, 1, 1]);
    assert.deepEqual(batch.drive.scan.skipped, [2, 3]);
    assert.equal(batch.drive.scan.notes, 3);
    await p.setViewportSize({ width: 360, height: 800 });
    await review();
    await editor('plus').click();
    await editor('flags').click();
    assert.equal(await editor('page').inputValue(), '3');
    await editor('page-use').uncheck();
    assert.equal(await editor('staff').isDisabled(), true);
    await editor('fit').click();
    assert.ok(await p.locator('#cs').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
    await editor('discard').click();
    await p.setViewportSize({ width: 1400, height: 900 });
    for (const invalid of [
        empty,
        file('bad.pdf', 'application/pdf', 'bad pdf'),
        file('bad.jpg', 'image/jpeg', 'invalid'),
        [png, file('audio.wav', 'audio/wav', 'invalid')],
        pdf(...Array(49).fill(blank)),
    ]) {
        assert.deepEqual(await upload(invalid), batch);
        assert.match(await status(), /Previous design retained/);
    }
    await picker.setInputFiles(pdf(...Array(12).fill(chart)));
    await button('abort').click();
    await wait();
    assert.match(await status(), /cancelled/);
    assert.deepEqual(await state(), batch);
    await review();
    await editor('page-use').uncheck();
    await editor('apply').click();
    const excluded = await state();
    assert.deepEqual(excluded.drive.scan.skipped, [1, 2, 3]);
    assert.equal(excluded.drive.scan.notes, 2);
    assert.deepEqual(await upload(empty), excluded);
    await button('manual').click();
    await editor('new').click();
    const manual = await editor('overlay').boundingBox();
    for (const y of [92, 148, 127])
        await editor('overlay').click({
            position: { x: manual.width * 0.5, y: (manual.height * y) / 240 },
        });
    assert.equal(await editor('pitch').textContent(), 'A4');
    await editor('apply').click();
    assert.deepEqual((await state()).bounds, a.bounds);
    // A wide, thin plate can resolve the chart's A4, but not A6. A readable
    // source that fails the solver must not replace the last usable project.
    for (const key of ['a', 'mm']) {
        await p.locator('#cm [name=' + key + ']').evaluate((input) => {
            input.value = '1';
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
    }
    await p.waitForFunction(() => !cantus.studio.maker.pending);
    const usable = await state();
    assert.ok(usable.ready);
    const label = await p.locator('#cm-label').innerText();
    const high =
        '<score-partwise><part><measure><note><pitch><step>A</step><octave>6</octave></pitch><duration>1</duration></note></measure></part></score-partwise>';
    const rejected = await upload(file('high.musicxml', 'application/xml', high));
    assert.match(await status(), /Previous design retained.*bandwidth/);
    assert.deepEqual(rejected, usable);
    assert.equal(await p.locator('#cm-label').innerText(), label);
    await review();
    for (let i = 0; i < 14; i++) await editor('up').click();
    assert.equal(await editor('pitch').textContent(), 'A6');
    await editor('apply').click();
    assert.ok(await p.locator('#cs[open]').isVisible());
    assert.match(await editor('error').innerText(), /bandwidth/);
    assert.equal(await editor('pitch').textContent(), 'A6');
    assert.deepEqual(await state(), usable);
    await editor('discard').click();
    const exportReady = p.waitForEvent('download');
    await button('json').click();
    const download = await exportReady;
    const saved = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.deepEqual(saved.drive, usable.drive);
    assert.deepEqual(saved.bounds.size, usable.bounds);
    await button('reset').click();
    assert.deepEqual((await state()).bounds, a.bounds);
    console.log(
        'PDF, PNG, JPEG, WebP, batch, edits, phone, recovery, cancellation, GLB, sheets and JSON passed.',
    );
    // Degraded illumination gradient + 16th-note beams + quarter rest + tight second + triage UI
    const degraded = (() => {
        const width = 950, height = 240, gap = 12, mid = 120;
        const { gray } = target({ width, height, gap, head: false });
        const ink = (x, y) => {
            if (x >= 0 && x < width && y >= 0 && y < height) gray[y * width + x] = 10;
        };
        const stamp = (name, x, y) => {
            const [w, base, ...rows] = shapes[name];
            for (const [j, bits] of rows.entries())
                for (let i = 0; i < w; i++) if (Math.floor(bits / 2 ** i) % 2) ink(x + i, y + j - base);
        };
        stamp('treble', 44, mid + gap);
        // Tight second (F4 + G4)
        for (let dy = -6; dy <= 6; dy++) {
            for (let dx = -7; dx <= 7; dx++) {
                if (((dx + 0.45 * dy) / (0.57 * gap)) ** 2 + (dy / (0.48 * gap)) ** 2 < 1) {
                    ink(220 + dx, mid + 18 + dy);
                    ink(233 + dx, mid + 12 + dy);
                }
            }
        }
        for (let y = mid - 24; y <= mid + 18; y++) { ink(226, y); ink(227, y); }
        // Quarter rest
        stamp('rest', 340, mid);
        // Two 16th notes (double beam)
        stamp('black', 440, mid + 6);
        stamp('black', 484, mid + 6);
        for (let y = mid - 38; y <= mid + 6; y++) {
            ink(453, y); ink(454, y);
            ink(497, y); ink(498, y);
        }
        for (let b = 0; b < 2; b++)
            for (let dy = 0; dy < 4; dy++)
                for (let x = 453; x <= 498; x++) ink(x, mid - 38 + b * 8 + dy);
        // Apply uneven shadow gradient across the score
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const bg = Math.round(248 - 160 * (x / width));
                const i = y * width + x;
                gray[i] = gray[i] < 128 ? Math.max(8, Math.round(bg * 0.35)) : bg;
            }
        }
        return { gray, width, height };
    })();
    const upgraded = await upload(await bitmap(degraded, 'image/png'));
    assert.ok(upgraded.ready);
    assert.equal(upgraded.drive.scan.notes, 4, 'Tight second + 16th pair should yield 4 notes');
    assert.ok(upgraded.drive.seconds >= 1.25, 'Quarter rest must advance total duration');
    await review();
    assert.ok(Number(await editor('triage-badge').textContent()) >= 0);
    await editor('triage').click();
    assert.equal(await editor('triage').getAttribute('aria-pressed'), 'true');
    assert.ok((await p.locator('#cs-triage-list .cs-triage-item').count()) >= 1);
    await p.setViewportSize({ width: 360, height: 800 });
    assert.ok(await p.locator('#cs').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
    await p.setViewportSize({ width: 1400, height: 900 });
    await editor('discard').click();
    console.log('Degraded gradient, tight seconds, 16th beams, rests, and triage UI passed.');
    // Optional local scans. Store only a view of the generated hall.
    for (const input of process.argv.slice(2)) {
        const current = await upload(input);
        assert.equal(current.drive.kind, 'Printed score', await status());
        assert.ok(current.ready);
        assert.doesNotMatch(await status(), /retained\. |cancelled/);
        assert.equal(await p.locator('#cm-label').textContent(), path.basename(input));
        console.log(
            path.basename(input),
            JSON.stringify(current.drive.scan),
            JSON.stringify(current.rows),
        );
        await comparePage(p, input);
        if (path.basename(input) === 'Joplin1902.pdf') {
            assert.deepEqual(current.rows, [0, 8, 10, 12, 12, 8]);
            await mkdir('reports/printed', { recursive: true });
            await p.screenshot({ path: 'reports/printed/hall.jpg', quality: 93 });
        }
        if (path.basename(input) === 'Foster1848.pdf') assert.deepEqual(current.rows, [10, 12, 12]);
    }
    // Release the completed editor's WebGL contexts and page images before
    // loading a second copy of Cantus on software-rendered desktops.
    await p.close();
    assert.equal(b.contexts().length, 0);
    // Exercise a fresh realm missing the map additions used by PDF.js.
    const older = await b.newPage();
    await older.context().setOffline(true);
    older.on('pageerror', (e) => errors.push(e.message));
    older.on('request', (r) => {
        if (/^https?:/.test(r.url())) errors.push('External ' + r.url());
    });
    await older.addInitScript(() => {
        for (const prototype of [Map.prototype, WeakMap.prototype]) {
            delete prototype.getOrInsert;
            delete prototype.getOrInsertComputed;
        }
    });
    await openInstrument(older);
    await older.locator('[data-do=create]').first().click();
    await older.locator('#cm-file').setInputFiles(pdf(blank, chart));
    await older.waitForFunction(() => !cantus.studio.maker.busy);
    const restoredChart = await older.evaluate(() => cantus.studio.maker.drive);
    assert.equal(
        restoredChart.kind,
        'Printed score',
        await older.locator('#cm-status').innerText(),
    );
    assert.deepEqual(restoredChart.scan.skipped, [1]);
    assert.equal(restoredChart.entries[0].hz, 440);
    await older.close();
    assert.deepEqual(errors, []);
    console.log('No external requests or uncaught page errors.');
} finally {
    await b.close();
}
