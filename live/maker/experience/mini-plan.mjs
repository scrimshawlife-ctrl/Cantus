// @ts-check
// Interactive Time Ruler, Mini-Plan, and Developed Walk Section SVG renderers.

import {
    clamp,
    escapeHtml,
    formatTimeSec,
    formatIntervalSec,
    pointInPoly2D,
} from './shared.mjs';

// ============================================================================
// INTERACTIVE SVG: LINKED MUSICAL TIME RULER
// ============================================================================

export function renderTimeRulerSVG(analysis, options = {}) {
    const width = options.width ?? 760;
    const height = options.height ?? 118;
    const padX = 16;
    const innerW = width - padX * 2;
    const duration = Math.max(0.1, Number(analysis?.source?.duration) || 60);
    const groups = Array.isArray(analysis?.groups) ? analysis.groups : [];
    const sections = Array.isArray(analysis?.sections) ? analysis.sections : [];
    const cues = analysis?.cues || {};
    const currentTimeSec = clamp(Number(options.currentTimeSec) || 0, 0, duration);
    const selectedSectionId = options.selectedSectionId ?? null;

    const tx = (t) => padX + clamp(t / duration, 0, 1) * innerW;

    // Section bands (top strip: y = 8..34)
    const sectionMarkup = sections
        .map((sec) => {
            const x0 = tx(sec.start);
            const x1 = tx(sec.end);
            const w = Math.max(4, x1 - x0);
            const isSelected = sec.id === selectedSectionId;
            const cls = [
                'cx-ruler-sec',
                isSelected ? 'is-selected' : '',
                sec.locked ? 'is-locked' : '',
                sec.rejected ? 'is-rejected' : '',
            ]
                .filter(Boolean)
                .join(' ');
            const label = sec.locked ? `${sec.label} [Locked]` : sec.rejected ? `${sec.label} [Off]` : sec.label;
            return `<g class="${cls}" data-section-id="${escapeHtml(sec.id)}">
  <rect x="${x0.toFixed(1)}" y="8" width="${w.toFixed(1)}" height="24" rx="4" />
  <text x="${(x0 + 6).toFixed(1)}" y="24">${escapeHtml(label)}</text>
</g>`;
        })
        .join('\n');

    // Voice split span (y = 36..42)
    let voiceSplitMarkup = '';
    if (cues.voiceSplit?.detected && Number.isFinite(cues.voiceSplit.start) && Number.isFinite(cues.voiceSplit.end)) {
        const vx0 = tx(cues.voiceSplit.start);
        const vx1 = tx(cues.voiceSplit.end);
        voiceSplitMarkup = `<rect class="cx-ruler-split" x="${vx0.toFixed(1)}" y="36" width="${Math.max(4, vx1 - vx0).toFixed(1)}" height="5" rx="2" data-cue="voice-split"><title>Voice split (${formatIntervalSec([cues.voiceSplit.start, cues.voiceSplit.end])})</title></rect>`;
    }

    // Onset-group drive bars + paired-motif ticks (y = 44..94)
    const barBaseY = 92;
    const barMaxH = 44;
    const groupMarkup = groups
        .map((g, idx) => {
            const x0 = tx(g.start);
            const x1 = tx(g.end);
            const bw = Math.max(2, x1 - x0 - 1.5);
            const h = Math.max(2, clamp(g.drive ?? 0, 0, 1) * barMaxH);
            const y = barBaseY - h;
            const isPaired = g.halfMatch !== null && g.halfMatch !== undefined && g.halfMatch >= 0.65;
            const tick = isPaired
                ? `<line class="cx-ruler-motif-tick" x1="${(x0 + bw * 0.5).toFixed(1)}" y1="95" x2="${(x0 + bw * 0.5).toFixed(1)}" y2="103" data-paired-motif="${idx}" />`
                : '';
            return `<rect class="cx-ruler-bar" x="${x0.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" data-group-index="${idx}" data-time="${g.start}" />${tick}`;
        })
        .join('\n');

    // Recurrence break marker
    let breakMarkup = '';
    if (cues.recurrenceBreak?.detected) {
        const bt = Number.isFinite(cues.recurrenceBreak.time)
            ? cues.recurrenceBreak.time
            : groups[cues.recurrenceBreak.groupIndex]?.start;
        if (Number.isFinite(bt)) {
            const bx = tx(bt);
            breakMarkup = `<g class="cx-ruler-break" data-cue="recurrence-break" data-time="${bt}">
  <line x1="${bx.toFixed(1)}" y1="36" x2="${bx.toFixed(1)}" y2="106" stroke-dasharray="3 2" />
  <circle cx="${bx.toFixed(1)}" cy="42" r="4" />
  <title>Recurrence break at ${formatTimeSec(bt)}</title>
</g>`;
        }
    }

    // Energy peak marker
    let peakMarkup = '';
    if (cues.energyPeak?.detected) {
        const pt = Number.isFinite(cues.energyPeak.time)
            ? cues.energyPeak.time
            : groups[cues.energyPeak.groupIndex]?.start;
        if (Number.isFinite(pt)) {
            const px = tx(pt);
            peakMarkup = `<g class="cx-ruler-peak" data-cue="energy-peak" data-time="${pt}">
  <polygon points="${px.toFixed(1)},37 ${(px - 5).toFixed(1)},46 ${(px + 5).toFixed(1)},46" />
  <title>Energy peak at ${formatTimeSec(pt)}</title>
</g>`;
        }
    }

    // Playback / guide cursor
    const cx = tx(currentTimeSec);
    const cursorMarkup = `<g class="cx-ruler-cursor" data-cursor-time="${currentTimeSec.toFixed(2)}">
  <line x1="${cx.toFixed(1)}" y1="4" x2="${cx.toFixed(1)}" y2="110" />
  <circle cx="${cx.toFixed(1)}" cy="6" r="3.5" />
</g>`;

    const ariaLabel = `Musical time ruler, ${formatTimeSec(duration)} total, ${sections.length} sections, ${groups.length} onset groups`;
    return `<svg class="cx-time-ruler" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(ariaLabel)}" data-duration="${duration}">
  <rect class="cx-ruler-bg" x="0" y="0" width="${width}" height="${height}" rx="8" />
  ${sectionMarkup}
  ${voiceSplitMarkup}
  ${groupMarkup}
  ${breakMarkup}
  ${peakMarkup}
  ${cursorMarkup}
  <text class="cx-ruler-axis" x="${padX}" y="${height - 4}">0:00</text>
  <text class="cx-ruler-axis" x="${width - padX}" y="${height - 4}" text-anchor="end">${formatTimeSec(duration)}</text>
</svg>`;
}

