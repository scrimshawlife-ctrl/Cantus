// @ts-check
// Constrained Inverse Acoustic Tuning for Cantus (`cantus/architecture/2`).
// Optimizes strictly 4 non-structural acoustic parameters via bounded coordinate
// descent + Nelder-Mead simplex in < 60 ms without altering wall footprints,
// structural wall thicknesses, or circulation clearances. Emits explicit
// before/after provenance[] entries and runs validateBuildingModel() before committing.

import {
    airProperties,
    evaluateCoupledMidbandFast,
    evaluateRoomAcoustics,
    locateAcousticCell,
    prepareInverseCoupledBuckets,
} from './acoustics.mjs';
import { contentHash, validateBuildingModel } from './schema.mjs';

export const INVERSE_PARAM_BOUNDS = Object.freeze({
    timberSlatOpenFraction: Object.freeze({
        min: 0.10,
        max: 0.65,
        default: 0.30,
        label: 'Timber slat open fraction',
        unit: '',
    }),
    acousticScreenOpenFraction: Object.freeze({
        min: 0.15,
        max: 0.75,
        default: 0.45,
        label: 'Acoustic screen open fraction',
        unit: '',
    }),
    courtGravelRatio: Object.freeze({
        min: 0.00,
        max: 1.00,
        default: 0.50,
        label: 'Court gravel vs. hard paving ratio',
        unit: '',
    }),
    lanternHeightDelta: Object.freeze({
        min: -0.15,
        max: 0.15,
        default: 0.00,
        label: 'Lantern height delta',
        unit: '%',
    }),
});

export const CUSTOM_T30_BOUNDS = Object.freeze({ min: 0.55, max: 2.50, step: 0.05 });

export const ACOUSTIC_TARGET_PRESETS = Object.freeze([
    Object.freeze({
        id: 'intimate-chamber',
        label: 'Intimate Chamber',
        description: 'Crisp articulation and tight decay (T30 ≈ 0.70 s, C80 ≥ +4 dB)',
        targetT30Sec: 0.70,
        targetC80Db: 4.5,
        minC80Db: 4.0,
    }),
    Object.freeze({
        id: 'recital-court',
        label: 'Recital Court',
        description: 'Balanced chamber resonance (T30 ≈ 1.25 s, C80 ≈ +1 dB)',
        targetT30Sec: 1.25,
        targetC80Db: 1.0,
        minC80Db: null,
    }),
    Object.freeze({
        id: 'resonant-lantern',
        label: 'Resonant Lantern',
        description: 'Enveloping reverberant bloom (T30 ≈ 2.10 s, C80 ≈ -2 dB)',
        targetT30Sec: 2.10,
        targetC80Db: -2.0,
        minC80Db: null,
    }),
]);

const PARAM_KEYS = /** @type {const} */ ([
    'timberSlatOpenFraction',
    'acousticScreenOpenFraction',
    'courtGravelRatio',
    'lanternHeightDelta',
]);

/** @type {WeakMap<object, any>} */
const BUCKETS_CACHE = new WeakMap();
/** @type {WeakMap<object, any>} */
const SNAP_CACHE = new WeakMap();

/**
 * Targeted immutable clone of only the model branches touched by inverse acoustic tuning
 * (~10x faster than structuredClone over full faces/buffers while leaving `model` untouched).
 * @param {any} model
 */
function cloneModelForTuning(model) {
    return {
        ...model,
        rooms: Array.isArray(model.rooms) ? model.rooms.map((r) => ({ ...r })) : [],
        elements: Array.isArray(model.elements)
            ? model.elements.map((el) => ({
                  ...el,
                  ...(el.bounds
                      ? {
                            bounds: {
                                ...el.bounds,
                                low: Array.isArray(el.bounds.low) ? el.bounds.low.slice() : el.bounds.low,
                                high: Array.isArray(el.bounds.high) ? el.bounds.high.slice() : el.bounds.high,
                            },
                        }
                      : {}),
                  ...(el.solid
                      ? {
                            solid: {
                                ...el.solid,
                                origin: Array.isArray(el.solid.origin) ? el.solid.origin.slice() : el.solid.origin,
                                size: Array.isArray(el.solid.size) ? el.solid.size.slice() : el.solid.size,
                            },
                        }
                      : {}),
              }))
            : [],
        acoustics: model.acoustics
            ? {
                  ...model.acoustics,
                  cells: Array.isArray(model.acoustics.cells)
                      ? model.acoustics.cells.map((c) => ({ ...c }))
                      : [],
                  portals: Array.isArray(model.acoustics.portals)
                      ? model.acoustics.portals.map((p) => ({ ...p }))
                      : [],
              }
            : model.acoustics,
        rules: model.rules
            ? {
                  ...model.rules,
                  ...(model.rules.summary ? { summary: { ...model.rules.summary } } : {}),
              }
            : model.rules,
        provenance: Array.isArray(model.provenance) ? model.provenance.slice() : [],
    };
}

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
}

/**
 * @param {number} v
 * @param {number} [d=4]
 */
function round(v, d = 4) {
    if (!Number.isFinite(v)) return 0;
    const f = 10 ** d;
    return Math.round(v * f) / f;
}

/**
 * Clamp a parameter object strictly to the 4 non-structural inverse-acoustic bounds.
 * @param {any} raw
 */
