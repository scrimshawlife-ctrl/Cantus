// Map output pixel centres to source centres for enlargement. When shrinking,
// integrate the source pixels covered by each destination pixel. The weights
// are integers with a common denominator for each axis.
function samples(input, output, smooth) {
    const spans = [];
    for (let i = 0; i < output; i++) {
        if (output >= input) {
            if (!smooth) {
                const at = Math.floor(((2 * i + 1) * input) / (2 * output));
                spans.push({ first: at, last: at, left: 2 * output, right: 0 });
                continue;
            }
            const unit = 2 * output;
            const at = Math.min((input - 1) * unit, Math.max(0, (2 * i + 1) * input - output));
            const first = Math.floor(at / unit),
                right = at - first * unit;
            spans.push({ first, last: right ? first + 1 : first, left: unit - right, right });
        } else {
            const lo = i * input,
                hi = lo + input;
            const first = Math.floor(lo / output),
                last = Math.ceil(hi / output) - 1;
            spans.push({
                first,
                last,
                left: (first + 1) * output - lo,
                right: hi - last * output,
            });
        }
    }
    return { spans, unit: output >= input ? 2 * output : input };
}

// Both axes have bounded support. Do not allocate a full-size intermediate.
export function resampleRGB({ data, width, height, interpolate = false, readRows }, image) {
    const w = image.width,
        h = image.height,
        out = image.data;
    const channels = readRows ? 4 : data.length / (width * height);
    if (channels !== 3 && channels !== 4) throw Error('Unsupported scan pixels.');
    const xs = samples(width, w, interpolate),
        ys = samples(height, h, interpolate);
    const scale = xs.unit * ys.unit;
    let start = 0,
        end = 0;
    for (let y = 0; y < h; y++) {
        const v = ys.spans[y];
        // Browser-decoded photographs can be 80 MP. Pull only a strip of
        // rows, retaining any partial row needed by this destination pixel.
        if (readRows && v.last >= end) {
            start = v.first;
            end = Math.min(height, Math.max(v.last + 1, start + Math.ceil(1048576 / width)));
            data = readRows(start, end - start);
            if (data.length !== (end - start) * width * channels)
                throw Error('Incomplete image strip.');
        }
        for (let x = 0; x < w; x++) {
            const u = xs.spans[x];
            let r = 0,
                g = 0,
                b = 0;
            for (let j = v.first; j <= v.last; j++) {
                const wy = j === v.first ? v.left : j === v.last ? v.right : h;
                let at = ((j - start) * width + u.first) * channels;
                for (let i = u.first; i <= u.last; i++, at += channels) {
                    const weight = wy * (i === u.first ? u.left : i === u.last ? u.right : w);
                    const alpha = channels === 4 ? data[at + 3] : 255;
                    const ink = weight * alpha,
                        paper = weight * (255 - alpha) * 255;
                    r += data[at] * ink + paper;
                    g += data[at + 1] * ink + paper;
                    b += data[at + 2] * ink + paper;
                }
            }
            const p = 4 * (y * w + x);
            out[p] = Math.round(r / (255 * scale));
            out[p + 1] = Math.round(g / (255 * scale));
            out[p + 2] = Math.round(b / (255 * scale));
            out[p + 3] = 255;
        }
    }
    return image;
}

// A scanned sheet can be a single image that exactly fills the PDF media box.
// Reject crops, masks, overlays, rotation and other drawing commands. PDF.js
// renders those pages normally so musical marks cannot silently disappear.
export function fullPageImage(list, viewport, { OPS, Util }) {
    let matrix = viewport.transform,
        id;
    const stack = [];
    for (let i = 0; i < list.fnArray.length; i++) {
        const op = list.fnArray[i],
            args = list.argsArray[i];
        if (op === OPS.save) stack.push(matrix);
        else if (op === OPS.restore) {
            if (!stack.length) return;
            matrix = stack.pop();
        } else if (op === OPS.transform) matrix = Util.transform(matrix, args);
        else if (op === OPS.paintImageXObject && !id) {
            const target = [viewport.width, 0, 0, -viewport.height, 0, viewport.height];
            if (!target.every((n, k) => Math.abs(matrix[k] - n) < 0.0001)) return;
            id = args[0];
        } else if (op !== OPS.dependency) return;
    }
    if (!stack.length) return id;
}
