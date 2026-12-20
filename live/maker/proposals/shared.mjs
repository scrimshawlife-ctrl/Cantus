// @ts-check
// Shared generative architectural primitives, musical context extraction, and ModelBuilder.

import {
    CANONICAL_UNITS,
    SCHEMA_V2,
    contentHash,
    defaultRecipe,
} from '../schema.mjs';
import { applySectionEdits } from '../analysis.mjs';

export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const round = (x, d = 4) => {
    if (!Number.isFinite(x)) return 0;
    const f = 10 ** d;
    return Math.round(x * f) / f;
};

/**
 * Default recipe for the flagship Returning Court study.
 * Validated against schema.mjs (bays in [4, 12]; 8 bays per 24 m wing -> 32 perimeter bays).
 */
export function returningCourtExampleRecipe(overrides = {}) {
    return defaultRecipe('returning-court', {
        rules: {
            topology: true,
            phrasing: true,
            motifs: true,
            register: true,
            rhythm: true,
            tonal: true,
            energy: true,
            timbre: true,
            plateInfluence: 0,
            sourceInfluence: 1,
            ...(overrides.rules || {}),
        },
        parameters: {
            span: 36,
            bays: 8,
            target: 'quiet',
            eyeHeight: 1.6,
            sunAzimuthDeg: 102,
            sunAltitudeDeg: 32,
            materialMode: 'architectural',
            ...(overrides.parameters || {}),
        },
        curatorOverrides: overrides.curatorOverrides || [],
        sectionEdits: overrides.sectionEdits || [],
    });
}

// --- Neutral source-independent analysis profile (used when sourceInfluence === 0 or analysis is null) ---

export function neutralBaselineAnalysis() {
    const groups = Array.from({ length: 12 }, (_, i) => ({
        index: i,
        start: i * 5,
        end: (i + 1) * 5,
        duration: 5,
        drive: 0.5,
        driveRaw: 0.5,
        register: 0.5,
        registerSpread: 0,
        sharpness: 0.5,
        silenceRatio: 0,
        density: 0.5,
        onsetsPerSec: 0,
        accentOffset: 0.5,
        halfMatch: null,
        voiceSplit: 0,
        confidence: 0,
    }));
    return {
        schema: 'cantus-analysis-1',
        source: { kind: 'Neutral', classification: 'neutral', duration: 60, sampleRate: null },
        trace: { resolutionMs: 1, onsets: [], envelopeStepSec: 1, envelope: [] },
        groups,
        sections: [
            {
                id: 'sec-1',
                label: 'Neutral',
                role: 'steady',
                start: 0,
                end: 60,
                duration: 60,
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
            },
        ],
        similarity: { size: 12, matrix: [], novelty: Array(12).fill(0) },
        topology: { form: 'neutral', returnStrength: 0, contrastStrength: 0, confidence: 0 },
        cues: {
            recurrence: { detected: false, strength: 0, form: 'neutral', returnStrength: 0, confidence: 0 },
            pairedMotifs: { detected: false, periodOnsets: 0, halfPeriod: 0, meanMatch: 0, matchedGroups: 0, totalGroups: 0, confidence: 0 },
            recurrenceBreak: { detected: false, time: null, groupIndex: null, beforeMatch: 0, afterMatch: 0, confidence: 0 },
            energyPeak: { detected: false, time: null, start: null, end: null, groupIndex: null, drive: 0.5, prominence: 0, confidence: 0 },
            voiceSplit: { detected: false, start: null, end: null, strength: 0, confidence: 0 },
            sustainedCoda: { detected: false, start: null, end: null, duration: 0, confidence: 0 },
            silenceCuts: [],
        },
    };
}

// --- Plate sampler helper (vanishes identically when plateInfluence === 0) ---

export function createPlateSampler(plate, plateInfluence) {
    const alphaP = clamp(Number.isFinite(plateInfluence) ? plateInfluence : 0, 0, 1);
    const fn =
        plate && typeof plate.at === 'function'
            ? (u, v) => plate.at(clamp(u), clamp(v))
            : plate?.response && typeof plate.response.at === 'function'
              ? (u, v) => plate.response.at(clamp(u), clamp(v))
              : null;
    const active = alphaP > 1e-6 && fn !== null;
    return {
        active,
        alphaP,
        sample(u, v) {
            if (!active) return 0;
            const raw = fn(u, v);
            if (!Number.isFinite(raw)) return 0;
            return clamp(raw, -1, 1) * alphaP;
        },
        // Centered signed modulation in [-alphaP, +alphaP]
        signed(u, v) {
            if (!active) return 0;
            const raw = fn(u, v);
            if (!Number.isFinite(raw)) return 0;
            const centered = raw >= 0 && raw <= 1 ? (raw - 0.5) * 2 : clamp(raw, -1, 1);
            return clamp(centered, -1, 1) * alphaP;
        },
    };
}

// --- Musical feature extraction (strictly general, zero piece hardcoding) ---

