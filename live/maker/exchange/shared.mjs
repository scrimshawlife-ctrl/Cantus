// @ts-check
// Shared formatting, color, and tessellation utilities for Cantus CAD/3D exporters.

import { tessellateBuildingModel } from '../craft.mjs';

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
