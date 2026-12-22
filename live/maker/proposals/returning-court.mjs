// @ts-check
import { stratumOffsets } from '../building.mjs';
import {
    clamp,
    mix,
    round,
    sunDirection,
    cameraAngles,
    ModelBuilder,
    addReflectingBasin,
} from './shared.mjs';

// ============================================================================
// PROPOSAL A — THE RETURNING COURT (Flagship)
// ============================================================================

export function buildReturningCourt(ctx, recipe, plate) {
    const isV2 = recipe.generatorVersion === 2;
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
    const v2RegDelta = isV2 ? round(mix(0, (ctx.meanRegister - 0.5) * 0.90, ctx.w('register')), 3) : 0;
    const baseParapetY = isSilent ? 2.6 : 4.2;
    const baseSoffitY = isSilent ? 2.4 : round(clamp(3.1 + v2RegDelta, 2.75, 3.65), 3);

    // v2 music-responsive perimeter room flags (all false for v1 or neutral sourceInfluence=0)
    const v2Info = (() => {
        if (!isV2 || ctx.useNeutral) {
            return {
                ioiCV: 0,
                onsetRate: 0,
                eastPocket: false,
                eastSkywell: false,
                southAnnex: false,
                westReading: false,
                eastArcade: false,
                breakEcho: false,
                percBaffle: false,
                thresholdNiche: false,
                northBelvedere: false,
            };
        }
        const on = ctx.onsets || [];
        let ioiSum = 0;
        const iois = [];
        for (let i = 1; i < on.length; i++) {
            const d = Math.max(1e-4, on[i].t - on[i - 1].t);
            iois.push(d);
            ioiSum += d;
        }
        const meanIoi = iois.length ? ioiSum / iois.length : 0;
        const sdIoi = iois.length ? Math.sqrt(iois.reduce((s, d) => s + (d - meanIoi) ** 2, 0) / iois.length) : 0;
        const ioiCV = round(meanIoi > 1e-4 ? sdIoi / meanIoi : 0, 3);
        const onsetRate = round(on.length / Math.max(0.1, ctx.duration), 2);
        return {
            ioiCV,
            onsetRate,
            eastPocket: ctx.w('phrasing') > 0 && (ioiCV >= 0.25 || ctx.meanSilence >= 0.25 || ctx.codaActive),
            eastSkywell: ctx.w('timbre') > 0 && (ctx.meanSilence >= 0.40 || ctx.silenceCuts.length >= 4),
            southAnnex: ctx.w('motifs') > 0 && (onsetRate >= 3.0 || ctx.sections.length >= 5),
            westReading: ctx.w('topology') > 0 && ctx.duration >= 45,
            eastArcade: ctx.w('motifs') > 0 && ctx.pairedActive,
            breakEcho: ctx.w('motifs') > 0 && ctx.breakActive,
            percBaffle: ctx.w('timbre') > 0 && ctx.isUnpitched,
            thresholdNiche: ctx.w('topology') > 0 && ctx.duration <= 3.5 && !isSilent,
            northBelvedere: ctx.w('register') > 0 && ctx.meanSpread >= 0.65,
        };
    })();

    /** Split a solid bearing wall cleanly around active v2 doorway openings (exact single box when none active). */
    function addWallWithOpenings({ id, roomId, axis, fixed, start, end, y0 = 0, h, t = 0.45, openings = [] }) {
        const active = openings
            .filter((o) => o && o.a > start + 0.05 && o.b < end - 0.05 && o.b > o.a)
            .sort((x, y) => x.a - y.a);
        if (!active.length) {
            const mid = 0.5 * (start + end);
            const span = end - start;
            return mb.addBox({
                id, roomId, kind: 'wall', material: 'limestone_ashlar',
                cx: axis === 'x' ? mid : fixed, y0, cz: axis === 'x' ? fixed : mid,
                dx: axis === 'x' ? span : t, dy: h, dz: axis === 'x' ? t : span,
                structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
            });
        }
        let cur = start;
        let firstId = null;
        let segIdx = 1;
        for (const op of active) {
            if (op.a > cur + 0.01) {
                const span = op.a - cur;
                const mid = cur + span * 0.5;
                const sid = mb.addBox({
                    id: `${id}-s${segIdx++}`, roomId, kind: 'wall', material: 'limestone_ashlar',
                    cx: axis === 'x' ? mid : fixed, y0, cz: axis === 'x' ? fixed : mid,
                    dx: axis === 'x' ? span : t, dy: h, dz: axis === 'x' ? t : span,
                    structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
                });
                if (!firstId) firstId = sid;
            }
            if (y0 + h > op.headY + 0.05) {
                const span = op.b - op.a;
                const mid = op.a + span * 0.5;
                mb.addBox({
                    id: `${id}-lintel-${segIdx}`, roomId, kind: 'beam', material: 'limestone_ashlar',
                    cx: axis === 'x' ? mid : fixed, y0: op.headY, cz: axis === 'x' ? fixed : mid,
                    dx: axis === 'x' ? span : t, dy: y0 + h - op.headY, dz: axis === 'x' ? t : span,
                    structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
                });
            }
            cur = op.b;
        }
        if (end > cur + 0.01) {
            const span = end - cur;
            const mid = cur + span * 0.5;
            const sid = mb.addBox({
                id: `${id}-s${segIdx++}`, roomId, kind: 'wall', material: 'limestone_ashlar',
                cx: axis === 'x' ? mid : fixed, y0, cz: axis === 'x' ? fixed : mid,
                dx: axis === 'x' ? span : t, dy: h, dz: axis === 'x' ? t : span,
                structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true,
            });
            if (!firstId) firstId = sid;
        }
        return firstId;
    }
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

    // Semantic reflecting water basin in the north half of the planted court
    // Active under 'auto' and 'on'; dry under 'off'. Clear of gravel walk (z in [-1.1, 1.1]), stepping stones (z = 4.5), and trees.
    const waterMode = recipe.rules?.water ?? 'auto';
    const waterBasinActive = waterMode === 'auto' || waterMode === 'on';
    if (waterBasinActive) {
        addReflectingBasin(mb, {
            id: 'el-court-water-basin',
            roomId: rmCourt,
            cx: 0,
            cz: -4.8,
            dx: 6.4,
            dz: 4.8,
            yBase: -0.18,
            waterTopY: -0.02,
            curbHeight: 0.06,
            curbThickness: 0.22,
            waterMode,
            provenanceId: 'prov-water-court-basin',
            reason: `Reflecting water rule (${waterMode}) recesses a 6.4x4.8 m still water basin in the North court bay, clear of gravel walks, stepping stones, and trees.`,
        });
    }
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
    const elWallSouthMain = addWallWithOpenings({
        id: 'el-wall-s-outer-main',
        roomId: rmEntry,
        axis: 'x',
        fixed: 14.775,
        start: -7.55,
        end: 18.0,
        h: baseParapetY,
        openings: [
            ...(v2Info.thresholdNiche ? [{ a: -0.95, b: 1.25, headY: 2.6 }] : []),
            ...(v2Info.southAnnex ? [{ a: 6.7, b: 9.3, headY: 2.6 }] : []),
        ],
    });

    // Bronze threshold J-01 (visible from both Entry and Return Room)
    const thresholdDepth = round(clamp(0.14 + ctx.tonal.thresholdWidenM, 0.14, 0.38), 3);
    const elThresholdBronze = mb.addBox({
        id: 'el-entry-bronze-threshold',
        roomId: rmEntry,
        kind: 'sill',
        material: 'bronze_patinated',
        cx: -9.0, y0: 0.0, cz: 14.78, dx: 1.80, dy: 0.02, dz: thresholdDepth,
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
    addWallWithOpenings({
        id: 'el-wall-e-outer-s',
        roomId: rmEast,
        axis: 'z',
        fixed: 17.775,
        start: 3.0,
        end: 15.0,
        h: baseParapetY,
        openings: v2Info.eastArcade ? [{ a: 6.8, b: 9.2, headY: 2.6 }] : [],
    });
    addWallWithOpenings({
        id: 'el-wall-e-outer-n',
        roomId: rmEast,
        axis: 'z',
        fixed: 17.775,
        start: -15.0,
        end: -1.5,
        h: baseParapetY,
        openings: [
            ...(v2Info.eastSkywell ? [{ a: -9.45, b: -7.05, headY: 2.6 }] : []),
            ...(v2Info.percBaffle ? [{ a: -4.15, b: -2.35, headY: 2.6 }] : []),
        ],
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
        addWallWithOpenings({
            id: 'el-wall-n-outer-e',
            roomId: rmNorthBright,
            axis: 'x',
            fixed: -14.775,
            start: 9.0,
            end: 18.0,
            h: baseParapetY,
            openings: v2Info.northBelvedere ? [{ a: 13.0, b: 15.4, headY: 2.6 }] : [],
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
        addWallWithOpenings({
            id: 'el-wall-n-outer-unified',
            roomId: rmNorthBright,
            axis: 'x',
            fixed: -14.775,
            start: -18.0,
            end: 18.0,
            h: baseParapetY,
            openings: v2Info.northBelvedere ? [{ a: 13.0, b: 15.4, headY: 2.6 }] : [],
        });
    }

    // West outer wall (X = -18.00..-17.55) with West pause recess at break bay when active
    const westLanternTopY = lanternWing === 'west' ? lanternHeight + 0.6 : baseParapetY;
    const elWallWestLantern = addWallWithOpenings({
        id: 'el-wall-w-outer-n',
        roomId: rmLantern,
        axis: 'z',
        fixed: -17.775,
        start: -15.0,
        end: 2.0,
        h: westLanternTopY,
        openings: v2Info.westReading ? [{ a: -3.7, b: -1.3, headY: 2.6 }] : [],
    });
    // West outer wall South section (around pause recess Z = 6.15..8.85)
    addWallWithOpenings({
        id: 'el-wall-w-outer-mid',
        roomId: rmWestBreak,
        axis: 'z',
        fixed: -17.775,
        start: 2.0,
        end: 6.15,
        h: baseParapetY,
        openings: v2Info.breakEcho ? [{ a: 2.6, b: 4.6, headY: 2.6 }] : [],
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
    const courtRevealDepth = Math.max(0.45, round((0.65 + strata.arcade) * (1 + ctx.tonal.revealDepthMod), 3));
    const bayOpeningIds = [];
    const bayElementIds = [];
    let sealedRevealId = null;
    let peakStrainBay = { bayIdx: -1, strain: -1, apertureMod: 0, elementId: null, openingId: null };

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
            const baseOpenW = round(mix(1.30, 0.95 + 0.70 * (grp?.density ?? 0.5), ctx.w('motifs')), 3);
            const bayTonal = ctx.tonal.forBay(bayIdx, 33);
            const openW = round(clamp(baseOpenW * (1 + bayTonal.apertureMod), 0.72, 1.70), 3);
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
            if (ctx.tonal.active && Math.abs(bayTonal.apertureMod) > Math.abs(peakStrainBay.apertureMod)) {
                peakStrainBay = { bayIdx, strain: bayTonal.strain, apertureMod: bayTonal.apertureMod, elementId: pierId, openingId: opS };
            }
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
        const baseEastHeadY = Math.min(lanternHeight - 0.5, 10.60);
        const baseLanternOpenH = Math.max(1.2, Math.min(3.2, lanternHeight - 8.0));
        const maxLanternOpenH = Math.max(baseLanternOpenH, Math.min(3.2, lanternTopE - 7.80));
        const lanternOpenH = round(clamp(baseLanternOpenH * (1 + ctx.tonal.lanternFlareFactor), baseLanternOpenH, maxLanternOpenH), 3);
        const eastHeadY = round(Math.max(baseEastHeadY, 7.40 + lanternOpenH), 3);
        const elLanternEastHead = mb.addBox({
            id: 'el-lantern-east-head',
            roomId: rmLantern,
            kind: 'lantern',
            material: 'limestone_ashlar',
            cx: -12.125, y0: eastHeadY, cz: -3.0, dx: 0.65, dy: Math.max(0.4, lanternTopE - eastHeadY), dz: 6.0,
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
            cx: -12.22, y0: 7.40, cz: -3.0, dx: 0.06, dy: lanternOpenH, dz: 6.0,
            structuralRole: 'enclosure', acousticRole: 'none', collision: false,
        });
        lanternApertureId = mb.addOpening({
            id: 'op-lantern-east',
            hostElementId: elLanternEastLower,
            kind: 'clerestory',
            center: [-12.125, round(7.40 + lanternOpenH * 0.5, 3), -3.0],
            width: 6.0,
            height: lanternOpenH,
            sillY: 7.40,
            revealDepth: courtRevealDepth,
            normal: [1, 0, 0],
            glazed: true,
            glazingInset: 0.24,
            connectsRooms: [rmLantern, 'exterior'],
        });
        if (ctx.tonal.active && ctx.tonal.lanternFlareFactor > 0) {
            const flarePct = Math.round(ctx.tonal.lanternFlareFactor * 100);
            mb.addProvenance({
                id: 'prov-tonal-lantern-flare',
                rule: 'tonal',
                offSwitch: 'tonal',
                musicalFeature: 'tonal.tensileStrain',
                timeIntervalSec: [0, round(ctx.duration, 3)],
                elementIds: [elLanternEastHead],
                openingIds: [lanternApertureId],
                parameter: 'lanternApertureHeight',
                baselineValue: round(baseLanternOpenH, 3),
                computedValue: lanternOpenH,
                delta: round(lanternOpenH - baseLanternOpenH, 3),
                confidence: 0.88,
                reason: `Sustained tensile strain (${ctx.tonal.meanStrain.toFixed(2)}) flares the clerestory lantern aperture by ${flarePct}%${ctx.tonal.keyName ? ` (key ${ctx.tonal.keyName})` : ''}.`,
            });
        }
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
    /** @type {Array<[string, string, number, string[]]>} */
    const registerStrataRows = [
        ['plinth', 'plinthDepth', 0.56, ['el-plinth']],
        ['arcade', 'courtRevealDepth', 0.65, bayElementIds],
        ['lantern', 'clerestoryFinHeight', 0.65, [elTimingFin]],
        ...(lanternActive ? [/** @type {[string, string, number, string[]]} */ (['lantern', 'lanternHeight', baseLanternHeight, [tower]])] : []),
    ];
    for (const [layer, parameter, baseline, ids] of registerStrataRows) {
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

    // Spiral Array harmonic tension provenance (strictly gated under rules.tonal)
    if (ctx.tonal.active) {
        const keySuffix = ctx.tonal.keyName ? ` in ${ctx.tonal.keyName}` : '';
        const bayLabel = peakStrainBay.bayIdx >= 0 ? `Bay ${peakStrainBay.bayIdx + 1}` : 'Court perimeter';
        const bayStrain = peakStrainBay.bayIdx >= 0 ? peakStrainBay.strain : ctx.tonal.meanStrain;
        const bayPct = peakStrainBay.bayIdx >= 0
            ? Math.round(peakStrainBay.apertureMod * 100)
            : Math.round(-ctx.tonal.revealDepthMod * 100);
        const actionWord = bayPct < 0 ? 'compressed' : bayPct > 0 ? 'relaxed' : 'held';
        const qualifier = bayStrain >= 0.5 ? 'high' : 'low';
        mb.addProvenance({
            id: 'prov-tonal-bay-tension',
            rule: 'tonal',
            offSwitch: 'tonal',
            musicalFeature: 'tonal.tensileStrain',
            timeIntervalSec: [0, round(ctx.duration, 3)],
            elementIds: peakStrainBay.elementId ? [peakStrainBay.elementId] : bayElementIds.slice(0, 4),
            openingIds: peakStrainBay.openingId ? [peakStrainBay.openingId] : bayOpeningIds.slice(0, 4),
            parameter: 'courtRevealDepth',
            baselineValue: round(0.65 + strata.arcade, 3),
            computedValue: courtRevealDepth,
            delta: round(courtRevealDepth - (0.65 + strata.arcade), 3),
            confidence: 0.88,
            reason: `${bayLabel} aperture ${actionWord} ${Math.abs(bayPct)}% by ${qualifier} tensile strain (${bayStrain.toFixed(2)})${keySuffix}; reveal depth ${courtRevealDepth.toFixed(2)} m.`,
        });
        if (ctx.tonal.thresholdWidenM > 0) {
            mb.addProvenance({
                id: 'prov-tonal-cadence-threshold',
                rule: 'tonal',
                offSwitch: 'tonal',
                musicalFeature: 'tonal.cloudMomentum',
                timeIntervalSec: [0, round(ctx.duration, 3)],
                elementIds: [elThresholdBronze],
                parameter: 'entryThresholdDepthM',
                baselineValue: 0.14,
                computedValue: thresholdDepth,
                delta: round(thresholdDepth - 0.14, 3),
                confidence: 0.88,
                reason: `Peak cadential cloud momentum (${ctx.tonal.peakMomentum.toFixed(2)}) widens the bronze threshold datum by ${round(thresholdDepth - 0.14, 3).toFixed(2)} m${keySuffix}.`,
            });
        }
    }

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
        x0: 12.45, x1: v2Info.eastPocket ? 17.55 : 19.75, z0: -14.55, z1: 14.55,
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
    /** @type {Array<[string, string, string, number[], number[], number, string, string]>} */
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

    // v2 Music-Responsive Perimeter Rooms, Sky Wells & Register Provenance (v1 untouched)
    if (isV2 && !ctx.useNeutral) {
        const addV2Room = ({ roomId, name, kind, x0, x1, z0, z1, fx0 = x0, fx1 = x1, fz0 = z0, fz1 = z1, sx0 = x0, sx1 = x1, sz0 = z0, sz1 = z1, h, side, parentCellId, parentFloorId, rule, feature, reason, openSky = false }) => {
            const cx = 0.5 * (x0 + x1);
            const cz = 0.5 * (z0 + z1);
            const dx = Math.abs(x1 - x0);
            const dz = Math.abs(z1 - z0);
            const scx = 0.5 * (sx0 + sx1);
            const scz = 0.5 * (sz0 + sz1);
            const sdx = Math.max(0.1, Math.abs(sx1 - sx0));
            const sdz = Math.max(0.1, Math.abs(sz1 - sz0));
            const rm = mb.addRoom({ id: roomId, name, kind, polygonXZ: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], floorY: 0, ceilingY: openSky ? null : h });
            const elSlab = mb.addBox({ id: `el-${roomId}-slab`, roomId: rm, kind: 'slab', material: openSky ? 'court_gravel' : 'limestone_honed', cx: scx, y0: -0.04, cz: scz, dx: sdx, dy: 0.04, dz: sdz, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
            if (!openSky) {
                // Non-overlapping roof + 3 exterior walls (doorway face stays cleanly open!)
                mb.addBox({ id: `el-${roomId}-roof`, roomId: rm, kind: 'roof', material: 'timber_soffit', cx, y0: h, cz, dx, dy: 0.40, dz, structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false });
                if (side === 'east') {
                    mb.addBox({ id: `el-${roomId}-wall-end`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx: x1 - 0.225, y0: 0, cz, dx: 0.45, dy: h, dz, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                    mb.addBox({ id: `el-${roomId}-wall-n`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx: cx - 0.225, y0: 0, cz: z0 + 0.225, dx: dx - 0.45, dy: h, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                    mb.addBox({ id: `el-${roomId}-wall-s`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx: cx - 0.225, y0: 0, cz: z1 - 0.225, dx: dx - 0.45, dy: h, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                } else if (side === 'west') {
                    mb.addBox({ id: `el-${roomId}-wall-end`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx: x0 + 0.225, y0: 0, cz, dx: 0.45, dy: h, dz, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                    mb.addBox({ id: `el-${roomId}-wall-n`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx: cx + 0.225, y0: 0, cz: z0 + 0.225, dx: dx - 0.45, dy: h, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                    mb.addBox({ id: `el-${roomId}-wall-s`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx: cx + 0.225, y0: 0, cz: z1 - 0.225, dx: dx - 0.45, dy: h, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                } else if (side === 'south') {
                    mb.addBox({ id: `el-${roomId}-wall-end`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx, y0: 0, cz: z1 - 0.225, dx, dy: h, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                    mb.addBox({ id: `el-${roomId}-wall-w`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx: x0 + 0.225, y0: 0, cz: cz - 0.225, dx: 0.45, dy: h, dz: dz - 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                    mb.addBox({ id: `el-${roomId}-wall-e`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx: x1 - 0.225, y0: 0, cz: cz - 0.225, dx: 0.45, dy: h, dz: dz - 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                } else if (side === 'north') {
                    mb.addBox({ id: `el-${roomId}-wall-end`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx, y0: 0, cz: z0 + 0.225, dx, dy: h, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                    mb.addBox({ id: `el-${roomId}-wall-w`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx: x0 + 0.225, y0: 0, cz: cz + 0.225, dx: 0.45, dy: h, dz: dz - 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                    mb.addBox({ id: `el-${roomId}-wall-e`, roomId: rm, kind: 'wall', material: 'limestone_ashlar', cx: x1 - 0.225, y0: 0, cz: cz + 0.225, dx: 0.45, dy: h, dz: dz - 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                }
            } else {
                mb.addOpening({ id: `op-${roomId}-sky`, hostElementId: elSlab, kind: 'sky-cut', center: [cx, h * 0.5, cz], width: dx, height: dz, sillY: 0, revealDepth: 0.45, normal: [0, 1, 0], glazed: false, connectsRooms: [rm, 'exterior'] });
            }
            const fl = mb.addFloor({ id: `fl-${roomId}`, roomId: rm, x0: fx0, x1: fx1, z0: fz0, z1: fz1, elevationFn: { kind: 'flat', y: 0 }, connects: [parentFloorId], clearHeight: openSky ? 8.0 : h, exterior: openSky });
            const parentFl = mb.floors.find((f) => f.id === parentFloorId);
            if (parentFl && !parentFl.connects.includes(fl)) parentFl.connects.push(fl);
            mb.addCell({ id: `cell-${roomId}`, roomId: rm, name, volumeM3: round(dx * dz * h, 1), openSkyAreaM2: openSky ? round(dx * dz, 1) : 0, exterior: openSky, boundsXZ: [x0, x1, z0, z1], floorY: 0, ceilingY: openSky ? 10 : h });
            mb.addPortal({ id: `pt-${roomId}`, cellA: parentCellId, cellB: `cell-${roomId}`, areaM2: round(Math.min(dx, dz) * Math.min(h, 2.6), 2), transmission: openSky ? 0.85 : 1.0 });
            mb.addProvenance({
                id: `prov-${roomId}`,
                rule,
                offSwitch: rule,
                musicalFeature: feature,
                elementIds: [elSlab],
                parameter: 'perimeterRoom',
                baselineValue: false,
                computedValue: true,
                delta: `${round(dx, 1)}x${round(dz, 1)}x${round(h, 1)}m`,
                confidence: 0.85,
                reason,
            });
            return rm;
        };

        if (v2Info.eastPocket) {
            // Promote the ALREADY-BUILT East quiet side pocket (no duplicate roof/wall/bench!) into a dedicated semantic room
            const rmPocket = mb.addRoom({ id: 'rm-east-pocket', name: 'East Quiet Listening Pocket', kind: 'interior', polygonXZ: [[17.55, -1.275], [19.75, -1.275], [19.75, 2.775], [17.55, 2.775]], floorY: 0, ceilingY: 2.55 });
            const flPocket = mb.addFloor({ id: 'fl-east-pocket', roomId: rmPocket, x0: 17.55, x1: 19.1, z0: -1.25, z1: 2.75, elevationFn: { kind: 'flat', y: 0 }, connects: [flEast], clearHeight: 2.55 });
            const parentFl = mb.floors.find((f) => f.id === flEast);
            if (parentFl && !parentFl.connects.includes(flPocket)) parentFl.connects.push(flPocket);
            mb.addCell({ id: 'cell-east-pocket', roomId: rmPocket, name: 'East Quiet Listening Pocket', volumeM3: round(2.2 * 4.05 * 2.55, 1), openSkyAreaM2: 0, exterior: false, boundsXZ: [17.55, 19.75, -1.275, 2.775], floorY: 0, ceilingY: 2.55 });
            mb.addPortal({ id: 'pt-east-pocket', cellA: 'cell-east', cellB: 'cell-east-pocket', areaM2: round(4.05 * 2.55, 2), transmission: 1.0 });
            mb.addProvenance({
                id: 'prov-rm-east-pocket',
                rule: 'phrasing',
                offSwitch: 'phrasing',
                musicalFeature: 'trace.onsets',
                elementIds: ['el-pocket-e-roof', 'el-pocket-e-bench'],
                parameter: 'perimeterRoom',
                baselineValue: false,
                computedValue: true,
                delta: '2.2x4.1x2.6m',
                confidence: 0.85,
                reason: `Expressive phrasing, breathing silence, or sustained coda promotes the existing East quiet pocket into a dedicated listening room.`,
            });
        }
        if (v2Info.eastSkywell) {
            addV2Room({ roomId: 'rm-east-skywell', name: 'North-East Silence Sky Well', kind: 'open-court', x0: 18.0, x1: 21.8, z0: -11.0, z1: -5.5, fx0: 17.55, side: 'east', h: 4.2, parentCellId: 'cell-east', parentFloorId: flEast, rule: 'timbre', feature: 'cues.silenceCuts', openSky: true, reason: `High silence ratio (${round(ctx.meanSilence, 2)}) or breath cuts (${ctx.silenceCuts.length}) carve an open-sky courtyard off the East gallery.` });
        }
        if (v2Info.southAnnex) {
            addV2Room({ roomId: 'rm-south-annex', name: 'South Multi-Section Annex Gallery', kind: 'interior', x0: 2.0, x1: 14.0, z0: 15.0, z1: 18.4, fz0: 14.55, side: 'south', h: round(baseSoffitY, 2), parentCellId: 'cell-entry-south', parentFloorId: flEntrySouth, rule: 'motifs', feature: 'sections[]', reason: `Multi-section form (${ctx.sections.length} sections) or active onset rate (${v2Info.onsetRate}/s) adds an outer South annex clear of the entry ramp.` });
        }
        if (v2Info.westReading) {
            addV2Room({ roomId: 'rm-west-reading', name: 'West Long-Form Reading Chamber', kind: 'interior', x0: -21.6, x1: -18.0, z0: -5.5, z1: 0.5, fx1: -17.55, side: 'west', h: round(baseSoffitY, 2), parentCellId: 'cell-lantern', parentFloorId: flWestLantern, rule: 'topology', feature: 'source.duration', reason: `Extended duration (${round(ctx.duration, 1)} s >= 45 s) adds a quiet reading chamber off the West lantern wing.` });
        }
        if (v2Info.eastArcade) {
            addV2Room({ roomId: 'rm-east-arcade', name: 'East Paired-Motif Arcade', kind: 'covered-exterior', x0: 18.0, x1: 21.0, z0: 4.5, z1: 11.5, fx0: 17.55, side: 'east', h: round(baseSoffitY, 2), parentCellId: 'cell-east', parentFloorId: flEast, rule: 'motifs', feature: 'cues.pairedMotifs', reason: `Periodic paired motifs extend the East flank with a shaded colonnade arcade.` });
        }
        if (v2Info.breakEcho) {
            addV2Room({ roomId: 'rm-break-echo', name: 'West Recurrence-Break Echo Chamber', kind: 'interior', x0: -21.4, x1: -18.0, z0: 1.5, z1: 5.5, fx1: -17.55, side: 'west', h: 2.9, parentCellId: 'cell-west-break', parentFloorId: flWestBreak, rule: 'motifs', feature: 'cues.recurrenceBreak', reason: `Recurrence break opens a reflective echo chamber flanking the sealed West bay.` });
        }
        if (v2Info.percBaffle) {
            addV2Room({ roomId: 'rm-percussion-baffle', name: 'Percussive Transient Baffle Room', kind: 'covered-exterior', x0: 18.0, x1: 21.6, z0: -4.5, z1: -2.0, fx0: 17.55, side: 'east', h: 3.1, parentCellId: 'cell-east', parentFloorId: flEast, rule: 'timbre', feature: 'source.classification', reason: `Unpitched percussive transients add a baffled side alcove for diffuse reflection.` });
        }
        if (v2Info.thresholdNiche) {
            addV2Room({ roomId: 'rm-entry-threshold-niche', name: 'Compact Entry Threshold Niche', kind: 'covered-exterior', x0: -1.5, x1: 1.75, z0: 15.0, z1: 17.4, fz0: 14.55, side: 'south', h: 2.9, parentCellId: 'cell-entry-south', parentFloorId: flEntrySouth, rule: 'topology', feature: 'source.duration', reason: `Very short duration (${round(ctx.duration, 2)} s) frames the South facade with an intimate threshold niche clear of the entry ramp.` });
        }
        if (v2Info.northBelvedere) {
            addV2Room({ roomId: 'rm-north-high-belvedere', name: 'North Wide-Register Clerestory Room', kind: 'interior', x0: 11.2, x1: 17.2, z0: -18.2, z1: -15.0, fz1: -14.55, sz1: northSplitActive ? -16.05 : -15.0, side: 'north', h: 4.1, parentCellId: 'cell-east', parentFloorId: flEast, rule: 'register', feature: 'groups[].registerSpread', reason: `Wide register span (${round(ctx.meanSpread, 2)}) lifts a tall clerestory chamber off the North-East wing.` });
        }
        mb.addProvenance({
            id: 'prov-v2-register-soffit',
            rule: 'register',
            offSwitch: 'register',
            musicalFeature: 'groups[].register',
            elementIds: [elRoofSouth],
            parameter: 'baseSoffitY',
            baselineValue: 3.1,
            computedValue: baseSoffitY,
            delta: v2RegDelta,
            confidence: 0.9,
            reason: `Mean pitch register (${round(ctx.meanRegister, 3)}) sets the gallery soffit datum to ${baseSoffitY} m while keeping form-driven topology stable.`,
        });
    }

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
        waterMode,
        waterBasinActive,
        description: '36x30 m mineral courtyard ambulatory with 24x18 m planted court, paired deep reveals, split north crossing, single energy-peak lantern, recurrence-break sealed reveal, and return sightline cut.',
    };

    return mb.finalize(ctx.analysis, recipe);
}