// ============================================================================
// INTERACTIVE SVG: LIVE MINI-PLAN WITH VISITOR POSITION & FACING CONE
// ============================================================================

export function computePlanProjection(model, width = 260, height = 220, pad = 16) {
    const low = model?.bounds?.low || [-20, 0, -18];
    const high = model?.bounds?.high || [20, 12, 18];
    const minX = low[0];
    const maxX = high[0];
    const minZ = low[2];
    const maxZ = high[2];
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
    const offsetX = (width - spanX * scale) * 0.5;
    const offsetY = (height - spanZ * scale) * 0.5;

    // +X East -> right; -Z North -> up (smaller Y in SVG); +Z South -> down (larger Y in SVG)
    const toSvg = (x, z) => [
        offsetX + (x - minX) * scale,
        offsetY + (z - minZ) * scale,
    ];
    const toWorld = (sx, sy) => [
        minX + (sx - offsetX) / scale,
        minZ + (sy - offsetY) / scale,
    ];
    return { minX, maxX, minZ, maxZ, scale, offsetX, offsetY, toSvg, toWorld };
}

export function planSvgPointToWorld(model, svgX, svgY, width = 260, height = 220) {
    const proj = computePlanProjection(model, width, height);
    const [x, z] = proj.toWorld(svgX, svgY);
    const floors = model?.circulation?.floors || [];
    const onFloor = floors.some((f) => {
        if (f.walkable === false) return false;
        const poly = f.polygonXZ || f.polygon;
        if (Array.isArray(poly) && poly.length >= 3) return pointInPoly2D(x, z, poly);
        if (Array.isArray(f.bounds) && f.bounds.length === 4) {
            return x >= f.bounds[0] && x <= f.bounds[1] && z >= f.bounds[2] && z <= f.bounds[3];
        }
        return false;
    });
    const obstacles = model?.circulation?.obstacles || [];
    const blocked = obstacles.some((o) => {
        if (Number.isFinite(o.x) && Number.isFinite(o.z) && Number.isFinite(o.w) && Number.isFinite(o.d)) {
            return Math.abs(x - o.x) < o.w * 0.5 + 0.24 && Math.abs(z - o.z) < o.d * 0.5 + 0.24;
        }
        if (Number.isFinite(o.x) && Number.isFinite(o.z) && Number.isFinite(o.r)) {
            return Math.hypot(x - o.x, z - o.z) < o.r + 0.24;
        }
        return false;
    });
    return {
        x: Number(x.toFixed(3)),
        z: Number(z.toFixed(3)),
        walkable: onFloor && !blocked,
        blocked,
    };
}

