import { localBytes } from './local-file.mjs';
import { fullPageImage, resampleRGB } from './scan-raster.mjs';

const maxPages = 48;
const maxBytes = 120 * 1024 * 1024;
export const isPrinted = (file) =>
    /\.(pdf|bmp|png|webp|jpg|jpeg|jfif|avif)$/i.test(file.name) ||
    /^(application\/pdf|image\/(bmp|png|webp|jpeg|avif))$/i.test(file.type);
function localWorker(code) {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    try {
        const port = new Worker(url);
        return {
            port,
            close() {
                port.terminate();
                URL.revokeObjectURL(url);
            },
        };
    } catch (e) {
        URL.revokeObjectURL(url);
        throw e;
    }
}
function pageCanvas(width, height, ratio = Infinity) {
    const scale = Math.min(
        1900 / width,
        3200 / height,
        Math.sqrt(6000000 / (width * height)),
        ratio,
    );
    if (!(scale > 0 && Number.isFinite(scale) && width * scale >= 90 && height * scale >= 44))
        throw Error('This page is too narrow for staff detection.');
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return { canvas, ctx, scale };
}
function drawScan(view, bitmap) {
    const { width, height } = bitmap;
    const strip = document.createElement('canvas');
    strip.width = width;
    const ctx = strip.getContext('2d', { willReadFrequently: true });
    function readRows(first, count) {
        // Decode at 1:1 so the browser never chooses a scaling filter.
        strip.height = count;
        ctx.drawImage(bitmap, 0, first, width, count, 0, 0, width, count);
        return ctx.getImageData(0, 0, width, count).data;
    }
    const pixels = view.ctx.createImageData(view.canvas.width, view.canvas.height);
    view.ctx.putImageData(resampleRGB({ width, height, readRows }, pixels), 0, 0);
    strip.width = 0;
}
async function imageSource(file) {
    let bitmap;
    try {
        if (file.imageData) {
            const type = file.name
                .split('.')
                .pop()
                .toLowerCase()
                .replace(/^(jpg|jfif)$/, 'jpeg');
            bitmap = new Image();
            bitmap.src = 'data:image/' + type + ';base64,' + file.imageData;
            await bitmap.decode();
        } else bitmap = await createImageBitmap(file);
    } catch {
        throw Error('Cannot decode this picture. Try an upright PNG or JPEG.');
    }
    try {
        if (bitmap.width * bitmap.height > 80000000) throw Error('Image exceeds 80 megapixels.');
        const { width, height } = bitmap;
        const view = pageCanvas(width, height, 3);
        drawScan(view, bitmap);
        return { ...view, lowResolution: view.scale > 1.5 };
    } finally {
        bitmap.close?.();
    }
}
// Use a whole-number PDF scale before reducing to the recognition grid.
// This keeps adjacent ink rectangles aligned and avoids engine-specific
// antialiasing at fractional pixel boundaries. Bound the extra canvas.
async function renderPage(page, view, waitFor) {
    const zoom = Math.ceil(view.scale);
    const large = page.getViewport({ scale: zoom });
    const w = Math.ceil(large.width),
        h = Math.ceil(large.height);
    const reduce = zoom !== view.scale && w * h <= 10000000 && Math.max(w, h) <= 6400;
    const canvas = reduce ? document.createElement('canvas') : view.canvas;
    if (reduce) {
        canvas.width = w;
        canvas.height = h;
    }
    try {
        await waitFor(
            page.render({
                canvasContext: reduce ? canvas.getContext('2d', { alpha: false }) : view.ctx,
                viewport: reduce ? large : page.getViewport({ scale: view.scale }),
                annotationMode: 0,
                background: 'white',
            }).promise,
        );
        if (reduce) drawScan(view, canvas);
    } finally {
        if (reduce) canvas.width = 0;
    }
}
function thumbnail(canvas) {
    const preview = document.createElement('canvas');
    preview.width = Math.min(1300, canvas.width);
    preview.height = Math.round((canvas.height * preview.width) / canvas.width);
    preview.getContext('2d').drawImage(canvas, 0, 0, preview.width, preview.height);
    return new Promise((resolve, reject) =>
        preview.toBlob(
            (blob) => (blob ? resolve(blob) : reject(Error('Cannot preview the score.'))),
            'image/jpeg',
            0.9,
        ),
    );
}
function recognize(port, { canvas, ctx }, signal) {
    const w = canvas.width,
        h = canvas.height;
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    for (let i = 0; i < gray.length; i++)
        gray[i] = (rgba[4 * i] * 77 + rgba[4 * i + 1] * 150 + rgba[4 * i + 2] * 29) >> 8;
    return new Promise((resolve, reject) => {
        const finish = (error, page) => {
            clearTimeout(timer);
            signal.removeEventListener('abort', aborted);
            port.onerror = port.onmessage = null;
            if (error) reject(error);
            else resolve(page);
        };
        const aborted = () => finish(signal.reason);
        const timer = setTimeout(
            () => finish(Error('This page is too complex to read. Try a smaller crop.')),
            30000,
        );
        signal.addEventListener('abort', aborted, { once: true });
        port.onerror = () => finish(Error('The local notation reader could not start.'));
        port.onmessage = ({ data }) => finish(data.error ? Error(data.error) : null, data.page);
        port.postMessage({ gray, w, h }, [gray.buffer]);
    });
}
async function pdfPages(file, consume, remaining, signal) {
    // esbuild embeds the module in the offline document. Initialize its
    // browser-only globals when a PDF is selected. Both this entry point
    // and the worker use the compatibility build for browsers without
    // Map.getOrInsertComputed, including Playwright's Chromium 141.
    const [pdfjs, bytes] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'),
        localBytes(file),
    ]);
    const { getDocument, PDFWorker, ImageKind } = pdfjs;
    const data = new Uint8Array(bytes);
    signal.throwIfAborted();
    const local = localWorker(PDF_BUNDLE);
    let worker, job, failed;
    const onError = () => {
        failed = Error('The local PDF reader could not start.');
    };
    local.port.addEventListener('error', onError);
    // Each step must settle even if the worker exits or the document never
    // finishes parsing. A failed import leaves the previous design untouched.
    async function waitFor(promise) {
        signal.throwIfAborted();
        if (failed) throw failed;
        let timer, abort, error;
        try {
            return await Promise.race([
                promise,
                new Promise((_, reject) => {
                    abort = () => reject(signal.reason);
                    error = () => reject(failed || Error('The local PDF reader stopped.'));
                    local.port.addEventListener('error', error, { once: true });
                    signal.addEventListener('abort', abort, { once: true });
                    timer = setTimeout(
                        () => reject(Error('PDF reader did not respond. Try a smaller file.')),
                        35000,
                    );
                }),
            ]);
        } finally {
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
            local.port.removeEventListener('error', error);
        }
    }
    try {
        worker = new PDFWorker({ port: local.port });
        job = getDocument({
            data,
            worker,
            useWasm: false,
            useWorkerFetch: false,
            isImageDecoderSupported: false,
            isOffscreenCanvasSupported: false,
            isEvalSupported: false,
            enableXfa: false,
            useSystemFonts: true,
            maxImageSize: 80000000,
            verbosity: 0,
        });
        const pdf = await waitFor(job.promise);
        if (pdf.numPages > remaining)
            throw Error('Select up to ' + maxPages + ' pages per import.');
        for (let n = 1; n <= pdf.numPages; n++) {
            signal.throwIfAborted();
            const page = await waitFor(pdf.getPage(n));
            const unit = page.getViewport({ scale: 1 });
            const view = pageCanvas(unit.width, unit.height);
            try {
                const ops = await waitFor(page.getOperatorList({ annotationMode: 0 }));
                const id = fullPageImage(ops, unit, pdfjs);
                let scan;
                if (id) {
                    const cache = id.startsWith('g_') ? page.commonObjs : page.objs;
                    scan = await waitFor(new Promise((done, fail) => cache.get(id, done, fail)));
                }
                if (scan?.data && [ImageKind.RGB_24BPP, ImageKind.RGBA_32BPP].includes(scan.kind)) {
                    const pixels = view.ctx.createImageData(view.canvas.width, view.canvas.height);
                    view.ctx.putImageData(resampleRGB(scan, pixels), 0, 0);
                } else await renderPage(page, view, waitFor);
                await consume(view, n, pdf.numPages);
            } finally {
                page.cleanup();
            }
        }
    } catch (error) {
        signal.throwIfAborted();
        if (error.name === 'PasswordException') throw Error('Open an unlocked copy of this PDF.');
        if (error.name === 'InvalidPDFException')
            throw Error('This PDF could not be read. Check the file and try again.');
        throw error;
    } finally {
        local.port.removeEventListener('error', onError);
        job?.destroy().catch(() => {});
        worker?.destroy();
        local.close();
    }
}
export async function readPrinted(files, progress, signal = new AbortController().signal) {
    if (files.length > maxPages || files.some((f) => !isPrinted(f)))
        throw Error('Select one or more score images or PDFs together, up to 48 pages.');
    if (files.reduce((s, f) => s + f.size, 0) > maxBytes)
        throw Error('Choose scores totalling up to 120 MiB.');
    const local = localWorker(SCORE_READER),
        pages = [];
    try {
        for (const [i, file] of files.entries()) {
            signal.throwIfAborted();
            if (pages.length >= maxPages) throw Error('Select up to 48 pages per import.');
            const consume = async (view, n, total) => {
                signal.throwIfAborted();
                progress(
                    (files.length > 1 ? 'File ' + (i + 1) + ' / ' + files.length + ' · ' : '') +
                        'Reading staff notation · page ' +
                        n +
                        ' / ' +
                        total,
                );
                try {
                    const [data, preview] = await Promise.all([
                        recognize(local.port, view, signal),
                        thumbnail(view.canvas),
                    ]);
                    signal.throwIfAborted();
                    pages.push({
                        ...data,
                        lowResolution: !!view.lowResolution || data.rows.some((r) => r.gap < 8),
                        preview,
                        number: pages.length + 1,
                    });
                } finally {
                    view.canvas.width = 1;
                    view.canvas.height = 1;
                }
            };
            if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name))
                await pdfPages(file, consume, maxPages - pages.length, signal);
            else await consume(await imageSource(file), 1, 1);
        }

        return pages;
    } finally {
        local.close();
    }
}
