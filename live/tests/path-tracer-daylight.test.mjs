import assert from 'node:assert/strict';
import test from 'node:test';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import {
    DEFAULT_SOLAR_CLOCK,
    SOLAR_CLOCK_BOUNDS,
    computeNishitaSunLight,
    computeSolarPosition,
    evaluateNishitaSky,
    formatDayOfYear,
    formatSolarHour,
} from '../maker/daylight.mjs';
import {
    DAYLIGHT_EXTERIOR_LUX,
    DAYLIGHT_GRID_SPACING_M,
    DAYLIGHT_WORKPLANE_M,
    bakeDaylightFieldData,
    computeDaylightAudit,
    summarizeDaylightAudit,
} from '../maker/daylight-audit.mjs';
import { buildModelExportPackage } from '../maker/exchange.mjs';
import {
    createExperienceState,
    handleKeyCommand,
    reduceExperienceState,
    renderStillCaptureOverlayHTML,
    renderViewLightingPanelHTML,
} from '../maker/experience.mjs';
import {
    PATH_TRACER_BOUNCES,
    PATH_TRACER_MAX_SAMPLES,
    PATH_TRACER_WORKGROUP,
    buildPathTracerWgsl,
    buildSahBvh,
    createPathTracerSession,
    intersectBruteForce,
    intersectBvh,
    validatePathTracerWgsl,
} from '../maker/path-tracer.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { createDesignRevision, migrateProject } from '../maker/schema.mjs';
import { createWorldView } from '../maker/world-view.mjs';

// Shared BWV 846 Returning Court fixture
const bwvEvents = demonstrationForces();
const bwvDuration = Math.max(...bwvEvents.map((e) => e.end));
const bwvAnalysis = analyzeEvents(bwvEvents, bwvDuration, { kind: 'BWV 846', name: 'BWV 846' });
const bwvRecipe = returningCourtExampleRecipe();
const bwvModel = generateBuildingModel(bwvAnalysis, bwvRecipe);
const bwvTess = tessellateBuildingModel(bwvModel, { quality: 'default', clayMode: false });

function createMockWebGPUDevice() {
    const buffers = [];
    let computeDispatches = 0;
    let copyCount = 0;
    let shaderCount = 0;
    let pipelineCount = 0;

    return {
        stats: {
            get buffers() { return buffers; },
            get computeDispatches() { return computeDispatches; },
            get copyCount() { return copyCount; },
            get shaderCount() { return shaderCount; },
            get pipelineCount() { return pipelineCount; },
        },
        createShaderModule({ code }) {
            shaderCount++;
            return { code };
        },
        createComputePipeline({ compute }) {
            pipelineCount++;
            return {
                compute,
                getBindGroupLayout() { return { id: 0 }; },
            };
        },
        createBuffer({ size, usage, label }) {
            const buf = {
                size,
                usage,
                label,
                destroyed: false,
                data: new ArrayBuffer(size),
                async mapAsync() {},
                getMappedRange(offset = 0, len = size) {
                    return this.data.slice(offset, offset + len);
                },
                unmap() {},
                destroy() {
                    this.destroyed = true;
                },
            };
            buffers.push(buf);
            return buf;
        },
        createBindGroup({ entries, label }) {
            return { entries, label };
        },
        createCommandEncoder() {
            return {
                beginComputePass() {
                    return {
                        setPipeline() {},
                        setBindGroup() {},
                        dispatchWorkgroups() { computeDispatches++; },
                        end() {},
                    };
                },
                copyBufferToBuffer() { copyCount++; },
                finish() { return {}; },
            };
        },
        queue: {
            writeBuffer() {},
            submit() {},
        },
    };
}

// Helper: append an axis-aligned box (12 triangles) to a triangle list
function pushBoxTris(tris, minX, minY, minZ, maxX, maxY, maxZ, materialIndex = 0) {
    const p = [
        [minX, minY, minZ], [maxX, minY, minZ], [maxX, maxY, minZ], [minX, maxY, minZ],
        [minX, minY, maxZ], [maxX, minY, maxZ], [maxX, maxY, maxZ], [minX, maxY, maxZ],
    ];
    const faces = [
        [0, 1, 2], [0, 2, 3], // -Z
        [4, 6, 5], [4, 7, 6], // +Z
        [0, 3, 7], [0, 7, 4], // -X
        [1, 5, 6], [1, 6, 2], // +X
        [0, 4, 5], [0, 5, 1], // -Y
        [3, 2, 6], [3, 6, 7], // +Y
    ];
    for (const [a, b, c] of faces) {
        tris.push({ v0: p[a], v1: p[b], v2: p[c], materialIndex });
    }
}

