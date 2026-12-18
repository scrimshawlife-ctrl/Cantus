function invalid() {
    throw Error(
        'Use an uncompressed integer PCM WAV or open the recording in a browser with Web Audio.',
    );
}

// Limit the complete decoded signal to 192 MB of float samples.
export function checkSamples(count, frames) {
    if (!Number.isSafeInteger(count) || count < 1 || count > 8)
        throw Error('Choose a recording with one to eight channels.');
    if (!Number.isSafeInteger(frames) || frames < 1 || count * frames > 48000000)
        throw Error('Choose a shorter recording. The decoded audio exceeds the sample limit.');
}

// The listener also accepts the original mono test and demonstration buffers.
export function pcmChannels(samples) {
    const channels = Array.isArray(samples) ? samples : [samples];
    const frames = channels[0]?.length;
    checkSamples(channels.length, frames);
    if (channels.some(c => !(c instanceof Float32Array) || c.length !== frames))
        throw Error('Expected equally sized decoded audio channels.');
    return channels;
}

// For integer WAV, check the actual layout before allocating channel data.
// Other codecs require a media metadata check before Web Audio decoding.
export function pcmLayout(buffer) {
    const v = new DataView(buffer);
    const word = (offset) => v.getUint16(offset, true);
    const size = (offset) => v.getUint32(offset, true);
    const tag = (offset) => v.getUint32(offset);
    if (v.byteLength < 44 || tag(0) !== 0x52494646 || tag(8) !== 0x57415645) return null;
    const end = 8 + size(4);
    if (end > v.byteLength) invalid();
    let start, length, fmt;
    for (let p = 12; p < end; ) {
        if (p + 8 > end) invalid();
        const type = tag(p),
            n = size(p + 4);
        p += 8;
        if (p + n > end) invalid();
        if (type === 0x666d7420) {
            // fmt
            if (fmt || n < 16) invalid();
            if (word(p) !== 1) return null;
            fmt = p;
        } else if (type === 0x64617461) {
            // data
            if (start || !n) invalid();
            start = p;
            length = n;
        }
        p += n + (n & 1);
    }
    if (!fmt || !start) invalid();
    const count = word(fmt + 2),
        rate = size(fmt + 4),
        width = word(fmt + 14) / 8;
    const stride = count * width;
    if (
        !count ||
        count > 8 ||
        rate < 8000 ||
        rate > 192000 ||
        ![1, 2, 3, 4].includes(width) ||
        word(fmt + 12) !== stride ||
        size(fmt + 8) !== rate * stride ||
        length % stride
    )
        invalid();
    return { count, frames: length / stride, rate, width, start };
}

// Preserve the original sampling rate in browsers without Web Audio.
export function pcm(buffer) {
    const layout = pcmLayout(buffer);
    if (!layout) invalid();
    const { count, frames, rate, width, start } = layout;
    checkSamples(count, frames);
    const v = new DataView(buffer);
    const word = (offset) => v.getUint16(offset, true);
    const channels = Array.from({ length: count }, () => new Float32Array(frames));
    let p = start;
    for (let i = 0; i < frames; i++)
        for (const samples of channels) {
            if (width === 1) samples[i] = (v.getUint8(p) - 128) / 128;
            if (width === 2) samples[i] = v.getInt16(p, true) / 32768;
            if (width === 3) samples[i] = (word(p) + v.getInt8(p + 2) * 65536) / 8388608;
            if (width === 4) samples[i] = v.getInt32(p, true) / 2147483648;
            p += width;
        }
    return { channels, rate };
}
