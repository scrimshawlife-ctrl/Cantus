import test from 'node:test';
import assert from 'node:assert/strict';
import { resampleRGB } from '../maker/scan-raster.mjs';
import { readPrinted, scanPixels } from '../maker/score-pages.mjs';

// Deliver results by hand to exercise ordering without timing assumptions.
function fixture(t, { memory = 8, stall = false } = {}) {
    const readers = [], jobs = [];
    function install(key, value) {
        const old = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { configurable: true, value });
        t.after(() => {
            if (old) Object.defineProperty(globalThis, key, old);
            else delete globalThis[key];
        });
    }
    install('navigator', { hardwareConcurrency: 16, deviceMemory: memory });
    install('createImageBitmap', async () => ({ width: 40, height: 40 }));
    install('document', {
        createElement: () => ({
            getContext: () => ({
                fillRect() {},
                drawImage() {},
                putImageData() {},
                createImageData: (width, height) => ({
                    width, height, data: new Uint8ClampedArray(width * height * 4),
                }),
                getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            }),
            toBlob(done) {
                if (!stall) done(new Blob(['preview']));
            },
        }),
    });
    install('SCORE_READER', '');
    install('Worker', class {
        constructor() { readers.push(this); }
        postMessage() {
            const number = jobs.length + 1;
            jobs.push((error) => this.onmessage({ data: { error, page: { numberRead: number, rows: [] } } }));
        }
        terminate() { this.closed = true; }
    });
    const controller = new AbortController();
    const start = (n) => readPrinted(
        Array.from({ length: n }, () => ({ name: 'scan.png', size: 10 })),
        () => {},
        controller.signal,
    );
    return { readers, jobs, start, controller };
}
const tick = () => new Promise((done) => setImmediate(done));

test('scan readers stay bounded, reuse slots and return pages in input order', async (t) => {
    const { readers, jobs, start } = fixture(t);
    const result = start(5);
    await tick();
    assert.equal(jobs.length, 3);
    jobs[2]();
    await tick();
    jobs[3]();
    await tick();
    jobs[4]();
    jobs[1]();
    jobs[0]();
    const pages = await result;
    assert.deepEqual(pages.map((p) => [p.number, p.numberRead]), [[1,1],[2,2],[3,3],[4,4],[5,5]]);
    assert.equal(readers.length, 3);
    assert.ok(readers.every((reader) => reader.closed));
});

test('a failed scan stops sibling readers and prevents later dispatch', async (t) => {
    const { readers, jobs, start } = fixture(t);
    const result = start(5);
    await tick();
    jobs[1]('unreadable scan');
    await assert.rejects(result, /unreadable scan/);
    assert.equal(jobs.length, 3);
    assert.ok(readers.every((reader) => reader.closed && reader.onmessage === null));
});

test('low memory serializes and a stalled preview can still be cancelled', async (t) => {
    const { readers, jobs, start, controller } = fixture(t, { memory: 2, stall: true });
    const result = start(5);
    await tick();
    jobs[0]();
    await tick();
    controller.abort(Error('cancelled'));
    await assert.rejects(result, /cancelled/);
    assert.equal(jobs.length, 1);
    assert.ok(readers[0].closed);
});

test('full-sheet fast path matches the area sampler for RGB, alpha, scaling and smoothing', () => {
    for (const channels of [3, 4]) {
        for (const interpolate of [false, true]) {
            for (let width = 1; width <= 12; width++) {
                const height = 13 - width;
                const data = Uint8Array.from({ length: width * height * channels }, (_, i) => i * 37);
                const source = { width, height, data, interpolate };
                for (let w = 1; w <= 20; w++) {
                    const h = 21 - w;
                    const image = () => ({
                        width: w,
                        height: h,
                        data: new Uint8ClampedArray(w * h * 4),
                    });
                    assert.deepEqual(scanPixels(source, image()), resampleRGB(source, image()));
                }
            }
        }
    }
});
