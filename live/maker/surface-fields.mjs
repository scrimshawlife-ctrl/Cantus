// @ts-check
// Shared TSL nodes compile to WGSL and GLSL. Acoustic SPL ('radiance') and
// Clarity ('clarity', C80) overlays are driven by the steady-state Acoustic
// Radiance Transfer (ART) patch solver baked onto per-element uv1 charts.
import * as T from 'three';
import {
    uniform,
    vec2,
    vec3,
    float,
    uv,
    texture,
    positionView,
    positionWorld,
    materialNormal,
    faceDirection,
    cos,
    sqrt,
    atan,
    length,
    max,
    mix,
    smoothstep,
} from 'three/tsl';
import { bakeArtFieldData } from './art-solver.mjs';
import { bakeDaylightFieldData } from './daylight-audit.mjs';

function makeArtTexture(data, size) {
    const tex = new T.DataTexture(data, size, size, T.RGBAFormat);
    tex.channel = 1;
    tex.colorSpace = T.LinearSRGBColorSpace;
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearFilter;
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
}

export function createSurfaceFields() {
    const source = uniform(new T.Vector3());
    const radiance = uniform(0);
    const clarity = uniform(0);
    const relief = uniform(0);
    const daylight = uniform(0);
    const level = uniform(0);
    const phase = uniform(0);
    const order = uniform(2);

    // World-space architectural Cymatics / Chladni standing-wave uniforms
    const cymModeM = uniform(3);
    const cymModeN = uniform(2);
    const cymParity = uniform(-1);
    const cymPolarMix = uniform(0);
    const cymReliefDepth = uniform(1);
    const cymBoundsMin = uniform(new T.Vector2(-12, -12));
    const cymBoundsSize = uniform(new T.Vector2(24, 24));
    const cymActive = uniform(0);
    let cymSyncAudio = false;
    let manualCymaticModes = false;

    // ART steady-state radiance atlas on uv1: R = normalized SPL, G = normalized C80 clarity
    let artTexture = makeArtTexture(new Uint8Array([0, 128, 0, 255]), 1);
    /** @type {any} */
    const artNode = texture(artTexture, uv(1));
    /** @type {any} */
    let currentArt = null;

    // CIE Overcast Daylight Audit DF% false-color floor atlas on uv1:
    // R = perceptual log-scaled DF%, G = floor mask, B = linear DF%
    let daylightTexture = makeArtTexture(new Uint8Array([0, 0, 0, 255]), 1);
    /** @type {any} */
    const daylightNode = texture(daylightTexture, uv(1));
    /** @type {any} */
    let currentDaylight = null;

    const pulse = level.mul(0.55).add(0.45);
    const artSpl = artNode.r;
    const artClarity = artNode.g;

    const splEmission = vec3(0.04, 0.44, 0.56)
        .mix(vec3(1.55, 0.44, 0.08), artSpl)
        .mul(artSpl.sqrt().mul(0.85).add(0.15))
        .mul(pulse)
        .mul(radiance);

    const lowClarity = vec3(0.18, 0.20, 0.68).mix(vec3(0.06, 0.56, 0.52), artClarity.mul(2).clamp(0, 1));
    const clarityColor = lowClarity.mix(vec3(1.25, 0.90, 0.16), artClarity.mul(2).sub(1).clamp(0, 1));
    const clarityEmission = clarityColor.mul(pulse).mul(clarity);

    // Perceptual false-color Daylight Factor (DF%) ramp: deep blue -> teal -> emerald -> gold -> warm ivory
    const dfVal = daylightNode.r;
    const dfMask = daylightNode.g;
    const dfLow = vec3(0.08, 0.14, 0.46).mix(vec3(0.08, 0.58, 0.56), dfVal.mul(2.2).clamp(0, 1));
    const dfMid = dfLow.mix(vec3(0.95, 0.74, 0.18), dfVal.sub(0.42).mul(2.4).clamp(0, 1));
    const dfCol = dfMid.mix(vec3(1.25, 1.15, 0.88), dfVal.sub(0.78).mul(4.5).clamp(0, 1));
    const daylightEmission = dfCol.mul(dfMask).mul(daylight);

    const fieldEmission = splEmission.add(clarityEmission).add(daylightEmission);

    // World-space architectural standing-wave field (rectangular Chladni & polar
    // Bessel-like radial dome/rose mode) spanning floors, piers, walls, and vaults.
    const u01 = positionWorld.x.sub(cymBoundsMin.x).div(max(cymBoundsSize.x, float(1.0)));
    const v01 = positionWorld.z.sub(cymBoundsMin.y).div(max(cymBoundsSize.y, float(1.0)));
    const mPi = cymModeM.mul(Math.PI);
    const nPi = cymModeN.mul(Math.PI);
    const wRect = cos(mPi.mul(u01))
        .mul(cos(nPi.mul(v01)))
        .add(cymParity.mul(cos(nPi.mul(u01)).mul(cos(mPi.mul(v01)))))
        .mul(0.5);

    const uPolar = u01.mul(2.0).sub(1.0);
    const vPolar = v01.mul(2.0).sub(1.0);
    const rPolar = length(vec2(uPolar, vPolar));
    const thetaPolar = atan(vPolar, uPolar);
    const kRad = cymModeN.add(cymModeM.mul(0.5)).mul(Math.PI);
    const kr = rPolar.mul(kRad);
    const radial = cos(kr.sub(cymModeM.mul(0.7853981633974483))).div(sqrt(max(kr, float(0.35))));
    const polarEnvelope = smoothstep(float(0.95), float(1.15), rPolar).oneMinus();
    const wPolar = radial.mul(cos(cymModeM.mul(thetaPolar))).mul(polarEnvelope);

    const displacement = mix(wRect, wPolar, cymPolarMix);
    const reliefGate = max(relief, cymActive);
    const effRelief = reliefGate.mul(cymReliefDepth);
    const ridge = displacement.abs().smoothstep(0.025, 0.16).oneMinus().mul(effRelief.clamp(0, 2.5));
    const height = ridge.mul(level.mul(0.012).add(0.006))
        .add(displacement.mul(effRelief).mul(phase).mul(level).mul(0.007));
    const dx = positionView.dFdx(), dy = positionView.dFdy();
    const dhx = height.dFdx(), dhy = height.dFdy();

    return {
        bind(material, key) {
            if (['foliage', 'court_earth', 'glazing_clear', 'water_basin'].includes(key)) return;
            const stone = key.startsWith('limestone') || key === 'plain_plaster';
            material.emissiveNode = stone ? fieldEmission.add(vec3(0.72, 0.48, 0.18).mul(ridge)) : fieldEmission;
            if (stone) {
                const baseNormal = material.userData?.baseNormalNode || materialNormal;
                const r1 = dy.cross(baseNormal), r2 = baseNormal.cross(dx);
                const det = dx.dot(r1).mul(faceDirection);
                const grad = r1.mul(dhx).add(r2.mul(dhy));
                const chladniDelta = grad.mul(det.sign()).div(det.abs().max(1e-8)).mul(reliefGate.clamp(0, 1));
                material.normalNode = baseNormal.sub(chladniDelta).normalize();
            }
        },
        source(position) {
            source.value.fromArray(position ?? [0, 1.5, 0]);
        },
        setArtField(artResult, charts = [], atlasSize = 512) {
            currentArt = artResult || null;
            if (!artResult || !Array.isArray(charts) || charts.length === 0) return null;
            const baked = bakeArtFieldData(artResult, charts, atlasSize);
            const nextTex = makeArtTexture(baked.data, baked.atlasSize);
            const prevTex = artTexture;
            artTexture = nextTex;
            artNode.value = nextTex;
            if (prevTex && prevTex !== nextTex) prevTex.dispose();
            return {
                atlasSize: baked.atlasSize,
                chartCount: baked.chartCount,
                patchCount: artResult.patchCount,
                meanSplDb: artResult.meanSplDb,
                meanC80Db: artResult.meanC80Db,
                energyConserved: artResult.energyConserved,
            };
        },
        artSummary() {
            if (!currentArt) return null;
            return {
                patchCount: currentArt.patchCount,
                bounces: currentArt.bounces,
                minSplDb: currentArt.minSplDb,
                maxSplDb: currentArt.maxSplDb,
                meanSplDb: currentArt.meanSplDb,
                meanC80Db: currentArt.meanC80Db,
                energyConserved: currentArt.energyConserved,
                formFactorMaxRowSum: currentArt.formFactorMaxRowSum,
            };
        },
        setDaylightField(auditResult, charts = [], atlasSize = 256) {
            currentDaylight = auditResult || null;
            if (!auditResult || !Array.isArray(charts) || charts.length === 0) return null;
            const baked = bakeDaylightFieldData(auditResult, charts, atlasSize);
            const nextTex = makeArtTexture(baked.data, baked.atlasSize);
            const prevTex = daylightTexture;
            daylightTexture = nextTex;
            daylightNode.value = nextTex;
            if (prevTex && prevTex !== nextTex) prevTex.dispose();
            return {
                atlasSize: baked.atlasSize,
                chartCount: baked.chartCount,
                meanDfPct: auditResult.meanDfPct,
                meanLux: auditResult.meanLux,
                uniformityRatio: auditResult.uniformityRatio,
            };
        },
        daylightSummary() {
            if (!currentDaylight) return null;
            return {
                meanDfPct: currentDaylight.meanDfPct,
                minDfPct: currentDaylight.minDfPct,
                maxDfPct: currentDaylight.maxDfPct,
                meanLux: currentDaylight.meanLux,
                minLux: currentDaylight.minLux,
                maxLux: currentDaylight.maxLux,
                uniformityRatio: currentDaylight.uniformityRatio,
                roomCount: currentDaylight.rooms?.length ?? 0,
            };
        },
        overlay(mode) {
            radiance.value = Number(mode === 'radiance');
            clarity.value = Number(mode === 'clarity');
            relief.value = Number(mode === 'chladni');
            daylight.value = Number(mode === 'daylight');
        },
        /**
         * Configure the world-space Cymatics stone relief standing wave.
         * @param {Record<string, any> | null} state
         * @param {{ minX?: number, maxX?: number, minZ?: number, maxZ?: number, spanX?: number, spanZ?: number } | null} [bounds=null]
         */
        setCymaticState(state, bounds = null) {
            if (!state) {
                cymActive.value = 0;
                cymSyncAudio = false;
                manualCymaticModes = false;
                return;
            }
            const active = Boolean(state.enabled && state.reliefEnabled !== false);
            cymActive.value = active ? 1 : 0;
            if (state.geometry !== undefined) {
                cymPolarMix.value = state.geometry === 'polar' ? 1 : 0;
            }
            if (Number.isFinite(state.m)) {
                cymModeM.value = Math.max(0, Math.min(12, Math.round(state.m)));
                manualCymaticModes = true;
            }
            if (Number.isFinite(state.n)) {
                cymModeN.value = Math.max(1, Math.min(12, Math.round(state.n)));
                manualCymaticModes = true;
            }
            if (Number.isFinite(state.parity)) {
                cymParity.value = state.parity >= 0 ? 1 : -1;
            }
            if (Number.isFinite(state.reliefDepth)) {
                cymReliefDepth.value = Math.max(0, Math.min(2.5, state.reliefDepth));
            }
            if (typeof state.syncAudio === 'boolean') {
                cymSyncAudio = state.syncAudio;
            }
            if (bounds && Number.isFinite(bounds.minX) && Number.isFinite(bounds.minZ)) {
                const sizeX = Math.max(
                    1,
                    Number.isFinite(bounds.spanX)
                        ? bounds.spanX
                        : Number.isFinite(bounds.maxX)
                            ? bounds.maxX - bounds.minX
                            : 24,
                );
                const sizeZ = Math.max(
                    1,
                    Number.isFinite(bounds.spanZ)
                        ? bounds.spanZ
                        : Number.isFinite(bounds.maxZ)
                            ? bounds.maxZ - bounds.minZ
                            : 24,
                );
                cymBoundsMin.value.set(bounds.minX, bounds.minZ);
                cymBoundsSize.value.set(sizeX, sizeZ);
            }
        },
        playback(seconds, rms, hz) {
            level.value = Number.isFinite(rms) ? Math.min(1, Math.max(0, rms * 4)) : 0;
            order.value = Number.isFinite(hz) ? Math.max(1, Math.min(9, Math.round(Math.sqrt(hz > 0 ? hz / 55 : 4)))) : 2;
            phase.value = Number.isFinite(seconds) ? Math.sin((seconds % 1) * Math.PI * 4) : 0;
            const canSyncModes =
                (cymActive.value > 0 && cymSyncAudio) ||
                (cymActive.value === 0 && !manualCymaticModes && relief.value > 0);
            if (canSyncModes && Number.isFinite(hz) && hz > 0) {
                cymModeM.value = order.value;
                cymModeN.value = Math.min(12, order.value + 1);
            }
        },
        playbackLevel() {
            return level.value;
        },
        dispose() {
            artTexture?.dispose();
            daylightTexture?.dispose();
            currentArt = null;
            currentDaylight = null;
        },
    };
}