export function clampAcousticParameters(raw = {}) {
    return {
        timberSlatOpenFraction: round(
            clamp(
                Number.isFinite(raw?.timberSlatOpenFraction)
                    ? raw.timberSlatOpenFraction
                    : INVERSE_PARAM_BOUNDS.timberSlatOpenFraction.default,
                INVERSE_PARAM_BOUNDS.timberSlatOpenFraction.min,
                INVERSE_PARAM_BOUNDS.timberSlatOpenFraction.max,
            ),
            4,
        ),
        acousticScreenOpenFraction: round(
            clamp(
                Number.isFinite(raw?.acousticScreenOpenFraction)
                    ? raw.acousticScreenOpenFraction
                    : INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.default,
                INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.min,
                INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.max,
            ),
            4,
        ),
        courtGravelRatio: round(
            clamp(
                Number.isFinite(raw?.courtGravelRatio)
                    ? raw.courtGravelRatio
                    : INVERSE_PARAM_BOUNDS.courtGravelRatio.default,
                INVERSE_PARAM_BOUNDS.courtGravelRatio.min,
                INVERSE_PARAM_BOUNDS.courtGravelRatio.max,
            ),
            4,
        ),
        lanternHeightDelta: round(
            clamp(
                Number.isFinite(raw?.lanternHeightDelta)
                    ? raw.lanternHeightDelta
                    : INVERSE_PARAM_BOUNDS.lanternHeightDelta.default,
                INVERSE_PARAM_BOUNDS.lanternHeightDelta.min,
                INVERSE_PARAM_BOUNDS.lanternHeightDelta.max,
            ),
            4,
        ),
    };
}

/**
 * Extract the current baseline values of the 4 non-structural acoustic parameters from a model.
 * @param {any} model
 */
export function extractBaselineAcousticParameters(model) {
    const elements = Array.isArray(model?.elements) ? model.elements : [];
    const timberSlatEl = elements.find(
        (el) =>
            Number.isFinite(el?.acousticSlatOpenFraction) ||
            (el?.kind === 'screen' && el?.material === 'timber_endgrain' && Number.isFinite(el?.openFraction)),
    );
    const screenEl = elements.find(
        (el) =>
            Number.isFinite(el?.acousticScreenOpenFraction) ||
            (el?.kind === 'screen' && el?.material !== 'timber_endgrain' && el?.acousticRole === 'screen' && Number.isFinite(el?.openFraction)),
    );
    const gravelEl = elements.find((el) => Number.isFinite(el?.acousticGravelRatio));

    return clampAcousticParameters({
        timberSlatOpenFraction:
            timberSlatEl?.acousticSlatOpenFraction ??
            timberSlatEl?.openFraction ??
            INVERSE_PARAM_BOUNDS.timberSlatOpenFraction.default,
        acousticScreenOpenFraction:
            screenEl?.acousticScreenOpenFraction ??
            screenEl?.openFraction ??
            INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.default,
        courtGravelRatio: gravelEl?.acousticGravelRatio ?? INVERSE_PARAM_BOUNDS.courtGravelRatio.default,
        lanternHeightDelta: Number.isFinite(model?.acousticTuning?.parameters?.lanternHeightDelta)
            ? model.acousticTuning.parameters.lanternHeightDelta
            : 0,
    });
}

/**
 * Resolve a target specification from preset ID string or custom `{ targetT30Sec, targetC80Db?, minC80Db?, presetId?, label? }`.
 * @param {string | { presetId?: string, id?: string, label?: string, targetT30Sec?: number, targetC80Db?: number | null, minC80Db?: number | null }} targetInput
 */
export function resolveAcousticTarget(targetInput) {
    if (typeof targetInput === 'string') {
        const preset = ACOUSTIC_TARGET_PRESETS.find((p) => p.id === targetInput);
        if (!preset) {
            throw Error(`Unknown acoustic target preset "${targetInput}".`);
        }
        return {
            presetId: preset.id,
            label: preset.label,
            targetT30Sec: preset.targetT30Sec,
            targetC80Db: preset.targetC80Db,
            minC80Db: preset.minC80Db,
        };
    }
    if (targetInput && typeof targetInput === 'object') {
        const pid = targetInput.presetId || targetInput.id || null;
        const preset = pid ? ACOUSTIC_TARGET_PRESETS.find((p) => p.id === pid) : null;
        const t30 = clamp(
            Number.isFinite(targetInput.targetT30Sec)
                ? targetInput.targetT30Sec
                : preset?.targetT30Sec ?? 1.25,
            CUSTOM_T30_BOUNDS.min,
            CUSTOM_T30_BOUNDS.max,
        );
        return {
            presetId: preset ? preset.id : 'custom',
            label: targetInput.label || preset?.label || `Custom T30 (${t30.toFixed(2)} s)`,
            targetT30Sec: round(t30, 3),
            targetC80Db: Number.isFinite(targetInput.targetC80Db)
                ? targetInput.targetC80Db
                : preset?.targetC80Db ?? null,
            minC80Db: Number.isFinite(targetInput.minC80Db)
                ? targetInput.minC80Db
                : preset?.minC80Db ?? null,
        };
    }
    throw Error('Acoustic target must be a preset ID or { targetT30Sec } object.');
}

