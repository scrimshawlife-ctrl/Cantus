// High-resolution musical analysis & hierarchical structure engine for Cantus.
// Works on both structured event streams (score/MusicXML/scanned/demonstrationForces)
// and raw PCM audio, preserving exact timing before any coarse aggregation.

import { analyzeSpiralArray } from './spiral-array.mjs';

export const ANALYSIS_SCHEMA = 'cantus-analysis-1';

const BAND_EDGES = Object.freeze([90, 180, 360, 720, 1440, 2880, 5760]);
const MIN_LOG_HZ = Math.log2(55); // A1
const MAX_LOG_HZ = Math.log2(2093.0045); // C7
const MAX_TRACE_ONSETS = 4000;
const MAX_ENVELOPE_FRAMES = 480;
const MAX_SIMILARITY_GROUPS = 64;

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const round = (x, d = 4) => {
    if (!Number.isFinite(x)) return 0;
    const f = 10 ** d;
    return Math.round(x * f) / f;
};
const hzToMidi = (hz) => (hz > 0 ? 69 + 12 * Math.log2(hz / 440) : 0);
const hzToRegister = (hz) =>
    hz > 0 ? clamp((Math.log2(hz) - MIN_LOG_HZ) / (MAX_LOG_HZ - MIN_LOG_HZ)) : 0;

function bandOf(hz) {
    let i = 0;
    while (i < BAND_EDGES.length && hz >= BAND_EDGES[i]) i++;
    return i;
}

function normalizeL2(vec) {
    let sum = 0;
    for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
    const norm = Math.sqrt(sum);
    if (norm <= 1e-12) return vec.map(() => 0);
    return vec.map((v) => v / norm);
}

function cosineSim(a, b) {
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
    }
    const denom = Math.sqrt(na * nb);
    return denom > 1e-12 ? clamp(dot / denom, 0, 1) : 0;
}

function median(values) {
    if (!values.length) return 0;
    const sorted = values.slice().sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function mean(values) {
    if (!values.length) return 0;
    let s = 0;
    for (let i = 0; i < values.length; i++) s += values[i];
    return s / values.length;
}

// Iterative radix-2 FFT (in-place).
function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        while (j & bit) {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if (i < j) {
            const tr = re[i];
            re[i] = re[j];
            re[j] = tr;
            const ti = im[i];
            im[i] = im[j];
            im[j] = ti;
        }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const half = len >> 1;
        const ang = (-2 * Math.PI) / len;
        const wCos = Math.cos(ang);
        const wSin = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
            let curR = 1;
            let curI = 0;
            for (let j = 0; j < half; j++) {
                const u = i + j;
                const v = u + half;
                const r = curR * re[v] - curI * im[v];
                const q = curR * im[v] + curI * re[v];
                re[v] = re[u] - r;
                im[v] = im[u] - q;
                re[u] += r;
                im[u] += q;
                const nextR = curR * wCos - curI * wSin;
                curI = curR * wSin + curI * wCos;
                curR = nextR;
            }
        }
    }
}