export function extractMusicalContext(rawAnalysis, recipe) {
    const rules = recipe.rules;
    const alphaS = clamp(rules.sourceInfluence ?? 1, 0, 1);
    const useNeutral = alphaS <= 1e-6 || !rawAnalysis || rawAnalysis.source?.classification === 'neutral';

    let analysis = useNeutral ? neutralBaselineAnalysis() : rawAnalysis;
    if (!useNeutral && Array.isArray(recipe.sectionEdits) && recipe.sectionEdits.length > 0) {
        analysis = applySectionEdits(analysis, recipe.sectionEdits);
    }

    const groups = Array.isArray(analysis.groups) && analysis.groups.length > 0
        ? analysis.groups
        : neutralBaselineAnalysis().groups;
    const sections = Array.isArray(analysis.sections) ? analysis.sections : [];
    const onsets = Array.isArray(analysis.trace?.onsets) ? analysis.trace.onsets : [];
    const duration = Math.max(0.1, Number(analysis.source?.duration) || 60);
    const classification = analysis.source?.classification || 'neutral';
    const cues = analysis.cues || neutralBaselineAnalysis().cues;
    const topology = analysis.topology || { form: 'neutral', returnStrength: 0, contrastStrength: 0, confidence: 0 };
    const novelty = Array.isArray(analysis.similarity?.novelty) ? analysis.similarity.novelty : [];

    const w = (ruleKey) => (useNeutral ? 0 : rules[ruleKey] ? alphaS : 0);

    // Global onset centroid in [0, 1] for within-bay / primary timing sensitivity (1.024s vs 8.192s PCM WAV)
    let globalTimingU = 0.5;
    if (onsets.length > 0 && w('rhythm') > 0) {
        let num = 0;
        let den = 0;
        for (const o of onsets) {
            const wt = Math.max(0.05, Number.isFinite(o.drive) ? o.drive : 1);
            num += clamp(o.t / duration, 0, 1) * wt;
            den += wt;
        }
        if (den > 0) globalTimingU = mix(0.5, clamp(num / den, 0, 1), w('rhythm'));
    } else if (groups.length > 0 && w('rhythm') > 0) {
        const avgAcc = groups.reduce((s, g) => s + (g.accentOffset ?? 0.5), 0) / groups.length;
        globalTimingU = mix(0.5, clamp(avgAcc, 0, 1), w('rhythm'));
    }

    // Per-bay onset centroid u_i in [0, 1] given bay time span [t0, t1]
    function bayTimingU(t0, t1, fallbackAccent = 0.5) {
        if (w('rhythm') <= 0) return 0.5;
        const span = Math.max(1e-4, t1 - t0);
        let num = 0;
        let den = 0;
        for (const o of onsets) {
            if (o.t >= t0 - 1e-4 && o.t <= t1 + 1e-4) {
                const wt = Math.max(0.05, Number.isFinite(o.drive) ? o.drive : 1);
                num += clamp((o.t - t0) / span, 0, 1) * wt;
                den += wt;
            }
        }
        const rawU = den > 0 ? num / den : clamp(fallbackAccent ?? 0.5, 0, 1);
        return mix(0.5, rawU, w('rhythm'));
    }

    // Map bay index 0..bayCount-1 proportionally to groups[]
    function groupForBay(bayIdx, bayCount) {
        const gIdx = Math.min(groups.length - 1, Math.floor((bayIdx / Math.max(1, bayCount)) * groups.length));
        return groups[gIdx];
    }

    // Rule-gated architectural cues
    const isSilent = !useNeutral && classification === 'silent';
    const isSteady = !useNeutral && classification === 'steady';
    const isSingleEvent = !useNeutral && classification === 'single-event';
    const isUnpitched = !useNeutral && classification === 'unpitched';

    // Topology / return closure (A-B-A, strophic, or strong recurrence with sustained arrival; never A-A-B)
    const topoWeight = w('topology');
    const rawReturnStrength = Math.max(
        Number(topology.returnStrength) || 0,
        cues.recurrence?.detected ? Number(cues.recurrence.returnStrength ?? cues.recurrence.strength) || 0 : 0,
    );
    const effReturnStrength = topoWeight * rawReturnStrength;
    const strongRecurrenceArrival =
        Boolean(cues.recurrence?.detected) &&
        (Number(cues.recurrence?.strength) || 0) >= 0.65 &&
        Boolean(cues.sustainedCoda?.detected);
    const isReturning =
        !isSilent &&
        !isSingleEvent &&
        topoWeight > 0 &&
        topology.form !== 'A-A-B' &&
        (strongRecurrenceArrival || (effReturnStrength >= 0.45 && topology.form !== 'through-composed'));

    // Paired motifs
    const motifWeight = w('motifs');
    const pairedActive = !isSilent && !isSteady && !isSingleEvent && motifWeight > 0 && Boolean(cues.pairedMotifs?.detected) && (cues.pairedMotifs.meanMatch ?? 0) >= 0.55;

    // Recurrence break
    const breakCue = cues.recurrenceBreak || {};
    const breakActive = pairedActive && Boolean(breakCue.detected) && breakCue.groupIndex !== null && breakCue.groupIndex !== undefined;
    const breakFrac = breakActive ? clamp(breakCue.groupIndex / Math.max(1, groups.length - 1), 0, 1) : null;

    // Energy peak (at most ONE climax volume)
    const energyWeight = w('energy');
    const peakCue = cues.energyPeak || {};
    const peakProm = Number(peakCue.prominence) || 0;
    const peakDrive = Number(peakCue.drive) || 0.5;
    const peakActive =
        !isSilent &&
        !isSteady &&
        energyWeight > 0 &&
        Boolean(peakCue.detected) &&
        peakProm >= 0.15 &&
        peakCue.groupIndex !== null &&
        peakCue.groupIndex !== undefined;
    const peakFrac = peakActive ? clamp(peakCue.groupIndex / Math.max(1, groups.length - 1), 0, 1) : null;

    // Voice split or sustained structural contrast
    const phrasingWeight = w('phrasing');
    const splitCue = cues.voiceSplit || {};
    const splitStrength = Number(splitCue.strength) || 0;
    const contrastStrength = Number(topology.contrastStrength) || 0;
    const splitActive =
        !isSilent &&
        !isSteady &&
        !isSingleEvent &&
        phrasingWeight > 0 &&
        ((Boolean(splitCue.detected) && splitStrength >= 0.35) ||
            (contrastStrength >= 0.45 && groups.length >= 12));

    // Sustained coda & Chew's Spiral Array harmonic tension (strictly gated under recipe.rules.tonal)
    const tonalWeight = isUnpitched ? 0 : w('tonal');
    const codaCue = cues.sustainedCoda || {};
    const codaActive = !isSilent && tonalWeight > 0 && Boolean(codaCue.detected);
    const codaDuration = codaActive ? Number(codaCue.duration) || 3.0 : 0;

    const rawTonal = rawAnalysis?.tonal;
    const hasTonalCurves =
        !useNeutral &&
        !isSilent &&
        !isUnpitched &&
        tonalWeight > 0 &&
        rawTonal &&
        Array.isArray(rawTonal.tensileStrain) &&
        rawTonal.tensileStrain.length > 0 &&
        Array.isArray(rawTonal.cloudMomentum) &&
        Array.isArray(rawTonal.cloudDiameter);

    /** @type {number[]} */
    const strainCurve = hasTonalCurves ? rawTonal.tensileStrain : [];
    /** @type {number[]} */
    const momentumCurve = hasTonalCurves ? rawTonal.cloudMomentum : [];
    /** @type {number[]} */
    const diameterCurve = hasTonalCurves ? rawTonal.cloudDiameter : [];

    let meanStrain = 0;
    let maxStrain = 0;
    let maxStrainIdx = 0;
    let peakMomentum = 0;
    let peakMomentumIdx = 0;
    let meanDiameter = 0;
    if (hasTonalCurves) {
        let sSum = 0;
        let dSum = 0;
        for (let i = 0; i < strainCurve.length; i++) {
            const s = Number.isFinite(strainCurve[i]) ? strainCurve[i] : 0;
            const m = Number.isFinite(momentumCurve[i]) ? momentumCurve[i] : 0;
            const d = Number.isFinite(diameterCurve[i]) ? diameterCurve[i] : 0;
            sSum += s;
            dSum += d;
            if (s > maxStrain) {
                maxStrain = s;
                maxStrainIdx = i;
            }
            if (m > peakMomentum) {
                peakMomentum = m;
                peakMomentumIdx = i;
            }
        }
        meanStrain = sSum / strainCurve.length;
        meanDiameter = dSum / strainCurve.length;
    }

    const tonalActive = hasTonalCurves && (maxStrain > 1e-4 || peakMomentum > 1e-4 || meanDiameter > 1e-4);
    // Bounded ±12% modulation factors strictly gated by tonalWeight.
    // Higher tensileStrain compresses aperture reveal (+depth, -width); lower strain relaxes/opens.
    const revealDepthMod = tonalActive
        ? round(clamp(((meanStrain - 0.50) / 0.85) * 0.12 * tonalWeight, -0.12, 0.12), 4)
        : 0;
    // Cadence-driven threshold widening on cloudMomentum peaks (0..0.24 m, strictly safe for clearance/wall bounds).
    const thresholdWidenM = tonalActive && peakMomentum >= 0.25
        ? round(clamp(peakMomentum / 1.2, 0, 1) * 0.24 * tonalWeight, 3)
        : 0;
    // Lantern aperture flare on sustained tensileStrain (0..+12%).
    const lanternFlareFactor = tonalActive && meanStrain > 0.05
        ? round(clamp(meanStrain / 1.5, 0, 1) * 0.12 * tonalWeight, 4)
        : 0;

    /**
     * Per-bay bounded aperture compression factor in [-0.12, +0.12].
     * Negative values compress aperture width under high tensileStrain; positive relax under tonic stability.
     * @param {number} bayIdx
     * @param {number} bayCount
     * @returns {{ strain: number, momentum: number, diameter: number, apertureMod: number }}
     */
    function tonalForBay(bayIdx, bayCount) {
        if (!tonalActive || !strainCurve.length) {
            return { strain: 0, momentum: 0, diameter: 0, apertureMod: 0 };
        }
        const gIdx = Math.min(strainCurve.length - 1, Math.floor((bayIdx / Math.max(1, bayCount)) * strainCurve.length));
        const strain = Number.isFinite(strainCurve[gIdx]) ? strainCurve[gIdx] : meanStrain;
        const momentum = Number.isFinite(momentumCurve[gIdx]) ? momentumCurve[gIdx] : 0;
        const diameter = Number.isFinite(diameterCurve[gIdx]) ? diameterCurve[gIdx] : meanDiameter;
        const apertureMod = round(clamp(-((strain - 0.50) / 0.85) * 0.12 * tonalWeight, -0.12, 0.12), 4);
        return {
            strain: round(strain, 4),
            momentum: round(momentum, 4),
            diameter: round(diameter, 4),
            apertureMod,
        };
    }

    const tonalState = {
        active: tonalActive,
        weight: tonalWeight,
        keyName: tonalActive && rawTonal.key?.name ? String(rawTonal.key.name) : null,
        tensileStrain: strainCurve,
        cloudMomentum: momentumCurve,
        cloudDiameter: diameterCurve,
        meanStrain: round(meanStrain, 4),
        maxStrain: round(maxStrain, 4),
        maxStrainIdx,
        peakMomentum: round(peakMomentum, 4),
        peakMomentumIdx,
        meanDiameter: round(meanDiameter, 4),
        revealDepthMod,
        thresholdWidenM,
        lanternFlareFactor,
        forBay: tonalForBay,
    };

    // Mean metrics
    const meanRegister = groups.reduce((s, g) => s + (g.register ?? 0.5), 0) / groups.length;
    const meanSpread = groups.reduce((s, g) => s + (g.registerSpread ?? 0), 0) / groups.length;
    const meanSharpness = groups.reduce((s, g) => s + (g.sharpness ?? 0.5), 0) / groups.length;
    const meanDensity = groups.reduce((s, g) => s + (g.density ?? 0.5), 0) / groups.length;
    const meanSilence = groups.reduce((s, g) => s + (g.silenceRatio ?? 0), 0) / groups.length;
    const silenceCuts = Array.isArray(cues.silenceCuts) ? cues.silenceCuts : [];

    return {
        useNeutral,
        alphaS,
        analysis,
        groups,
        sections,
        onsets,
        duration,
        classification,
        cues,
        topology,
        novelty,
        w,
        globalTimingU,
        bayTimingU,
        groupForBay,
        isSilent,
        isSteady,
        isSingleEvent,
        isUnpitched,
        isReturning,
        effReturnStrength,
        pairedActive,
        breakActive,
        breakFrac,
        breakCue,
        peakActive,
        peakFrac,
        peakCue,
        peakDrive,
        peakProm,
        splitActive,
        splitStrength,
        splitCue,
        codaActive,
        codaDuration,
        codaCue,
        tonal: tonalState,
        meanRegister,
        meanSpread,
        meanSharpness,
        meanDensity,
        meanSilence,
        silenceCuts,
    };
}

