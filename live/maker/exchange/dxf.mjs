// @ts-check
// Orthographic section cutting, developed walk section, DXF writer, and column schedule CSV.

import { fmt } from './shared.mjs';

// ============================================================================
// 2. ORTHOGRAPHIC CUTS, DEVELOPED WALK SECTION, DXF & A2 BLUEPRINT SVG
// ============================================================================

export function cutMeshPlane(buffers, axis, value, project) {
    const segments = [];
    for (const [material, xyz] of Object.entries(buffers || {})) {
        if (!(xyz instanceof Float32Array)) continue;
        for (let i = 0; i < xyz.length; i += 9) {
            const a = xyz[i + axis] >= value;
            const b = xyz[i + 3 + axis] >= value;
            const c = xyz[i + 6 + axis] >= value;
            if (a === b && b === c) continue;
            const crossing = (j, k) => {
                const denom = xyz[k + axis] - xyz[j + axis];
                if (Math.abs(denom) < 1e-12) return null;
                const t = (value - xyz[j + axis]) / denom;
                const x = xyz[j] + t * (xyz[k] - xyz[j]);
                const y = xyz[j + 1] + t * (xyz[k + 1] - xyz[j + 1]);
                const z = xyz[j + 2] + t * (xyz[k + 2] - xyz[j + 2]);
                return project(x, y, z);
            };
            const hit = [];
            if (a !== b) { const p = crossing(i, i + 3); if (p) hit.push(p); }
            if (b !== c) { const p = crossing(i + 3, i + 6); if (p) hit.push(p); }
            if (a !== c) { const p = crossing(i + 6, i); if (p) hit.push(p); }
            if (hit.length >= 2) {
                const len = Math.hypot(hit[0][0] - hit[1][0], hit[0][1] - hit[1][1]);
                if (Number.isFinite(len) && len > 1e-5) {
                    segments.push({ a: hit[0], b: hit[1], layer: 'CUT', material });
                }
            }
        }
    }
    return segments;
}

// Clip a 2D segment (u0, y0) -> (u1, y1) to u in [0, segLen]
export function clipSegmentToU(u0, y0, u1, y1, segLen) {
    let t0 = 0;
    let t1 = 1;
    const du = u1 - u0;
    if (Math.abs(du) < 1e-9) {
        if (u0 < -1e-6 || u0 > segLen + 1e-6) return null;
        return [[Math.max(0, Math.min(segLen, u0)), y0], [Math.max(0, Math.min(segLen, u1)), y1]];
    }
    const ta = (0 - u0) / du;
    const tb = (segLen - u0) / du;
    const tMin = Math.min(ta, tb);
    const tMax = Math.max(ta, tb);
    t0 = Math.max(t0, tMin);
    t1 = Math.min(t1, tMax);
    if (t1 < t0) return null;
    return [
        [u0 + t0 * du, y0 + t0 * (y1 - y0)],
        [u0 + t1 * du, y0 + t1 * (y1 - y0)],
    ];
}

