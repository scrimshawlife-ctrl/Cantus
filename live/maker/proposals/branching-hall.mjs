// @ts-check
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
// PROPOSAL B — THE BRANCHING HALL (Counterpoint & Timber Frame)
// ============================================================================

export function buildBranchingHall(ctx, recipe, plate) {
    const isV2 = recipe.generatorVersion === 2;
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
    const v2RegDelta = isV2 ? mix(0, (ctx.meanRegister - 0.5) * 1.60, ctx.w('register')) : 0;
    const eastEaveY = ctx.isSilent
        ? 3.0
        : round(clamp(mix(4.40, 4.40 + 1.80 * Math.max(0.55, ctx.meanSpread + 0.35), ctx.w('register')) + v2RegDelta, 3.80, 6.80), 2);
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

    // v2 music-responsive topology flags (all neutral/inactive when sourceInfluence = 0; v1 unaffected)
    const v2 = (() => {
        if (!isV2 || ctx.useNeutral) {
            return {
                hasHighBridge: true,
                hasLoggia: true,
                hasWestStudy: false,
                hasEastConservatory: false,
                hasSilenceCourt: false,
                hasRubatoAlcove: false,
                hasMotifArcade: false,
                hasBaffleCourt: false,
                hasDenseAnnex: false,
                hasShortCanopy: false,
                ioiCV: 0,
                onsetRate: 0,
            };
        }
        const on = ctx.onsets || [];
        let sum = 0;
        const iois = [];
        for (let i = 1; i < on.length; i++) {
            const d = Math.max(1e-4, on[i].t - on[i - 1].t);
            iois.push(d);
            sum += d;
        }
        const meanIoi = iois.length ? sum / iois.length : 0;
        const sdIoi = iois.length ? Math.sqrt(iois.reduce((s, d) => s + (d - meanIoi) ** 2, 0) / iois.length) : 0;
        const ioiCV = meanIoi > 1e-4 ? sdIoi / meanIoi : 0;
        const onsetRate = on.length / Math.max(0.1, ctx.duration);
        const hasMotifArcade = ctx.w('motifs') > 0 && ctx.pairedActive;
        return {
            hasHighBridge: ctx.w('phrasing') > 0 && (ctx.meanSpread >= 0.12 || ctx.splitActive || ctx.peakActive),
            hasLoggia: ctx.w('topology') > 0 && (ctx.isReturning || ctx.duration >= 25 || ctx.codaActive),
            hasWestStudy: ctx.w('topology') > 0 && ctx.duration >= 40,
            hasEastConservatory: ctx.w('register') > 0 && (ctx.meanSpread >= 0.45 || ctx.splitActive),
            hasSilenceCourt: ctx.w('timbre') > 0 && (ctx.meanSilence >= 0.35 || ctx.silenceCuts.length >= 4),
            hasRubatoAlcove: ctx.w('rhythm') > 0 && ioiCV >= 0.35,
            hasMotifArcade,
            hasBaffleCourt: ctx.w('timbre') > 0 && ctx.isUnpitched,
            hasDenseAnnex: ctx.w('motifs') > 0 && onsetRate >= 5.0,
            hasShortCanopy: ctx.w('topology') > 0 && ctx.duration <= 3.5 && !ctx.isSilent && !hasMotifArcade,
            ioiCV: round(ioiCV, 3),
            onsetRate: round(onsetRate, 2),
        };
    })();

    function addBWall({ id, roomId, axis, fixed, start, end, y0 = 0, h, t = 0.45, openings = [] }) {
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
    const rmBridgeHigh = v2.hasHighBridge
        ? mb.addRoom({
              id: 'rm-b-bridge-high', name: 'Elevated High Bridge (+0.90 m)', beat: '04-bridge-high', kind: 'covered-exterior',
              polygonXZ: [[westInnerX, -3.1], [eastInnerX, -3.1], [eastInnerX, -0.9], [westInnerX, -0.9]], floorY: 0.90, ceilingY: 3.8,
          })
        : null;
    const rmHall = mb.addRoom({
        id: 'rm-b-convergence-hall', name: 'Unified Spanning Convergence Hall', beat: '05-convergence', kind: 'interior',
        polygonXZ: [[-10, -14], [10, -14], [10, -5], [-10, -5]], floorY: 0, ceilingY: hallRidgeY + plateRidgeShift,
    });
    const rmLoggia = v2.hasLoggia
        ? mb.addRoom({
              id: 'rm-b-north-loggia', name: 'North Loggia & East Veranda Return', beat: '06-loggia', kind: 'covered-exterior',
              polygonXZ: [[-10, -16.2], [10, -16.2], [10, -14], [-10, -14]], floorY: 0, ceilingY: 3.6,
          })
        : null;

    // Site ground & non-overlapping plinth slabs (eliminates coplanar floor z-fighting in bh-02!)
    mb.addBox({ id: 'el-b-ground', roomId: 'site', kind: 'earth-mass', material: 'court_earth', cx: 0, y0: -1.2, cz: 0, dx: 80, dy: 0.75, dz: 72, structuralRole: 'site', acousticRole: 'none', collision: false });
    mb.addBox({ id: 'el-b-plinth-base', roomId: rmPorch, kind: 'slab', material: 'limestone_honed', cx: 0, y0: -0.45, cz: 0, dx: 34, dy: 0.41, dz: 32, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-floor-s', roomId: rmDiv, kind: 'slab', material: 'limestone_honed', cx: 0, y0: -0.04, cz: 11.0, dx: 32, dy: 0.04, dz: 8.0, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-floor-n', roomId: rmHall, kind: 'slab', material: 'limestone_honed', cx: 0, y0: -0.04, cz: -10.6, dx: 24, dy: 0.04, dz: 11.2, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-floor-w', roomId: rmWestWing, kind: 'slab', material: 'limestone_honed', cx: 0.5 * (westOuterX + westInnerX), y0: -0.04, cz: 1.0, dx: Math.abs(westInnerX - westOuterX) + 0.4, dy: 0.04, dz: 12.0, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-floor-e', roomId: rmEastWing, kind: 'slab', material: 'limestone_honed', cx: 0.5 * (eastInnerX + eastOuterX), y0: -0.04, cz: 1.0, dx: Math.abs(eastOuterX - eastInnerX) + 0.4, dy: 0.04, dz: 12.0, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-b-gap-bed', roomId: rmGapCourt, kind: 'earth-mass', material: 'court_gravel', cx: 0, y0: -0.10, cz: 1.0, dx: gapWidth - 0.1, dy: 0.06, dz: 11.8, structuralRole: 'site', acousticRole: 'floor', collision: false });

    // Semantic reflecting water basin in the inhabited gap court between the low (z=3.0) and elevated (z=-2.0) bridges
    const waterMode = recipe.rules?.water ?? 'auto';
    const waterBasinActive = waterMode === 'on' || (waterMode === 'auto' && gapWidth >= 4.2);
    if (waterBasinActive) {
        const basinDx = round(Math.max(2.2, gapWidth - 1.2), 3);
        addReflectingBasin(mb, {
            id: 'el-b-gap-water-basin',
            roomId: rmGapCourt,
            cx: 0,
            cz: 0.5,
            dx: basinDx,
            dz: 2.2,
            yBase: -0.10,
            waterTopY: -0.02,
            curbHeight: 0.06,
            curbThickness: 0.18,
            waterMode,
            provenanceId: 'prov-b-water-basin',
            reason: `Reflecting water rule (${waterMode}) places a ${basinDx}x2.2 m still basin in the gap court cleanly between the low and elevated cross-bridges.`,
        });
    }

    // South Porch & Divergence Vestibule walls + J-01 threshold (widened by Spiral Array cloudMomentum peaks)
    const bThresholdW = round(3.2 + ctx.tonal.thresholdWidenM, 3);
    const elBThreshold = mb.addBox({ id: 'el-b-threshold', roomId: rmPorch, kind: 'sill', material: 'bronze_patinated', cx: 0, y0: 0, cz: 11.0, dx: bThresholdW, dy: 0.02, dz: 0.14, structuralRole: 'finish', acousticRole: 'none', collision: false });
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
    addBWall({
        id: 'el-b-w-wall-outer', roomId: rmWestWing, axis: 'z', fixed: westOuterX - 0.225, start: -5.0, end: 7.0, h: westEaveY,
        openings: v2.hasWestStudy ? [{ a: 0.1, b: 1.9, headY: 2.6 }] : [],
    });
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
    addBWall({
        id: 'el-b-e-wall-outer', roomId: rmEastWing, axis: 'z', fixed: eastOuterX + 0.225, start: -5.0, end: 7.0, h: eastEaveY,
        openings: [
            ...(v2.hasEastConservatory ? [{ a: -0.4, b: 2.2, headY: 2.6 }] : []),
            ...(v2.hasDenseAnnex ? [{ a: 4.3, b: 6.3, headY: 2.6 }] : []),
        ],
    });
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
    const bClerestoryW = round(clamp(1.2 * (1 + ctx.tonal.lanternFlareFactor), 1.05, 1.45), 3);
    const bClerestoryReveal = Math.max(0.32, round(0.36 * (1 + ctx.tonal.revealDepthMod), 3));
    const opBTiming = mb.addOpening({
        id: 'op-b-clerestory-timing-primary',
        hostElementId: elBEastRidge,
        kind: 'clerestory',
        center: [eastInnerX + 0.15, 4.1, timingFinZ],
        width: bClerestoryW, height: Math.max(1.0, eastEaveY - 3.3), sillY: 3.1, revealDepth: bClerestoryReveal, normal: [-1, 0, 0], glazed: true, connectsRooms: [rmEastWing, rmGapCourt],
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
    if (rmBridgeHigh) {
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
    }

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
    addBWall({
        id: 'el-b-hall-wall-w', roomId: rmHall, axis: 'z', fixed: -10.225, start: -14.0, end: -5.0, h: 6.2,
        openings: v2.hasRubatoAlcove ? [{ a: -10.7, b: -8.3, headY: 2.6 }] : [],
    });
    addBWall({
        id: 'el-b-hall-wall-e', roomId: rmHall, axis: 'z', fixed: 10.225, start: -14.0, end: -5.0, h: 6.2,
        openings: v2.hasSilenceCourt ? [{ a: -10.7, b: -8.3, headY: 2.6 }] : [],
    });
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
    if (ctx.tonal.active) {
        const keySuffix = ctx.tonal.keyName ? ` in ${ctx.tonal.keyName}` : '';
        const flarePct = Math.round(ctx.tonal.lanternFlareFactor * 100);
        mb.addProvenance({
            id: 'prov-b-tonal',
            rule: 'tonal',
            offSwitch: 'tonal',
            musicalFeature: 'tonal.tensileStrain',
            timeIntervalSec: [0, round(ctx.duration, 3)],
            elementIds: [elBTimingFin, elBThreshold],
            openingIds: [opBTiming],
            parameter: 'clerestoryApertureAndThreshold',
            baselineValue: 1.2,
            computedValue: bClerestoryW,
            delta: round(bClerestoryW - 1.2, 3),
            confidence: 0.88,
            reason: `Sustained tensile strain (${ctx.tonal.meanStrain.toFixed(2)}) flares East clerestory aperture by ${flarePct}% (${bClerestoryW.toFixed(2)} m) and peak cloud momentum (${ctx.tonal.peakMomentum.toFixed(2)}) widens the South threshold to ${bThresholdW.toFixed(2)} m${keySuffix}.`,
        });
    }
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
    const flBWest = mb.addFloor({ id: 'fl-b-west', roomId: rmWestWing, x0: westOuterX, x1: westInnerX, z0: -5, z1: 7, elevationFn: { kind: 'flat', y: 0 }, connects: [flBDiv, 'fl-b-bridge-low', ...(rmBridgeHigh ? ['fl-b-ramp-w'] : []), 'fl-b-hall'], clearHeight: westEaveY });
    const flBEast = mb.addFloor({ id: 'fl-b-east', roomId: rmEastWing, x0: eastInnerX, x1: eastOuterX, z0: -5, z1: 7, elevationFn: { kind: 'flat', y: 0 }, connects: [flBDiv, 'fl-b-bridge-low', ...(rmBridgeHigh ? ['fl-b-ramp-e'] : []), 'fl-b-hall'], clearHeight: eastEaveY });
    mb.addFloor({ id: 'fl-b-bridge-low', roomId: rmBridgeLow, x0: westInnerX, x1: eastInnerX, z0: 1.9, z1: 4.1, elevationFn: { kind: 'flat', y: 0 }, connects: [flBWest, flBEast], clearHeight: 3.1, exterior: true });
    if (rmBridgeHigh) {
        const flBRampW = mb.addFloor({ id: 'fl-b-ramp-w', roomId: rmWestWing, x0: westInnerX - 1.9, x1: westInnerX, z0: -1.0, z1: 9.6, elevationFn: { kind: 'ramp', x0: westInnerX - 1.0, z0: 9.6, y0: 0, x1: westInnerX - 1.0, z1: -1.0, y1: 0.90 }, connects: [flBWest, 'fl-b-bridge-high'], clearHeight: 2.7 });
        const flBRampE = mb.addFloor({ id: 'fl-b-ramp-e', roomId: rmEastWing, x0: eastInnerX, x1: eastInnerX + 1.9, z0: -1.0, z1: 9.6, elevationFn: { kind: 'ramp', x0: eastInnerX + 1.0, z0: 9.6, y0: 0, x1: eastInnerX + 1.0, z1: -1.0, y1: 0.90 }, connects: [flBEast, 'fl-b-bridge-high'], clearHeight: 3.5 });
        mb.addFloor({ id: 'fl-b-bridge-high', roomId: rmBridgeHigh, x0: westInnerX, x1: eastInnerX, z0: -3.1, z1: -0.9, elevationFn: { kind: 'flat', y: 0.90 }, connects: [flBRampW, flBRampE], clearHeight: 2.9, exterior: true });
    }
    const flBHall = mb.addFloor({ id: 'fl-b-hall', roomId: rmHall, x0: -10, x1: 10, z0: -14, z1: -5, elevationFn: { kind: 'flat', y: 0 }, connects: [flBWest, flBEast, ...(rmLoggia ? ['fl-b-loggia'] : [])], clearHeight: hallRidgeY });
    if (rmLoggia) {
        mb.addFloor({ id: 'fl-b-loggia', roomId: rmLoggia, x0: -10, x1: 10, z0: -16.2, z1: -14, elevationFn: { kind: 'flat', y: 0 }, connects: [flBHall], clearHeight: 3.6, exterior: true });
    }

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
        ...(rmLoggia
            ? [{ id: 'wp-b-07', name: 'North Loggia', beat: '06-loggia', x: 0, y: 1.60, z: -15.0, roomId: rmLoggia, timeSec: dur, lookAt: [0, 2.2, 6.0] }]
            : []),
    ];
    mb.addRoute({ id: 'rt-b-primary', kind: 'primary', name: 'Branching Hall Primary Route', waypoints: bPrimaryWps });
    mb.addRoute({
        id: 'rt-b-reverse', kind: 'reverse', name: 'Branching Hall Reverse Walk',
        waypoints: bPrimaryWps.slice().reverse().map((w, i) => ({ ...w, id: `wp-b-rev-${i + 1}`, timeSec: null })),
    });

    // 6 Locked Review Cameras (Section 4.3)
    /** @type {Array<[string, string, string, number[], number[], number, string, string]>} */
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

    // v2 Music-Responsive Flanking Rooms, Sky Courts & Provenance
    if (isV2 && !ctx.useNeutral) {
        const addV2Annex = ({ roomId, name, kind, x0, x1, z0, z1, fx0 = x0, fx1 = x1, fz0 = z0, fz1 = z1, sx0 = x0, sx1 = x1, sz0 = z0, sz1 = z1, emitSlab = true, h, side = 'east', parentRoomId, parentCellId, parentFloorId, rule, feature, reason, openSky = false }) => {
            const cx = 0.5 * (x0 + x1);
            const cz = 0.5 * (z0 + z1);
            const dx = Math.abs(x1 - x0);
            const dz = Math.abs(z1 - z0);
            const scx = 0.5 * (sx0 + sx1);
            const scz = 0.5 * (sz0 + sz1);
            const sdx = Math.max(0.1, Math.abs(sx1 - sx0));
            const sdz = Math.max(0.1, Math.abs(sz1 - sz0));
            const rm = mb.addRoom({ id: roomId, name, kind, polygonXZ: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], floorY: 0, ceilingY: openSky ? null : h });
            const elSlab = emitSlab
                ? mb.addBox({ id: `el-${roomId}-slab`, roomId: rm, kind: 'slab', material: openSky ? 'court_gravel' : 'limestone_honed', cx: scx, y0: -0.04, cz: scz, dx: sdx, dy: 0.04, dz: sdz, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false })
                : 'el-b-floor-s';
            if (!openSky) {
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
                parameter: 'roomAddition',
                baselineValue: false,
                computedValue: true,
                delta: `${round(dx, 1)}x${round(dz, 1)}x${round(h, 1)}m`,
                confidence: 0.85,
                reason,
            });
            return { rm, parentRoomId };
        };

        if (v2.hasWestStudy) {
            addV2Annex({ roomId: 'rm-b-west-study', name: 'West Long-Form Study Room', kind: 'interior', x0: westOuterX - 3.65, x1: westOuterX - 0.45, z0: -1.5, z1: 3.5, fx1: westOuterX, side: 'west', h: 3.2, parentRoomId: rmWestWing, parentCellId: 'cell-b-west', parentFloorId: flBWest, rule: 'topology', feature: 'source.duration', reason: `Extended duration (${round(ctx.duration, 1)} s >= 40 s) adds a quiet study room off the West low-voice wing.` });
        }
        if (v2.hasEastConservatory) {
            addV2Annex({ roomId: 'rm-b-east-conservatory', name: 'East Wide-Register Conservatory', kind: 'interior', x0: eastOuterX + 0.45, x1: eastOuterX + 4.05, z0: -2.5, z1: 3.5, fx0: eastOuterX, side: 'east', h: round(Math.min(eastEaveY, 5.2), 2), parentRoomId: rmEastWing, parentCellId: 'cell-b-east', parentFloorId: flBEast, rule: 'register', feature: 'groups[].registerSpread', reason: `Wide register spread (${round(ctx.meanSpread, 2)}) pushes a sunlit conservatory out from the East high-voice wing.` });
        }
        if (v2.hasSilenceCourt) {
            addV2Annex({ roomId: 'rm-b-silence-court', name: 'North-East Silence Light Court', kind: 'open-court', x0: 10.45, x1: 14.45, z0: -13.0, z1: -6.0, fx0: 10.0, sx0: 12.0, side: 'east', h: 6.0, parentRoomId: rmHall, parentCellId: 'cell-b-hall', parentFloorId: flBHall, rule: 'timbre', feature: 'cues.silenceCuts', openSky: true, reason: `High silence ratio (${round(ctx.meanSilence, 2)}) or breath cuts (${ctx.silenceCuts.length}) carve an open-sky courtyard beside the Convergence Hall.` });
        }
        if (v2.hasRubatoAlcove) {
            addV2Annex({ roomId: 'rm-b-rubato-alcove', name: 'North-West Rubato Listening Chamber', kind: 'interior', x0: -14.45, x1: -10.45, z0: -13.0, z1: -6.0, fx1: -10.0, sx1: -12.0, side: 'west', h: 3.4, parentRoomId: rmHall, parentCellId: 'cell-b-hall', parentFloorId: flBHall, rule: 'rhythm', feature: 'trace.onsets', reason: `Expressive rubato timing variance (IOI CV=${v2.ioiCV}) adds a rhythmic pause chamber beside the Convergence Hall.` });
        }
        if (v2.hasMotifArcade) {
            addV2Annex({ roomId: 'rm-b-motif-arcade', name: 'South Paired-Motif Colonnade', kind: 'covered-exterior', x0: -7.5, x1: 7.5, z0: 15.0, z1: 18.0, side: 'south', h: 3.6, parentRoomId: rmPorch, parentCellId: 'cell-b-div', parentFloorId: flBPorch, rule: 'motifs', feature: 'cues.pairedMotifs', reason: `Periodic paired motifs extend the South arrival into a colonnaded porch arcade.` });
        }
        if (v2.hasBaffleCourt) {
            addV2Annex({ roomId: 'rm-b-baffle-court', name: 'Unpitched Transient Baffle Court', kind: 'covered-exterior', x0: 8.0, x1: 12.6, z0: 11.2, z1: 15.0, emitSlab: false, side: 'east', h: 3.3, parentRoomId: rmPorch, parentCellId: 'cell-b-div', parentFloorId: flBPorch, rule: 'timbre', feature: 'source.classification', reason: `Unpitched percussive transients add a baffled side court flanking the South porch.` });
        }
        if (v2.hasDenseAnnex) {
            addV2Annex({ roomId: 'rm-b-dense-annex', name: 'East High-Density Gallery Annex', kind: 'interior', x0: eastOuterX + 0.45, x1: eastOuterX + 3.65, z0: 4.0, z1: 6.8, fx0: eastOuterX, side: 'east', h: 3.5, parentRoomId: rmEastWing, parentCellId: 'cell-b-east', parentFloorId: flBEast, rule: 'motifs', feature: 'trace.onsets', reason: `High onset density (${v2.onsetRate} onsets/s) expands the East wing with a secondary chamber.` });
        }
        if (v2.hasShortCanopy) {
            addV2Annex({ roomId: 'rm-b-short-canopy', name: 'Compact Entry Canopy', kind: 'covered-exterior', x0: -4.0, x1: 4.0, z0: 15.0, z1: 17.5, side: 'south', h: 2.9, parentRoomId: rmPorch, parentCellId: 'cell-b-div', parentFloorId: flBPorch, rule: 'topology', feature: 'source.duration', reason: `Very short duration (${round(ctx.duration, 2)} s) frames the South threshold with an intimate entry canopy.` });
        }
        mb.addProvenance({
            id: 'prov-b-v2-register',
            rule: 'register',
            offSwitch: 'register',
            musicalFeature: 'groups[].register',
            elementIds: [elBEastRidge],
            parameter: 'eastEaveY',
            baselineValue: round(eastEaveY - v2RegDelta, 2),
            computedValue: eastEaveY,
            delta: round(v2RegDelta, 3),
            confidence: 0.9,
            reason: `Mean pitch register (${round(ctx.meanRegister, 3)}) shifts the East clerestory eave height to ${eastEaveY} m while keeping form-driven topology stable.`,
        });
    }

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
        waterMode,
        waterBasinActive,
        description: 'Two asymmetric heavy-timber post-and-beam frames diverging around an inhabited gap court with level + elevated 1:14 bridges, converging onto a unified king-post truss hall via J-08 knife-plate transfer headers.',
    };

    return mb.finalize(ctx.analysis, recipe);
}
