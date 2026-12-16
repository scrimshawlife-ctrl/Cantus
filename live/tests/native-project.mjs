import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { zipSync, unzipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import { response } from '../maker/plate.mjs';
import { generate } from '../maker/building.mjs';
import { sections, dxf, sheet, schedule } from '../maker/drawings.mjs';
import { target, pdfTarget } from './print-fixture.mjs';

// A single printed calibration mark and a mono measurement tone. No playback.
export function png({ width, height, gray }) {
    function chunk(tag, data) {
        const block = Buffer.alloc(data.length + 12);
        block.writeUInt32BE(data.length);
        block.write(tag, 4);
        block.set(data, 8);
        block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4);
        return block;
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    const pixels = Buffer.alloc(height * (width + 1));
    for (let y = 0; y < height; y++)
        pixels.set(gray.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
    return Buffer.concat([
        Buffer.from('89504e470d0a1a0a', 'hex'),
        chunk('IHDR', header),
        chunk('IDAT', deflateSync(pixels)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

export function calibrationWave() {
    const rate = 24000;
    const wave = Buffer.alloc(44 + 2 * rate);
    wave.write('RIFF');
    wave.write('WAVEfmt ', 8);
    wave.write('data', 36);
    for (const [offset, value] of [
        [4, wave.length - 8],
        [16, 16],
        [24, rate],
        [28, 2 * rate],
        [40, 2 * rate],
    ])
        wave.writeUInt32LE(value, offset);
    for (const [offset, value] of [
        [20, 1],
        [22, 1],
        [32, 2],
        [34, 16],
    ])
        wave.writeUInt16LE(value, offset);
    for (let i = 0; i < rate; i++)
        wave.writeInt16LE(Math.round(12000 * Math.sin((2 * Math.PI * 347 * i) / rate)), 44 + i * 2);
    return wave;
}

export function inputs() {
    const mark = target();
    const xml = strToU8(
        '<score-partwise version="4.0"><part id="P1"><measure number="1"><attributes><divisions>4</divisions></attributes><note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration></note></measure></part></score-partwise>',
    );
    const mxl = zipSync({
        'META-INF/container.xml': strToU8(
            '<container><rootfiles><rootfile full-path="p.musicxml"/></rootfiles></container>',
        ),
        'p.musicxml': xml,
    });
    return [
        ['pdf', 'Printed score', pdfTarget([target({ head: false }), mark]), 440],
        ['png', 'Printed score', png(mark), 440],
        ['musicxml', 'MusicXML', xml, 440],
        ['mxl', 'MusicXML', mxl, 440],
        ['wav', 'Recording', calibrationWave(), 347],
    ];
}

// Recompute each cut from the positions actually stored in the exported GLB.
export function verifyProject(bytes, kind, hz) {
    const files = unzipSync(bytes);
    const text = (key) => new TextDecoder().decode(files[key]);
    assert.equal(Object.keys(files).length, 10);
    const design = JSON.parse(text('Design.json'));
    assert.equal(design.schema, 'cantus-plate-1');
    assert.equal(design.drive.kind, kind);
    assert.ok(Math.abs(design.drive.entries[0].hz - hz) < 0.51);
    assert.doesNotMatch(text('Design.json'), /data:image|calibration #/);
    const plate = response(design.plate, design.drive);
    const model = generate(plate, design.design);
    const glb = Buffer.from(files['Building.glb']);
    assert.equal(glb.readUInt32LE(0), 0x46546c67);
    assert.equal(glb.readUInt32LE(4), 2);
    assert.equal(glb.readUInt32LE(8), glb.length);
    const length = glb.readUInt32LE(12);
    const doc = JSON.parse(glb.toString('utf8', 20, 20 + length));
    const buffers = {};
    let triangles = 0;
    for (const node of doc.nodes.filter((n) => n.mesh != null)) {
        const primitive = doc.meshes[node.mesh].primitives[0];
        const a = doc.accessors[primitive.attributes.POSITION];
        const view = doc.bufferViews[a.bufferView];
        const start = 28 + length + (view.byteOffset || 0) + (a.byteOffset || 0);
        assert.equal(a.componentType, 5126);
        assert.equal(a.type, 'VEC3');
        assert.equal(a.count % 3, 0);
        const xyz = new Float32Array(glb.buffer, glb.byteOffset + start, 3 * a.count);
        const expected = model.buffers[node.name];
        assert.equal(xyz.length, expected.length);
        for (let i = 0; i < xyz.length; i++)
            assert.ok(Math.abs(xyz[i] - expected[i]) < 0.00001, 'GLB differs from Design.json');
        buffers[node.name] = xyz;
        triangles += a.count / 3;
    }
    assert.deepEqual(Object.keys(buffers).sort(), Object.keys(model.buffers).sort());
    const fromFile = { ...model, buffers };
    const cuts = sections(fromFile);
    for (const [i, name] of ['Plan', 'Section-A', 'Section-B'].entries())
        assert.equal(text(name + '.dxf') === dxf(cuts[i]), true, name + ' cut differs from GLB');
    const svg = sheet(fromFile, cuts, plate, design.design, design.plate, design.drive);
    assert.equal(text('Blueprint.svg') === svg, true, 'SVG differs from GLB');
    assert.equal(text('Columns.csv') === schedule(model), true, 'Column schedule mismatch');
    assert.match(text('Read me.txt'), /Building.glb/);
    assert.equal(text('Plate.csv').split('\n').length, plate.summary.N + 1);
    assert.equal(Buffer.from(files['Plate.png']).toString('hex', 0, 8), '89504e470d0a1a0a');
    return { files, design, triangles, segments: cuts.map((c) => c.lines.length) };
}
