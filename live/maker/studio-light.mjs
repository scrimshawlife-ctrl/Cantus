import {
    RenderPipeline,
    Vector3,
    UnsignedByteType,
    HalfFloatType,
    RGFormat,
} from 'three/webgpu';
import {
    pass,
    mrt,
    output,
    normalView,
    diffuseColor,
    metalness,
    roughness,
    velocity,
    vec2,
    vec4,
    float,
    int,
    uniform,
    reference,
    Fn,
    Loop,
    If,
    Break,
    dot,
    max,
    mix,
    smoothstep,
    uv,
    getViewPosition,
    getScreenPosition,
    isBackgroundDepth,
    projectionDepth,
    convertToTexture,
    renderOutput,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { encodeCanvasBlob } from './canvas-encode.mjs';

function resolveOptions(studio) {
    if (studio === true) return { studio: true, ssgi: true, godrays: false };
    if (studio && typeof studio === 'object') return studio;
    return { studio: false, ssgi: false, godrays: false };
}

function toTintVector(value, fallback = [1, 0.9, 0.72]) {
    if (value?.isVector3) return value.clone();
    if (value?.isColor) return new Vector3(value.r, value.g, value.b);
    if (Array.isArray(value) && value.length >= 3) {
        return new Vector3(
            Number.isFinite(value[0]) ? value[0] : fallback[0],
            Number.isFinite(value[1]) ? value[1] : fallback[1],
            Number.isFinite(value[2]) ? value[2] : fallback[2],
        );
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        const n = Math.floor(value);
        return new Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
    }
    return new Vector3(fallback[0], fallback[1], fallback[2]);
}

function toUnitDirection(value, fallback = [0.83, 0.53, 0.176]) {
    const v = toTintVector(value, fallback);
    if (v.lengthSq() < 1e-8) return new Vector3(fallback[0], fallback[1], fallback[2]).normalize();
    return v.normalize();
}

// Lightweight 8-step view-space depth raymarch along the view-space sun vector
// to ground fine architectural crevices (column bases, stair risers, window reveals)
// up to 0.45 m without shadow-map peter-panning.
function createContactShadowNode(depthNode, normalNode, camera, sunDirView) {
    const cameraProjectionMatrix = uniform(camera.projectionMatrix);
    const cameraProjectionMatrixInverse = uniform(camera.projectionMatrixInverse);
    const cameraNear = reference('near', 'float', camera);
    const cameraFar = reference('far', 'float', camera);

    const contactShadowFn = Fn(() => {
        const uvNode = uv();
        const centerDepth = projectionDepth(depthNode.sample(uvNode).r, cameraNear, cameraFar).toConst();
        const shadowFactor = float(1.0).toVar();

        If(isBackgroundDepth(centerDepth).not(), () => {
            const viewPos = getViewPosition(uvNode, centerDepth, cameraProjectionMatrixInverse).toConst();
            const viewNormal = normalNode.sample(uvNode).rgb.normalize().toConst();
            const nDotL = dot(viewNormal, sunDirView).toConst();

            If(nDotL.greaterThan(float(0.02)), () => {
                const viewDist = viewPos.z.negate().toConst();
                const distFade = smoothstep(float(40.0), float(22.0), viewDist).toConst();
                const rayOrigin = viewPos.add(viewNormal.mul(float(0.015))).toConst();
                const maxDist = float(0.45);
                const thickness = float(0.085);
                const jitter = float(0.5).toConst();
                const hit = float(0.0).toVar();

                Loop({ start: int(0), end: int(8), type: 'int', condition: '<' }, ({ i }) => {
                    const t = float(i).add(jitter).div(float(8.0)).toConst();
                    const stepPos = rayOrigin.add(sunDirView.mul(t.mul(maxDist))).toConst();

                    If(stepPos.z.greaterThanEqual(cameraNear.negate()), () => {
                        Break();
                    });

                    const sampleUv = getScreenPosition(stepPos, cameraProjectionMatrix).toConst();
                    const outOfBounds = sampleUv.x
                        .lessThan(0.0)
                        .or(sampleUv.x.greaterThan(1.0))
                        .or(sampleUv.y.lessThan(0.0))
                        .or(sampleUv.y.greaterThan(1.0));

                    If(outOfBounds, () => {
                        Break();
                    });

                    const sampleD = projectionDepth(depthNode.sample(sampleUv).r, cameraNear, cameraFar).toConst();

                    If(isBackgroundDepth(sampleD).not(), () => {
                        const sampleViewPos = getViewPosition(
                            sampleUv,
                            sampleD,
                            cameraProjectionMatrixInverse,
                        ).toConst();
                        // In Three.js right-handed view space (-Z forward), scene geometry is
                        // in front of the marched ray point when sampleViewPos.z > stepPos.z.
                        const deltaZ = sampleViewPos.z.sub(stepPos.z).toConst();

                        If(deltaZ.greaterThan(float(0.008)).and(deltaZ.lessThan(thickness)), () => {
                            const stepFade = float(1.0).sub(t.mul(t)).toConst();
                            hit.assign(max(hit, stepFade));
                            Break();
                        });
                    });
                });

                const sunFade = smoothstep(float(0.02), float(0.18), nDotL).toConst();
                const occlusion = hit.mul(distFade).mul(sunFade).clamp(0.0, 1.0);
                shadowFactor.assign(mix(float(1.0), float(0.52), occlusion));
            });
        });

        return shadowFactor;
    });

    return contactShadowFn();
}

// Single architectural MRT pass in scene-linear HDR (HalfFloat).
// Compact G-buffer attachments stay <= 26 bytes/sample (under WebGPU's 32-byte limit):
//   output (rgba16f, 8B) + normal (rgba16f, 8B) + diffuseColor (rgba8, 4B)
//   + optional metalrough (rg8, 2B) + optional velocity (rg16f, 4B).
// RenderPipeline applies renderer.toneMapping (e.g. AgX) and sRGB output transform ONCE at blit.
export function lightPipeline(renderer, scene, camera, studio = false) {
    const options = resolveOptions(studio);
    const isStudio = Boolean(options.studio);
    const clayMode = Boolean(options.clayMode);
    const useSSGI = Boolean(options.ssgi || isStudio);
    const hasCustomShadowNode = Boolean(options.light?.shadow?.shadowNode);
    const useGodrays = Boolean(options.godrays && options.light && !isStudio && !hasCustomShadowNode);
    const useSSR = Boolean(options.ssr !== false && !clayMode && !isStudio);
    const useBloom = Boolean(options.bloom !== false && !clayMode);
    const useContactShadows = Boolean(options.contactShadows !== false && !clayMode && !isStudio);
    const useTRAA = Boolean(options.taa === true && !options.reducedMotion && !isStudio);
    const useFXAA = Boolean(!useTRAA && options.smaa !== false && options.fxaa !== false && !isStudio);
    const causticsActive = Boolean(options.caustics && !clayMode && !isStudio);

    const pipeline = new RenderPipeline(renderer);
    // Disable MSAA on the MRT scene pass whenever TRAA, SSR, FXAA, or studio subpixel AA is active.
    const disableMsaa = useTRAA || useSSR || useFXAA || isStudio;
    const geometry = pass(scene, camera, disableMsaa ? { samples: 0 } : {});

    const mrtOutputs = {
        output,
        normal: normalView,
        diffuseColor,
    };
    if (useSSR) mrtOutputs.metalrough = vec2(metalness, roughness);
    if (useTRAA) mrtOutputs.velocity = velocity;
    geometry.setMRT(mrt(mrtOutputs));

    const beauty = geometry.getTextureNode('output');
    const depth = geometry.getTextureNode('depth');
    const normal = geometry.getTextureNode('normal');
    const diffuse = geometry.getTextureNode('diffuseColor');
    geometry.getTexture('diffuseColor').type = UnsignedByteType;

    let metalrough = null;
    if (useSSR) {
        metalrough = geometry.getTextureNode('metalrough');
        const mrTexture = geometry.getTexture('metalrough');
        mrTexture.type = UnsignedByteType;
        mrTexture.format = RGFormat;
    }

    let velocityNode = null;
    if (useTRAA) {
        velocityNode = geometry.getTextureNode('velocity');
        const velocityTexture = geometry.getTexture('velocity');
        velocityTexture.type = HalfFloatType;
        velocityTexture.format = RGFormat;
    }

    const spill = uniform(Number.isFinite(options.spill) ? options.spill : 0.42);
    const shaftTint = uniform(toTintVector(options.shaftTint));
    const causticsStrength = uniform(
        causticsActive ? (Number.isFinite(options.causticsStrength) ? options.causticsStrength : 0.24) : 0,
    );
    const causticsSunColor = uniform(toTintVector(options.causticsSunColor ?? options.shaftTint, [1, 0.9, 0.72]));
    const causticsSunDir = uniform(toUnitDirection(options.causticsSunDir));
    const sunDir = uniform(toUnitDirection(options.sunDir ?? options.causticsSunDir));
    const sunDirView = uniform(new Vector3(0, 1, 0));

    const syncSunView = (activeCamera = camera) => {
        if (!activeCamera) return;
        activeCamera.updateMatrixWorld();
        sunDirView.value.copy(sunDir.value).transformDirection(activeCamera.matrixWorldInverse);
        if (sunDirView.value.lengthSq() > 1e-8) sunDirView.value.normalize();
    };
    const updateSunDirection = (worldDir, activeCamera = camera) => {
        if (worldDir != null) {
            const unit = toUnitDirection(worldDir);
            sunDir.value.copy(unit);
            causticsSunDir.value.copy(unit);
        }
        syncSunView(activeCamera);
    };
    syncSunView(camera);

    let effect, filter, gi, giFilter, rays, ssrPass, bloomPass, taaPass, fxaaPass, bloomRtt;
    if (isStudio) {
        effect = ssgi(beauty, depth, normal, camera);
        effect.sliceCount.value = 4;
        effect.stepCount.value = 12;
        effect.giIntensity.value = 3;
        effect.radius.value = 6;
        effect.useTemporalFiltering = true;
        // Composite indirect bounce against diffuse albedo (not shaded beauty) so shadowed interiors receive true GI fill.
        const indirect = effect.getGINode().rgb.mul(diffuse.rgb);
        let studioNode = vec4(beauty.rgb.mul(effect.getAONode().r).add(indirect), 1);
        if (useBloom) {
            bloomPass = bloom(studioNode, 0.16, 0.55, 1.12);
            bloomPass.smoothWidth.value = 0.04;
            studioNode = vec4(studioNode.rgb.add(bloomPass.rgb), 1);
        }
        pipeline.outputNode = studioNode;
    } else {
        effect = ao(depth, normal, camera);
        effect.samples.value = 16;
        effect.radius.value = 1.25;
        effect.scale.value = 1.35;
        effect.useTemporalFiltering = useTRAA;
        filter = denoise(effect.getTextureNode(), depth, normal, camera);
        filter.radius.value = 4;

        let color = beauty.rgb.mul(filter.r.mul(0.7).add(0.3));

        if (useContactShadows) {
            const contactShadowFactor = createContactShadowNode(depth, normal, camera, sunDirView);
            color = color.mul(contactShadowFactor);
        }

        if (options.ssgi) {
            gi = ssgi(beauty, depth, normal, camera);
            gi.resolutionScale = options.quality === 'high' ? 0.55 : 0.4;
            gi.sliceCount.value = options.quality === 'high' ? 2 : 1;
            gi.stepCount.value = options.quality === 'high' ? 10 : 8;
            gi.giIntensity.value = 1.35;
            gi.radius.value = 4.5;
            gi.useTemporalFiltering = useTRAA;
            giFilter = denoise(gi.getGINode(), depth, normal, camera);
            giFilter.radius.value = 3;
            color = color.add(giFilter.rgb.mul(diffuse.rgb).mul(spill));
        }

        if (useSSR && metalrough) {
            const surfaceMetalness = metalrough.r;
            const surfaceRoughness = metalrough.g;
            // Smoothly fade reflections to zero on rough ashlar / plaster / gravel (roughness > 0.72)
            // while giving honed limestone, patinated bronze, glazing, and water crisp reflections.
            const roughnessMask = smoothstep(0.72, 0.22, surfaceRoughness);
            const ssrReflectivity = mix(float(0.32), float(1.0), surfaceMetalness).mul(roughnessMask);
            ssrPass = ssr(beauty, depth, normal, {
                reflectNonMetals: true,
                metalnessNode: ssrReflectivity,
                roughnessNode: surfaceRoughness,
                camera,
            });
            ssrPass.maxDistance.value = 18;
            ssrPass.thickness.value = 0.18;
            ssrPass.quality.value = options.quality === 'high' ? 0.65 : 0.45;
            ssrPass.intensity.value = 0.85;
            ssrPass.resolutionScale = options.quality === 'high' ? 0.75 : 0.55;
            // Three.js 0.187 SSRNode outputs vec4(preWeightedReflectionRGB, hitWorldDistance).
            const ssrTex = ssrPass.getTextureNode();
            const ssrHitFade = smoothstep(0.0, 0.15, ssrTex.a).mul(roughnessMask);
            color = color
                .mul(float(1.0).sub(ssrHitFade.mul(ssrReflectivity).mul(0.25)))
                .add(ssrTex.rgb.mul(roughnessMask));
        }

        if (useGodrays) {
            rays = godrays(depth, camera, options.light);
            rays.resolutionScale = 0.45;
            rays.raymarchSteps.value = options.quality === 'high' ? 48 : 32;
            rays.density.value = 0.42;
            rays.maxDensity.value = 0.28;
            // Guard against null shadow.map.depthTexture (e.g. before first shadow pass).
            const origRaysSetup = rays.setup.bind(rays);
            rays.setup = (builder) => {
                if (!options.light?.shadow?.map?.depthTexture) {
                    rays._material.fragmentNode = vec4(0, 0, 0, 1);
                    rays._material.needsUpdate = true;
                    return rays._textureNode;
                }
                return origRaysSetup(builder);
            };
            const origRaysUpdateBefore = rays.updateBefore.bind(rays);
            rays.updateBefore = (frame) => {
                if (!options.light?.shadow?.map?.depthTexture) return;
                return origRaysUpdateBefore(frame);
            };
            color = color.add(rays.rgb.mul(shaftTint).mul(0.55));
        }

        let resolved = vec4(color, 1);
        if (useTRAA && velocityNode) {
            taaPass = traa(resolved, depth, velocityNode, camera);
            resolved = taaPass;
        }

        if (useBloom) {
            let bloomSource = resolved;
            if (!useTRAA) {
                bloomRtt = convertToTexture(resolved);
                bloomSource = bloomRtt;
            }
            bloomPass = bloom(bloomSource, 0.16, 0.55, 1.12);
            bloomPass.smoothWidth.value = 0.04;
            resolved = vec4(bloomSource.rgb.add(bloomPass.rgb), 1);
        }

        if (useFXAA) {
            // FXAA expects tone-mapped sRGB input (zero data:image LUTs -> strict CSP compliant).
            pipeline.outputColorTransform = false;
            fxaaPass = fxaa(renderOutput(resolved));
            pipeline.outputNode = fxaaPass;
        } else {
            pipeline.outputNode = resolved;
        }
    }

    return {
        spill,
        shaftTint,
        causticsStrength,
        causticsSunColor,
        causticsSunDir,
        caustics: causticsActive,
        ssgi: useSSGI,
        godrays: useGodrays,
        ssr: useSSR,
        bloom: useBloom,
        taa: useTRAA,
        smaa: useFXAA,
        fxaa: useFXAA,
        contactShadows: useContactShadows,
        sunDir,
        updateSunDirection,
        render: () => {
            if (useContactShadows) syncSunView(camera);
            pipeline.render();
        },
        dispose() {
            pipeline.dispose();
            bloomPass?.dispose();
            if (bloomRtt?.isRTTNode) bloomRtt.dispose();
            if (taaPass) {
                if (taaPass.beautyNode?.isRTTNode) taaPass.beautyNode.dispose();
                taaPass.dispose();
            }
            if (fxaaPass) {
                if (fxaaPass.textureNode?.isRTTNode) fxaaPass.textureNode.dispose();
                fxaaPass.dispose();
            }
            ssrPass?.dispose();
            filter?.dispose();
            giFilter?.dispose();
            gi?.dispose();
            rays?.dispose();
            effect?.dispose();
            geometry.dispose();
        },
    };
}

export async function progressiveStill(renderer, scene, camera, valid) {
    const { width, height } = renderer.domElement;
    const buffer = document.createElement('canvas');
    buffer.width = width;
    buffer.height = height;
    const ctx = buffer.getContext('2d', { alpha: false });
    const shot = camera.clone();
    const lighting = lightPipeline(renderer, scene, shot, true);
    try {
        // A full 12-step SSGI rotation/offset cycle, with subpixel AA.
        for (let i = 0; i < 12; i++) {
            await new Promise(requestAnimationFrame);
            if (!valid()) throw Error('The view changed during Studio Still.');
            shot.setViewOffset(width, height, (i % 4 - 1.5) / 4, (Math.floor(i / 4) - 1) / 3, width, height);
            lighting.render();
            ctx.globalAlpha = 1 / (i + 1);
            ctx.drawImage(renderer.domElement, 0, 0);
        }
        return await encodeCanvasBlob(buffer);
    } finally {
        lighting.dispose();
    }
}