// ============================================================================
// 1. SAH BVH & WEBGPU COMPUTE PATH TRACER TESTS
// ============================================================================

test('path-tracer.mjs: SAH BVH exact intersection parity vs brute-force on BWV 846 geometry (0 missed hits)', () => {
    const bvh = buildSahBvh(bwvTess);
    assert.ok(bvh.triangleCount > 1000, `Expected >1000 triangles on BWV 846, got ${bvh.triangleCount}`);
    assert.ok(bvh.nodeCount > 100, `Expected hierarchical BVH nodes, got ${bvh.nodeCount}`);
    assert.ok(bvh.leafCount > 50);
    assert.ok(bvh.maxDepth >= 4 && bvh.maxDepth <= 56);
    assert.ok(bvh.buildMs < 500, `SAH BVH build should be fast, took ${bvh.buildMs.toFixed(1)} ms`);
    assert.equal(bvh.bvhBuffer.byteLength, bvh.nodeCount * 32);
    assert.equal(bvh.triBuffer.byteLength, bvh.triangleCount * 64);
    assert.ok(bvh.matBuffer.byteLength >= 32);

    // Cast 240 deterministic rays spanning interior rooms, courtyards, walls, piers, and sky
    let seed = 4219;
    const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    const [loX, loY, loZ] = bvh.bounds.low;
    const [hiX, hiY, hiZ] = bvh.bounds.high;

    let totalHits = 0;
    let totalMisses = 0;
    let missedHits = 0;

    for (let i = 0; i < 240; i++) {
        const ox = loX + (hiX - loX) * (0.1 + 0.8 * rand());
        const oy = Math.max(0.5, loY + (hiY - loY) * (0.15 + 0.7 * rand()));
        const oz = loZ + (hiZ - loZ) * (0.1 + 0.8 * rand());
        const u = rand() * 2 - 1;
        const phi = rand() * Math.PI * 2;
        const r = Math.sqrt(Math.max(0, 1 - u * u));
        const dir = [r * Math.cos(phi), u, r * Math.sin(phi)];

        const hitBvh = intersectBvh(bvh, [ox, oy, oz], dir);
        const hitBf = intersectBruteForce(bvh, [ox, oy, oz], dir);

        if (hitBf && !hitBvh) {
            missedHits++;
        }
        assert.equal(Boolean(hitBvh), Boolean(hitBf), `Ray ${i}: BVH hit parity mismatch`);
        if (hitBf && hitBvh) {
            totalHits++;
            assert.ok(
                Math.abs(hitBvh.t - hitBf.t) < 1e-4,
                `Ray ${i}: nearest-hit t mismatch BVH=${hitBvh.t} vs BF=${hitBf.t}`,
            );
        } else {
            totalMisses++;
        }
    }

    assert.equal(missedHits, 0, 'SAH BVH must have 0 missed hits against brute-force raycaster');
    assert.ok(totalHits > 100, `Expected substantial hit coverage on BWV 846, got ${totalHits}`);
    assert.ok(totalMisses > 10, `Expected sky misses too, got ${totalMisses}`);
});