function hannWindow(size) {
    const w = new Float64Array(size);
    for (let i = 0; i < size; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
    return w;
}

function makeNeutralAnalysis(plateInfluence = 0.5) {
    const duration = 60;
    const envelope = Array.from({ length: 60 }, (_, i) => ({
        t: round(i + 0.5, 4),
        drive: 0.5,
        register: 0.5,
        sharpness: 0.5,
        silence: 0,
    }));
    const uniformChroma = Array(12).fill(round(1 / Math.sqrt(12), 4));
    const uniformBands = Array(8).fill(round(1 / Math.sqrt(8), 4));
    const groups = Array.from({ length: 12 }, (_, i) => ({
        index: i,
        start: round(i * 5, 4),
        end: round((i + 1) * 5, 4),
        duration: 5,
        drive: 0.5,
        driveRaw: 0.5,
        register: 0.5,
        registerSpread: 0,
        hzCentroid: 339.29,
        sharpness: 0.5,
        silenceRatio: 0,
        density: 0.5,
        onsetsPerSec: 0,
        accentOffset: 0.5,
        halfMatch: null,
        voiceSplit: 0,
        chroma: uniformChroma.slice(),
        bands: uniformBands.slice(),
        confidence: 0,
    }));
    const matrix = Array.from({ length: 12 }, () => Array(12).fill(1));
    return {
        schema: ANALYSIS_SCHEMA,
        source: {
            kind: 'Neutral',
            classification: 'neutral',
            duration,
            sampleRate: null,
            info: 'Neutral source-independent profile (sourceInfluence = 0).',
        },
        controls: {
            sourceInfluence: 0,
            plateInfluence: round(clamp(plateInfluence), 4),
        },
        trace: {
            resolutionMs: 1,
            onsets: [],
            envelopeStepSec: 1,
            envelope,
        },
        groups,
        sections: [
            {
                id: 'sec-1',
                label: 'Neutral',
                role: 'steady',
                start: 0,
                end: duration,
                duration,
                groupRange: [0, 11],
                drive: 0.5,
                register: 0.5,
                sharpness: 0.5,
                silenceRatio: 0,
                density: 0.5,
                accentOffset: 0.5,
                halfMatch: null,
                voiceSplit: 0,
                confidence: 0,
                locked: false,
                rejected: false,
                userModified: false,
                reason: 'Source influence is 0%; deterministic source-independent profile.',
            },
        ],
        similarity: {
            size: 12,
            matrix,
            novelty: Array(12).fill(0),
        },
        topology: {
            form: 'neutral',
            returnStrength: 0,
            contrastStrength: 0,
            confidence: 0,
            reason: 'Source influence is 0%; no musical form applied.',
        },
        cues: {
            recurrence: {
                detected: false,
                strength: 0,
                form: 'neutral',
                returnStrength: 0,
                confidence: 0,
                reason: 'Source influence is 0%.',
            },
            pairedMotifs: {
                detected: false,
                periodOnsets: 0,
                halfPeriod: 0,
                meanMatch: 0,
                matchedGroups: 0,
                totalGroups: 0,
                confidence: 0,
                reason: 'Source influence is 0%.',
            },
            recurrenceBreak: {
                detected: false,
                time: null,
                groupIndex: null,
                beforeMatch: 0,
                afterMatch: 0,
                confidence: 0,
                reason: 'Source influence is 0%.',
            },
            energyPeak: {
                detected: false,
                time: null,
                start: null,
                end: null,
                groupIndex: null,
                drive: 0.5,
                prominence: 0,
                confidence: 0,
                reason: 'Source influence is 0%.',
            },
            voiceSplit: {
                detected: false,
                start: null,
                end: null,
                strength: 0,
                confidence: 0,
                reason: 'Source influence is 0%.',
            },
            sustainedCoda: {
                detected: false,
                start: null,
                end: null,
                duration: 0,
                confidence: 0,
                reason: 'Source influence is 0%.',
            },
            silenceCuts: [],
        },
        userEdits: [],
    };
}

function makeSilentAnalysis(kind, duration, sampleRate, info, sourceInfluence, plateInfluence) {
    const dur = Math.max(0.1, Number.isFinite(duration) ? duration : 1);
    const step = round(Math.max(0.25, dur / Math.min(MAX_ENVELOPE_FRAMES, Math.max(12, Math.ceil(dur * 2)))), 4);
    const count = Math.min(MAX_ENVELOPE_FRAMES, Math.max(1, Math.round(dur / step)));
    const envelope = Array.from({ length: count }, (_, i) => ({
        t: round(Math.min(dur, (i + 0.5) * (dur / count)), 4),
        drive: 0,
        register: 0,
        sharpness: 0,
        silence: 1,
    }));
    const zeroChroma = Array(12).fill(0);
    const zeroBands = Array(8).fill(0);
    const groups = [
        {
            index: 0,
            start: 0,
            end: round(dur, 4),
            duration: round(dur, 4),
            drive: 0,
            driveRaw: 0,
            register: 0,
            registerSpread: 0,
            hzCentroid: 0,
            sharpness: 0,
            silenceRatio: 1,
            density: 0,
            onsetsPerSec: 0,
            accentOffset: 0.5,
            halfMatch: null,
            voiceSplit: 0,
            chroma: zeroChroma,
            bands: zeroBands,
            confidence: 1,
        },
    ];
    return {
        schema: ANALYSIS_SCHEMA,
        source: {
            kind,
            classification: 'silent',
            duration: round(dur, 4),
            sampleRate: sampleRate ?? null,
            info: info || 'No measurable acoustic or event energy.',
        },
        controls: {
            sourceInfluence: round(sourceInfluence, 4),
            plateInfluence: round(plateInfluence, 4),
        },
        trace: {
            resolutionMs: 1,
            onsets: [],
            envelopeStepSec: round(dur / count, 4),
            envelope,
        },
        groups,
        sections: [
            {
                id: 'sec-1',
                label: 'Silence',
                role: 'silence',
                start: 0,
                end: round(dur, 4),
                duration: round(dur, 4),
                groupRange: [0, 0],
                drive: 0,
                register: 0,
                sharpness: 0,
                silenceRatio: 1,
                density: 0,
                accentOffset: 0.5,
                halfMatch: null,
                voiceSplit: 0,
                confidence: 1,
                locked: false,
                rejected: false,
                userModified: false,
                reason: 'Silent input; no active sound detected across the full duration.',
            },
        ],
        similarity: {
            size: 1,
            matrix: [[1]],
            novelty: [0],
        },
        topology: {
            form: 'silent',
            returnStrength: 0,
            contrastStrength: 0,
            confidence: 1,
            reason: 'Input is silent.',
        },
        cues: {
            recurrence: {
                detected: false,
                strength: 0,
                form: 'silent',
                returnStrength: 0,
                confidence: 1,
                reason: 'Silent input.',
            },
            pairedMotifs: {
                detected: false,
                periodOnsets: 0,
                halfPeriod: 0,
                meanMatch: 0,
                matchedGroups: 0,
                totalGroups: 0,
                confidence: 1,
                reason: 'Silent input.',
            },
            recurrenceBreak: {
                detected: false,
                time: null,
                groupIndex: null,
                beforeMatch: 0,
                afterMatch: 0,
                confidence: 1,
                reason: 'Silent input.',
            },
            energyPeak: {
                detected: false,
                time: null,
                start: null,
                end: null,
                groupIndex: null,
                drive: 0,
                prominence: 0,
                confidence: 1,
                reason: 'Silent input.',
            },
            voiceSplit: {
                detected: false,
                start: null,
                end: null,
                strength: 0,
                confidence: 1,
                reason: 'Silent input.',
            },
            sustainedCoda: {
                detected: false,
                start: null,
                end: null,
                duration: 0,
                confidence: 1,
                reason: 'Silent input.',
            },
            silenceCuts: [{ start: 0, end: round(dur, 4), duration: round(dur, 4) }],
        },
        userEdits: [],
    };
}

// Inspired by Pitchclass2vec (arXiv:2303.15306v1). This offline encoding
// uses hand-built features. Each root has major and minor triad affinities.
// The weakest chord tone limits the fit so a bare fifth cannot imply a mode.
function chordProfile(chroma) {
    const pc = normalizeL2(chroma);
    const fits = [];
    for (let root = 0; root < 12; root++) {
        for (const third of [4, 3]) {
            const tones = [pc[root], pc[(root + third) % 12], pc[(root + 7) % 12]];
            const support = Math.min(1, 3 * Math.min(...tones));
            fits.push(support * (tones[0] + tones[1] + tones[2]) / Math.sqrt(3));
        }
    }
    const best = Math.max(...fits);
    const index = fits.indexOf(best);
    const rival = Math.max(...fits.filter((_, i) => i !== index));
    return {
        vector: normalizeL2([...pc, ...fits]),
        root: best >= 0.8 && best - rival > 0.08 ? Math.floor(index / 2) : null,
        major: index % 2 === 0,
        fit: best,
    };
}

// Compare local contexts at each potential cut. Require complete windows
// without rests, and discount isolated excursions by pooling adjacent groups.
export function harmonicBoundaries(groups) {
    const profiles = groups.map(g => chordProfile(g.chroma));
    const context = (slice) => {
        if (slice.some(p => !p.vector.some(Boolean))) return null;
        return slice[0].vector.map((_, k) => mean(slice.map(p => p.vector[k])));
    };
    return profiles.map((right, i) => {
        const left = profiles[i - 1];
        const width = Math.min(3, i, profiles.length - i);
        if (!width) return { novelty: 0, cadence: 0 };
        const before = context(profiles.slice(i - width, i));
        const after = context(profiles.slice(i, i + width));
        const novelty = before && after ? 1 - cosineSim(before, after) : 0;
        // A descending fifth from a major chord suggests a local resolution.
        // This is evidence for a boundary, never a claim about the global key.
        const resolves = left.major && right.root !== null && left.root === (right.root + 7) % 12;
        return { novelty: round(novelty), cadence: resolves ? round(Math.min(left.fit, right.fit)) : 0 };
    });
}

// Sorted note events only. Retain the part identity through voice crossings.
// Require actual overlap between labelled voices before changing geometry.
function voiceStrata(events) {
    const parts = new Map();
    let latest = null;
    let overlap = false;
    let allEnergy = 0;
    for (const e of events) {
        if (e.end <= e.start) continue;
        const w = e.power * (e.end - e.start);
        allEnergy += w;
        if (!e.voice || w <= 0) continue;
        if (latest && latest.end > e.start && latest.voice !== e.voice) overlap = true;
        if (!latest || latest.end < e.end) latest = e;
        const part = parts.get(e.voice) ?? { energy: 0, moment: 0 };
        part.energy += w;
        part.moment += w * hzToMidi(e.hz);
        parts.set(e.voice, part);
    }
    if (!overlap) return null;
    const total = [...parts.values()].reduce((s, p) => s + p.energy, 0);
    if (!Number.isFinite(total) || total <= 0) return null;
    const totals = { plinth: 0, arcade: 0, lantern: 0 };
    const voices = Array.from(parts, ([voice, part]) => {
        const midi = round(part.moment / part.energy, 2);
        const stratum = midi < 52 ? 'plinth' : midi < 72 ? 'arcade' : 'lantern';
        const share = part.energy / total;
        totals[stratum] += share;
        return { voice, midi, stratum, share: round(share, 6) };
    });
    voices.sort((a, b) => a.midi - b.midi || (a.voice < b.voice ? -1 : a.voice > b.voice ? 1 : 0));
    return { ...totals, voices, coverage: round(total / allEnergy) };
}

// Compute self-similarity matrix and checkerboard novelty curve from groups.
function buildSimilarity(groups, isPitched) {
    const n = groups.length;
    if (n === 0) return { size: 0, matrix: [], novelty: [] };
    const feats = groups.map((g) => {
        const wC = isPitched ? 0.62 : 0.08;
        const wB = isPitched ? 0.22 : 0.62;
        const wS = isPitched ? 0.16 : 0.3;
        const chroma = (g.chroma || Array(12).fill(0)).map((v) => v * wC);
        const bands = (g.bands || Array(8).fill(0)).map((v) => v * wB);
        const scalar = [g.drive, g.register, g.sharpness, g.density].map((v) => v * wS);
        return [...chroma, ...bands, ...scalar];
    });
    const matrix = Array.from({ length: n }, () => Array(n).fill(0));
    for (let i = 0; i < n; i++) {
        matrix[i][i] = 1;
        for (let j = i + 1; j < n; j++) {
            const s = round(cosineSim(feats[i], feats[j]), 4);
            matrix[i][j] = s;
            matrix[j][i] = s;
        }
    }
    const L = clamp(Math.floor(n / 8), 1, 4);
    const novelty = Array(n).fill(0);
    for (let i = L; i < n - L; i++) {
        let same = 0;
        let diff = 0;
        let count = 0;
        for (let a = -L; a < 0; a++) {
            for (let b = -L; b < 0; b++) {
                same += matrix[i + a][i + b] + matrix[i + a + L][i + b + L];
                diff += 2 * matrix[i + a][i + b + L];
                count += 2;
            }
        }
        novelty[i] = round(clamp((same - diff) / Math.max(1, count)), 4);
    }
    return { size: n, matrix, novelty, ...(isPitched && { harmony: harmonicBoundaries(groups) }) };
}

function meanSubmatrix(matrix, r0, r1, c0, c1) {
    let sum = 0;
    let count = 0;
    for (let i = r0; i < r1; i++) {
        for (let j = c0; j < c1; j++) {
            if (i === j) continue;
            sum += matrix[i][j];
            count++;
        }
    }
    return count > 0 ? sum / count : 0;
}

function classifyTopology(groups, similarity, classification) {
    const n = groups.length;
    if (classification === 'silent') {
        return {
            form: 'silent',
            returnStrength: 0,
            contrastStrength: 0,
            confidence: 1,
            reason: 'Silent input.',
        };
    }
    if (classification === 'single-event') {
        return {
            form: 'single-event',
            returnStrength: 0,
            contrastStrength: 0,
            confidence: 0.95,
            reason: 'Single isolated acoustic or score event.',
        };
    }
    if (classification === 'steady') {
        return {
            form: 'steady',
            returnStrength: 0,
            contrastStrength: 0,
            confidence: 0.9,
            reason: 'Stationary texture with minimal structural contrast across time.',
        };
    }
    if (n < 3) {
        const s = n === 2 ? similarity.matrix[0][1] : 1;
        return {
            form: s > 0.78 ? 'strophic' : 'binary',
            returnStrength: round(s, 4),
            contrastStrength: round(1 - s, 4),
            confidence: 0.55,
            reason:
                s > 0.78
                    ? 'Short piece with closely related halves.'
                    : 'Short two-part contrast.',
        };
    }
    const { matrix } = similarity;
    // Exclude a pure terminal coda group (single sustained chord) when comparing form thirds
    const lastIsCoda =
        n >= 4 &&
        groups[n - 1].onsetsPerSec < 0.4 * Math.max(0.5, median(groups.slice(0, -1).map((g) => g.onsetsPerSec))) &&
        groups[n - 1].halfMatch === null;
    const m = lastIsCoda ? n - 1 : n;
    const t1 = Math.max(1, Math.round(m / 3));
    const t2 = Math.max(t1 + 1, Math.round((2 * m) / 3));

    const simEE = meanSubmatrix(matrix, 0, t1, 0, t1);
    const simMM = meanSubmatrix(matrix, t1, t2, t1, t2);
    const simLL = meanSubmatrix(matrix, t2, m, t2, m);
    const simEL = meanSubmatrix(matrix, 0, t1, t2, m);
    const simEM = meanSubmatrix(matrix, 0, t1, t1, t2);
    const simML = meanSubmatrix(matrix, t1, t2, t2, m);

    const avgAll = (simEL + simEM + simML) / 3;
    const avgMidContrast = 0.5 * (simEM + simML);
    const returnMargin = simEL - avgMidContrast;
    const aabMargin = simEM - simEL;
    const baaMargin = simML - simEL;
    const contrastStrength = round(clamp(1 - Math.min(simEM, simML, simEL)), 4);

    if (avgAll > 0.88 && contrastStrength < 0.14) {
        return {
            form: 'strophic',
            returnStrength: round(simEL, 4),
            contrastStrength,
            confidence: round(clamp(avgAll), 4),
            reason: `High uniform self-similarity across all thirds (${round(avgAll, 2)}).`,
        };
    }
    if (returnMargin > 0.06 && simEL >= 0.55) {
        return {
            form: 'A-B-A',
            returnStrength: round(clamp(simEL), 4),
            contrastStrength,
            confidence: round(clamp(0.5 + 2.2 * returnMargin), 4),
            reason: `Opening and closing thirds recur strongly (${round(simEL, 2)}) across a contrasting middle (${round(avgMidContrast, 2)}).`,
        };
    }
    if (aabMargin > 0.06 && simEM >= 0.55 && simEM > simML + 0.03) {
        return {
            form: 'A-A-B',
            returnStrength: round(clamp(simEL), 4),
            contrastStrength,
            confidence: round(clamp(0.5 + 2.2 * aabMargin), 4),
            reason: `Opening material repeats into the middle (${round(simEM, 2)}) before departing in the final third (${round(simEL, 2)}).`,
        };
    }
    if (baaMargin > 0.06 && simML >= 0.55 && simML > simEM + 0.03) {
        return {
            form: 'A-B-B',
            returnStrength: round(clamp(simEL), 4),
            contrastStrength,
            confidence: round(clamp(0.5 + 2.2 * baaMargin), 4),
            reason: `Opening departs into a repeated closing section (middle-to-late similarity ${round(simML, 2)} vs early-to-late ${round(simEL, 2)}).`,
        };
    }
    const half = Math.floor(m / 2);
    const simH1 = meanSubmatrix(matrix, 0, half, 0, half);
    const simH2 = meanSubmatrix(matrix, half, m, half, m);
    const simH12 = meanSubmatrix(matrix, 0, half, half, m);
    if (Math.min(simH1, simH2) - simH12 > 0.12) {
        return {
            form: 'binary',
            returnStrength: round(clamp(simEL), 4),
            contrastStrength,
            confidence: round(clamp(0.5 + (Math.min(simH1, simH2) - simH12)), 4),
            reason: `Two internally cohesive halves (${round(simH1, 2)}, ${round(simH2, 2)}) separated by a clear shift (${round(simH12, 2)}).`,
        };
    }
    return {
        form: 'through-composed',
        returnStrength: round(clamp(simEL), 4),
        contrastStrength,
        confidence: round(clamp(0.55 + 0.45 * (1 - avgAll)), 4),
        reason: `Continuous development without strong return (early-to-late similarity ${round(simEL, 2)}).`,
    };
}

function summarizeGroupRange(groups, startIdx, endIdx) {
    const slice = groups.slice(startIdx, endIdx + 1);
    const start = slice[0].start;
    const end = slice.at(-1).end;
    const duration = Math.max(0.001, end - start);
    const validMatch = slice.filter((g) => g.halfMatch !== null).map((g) => g.halfMatch);
    return {
        start: round(start, 4),
        end: round(end, 4),
        duration: round(duration, 4),
        groupRange: [startIdx, endIdx],
        drive: round(mean(slice.map((g) => g.drive)), 4),
        register: round(mean(slice.map((g) => g.register)), 4),
        sharpness: round(mean(slice.map((g) => g.sharpness)), 4),
        silenceRatio: round(mean(slice.map((g) => g.silenceRatio)), 4),
        density: round(mean(slice.map((g) => g.density)), 4),
        accentOffset: round(mean(slice.map((g) => g.accentOffset)), 4),
        halfMatch: validMatch.length ? round(mean(validMatch), 4) : null,
        voiceSplit: round(mean(slice.map((g) => g.voiceSplit)), 4),
        confidence: round(mean(slice.map((g) => g.confidence)), 4),
    };
}

function buildSections(groups, similarity, cues, topology, classification) {
    const n = groups.length;
    if (n === 0) return [];
    if (classification === 'silent' || classification === 'single-event' || classification === 'steady' || n <= 2) {
        const stats = summarizeGroupRange(groups, 0, n - 1);
        const role =
            classification === 'silent'
                ? 'silence'
                : classification === 'single-event'
                  ? 'opening'
                  : 'steady';
        return [
            {
                id: 'sec-1',
                label: classification === 'single-event' ? 'Event' : 'A',
                role,
                ...stats,
                locked: false,
                rejected: false,
                userModified: false,
                reason:
                    classification === 'single-event'
                        ? `Single isolated event at ${stats.start}s.`
                        : `Uniform ${classification} passage across ${stats.duration}s.`,
            },
        ];
    }

    // Collect structurally significant boundaries (group indices where a new section starts).
    const cuts = new Set([0, n]);
    if (cues.recurrenceBreak.detected && cues.recurrenceBreak.groupIndex > 0) {
        cuts.add(cues.recurrenceBreak.groupIndex);
    }
    if (cues.sustainedCoda.detected) {
        const codaIdx = groups.findIndex((g) => Math.abs(g.start - cues.sustainedCoda.start) < 0.05);
        if (codaIdx > 0) cuts.add(codaIdx);
    }
    if (cues.energyPeak.detected && cues.energyPeak.groupIndex != null) {
        const pk = cues.energyPeak.groupIndex;
        if (pk > 2) cuts.add(Math.max(1, pk - 1));
        if (pk + 2 < n) cuts.add(Math.min(n - 1, pk + 2));
    }

    // Add strongest novelty peaks spaced at least minSpan groups apart.
    const minSpan = Math.max(2, Math.floor(n / 8));
    const nov = similarity.novelty;
    const novThreshold = Math.max(0.08, median(nov.filter((v) => v > 0)) * 1.45);
    const ranked = [];
    const harmony = similarity.harmony;
    for (let i = 2; i < n - 1; i++) {
        const h = harmony?.[i];
        const peak = h && h.novelty >= 0.38 &&
            h.novelty >= harmony[i - 1].novelty && h.novelty >= harmony[i + 1].novelty;
        const resolution = h && h.cadence > 0 && h.novelty >= 0.12;
        if (peak || resolution || (nov[i] >= novThreshold && nov[i] >= nov[i - 1] && nov[i] >= nov[i + 1])) {
            ranked.push({ i, v: Math.max(nov[i], h?.novelty ?? 0) + 0.35 * (h?.cadence ?? 0) });
        }
    }
    ranked.sort((a, b) => b.v - a.v);
    for (const { i } of ranked) {
        if (cuts.size >= 8) break;
        const tooClose = [...cuts].some((c) => Math.abs(c - i) < minSpan);
        if (!tooClose) cuts.add(i);
    }

    // Ensure at least 3 sections for non-trivial pieces when topology has contrast.
    if (cuts.size < 4 && n >= 6 && topology.contrastStrength > 0.12 &&
        ![...cuts].some(i => harmony?.[i]?.novelty >= 0.38 || harmony?.[i]?.cadence)) {
        cuts.add(Math.round(n / 3));
        cuts.add(Math.round((2 * n) / 3));
    }

    const sortedCuts = [...cuts].sort((a, b) => a - b);
    const rawSections = [];
    for (let k = 0; k < sortedCuts.length - 1; k++) {
        const g0 = sortedCuts[k];
        const g1 = sortedCuts[k + 1] - 1;
        if (g1 < g0) continue;
        rawSections.push({ g0, g1, stats: summarizeGroupRange(groups, g0, g1) });
    }

    // Label sections by cross-section similarity (A, B, A', C, Coda).
    const prototypes = [];
    const letters = 'ABCDEFGH';
    return rawSections.map((sec, idx) => {
        const { g0, g1, stats } = sec;
        let role = idx === 0 ? 'opening' : 'paired-sequence';
        let label = '';
        let reason = '';

        if (cues.sustainedCoda.detected && Math.abs(stats.start - cues.sustainedCoda.start) < 0.05) {
            role = 'coda';
            label = 'Coda';
            reason = `Sustained closing cadence (${stats.duration}s).`;
        } else if (
            cues.recurrenceBreak.detected &&
            g0 <= cues.recurrenceBreak.groupIndex &&
            g1 >= cues.recurrenceBreak.groupIndex
        ) {
            role = 'break';
            label = 'Break';
            reason = `Recurrence pattern breaks (half-match drops from ${cues.recurrenceBreak.beforeMatch} to ${cues.recurrenceBreak.afterMatch}).`;
        } else if (
            cues.energyPeak.detected &&
            g0 <= cues.energyPeak.groupIndex &&
            g1 >= cues.energyPeak.groupIndex
        ) {
            role = 'climax';
            label = 'Peak';
            reason = `Peak energy/drive interval (${stats.start}s–${stats.end}s, drive ${round(cues.energyPeak.drive, 2)}).`;
        } else {
            // Match against earlier prototype sections using similarity matrix.
            let bestProto = -1;
            let bestSim = 0;
            for (let p = 0; p < prototypes.length; p++) {
                const s = meanSubmatrix(
                    similarity.matrix,
                    g0,
                    g1 + 1,
                    prototypes[p].g0,
                    prototypes[p].g1 + 1,
                );
                if (s > bestSim) {
                    bestSim = s;
                    bestProto = p;
                }
            }
            if (bestProto >= 0 && bestSim >= 0.72) {
                label = bestSim >= 0.9 ? prototypes[bestProto].letter : `${prototypes[bestProto].letter}'`;
                role = idx === rawSections.length - 1 ? 'return' : 'paired-sequence';
                reason = `Returns to section ${prototypes[bestProto].letter} (similarity ${round(bestSim, 2)}).`;
            } else {
                const letter = letters[prototypes.length % letters.length];
                prototypes.push({ letter, g0, g1 });
                label = letter;
                role = idx === 0 ? 'opening' : 'contrast';
                reason =
                    idx === 0
                        ? `Opening material (${stats.duration}s, register ${round(stats.register, 2)}).`
                        : `Contrasting passage (register ${round(stats.register, 2)}, drive ${round(stats.drive, 2)}).`;
            }
        }
        if (harmony?.[g0]?.cadence) reason += ' Possible dominant resolution.';
        else if (harmony?.[g0]?.novelty >= 0.38) reason += ' Distinct harmonic shift.';
        return {
            id: `sec-${idx + 1}`,
            label,
            role,
            ...stats,
            locked: false,
            rejected: false,
            userModified: false,
            reason,
        };
    });
}

function buildCues(groups, topology, pairedInfo, silenceCuts) {
    const n = groups.length;
    // 1. Recurrence cue
    const recurrence = {
        detected:
            topology.form === 'A-B-A' ||
            topology.form === 'strophic' ||
            (pairedInfo.detected && pairedInfo.meanMatch >= 0.65),
        strength: round(
            Math.max(topology.returnStrength, pairedInfo.detected ? pairedInfo.meanMatch : 0),
            4,
        ),
        form: topology.form,
        returnStrength: topology.returnStrength,
        confidence: topology.confidence,
        reason: topology.reason,
    };

    // 2. Paired motifs cue
    const pairedMotifs = {
        detected: pairedInfo.detected,
        periodOnsets: pairedInfo.periodOnsets,
        halfPeriod: pairedInfo.halfPeriod,
        meanMatch: round(pairedInfo.meanMatch, 4),
        matchedGroups: pairedInfo.matchedGroups,
        totalGroups: pairedInfo.totalGroups,
        confidence: round(pairedInfo.confidence, 4),
        reason: pairedInfo.reason,
    };

    // 3. Recurrence break cue: sustained high halfMatch followed by sharp drop.
    let breakIdx = null;
    let beforeMatch = 0;
    let afterMatch = 0;
    if (n >= 5) {
        let highRun = 0;
        let runSum = 0;
        for (let i = 0; i < n; i++) {
            const hm = groups[i].halfMatch;
            if (hm === null) continue;
            if (highRun >= 4 && hm <= 0.45 && runSum / highRun - hm >= 0.4) {
                breakIdx = i;
                beforeMatch = runSum / highRun;
                afterMatch = hm;
                break;
            }
            if (hm >= 0.7) {
                highRun++;
                runSum += hm;
            } else {
                highRun = 0;
                runSum = 0;
            }
        }
    }
    const recurrenceBreak =
        breakIdx !== null
            ? {
                  detected: true,
                  time: round(groups[breakIdx].start, 4),
                  groupIndex: breakIdx,
                  beforeMatch: round(beforeMatch, 4),
                  afterMatch: round(afterMatch, 4),
                  confidence: round(clamp((beforeMatch - afterMatch) * 1.15), 4),
                  reason: `Paired-figure match drops from ${round(beforeMatch, 2)} to ${round(afterMatch, 2)} at ${round(groups[breakIdx].start, 2)}s (group ${breakIdx + 1}).`,
              }
            : {
                  detected: false,
                  time: null,
                  groupIndex: null,
                  beforeMatch: 0,
                  afterMatch: 0,
                  confidence: 0,
                  reason: 'No sustained paired-pattern break detected.',
              };

    // 4. Energy peak cue
    let peakIdx = -1;
    let peakDrive = 0;
    for (let i = 0; i < n; i++) {
        if (groups[i].driveRaw > peakDrive) {
            peakDrive = groups[i].driveRaw;
            peakIdx = i;
        }
    }
    const medDrive = median(groups.map((g) => g.driveRaw));
    const prominence = peakDrive > 1e-9 ? clamp((peakDrive - medDrive) / peakDrive) : 0;
    const energyPeak =
        peakIdx >= 0 && prominence >= 0.08
            ? {
                  detected: true,
                  time: round(0.5 * (groups[peakIdx].start + groups[peakIdx].end), 4),
                  start: round(groups[peakIdx].start, 4),
                  end: round(groups[peakIdx].end, 4),
                  groupIndex: peakIdx,
                  drive: round(groups[peakIdx].drive, 4),
                  prominence: round(prominence, 4),
                  confidence: round(clamp(0.45 + prominence * 1.5), 4),
                  reason: `Peak drive in group ${peakIdx + 1} (${round(groups[peakIdx].start, 2)}–${round(groups[peakIdx].end, 2)}s, prominence ${round(prominence, 2)}).`,
              }
            : {
                  detected: false,
                  time: peakIdx >= 0 ? round(0.5 * (groups[peakIdx].start + groups[peakIdx].end), 4) : null,
                  start: peakIdx >= 0 ? round(groups[peakIdx].start, 4) : null,
                  end: peakIdx >= 0 ? round(groups[peakIdx].end, 4) : null,
                  groupIndex: peakIdx >= 0 ? peakIdx : null,
                  drive: peakIdx >= 0 ? round(groups[peakIdx].drive, 4) : 0,
                  prominence: round(prominence, 4),
                  confidence: round(prominence, 4),
                  reason: 'Energy profile is relatively flat with no isolated climax.',
              };

    // 5. Voice/register split cue
    let bestSplitStart = null;
    let bestSplitEnd = null;
    let bestSplitStrength = 0;
    if (n >= 3) {
        const win = Math.max(2, Math.floor(n / 5));
        for (let i = 0; i <= n - win; i++) {
            const avg = mean(groups.slice(i, i + win).map((g) => g.voiceSplit));
            if (avg > bestSplitStrength) {
                bestSplitStrength = avg;
                bestSplitStart = groups[i].start;
                bestSplitEnd = groups[i + win - 1].end;
            }
        }
    } else if (n > 0) {
        bestSplitStrength = mean(groups.map((g) => g.voiceSplit));
        bestSplitStart = groups[0].start;
        bestSplitEnd = groups.at(-1).end;
    }
    const voiceSplit = {
        detected: bestSplitStrength >= 0.35,
        start: bestSplitStrength >= 0.35 ? round(bestSplitStart, 4) : null,
        end: bestSplitStrength >= 0.35 ? round(bestSplitEnd, 4) : null,
        strength: round(bestSplitStrength, 4),
        confidence: round(clamp(bestSplitStrength * 1.1), 4),
        reason:
            bestSplitStrength >= 0.35
                ? `Register/voice divergence (${round(bestSplitStrength, 2)}) between ${round(bestSplitStart, 2)}s and ${round(bestSplitEnd, 2)}s.`
                : 'Voices remain closely coupled in register.',
    };

    // 6. Sustained coda cue
    let codaDetected = false;
    let codaStart = null;
    let codaEnd = null;
    let codaDur = 0;
    if (n >= 2) {
        const last = groups[n - 1];
        const prevDur = median(groups.slice(0, -1).map((g) => g.duration));
        const prevDensity = median(groups.slice(0, -1).map((g) => g.onsetsPerSec));
        const lowActivity =
            last.onsetsPerSec <= Math.max(0.5, 0.35 * prevDensity) &&
            last.silenceRatio < 0.5 &&
            last.drive > 0.15;
        if (lowActivity && last.duration >= Math.max(1.8, prevDur * 1.05)) {
            codaDetected = true;
            codaStart = last.start;
            codaEnd = last.end;
            codaDur = last.duration;
        }
    }
    const sustainedCoda = {
        detected: codaDetected,
        start: codaDetected ? round(codaStart, 4) : null,
        end: codaDetected ? round(codaEnd, 4) : null,
        duration: round(codaDur, 4),
        confidence: codaDetected ? 0.94 : 0,
        reason: codaDetected
            ? `Terminal sustained arrival from ${round(codaStart, 2)}s to ${round(codaEnd, 2)}s (${round(codaDur, 2)}s).`
            : 'No isolated sustained coda detected.',
    };

    return {
        recurrence,
        pairedMotifs,
        recurrenceBreak,
        energyPeak,
        voiceSplit,
        sustainedCoda,
        silenceCuts,
    };
}

function insertionMedian(buf, len) {
    for (let i = 1; i < len; i++) {
        const key = buf[i];
        let j = i - 1;
        while (j >= 0 && buf[j] > key) {
            buf[j + 1] = buf[j];
            j--;
        }
        buf[j + 1] = key;
    }
    const mid = len >> 1;
    return len & 1 ? buf[mid] : 0.5 * (buf[mid - 1] + buf[mid]);
}

/**
 * Deterministic STFT median-filter Harmonic-Percussive Source Separation (HPSS)
 * with Wiener soft-mask split, 3-band harmonic multi-F0 salience strata, and
 * percussive onset lattice extraction.
 * Strictly gain-invariant, channel-inversion-invariant, and out-of-phase-stereo-safe.
 */
export function separateHarmonicPercussive(channels, sampleRate, options = {}) {
    const chList = Array.isArray(channels) ? channels : [channels];
    const numCh = chList.length;
    const len = chList[0]?.length ?? 0;
    const duration = len / sampleRate;
    const groupCount = Math.max(1, Math.min(64, Math.round(options.groupCount ?? 12)));

    if (!numCh || !len || !Number.isFinite(sampleRate) || sampleRate <= 0) {
        return {
            plinth: 0,
            arcade: 0,
            lantern: 0,
            bass: 0,
            mid: 0,
            treble: 0,
            harmonicRatio: 0,
            percussiveRatio: 0,
            percussiveOnsets: [],
            cadence: Array(groupCount).fill(0),
            coverage: 0,
            voices: [],
        };
    }

    // Measure peak magnitude for strict gain invariance.
    const nFFT = 2 ** clamp(Math.round(Math.log2(sampleRate * 0.085)), 10, 12);
    const halfN = nFFT >> 1;
    const hzPerBin = sampleRate / nFFT;
    const minBin = Math.max(1, Math.ceil(35 / hzPerBin));
    const maxBin = Math.min(halfN - 1, Math.floor(Math.min(4400, sampleRate * 0.48) / hzPerBin));
    const numBins = Math.max(1, maxBin - minBin + 1);

    const baseHop = Math.max(256, nFFT >> 2);
    const rawFrames = Math.max(1, Math.ceil(len / baseHop));
    const maxFrames = clamp(Math.round(options.maxFrames ?? 200), 16, 320);
    const hop = rawFrames > maxFrames ? Math.ceil(len / maxFrames) : baseHop;
    const numFrames = Math.max(1, Math.ceil(len / hop));

    const win = hannWindow(nFFT);
    const re = new Float64Array(nFFT);
    const im = new Float64Array(nFFT);

    // Build magnitude spectrogram M[t * numBins + b]
    const mag = new Float64Array(numFrames * numBins);
    let peakMag = 0;

    for (let t = 0; t < numFrames; t++) {
        const start = t * hop - (nFFT >> 1);
        const rowOff = t * numBins;
        for (let c = 0; c < numCh; c++) {
            const ch = chList[c];
            im.fill(0);
            for (let i = 0; i < nFFT; i++) {
                const idx = start + i;
                re[i] = (idx >= 0 && idx < len ? ch[idx] : 0) * win[i];
            }
            fft(re, im);
            for (let b = 0; b < numBins; b++) {
                const k = minBin + b;
                mag[rowOff + b] += re[k] * re[k] + im[k] * im[k];
            }
        }
        for (let b = 0; b < numBins; b++) {
            const m = Math.sqrt(mag[rowOff + b] / numCh);
            mag[rowOff + b] = m;
            if (m > peakMag) peakMag = m;
        }
    }

    if (peakMag <= 1e-12) {
        return {
            plinth: 0,
            arcade: 0,
            lantern: 0,
            bass: 0,
            mid: 0,
            treble: 0,
            harmonicRatio: 0,
            percussiveRatio: 0,
            percussiveOnsets: [],
            cadence: Array(groupCount).fill(0),
            coverage: 0,
            voices: [],
        };
    }

    // Normalize magnitude spectrogram by peak magnitude (gain-invariant).
    const invPeak = 1 / peakMag;
    for (let i = 0; i < mag.length; i++) mag[i] *= invPeak;

    // Horizontal (time) median radius for harmonic spectrogram, vertical (freq) radius for percussive.
    const rh = Math.max(1, Math.min(4, (numFrames - 1) >> 1));
    const rv = Math.max(1, Math.min(4, (numBins - 1) >> 1));
    const scratchH = new Float64Array(rh * 2 + 1);
    const scratchV = new Float64Array(rv * 2 + 1);
    const percPowerFrame = new Float64Array(numFrames);
    const harmPowerBin = new Float64Array(numBins);
    const prevPercLog = new Float64Array(numBins);
    const percFlux = new Float64Array(numFrames);
    let totalHarm = 0;
    let totalPerc = 0;

    // Row-by-row Wiener soft-mask HPSS
    for (let t = 0; t < numFrames; t++) {
        const rowOff = t * numBins;
        let pFrameEnergy = 0;
        let pFluxSum = 0;

        for (let b = 0; b < numBins; b++) {
            const m = mag[rowOff + b];
            // Horizontal median (clamped edges prevent fake clicks on steady tones).
            let hLen = 0;
            for (let dt = -rh; dt <= rh; dt++) {
                const tt = t + dt < 0 ? 0 : t + dt >= numFrames ? numFrames - 1 : t + dt;
                scratchH[hLen++] = mag[tt * numBins + b];
            }
            const hMed = insertionMedian(scratchH, hLen);

            // Vertical median (zero-padded outside frequency bounds).
            let vLen = 0;
            for (let db = -rv; db <= rv; db++) {
                const bb = b + db;
                scratchV[vLen++] = bb >= 0 && bb < numBins ? mag[rowOff + bb] : 0;
            }
            const vMed = insertionMedian(scratchV, vLen);

            // Wiener soft-mask split (exponent p = 2)
            const h2 = hMed * hMed;
            const p2 = vMed * vMed;
            const denom = h2 + p2 + 1e-18;
            const mH = (h2 / denom) * m;
            const mP = (p2 / denom) * m;

            const hPow = mH * mH;
            const pPow = mP * mP;
            harmPowerBin[b] += hPow;
            pFrameEnergy += pPow;
            totalHarm += hPow;
            totalPerc += pPow;

            const pLog = Math.log1p(12 * mP);
            if (t > 0 && pLog > prevPercLog[b]) {
                pFluxSum += pLog - prevPercLog[b];
            }
            prevPercLog[b] = pLog;
        }
        percPowerFrame[t] = Math.sqrt(pFrameEnergy / numBins);
        percFlux[t] = pFluxSum / numBins;
    }

    // 3-band harmonic multi-F0 salience (overtone-reinforced without downward leakage).
    // Bass < 220 Hz -> plinth, Mid 220-880 Hz -> arcade, Treble > 880 Hz -> lantern.
    let bassE = 0;
    let midE = 0;
    let trebleE = 0;
    for (let b = 0; b < numBins; b++) {
        const k = minBin + b;
        const hz = k * hzPerBin;
        const h0 = harmPowerBin[b];
        if (h0 <= 1e-14) continue;
        // Mild harmonic comb reinforcement when both fundamental and 2nd harmonic are present.
        const b2 = 2 * k - minBin;
        const h2 = b2 >= 0 && b2 < numBins ? harmPowerBin[b2] : 0;
        const salience = h0 + (h2 > 0 ? 0.35 * Math.sqrt(h0 * h2) : 0);
        if (hz < 220) bassE += salience;
        else if (hz <= 880) midE += salience;
        else trebleE += salience;
    }
    const bandTotal = bassE + midE + trebleE;
    const bass = bandTotal > 1e-12 ? bassE / bandTotal : 0;
    const mid = bandTotal > 1e-12 ? midE / bandTotal : 0;
    const treble = bandTotal > 1e-12 ? trebleE / bandTotal : 0;

    const hpTotal = totalHarm + totalPerc;
    const harmonicRatio = hpTotal > 1e-12 ? clamp(totalHarm / hpTotal) : 0;
    const percussiveRatio = hpTotal > 1e-12 ? clamp(totalPerc / hpTotal) : 0;

    // Extract percussive onset lattice from Wiener-masked percussive spectral flux + energy jump.
    const pOdf = new Float64Array(numFrames);
    let maxPRms = 1e-12;
    for (let t = 0; t < numFrames; t++) {
        if (percPowerFrame[t] > maxPRms) maxPRms = percPowerFrame[t];
    }
    let maxPOdf = 0;
    for (let t = 0; t < numFrames; t++) {
        const pNorm = percPowerFrame[t] / maxPRms;
        const pPrev = t > 0 ? percPowerFrame[t - 1] / maxPRms : 0;
        const dP = Math.max(0, pNorm - pPrev);
        const v = percFlux[t] * 4.0 + dP * 0.65;
        pOdf[t] = v;
        if (v > maxPOdf) maxPOdf = v;
    }

    const percussiveOnsets = [];
    const percStrengths = [];
    if (percussiveRatio >= 0.004 && maxPOdf > 0.03) {
        const medRad = 6;
        const odfScratch = [];
        let lastT = -1;
        const minGapSec = Math.max(0.055, (hop / sampleRate) * 1.1);
        for (let t = 0; t < numFrames; t++) {
            const cur = pOdf[t];
            const prev = t > 0 ? pOdf[t - 1] : 0;
            const next = t + 1 < numFrames ? pOdf[t + 1] : 0;
            if (cur < prev || cur < next) continue;
            odfScratch.length = 0;
            const lo = Math.max(0, t - medRad);
            const hi = Math.min(numFrames - 1, t + medRad);
            for (let j = lo; j <= hi; j++) odfScratch.push(pOdf[j]);
            const locMed = median(odfScratch);
            const thresh = Math.max(0.04, locMed * 2.1 + 0.03, maxPOdf * 0.25);
            if (cur <= thresh) continue;
            const timeSec = clamp((t * hop) / sampleRate, 0, duration);
            if (lastT >= 0 && timeSec - lastT < minGapSec) continue;
            lastT = timeSec;
            percussiveOnsets.push(round(timeSec, 4));
            percStrengths.push(cur / maxPOdf);
            if (percussiveOnsets.length >= 512) break;
        }
    }

    // Build normalized rhythm/bay-cadence vector across groupCount slots.
    const cadenceRaw = new Float64Array(groupCount);
    let maxCad = 0;
    for (let i = 0; i < percussiveOnsets.length; i++) {
        const bin = Math.min(groupCount - 1, Math.floor((percussiveOnsets[i] / Math.max(1e-6, duration)) * groupCount));
        cadenceRaw[bin] += percStrengths[i];
        if (cadenceRaw[bin] > maxCad) maxCad = cadenceRaw[bin];
    }
    const cadence = Array.from(cadenceRaw, (v) => (maxCad > 1e-12 ? round(v / maxCad, 4) : 0));

    return {
        plinth: round(bass, 4),
        arcade: round(mid, 4),
        lantern: round(treble, 4),
        bass: round(bass, 4),
        mid: round(mid, 4),
        treble: round(treble, 4),
        harmonicRatio: round(harmonicRatio, 4),
        percussiveRatio: round(percussiveRatio, 4),
        percussiveOnsets,
        cadence,
        coverage: round(harmonicRatio, 4),
        voices: [],
    };
}

function blendWithSourceInfluence(analysis, sourceInfluence) {
    const s = clamp(sourceInfluence);
    if (s >= 0.9999) return analysis;
    const lerp = (v, neutral) => round(neutral + (v - neutral) * s, 4);
    for (const g of analysis.groups) {
        g.drive = lerp(g.drive, 0.5);
        g.register = lerp(g.register, 0.5);
        g.sharpness = lerp(g.sharpness, 0.5);
        g.density = lerp(g.density, 0.5);
        g.accentOffset = lerp(g.accentOffset, 0.5);
        g.voiceSplit = lerp(g.voiceSplit, 0);
        g.silenceRatio = lerp(g.silenceRatio, 0);
        g.confidence = round(g.confidence * s, 4);
    }
    for (const sec of analysis.sections) {
        sec.drive = lerp(sec.drive, 0.5);
        sec.register = lerp(sec.register, 0.5);
        sec.sharpness = lerp(sec.sharpness, 0.5);
        sec.density = lerp(sec.density, 0.5);
        sec.accentOffset = lerp(sec.accentOffset, 0.5);
        sec.voiceSplit = lerp(sec.voiceSplit, 0);
        sec.silenceRatio = lerp(sec.silenceRatio, 0);
        sec.confidence = round(sec.confidence * s, 4);
    }
    analysis.topology.confidence = round(analysis.topology.confidence * s, 4);
    for (const key of ['recurrence', 'pairedMotifs', 'recurrenceBreak', 'energyPeak', 'voiceSplit', 'sustainedCoda']) {
        analysis.cues[key].confidence = round(analysis.cues[key].confidence * s, 4);
    }
    if (analysis.tonal && typeof analysis.tonal === 'object') {
        if (Array.isArray(analysis.tonal.tensileStrain)) {
            analysis.tonal.tensileStrain = analysis.tonal.tensileStrain.map((v) => round(v * s, 4));
        }
        if (Array.isArray(analysis.tonal.cloudMomentum)) {
            analysis.tonal.cloudMomentum = analysis.tonal.cloudMomentum.map((v) => round(v * s, 4));
        }
        if (Array.isArray(analysis.tonal.cloudDiameter)) {
            analysis.tonal.cloudDiameter = analysis.tonal.cloudDiameter.map((v) => round(v * s, 4));
        }
        if (analysis.tonal.summary) {
            for (const k of ['meanStrain', 'maxStrain', 'meanMomentum', 'maxMomentum', 'meanDiameter', 'maxDiameter']) {
                analysis.tonal.summary[k] = round((analysis.tonal.summary[k] ?? 0) * s, 4);
            }
        }
    }
    return analysis;
}

// Measure active coverage fraction in [start, end] for a sorted list of [a, b] intervals.
function coveredRatio(intervals, start, end) {
    const span = end - start;
    if (span <= 1e-9 || !intervals.length) return 0;
    const clipped = [];
    for (const [a, b] of intervals) {
        const lo = Math.max(start, a);
        const hi = Math.min(end, b);
        if (hi > lo) clipped.push([lo, hi]);
    }
    if (!clipped.length) return 0;
    clipped.sort((x, y) => x[0] - y[0]);
    let total = 0;
    let [curLo, curHi] = clipped[0];
    for (let i = 1; i < clipped.length; i++) {
        if (clipped[i][0] <= curHi) curHi = Math.max(curHi, clipped[i][1]);
        else {
            total += curHi - curLo;
            [curLo, curHi] = clipped[i];
        }
    }
    total += curHi - curLo;
    return clamp(total / span);
}

function findSilenceCuts(intervals, totalDuration, minGapSec = 0.5) {
    if (!intervals.length) return [{ start: 0, end: round(totalDuration, 4), duration: round(totalDuration, 4) }];
    const merged = [];
    const sorted = intervals.slice().sort((a, b) => a[0] - b[0]);
    let [lo, hi] = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
        if (sorted[i][0] <= hi) hi = Math.max(hi, sorted[i][1]);
        else {
            merged.push([lo, hi]);
            [lo, hi] = sorted[i];
        }
    }
    merged.push([lo, hi]);
    const cuts = [];
    if (merged[0][0] >= minGapSec) {
        cuts.push({ start: 0, end: round(merged[0][0], 4), duration: round(merged[0][0], 4) });
    }
    for (let i = 1; i < merged.length; i++) {
        const gap = merged[i][0] - merged[i - 1][1];
        if (gap >= minGapSec) {
            cuts.push({
                start: round(merged[i - 1][1], 4),
                end: round(merged[i][0], 4),
                duration: round(gap, 4),
            });
        }
    }
    if (totalDuration - merged.at(-1)[1] >= minGapSec) {
        const gap = totalDuration - merged.at(-1)[1];
        cuts.push({
            start: round(merged.at(-1)[1], 4),
            end: round(totalDuration, 4),
            duration: round(gap, 4),
        });
    }
    return cuts;
}