export function renderMiniPlanSVG(model, pose = { x: 0, y: 1.6, z: 0, yaw: 0 }, options = {}) {
    const width = options.width ?? 260;
    const height = options.height ?? 220;
    const proj = computePlanProjection(model, width, height);
    const selectedId = options.selectedEntityId ?? null;
    const highlighted = new Set(options.highlightedIds || []);

    // Ghost overlay rooms (drawn behind active rooms when Compare vs. Neutral / Previous is active)
    const ghostMarkup = (options.ghostModel?.rooms || [])
        .filter((r) => Array.isArray(r.polygonXZ) && r.polygonXZ.length >= 3)
        .map((r) => {
            const pts = r.polygonXZ
                .map(([x, z]) => proj.toSvg(x, z).map((n) => n.toFixed(1)).join(','))
                .join(' ');
            return `<polygon class="cx-plan-ghost" points="${pts}" data-ghost-room-id="${escapeHtml(r.id)}" />`;
        })
        .join('\n');

    // Rooms
    const roomsMarkup = (model?.rooms || [])
        .filter((r) => Array.isArray(r.polygonXZ) && r.polygonXZ.length >= 3)
        .map((r) => {
            const pts = r.polygonXZ
                .map(([x, z]) => proj.toSvg(x, z).map((n) => n.toFixed(1)).join(','))
                .join(' ');
            const cls = [
                'cx-plan-room',
                `is-${r.kind}`,
                r.id === selectedId ? 'is-selected' : '',
                highlighted.has(r.id) ? 'is-highlighted' : '',
            ]
                .filter(Boolean)
                .join(' ');
            return `<polygon class="${cls}" points="${pts}" data-room-id="${escapeHtml(r.id)}"><title>${escapeHtml(r.name)}</title></polygon>`;
        })
        .join('\n');

    // Primary route polyline
    const primaryRoute = model?.circulation?.routes?.find((r) => r.kind === 'primary') || model?.circulation?.routes?.[0];
    let routeMarkup = '';
    if (primaryRoute?.waypointIds?.length) {
        const wpMap = new Map((model.circulation.waypoints || []).map((w) => [w.id, w]));
        const pts = primaryRoute.waypointIds
            .map((id) => wpMap.get(id))
            .filter(Boolean)
            .map((w) => proj.toSvg(w.x, w.z).map((n) => n.toFixed(1)).join(','))
            .join(' ');
        if (pts) routeMarkup = `<polyline class="cx-plan-route" points="${pts}" fill="none" />`;
    }

    // Openings (with sealed reveals distinct)
    const openingsMarkup = (model?.openings || [])
        .filter((o) => Array.isArray(o.center) && o.center.length >= 3)
        .map((o) => {
            const [ox, oy] = proj.toSvg(o.center[0], o.center[2]);
            const cls = [
                'cx-plan-opening',
                o.sealed ? 'is-sealed' : '',
                o.id === selectedId ? 'is-selected' : '',
                highlighted.has(o.id) ? 'is-highlighted' : '',
            ]
                .filter(Boolean)
                .join(' ');
            return `<circle class="${cls}" cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="${o.sealed ? 3.5 : 2.2}" data-opening-id="${escapeHtml(o.id)}" />`;
        })
        .join('\n');

    // Visitor position & facing cone (Three.js 'YXZ': yaw=0 -> -Z North, dirX = -sin(yaw), dirZ = -cos(yaw))
    const vx = Number.isFinite(pose?.x) ? pose.x : 0;
    const vz = Number.isFinite(pose?.z) ? pose.z : 0;
    const yaw = Number.isFinite(pose?.yaw) ? pose.yaw : 0;
    const [pvx, pvy] = proj.toSvg(vx, vz);
    const coneLen = 22;
    const halfFov = (28 * Math.PI) / 180;
    const leftYaw = yaw + halfFov;
    const rightYaw = yaw - halfFov;
    // In SVG, +X is +right, +Z is +down; forward vector is (-sin(yaw), -cos(yaw)) in (X, Z)
    const lx = pvx + -Math.sin(leftYaw) * coneLen;
    const ly = pvy + -Math.cos(leftYaw) * coneLen;
    const rx = pvx + -Math.sin(rightYaw) * coneLen;
    const ry = pvy + -Math.cos(rightYaw) * coneLen;
    const conePoints = `${pvx.toFixed(1)},${pvy.toFixed(1)} ${lx.toFixed(1)},${ly.toFixed(1)} ${rx.toFixed(1)},${ry.toFixed(1)}`;

    // Optional click-to-walk target
    let targetMarkup = '';
    if (options.walkTarget && Number.isFinite(options.walkTarget.x) && Number.isFinite(options.walkTarget.z)) {
        const [tx, ty] = proj.toSvg(options.walkTarget.x, options.walkTarget.z);
        targetMarkup = `<circle class="cx-plan-target" cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="4.5" data-walk-target="true" />`;
    }

    const label = `Interactive floor plan of ${model?.title || 'building'}. Click a floor area to walk there. North is up.`;
    return `<svg class="cx-mini-plan" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(label)}" data-plan-width="${width}" data-plan-height="${height}">
  <rect class="cx-plan-bg" x="0" y="0" width="${width}" height="${height}" rx="8" />
  ${ghostMarkup}
  ${roomsMarkup}
  ${routeMarkup}
  ${openingsMarkup}
  ${targetMarkup}
  <g class="cx-plan-visitor" data-visitor-x="${vx.toFixed(2)}" data-visitor-z="${vz.toFixed(2)}" data-visitor-yaw="${yaw.toFixed(3)}">
    <polygon class="cx-plan-cone" points="${conePoints}" />
    <circle class="cx-plan-dot" cx="${pvx.toFixed(1)}" cy="${pvy.toFixed(1)}" r="4" />
  </g>
  <text class="cx-plan-north" x="${width - 14}" y="18" text-anchor="end">N ↑</text>
</svg>`;
}