/**
 * Snapshot immutable structural/baseline geometry references on a model so repeated
 * in-place evaluations during optimization never drift or compound deltas.
 * @param {any} model
 */
function captureTuningBaseSnapshot(model) {
    if (model && typeof model === 'object' && SNAP_CACHE.has(model)) {
        return SNAP_CACHE.get(model);
    }
    const cells = (model?.acoustics?.cells || []).map((c) => ({
        id: c.id,
        roomId: c.roomId,
        exterior: Boolean(c.exterior),
        volumeM3: c.volumeM3,
        openSkyAreaM2: c.openSkyAreaM2 || 0,
        floorY: c.floorY ?? 0,
        ceilingY: c.ceilingY ?? 3.4,
    }));
    const portals = (model?.acoustics?.portals || []).map((p) => ({
        id: p.id,
        cellA: p.cellA,
        cellB: p.cellB,
        transmission: Number.isFinite(p.transmission) ? p.transmission : 1,
    }));
    const rooms = (model?.rooms || []).map((r) => ({
        id: r.id,
        kind: r.kind,
        floorY: r.floorY ?? 0,
        ceilingY: r.ceilingY ?? null,
        clearVolumeM3: r.clearVolumeM3 ?? null,
    }));

    // Pick lantern cell (or highest enclosed interior cell if model has no explicit lantern cell)
    let lanternCellIdx = cells.findIndex((c) => /lantern/i.test(c.id));
    if (lanternCellIdx < 0) {
        let bestH = -1;
        for (let i = 0; i < cells.length; i++) {
            if (cells[i].exterior) continue;
            const h = cells[i].ceilingY - cells[i].floorY;
            if (h > bestH) {
                bestH = h;
                lanternCellIdx = i;
            }
        }
    }

    const openCourtRoomIds = new Set(
        rooms.filter((r) => r.kind === 'open-court' || r.kind === 'terrace').map((r) => r.id),
    );
    const exteriorCellIds = new Set(cells.filter((c) => c.exterior).map((c) => c.id));
    const lanternRoomId = lanternCellIdx >= 0 ? cells[lanternCellIdx].roomId : null;

    const elements = (model?.elements || []).map((el) => ({
        id: el.id,
        kind: el.kind,
        material: el.material,
        roomId: el.roomId,
        acousticRole: el.acousticRole,
        openFraction: el.openFraction,
        boundsLowY: el.bounds?.low?.[1] ?? null,
        boundsHighY: el.bounds?.high?.[1] ?? null,
        solidOriginY: el.solid?.origin?.[1] ?? null,
        solidSizeY: el.solid?.size?.[1] ?? null,
    }));

    const snap = { cells, portals, rooms, elements, lanternCellIdx, lanternRoomId, openCourtRoomIds, exteriorCellIds };
    if (model && typeof model === 'object') SNAP_CACHE.set(model, snap);
    return snap;
}

/**
 * Mutate a cloned model in-place with the 4 strictly bounded non-structural acoustic parameters,
 * using `baseSnap` as reference so repeated evaluations are exact and idempotent.
 *
 * NEVER alters wall XZ footprints, structural wall thicknesses, floor elevations, or circulation clearances.
 *
 * @param {any} targetModel
 * @param {ReturnType<typeof captureTuningBaseSnapshot>} baseSnap
 * @param {{ timberSlatOpenFraction?: number, acousticScreenOpenFraction?: number, courtGravelRatio?: number, lanternHeightDelta?: number }} rawParams
 * @param {boolean} [syncGeometry=false]
 */