// Detect natural paired motif half-period M from a sequence of distinct onset buckets.
function detectPairedPeriod(distinctOnsets) {
    const n = distinctOnsets.length;
    if (n < 16) {
        return {
            detected: false,
            periodOnsets: 0,
            halfPeriod: 0,
            meanMatch: 0,
            matchedGroups: 0,
            totalGroups: 0,
            confidence: 0,
            reason: 'Too few onsets for periodic paired-motif detection.',
        };
    }
    const sig = (bucket) =>
        bucket.events
            .map((e) => Math.round(hzToMidi(e.hz) * 2)) // 50-cent quantized pitch signature
            .sort((a, b) => a - b)
            .join(',');
    const sigs = distinctOnsets.map(sig);

    let best = null;
    for (const half of [4, 6, 8, 12, 16]) {
        const period = half * 2;
        const fullGroups = Math.floor(n / period);
        if (fullGroups < 2) continue;
        let matchSum = 0;
        let highGroups = 0;
        for (let g = 0; g < fullGroups; g++) {
            const base = g * period;
            let m = 0;
            for (let k = 0; k < half; k++) {
                if (sigs[base + k] === sigs[base + half + k]) m++;
            }
            const ratio = m / half;
            matchSum += ratio;
            if (ratio >= 0.75) highGroups++;
        }
        const meanMatch = matchSum / fullGroups;
        // Slight preference for canonical bar-length periods when scores tie.
        const score = meanMatch * (0.96 + 0.04 * Math.min(1, half / 8));
        if (!best || score > best.score) {
            best = { half, period, meanMatch, highGroups, fullGroups, score };
        }
    }
    if (!best || best.meanMatch < 0.45) {
        return {
            detected: false,
            periodOnsets: 0,
            halfPeriod: 0,
            meanMatch: best ? best.meanMatch : 0,
            matchedGroups: best ? best.highGroups : 0,
            totalGroups: best ? best.fullGroups : 0,
            confidence: best ? clamp(best.meanMatch) : 0,
            reason: 'No strongly periodic paired-onset motif detected.',
        };
    }
    return {
        detected: true,
        periodOnsets: best.period,
        halfPeriod: best.half,
        meanMatch: best.meanMatch,
        matchedGroups: best.highGroups,
        totalGroups: best.fullGroups,
        confidence: clamp(0.4 + 0.6 * best.meanMatch),
        reason: `Periodic ${best.half}+${best.half} paired onset pattern (${best.highGroups}/${best.fullGroups} groups match >=75%, mean ${round(best.meanMatch, 2)}).`,
    };
}