export function cutMeshVerticalSegment(buffers, x0, z0, x1, z1, sStart) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const segLen = Math.hypot(dx, dz);
    if (!(segLen > 1e-4)) return [];
    const tx = dx / segLen;
    const tz = dz / segLen;
    const nx = -tz;
    const nz = tx;

    const segments = [];
    for (const [material, xyz] of Object.entries(buffers || {})) {
        if (!(xyz instanceof Float32Array)) continue;
        for (let i = 0; i < xyz.length; i += 9) {
            const d0 = (xyz[i] - x0) * nx + (xyz[i + 2] - z0) * nz;
            const d1 = (xyz[i + 3] - x0) * nx + (xyz[i + 5] - z0) * nz;
            const d2 = (xyz[i + 6] - x0) * nx + (xyz[i + 8] - z0) * nz;
            const a = d0 >= 0;
            const b = d1 >= 0;
            const c = d2 >= 0;
            if (a === b && b === c) continue;

            const crossing = (j, dj, k, dk) => {
                const denom = dk - dj;
                if (Math.abs(denom) < 1e-12) return null;
                const t = -dj / denom;
                const x = xyz[j] + t * (xyz[k] - xyz[j]);
                const y = xyz[j + 1] + t * (xyz[k + 1] - xyz[j + 1]);
                const z = xyz[j + 2] + t * (xyz[k + 2] - xyz[j + 2]);
                const u = (x - x0) * tx + (z - z0) * tz;
                return [u, y];
            };

            const hit = [];
            if (a !== b) { const p = crossing(i, d0, i + 3, d1); if (p) hit.push(p); }
            if (b !== c) { const p = crossing(i + 3, d1, i + 6, d2); if (p) hit.push(p); }
            if (a !== c) { const p = crossing(i + 6, d2, i, d0); if (p) hit.push(p); }
            if (hit.length >= 2) {
                const clipped = clipSegmentToU(hit[0][0], hit[0][1], hit[1][0], hit[1][1], segLen);
                if (clipped) {
                    const [p0, p1] = clipped;
                    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
                    if (Number.isFinite(len) && len > 1e-4) {
                        segments.push({
                            a: [sStart + p0[0], p0[1]],
                            b: [sStart + p1[0], p1[1]],
                            layer: 'CUT',
                            material,
                        });
                    }
                }
            }
        }
    }
    return segments;
}

export function getPrimaryRouteWaypoints(model) {
    const circ = model?.circulation;
    if (!circ || !Array.isArray(circ.waypoints) || circ.waypoints.length === 0) return [];
    const wpById = new Map(circ.waypoints.map((w) => [w.id, w]));
    const primaryRoute =
        (circ.routes || []).find((r) => r.kind === 'primary') ||
        (circ.routes || [])[0] ||
        null;
    let wps = [];
    if (primaryRoute && Array.isArray(primaryRoute.waypointIds)) {
        wps = primaryRoute.waypointIds.map((id) => wpById.get(id)).filter(Boolean);
    }
    if (wps.length < 2) {
        wps = circ.waypoints.slice(0, Math.min(circ.waypoints.length, 16));
    }
    // Compute cumulative distance sMetres along polyline
    let s = 0;
    return wps.map((w, i) => {
        if (i > 0) {
            const prev = wps[i - 1];
            s += Math.hypot((w.x ?? 0) - (prev.x ?? 0), (w.z ?? 0) - (prev.z ?? 0));
        }
        return {
            ...w,
            sMetres: Number.isFinite(w.sMetres) && i > 0 ? w.sMetres : fmt(s, 3),
        };
    });
}

export function projectPointOntoRoute(x, z, waypoints) {
    if (!waypoints || waypoints.length < 2) return { s: 0, dist: Infinity };
    let bestDist = Infinity;
    let bestS = 0;
    let cumS = 0;
    for (let i = 0; i < waypoints.length - 1; i++) {
        const a = waypoints[i];
        const b = waypoints[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen > 1e-6) {
            const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (segLen * segLen)));
            const px = a.x + t * dx;
            const pz = a.z + t * dz;
            const d = Math.hypot(x - px, z - pz);
            if (d < bestDist) {
                bestDist = d;
                bestS = cumS + t * segLen;
            }
        }
        cumS += segLen;
    }
    return { s: bestS, dist: bestDist };
}

