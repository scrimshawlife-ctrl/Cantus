// @ts-check
import { checkMetadata, demonstrationForces } from '../audio.mjs';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { spectrum, slots, limit } from './plate.mjs';
import { checkSamples, pcm, pcmLayout } from './pcm.mjs';
import { localBytes, localText } from './local-file.mjs';
import { midiDrive, parseMidi, isMidiBytes } from './midi.mjs';
import { abcDrive, parseAbc, isAbcText } from './abc.mjs';

export { midiDrive, parseMidi, isMidiBytes, abcDrive, parseAbc, isAbcText };

const list = (el, name) => Array.from(el?.children ?? []).filter((c) => c.localName === name);
const child = (el, name) => list(el, name)[0];
const number = (el, name, fallback = 0) => Number(child(el, name)?.textContent ?? fallback);
function parse(text) {
    if (text.length > 16e6 || /<!ENTITY/i.test(text))
        throw Error('Unsupported XML size or entity declaration.');
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw Error('Invalid MusicXML document.');
    return doc.documentElement;
}
export function demonstration() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((q) => q.end));
    return spectrum(
        'BWV 846',
        duration,
        timed(events, duration),
        'Bach · Prelude in C major. Cantus adaptation of the 1866 Bach-Gesellschaft edition. Fundamentals and written timing.',
    );
}
export function timed(events, total) {
    const values = new Map();
    for (const { hz, start, end, power } of events) {
        if (!Number.isFinite(hz) || hz < 10 || hz > 22000 || !(end > start) || !(power > 0))
            continue;
        if (!values.has(hz)) values.set(hz, Array(slots).fill(0));
        const frames = values.get(hz);
        for (let i = 0; i < slots; i++)
            frames[i] +=
                power *
                Math.max(
                    0,
                    Math.min(end, ((i + 1) * total) / slots) - Math.max(start, (i * total) / slots),
                );
    }
    return values;
}
// A4 = 440 Hz, 12-tone equal temperament. Round 440 * 2^((m-69)/12)
// once to binary64, then shift by exact octaves. Browser pow implementations
// differ by one ulp for some semitones, including E-flat 4.
const octaveFour = [
    261.6255653005986, 277.1826309768721, 293.6647679174076, 311.1269837220809, 329.6275569128699,
    349.2282314330039, 369.9944227116344, 391.99543598174927, 415.3046975799451, 440,
    466.1637615180899, 493.8833012561241,
];
export function noteHz(midi) {
    if (!Number.isInteger(midi)) return 440 * 2 ** ((midi - 69) / 12);
    const octave = Math.floor(midi / 12);
    return octaveFour[midi - octave * 12] * 2 ** (octave - 5);
}
// MusicXML describes a performance only partially. Interpret the written
// measures once, including backup/forward voices and transposing parts.
export function musicXML(text) {
    const root = parse(text);
    if (root.localName !== 'score-partwise')
        throw Error('Export a partwise MusicXML score from your notation editor.');
    const notes = [],
        tempi = [],
        lengths = [];
    let skipped = 0;
    for (const [partIndex, part] of list(root, 'part').entries()) {
        let div = 1,
            transpose = 0,
            level = 1;
        for (const [index, m] of list(part, 'measure').entries()) {
            let beat = 0,
                prev = 0,
                end = 0;
            for (const el of m.children) {
                const type = el.localName;
                if (type === 'attributes') {
                    div = number(el, 'divisions', div);
                    if (!(div > 0 && Number.isFinite(div))) throw Error('Invalid score divisions.');
                    const tr = child(el, 'transpose');
                    if (tr) transpose = number(tr, 'chromatic') + 12 * number(tr, 'octave-change');
                } else if (type === 'direction' || type === 'sound') {
                    const sound = type === 'sound' ? el : child(el, 'sound');
                    const mark = child(child(el, 'direction-type'), 'metronome');
                    const unit = child(mark, 'beat-unit')?.textContent;
                    const bpm =
                        Number(sound?.getAttribute('tempo')) ||
                        number(mark, 'per-minute') *
                            ({ whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 }[unit] ||
                                1) *
                            (child(mark, 'beat-unit-dot') ? 1.5 : 1);
                    if (bpm > 0 && Number.isFinite(bpm))
                        tempi.push({ index, beat: beat + number(el, 'offset') / div, bpm });
                    if (sound?.hasAttribute('dynamics'))
                        level = limit(Number(sound.getAttribute('dynamics')) / 100, 0, 2);
                } else if (type === 'forward' || type === 'backup') {
                    beat += ((type === 'forward' ? 1 : -1) * number(el, 'duration')) / div;
                } else if (type === 'note') {
                    const chord = child(el, 'chord'),
                        pitch = child(el, 'pitch'),
                        d = number(el, 'duration') / div;
                    if (!chord) prev = beat;
                    if (pitch && d > 0) {
                        const pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[
                            child(pitch, 'step')?.textContent.trim()
                        ];
                        const midi =
                            12 * (1 + number(pitch, 'octave')) +
                            pc +
                            number(pitch, 'alter') +
                            transpose;
                        if (!Number.isFinite(midi)) throw Error('Invalid pitch in the score.');
                        notes.push({
                            index,
                            beat: prev,
                            d,
                            hz: noteHz(midi),
                            voice: partIndex + '/' + (child(el, 'voice')?.textContent.trim() || '1'),
                            power: level ** 2,
                        });
                    } else if (!child(el, 'rest')) skipped++;
                    if (!chord) beat += d;
                    end = Math.max(end, prev + d);
                }
                end = Math.max(end, beat);
            }
            lengths[index] = Math.max(lengths[index] || 0, end);
        }
    }
    let total = 0;
    const starts = lengths.map((x) => {
        const b = total;
        total += x;
        return b;
    });
    const map = new Map([[0, 120]]);
    for (const t of tempi) map.set(Math.max(0, starts[t.index] + t.beat), t.bpm);
    /** @type {Array<[number, number, number]>} */
    const changes = [...map].sort((a, b) => a[0] - b[0]).map(([beat, bpm]) => [beat, bpm, 0]);
    for (const [i, c] of changes.entries()) {
        const p = changes[i - 1];
        c[2] = p ? p[2] + ((c[0] - p[0]) * 60) / p[1] : 0;
    }
    const secs = (beat) => {
        let lo = 0,
            hi = changes.length;
        while (hi > lo + 1) {
            const mid = (hi + lo) >> 1;
            if (changes[mid][0] <= beat) lo = mid;
            else hi = mid;
        }
        const c = changes[lo];
        return c[2] + ((beat - c[0]) * 60) / c[1];
    };
    const seconds = secs(total);
    const events = notes.map((q) => ({
        hz: q.hz, voice: q.voice, power: q.power,
        start: secs(starts[q.index] + q.beat),
        end: secs(starts[q.index] + q.beat + q.d),
    }));
    const drive = spectrum(
        'MusicXML',
        seconds,
        timed(events, seconds),
        `${notes.length} pitched notes · written order, no repeat expansion · A4 = 440 Hz · fundamentals only. ${skipped} unpitched or untimed notes skipped.`,
    );
    // Keep precise onsets in memory. Export only the existing spectral summary.
    return Object.defineProperty(drive, 'events', { value: events });
}
export function compressedScore(data) {
    let size = 0;
    const files = unzipSync(data, {
        filter: (f) => {
            if (!/\.(xml|musicxml)$/i.test(f.name)) return false;
            size += f.originalSize;
            if (size > 16e6) throw Error('MusicXML archive exceeds 16 MB unpacked.');
            return true;
        },
    });
    const dec = (x) => new TextDecoder().decode(x);
    const manifest = files['META-INF/container.xml'];
    const path =
        manifest &&
        child(child(parse(dec(manifest)), 'rootfiles'), 'rootfile')?.getAttribute('full-path');
    if (!path || !Object.hasOwn(files, path)) throw Error('Missing root score in the MXL archive.');
    return musicXML(dec(files[path]));
}
// Iterative radix-2 FFT. Power is averaged across channels after transforming.
function fft(a, b) {
    const n = a.length;
    for (let i = 1, j = 0; i < n; i++) {
        let s = n >> 1;
        while (j & s) {
            j ^= s;
            s >>= 1;
        }
        j ^= s;
        if (i < j) {
            const v = a[i];
            a[i] = a[j];
            a[j] = v;
        }
    }
    for (let w = 2; w <= n; w *= 2) {
        const c = Math.cos((2 * Math.PI) / w),
            s = -Math.sin((2 * Math.PI) / w);
        for (let j = 0; j < n; j += w) {
            let x = 1,
                y = 0;
            for (let k = j; k < j + w / 2; k++) {
                const t = k + w / 2,
                    r = x * a[t] - y * b[t],
                    i = x * b[t] + y * a[t];
                a[t] = a[k] - r;
                b[t] = b[k] - i;
                a[k] += r;
                b[k] += i;
                const temp = x * c - y * s;
                y = x * s + y * c;
                x = temp;
            }
        }
    }
}
export async function audioSpectrum(channels, rate, progress = (_f) => {}) {
    const len = channels[0].length;
    if (!len || channels.some((v) => v.length !== len)) throw Error('Invalid channels.');
    const N = 2 ** Math.round(Math.log2(rate * 0.34));
    const window = Float64Array.from(
        { length: N },
        (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N),
    );
    const rows = new Map(),
        a = new Float64Array(N),
        b = a.slice(),
        p = new Float64Array(N / 2);
    const frames = Math.min(2400, Math.ceil(len / (N / 4)));
    let peak = 0;
    for (let f = 0; f < frames; f++) {
        const center = Math.floor(((f + 0.5) * len) / frames);
        p.fill(0);
        for (const samples of channels) {
            for (let j = 0; j < N; j++) a[j] = window[j] * (samples[center + j - N / 2] ?? 0);
            b.fill(0);
            fft(a, b);
            for (let i = 1; i < p.length; i++) p[i] += a[i] ** 2 + b[i] ** 2;
        }
        const partials = [];
        for (let k = Math.max(2, Math.ceil((18 * N) / rate)); k < p.length - 1; k++) {
            if (p[k] <= 1e-20 || p[k] < p[k - 1] || p[k] <= p[k + 1]) continue;
            const x = Math.log(p[k - 1] + 1e-30),
                y = Math.log(p[k]),
                z = Math.log(p[k + 1] + 1e-30);
            const shift = (0.5 * (x - z)) / (x - 2 * y + z || 1);
            const hz = Math.round((((k + shift) * rate) / N) * 2) / 2;
            const power = p[k - 1] + p[k] + p[k + 1];
            partials.push({ hz, power });
            peak = Math.max(peak, power);
        }
        for (const { hz, power } of partials.sort((a, b) => b.power - a.power).slice(0, 20)) {
            if (!rows.has(hz)) rows.set(hz, Array(slots).fill(0));
            rows.get(hz)[Math.floor(((f + 0.5) * slots) / frames)] += power;
        }
        if (f % 48 === 47) {
            progress((f + 1) / frames);
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
    }
    if (peak < 1e-12 * N * N) throw Error('No measurable sound in this recording.');
    return spectrum(
        'Recording',
        len / rate,
        rows,
        `${frames} Hann windows · ${N} samples at ${rate} Hz · up to 20 peaks per frame · channel powers summed.`,
    );
}
export async function readDrive(file, progress, onRecording) {
    if (file.size > 200e6) throw Error('Choose a file smaller than 200 MB.');
    if (/\.(xml|musicxml|mxl)$/i.test(file.name)) {
        if (file.size > 16e6) throw Error('Choose a smaller score.');
        return /\.mxl$/i.test(file.name)
            ? compressedScore(new Uint8Array(await localBytes(file)))
            : musicXML(await localText(file));
    }
    if (/\.(mid|midi)$/i.test(file.name)) {
        if (file.size > 16e6) throw Error('Choose a smaller MIDI score.');
        return midiDrive(new Uint8Array(await localBytes(file)), { fileName: file.name });
    }
    if (/\.abc$/i.test(file.name)) {
        if (file.size > 16e6) throw Error('Choose a smaller ABC score.');
        return abcDrive(await localText(file));
    }
    if (file.size === 0) throw Error('This recording is empty. Choose a recording with sound.');
    const bytes = await localBytes(file);
    const u8 = new Uint8Array(bytes);
    if (isMidiBytes(u8)) {
        return midiDrive(u8, { fileName: file.name });
    }
    if (!/\.(wav|wave|flac|mp3|m4a|aac|ogg|opus)$/i.test(file.name) && bytes.byteLength <= 16e6) {
        const preview = new TextDecoder().decode(u8.subarray(0, 4096));
        if (isAbcText(preview)) {
            return abcDrive(new TextDecoder().decode(u8));
        }
    }
    if (typeof OfflineAudioContext === 'undefined') {
        const { channels, rate } = pcm(bytes);
        onRecording?.(channels, rate);
        return audioSpectrum(channels, rate, progress);
    }
    const decodeRate = 24000;
    const layout = pcmLayout(bytes);
    if (layout) {
        checkSamples(layout.count, Math.ceil((layout.frames * decodeRate) / layout.rate));
    } else {
        // The Finder launcher supplies bytes without an underlying File.
        // The analysis window cap only applies after decodeAudioData returns.
        await checkMetadata(file instanceof Blob ? file : new Blob([bytes]));
    }
    const ctx = new OfflineAudioContext(1, 1, decodeRate);
    let wave;
    try {
        wave = await ctx.decodeAudioData(bytes);
    } catch {
        throw Error('Cannot decode this file. Try PCM WAV, MIDI, ABC, or MusicXML.');
    }
    checkSamples(wave.numberOfChannels, wave.length);
    const channels = Array.from({ length: wave.numberOfChannels }, (_, i) => wave.getChannelData(i));
    onRecording?.(channels, wave.sampleRate);
    return audioSpectrum(channels, wave.sampleRate, progress);
}