/**
 * Analyze structured musical events (score, MusicXML, scanned score, demonstrationForces).
 * Preserves exact onset timing in `trace.onsets` before any group/section aggregation.
 */
export function analyzeEvents(events, duration, options = {}) {
    const sourceInfluence = clamp(options.sourceInfluence ?? 1);
    const plateInfluence = clamp(options.plateInfluence ?? 0.5);
    const kind = options.kind ?? 'Events';
    const info = options.info ?? '';

    if (sourceInfluence === 0) {
        return makeNeutralAnalysis(plateInfluence);
    }

    const valid = (Array.isArray(events) ? events : [])
        .filter(
            (e) =>
                e &&
                Number.isFinite(e.hz) &&
                e.hz >= 10 &&
                e.hz <= 22000 &&
                Number.isFinite(e.start) &&
                Number.isFinite(e.end) &&
                e.end > e.start &&
                Number.isFinite(e.power) &&
                e.power > 0,
        )
        .map((e) => ({
            hz: e.hz,
            voice: typeof e.voice === 'string' ? e.voice.trim() : '',
            start: Math.max(0, e.start),
            end: Math.max(0, e.end),
            power: e.power,
        }))
        .sort((a, b) => a.start - b.start || a.hz - b.hz);

    const maxEnd = valid.reduce((m, e) => Math.max(m, e.end), 0);
    const totalDuration = Math.max(Number.isFinite(duration) && duration > 0 ? duration : 0, maxEnd);

    if (!valid.length) {
        return makeSilentAnalysis(kind, totalDuration || 1, null, info, sourceInfluence, plateInfluence);
    }

    // Collapse simultaneous onsets (within 0.5 ms) into distinct onset buckets.
    const distinctOnsets = [];
    for (const e of valid) {
        if (!distinctOnsets.length || Math.abs(e.start - distinctOnsets.at(-1).t) > 5e-4) {
            distinctOnsets.push({ t: e.start, events: [e] });
        } else {
            distinctOnsets.at(-1).events.push(e);
        }
    }

    // Normalize power for gain invariance.
    const maxBucketPower = distinctOnsets.reduce(
        (m, b) => Math.max(m, b.events.reduce((s, e) => s + e.power, 0)),
        1e-12,
    );

    // High-resolution sparse onset trace (bounded to MAX_TRACE_ONSETS).
    const stride = Math.max(1, Math.ceil(distinctOnsets.length / MAX_TRACE_ONSETS));
    const traceOnsets = [];
    for (let i = 0; i < distinctOnsets.length; i += stride) {
        const b = distinctOnsets[i];
        let pSum = 0;
        let logHzSum = 0;
        let maxDur = 0;
        for (const e of b.events) {
            pSum += e.power;
            logHzSum += e.power * Math.log2(e.hz);
            maxDur = Math.max(maxDur, e.end - e.start);
        }
        const hzCentroid = 2 ** (logHzSum / Math.max(1e-12, pSum));
        const drive = Math.sqrt(pSum / maxBucketPower);
        const reg = hzToRegister(hzCentroid);
        const sharpness = clamp(0.15 + 0.55 * reg + 0.3 * (1 - clamp(maxDur / 1.5)));
        traceOnsets.push({
            t: round(b.t, 4),
            dur: round(maxDur, 4),
            drive: round(drive, 4),
            hz: round(hzCentroid, 2),
            register: round(reg, 4),
            sharpness: round(sharpness, 4),
            voices: b.events.length,
        });
    }

    // Fine continuous envelope (bounded to MAX_ENVELOPE_FRAMES).
    const envCount = clamp(Math.ceil(totalDuration / 0.25), 12, MAX_ENVELOPE_FRAMES);
    const envStep = totalDuration / envCount;
    const envelope = [];
    let maxEnvEnergy = 1e-12;
    const envRaw = [];
    for (let i = 0; i < envCount; i++) {
        const a = i * envStep;
        const b = (i + 1) * envStep;
        let energy = 0;
        let logHz = 0;
        let heldSum = 0;
        let overlapCount = 0;
        for (const e of valid) {
            if (e.start >= b) break;
            if (e.end <= a) continue;
            const ov = Math.min(e.end, b) - Math.max(e.start, a);
            if (ov > 0) {
                const w = e.power * ov;
                energy += w;
                logHz += w * Math.log2(e.hz);
                heldSum += e.end - e.start;
                overlapCount++;
            }
        }
        const rms = Math.sqrt(energy / Math.max(1e-6, envStep));
        maxEnvEnergy = Math.max(maxEnvEnergy, rms);
        envRaw.push({ t: 0.5 * (a + b), rms, logHz, energy, overlapCount, heldSum });
    }
    for (const r of envRaw) {
        const active = r.energy > 0;
        const hz = active ? 2 ** (r.logHz / r.energy) : 0;
        const reg = active ? hzToRegister(hz) : 0;
        const avgHeld = r.overlapCount > 0 ? r.heldSum / r.overlapCount : 0;
        envelope.push({
            t: round(r.t, 4),
            drive: round(r.rms / maxEnvEnergy, 4),
            register: round(reg, 4),
            sharpness: active ? round(clamp(0.15 + 0.55 * reg + 0.3 * (1 - clamp(avgHeld / 1.5))), 4) : 0,
            silence: active ? 0 : 1,
        });
    }

    const intervals = valid.map((e) => [e.start, e.end]);
    const silenceCuts = findSilenceCuts(intervals, totalDuration, 0.5);

    // Classification
    let classification = 'pitched';
    if (distinctOnsets.length === 1) classification = 'single-event';

    // Detect paired onset periodicity (general, no piece hardcoding).
    const pairedInfo = detectPairedPeriod(distinctOnsets);

    // Build onset groups.
    const rawGroups = [];
    if (classification === 'single-event') {
        const b = distinctOnsets[0];
        rawGroups.push({
            start: b.t,
            end: Math.max(...b.events.map((e) => e.end)),
            buckets: [b],
            events: b.events,
            halfMatch: null,
        });
    } else if (pairedInfo.detected) {
        const period = pairedInfo.periodOnsets;
        const half = pairedInfo.halfPeriod;
        const sig = (bucket) =>
            bucket.events
                .map((e) => Math.round(hzToMidi(e.hz) * 2))
                .sort((a, b) => a - b)
                .join(',');
        for (let i = 0; i < distinctOnsets.length; i += period) {
            const slice = distinctOnsets.slice(i, i + period);
            const evs = slice.flatMap((s) => s.events);
            const start = slice[0].t;
            const end =
                i + period < distinctOnsets.length
                    ? distinctOnsets[i + period].t
                    : Math.max(...evs.map((e) => e.end));
            let halfMatch = null;
            if (slice.length === period) {
                let m = 0;
                for (let k = 0; k < half; k++) {
                    if (sig(slice[k]) === sig(slice[k + half])) m++;
                }
                halfMatch = m / half;
            }
            rawGroups.push({ start, end, buckets: slice, events: evs, halfMatch });
        }
    } else {
        // Non-periodic event stream: uniform time windows bounded to MAX_SIMILARITY_GROUPS.
        const targetCount = clamp(Math.round(totalDuration / 3.5), 3, Math.min(36, MAX_SIMILARITY_GROUPS));
        const gStep = totalDuration / targetCount;
        for (let g = 0; g < targetCount; g++) {
            const start = g * gStep;
            const end = (g + 1) * gStep;
            const buckets = distinctOnsets.filter((b) => b.t >= start && (g === targetCount - 1 ? b.t <= end : b.t < end));
            const evs = valid.filter((e) => e.end > start && e.start < end);
            rawGroups.push({ start, end, buckets, events: evs, halfMatch: null });
        }
    }

    // Compute per-group metrics.
    let maxDriveRaw = 1e-12;
    let maxDensity = 1e-12;
    const interim = rawGroups.map((rg, index) => {
        const dur = Math.max(1e-4, rg.end - rg.start);
        let energySum = 0;
        let logHzSum = 0;
        let wSum = 0;
        const chroma = Array(12).fill(0);
        const bands = Array(8).fill(0);
        const midis = [];
        let accentNum = 0;
        let accentDen = 0;
        let heldRatioSum = 0;

        for (const e of rg.events) {
            const held = Math.max(0, Math.min(e.end, rg.end) - Math.max(e.start, rg.start));
            const actualHeld = Math.max(held, e.end - e.start);
            const w = e.power * actualHeld;
            energySum += w;
            logHzSum += w * Math.log2(e.hz);
            wSum += w;
            const midi = hzToMidi(e.hz);
            midis.push(midi);
            const pc = ((Math.round(midi) % 12) + 12) % 12;
            chroma[pc] += w;
            bands[bandOf(e.hz)] += w;
            const rel = clamp((e.start - rg.start) / dur);
            const aw = e.power * e.power;
            accentNum += rel * aw;
            accentDen += aw;
            heldRatioSum += clamp(actualHeld / dur);
        }

        const driveRaw = Math.sqrt(energySum / dur);
        maxDriveRaw = Math.max(maxDriveRaw, driveRaw);
        const onsetsPerSec = rg.buckets.length / dur;
        maxDensity = Math.max(maxDensity, onsetsPerSec);

        const hzCentroid = wSum > 0 ? 2 ** (logHzSum / wSum) : 0;
        const reg = hzToRegister(hzCentroid);
        let registerSpread = 0;
        let voiceSplit = 0;
        if (midis.length >= 2) {
            midis.sort((a, b) => a - b);
            const span = midis.at(-1) - midis[0];
            registerSpread = clamp(span / 48);
            const loMed = median(midis.slice(0, Math.ceil(midis.length / 2)));
            const hiMed = median(midis.slice(Math.floor(midis.length / 2)));
            const bimodalGap = hiMed - loMed;
            // Detect voice separation across registers (e.g., bass + soprano counterpoint).
            voiceSplit = clamp((bimodalGap - 7) / 18) * clamp(span / 24);
        }

        const cov = coveredRatio(
            rg.events.map((e) => [e.start, e.end]),
            rg.start,
            rg.end,
        );
        const silenceRatio = 1 - cov;
        const avgHeldRatio = rg.events.length ? heldRatioSum / rg.events.length : 0;
        const sharpness = rg.events.length
            ? clamp(0.15 + 0.5 * reg + 0.35 * (1 - avgHeldRatio))
            : 0;

        // If halfMatch wasn't computed from exact onset periodicity, compute chroma half-match.
        let halfMatch = rg.halfMatch;
        if (halfMatch === null && !pairedInfo.detected && rg.events.length >= 4) {
            const midT = 0.5 * (rg.start + rg.end);
            const c1 = Array(12).fill(0);
            const c2 = Array(12).fill(0);
            for (const e of rg.events) {
                const pc = ((Math.round(hzToMidi(e.hz)) % 12) + 12) % 12;
                if (e.start < midT) c1[pc] += e.power;
                else c2[pc] += e.power;
            }
            halfMatch = cosineSim(c1, c2);
        }

        return {
            index,
            start: round(rg.start, 4),
            end: round(rg.end, 4),
            duration: round(dur, 4),
            driveRaw,
            register: round(reg, 4),
            registerSpread: round(registerSpread, 4),
            hzCentroid: round(hzCentroid, 2),
            sharpness: round(sharpness, 4),
            silenceRatio: round(silenceRatio, 4),
            onsetsPerSec: round(onsetsPerSec, 4),
            accentOffset: round(accentDen > 0 ? accentNum / accentDen : 0.5, 4),
            halfMatch: halfMatch !== null ? round(halfMatch, 4) : null,
            voiceSplit: round(voiceSplit, 4),
            chroma: normalizeL2(chroma).map((v) => round(v, 4)),
            bands: normalizeL2(bands).map((v) => round(v, 4)),
            confidence: rg.events.length ? 0.94 : 0.4,
        };
    });

    const groups = interim.map((g) => ({
        ...g,
        drive: round(g.driveRaw / maxDriveRaw, 4),
        driveRaw: round(g.driveRaw, 4),
        density: round(g.onsetsPerSec / maxDensity, 4),
    }));

    const similarity = buildSimilarity(groups, true);
    // Check steady texture for uniform single-pitch/uniform-drive streams.
    if (classification === 'pitched' && groups.length >= 3) {
        const driveSpan = Math.max(...groups.map((g) => g.drive)) - Math.min(...groups.map((g) => g.drive));
        const regSpan = Math.max(...groups.map((g) => g.register)) - Math.min(...groups.map((g) => g.register));
        if (driveSpan < 0.03 && regSpan < 0.02 && !pairedInfo.detected &&
            !similarity.harmony.some(h => h.novelty >= 0.38 || h.cadence)) {
            classification = 'steady';
        }
    }

    const topology = classifyTopology(groups, similarity, classification);
    const cues = buildCues(groups, topology, pairedInfo, silenceCuts);
    const sections = buildSections(groups, similarity, cues, topology, classification);

    const tonal = classification !== 'unpitched' && classification !== 'silent'
        ? analyzeSpiralArray(groups)
        : null;

    let analysis = {
        schema: ANALYSIS_SCHEMA,
        source: {
            kind,
            classification,
            duration: round(totalDuration, 4),
            sampleRate: null,
            info: info || `${valid.length} events · ${distinctOnsets.length} distinct onsets · ${groups.length} groups.`,
        },
        controls: {
            sourceInfluence: round(sourceInfluence, 4),
            plateInfluence: round(plateInfluence, 4),
        },
        trace: {
            resolutionMs: 1,
            onsets: traceOnsets,
            envelopeStepSec: round(envStep, 4),
            envelope,
        },
        groups,
        strata: voiceStrata(valid),
        ...(tonal ? { tonal } : {}),
        sections,
        similarity,
        topology,
        cues,
        userEdits: [],
    };

    analysis = blendWithSourceInfluence(analysis, sourceInfluence);
    if (Array.isArray(options.userEdits) && options.userEdits.length) {
        analysis = applySectionEdits(analysis, options.userEdits);
    }
    return analysis;
}