test('path-tracer.mjs: WGSL shader validation, progressive ping-pong session, and clean GPU disposal', async () => {
    const wgsl = buildPathTracerWgsl();
    const check = validatePathTracerWgsl(wgsl);
    assert.equal(check.ok, true, `WGSL validation failed: ${check.errors.join('; ')}`);
    assert.equal(PATH_TRACER_MAX_SAMPLES, 128);
    assert.equal(PATH_TRACER_BOUNCES, 3);
    assert.deepEqual([...PATH_TRACER_WORKGROUP], [8, 8, 1]);

    const bvh = buildSahBvh(bwvTess);
    assert.throws(() => createPathTracerSession(null, bvh, {}), /GPUDevice/);

    const mockDevice = createMockWebGPUDevice();
    const session = createPathTracerSession(
        mockDevice,
        bvh,
        { position: [0, 1.6, 12], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], fovDeg: 58, aspect: 16 / 9 },
        { width: 64, height: 36, maxSamples: 128 },
    );

    assert.equal(session.sampleCount, 0);
    assert.equal(session.maxSamples, 128);
    assert.equal(session.done, false);
    assert.equal(mockDevice.stats.shaderCount, 1);
    assert.equal(mockDevice.stats.pipelineCount, 1);
    assert.ok(session.bufferCount >= 7, 'Expected uniforms, BVH, tris, mats, ping-pong accumA/B, output, readback buffers');

    session.step(16);
    assert.equal(session.sampleCount, 16);
    assert.equal(mockDevice.stats.computeDispatches, 16);
    assert.ok(Math.abs(session.progress - 16 / 128) < 1e-6);

    const pixels = await session.readPixels();
    assert.ok(pixels instanceof Uint8ClampedArray);
    assert.equal(pixels.length, 64 * 36 * 4);

    // Step to full 128 samples
    session.step(200);
    assert.equal(session.sampleCount, 128);
    assert.equal(session.done, true);
    assert.equal(mockDevice.stats.computeDispatches, 128);

    // Dispose frees every single GPU buffer idempotently
    session.dispose();
    assert.equal(session.disposed, true);
    assert.equal(session.disposedBufferCount, session.bufferCount);
    assert.ok(mockDevice.stats.buffers.every((b) => b.destroyed), 'Every GPU buffer must be destroyed on dispose');
    session.dispose(); // idempotent
    assert.equal(session.disposedBufferCount, session.bufferCount);

    // Verify cancel() immediately frees GPU buffers
    const mockDevice2 = createMockWebGPUDevice();
    const session2 = createPathTracerSession(
        mockDevice2,
        bvh,
        { position: [0, 1.6, 12], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1] },
        { width: 32, height: 32, maxSamples: 128 },
    );
    session2.step(4);
    session2.cancel();
    assert.equal(session2.cancelled, true);
    assert.equal(session2.disposed, true);
    assert.ok(mockDevice2.stats.buffers.every((b) => b.destroyed), 'cancel() must destroy every GPU buffer');
});

// ============================================================================
// 2. NOAA / SPENCER SOLAR CLOCK & PHYSICAL NISHITA SKY TESTS
// ============================================================================

test('daylight.mjs: NOAA/Spencer Solar Clock ephemeris verifies equinox sunrise/sunset and solstice altitude bounds', () => {
    // Vernal equinox (Day 80 ~ Mar 21) at 45°N
    const eqNoon = computeSolarPosition(45, 80, 12);
    assert.ok(Math.abs(eqNoon.sunriseHour - 6.0) < 0.15, `Equinox sunrise expected ~06:00, got ${eqNoon.sunriseHour}`);
    assert.ok(Math.abs(eqNoon.sunsetHour - 18.0) < 0.15, `Equinox sunset expected ~18:00, got ${eqNoon.sunsetHour}`);
    assert.ok(Math.abs(eqNoon.altitudeDeg - 45.0) < 1.0, `Equinox noon altitude at 45°N expected ~45°, got ${eqNoon.altitudeDeg}`);
    assert.ok(Math.abs(eqNoon.azimuthDeg - 180.0) < 1.0, `Northern noon azimuth expected ~180° (South), got ${eqNoon.azimuthDeg}`);

    const eqSunrise = computeSolarPosition(45, 80, 6);
    assert.ok(Math.abs(eqSunrise.altitudeDeg) < 1.5, `Equinox 06:00 altitude expected ~0°, got ${eqSunrise.altitudeDeg}`);
    assert.ok(Math.abs(eqSunrise.azimuthDeg - 90.0) < 2.0, `Equinox 06:00 azimuth expected ~90° (East), got ${eqSunrise.azimuthDeg}`);

    const eqSunset = computeSolarPosition(45, 80, 18);
    assert.ok(Math.abs(eqSunset.altitudeDeg) < 1.5, `Equinox 18:00 altitude expected ~0°, got ${eqSunset.altitudeDeg}`);
    assert.ok(Math.abs(eqSunset.azimuthDeg - 270.0) < 2.0, `Equinox 18:00 azimuth expected ~270° (West), got ${eqSunset.azimuthDeg}`);

    // Summer solstice (Day 172 ~ Jun 21) vs Winter solstice (Day 355 ~ Dec 21) at 45°N
    const summer = computeSolarPosition(45, 172, 12);
    const winter = computeSolarPosition(45, 355, 12);
    assert.ok(summer.altitudeDeg > 67 && summer.altitudeDeg < 70, `Summer solstice noon at 45°N expected ~68.4°, got ${summer.altitudeDeg}`);
    assert.ok(winter.altitudeDeg > 20 && winter.altitudeDeg < 23, `Winter solstice noon at 45°N expected ~21.6°, got ${winter.altitudeDeg}`);
    assert.ok(summer.declinationDeg > 22.5 && summer.declinationDeg <= 23.6);
    assert.ok(winter.declinationDeg < -22.5 && winter.declinationDeg >= -23.6);
    assert.ok(summer.sunsetHour - summer.sunriseHour > winter.sunsetHour - winter.sunriseHour + 6);

    // Southern hemisphere (-35°): noon sun sits in the North (~0° / 360°)
    const southNoon = computeSolarPosition(-35, 80, 12);
    const northDist = Math.min(southNoon.azimuthDeg, 360 - southNoon.azimuthDeg);
    assert.ok(northDist < 2.0, `Southern hemisphere noon azimuth should face North (~0°), got ${southNoon.azimuthDeg}`);

    // Formatting helpers
    assert.equal(formatSolarHour(9.5), '09:30');
    assert.equal(formatDayOfYear(172), 'Jun 21');
    assert.equal(DEFAULT_SOLAR_CLOCK.enabled, false);
    assert.equal(SOLAR_CLOCK_BOUNDS.latitudeMin, -60);
    assert.equal(SOLAR_CLOCK_BOUNDS.latitudeMax, 60);
});