export function floorProjectionLines(model) {
    const seen = new Set();
    const lines = [];
    const floors = model?.circulation?.floors || [];
    for (const fl of floors) {
        const poly = Array.isArray(fl.polygonXZ)
            ? fl.polygonXZ
            : Array.isArray(fl.polygon)
              ? fl.polygon
              : null;
        if (!poly || poly.length < 3) continue;
        for (let i = 0; i < poly.length; i++) {
            const p = poly[i];
            const q = poly[(i + 1) % poly.length];
            const ax = Array.isArray(p) ? p[0] : p.x;
            const az = Array.isArray(p) ? (p.length === 3 ? p[2] : p[1]) : p.z;
            const bx = Array.isArray(q) ? q[0] : q.x;
            const bz = Array.isArray(q) ? (q.length === 3 ? q[2] : q[1]) : q.z;
            if (![ax, az, bx, bz].every(Number.isFinite)) continue;
            if (Math.hypot(ax - bx, az - bz) < 1e-4) continue;
            const key = [
                `${fmt(ax, 3)},${fmt(az, 3)}`,
                `${fmt(bx, 3)},${fmt(bz, 3)}`,
            ]
                .sort()
                .join('/');
            if (seen.has(key)) continue;
            seen.add(key);
            // Plan CAD coords: X = x, Y = -z
            lines.push({ a: [ax, -az], b: [bx, -bz], layer: 'PROJECTION' });
        }
    }
    return lines;
}

/**
 * Emit plan-view boundary polygons and architectural parallel/ripple water
 * hatching on layer `A-WATER` for all semantic `water-basin` elements.
 * Omitted when no `water-basin` elements are present or `water === 'off'`.
 *
 * @param {any} model
 */
export function waterBasinPlanLines(model) {
    if (model?.recipe?.rules?.water === 'off' || model?.rules?.summary?.waterMode === 'off') {
        return [];
    }
    const lines = [];
    for (const el of model?.elements || []) {
        if (!el || el.kind !== 'water-basin') continue;
        let x0, x1, z0, z1;
        if (el.bounds && Array.isArray(el.bounds.low) && Array.isArray(el.bounds.high)) {
            x0 = el.bounds.low[0];
            x1 = el.bounds.high[0];
            z0 = el.bounds.low[2];
            z1 = el.bounds.high[2];
        } else if (el.solid && Array.isArray(el.solid.origin) && Array.isArray(el.solid.size)) {
            const [cx, , cz] = el.solid.origin;
            const [dx, , dz] = el.solid.size;
            x0 = cx - dx * 0.5;
            x1 = cx + dx * 0.5;
            z0 = cz - dz * 0.5;
            z1 = cz + dz * 0.5;
        } else {
            continue;
        }
        if (![x0, x1, z0, z1].every(Number.isFinite) || x1 <= x0 || z1 <= z0) continue;

        // Plan CAD coords: X = x, Y = -z (North up)
        const y0 = -z1;
        const y1 = -z0;
        // Closed polygon outline on A-WATER
        lines.push({ a: [x0, y0], b: [x1, y0], layer: 'A-WATER' });
        lines.push({ a: [x1, y0], b: [x1, y1], layer: 'A-WATER' });
        lines.push({ a: [x1, y1], b: [x0, y1], layer: 'A-WATER' });
        lines.push({ a: [x0, y1], b: [x0, y0], layer: 'A-WATER' });

        // Standard architectural water parallel/ripple hatching inside the basin
        const spanX = x1 - x0;
        const spanY = y1 - y0;
        const insetX = Math.min(0.18, spanX * 0.12);
        const insetY = Math.min(0.18, spanY * 0.12);
        const stepY = Math.max(0.32, Math.min(0.55, spanY / 8));
        const innerX0 = x0 + insetX;
        const innerX1 = x1 - insetX;
        const innerSpanX = innerX1 - innerX0;
        if (innerSpanX > 0.25) {
            let row = 0;
            for (let y = y0 + insetY + stepY * 0.5; y <= y1 - insetY - 0.05; y += stepY) {
                if (row % 2 === 0) {
                    // Long calm parallel water stroke
                    lines.push({
                        a: [innerX0 + innerSpanX * 0.04, y],
                        b: [innerX1 - innerSpanX * 0.04, y],
                        layer: 'A-WATER',
                    });
                } else {
                    // Split ripple pair offset cleanly inside the basin
                    const gap = Math.min(0.35, innerSpanX * 0.12);
                    const split = innerX0 + innerSpanX * (row % 4 === 1 ? 0.56 : 0.44);
                    if (split - gap * 0.5 > innerX0 + 0.15) {
                        lines.push({
                            a: [innerX0 + innerSpanX * 0.10, y],
                            b: [split - gap * 0.5, y],
                            layer: 'A-WATER',
                        });
                    }
                    if (split + gap * 0.5 < innerX1 - 0.15) {
                        lines.push({
                            a: [split + gap * 0.5, y],
                            b: [innerX1 - innerSpanX * 0.10, y],
                            layer: 'A-WATER',
                        });
                    }
                }
                row++;
            }
        }
    }
    return lines;
}

