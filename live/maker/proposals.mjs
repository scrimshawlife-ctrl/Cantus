// Generative Architectural Geometry & Spatial Organization Engine for Cantus (cantus/architecture/2).
// Implements three genuinely distinct architectural proposals driven strictly by MusicalAnalysis + Recipe + Plate:
//   - Proposal A: 'returning-court'   (Flagship: 36x30m ambulatory, 24x18m planted court, 6 spatial beats)
//   - Proposal B: 'branching-hall'    (Counterpoint: twin asymmetric timber frames, bridges, king-post truss hall)
//   - Proposal C: 'excavated-terrace' (Geological: sloped earth cut, 1:16 ramp, stepped chambers & transverse sky courts)
//
// ZERO piece/composer/filename hardcoding: every geometric decision emerges from MusicalAnalysis + Recipe + Plate.

import {
    CANONICAL_UNITS,
    SCHEMA_V2,
    contentHash,
    defaultRecipe,
    normalizeProposalId,
    validateRecipe,
} from './schema.mjs';
import { applySectionEdits } from './analysis.mjs';
import { stratumOffsets } from './building.mjs';

export const PROPOSAL_IDS = Object.freeze([
    'returning-court',
    'branching-hall',
    'excavated-terrace',
]);

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const mix = (a, b, t) => a + (b - a) * t;
const round = (x, d = 4) => {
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

function neutralBaselineAnalysis() {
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

function createPlateSampler(plate, plateInfluence) {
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

function extractMusicalContext(rawAnalysis, recipe) {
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

    // Sustained coda
    const tonalWeight = isUnpitched ? 0 : w('tonal');
    const codaCue = cues.sustainedCoda || {};
    const codaActive = !isSilent && tonalWeight > 0 && Boolean(codaCue.detected);
    const codaDuration = codaActive ? Number(codaCue.duration) || 3.0 : 0;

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
        meanRegister,
        meanSpread,
        meanSharpness,
        meanDensity,
        meanSilence,
        silenceCuts,
    };
}

// --- Sun direction helper ---

function sunDirection(azimuthDeg = 102, altitudeDeg = 32) {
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

function cameraAngles(pos, lookAt) {
    const dx = lookAt[0] - pos[0];
    const dy = lookAt[1] - pos[1];
    const dz = lookAt[2] - pos[2];
    const yaw = round(Math.atan2(-dx, -dz), 4);
    const pitch = round(Math.atan2(dy, Math.hypot(dx, dz) || 1e-6), 4);
    return { yaw, pitch };
}

function polygonArea2D(poly) {
    let sum = 0;
    for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        sum += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(sum) * 0.5;
}

// --- Shared Semantic Model Builder & Solid Tessellator ---

class ModelBuilder {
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

// ============================================================================
// PROPOSAL A — THE RETURNING COURT (Flagship)
// ============================================================================

function buildReturningCourt(ctx, recipe, plate) {
    const coverage = ctx.analysis.strata?.coverage ?? 0;
    const strata = stratumOffsets(ctx.analysis.strata, ctx.w('register') * coverage);
    const plinthDepth = round(0.56 + strata.plinth, 3);
    const spanScale = (recipe.parameters?.span ?? 36) / 36;
    const sunAz = recipe.parameters?.sunAzimuthDeg ?? 102;
    const sunAlt = recipe.parameters?.sunAltitudeDeg ?? 32;

    const site = {
        extent: [-40, 40, -36, 36],
        compassNorth: [0, 0, -1],
        sun: { azimuthDeg: sunAz, altitudeDeg: sunAlt, direction: sunDirection(sunAz, sunAlt) },
        groundProfile: { kind: 'plinth-level', datumY: 0, minY: round(-0.04 - plinthDepth, 3), maxY: 0 },
        perimeterDrainage: [
            { id: 'drain-s', box: { low: [-20.0, -0.42, 16.4], high: [20.0, -0.34, 17.0] }, material: 'court_gravel' },
            { id: 'drain-n', box: { low: [-20.0, -0.42, -18.4], high: [20.0, -0.34, -17.8] }, material: 'court_gravel' },
            { id: 'drain-e', box: { low: [19.4, -0.42, -18.4], high: [20.0, -0.34, 17.0] }, material: 'court_gravel' },
            { id: 'drain-w', box: { low: [-20.0, -0.42, -18.4], high: [-19.4, -0.34, 17.0] }, material: 'court_gravel' },
        ],
        horizonFeatures: [
            { id: 'berm-north', kind: 'berm', box: { low: [-38, -0.6, -35], high: [38, 1.6, -31] }, material: 'court_earth' },
            { id: 'berm-west', kind: 'berm', box: { low: [-39, -0.6, -32], high: [-35, 1.5, 28] }, material: 'court_earth' },
            { id: 'garden-wall-s', kind: 'garden-wall', box: { low: [-28, -0.6, 28], high: [-12, 0.3, 28.5] }, material: 'limestone_ashlar' },
            { id: 'court-tree-1', kind: 'tree', box: { low: [-7.1, -0.18, -4.1], high: [-4.9, 4.4, -1.9] }, material: 'foliage' },
            { id: 'court-tree-2', kind: 'tree', box: { low: [3.9, -0.18, 0.9], high: [6.1, 4.8, 3.1] }, material: 'foliage' },
            { id: 'court-tree-3', kind: 'tree', box: { low: [5.9, -0.18, -5.1], high: [8.1, 4.2, -2.9] }, material: 'foliage' },
            { id: 'court-tree-4', kind: 'tree', box: { low: [-5.1, -0.18, 2.9], high: [-2.9, 4.6, 5.1] }, material: 'foliage' },
        ],
    };

    const mb = new ModelBuilder('returning-court', 'The Returning Court', recipe, site);

    // Architectural decisions from MusicalAnalysis + Recipe
    const isSilent = ctx.isSilent;
    const baseParapetY = isSilent ? 2.6 : 4.2;
    const baseSoffitY = isSilent ? 2.4 : 3.1;
    const northSplitActive = ctx.splitActive;
    const northBrightCeilingY = northSplitActive
        ? round(clamp(3.8 + 1.0 * Math.max(0.6, ctx.meanSpread), 3.8, 4.8), 2)
        : isSilent
          ? 2.4
          : 3.4;
    const northDarkCeilingY = 2.55;

    // Lantern climax: at most ONE exceptional volume, located by peakFrac (u < 0.5 relocates out of West wing!)
    const lanternActive = ctx.peakActive;
    const lanternWing = !lanternActive
        ? 'none'
        : ctx.peakFrac >= 0.55
          ? 'west'
          : ctx.peakFrac < 0.45
            ? 'east'
            : 'north';
    const baseLanternHeight = lanternActive
        ? round(clamp(5.5 + 6.0 * (0.55 * ctx.peakDrive + 0.45 * Math.min(1, ctx.peakProm / 0.30)), 6.0, 12.2), 2)
        : baseSoffitY;
    const lanternHeight = round(baseLanternHeight + (lanternActive ? strata.lantern : 0), 3);

    // Recurrence break bay (bay index 0..31, mapped from breakFrac; Bay 30/31 -> West wing for late break)
    const breakActive = ctx.breakActive;
    const breakBayIdx = breakActive ? Math.min(31, Math.max(2, Math.round(ctx.breakFrac * 31))) : -1;

    // Return loop closure (A-B-A / returning vs A-A-B / through-composed / neutral)
    const closedReturn = ctx.isReturning;
    const codaCeilingY = ctx.codaActive ? 3.6 : 3.2;

    // Timbre acoustic slat open fraction
    const slatOpenFraction = round(0.18 + 0.24 * mix(0.333, ctx.meanSharpness, ctx.w('timbre')), 3);

    // Within-bay & primary timing offset (1.024s vs 8.192s PCM WAV moves fin/clerestory >= 0.25m!)
    const primaryTimingOffsetX = round((ctx.globalTimingU - 0.5) * 4.8 * spanScale, 3);
    const primaryClerestoryX = round(-6.0 + primaryTimingOffsetX, 3);

    // Plate modulation (strictly 0 when plateInfluence === 0)
    const plateSoffitCamber = round(plate.signed(0.5, 0.5) * 0.22, 3);
    const plateStepShift = round(plate.signed(0.35, 0.65) * 0.30, 3);

    // --- 1. Rooms ---
    const rmForecourt = mb.addRoom({
        id: 'rm-forecourt',
        name: 'South Approach Forecourt',
        beat: '01-entry',
        kind: 'terrace',
        polygonXZ: [[-19.4, 15.0], [19.4, 15.0], [19.4, 28.0], [-19.4, 28.0]],
        floorY: -0.02,
        ceilingY: null,
    });
    const rmEntry = mb.addRoom({
        id: 'rm-entry-south',
        name: 'Entry Vestibule & South Gallery',
        beat: '01-entry',
        kind: 'interior',
        polygonXZ: [[-11.55, 9.45], [17.55, 9.45], [17.55, 14.55], [-11.55, 14.55]],
        floorY: 0,
        ceilingY: baseSoffitY + plateSoffitCamber,
        sectionIds: ctx.sections.slice(0, 1).map((s) => s.id),
    });
    const rmEast = mb.addRoom({
        id: 'rm-east-gallery',
        name: 'East Paired Gallery & Quiet Pocket',
        beat: '02-pair',
        kind: 'interior',
        polygonXZ: [[12.45, -14.55], [17.55, -14.55], [17.55, 14.55], [12.45, 14.55]],
        floorY: 0,
        ceilingY: lanternWing === 'east' ? lanternHeight : baseSoffitY + 0.15,
    });
    const rmNorthBright = mb.addRoom({
        id: 'rm-north-bright',
        name: northSplitActive ? 'North Split — Bright Court Gallery' : 'North Gallery',
        beat: '03-crossing',
        kind: 'interior',
        polygonXZ: [[-12.45, northSplitActive ? -11.6 : -14.55], [12.45, northSplitActive ? -11.6 : -14.55], [12.45, -9.45], [-12.45, -9.45]],
        floorY: 0,
        ceilingY: northBrightCeilingY,
    });
    const rmNorthDark = northSplitActive
        ? mb.addRoom({
              id: 'rm-north-dark',
              name: 'North Split — Shaded North Passage',
              beat: '03-crossing',
              kind: 'interior',
              polygonXZ: [[-9.0, -16.05], [9.0, -16.05], [9.0, -14.2], [-9.0, -14.2]],
              floorY: 0,
              ceilingY: northDarkCeilingY,
          })
        : null;
    const rmLantern = mb.addRoom({
        id: 'rm-west-lantern',
        name: lanternWing === 'west' ? 'West Lantern Chamber' : 'West North Gallery',
        beat: '04-lantern',
        kind: 'interior',
        polygonXZ: [[-17.55, -14.55], [-12.45, -14.55], [-12.45, 1.5], [-17.55, 1.5]],
        floorY: 0,
        ceilingY: lanternWing === 'west' ? lanternHeight : baseSoffitY + 0.2,
    });
    const rmWestBreak = mb.addRoom({
        id: 'rm-west-break',
        name: breakActive ? 'West Settling & Missing-Pair Bay' : 'West South Gallery',
        beat: '05-break',
        kind: 'interior',
        polygonXZ: [[-17.55, 1.5], [-12.45, 1.5], [-12.45, 9.45], [-17.55, 9.45]],
        floorY: 0,
        ceilingY: baseSoffitY,
    });
    const rmReturn = mb.addRoom({
        id: 'rm-return',
        name: closedReturn ? 'Terminal Return & Resting Room' : 'South-West Open Loggia',
        beat: '06-return',
        kind: closedReturn ? 'interior' : 'covered-exterior',
        polygonXZ: [[-17.55, 9.45], [-12.45, 9.45], [-12.45, 14.55], [-17.55, 14.55]],
        floorY: 0,
        ceilingY: codaCeilingY,
    });
    const rmCourt = mb.addRoom({
        id: 'rm-court',
        name: 'Central Planted Courtyard',
        kind: 'open-court',
        polygonXZ: [[-12.0, -9.0], [12.0, -9.0], [12.0, 9.0], [-12.0, 9.0]],
        floorY: -0.18,
        ceilingY: null,
    });

    // --- 2. Ground, Plinth, Approach Ramp, Horizon Berms & Courtyard Landscape ---
    mb.addBox({
        id: 'el-site-ground',
        roomId: 'site',
        kind: 'earth-mass',
        material: 'court_earth',
        cx: 0, y0: -1.4, cz: 0, dx: 80, dy: 0.8, dz: 72,
        structuralRole: 'site', acousticRole: 'none', collision: false,
    });
    mb.addBox({
        id: 'el-plinth',
        roomId: rmForecourt,
        kind: 'slab',
        material: 'limestone_honed',
        cx: 0, y0: site.groundProfile.minY, cz: -0.7, dx: 38.8, dy: plinthDepth, dz: 34.2,
        structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false,
    });
    // Non-overlapping wing floor slabs (Y = -0.04..0.00) framing the recessed courtyard without coplanar faces
    mb.addBox({
        id: 'el-interior-floor-s',
        roomId: rmEntry,
        kind: 'slab',
        material: 'limestone_honed',
        cx: 0, y0: -0.04, cz: 12.0, dx: 35.1, dy: 0.04, dz: 5.1,
        structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false,
    });
    mb.addBox({
        id: 'el-interior-floor-n',
        roomId: rmNorthBright,
        kind: 'slab',
        material: 'limestone_honed',
        cx: 0, y0: -0.04, cz: northSplitActive ? -12.75 : -12.0, dx: 35.1, dy: 0.04, dz: northSplitActive ? 6.6 : 5.1,
        structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false,
    });
    mb.addBox({
        id: 'el-interior-floor-e',
        roomId: rmEast,
        kind: 'slab',
        material: 'limestone_honed',
        cx: 15.0, y0: -0.04, cz: 0, dx: 5.1, dy: 0.04, dz: 18.9,
        structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false,
    });
    mb.addBox({
        id: 'el-interior-floor-w',
        roomId: rmLantern,
        kind: 'slab',
        material: 'limestone_honed',
        cx: -15.0, y0: -0.04, cz: 0, dx: 5.1, dy: 0.04, dz: 18.9,
        structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false,
    });
    // Approach 1:20 ramp from South (Z = 27.0 -> 16.4, Y = -0.60 -> -0.04) + broad flanking approach steps (T-05)
    mb.addBox({
        id: 'el-approach-ramp',
        roomId: rmForecourt,
        kind: 'ramp',
        material: 'limestone_honed',
        cx: -9.0, y0: -0.60, cz: 21.7, dx: 3.2, dy: 0.56, dz: 10.6,
        slopeY: [-0.04, -0.60],
        structuralRole: 'site', acousticRole: 'floor', collision: false,
    });
    for (let s = 0; s < 4; s++) {
        const stepH = 0.14 * (4 - s);
        mb.addBox({
            id: `el-approach-step-${s + 1}`,
            roomId: rmForecourt,
            kind: 'stair',
            material: 'limestone_honed',
            cx: -4.6, y0: -0.60, cz: 16.6 + s * 0.42, dx: 5.2, dy: stepH, dz: 0.40,
            structuralRole: 'site', acousticRole: 'riser', collision: false,
        });
    }
    // SW exit return terrace
    mb.addBox({
        id: 'el-sw-terrace',
        roomId: rmForecourt,
        kind: 'slab',
        material: 'limestone_honed',
        cx: -13.0, y0: -0.60, cz: 18.6, dx: 11.0, dy: 0.54, dz: 4.4,
        structuralRole: 'site', acousticRole: 'floor', collision: false,
    });
    // Planted courtyard earth bed, gravel walks & stepping stones (recessed cleanly below plinth)
    mb.addBox({
        id: 'el-court-earth',
        roomId: rmCourt,
        kind: 'earth-mass',
        material: 'court_earth',
        cx: 0, y0: -0.58, cz: 0, dx: 23.6, dy: 0.40, dz: 17.6,
        structuralRole: 'site', acousticRole: 'floor', collision: false,
    });
    mb.addBox({
        id: 'el-court-gravel-walk',
        roomId: rmCourt,
        kind: 'slab',
        material: 'court_gravel',
        cx: 0, y0: -0.18, cz: 0, dx: 22.0, dy: 0.05, dz: 2.2,
        structuralRole: 'site', acousticRole: 'floor', collision: false,
    });
    for (let i = 0; i < 5; i++) {
        const sx = -8 + i * 4 + plateStepShift;
        mb.addBox({
            id: `el-court-step-${i + 1}`,
            roomId: rmCourt,
            kind: 'slab',
            material: 'limestone_honed',
            cx: sx, y0: -0.18, cz: 4.5, dx: 1.4, dy: 0.10, dz: 0.9,
            structuralRole: 'site', acousticRole: 'none', collision: false,
        });
    }
    // Low honed-limestone planter curbs framing the 4 architectural courtyard trees (canopies emitted by craft.mjs via site.horizonFeatures)
    const treeCoords = [[-6, -3], [5, 2], [7, -4], [-4, 4]];
    treeCoords.forEach(([tx, tz], idx) => {
        mb.addBox({
            id: `el-court-planter-curb-${idx + 1}`,
            roomId: rmCourt,
            kind: 'sill',
            material: 'limestone_honed',
            cx: tx, y0: -0.18, cz: tz, dx: 1.85, dy: 0.22, dz: 1.85,
            structuralRole: 'site', acousticRole: 'none', collision: true,
        });
    });
    // Horizon berms (North & West)
    mb.addBox({
        id: 'el-berm-north',
        roomId: 'site',
        kind: 'earth-mass',
        material: 'court_earth',
        cx: 0, y0: -0.6, cz: -33.0, dx: 76, dy: 2.1, dz: 4.0,
        structuralRole: 'site', acousticRole: 'none', collision: false,
    });
    mb.addBox({
        id: 'el-berm-west',
        roomId: 'site',
        kind: 'earth-mass',
        material: 'court_earth',
        cx: -37.0, y0: -0.6, cz: -2.0, dx: 4.0, dy: 2.0, dz: 60,
        structuralRole: 'site', acousticRole: 'none', collision: false,
    });

    // --- 3. Outer Perimeter Bearing Walls (full 0.45 m thickness, real voids for doors & light cuts) ---
    // South outer wall (Z = 14.55..15.00, cx spans -18..+18)
    // Segments around SW exit [-16.10..-14.50], Entry doorway [-9.90..-8.10], Narrow light cut [-7.85..-7.55]
    const elWallSouthSW = mb.addBox({
        id: 'el-wall-s-sw-corner',
        roomId: rmReturn,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: -17.05, y0: 0, cz: 14.775, dx: 1.90, dy: baseParapetY, dz: 0.45,
        structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
    });
    if (closedReturn) {
        // SW exit lintel above doorway (Y = 2.65..baseParapetY)
        mb.addBox({
            id: 'el-wall-s-sw-lintel',
            roomId: rmReturn,
            kind: 'beam',
            material: 'limestone_ashlar',
            cx: -15.30, y0: 2.65, cz: 14.775, dx: 1.60, dy: Math.max(0.4, baseParapetY - 2.65), dz: 0.45,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        mb.addBox({
            id: 'el-wall-s-mid-w',
            roomId: rmReturn,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: -12.20, y0: 0, cz: 14.775, dx: 4.60, dy: baseParapetY, dz: 0.45,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
    } else {
        // Open SW loggia with continuous overhead fascia beam & grounded bearing piers (weather-tight, zero floating wall)
        mb.addBox({
            id: 'el-wall-s-sw-lintel',
            roomId: rmReturn,
            kind: 'beam',
            material: 'limestone_ashlar',
            cx: -13.00, y0: 2.65, cz: 14.775, dx: 6.20, dy: Math.max(0.4, baseParapetY - 2.65), dz: 0.45,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        mb.addBox({
            id: 'el-pier-sw-loggia-w',
            roomId: rmReturn,
            kind: 'pier',
            material: 'limestone_ashlar',
            cx: -14.20, y0: 0, cz: 14.775, dx: 0.60, dy: 2.65, dz: 0.60,
            structuralRole: 'primary-bearing', acousticRole: 'column', collision: true,
        });
        mb.addBox({
            id: 'el-pier-sw-loggia',
            roomId: rmReturn,
            kind: 'pier',
            material: 'limestone_ashlar',
            cx: -11.80, y0: 0, cz: 14.775, dx: 0.60, dy: 2.65, dz: 0.60,
            structuralRole: 'primary-bearing', acousticRole: 'column', collision: true,
        });
    }
    const opSwExit = mb.addOpening({
        id: 'op-sw-exit',
        hostElementId: elWallSouthSW,
        kind: 'doorway',
        center: [-15.30, 1.325, 14.775],
        width: 1.60,
        height: 2.65,
        sillY: 0,
        revealDepth: 0.45,
        normal: [0, 0, 1],
        glazed: false,
        connectsRooms: [rmReturn, rmForecourt],
    });

    // Entry doorway lintel [-9.90..-8.10], Y = 2.60..3.50 (low mineral recess below 4.20m parapet)
    const elWallSouthEntry = mb.addBox({
        id: 'el-wall-s-entry-lintel',
        roomId: rmEntry,
        kind: 'beam',
        material: 'limestone_ashlar',
        cx: -9.0, y0: 2.60, cz: 14.775, dx: 1.80, dy: 0.90, dz: 0.45,
        structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
    });
    const opEntryDoor = mb.addOpening({
        id: 'op-entry-door',
        hostElementId: elWallSouthEntry,
        kind: 'doorway',
        center: [-9.0, 1.30, 14.775],
        width: 1.80,
        height: 2.60,
        sillY: 0,
        revealDepth: 0.45,
        normal: [0, 0, 1],
        glazed: false,
        connectsRooms: [rmForecourt, rmEntry],
    });
    // Narrow stone jamb between entry door (-8.10) and vertical light cut (-7.85)
    const elEntryJambE = mb.addBox({
        id: 'el-wall-s-entry-jamb-e',
        roomId: rmEntry,
        kind: 'pier',
        material: 'limestone_ashlar',
        cx: -7.975, y0: 0, cz: 14.775, dx: 0.25, dy: baseParapetY, dz: 0.45,
        structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
    });
    // Narrow vertical light cut [-7.85..-7.55], Y = 0.25..3.10
    const opEntryCut = mb.addOpening({
        id: 'op-entry-light-cut',
        hostElementId: elEntryJambE,
        kind: 'single-aperture',
        center: [-7.70, 1.675, 14.775],
        width: 0.30,
        height: 2.85,
        sillY: 0.25,
        revealDepth: 0.45,
        normal: [0, 0, 1],
        glazed: true,
        glazingInset: 0.22,
        connectsRooms: [rmForecourt, rmEntry],
    });
    // Main South outer wall East of light cut (-7.55..+18.00)
    const elWallSouthMain = mb.addBox({
        id: 'el-wall-s-outer-main',
        roomId: rmEntry,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: 5.225, y0: 0, cz: 14.775, dx: 25.55, dy: baseParapetY, dz: 0.45,
        structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
    });

    // Bronze threshold J-01 (visible from both Entry and Return Room)
    const elThresholdBronze = mb.addBox({
        id: 'el-entry-bronze-threshold',
        roomId: rmEntry,
        kind: 'sill',
        material: 'bronze_patinated',
        cx: -9.0, y0: 0.0, cz: 14.78, dx: 1.80, dy: 0.02, dz: 0.14,
        structuralRole: 'finish', acousticRole: 'none', collision: false,
    });
    // Vertical bronze door-edge strip on West entry jamb (target of return sightline!)
    const elEntryBronzeEdge = mb.addBox({
        id: 'el-entry-bronze-edge',
        roomId: rmEntry,
        kind: 'sill',
        material: 'bronze_patinated',
        cx: -9.86, y0: 0.0, cz: 14.55, dx: 0.08, dy: 2.60, dz: 0.08,
        structuralRole: 'finish', acousticRole: 'none', collision: false,
    });
    mb.addJoint({
        id: 'jt-entry-threshold',
        code: 'J-01',
        name: 'Entry bronze-to-stone threshold',
        elementIds: [elThresholdBronze, elEntryBronzeEdge, elWallSouthEntry],
        position: [-9.0, 0.01, 14.78],
        orientation: [0, 0, 1],
        materials: ['bronze_patinated', 'limestone_honed'],
        dimensionsMm: { width: 120, proudHeight: 15, groove: 10 },
    });

    // Handrail J-05 flush against interior South outer wall running East AFTER the entry jamb (completely clear of op-entry-door!)
    const elHandrail = mb.addBox({
        id: 'el-entry-handrail',
        roomId: rmEntry,
        kind: 'handrail',
        material: 'bronze_patinated',
        cx: -6.50, y0: 0.90, cz: 14.46, dx: 2.60, dy: 0.045, dz: 0.06,
        structuralRole: 'finish', acousticRole: 'none', collision: false,
    });
    mb.addJoint({
        id: 'jt-entry-handrail',
        code: 'J-05',
        name: 'Handrail termination at entry limestone jamb',
        elementIds: [elHandrail, elEntryJambE],
        position: [-8.10, 0.92, 14.48],
        orientation: [0, 0, -1],
        materials: ['bronze_patinated', 'limestone_ashlar'],
        dimensionsMm: { diameter: 42, standoff: 70, escutcheonDia: 75 },
    });

    // Entry court-concealing screen (Beat 01: solid inner court wall opposite entry so court is hidden until turn!)
    const elEntryConcealWall = mb.addBox({
        id: 'el-entry-conceal-screen',
        roomId: rmEntry,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: -8.25, y0: 0, cz: 9.225, dx: 7.50, dy: baseSoffitY, dz: 0.45,
        structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
    });

    // East outer wall (X = 17.55..18.00) with projecting Quiet Side Pocket (Z = -1.50..+3.00)
    mb.addBox({
        id: 'el-wall-e-outer-s',
        roomId: rmEast,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: 17.775, y0: 0, cz: 9.0, dx: 0.45, dy: baseParapetY, dz: 12.0,
        structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
    });
    mb.addBox({
        id: 'el-wall-e-outer-n',
        roomId: rmEast,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: 17.775, y0: 0, cz: -8.25, dx: 0.45, dy: baseParapetY, dz: 13.5,
        structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
    });
    // Quiet side pocket enclosure (X = 17.55..20.20, Z = -1.50..+3.00)
    mb.addBox({
        id: 'el-pocket-e-back',
        roomId: rmEast,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: 19.975, y0: 0, cz: 0.75, dx: 0.45, dy: 3.1, dz: 4.5,
        structuralRole: 'enclosure', acousticRole: 'wall', collision: true,
    });
    mb.addBox({
        id: 'el-pocket-e-s',
        roomId: rmEast,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: 18.875, y0: 0, cz: 3.0, dx: 2.65, dy: 3.1, dz: 0.45,
        structuralRole: 'enclosure', acousticRole: 'wall', collision: true,
    });
    mb.addBox({
        id: 'el-pocket-e-n',
        roomId: rmEast,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: 18.875, y0: 0, cz: -1.5, dx: 2.65, dy: 3.1, dz: 0.45,
        structuralRole: 'enclosure', acousticRole: 'wall', collision: true,
    });
    mb.addBox({
        id: 'el-pocket-e-bench',
        roomId: rmEast,
        kind: 'bench',
        material: 'limestone_honed',
        cx: 19.45, y0: 0, cz: 0.75, dx: 0.55, dy: 0.45, dz: 3.2,
        structuralRole: 'finish', acousticRole: 'none', collision: true,
    });
    mb.addBox({
        id: 'el-pocket-e-roof',
        roomId: rmEast,
        kind: 'roof',
        material: 'timber_soffit',
        cx: 18.875, y0: 2.55, cz: 0.75, dx: 2.65, dy: 0.55, dz: 4.5,
        structuralRole: 'enclosure', acousticRole: 'roof', collision: false,
    });

    // North outer wall (widens to Z = -16.50 when northSplitActive)
    if (northSplitActive) {
        mb.addBox({
            id: 'el-wall-n-outer-e',
            roomId: rmNorthBright,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: 13.5, y0: 0, cz: -14.775, dx: 9.0, dy: baseParapetY, dz: 0.45,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
        mb.addBox({
            id: 'el-wall-n-outer-w',
            roomId: rmLantern,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: -13.5, y0: 0, cz: -14.775, dx: 9.0, dy: baseParapetY, dz: 0.45,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
        // North bulge enclosing shaded north passage (X = -9..+9, Z = -16.50)
        const elNorthBulgeWall = mb.addBox({
            id: 'el-wall-n-bulge-outer',
            roomId: rmNorthDark,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: 0, y0: 0, cz: -16.275, dx: 18.45, dy: 3.40, dz: 0.45,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
        mb.addBox({
            id: 'el-wall-n-bulge-e',
            roomId: rmNorthDark,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: 9.0, y0: 0, cz: -15.525, dx: 0.45, dy: 3.40, dz: 1.95,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
        mb.addBox({
            id: 'el-wall-n-bulge-w',
            roomId: rmNorthDark,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: -9.0, y0: 0, cz: -15.525, dx: 0.45, dy: 3.40, dz: 1.95,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
        // Beat 03: Solid dividing core room (X = -6..+6, Z = -14.20..-11.60) split cleanly by 1.80m through-cut at X = -0.90..+0.90!
        const elCoreE = mb.addBox({
            id: 'el-north-core-east',
            roomId: rmNorthBright,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: 3.45, y0: 0, cz: -12.90, dx: 5.10, dy: northBrightCeilingY, dz: 2.60,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
        const elCoreW = mb.addBox({
            id: 'el-north-core-west',
            roomId: rmNorthBright,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: -3.45, y0: 0, cz: -12.90, dx: 5.10, dy: northBrightCeilingY, dz: 2.60,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
        // Lintel above central 1.80m through-cut (Y = 2.55..northBrightCeilingY)
        mb.addBox({
            id: 'el-north-core-lintel',
            roomId: rmNorthBright,
            kind: 'beam',
            material: 'limestone_ashlar',
            cx: 0, y0: 2.55, cz: -12.90, dx: 1.80, dy: Math.max(0.4, northBrightCeilingY - 2.55), dz: 2.60,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        // Dark north passage timber slat lining
        mb.addBox({
            id: 'el-north-dark-slats',
            roomId: rmNorthDark,
            kind: 'screen',
            material: 'timber_endgrain',
            cx: 0, y0: 0, cz: -15.98, dx: 16.0, dy: northDarkCeilingY, dz: 0.10,
            structuralRole: 'finish', acousticRole: 'screen', collision: false, openFraction: slatOpenFraction,
        });
        const opThroughCut = mb.addOpening({
            id: 'op-north-through-cut',
            hostElementId: elCoreE,
            kind: 'through-cut',
            center: [0, 1.275, -12.90],
            width: 1.80,
            height: 2.55,
            sillY: 0,
            revealDepth: 2.60,
            normal: [0, 0, 1],
            glazed: false,
            connectsRooms: [rmNorthBright, rmNorthDark],
        });
        mb.addSightline({
            id: 'SL-03-NORTH-THROUGHCUT',
            name: 'North split transverse through-cut sightline',
            from: [0, 1.60, -10.5],
            to: [0, 1.60, -15.2],
            fromRoomId: rmNorthBright,
            targetElementId: elNorthBulgeWall,
            throughOpeningIds: [opThroughCut],
            mustBeUnobstructed: true,
        });
        mb.addProvenance({
            id: 'prov-north-split',
            rule: 'phrasing',
            offSwitch: 'phrasing',
            musicalFeature: 'cues.voiceSplit',
            timeIntervalSec: ctx.splitCue.start !== null ? [ctx.splitCue.start, ctx.splitCue.end] : null,
            elementIds: [elCoreE, elCoreW, elNorthBulgeWall],
            openingIds: [opThroughCut],
            parameter: 'northSplitCore',
            baselineValue: false,
            computedValue: true,
            delta: `bright=${northBrightCeilingY}m / dark=${northDarkCeilingY}m`,
            confidence: ctx.splitCue.confidence ?? 0.8,
            reason: 'Sustained voice/register split divides the North wing around a solid core into a bright 4.4 m court gallery and a shaded 2.55 m north passage.',
        });
    } else {
        mb.addBox({
            id: 'el-wall-n-outer-unified',
            roomId: rmNorthBright,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: 0, y0: 0, cz: -14.775, dx: 36.0, dy: baseParapetY, dz: 0.45,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
    }

    // West outer wall (X = -18.00..-17.55) with West pause recess at break bay when active
    const westLanternTopY = lanternWing === 'west' ? lanternHeight + 0.6 : baseParapetY;
    const elWallWestLantern = mb.addBox({
        id: 'el-wall-w-outer-n',
        roomId: rmLantern,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: -17.775, y0: 0, cz: -6.5, dx: 0.45, dy: westLanternTopY, dz: 17.0,
        structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
    });
    // West outer wall South section (around pause recess Z = 6.15..8.85)
    mb.addBox({
        id: 'el-wall-w-outer-mid',
        roomId: rmWestBreak,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: -17.775, y0: 0, cz: 4.075, dx: 0.45, dy: baseParapetY, dz: 4.15,
        structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
    });
    if (breakActive) {
        // Beat 05: West pause recess (X = -18.50..-17.55, Z = 6.15..8.85) + built-in stone bench
        mb.addBox({
            id: 'el-pause-recess-back',
            roomId: rmWestBreak,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: -18.725, y0: 0, cz: 7.50, dx: 0.45, dy: baseParapetY, dz: 3.15,
            structuralRole: 'enclosure', acousticRole: 'wall', collision: true,
        });
        mb.addBox({
            id: 'el-pause-recess-bench',
            roomId: rmWestBreak,
            kind: 'bench',
            material: 'limestone_honed',
            cx: -18.05, y0: 0, cz: 7.50, dx: 0.65, dy: 0.45, dz: 2.50,
            structuralRole: 'finish', acousticRole: 'none', collision: true,
        });
    } else {
        mb.addBox({
            id: 'el-wall-w-outer-break-flat',
            roomId: rmWestBreak,
            kind: 'wall',
            material: 'limestone_ashlar',
            cx: -17.775, y0: 0, cz: 7.50, dx: 0.45, dy: baseParapetY, dz: 2.70,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
    }
    mb.addBox({
        id: 'el-wall-w-outer-s',
        roomId: rmReturn,
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: -17.775, y0: 0, cz: 11.925, dx: 0.45, dy: baseParapetY, dz: 6.15,
        structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
    });

    // --- 4. 32 Perimeter Court Bays (3.0 m module: 0.30 + 0.925 + 0.55 + 0.925 + 0.30 m, 0.65 m reveal depth) ---
    // Bay 0..7 South (X = -9..+15, bays 0..1 solid entry screen, bays 2..7 paired/single),
    // Bay 8..15 East (Z = +12..-12),
    // Bay 16..25 North (X = +15..-15),
    // Bay 26..31 West (Z = -12..+6), plus Bay 32 (Z = +6..+9, Beat 05 break bay)
    const courtRevealDepth = round(0.65 + strata.arcade, 3);
    const bayOpeningIds = [];
    const bayElementIds = [];
    let sealedRevealId = null;

    function buildCourtBay(bayIdx, wing, segStart, segEnd, fixedCoord, roomId, wallH, normalVec, isBreakBay) {
        const grp = ctx.groupForBay(bayIdx, 33);
        const bayHalfMatch = grp?.halfMatch ?? 0;
        const isPaired = ctx.pairedActive && (bayHalfMatch >= 0.45 || isBreakBay);
        const isXAxis = wing === 'south' || wing === 'north';
        const dir = segEnd > segStart ? 1 : -1;
        const atS = (u) => segStart + dir * u;
        const span = Math.abs(segEnd - segStart); // 3.0 m

        // Structural pier at start of bay (0.30m half-pier -> 0.60m full pier between bays)
        const pierPos = atS(0.15);
        const pierId = mb.addBox({
            id: `el-bay-${String(bayIdx + 1).padStart(2, '0')}-pier`,
            roomId,
            kind: 'pier',
            material: 'limestone_ashlar',
            cx: isXAxis ? pierPos : fixedCoord,
            y0: 0,
            cz: isXAxis ? fixedCoord : pierPos,
            dx: isXAxis ? 0.30 : courtRevealDepth,
            dy: wallH,
            dz: isXAxis ? courtRevealDepth : 0.30,
            structuralRole: 'primary-bearing',
            acousticRole: 'column',
            collision: true,
        });
        bayElementIds.push(pierId);

        // Timber soffit-to-pier seat joint J-02 on key bays
        if (bayIdx % 8 === 2) {
            mb.addJoint({
                id: `jt-pier-seat-${bayIdx + 1}`,
                code: 'J-02',
                name: `Timber soffit-to-pier seat bay ${bayIdx + 1}`,
                elementIds: [pierId],
                position: [isXAxis ? pierPos : fixedCoord, baseSoffitY, isXAxis ? fixedCoord : pierPos],
                orientation: normalVec,
                materials: ['timber_soffit', 'limestone_ashlar'],
                dimensionsMm: { shadowCollar: 40, bronzePlate: 20 },
            });
        }

        // Low sill band (Y = 0..0.35) & head lintel (Y = 2.90..wallH) across bay
        const mid = 0.5 * (segStart + segEnd);
        mb.addBox({
            id: `el-bay-${String(bayIdx + 1).padStart(2, '0')}-sill`,
            roomId,
            kind: 'sill',
            material: 'limestone_honed',
            cx: isXAxis ? mid : fixedCoord,
            y0: 0,
            cz: isXAxis ? fixedCoord : mid,
            dx: isXAxis ? span - 0.60 : courtRevealDepth,
            dy: 0.35,
            dz: isXAxis ? courtRevealDepth : span - 0.60,
            structuralRole: 'secondary',
            acousticRole: 'wall',
            collision: true,
        });
        mb.addBox({
            id: `el-bay-${String(bayIdx + 1).padStart(2, '0')}-lintel`,
            roomId,
            kind: 'beam',
            material: 'limestone_ashlar',
            cx: isXAxis ? mid : fixedCoord,
            y0: 2.90,
            cz: isXAxis ? fixedCoord : mid,
            dx: isXAxis ? span : courtRevealDepth,
            dy: Math.max(0.35, wallH - 2.90),
            dz: isXAxis ? courtRevealDepth : span,
            structuralRole: 'primary-bearing',
            acousticRole: 'wall',
            collision: false,
        });

        if (isPaired) {
            // Central mullion pier (0.55 m wide x 0.65 m deep)
            const mulPos = atS(1.50);
            mb.addBox({
                id: `el-bay-${String(bayIdx + 1).padStart(2, '0')}-mullion`,
                roomId,
                kind: 'pier',
                material: 'limestone_ashlar',
                cx: isXAxis ? mulPos : fixedCoord,
                y0: 0.35,
                cz: isXAxis ? fixedCoord : mulPos,
                dx: isXAxis ? 0.55 : courtRevealDepth,
                dy: 2.55,
                dz: isXAxis ? courtRevealDepth : 0.55,
                structuralRole: 'primary-bearing',
                acousticRole: 'column',
                collision: true,
            });
            // Reveal a (0.30..1.225 -> center 0.7625)
            const posA = atS(0.7625);
            const opA = mb.addOpening({
                id: `op-bay-${String(bayIdx + 1).padStart(2, '0')}-a`,
                hostElementId: pierId,
                kind: 'paired-aperture',
                bayIndex: bayIdx,
                pairSlot: 'a',
                sealed: false,
                center: [isXAxis ? posA : fixedCoord, 1.625, isXAxis ? fixedCoord : posA],
                width: 0.925,
                height: 2.55,
                sillY: 0.35,
                revealDepth: courtRevealDepth,
                normal: normalVec,
                glazed: false,
                connectsRooms: [roomId, rmCourt],
            });
            bayOpeningIds.push(opA);

            // Reveal b (1.775..2.70 -> center 2.2375) — sealed with recessed 0.12m limestone infill if isBreakBay!
            const posB = atS(2.2375);
            if (isBreakBay) {
                const infillId = mb.addBox({
                    id: `el-bay-${String(bayIdx + 1).padStart(2, '0')}-b-infill`,
                    roomId,
                    kind: 'wall',
                    material: 'limestone_ashlar',
                    cx: isXAxis ? posB : fixedCoord + normalVec[0] * 0.06,
                    y0: 0.35,
                    cz: isXAxis ? fixedCoord + normalVec[2] * 0.06 : posB,
                    dx: isXAxis ? 0.925 : courtRevealDepth - 0.12,
                    dy: 2.55,
                    dz: isXAxis ? courtRevealDepth - 0.12 : 0.925,
                    structuralRole: 'enclosure',
                    acousticRole: 'wall',
                    collision: true,
                });
                const opB = mb.addOpening({
                    id: `op-bay-${String(bayIdx + 1).padStart(2, '0')}-b-sealed`,
                    hostElementId: infillId,
                    kind: 'sealed-reveal',
                    bayIndex: bayIdx,
                    pairSlot: 'b',
                    sealed: true,
                    center: [isXAxis ? posB : fixedCoord, 1.625, isXAxis ? fixedCoord : posB],
                    width: 0.925,
                    height: 2.55,
                    sillY: 0.35,
                    revealDepth: 0.12,
                    normal: normalVec,
                    glazed: false,
                    connectsRooms: [roomId, rmCourt],
                });
                sealedRevealId = opB;
                bayOpeningIds.push(opB);
                mb.addProvenance({
                    id: 'prov-recurrence-break',
                    rule: 'motifs',
                    offSwitch: 'motifs',
                    musicalFeature: 'cues.recurrenceBreak',
                    timeIntervalSec: ctx.breakCue.time !== null ? [ctx.breakCue.time, Math.min(ctx.duration, ctx.breakCue.time + 7.5)] : null,
                    groupRange: ctx.breakCue.groupIndex !== null ? [ctx.breakCue.groupIndex, ctx.breakCue.groupIndex] : null,
                    elementIds: [infillId],
                    openingIds: [opB],
                    parameter: 'sealed',
                    baselineValue: false,
                    computedValue: true,
                    delta: 'sealed-0.12m-shadow-reveal',
                    confidence: ctx.breakCue.confidence ?? 0.85,
                    reason: 'Recurrence break seals the expected second reveal in recessed limestone (0.12 m shadow ghost) opposite a stone pause recess.',
                });
            } else {
                const opB = mb.addOpening({
                    id: `op-bay-${String(bayIdx + 1).padStart(2, '0')}-b`,
                    hostElementId: pierId,
                    kind: 'paired-aperture',
                    bayIndex: bayIdx,
                    pairSlot: 'b',
                    sealed: false,
                    center: [isXAxis ? posB : fixedCoord, 1.625, isXAxis ? fixedCoord : posB],
                    width: 0.925,
                    height: 2.55,
                    sillY: 0.35,
                    revealDepth: courtRevealDepth,
                    normal: normalVec,
                    glazed: false,
                    connectsRooms: [roomId, rmCourt],
                });
                bayOpeningIds.push(opB);
            }
        } else {
            // Single uniform aperture framed by solid 0.65 m limestone cheek walls (zero paper-thin fins!)
            const openW = round(mix(1.30, 0.95 + 0.70 * (grp?.density ?? 0.5), ctx.w('motifs')), 3);
            const cheekW = Math.max(0.35, round((span - 0.60 - openW) * 0.5, 4));
            const cheekA = atS(0.30 + cheekW * 0.5);
            const cheekB = atS(span - 0.30 - cheekW * 0.5);
            mb.addBox({
                id: `el-bay-${String(bayIdx + 1).padStart(2, '0')}-cheek-a`,
                roomId,
                kind: 'wall',
                material: 'limestone_ashlar',
                cx: isXAxis ? cheekA : fixedCoord,
                y0: 0.35,
                cz: isXAxis ? fixedCoord : cheekA,
                dx: isXAxis ? cheekW : courtRevealDepth,
                dy: 2.55,
                dz: isXAxis ? courtRevealDepth : cheekW,
                structuralRole: 'primary-bearing',
                acousticRole: 'wall',
                collision: true,
            });
            mb.addBox({
                id: `el-bay-${String(bayIdx + 1).padStart(2, '0')}-cheek-b`,
                roomId,
                kind: 'wall',
                material: 'limestone_ashlar',
                cx: isXAxis ? cheekB : fixedCoord,
                y0: 0.35,
                cz: isXAxis ? fixedCoord : cheekB,
                dx: isXAxis ? cheekW : courtRevealDepth,
                dy: 2.55,
                dz: isXAxis ? courtRevealDepth : cheekW,
                structuralRole: 'primary-bearing',
                acousticRole: 'wall',
                collision: true,
            });
            const opS = mb.addOpening({
                id: `op-bay-${String(bayIdx + 1).padStart(2, '0')}-single`,
                hostElementId: pierId,
                kind: 'single-aperture',
                bayIndex: bayIdx,
                pairSlot: null,
                sealed: false,
                center: [isXAxis ? mid : fixedCoord, 1.625, isXAxis ? fixedCoord : mid],
                width: openW,
                height: 2.55,
                sillY: 0.35,
                revealDepth: courtRevealDepth,
                normal: normalVec,
                glazed: false,
                connectsRooms: [roomId, rmCourt],
            });
            bayOpeningIds.push(opS);
        }

        // End half-pier (0.30m)
        const endPos = atS(2.85);
        mb.addBox({
            id: `el-bay-${String(bayIdx + 1).padStart(2, '0')}-pier-end`,
            roomId,
            kind: 'pier',
            material: 'limestone_ashlar',
            cx: isXAxis ? endPos : fixedCoord,
            y0: 0,
            cz: isXAxis ? fixedCoord : endPos,
            dx: isXAxis ? 0.30 : courtRevealDepth,
            dy: wallH,
            dz: isXAxis ? courtRevealDepth : 0.30,
            structuralRole: 'primary-bearing',
            acousticRole: 'column',
            collision: true,
        });
    }

    // South inner court bays (X = -4.5..+12.0 -> 5.5 bays -> 6 bays X = -6..+12, starting after entry conceal screen at X = -4.5 -> use X = -4.5..+12.0 in 5 bays + corner)
    for (let i = 0; i < 5; i++) {
        buildCourtBay(i + 2, 'south', -4.5 + i * 3.0, -4.5 + (i + 1) * 3.0, 9.125, rmEntry, baseSoffitY + 0.5, [0, 0, -1], breakBayIdx === i + 2);
    }
    // East inner court bays (Z = +9.0..-9.0 -> 6 bays of 3.0m)
    for (let i = 0; i < 6; i++) {
        buildCourtBay(i + 8, 'east', 9.0 - i * 3.0, 9.0 - (i + 1) * 3.0, 12.125, rmEast, baseSoffitY + 0.5, [-1, 0, 0], breakBayIdx === i + 8);
    }
    // North inner court bays (X = +12.0..-12.0 -> 8 bays of 3.0m)
    for (let i = 0; i < 8; i++) {
        buildCourtBay(i + 16, 'north', 12.0 - i * 3.0, 12.0 - (i + 1) * 3.0, -9.125, rmNorthBright, northBrightCeilingY, [0, 0, 1], breakBayIdx === i + 16);
    }
    // West inner court bays (Z = -9.0..+9.0 -> 6 bays of 3.0m; last bay Z = +6..+9 is Beat 05 break bay when breakActive && breakFrac >= 0.75!)
    for (let i = 0; i < 6; i++) {
        const bIdx = i + 26;
        const isLastWestBay = i === 5;
        const isThisBreak = breakActive && (isLastWestBay ? ctx.breakFrac >= 0.75 : breakBayIdx === bIdx);
        buildCourtBay(
            bIdx,
            'west',
            -9.0 + i * 3.0,
            -9.0 + (i + 1) * 3.0,
            -12.125,
            i < 3 ? rmLantern : rmWestBreak,
            baseSoffitY + 0.5,
            [1, 0, 0],
            isThisBreak,
        );
    }

    // East acoustic screen south of break bay (Beat 05)
    const elEastAcousticScreen = mb.addBox({
        id: 'el-west-break-acoustic-screen',
        roomId: rmWestBreak,
        kind: 'screen',
        material: 'bronze_patinated',
        cx: -12.225, y0: 0.35, cz: 9.60, dx: 0.45, dy: 2.55, dz: 1.20,
        structuralRole: 'secondary', acousticRole: 'screen', collision: true, openFraction: 0.34,
    });

    // --- 5. Beat 04 — Single Climax Lantern (allocated strictly by energyPeak) ---
    let lanternApertureId = null;
    let lanternBaffleId = null;
    if (lanternActive && lanternWing === 'west') {
        // Compression drop beam at Z = -7.50 (headroom 2.65 m)
        const elDropBeam = mb.addBox({
            id: 'el-lantern-drop-beam',
            roomId: rmLantern,
            kind: 'beam',
            material: 'limestone_ashlar',
            cx: -15.0, y0: 2.65, cz: -7.50, dx: 5.10, dy: 1.55, dz: 0.60,
            structuralRole: 'primary-bearing', acousticRole: 'beam', collision: false,
        });
        // Thick East baffle pier concealing sky source from north approach
        lanternBaffleId = mb.addBox({
            id: 'el-lantern-baffle-pier',
            roomId: rmLantern,
            kind: 'pier',
            material: 'limestone_ashlar',
            cx: -13.05, y0: 0, cz: -7.05, dx: 1.20, dy: lanternHeight, dz: 0.90,
            structuralRole: 'primary-bearing', acousticRole: 'column', collision: true,
        });
        // Full-height grounded bearing piers carrying the lantern drop beam & tower walls cleanly to FFL (T-03)
        mb.addBox({
            id: 'el-lantern-pier-nw',
            roomId: rmLantern,
            kind: 'pier',
            material: 'limestone_ashlar',
            cx: -17.25, y0: 0, cz: -7.50, dx: 0.60, dy: lanternHeight, dz: 0.60,
            structuralRole: 'primary-bearing', acousticRole: 'column', collision: true,
        });
        mb.addBox({
            id: 'el-lantern-pier-sw',
            roomId: rmLantern,
            kind: 'pier',
            material: 'limestone_ashlar',
            cx: -17.25, y0: 0, cz: 1.50, dx: 0.60, dy: lanternHeight, dz: 0.60,
            structuralRole: 'primary-bearing', acousticRole: 'column', collision: true,
        });
        mb.addBox({
            id: 'el-lantern-pier-se',
            roomId: rmLantern,
            kind: 'pier',
            material: 'limestone_ashlar',
            cx: -12.45, y0: 0, cz: 1.50, dx: 0.65, dy: lanternHeight, dz: 0.65,
            structuralRole: 'primary-bearing', acousticRole: 'column', collision: true,
        });
        // Lantern tower shaft walls sealed cleanly from settling roof soffit (3.10 m) up into sloped lantern roof underside (ZERO transom or corner slivers!)
        const lanternTopW = lanternHeight - 1.4 + 0.55;
        const lanternTopE = lanternHeight + 0.55;
        mb.addBox({
            id: 'el-lantern-wall-n',
            roomId: rmLantern,
            kind: 'lantern',
            material: 'limestone_ashlar',
            cx: -15.0, y0: baseSoffitY, cz: -7.50, dx: 5.55, dy: lanternTopE - baseSoffitY, dz: 0.45,
            slopeY: [lanternTopW, lanternTopE],
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        mb.addBox({
            id: 'el-lantern-wall-s',
            roomId: rmLantern,
            kind: 'lantern',
            material: 'limestone_ashlar',
            cx: -15.0, y0: baseSoffitY, cz: 1.50, dx: 5.55, dy: lanternTopE - baseSoffitY, dz: 0.45,
            slopeY: [lanternTopW, lanternTopE],
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        const elLanternEastLower = mb.addBox({
            id: 'el-lantern-east-lower',
            roomId: rmLantern,
            kind: 'lantern',
            material: 'limestone_ashlar',
            cx: -12.125, y0: 3.40, cz: -3.0, dx: 0.65, dy: 4.00, dz: 9.0,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        // Tight side cheek piers framing op-lantern-east (Z = -6.0..0.0) so zero corner sky slivers appear!
        mb.addBox({
            id: 'el-lantern-east-cheek-n',
            roomId: rmLantern,
            kind: 'lantern',
            material: 'limestone_ashlar',
            cx: -12.125, y0: 7.40, cz: -6.75, dx: 0.65, dy: lanternTopE - 7.40, dz: 1.50,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        mb.addBox({
            id: 'el-lantern-east-cheek-s',
            roomId: rmLantern,
            kind: 'lantern',
            material: 'limestone_ashlar',
            cx: -12.125, y0: 7.40, cz: 0.75, dx: 0.65, dy: lanternTopE - 7.40, dz: 1.50,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        const eastHeadY = Math.min(lanternHeight - 0.5, 10.60);
        mb.addBox({
            id: 'el-lantern-east-head',
            roomId: rmLantern,
            kind: 'lantern',
            material: 'limestone_ashlar',
            cx: -12.125, y0: eastHeadY, cz: -3.0, dx: 0.65, dy: Math.max(0.6, lanternTopE - eastHeadY), dz: 6.0,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        // Asymmetric sloping timber-coffered lantern roof deck (11.50 m East -> 10.10 m West)
        const elLanternRoof = mb.addBox({
            id: 'el-lantern-roof',
            roomId: rmLantern,
            kind: 'roof',
            material: 'timber_soffit',
            cx: -15.0, y0: lanternHeight - 1.4, cz: -3.0, dx: 6.0, dy: 0.55, dz: 9.90,
            slopeY: [lanternHeight - 1.4, lanternHeight],
            structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false,
        });
        // High East clerestory glazing & bronze baffle fins
        mb.addBox({
            id: 'el-lantern-glazing',
            roomId: rmLantern,
            kind: 'glazing',
            material: 'glazing_clear',
            cx: -12.22, y0: 7.40, cz: -3.0, dx: 0.06, dy: Math.max(1.2, Math.min(3.2, lanternHeight - 8.0)), dz: 6.0,
            structuralRole: 'enclosure', acousticRole: 'none', collision: false,
        });
        lanternApertureId = mb.addOpening({
            id: 'op-lantern-east',
            hostElementId: elLanternEastLower,
            kind: 'clerestory',
            center: [-12.125, 9.0, -3.0],
            width: 6.0,
            height: Math.max(1.2, Math.min(3.2, lanternHeight - 8.0)),
            sillY: 7.40,
            revealDepth: 0.65,
            normal: [1, 0, 0],
            glazed: true,
            glazingInset: 0.24,
            connectsRooms: [rmLantern, 'exterior'],
        });
        // Roof coping & bronze scupper J-06
        mb.addJoint({
            id: 'jt-lantern-scupper',
            code: 'J-06',
            name: 'West lantern roof parapet coping & bronze scupper',
            elementIds: [elLanternRoof, elWallWestLantern],
            position: [-18.0, lanternHeight - 0.1, -3.0],
            orientation: [-1, 0, 0],
            materials: ['limestone_honed', 'bronze_patinated'],
            dimensionsMm: { copingWidth: 530, scupperW: 180, scupperH: 140, projection: 350 },
        });
        mb.addSightline({
            id: 'SL-04-LANTERN-REVEAL',
            name: 'Lantern high East sky opening occluded before baffle pier',
            from: [-15.0, 1.60, -3.5],
            to: [-12.20, 8.80, -3.0],
            fromRoomId: rmLantern,
            targetElementId: elLanternEastLower,
            throughOpeningIds: [lanternApertureId],
            mustBeUnobstructed: true,
            mustBeOccludedBefore: {
                observer: [-15.0, 1.60, -9.8],
                occluderElementId: elDropBeam,
            },
        });
        mb.addProvenance({
            id: 'prov-energy-lantern',
            rule: 'energy',
            offSwitch: 'energy',
            musicalFeature: 'cues.energyPeak',
            timeIntervalSec: ctx.peakCue.start !== null ? [ctx.peakCue.start, ctx.peakCue.end] : null,
            groupRange: ctx.peakCue.groupIndex !== null ? [ctx.peakCue.groupIndex, ctx.peakCue.groupIndex] : null,
            elementIds: [elLanternRoof, elDropBeam, lanternBaffleId],
            openingIds: [lanternApertureId],
            parameter: 'lanternHeight',
            baselineValue: baseSoffitY,
            computedValue: lanternHeight,
            delta: round(lanternHeight - baseSoffitY, 2),
            confidence: ctx.peakCue.confidence ?? 0.9,
            reason: `Single global energy peak allocates the ${lanternHeight} m West asymmetric lantern preceded by a 2.65 m compression beam.`,
        });
    } else if (lanternActive && (lanternWing === 'east' || lanternWing === 'north')) {
        // Relocated lantern for early-peak (e.g. reversed piece) or mid-peak music!
        const lx = lanternWing === 'east' ? 15.0 : 0.0;
        const lz = lanternWing === 'east' ? 3.0 : -12.0;
        const elRelocLantern = mb.addBox({
            id: `el-lantern-${lanternWing}-shaft`,
            roomId: lanternWing === 'east' ? rmEast : rmNorthBright,
            kind: 'lantern',
            material: 'limestone_ashlar',
            cx: lx, y0: 4.2, cz: lz, dx: 5.5, dy: lanternHeight - 4.2, dz: 8.4,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        mb.addProvenance({
            id: 'prov-energy-lantern-reloc',
            rule: 'energy',
            offSwitch: 'energy',
            musicalFeature: 'cues.energyPeak',
            timeIntervalSec: ctx.peakCue.start !== null ? [ctx.peakCue.start, ctx.peakCue.end] : null,
            groupRange: ctx.peakCue.groupIndex !== null ? [ctx.peakCue.groupIndex, ctx.peakCue.groupIndex] : null,
            elementIds: [elRelocLantern],
            parameter: 'lanternWing',
            baselineValue: 'none',
            computedValue: lanternWing,
            delta: `${lanternWing}:${lanternHeight}m`,
            confidence: ctx.peakCue.confidence ?? 0.85,
            reason: `Energy peak at ${Math.round(ctx.peakFrac * 100)}% of timeline relocates the single ${lanternHeight} m lantern to the ${lanternWing} wing.`,
        });
    }

    // --- 6. Roof Decks & Within-Bay Timing-Responsive Clerestory Fin (Section 11) ---
    const elRoofSouth = mb.addBox({
        id: 'el-roof-south',
        roomId: rmEntry,
        kind: 'roof',
        material: 'timber_soffit',
        cx: 3.0, y0: baseSoffitY + plateSoffitCamber, cz: 12.0, dx: 30.0, dy: 0.45, dz: 6.0,
        structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false,
    });
    mb.addBox({
        id: 'el-roof-east',
        roomId: rmEast,
        kind: 'roof',
        material: 'timber_soffit',
        cx: 15.0, y0: baseSoffitY + 0.15, cz: 0, dx: 6.0, dy: 0.45, dz: 24.0,
        structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false,
    });
    mb.addBox({
        id: 'el-roof-north-bright',
        roomId: rmNorthBright,
        kind: 'roof',
        material: 'timber_soffit',
        cx: 0, y0: northBrightCeilingY, cz: northSplitActive ? -10.525 : -12.0, dx: 30.0, dy: 0.45, dz: northSplitActive ? 2.6 : 6.0,
        structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false,
    });
    if (northSplitActive) {
        mb.addBox({
            id: 'el-roof-north-dark',
            roomId: rmNorthDark,
            kind: 'roof',
            material: 'timber_soffit',
            cx: 0, y0: northDarkCeilingY, cz: -15.125, dx: 18.0, dy: 0.45, dz: 2.3,
            structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false,
        });
    }
    mb.addBox({
        id: 'el-roof-west-south',
        roomId: rmWestBreak,
        kind: 'roof',
        material: 'timber_soffit',
        cx: -15.0, y0: baseSoffitY, cz: 8.0, dx: 6.0, dy: 0.45, dz: 13.0,
        structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false,
    });
    if (lanternWing !== 'west') {
        mb.addBox({
            id: 'el-roof-west-north',
            roomId: rmLantern,
            kind: 'roof',
            material: 'timber_soffit',
            cx: -15.0, y0: baseSoffitY + 0.2, cz: -6.5, dx: 6.0, dy: 0.45, dz: 16.0,
            structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false,
        });
    }

    // Named within-bay timing-responsive architectural clerestory fin & opening (1.024s vs 8.192s PCM WAV test)
    const elTimingFin = mb.addBox({
        id: 'el-clerestory-fin-primary',
        roomId: rmEntry,
        kind: 'beam',
        material: 'bronze_patinated',
        cx: primaryClerestoryX, y0: baseSoffitY - 0.15, cz: 14.15, dx: 0.18, dy: 0.65 + strata.lantern, dz: 0.65,
        structuralRole: 'secondary', acousticRole: 'beam', collision: false,
    });
    const tower = lanternWing === 'west' ? 'el-lantern-roof' : `el-lantern-${lanternWing}-shaft`;
    for (const [layer, parameter, baseline, ids] of [
        ['plinth', 'plinthDepth', 0.56, ['el-plinth']],
        ['arcade', 'courtRevealDepth', 0.65, bayElementIds],
        ['lantern', 'clerestoryFinHeight', 0.65, [elTimingFin]],
        ...(lanternActive ? [['lantern', 'lanternHeight', baseLanternHeight, [tower]]] : []),
    ]) {
        const delta = strata[layer];
        if (!delta) continue;
        mb.addProvenance({
            id: `prov-register-${parameter}`, rule: 'register', offSwitch: 'register',
            musicalFeature: `strata.${layer}`, timeIntervalSec: [0, round(ctx.duration, 3)],
            elementIds: ids, parameter, baselineValue: baseline,
            computedValue: round(baseline + delta, 3), delta, confidence: coverage,
            reason: `Voices in the ${layer} register contribute ${round(ctx.analysis.strata[layer] * 100, 1)}% of labelled note energy and add ${delta} m. Confidence reflects the share of note energy with voice labels.`,
        });
    }
    const opTimingSlit = mb.addOpening({
        id: 'op-clerestory-timing-primary',
        hostElementId: elRoofSouth,
        kind: 'clerestory',
        center: [primaryClerestoryX, baseSoffitY + 0.22, 14.15],
        width: 0.32,
        height: 0.45,
        sillY: baseSoffitY,
        revealDepth: 0.45,
        normal: [0, -1, 0],
        glazed: true,
        glazingInset: 0.18,
        connectsRooms: [rmEntry, 'exterior'],
    });
    mb.addProvenance({
        id: 'prov-rhythm-timing',
        rule: 'rhythm',
        offSwitch: 'rhythm',
        musicalFeature: 'trace.onsets',
        timeIntervalSec: [0, round(ctx.duration, 3)],
        elementIds: [elTimingFin, elRoofSouth],
        openingIds: [opTimingSlit],
        parameter: 'clerestoryOffsetX',
        baselineValue: -6.0,
        computedValue: primaryClerestoryX,
        delta: primaryTimingOffsetX,
        confidence: ctx.onsets.length > 0 ? 0.92 : 0,
        reason: `Fine onset timing centroid (u=${round(ctx.globalTimingU, 3)}) positions the South gallery clerestory fin at X=${primaryClerestoryX} m.`,
    });

    // --- 7. Beat 06 — Return Screen (0.90 m thick) with Low Horizontal Cut (Y = 0.65..1.85 m) & North Gate ---
    let opReturnCut = null;
    if (closedReturn) {
        // Lower sill wall below low cut (Z = 10.85..14.55, Y = 0..0.65)
        const elReturnScreenSill = mb.addBox({
            id: 'el-return-screen-sill',
            roomId: rmReturn,
            kind: 'screen',
            material: 'limestone_ashlar',
            cx: -12.0, y0: 0, cz: 12.70, dx: 0.90, dy: 0.65, dz: 3.70,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
        // Upper wall above low cut (Z = 10.85..14.55, Y = 1.85..codaCeilingY)
        mb.addBox({
            id: 'el-return-screen-head',
            roomId: rmReturn,
            kind: 'screen',
            material: 'limestone_ashlar',
            cx: -12.0, y0: 1.85, cz: 12.70, dx: 0.90, dy: Math.max(0.8, codaCeilingY - 1.85), dz: 3.70,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        // Solid jamb piers flanking the low cut (Z = 10.85..11.40 and Z = 13.80..14.55, Y = 0.65..1.85)
        mb.addBox({
            id: 'el-return-screen-jamb-n',
            roomId: rmReturn,
            kind: 'pier',
            material: 'limestone_ashlar',
            cx: -12.0, y0: 0.65, cz: 11.125, dx: 0.90, dy: 1.20, dz: 0.55,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
        mb.addBox({
            id: 'el-return-screen-jamb-s',
            roomId: rmReturn,
            kind: 'pier',
            material: 'limestone_ashlar',
            cx: -12.0, y0: 0.65, cz: 14.275, dx: 0.90, dy: 1.20, dz: 0.55,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
        });
        // Lintel above North bronze passage gate (Z = 9.65..10.85, Y = 2.55..codaCeilingY)
        mb.addBox({
            id: 'el-return-gate-lintel',
            roomId: rmReturn,
            kind: 'beam',
            material: 'limestone_ashlar',
            cx: -12.0, y0: 2.55, cz: 10.25, dx: 0.90, dy: Math.max(0.5, codaCeilingY - 2.55), dz: 1.20,
            structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
        });
        // West resting bench
        mb.addBox({
            id: 'el-return-bench',
            roomId: rmReturn,
            kind: 'bench',
            material: 'limestone_honed',
            cx: -17.15, y0: 0, cz: 12.0, dx: 0.65, dy: 0.45, dz: 3.4,
            structuralRole: 'finish', acousticRole: 'none', collision: true,
        });

        opReturnCut = mb.addOpening({
            id: 'op-return-cut',
            hostElementId: elReturnScreenSill,
            kind: 'return-cut',
            center: [-12.0, 1.25, 12.70],
            width: 2.60,
            height: 1.20,
            sillY: 0.65,
            revealDepth: 0.90,
            normal: [1, 0, 0],
            glazed: false,
            connectsRooms: [rmReturn, rmEntry],
        });
        mb.addOpening({
            id: 'op-return-gate',
            hostElementId: elReturnScreenSill,
            kind: 'doorway',
            center: [-12.0, 1.275, 10.25],
            width: 1.20,
            height: 2.55,
            sillY: 0,
            revealDepth: 0.90,
            normal: [1, 0, 0],
            glazed: false,
            connectsRooms: [rmReturn, rmEntry],
        });
        // Ray-verified sightline from Return Room (-15.0, 1.60, 12.4) through low cut (Y=0.65..1.85) to Entry bronze edge (-9.86, 1.10, 14.55)
        mb.addSightline({
            id: 'SL-06-RETURN-BRONZE',
            name: 'Return room low cut framing reverse face of entry bronze threshold',
            from: [-15.0, 1.60, 12.40],
            to: [-9.86, 1.10, 14.55],
            fromRoomId: rmReturn,
            targetElementId: elEntryBronzeEdge,
            throughOpeningIds: [opReturnCut],
            mustBeUnobstructed: true,
        });
        mb.addProvenance({
            id: 'prov-topology-return',
            rule: 'topology',
            offSwitch: 'topology',
            musicalFeature: 'topology.form',
            elementIds: [elReturnScreenSill],
            openingIds: [opReturnCut],
            parameter: 'closedReturnLoop',
            baselineValue: false,
            computedValue: true,
            delta: 'closed-court-return-screen',
            confidence: ctx.topology.confidence ?? 0.85,
            reason: `Returning musical topology (${ctx.topology.form}) closes the courtyard loop with a 0.90 m return screen and low horizontal cut framing the entry threshold 6 m East.`,
        });
    } else {
        mb.addProvenance({
            id: 'prov-topology-open',
            rule: 'topology',
            offSwitch: 'topology',
            musicalFeature: 'topology.form',
            elementIds: [elWallSouthSW],
            parameter: 'closedReturnLoop',
            baselineValue: false,
            computedValue: false,
            delta: 'open-sw-loggia',
            confidence: ctx.topology.confidence ?? 0.5,
            reason: `Non-returning or neutral topology (${ctx.topology.form}) leaves the South-West corner open as an outward loggia rather than closing the return screen.`,
        });
    }

    // Entry sightline check (court concealed behind solid screen)
    mb.addSightline({
        id: 'SL-01-ENTRY-CONCEAL',
        name: 'Entry conceals central planted court behind solid limestone screen',
        from: [-9.0, 1.60, 16.8],
        to: [-9.0, 1.60, 4.0],
        fromRoomId: rmForecourt,
        targetElementId: 'el-court-earth',
        throughOpeningIds: [opEntryDoor],
        mustBeUnobstructed: false,
        mustBeOccludedBefore: {
            observer: [-9.0, 1.60, 16.8],
            occluderElementId: elEntryConcealWall,
        },
    });

    // Plate provenance if active
    if (plate.active) {
        mb.addProvenance({
            id: 'prov-plate-mod',
            rule: 'plate',
            offSwitch: 'plateInfluence',
            musicalFeature: 'plate.response',
            elementIds: [elRoofSouth],
            parameter: 'soffitCamber',
            baselineValue: 0,
            computedValue: plateSoffitCamber,
            delta: plateSoffitCamber,
            confidence: 1,
            reason: `Vibrating plate influence (${round(plate.alphaP, 2)}) applies ${plateSoffitCamber} m soffit camber and ${plateStepShift} m court stepping-stone shift.`,
        });
    }

    // --- 8. Walkable Floors (single connected component!) ---
    const flRamp = mb.addFloor({
        id: 'fl-approach-ramp',
        roomId: rmForecourt,
        x0: -10.6, x1: -7.4, z0: 15.0, z1: 27.0,
        elevationFn: { kind: 'ramp', x0: -9.0, z0: 27.0, y0: -0.60, x1: -9.0, z1: 15.0, y1: -0.02 },
        connects: ['fl-south-apron'],
        clearHeight: 12.0, exterior: true,
    });
    const flApron = mb.addFloor({
        id: 'fl-south-apron',
        roomId: rmForecourt,
        x0: -18.5, x1: -7.0, z0: 14.5, z1: 21.0,
        elevationFn: { kind: 'flat', y: -0.02 },
        connects: [flRamp, 'fl-entry-south', 'fl-return'],
        clearHeight: 12.0, exterior: true,
    });
    const flEntrySouth = mb.addFloor({
        id: 'fl-entry-south',
        roomId: rmEntry,
        x0: -11.55, x1: 17.55, z0: 9.45, z1: 14.55,
        elevationFn: { kind: 'flat', y: 0 },
        connects: [flApron, 'fl-east', 'fl-return'],
        clearHeight: baseSoffitY,
    });
    const flEast = mb.addFloor({
        id: 'fl-east',
        roomId: rmEast,
        x0: 12.45, x1: 19.75, z0: -14.55, z1: 14.55,
        elevationFn: { kind: 'flat', y: 0 },
        connects: [flEntrySouth, 'fl-north-bright', ...(northSplitActive ? ['fl-north-dark'] : [])],
        clearHeight: baseSoffitY,
    });
    const flNorthBright = mb.addFloor({
        id: 'fl-north-bright',
        roomId: rmNorthBright,
        x0: -12.45, x1: 12.45, z0: northSplitActive ? -11.60 : -14.55, z1: -9.45,
        elevationFn: { kind: 'flat', y: 0 },
        connects: [flEast, 'fl-west-lantern', ...(northSplitActive ? ['fl-north-through'] : [])],
        clearHeight: northBrightCeilingY,
    });
    if (northSplitActive) {
        const flThrough = mb.addFloor({
            id: 'fl-north-through',
            roomId: rmNorthBright,
            x0: -0.90, x1: 0.90, z0: -14.20, z1: -11.60,
            elevationFn: { kind: 'flat', y: 0 },
            connects: [flNorthBright, 'fl-north-dark'],
            clearHeight: 2.55,
        });
        mb.addFloor({
            id: 'fl-north-dark',
            roomId: rmNorthDark,
            x0: -12.45, x1: 12.45, z0: -16.05, z1: -14.20,
            elevationFn: { kind: 'flat', y: 0 },
            connects: [flEast, flThrough, 'fl-west-lantern'],
            clearHeight: northDarkCeilingY,
        });
    }
    const flWestLantern = mb.addFloor({
        id: 'fl-west-lantern',
        roomId: rmLantern,
        x0: -17.55, x1: -12.45, z0: -14.55, z1: 1.50,
        elevationFn: { kind: 'flat', y: 0 },
        connects: [flNorthBright, ...(northSplitActive ? ['fl-north-dark'] : []), 'fl-west-break'],
        clearHeight: lanternWing === 'west' ? lanternHeight : baseSoffitY,
    });
    const flWestBreak = mb.addFloor({
        id: 'fl-west-break',
        roomId: rmWestBreak,
        x0: -17.55, x1: -12.45, z0: 1.50, z1: 9.45,
        elevationFn: { kind: 'flat', y: 0 },
        connects: [flWestLantern, 'fl-return'],
        clearHeight: baseSoffitY,
    });
    mb.addFloor({
        id: 'fl-return',
        roomId: rmReturn,
        x0: -17.55, x1: -11.55, z0: 9.45, z1: 14.55,
        elevationFn: { kind: 'flat', y: 0 },
        connects: [flWestBreak, flEntrySouth, flApron],
        clearHeight: codaCeilingY,
    });

    // --- 9. Routes & Waypoints (Primary, North Dark Branch, Alternate Exit, Reverse) ---
    const dur = ctx.duration;
    const primaryWps = [
        { id: 'wp-rc-01-approach', name: 'South Approach', beat: '01-entry', x: -9.0, y: 1.58, z: 16.8, roomId: rmForecourt, timeSec: 0, holdSec: 1.5, lookAt: [-9.0, 1.35, 11.5] },
        { id: 'wp-rc-02-entry', name: 'Entry Turn', beat: '01-entry', x: -9.0, y: 1.60, z: 12.0, roomId: rmEntry, timeSec: dur * 0.06, holdSec: 1.2, lookAt: [3.0, 1.70, 12.0] },
        { id: 'wp-rc-03-south-pair', name: 'South Paired Gallery', beat: '02-pair', x: 3.0, y: 1.60, z: 12.0, roomId: rmEntry, timeSec: dur * 0.16, holdSec: 0.8, lookAt: [13.5, 1.65, 10.2] },
        { id: 'wp-rc-04-east-corner', name: 'East Corner Parallax', beat: '02-pair', x: 15.0, y: 1.60, z: 12.0, roomId: rmEast, timeSec: dur * 0.24, holdSec: 1.4, lookAt: [12.0, 1.65, -2.0] },
        { id: 'wp-rc-05-east-mid', name: 'East Gallery & Pocket', beat: '02-pair', x: 15.0, y: 1.60, z: 0.5, roomId: rmEast, timeSec: dur * 0.36, holdSec: 0.8, lookAt: [15.0, 1.65, -10.0] },
        { id: 'wp-rc-06-ne-corner', name: 'North-East Corner', beat: '03-crossing', x: 15.0, y: 1.60, z: -10.5, roomId: rmEast, timeSec: dur * 0.45, holdSec: 1.0, lookAt: [-6.0, 2.0, -10.5] },
        { id: 'wp-rc-07-north-bright', name: 'North Bright Crossing', beat: '03-crossing', x: 0.0, y: 1.60, z: -10.5, roomId: rmNorthBright, timeSec: dur * 0.60, holdSec: 1.2, lookAt: [-12.0, 1.80, -10.5] },
        { id: 'wp-rc-08-nw-corner', name: 'North-West Turn', beat: '04-lantern', x: -15.0, y: 1.60, z: -10.5, roomId: rmLantern, timeSec: dur * 0.72, holdSec: 1.2, lookAt: [-16.8, 2.80, -3.5] },
        { id: 'wp-rc-09-lantern', name: 'West Lantern Reveal', beat: '04-lantern', x: -15.0, y: 1.60, z: -3.5, roomId: rmLantern, timeSec: dur * 0.80, holdSec: 2.0, lookAt: [-13.2, 8.60, -2.5] },
        { id: 'wp-rc-10-break', name: 'Missing Pair Pause', beat: '05-break', x: -15.0, y: 1.60, z: 6.5, roomId: rmWestBreak, timeSec: dur * 0.90, holdSec: 1.6, lookAt: [-13.0, 1.55, 8.2] },
        { id: 'wp-rc-11-return', name: 'Return Recognition', beat: '06-return', x: -15.0, y: 1.60, z: 12.4, roomId: rmReturn, timeSec: dur, holdSec: 2.5, lookAt: [-9.0, 1.15, 14.55] },
    ];
    mb.addRoute({ id: 'rt-rc-primary', kind: 'primary', name: 'Returning Court Primary Circuit', waypoints: primaryWps });

    if (northSplitActive) {
        mb.addRoute({
            id: 'rt-rc-north-dark',
            kind: 'branch',
            name: 'Shaded North Passage Branch',
            waypoints: [
                { id: 'wp-rc-nd-01', name: 'North Dark Entry', beat: '03-crossing', x: 8.0, y: 1.60, z: -15.1, roomId: rmNorthDark, timeSec: dur * 0.50 },
                { id: 'wp-rc-nd-02', name: 'North Dark Through-Cut', beat: '03-crossing', x: 0.0, y: 1.60, z: -15.1, roomId: rmNorthDark, timeSec: dur * 0.58, lookAt: [0, 1.6, -10.5] },
                { id: 'wp-rc-nd-03', name: 'North Dark Rejoin', beat: '03-crossing', x: -8.0, y: 1.60, z: -15.1, roomId: rmNorthDark, timeSec: dur * 0.66 },
            ],
        });
    }

    mb.addRoute({
        id: 'rt-rc-exit',
        kind: 'alternate-exit',
        name: 'South-West Exit & Return Forecourt',
        waypoints: [
            { id: 'wp-rc-ex-01', name: 'Return Room', beat: '06-return', x: -15.3, y: 1.60, z: 12.4, roomId: rmReturn },
            { id: 'wp-rc-ex-02', name: 'SW Exterior Terrace', beat: '06-return', x: -15.3, y: 1.58, z: 17.5, roomId: rmForecourt },
            { id: 'wp-rc-ex-03', name: 'South Approach Rejoin', beat: '01-entry', x: -9.0, y: 1.58, z: 17.5, roomId: rmForecourt },
        ],
    });

    mb.addRoute({
        id: 'rt-rc-reverse',
        kind: 'reverse',
        name: 'Reverse Walk (Return to Entry)',
        waypoints: primaryWps.slice().reverse().map((w, i) => ({
            ...w,
            id: `wp-rc-rev-${String(i + 1).padStart(2, '0')}`,
            timeSec: null,
            lookAt: undefined,
        })),
    });

    // --- 10. 13 Locked Review Cameras (Section 7 of spec) ---
    const cams = [
        ['CAM-01-EXTERIOR-APPROACH', 'Exterior Approach', 'site', [-23.5, 2.20, 27.5], [-6.0, 4.50, 4.0], 50, 'exterior', 'Plinth, South approach, horizon berm, West lantern massing'],
        ['CAM-02-ENTRY-THRESHOLD', 'Entry Threshold', '01-entry', [-9.0, 1.60, 16.8], [-9.0, 1.35, 11.5], 56, 'walk', 'Low mineral wall, J-01 bronze threshold, vertical light blade, court concealed'],
        ['CAM-03-ENTRY-GALLERY', 'Entry Gallery', '01-entry', [-9.2, 1.60, 12.0], [3.0, 1.75, 12.0], 58, 'walk', '3.10 m timber soffit, grazing daylight bands, J-05 handrail jamb termination'],
        ['CAM-04-PAIRED-GALLERY', 'Paired Gallery', '02-pair', [3.0, 1.60, 12.2], [13.5, 1.65, 10.2], 56, 'walk', `3.0 m bay rhythm, paired ${courtRevealDepth} m deep court reveals`],
        ['CAM-05-EAST-CORNER-OBLIQUE', 'East Corner Oblique', '02-pair', [15.0, 1.60, 12.6], [12.0, 1.65, -2.0], 56, 'walk', 'Oblique parallax between paired reveals and diagonal view across planted court'],
        ['CAM-06-NORTH-SPLIT-BRIGHT', 'North Split Bright', '03-crossing', [7.2, 1.60, -10.4], [-6.0, 2.10, -10.3], 58, 'walk', 'Tall bright court-side branch, solid stone core on right, sunlit court on left'],
        ['CAM-07-NORTH-SPLIT-DARK', 'North Split Dark', '03-crossing', [6.8, 1.60, northSplitActive ? -15.1 : -12.0], [-6.0, 1.50, northSplitActive ? -15.1 : -12.0], 58, 'walk', 'Low shaded North passage with timber slats and bright central through-cut'],
        ['CAM-08-LANTERN-APPROACH', 'Lantern Approach', '04-lantern', [-15.0, 1.60, -9.8], [-16.8, 2.80, -3.5], 56, 'walk', 'Low 2.65 m compression beam hides sky source while East sun glows on West wall'],
        ['CAM-09-LANTERN-REVEAL', 'Lantern Reveal', '04-lantern', [-15.0, 1.60, -3.5], [-13.2, 8.60, -2.5], 68, 'walk', 'Past baffle pier looking up-East into asymmetric lantern and high East sky aperture'],
        ['CAM-10-MISSING-PAIR', 'Missing Pair', '05-break', [-15.2, 1.60, 4.2], [-13.4, 1.55, 8.4], 56, 'walk', 'Roof settled; break bay second reveal sealed in recessed stone opposite pause bench'],
        ['CAM-11-RETURN-SIGHTLINE', 'Return Sightline', '06-return', [-15.0, 1.60, 12.4], [-9.0, 1.15, 14.55], 52, 'walk', 'Unobstructed view through 0.90 m screen low cut framing entry bronze threshold 6 m East'],
        ['CAM-12-JOINT-DETAIL-REVERSE', 'Joint Detail', '01-entry', [-10.2, 1.25, 14.1], [-8.9, 1.05, 14.6], 46, 'detail', 'Arm-length detail of J-01 bronze threshold and J-05 handrail escutcheon'],
        ['CAM-12B-REVERSE-WALK', 'Reverse Walk', '06-return', [-14.8, 1.60, 11.6], [-15.0, 1.75, 2.0], 58, 'walk', 'Looking North back up West gallery to verify reverse traversal'],
    ];
    for (const [id, label, beat, position, lookAt, fov, lens, purpose] of cams) {
        mb.addCamera({ id, label, beat, position, lookAt, fov, lens, purpose });
    }

    // --- 11. Multi-Cell Acoustic Graph (Section 3.4) ---
    mb.addCell({ id: 'cell-forecourt', roomId: rmForecourt, name: 'South Forecourt', volumeM3: 1440, openSkyAreaM2: 360, exterior: true, boundsXZ: [-19.4, 19.4, 15.0, 28.0], floorY: -0.02, ceilingY: 12 });
    mb.addCell({ id: 'cell-entry-south', roomId: rmEntry, name: 'Entry & South Gallery', volumeM3: 412, openSkyAreaM2: 12.8, boundsXZ: [-11.55, 17.55, 9.45, 14.55], floorY: 0, ceilingY: baseSoffitY });
    mb.addCell({ id: 'cell-east', roomId: rmEast, name: 'East Gallery & Pocket', volumeM3: 408, openSkyAreaM2: 18.6, boundsXZ: [12.45, 17.55, -14.55, 14.55], floorY: 0, ceilingY: baseSoffitY + 0.15 });
    mb.addCell({ id: 'cell-north-bright', roomId: rmNorthBright, name: 'North Bright Gallery', volumeM3: 305, openSkyAreaM2: 16.4, boundsXZ: [-12.45, 12.45, northSplitActive ? -11.6 : -14.55, -9.45], floorY: 0, ceilingY: northBrightCeilingY });
    if (northSplitActive) {
        mb.addCell({ id: 'cell-north-dark', roomId: rmNorthDark, name: 'North Shaded Passage', volumeM3: 118, openSkyAreaM2: 0.8, boundsXZ: [-9.0, 9.0, -16.05, -14.2], floorY: 0, ceilingY: northDarkCeilingY });
    }
    mb.addCell({ id: 'cell-lantern', roomId: rmLantern, name: 'West Lantern Chamber', volumeM3: lanternWing === 'west' ? round(45.9 * lanternHeight, 1) : 220, openSkyAreaM2: 0, boundsXZ: [-17.55, -12.45, -14.55, 1.5], floorY: 0, ceilingY: lanternWing === 'west' ? lanternHeight : baseSoffitY });
    mb.addCell({ id: 'cell-west-break', roomId: rmWestBreak, name: 'West Break Bay', volumeM3: 176, openSkyAreaM2: breakActive ? 3.6 : 6.0, boundsXZ: [-17.55, -12.45, 1.5, 9.45], floorY: 0, ceilingY: baseSoffitY });
    mb.addCell({ id: 'cell-return', roomId: rmReturn, name: 'Terminal Return Room', volumeM3: 96, openSkyAreaM2: closedReturn ? 0 : 12.0, exterior: !closedReturn, boundsXZ: [-17.55, -12.45, 9.45, 14.55], floorY: 0, ceilingY: codaCeilingY });
    mb.addCell({ id: 'cell-court', roomId: rmCourt, name: 'Central Planted Court', volumeM3: 2592, openSkyAreaM2: 432, exterior: true, boundsXZ: [-12, 12, -9, 9], floorY: -0.18, ceilingY: 12 });

    mb.addPortal({ id: 'pt-entry', openingId: opEntryDoor, cellA: 'cell-forecourt', cellB: 'cell-entry-south', areaM2: 4.68, transmission: 1.0 });
    mb.addPortal({ id: 'pt-entry-cut', openingId: opEntryCut, cellA: 'cell-forecourt', cellB: 'cell-entry-south', areaM2: 0.85, transmission: 0.05 });
    mb.addPortal({ id: 'pt-s-e', cellA: 'cell-entry-south', cellB: 'cell-east', areaM2: 15.8, transmission: 1.0 });
    mb.addPortal({ id: 'pt-e-nb', cellA: 'cell-east', cellB: 'cell-north-bright', areaM2: 9.46, transmission: 1.0 });
    if (northSplitActive) {
        mb.addPortal({ id: 'pt-e-nd', cellA: 'cell-east', cellB: 'cell-north-dark', areaM2: 4.72, transmission: 1.0 });
        mb.addPortal({ id: 'pt-nb-nd', cellA: 'cell-north-bright', cellB: 'cell-north-dark', areaM2: 4.59, transmission: 1.0 });
        mb.addPortal({ id: 'pt-nd-lan', cellA: 'cell-north-dark', cellB: 'cell-lantern', areaM2: 4.72, transmission: 1.0 });
    }
    mb.addPortal({ id: 'pt-nb-lan', cellA: 'cell-north-bright', cellB: 'cell-lantern', areaM2: 13.5, transmission: 1.0 });
    mb.addPortal({ id: 'pt-lan-wb', cellA: 'cell-lantern', cellB: 'cell-west-break', areaM2: 15.8, transmission: 1.0 });
    mb.addPortal({ id: 'pt-wb-court', cellA: 'cell-west-break', cellB: 'cell-court', areaM2: breakActive ? 3.40 : 5.76, transmission: 0.65 });
    mb.addPortal({ id: 'pt-wb-ret', cellA: 'cell-west-break', cellB: 'cell-return', areaM2: 15.8, transmission: 1.0 });
    mb.addPortal({ id: 'pt-ret-entry', openingId: opReturnCut, cellA: 'cell-return', cellB: 'cell-entry-south', areaM2: closedReturn ? 5.94 : 15.8, transmission: 1.0 });
    mb.addPortal({ id: 'pt-ret-ext', openingId: opSwExit, cellA: 'cell-return', cellB: 'cell-forecourt', areaM2: 4.24, transmission: 1.0 });

    mb.sourceDefault = [-15.0, 1.5, -3.5];
    mb.listenerDefault = [-15.0, 1.6, 12.0];

    mb.rulesSummary = {
        proposal: 'returning-court',
        pairedActive: ctx.pairedActive,
        breakActive,
        sealedRevealId,
        northSplitActive,
        lanternActive,
        lanternWing,
        lanternHeight,
        closedReturn,
        primaryClerestoryX,
        primaryTimingOffsetX,
        plateSoffitCamber,
        description: '36x30 m mineral courtyard ambulatory with 24x18 m planted court, paired deep reveals, split north crossing, single energy-peak lantern, recurrence-break sealed reveal, and return sightline cut.',
    };

    return mb.finalize(ctx.analysis, recipe);
}

// ============================================================================
// PROPOSAL B — THE BRANCHING HALL (Counterpoint & Timber Frame)
// ============================================================================

function buildBranchingHall(ctx, recipe, plate) {
    const sunAz = recipe.parameters?.sunAzimuthDeg ?? 118;
    const sunAlt = recipe.parameters?.sunAltitudeDeg ?? 34;

    const site = {
        extent: [-40, 40, -36, 36],
        compassNorth: [0, 0, -1],
        sun: { azimuthDeg: sunAz, altitudeDeg: sunAlt, direction: sunDirection(sunAz, sunAlt) },
        groundProfile: { kind: 'plinth-level', datumY: 0, minY: -0.45, maxY: 0 },
        perimeterDrainage: [
            { id: 'b-drain-w', box: { low: [-16.5, -0.35, -16.5], high: [-15.8, -0.25, 15.5] }, material: 'court_gravel' },
            { id: 'b-drain-e', box: { low: [15.8, -0.35, -16.5], high: [16.5, -0.25, 15.5] }, material: 'court_gravel' },
        ],
        horizonFeatures: [
            { id: 'b-berm-n', kind: 'berm', box: { low: [-34, -0.45, -34], high: [34, 1.4, -30] }, material: 'court_earth' },
        ],
    };

    const mb = new ModelBuilder('branching-hall', 'The Branching Hall', recipe, site);

    // Music-driven parameters (general rules)
    const gapWidth = round(mix(4.2, 2.4 + 4.8 * Math.max(0.35, ctx.splitStrength), ctx.w('phrasing')), 2);
    const halfGap = gapWidth * 0.5;
    const westEaveY = ctx.isSilent ? 3.0 : 3.60;
    const eastEaveY = ctx.isSilent
        ? 3.0
        : round(mix(4.40, 4.40 + 1.80 * Math.max(0.55, ctx.meanSpread + 0.35), ctx.w('register')), 2);
    const hallRidgeY = ctx.peakActive
        ? round(clamp(7.2 + 3.8 * (0.55 * ctx.peakDrive + 0.45 * Math.min(1, ctx.peakProm / 0.30)), 7.2, 11.0), 2)
        : ctx.isSilent
          ? 4.8
          : 7.4;
    const slatOpen = round(0.16 + 0.28 * mix(0.35, ctx.meanSharpness, ctx.w('timbre')), 3);
    const timingShiftZ = round((ctx.globalTimingU - 0.5) * 4.4, 3);
    const timingFinZ = round(1.0 + timingShiftZ, 3);
    const plateRidgeShift = round(plate.signed(0.5, 0.25) * 0.28, 3);

    const westInnerX = -halfGap;
    const westOuterX = westInnerX - 5.4;
    const eastInnerX = halfGap;
    const eastOuterX = eastInnerX + 6.2;

    // Rooms (genuinely different branching/converging adjacency graph!)
    const rmPorch = mb.addRoom({
        id: 'rm-b-south-porch', name: 'South Limestone Porch', beat: '01-porch', kind: 'terrace',
        polygonXZ: [[-8, 11], [8, 11], [8, 15], [-8, 15]], floorY: 0, ceilingY: 3.8,
    });
    const rmDiv = mb.addRoom({
        id: 'rm-b-divergence', name: 'Divergence Vestibule', beat: '02-divergence', kind: 'interior',
        polygonXZ: [[westOuterX, 7], [eastOuterX, 7], [eastOuterX, 11], [westOuterX, 11]], floorY: 0, ceilingY: 4.2,
    });
    const rmWestWing = mb.addRoom({
        id: 'rm-b-west-wing', name: 'West Low-Voice Timber Frame', beat: '03-west-low', kind: 'interior',
        polygonXZ: [[westOuterX, -5], [westInnerX, -5], [westInnerX, 7], [westOuterX, 7]], floorY: 0, ceilingY: westEaveY,
    });
    const rmEastWing = mb.addRoom({
        id: 'rm-b-east-wing', name: 'East High-Voice Clerestory Frame', beat: '03-east-high', kind: 'interior',
        polygonXZ: [[eastInnerX, -5], [eastOuterX, -5], [eastOuterX, 7], [eastInnerX, 7]], floorY: 0, ceilingY: eastEaveY,
    });
    const rmGapCourt = mb.addRoom({
        id: 'rm-b-gap-court', name: 'Inhabited Gap Court', kind: 'open-court',
        polygonXZ: [[westInnerX, -5], [eastInnerX, -5], [eastInnerX, 7], [westInnerX, 7]], floorY: 0, ceilingY: null,
    });
    const rmBridgeLow = mb.addRoom({
        id: 'rm-b-bridge-low', name: 'Low Acoustic Cross-Bridge', beat: '04-bridge-low', kind: 'covered-exterior',
        polygonXZ: [[westInnerX, 1.9], [eastInnerX, 1.9], [eastInnerX, 4.1], [westInnerX, 4.1]], floorY: 0, ceilingY: 3.1,
    });
    const rmBridgeHigh = mb.addRoom({
        id: 'rm-b-bridge-high', name: 'Elevated High Bridge (+0.90 m)', beat: '04-bridge-high', kind: 'covered-exterior',
        polygonXZ: [[westInnerX, -3.1], [eastInnerX, -3.1], [eastInnerX, -0.9], [westInnerX, -0.9]], floorY: 0.90, ceilingY: 3.8,
    });
    const rmHall = mb.addRoom({
        id: 'rm-b-convergence-hall', name: 'Unified Spanning Convergence Hall', beat: '05-convergence', kind: 'interior',
        polygonXZ: [[-10, -14], [10, -14], [10, -5], [-10, -5]], floorY: 0, ceilingY: hallRidgeY + plateRidgeShift,
    });
    const rmLoggia = mb.addRoom({
        id: 'rm-b-north-loggia', name: 'North Loggia & East Veranda Return', beat: '06-loggia', kind: 'covered-exterior',
        polygonXZ: [[-10, -16.2], [10, -16.2], [10, -14], [-10, -14]], floorY: 0, ceilingY: 3.6,
    });

    // Site ground & non-overlapping plinth slabs (eliminates coplanar floor z-fighting in bh-02!)
    mb.addBox({ id: 'el-b-ground', roomId: 'site', kind: 'earth-mass', material: 'court_earth', cx: 0, y0: -1.2, cz: 0, dx: 80, dy: 0.75, dz: 72, structuralRole: 'site', acousticRole: 'none', collision: false });
    mb.addBox({ id: 'el-b-plinth-base', roomId: rmPorch, kind: 'slab', material: 'limestone_honed', cx: 0, y0: -0.45, cz: 0, dx: 34, dy: 0.41, dz: 32, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-floor-s', roomId: rmDiv, kind: 'slab', material: 'limestone_honed', cx: 0, y0: -0.04, cz: 11.0, dx: 32, dy: 0.04, dz: 8.0, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-floor-n', roomId: rmHall, kind: 'slab', material: 'limestone_honed', cx: 0, y0: -0.04, cz: -10.6, dx: 24, dy: 0.04, dz: 11.2, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-floor-w', roomId: rmWestWing, kind: 'slab', material: 'limestone_honed', cx: 0.5 * (westOuterX + westInnerX), y0: -0.04, cz: 1.0, dx: Math.abs(westInnerX - westOuterX) + 0.4, dy: 0.04, dz: 12.0, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-floor-e', roomId: rmEastWing, kind: 'slab', material: 'limestone_honed', cx: 0.5 * (eastInnerX + eastOuterX), y0: -0.04, cz: 1.0, dx: Math.abs(eastOuterX - eastInnerX) + 0.4, dy: 0.04, dz: 12.0, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-gap-bed', roomId: rmGapCourt, kind: 'earth-mass', material: 'court_gravel', cx: 0, y0: -0.10, cz: 1.0, dx: gapWidth - 0.1, dy: 0.06, dz: 11.8, structuralRole: 'site', acousticRole: 'floor', collision: false });

    // South Porch & Divergence Vestibule walls + J-01 threshold
    const elBThreshold = mb.addBox({ id: 'el-b-threshold', roomId: rmPorch, kind: 'sill', material: 'bronze_patinated', cx: 0, y0: 0, cz: 11.0, dx: 3.2, dy: 0.02, dz: 0.14, structuralRole: 'finish', acousticRole: 'none', collision: false });
    mb.addBox({ id: 'el-b-div-wall-w', roomId: rmDiv, kind: 'wall', material: 'limestone_ashlar', cx: westOuterX - 0.225, y0: 0, cz: 9.0, dx: 0.45, dy: 4.2, dz: 4.4, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    mb.addBox({ id: 'el-b-div-wall-e', roomId: rmDiv, kind: 'wall', material: 'limestone_ashlar', cx: eastOuterX + 0.225, y0: 0, cz: 9.0, dx: 0.45, dy: 4.2, dz: 4.4, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    mb.addBox({ id: 'el-b-div-roof', roomId: rmDiv, kind: 'roof', material: 'timber_soffit', cx: 0, y0: 4.2, cz: 9.0, dx: eastOuterX - westOuterX + 0.9, dy: 0.45, dz: 4.4, structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false });
    mb.addJoint({ id: 'jt-b-threshold', code: 'J-01', name: 'Branching Hall south bronze threshold', elementIds: [elBThreshold], position: [0, 0.01, 11.0], orientation: [0, 0, 1], materials: ['bronze_patinated', 'limestone_honed'], dimensionsMm: { width: 120, proudHeight: 15 } });

    // West Low-Voice Timber Frame (2.4 m tight post rhythm, 3.60 m eave, dense timber slats)
    const westCenterX = 0.5 * (westOuterX + westInnerX);
    for (let i = 0; i <= 5; i++) {
        const pz = 7.0 - i * 2.4;
        mb.addBox({ id: `el-b-w-post-out-${i}`, roomId: rmWestWing, kind: 'pier', material: 'timber_soffit', cx: westOuterX + 0.15, y0: 0, cz: pz, dx: 0.30, dy: westEaveY, dz: 0.30, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
        mb.addBox({ id: `el-b-w-post-in-${i}`, roomId: rmWestWing, kind: 'pier', material: 'timber_soffit', cx: westInnerX - 0.15, y0: 0, cz: pz, dx: 0.30, dy: westEaveY, dz: 0.30, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
    }
    mb.addBox({ id: 'el-b-w-wall-outer', roomId: rmWestWing, kind: 'wall', material: 'limestone_ashlar', cx: westOuterX - 0.225, y0: 0, cz: 1.0, dx: 0.45, dy: westEaveY, dz: 12.0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    mb.addBox({ id: 'el-b-w-slats', roomId: rmWestWing, kind: 'screen', material: 'timber_endgrain', cx: westInnerX - 0.08, y0: 0.4, cz: 5.5, dx: 0.16, dy: westEaveY - 0.6, dz: 2.6, structuralRole: 'secondary', acousticRole: 'screen', collision: true, openFraction: slatOpen });
    // Grounded gable ridge posts carrying West high-inner-edge ridge girder cleanly beneath sloped roof (zero roof protrusion!)
    const westRidgeX = westInnerX - 0.18;
    mb.addBox({ id: 'el-b-w-ridge-post-s', roomId: rmWestWing, kind: 'pier', material: 'timber_soffit', cx: westRidgeX, y0: 0, cz: 6.85, dx: 0.34, dy: westEaveY + 0.52, dz: 0.34, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
    mb.addBox({ id: 'el-b-w-ridge-post-n', roomId: rmWestWing, kind: 'pier', material: 'timber_soffit', cx: westRidgeX, y0: 0, cz: -4.85, dx: 0.34, dy: westEaveY + 0.52, dz: 0.34, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
    const elBWestRidge = mb.addBox({ id: 'el-b-w-ridge', roomId: rmWestWing, kind: 'beam', material: 'timber_soffit', cx: westRidgeX, y0: westEaveY + 0.52, cz: 1.0, dx: 0.36, dy: 0.42, dz: 12.0, structuralRole: 'primary-bearing', acousticRole: 'beam', collision: false });
    mb.addBox({ id: 'el-b-w-roof', roomId: rmWestWing, kind: 'roof', material: 'timber_soffit', cx: westCenterX, y0: westEaveY, cz: 1.0, dx: 5.8, dy: 0.40, dz: 12.0, slopeY: [westEaveY, westEaveY + 1.0], structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false });

    // East High-Voice Clerestory Frame (4.0 m wide post rhythm, tall 5.60 m eave, framed West clerestory)
    const eastCenterX = 0.5 * (eastInnerX + eastOuterX);
    for (let i = 0; i <= 3; i++) {
        const pz = 7.0 - i * 4.0;
        mb.addBox({ id: `el-b-e-post-out-${i}`, roomId: rmEastWing, kind: 'pier', material: 'timber_soffit', cx: eastOuterX - 0.18, y0: 0, cz: pz, dx: 0.36, dy: eastEaveY, dz: 0.36, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
        mb.addBox({ id: `el-b-e-post-in-${i}`, roomId: rmEastWing, kind: 'pier', material: 'timber_soffit', cx: eastInnerX + 0.18, y0: 0, cz: pz, dx: 0.36, dy: eastEaveY, dz: 0.36, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
    }
    mb.addBox({ id: 'el-b-e-wall-outer', roomId: rmEastWing, kind: 'wall', material: 'limestone_ashlar', cx: eastOuterX + 0.225, y0: 0, cz: 1.0, dx: 0.45, dy: eastEaveY, dz: 12.0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    // Continuous structural timber transom sill & eave header framing the East clerestory glazing (zero floating glass!)
    mb.addBox({ id: 'el-b-e-clerestory-sill', roomId: rmEastWing, kind: 'beam', material: 'timber_soffit', cx: eastInnerX + 0.18, y0: 2.82, cz: 1.0, dx: 0.32, dy: 0.28, dz: 12.0, structuralRole: 'primary-bearing', acousticRole: 'beam', collision: false });
    mb.addBox({ id: 'el-b-e-clerestory-head', roomId: rmEastWing, kind: 'beam', material: 'timber_soffit', cx: eastInnerX + 0.18, y0: eastEaveY - 0.24, cz: 1.0, dx: 0.32, dy: 0.24, dz: 12.0, structuralRole: 'primary-bearing', acousticRole: 'beam', collision: false });
    mb.addBox({ id: 'el-b-e-clerestory', roomId: rmEastWing, kind: 'glazing', material: 'glazing_clear', cx: eastInnerX + 0.18, y0: 3.10, cz: 1.0, dx: 0.06, dy: Math.max(1.0, eastEaveY - 3.34), dz: 11.4, structuralRole: 'enclosure', acousticRole: 'none', collision: false });
    // Grounded gable ridge posts carrying East ridge girder cleanly into transfer header (zero floating cantilever!)
    mb.addBox({ id: 'el-b-e-ridge-post-s', roomId: rmEastWing, kind: 'pier', material: 'timber_soffit', cx: eastCenterX, y0: 0, cz: 6.85, dx: 0.36, dy: eastEaveY + 1.05, dz: 0.36, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
    mb.addBox({ id: 'el-b-e-ridge-post-n', roomId: rmEastWing, kind: 'pier', material: 'timber_soffit', cx: eastCenterX, y0: 0, cz: -4.85, dx: 0.36, dy: eastEaveY + 1.05, dz: 0.36, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
    const elBEastRidge = mb.addBox({ id: 'el-b-e-ridge', roomId: rmEastWing, kind: 'beam', material: 'timber_soffit', cx: eastCenterX, y0: eastEaveY + 0.95, cz: 1.0, dx: 0.40, dy: 0.50, dz: 12.0, structuralRole: 'primary-bearing', acousticRole: 'beam', collision: false });
    mb.addBox({ id: 'el-b-e-roof', roomId: rmEastWing, kind: 'roof', material: 'timber_soffit', cx: eastCenterX, y0: eastEaveY, cz: 1.0, dx: 6.6, dy: 0.45, dz: 12.0, slopeY: [eastEaveY + 1.4, eastEaveY], structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false });

    // Timing-responsive clerestory mullion fin anchored cleanly between transom sill & eave header
    const elBTimingFin = mb.addBox({
        id: 'el-b-clerestory-fin-primary',
        roomId: rmEastWing,
        kind: 'beam',
        material: 'bronze_patinated',
        cx: eastInnerX + 0.18, y0: 3.10, cz: timingFinZ, dx: 0.24, dy: Math.max(1.0, eastEaveY - 3.34), dz: 0.22,
        structuralRole: 'secondary', acousticRole: 'beam', collision: false,
    });
    const opBTiming = mb.addOpening({
        id: 'op-b-clerestory-timing-primary',
        hostElementId: elBEastRidge,
        kind: 'clerestory',
        center: [eastInnerX + 0.15, 4.1, timingFinZ],
        width: 1.2, height: Math.max(1.0, eastEaveY - 3.3), sillY: 3.1, revealDepth: 0.36, normal: [-1, 0, 0], glazed: true, connectsRooms: [rmEastWing, rmGapCourt],
    });
    mb.addProvenance({
        id: 'prov-b-rhythm',
        rule: 'rhythm',
        offSwitch: 'rhythm',
        musicalFeature: 'trace.onsets',
        elementIds: [elBTimingFin],
        openingIds: [opBTiming],
        parameter: 'clerestoryFinZ',
        baselineValue: 1.0,
        computedValue: timingFinZ,
        delta: timingShiftZ,
        confidence: ctx.onsets.length > 0 ? 0.92 : 0,
        reason: `Onset timing centroid (u=${round(ctx.globalTimingU, 3)}) offsets the East clerestory bronze fin to Z=${timingFinZ} m.`,
    });

    // Two Cross-Bridges (Low at Z=+3.0 Y=+0.02, Elevated High at Z=-2.0 Y=+0.90 grounded on 4 structural stone piers!)
    mb.addBox({ id: 'el-b-bridge-low-deck', roomId: rmBridgeLow, kind: 'slab', material: 'timber_endgrain', cx: 0, y0: -0.06, cz: 3.0, dx: gapWidth + 0.2, dy: 0.08, dz: 2.2, structuralRole: 'secondary', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-bridge-high-deck', roomId: rmBridgeHigh, kind: 'slab', material: 'timber_endgrain', cx: 0, y0: 0.72, cz: -2.0, dx: gapWidth + 0.4, dy: 0.18, dz: 2.2, structuralRole: 'secondary', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-bridge-high-rail-s', roomId: rmBridgeHigh, kind: 'screen', material: 'bronze_patinated', cx: 0, y0: 0.90, cz: -0.95, dx: gapWidth + 0.2, dy: 0.95, dz: 0.08, structuralRole: 'finish', acousticRole: 'none', collision: true });
    mb.addBox({ id: 'el-b-bridge-high-rail-n', roomId: rmBridgeHigh, kind: 'screen', material: 'bronze_patinated', cx: 0, y0: 0.90, cz: -3.05, dx: gapWidth + 0.2, dy: 0.95, dz: 0.08, structuralRole: 'finish', acousticRole: 'none', collision: true });
    // 4 grounded stone piers carrying the elevated +0.90 m bridge cleanly to the plinth
    for (const [tag, px, pz] of [
        ['sw', westInnerX + 0.3, -1.1],
        ['nw', westInnerX + 0.3, -2.9],
        ['se', eastInnerX - 0.3, -1.1],
        ['ne', eastInnerX - 0.3, -2.9],
    ]) {
        mb.addBox({ id: `el-b-bridge-pier-${tag}`, roomId: rmGapCourt, kind: 'pier', material: 'limestone_ashlar', cx: px, y0: -0.06, cz: pz, dx: 0.38, dy: 0.78, dz: 0.38, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
    }
    // Continuous 1:14 ramps inside West & East wings up to +0.90m high bridge (inset slightly above floor slab to avoid z-fighting)
    mb.addBox({ id: 'el-b-ramp-west', roomId: rmWestWing, kind: 'ramp', material: 'timber_endgrain', cx: westInnerX - 1.1, y0: 0.01, cz: 4.3, dx: 1.6, dy: 0.89, dz: 10.6, slopeY: [0.90, 0.01], structuralRole: 'secondary', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-ramp-east', roomId: rmEastWing, kind: 'ramp', material: 'timber_endgrain', cx: eastInnerX + 1.1, y0: 0.01, cz: 4.3, dx: 1.6, dy: 0.89, dz: 10.6, slopeY: [0.90, 0.01], structuralRole: 'secondary', acousticRole: 'floor', collision: false });

    // Convergence Hall (Z = -14..-5): Explicit boxed transfer header + twin limestone piers + J-08 knife-plate pins + 3 king-post trusses!
    const elBTransferHeader = mb.addBox({ id: 'el-b-transfer-header', roomId: rmHall, kind: 'beam', material: 'timber_soffit', cx: 0, y0: 4.80, cz: -5.0, dx: 20.0, dy: 0.90, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'beam', collision: false });
    const elBTransferPierW = mb.addBox({ id: 'el-b-transfer-pier-w', roomId: rmHall, kind: 'pier', material: 'limestone_ashlar', cx: -7.2, y0: 0, cz: -5.0, dx: 0.75, dy: 4.80, dz: 0.75, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
    const elBTransferPierE = mb.addBox({ id: 'el-b-transfer-pier-e', roomId: rmHall, kind: 'pier', material: 'limestone_ashlar', cx: 7.2, y0: 0, cz: -5.0, dx: 0.75, dy: 4.80, dz: 0.75, structuralRole: 'primary-bearing', acousticRole: 'column', collision: true });
    mb.addJoint({
        id: 'jt-b-knife-w', code: 'J-08', name: 'West ridge girder to transfer header bronze knife-plate',
        elementIds: [elBTransferHeader, elBTransferPierW, elBWestRidge],
        position: [-7.2, 4.80, -5.0], orientation: [0, 0, -1],
        materials: ['timber_soffit', 'bronze_patinated'], dimensionsMm: { shoeH: 350, plateT: 20, boltDia: 28 },
    });
    mb.addJoint({
        id: 'jt-b-knife-e', code: 'J-08', name: 'East ridge girder to transfer header bronze knife-plate',
        elementIds: [elBTransferHeader, elBTransferPierE, elBEastRidge],
        position: [7.2, 4.80, -5.0], orientation: [0, 0, -1],
        materials: ['timber_soffit', 'bronze_patinated'], dimensionsMm: { shoeH: 350, plateT: 20, boltDia: 28 },
    });

    // 3 unified king-post trusses across Convergence Hall
    const trussIds = [];
    for (let k = 0; k < 3; k++) {
        const tz = -7.25 - k * 3.0;
        const tid = mb.addBox({ id: `el-b-truss-chord-${k + 1}`, roomId: rmHall, kind: 'truss', material: 'timber_soffit', cx: 0, y0: 5.40, cz: tz, dx: 19.6, dy: 0.42, dz: 0.32, structuralRole: 'primary-bearing', acousticRole: 'beam', collision: false });
        mb.addBox({ id: `el-b-truss-kingpost-${k + 1}`, roomId: rmHall, kind: 'truss', material: 'timber_soffit', cx: 0, y0: 5.82, cz: tz, dx: 0.32, dy: Math.max(1.0, hallRidgeY - 5.82), dz: 0.32, structuralRole: 'primary-bearing', acousticRole: 'beam', collision: false });
        trussIds.push(tid);
    }
    // Convergence Hall enclosure walls & high roof
    mb.addBox({ id: 'el-b-hall-wall-w', roomId: rmHall, kind: 'wall', material: 'limestone_ashlar', cx: -10.225, y0: 0, cz: -9.5, dx: 0.45, dy: 6.2, dz: 9.0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    mb.addBox({ id: 'el-b-hall-wall-e', roomId: rmHall, kind: 'wall', material: 'limestone_ashlar', cx: 10.225, y0: 0, cz: -9.5, dx: 0.45, dy: 6.2, dz: 9.0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    const elBHallRoofW = mb.addBox({ id: 'el-b-hall-roof-w', roomId: rmHall, kind: 'roof', material: 'timber_soffit', cx: -5.2, y0: 6.2, cz: -9.5, dx: 10.5, dy: 0.45, dz: 9.4, slopeY: [6.2, hallRidgeY + plateRidgeShift], structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false });
    mb.addBox({ id: 'el-b-hall-roof-e', roomId: rmHall, kind: 'roof', material: 'timber_soffit', cx: 5.2, y0: 6.2, cz: -9.5, dx: 10.5, dy: 0.45, dz: 9.4, slopeY: [hallRidgeY + plateRidgeShift, 6.2], structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false });

    // Provenance for Branching Hall
    mb.addProvenance({
        id: 'prov-b-divergence',
        rule: 'phrasing',
        offSwitch: 'phrasing',
        musicalFeature: 'cues.voiceSplit',
        elementIds: [elBWestRidge, elBEastRidge],
        parameter: 'divergenceGapM',
        baselineValue: 4.2,
        computedValue: gapWidth,
        delta: round(gapWidth - 4.2, 2),
        confidence: ctx.splitCue.confidence ?? 0.75,
        reason: `Voice divergence separates the twin timber frames by ${gapWidth} m around the inhabited gap court.`,
    });
    mb.addProvenance({
        id: 'prov-b-convergence-ridge',
        rule: 'energy',
        offSwitch: 'energy',
        musicalFeature: 'cues.energyPeak',
        elementIds: [elBHallRoofW, ...trussIds],
        parameter: 'convergenceRidgeY',
        baselineValue: 7.4,
        computedValue: hallRidgeY,
        delta: round(hallRidgeY - 7.4, 2),
        confidence: ctx.peakCue.confidence ?? 0.8,
        reason: `Peak energy sets the unified Convergence Hall king-post truss ridge to ${hallRidgeY} m.`,
    });
    if (plate.active) {
        mb.addProvenance({
            id: 'prov-b-plate',
            rule: 'plate',
            offSwitch: 'plateInfluence',
            musicalFeature: 'plate.response',
            elementIds: [elBHallRoofW],
            parameter: 'ridgeShift',
            baselineValue: 0,
            computedValue: plateRidgeShift,
            delta: plateRidgeShift,
            confidence: 1,
            reason: `Plate influence (${round(plate.alphaP, 2)}) shifts Convergence Hall ridge by ${plateRidgeShift} m.`,
        });
    }

    // Connected walkable floors
    const flBPorch = mb.addFloor({ id: 'fl-b-porch', roomId: rmPorch, x0: -8, x1: 8, z0: 11, z1: 15, elevationFn: { kind: 'flat', y: 0 }, connects: ['fl-b-div'], clearHeight: 3.8, exterior: true });
    const flBDiv = mb.addFloor({ id: 'fl-b-div', roomId: rmDiv, x0: westOuterX, x1: eastOuterX, z0: 7, z1: 11, elevationFn: { kind: 'flat', y: 0 }, connects: [flBPorch, 'fl-b-west', 'fl-b-east'], clearHeight: 4.2 });
    const flBWest = mb.addFloor({ id: 'fl-b-west', roomId: rmWestWing, x0: westOuterX, x1: westInnerX, z0: -5, z1: 7, elevationFn: { kind: 'flat', y: 0 }, connects: [flBDiv, 'fl-b-bridge-low', 'fl-b-ramp-w', 'fl-b-hall'], clearHeight: westEaveY });
    const flBEast = mb.addFloor({ id: 'fl-b-east', roomId: rmEastWing, x0: eastInnerX, x1: eastOuterX, z0: -5, z1: 7, elevationFn: { kind: 'flat', y: 0 }, connects: [flBDiv, 'fl-b-bridge-low', 'fl-b-ramp-e', 'fl-b-hall'], clearHeight: eastEaveY });
    mb.addFloor({ id: 'fl-b-bridge-low', roomId: rmBridgeLow, x0: westInnerX, x1: eastInnerX, z0: 1.9, z1: 4.1, elevationFn: { kind: 'flat', y: 0 }, connects: [flBWest, flBEast], clearHeight: 3.1, exterior: true });
    const flBRampW = mb.addFloor({ id: 'fl-b-ramp-w', roomId: rmWestWing, x0: westInnerX - 1.9, x1: westInnerX, z0: -1.0, z1: 9.6, elevationFn: { kind: 'ramp', x0: westInnerX - 1.0, z0: 9.6, y0: 0, x1: westInnerX - 1.0, z1: -1.0, y1: 0.90 }, connects: [flBWest, 'fl-b-bridge-high'], clearHeight: 2.7 });
    const flBRampE = mb.addFloor({ id: 'fl-b-ramp-e', roomId: rmEastWing, x0: eastInnerX, x1: eastInnerX + 1.9, z0: -1.0, z1: 9.6, elevationFn: { kind: 'ramp', x0: eastInnerX + 1.0, z0: 9.6, y0: 0, x1: eastInnerX + 1.0, z1: -1.0, y1: 0.90 }, connects: [flBEast, 'fl-b-bridge-high'], clearHeight: 3.5 });
    mb.addFloor({ id: 'fl-b-bridge-high', roomId: rmBridgeHigh, x0: westInnerX, x1: eastInnerX, z0: -3.1, z1: -0.9, elevationFn: { kind: 'flat', y: 0.90 }, connects: [flBRampW, flBRampE], clearHeight: 2.9, exterior: true });
    const flBHall = mb.addFloor({ id: 'fl-b-hall', roomId: rmHall, x0: -10, x1: 10, z0: -14, z1: -5, elevationFn: { kind: 'flat', y: 0 }, connects: [flBWest, flBEast, 'fl-b-loggia'], clearHeight: hallRidgeY });
    mb.addFloor({ id: 'fl-b-loggia', roomId: rmLoggia, x0: -10, x1: 10, z0: -16.2, z1: -14, elevationFn: { kind: 'flat', y: 0 }, connects: [flBHall], clearHeight: 3.6, exterior: true });

    // Routes
    const dur = ctx.duration;
    const bPrimaryWps = [
        { id: 'wp-b-01', name: 'South Porch', beat: '01-porch', x: 0, y: 1.60, z: 13.0, roomId: rmPorch, timeSec: 0 },
        { id: 'wp-b-02', name: 'Divergence Vestibule', beat: '02-divergence', x: 0, y: 1.60, z: 9.0, roomId: rmDiv, timeSec: dur * 0.15 },
        { id: 'wp-b-west-turn', name: 'West Wing Approach', x: westCenterX, y: 1.60, z: 8.6, roomId: rmDiv, timeSec: dur * 0.24 },
        { id: 'wp-b-03', name: 'West Low Wing', beat: '03-west-low', x: westCenterX, y: 1.60, z: 3.0, roomId: rmWestWing, timeSec: dur * 0.35 },
        { id: 'wp-b-04', name: 'Low Cross-Bridge', beat: '04-bridge-low', x: 0, y: 1.60, z: 3.0, roomId: rmBridgeLow, timeSec: dur * 0.48 },
        { id: 'wp-b-bridge-turn', name: 'Bridge Post Approach', x: eastInnerX - 0.8, y: 1.60, z: 2.1, roomId: rmBridgeLow, timeSec: dur * 0.52 },
        { id: 'wp-b-east-turn', name: 'East Bridge Landing', x: eastInnerX + 0.85, y: 1.60, z: 2.05, roomId: rmEastWing, timeSec: dur * 0.56 },
        { id: 'wp-b-05', name: 'East High Wing', beat: '03-east-high', x: eastCenterX, y: 1.60, z: 0.0, roomId: rmEastWing, timeSec: dur * 0.65 },
        { id: 'wp-b-hall-turn', name: 'Between the Hall Piers', x: eastInnerX + 1.6, y: 1.60, z: -6.2, roomId: rmHall, timeSec: dur * 0.76 },
        { id: 'wp-b-06', name: 'Convergence Hall', beat: '05-convergence', x: 0, y: 1.60, z: -9.5, roomId: rmHall, timeSec: dur * 0.85, lookAt: [0, 6.2, -5.0] },
        { id: 'wp-b-07', name: 'North Loggia', beat: '06-loggia', x: 0, y: 1.60, z: -15.0, roomId: rmLoggia, timeSec: dur, lookAt: [0, 2.2, 6.0] },
    ];
    mb.addRoute({ id: 'rt-b-primary', kind: 'primary', name: 'Branching Hall Primary Route', waypoints: bPrimaryWps });
    mb.addRoute({
        id: 'rt-b-reverse', kind: 'reverse', name: 'Branching Hall Reverse Walk',
        waypoints: bPrimaryWps.slice().reverse().map((w, i) => ({ ...w, id: `wp-b-rev-${i + 1}`, timeSec: null })),
    });

    // 6 Locked Review Cameras (Section 4.3)
    const bCams = [
        ['CAM-B1-EXTERIOR', 'Exterior Twin Gables', 'site', [22.0, 3.2, 22.0], [0, 3.8, -2.0], 52, 'exterior', 'Twin asymmetric timber gables converging into unified North truss hall'],
        ['CAM-B2-DIVERGENCE', 'Divergence Vestibule', '02-divergence', [0, 1.60, 10.2], [0, 2.2, -4.0], 58, 'walk', 'Two timber frames splitting asymmetrically around planted gap court'],
        ['CAM-B3-WEST-LOW', 'West Low-Voice Wing', '03-west-low', [westCenterX, 1.60, 6.0], [2.0, 2.2, -2.0], 56, 'walk', 'Low timber wing looking across gap court to bright East clerestory'],
        ['CAM-B4-BRIDGE-CROSS', 'High Bridge Crossing', '04-bridge-high', [0, 2.50, -2.0], [eastCenterX, 2.8, 4.0], 58, 'walk', 'Standing on elevated +0.90m high bridge looking across both wings'],
        ['CAM-B5-TRANSFER-TRUSS', 'Transfer Header & Truss', '05-convergence', [0, 1.60, -11.5], [0, 5.4, -5.0], 62, 'walk', 'Looking up at Z=-5.0 transfer header (J-08) handing load to unified king-post trusses'],
        ['CAM-B6-REVERSE-EXIT', 'North Loggia Reverse', '06-loggia', [0, 1.60, -15.2], [0, 2.2, 4.0], 58, 'walk', 'Looking South back through unified hall into twin diverging frames'],
    ];
    for (const [id, label, beat, position, lookAt, fov, lens, purpose] of bCams) {
        mb.addCamera({ id, label, beat, position, lookAt, fov, lens, purpose });
    }

    // Sightlines
    mb.addSightline({
        id: 'SL-B-AXIAL-CONVERGENCE',
        name: 'Divergence vestibule axial sightline through gap court to transfer header',
        from: [0, 1.60, 9.5],
        to: [0, 5.10, -5.0],
        fromRoomId: rmDiv,
        targetElementId: elBTransferHeader,
        throughOpeningIds: [],
        mustBeUnobstructed: true,
    });

    // Acoustic cells & portals
    mb.addCell({ id: 'cell-b-div', roomId: rmDiv, name: 'Divergence Vestibule', volumeM3: 240, openSkyAreaM2: 4, boundsXZ: [westOuterX, eastOuterX, 7, 11], floorY: 0, ceilingY: 4.2 });
    mb.addCell({ id: 'cell-b-west', roomId: rmWestWing, name: 'West Low Wing', volumeM3: round(5.4 * 12 * westEaveY, 1), openSkyAreaM2: 3.2, boundsXZ: [westOuterX, westInnerX, -5, 7], floorY: 0, ceilingY: westEaveY });
    mb.addCell({ id: 'cell-b-east', roomId: rmEastWing, name: 'East High Wing', volumeM3: round(6.2 * 12 * eastEaveY, 1), openSkyAreaM2: 2.0, boundsXZ: [eastInnerX, eastOuterX, -5, 7], floorY: 0, ceilingY: eastEaveY });
    mb.addCell({ id: 'cell-b-gap', roomId: rmGapCourt, name: 'Gap Court', volumeM3: round(gapWidth * 12 * 6, 1), openSkyAreaM2: round(gapWidth * 12, 1), exterior: true, boundsXZ: [westInnerX, eastInnerX, -5, 7], floorY: 0, ceilingY: 12 });
    mb.addCell({ id: 'cell-b-hall', roomId: rmHall, name: 'Convergence Hall', volumeM3: round(20 * 9 * (0.5 * (6.2 + hallRidgeY)), 1), openSkyAreaM2: 0, boundsXZ: [-10, 10, -14, -5], floorY: 0, ceilingY: hallRidgeY });

    mb.addPortal({ id: 'pt-b-div-w', cellA: 'cell-b-div', cellB: 'cell-b-west', areaM2: 18.0, transmission: 1.0 });
    mb.addPortal({ id: 'pt-b-div-e', cellA: 'cell-b-div', cellB: 'cell-b-east', areaM2: 26.0, transmission: 1.0 });
    mb.addPortal({ id: 'pt-b-w-gap', cellA: 'cell-b-west', cellB: 'cell-b-gap', areaM2: 14.0, transmission: slatOpen });
    mb.addPortal({ id: 'pt-b-e-gap', cellA: 'cell-b-east', cellB: 'cell-b-gap', areaM2: 12.0, transmission: 0.45 });
    mb.addPortal({ id: 'pt-b-w-hall', cellA: 'cell-b-west', cellB: 'cell-b-hall', areaM2: 18.0, transmission: 1.0 });
    mb.addPortal({ id: 'pt-b-e-hall', cellA: 'cell-b-east', cellB: 'cell-b-hall', areaM2: 28.0, transmission: 1.0 });

    mb.sourceDefault = [0, 1.5, -9.5];
    mb.listenerDefault = [westCenterX, 1.6, 2.0];

    mb.rulesSummary = {
        proposal: 'branching-hall',
        gapWidth,
        westEaveY,
        eastEaveY,
        hallRidgeY,
        slatOpen,
        timingFinZ,
        timingShiftZ,
        plateRidgeShift,
        description: 'Two asymmetric heavy-timber post-and-beam frames diverging around an inhabited gap court with level + elevated 1:14 bridges, converging onto a unified king-post truss hall via J-08 knife-plate transfer headers.',
    };

    return mb.finalize(ctx.analysis, recipe);
}

// ============================================================================
// PROPOSAL C — THE EXCAVATED TERRACE (Geological Mass, Depth & Landscape)
// ============================================================================

function buildExcavatedTerrace(ctx, recipe, plate) {
    const sunAz = recipe.parameters?.sunAzimuthDeg ?? 130;
    const sunAlt = recipe.parameters?.sunAltitudeDeg ?? 36;

    const site = {
        extent: [-40, 40, -36, 36],
        compassNorth: [0, 0, -1],
        sun: { azimuthDeg: sunAz, altitudeDeg: sunAlt, direction: sunDirection(sunAz, sunAlt) },
        groundProfile: { kind: 'sloped-terrace', datumY: 0, slopeAxis: 'Z', minY: 0, maxY: 3.6 },
        perimeterDrainage: [
            { id: 'c-drain-1', box: { low: [-9.0, 2.25, 4.0], high: [9.0, 2.38, 4.5] }, material: 'court_gravel' },
            { id: 'c-drain-2', box: { low: [-9.0, 0.45, -5.5], high: [9.0, 0.58, -5.0] }, material: 'court_gravel' },
        ],
        horizonFeatures: [
            { id: 'c-hill-w', kind: 'berm', box: { low: [-38, 0, -28], high: [-12.5, 4.2, 24] }, material: 'court_earth' },
            { id: 'c-hill-e', kind: 'berm', box: { low: [12.5, 0, -28], high: [38, 4.2, 24] }, material: 'court_earth' },
        ],
    };

    const mb = new ModelBuilder('excavated-terrace', 'The Excavated Terrace', recipe, site);

    // Music-driven parameters
    const skyCutWidth = round(clamp(2.8 + 2.4 * Math.max(ctx.meanSilence, ctx.silenceCuts.length > 0 ? 0.35 : 0.15), 2.2, 5.2), 2);
    const deepChamberH = ctx.peakActive
        ? round(clamp(5.6 + 3.2 * (0.55 * ctx.peakDrive + 0.45 * Math.min(1, ctx.peakProm / 0.30)), 5.6, 8.8), 2)
        : ctx.isSilent
          ? 4.2
          : 6.2;
    const regDrop = round(mix(0, (ctx.meanRegister - 0.5) * 0.4, ctx.w('register')), 2);
    const yEntry = 3.60;
    const yCh1 = round(clamp(3.00 + regDrop * 0.3, 2.7, 3.2), 2);
    const ySky1 = round(clamp(2.40 + regDrop * 0.2, 2.1, 2.6), 2);
    const yCh2 = round(clamp(1.20 + regDrop * 0.2, 0.9, 1.5), 2);
    const ySky2 = 0.60;
    const yCh3 = 0.00;

    // Timing-responsive light-slot fin inside Mid Excavated Chamber (1.024s vs 8.192s PCM WAV)
    const timingShiftZ = round((ctx.globalTimingU - 0.5) * 4.4, 3);
    const timingSlotZ = round(-0.5 + timingShiftZ, 3);
    const plateTerraceShift = round(plate.signed(0.4, 0.6) * 0.25, 3);

    // Rooms
    const rmEntry = mb.addRoom({ id: 'rm-c-entry', name: 'South Entry Ridge Datum', beat: '01-ridge', kind: 'terrace', polygonXZ: [[-11.5, 12], [9, 12], [9, 15.5], [-11.5, 15.5]], floorY: yEntry, ceilingY: null });
    const rmCh1 = mb.addRoom({ id: 'rm-c-chamber-1', name: 'Upper Sheltered Chamber', beat: '02-upper', kind: 'interior', polygonXZ: [[-8.5, 6], [8.5, 6], [8.5, 12], [-8.5, 12]], floorY: yCh1, ceilingY: yCh1 + 3.2 });
    const rmSky1 = mb.addRoom({ id: 'rm-c-skycut-1', name: 'First Transverse Sky Court', beat: '03-skycut-1', kind: 'open-court', polygonXZ: [[-9.0, 6 - skyCutWidth], [9.0, 6 - skyCutWidth], [9.0, 6], [-9.0, 6]], floorY: ySky1, ceilingY: null });
    const rmCh2 = mb.addRoom({ id: 'rm-c-chamber-2', name: 'Mid Excavated Chamber', beat: '04-mid', kind: 'interior', polygonXZ: [[-8.5, -3.5], [8.5, -3.5], [8.5, 6 - skyCutWidth], [-8.5, 6 - skyCutWidth]], floorY: yCh2, ceilingY: yCh2 + 4.4 });
    const rmSky2 = mb.addRoom({ id: 'rm-c-skycut-2', name: 'Second Transverse Sky Court', beat: '05-skycut-2', kind: 'open-court', polygonXZ: [[-9.0, -3.5 - skyCutWidth], [9.0, -3.5 - skyCutWidth], [9.0, -3.5], [-9.0, -3.5]], floorY: ySky2, ceilingY: null });
    const rmCh3 = mb.addRoom({ id: 'rm-c-chamber-3', name: 'Deep Terminal Chamber & Overlook', beat: '06-deep', kind: 'interior', polygonXZ: [[-9.0, -14], [9.0, -14], [9.0, -3.5 - skyCutWidth], [-9.0, -3.5 - skyCutWidth]], floorY: yCh3, ceilingY: deepChamberH });
    const rmWestRamp = mb.addRoom({ id: 'rm-c-west-ramp', name: 'Continuous West 1:16 Accessible Ramp', beat: '03-ramp', kind: 'covered-exterior', polygonXZ: [[-11.5, -12], [-9.7, -12], [-9.7, 14], [-11.5, 14]], floorY: 1.8, ceilingY: null });
    const rmRoofTerrace = mb.addRoom({ id: 'rm-c-roof-terrace', name: 'Walkable East Planted Roof Terrace', beat: '02-terrace', kind: 'terrace', polygonXZ: [[9.5, -14], [14.5, -14], [14.5, 14], [9.5, 14]], floorY: 4.2, ceilingY: null });

    // Real Geological Earth Mass & Full-Height Structural Retaining Walls (every roof slab bears solidly down to FFL — ZERO floating roofs!)
    const maxChamberRoofY = Math.max(yCh1 + 3.2, yCh2 + 4.4, deepChamberH);
    mb.addBox({ id: 'el-c-earth-west', roomId: 'site', kind: 'earth-mass', material: 'court_earth', cx: -26.0, y0: -1.0, cz: 0, dx: 27.5, dy: 5.4, dz: 56, slopeY: [5.4, 1.8], structuralRole: 'site', acousticRole: 'none', collision: false });
    mb.addBox({ id: 'el-c-earth-east', roomId: 'site', kind: 'earth-mass', material: 'court_earth', cx: 26.25, y0: -1.0, cz: 0, dx: 27.0, dy: 4.8, dz: 56, slopeY: [4.8, 3.8], structuralRole: 'site', acousticRole: 'none', collision: false });
    // Grounded base earth mass directly beneath walkable East roof terrace (Y = -1.0..3.80, zero air gap!)
    mb.addBox({ id: 'el-c-terrace-earth-base', roomId: 'site', kind: 'earth-mass', material: 'court_earth', cx: 12.0 + plateTerraceShift, y0: -1.0, cz: 0, dx: 5.2, dy: 4.80, dz: 28.0, structuralRole: 'site', acousticRole: 'none', collision: false });
    // Full-height battered limestone retaining walls on West outer of ramp & East outer of chambers
    const elCRetainingW = mb.addBox({ id: 'el-c-retaining-w', roomId: rmWestRamp, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -11.875, y0: -0.5, cz: 0.5, dx: 0.75, dy: maxChamberRoofY + 0.5, dz: 30.0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    const elCRetainingE = mb.addBox({ id: 'el-c-retaining-e', roomId: rmCh2, kind: 'retaining-wall', material: 'limestone_ashlar', cx: 8.875, y0: -0.5, cz: 0.5, dx: 0.75, dy: maxChamberRoofY + 0.5, dz: 30.0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    // Full-height West chamber bearing walls/piers carrying Ch1, Ch2, and Ch3 roof slabs solidly down to floor (open at sky-court landings!)
    mb.addBox({ id: 'el-c-ramp-divider-1', roomId: rmCh1, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -8.875, y0: -0.4, cz: 9.0, dx: 0.75, dy: yCh1 + 3.6, dz: 6.0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    mb.addBox({ id: 'el-c-ramp-divider-2', roomId: rmCh2, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -8.875, y0: -0.4, cz: 0.5 * (6 - skyCutWidth - 3.5), dx: 0.75, dy: yCh2 + 4.8, dz: Math.max(2.0, 9.5 - skyCutWidth), structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    mb.addBox({ id: 'el-c-ramp-divider-3', roomId: rmCh3, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -8.875, y0: -0.4, cz: -10.5, dx: 0.75, dy: deepChamberH + 0.4, dz: 7.5, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });

    // Entry Ridge Threshold (J-01) — target of upward return sightline!
    const elCEntryThreshold = mb.addBox({ id: 'el-c-entry-threshold', roomId: rmEntry, kind: 'sill', material: 'bronze_patinated', cx: 0, y0: yEntry, cz: 12.2, dx: 4.2, dy: 0.45, dz: 0.20, structuralRole: 'finish', acousticRole: 'none', collision: false });
    mb.addJoint({ id: 'jt-c-entry-threshold', code: 'J-01', name: 'Excavated Terrace South ridge bronze datum', elementIds: [elCEntryThreshold], position: [0, yEntry + 0.02, 12.2], orientation: [0, 0, -1], materials: ['bronze_patinated', 'limestone_honed'], dimensionsMm: { width: 120, proudHeight: 15 } });

    // Stepped floor terraces & J-07 bronze step nosings (grounded foundation plinth under South entry ridge!)
    mb.addBox({ id: 'el-c-entry-foundation', roomId: 'site', kind: 'retaining-wall', material: 'limestone_ashlar', cx: -1.0, y0: -1.0, cz: 13.75, dx: 20.96, dy: yEntry + 0.6, dz: 3.46, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false });
    mb.addBox({ id: 'el-c-floor-entry', roomId: rmEntry, kind: 'slab', material: 'limestone_honed', cx: -1.0, y0: yEntry - 0.4, cz: 13.75, dx: 21.0, dy: 0.4, dz: 3.5, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-c-floor-ch1', roomId: rmCh1, kind: 'slab', material: 'limestone_honed', cx: 0, y0: yCh1 - 0.4, cz: 9.0, dx: 17.0, dy: 0.4, dz: 6.0, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-c-floor-sky1', roomId: rmSky1, kind: 'slab', material: 'court_gravel', cx: 0, y0: ySky1 - 0.3, cz: 6.0 - skyCutWidth * 0.5, dx: 18.0, dy: 0.3, dz: skyCutWidth, structuralRole: 'site', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-c-floor-ch2', roomId: rmCh2, kind: 'slab', material: 'limestone_honed', cx: 0, y0: yCh2 - 0.4, cz: 0.5 * (6 - skyCutWidth - 3.5), dx: 17.0, dy: 0.4, dz: Math.max(2.0, 9.5 - skyCutWidth), structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-c-floor-sky2', roomId: rmSky2, kind: 'slab', material: 'court_gravel', cx: 0, y0: ySky2 - 0.3, cz: -3.5 - skyCutWidth * 0.5, dx: 18.0, dy: 0.3, dz: skyCutWidth, structuralRole: 'site', acousticRole: 'floor', collision: false });
    const finalLandingZ = -3.5 - skyCutWidth;
    const tread = 0.38;
    const risers = 4;
    mb.addBox({ id: 'el-c-floor-ch3', roomId: rmCh3, kind: 'slab', material: 'limestone_honed', cx: 0, y0: -0.4, cz: (finalLandingZ - 14) / 2, dx: 18.0, dy: 0.4, dz: finalLandingZ + 14, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    // Match the rounded riser index of evaluateFloorElevation at each tread centre.
    for (let k = 0; k < risers; k++) {
        const depth = k === 0 ? tread / 2 : tread;
        mb.addBox({
            id: `el-c-final-tread-${k + 1}`, roomId: rmCh3, kind: 'stair', material: 'limestone_honed',
            cx: 0, y0: yCh3, cz: finalLandingZ - (k + 0.5) * tread + depth / 2,
            dx: 17, dy: (ySky2 - yCh3) * (1 - k / risers), dz: depth,
            structuralRole: 'primary-bearing', acousticRole: 'riser', collision: false,
        });
    }

    // Step flight + J-07 bronze nosing
    const elCStep1 = mb.addBox({ id: 'el-c-step-flight-1', roomId: rmCh1, kind: 'stair', material: 'limestone_honed', cx: 0, y0: yCh1, cz: 11.4, dx: 6.0, dy: yEntry - yCh1, dz: 1.5, slopeY: [yEntry, yCh1], structuralRole: 'primary-bearing', acousticRole: 'riser', collision: false });
    mb.addJoint({ id: 'jt-c-step-nosing', code: 'J-07', name: 'Stepped limestone tread with inlaid bronze nosing', elementIds: [elCStep1], position: [0, yCh1 + 0.3, 11.4], orientation: [0, 0, -1], materials: ['limestone_honed', 'bronze_patinated'], dimensionsMm: { riser: 150, tread: 380, undercut: 30, nosingW: 25 } });

    // Continuous West 1:16 accessible ramp + J-05 bronze handrail
    mb.addBox({ id: 'el-c-west-ramp-slab', roomId: rmWestRamp, kind: 'ramp', material: 'limestone_honed', cx: -10.6, y0: -0.2, cz: 1.0, dx: 1.8, dy: 3.8, dz: 26.0, slopeY: [yEntry, yCh3], structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    const elCRampHandrail = mb.addBox({ id: 'el-c-ramp-handrail', roomId: rmWestRamp, kind: 'handrail', material: 'bronze_patinated', cx: -11.40, y0: 0.92, cz: 1.0, dx: 0.05, dy: 3.65, dz: 25.5, slopeY: [yEntry + 0.92, yCh3 + 0.92], structuralRole: 'finish', acousticRole: 'none', collision: false });
    mb.addJoint({ id: 'jt-c-ramp-handrail', code: 'J-05', name: 'West 1:16 ramp handrail at retaining wall', elementIds: [elCRampHandrail, elCRetainingW], position: [-11.40, yEntry + 0.92, 13.5], orientation: [1, 0, 0], materials: ['bronze_patinated', 'limestone_ashlar'], dimensionsMm: { diameter: 42, standoff: 70 } });

    // Buried chamber roofs with real >= 1.20 m earth overburden + walkable East roof terrace
    mb.addBox({ id: 'el-c-roof-ch1', roomId: rmCh1, kind: 'roof', material: 'limestone_ashlar', cx: 0, y0: yCh1 + 3.2, cz: 9.0, dx: 18.0, dy: 0.55, dz: 6.0, structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false });
    mb.addBox({ id: 'el-c-overburden-ch1', roomId: rmCh1, kind: 'earth-mass', material: 'court_earth', cx: 0, y0: yCh1 + 3.75, cz: 9.0, dx: 18.0, dy: 1.25, dz: 6.0, structuralRole: 'site', acousticRole: 'none', collision: false });
    const elCRoofCh2 = mb.addBox({ id: 'el-c-roof-ch2', roomId: rmCh2, kind: 'roof', material: 'limestone_ashlar', cx: 0, y0: yCh2 + 4.4, cz: 0.5 * (6 - skyCutWidth - 3.5), dx: 18.0, dy: 0.55, dz: Math.max(2.0, 9.5 - skyCutWidth), structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false });
    mb.addBox({ id: 'el-c-overburden-ch2', roomId: rmCh2, kind: 'earth-mass', material: 'court_earth', cx: 0, y0: yCh2 + 4.95, cz: 0.5 * (6 - skyCutWidth - 3.5), dx: 18.0, dy: 1.25, dz: Math.max(2.0, 9.5 - skyCutWidth), structuralRole: 'site', acousticRole: 'none', collision: false });
    const elCRoofCh3 = mb.addBox({ id: 'el-c-roof-ch3', roomId: rmCh3, kind: 'roof', material: 'limestone_ashlar', cx: 0, y0: deepChamberH, cz: -10.5, dx: 18.5, dy: 0.60, dz: 7.5, structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false });
    // Walkable East roof terrace parapet & deck (Y = 4.20 m)
    mb.addBox({ id: 'el-c-roof-terrace-deck', roomId: rmRoofTerrace, kind: 'slab', material: 'limestone_honed', cx: 12.0 + plateTerraceShift, y0: 3.80, cz: 0, dx: 5.0, dy: 0.40, dz: 28.0, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-c-roof-terrace-parapet', roomId: rmRoofTerrace, kind: 'wall', material: 'limestone_ashlar', cx: 9.45, y0: 4.20, cz: 0, dx: 0.45, dy: 1.05, dz: 28.0, structuralRole: 'enclosure', acousticRole: 'wall', collision: true });

    // Timing-responsive light-slot fin in Mid Excavated Chamber
    const elCTimingFin = mb.addBox({
        id: 'el-c-lightslot-fin-primary',
        roomId: rmCh2,
        kind: 'beam',
        material: 'bronze_patinated',
        cx: 8.35, y0: yCh2 + 2.4, cz: timingSlotZ, dx: 0.35, dy: 1.6, dz: 0.22,
        structuralRole: 'secondary', acousticRole: 'beam', collision: false,
    });
    const opCTimingSlot = mb.addOpening({
        id: 'op-c-lightslot-timing-primary',
        hostElementId: elCRetainingE,
        kind: 'clerestory',
        center: [8.65, yCh2 + 3.2, timingSlotZ],
        width: 1.4, height: 1.2, sillY: yCh2 + 2.6, revealDepth: 0.75, normal: [-1, 0, 0], glazed: true, connectsRooms: [rmCh2, 'exterior'],
    });

    // Open sky cut apertures
    const opSky1 = mb.addOpening({ id: 'op-c-skycut-1', hostElementId: elCRoofCh2, kind: 'sky-cut', center: [0, ySky1 + 3.8, 6 - skyCutWidth * 0.5], width: 18.0, height: skyCutWidth, sillY: ySky1, revealDepth: 1.8, normal: [0, 1, 0], glazed: false, connectsRooms: [rmSky1, 'exterior'] });
    const opSky2 = mb.addOpening({ id: 'op-c-skycut-2', hostElementId: elCRoofCh3, kind: 'sky-cut', center: [0, ySky2 + 3.8, -3.5 - skyCutWidth * 0.5], width: 18.0, height: skyCutWidth, sillY: ySky2, revealDepth: 1.8, normal: [0, 1, 0], glazed: false, connectsRooms: [rmSky2, 'exterior'] });

    // Provenance
    mb.addProvenance({
        id: 'prov-c-rhythm',
        rule: 'rhythm',
        offSwitch: 'rhythm',
        musicalFeature: 'trace.onsets',
        elementIds: [elCTimingFin],
        openingIds: [opCTimingSlot],
        parameter: 'lightSlotZ',
        baselineValue: -0.5,
        computedValue: timingSlotZ,
        delta: timingShiftZ,
        confidence: ctx.onsets.length > 0 ? 0.92 : 0,
        reason: `Fine onset timing (u=${round(ctx.globalTimingU, 3)}) positions the Mid Chamber retaining-wall light slot at Z=${timingSlotZ} m.`,
    });
    mb.addProvenance({
        id: 'prov-c-skycuts',
        rule: 'timbre',
        offSwitch: 'timbre',
        musicalFeature: 'cues.silenceCuts',
        elementIds: [elCRoofCh2],
        openingIds: [opSky1, opSky2],
        parameter: 'skyCutWidthM',
        baselineValue: 2.8,
        computedValue: skyCutWidth,
        delta: round(skyCutWidth - 2.8, 2),
        confidence: 0.8,
        reason: `Silence ratio and breath cuts carve ${skyCutWidth} m wide open transverse sky courts through the earth embankment.`,
    });
    mb.addProvenance({
        id: 'prov-c-deep-height',
        rule: 'energy',
        offSwitch: 'energy',
        musicalFeature: 'cues.energyPeak',
        elementIds: [elCRoofCh3],
        parameter: 'deepChamberHeightM',
        baselineValue: 6.2,
        computedValue: deepChamberH,
        delta: round(deepChamberH - 6.2, 2),
        confidence: ctx.peakCue.confidence ?? 0.8,
        reason: `Peak energy sets the deepest excavated chamber clear height to ${deepChamberH} m.`,
    });
    if (plate.active) {
        mb.addProvenance({
            id: 'prov-c-plate',
            rule: 'plate',
            offSwitch: 'plateInfluence',
            musicalFeature: 'plate.response',
            elementIds: [elCRetainingE],
            parameter: 'terraceShiftX',
            baselineValue: 0,
            computedValue: plateTerraceShift,
            delta: plateTerraceShift,
            confidence: 1,
            reason: `Plate influence (${round(plate.alphaP, 2)}) shifts the East terrace slab by ${plateTerraceShift} m.`,
        });
    }

    // Connected walkable floors (stepped chambers + parallel continuous 1:16 ramp + walkable roof terrace)
    const flCEntry = mb.addFloor({ id: 'fl-c-entry', roomId: rmEntry, x0: -11.5, x1: 9.0, z0: 12.0, z1: 15.5, elevationFn: { kind: 'flat', y: yEntry }, connects: ['fl-c-ch1', 'fl-c-west-ramp', 'fl-c-roof-terrace'], clearHeight: 12.0, exterior: true });
    const flCCh1 = mb.addFloor({ id: 'fl-c-ch1', roomId: rmCh1, x0: -8.5, x1: 8.5, z0: 6.0, z1: 12.0, elevationFn: { kind: 'stepped', x0: 0, z0: 12.0, y0: yEntry, x1: 0, z1: 6.0, y1: yCh1, risers: 4 }, connects: [flCEntry, 'fl-c-sky1'], clearHeight: 3.2 });
    const flCSky1 = mb.addFloor({ id: 'fl-c-sky1', roomId: rmSky1, x0: -9.0, x1: 9.0, z0: 6.0 - skyCutWidth, z1: 6.0, elevationFn: { kind: 'stepped', x0: 0, z0: 6.0, y0: yCh1, x1: 0, z1: 6.0 - skyCutWidth, y1: ySky1, risers: 4 }, connects: [flCCh1, 'fl-c-ch2'], clearHeight: 12.0, exterior: true });
    const flCCh2 = mb.addFloor({ id: 'fl-c-ch2', roomId: rmCh2, x0: -8.5, x1: 8.5, z0: -3.5, z1: 6.0 - skyCutWidth, elevationFn: { kind: 'stepped', x0: 0, z0: 6.0 - skyCutWidth, y0: ySky1, x1: 0, z1: -3.5, y1: yCh2, risers: 8 }, connects: [flCSky1, 'fl-c-sky2'], clearHeight: 4.4 });
    const flCSky2 = mb.addFloor({ id: 'fl-c-sky2', roomId: rmSky2, x0: -9.0, x1: 9.0, z0: -3.5 - skyCutWidth, z1: -3.5, elevationFn: { kind: 'stepped', x0: 0, z0: -3.5, y0: yCh2, x1: 0, z1: -3.5 - skyCutWidth, y1: ySky2, risers: 4 }, connects: [flCCh2, 'fl-c-ch3'], clearHeight: 12.0, exterior: true });
    const flCCh3 = mb.addFloor({ id: 'fl-c-ch3', roomId: rmCh3, x0: -9.0, x1: 9.0, z0: -14.0, z1: finalLandingZ, elevationFn: { kind: 'stepped', x0: 0, z0: finalLandingZ, y0: ySky2, x1: 0, z1: finalLandingZ - risers * tread, y1: yCh3, risers }, connects: [flCSky2, 'fl-c-west-ramp'], clearHeight: deepChamberH - ySky2 });
    mb.addFloor({ id: 'fl-c-west-ramp', roomId: rmWestRamp, x0: -11.5, x1: -9.7, z0: -12.0, z1: 14.0, elevationFn: { kind: 'ramp', x0: -10.6, z0: 14.0, y0: yEntry, x1: -10.6, z1: -12.0, y1: yCh3 }, connects: [flCEntry, flCCh3], clearHeight: 6.0, exterior: true });
    mb.addFloor({ id: 'fl-c-roof-terrace', roomId: rmRoofTerrace, x0: 9.5, x1: 14.5, z0: -14.0, z1: 14.0, elevationFn: { kind: 'flat', y: 4.2 }, connects: [flCEntry], clearHeight: 12.0, exterior: true });

    // Routes (Primary stepped descent, Accessible 1:16 West ramp, Reverse ascent)
    const dur = ctx.duration;
    const cPrimaryWps = [
        { id: 'wp-c-01', name: 'South Entry Ridge', beat: '01-ridge', x: 0, y: yEntry + 1.60, z: 13.5, roomId: rmEntry, timeSec: 0, lookAt: [0, 1.8, -8.0] },
        { id: 'wp-c-02', name: 'Upper Chamber', beat: '02-upper', x: 0, y: yCh1 + 1.60, z: 9.0, roomId: rmCh1, timeSec: dur * 0.20 },
        { id: 'wp-c-03', name: 'First Sky Court', beat: '03-skycut-1', x: 0, y: ySky1 + 1.60, z: 6.0 - skyCutWidth * 0.5, roomId: rmSky1, timeSec: dur * 0.40 },
        { id: 'wp-c-04', name: 'Mid Excavated Chamber', beat: '04-mid', x: 0, y: yCh2 + 1.60, z: -0.5, roomId: rmCh2, timeSec: dur * 0.60 },
        { id: 'wp-c-05', name: 'Second Sky Court', beat: '05-skycut-2', x: 0, y: ySky2 + 1.60, z: -3.5 - skyCutWidth * 0.5, roomId: rmSky2, timeSec: dur * 0.80 },
        { id: 'wp-c-06', name: 'Deep Chamber Overlook', beat: '06-deep', x: 0, y: yCh3 + 1.60, z: -10.5, roomId: rmCh3, timeSec: dur, lookAt: [0, yEntry + 0.5, 13.0] },
    ];
    mb.addRoute({ id: 'rt-c-primary', kind: 'primary', name: 'Excavated Terrace Stepped Descent', waypoints: cPrimaryWps });
    mb.addRoute({
        id: 'rt-c-ramp', kind: 'branch', name: 'Continuous West 1:16 Accessible Ramp',
        waypoints: [
            { id: 'wp-c-r1', name: 'Ramp Top', x: -10.6, y: yEntry + 1.60, z: 13.0, roomId: rmWestRamp },
            { id: 'wp-c-r2', name: 'Ramp Mid', x: -10.6, y: 1.8 + 1.60, z: 1.0, roomId: rmWestRamp },
            { id: 'wp-c-r3', name: 'Ramp Bottom', x: -10.6, y: yCh3 + 1.60, z: -11.0, roomId: rmWestRamp },
        ],
    });
    mb.addRoute({
        id: 'rt-c-reverse', kind: 'reverse', name: 'Excavated Terrace Upward Return',
        waypoints: cPrimaryWps.slice().reverse().map((w, i) => ({ ...w, id: `wp-c-rev-${i + 1}`, timeSec: null })),
    });

    // Unobstructed long axial upward return sightline to South Entry bronze datum!
    mb.addSightline({
        id: 'SL-C-DATUM-RETURN',
        name: 'Long axial upward sightline from Deep Chamber back to South Entry bronze datum',
        from: [0, yCh3 + 1.60, -10.5],
        to: [0, yEntry + 0.45, 12.2],
        fromRoomId: rmCh3,
        targetElementId: elCEntryThreshold,
        throughOpeningIds: [],
        mustBeUnobstructed: true,
    });

    // 6 Locked Review Cameras (Section 5.4)
    const cCams = [
        ['CAM-C1-EXTERIOR-RIDGE', 'Exterior Ridge & Terrace', 'site', [22.0, 7.5, 18.0], [0, 2.5, -2.0], 52, 'exterior', 'Earth embankment, walkable roof terrace parapet, and carved transverse sky slots'],
        ['CAM-C2-ENTRY-DESCENT', 'Entry Ridge Descent', '01-ridge', [0, yEntry + 1.60, 14.2], [0, 1.5, -10.0], 56, 'walk', 'Standing at South Entry datum looking North down stepped sequence and sky courts'],
        ['CAM-C3-RAMP-RETAINING', 'West 1:16 Ramp', '03-ramp', [-10.6, 3.8, 9.0], [-10.6, 1.6, -8.0], 56, 'walk', 'Continuous West 1:16 ramp showing J-05 bronze handrail and battered limestone retaining wall'],
        ['CAM-C4-SKYCUT-OPEN', 'Transverse Sky Court', '03-skycut-1', [-3.0, ySky1 + 1.60, 4.5], [6.0, 5.2, 4.5], 62, 'walk', 'Inside transverse sky court looking up at real 1.25 m earth overburden and roof terrace edge'],
        ['CAM-C5-DEEP-CHAMBER', 'Deep Terminal Chamber', '06-deep', [-3.0, yCh3 + 1.60, -11.5], [2.0, 4.8, -8.0], 60, 'walk', 'Inside lowest excavated chamber under deep carved stone roof'],
        ['CAM-C6-RETURN-UPWARD', 'Upward Return Sightline', '06-deep', [0, yCh3 + 1.60, -10.5], [0, yEntry + 0.4, 13.0], 54, 'walk', 'Looking South-Upward from lower chamber back through sky cuts to South Entry datum'],
    ];
    for (const [id, label, beat, position, lookAt, fov, lens, purpose] of cCams) {
        mb.addCamera({ id, label, beat, position, lookAt, fov, lens, purpose });
    }

    // Acoustics
    mb.addCell({ id: 'cell-c-ch1', roomId: rmCh1, name: 'Upper Chamber', volumeM3: 326, openSkyAreaM2: 4, boundsXZ: [-8.5, 8.5, 6, 12], floorY: yCh1, ceilingY: yCh1 + 3.2 });
    mb.addCell({ id: 'cell-c-sky1', roomId: rmSky1, name: 'First Sky Court', volumeM3: round(18 * skyCutWidth * 6, 1), openSkyAreaM2: round(18 * skyCutWidth, 1), exterior: true, boundsXZ: [-9, 9, 6 - skyCutWidth, 6], floorY: ySky1, ceilingY: 12 });
    mb.addCell({ id: 'cell-c-ch2', roomId: rmCh2, name: 'Mid Chamber', volumeM3: 440, openSkyAreaM2: 0, boundsXZ: [-8.5, 8.5, -3.5, 6 - skyCutWidth], floorY: yCh2, ceilingY: yCh2 + 4.4 });
    mb.addCell({ id: 'cell-c-sky2', roomId: rmSky2, name: 'Second Sky Court', volumeM3: round(18 * skyCutWidth * 6, 1), openSkyAreaM2: round(18 * skyCutWidth, 1), exterior: true, boundsXZ: [-9, 9, -3.5 - skyCutWidth, -3.5], floorY: ySky2, ceilingY: 12 });
    mb.addCell({ id: 'cell-c-ch3', roomId: rmCh3, name: 'Deep Terminal Chamber', volumeM3: round(18 * 7 * deepChamberH, 1), openSkyAreaM2: 8, boundsXZ: [-9, 9, -14, -3.5 - skyCutWidth], floorY: yCh3, ceilingY: deepChamberH });

    mb.addPortal({ id: 'pt-c-1-s1', cellA: 'cell-c-ch1', cellB: 'cell-c-sky1', areaM2: 24.0, transmission: 1.0 });
    mb.addPortal({ id: 'pt-c-s1-2', cellA: 'cell-c-sky1', cellB: 'cell-c-ch2', areaM2: 28.0, transmission: 1.0 });
    mb.addPortal({ id: 'pt-c-2-s2', cellA: 'cell-c-ch2', cellB: 'cell-c-sky2', areaM2: 28.0, transmission: 1.0 });
    mb.addPortal({ id: 'pt-c-s2-3', cellA: 'cell-c-sky2', cellB: 'cell-c-ch3', areaM2: 32.0, transmission: 1.0 });

    mb.sourceDefault = [0, yCh3 + 1.5, -10.5];
    mb.listenerDefault = [0, yCh2 + 1.6, 0.0];

    mb.rulesSummary = {
        proposal: 'excavated-terrace',
        skyCutWidth,
        deepChamberH,
        yEntry,
        yCh1,
        yCh2,
        yCh3,
        timingSlotZ,
        timingShiftZ,
        plateTerraceShift,
        description: 'Geological hillside excavation descending from Y=+3.60 m to 0.00 m with real 1.25 m earth overburden, continuous West 1:16 accessible ramp, alternating sheltered chambers and open transverse sky courts, and upward axial return sightline.',
    };

    return mb.finalize(ctx.analysis, recipe);
}

// ============================================================================
// PUBLIC GENERATOR ENTRYPOINT
// ============================================================================

export function generateBuildingModel(analysis, recipeInput = null, plate = null) {
    const pid = normalizeProposalId(recipeInput?.proposalId || 'returning-court');
    if (!PROPOSAL_IDS.includes(pid)) {
        throw Error(`Unsupported architectural proposal "${recipeInput?.proposalId}". Expected one of: ${PROPOSAL_IDS.join(', ')}.`);
    }
    const recipe = recipeInput ? defaultRecipe(pid, recipeInput) : defaultRecipe(pid);
    const check = validateRecipe(recipe);
    if (!check.ok) {
        throw Error('Invalid recipe: ' + check.errors.map((e) => e.message).join(' '));
    }

    const ctx = extractMusicalContext(analysis, recipe);
    const plateSampler = createPlateSampler(plate, recipe.rules.plateInfluence);

    if (pid === 'returning-court') return buildReturningCourt(ctx, recipe, plateSampler);
    if (pid === 'branching-hall') return buildBranchingHall(ctx, recipe, plateSampler);
    return buildExcavatedTerrace(ctx, recipe, plateSampler);
}