// --- Sun direction helper ---

export function sunDirection(azimuthDeg = 102, altitudeDeg = 32) {
    const az = (azimuthDeg * Math.PI) / 180;
    const alt = (altitudeDeg * Math.PI) / 180;
    const cosAlt = Math.cos(alt);
    // Azimuth clockwise from North (-Z): 0° = -Z, 90° = +X, 102° = ESE (+X, +Z)
    return [
        round(Math.sin(az) * cosAlt, 4),
        round(Math.sin(alt), 4),
        round(-Math.cos(az) * cosAlt, 4),
    ];
}

// --- Camera yaw/pitch matching Three.js 'YXZ' convention ---

export function cameraAngles(pos, lookAt) {
    const dx = lookAt[0] - pos[0];
    const dy = lookAt[1] - pos[1];
    const dz = lookAt[2] - pos[2];
    const yaw = round(Math.atan2(-dx, -dz), 4);
    const pitch = round(Math.atan2(dy, Math.hypot(dx, dz) || 1e-6), 4);
    return { yaw, pitch };
}

export function polygonArea2D(poly) {
    let sum = 0;
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        sum += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(sum) * 0.5;
}

// --- Shared Semantic Model Builder & Solid Tessellator ---

export class ModelBuilder {
    constructor(proposalId, title, recipe, siteConfig) {
        this.proposalId = proposalId;
        this.title = title;
        this.recipe = recipe;
        this.materialMode = recipe.parameters?.materialMode || 'architectural';
        this.eyeHeight = recipe.parameters?.eyeHeight ?? 1.6;
        this.site = siteConfig;

        this.rooms = [];
        this.elements = [];
        this.openings = [];
        this.joints = [];
        this.floors = [];
        this.obstacles = [];
        this.routes = [];
        this.waypoints = [];
        this.sightlines = [];
        this.cameras = [];
        this.cells = [];
        this.portals = [];
        this.faces = [];
        this.provenance = [];
        this.members = [];
        this.sourceDefault = [0, 1.5, 0];
        this.listenerDefault = [0, 1.6, 4];
        this.rulesSummary = {};

        this._ids = new Set();
        this._roomZoneMap = new Map();
    }

