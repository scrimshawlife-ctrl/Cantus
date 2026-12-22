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
// PROPOSAL C — THE EXCAVATED TERRACE (Geological Mass, Depth & Landscape)
// ============================================================================

export function buildExcavatedTerrace(ctx, recipe, plate) {
    const isV2 = recipe.generatorVersion === 2;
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
    const regDrop = round(mix(0, (ctx.meanRegister - 0.5) * (isV2 ? 0.80 : 0.4), ctx.w('register')), 2);
    const yEntry = 3.60;
    const yCh1 = round(clamp(3.00 + regDrop * 0.3, isV2 ? 2.5 : 2.7, isV2 ? 3.4 : 3.2), 2);
    const ySky1 = round(clamp(2.40 + regDrop * 0.2, isV2 ? 1.9 : 2.1, isV2 ? 2.8 : 2.6), 2);
    const yCh2 = round(clamp(1.20 + regDrop * 0.2, isV2 ? 0.7 : 0.9, isV2 ? 1.7 : 1.5), 2);
    const ySky2 = 0.60;
    const yCh3 = 0.00;

    // v2 music-responsive excavated topology flags (neutral when sourceInfluence = 0; v1 untouched)
    const v2 = (() => {
        if (!isV2 || ctx.useNeutral) {
            return {
                hasEastAlcove: false,
                hasWestGrotto: false,
                hasUpperLoggia: false,
                hasRubatoSteps: false,
                hasSilenceWell: false,
                hasPercTrench: false,
                hasPeakBelvedere: false,
                hasBreakNiche: false,
                hasCodaSanctum: false,
                hasDenseGallery: false,
                hasShortShelter: false,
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
        const hasPeakBelvedere = ctx.w('energy') > 0 && ctx.peakActive;
        return {
            hasEastAlcove: ctx.w('topology') > 0 && ctx.duration >= 40,
            hasWestGrotto: ctx.w('phrasing') > 0 && (ctx.meanSpread >= 0.45 || ctx.splitActive),
            hasUpperLoggia: ctx.w('motifs') > 0 && ctx.pairedActive,
            hasRubatoSteps: ctx.w('rhythm') > 0 && ioiCV >= 0.35,
            hasSilenceWell: ctx.w('timbre') > 0 && (ctx.meanSilence >= 0.40 || ctx.silenceCuts.length >= 4),
            hasPercTrench: ctx.w('timbre') > 0 && ctx.isUnpitched,
            hasPeakBelvedere,
            hasBreakNiche: ctx.w('motifs') > 0 && ctx.breakActive,
            hasCodaSanctum: ctx.w('tonal') > 0 && ctx.codaActive,
            hasDenseGallery: ctx.w('motifs') > 0 && onsetRate >= 5.0,
            hasShortShelter: ctx.w('topology') > 0 && ctx.duration <= 3.5 && !ctx.isSilent && !hasPeakBelvedere,
            ioiCV: round(ioiCV, 3),
            onsetRate: round(onsetRate, 2),
        };
    })();

    // Exact ramp elevation at any z along West 1:16 ramp (z=14 -> 3.60, z=-12 -> 0.00)
    const westRampYAt = (z) => round(clamp(((z + 12.0) / 26.0) * (yEntry - yCh3) + yCh3, yCh3, yEntry), 2);
    const westOpenings = [
        ...(v2.hasWestGrotto ? [{ a: -11.4, b: -9.2, y0: westRampYAt(-10.3), headY: westRampYAt(-10.3) + 2.6 }] : []),
        ...(v2.hasBreakNiche ? [{ a: -3.8, b: -1.8, y0: westRampYAt(-2.8), headY: westRampYAt(-2.8) + 2.6 }] : []),
        ...(v2.hasPercTrench ? [{ a: 3.5, b: 5.5, y0: westRampYAt(4.5), headY: westRampYAt(4.5) + 2.6 }] : []),
        ...(v2.hasDenseGallery ? [{ a: 9.5, b: 11.5, y0: westRampYAt(10.5), headY: westRampYAt(10.5) + 2.6 }] : []),
    ].sort((x, y) => x.a - y.a);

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
    // Full-height battered limestone retaining walls on West outer of ramp (split around v2 doorways!) & East outer of chambers
    const elCRetainingW = (() => {
        if (!westOpenings.length) {
            return mb.addBox({ id: 'el-c-retaining-w', roomId: rmWestRamp, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -11.875, y0: -0.5, cz: 0.5, dx: 0.75, dy: maxChamberRoofY + 0.5, dz: 30.0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
        }
        const zStart = -14.5;
        const zEnd = 15.5;
        const topY = maxChamberRoofY;
        let cur = zStart;
        let firstId = null;
        let segIdx = 1;
        for (const op of westOpenings) {
            if (op.a > cur + 0.01) {
                const dz = op.a - cur;
                const sid = mb.addBox({ id: `el-c-retaining-w-s${segIdx++}`, roomId: rmWestRamp, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -11.875, y0: -0.5, cz: cur + dz * 0.5, dx: 0.75, dy: topY + 0.5, dz, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                if (!firstId) firstId = sid;
            }
            const dz = op.b - op.a;
            const cz = op.a + dz * 0.5;
            if (op.y0 > -0.45) {
                mb.addBox({ id: `el-c-retaining-w-sill-${segIdx}`, roomId: rmWestRamp, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -11.875, y0: -0.5, cz, dx: 0.75, dy: op.y0 + 0.5, dz, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false });
            }
            if (topY > op.headY + 0.05) {
                mb.addBox({ id: `el-c-retaining-w-lintel-${segIdx}`, roomId: rmWestRamp, kind: 'beam', material: 'limestone_ashlar', cx: -11.875, y0: op.headY, cz, dx: 0.75, dy: topY - op.headY, dz, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false });
            }
            cur = op.b;
        }
        if (zEnd > cur + 0.01) {
            const dz = zEnd - cur;
            const sid = mb.addBox({ id: `el-c-retaining-w-s${segIdx++}`, roomId: rmWestRamp, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -11.875, y0: -0.5, cz: cur + dz * 0.5, dx: 0.75, dy: topY + 0.5, dz, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
            if (!firstId) firstId = sid;
        }
        return firstId;
    })();
    const elCRetainingE = mb.addBox({ id: 'el-c-retaining-e', roomId: rmCh2, kind: 'retaining-wall', material: 'limestone_ashlar', cx: 8.875, y0: -0.5, cz: 0.5, dx: 0.75, dy: maxChamberRoofY + 0.5, dz: 30.0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    // Full-height West chamber bearing walls/piers carrying Ch1, Ch2, and Ch3 roof slabs solidly down to floor (open at sky-court landings!)
    mb.addBox({ id: 'el-c-ramp-divider-1', roomId: rmCh1, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -8.875, y0: -0.4, cz: 9.0, dx: 0.75, dy: yCh1 + 3.6, dz: 6.0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    mb.addBox({ id: 'el-c-ramp-divider-2', roomId: rmCh2, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -8.875, y0: -0.4, cz: 0.5 * (6 - skyCutWidth - 3.5), dx: 0.75, dy: yCh2 + 4.8, dz: Math.max(2.0, 9.5 - skyCutWidth), structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
    mb.addBox({ id: 'el-c-ramp-divider-3', roomId: rmCh3, kind: 'retaining-wall', material: 'limestone_ashlar', cx: -8.875, y0: -0.4, cz: -10.5, dx: 0.75, dy: deepChamberH + 0.4, dz: 7.5, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });

    // Entry Ridge Threshold (J-01) — target of upward return sightline! (widened by Spiral Array cloudMomentum peaks)
    const cThresholdW = round(4.2 + ctx.tonal.thresholdWidenM, 3);
    const elCEntryThreshold = mb.addBox({ id: 'el-c-entry-threshold', roomId: rmEntry, kind: 'sill', material: 'bronze_patinated', cx: 0, y0: yEntry, cz: 12.2, dx: cThresholdW, dy: 0.45, dz: 0.20, structuralRole: 'finish', acousticRole: 'none', collision: false });
    mb.addJoint({ id: 'jt-c-entry-threshold', code: 'J-01', name: 'Excavated Terrace South ridge bronze datum', elementIds: [elCEntryThreshold], position: [0, yEntry + 0.02, 12.2], orientation: [0, 0, -1], materials: ['bronze_patinated', 'limestone_honed'], dimensionsMm: { width: 120, proudHeight: 15 } });

    // Stepped floor terraces & J-07 bronze step nosings (grounded foundation plinth under South entry ridge!)
    mb.addBox({ id: 'el-c-entry-foundation', roomId: 'site', kind: 'retaining-wall', material: 'limestone_ashlar', cx: -1.0, y0: -1.0, cz: 13.75, dx: 20.96, dy: yEntry + 0.6, dz: 3.46, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false });
    mb.addBox({ id: 'el-c-floor-entry', roomId: rmEntry, kind: 'slab', material: 'limestone_honed', cx: -1.0, y0: yEntry - 0.4, cz: 13.75, dx: 21.0, dy: 0.4, dz: 3.5, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-c-floor-ch1', roomId: rmCh1, kind: 'slab', material: 'limestone_honed', cx: 0, y0: yCh1 - 0.4, cz: 9.0, dx: 17.0, dy: 0.4, dz: 6.0, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false });
    mb.addBox({ id: 'el-c-floor-sky1', roomId: rmSky1, kind: 'slab', material: 'court_gravel', cx: 0, y0: ySky1 - 0.3, cz: 6.0 - skyCutWidth * 0.5, dx: 18.0, dy: 0.3, dz: skyCutWidth, structuralRole: 'site', acousticRole: 'floor', collision: false });

    // Semantic reflecting water basin in the first transverse sky court: dry under 'auto'/'off', active under 'on'
    // Offset East (cx: 5.2) completely clear of the center stepping route (x = 0) and East retaining wall (x = 8.5).
    const waterMode = recipe.rules?.water ?? 'auto';
    const waterBasinActive = waterMode === 'on';
    if (waterBasinActive) {
        const basinDz = round(Math.max(2.1, skyCutWidth - 0.8), 3);
        addReflectingBasin(mb, {
            id: 'el-c-sky1-water-basin',
            roomId: rmSky1,
            cx: 5.2,
            cz: round(6.0 - skyCutWidth * 0.5, 3),
            dx: 4.4,
            dz: basinDz,
            yBase: round(ySky1 - 0.12, 3),
            waterTopY: round(ySky1 + 0.02, 3),
            curbHeight: 0.06,
            curbThickness: 0.18,
            waterMode,
            provenanceId: 'prov-c-water-basin',
            reason: `Reflecting water rule (${waterMode}) places a 4.4x${basinDz} m still basin on the East side of the first sky court, clear of the center stepping route.`,
        });
    }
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
    const cLightslotW = round(clamp(1.4 * (1 + ctx.tonal.lanternFlareFactor), 1.2, 1.65), 3);
    const cLightslotReveal = Math.max(0.45, round(0.75 * (1 + ctx.tonal.revealDepthMod), 3));
    const opCTimingSlot = mb.addOpening({
        id: 'op-c-lightslot-timing-primary',
        hostElementId: elCRetainingE,
        kind: 'clerestory',
        center: [8.65, yCh2 + 3.2, timingSlotZ],
        width: cLightslotW, height: 1.2, sillY: yCh2 + 2.6, revealDepth: cLightslotReveal, normal: [-1, 0, 0], glazed: true, connectsRooms: [rmCh2, 'exterior'],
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
    if (ctx.tonal.active) {
        const keySuffix = ctx.tonal.keyName ? ` in ${ctx.tonal.keyName}` : '';
        const flarePct = Math.round(ctx.tonal.lanternFlareFactor * 100);
        mb.addProvenance({
            id: 'prov-c-tonal',
            rule: 'tonal',
            offSwitch: 'tonal',
            musicalFeature: 'tonal.tensileStrain',
            timeIntervalSec: [0, round(ctx.duration, 3)],
            elementIds: [elCTimingFin, elCEntryThreshold],
            openingIds: [opCTimingSlot],
            parameter: 'lightSlotApertureAndThreshold',
            baselineValue: 1.4,
            computedValue: cLightslotW,
            delta: round(cLightslotW - 1.4, 3),
            confidence: 0.88,
            reason: `Sustained tensile strain (${ctx.tonal.meanStrain.toFixed(2)}) flares the Mid Chamber light slot by ${flarePct}% (${cLightslotW.toFixed(2)} m) and peak cloud momentum (${ctx.tonal.peakMomentum.toFixed(2)}) widens the South ridge threshold to ${cThresholdW.toFixed(2)} m${keySuffix}.`,
        });
    }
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
    const flWestRamp = mb.addFloor({ id: 'fl-c-west-ramp', roomId: rmWestRamp, x0: -11.5, x1: -9.7, z0: -12.0, z1: 14.0, elevationFn: { kind: 'ramp', x0: -10.6, z0: 14.0, y0: yEntry, x1: -10.6, z1: -12.0, y1: yCh3 }, connects: [flCEntry, flCCh3], clearHeight: 6.0, exterior: true });
    const flRoofTerrace = mb.addFloor({ id: 'fl-c-roof-terrace', roomId: rmRoofTerrace, x0: 9.5, x1: 14.5, z0: -14.0, z1: 14.0, elevationFn: { kind: 'flat', y: 4.2 }, connects: [flCEntry], clearHeight: 12.0, exterior: true });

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
    /** @type {Array<[string, string, string, number[], number[], number, string, string]>} */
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

    // v2 Music-Responsive Excavated Chambers, Grottos, Wells & Provenance
    if (isV2 && !ctx.useNeutral) {
        const addV2Chamber = ({
            roomId, name, kind, x0, x1, z0, z1, fx0 = x0, fx1 = x1, fz0 = z0, fz1 = z1,
            floorY, h, side = 'east', emitSlab = true, parentCellId, parentFloorId, rule, feature, reason, openSky = false,
        }) => {
            const cx = 0.5 * (x0 + x1);
            const cz = 0.5 * (z0 + z1);
            const dx = Math.abs(x1 - x0);
            const dz = Math.abs(z1 - z0);
            const rm = mb.addRoom({ id: roomId, name, kind, polygonXZ: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], floorY, ceilingY: openSky ? null : floorY + h });
            const elAnchor = emitSlab
                ? mb.addBox({ id: `el-${roomId}-slab`, roomId: rm, kind: 'slab', material: openSky ? 'court_gravel' : 'limestone_honed', cx, y0: floorY - 0.35, cz, dx, dy: 0.35, dz, structuralRole: 'primary-bearing', acousticRole: 'floor', collision: false })
                : null;
            let wallRef = elAnchor;
            if (!openSky) {
                const roofEl = mb.addBox({ id: `el-${roomId}-roof`, roomId: rm, kind: 'roof', material: 'limestone_ashlar', cx, y0: floorY + h, cz, dx, dy: 0.45, dz, structuralRole: 'primary-bearing', acousticRole: 'roof', collision: false });
                if (!wallRef) wallRef = roofEl;
                if (side === 'east') {
                    mb.addBox({ id: `el-${roomId}-wall-end`, roomId: rm, kind: 'retaining-wall', material: 'limestone_ashlar', cx: x1 - 0.225, y0: floorY, cz, dx: 0.45, dy: h, dz, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                } else if (side === 'west') {
                    mb.addBox({ id: `el-${roomId}-wall-end`, roomId: rm, kind: 'retaining-wall', material: 'limestone_ashlar', cx: x0 + 0.225, y0: floorY, cz, dx: 0.45, dy: h, dz, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                    mb.addBox({ id: `el-${roomId}-wall-n`, roomId: rm, kind: 'retaining-wall', material: 'limestone_ashlar', cx: cx + 0.225, y0: floorY, cz: z0 + 0.225, dx: dx - 0.45, dy: h, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                    mb.addBox({ id: `el-${roomId}-wall-s`, roomId: rm, kind: 'retaining-wall', material: 'limestone_ashlar', cx: cx + 0.225, y0: floorY, cz: z1 - 0.225, dx: dx - 0.45, dy: h, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                } else if (side === 'north') {
                    mb.addBox({ id: `el-${roomId}-wall-end`, roomId: rm, kind: 'retaining-wall', material: 'limestone_ashlar', cx, y0: floorY, cz: z0 + 0.225, dx, dy: h, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                } else if (side === 'south') {
                    mb.addBox({ id: `el-${roomId}-wall-end`, roomId: rm, kind: 'retaining-wall', material: 'limestone_ashlar', cx, y0: floorY, cz: z1 - 0.225, dx, dy: h, dz: 0.45, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: true });
                }
            } else {
                mb.addOpening({ id: `op-${roomId}-sky`, hostElementId: elAnchor || 'el-c-roof-terrace-deck', kind: 'sky-cut', center: [cx, floorY + h * 0.5, cz], width: dx, height: dz, sillY: floorY, revealDepth: 0.75, normal: [0, 1, 0], glazed: false, connectsRooms: [rm, 'exterior'] });
            }
            const fl = mb.addFloor({ id: `fl-${roomId}`, roomId: rm, x0: fx0, x1: fx1, z0: fz0, z1: fz1, elevationFn: { kind: 'flat', y: floorY }, connects: [parentFloorId], clearHeight: openSky ? 8.0 : h, exterior: openSky });
            const parentFl = mb.floors.find((f) => f.id === parentFloorId);
            if (parentFl && !parentFl.connects.includes(fl)) parentFl.connects.push(fl);
            mb.addCell({ id: `cell-${roomId}`, roomId: rm, name, volumeM3: round(dx * dz * h, 1), openSkyAreaM2: openSky ? round(dx * dz, 1) : 0, exterior: openSky, boundsXZ: [x0, x1, z0, z1], floorY, ceilingY: openSky ? floorY + 10 : floorY + h });
            mb.addPortal({ id: `pt-${roomId}`, cellA: parentCellId, cellB: `cell-${roomId}`, areaM2: round(Math.min(dx, dz) * Math.min(h, 2.6), 2), transmission: openSky ? 0.85 : 1.0 });
            mb.addProvenance({
                id: `prov-${roomId}`,
                rule,
                offSwitch: rule,
                musicalFeature: feature,
                elementIds: [wallRef || 'el-c-roof-terrace-deck'],
                parameter: 'excavatedRoom',
                baselineValue: false,
                computedValue: true,
                delta: `${round(dx, 1)}x${round(dz, 1)}x${round(h, 1)}m`,
                confidence: 0.85,
                reason,
            });
            return rm;
        };

        if (v2.hasEastAlcove) {
            // Sits directly ON the existing East terrace deck (Y = 4.20) — no duplicate slab!
            addV2Chamber({ roomId: 'rm-c-east-alcove', name: 'East Long-Form Listening Cavern', kind: 'interior', x0: 9.8, x1: 14.4, z0: -3.0, z1: 3.0, fx0: 9.5, floorY: 4.2, h: 3.2, side: 'east', emitSlab: false, parentCellId: 'cell-c-ch2', parentFloorId: flRoofTerrace, rule: 'topology', feature: 'source.duration', reason: `Extended duration (${round(ctx.duration, 1)} s >= 40 s) builds a shaded listening pavilion on the East roof terrace.` });
        }
        if (v2.hasWestGrotto) {
            const gY = westRampYAt(-10.3);
            addV2Chamber({ roomId: 'rm-c-west-grotto', name: 'West Wide-Register Acoustic Grotto', kind: 'interior', x0: -15.5, x1: -12.25, z0: -12.5, z1: -6.5, fx1: -11.5, floorY: gY, h: 3.4, side: 'west', parentCellId: 'cell-c-ch3', parentFloorId: flWestRamp, rule: 'phrasing', feature: 'groups[].registerSpread', reason: `Wide register spread (${round(ctx.meanSpread, 2)}) carves a low acoustic grotto opening off the West 1:16 ramp.` });
        }
        if (v2.hasUpperLoggia) {
            addV2Chamber({ roomId: 'rm-c-upper-loggia', name: 'Ridge Paired-Motif Loggia', kind: 'covered-exterior', x0: 9.8, x1: 14.4, z0: 10.5, z1: 14.0, fx0: 9.5, floorY: 4.2, h: 3.2, side: 'east', emitSlab: false, parentCellId: 'cell-c-ch1', parentFloorId: flRoofTerrace, rule: 'motifs', feature: 'cues.pairedMotifs', reason: `Paired periodic motifs extend the upper East ridge with a shaded colonnade loggia.` });
        }
        if (v2.hasRubatoSteps) {
            addV2Chamber({ roomId: 'rm-c-rubato-pocket', name: 'Rubato Stepped Amphitheater Pocket', kind: 'terrace', x0: 9.8, x1: 14.4, z0: 4.0, z1: 9.5, fx0: 9.5, floorY: 4.2, h: 3.0, side: 'east', emitSlab: false, parentCellId: 'cell-c-sky1', parentFloorId: flRoofTerrace, rule: 'rhythm', feature: 'trace.onsets', reason: `Expressive rubato timing (IOI CV=${v2.ioiCV}) places a sheltered listening pocket on the East terrace overlooking the sky court.` });
        }
        if (v2.hasSilenceWell) {
            // Adjacent East outside the terrace deck (x >= 14.5) — zero overlap with el-c-roof-terrace-deck!
            addV2Chamber({ roomId: 'rm-c-silence-well', name: 'Deep Silence Oculus Well', kind: 'open-court', x0: 14.5, x1: 18.5, z0: -11.5, z1: -6.0, floorY: 4.2, h: 4.0, side: 'east', parentCellId: 'cell-c-sky2', parentFloorId: flRoofTerrace, rule: 'timbre', feature: 'cues.silenceCuts', openSky: true, reason: `High silence ratio (${round(ctx.meanSilence, 2)}) or breath cuts (${ctx.silenceCuts.length}) open an unroofed sky court off the East terrace edge.` });
        }
        if (v2.hasPercTrench) {
            const pY = westRampYAt(4.5);
            addV2Chamber({ roomId: 'rm-c-perc-trench', name: 'Transient Resonance Trench', kind: 'covered-exterior', x0: -15.5, x1: -12.25, z0: 2.0, z1: 7.0, fx1: -11.5, floorY: pY, h: 3.0, side: 'west', parentCellId: 'cell-c-ch2', parentFloorId: flWestRamp, rule: 'timbre', feature: 'source.classification', reason: `Unpitched percussive transients excavate a baffled side trench off the mid ramp landing.` });
        }
        if (v2.hasPeakBelvedere) {
            addV2Chamber({ roomId: 'rm-c-peak-belvedere', name: 'Energy-Peak Belvedere Overlook', kind: 'terrace', x0: -5.0, x1: 5.0, z0: 15.5, z1: 18.2, floorY: yEntry, h: 3.6, side: 'south', parentCellId: 'cell-c-ch1', parentFloorId: flCEntry, rule: 'energy', feature: 'cues.energyPeak', reason: `Prominent energy peak builds an open ridge belvedere overlooking the descending excavation.` });
        }
        if (v2.hasBreakNiche) {
            const bY = westRampYAt(-2.8);
            addV2Chamber({ roomId: 'rm-c-break-niche', name: 'Recurrence-Break Pause Niche', kind: 'interior', x0: -15.5, x1: -12.25, z0: -5.0, z1: -0.5, fx1: -11.5, floorY: bY, h: 3.1, side: 'west', parentCellId: 'cell-c-ch2', parentFloorId: flWestRamp, rule: 'motifs', feature: 'cues.recurrenceBreak', reason: `Recurrence break carves a quiet stone pause niche along the West descent.` });
        }
        if (v2.hasCodaSanctum) {
            addV2Chamber({ roomId: 'rm-c-coda-sanctum', name: 'Sustained-Coda North Sanctum', kind: 'interior', x0: -6.0, x1: 6.0, z0: -18.0, z1: -14.0, floorY: yCh3, h: round(Math.max(4.2, deepChamberH - 0.8), 2), side: 'north', parentCellId: 'cell-c-ch3', parentFloorId: flCCh3, rule: 'tonal', feature: 'cues.sustainedCoda', reason: `Sustained closing cadence extends the deepest chamber northward into a calm resting sanctum.` });
        }
        if (v2.hasDenseGallery) {
            const dY = westRampYAt(10.5);
            addV2Chamber({ roomId: 'rm-c-dense-gallery', name: 'High-Density Echo Gallery', kind: 'interior', x0: -15.5, x1: -12.25, z0: 8.0, z1: 13.0, fx1: -11.5, floorY: dY, h: 3.0, side: 'west', parentCellId: 'cell-c-ch1', parentFloorId: flWestRamp, rule: 'motifs', feature: 'trace.onsets', reason: `Dense rhythmic flow (${v2.onsetRate} onsets/s) excavates a secondary gallery off the upper West ramp.` });
        }
        if (v2.hasShortShelter) {
            addV2Chamber({ roomId: 'rm-c-short-shelter', name: 'Compact Threshold Shelter', kind: 'covered-exterior', x0: -3.5, x1: 3.5, z0: 15.5, z1: 17.5, floorY: yEntry, h: 2.8, side: 'south', parentCellId: 'cell-c-ch1', parentFloorId: flCEntry, rule: 'topology', feature: 'source.duration', reason: `Very short duration (${round(ctx.duration, 2)} s) frames the ridge entry with a compact threshold shelter.` });
        }
        mb.addProvenance({
            id: 'prov-c-v2-register',
            rule: 'register',
            offSwitch: 'register',
            musicalFeature: 'groups[].register',
            elementIds: [elCRoofCh2],
            parameter: 'terraceDatumDropM',
            baselineValue: 0,
            computedValue: regDrop,
            delta: regDrop,
            confidence: 0.9,
            reason: `Mean pitch register (${round(ctx.meanRegister, 3)}) shifts excavated terrace floor datums by ${regDrop} m (Ch1=${yCh1} m, Ch2=${yCh2} m) while keeping form-driven topology stable.`,
        });
    }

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
        waterMode,
        waterBasinActive,
        description: 'Geological hillside excavation descending from Y=+3.60 m to 0.00 m with real 1.25 m earth overburden, continuous West 1:16 accessible ramp, alternating sheltered chambers and open transverse sky courts, and upward axial return sightline.',
    };

    return mb.finalize(ctx.analysis, recipe);
}