test('daylight.mjs: Nishita atmospheric sky luminance and sun color temperature monotonicity', () => {
    const altitudes = [4, 12, 25, 45, 70];
    const kelvins = [];
    const rbRatios = [];

    for (const altDeg of altitudes) {
        const rad = (altDeg * Math.PI) / 180;
        const sunDir = [Math.cos(rad), Math.sin(rad), 0];
        const zenith = evaluateNishitaSky([0, 1, 0], sunDir, { includeSunDisc: false });
        const horizon = evaluateNishitaSky([Math.cos(0.08), Math.sin(0.08), 0], sunDir, { includeSunDisc: false });

        assert.ok(Number.isFinite(zenith.luminance) && zenith.luminance > 0);
        assert.ok(Number.isFinite(horizon.luminance) && horizon.luminance > 0);
        assert.ok(zenith.b > zenith.r, `Clear sky zenith at alt=${altDeg}° should be Rayleigh blue (b=${zenith.b} > r=${zenith.r})`);
        kelvins.push(zenith.sunKelvin);
        rbRatios.push(zenith.sunRgb[0] / Math.max(1e-4, zenith.sunRgb[2]));
    }

    // Higher sun altitude => strictly cooler (higher Kelvin) & less red-shifted sun
    for (let i = 1; i < kelvins.length; i++) {
        assert.ok(
            kelvins[i] > kelvins[i - 1],
            `Sun CCT must increase monotonically with altitude: alt=${altitudes[i - 1]}° (${kelvins[i - 1].toFixed(0)}K) -> alt=${altitudes[i]}° (${kelvins[i].toFixed(0)}K)`,
        );
        assert.ok(
            rbRatios[i] < rbRatios[i - 1],
            `Sun R/B ratio must decrease monotonically with altitude: ${rbRatios[i - 1].toFixed(3)} -> ${rbRatios[i].toFixed(3)}`,
        );
    }

    // Overcast CIE sky: zenith brighter than horizon (3:1 luminance ratio)
    const ovZenith = evaluateNishitaSky([0, 1, 0], [0, 0.7, 0.7], { overcast: true });
    const ovHorizon = evaluateNishitaSky([1, 0.02, 0], [0, 0.7, 0.7], { overcast: true });
    assert.ok(
        ovZenith.luminance > ovHorizon.luminance * 2.0,
        `CIE Overcast zenith (${ovZenith.luminance.toFixed(3)}) must be markedly brighter than horizon (${ovHorizon.luminance.toFixed(3)})`,
    );

    // computeNishitaSunLight produces valid WorldView lighting rig parameters
    const rig = computeNishitaSunLight([0.83, 0.53, 0.176]);
    assert.equal(rig.nishita, true);
    assert.ok(rig.sunIntensity > 1.0 && rig.sunKelvin > 3500);
});

