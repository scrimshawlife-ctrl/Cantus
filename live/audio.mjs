// Johann Sebastian Bach, BWV 846 Prelude. Bach-Gesellschaft XIV, Franz Kroll
// (Breitkopf & Härtel, Leipzig, 1866), transcribed for Cantus's baseline demo.
import { bandOf, clamp, number, roughness, SILENCE, SignalAnalyzer } from './dsp.mjs';
export { SILENCE };

const ARPEGGIOS = [
    [60, 64, 67, 72, 76],
    [60, 62, 69, 74, 77],
    [59, 62, 67, 74, 77],
    [60, 64, 67, 72, 76],
    [60, 64, 69, 76, 81],
    [60, 62, 66, 69, 74],
    [59, 62, 67, 74, 79],
    [59, 60, 64, 67, 72],
    [57, 60, 64, 67, 72],
    [50, 57, 62, 66, 72],
    [55, 59, 62, 67, 71],
    [55, 58, 64, 67, 73],
    [53, 57, 62, 69, 74],
    [53, 56, 62, 65, 71],
    [52, 55, 60, 67, 72],
    [52, 53, 57, 60, 65],
    [50, 53, 57, 60, 65],
    [43, 50, 55, 59, 65],
    [48, 52, 55, 60, 64],
    [48, 55, 58, 60, 64],
    [41, 53, 57, 60, 64],
    [42, 48, 57, 60, 63],
    [44, 53, 59, 60, 62],
    [43, 53, 55, 59, 62],
    [43, 52, 55, 60, 64],
    [43, 50, 55, 60, 65],
    [43, 50, 55, 59, 65],
    [43, 51, 57, 60, 66],
    [43, 52, 55, 60, 67],
    [43, 50, 55, 60, 65],
    [43, 50, 55, 59, 65],
    [36, 48, 55, 58, 64],
];
const CADENCE = [
    [36, 48, 53, 57, 60, 65, 60, 57, 60, 57, 53, 57, 53, 50, 53, 50],
    [36, 47, 55, 59, 62, 65, 62, 59, 62, 59, 55, 59, 50, 53, 52, 50],
];
const CHORD = [36, 48, 52, 55, 60];
const TEMPO_CURVE = [
    [0, 71],
    [4, 73],
    [9, 78],
    [11, 74],
    [15, 78],
    [19, 71],
    [23, 73],
    [28, 77],
    [31, 72],
    [33, 66],
    [34, 53],
    [35, 48],
];
const DYNAMIC_CURVE = [
    [0, 0.52],
    [4, 0.39],
    [5, 0.67],
    [9, 0.73],
    [11, 0.48],
    [14, 0.8],
    [15, 0.52],
    [18, 0.72],
    [19, 0.43],
    [23, 0.88],
    [24, 0.53],
    [28, 1],
    [30, 0.84],
    [32, 0.62],
    [33, 0.48],
    [34, 0.64],
];
const ACCENT = [1, 0.73, 0.83, 0.87, 0.97, 0.75, 0.82, 0.89];
const PARTIALS = [
    1, 0.62, 0.46, 0.24, 0.19, 0.16, 0.085, 0.055, 0.081, 0.04, 0.05, 0.033, 0.022, 0.015, 0.01, 0.008,
];
const SOURCE_LEVEL = 0.155;
const TONE_LEVEL = 0.19;
const SCORE_PLAYBACK_GAIN = 10 ** (5 / 20);
const TAIL = 0.65;
const HARD_CAP = 0.64;
const CHANNEL_LIMIT = 8;
const FILE_BYTES = 48 * 1024 * 1024;
const FILE_SECONDS = 300;
// Avoid asking the decoder to expand a very long compressed file to PCM.
// Browsers may still allocate transient resources when headers are untrustworthy.
export async function checkMetadata(file) {
    const media = new Audio();
    const url = URL.createObjectURL(file);
    let timer;
    try {
        const fail = () => new Error('Unreadable audio duration. Try a short PCM WAV.');
        await new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(fail()), 7500);
            media.preload = 'metadata';
            media.onloadedmetadata = resolve;
            media.onerror = () => reject(fail());
            media.src = url;
        });
        if (!Number.isFinite(media.duration) || media.duration <= 0) throw fail();
        if (media.duration > FILE_SECONDS) throw new Error('Choose up to five minutes of audio.');
    } finally {
        clearTimeout(timer);
        media.onloadedmetadata = media.onerror = null;
        media.removeAttribute('src');
        media.load();
        URL.revokeObjectURL(url);
    }
}
const TRANSPORT_LIMIT = 2 ** 31;
const SOUND_SPEED = 343;
const SOURCE = Object.freeze({ x: 0, y: 2.15, z: -24 });
const LINES = [0.0323, 0.0397, 0.0521, 0.0617];
const MATERIALS = Object.freeze({
    ivory: { absorption: 0.25, cutoff: 8200 },
    bronze: { absorption: 0.14, cutoff: 11500 },
    slate: { absorption: 0.38, cutoff: 5200 },
});

