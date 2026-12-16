import { Field, Structure } from './fields.mjs';
import { Hall, VAULT_RISE } from './form.mjs';
import { scoreFrame, toneFrame, SILENCE } from './audio.mjs';

export const HZ = 30;
export const MAX_TICKS = HZ * 60 * 30;
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const defaults = {
    seed: 846,
    profile: 'interactive',
    level: 4,
    boundary: 'reflect',
    material: 'ivory',
    damping: 0.28,
    phase: 1.25,
    sources: 2,
    growth: 1.36,
    decay: 0.22,
    grammar: 'vault',
    source: 'score',
    tempo: 1,
    hz: 196,
    volume: 0.58,
    wet: 0.56,
    autonomous: false,
    coupling: 0.48,
    quiet: false,
};
const ranges = {
    seed: [0, 999999],
    level: [1, 4],
    damping: [0, 1],
    phase: [0, 6.284],
    sources: [1, 2],
    growth: [0.3, 2],
    decay: [0, 1],
    tempo: [0.6, 1.5],
    hz: [80, 880],
    volume: [0, 1],
    wet: [0, 1],
    coupling: [0, 1],
};
const enums = {
    profile: ['interactive', 'high', 'cinematic'],
    boundary: ['fixed', 'reflect', 'absorb'],
    material: ['ivory', 'bronze', 'slate'],
    grammar: ['vault', 'groin', 'fan', 'forest', 'shell', 'catenary'],
    source: ['score', 'tone', 'silence', 'file', 'mic', 'spectrum'],
};
export const demos = [
    [
        'Chladni Genesis',
        'A single tone draws standing waves. Watch the first supports take root.',
        0,
        {
            seed: 27,
            source: 'tone',
            level: 1,
            sources: 1,
            hz: 247,
            boundary: 'fixed',
            grammar: 'fan',
            growth: 1.7,
        },
    ],
    ['Cathedral of Harmonics', 'Bach’s broken chords draw a sequence of branching vaults.', 40, {}],
    [
        'The Resonant Forest',
        'Two out-of-phase sources feed a branching canopy.',
        38,
        {
            seed: 2431,
            grammar: 'forest',
            material: 'bronze',
            level: 3,
            boundary: 'absorb',
            phase: 2.55,
            growth: 1.7,
        },
    ],
    [
        'Xenakis Chamber',
        'The same prelude, projected through intersecting wavefronts and groins.',
        36,
        {
            seed: 349,
            grammar: 'groin',
            material: 'slate',
            phase: 3.14,
            tempo: 1.34,
            damping: 0.13,
            growth: 1.63,
        },
    ],
    [
        'Silent Architecture',
        'After 36 seconds the input stops. Watch the structure settle and recede.',
        36,
        { seed: 45, grammar: 'shell', decay: 0.9, growth: 1.5 },
    ],
    [
        'Living Cathedral',
        'The growing room alters the field and the return of the looping score.',
        28,
        {
            seed: 1729,
            grammar: 'catenary',
            autonomous: true,
            coupling: 0.95,
            wet: 0.77,
            tempo: 0.82,
            growth: 1.7,
        },
    ],
    [
        'The Instrument You Can Enter',
        'Walk the central aisle. Turn to hear the source shift around you.',
        42,
        { seed: 2718, grammar: 'fan', material: 'slate', wet: 0.92, growth: 1.65 },
    ],
    [
        'Comparative Laboratory',
        'Compare identical score frames under reflecting and absorbing boundaries.',
        30,
        { seed: 846, level: 3, grammar: 'vault', boundary: 'reflect' },
    ],
].map(([title, description, start, params], id) => ({
    id,
    title,
    description,
    start,
    config: { ...defaults, ...params },
}));