// ============================================================================
// 3. DAYLIGHT AUDIT (DF% / LUX) TESTS
// ============================================================================

test('daylight-audit.mjs: open courtyard > 60%, covered colonnade 5%-25%, enclosed oculus chamber 1%-5%', () => {
    // (A) Open courtyard: 14m x 14m floor surrounded by 4.5m walls, completely open to sky
    const courtTris = [];
    pushBoxTris(courtTris, -7, -0.3, -7, 7, 0, 7); // floor
    pushBoxTris(courtTris, -7.5, 0, -7.5, -7, 4.5, 7.5); // W wall
    pushBoxTris(courtTris, 7, 0, -7.5, 7.5, 4.5, 7.5); // E wall
    pushBoxTris(courtTris, -7, 0, -7.5, 7, 4.5, -7); // N wall
    pushBoxTris(courtTris, -7, 0, 7, 7, 4.5, 7.5); // S wall
    const courtBvh = buildSahBvh(courtTris);
    const courtAudit = computeDaylightAudit(
        { rooms: [{ id: 'open-court', name: 'Open Courtyard', kind: 'exterior', floorY: 0, polygonXZ: [[-6.5, -6.5], [6.5, -6.5], [6.5, 6.5], [-6.5, 6.5]] }] },
        courtBvh,
    );
    assert.ok(
        courtAudit.meanDfPct > 60,
        `Open courtyard must yield DF% > 60%, got ${courtAudit.meanDfPct}%`,
    );
    assert.ok(courtAudit.meanLux > 6000 && Number.isFinite(courtAudit.meanLux));
    assert.ok(courtAudit.uniformityRatio > 0.5 && courtAudit.uniformityRatio <= 1);

    // (B) Covered colonnade: 12m x 4m, solid roof at 3.8m, solid back/end walls, open front side
    const colTris = [];
    pushBoxTris(colTris, -6, -0.3, -2, 6, 0, 2); // floor
    pushBoxTris(colTris, -6.5, 3.8, -2.5, 6.5, 4.3, 2.5); // solid roof
    pushBoxTris(colTris, -6.5, 0, -2.5, 6.5, 3.8, -2); // solid back wall (-Z)
    pushBoxTris(colTris, -6.5, 0, -2, -6, 3.8, 2); // W end wall
    pushBoxTris(colTris, 6, 0, -2, 6.5, 3.8, 2); // E end wall
    // Front (+Z) is an open colonnade with 3 slender stone piers
    pushBoxTris(colTris, -3.2, 0, 1.6, -2.8, 3.8, 2.0);
    pushBoxTris(colTris, -0.2, 0, 1.6, 0.2, 3.8, 2.0);
    pushBoxTris(colTris, 2.8, 0, 1.6, 3.2, 3.8, 2.0);
    const colBvh = buildSahBvh(colTris);
    const colAudit = computeDaylightAudit(
        { rooms: [{ id: 'colonnade', name: 'Covered Colonnade', kind: 'covered-exterior', floorY: 0, polygonXZ: [[-5.5, -1.8], [5.5, -1.8], [5.5, 1.5], [-5.5, 1.5]] }] },
        colBvh,
    );
    assert.ok(
        colAudit.meanDfPct >= 5 && colAudit.meanDfPct <= 25,
        `Covered colonnade must yield DF% in 5%-25%, got ${colAudit.meanDfPct}%`,
    );
    assert.ok(colAudit.meanLux >= 500 && colAudit.meanLux <= 2500);

    // (C) Enclosed chamber with small 2.0m x 2.0m roof oculus (10m x 10m x 6m)
    const oculusTris = [];
    pushBoxTris(oculusTris, -5, -0.3, -5, 5, 0, 5); // floor
    pushBoxTris(oculusTris, -5.5, 0, -5.5, -5, 6.0, 5.5); // W wall
    pushBoxTris(oculusTris, 5, 0, -5.5, 5.5, 6.0, 5.5); // E wall
    pushBoxTris(oculusTris, -5, 0, -5.5, 5, 6.0, -5); // N wall
    pushBoxTris(oculusTris, -5, 0, 5, 5, 6.0, 5.5); // S wall
    // Roof slabs surrounding central 2.0m x 2.0m oculus (x in [-1, 1], z in [-1, 1])
    pushBoxTris(oculusTris, -5.5, 6.0, -5.5, 5.5, 6.4, -1.0); // N roof slab
    pushBoxTris(oculusTris, -5.5, 6.0, 1.0, 5.5, 6.4, 5.5); // S roof slab
    pushBoxTris(oculusTris, -5.5, 6.0, -1.0, -1.0, 6.4, 1.0); // W roof slab
    pushBoxTris(oculusTris, 1.0, 6.0, -1.0, 5.5, 6.4, 1.0); // E roof slab
    const oculusBvh = buildSahBvh(oculusTris);
    const oculusAudit = computeDaylightAudit(
        { rooms: [{ id: 'oculus-chamber', name: 'Oculus Chamber', kind: 'interior', floorY: 0, polygonXZ: [[-4.5, -4.5], [4.5, -4.5], [4.5, 4.5], [-4.5, 4.5]] }] },
        oculusBvh,
        { rayCount: 96 },
    );
    assert.ok(
        oculusAudit.meanDfPct >= 1 && oculusAudit.meanDfPct <= 5,
        `Enclosed chamber with small oculus must yield DF% in 1%-5%, got ${oculusAudit.meanDfPct}%`,
    );
    assert.ok(oculusAudit.meanLux >= 100 && oculusAudit.meanLux <= 500);
    assert.ok(oculusAudit.uniformityRatio >= 0 && oculusAudit.uniformityRatio <= 1);
});