/**
 * Analyze raw PCM audio (mono Float32Array or array of channel Float32Arrays).
 * Gain-invariant, channel-inversion-invariant, out-of-phase-stereo-safe,
 * filename-independent, and reversal-sensitive.
 */
export function analyzeAudio(samples, sampleRate, options = {}) {
    const sourceInfluence = clamp(options.sourceInfluence ?? 1);
    const plateInfluence = clamp(options.plateInfluence ?? 0.5);
    const kind = options.kind ?? 'Recording';
    const info = options.info ?? '';

    if (sourceInfluence === 0) {
        return makeNeutralAnalysis(plateInfluence);
    }

    if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
        throw new Error('Sample rate must be between 8,000 Hz and 192,000 Hz.');
    }

    const channels = Array.isArray(samples) ? samples : [samples];
    if (!channels.length || !channels[0]?.length) {
        throw new Error('Audio input must contain at least one non-empty channel.');
    }
    const len = channels[0].length;
    if (channels.some((c) => !c || c.length !== len)) {
        throw new Error('All audio channels must have identical length.');
    }
    const numCh = channels.length;
    const duration = len / sampleRate;

    // 1. Short-window pass for onset/flux detection (~42ms window, ~21ms hop).
    const shortSize = 2 ** clamp(Math.round(Math.log2(sampleRate * 0.042)), 9, 12);
    const hop = shortSize >> 1;
    const numFrames = Math.max(1, Math.ceil(len / hop));
    const frameRms = new Float64Array(numFrames);
    let peakRms = 0;

    for (let f = 0; f < numFrames; f++) {
        const start = f * hop;
        const end = Math.min(len, start + shortSize);
        const count = Math.max(1, end - start);
        let sqSum = 0;
        for (let c = 0; c < numCh; c++) {
            const ch = channels[c];
            for (let i = start; i < end; i++) {
                const v = ch[i];
                sqSum += v * v;
            }
        }
        const rms = Math.sqrt(sqSum / (count * numCh));
        frameRms[f] = rms;
        if (rms > peakRms) peakRms = rms;
    }

    // First-class silent audio handling.
    if (peakRms < 1e-5) {
        return makeSilentAnalysis(kind, duration, sampleRate, info, sourceInfluence, plateInfluence);
    }

    // Gain-normalized RMS per frame.
    const normRms = new Float64Array(numFrames);
    for (let f = 0; f < numFrames; f++) normRms[f] = frameRms[f] / peakRms;

    // Short-window FFT only on active frames (normRms > 0.015) for speed + exact spectral flux.
    const winShort = hannWindow(shortSize);
    const reS = new Float64Array(shortSize);
    const imS = new Float64Array(shortSize);
    const halfS = shortSize >> 1;
    const powerS = new Float64Array(halfS);
    const prevLog = new Float64Array(halfS);
    const flux = new Float64Array(numFrames);
    const frameCentroid = new Float64Array(numFrames);
    const frameFlatness = new Float64Array(numFrames);
    const invPeakSq = 1 / (peakRms * peakRms * numCh);
    const hzPerBinS = sampleRate / shortSize;
    const maxBinS = Math.min(halfS - 1, Math.floor(11000 / hzPerBinS));
    const minBinS = Math.max(1, Math.ceil(30 / hzPerBinS));
    const activeBinCount = Math.max(1, maxBinS - minBinS + 1);

    for (let f = 0; f < numFrames; f++) {
        if (normRms[f] <= 0.015) {
            prevLog.fill(0);
            continue;
        }
        const start = f * hop;
        powerS.fill(0);
        for (let c = 0; c < numCh; c++) {
            const ch = channels[c];
            imS.fill(0);
            for (let i = 0; i < shortSize; i++) {
                const idx = start + i;
                reS[i] = (idx < len ? ch[idx] : 0) * winShort[i];
            }
            fft(reS, imS);
            for (let k = minBinS; k <= maxBinS; k++) {
                powerS[k] += (reS[k] * reS[k] + imS[k] * imS[k]) * invPeakSq;
            }
        }
        let posFlux = 0;
        let pSum = 0;
        let weightedHz = 0;
        let logSum = 0;
        for (let k = minBinS; k <= maxBinS; k++) {
            const p = powerS[k];
            const lm = Math.log1p(12 * Math.sqrt(p) / shortSize);
            if (lm > prevLog[k]) posFlux += lm - prevLog[k];
            prevLog[k] = lm;
            pSum += p;
            weightedHz += p * k * hzPerBinS;
            logSum += Math.log(p + 1e-24);
        }
        flux[f] = posFlux / activeBinCount;
        frameCentroid[f] = pSum > 1e-18 ? weightedHz / pSum : 0;
        const arith = pSum / activeBinCount;
        const geom = Math.exp(logSum / activeBinCount);
        frameFlatness[f] = arith > 1e-18 ? clamp(geom / arith) : 0;
    }

    // Combined onset detection function + local adaptive threshold.
    const odf = new Float64Array(numFrames);
    for (let f = 0; f < numFrames; f++) {
        const dRms = Math.max(0, normRms[f] - (f > 0 ? normRms[f - 1] : 0));
        odf[f] = flux[f] * 3.0 + dRms * 0.9;
    }

    const rawOnsets = [];
    const minRefractorySec = 0.055;
    let lastOnsetT = -1;
    const medWin = 12;
    const scratch = [];

    for (let f = 0; f < numFrames; f++) {
        if (normRms[f] < 0.04) continue;
        const cur = odf[f];
        const prev = f > 0 ? odf[f - 1] : 0;
        const next = f + 1 < numFrames ? odf[f + 1] : 0;
        if (cur < prev || cur < next) continue;

        scratch.length = 0;
        const lo = Math.max(0, f - medWin);
        const hi = Math.min(numFrames - 1, f + medWin);
        for (let j = lo; j <= hi; j++) scratch.push(odf[j]);
        const localMed = median(scratch);
        const thresh = Math.max(0.065, localMed * 2.15 + 0.045);
        if (cur <= thresh) continue;

        // Sub-frame rising-edge localization using 64-sample micro-blocks (~2.7ms @ 24kHz).
        const block = Math.max(32, shortSize >> 4);
        const scanStart = Math.max(0, f * hop - hop);
        const scanEnd = Math.min(len, f * hop + shortSize);
        let peakBlk = 0;
        const blkVals = [];
        for (let pos = scanStart; pos < scanEnd; pos += block) {
            const bEnd = Math.min(scanEnd, pos + block);
            let sq = 0;
            for (let c = 0; c < numCh; c++) {
                const ch = channels[c];
                for (let i = pos; i < bEnd; i++) sq += ch[i] * ch[i];
            }
            const bRms = Math.sqrt(sq / (Math.max(1, bEnd - pos) * numCh)) / peakRms;
            blkVals.push({ pos, bRms });
            if (bRms > peakBlk) peakBlk = bRms;
        }
        let onsetSample = f * hop;
        const edgeThresh = Math.max(0.035, 0.22 * peakBlk);
        for (const bv of blkVals) {
            if (bv.bRms >= edgeThresh) {
                onsetSample = bv.pos;
                break;
            }
        }
        const t = onsetSample / sampleRate;
        if (lastOnsetT >= 0 && t - lastOnsetT < minRefractorySec) continue;
        lastOnsetT = t;

        // Estimate burst/note active duration until energy decays below 18% of peak frame RMS.
        let endF = f + 1;
        const decayThresh = Math.max(0.025, 0.18 * normRms[f]);
        while (endF < numFrames && normRms[endF] >= decayThresh && (endF - f) * hop < sampleRate * 8) {
            endF++;
        }
        const dur = Math.max(block / sampleRate, (endF * hop) / sampleRate - t);
        const hz = frameCentroid[f];
        const reg = hzToRegister(hz);
        const flat = frameFlatness[f];
        rawOnsets.push({
            t: round(t, 4),
            dur: round(dur, 4),
            drive: round(normRms[f], 4),
            hz: round(hz, 2),
            register: round(reg, 4),
            sharpness: round(clamp(0.45 * reg + 0.55 * flat), 4),
            voices: 1,
        });
    }

    // Bound onset trace if extremely dense.
    const traceStride = Math.max(1, Math.ceil(rawOnsets.length / MAX_TRACE_ONSETS));
    const traceOnsets = traceStride === 1 ? rawOnsets : rawOnsets.filter((_, i) => i % traceStride === 0);

    // 2. Long-window pass for chroma, 8-band spectrum, flatness, register, voiceSplit.
    const longSize = 2 ** clamp(Math.round(Math.log2(sampleRate * 0.17)), 11, 14);
    const numLong = clamp(Math.round(duration / 0.25), 12, MAX_ENVELOPE_FRAMES);
    const longStep = duration / numLong;
    const winLong = hannWindow(longSize);
    const reL = new Float64Array(longSize);
    const imL = new Float64Array(longSize);
    const halfL = longSize >> 1;
    const powerL = new Float64Array(halfL);
    const hzPerBinL = sampleRate / longSize;
    const minBinL = Math.max(1, Math.ceil(30 / hzPerBinL));
    const maxBinL = Math.min(halfL - 1, Math.floor(12000 / hzPerBinL));
    const longBinCount = Math.max(1, maxBinL - minBinL + 1);

    const longFrames = [];
    const envelope = [];
    let flatSum = 0;
    let activeLongCount = 0;

    for (let i = 0; i < numLong; i++) {
        const tCenter = (i + 0.5) * longStep;
        const centerSample = Math.floor(tCenter * sampleRate);
        const start = centerSample - (longSize >> 1);
        const shortIdx = clamp(Math.floor(centerSample / hop), 0, numFrames - 1);
        const drive = normRms[shortIdx];

        if (drive <= 0.015) {
            longFrames.push({
                t: tCenter,
                drive: 0,
                register: 0,
                hzCentroid: 0,
                flatness: 0,
                sharpness: 0,
                voiceSplit: 0,
                chroma: Array(12).fill(0),
                bands: Array(8).fill(0),
                silence: 1,
            });
            envelope.push({
                t: round(tCenter, 4),
                drive: 0,
                register: 0,
                sharpness: 0,
                silence: 1,
            });
            continue;
        }

        powerL.fill(0);
        for (let c = 0; c < numCh; c++) {
            const ch = channels[c];
            imL.fill(0);
            for (let j = 0; j < longSize; j++) {
                const idx = start + j;
                reL[j] = (idx >= 0 && idx < len ? ch[idx] : 0) * winLong[j];
            }
            fft(reL, imL);
            for (let k = minBinL; k <= maxBinL; k++) {
                powerL[k] += (reL[k] * reL[k] + imL[k] * imL[k]) * invPeakSq;
            }
        }

        const chroma = Array(12).fill(0);
        const bands = Array(8).fill(0);
        let pSum = 0;
        let weightedHz = 0;
        let logSum = 0;
        for (let k = minBinL; k <= maxBinL; k++) {
            const p = powerL[k];
            const hz = k * hzPerBinL;
            pSum += p;
            weightedHz += p * hz;
            logSum += Math.log(p + 1e-24);
            bands[bandOf(hz)] += p;
            if (hz >= 40 && hz <= 4200) {
                const pc = ((Math.round(hzToMidi(hz)) % 12) + 12) % 12;
                chroma[pc] += p;
            }
        }
        const hzCentroid = pSum > 1e-18 ? weightedHz / pSum : 0;
        const reg = hzToRegister(hzCentroid);
        const arith = pSum / longBinCount;
        const geom = Math.exp(logSum / longBinCount);
        const flatness = arith > 1e-18 ? clamp(geom / arith) : 0;
        flatSum += flatness;
        activeLongCount++;

        const normBands = normalizeL2(bands);
        const lowE = normBands[0] ** 2 + normBands[1] ** 2 + normBands[2] ** 2;
        const midE = normBands[3] ** 2 + normBands[4] ** 2;
        const highE = normBands[5] ** 2 + normBands[6] ** 2 + normBands[7] ** 2;
        const voiceSplit = clamp(4 * lowE * highE * (1 - 0.7 * midE));
        const sharpness = clamp(0.45 * reg + 0.55 * flatness);

        longFrames.push({
            t: tCenter,
            drive,
            register: reg,
            hzCentroid,
            flatness,
            sharpness,
            voiceSplit,
            chroma: normalizeL2(chroma),
            bands: normBands,
            silence: 0,
        });
        envelope.push({
            t: round(tCenter, 4),
            drive: round(drive, 4),
            register: round(reg, 4),
            sharpness: round(sharpness, 4),
            silence: 0,
        });
    }

    const meanFlatness = activeLongCount > 0 ? flatSum / activeLongCount : 0;

    // Detect silence cuts from short-window normRms.
    const activeIntervals = [];
    let inActive = false;
    let actStart = 0;
    for (let f = 0; f < numFrames; f++) {
        if (normRms[f] > 0.025 && !inActive) {
            inActive = true;
            actStart = (f * hop) / sampleRate;
        } else if (normRms[f] <= 0.025 && inActive) {
            inActive = false;
            activeIntervals.push([actStart, (f * hop) / sampleRate]);
        }
    }
    if (inActive) activeIntervals.push([actStart, duration]);
    const silenceCuts = findSilenceCuts(activeIntervals, duration, 0.5);

    // Classification (pitched vs unpitched vs steady vs single-event).
    const activeRmsVals = [];
    for (let f = 0; f < numFrames; f++) if (normRms[f] > 0.025) activeRmsVals.push(normRms[f]);
    const activeFraction = activeRmsVals.length / numFrames;
    const rmsVariance =
        activeRmsVals.length > 2
            ? Math.sqrt(
                  mean(
                      activeRmsVals.map((v) => {
                          const d = v - mean(activeRmsVals);
                          return d * d;
                      }),
                  ),
              )
            : 0;

    let classification = meanFlatness >= 0.48 ? 'unpitched' : 'pitched';
    if (rawOnsets.length === 1 && activeFraction < 0.25) {
        classification = 'single-event';
    } else if (activeFraction > 0.85 && rmsVariance < 0.08 && rawOnsets.length <= 2) {
        classification = meanFlatness >= 0.48 ? 'unpitched' : 'steady';
    }

    // 3. Build groups (time-partitioned, bounded to MAX_SIMILARITY_GROUPS).
    const groupCount =
        classification === 'single-event'
            ? 1
            : clamp(Math.round(duration / 3.5), 3, Math.min(36, MAX_SIMILARITY_GROUPS));
    const gStep = duration / groupCount;
    let maxDriveRaw = 1e-12;
    let maxDensity = 1e-12;
    const interimGroups = [];

    for (let g = 0; g < groupCount; g++) {
        const start = g * gStep;
        const end = (g + 1) * gStep;
        const dur = Math.max(1e-4, end - start);
        const f0 = Math.floor((start * sampleRate) / hop);
        const f1 = Math.min(numFrames, Math.ceil((end * sampleRate) / hop));
        let rmsSqSum = 0;
        let activeF = 0;
        let accentNum = 0;
        let accentDen = 0;
        for (let f = f0; f < f1; f++) {
            const v = normRms[f];
            rmsSqSum += v * v;
            if (v > 0.025) activeF++;
            const rel = clamp(((f * hop) / sampleRate - start) / dur);
            accentNum += rel * v * v;
            accentDen += v * v;
        }
        const driveRaw = Math.sqrt(rmsSqSum / Math.max(1, f1 - f0));
        maxDriveRaw = Math.max(maxDriveRaw, driveRaw);
        const silenceRatio = 1 - activeF / Math.max(1, f1 - f0);

        const gOnsets = rawOnsets.filter((o) => o.t >= start && (g === groupCount - 1 ? o.t <= end : o.t < end));
        const onsetsPerSec = gOnsets.length / dur;
        maxDensity = Math.max(maxDensity, onsetsPerSec);

        const lFrames = longFrames.filter((lf) => lf.t >= start && (g === groupCount - 1 ? lf.t <= end : lf.t < end));
        const activeLF = lFrames.filter((lf) => lf.silence === 0);
        const chroma = Array(12).fill(0);
        const bands = Array(8).fill(0);
        for (const lf of activeLF) {
            for (let k = 0; k < 12; k++) chroma[k] += lf.chroma[k] * lf.drive;
            for (let k = 0; k < 8; k++) bands[k] += lf.bands[k] * lf.drive;
        }

        // Half-match from first half vs second half of group long frames.
        let halfMatch = null;
        if (activeLF.length >= 2) {
            const midT = 0.5 * (start + end);
            const c1 = Array(12).fill(0);
            const c2 = Array(12).fill(0);
            const b1 = Array(8).fill(0);
            const b2 = Array(8).fill(0);
            for (const lf of activeLF) {
                const targetC = lf.t < midT ? c1 : c2;
                const targetB = lf.t < midT ? b1 : b2;
                for (let k = 0; k < 12; k++) targetC[k] += lf.chroma[k];
                for (let k = 0; k < 8; k++) targetB[k] += lf.bands[k];
            }
            halfMatch = classification === 'unpitched' ? cosineSim(b1, b2) : cosineSim(c1, c2);
        }

        const hzCentroid = activeLF.length ? mean(activeLF.map((lf) => lf.hzCentroid)) : 0;
        const reg = activeLF.length ? mean(activeLF.map((lf) => lf.register)) : 0;
        const regs = activeLF.map((lf) => lf.register);
        const registerSpread = regs.length >= 2 ? clamp(Math.max(...regs) - Math.min(...regs)) : 0;
        const sharpness = activeLF.length ? mean(activeLF.map((lf) => lf.sharpness)) : 0;
        const voiceSplit = activeLF.length ? mean(activeLF.map((lf) => lf.voiceSplit)) : 0;

        interimGroups.push({
            index: g,
            start: round(start, 4),
            end: round(end, 4),
            duration: round(dur, 4),
            driveRaw,
            register: round(reg, 4),
            registerSpread: round(registerSpread, 4),
            hzCentroid: round(hzCentroid, 2),
            sharpness: round(sharpness, 4),
            silenceRatio: round(silenceRatio, 4),
            onsetsPerSec: round(onsetsPerSec, 4),
            accentOffset: round(accentDen > 0 ? accentNum / accentDen : 0.5, 4),
            halfMatch: halfMatch !== null ? round(halfMatch, 4) : null,
            voiceSplit: round(voiceSplit, 4),
            chroma: normalizeL2(chroma).map((v) => round(v, 4)),
            bands: normalizeL2(bands).map((v) => round(v, 4)),
            confidence: activeLF.length ? round(clamp(0.55 + 0.4 * (1 - meanFlatness * 0.5)), 4) : 0.4,
        });
    }

    const groups = interimGroups.map((g) => ({
        ...g,
        drive: round(g.driveRaw / maxDriveRaw, 4),
        driveRaw: round(g.driveRaw, 4),
        density: round(g.onsetsPerSec / maxDensity, 4),
    }));

    const pairedMatches = groups.filter((g) => g.halfMatch !== null).map((g) => g.halfMatch);
    const meanHM = pairedMatches.length ? mean(pairedMatches) : 0;
    const highHM = pairedMatches.filter((m) => m >= 0.78).length;
    const pairedInfo = {
        detected: classification !== 'steady' && pairedMatches.length >= 3 && meanHM >= 0.75,
        periodOnsets: 0,
        halfPeriod: 0,
        meanMatch: meanHM,
        matchedGroups: highHM,
        totalGroups: pairedMatches.length,
        confidence: pairedMatches.length >= 3 ? clamp(meanHM) : 0,
        reason:
            meanHM >= 0.75
                ? `Recurring half-group spectral/chroma symmetry (mean ${round(meanHM, 2)}).`
                : 'No strong half-group paired motif symmetry.',
    };

    const isPitched = classification !== 'unpitched';
    const similarity = buildSimilarity(groups, isPitched);
    const topology = classifyTopology(groups, similarity, classification);
    const cues = buildCues(groups, topology, pairedInfo, silenceCuts);
    const sections = buildSections(groups, similarity, cues, topology, classification);
    const audioStrata = separateHarmonicPercussive(channels, sampleRate, { groupCount });
    const tonal = isPitched && classification !== 'silent' ? analyzeSpiralArray(groups) : null;

    let analysis = {
        schema: ANALYSIS_SCHEMA,
        source: {
            kind,
            classification,
            duration: round(duration, 4),
            sampleRate,
            info:
                info ||
                `${round(duration, 2)}s @ ${sampleRate} Hz · ${numCh} ch · ${rawOnsets.length} onsets · ${groups.length} groups · flatness ${round(meanFlatness, 2)}.`,
        },
        controls: {
            sourceInfluence: round(sourceInfluence, 4),
            plateInfluence: round(plateInfluence, 4),
        },
        trace: {
            resolutionMs: round((hop / sampleRate) * 1000, 2),
            onsets: traceOnsets,
            envelopeStepSec: round(longStep, 4),
            envelope,
        },
        groups,
        strata: audioStrata,
        ...(tonal ? { tonal } : {}),
        sections,
        similarity,
        topology,
        cues,
        userEdits: [],
    };

    analysis = blendWithSourceInfluence(analysis, sourceInfluence);
    if (Array.isArray(options.userEdits) && options.userEdits.length) {
        analysis = applySectionEdits(analysis, options.userEdits);
    }
    return analysis;
}

