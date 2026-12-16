import test from 'node:test';
import assert from 'node:assert/strict';
import { fullPageImage, resampleRGB } from '../maker/scan-raster.mjs';
import { noteHz } from '../maker/input.mjs';

function image(gray, width, height, interpolate = false) {
    return {
        data: Uint8Array.from(gray.flatMap((v) => [v, v, v])),
        width,
        height,
        interpolate,
    };
}
function raster(source, width, height = 1) {
    const { data } = resampleRGB(source, {
        width,
        height,
        data: new Uint8ClampedArray(4 * width * height),
    });
    return [...data.filter((v, i) => !(i % 4))];
}

test('A non-interpolated scan preserves sharp centres and respects a PDF interpolation request', () => {
    const edges = image([0, 255], 2, 1);
    assert.deepEqual(raster(edges, 5), [0, 0, 255, 255, 255]);
    assert.deepEqual(raster({ ...edges, interpolate: true }, 4), [0, 64, 191, 255]);
    assert.deepEqual(raster(image([11], 1, 1), 2, 2), [11, 11, 11, 11]);
});

test('Reduced pixels integrate their exact area and translucent ink composites onto white', () => {
    assert.deepEqual(raster(image([0, 255, 0], 3, 1), 2), [85, 85]);
    assert.deepEqual(raster(image([0, 0, 0, 255], 2, 2), 1), [64]);
    assert.deepEqual(raster(image([0, 255, 0, 255, 0, 255], 3, 2), 1, 4), [85, 85, 170, 170]);
    assert.deepEqual(raster({ width: 1, height: 1, data: [0, 0, 0, 128] }, 1), [127]);
    assert.throws(() => raster({ width: 1, height: 1, data: [0] }, 1), /pixels/);
});

test('Reading in strips preserves partial rows, alpha and the full raster', () => {
    const width = 1201,
        height = 953;
    const data = Uint8ClampedArray.from(
        { length: width * height * 4 },
        (_, i) => (i * 17) % 251,
    );
    const whole = { width, height, data };
    let reads = 0;
    function readRows(start, count) {
        reads++;
        return data.subarray(start * width * 4, (start + count) * width * 4);
    }
    assert.deepEqual(raster({ width, height, readRows }, 273, 129), raster(whole, 273, 129));
    assert.equal(reads, 2);
    assert.throws(() => raster({ width, height, readRows: () => [] }, 2, 1), /strip/);
});

test('Only one full image with a matching transform can take the scan path', () => {
    const OPS = { save: 1, restore: 2, dependency: 3, paintImageXObject: 4, transform: 5 };
    const viewport = { width: 300, height: 400, transform: [300, 0, 0, -400, 0, 400] };
    const match = (fnArray, transform = viewport.transform) =>
        fullPageImage(
            { fnArray, argsArray: fnArray.map(() => ['sample']) },
            { ...viewport, transform },
            { OPS },
        );
    assert.equal(match([1, 3, 4, 2]), 'sample');
    for (const ops of [[4, 4], [4, 6], [0, 4], [1, 4], [2, 4], []])
        assert.equal(match(ops), undefined);
    for (const t of [
        [300, 0, 0, -400, 1, 400],
        [300, 0, 0, -399, 0, 400],
        [0, -400, 300, 0, 0, 400],
    ])
        assert.equal(match([4], t), undefined);
});

test('Equal temperament uses shared reference pitches and exact octave shifts', () => {
    assert.equal(noteHz(63), 311.1269837220809);
    assert.equal(noteHz(69), 440);
    for (let i = 0; i < 128; i++) {
        assert.equal(noteHz(i + 12), noteHz(i) * 2);
        assert.ok(Math.abs(noteHz(i) - 440 * 2 ** ((i - 69) / 12)) < 1e-10);
    }
    assert.ok(Math.abs(noteHz(69.5) - 452.8929841231365) < 1e-10);
});