test('daylight-audit.mjs & zip.mjs: BWV 846 per-room DF%, floor atlas bake, and ZIP report export preserve revisionId', () => {
    const audit = computeDaylightAudit(bwvModel, bwvTess);
    assert.equal(audit.workplaneHeightM, DAYLIGHT_WORKPLANE_M);
    assert.equal(audit.gridSpacingM, DAYLIGHT_GRID_SPACING_M);
    assert.equal(audit.exteriorLux, DAYLIGHT_EXTERIOR_LUX);
    assert.ok(audit.sampleCount > 50);
    assert.ok(audit.rooms.length >= 3);
    assert.ok(Number.isFinite(audit.meanDfPct) && audit.meanDfPct > 0);
    assert.ok(Number.isFinite(audit.uniformityRatio) && audit.uniformityRatio >= 0 && audit.uniformityRatio <= 1);

    for (const r of audit.rooms) {
        assert.ok(Number.isFinite(r.meanDfPct) && r.meanDfPct >= 0 && r.meanDfPct <= 100);
        assert.ok(Number.isFinite(r.minLux) && Number.isFinite(r.maxLux) && r.maxLux >= r.minLux);
        assert.ok(Number.isFinite(r.uniformityRatio) && r.uniformityRatio >= 0 && r.uniformityRatio <= 1);
    }

    // False-color floor overlay baking
    const fakeCharts = [
        { elementId: 'floor-1', roomId: audit.rooms[0].roomId, normal: [0, 1, 0], px: 2, py: 2, pw: 10, ph: 10 },
        { elementId: 'wall-1', roomId: audit.rooms[0].roomId, normal: [1, 0, 0], px: 16, py: 2, pw: 10, ph: 10 },
    ];
    const baked = bakeDaylightFieldData(audit, fakeCharts, 64);
    assert.equal(baked.data.length, 64 * 64 * 4);
    assert.equal(baked.data[(4 * 64 + 4) * 4 + 1], 255, 'Upward floor chart should carry full floor mask (255)');
    assert.equal(baked.data[(4 * 64 + 18) * 4 + 1], 42, 'Wall chart should carry subdued context mask (42)');

    // ZIP export includes daylightAudit in Design.json WITHOUT altering legacy revisionId!
    const pkgWithoutAudit = buildModelExportPackage({ model: bwvModel, analysis: bwvAnalysis, recipe: bwvRecipe }, bwvTess, {
        includeDaylightAudit: false,
    });
    const pkg = buildModelExportPackage({ model: bwvModel, analysis: bwvAnalysis, recipe: bwvRecipe }, bwvTess, {
        daylightAudit: audit,
    });
    assert.equal(pkg.revision.revisionId, pkgWithoutAudit.revision.revisionId, 'Daylight audit must NOT alter canonical revisionId');

    const designJson = JSON.parse(new TextDecoder().decode(pkg.files['Design.json']));
    assert.equal(designJson.revisionId, pkgWithoutAudit.revision.revisionId);
    assert.ok(designJson.daylightAudit, 'Design.json must contain daylightAudit summary metrics');
    assert.equal(designJson.daylightAudit.meanDfPct, summarizeDaylightAudit(audit).meanDfPct);
    assert.ok(Array.isArray(designJson.daylightAudit.rooms) && designJson.daylightAudit.rooms.length === audit.rooms.length);

    // Round-trip through migrateProject keeps exact revisionId with zero revisionId mismatch warnings
    const migrated = migrateProject(pkg.zipBytes, 'ReturningCourt.zip');
    assert.equal(migrated.ok, true);
    assert.equal(migrated.project.revisionId, pkgWithoutAudit.revision.revisionId);
    assert.equal(
        migrated.warnings.filter((w) => w.code === 'REVISION_ID_RECOMPUTED').length,
        0,
        'Design.json with daylightAudit must round-trip without REVISION_ID_RECOMPUTED warning',
    );
});