function recomputeSectionFromGroups(groups, start, end, fallback) {
    const inside = groups.filter((g) => g.end > start + 1e-6 && g.start < end - 1e-6);
    if (!inside.length) {
        return {
            ...fallback,
            start: round(start, 4),
            end: round(end, 4),
            duration: round(Math.max(0.001, end - start), 4),
        };
    }
    const g0 = inside[0].index;
    const g1 = inside.at(-1).index;
    const stats = summarizeGroupRange(groups, g0, g1);
    return {
        ...fallback,
        ...stats,
        start: round(start, 4),
        end: round(end, 4),
        duration: round(Math.max(0.001, end - start), 4),
    };
}

/**
 * Apply creator-editable section overrides (`split`, `join`, `rename`, `lock`, `reject`)
 * without erasing unrelated locked sections.
 * Accepts both flat `{ type, sectionId, ... }` and schema envelope `{ op, sectionId, payload, enabled }`.
 */
export function applySectionEdits(analysis, edits = []) {
    const next = structuredClone(analysis);
    if (!Array.isArray(edits) || !edits.length) return next;
    const applied = Array.isArray(next.userEdits) ? next.userEdits.slice() : [];

    for (const rawEdit of edits) {
        if (!rawEdit || rawEdit.enabled === false) continue;
        const op = rawEdit.op ?? rawEdit.type;
        const payload = rawEdit.payload ?? rawEdit;
        const sectionId = rawEdit.sectionId ?? payload.sectionId;

        if (op === 'lock') {
            const sec = next.sections.find((s) => s.id === sectionId);
            if (!sec) continue;
            sec.locked = payload.locked !== undefined ? Boolean(payload.locked) : !sec.locked;
            sec.userModified = true;
            applied.push(rawEdit);
        } else if (op === 'reject') {
            const sec = next.sections.find((s) => s.id === sectionId);
            if (!sec || sec.locked) continue;
            sec.rejected = payload.rejected !== undefined ? Boolean(payload.rejected) : !sec.rejected;
            sec.userModified = true;
            applied.push(rawEdit);
        } else if (op === 'rename') {
            const sec = next.sections.find((s) => s.id === sectionId);
            if (!sec || sec.locked) continue;
            if (typeof payload.label === 'string' && payload.label.trim()) sec.label = payload.label.trim();
            if (typeof payload.role === 'string' && payload.role.trim()) sec.role = payload.role.trim();
            sec.userModified = true;
            applied.push(rawEdit);
        } else if (op === 'split') {
            const idx = next.sections.findIndex((s) => s.id === sectionId);
            if (idx < 0 || next.sections[idx].locked) continue;
            const sec = next.sections[idx];
            const at = Number(payload.at);
            if (!Number.isFinite(at) || at <= sec.start + 0.05 || at >= sec.end - 0.05) continue;
            const left = recomputeSectionFromGroups(next.groups, sec.start, at, {
                ...sec,
                id: `${sec.id}a`,
                userModified: true,
                reason: `${sec.reason} (split by creator at ${round(at, 2)}s)`,
            });
            const right = recomputeSectionFromGroups(next.groups, at, sec.end, {
                ...sec,
                id: `${sec.id}b`,
                label: `${sec.label} (2)`,
                userModified: true,
                reason: `Split from ${sec.label} at ${round(at, 2)}s.`,
            });
            next.sections.splice(idx, 1, left, right);
            applied.push(rawEdit);
        } else if (op === 'join') {
            const ids = payload.sectionIds ?? [sectionId, payload.otherSectionId];
            if (!Array.isArray(ids) || ids.length < 2) continue;
            const idxA = next.sections.findIndex((s) => s.id === ids[0]);
            const idxB = next.sections.findIndex((s) => s.id === ids[1]);
            if (idxA < 0 || idxB < 0 || Math.abs(idxA - idxB) !== 1) continue;
            const firstIdx = Math.min(idxA, idxB);
            const secA = next.sections[firstIdx];
            const secB = next.sections[firstIdx + 1];
            if (secA.locked || secB.locked) continue;
            const merged = recomputeSectionFromGroups(next.groups, secA.start, secB.end, {
                ...secA,
                id: secA.id,
                label: `${secA.label}+${secB.label}`,
                userModified: true,
                reason: `Joined ${secA.label} and ${secB.label} by creator.`,
            });
            next.sections.splice(firstIdx, 2, merged);
            applied.push(rawEdit);
        }
    }
    next.userEdits = applied;
    return next;
}

