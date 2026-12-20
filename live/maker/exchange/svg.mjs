// @ts-check
// A2 blueprint SVG sheet, orthographic drawing bundle builder, and privacy-safe Share Plate SVG.

import { SCHEMA_V2 } from '../schema.mjs';
import { fmt, fmtSvg, escapeXml, ensureTessellation } from './shared.mjs';
import {
    cutMeshPlane,
    cutMeshVerticalSegment,
    getPrimaryRouteWaypoints,
    floorProjectionLines,
    waterBasinPlanLines,
    collectTimingMarkers,
    makeDimensionLines,
    writeDxf,
    computeViewExtents,
    buildColumnsCsv,
} from './dxf.mjs';

export function renderBlueprintSvg(model, tess, analysis, views, waypoints, timingMarkers, options = {}) {
    const { plan, secA, secB, developed } = views;
    const ink = '#152935';
    const accent = '#9e4724';
    const soft = '#5c7584';
    const pale = '#9fb2ba';
    const routeCol = '#b8532a';
    const paper = '#fbf8f2';
    const displayRevisionId = options.revisionId || model.revisionId || 'uncommitted';

    const txt = (x, y, str, size = 3.2, fill = ink, anchor = 'start', extra = '') =>
        `<text x="${fmtSvg(x)}" y="${fmtSvg(y)}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" ${extra}>${escapeXml(str)}</text>`;
    const pth = (d, stroke = ink, w = 0.28, extra = '') =>
        d ? `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" ${extra}/>` : '';

    // Explicit per-panel clipPaths so ZERO cut/projection lines can ever escape viewport borders
    const clipDefs =
        `<defs>` +
        `<clipPath id="clip-panel-plan"><rect x="16" y="48" width="276" height="181"/></clipPath>` +
        `<clipPath id="clip-panel-sec-a"><rect x="300" y="48" width="278" height="82"/></clipPath>` +
        `<clipPath id="clip-panel-sec-b"><rect x="300" y="144" width="278" height="84"/></clipPath>` +
        `<clipPath id="clip-panel-dev"><rect x="16" y="244" width="562" height="82"/></clipPath>` +
        `<clipPath id="clip-panel-diag"><rect x="16" y="338" width="562" height="44"/></clipPath>` +
        `</defs>`;

    // Focus plan & section views on the architectural core (excluding distant 80m site berms if much larger than building)
    const coreBounds = (() => {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const el of model.elements || []) {
            if (el.structuralRole === 'site' || el.kind === 'earth-mass') continue;
            if (!el.bounds) continue;
            x0 = Math.min(x0, el.bounds.low[0]);
            x1 = Math.max(x1, el.bounds.high[0]);
            z0 = Math.min(z0, el.bounds.low[2]);
            z1 = Math.max(z1, el.bounds.high[2]);
        }
        if (!Number.isFinite(x0)) {
            return {
                x0: tess.bounds.low[0],
                x1: tess.bounds.high[0],
                z0: tess.bounds.low[2],
                z1: tess.bounds.high[2],
            };
        }
        return { x0: x0 - 2.5, x1: x1 + 2.5, z0: z0 - 2.5, z1: z1 + 2.5 };
    })();

    const filterLinesInBox = (lines, x0, y0, x1, y1) =>
        lines.filter(
            (l) =>
                Math.max(l.a[0], l.b[0]) >= x0 &&
                Math.min(l.a[0], l.b[0]) <= x1 &&
                Math.max(l.a[1], l.b[1]) >= y0 &&
                Math.min(l.a[1], l.b[1]) <= y1,
        );

    // Panel layout on A2 (594 x 420 mm):
    // Header: y = 12..36
    // Row 1 (y = 40..230):
    //   Left (x = 18..292, w=274, h=190): 01 Roof-Off Plan
    //   Right-top (x = 302..576, y = 40..132, w=274, h=92): 02 Section A (Transverse)
    //   Right-bot (x = 302..576, y = 138..230, w=274, h=92): 03 Section B (Longitudinal)
    // Row 2 (y = 236..328, x = 18..576, w=558, h=92): 04 Developed Longitudinal Walk Section
    // Row 3 (y = 332..382, x = 18..576, w=558, h=50): 05 Source-Driven Musical Trace & Design Change Diagram
    // Footer / Title Block: y = 386..408

    // --- Panel 01: Plan ---
    const planW = coreBounds.x1 - coreBounds.x0;
    const planH = coreBounds.z1 - coreBounds.z0;
    const planBox = { x: 24, y: 50, w: 262, h: 172 };
    const planScale = Math.min((planBox.w - 16) / Math.max(1, planW), (planBox.h - 16) / Math.max(1, planH));
    const planOx = planBox.x + (planBox.w - planW * planScale) * 0.5;
    const planOy = planBox.y + (planBox.h - planH * planScale) * 0.5;
    // Plan CAD coords have X = x, Y = -z (North up). In SVG Y increases downward, so svgY = planOy + (z - z0) * planScale = planOy + (-cadY - z0) * planScale
    const planPt = ([cx, cy]) => [
        planOx + (cx - coreBounds.x0) * planScale,
        planOy + (-cy - coreBounds.z0) * planScale,
    ];
    const planLinesFiltered = filterLinesInBox(
        plan.lines,
        coreBounds.x0,
        -coreBounds.z1,
        coreBounds.x1,
        -coreBounds.z0,
    );
    const segPath = (lines, mapFn) =>
        lines
            .map((l) => {
                const a = mapFn(l.a);
                const b = mapFn(l.b);
                return `M${fmtSvg(a[0])} ${fmtSvg(a[1])}L${fmtSvg(b[0])} ${fmtSvg(b[1])}`;
            })
            .join('');

    const planProjPath = segPath(planLinesFiltered.filter((l) => l.layer === 'PROJECTION'), planPt);
    const planWaterPath = segPath(planLinesFiltered.filter((l) => l.layer === 'A-WATER'), planPt);
    const planCutPath = segPath(planLinesFiltered.filter((l) => l.layer === 'CUT'), planPt);
    const planRoutePath = segPath(planLinesFiltered.filter((l) => l.layer === 'ROUTE'), planPt);
    const waterCol = '#2a7b88';

    // Cut lines A and B on Plan
    const secASvgY = planOy + (secA.level - coreBounds.z0) * planScale;
    const secBSvgX = planOx + (secB.level - coreBounds.x0) * planScale;
    const cutMarkersSvg =
        pth(`M${fmtSvg(planBox.x + 2)} ${fmtSvg(secASvgY)}H${fmtSvg(planBox.x + planBox.w - 2)}`, accent, 0.22, 'stroke-dasharray="3 1.2 0.6 1.2"') +
        txt(planBox.x + planBox.w - 1, secASvgY - 1.2, 'A', 3.4, accent, 'end', 'font-weight="700"') +
        pth(`M${fmtSvg(secBSvgX)} ${fmtSvg(planBox.y + 2)}V${fmtSvg(planBox.y + planBox.h - 2)}`, accent, 0.22, 'stroke-dasharray="3 1.2 0.6 1.2"') +
        txt(secBSvgX + 1.4, planBox.y + 5, 'B', 3.4, accent, 'start', 'font-weight="700"');

    // North arrow in Plan top-right
    const northArrow = `<g transform="translate(274 58)">${pth('M0 10V0 M-2.2 3.2L0 0L2.2 3.2', ink, 0.35)}${txt(0, -1.5, 'N', 3.2, ink, 'middle', 'font-weight="700"')}</g>`;

    // --- Panels 02 & 03: Sections A & B ---
    const yLo = Math.min(-1.5, tess.bounds.low[1]);
    const yHi = Math.max(4.5, tess.bounds.high[1] + 0.8);
    const renderOrthoSection = (sec, box, u0, u1, code, label, clipId) => {
        const uSpan = Math.max(1, u1 - u0);
        const vSpan = Math.max(1, yHi - yLo);
        const sc = Math.min((box.w - 14) / uSpan, (box.h - 18) / vSpan);
        const ox = box.x + (box.w - uSpan * sc) * 0.5;
        const oy = box.y + box.h - 6;
        const mapPt = ([u, v]) => [ox + (u - u0) * sc, oy - (v - yLo) * sc];
        const filtered = filterLinesInBox(sec.lines, u0, yLo - 1, u1, yHi + 1);
        const cutD = segPath(filtered.filter((l) => l.layer === 'CUT'), mapPt);
        const datumY = oy - (0 - yLo) * sc;
        const eyeY = oy - (1.6 - yLo) * sc;
        return (
            txt(box.x, box.y + 4, code, 3.6, accent, 'start', 'font-weight="700"') +
            txt(box.x + 9, box.y + 4, label, 3.8, ink, 'start', 'font-weight="600"') +
            txt(box.x + box.w, box.y + 4, sec.at, 3.0, soft, 'end') +
            `<g clip-path="url(#${clipId})">` +
            pth(`M${fmtSvg(box.x + 4)} ${fmtSvg(datumY)}H${fmtSvg(box.x + box.w - 4)}`, pale, 0.18, 'stroke-dasharray="2 1.2"') +
            pth(`M${fmtSvg(box.x + 4)} ${fmtSvg(eyeY)}H${fmtSvg(box.x + box.w - 4)}`, routeCol, 0.15, 'stroke-dasharray="1.2 1.4"') +
            pth(cutD, ink, 0.34) +
            `</g>`
        );
    };

    const secAPanel = renderOrthoSection(
        secA,
        { x: 304, y: 42, w: 268, h: 88 },
        coreBounds.x0,
        coreBounds.x1,
        '02',
        'Transverse Section A',
        'clip-panel-sec-a',
    );
    const secBPanel = renderOrthoSection(
        secB,
        { x: 304, y: 138, w: 268, h: 88 },
        -coreBounds.z1,
        -coreBounds.z0,
        '03',
        'Longitudinal Section B',
        'clip-panel-sec-b',
    );

    // --- Panel 04: Developed Longitudinal Walk Section ---
    const devBox = { x: 24, y: 238, w: 548, h: 88 };
    const totalS = Math.max(1, waypoints.length ? waypoints[waypoints.length - 1].sMetres : 100);
    const devScaleX = (devBox.w - 26) / totalS;
    const devScaleY = (devBox.h - 32) / Math.max(4, yHi - yLo);
    const devOx = devBox.x + 16;
    const devOy = devBox.y + devBox.h - 14;
    const devPt = ([s, y]) => [devOx + s * devScaleX, devOy - (y - yLo) * devScaleY];

    const devCutPath = segPath(developed.lines.filter((l) => l.layer === 'CUT'), devPt);
    const devProjPath = segPath(developed.lines.filter((l) => l.layer === 'PROJECTION'), devPt);
    const devRoutePath = segPath(developed.lines.filter((l) => l.layer === 'ROUTE'), devPt);

    // Waypoint ticks & collision-free staggered time marks
    let wpTicksSvg = '';
    const lastLabelXByRow = [-Infinity, -Infinity];
    const minWpSpacingMm = 32;
    for (let i = 0; i < waypoints.length; i++) {
        const wp = waypoints[i];
        const px = devOx + wp.sMetres * devScaleX;
        const floorY = (wp.y ?? 1.6) - 1.6;
        const py = devOy - (floorY - yLo) * devScaleY;
        wpTicksSvg += pth(`M${fmtSvg(px)} ${fmtSvg(py + 1)}V${fmtSvg(devBox.y + devBox.h - 7.5)}`, pale, 0.16);
        const label = wp.beat || wp.name?.slice(0, 11) || '';
        const tLabel = Number.isFinite(wp.timeSec) ? `${fmt(wp.timeSec, 1)}s` : `${fmt(wp.sMetres, 0)}m`;
        const isEndpoint = i === 0 || i === waypoints.length - 1;
        const clampedX = Math.max(devBox.x + 14, Math.min(devBox.x + devBox.w - 14, px));
        let chosenRow = -1;
        for (const r of [0, 1]) {
            if (clampedX - lastLabelXByRow[r] >= minWpSpacingMm) {
                chosenRow = r;
                break;
            }
        }
        if (chosenRow === -1 && isEndpoint) {
            chosenRow = lastLabelXByRow[0] <= lastLabelXByRow[1] ? 0 : 1;
        }
        if (chosenRow !== -1) {
            lastLabelXByRow[chosenRow] = clampedX;
            const labelY = devBox.y + devBox.h - (chosenRow === 0 ? 4.4 : 1.4);
            wpTicksSvg += txt(clampedX, labelY, `${label} (${tLabel})`, 2.05, soft, 'middle');
        }
    }

    // Timing-responsive clerestory/fin callouts with collision-avoidance staggering
    let timingSvg = '';
    const placedTimingBoxes = [];
    for (let ti = 0; ti < timingMarkers.length; ti++) {
        const tm = timingMarkers[ti];
        const px = devOx + tm.sMetres * devScaleX;
        const py0 = devOy - (tm.yMin - yLo) * devScaleY;
        const py1 = devOy - (tm.yMax - yLo) * devScaleY;
        let labelY = Math.max(devBox.y + 11, py1 - 1.8);
        const labelX = Math.min(devBox.x + devBox.w - 46, px + 2.0);
        // Stagger vertically if overlapping any previously placed timing callout
        for (const prev of placedTimingBoxes) {
            if (Math.abs(labelX - prev.x) < 42 && Math.abs(labelY - prev.y) < 3.6) {
                labelY = prev.y - 3.8;
                if (labelY < devBox.y + 10) labelY = prev.y + 4.0;
            }
        }
        placedTimingBoxes.push({ x: labelX, y: labelY });
        timingSvg += `<g data-element-id="${escapeXml(tm.id)}" data-timing-s-m="${tm.sMetres}" data-timing-s-mm="${tm.sMm}">` +
            pth(`M${fmtSvg(px)} ${fmtSvg(py0)}V${fmtSvg(py1)}`, accent, 0.65) +
            `<circle cx="${fmtSvg(px)}" cy="${fmtSvg(py1)}" r="0.85" fill="${accent}"/>` +
            pth(`M${fmtSvg(px)} ${fmtSvg(py1)}L${fmtSvg(labelX - 0.6)} ${fmtSvg(labelY - 0.8)}`, accent, 0.18) +
            txt(labelX, labelY, `Timing ${tm.kind} s=${fmt(tm.sMetres, 2)} m`, 2.25, accent, 'start', 'font-weight="600"') +
            `</g>`;
    }

    const datum160Y = devOy - (1.6 - yLo) * devScaleY;
    const devPanel =
        txt(devBox.x, devBox.y + 4, '04', 3.6, accent, 'start', 'font-weight="700"') +
        txt(devBox.x + 9, devBox.y + 4, 'Developed Longitudinal Walk Section (Unfolded Centreline)', 3.8, ink, 'start', 'font-weight="600"') +
        txt(devBox.x + devBox.w, devBox.y + 4, `Walk ${fmt(totalS, 1)} m · Eye datum 1.60 m`, 3.0, soft, 'end') +
        `<g clip-path="url(#clip-panel-dev)">` +
        pth(`M${fmtSvg(devOx)} ${fmtSvg(datum160Y)}H${fmtSvg(devOx + totalS * devScaleX)}`, routeCol, 0.22, 'stroke-dasharray="2.5 1.4"') +
        txt(devOx - 1.5, datum160Y + 0.8, '1.60m', 2.2, routeCol, 'end') +
        pth(devProjPath, accent, 0.26) +
        pth(devRoutePath, routeCol, 0.34, 'stroke-dasharray="1.8 1.0"') +
        pth(devCutPath, ink, 0.34) +
        wpTicksSvg +
        timingSvg +
        `</g>`;

    // --- Panel 05: Illustrated Source-Driven Design Change Diagram ---
    const diagBox = { x: 24, y: 332, w: 548, h: 48 };
    const groups = Array.isArray(analysis?.groups) ? analysis.groups : [];
    const onsets = Array.isArray(analysis?.trace?.onsets) ? analysis.trace.onsets : [];
    const dur = Math.max(0.1, Number(analysis?.source?.duration) || 60);
    const diagOx = diagBox.x + 14;
    const diagW = diagBox.w - 22;
    const diagBaseY = diagBox.y + diagBox.h - 10;
    const diagH = 22;

    let drivePath = '';
    if (groups.length > 0) {
        const pts = groups.map((g, i) => {
            const u = groups.length > 1 ? i / (groups.length - 1) : 0.5;
            const d = Math.max(0, Math.min(1, Number(g.drive) || 0));
            return `${i === 0 ? 'M' : 'L'}${fmtSvg(diagOx + u * diagW)} ${fmtSvg(diagBaseY - d * diagH)}`;
        });
        drivePath = pts.join(' ');
    }

    let onsetTicks = '';
    const maxTicks = 180;
    const step = Math.max(1, Math.ceil(onsets.length / maxTicks));
    for (let i = 0; i < onsets.length; i += step) {
        const o = onsets[i];
        const u = Math.max(0, Math.min(1, (Number(o.t) || 0) / dur));
        const h = Math.max(1.5, Math.min(8, (Number(o.drive) || 0.5) * 7));
        const x = diagOx + u * diagW;
        onsetTicks += `M${fmtSvg(x)} ${fmtSvg(diagBaseY)}V${fmtSvg(diagBaseY - h)}`;
    }

    let cueCallouts = '';
    let peakLabelX = null;
    const peak = analysis?.cues?.energyPeak;
    if (peak?.detected && Number.isFinite(peak.time)) {
        const px = diagOx + Math.max(0, Math.min(1, peak.time / dur)) * diagW;
        peakLabelX = Math.max(diagOx + 16, Math.min(diagOx + diagW - 16, px));
        cueCallouts += pth(`M${fmtSvg(px)} ${fmtSvg(diagBaseY)}V${fmtSvg(diagBaseY - diagH - 2)}`, accent, 0.35) +
            txt(peakLabelX, diagBaseY - diagH - 3.2, `Peak ${fmt(peak.time, 1)}s`, 2.25, accent, 'middle', 'font-weight="600"');
    }
    const brk = analysis?.cues?.recurrenceBreak;
    if (brk?.detected && Number.isFinite(brk.time)) {
        const bx = diagOx + Math.max(0, Math.min(1, brk.time / dur)) * diagW;
        let brkLabelX = Math.max(diagOx + 16, Math.min(diagOx + diagW - 16, bx));
        let brkLabelY = diagBaseY - diagH - 3.2;
        if (peakLabelX !== null && Math.abs(brkLabelX - peakLabelX) < 28) {
            brkLabelY += 3.5;
        }
        cueCallouts += pth(`M${fmtSvg(bx)} ${fmtSvg(diagBaseY)}V${fmtSvg(diagBaseY - diagH - 1.5)}`, ink, 0.28, 'stroke-dasharray="1.2 1"') +
            txt(brkLabelX, brkLabelY, `Break ${fmt(brk.time, 1)}s`, 2.25, ink, 'middle');
    }

    // Deduplicate provenance summary items so identical rule/parameter captions never repeat
    const uniqueProvItems = Array.from(
        new Set(
            (model.provenance || []).map(
                (p) => `${p.rule}: ${p.parameter}=${p.computedValue}`,
            ),
        ),
    ).slice(0, 4);
    const provSummary = uniqueProvItems.join('  ·  ') || 'Neutral architectural baseline';

    const diagPanel =
        txt(diagBox.x, diagBox.y + 4, '05', 3.6, accent, 'start', 'font-weight="700"') +
        txt(diagBox.x + 9, diagBox.y + 4, 'Source-Driven Design Change Diagram (Musical Drive, Onsets & Structural Cues)', 3.6, ink, 'start', 'font-weight="600"') +
        txt(diagBox.x + diagBox.w, diagBox.y + 4, `Duration ${fmt(dur, 2)} s · ${groups.length} groups · ${onsets.length} onsets`, 2.8, soft, 'end') +
        `<g clip-path="url(#clip-panel-diag)">` +
        pth(`M${fmtSvg(diagOx)} ${fmtSvg(diagBaseY)}H${fmtSvg(diagOx + diagW)}`, pale, 0.22) +
        pth(onsetTicks, pale, 0.2) +
        pth(drivePath, accent, 0.45) +
        cueCallouts +
        txt(diagOx, diagBox.y + diagBox.h - 2, provSummary, 2.5, soft, 'start') +
        `</g>`;

    // Scale bar for Plan
    const barM = [1, 2, 5, 10, 20].filter((m) => m * planScale <= 48).at(-1) || 5;
    const barMm = barM * planScale;
    const planRatio = Math.max(10, Math.round(1000 / Math.max(0.1, planScale)));
    const scaleBarSvg =
        pth(`M24 226v2.5h${fmtSvg(barMm)}v-2.5`, ink, 0.48) +
        txt(24 + barMm + 2, 228.5, `${barM} m  (Plan ~1:${planRatio})`, 2.8, ink);

    const envMm = tess.bounds.size.map((s) => Math.round(s * 1000)).join(' × ') + ' mm';

    const frame = pth(
        'M12 12H582V408H12Z M12 36H582 M296 36V233 M296 134H582 M12 233H582 M12 329H582 M12 384H582',
        soft,
        0.32,
    );

    const header =
        txt(22, 27, 'C A N T U S', 6.0, accent, 'start', 'font-weight="700" letter-spacing="1.4"') +
        txt(82, 27, model.title || model.proposalId, 7.6, ink, 'start', 'font-family="Georgia,serif"') +
        txt(572, 23, `${model.proposalId || 'study'}  ·  ${SCHEMA_V2}`, 3.3, ink, 'end') +
        txt(572, 30, 'Concept architecture only · unsuitable for construction', 3.0, accent, 'end');

    const planHeader =
        txt(22, 46, '01', 3.6, accent, 'start', 'font-weight="700"') +
        txt(31, 46, 'Roof-Off Floor Plan', 3.8, ink, 'start', 'font-weight="600"') +
        txt(288, 46, plan.at, 3.0, soft, 'end');

    const footer =
        txt(22, 394, 'MODEL ENVELOPE (W × H × D)', 2.7, soft) +
        txt(22, 402, envMm, 4.2, ink, 'start', 'font-weight="600"') +
        txt(195, 394, 'COORDINATES', 2.7, soft) +
        txt(195, 402, '+X East · +Y Up · -Z North (CAD in mm)', 3.4, ink) +
        txt(415, 394, 'REVISION', 2.7, soft) +
        txt(415, 402, displayRevisionId, 3.4, ink) +
        txt(572, 402, 'A2 · 594 × 420 mm', 3.1, soft, 'end');

    return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="594mm" height="420mm" viewBox="0 0 594 420" font-family="Arial,Helvetica,sans-serif">` +
        `<title>Cantus Architectural Blueprint — ${escapeXml(model.title || model.proposalId)}</title>` +
        `<desc>Matched orthographic plan, transverse and longitudinal sections, developed longitudinal walk section with 1.60 m eye datum, and measured source-driven musical change diagram.</desc>` +
        clipDefs +
        `<rect width="594" height="420" fill="${paper}"/>` +
        frame +
        header +
        planHeader +
        `<g clip-path="url(#clip-panel-plan)">` +
        pth(planProjPath, pale, 0.18) +
        (planWaterPath ? `<g data-layer="A-WATER">${pth(planWaterPath, waterCol, 0.24)}</g>` : '') +
        pth(planCutPath, ink, 0.36) +
        pth(planRoutePath, routeCol, 0.42, 'stroke-dasharray="2.4 1.2"') +
        cutMarkersSvg +
        northArrow +
        scaleBarSvg +
        `</g>` +
        secAPanel +
        secBPanel +
        devPanel +
        diagPanel +
        footer +
        `</svg>`
    );
}

/**
 * Computes matched orthographic DXFs, Developed Longitudinal Walk Section DXF,
 * A2 Architectural Blueprint SVG, and Columns CSV from exact tessellated triangles.
 */
export function buildModelDrawings(model, tess = null, analysis = null, options = {}) {
    if (!model || typeof model !== 'object') {
        throw Error('buildModelDrawings requires a valid BuildingModel.');
    }
    const t = ensureTessellation(model, tess);
    const { low, high } = t.bounds;

    const planCutY = Number.isFinite(options.planCutY)
        ? options.planCutY
        : Math.max(low[1] + 0.25, Math.min(1.2, 0.26 * high[1]));

    const defaultSecAZ = model.proposalId === 'returning-court' ? -3.0 : 0.5 * (low[2] + high[2]);
    const defaultSecBX = model.proposalId === 'returning-court' ? -15.0 : 0.5 * (low[0] + high[0]);
    const secAZ = Number.isFinite(options.sectionAZ) ? options.sectionAZ : defaultSecAZ;
    const secBX = Number.isFinite(options.sectionBX) ? options.sectionBX : defaultSecBX;

    const waypoints = getPrimaryRouteWaypoints(model);
    const timingMarkers = collectTimingMarkers(model, waypoints);

    // 1. Plan (Y = planCutY; DXF X = x, DXF Y = -z so North is +Y)
    const planCut = cutMeshPlane(t.buffers, 1, planCutY, (x, _y, z) => [x, -z]);
    const planProj = floorProjectionLines(model);
    const planWater = waterBasinPlanLines(model);
    const planRoute = [];
    for (let i = 0; i < waypoints.length - 1; i++) {
        planRoute.push({
            a: [waypoints[i].x, -waypoints[i].z],
            b: [waypoints[i + 1].x, -waypoints[i + 1].z],
            layer: 'ROUTE',
        });
    }
    const planDim = makeDimensionLines(low[0], -high[2], high[0], -low[2], 2.0);
    const planTexts = [
        { x: low[0], y: -low[2] + 1.2, text: `PLAN Y=${fmt(planCutY, 2)}m (+X EAST, +Y NORTH)`, layer: 'TEXT', heightM: 0.6 },
        ...waypoints.map((w) => ({
            x: w.x + 0.3,
            y: -w.z + 0.3,
            text: w.beat || w.name || w.id,
            layer: 'TEXT',
            heightM: 0.35,
        })),
    ];
    const planView = {
        name: 'Floor Plan',
        at: `Y = ${fmt(planCutY, 2)} m`,
        axis: 1,
        level: planCutY,
        lines: [...planProj, ...planWater, ...planCut, ...planRoute, ...planDim],
        texts: planTexts,
    };

    // 2. Transverse Section A (Z = secAZ; DXF X = x, DXF Y = y)
    const secACut = cutMeshPlane(t.buffers, 2, secAZ, (x, y) => [x, y]);
    const secADim = makeDimensionLines(low[0], low[1], high[0], high[1], 1.8);
    const secAView = {
        name: 'Section A (Transverse)',
        at: `Z = ${fmt(secAZ, 2)} m`,
        axis: 2,
        level: secAZ,
        lines: [...secACut, ...secADim],
        texts: [
            { x: low[0], y: high[1] + 0.8, text: `SECTION A (TRANSVERSE) Z=${fmt(secAZ, 2)}m`, layer: 'TEXT', heightM: 0.5 },
        ],
    };

    // 3. Longitudinal Section B (X = secBX; DXF X = -z, DXF Y = y)
    const secBCut = cutMeshPlane(t.buffers, 0, secBX, (_x, y, z) => [-z, y]);
    const secBDim = makeDimensionLines(-high[2], low[1], -low[2], high[1], 1.8);
    const secBView = {
        name: 'Section B (Longitudinal)',
        at: `X = ${fmt(secBX, 2)} m`,
        axis: 0,
        level: secBX,
        lines: [...secBCut, ...secBDim],
        texts: [
            { x: -high[2], y: high[1] + 0.8, text: `SECTION B (LONGITUDINAL) X=${fmt(secBX, 2)}m`, layer: 'TEXT', heightM: 0.5 },
        ],
    };

    // 4. Developed Longitudinal Walk Section (unfolded primary route centreline)
    const devCut = [];
    const devRoute = [];
    const devProj = [];
    const devTexts = [];
    let cumS = 0;

    if (waypoints.length >= 2) {
        for (let i = 0; i < waypoints.length - 1; i++) {
            const a = waypoints[i];
            const b = waypoints[i + 1];
            const segLen = Math.hypot(b.x - a.x, b.z - a.z);
            if (segLen > 1e-4) {
                devCut.push(...cutMeshVerticalSegment(t.buffers, a.x, a.z, b.x, b.z, cumS));
                // Human 1.60 m eye-height datum line
                const eyeA = Number.isFinite(a.y) ? a.y : 1.6;
                const eyeB = Number.isFinite(b.y) ? b.y : 1.6;
                devRoute.push({
                    a: [cumS, eyeA],
                    b: [cumS + segLen, eyeB],
                    layer: 'ROUTE',
                });
                cumS += segLen;
            }
        }
        for (const wp of waypoints) {
            const timeTag = Number.isFinite(wp.timeSec) ? ` (${fmt(wp.timeSec, 1)}s)` : '';
            devTexts.push({
                x: wp.sMetres,
                y: low[1] - 0.8,
                text: `${wp.beat || wp.name || wp.id}${timeTag}`,
                layer: 'TEXT',
                heightM: 0.32,
            });
        }
    } else {
        // Fallback if no route waypoints exist
        devCut.push(...secBCut);
        cumS = high[2] - low[2];
        devRoute.push({ a: [0, 1.6], b: [cumS, 1.6], layer: 'ROUTE' });
    }

    // Add timing-responsive clerestory/fin projection markers onto Developed Section
    for (const tm of timingMarkers) {
        devProj.push(
            { a: [tm.sMetres, tm.yMin], b: [tm.sMetres, tm.yMax], layer: 'PROJECTION' },
            { a: [tm.sMetres - 0.16, tm.yMax], b: [tm.sMetres + 0.16, tm.yMax], layer: 'PROJECTION' },
        );
        devTexts.push({
            x: tm.sMetres,
            y: tm.yMax + 0.35,
            text: `${tm.id} s=${fmt(tm.sMetres, 3)}m`,
            layer: 'TEXT',
            heightM: 0.28,
        });
    }

    const totalWalkM = Math.max(1, cumS);
    const devDim = makeDimensionLines(0, low[1], totalWalkM, high[1], 1.6);
    devTexts.unshift({
        x: 0,
        y: high[1] + 0.9,
        text: `DEVELOPED LONGITUDINAL WALK SECTION (L=${fmt(totalWalkM, 2)}m, EYE DATUM 1.60m)`,
        layer: 'TEXT',
        heightM: 0.48,
    });

    const developedView = {
        name: 'Developed Longitudinal Walk Section',
        at: `Primary Route L = ${fmt(totalWalkM, 1)} m`,
        lines: [...devCut, ...devProj, ...devRoute, ...devDim],
        texts: devTexts,
    };

    const planDxf = writeDxf(planView);
    const sectionADxf = writeDxf(secAView);
    const sectionBDxf = writeDxf(secBView);
    const developedSectionDxf = writeDxf(developedView);

    const blueprintSvg = renderBlueprintSvg(
        model,
        t,
        analysis,
        { plan: planView, secA: secAView, secB: secBView, developed: developedView },
        waypoints,
        timingMarkers,
        options,
    );

    const columnsCsv = buildColumnsCsv(model, t);

    return {
        planDxf,
        sectionADxf,
        sectionBDxf,
        developedSectionDxf,
        blueprintSvg,
        columnsCsv,
        meta: {
            planCutY: fmt(planCutY, 4),
            sectionAZ: fmt(secAZ, 4),
            sectionBX: fmt(secBX, 4),
            totalWalkM: fmt(totalWalkM, 4),
            timingMarkers,
            extents: {
                plan: computeViewExtents(planView.lines),
                sectionA: computeViewExtents(secAView.lines),
                sectionB: computeViewExtents(secBView.lines),
                developed: computeViewExtents(developedView.lines),
            },
        },
    };
}

// ============================================================================
// 3. PRIVACY-SAFE LOCAL SHARE PLATE SVG
// ============================================================================

export function sanitizePublicText(raw, fallback = 'Architectural Sound Study') {
    if (typeof raw !== 'string' || !raw.trim()) return fallback;
    let s = raw.trim();
    // Strip file:// URIs, Unix absolute paths (/Users/..., /home/..., /tmp/..., /var/...), Windows paths (C:\...)
    s = s.replace(/file:\/\/[^\s"']+/gi, '');
    s = s.replace(/[A-Za-z]:\\[^\s"']+/g, '');
    s = s.replace(/(?:^|[\s(])\/(?:Users|home|tmp|var|etc|mnt|opt|private|Volumes|root)\/[^\s)"']*/gi, ' ');
    // If the entire string looks like a bare path, take only the safe basename without directory
    if (/^[./\\]/.test(s) || s.includes('/') || s.includes('\\')) {
        const parts = s.split(/[/\\]+/).filter(Boolean);
        s = parts[parts.length - 1] || fallback;
    }
    s = s.replace(/\s+/g, ' ').trim();
    return s.slice(0, 80) || fallback;
}

export function buildAttribution(model, analysis) {
    const srcKind = String(analysis?.source?.kind || '');
    const srcName = String(analysis?.source?.name || '');
    const combined = `${srcKind} ${srcName} ${model?.title || ''}`;
    if (/bwv\s*846|bach/i.test(combined)) {
        return 'Source: J.S. Bach · Prelude in C major, BWV 846 (Bach-Gesellschaft 1866)';
    }
    const safeKind = sanitizePublicText(srcKind || 'Local Musical Input', 'Local Musical Input');
    return `Source: ${safeKind} (processed locally; no raw audio embedded)`;
}

/**
 * Generates a privacy-safe standalone SVG share plate (1200 x 800) with
 * actual plan, developed section, key detail callout, metric scale bar,
 * sanitized attribution, conceptual disclaimer, and accessible <title>/<desc>.
 */
export function buildSharePlateSVG(model, analysis = null, recipe = null, metrics = {}) {
    if (!model || typeof model !== 'object') {
        throw Error('buildSharePlateSVG requires a valid BuildingModel.');
    }
    const tess = ensureTessellation(model, metrics?.tess || null);
    const waypoints = getPrimaryRouteWaypoints(model);
    const timingMarkers = collectTimingMarkers(model, waypoints);
    const totalWalkM = waypoints.length ? waypoints[waypoints.length - 1].sMetres : 60;

    const title = sanitizePublicText(model.title || model.proposalId, 'Cantus Architectural Study');
    const attribution = buildAttribution(model, analysis);
    const proposalLabel = sanitizePublicText(recipe?.proposalId || model.proposalId || 'study');

    // Architectural core bounding box
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const el of model.elements || []) {
        if (el.structuralRole === 'site' || el.kind === 'earth-mass') continue;
        if (!el.bounds) continue;
        x0 = Math.min(x0, el.bounds.low[0]);
        x1 = Math.max(x1, el.bounds.high[0]);
        z0 = Math.min(z0, el.bounds.low[2]);
        z1 = Math.max(z1, el.bounds.high[2]);
    }
    if (!Number.isFinite(x0)) {
        x0 = tess.bounds.low[0]; x1 = tess.bounds.high[0];
        z0 = tess.bounds.low[2]; z1 = tess.bounds.high[2];
    }
    const pad = 2.0;
    x0 -= pad; x1 += pad; z0 -= pad; z1 += pad;

    const planCutY = Math.max(tess.bounds.low[1] + 0.25, Math.min(1.2, 0.26 * tess.bounds.high[1]));
    const planCut = cutMeshPlane(tess.buffers, 1, planCutY, (x, _y, z) => [x, -z]);
    const planBox = { x: 48, y: 120, w: 500, h: 360 };
    const planScale = Math.min((planBox.w - 30) / Math.max(1, x1 - x0), (planBox.h - 30) / Math.max(1, z1 - z0));
    const planOx = planBox.x + (planBox.w - (x1 - x0) * planScale) * 0.5;
    const planOy = planBox.y + (planBox.h - (z1 - z0) * planScale) * 0.5;

    const planPath = planCut
        .filter((l) => Math.max(l.a[0], l.b[0]) >= x0 && Math.min(l.a[0], l.b[0]) <= x1 && Math.max(-l.a[1], -l.b[1]) >= z0 && Math.min(-l.a[1], -l.b[1]) <= z1)
        .map((l) => {
            const ax = planOx + (l.a[0] - x0) * planScale;
            const ay = planOy + (-l.a[1] - z0) * planScale;
            const bx = planOx + (l.b[0] - x0) * planScale;
            const by = planOy + (-l.b[1] - z0) * planScale;
            return `M${fmtSvg(ax, 1)} ${fmtSvg(ay, 1)}L${fmtSvg(bx, 1)} ${fmtSvg(by, 1)}`;
        })
        .join('');

    const routePath = waypoints.length >= 2
        ? waypoints
              .map((w, i) => `${i === 0 ? 'M' : 'L'}${fmtSvg(planOx + (w.x - x0) * planScale, 1)} ${fmtSvg(planOy + (w.z - z0) * planScale, 1)}`)
              .join(' ')
        : '';

    // Compact Developed Section on right half
    const devBox = { x: 590, y: 120, w: 562, h: 240 };
    const devCut = [];
    let cumS = 0;
    for (let i = 0; i < waypoints.length - 1; i++) {
        const a = waypoints[i];
        const b = waypoints[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len > 1e-4) {
            devCut.push(...cutMeshVerticalSegment(tess.buffers, a.x, a.z, b.x, b.z, cumS));
            cumS += len;
        }
    }
    const yLo = Math.min(-1.0, tess.bounds.low[1]);
    const yHi = Math.max(5.0, tess.bounds.high[1] + 0.6);
    const devScaleX = (devBox.w - 40) / Math.max(1, totalWalkM);
    const devScaleY = (devBox.h - 48) / Math.max(4, yHi - yLo);
    const devOx = devBox.x + 24;
    const devOy = devBox.y + devBox.h - 24;

    const devPath = devCut
        .map((l) => {
            const ax = devOx + l.a[0] * devScaleX;
            const ay = devOy - (l.a[1] - yLo) * devScaleY;
            const bx = devOx + l.b[0] * devScaleX;
            const by = devOy - (l.b[1] - yLo) * devScaleY;
            return `M${fmtSvg(ax, 1)} ${fmtSvg(ay, 1)}L${fmtSvg(bx, 1)} ${fmtSvg(by, 1)}`;
        })
        .join('');
    const eyeLineY = devOy - (1.6 - yLo) * devScaleY;

    // Metric scale bar
    const barM = [1, 2, 5, 10, 20].filter((m) => m * planScale <= 140).at(-1) || 5;
    const barPx = barM * planScale;

    // Key detail callout card
    const maxHeightM = fmt(tess.bounds.high[1], 2);
    const primaryTiming = timingMarkers[0]
        ? `Timing fin at s = ${fmt(timingMarkers[0].sMetres, 2)} m`
        : 'Neutral timing baseline';
    const roomCount = (model.rooms || []).length;
    const openingCount = (model.openings || []).length;
    const rt60Str = Number.isFinite(metrics?.rt60) ? ` · RT60 ${fmt(metrics.rt60, 2)} s` : '';

    const altDesc = `Architectural share plate for ${title} (${proposalLabel}): roof-off plan, developed walk section (${fmt(totalWalkM, 1)} m route, max height ${maxHeightM} m), metric scale bar, and conceptual study disclaimer.`;

    const shareClipDefs =
        `<defs>` +
        `<clipPath id="share-clip-plan"><rect x="44" y="124" width="508" height="368"/></clipPath>` +
        `<clipPath id="share-clip-dev"><rect x="586" y="124" width="570" height="248"/></clipPath>` +
        `</defs>`;

    return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" role="img" font-family="Arial,Helvetica,sans-serif">` +
        `<title>Cantus Share Plate — ${escapeXml(title)}</title>` +
        `<desc>${escapeXml(altDesc)}</desc>` +
        shareClipDefs +
        `<rect width="1200" height="800" fill="#fbf8f2"/>` +
        `<rect x="24" y="24" width="1152" height="752" fill="none" stroke="#5c7584" stroke-width="1.5"/>` +
        `<line x1="24" y1="92" x2="1176" y2="92" stroke="#5c7584" stroke-width="1"/>` +
        `<line x1="24" y1="712" x2="1176" y2="712" stroke="#5c7584" stroke-width="1"/>` +
        // Header
        `<text x="48" y="64" font-size="18" font-weight="700" fill="#9e4724" letter-spacing="4">CANTUS</text>` +
        `<text x="172" y="64" font-size="24" font-family="Georgia,serif" fill="#152935">${escapeXml(title)}</text>` +
        `<text x="1152" y="56" font-size="13" fill="#5c7584" text-anchor="end">${escapeXml(proposalLabel)} · ${SCHEMA_V2}</text>` +
        `<text x="1152" y="76" font-size="12" fill="#9e4724" text-anchor="end">Conceptual architecture study only — unsuitable for construction</text>` +
        // Plan panel (strictly clipped)
        `<text x="48" y="116" font-size="13" font-weight="700" fill="#152935">01  ROOF-OFF PLAN (Y = ${fmt(planCutY, 2)} m)</text>` +
        `<g clip-path="url(#share-clip-plan)">` +
        `<path d="${planPath}" fill="none" stroke="#152935" stroke-width="1.4"/>` +
        (routePath ? `<path d="${routePath}" fill="none" stroke="#b8532a" stroke-width="1.8" stroke-dasharray="6 4"/>` : '') +
        `</g>` +
        // Scale bar
        `<g id="metric-scale-bar">` +
        `<path d="M48 520v8h${fmtSvg(barPx, 1)}v-8" fill="none" stroke="#152935" stroke-width="2"/>` +
        `<text x="${fmtSvg(56 + barPx, 1)}" y="528" font-size="13" fill="#152935">${barM} m</text>` +
        `</g>` +
        // Developed Section panel (strictly clipped)
        `<text x="590" y="116" font-size="13" font-weight="700" fill="#152935">02  DEVELOPED WALK SECTION (${fmt(totalWalkM, 1)} m)</text>` +
        `<g clip-path="url(#share-clip-dev)">` +
        `<line x1="${fmtSvg(devOx, 1)}" y1="${fmtSvg(eyeLineY, 1)}" x2="${fmtSvg(devOx + totalWalkM * devScaleX, 1)}" y2="${fmtSvg(eyeLineY, 1)}" stroke="#b8532a" stroke-width="1" stroke-dasharray="5 4"/>` +
        `<path d="${devPath}" fill="none" stroke="#152935" stroke-width="1.3"/>` +
        `<text x="${fmtSvg(devOx, 1)}" y="${fmtSvg(eyeLineY - 5, 1)}" font-size="11" fill="#b8532a">1.60 m eye datum</text>` +
        `</g>` +
        // Key Detail Callout box
        `<rect x="590" y="392" width="562" height="148" fill="#f3eee4" stroke="#b8aea0" stroke-width="1"/>` +
        `<text x="612" y="422" font-size="13" font-weight="700" fill="#9e4724">03  KEY ARCHITECTURAL CALLOUT</text>` +
        `<text x="612" y="450" font-size="14" fill="#152935">Envelope: ${fmt(tess.bounds.size[0], 1)} × ${fmt(tess.bounds.size[1], 1)} × ${fmt(tess.bounds.size[2], 1)} m  ·  Peak height ${maxHeightM} m</text>` +
        `<text x="612" y="476" font-size="14" fill="#152935">Spaces: ${roomCount} rooms · ${openingCount} openings · ${fmt(totalWalkM, 1)} m primary walk${escapeXml(rt60Str)}</text>` +
        `<text x="612" y="502" font-size="13" fill="#5c7584">${escapeXml(primaryTiming)}</text>` +
        // Attribution & disclaimer footer
        `<text x="48" y="742" font-size="13" fill="#152935">${escapeXml(attribution)}</text>` +
        `<text x="48" y="762" font-size="11" fill="#5c7584">Disclaimer: Conceptual architectural study generated locally from musical structure. Not for structural engineering or construction.</text>` +
        `<text x="1152" y="752" font-size="12" fill="#5c7584" text-anchor="end">Right-handed metres (+X East, +Y Up, -Z North)</text>` +
        `</svg>`
    );
}
