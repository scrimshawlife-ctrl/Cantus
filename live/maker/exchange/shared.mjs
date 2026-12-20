// @ts-check
// Shared formatting, color, and tessellation utilities for Cantus CAD/3D exporters.

import { MATERIAL_PALETTE, resolveMaterialKey, tessellateBuildingModel } from '../craft.mjs';
import { evaluateRoomAcoustics } from '../acoustics.mjs';

export const fmt = (n, d = 3) => {
    if (!Number.isFinite(n)) return 0;
    const v = Number(n.toFixed(d));
    return Object.is(v, -0) ? 0 : v;
};

export const fmtSvg = (n, d = 2) => {
    if (!Number.isFinite(n)) return '0';
    const v = Number(n.toFixed(d));
    return String(Object.is(v, -0) ? 0 : v);
};

export function escapeXml(str) {
    return String(str ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&apos;');
}

export function srgbChannelToLinear(c255) {
    const c = Math.max(0, Math.min(1, c255 / 255));
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function hexToLinearRGBA(hex, alpha = 1) {
    const clean = String(hex || '#DDD3C2').replace('#', '');
    const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return [
        fmt(srgbChannelToLinear(r), 5),
        fmt(srgbChannelToLinear(g), 5),
        fmt(srgbChannelToLinear(b), 5),
        fmt(Math.max(0, Math.min(1, alpha)), 4),
    ];
}

export function pad4(n) {
    return (n + 3) & ~3;
}

export function ensureTessellation(model, tess) {
    if (tess && tess.buffers && typeof tess.buffers === 'object') return tess;
    return tessellateBuildingModel(model);
}

/**
 * Returns acoustic absorption & scatter metadata for a material key.
 * @param {string} matName
 */
export function getMaterialAcousticSummary(matName) {
    const key = resolveMaterialKey(matName);
    const def = MATERIAL_PALETTE[matName] || MATERIAL_PALETTE[key] || MATERIAL_PALETTE.limestone_ashlar;
    const alpha = Array.isArray(def.acousticAlpha) ? def.acousticAlpha.map((v) => fmt(v, 4)) : [];
    const scatter = fmt(Number.isFinite(def.scatter) ? def.scatter : 0.15, 4);
    return {
        material: key,
        acousticAlpha: alpha,
        scatter,
    };
}

/**
 * Builds compact provenance summaries for GLB extras and metadata manifests.
 * @param {any} model
 */
export function summarizeProvenance(model) {
    const list = Array.isArray(model?.provenance) ? model.provenance : [];
    return list.map((p) => ({
        id: p.id || null,
        rule: p.rule || null,
        offSwitch: p.offSwitch || null,
        parameter: p.parameter || null,
        confidence: Number.isFinite(p.confidence) ? fmt(p.confidence, 3) : null,
        elementIds: Array.isArray(p.elementIds) ? p.elementIds.slice() : [],
        reason: typeof p.reason === 'string' ? p.reason : null,
    }));
}

/**
 * Computes per-room acoustic (T30, C80) and optional daylight (DF%) summary.
 * Fast path uses `maxOrder: 0` coupled-cell decay per room when `model.acoustics.cells` exists.
 * @param {any} model
 * @param {any} [options]
 * @returns {Record<string, { name: string, kind: string, clearVolumeM3: number | null, t30Sec: number | null, c80Db: number | null, dfPct: number | null }>}
 */
export function summarizeRoomAcoustics(model, options = {}) {
    if (options.roomAcoustics && typeof options.roomAcoustics === 'object') {
        return options.roomAcoustics;
    }
    /** @type {Record<string, { name: string, kind: string, clearVolumeM3: number | null, t30Sec: number | null, c80Db: number | null, dfPct: number | null }>} */
    const summary = {};
    const rooms = Array.isArray(model?.rooms) ? model.rooms : [];
    if (!rooms.length) return summary;

    const daylightByRoom = options.daylightSummary || model?.daylight?.rooms || null;
    const hasCells = Array.isArray(model?.acoustics?.cells) && model.acoustics.cells.length > 0;
    const cellByRoom = new Map();
    if (hasCells) {
        for (const c of model.acoustics.cells) {
            if (c?.roomId && !cellByRoom.has(c.roomId)) cellByRoom.set(c.roomId, c);
        }
    }

    for (const room of rooms) {
        if (!room?.id) continue;
        let t30Sec = null;
        let c80Db = null;

        if (hasCells) {
            const poly = Array.isArray(room.polygonXZ) ? room.polygonXZ : [];
            const cell = cellByRoom.get(room.id);
            let lx = 0, lz = 0;
            if (poly.length >= 3) {
                for (const p of poly) {
                    lx += Number(p[0]) || 0;
                    lz += Number(p[1]) || 0;
                }
                lx /= poly.length;
                lz /= poly.length;
            } else if (cell && Array.isArray(cell.boundsXZ) && cell.boundsXZ.length === 4) {
                lx = (cell.boundsXZ[0] + cell.boundsXZ[1]) * 0.5;
                lz = (cell.boundsXZ[2] + cell.boundsXZ[3]) * 0.5;
            }
            const ly = (Number.isFinite(room.floorY) ? Number(room.floorY) : 0) + 1.6;
            try {
                const res = evaluateRoomAcoustics(model, { listener: [lx, ly, lz], maxOrder: 0 });
                const m = /** @type {any} */ (res?.metrics || {});
                if (Number.isFinite(m.t30Sec)) t30Sec = fmt(m.t30Sec, 3);
                if (Number.isFinite(m.earlyToLateDb)) c80Db = fmt(m.earlyToLateDb, 2);
            } catch {
                // Keep nulls if geometry is insufficient for acoustic solve
            }
        }

        const dl = daylightByRoom?.[room.id];
        const rawDf = typeof dl === 'number' ? dl : dl?.meanDfPct ?? dl?.dfPct ?? null;
        const dfPct = Number.isFinite(rawDf) ? fmt(rawDf, 2) : null;

        summary[room.id] = {
            name: String(room.name || room.id),
            kind: String(room.kind || 'interior'),
            clearVolumeM3: Number.isFinite(room.clearVolumeM3) ? fmt(room.clearVolumeM3, 2) : null,
            t30Sec,
            c80Db,
            dfPct,
        };
    }

    return summary;
}