function verify(condition) {
    if (!condition) throw Error('Invalid or unsupported Cantus session.');
}
function parameters(input, full = false) {
    verify(input && typeof input === 'object' && !Array.isArray(input));
    const clean = {};
    for (const [key, value] of Object.entries(input)) {
        verify(Object.hasOwn(defaults, key));
        if (Object.hasOwn(ranges, key)) {
            const [low, high] = ranges[key];
            verify(Number.isFinite(value) && value >= low && value <= high);
            if (['seed', 'level', 'sources'].includes(key)) verify(Number.isInteger(value));
        } else if (key === 'autonomous' || key === 'quiet') verify(typeof value === 'boolean');
        else verify(enums[key].includes(value));
        clean[key] = value;
    }
    if (full) verify(Object.keys(clean).length === Object.keys(defaults).length);
    return clean;
}

// Only normalized measurements cross the archive boundary. Quantize before use.
const names = [
    'rms',
    'centroid',
    'fundamental',
    'confidence',
    'flux',
    'entropy',
    'coherence',
    'sustain',
    'consonance',
    'onset',
];
const limits = [1, 48000, 24000, 1, 1, 1, 1, 1, 1, 1];
export const measured = (source) => ['file', 'mic', 'spectrum'].includes(source);
function pack(f) {
    return [
        ...names.map((k, i) => (f[k] || 0) / limits[i]),
        ...Array.from({ length: 8 }, (_, i) => f.bands?.[i] || 0),
    ].map((v) => Math.round(clamp(Number.isFinite(v) ? v : 0) * 65535));
}
function unpack(row) {
    return {
        ...Object.fromEntries(names.map((k, i) => [k, (row[i] * limits[i]) / 65535])),
        bands: row.slice(10).map((n) => n / 65535),
    };
}
export function readSession(data) {
    verify(data?.format === 'cantus/1' && demos.some((d) => d.id === data.demo));
    const validTick = (t) => Number.isInteger(t) && t >= 0 && t <= MAX_TICKS;
    verify(validTick(data.ticks) && Array.isArray(data.changes) && data.changes.length <= 2000);
    let last = -1;
    const changes = data.changes.map((c) => {
        verify(c && validTick(c.at) && c.at > last && c.at <= data.ticks);
        last = c.at;
        const patch = parameters(c.patch);
        verify(!('profile' in patch || 'seed' in patch || 'source' in patch));
        return { at: c.at, patch };
    });
    const initial = parameters(data.initial, true);
    verify(
        Array.isArray(data.frames) && data.frames.length <= (measured(initial.source) ? MAX_TICKS : 0),
    );
    if (measured(initial.source)) {
        let quiet = initial.quiet;
        for (const change of changes) {
            if (!quiet) verify(data.frames.length >= change.at);
            quiet = change.patch.quiet ?? quiet;
        }
        if (!quiet) verify(data.frames.length >= data.ticks);
    }
    for (const row of data.frames)
        verify(
            Array.isArray(row) &&
                row.length === 18 &&
                row.every((n) => Number.isInteger(n) && n >= 0 && n <= 65535),
        );
    return { demo: data.demo, initial, ticks: data.ticks, changes, frames: data.frames };
}

// Classic spectrum.csv is measurement data. No attempt to recover audio.
export function readSpectrum(text) {
    const lines = text.trim().split(/\r?\n/);
    if (lines.length !== 121 || !lines.shift().startsWith('from_s,to_s,'))
        throw Error('Choose spectrum.csv from a classic Cantus project.');
    let end = 0;
    const map = lines.map((line) => {
        const [a, b, ...values] = line.split(',').map((x) => (x.trim() === '' ? NaN : Number(x)));
        if (
            values.length !== 32 ||
            !Number.isFinite(a + b) ||
            a !== end ||
            b < a ||
            b > 86400 ||
            values.some((x) => !Number.isInteger(x) || x < 0 || x > 255)
        )
            throw Error('Invalid spectrum row.');
        end = b;
        return Array.from(
            { length: 8 },
            (_, i) => values.slice(i * 4, i * 4 + 4).reduce((s, n) => s + n, 0) / 1020,
        );
    });
    if (!end) throw Error('Empty spectrum.');
    const frames = [];
    const span = clamp(Math.round(end * HZ), 120, MAX_TICKS);
    let previous = Array(8).fill(0);
    for (let t = 0; t < span; t++) {
        const bands = map[Math.floor((120 * t) / span)];
        const sum = bands.reduce((a, b) => a + b, 0) || 1;
        const centroid = bands.reduce((a, b, i) => a + b * 45 * 2 ** i, 0) / sum;
        const flux = bands.reduce((a, b, i) => a + Math.max(0, b - previous[i]), 0) / 8;
        const entropy = bands.reduce((a, b) => a - (b ? (b / sum) * Math.log2(b / sum) : 0), 0) / 3;
        const rms = Math.max(...bands) * 0.65;
        frames.push(
            pack({
                rms,
                bands,
                centroid,
                flux,
                entropy,
                sustain: rms,
                coherence: 1 - entropy * 0.6,
                consonance: 1 - entropy,
                confidence: 0,
                fundamental: 0,
                onset: flux > 0.12 ? 1 : 0,
            }),
        );
        previous = bands;
    }
    return frames;
}