function applyParametersInPlace(targetModel, baseSnap, rawParams, syncGeometry = false) {
    const p = clampAcousticParameters(rawParams);
    /** @type {Set<string>} */
    const affectedIds = new Set();

    // 1. Timber slat open fraction + 2. Acoustic screen open fraction + 3. Court gravel ratio
    const elements = targetModel.elements || [];
    for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        const bEl = baseSnap.elements[i];
        if (!el || !bEl) continue;

        if (el.material === 'timber_soffit' || (el.kind === 'screen' && el.material === 'timber_endgrain')) {
            el.acousticSlatOpenFraction = p.timberSlatOpenFraction;
            if (el.kind === 'screen') el.openFraction = p.timberSlatOpenFraction;
            affectedIds.add(el.id);
        } else if (el.kind === 'screen' && el.acousticRole === 'screen') {
            el.openFraction = p.acousticScreenOpenFraction;
            el.acousticScreenOpenFraction = p.acousticScreenOpenFraction;
            affectedIds.add(el.id);
        } else if (
            (el.material === 'court_gravel' || el.material === 'court_earth') &&
            el.acousticRole === 'floor'
        ) {
            el.acousticGravelRatio = p.courtGravelRatio;
            affectedIds.add(el.id);
        } else if (
            el.kind === 'slab' &&
            el.acousticRole === 'floor' &&
            baseSnap.openCourtRoomIds.has(el.roomId)
        ) {
            el.acousticGravelRatio = p.courtGravelRatio;
            affectedIds.add(el.id);
        }
    }

    // Acoustic screen venting & screened portal coupling (non-structural acoustic louvers/screens)
    const screenRatio = p.acousticScreenOpenFraction / INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.default;
    const screenVentScale = clamp(screenRatio ** 1.6, 0.08, 2.6);

    const cells = targetModel.acoustics?.cells || [];
    for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const bc = baseSnap.cells[i];
        if (!cell || !bc) continue;
        if (!bc.exterior && bc.openSkyAreaM2 > 0) {
            cell.openSkyAreaM2 = round(bc.openSkyAreaM2 * screenVentScale, 3);
        } else {
            cell.openSkyAreaM2 = bc.openSkyAreaM2;
        }
        cell.volumeM3 = bc.volumeM3;
        cell.ceilingY = bc.ceilingY;
    }

    const portals = targetModel.acoustics?.portals || [];
    for (let i = 0; i < portals.length; i++) {
        const pt = portals[i];
        const bp = baseSnap.portals[i];
        if (!pt || !bp) continue;
        const touchesExterior =
            baseSnap.exteriorCellIds.has(bp.cellA) || baseSnap.exteriorCellIds.has(bp.cellB);
        if (touchesExterior || bp.transmission < 0.99) {
            pt.transmission = round(clamp(bp.transmission * screenRatio, 0.05, 1.0), 4);
        } else {
            pt.transmission = bp.transmission;
        }
    }

    // 4. Lantern height delta (+/-15% strictly within structural roof & headroom clearance limits)
    let lanternDeltaM = 0;
    if (baseSnap.lanternCellIdx >= 0 && cells[baseSnap.lanternCellIdx]) {
        const bc = baseSnap.cells[baseSnap.lanternCellIdx];
        const baseH = Math.max(2.8, bc.ceilingY - bc.floorY);
        const minClearH = Math.max(3.4, baseH * 0.85);
        const maxClearH = Math.min(13.8, baseH * 1.15);
        const nextH = clamp(baseH * (1 + p.lanternHeightDelta), minClearH, maxClearH);
        lanternDeltaM = round(nextH - baseH, 3);
        const ratio = nextH / baseH;

        cells[baseSnap.lanternCellIdx].ceilingY = round(bc.floorY + nextH, 3);
        cells[baseSnap.lanternCellIdx].volumeM3 = round(Math.max(8, bc.volumeM3 * ratio), 2);

        if (syncGeometry && Math.abs(lanternDeltaM) > 1e-4) {
            // Update matching room ceiling & clearVolumeM3 (never alters polygonXZ or floorY!)
            for (let ri = 0; ri < (targetModel.rooms || []).length; ri++) {
                const room = targetModel.rooms[ri];
                const br = baseSnap.rooms[ri];
                if (room && br && room.id === bc.roomId && br.ceilingY !== null) {
                    room.ceilingY = round(br.ceilingY + lanternDeltaM, 3);
                    if (Number.isFinite(br.clearVolumeM3)) {
                        room.clearVolumeM3 = round(br.clearVolumeM3 * ratio, 2);
                    }
                    affectedIds.add(room.id);
                }
            }
            // Vertically shift lantern roof & adjust lantern shaft top height ONLY (XZ footprints untouched!)
            for (let i = 0; i < elements.length; i++) {
                const el = elements[i];
                const bEl = baseSnap.elements[i];
                if (!el || !bEl) continue;
                const isLanternRoof =
                    el.id === 'el-lantern-roof' ||
                    (el.kind === 'roof' && el.roomId === bc.roomId && /lantern/i.test(el.id));
                const isLanternShaft =
                    el.kind === 'lantern' ||
                    (el.roomId === bc.roomId &&
                        /lantern/i.test(el.id) &&
                        (el.kind === 'pier' || el.kind === 'wall') &&
                        bEl.boundsHighY !== null &&
                        bEl.boundsHighY >= bc.ceilingY - 1.0);

                if (isLanternRoof) {
                    if (el.bounds?.low && el.bounds?.high && bEl.boundsLowY !== null && bEl.boundsHighY !== null) {
                        el.bounds.low[1] = round(bEl.boundsLowY + lanternDeltaM, 4);
                        el.bounds.high[1] = round(bEl.boundsHighY + lanternDeltaM, 4);
                    }
                    if (el.solid?.origin && bEl.solidOriginY !== null) {
                        el.solid.origin[1] = round(bEl.solidOriginY + lanternDeltaM, 4);
                    }
                    affectedIds.add(el.id);
                } else if (isLanternShaft) {
                    if (el.bounds?.high && bEl.boundsHighY !== null) {
                        el.bounds.high[1] = round(bEl.boundsHighY + lanternDeltaM, 4);
                    }
                    if (el.solid?.size && bEl.solidSizeY !== null) {
                        el.solid.size[1] = round(Math.max(0.5, bEl.solidSizeY + lanternDeltaM), 4);
                    }
                    affectedIds.add(el.id);
                }
            }
            if (targetModel.rules?.summary && Number.isFinite(targetModel.rules.summary.lanternHeight)) {
                targetModel.rules.summary.lanternHeight = round(bc.floorY + nextH, 3);
            }
        }
    }

    return { params: p, affectedIds: [...affectedIds], lanternDeltaM };
}

/**
 * Immutably apply bounded 4-parameter non-structural acoustic tuning to a BuildingModel,
 * attach explicit before/after provenance[] entry, and update revisionId deterministically.
 *
 * @param {any} model
 * @param {{ timberSlatOpenFraction?: number, acousticScreenOpenFraction?: number, courtGravelRatio?: number, lanternHeightDelta?: number }} tuningParams
 * @param {{ target?: any, before?: any, after?: any, baselineParams?: any }} [meta]
 */