// ============================================================================
// 4. LIGHT DRAWER UI, STILL HUD OVERLAY & STRICT WEBGPU GATING TESTS
// ============================================================================

test('Light drawer preserves Morning & Overcast at top, collapses Solar Clock & Daylight Audit by default, and renders Still HUD', () => {
    let state = createExperienceState({ model: bwvModel, analysis: bwvAnalysis, entryVisible: false });
    const html = renderViewLightingPanelHTML(state);

    // Morning Sun & Overcast Sky preserved at top of Light drawer
    const idxMorning = html.indexOf('Morning Sun');
    const idxOvercast = html.indexOf('Overcast Sky');
    const idxSolar = html.indexOf('Solar Clock (Nishita Sky)');
    const idxAudit = html.indexOf('Daylight Audit (DF% / lux)');
    assert.ok(idxMorning > 0 && idxOvercast > idxMorning, 'Morning Sun and Overcast Sky presets must remain at top');
    assert.ok(idxSolar > idxOvercast, 'Solar Clock must appear below canonical presets');
    assert.ok(idxAudit > idxSolar, 'Daylight Audit must appear in Light drawer');

    // Both disclosures collapsed by default (no `open` attribute)
    assert.doesNotMatch(html, /<details class="cx-disclosure cx-solar-clock"[^>]*\bopen\b/);
    assert.doesNotMatch(html, /<details class="cx-disclosure cx-daylight-audit"[^>]*\bopen\b/);

    // Latitude (-60..60), Day (1..365), Solar Hour (5..20) controls present
    assert.match(html, /data-cx-solar="latitudeDeg"/);
    assert.match(html, /data-cx-solar="dayOfYear"/);
    assert.match(html, /data-cx-solar="solarHour"/);

    // Populating daylight audit renders per-room summary
    const audit = computeDaylightAudit(bwvModel, bwvTess);
    state = reduceExperienceState(state, { type: 'SET_DAYLIGHT_AUDIT', audit, expanded: true }, { model: bwvModel });
    const auditHtml = renderViewLightingPanelHTML(state);
    assert.match(auditHtml, /<details class="cx-disclosure cx-daylight-audit" open>/);
    assert.ok(auditHtml.includes('Mean DF'));
    assert.ok(auditHtml.includes('Uniformity'));
    assert.ok(auditHtml.includes('Floor DF% Overlay'));

    // Minimal HUD overlay during path-traced Studio Still capture + Esc cancel
    assert.equal(renderStillCaptureOverlayHTML(state.stillCapture), '');
    state = reduceExperienceState(state, {
        type: 'SET_STILL_CAPTURE',
        patch: { active: true, mode: 'path-tracer', sample: 42, maxSamples: 128, canSaveNow: true },
    });
    const stillHtml = renderStillCaptureOverlayHTML(state.stillCapture);
    assert.ok(stillHtml.includes('Sample 42 / 128'));
    assert.ok(stillHtml.includes('Save Now'));
    assert.ok(stillHtml.includes('Cancel (Esc)'));

    const escRes = handleKeyCommand(state, 'Escape');
    assert.equal(escRes.handled, true);
    assert.equal(escRes.command?.type, 'cancel-still');
    assert.equal(escRes.state.stillCapture.active, false);
});