export function collectTimingMarkers(model, waypoints) {
    const markers = [];
    const rhythmElementIds = new Set();
    const rhythmOpeningIds = new Set();
    for (const pr of model?.provenance || []) {
        if (pr.rule === 'rhythm') {
            for (const eid of pr.elementIds || []) rhythmElementIds.add(eid);
            for (const oid of pr.openingIds || []) rhythmOpeningIds.add(oid);
        }
    }

    for (const el of model?.elements || []) {
        const isTiming =
            rhythmElementIds.has(el.id) &&
            (el.id.includes('fin') || el.id.includes('clerestory') || el.id.includes('lightslot') || el.kind === 'beam');
        if (!isTiming && !el.id.includes('clerestory-fin') && !el.id.includes('lightslot-fin')) continue;
        const origin = el.solid?.origin || (el.bounds ? [
            0.5 * (el.bounds.low[0] + el.bounds.high[0]),
            el.bounds.low[1],
            0.5 * (el.bounds.low[2] + el.bounds.high[2]),
        ] : null);
        if (!origin) continue;
        const dy = el.solid?.size?.[1] ?? (el.bounds ? el.bounds.high[1] - el.bounds.low[1] : 0.65);
        const proj = projectPointOntoRoute(origin[0], origin[2], waypoints);
        markers.push({
            id: el.id,
            kind: 'fin',
            sMetres: fmt(proj.s, 4),
            sMm: fmt(proj.s * 1000, 2),
            yMin: fmt(origin[1], 4),
            yMax: fmt(origin[1] + dy, 4),
            worldPos: origin.map((v) => fmt(v, 4)),
        });
    }

    for (const op of model?.openings || []) {
        if (!rhythmOpeningIds.has(op.id) && !op.id.includes('timing')) continue;
        const c = op.center;
        if (!Array.isArray(c) || c.length < 3) continue;
        const proj = projectPointOntoRoute(c[0], c[2], waypoints);
        const h = Number.isFinite(op.height) ? op.height : 0.6;
        const sillY = Number.isFinite(op.sillY) ? op.sillY : c[1] - h * 0.5;
        markers.push({
            id: op.id,
            kind: 'opening',
            sMetres: fmt(proj.s, 4),
            sMm: fmt(proj.s * 1000, 2),
            yMin: fmt(sillY, 4),
            yMax: fmt(sillY + h, 4),
            worldPos: c.map((v) => fmt(v, 4)),
        });
    }

    return markers;
}

export function makeDimensionLines(xMin, yMin, xMax, yMax, offset = 1.6) {
    const tick = 0.35;
    const lines = [];
    const yDim = yMin - offset;
    lines.push({ a: [xMin, yDim], b: [xMax, yDim], layer: 'DIMENSION' });
    lines.push({ a: [xMin, yDim - tick], b: [xMin, yDim + tick], layer: 'DIMENSION' });
    lines.push({ a: [xMax, yDim - tick], b: [xMax, yDim + tick], layer: 'DIMENSION' });
    const xDim = xMin - offset;
    lines.push({ a: [xDim, yMin], b: [xDim, yMax], layer: 'DIMENSION' });
    lines.push({ a: [xDim - tick, yMin], b: [xDim + tick, yMin], layer: 'DIMENSION' });
    lines.push({ a: [xDim - tick, yMax], b: [xDim + tick, yMax], layer: 'DIMENSION' });
    return lines;
}

