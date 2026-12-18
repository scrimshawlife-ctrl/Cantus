// Defensive canvas-to-Blob encoder with Arm Safari 27.2 fallback.
// On headless Apple Silicon Safari 27.2 runners, detached 2D canvas.toBlob()
// can return null even when pixel data is intact. Fallback order:
//   1. canvas.toBlob(cb, mime, quality)
//   2. canvas.toDataURL(mime, quality) -> base64 decode -> Blob
//   3. ctx.getImageData(0, 0, w, h) -> pure-JS PNG via bundled fflate zlibSync
import { zlibSync } from 'three/addons/libs/fflate.module.js';

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();

function crc32(bytes, start = 0, end = bytes.length) {
    let c = 0xffffffff;
    for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out, 4, 8 + data.length), false);
    return out;
}

export function encodeRGBAasPNG(rgba, width, height) {
    if (!(width > 0 && height > 0)) throw Error('Invalid PNG dimensions.');
    const rowBytes = width * 4;
    const raw = new Uint8Array((rowBytes + 1) * height);
    for (let y = 0; y < height; y++) {
        const dst = y * (rowBytes + 1);
        raw[dst] = 0; // filter type None
        raw.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), dst + 1);
    }
    const idatData = zlibSync(raw, { level: 3 });

    const ihdr = new Uint8Array(13);
    const dv = new DataView(ihdr.buffer);
    dv.setUint32(0, width, false);
    dv.setUint32(4, height, false);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const cIHDR = pngChunk('IHDR', ihdr);
    const cIDAT = pngChunk('IDAT', idatData);
    const cIEND = pngChunk('IEND', new Uint8Array(0));
    const png = new Uint8Array(sig.length + cIHDR.length + cIDAT.length + cIEND.length);
    let offset = 0;
    for (const part of [sig, cIHDR, cIDAT, cIEND]) {
        png.set(part, offset);
        offset += part.length;
    }
    return png;
}

function decodeDataUrl(url, fallbackMime) {
    if (typeof url !== 'string' || !url.startsWith('data:image/')) return null;
    const comma = url.indexOf(',');
    if (comma < 0) return null;
    const meta = url.slice(5, comma);
    const mime = meta.split(';')[0] || fallbackMime;
    const b64 = url.slice(comma + 1);
    if (!b64) return null;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.length ? new Blob([bytes], { type: mime }) : null;
}

export async function encodeCanvasBlob(canvas, mime = 'image/png', quality) {
    if (!canvas || !(canvas.width > 0 && canvas.height > 0)) {
        throw Error('Canvas has zero dimensions and cannot be encoded.');
    }
    // A detached WebKit drawing buffer can disappear during an async encode.
    // Keep one bounded snapshot for print and review canvases only.
    const { width, height } = canvas;
    let snapshot;
    if (canvas.isConnected === false && width * height <= 4_160_000) {
        const ctx = canvas.getContext?.('2d');
        if (ctx?.getContextAttributes?.().willReadFrequently) {
            try {
                snapshot = ctx.getImageData(0, 0, width, height).data;
            } catch (error) {
                if (error.name === 'SecurityError') throw error;
            }
        }
    }

    // 1. Primary path: native canvas.toBlob
    if (typeof canvas.toBlob === 'function') {
        const nativeBlob = await new Promise((resolve) => {
            try {
                canvas.toBlob((blob) => resolve(blob || null), mime, quality);
            } catch {
                resolve(null);
            }
        });
        if (nativeBlob && nativeBlob.size > 0) return nativeBlob;
    }

    if (snapshot) {
        return new Blob([encodeRGBAasPNG(snapshot, width, height)], { type: 'image/png' });
    }

    // 2. Fallback #1: toDataURL (requested mime, then PNG)
    if (typeof canvas.toDataURL === 'function') {
        for (const tryMime of mime === 'image/png' ? ['image/png'] : [mime, 'image/png']) {
            try {
                const blob = decodeDataUrl(canvas.toDataURL(tryMime, quality), tryMime);
                if (blob && blob.size > 0) return blob;
            } catch {
                // continue to pure-JS fallback
            }
        }
    }

    // 3. Fallback #2: pure-JS PNG from 2D context getImageData
    try {
        const ctx = canvas.getContext?.('2d');
        if (ctx) {
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const pngBytes = encodeRGBAasPNG(img.data, canvas.width, canvas.height);
            return new Blob([pngBytes], { type: 'image/png' });
        }
    } catch (error) {
        throw Error(`Image readback failed (${error.name}).`, { cause: error });
    }

    throw Error(`Canvas (${canvas.width}x${canvas.height}) could not be encoded as ${mime}.`);
}