test('world-view.mjs: Path Tracer is strictly gated off on WebGL2 & constrained WebGPU, active on native WebGPU, and preserves invariants', async () => {
    const view = createWorldView(null, { quality: 'default', lightingMode: 'morning', useTextures: false });
    try {
        view.setModel(bwvModel, { tess: bwvTess });
        assert.equal(view.getMetrics().triangles, bwvTess.stats.totalTriangles);

        // 1. Headless: path tracer gated off
        assert.equal(view.supportsPathTracedStill(), false);

        // 2. WebGL2: path tracer strictly gated off (zero WebGPU compute calls)
        const webglMockDevice = createMockWebGPUDevice();
        view.rendererKind = 'webgl2';
        view.renderer = {
            isWebGPURenderer: false,
            backend: { isWebGPUBackend: false, device: webglMockDevice },
            domElement: { width: 64, height: 36 },
            dispose() {},
        };
        view._constrainedWebGPU = false;
        assert.equal(view.supportsPathTracedStill(), false);
        assert.equal(webglMockDevice.stats.computeDispatches, 0);

        // 3. Constrained / paravirtual WebGPU (macos-15): strictly gated off
        const constrainedDevice = createMockWebGPUDevice();
        view.rendererKind = 'webgpu';
        view.renderer = {
            isWebGPURenderer: true,
            backend: { isWebGPUBackend: true, device: constrainedDevice },
            domElement: { width: 64, height: 36 },
            dispose() {},
        };
        view._constrainedWebGPU = true;
        assert.equal(view.supportsPathTracedStill(), false);
        assert.equal(constrainedDevice.stats.computeDispatches, 0);

        // 4. Native non-constrained WebGPU: path tracer enabled, progressive + Save Now + Cancel + GPU cleanup
        const nativeDevice = createMockWebGPUDevice();
        view.rendererKind = 'webgpu';
        view.quality = 'low';
        view._daylight = { sky: null, environment: null, dispose() {} };
        view.renderer = {
            isWebGPURenderer: true,
            backend: { isWebGPUBackend: true, device: nativeDevice },
            domElement: { width: 32, height: 24 },
            info: { reset() {}, render: { drawCalls: 4, triangles: bwvTess.stats.totalTriangles } },
            render() {},
            dispose() {},
        };
        view._constrainedWebGPU = false;
        assert.equal(view.supportsPathTracedStill(), true);

        const progressEvents = [];
        const pixels = await view.studioStill({
            maxSamples: 8,
            samplesPerStep: 2,
            onProgress: (p) => {
                progressEvents.push(p);
                if (p.sample >= 4) view.saveNowStudioStill();
            },
        });
        assert.ok(pixels instanceof Uint8ClampedArray && pixels.length === 32 * 24 * 4);
        assert.ok(progressEvents.some((p) => p.sample >= 4 && p.mode === 'path-tracer'));
        assert.ok(nativeDevice.stats.computeDispatches >= 4 && nativeDevice.stats.computeDispatches < 8, 'Save Now should stop early');
        assert.ok(nativeDevice.stats.buffers.every((b) => b.destroyed), 'All GPU buffers must be freed after Save Now');

        // Cancel returns null and frees every GPU buffer
        const cancelDevice = createMockWebGPUDevice();
        view.renderer.backend.device = cancelDevice;
        const cancelledRes = await view.studioStill({
            maxSamples: 16,
            samplesPerStep: 2,
            onProgress: (p) => {
                if (p.sample >= 2) view.cancelStudioStill();
            },
        });
        assert.equal(cancelledRes, null);
        assert.ok(cancelDevice.stats.buffers.every((b) => b.destroyed), 'All GPU buffers must be freed on Cancel');

        // Solar Clock + Daylight Audit + clayMode + triangle count invariants stay intact
        const sc = view.setSolarClock({ enabled: true, latitudeDeg: 35, dayOfYear: 172, solarHour: 15.0 });
        assert.equal(sc.enabled, true);
        assert.ok(sc.sunKelvin > 3500);
        const audit = view.computeDaylightAudit();
        assert.ok(audit && audit.meanDfPct > 0);
        view.setOverlay('daylight');
        assert.equal(view.overlay, 'daylight');
        view.setClayMode(true);
        assert.equal(view.getClayMode(), true);
        assert.equal(view.getMetrics().triangles, bwvTess.stats.totalTriangles);
    } finally {
        view.renderer = null; // detach mock before dispose
        view.dispose();
    }
});