    _uniqueId(id) {
        let out = id;
        let k = 2;
        while (this._ids.has(out)) {
            out = `${id}-${k++}`;
        }
        this._ids.add(out);
        return out;
    }

    _mat(m) {
        if (this.materialMode === 'plain-plaster' && m !== 'glazing_clear') return 'plain_plaster';
        return m;
    }

    addRoom({ id, name, beat = null, kind = 'interior', polygonXZ, floorY = 0, ceilingY = 3.4, sectionIds = [], groupRange = null }) {
        const uid = this._uniqueId(id);
        const area = polygonArea2D(polygonXZ);
        const h = ceilingY === null ? 6.0 : Math.max(0.5, ceilingY - floorY);
        const room = {
            id: uid,
            name,
            ...(beat ? { beat } : {}),
            kind,
            polygonXZ: polygonXZ.map(([x, z]) => [round(x), round(z)]),
            floorY: round(floorY),
            ceilingY: ceilingY === null ? null : round(ceilingY),
            clearVolumeM3: round(area * h, 2),
            sectionIds,
            ...(groupRange ? { groupRange } : {}),
        };
        this.rooms.push(room);
        this._roomZoneMap.set(uid, this.rooms.length - 1);
        return uid;
    }

    addBox({
        id,
        roomId = 'site',
        kind = 'wall',
        material = 'limestone_ashlar',
        cx,
        y0,
        cz,
        dx,
        dy,
        dz,
        rotationY = 0,
        slopeY = null,
        structuralRole = 'enclosure',
        acousticRole = 'wall',
        collision = false,
        openFraction = undefined,
    }) {
        const uid = this._uniqueId(id);
        const sdx = Math.max(0.01, dx);
        const sdy = Math.max(0.01, dy);
        const sdz = Math.max(0.01, dz);
        const mat = this._mat(material);
        const low = [round(cx - sdx / 2), round(y0), round(cz - sdz / 2)];
        const maxTop = slopeY ? Math.max(slopeY[0], slopeY[1]) : y0 + sdy;
        const high = [round(cx + sdx / 2), round(Math.max(y0 + sdy, maxTop)), round(cz + sdz / 2)];
        const solid = {
            shape: slopeY ? 'wedge' : 'box',
            origin: [round(cx), round(y0), round(cz)],
            size: [round(sdx), round(sdy), round(sdz)],
        };
        if (Math.abs(rotationY) > 1e-5) solid.rotationY = round(rotationY, 5);
        if (slopeY) solid.slopeY = [round(slopeY[0]), round(slopeY[1])];

        const el = {
            id: uid,
            roomId,
            kind,
            material: mat,
            solid,
            size: [round(sdx), round(sdy), round(sdz)],
            bounds: { low, high },
            structuralRole,
            acousticRole,
            collision: Boolean(collision),
            ...(openFraction !== undefined ? { openFraction: round(openFraction, 3) } : {}),
        };
        this.elements.push(el);

        if (collision) {
            this.obstacles.push({
                id: this._uniqueId(`obs-${uid}`),
                elementId: uid,
                kind: 'box',
                x: round(cx),
                z: round(cz),
                w: round(sdx),
                d: round(sdz),
                yMin: low[1],
                yMax: high[1],
                bounds: { low, high },
            });
        }

        if (structuralRole === 'primary-bearing' && ['pier', 'beam', 'truss', 'column'].includes(kind)) {
            this.members.push({
                id: uid,
                x: round(cx),
                y: round(y0),
                z: round(cz),
                height: round(sdy),
                width: round(sdx),
                depth: round(sdz),
                style: kind,
                material: mat,
            });
        }

        if (acousticRole && acousticRole !== 'none') {
            this._emitAcousticFacesForBox(uid, roomId, mat, acousticRole, low, high);
        }

        return uid;
    }