/**
 * Blindly recover event/burst onset placements (seconds) from a serialized MusicalAnalysis trace.
 */
export function recoverPlacementsFromTrace(analysis) {
    if (!analysis?.trace || !Array.isArray(analysis.trace.onsets)) return [];
    return analysis.trace.onsets.map((o) => o.t);
}

/**
 * Serialize a MusicalAnalysis object to a compact, validated, JSON-safe plain object.
 * Contains no raw audio samples or non-finite values.
 */
export function serializeAnalysis(analysis) {
    if (!analysis || analysis.schema !== ANALYSIS_SCHEMA) {
        throw new Error(`Unsupported analysis schema: ${analysis?.schema}`);
    }
    const json = JSON.stringify(analysis);
    return JSON.parse(json);
}

/**
 * Validate and deserialize a MusicalAnalysis JSON object or string.
 */
export function deserializeAnalysis(input) {
    const data = typeof input === 'string' ? JSON.parse(input) : input;
    if (!data || typeof data !== 'object' || data.schema !== ANALYSIS_SCHEMA) {
        throw new Error('Invalid or unsupported MusicalAnalysis schema.');
    }
    if (!data.source || !Number.isFinite(data.source.duration) || data.source.duration <= 0) {
        throw new Error('MusicalAnalysis missing valid source.duration.');
    }
    if (!data.trace || !Array.isArray(data.trace.onsets) || !Array.isArray(data.trace.envelope)) {
        throw new Error('MusicalAnalysis missing valid trace arrays.');
    }
    if (!Array.isArray(data.groups) || !Array.isArray(data.sections)) {
        throw new Error('MusicalAnalysis missing valid groups or sections.');
    }
    for (let i = 0; i < data.trace.onsets.length; i++) {
        const o = data.trace.onsets[i];
        if (!Number.isFinite(o.t) || o.t < 0 || !Number.isFinite(o.drive)) {
            throw new Error(`Invalid onset entry at index ${i}.`);
        }
        if (i > 0 && o.t < data.trace.onsets[i - 1].t - 1e-6) {
            throw new Error(`Non-monotonic onset trace at index ${i}.`);
        }
    }
    return structuredClone(data);
}
