import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { encodeCanvasBlob } from '../maker/canvas-encode.mjs';

test('detached print and preview images keep their pixels if the async encoder loses its buffer', async () => {
    for (const type of ['image/png', 'image/jpeg']) {
        let available = true;
        const data = Uint8ClampedArray.from([8, 27, 48, 255, 3, 2, 1, 127]);
        const canvas = {
            isConnected: false, width: 2, height: 1,
            getContext: () => ({
                getContextAttributes: () => ({ willReadFrequently: true }),
                getImageData() {
                    if (!available) throw Error('buffer released');
                    return { data };
                },
            }),
            toBlob(done) {
                available = false;
                queueMicrotask(() => done(null));
            },
            toDataURL: () => 'data:,',
        };
        const result = await encodeCanvasBlob(canvas, type);
        assert.equal(result.type, 'image/png');
        const bytes = Buffer.from(await result.arrayBuffer());
        assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
        assert.equal(bytes.readUInt32BE(16), 2);
        assert.equal(bytes.readUInt32BE(20), 1);
        const idat = bytes.indexOf('IDAT');
        assert.ok(idat > 0);
        const compressed = bytes.subarray(idat + 4, idat + 4 + bytes.readUInt32BE(idat - 4));
        assert.deepEqual([...inflateSync(compressed)], [0, ...data]);
    }
});

test('visible canvases keep native encoding and avoid a synchronous pixel copy', async () => {
    const blob = new Blob(['native'], { type: 'image/jpeg' });
    const result = await encodeCanvasBlob({
        width: 80, height: 90, isConnected: true,
        getContext: () => assert.fail('unexpected pixel read'),
        toBlob: (done) => done(blob),
    }, 'image/jpeg');
    assert.equal(result, blob);
});