export function applyAcousticTuningToModel(model, tuningParams, meta = {}) {
    const cloned = cloneModelForTuning(model);
    const baselineParams = meta.baselineParams
        ? clampAcousticParameters(meta.baselineParams)
        : extractBaselineAcousticParameters(model);
    const baseSnap = captureTuningBaseSnapshot(model);
    const { params, affectedIds, lanternDeltaM } = applyParametersInPlace(cloned, baseSnap, tuningParams, true);

    const parameterDeltas = {
        timberSlatOpenFraction: round(params.timberSlatOpenFraction - baselineParams.timberSlatOpenFraction, 4),
        acousticScreenOpenFraction: round(params.acousticScreenOpenFraction - baselineParams.acousticScreenOpenFraction, 4),
        courtGravelRatio: round(params.courtGravelRatio - baselineParams.courtGravelRatio, 4),
        lanternHeightDelta: round(params.lanternHeightDelta - baselineParams.lanternHeightDelta, 4),
        lanternHeightDeltaM: lanternDeltaM,
    };

    // Ensure provenance elementIds always reference valid IDs in cloned model
    const fallbackId = cloned.rooms?.[0]?.id || cloned.elements?.[0]?.id;
    const validTargets = affectedIds.length > 0 ? affectedIds : fallbackId ? [fallbackId] : [];

    const beforeT30 = Number.isFinite(meta.before?.t30Sec) ? round(meta.before.t30Sec, 3) : null;
    const afterT30 = Number.isFinite(meta.after?.t30Sec) ? round(meta.after.t30Sec, 3) : null;
    const beforeC80 = Number.isFinite(meta.before?.c80Db) ? round(meta.before.c80Db, 2) : null;
    const afterC80 = Number.isFinite(meta.after?.c80Db) ? round(meta.after.c80Db, 2) : null;
    const targetT30 = Number.isFinite(meta.target?.targetT30Sec) ? round(meta.target.targetT30Sec, 3) : null;
    const targetC80 = Number.isFinite(meta.target?.targetC80Db) ? round(meta.target.targetC80Db, 2) : null;
    const targetLabel = meta.target?.label || 'Custom Acoustic Target';

    const provenanceEntry = {
        id: 'prov-inverse-acoustic-tuning',
        rule: 'inverse-acoustics',
        offSwitch: 'timbre',
        musicalFeature: `acousticTarget.${meta.target?.presetId || 'custom'}`,
        timeIntervalSec: null,
        elementIds: validTargets,
        parameter: 'acousticTuning',
        baselineValue: {
            ...baselineParams,
            t30Sec: beforeT30,
            c80Db: beforeC80,
        },
        computedValue: {
            ...params,
            t30Sec: afterT30,
            c80Db: afterC80,
        },
        delta: {
            t30Sec: beforeT30 !== null && afterT30 !== null ? round(afterT30 - beforeT30, 3) : null,
            c80Db: beforeC80 !== null && afterC80 !== null ? round(afterC80 - beforeC80, 2) : null,
            ...parameterDeltas,
        },
        targetT30Sec: targetT30,
        targetC80Db: targetC80,
        beforeT30Sec: beforeT30,
        afterT30Sec: afterT30,
        beforeC80Db: beforeC80,
        afterC80Db: afterC80,
        parameterDeltas,
        confidence: 1.0,
        reason:
            `Constrained inverse acoustic tuning (${targetLabel}` +
            `${targetT30 !== null ? `, target T30 ${targetT30.toFixed(2)} s` : ''}` +
            `${targetC80 !== null ? `, C80 ${targetC80 >= 0 ? '+' : ''}${targetC80.toFixed(1)} dB` : ''}): ` +
            `${beforeT30 !== null && afterT30 !== null ? `T30 ${beforeT30.toFixed(2)} s → ${afterT30.toFixed(2)} s` : 'tuned'}` +
            `${beforeC80 !== null && afterC80 !== null ? `, C80 ${beforeC80.toFixed(1)} → ${afterC80.toFixed(1)} dB` : ''}. ` +
            `Adjusted non-structural slats (${params.timberSlatOpenFraction.toFixed(2)}), ` +
            `screens (${params.acousticScreenOpenFraction.toFixed(2)}), ` +
            `court gravel (${params.courtGravelRatio.toFixed(2)}), ` +
            `lantern height (${(params.lanternHeightDelta * 100).toFixed(1)}%) with footprints & clearances preserved.`,
    };

    const existingProv = Array.isArray(cloned.provenance)
        ? cloned.provenance.filter((pr) => pr?.id !== 'prov-inverse-acoustic-tuning')
        : [];
    cloned.provenance = [...existingProv, provenanceEntry];
    cloned.acousticTuning = {
        presetId: meta.target?.presetId || 'custom',
        label: targetLabel,
        targetT30Sec: targetT30,
        targetC80Db: targetC80,
        before: { t30Sec: beforeT30, c80Db: beforeC80 },
        after: { t30Sec: afterT30, c80Db: afterC80 },
        parameters: params,
        parameterDeltas,
    };

    // Deterministic revisionId update strictly for tuned models
    const digest = contentHash({
        baseRevisionId: model.revisionId || null,
        acousticTuning: cloned.acousticTuning,
    });
    cloned.revisionId = 'rev-' + digest.slice(0, 16);

    return { model: cloned, params, parameterDeltas, provenanceEntry };
}