function curve(points, x) {
    for (let i = 1; i < points.length; i++) {
        const [right, b] = points[i];
        if (x <= right) {
            const [left, a] = points[i - 1];
            return a + ((x - left) / (right - left)) * (b - a);
        }
    }
    return points.at(-1)[1];
}

const tempo = (config) => clamp(number(config?.tempo, 1), 0.6, 1.5);
const toneHz = (config) => clamp(number(config?.hz, 220), 80, 880);
const elapsed = (seconds) => clamp(number(seconds, 0), 0, TRANSPORT_LIMIT);
const freq = (key) => 440 * 2 ** ((key - 69) / 12);
const timeGrid = [0];
for (let step = 0; step < 35 * 16; step++) {
    timeGrid.push(timeGrid[step] + 15 / curve(TEMPO_CURVE, step / 16));
}
export const SCORE_DURATION = timeGrid.at(-1) + 1.1;
const score = [];
// Only numeric features leave the existing demonstration. No playback required.
export function demonstrationForces() {
    return score.map(({ at, hz, hold, level }) => ({
        hz,
        start: at,
        end: at + hold,
        power: level * level,
    }));
}
function addScoreEvent(step, key, length) {
    score.push({
        at: timeGrid[step],
        key,
        pulse: step % 16,
        hz: freq(key),
        hold: timeGrid[step + length] - timeGrid[step],
        level:
            curve(DYNAMIC_CURVE, step / 16) *
            (step === 34 * 16 ? 0.77 + (key === 36 ? 0.15 : 0) : ACCENT[step % 8]),
        bpm: curve(TEMPO_CURVE, step / 16),
    });
}

for (const [bar, keys] of ARPEGGIOS.entries()) {
    for (let pulse = 0; pulse < 16; pulse++) {
        const slot = pulse % 8;
        addScoreEvent(
            16 * bar + pulse,
            keys[[0, 1, 2, 3, 4, 2, 3, 4][slot]],
            [8, 7, 1, 1, 1, 1, 1, 1][slot],
        );
    }
}
for (const [bar, keys] of CADENCE.entries()) {
    for (const [pulse, key] of keys.entries())
        addScoreEvent(16 * (32 + bar) + pulse, key, pulse < 2 ? 16 - pulse : 1);
}
for (const key of CHORD) addScoreEvent(34 * 16, key, 16);