// ============================================================================
// INTERACTIVE SVG: LINKED DEVELOPED SECTION STRIP
// ============================================================================

export function renderDevelopedSectionSVG(model, pose = { x: 0, y: 1.6, z: 0 }, options = {}) {
    const width = options.width ?? 260;
    const height = options.height ?? 78;
    const padX = 12;
    const padY = 10;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2 - 12;

    const primaryRoute = model?.circulation?.routes?.find((r) => r.kind === 'primary') || model?.circulation?.routes?.[0];
    const wpMap = new Map((model?.circulation?.waypoints || []).map((w) => [w.id, w]));
    const wps = (primaryRoute?.waypointIds || []).map((id) => wpMap.get(id)).filter(Boolean);
    const totalS = Math.max(1, Number(primaryRoute?.totalLengthM) || wps.at(-1)?.sMetres || 100);
    const roomById = new Map((model?.rooms || []).map((r) => [r.id, r]));

    const maxH = Math.max(
        5,
        ...(model?.rooms || []).map((r) => (r.ceilingY != null ? r.ceilingY : 6)),
        model?.bounds?.high?.[1] || 6,
    );
    const minY = Math.min(0, ...(model?.rooms || []).map((r) => r.floorY ?? 0));
    const spanY = Math.max(1, maxH - minY);

    const sx = (s) => padX + clamp(s / totalS, 0, 1) * innerW;
    const sy = (y) => padY + innerH - clamp((y - minY) / spanY, 0, 1) * innerH;

    const floorPts = [];
    const ceilPts = [];
    let bestWp = wps[0] || null;
    let bestDist = Infinity;

    for (const w of wps) {
        const room = roomById.get(w.roomId);
        const fY = room?.floorY ?? Math.max(0, (w.y ?? 1.6) - 1.6);
        const cY = room?.ceilingY ?? (fY + 4.0);
        const px = sx(w.sMetres);
        floorPts.push(`${px.toFixed(1)},${sy(fY).toFixed(1)}`);
        ceilPts.push(`${px.toFixed(1)},${sy(cY).toFixed(1)}`);
        if (Number.isFinite(pose?.x) && Number.isFinite(pose?.z)) {
            const d = Math.hypot(w.x - pose.x, w.z - pose.z);
            if (d < bestDist) {
                bestDist = d;
                bestWp = w;
            }
        }
    }

    const visitorS = bestWp?.sMetres ?? 0;
    const vx = sx(visitorS);
    const vy = sy(Number.isFinite(pose?.y) ? pose.y : 1.6);

    const areaPoints =
        floorPts.length >= 2 ? `${floorPts.join(' ')} ${ceilPts.slice().reverse().join(' ')}` : '';

    return `<svg class="cx-section-strip" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Developed architectural section along route, ${totalS.toFixed(0)} metres">
  <rect class="cx-section-bg" x="0" y="0" width="${width}" height="${height}" rx="6" />
  ${areaPoints ? `<polygon class="cx-section-profile" points="${areaPoints}" />` : ''}
  ${ceilPts.length >= 2 ? `<polyline class="cx-section-ceil" points="${ceilPts.join(' ')}" fill="none" />` : ''}
  ${floorPts.length >= 2 ? `<polyline class="cx-section-floor" points="${floorPts.join(' ')}" fill="none" />` : ''}
  <line class="cx-section-marker" x1="${vx.toFixed(1)}" y1="${padY}" x2="${vx.toFixed(1)}" y2="${height - 14}" />
  <circle class="cx-section-dot" cx="${vx.toFixed(1)}" cy="${vy.toFixed(1)}" r="3.2" />
  <text class="cx-section-axis" x="${padX}" y="${height - 3}">0 m</text>
  <text class="cx-section-axis" x="${width - padX}" y="${height - 3}" text-anchor="end">${totalS.toFixed(0)} m</text>
</svg>`;
}