/**
 * Writes an ASCII DXF (AC1015) in millimetres ($INSUNITS=4, $MEASUREMENT=1).
 * Input coordinates in `view.lines` and `view.texts` are in metres; DXF multiplies by 1000.
 */
export function writeDxf(view) {
    const validLines = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    for (const seg of view.lines || []) {
        if (!seg?.a || !seg?.b) continue;
        const ax = seg.a[0] * 1000;
        const ay = seg.a[1] * 1000;
        const bx = seg.b[0] * 1000;
        const by = seg.b[1] * 1000;
        if (![ax, ay, bx, by].every(Number.isFinite)) continue;
        if (Math.hypot(bx - ax, by - ay) < 0.05) continue; // skip sub-0.05 mm degenerate segments
        const layer = seg.layer || 'CUT';
        validLines.push({ ax, ay, bx, by, layer });
        if (ax < minX) minX = ax;
        if (ay < minY) minY = ay;
        if (bx < minX) minX = bx;
        if (by < minY) minY = by;
        if (ax > maxX) maxX = ax;
        if (ay > maxY) maxY = ay;
        if (bx > maxX) maxX = bx;
        if (by > maxY) maxY = by;
    }

    const validTexts = [];
    for (const t of view.texts || []) {
        const x = t.x * 1000;
        const y = t.y * 1000;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        validTexts.push({
            x,
            y,
            height: Math.max(50, (t.heightM ?? 0.35) * 1000),
            text: String(t.text || '').replace(/[\r\n]+/g, ' '),
            layer: t.layer || 'TEXT',
        });
    }

    if (!Number.isFinite(minX)) {
        minX = 0; minY = 0; maxX = 1000; maxY = 1000;
    }

    const out = [];
    const pair = (code, val) => out.push(String(code), String(val));
    let handleSeq = 0x100;
    const handle = () => pair(5, (handleSeq++).toString(16).toUpperCase());

    const layerColors = {
        '0': 7,
        CUT: 7,
        PROJECTION: 8,
        ROUTE: 30,
        DIMENSION: 9,
        TEXT: 7,
        'A-WATER': 4,
    };
    const layerNames = new Set(['0', 'CUT', 'PROJECTION', 'ROUTE', 'DIMENSION', 'TEXT']);
    for (const l of validLines) layerNames.add(l.layer);
    for (const t of validTexts) layerNames.add(t.layer);

    pair(0, 'SECTION');
    pair(2, 'HEADER');
    pair(9, '$ACADVER');
    pair(1, 'AC1015');
    pair(9, '$HANDSEED');
    pair(5, (handleSeq + validLines.length + validTexts.length + 256).toString(16).toUpperCase());
    pair(9, '$INSUNITS');
    pair(70, 4); // Millimetres
    pair(9, '$MEASUREMENT');
    pair(70, 1); // Metric
    pair(9, '$EXTMIN');
    pair(10, fmt(minX, 3));
    pair(20, fmt(minY, 3));
    pair(30, 0);
    pair(9, '$EXTMAX');
    pair(10, fmt(maxX, 3));
    pair(20, fmt(maxY, 3));
    pair(30, 0);
    pair(0, 'ENDSEC');

    pair(0, 'SECTION');
    pair(2, 'TABLES');
    pair(0, 'TABLE');
    pair(2, 'LAYER');
    pair(5, '2');
    pair(330, '0');
    pair(100, 'AcDbSymbolTable');
    pair(70, layerNames.size);
    for (const name of layerNames) {
        pair(0, 'LAYER');
        handle();
        pair(330, '2');
        pair(100, 'AcDbSymbolTableRecord');
        pair(100, 'AcDbLayerTableRecord');
        pair(2, name);
        pair(70, 0);
        pair(62, layerColors[name] ?? 7);
        pair(6, 'CONTINUOUS');
    }
    pair(0, 'ENDTAB');
    pair(0, 'ENDSEC');

    pair(0, 'SECTION');
    pair(2, 'ENTITIES');
    for (const l of validLines) {
        pair(0, 'LINE');
        handle();
        pair(100, 'AcDbEntity');
        pair(8, l.layer);
        pair(100, 'AcDbLine');
        pair(10, fmt(l.ax, 3));
        pair(20, fmt(l.ay, 3));
        pair(30, 0);
        pair(11, fmt(l.bx, 3));
        pair(21, fmt(l.by, 3));
        pair(31, 0);
    }
    for (const t of validTexts) {
        pair(0, 'TEXT');
        handle();
        pair(100, 'AcDbEntity');
        pair(8, t.layer);
        pair(100, 'AcDbText');
        pair(10, fmt(t.x, 3));
        pair(20, fmt(t.y, 3));
        pair(30, 0);
        pair(40, fmt(t.height, 2));
        pair(1, t.text);
    }
    pair(0, 'ENDSEC');
    pair(0, 'EOF');
    return out.join('\r\n') + '\r\n';
}