function eventAtOrAfter(seconds) {
    let lo = 0;
    let hi = score.length;
    while (lo < hi) {
        const mid = lo + ((hi - lo) >> 1);
        if (score[mid].at < seconds - 1e-9) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

function partialData(hz, order) {
    const frequency = hz * order * Math.sqrt(1 + 0.00011 * order * order);
    return { frequency, decay: 2.65 / (1 + 0.11 * order + 0.00078 * frequency) };
}

export function scoreVoice(key, rate = 24000) {
    const hz = freq(key);
    const samples = new Float32Array(Math.floor(rate * 5.4));
    for (const [i, coefficient] of PARTIALS.entries()) {
        const { frequency, decay } = partialData(hz, i + 1);
        if (frequency > rate * 0.44) break;
        const phaseStep = (2 * Math.PI * frequency) / rate;
        const cos = Math.cos(phaseStep);
        const sin = Math.sin(phaseStep);
        const loss = Math.exp(-1 / (rate * decay));
        let x = SOURCE_LEVEL * coefficient * (i < 3 ? 1 : 0.7);
        let y = 0;
        for (let frame = 0; frame < samples.length; frame++) {
            samples[frame] += y;
            const next = loss * (x * cos - y * sin);
            y = loss * (x * sin + y * cos);
            x = next;
        }
    }
    const rise = Math.exp(-1 / (0.0021 * rate));
    let attack = 1;
    for (let i = 0; i < samples.length; i++) {
        const fade = clamp((samples.length - 1 - i) / (0.15 * rate));
        samples[i] *= (1 - attack) * fade;
        attack *= rise;
    }
    return samples;
}

// Random access for the moving listener, using only the built-in Kroll demo.
export function renderDemonstration() {
    const rate = 24000;
    const samples = new Float32Array(Math.ceil(rate * SCORE_DURATION));
    const voices = new Map();
    const loss = Math.exp(-1 / (rate * 0.092));
    for (const { at, key, hold, level } of score) {
        if (!voices.has(key)) voices.set(key, scoreVoice(key, rate));
        const voice = voices.get(key);
        const start = Math.round(rate * at);
        const end = Math.min(voice.length, samples.length - start, Math.floor(rate * (hold + TAIL)));
        let gain = level * SCORE_PLAYBACK_GAIN * 0.8;
        for (let i = 0; i < end; i++) {
            if (i >= rate * hold) gain *= loss;
            samples[start + i] += voice[i] * gain * Math.min(1, i / (rate * 0.009), (end - i) / (rate * 0.035));
        }
    }
    return { samples, rate };
}

export function toneFrame(seconds, config) {
    const hz = toneHz(config);
    const time = elapsed(seconds);
    const attack = 1 - Math.exp(-(time + 0.004) / 0.024);
    const bands = Array(8).fill(0);
    bands[bandOf(hz)] = 1;
    return {
        ...SILENCE,
        rms: (attack * TONE_LEVEL) / Math.SQRT2,
        centroid: hz,
        fundamental: hz,
        confidence: 1,
        coherence: 1,
        sustain: attack,
        consonance: 1,
        onset: Number(time < 0.04),
        flux: 1 - attack,
        transient: 1 - attack,
        bands,
        partials: [{ order: 1, hz, strength: attack * TONE_LEVEL }],
    };
}

export function scoreFrame(seconds, config) {
    const rate = tempo(config);
    const local = (elapsed(seconds) * rate) % SCORE_DURATION;
    const bands = Array(8).fill(0);
    const peaks = [];
    let strongest = 0;
    let fundamental = 0;
    let ageNewest = Infinity;
    let bpm = 0;
    let total = 0;
    let weighted = 0;
    for (let index = eventAtOrAfter(local + 1e-8) - 1; index >= 0; index--) {
        const event = score[index];
        const age = (local - event.at) / rate;
        if (age > 5.4) break;
        const released = Math.max(0, age - event.hold / rate);
        if (released > TAIL) continue;
        if (age < ageNewest) {
            ageNewest = age;
            bpm = event.bpm * rate;
        }
        const strength =
            SOURCE_LEVEL *
            event.level *
            (1 - Math.exp(-(age + 0.002) / 0.008)) *
            Math.exp(-released / 0.092);
        for (let i = 0; i < 12; i++) {
            const { frequency, decay } = partialData(event.hz, i + 1);
            const amplitude = strength * PARTIALS[i] * Math.exp(-age / decay) * (i < 3 ? 1 : 0.7);
            const power = amplitude * amplitude;
            total += power;
            weighted += power * frequency;
            bands[bandOf(frequency)] += power;
            if (i === 0 && amplitude > strongest) {
                strongest = amplitude;
                fundamental = event.hz;
            }
            if (amplitude > 0.004)
                peaks.push({ hz: frequency, strength: amplitude, order: i + 1, root: event.hz });
        }
    }
    if (total < 1e-6) return SILENCE;
    const normalized = bands.map((power) => Math.sqrt(power / total));
    const entropy =
        -normalized.reduce((sum, amp) => sum + (amp ? amp ** 2 * Math.log(amp ** 2) : 0), 0) /
        Math.log(8);
    const flux = Math.exp(-ageNewest / 0.042);
    const confidence = clamp(0.18 + (0.76 * strongest) / Math.sqrt(total));
    const byOrder = new Map();
    for (const { hz, strength, order, root } of peaks) {
        if (root === fundamental && strength > (byOrder.get(order)?.strength ?? 0)) {
            byOrder.set(order, { hz, strength, order });
        }
    }
    const partials = [...byOrder.values()].sort((a, b) => a.order - b.order);
    const reducedPeaks = peaks.sort((a, b) => b.strength - a.strength).slice(0, 14);
    return {
        rms: clamp(Math.sqrt(total / 2)),
        centroid: weighted / total,
        fundamental,
        confidence,
        flux,
        entropy,
        coherence: clamp(confidence * (1 - 0.4 * flux)),
        sustain: clamp(1 - 0.67 * flux),
        consonance: 1 - roughness(reducedPeaks),
        onset: Number(ageNewest < 0.032),
        bpm,
        tempoConfidence: 1,
        dynamicRange: clamp(1 - Math.sqrt(total / 2) / 0.19),
        transient: flux,
        bands: normalized,
        partials,
    };
}

function relative(point, listener) {
    const dx = point.x - listener.x;
    const dy = point.y - listener.y;
    const dz = point.z - listener.z;
    const cos = Math.cos(listener.yaw);
    const sin = Math.sin(listener.yaw);
    const horizontal = Math.max(0.7, Math.hypot(dx, dz));
    return {
        distance: Math.max(0.75, Math.hypot(dx, dy, dz)),
        right: clamp((dx * cos - dz * sin) / horizontal, -1, 1),
        front: clamp((-dx * sin - dz * cos) / horizontal, -1, 1),
    };
}

function segmentBox(listener, box) {
    let entry = 0.015;
    let exit = 0.985;
    for (const axis of ['X', 'Y', 'Z']) {
        const minimum = box?.['min' + axis];
        const maximum = box?.['max' + axis];
        if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum >= maximum) return 0;
        const lower = axis.toLowerCase();
        const origin = SOURCE[lower];
        const run = listener[lower] - origin;
        if (Math.abs(run) < 1e-7) {
            if (origin <= minimum || origin >= maximum) return 0;
            continue;
        }
        const left = (minimum - origin) / run;
        const right = (maximum - origin) / run;
        entry = Math.max(entry, Math.min(left, right));
        exit = Math.min(exit, Math.max(left, right));
        if (entry >= exit) return 0;
    }
    return exit - entry;
}

export function roomAcoustics(config = {}, room = {}, pose = {}) {
    config ??= {};
    room ??= {};
    pose ??= {};
    const listener = {
        x: clamp(number(pose.x, 0), -12, 12),
        y: clamp(number(pose.y, 1.7), 0, 22),
        z: clamp(number(pose.z, -6), -48, 0),
        yaw: number(pose.yaw, 0),
    };
    const width = clamp(number(room.width, 24), 6, 52);
    const height = clamp(number(room.height, 22), 4, 42);
    const length = clamp(number(room.length, 48), 10, 96);
    const density = clamp(number(room.density, 0.2));
    const openness = clamp(number(room.openness, 0.25));
    const feedback = clamp(number(room.feedback, 0.35));
    const material =
        typeof config.material === 'string' && Object.hasOwn(MATERIALS, config.material)
            ? MATERIALS[config.material]
            : MATERIALS.ivory;
    const wet = clamp(number(config.wet, 0.57));
    const volume = width * height * length;
    const surface = 2 * (width * height + height * length + width * length);
    const absorption = clamp(material.absorption + openness * 0.32 + density * 0.14, 0.12, 0.82);
    const rt60 = clamp(
        ((0.161 * volume) / (-surface * Math.log1p(-absorption))) * (0.9 + 0.22 * feedback),
        0.38,
        4.9,
    );
    const ray = relative(SOURCE, listener);
    let depth = 0;
    if (Array.isArray(room.occluders)) {
        for (let i = 0; i < Math.min(room.occluders.length, 36); i++)
            depth += segmentBox(listener, room.occluders[i]);
    }
    const occlusion = clamp(
        1 - Math.exp((-ray.distance * depth) / 1.6) + 0.14 * density * (1 - openness),
    );
    const facing = 0.5 + 0.5 * ray.front;
    const pan = ray.right * 0.86;
    const directDelay = ray.distance / SOUND_SPEED;
    const directGain =
        (0.36 + 0.64 / (1 + 0.065 * ray.distance)) *
        (1 - 0.67 * occlusion) *
        (0.81 + 0.19 * facing) *
        (1 - 0.12 * wet);
    const directCutoff = clamp((2900 + 14800 * facing) * (1 - 0.86 * occlusion), 480, 17500);

    const images = [
        { ...SOURCE, x: -width },
        { ...SOURCE, x: width },
        { ...SOURCE, y: -SOURCE.y },
        { ...SOURCE, y: 2 * height - SOURCE.y },
        { ...SOURCE, z: SOURCE.z + length },
        { ...SOURCE, z: SOURCE.z - length },
    ];
    const reflections = images.map((point, index) => {
        const path = relative(point, listener);
        const distance = Math.max(path.distance, ray.distance + 0.34);
        const wall = index < 2 ? 1 - openness * 0.46 : index < 4 ? 0.76 : 1 - openness * 0.78;
        return {
            delay: distance / SOUND_SPEED,
            pan: path.right * 0.91,
            gain:
                (wet * wall * Math.sqrt(1 - absorption) * 0.31 * (1 - 0.13 * occlusion)) /
                (1 + distance * 0.069),
            cutoff: clamp(
                (material.cutoff * (0.87 + 0.13 * path.front)) / (1 + distance * 0.011),
                1250,
                12000,
            ),
        };
    });
    const meanPath = (4 * volume) / surface;
    const preDelay = directDelay + clamp(0.012 + (0.52 * meanPath) / SOUND_SPEED, 0.018, 0.088);
    const lateCutoff = clamp(material.cutoff * (0.86 - 0.41 * density - 0.23 * openness), 1200, 10500);
    const lateGain = wet * (0.41 + 0.26 * feedback) * (1 - 0.54 * openness);
    const lines = LINES.map((base, i) => {
        const delay = base * clamp(meanPath / 18, 0.8, 1.35);
        return {
            delay,
            gain: Math.min(0.962, 10 ** ((-3 * delay) / rt60)),
            cutoff: lateCutoff * [0.92, 1.07, 0.96, 1.02][i],
        };
    });
    return {
        rt60,
        pan,
        occlusion,
        directDelay,
        directGain,
        directCutoff,
        reflections,
        preDelay,
        lateGain,
        lines,
        absorption,
        distance: ray.distance,
    };
}

function gain(ctx, value) {
    const node = ctx.createGain();
    node.gain.value = value;
    return node;
}

function lowPass(ctx, hz) {
    const node = ctx.createBiquadFilter();
    node.type = 'lowpass';
    node.frequency.value = hz;
    // Q is logarithmic in a Web Audio lowpass.
    node.Q.value = -3.01;
    return node;
}

function target(parameter, value, now, smooth = 0.042) {
    parameter.cancelScheduledValues(now);
    parameter.setTargetAtTime(value, now, smooth);
}

function reflector(ctx, entry, output) {
    const delay = ctx.createDelay(0.5);
    const filter = lowPass(ctx, 9000);
    const level = gain(ctx, 0);
    const pan = ctx.createStereoPanner();
    entry.connect(delay);
    delay.connect(filter).connect(level).connect(pan).connect(output);
    return { delay, filter, level, pan };
}

function limiterCurve() {
    const size = 4097;
    const samples = new Float32Array(size);
    const knee = 0.22;
    for (let i = 0; i < size; i++) {
        const x = i / ((size - 1) / 2) - 1;
        const a = Math.abs(x);
        samples[i] =
            a < knee
                ? x
                : Math.sign(x) * (knee + (HARD_CAP - knee) * Math.tanh((a - knee) / (HARD_CAP - knee)));
    }
    return samples;
}

export class AudioEngine {
    constructor() {
        this.ctx = null;
        this.output = null;
        this.error = '';
        this.ended = false;
        this.stats = roomAcoustics();
        this.config = {};
        this.room = {};
        this.listener = {};
        this.mode = 'silence';
        this.generation = 0;
        this.positionAnchor = 0;
        this.audioAnchor = 0;
        this.speed = 1;
        this.voices = new Set();
        this.samples = new Map();
        this.timer = null;
        this.analysis = null;
        this.route = null;
        this.stream = null;
        this.file = null;
        this.fileBuffer = null;
        this.disposed = false;
    }

    connectWebAudio() {
        const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
        if (!AudioContextClass) throw new Error('Web Audio is unavailable in this browser.');
        const ctx = new AudioContextClass({ latencyHint: 'interactive' });
        this.ctx = ctx;
        const entry = gain(ctx, 1);
        const bus = gain(ctx, 1);
        const master = gain(ctx, 0);
        const limiter = ctx.createWaveShaper();
        limiter.curve = limiterCurve();
        this.output = gain(ctx, 1);
        bus.connect(master).connect(limiter).connect(this.output).connect(ctx.destination);
        const classic = gain(ctx, 1);
        classic.connect(bus);
        const direct = reflector(ctx, entry, classic);
        const early = Array.from({ length: 6 }, () => reflector(ctx, entry, classic));
        const lateSend = gain(ctx, 0);
        const lateStart = ctx.createDelay(0.5);
        const stereo = gain(ctx, 1);
        stereo.channelCount = 2;
        stereo.channelCountMode = 'explicit';
        const split = ctx.createChannelSplitter(2);
        entry.connect(lateStart).connect(lateSend).connect(stereo).connect(split);
        const lines = LINES.map((seconds, i) => {
            const delay = ctx.createDelay(0.15);
            delay.delayTime.value = seconds;
            const filter = lowPass(ctx, 6000);
            const damping = gain(ctx, 0);
            const input = gain(ctx, i < 2 ? 0.48 : -0.48);
            const scatter = ctx.createDelay(0.025);
            scatter.delayTime.value = [0.0037, 0.0071, 0.0097, 0.0131][i];
            const scattered = gain(ctx, i < 2 ? 0.26 : -0.26);
            const output = gain(ctx, i % 2 === 0 ? 0.36 : 0.33);
            const diffuse = ctx.createDelay(0.045);
            diffuse.delayTime.value = [0.0113, 0.0157, 0.0187, 0.0239][i];
            const diffuseLevel = gain(ctx, i < 2 ? -0.18 : 0.18);
            const pan = ctx.createStereoPanner();
            pan.pan.value = [-0.75, 0.71, -0.42, 0.43][i];
            split.connect(input, i % 2);
            input.connect(delay).connect(filter);
            input.connect(scatter).connect(scattered).connect(delay);
            filter.connect(damping).connect(delay);
            filter.connect(output).connect(pan).connect(classic);
            filter.connect(diffuse).connect(diffuseLevel).connect(pan);
            return { delay, filter, damping };
        });
        this.graph = { entry, master, direct, early, lateStart, lateSend, lines, classic, bus };
        ctx.addEventListener('statechange', () => {
            if (this.ctx !== ctx || this.disposed) return;
            if (ctx.state === 'interrupted' || ctx.state === 'closed') {
                this.error = 'Audio was interrupted. Press Play to reconnect.';
            }
        });
        this.applyAcoustics(true);
    }

    applyAcoustics(immediate = false) {
        if (!this.ctx || !this.graph) return;
        const now = this.ctx.currentTime;
        const { direct, early, lateStart, lateSend, lines, master } = this.graph;
        const stats = this.stats;
        const apply = (param, value, time) => {
            if (immediate) param.setValueAtTime(value, now);
            else target(param, value, now, time);
        };
        const nyquist = 0.42 * this.ctx.sampleRate;
        const setPath = (path, response) => {
            apply(path.delay.delayTime, response.delay, 0.072);
            apply(path.pan.pan, response.pan);
            apply(path.filter.frequency, Math.min(nyquist, response.cutoff));
            apply(path.level.gain, response.gain);
        };
        setPath(direct, {
            delay: stats.directDelay,
            pan: stats.pan,
            cutoff: stats.directCutoff,
            gain: stats.directGain,
        });
        for (const [i, path] of early.entries()) setPath(path, stats.reflections[i]);
        apply(lateStart.delayTime, stats.preDelay, 0.072);
        apply(lateSend.gain, stats.lateGain);
        for (const [i, nodes] of lines.entries()) {
            apply(nodes.delay.delayTime, stats.lines[i].delay, 0.18);
            apply(nodes.damping.gain, stats.lines[i].gain, 0.13);
            apply(nodes.filter.frequency, Math.min(nyquist, stats.lines[i].cutoff), 0.12);
        }
        const volume =
            this.mode === 'score' || this.mode === 'tone' || this.mode === 'file'
                ? clamp(number(this.config.volume, 0.64)) ** 1.45
                : 0;
        apply(master.gain, volume * (this.mode === 'score' ? SCORE_PLAYBACK_GAIN : 1), 0.035);
    }

    update(config = {}, room = {}, listener = {}) {
        this.config = { ...config };
        this.room = { ...room };
        this.listener = { ...listener };
        this.stats = roomAcoustics(config, room, listener);
        if (this.mode === 'score' && tempo(config) !== this.speed) {
            const now = this.ctx.currentTime;
            this.positionAnchor = this.position();
            this.audioAnchor = now;
            this.speed = tempo(config);
            for (const voice of this.voices) {
                if (voice.at > now + 0.004) this.finishVoice(voice);
            }
            this.seekNext(this.positionAnchor + 0.004 * this.speed);
            this.scheduleScore();
        }
        if (this.mode === 'tone' && this.sourceNode) {
            target(this.sourceNode.frequency, toneHz(config), this.ctx.currentTime, 0.025);
        }
        this.applyAcoustics();
    }

    position() {
        const delta =
            this.mode === 'score' || this.mode === 'file' || this.mode === 'tone' || this.mode === 'mic'
                ? Math.max(0, (this.ctx?.currentTime ?? 0) - this.audioAnchor)
                : 0;
        const position = this.positionAnchor + delta * this.speed;
        return this.mode === 'file' && this.fileBuffer
            ? Math.min(this.fileBuffer.duration, position)
            : position;
    }

    analysisNode() {
        const analyser = this.ctx.createAnalyser();
        this.detector ??= new SignalAnalyzer(this.ctx.sampleRate);
        const { size } = this.detector;
        analyser.fftSize = size;
        return analyser;
    }

    attachAnalysis(input, stereo = false) {
        const ctx = this.ctx;
        const prefilter = ctx.createBiquadFilter();
        prefilter.type = 'highpass';
        prefilter.frequency.value = 24;
        prefilter.Q.value = -3.01;
        input.connect(prefilter);
        const main = this.analysisNode();
        const nodes = [prefilter, main];
        let other = null;
        if (stereo) {
            const stereoMix = gain(ctx, 1);
            stereoMix.channelCount = 2;
            stereoMix.channelCountMode = 'explicit';
            const split = ctx.createChannelSplitter(2);
            other = this.analysisNode();
            prefilter.connect(stereoMix).connect(split);
            split.connect(main, 0);
            split.connect(other, 1);
            nodes.push(stereoMix, split, other);
        } else {
            prefilter.connect(main);
        }
        // The analysers intentionally terminate here, without a destination connection.
        this.analysis = {
            main,
            other,
            nodes,
            selected: 0,
            alternative: other ? new Float32Array(this.detector.size) : null,
        };
    }

    // A delayed paint can encompass several ticks. Read each file window by its
    // actual end sample rather than sampling today's analyser repeatedly.
    readFileAt(seconds) {
        const buf = this.fileBuffer,
            det = this.detector;
        if (this.mode !== 'file' || !buf || !det) return SILENCE;
        const end = Math.min(buf.length, Math.round(seconds * buf.sampleRate));
        const from = Math.max(0, end - det.size);
        let best = -1,
            candidate = 0;
        for (let i = 0; i < buf.numberOfChannels; i++) {
            const samples = buf.getChannelData(i);
            let power = 0;
            for (let j = Math.max(0, end - det.shortSize); j < end; j += 2) power += samples[j] ** 2;
            if (i === this.analysis.selected) power *= 1.3;
            if (power > best) {
                best = power;
                candidate = i;
            }
        }
        this.analysis.selected = candidate;
        if (end < det.size) det.samples.fill(0);
        det.samples.set(buf.getChannelData(candidate).subarray(from, end), det.size - end + from);
        return det.analyze(det.samples, seconds);
    }

    read() {
        if (!this.analysis || this.ctx.state !== 'running' || this.ended) return SILENCE;
        const { analysis, detector } = this;
        const { samples } = detector;
        analysis.main.getFloatTimeDomainData(samples);
        if (analysis.other) {
            analysis.other.getFloatTimeDomainData(analysis.alternative);
            let first = 0;
            let second = 0;
            for (let i = samples.length - detector.shortSize; i < samples.length; i += 2) {
                first += samples[i] ** 2;
                second += analysis.alternative[i] ** 2;
            }
            if (second > first * 1.3) analysis.selected = 1;
            if (first > second * 1.3) analysis.selected = 0;
            if (analysis.selected) samples.set(analysis.alternative);
        }
        return detector.analyze(samples, this.ctx.currentTime);
    }

    audibleRoute(now) {
        const route = gain(this.ctx, 0);
        route.gain.setValueAtTime(0, now);
        route.gain.setTargetAtTime(1, now, 0.016);
        route.connect(this.graph.entry);
        this.route = route;
        return route;
    }

    seekNext(position) {
        this.cycle = Math.floor(position / SCORE_DURATION);
        this.next = eventAtOrAfter(position % SCORE_DURATION);
        if (this.next >= score.length) {
            this.cycle++;
            this.next = 0;
        }
    }

    voiceBuffer(key) {
        if (!this.samples.has(key)) {
            const sampleRate = 24000;
            const data = scoreVoice(key, sampleRate);
            const buffer = this.ctx.createBuffer(1, data.length, sampleRate);
            buffer.copyToChannel(data, 0);
            this.samples.set(key, buffer);
        }
        return this.samples.get(key);
    }

    startVoice(event, at, age = 0) {
        const ctx = this.ctx;
        const buffer = this.voiceBuffer(event.key);
        if (age >= buffer.duration) return;
        const held = event.hold / this.speed;
        const released = Math.max(0, age - held);
        if (released >= TAIL - 0.02) return;
        const start = Math.max(ctx.currentTime, at);
        const level = gain(ctx, 0);
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(level).connect(this.route);
        const amplitude = event.level * Math.exp(-released / 0.092);
        const releaseAt = start + Math.max(0.02, held - age);
        level.gain.setValueAtTime(0, start);
        level.gain.linearRampToValueAtTime(amplitude, start + 0.009);
        level.gain.setTargetAtTime(0, releaseAt, 0.092);
        const end = start + Math.max(0.026, held - age + TAIL);
        level.gain.setTargetAtTime(0, Math.max(releaseAt + 0.01, end - 0.035), 0.005);
        node.start(start, age);
        node.stop(end);
        const voice = { node, level, at: start };
        this.voices.add(voice);
        node.onended = () => this.finishVoice(voice, false);
    }

    finishVoice(voice, reschedule = true) {
        if (!this.voices.delete(voice)) return;
        voice.node.onended = null;
        if (reschedule) voice.node.stop();
        voice.node.disconnect();
        voice.level.disconnect();
    }

    scheduleScore() {
        if (this.mode !== 'score' || !this.route || this.ctx.state !== 'running') return;
        const now = this.ctx.currentTime;
        const horizon = now + 0.15;
        // A throttled background tab resumes at the current score location.
        if (this.cycle * SCORE_DURATION + score[this.next].at < this.position() - 0.65 * this.speed) {
            const position = this.position();
            this.seekNext(position);
            this.restoreVoices(position, now + 0.006);
        }
        for (let processed = 0; processed < 32; processed++) {
            const event = score[this.next];
            const absolute = this.cycle * SCORE_DURATION + event.at;
            const desired = this.audioAnchor + (absolute - this.positionAnchor) / this.speed;
            if (desired > horizon) break;
            const at = Math.max(now + 0.005, desired);
            this.startVoice(event, at, at - desired);
            this.next++;
            if (this.next >= score.length) {
                this.next = 0;
                this.cycle++;
            }
        }
    }

    restoreVoices(position, now) {
        const local = position % SCORE_DURATION;
        for (let i = eventAtOrAfter(local) - 1; i >= 0; i--) {
            const event = score[i];
            const age = (local - event.at) / this.speed;
            if (age > 5.4) break;
            if (age < event.hold / this.speed + TAIL) this.startVoice(event, now, age);
        }
    }

    async play(config, seconds = 0, file = null) {
        if (this.disposed) return false;
        this.pause();
        const generation = this.generation;
        this.error = '';
        this.ended = false;
        this.config = { ...config };
        const source = config?.source ?? 'silence';
        const offset = elapsed(seconds);
        if (source !== 'file' || file !== this.file) {
            this.file = null;
            this.fileBuffer = null;
        }
        if (source === 'silence') {
            this.positionAnchor = offset;
            return true;
        }
        let captured = null;
        try {
            if (!['mic', 'file', 'score', 'tone'].includes(source))
                throw new Error('Unknown audio source.');
            if (!this.ctx || this.ctx.state === 'closed') this.connectWebAudio();
            const resumed = this.ctx.resume();
            // Both requests are initiated in the same user activation as play().
            const requested =
                source === 'mic' && globalThis.navigator?.mediaDevices?.getUserMedia
                    ? globalThis.navigator.mediaDevices
                          .getUserMedia({
                              audio: {
                                  echoCancellation: false,
                                  noiseSuppression: false,
                                  autoGainControl: false,
                              },
                              video: false,
                          })
                          .then((stream) => {
                              captured = stream;
                              if (this.generation !== generation || this.disposed)
                                  this.stopStream(stream);
                              return stream;
                          })
                    : null;
            if (source === 'mic' && !requested) {
                await resumed;
                throw new Error(
                    'Microphone capture needs a secure browser context and a permitted audio input.',
                );
            }
            if (requested) {
                const [, stream] = await Promise.all([resumed, requested]).catch(() => {
                    throw new Error(
                        'Could not start the microphone. Check browser permissions and the selected input.',
                    );
                });
                if (this.generation !== generation || this.disposed) return false;
                this.stream = stream;
                this.sourceNode = this.ctx.createMediaStreamSource(stream);
                this.attachAnalysis(this.sourceNode);
                for (const track of stream.getAudioTracks()) {
                    track.addEventListener('ended', () => {
                        if (
                            this.generation === generation &&
                            !stream.getAudioTracks().some((t) => t.readyState === 'live')
                        ) {
                            this.pause();
                            this.error = 'Microphone input ended. Press Play to reconnect.';
                            this.ended = true;
                        }
                    });
                }
            } else {
                await resumed;
            }
            if (this.generation !== generation || this.disposed) return false;
            if (source === 'file') {
                if (!file || typeof file.arrayBuffer !== 'function')
                    throw new Error('Choose an audio file to play.');
                if (file.size > FILE_BYTES)
                    throw new Error('Choose an audio file smaller than 48 MiB.');
                if (!this.fileBuffer) {
                    await checkMetadata(file);
                    if (this.generation !== generation || this.disposed) return false;
                    const bytes = await file.arrayBuffer();
                    if (this.generation !== generation || this.disposed) return false;
                    if (bytes.byteLength > FILE_BYTES)
                        throw new Error('Choose an audio file smaller than 48 MiB.');
                    const buffer = await this.ctx.decodeAudioData(bytes).catch(() => {
                        throw new Error('This audio file could not be decoded by the browser.');
                    });
                    if (this.generation !== generation || this.disposed) return false;
                    if (buffer.duration > FILE_SECONDS || buffer.numberOfChannels > CHANNEL_LIMIT) {
                        throw new Error(
                            'Choose an audio file up to five minutes long with eight channels or fewer.',
                        );
                    }
                    this.file = file;
                    this.fileBuffer = buffer;
                }
            }

            const ctx = this.ctx;
            const now = ctx.currentTime + 0.026;
            this.mode = source;
            this.audioAnchor = now;
            this.speed = source === 'score' ? tempo(config) : 1;
            this.positionAnchor = offset * this.speed;
            if (source === 'score') {
                this.seekNext(this.positionAnchor);
                this.audibleRoute(now);
                this.restoreVoices(this.positionAnchor, now);
                this.scheduleScore();
                this.timer = globalThis.setInterval(() => this.scheduleScore(), 30);
            } else if (source === 'tone') {
                const node = ctx.createOscillator();
                node.frequency.value = toneHz(config);
                const level = gain(ctx, TONE_LEVEL);
                node.connect(level).connect(this.audibleRoute(now));
                node.start(now);
                this.sourceNode = node;
                this.sourceLevel = level;
            } else if (source === 'file') {
                this.positionAnchor = Math.min(offset, this.fileBuffer.duration);
                const node = ctx.createBufferSource();
                node.buffer = this.fileBuffer;
                node.connect(this.audibleRoute(now));
                this.attachAnalysis(node, this.fileBuffer.numberOfChannels > 1);
                node.start(now, this.positionAnchor);
                this.sourceNode = node;
                node.onended = () => {
                    if (this.generation === generation) {
                        this.positionAnchor = this.fileBuffer.duration;
                        this.audioAnchor = ctx.currentTime;
                        this.ended = true;
                    }
                };
            } else {
                this.positionAnchor = 0;
            }
            this.update(this.config, this.room, this.listener);
            return true;
        } catch (error) {
            if (captured) this.stopStream(captured);
            if (this.generation !== generation || this.disposed) return false;
            this.pause();
            this.error = error instanceof Error ? error.message : 'Could not start audio.';
            return false;
        }
    }

    stopStream(stream) {
        for (const track of stream.getTracks()) track.stop();
    }

    pause() {
        this.positionAnchor = this.position();
        this.generation++;
        this.mode = 'silence';
        this.speed = 1;
        const ctx = this.ctx;
        if (this.timer !== null) globalThis.clearInterval(this.timer);
        this.timer = null;
        if (this.stream) this.stopStream(this.stream);
        this.stream = null;
        const now = ctx?.currentTime ?? 0;
        const route = this.route;
        const retiring = [...this.voices];
        const source = this.sourceNode;
        const sourceLevel = this.sourceLevel;
        if (route && ctx.state === 'running') {
            const end = now + 0.028;
            target(route.gain, 0, now, 0.005);
            for (const voice of retiring) voice.node.stop(end);
            if (source) {
                source.onended = null;
                source.stop(end);
            }
            // Capture current nodes so delayed cleanup cannot remove a newer source.
            globalThis.setTimeout(() => {
                for (const voice of retiring) this.finishVoice(voice, false);
                source?.disconnect();
                sourceLevel?.disconnect();
                route.disconnect();
            }, 65);
        } else {
            for (const voice of retiring) this.finishVoice(voice);
            if (source) {
                source.onended = null;
                if (typeof source.stop === 'function') source.stop();
                source.disconnect();
            }
            sourceLevel?.disconnect();
            route?.disconnect();
        }
        this.sourceNode = null;
        this.sourceLevel = null;
        this.route = null;
        if (this.analysis) for (const node of this.analysis.nodes) node.disconnect();
        this.analysis = null;
        this.detector = null;
        if (ctx && this.graph) target(this.graph.master.gain, 0, ctx.currentTime, 0.018);
    }

    dispose() {
        this.pause();
        this.disposed = true;
        this.samples.clear();
        this.fileBuffer = null;
        this.file = null;
        this.output?.disconnect();
        if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(() => {});
    }
}
