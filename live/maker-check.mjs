import { launchOfflineBrowser, openInstrument } from './tests/offline-browser.mjs';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { zipSync, unzipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import { generate, families } from './maker/building.mjs';
import { response } from './maker/plate.mjs';
import { sections, dxf } from './maker/drawings.mjs';
const dir = 'reports/creator';
await mkdir(dir, { recursive: true });
const b = await launchOfflineBrowser();
const errors = [],
    checks = [];
try {
    const p = await b.newPage({ viewport: { width: 1440, height: 960 }, acceptDownloads: true });
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => {
        if (/^https?:/.test(r.url())) errors.push('External ' + r.url());
    });
    await openInstrument(p);
    await p.locator('[data-do="create"]').first().click();
    const button = (a) => p.locator('[data-cm="' + a + '"]');
    const click = (a) => button(a).click();
    const current = () =>
        p.evaluate(() => {
            const m = cantus.studio.maker;
            return {
                drive: m.drive,
                summary: m.r.summary,
                bounds: m.model.bounds.size,
                kind: m.design.id,
                ready: m.ready,
                columns: m.model.members.length,
            };
        });
    const upload = async (name, buffer, mimeType = 'application/octet-stream') => {
        await p.locator('#cm-file').setInputFiles({ name, buffer: Buffer.from(buffer), mimeType });
        await p.waitForFunction(() => !cantus.studio.maker.busy);
    };
    const shot = async (name) => p.screenshot({ path: dir + '/' + name + '.jpg', quality: 92 });
    const save = async (k, name) => {
        const wait = p.waitForEvent('download');
        await click(k);
        const download = await wait;
        await download.saveAs(dir + '/' + name);
        return readFile(dir + '/' + name);
    };
    assert.equal((await current()).kind, 'hall');
    await shot('create');
    await click('plate');
    await shot('plate');
    await click('sheet');
    await shot('sheet');
    await click('model');
    // The fixture contains one isolated written pitch, a rest, two voices
    // and a transposition. No notation is synthesized or played.
    const xml =
        '<score-partwise version="4.0"><part id="P1"><measure number="1"><attributes><divisions>4</divisions><transpose><chromatic>-2</chromatic></transpose></attributes><direction><sound tempo="60"/></direction><note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration></note><backup><duration>4</duration></backup><note><rest/><duration>8</duration></note></measure></part></score-partwise>';
    await upload('pitch.musicxml', xml);
    const a = await current();
    assert.equal(a.drive.kind, 'MusicXML');
    assert.equal(a.drive.seconds, 2);
    assert.equal(a.drive.entries[0].hz, 440);
    assert.equal(a.drive.entries[0].frames[11], 0);
    const mxl = zipSync({
        'META-INF/container.xml': strToU8(
            '<container><rootfiles><rootfile full-path="p.musicxml"/></rootfiles></container>',
        ),
        'p.musicxml': strToU8(xml),
    });
    await upload('pitch.mxl', mxl);
    assert.deepEqual((await current()).drive, a.drive);
    const project = await save('json', 'score.json');
    await upload('broken.xml', '<unclosed>');
    assert.match(await p.locator('#cm-status').innerText(), /retained/);
    // Non-musical calibration signal, one channel of PCM.
    const rate = 24000,
        sound = Buffer.alloc(44 + 2 * rate);
    for (const [at, str] of [
        [0, 'RIFF'],
        [8, 'WAVEfmt '],
        [36, 'data'],
    ])
        sound.write(str, at);
    for (const [at, num] of [
        [4, sound.length - 8],
        [16, 16],
        [24, rate],
        [28, 2 * rate],
        [40, sound.length - 44],
    ])
        sound.writeUInt32LE(num, at);
    for (const [at, num] of [
        [20, 1],
        [22, 1],
        [32, 2],
        [34, 16],
    ])
        sound.writeUInt16LE(num, at);
    for (let i = 0; i < rate; i++)
        sound.writeInt16LE(Math.round(12000 * Math.sin((2 * Math.PI * 347 * i) / rate)), 44 + i * 2);
    await upload('test.wav', sound, 'audio/wav');
    const audio = await current();
    assert.equal(audio.drive.kind, 'Recording');
    assert(Math.abs(audio.drive.entries[0].hz - 347) < 0.51);
    assert.notDeepEqual(audio.bounds, a.bounds);
    // Model a two-hour compressed input without allocating or playing it.
    // The previous design must survive a rejection before Web Audio decodes.
    await p.evaluate(() => {
        window.decodeCount = 0;
        window.originalAudio = Audio;
        window.originalDecoder = OfflineAudioContext.prototype.decodeAudioData;
        window.Audio = class {
            get duration() {
                return 7200;
            }
            set src(value) {
                if (!value.startsWith('blob:')) throw Error('Expected local audio metadata.');
                queueMicrotask(() => this.onloadedmetadata());
            }
            removeAttribute() {}
            load() {}
        };
        OfflineAudioContext.prototype.decodeAudioData = async () => {
            window.decodeCount++;
            throw Error('Unexpected full decode');
        };
    });
    try {
        await upload('long.mp3', [1, 2, 3], 'audio/mpeg');
        assert.equal(await p.evaluate(() => window.decodeCount), 0);
        assert.match(await p.locator('#cm-status').innerText(), /retained.*five minutes/i);
        assert.deepEqual(await current(), audio);
    } finally {
        await p.evaluate(() => {
            window.Audio = window.originalAudio;
            OfflineAudioContext.prototype.decodeAudioData = window.originalDecoder;
        });
    }
    await upload('saved.json', project, 'application/json');
    assert.deepEqual(await current(), a);
    await click('lab');
    assert.equal((await current()).drive.kind, 'Laboratory force');
    // Pause after reading the real File. Releasing text in the same task as
    // Close exercises completion before the dialog's queued close event.
    const beforeClose = await current();
    const originalLabel = await p.locator('#cm-label').innerText();
    for (const [name, data, method] of [
        ['pitch.musicxml', xml, 'text'],
        ['pitch.mxl', mxl, 'arrayBuffer'],
        ['test.wav', sound, 'arrayBuffer'],
        ['saved.json', project, 'text'],
    ]) {
        const gate = await p.evaluateHandle((method) => {
            const hold = Promise.withResolvers();
            document.querySelector('#cm-file').addEventListener(
                'change',
                (event) => {
                    const file = event.target.files[0];
                    const read = file[method].bind(file);
                    file[method] = async () => {
                        const result = await read();
                        hold.ready = true;
                        await hold.promise;
                        return result;
                    };
                },
                { once: true, capture: true },
            );
            return hold;
        }, method);
        await p.locator('#cm-file').setInputFiles({
            name,
            buffer: Buffer.from(data),
            mimeType: 'application/octet-stream',
        });
        await p.waitForFunction((hold) => hold.ready, gate);
        const open = p.locator('[data-do="create"]').first();
        if (method === 'text') {
            await button('close').evaluate((button, hold) => {
                button.click();
                hold.resolve();
            }, gate);
            await open.click();
        } else {
            if (name === 'test.wav') await p.keyboard.press('Escape');
            else await click('close');
            await open.click();
            await gate.evaluate((hold) => hold.resolve());
        }
        await gate.dispose();
        await p.waitForFunction(() => !cantus.studio.maker.busy);
        assert.equal(await p.locator('#cm-label').innerText(), originalLabel, name + ' cancelled');
        assert.deepEqual(await current(), beforeClose, name + ' preserved the previous design');
    }
    await click('demo');
    assert.equal((await current()).drive.kind, 'BWV 846');
    for (const { id } of families) {
        await p.locator('#cm select[name=id]').selectOption(id);
        await p.waitForFunction(
            (id) => cantus.studio.maker.design.id === id && !cantus.studio.maker.pending,
            id,
        );
        const file = await save('all', id + '.zip'),
            files = unzipSync(file);
        assert.equal(Object.keys(files).length, 10);
        assert.equal(files['Plate.png'][0], 137);
        const read = (k) => new TextDecoder().decode(files[k]);
        const json = JSON.parse(read('Design.json'));
        const model = generate(response(json.plate, json.drive), json.design);
        const cuts = sections(model);
        const glb = Buffer.from(files['Building.glb']);
        assert.equal(glb.toString('ascii', 0, 4), 'glTF');
        const size = glb.readUInt32LE(12);
        const meta = JSON.parse(glb.toString('utf8', 20, 20 + size));
        let tris = 0;
        assert.equal(meta.meshes.length, Object.keys(model.buffers).length);
        for (const node of meta.nodes.filter((q) => q.mesh != null)) {
            const primitive = meta.meshes[node.mesh].primitives[0],
                a = meta.accessors[primitive.attributes.POSITION],
                v = meta.bufferViews[a.bufferView];
            const start = 28 + size + (a.byteOffset || 0) + (v.byteOffset || 0);
            const expected = model.buffers[node.name];
            assert.equal(expected.length, a.count * 3);
            assert.equal(a.componentType, 5126);
            assert(
                glb.subarray(start, start + expected.byteLength).equals(Buffer.from(expected.buffer)),
                id + ' changed coordinates',
            );
            tris += a.count / 3;
        }
        for (const [i, key] of ['Plan', 'Section-A', 'Section-B'].entries())
            assert.equal(read(key + '.dxf'), dxf(cuts[i]));
        assert.equal(read('Plate.csv').split('\n').length, 97);
        assert.equal(read('Columns.csv').trimEnd().split('\n').length, model.members.length + 1);
        assert(!/NaN|Infinity|undefined/.test(read('Blueprint.svg')));
        await writeFile(dir + '/' + id + '.glb', glb);
        if (id === 'hall') {
            await writeFile(dir + '/Blueprint.svg', files['Blueprint.svg']);
            await click('clip');
            await shot('cutaway');
            await click('clip');
        }
        checks.push({
            id,
            tris,
            extents: model.bounds.size,
            columns: model.members.length,
            segments: cuts.map((q) => q.lines.length),
        });
    }
    for (const width of [1440, 1024, 830, 768, 390, 320]) {
        await p.setViewportSize({ width, height: 844 });
        const visible = await p.evaluate(() => {
            const root = document.getElementById('cm');
            return [
                root.scrollWidth - root.clientWidth,
                Array.from(root.querySelectorAll('button:not([hidden])')).every(
                    (b) => b.getBoundingClientRect().right <= innerWidth + 1,
                ),
            ];
        });
        assert.deepEqual(visible, [0, true], String(width) + 'px layout');
    }
    await click('close');
    assert.equal(await p.locator('#cm').isVisible(), false);
    assert.deepEqual(errors, []);
    const report = {
        browser: b.version(),
        frequenciesHz: [a.drive.entries[0].hz, audio.drive.entries[0].hz],
        checks,
        errors,
    };
    await writeFile(dir + '/checks.json', JSON.stringify(report, null, 2) + '\n');
    console.log(
        'Verified MusicXML, MXL, WAV, JSON reload and ' + checks.length + ' same-mesh export packages.',
    );
} finally {
    await b.close();
}