export class Concert {
    constructor({ demo = 1, initial = demos[demo].config, changes = [], frames = [] } = {}) {
        this.demo = demo;
        this.initial = parameters(initial, true);
        this.config = { ...initial };
        this.frames = frames;
        this.changes = structuredClone(changes);
        this.next = 0;
        this.tick = 0;
        this.score = 0;
        this.f = SILENCE;
        this.field = new Field(this.config);
        this.structure = new Structure(this.config);
        this.hall = new Hall(this.config);
        this.states = this.structure.state;
        this.forces = Array(9).fill(0);
        this.response = 0;
        this.apply();
    }
    apply() {
        while (this.next < this.changes.length && this.changes[this.next].at === this.tick)
            Object.assign(this.config, this.changes[this.next++].patch);
    }
    edit(patch) {
        parameters(patch);
        if ('profile' in patch || 'seed' in patch || 'source' in patch)
            throw Error('Select a new study to change this setting.');
        if (this.changes.length >= 2000)
            throw Error('Control history full. Export this study and reset.');
        this.changes.length = this.next;
        if (this.changes.at(-1)?.at === this.tick) Object.assign(this.changes.at(-1).patch, patch);
        else this.changes.push({ at: this.tick, patch });
        this.next = this.changes.length;
        Object.assign(this.config, patch);
    }
    get seconds() {
        return this.tick / HZ;
    }
    get source() {
        return this.config.quiet || (this.demo === 4 && this.tick >= 36 * HZ)
            ? 'silence'
            : this.config.source;
    }
    get remaining() {
        return this.tick < MAX_TICKS;
    }
    step(input) {
        const c = this.config,
            s = this.source;
        if (!this.remaining) return false;
        if (measured(s)) {
            if (!this.frames[this.tick] && input) this.frames.push(pack(input));
            if (!this.frames[this.tick]) return false;
            this.f = unpack(this.frames[this.tick]);
        } else
            this.f =
                s === 'silence'
                    ? SILENCE
                    : s === 'tone'
                      ? toneFrame(this.seconds, c)
                      : scoreFrame(this.score / c.tempo, c);
        const f = this.f;
        const response = clamp(this.hall.room?.feedback || 0);
        this.response += 0.035 * (response - this.response);
        // One tick of causal separation. The return changes spectral emphasis, never excites silence.
        const amount = c.coupling * this.response * (c.autonomous ? 0.33 : 0.16);
        const excite = {
            ...f,
            rms: clamp(f.rms * (1 + amount)),
            bands: Array.from(f.bands, (v, i) =>
                clamp(v * (1 + amount * Math.cos(i * 1.37 + this.response * 3.2))),
            ),
        };
        this.field.step(excite, this.hall.obstacles);
        for (let i = 0; i < 9; i++) {
            const sample = this.field.sample(0.32 + 0.08 * Math.sin(i * 1.81), (i + 0.5) / 9, 0.44);
            this.forces[i] = clamp(
                0.84 * sample.pressure + 0.16 * (f.onset || 0) * (i % 2 ? 1 : -1),
                -1,
                1,
            );
        }
        this.states = this.structure.step(this.forces);
        this.hall.step(f, this.field, this.states);
        this.score += c.tempo / HZ;
        this.tick++;
        this.apply();
        return true;
    }
    run(ticks) {
        while (ticks-- > 0 && this.step()) {}
        return this;
    }
    plan() {
        return {
            format: 'cantus/1',
            demo: this.demo,
            initial: this.initial,
            ticks: this.tick,
            changes: this.changes,
            frames: this.frames,
        };
    }
    archive() {
        return {
            ...this.plan(),
            changes: this.changes.filter((a) => a.at <= this.tick),
            topology: this.hall.bays,
            events: this.hall.events,
            room: this.hall.room,
            structure: this.states,
        };
    }
    acousticRoom(listener) {
        const room = this.hall.room;
        const occluders = this.hall.obstacles.slice(0, 36).map(({ u, v, w, r }) => {
            const x = u * 24 - 12,
                z = -v * 48,
                radius = clamp(r * 24, 0.12, 1);
            return {
                minX: x - radius,
                maxX: x + radius,
                minZ: z - radius,
                maxZ: z + radius,
                minY: w > 0.4 ? w * 22 - radius : 0,
                maxY: w * 22 + radius,
            };
        });
        if (!listener) return { ...room, occluders };
        // Interpolate between the two nearest crowns, then blend to the lower
        // lateral vault past the line of supports. The global room remains audible.
        const index = clamp((-listener.z * 9) / 48 - 0.5, 0, 8),
            i = Math.floor(index);
        const bay = this.hall.bays[i],
            next = this.hall.bays[Math.min(8, i + 1)];
        const blend = (fn) => fn(bay) + (fn(next) - fn(bay)) * (index - i);
        const side = clamp((Math.abs(listener.x) - blend((b) => b.span) + 0.6) / 3);
        const local = blend(
            (b) =>
                4.5 + (b.height + VAULT_RISE[this.config.grammar] + 1.25 * b.voicing - 4.5) * b.growth,
        );
        const height = (room.height * 0.6 + local * 0.4) * (1 - 0.47 * side);
        return {
            ...room,
            occluders,
            height: Math.max(4, height),
            openness: clamp(room.openness - 0.08 * side),
            density: clamp(room.density + 0.12 * side),
        };
    }
}