    _emitAcousticFacesForBox(elementId, roomId, material, role, low, high) {
        const [x0, y0, z0] = low;
        const [x1, y1, z1] = high;
        const zone = this._roomZoneMap.get(roomId) ?? 0;
        const pushFace = (p, n, area) => {
            if (area < 1e-4) return;
            const center = [
                round((p[0][0] + p[1][0] + p[2][0] + p[3][0]) * 0.25),
                round((p[0][1] + p[1][1] + p[2][1] + p[3][1]) * 0.25),
                round((p[0][2] + p[1][2] + p[2][2] + p[3][2]) * 0.25),
            ];
            this.faces.push({
                p: p.map((v) => [round(v[0]), round(v[1]), round(v[2])]),
                n,
                area: round(area, 4),
                m: material,
                role,
                center,
                zone,
                elementId,
            });
        };
        const dx = x1 - x0;
        const dy = y1 - y0;
        const dz = z1 - z0;
        if (role === 'floor') {
            pushFace([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [0, 1, 0], dx * dz);
        } else if (role === 'roof') {
            pushFace([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], dx * dz);
        } else {
            // Major vertical faces
            if (dx >= dz) {
                pushFace([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], dx * dy);
                pushFace([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], dx * dy);
            } else {
                pushFace([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], dz * dy);
                pushFace([[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]], [-1, 0, 0], dz * dy);
            }
        }
    }

    addOpening({
        id,
        hostElementId,
        kind = 'paired-aperture',
        bayIndex = undefined,
        pairSlot = null,
        sealed = false,
        center,
        width,
        height,
        sillY = 0,
        revealDepth = 0.65,
        normal = [0, 0, 1],
        glazed = false,
        glazingInset = 0.22,
        connectsRooms = ['exterior', 'exterior'],
    }) {
        const uid = this._uniqueId(id);
        this.openings.push({
            id: uid,
            hostElementId,
            elementId: hostElementId,
            kind,
            ...(bayIndex !== undefined ? { bayIndex } : {}),
            pairSlot,
            sealed: Boolean(sealed),
            center: center.map((v) => round(v)),
            width: round(Math.max(0.05, width)),
            height: round(Math.max(0.05, height)),
            sillY: round(sillY),
            revealDepth: round(revealDepth),
            normal: normal.map((v) => round(v)),
            glazed: Boolean(glazed),
            ...(glazed ? { glazingInset: round(glazingInset) } : {}),
            connectsRooms,
        });
        return uid;
    }

    addJoint({ id, code, name, elementIds, position, orientation = [0, 0, 1], materials, dimensionsMm }) {
        const uid = this._uniqueId(id);
        this.joints.push({
            id: uid,
            code,
            name,
            elementIds,
            position: position.map((v) => round(v)),
            orientation: orientation.map((v) => round(v)),
            materials: materials.map((m) => this._mat(m)),
            dimensionsMm,
        });
        return uid;
    }

    /**
     * @param {{
     *   id: string, roomId: string, x0: number, x1: number, z0: number, z1: number,
     *   elevationFn?: any, connects?: string[], clearHeight?: number,
     *   walkable?: boolean, exterior?: boolean,
     * }} opts
     */
    addFloor({
        id,
        roomId,
        x0,
        x1,
        z0,
        z1,
        elevationFn = { kind: 'flat', y: 0 },
        connects = [],
        clearHeight = 3.1,
        walkable = true,
        exterior = false,
    }) {
        const uid = this._uniqueId(id);
        const poly = [
            [round(x0), round(z0)],
            [round(x1), round(z0)],
            [round(x1), round(z1)],
            [round(x0), round(z1)],
        ];
        const elev =
            elevationFn.kind === 'flat'
                ? elevationFn.y
                : 0.5 * ((elevationFn.y0 ?? 0) + (elevationFn.y1 ?? 0));
        this.floors.push({
            id: uid,
            roomId,
            polygon: poly,
            polygonXZ: poly,
            bounds: [round(Math.min(x0, x1)), round(Math.max(x0, x1)), round(Math.min(z0, z1)), round(Math.max(z0, z1))],
            elevation: round(elev),
            elevationFn,
            connects,
            clearHeight: round(clearHeight),
            width: round(Math.min(Math.abs(x1 - x0), Math.abs(z1 - z0))),
            walkable: Boolean(walkable),
            exterior: Boolean(exterior),
        });
        return uid;
    }

    addRoute({ id, kind, name, waypoints }) {
        const rUid = this._uniqueId(id);
        const wpIds = [];
        let s = 0;
        for (let i = 0; i < waypoints.length; i++) {
            const w = waypoints[i];
            if (i > 0) {
                const prev = waypoints[i - 1];
                s += Math.hypot(w.x - prev.x, (w.y - prev.y) || 0, w.z - prev.z);
            }
            const nextPt = waypoints[Math.min(waypoints.length - 1, i + 1)];
            const look = w.lookAt || (i < waypoints.length - 1 ? [nextPt.x, nextPt.y, nextPt.z] : [w.x, w.y, w.z - 2]);
            const ang = w.yaw !== undefined && w.pitch !== undefined
                ? { yaw: round(w.yaw, 4), pitch: round(w.pitch, 4) }
                : cameraAngles([w.x, w.y, w.z], look);
            const wpUid = this._uniqueId(w.id || `${rUid}-wp-${String(i + 1).padStart(2, '0')}`);
            this.waypoints.push({
                id: wpUid,
                routeId: rUid,
                name: w.name || `Station ${i + 1}`,
                ...(w.beat ? { beat: w.beat } : {}),
                sMetres: round(s, 3),
                ...(w.timeSec !== undefined && w.timeSec !== null ? { timeSec: round(w.timeSec, 3) } : { timeSec: null }),
                x: round(w.x),
                y: round(w.y),
                z: round(w.z),
                position: [round(w.x), round(w.y), round(w.z)],
                eyeHeight: round(this.eyeHeight, 3),
                yaw: ang.yaw,
                pitch: ang.pitch,
                roomId: w.roomId,
                holdSec: round(w.holdSec ?? 0, 2),
            });
            wpIds.push(wpUid);
        }
        this.routes.push({
            id: rUid,
            kind,
            name,
            totalLengthM: round(s, 3),
            waypointIds: wpIds,
        });
        return rUid;
    }

    addSightline({ id, name, from, to, fromRoomId, targetElementId, throughOpeningIds = [], mustBeUnobstructed = true, mustBeOccludedBefore = undefined }) {
        const uid = this._uniqueId(id);
        this.sightlines.push({
            id: uid,
            name,
            from: from.map((v) => round(v)),
            to: to.map((v) => round(v)),
            fromRoomId,
            targetElementId,
            throughOpeningIds,
            mustBeUnobstructed: Boolean(mustBeUnobstructed),
            ...(mustBeOccludedBefore ? { mustBeOccludedBefore } : {}),
        });
        return uid;
    }

    addCamera({ id, label, beat = null, position, lookAt, fov = 56, lens = 'walk', purpose = '' }) {
        const uid = this._uniqueId(id);
        const { yaw, pitch } = cameraAngles(position, lookAt);
        this.cameras.push({
            id: uid,
            label,
            ...(beat ? { beat } : {}),
            position: position.map((v) => round(v)),
            lookAt: lookAt.map((v) => round(v)),
            yaw,
            pitch,
            fov,
            lens,
            purpose,
        });
        return uid;
    }

    addCell({ id, roomId, name, volumeM3, openSkyAreaM2 = 0, exterior = false, boundsXZ, floorY = 0, ceilingY = 3.4 }) {
        this.cells.push({
            id,
            roomId,
            name,
            volumeM3: round(Math.max(1, volumeM3), 2),
            openSkyAreaM2: round(Math.max(0, openSkyAreaM2), 2),
            exterior: Boolean(exterior),
            boundsXZ: boundsXZ.map((v) => round(v)),
            floorY: round(floorY),
            ceilingY: round(ceilingY),
        });
    }

    addPortal({ id, openingId = null, cellA, cellB, areaM2, transmission = 1.0 }) {
        this.portals.push({
            id,
            openingId,
            cellA,
            cellB,
            areaM2: round(Math.max(0.01, areaM2), 3),
            transmission: round(clamp(transmission, 0, 1), 3),
        });
    }

    addProvenance({
        id,
        rule,
        offSwitch = undefined,
        musicalFeature,
        timeIntervalSec = null,
        groupRange = null,
        elementIds,
        openingIds = [],
        parameter,
        baselineValue,
        computedValue,
        delta,
        confidence = 0,
        reason,
    }) {
        const entry = {
            id: id || `prov-${this.provenance.length + 1}`,
            rule,
            ...(offSwitch !== undefined ? { offSwitch } : {}),
            musicalFeature,
            timeIntervalSec,
            groupRange,
            elementIds,
            openingIds,
            parameter,
            baselineValue,
            computedValue,
            delta,
            confidence: round(clamp(confidence, 0, 1), 4),
            reason,
        };
        this.provenance.push(entry);
    }

    applyCuratorOverrides(overrides) {
        if (!Array.isArray(overrides) || !overrides.length) return;
        for (const ov of overrides) {
            if (!ov || !ov.enabled) continue;
            const el = this.elements.find((e) => e.id === ov.targetId);
            if (el) {
                const prev = el[ov.property] ?? el.solid?.[ov.property];
                if (ov.property === 'material' && typeof ov.value === 'string') {
                    el.material = this._mat(ov.value);
                } else if (ov.property === 'height' && typeof ov.value === 'number' && ov.value > 0.1) {
                    el.solid.size[1] = round(ov.value);
                    el.size[1] = round(ov.value);
                    el.bounds.high[1] = round(el.bounds.low[1] + ov.value);
                }
                this.addProvenance({
                    id: `prov-ov-${ov.id}`,
                    rule: 'curator-override',
                    musicalFeature: 'recipe.curatorOverrides',
                    elementIds: [el.id],
                    parameter: ov.property,
                    baselineValue: prev ?? 'default',
                    computedValue: ov.value,
                    delta: String(ov.value),
                    confidence: 1,
                    reason: `Curator override: ${ov.reason}`,
                });
            }
        }
    }

    finalize(analysis, recipe) {
        this.applyCuratorOverrides(recipe.curatorOverrides);

        // Tessellate elements[] into outward-facing non-indexed XYZ Float32Array buffers
        const matLists = {};
        const meshGroups = [];
        const low = [Infinity, Infinity, Infinity];
        const high = [-Infinity, -Infinity, -Infinity];

        const pushTri = (arr, a, b, c) => {
            arr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
            for (const p of [a, b, c]) {
                for (let k = 0; k < 3; k++) {
                    if (p[k] < low[k]) low[k] = p[k];
                    if (p[k] > high[k]) high[k] = p[k];
                }
            }
        };

        const pushQuad = (arr, a, b, c, d) => {
            pushTri(arr, a, b, c);
            pushTri(arr, a, c, d);
        };

        for (const el of this.elements) {
            const mat = el.material;
            const arr = (matLists[mat] ??= []);
            const triStart = arr.length / 9;
            const [cx, y0, cz] = el.solid.origin;
            const [dx, dy, dz] = el.solid.size;
            const rot = el.solid.rotationY || 0;
            const cosR = Math.cos(rot);
            const sinR = Math.sin(rot);
            const hx = dx * 0.5;
            const hz = dz * 0.5;
            const yTopA = el.solid.slopeY ? el.solid.slopeY[0] : y0 + dy;
            const yTopB = el.solid.slopeY ? el.solid.slopeY[1] : y0 + dy;

            const xf = (lx, y, lz) => [
                cx + lx * cosR + lz * sinR,
                y,
                cz - lx * sinR + lz * cosR,
            ];

            // 8 corners: bottom (b0..b3), top (t0..t3)
            const b0 = xf(-hx, y0, -hz);
            const b1 = xf(hx, y0, -hz);
            const b2 = xf(hx, y0, hz);
            const b3 = xf(-hx, y0, hz);
            const t0 = xf(-hx, yTopA, -hz);
            const t1 = xf(hx, yTopB, -hz);
            const t2 = xf(hx, yTopB, hz);
            const t3 = xf(-hx, yTopA, hz);

            // Outward-facing CCW winding
            pushQuad(arr, t0, t3, t2, t1); // +Y top
            pushQuad(arr, b0, b1, b2, b3); // -Y bottom
            pushQuad(arr, b3, b2, t2, t3); // +Z south
            pushQuad(arr, b1, b0, t0, t1); // -Z north
            pushQuad(arr, b2, b1, t1, t2); // +X east
            pushQuad(arr, b0, b3, t3, t0); // -X west

            const triCount = arr.length / 9 - triStart;
            meshGroups.push({
                name: el.id,
                elementId: el.id,
                roomId: el.roomId,
                role: el.structuralRole,
                material: mat,
                triStart,
                triCount,
            });
        }

        const buffers = {};
        for (const [m, arr] of Object.entries(matLists)) {
            buffers[m] = new Float32Array(arr);
        }

        const bounds = {
            low: low.map((v) => round(v, 4)),
            high: high.map((v) => round(v, 4)),
            size: high.map((v, i) => round(v - low[i], 4)),
        };

        const modelCore = {
            schema: SCHEMA_V2,
            proposalId: this.proposalId,
            title: this.title,
            units: CANONICAL_UNITS,
            bounds,
            site: this.site,
            rooms: this.rooms,
            elements: this.elements,
            openings: this.openings,
            joints: this.joints,
            circulation: {
                eyeHeight: round(this.eyeHeight, 3),
                capsuleRadius: 0.24,
                minClearWidth: 0.9,
                minHeadroom: 2.1,
                floors: this.floors,
                obstacles: this.obstacles,
                routes: this.routes,
                waypoints: this.waypoints,
            },
            sightlines: this.sightlines,
            cameras: this.cameras,
            acoustics: {
                cells: this.cells,
                portals: this.portals,
                faces: this.faces,
                sourceDefault: this.sourceDefault.map((v) => round(v)),
                listenerDefault: this.listenerDefault.map((v) => round(v)),
            },
            provenance: this.provenance,
            meshGroups,
            members: this.members,
            rules: {
                family: this.proposalId,
                kind: this.title,
                description: this.rulesSummary.description || this.title,
                summary: this.rulesSummary,
            },
        };

        const revisionId = 'mdl-' + contentHash({
            proposalId: this.proposalId,
            bounds,
            elements: this.elements.length,
            openings: this.openings.map((o) => [o.id, o.center, o.sealed]),
            provenance: this.provenance.map((p) => [p.id, p.computedValue]),
            recipe,
            sourceClass: analysis?.source?.classification || 'neutral',
        }).slice(0, 16);

        return {
            ...modelCore,
            revisionId,
            buffers,
        };
    }
}

/**
 * Emit a semantic reflecting water basin with recessed honed-limestone curbs,
 * a `water-basin` element on the `water_basin` material, an acoustic floor face,
 * and `water` rule provenance (`offSwitch: 'water'`).
 *
 * @param {ModelBuilder} mb
 * @param {{
 *   id?: string,
 *   roomId: string,
 *   cx: number,
 *   cz: number,
 *   dx: number,
 *   dz: number,
 *   yBase?: number,
 *   waterTopY?: number,
 *   curbHeight?: number,
 *   curbThickness?: number,
 *   waterMode?: string,
 *   provenanceId?: string,
 *   reason?: string,
 * }} opts
 */
export function addReflectingBasin(mb, opts) {
    const id = opts.id || 'el-reflecting-basin';
    const roomId = opts.roomId;
    const cx = round(opts.cx, 3);
    const cz = round(opts.cz, 3);
    const dx = round(Math.max(0.8, opts.dx), 3);
    const dz = round(Math.max(0.8, opts.dz), 3);
    const yBase = round(opts.yBase ?? -0.18, 3);
    const waterTopY = round(opts.waterTopY ?? -0.04, 3);
    const basinDepth = round(Math.max(0.06, waterTopY - yBase), 3);
    const curbThickness = round(opts.curbThickness ?? 0.22, 3);
    const curbTopY = round(waterTopY + (opts.curbHeight ?? 0.06), 3);
    const curbDy = round(Math.max(0.08, curbTopY - yBase), 3);
    const waterMode = opts.waterMode ?? 'auto';

    const halfX = dx * 0.5;
    const halfZ = dz * 0.5;
    const outerX = round(dx + curbThickness * 2, 3);

    // 4 recessed honed-limestone curbs framing the reflecting basin (non-colliding so paths stay unobstructed)
    const curbN = mb.addBox({
        id: `${id}-curb-n`,
        roomId,
        kind: 'sill',
        material: 'limestone_honed',
        cx,
        y0: yBase,
        cz: round(cz - halfZ - curbThickness * 0.5, 3),
        dx: outerX,
        dy: curbDy,
        dz: curbThickness,
        structuralRole: 'site',
        acousticRole: 'none',
        collision: false,
    });
    const curbS = mb.addBox({
        id: `${id}-curb-s`,
        roomId,
        kind: 'sill',
        material: 'limestone_honed',
        cx,
        y0: yBase,
        cz: round(cz + halfZ + curbThickness * 0.5, 3),
        dx: outerX,
        dy: curbDy,
        dz: curbThickness,
        structuralRole: 'site',
        acousticRole: 'none',
        collision: false,
    });
    const curbW = mb.addBox({
        id: `${id}-curb-w`,
        roomId,
        kind: 'sill',
        material: 'limestone_honed',
        cx: round(cx - halfX - curbThickness * 0.5, 3),
        y0: yBase,
        cz,
        dx: curbThickness,
        dy: curbDy,
        dz,
        structuralRole: 'site',
        acousticRole: 'none',
        collision: false,
    });
    const curbE = mb.addBox({
        id: `${id}-curb-e`,
        roomId,
        kind: 'sill',
        material: 'limestone_honed',
        cx: round(cx + halfX + curbThickness * 0.5, 3),
        y0: yBase,
        cz,
        dx: curbThickness,
        dy: curbDy,
        dz,
        structuralRole: 'site',
        acousticRole: 'none',
        collision: false,
    });

    // Semantic water basin element (emits specular acoustic floor face via acousticRole: 'floor')
    const basinId = mb.addBox({
        id,
        roomId,
        kind: 'water-basin',
        material: 'water_basin',
        cx,
        y0: yBase,
        cz,
        dx,
        dy: basinDepth,
        dz,
        structuralRole: 'site',
        acousticRole: 'floor',
        collision: false,
    });
    const basinEl = mb.elements.find((e) => e.id === basinId);
    if (basinEl) {
        basinEl.basinDepth = basinDepth;
    }

    const curbIds = [curbN, curbS, curbW, curbE];
    mb.addProvenance({
        id: opts.provenanceId || `prov-${id}`,
        rule: 'water',
        offSwitch: 'water',
        musicalFeature: 'rules.water',
        elementIds: [basinId, ...curbIds],
        parameter: 'waterBasin',
        baselineValue: 'off',
        computedValue: waterMode,
        delta: round(dx * dz, 2),
        confidence: 1,
        reason:
            opts.reason ||
            `Reflecting water rule (${waterMode}) places a ${dx}x${dz} m still water basin framed by recessed honed-limestone curbs.`,
    });

    return { basinId, curbIds };
}