export function computeViewExtents(lines) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const l of lines) {
        for (const p of [l.a, l.b]) {
            if (p[0] < x0) x0 = p[0];
            if (p[1] < y0) y0 = p[1];
            if (p[0] > x1) x1 = p[0];
            if (p[1] > y1) y1 = p[1];
        }
    }
    if (!Number.isFinite(x0)) return { x0: 0, y0: 0, x1: 10, y1: 10, w: 10, h: 10 };
    return { x0, y0, x1, y1, w: Math.max(1e-3, x1 - x0), h: Math.max(1e-3, y1 - y0) };
}

export function buildColumnsCsv(model, tess) {
    const rows = [];
    const seen = new Set();

    const pushRow = (elId, roomId, mat, x, y, z, w, h, d, style) => {
        const key = `${elId}:${fmt(x, 3)}:${fmt(z, 3)}`;
        if (seen.has(key)) return;
        seen.add(key);
        rows.push([
            elId,
            roomId || 'site',
            mat || 'limestone_ashlar',
            fmt(x, 4),
            fmt(y, 4),
            fmt(z, 4),
            fmt(w, 4),
            fmt(h, 4),
            fmt(d, 4),
            style || 'pier',
        ].join(','));
    };

    const roomByEl = new Map((model.elements || []).map((e) => [e.id, e.roomId]));
    for (const m of tess.members || model.members || []) {
        pushRow(
            m.id || `member-${rows.length + 1}`,
            m.roomId || roomByEl.get(m.id) || 'site',
            m.material || 'limestone_ashlar',
            m.x ?? 0,
            m.y ?? 0,
            m.z ?? 0,
            m.width ?? 0.45,
            m.height ?? 3.0,
            m.depth ?? 0.45,
            m.style || 'pier',
        );
    }

    // Fallback: include structural piers/columns/beams if members[] was empty (e.g. excavated-terrace)
    if (rows.length === 0) {
        for (const el of model.elements || []) {
            if (!['pier', 'column', 'beam', 'retaining-wall'].includes(el.kind)) continue;
            const o = el.solid?.origin || [0, 0, 0];
            const s = el.solid?.size || [0.45, 3.0, 0.45];
            pushRow(el.id, el.roomId, el.material, o[0], o[1], o[2], s[0], s[1], s[2], el.kind);
        }
    }

    return ['elementId,roomId,material,x_m,y_m,z_m,width_m,height_m,depth_m,style', ...rows].join('\r\n') + '\r\n';
}