/**
 * Constrained Inverse Acoustic Optimizer (Coordinate Descent + Nelder-Mead Simplex).
 *
 * Optimizes ONLY the 4 non-structural acoustic parameters strictly within INVERSE_PARAM_BOUNDS,
 * converges within ±0.12 s of feasible T30 targets in < 60 ms, verifies with validateBuildingModel(),
 * and emits explicit before/after provenance[] entries.
 *
 * @param {any} model
 * @param {string | { presetId?: string, label?: string, targetT30Sec?: number, targetC80Db?: number | null, minC80Db?: number | null }} targetInput
 * @param {{ sourcePos?: number[], listenerPos?: number[], pose?: any, sealedOpeningIds?: string[], baselineResponse?: any }} [options]
 */
export function optimizeAcousticParameters(model, targetInput, options = {}) {
    const tStart = performance.now();
    const target = resolveAcousticTarget(targetInput);
    const baselineParams = extractBaselineAcousticParameters(model);
    const evalOpts = {
        ...(options.sourcePos ? { sourcePos: options.sourcePos } : {}),
        ...(options.listenerPos ? { listenerPos: options.listenerPos } : {}),
        ...(options.pose ? { pose: options.pose } : {}),
        ...(options.sealedOpeningIds ? { sealedOpeningIds: options.sealedOpeningIds } : {}),
    };

    // 1. Measure baseline room acoustics once (reuse caller-supplied response if provided)
    const beforeResp = options.baselineResponse || evaluateRoomAcoustics(model, { ...evalOpts, maxOrder: 1 });
    const before = {
        t30Sec: beforeResp.t30Sec,
        edtSec: beforeResp.edtSec,
        c80Db: beforeResp.earlyToLateDb,
    };

    // 2. Prepare O(cells) fast coupled-cell evaluator using cached pre-bucketed surface areas
    const baseSnap = captureTuningBaseSnapshot(model);
    let buckets = model && typeof model === 'object' ? BUCKETS_CACHE.get(model) : null;
    if (!buckets) {
        buckets = prepareInverseCoupledBuckets(model);
        if (model && typeof model === 'object') BUCKETS_CACHE.set(model, buckets);
    }
    const scratchCells = (model.acoustics?.cells || []).map((c) => ({ ...c }));
    const scratchPortals = (model.acoustics?.portals || []).map((p) => ({ ...p }));
    const scratch = {
        acoustics: { cells: scratchCells, portals: scratchPortals },
        openings: model.openings || [],
    };
    const atm = airProperties({ tempC: 20, rh: 50 });
    const srcCellIdx = locateAcousticCell(model, beforeResp.source.position).index;
    const lstCellIdx = locateAcousticCell(model, beforeResp.listener.position).index;
    const precomputed = {
        atm,
        srcCellIdx,
        lstCellIdx,
        events: beforeResp.events,
        directDist: beforeResp.directDistanceM,
        sealedSet: new Set(beforeResp.sealedOpeningIds || []),
        openingsById: new Map((model.openings || []).map((op) => [op.id, op])),
    };

    // Map between normalized unit hypercube u in [0, 1]^4 and bounded physical parameters
    const toParams = (u) => ({
        timberSlatOpenFraction:
            INVERSE_PARAM_BOUNDS.timberSlatOpenFraction.min +
            clamp(u[0], 0, 1) *
                (INVERSE_PARAM_BOUNDS.timberSlatOpenFraction.max -
                    INVERSE_PARAM_BOUNDS.timberSlatOpenFraction.min),
        acousticScreenOpenFraction:
            INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.min +
            clamp(u[1], 0, 1) *
                (INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.max -
                    INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.min),
        courtGravelRatio:
            INVERSE_PARAM_BOUNDS.courtGravelRatio.min +
            clamp(u[2], 0, 1) *
                (INVERSE_PARAM_BOUNDS.courtGravelRatio.max - INVERSE_PARAM_BOUNDS.courtGravelRatio.min),
        lanternHeightDelta:
            INVERSE_PARAM_BOUNDS.lanternHeightDelta.min +
            clamp(u[3], 0, 1) *
                (INVERSE_PARAM_BOUNDS.lanternHeightDelta.max -
                    INVERSE_PARAM_BOUNDS.lanternHeightDelta.min),
    });

    const toUnit = (p) => [
        clamp(
            (p.timberSlatOpenFraction - INVERSE_PARAM_BOUNDS.timberSlatOpenFraction.min) /
                (INVERSE_PARAM_BOUNDS.timberSlatOpenFraction.max -
                    INVERSE_PARAM_BOUNDS.timberSlatOpenFraction.min),
            0,
            1,
        ),
        clamp(
            (p.acousticScreenOpenFraction - INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.min) /
                (INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.max -
                    INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.min),
            0,
            1,
        ),
        clamp(
            (p.courtGravelRatio - INVERSE_PARAM_BOUNDS.courtGravelRatio.min) /
                (INVERSE_PARAM_BOUNDS.courtGravelRatio.max - INVERSE_PARAM_BOUNDS.courtGravelRatio.min),
            0,
            1,
        ),
        clamp(
            (p.lanternHeightDelta - INVERSE_PARAM_BOUNDS.lanternHeightDelta.min) /
                (INVERSE_PARAM_BOUNDS.lanternHeightDelta.max -
                    INVERSE_PARAM_BOUNDS.lanternHeightDelta.min),
            0,
            1,
        ),
    ];

    const uBase = toUnit(baselineParams);
    let evalCount = 0;

    const scoreUnit = (uRaw) => {
        const u = [clamp(uRaw[0], 0, 1), clamp(uRaw[1], 0, 1), clamp(uRaw[2], 0, 1), clamp(uRaw[3], 0, 1)];
        const params = toParams(u);
        // Lightweight cell/portal update (zero element traversal)
        const screenRatio = params.acousticScreenOpenFraction / INVERSE_PARAM_BOUNDS.acousticScreenOpenFraction.default;
        const screenVentScale = clamp(screenRatio ** 1.6, 0.08, 2.6);
        for (let i = 0; i < scratchCells.length; i++) {
            const bc = baseSnap.cells[i];
            scratchCells[i].openSkyAreaM2 =
                !bc.exterior && bc.openSkyAreaM2 > 0 ? bc.openSkyAreaM2 * screenVentScale : bc.openSkyAreaM2;
            scratchCells[i].volumeM3 = bc.volumeM3;
            scratchCells[i].ceilingY = bc.ceilingY;
        }
        for (let i = 0; i < scratchPortals.length; i++) {
            const bp = baseSnap.portals[i];
            const touchesExterior =
                baseSnap.exteriorCellIds.has(bp.cellA) || baseSnap.exteriorCellIds.has(bp.cellB);
            scratchPortals[i].transmission =
                touchesExterior || bp.transmission < 0.99
                    ? clamp(bp.transmission * screenRatio, 0.05, 1.0)
                    : bp.transmission;
        }
        if (baseSnap.lanternCellIdx >= 0 && scratchCells[baseSnap.lanternCellIdx]) {
            const bc = baseSnap.cells[baseSnap.lanternCellIdx];
            const baseH = Math.max(2.8, bc.ceilingY - bc.floorY);
            const nextH = clamp(baseH * (1 + params.lanternHeightDelta), Math.max(3.4, baseH * 0.85), Math.min(13.8, baseH * 1.15));
            scratchCells[baseSnap.lanternCellIdx].ceilingY = bc.floorY + nextH;
            scratchCells[baseSnap.lanternCellIdx].volumeM3 = Math.max(8, bc.volumeM3 * (nextH / baseH));
        }
        const fast = evaluateCoupledMidbandFast(scratch, precomputed, {
            buckets,
            params,
            dtStep: 0.012,
            singleBand: true,
        });
        evalCount++;
        const t30 = Number.isFinite(fast.t30Sec) ? fast.t30Sec : before.t30Sec ?? 1.5;
        const c80 = Number.isFinite(fast.c80Db) ? fast.c80Db : before.c80Db ?? 0;

        const dt = t30 - target.targetT30Sec;
        let loss = dt * dt * 120;
        if (target.minC80Db !== null && c80 < target.minC80Db) {
            const deficit = target.minC80Db - c80;
            loss += deficit * deficit * 0.6;
        }
        if (target.targetC80Db !== null) {
            const dc = c80 - target.targetC80Db;
            loss += dc * dc * 0.08;
        }
        // Tiny minimum-intervention tie-breaker
        for (let i = 0; i < 4; i++) {
            const du = u[i] - uBase[i];
            loss += du * du * 0.004;
        }
        return { loss, u, t30, c80 };
    };

    // 3. Multi-seed initialization (baseline, maximally damped, maximally resonant)
    const seeds = [
        uBase.slice(),
        [0.95, 0.95, 0.95, 0.05], // high absorption, max screen venting, max gravel, lower lantern
        [0.05, 0.05, 0.05, 0.95], // closed timber, tight screen, hard stone court, taller lantern
        [0.5, 0.5, 0.5, 0.5],
    ];
    let best = scoreUnit(seeds[0]);
    for (let s = 1; s < seeds.length; s++) {
        const cand = scoreUnit(seeds[s]);
        if (cand.loss < best.loss) best = cand;
    }

    // 4. Bounded Coordinate Descent (decreasing step sizes)
    const steps = [0.28, 0.12, 0.045, 0.018];
    for (const step of steps) {
        let improved = true;
        let passes = 0;
        while (improved && passes < 2) {
            improved = false;
            passes++;
            for (let dim = 0; dim < 4; dim++) {
                for (const dir of [-1, 1]) {
                    const trial = best.u.slice();
                    const nextVal = clamp(trial[dim] + dir * step, 0, 1);
                    if (Math.abs(nextVal - trial[dim]) < 1e-6) continue;
                    trial[dim] = nextVal;
                    const cand = scoreUnit(trial);
                    if (cand.loss < best.loss - 1e-7) {
                        best = cand;
                        improved = true;
                    }
                }
            }
            if (Math.abs(best.t30 - target.targetT30Sec) < 0.015) break;
        }
        if (Math.abs(best.t30 - target.targetT30Sec) < 0.015) break;
    }

    // 5. Bounded Nelder-Mead Simplex Polish (when residual > 0.025 s)
    if (Math.abs(best.t30 - target.targetT30Sec) > 0.025) {
        const n = 4;
        const simplex = [best];
        for (let i = 0; i < n; i++) {
            const v = best.u.slice();
            v[i] = clamp(v[i] + (v[i] > 0.85 ? -0.08 : 0.08), 0, 1);
            simplex.push(scoreUnit(v));
        }
        for (let iter = 0; iter < 10; iter++) {
            simplex.sort((a, b) => a.loss - b.loss);
            if (simplex[0].loss < best.loss) best = simplex[0];
            if (Math.abs(best.t30 - target.targetT30Sec) < 0.01) break;
            const centroid = [0, 0, 0, 0];
            for (let i = 0; i < n; i++) {
                for (let d = 0; d < n; d++) centroid[d] += simplex[i].u[d] / n;
            }
            const worst = simplex[n];
            const reflectedU = centroid.map((c, d) => clamp(c + (c - worst.u[d]), 0, 1));
            const reflected = scoreUnit(reflectedU);
            if (reflected.loss < simplex[n - 1].loss && reflected.loss >= simplex[0].loss) {
                simplex[n] = reflected;
            } else if (reflected.loss < simplex[0].loss) {
                const expandedU = centroid.map((c, d) => clamp(c + 2 * (reflectedU[d] - c), 0, 1));
                const expanded = scoreUnit(expandedU);
                simplex[n] = expanded.loss < reflected.loss ? expanded : reflected;
            } else {
                const contractedU = centroid.map((c, d) => clamp(c + 0.5 * (worst.u[d] - c), 0, 1));
                const contracted = scoreUnit(contractedU);
                if (contracted.loss < worst.loss) {
                    simplex[n] = contracted;
                } else {
                    for (let i = 1; i <= n; i++) {
                        const shrunkU = simplex[0].u.map((b, d) => clamp(b + 0.5 * (simplex[i].u[d] - b), 0, 1));
                        simplex[i] = scoreUnit(shrunkU);
                    }
                }
            }
        }
        simplex.sort((a, b) => a.loss - b.loss);
        if (simplex[0].loss < best.loss) best = simplex[0];
    }

    // 6. Apply converged parameters ONCE onto an immutable tuned model and verify with exact 4 ms coupled-cell ODE + certifier
    const finalParams = clampAcousticParameters(toParams(best.u));
    const committed = applyAcousticTuningToModel(model, finalParams, {
        target,
        before,
        after: { t30Sec: best.t30, c80Db: best.c80 },
        baselineParams,
    });
    const verifiedAfter = evaluateCoupledMidbandFast(committed.model, precomputed, {
        buckets,
        params: finalParams,
        dtStep: 0.004,
        singleBand: false,
    });
    const after = {
        t30Sec: verifiedAfter.t30Sec !== null ? round(verifiedAfter.t30Sec, 3) : null,
        edtSec: verifiedAfter.edtSec !== null ? round(verifiedAfter.edtSec, 3) : null,
        c80Db: verifiedAfter.c80Db !== null ? round(verifiedAfter.c80Db, 2) : null,
    };

    // Update provenance & acousticTuning summary in-place with exact full-solver before/after values
    const afterT30 = Number.isFinite(after.t30Sec) ? round(after.t30Sec, 3) : null;
    const afterC80 = Number.isFinite(after.c80Db) ? round(after.c80Db, 2) : null;
    const beforeT30 = Number.isFinite(before.t30Sec) ? round(before.t30Sec, 3) : null;
    const beforeC80 = Number.isFinite(before.c80Db) ? round(before.c80Db, 2) : null;
    committed.provenanceEntry.computedValue.t30Sec = afterT30;
    committed.provenanceEntry.computedValue.c80Db = afterC80;
    committed.provenanceEntry.afterT30Sec = afterT30;
    committed.provenanceEntry.afterC80Db = afterC80;
    committed.provenanceEntry.delta.t30Sec =
        beforeT30 !== null && afterT30 !== null ? round(afterT30 - beforeT30, 3) : null;
    committed.provenanceEntry.delta.c80Db =
        beforeC80 !== null && afterC80 !== null ? round(afterC80 - beforeC80, 2) : null;
    committed.model.acousticTuning.after = { t30Sec: afterT30, c80Db: afterC80 };
    committed.model.revisionId =
        'rev-' +
        contentHash({
            baseRevisionId: model.revisionId || null,
            acousticTuning: committed.model.acousticTuning,
        }).slice(0, 16);

    const certification = validateBuildingModel(committed.model);
    const elapsedMs = round(performance.now() - tStart, 2);
    const errorT30Sec =
        after.t30Sec !== null ? round(Math.abs(after.t30Sec - target.targetT30Sec), 4) : Infinity;

    return {
        ok: certification.ok,
        converged: errorT30Sec <= 0.12,
        elapsedMs,
        evaluations: evalCount,
        target,
        before,
        after,
        errorT30Sec,
        parameters: committed.params,
        baselineParameters: baselineParams,
        parameterDeltas: committed.parameterDeltas,
        model: certification.ok ? committed.model : model,
        certification,
        provenanceEntry: committed.provenanceEntry,
    };
}