// Receive only continuous controller values. No MIDI output or note synthesis.
export function controller(bytes) {
    if (
        bytes?.length !== 3 ||
        (bytes[0] & 240) !== 176 ||
        !Number.isInteger(bytes[2]) ||
        bytes[2] < 0 ||
        bytes[2] > 127
    )
        return null;
    const v = bytes[2] / 127;
    if (bytes[1] === 1) return { wet: v };
    if (bytes[1] === 11) return { growth: 0.3 + 1.7 * v };
    if (bytes[1] === 10) return { phase: Math.PI * 2 * v };
    if (bytes[1] === 74) return { damping: v };
    return null;
}

export function asOBJ(groups) {
    let offset = 1,
        count = 0;
    const parts = ['# Cantus Live | metres | Y up | architectural surface groups\n'];
    for (const key of ['stone', 'trim', 'glass', 'glow', 'dark']) {
        const v = groups[key];
        if (!v?.length) continue;
        if (v.length % 9 || v.length > 4500000 || !v.every(Number.isFinite))
            throw Error('Invalid surface geometry.');
        const lines = ['o ' + key];
        for (let j = 0; j < v.length; j += 3) lines.push('v ' + v[j] + ' ' + v[j + 1] + ' ' + v[j + 2]);
        for (let i = 0; i < v.length / 3; i += 3)
            lines.push('f ' + (offset + i) + ' ' + (offset + i + 1) + ' ' + (offset + i + 2));
        parts.push(lines.join('\n') + '\n');
        offset += v.length / 3;
        count += v.length / 9;
    }
    if (!count) throw Error('No architecture yet.');
    return parts;
}
