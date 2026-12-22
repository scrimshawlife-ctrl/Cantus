// WebGPU / WebGL 2 architectural view. Picking and export share canonical geometry.
import { WebGPURenderer } from 'three/webgpu';
import { createSurfaceFields } from './surface-fields.mjs';
import { solveAcousticRadiance } from './art-solver.mjs';
import {
    daylight,
    clerestoryVolume,
    DEFAULT_SOLAR_CLOCK,
    ARCHITECTURAL_LIGHTING_PRESETS,
    computeSolarPosition,
    computeNishitaSunLight,
} from './daylight.mjs';
import { createCascadedShadowRig, buildArchitecturalWashLights } from './csm-shadows.mjs';
import { lightPipeline, progressiveStill } from './studio-light.mjs';
import { buildSahBvh, createPathTracerSession, PATH_TRACER_MAX_SAMPLES } from './path-tracer.mjs';
import { computeDaylightAudit } from './daylight-audit.mjs';
import { encodeCanvasBlob } from './canvas-encode.mjs';
import * as T from 'three';
import { graphicsContext, usableContext } from '../webgl.mjs';
import { tessellateBuildingModel, resolveMaterialKey } from './craft.mjs';
import { createMaterialLibrary } from './materials.mjs';
import { createWalker, wrapAngle, clamp } from './walker.mjs';
import {
    inventoryBuild,
    harmonicPalette,
    resolveReflectingBasins,
    packLightmapUVs,
    bakeCpuIrradiance,
    bakeCacheKey,
    readBakeCache,
    storeBake,
    applyBakedLightmaps,
    tintGlazing,
    sunShadowProfile,
    estimateShadowSlope,
    fillScaleWhenBaked,
    createGpuBakeSession,
} from './hybrid-light.mjs';
import { createWaterSurface, buildShorelineCausticsNode } from './water-surface.mjs';
import { createInstancedFoliage } from './foliage-instanced.mjs';
import {
    DEFAULT_CYMATIC_STATE,
    computeBuildingCymaticBounds,
    resolveCymaticModeFromHz,
} from './cymatics-engine.mjs';
import { createCymaticSandSystem } from './cymatic-sand.mjs';
import {
    DEFAULT_ENVIRONMENT_ID,
    resolveEnvironmentId,
    createEnvironmentSystem,
} from './environments.mjs';
import {
    DEFAULT_REPRESENTATION_ID,
    getRepresentationPalette,
} from './material-palettes.mjs';

export const QUALITY_PRESETS = Object.freeze({
    low: Object.freeze({
        id: 'low',
        shadowMapSize: 1024,
        maxPixelRatio: 1.0,
        anisotropy: 1,
        maxBounceLights: 0,
        lightmapSize: 256,
        ssgi: false,
        godrays: false,
    }),
    default: Object.freeze({
        id: 'default',
        shadowMapSize: 2048,
        maxPixelRatio: 1.5,
        anisotropy: 4,
        maxBounceLights: 0,
        lightmapSize: 512,
        ssgi: true,
        godrays: true,
    }),
    high: Object.freeze({
        id: 'high',
        shadowMapSize: 4096,
        maxPixelRatio: 2.0,
        anisotropy: 8,
        maxBounceLights: 0,
        lightmapSize: 1024,
        ssgi: true,
        godrays: true,
    }),
});

export const LIGHTING_PRESETS = ARCHITECTURAL_LIGHTING_PRESETS;

// --- Pure Sun Vector & Camera Math ---

/**
 * Compute unit vector pointing TOWARD the sun in Cantus world space:
 *   +X = East, +Y = Up, -Z = North.
 *   azimuthDeg clockwise from North (-Z): 0° = N, 90° = E, 102° = ESE.
 *   altitudeDeg above horizon: 32° default.
 * For (102°, 32°): [+0.830, +0.530, +0.176].
 */
export function computeSunVector(azimuthDeg = 102, altitudeDeg = 32) {
    const azDeg = Number.isFinite(azimuthDeg) ? azimuthDeg : 102;
    const altDeg = Number.isFinite(altitudeDeg) ? clamp(altitudeDeg, 1, 89) : 32;
    const az = (azDeg * Math.PI) / 180;
    const alt = (altDeg * Math.PI) / 180;
    const cosAlt = Math.cos(alt);
    const x = Math.sin(az) * cosAlt;
    const y = Math.sin(alt);
    const z = -Math.cos(az) * cosAlt;
    const len = Math.hypot(x, y, z) || 1;
    return [x / len, y / len, z / len];
}

export function resolveModelSun(model) {
    const sun = model?.site?.sun;
    const azimuthDeg = Number.isFinite(sun?.azimuthDeg) ? sun.azimuthDeg : 102;
    const altitudeDeg = Number.isFinite(sun?.altitudeDeg) ? sun.altitudeDeg : 32;
    const direction = computeSunVector(azimuthDeg, altitudeDeg);
    return { azimuthDeg, altitudeDeg, direction };
}

// --- Bounds & Indirect Bounce Probe Helpers ---

function normalizeBounds(model, tess) {
    const b = tess?.bounds || model?.bounds;
    const low = b?.low || b?.min || [-20, -1, -20];
    const high = b?.high || b?.max || [20, 12, 20];
    const size = [
        Math.max(1, high[0] - low[0]),
        Math.max(1, high[1] - low[1]),
        Math.max(1, high[2] - low[2]),
    ];
    const center = [
        (low[0] + high[0]) * 0.5,
        (low[1] + high[1]) * 0.5,
        (low[2] + high[2]) * 0.5,
    ];
    const radius = Math.hypot(size[0], size[1], size[2]) * 0.5;
    return { low, high, size, center, radius };
}

// Tightly bound the directional shadow frustum to the architectural building envelope
// (excluding distant site horizon berms) so 2048px shadow maps achieve crisp texel density.
function computeBuildingShadowBounds(model, fallbackBounds) {
    const elements = Array.isArray(model?.elements) ? model.elements : [];
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    let count = 0;
    for (const el of elements) {
        if (!el || el.structuralRole === 'site' || el.roomId === 'site') continue;
        const lo = el.bounds?.low;
        const hi = el.bounds?.high;
        if (!Array.isArray(lo) || !Array.isArray(hi)) continue;
        for (let i = 0; i < 3; i++) {
            if (lo[i] < low[i]) low[i] = lo[i];
            if (hi[i] > high[i]) high[i] = hi[i];
        }
        count++;
    }
    if (count === 0 || !Number.isFinite(low[0])) return fallbackBounds;
    const size = [
        Math.max(4, high[0] - low[0]),
        Math.max(4, high[1] - low[1]),
        Math.max(4, high[2] - low[2]),
    ];
    const center = [
        (low[0] + high[0]) * 0.5,
        (low[1] + high[1]) * 0.5,
        (low[2] + high[2]) * 0.5,
    ];
    const radius = Math.hypot(size[0], size[1], size[2]) * 0.5;
    return { low, high, size, center, radius };
}

// --- Architectural World Renderer ---

export class WorldView {
    constructor(canvas = null, options = {}) {
        this.canvas = canvas || null;
        this._disposed = false;
        this._rafId = null;
        this._lastTickMs = 0;

        this.quality = QUALITY_PRESETS[options.quality] ? options.quality : 'default';
        this.lightingMode = LIGHTING_PRESETS[options.lightingMode] ? options.lightingMode : 'morning';
        const initialPalette = getRepresentationPalette(
            options.clayMode ? 'plaster-clay' : (options.representation || DEFAULT_REPRESENTATION_ID),
        );
        this.representation = initialPalette.id;
        this.clayMode = Boolean(options.clayMode || initialPalette.clayMode);
        this.environmentId = options.environment || DEFAULT_ENVIRONMENT_ID;
        this.architecturalStillMode = Boolean(options.architecturalStillMode);
        this.reducedMotion = Boolean(options.reducedMotion);
        this.refineOnIdle = Boolean(options.refineOnIdle);
        this._csmRig = null;
        this._washLights = null;

        this.renderer = null;
        this.rendererKind = 'headless';
        this._fields = createSurfaceFields();
        this.overlay = 'none';
        this.materials = createMaterialLibrary({
            quality: this.quality,
            maxAnisotropy: 8,
            fields: this.canvas ? this._fields : null,
            useTextures: options.useTextures !== false,
        });
        if (this.representation !== DEFAULT_REPRESENTATION_ID) {
            this.materials.setRepresentation(this.representation);
        }

        this.scene = new T.Scene();
        this.camera = new T.PerspectiveCamera(
            Number.isFinite(options.fov) ? options.fov : 58,
            16 / 9,
            0.08,
            420,
        );
        this.camera.rotation.order = 'YXZ';

        // Scene hierarchy
        this.buildingGroup = new T.Group();
        this.buildingGroup.name = 'cantus-building';
        this.ghostGroup = new T.Group();
        this.ghostGroup.name = 'cantus-ghost-trace';
        this.highlightGroup = new T.Group();
        this.highlightGroup.name = 'cantus-highlight';
        this.rippleGroup = new T.Group();
        this.rippleGroup.name = 'cantus-clap-ripples';
        this.bounceGroup = new T.Group();
        this.bounceGroup.name = 'cantus-bounce-probes';
        this.waterGroup = new T.Group();
        this.waterGroup.name = 'cantus-water';
        this.foliageGroup = new T.Group();
        this.foliageGroup.name = 'cantus-foliage';
        this._cymaticState = { ...DEFAULT_CYMATIC_STATE };
        this._cymaticSand = createCymaticSandSystem({
            quality: this.quality,
            reducedMotion: this.reducedMotion,
        });
        this.cymaticsGroup = this._cymaticSand.group;
        this._environment = createEnvironmentSystem({
            reducedMotion: this.reducedMotion,
        });
        this.environmentGroup = this._environment.group;
        this.scene.add(
            this.buildingGroup,
            this.ghostGroup,
            this.highlightGroup,
            this.rippleGroup,
            this.bounceGroup,
            this.waterGroup,
            this.foliageGroup,
            this.cymaticsGroup,
            this.environmentGroup,
        );
        this._instancedFoliage = null;
        this._idleRefine = {
            session: null,
            poseKey: '',
            stillSinceMs: 0,
            reading: false,
            readyPixels: null,
            buffer: null,
            ctx: null,
            width: 0,
            height: 0,
            sampleCount: 0,
            maxSamples: 48,
        };
        this._hybrid = {
            baked: false,
            inventory: null,
            palette: null,
            basins: [],
            charts: [],
            lightmap: null,
            gpu: null,
            water: null,
            caustics: null,
            causticsLoading: false,
            causticsBoundMaterials: [],
            slope: 0.45,
        };

        // Sky dome (sun vector synced strictly with directional light)
        this._solarClock = { ...DEFAULT_SOLAR_CLOCK };
        this._nishitaPreset = null;
        this._bvh = null;
        this._bvhClayMode = null;
        this._daylightAudit = null;
        this._stillControl = null;
        this._sunInfo = { azimuthDeg: 102, altitudeDeg: 32, direction: computeSunVector(102, 32) };
        this._skyUniforms = {
            uSunDir: { value: new T.Vector3(...this._sunInfo.direction) },
        };
        this.scene.environmentIntensity = 0.42;
        this.sunVolume = new T.Group();
        this.scene.add(this.sunVolume);

        // Horizon ground plane
        this.horizonGround = new T.Mesh(
            new T.PlaneGeometry(480, 480),
            new T.MeshStandardMaterial({
                color: 0x9b9284,
                roughness: 0.94,
                metalness: 0.0,
            }),
        );
        this.horizonGround.name = 'cantus-horizon-ground';
        this.horizonGround.rotation.x = -Math.PI / 2;
        this.horizonGround.position.y = -0.64;
        this.horizonGround.receiveShadow = true;
        this.scene.add(this.horizonGround);

        // World-space lighting rig (ZERO camera-attached point light, ZERO fake point-light blobs!)
        this.hemisphereLight = new T.HemisphereLight(0xb3d9d3, 0xd5b48b, 0.92);
        this.sunLight = new T.DirectionalLight(0xffe4bc, 2.85);
        this.sunLight.castShadow = true;
        this.sunLight.shadow.autoUpdate = false;
        const smSize = this._resolveShadowMapSize(this.quality);
        this.sunLight.shadow.mapSize.set(smSize, smSize);
        this.sunLight.shadow.bias = -0.0005;
        this.sunLight.shadow.normalBias = 0.045;
        this.sunLight.shadow.radius = 2.0;

        // Gentle shadowless upward-opposing floor-to-soffit limestone bounce fill
        this.bounceLight = new T.DirectionalLight(0xf4e5cc, 0.34);
        this.bounceLight.castShadow = false;
        this.scene.add(
            this.hemisphereLight,
            this.sunLight,
            this.sunLight.target,
            this.bounceLight,
            this.bounceLight.target,
        );

        // Click-to-walk ground indicator ring
        const ringGeo = new T.RingGeometry(0.18, 0.27, 28);
        ringGeo.rotateX(-Math.PI / 2);
        this.walkRing = new T.Mesh(
            ringGeo,
            new T.MeshBasicMaterial({
                color: 0xe6d4b3,
                transparent: true,
                opacity: 0.82,
                side: T.DoubleSide,
                depthWrite: false,
            }),
        );
        this.walkRing.name = 'cantus-walk-ring';
        this.walkRing.visible = false;
        this.scene.add(this.walkRing);

        // Model, tessellation, walker, and picking state
        this.model = null;
        this.tess = null;
        this.bounds = normalizeBounds(null, null);
        this.shadowBounds = this.bounds;
        this.walker = null;
        this._meshGroupsByMaterial = new Map();
        this._meshGroupsByElement = new Map();
        this._buildingMeshes = [];
        this._buildingTriangles = 0;
        this._highlightState = { elementId: null, relatedIds: [] };
        this._ghostState = {
            mode: 'none',
            active: false,
            triangleCount: 0,
            meshCount: 0,
            disposalCount: 0,
            revisionId: null,
        };
        this._clapRipples = [];
        this._clapDisposals = 0;
        this._raycaster = new T.Raycaster();

        // Metrics tracking
        this._metrics = {
            fps: 0,
            frameMs: 0,
            drawCalls: 0,
            triangles: 0,
            renderTriangles: 0,
            frameCount: 0,
        };
        this._constrainedWebGPU = false;
        this._enhancedWebGPU = false;
        this._modelFrameCount = 0;
        this._drawMs = 0;

        // Interactive input state
        this._keysDown = new Set();
        this._dragState = null;
        this._listenersBound = false;
        this._resizeObserver = null;
        this._boundHandlers = {};

        this._applyLightingPreset();

        if (this.canvas && options.bindInputs !== false) {
            this._bindInputListeners();
        }
        if (options.model) {
            this.setModel(options.model, options);
        }

        // A canvas cannot switch context types. Keep the event target and
        // screenshots stable across adapter failures and device replacement.
        this._display = this.canvas?.getContext('2d', { alpha: false });
        this.ready = this._display ? this._initialize(!globalThis.navigator?.gpu || !!options.forceWebGL)
            : Promise.resolve('headless');
    }

    async _initialize(forceWebGL) {
        const canvas = document.createElement('canvas');
        let renderer;
        try {
            const context = forceWebGL ? graphicsContext(canvas, { alpha: false, antialias: false }) : undefined;
            if (forceWebGL && !context) throw Error('WebGL 2 unavailable');
            renderer = new WebGPURenderer({ canvas, context, forceWebGL, alpha: false, powerPreference: 'high-performance' });
            if (forceWebGL) {
                await renderer.init();
            } else {
                // Some adapters stall without rejecting. A late success belongs
                // to the detached canvas and must never replace the fallback.
                let timer;
                const pending = renderer.init();
                try {
                    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(false), 2400); });
                    if (!await Promise.race([pending.then(() => true), timeout])) {
                        pending.then(() => renderer.dispose(), () => {});
                        this.fallbackReason = 'WebGPU initialization timed out';
                        return this._disposed ? 'disposed' : this._initialize(true);
                    }
                } finally {
                    clearTimeout(timer);
                }
            }
            if (this._disposed) {
                renderer.dispose();
                return 'disposed';
            }
            const native = renderer.backend.isWebGPUBackend;
            if (!native && !usableContext(renderer.getContext())) throw Error('WebGL 2 shader precision unavailable');
            this.renderer = renderer;
            this.rendererKind = native ? 'webgpu' : 'webgl2';
            this._constrainedWebGPU = native ? this._detectConstrainedWebGPU(renderer) : false;
            this._enhancedWebGPU = false;
            this._modelFrameCount = 0;
            this._drawMs = 0;
            const fail = (info) => queueMicrotask(() => this._failRenderer(renderer, info.message));
            renderer.onDeviceLost = fail;
            renderer.onError = fail;
            if (!native) {
                const gl = renderer.getContext();
                const debug = gl.getExtension('WEBGL_debug_renderer_info');
                const device = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '';
                this._software = /swiftshader|llvmpipe|software/i.test(device);
                this._appleCPU = /apple software renderer/i.test(device);
            } else {
                this._software = false;
                this._appleCPU = false;
            }
            renderer.toneMapping = this._software ? T.ACESFilmicToneMapping : T.AgXToneMapping;
            renderer.toneMappingExposure = LIGHTING_PRESETS[this.lightingMode].exposure;
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = this._appleCPU ? T.BasicShadowMap : T.PCFShadowMap;
            this.sunLight.shadow.needsUpdate = true;
            this._rebuildCsmRig();
            if (!native) {
                if (this._appleCPU) {
                    this.sunVolume.visible = false;
                    this.environmentGroup.visible = false;
                    this.horizonGround.visible = true;
                }
                if (this._software) {
                    this.materials.setAnisotropy(1);
                    for (const material of this.materials.getAll().values()) {
                        material.bumpMap = material.roughnessMap = material.normalMap = null;
                        material.roughness = material.userData.baseRoughness;
                        material.needsUpdate = true;
                    }
                    this._disableEnvironmentShadowCast();
                    this._rebuildFoliage();
                    this._bindHybridLightmaps();
                    this._applyLightingPreset();
                }
                const size = this._resolveShadowMapSize(this.quality);
                this.sunLight.shadow.mapSize.set(size, size);
            }
            this.resize(this._width, this._height);
            this._syncWaterBackend();
            this.renderFrame();
            if (this.renderer !== renderer && native) return this.ready;
            return this.rendererKind;
        } catch (error) {
            if (this.renderer === renderer && renderer) this._releaseRenderer();
            else if (renderer?.initialized) renderer.dispose();
            if (!this._disposed && !forceWebGL) return this._initialize(true);
            this.fallbackReason = error.message;
            return this.rendererKind;
        }
    }

    _detectConstrainedWebGPU(renderer) {
        const adapter = renderer?.backend?.adapter;
        const info = renderer?.backend?.device?.adapterInfo || adapter?.info || {};
        if (info.isFallbackAdapter || adapter?.isFallbackAdapter) return true;
        const label = [info.vendor, info.architecture, info.device, info.description]
            .filter(Boolean)
            .join(' ');
        const constrainedRe = /paravirtual|swiftshader|llvmpipe|software|basic render|warp/i;
        if (constrainedRe.test(label)) return true;
        // Browsers often redact adapterInfo.device/description for privacy even on
        // paravirtualized VM GPUs (e.g. macOS Apple Paravirtual device). Probe
        // WEBGL_debug_renderer_info once on a 1x1 canvas when device/description are empty.
        if (!info.device && !info.description && typeof document !== 'undefined') {
            try {
                const probe = document.createElement('canvas');
                probe.width = 1;
                probe.height = 1;
                const gl = probe.getContext('webgl2') || probe.getContext('webgl');
                if (gl) {
                    const ext = gl.getExtension('WEBGL_debug_renderer_info');
                    const glRenderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
                    gl.getExtension('WEBGL_lose_context')?.loseContext();
                    if (constrainedRe.test(glRenderer)) return true;
                }
            } catch {
                // Ignore probe failure and keep default hardware heuristics.
            }
        }
        return false;
    }

    _releaseRenderer() {
        this._disposeIdleRefine();
        this._pipeline?.dispose();
        this._pipeline = null;
        this._csmRig?.dispose();
        this._csmRig = null;
        this._detachCaustics();
        this._hybrid?.gpu?.dispose();
        if (this._hybrid) this._hybrid.gpu = null;
        this._daylight?.dispose();
        this._daylight = null;
        this._constrainedWebGPU = false;
        this._enhancedWebGPU = false;
        this.scene.background = this.scene.environment = null;
        this.renderer?.dispose();
        this.renderer = null;
        this.rendererKind = 'headless';
    }

    _failRenderer(renderer, reason) {
        if (this._disposed || this.renderer !== renderer) return;
        const retry = this.rendererKind === 'webgpu';
        this.fallbackReason = reason;
        this._releaseRenderer();
        if (retry) this.ready = this._initialize(true);
    }

    _draw(now) {
        const renderer = this.renderer;
        const activePreset = this._activeLightingPreset();
        // Apple's CPU renderer can stall on the first environment prefilter
        // and volume pass. Keep the geometry, directional lighting and shadows.
        if (this._appleCPU) {
            this.scene.background ??= new T.Color(activePreset.hemiSkyColor);
        } else if (!this._daylight) {
            this._daylight = daylight(renderer, activePreset, this._skyUniforms.uSunDir.value.toArray(), {
                nishita: Boolean(activePreset.nishita),
                overcast: this.lightingMode === 'overcast',
            });
            this.scene.background = this._daylight.sky;
            this.scene.environment = this._daylight.environment;
        }
        renderer.info.reset();
        const dust = this.sunVolume.children[1];
        if (dust) dust.position.y = this.reducedMotion ? 0 : 0.055 * Math.sin(now / 1900);
        if (
            this.rendererKind === 'webgpu' &&
            !this._constrainedWebGPU &&
            !this._enhancedWebGPU &&
            this._rafId !== null &&
            this._modelFrameCount >= 4 &&
            this._drawMs < 50
        ) {
            this._enhancedWebGPU = true;
            this._pipeline?.dispose();
            this._pipeline = null;
            this._syncWaterBackend();
        }
        this._tickGpuBake();
        if (this._pipeline?.spill) {
            const level = this._fields.playbackLevel?.() ?? 0;
            this._pipeline.spill.value = 0.28 + level * 0.55;
        }
        if (this.rendererKind === 'webgpu' && this.quality !== 'low') {
            const preset = QUALITY_PRESETS[this.quality];
            const enhanced = this._enhancedWebGPU && !this._constrainedWebGPU;
            this._pipeline ??= lightPipeline(renderer, this.scene, this.camera, {
                ssgi: enhanced && Boolean(preset.ssgi),
                godrays: enhanced && Boolean(preset.godrays) && ['morning', 'golden', 'chiaroscuro'].includes(this.lightingMode) && this._canUseGodrays(),
                ssr: enhanced && !this.clayMode,
                bloom: enhanced && !this.clayMode,
                contactShadows: enhanced && !this.clayMode && this.lightingMode !== 'overcast',
                taa: enhanced && this.quality === 'high' && !this.reducedMotion,
                smaa: true,
                reducedMotion: this.reducedMotion,
                sunDir: this._sunInfo.direction,
                caustics: enhanced && !this.clayMode && this._hybrid.basins.length > 0,
                causticsSunColor: activePreset.sunColor,
                causticsSunDir: this._sunInfo.direction,
                clayMode: this.clayMode,
                light: this.sunLight,
                quality: this.quality,
                shaftTint: activePreset.nishita && activePreset.sunRgb ? activePreset.sunRgb : (this._hybrid.palette?.shaft || [1, 0.9, 0.72]),
                spill: 0.28 + (this._fields.playbackLevel?.() ?? 0) * 0.55,
            });
            this._pipeline.updateSunDirection?.(this._sunInfo.direction, this.camera);
            this._pipeline.render();
        } else renderer.render(this.scene, this.camera);
        if (this._display && this.canvas) {
            if (this._tryDrawIdleRefine(now)) return;
            const image = renderer.domElement;
            if (this.canvas.width !== image.width) this.canvas.width = image.width;
            if (this.canvas.height !== image.height) this.canvas.height = image.height;
            this._display.drawImage(image, 0, 0);
        }
    }

    setOverlay(mode) {
        if (!['none', 'radiance', 'clarity', 'chladni', 'daylight'].includes(mode)) throw Error('Unknown surface overlay');
        this.overlay = mode;
        if (mode === 'daylight' && this.model && !this._daylightAudit) {
            this.computeDaylightAudit();
        }
        this._fields.overlay(mode);
    }

    setPlayback(timeSec, rms, hz) {
        this._playback = [timeSec, rms, hz];
        if (!this._capturing) {
            this._fields.playback(timeSec, rms, hz);
            if (
                this._cymaticState?.enabled &&
                this._cymaticState.syncAudio &&
                Number.isFinite(hz) &&
                hz >= 55
            ) {
                const bounds = this.model ? computeBuildingCymaticBounds(this.model) : null;
                const resolved = resolveCymaticModeFromHz(hz, {
                    geometry: this._cymaticState.geometry,
                    parity: this._cymaticState.parity,
                    widthM: bounds?.spanX,
                    depthM: bounds?.spanZ,
                });
                if (resolved.m !== this._cymaticState.m || resolved.n !== this._cymaticState.n) {
                    this._cymaticState = {
                        ...this._cymaticState,
                        m: resolved.m,
                        n: resolved.n,
                        hz: resolved.hz,
                    };
                    this._syncCymatics();
                }
            }
        }
    }

    _syncCymatics() {
        const bounds = this.model ? computeBuildingCymaticBounds(this.model) : null;
        this._cymaticSand?.setState(this._cymaticState);
        this._fields?.setCymaticState?.(this._cymaticState, bounds);
        const faraday = {
            enabled: Boolean(this._cymaticState?.enabled && this._cymaticState?.faradayWater),
            m: this._cymaticState.m,
            n: this._cymaticState.n,
            polarMix: this._cymaticState.geometry === 'polar' ? 1 : 0,
            drive: 0.65 + 0.35 * (this._fields?.playbackLevel?.() || 0),
        };
        this._hybrid?.caustics?.setCymaticState?.(faraday);
        this._hybrid?.water?.setCymaticState?.(faraday);
    }

    setCymaticState(patch = {}) {
        const prev = this._cymaticState;
        const next = {
            ...prev,
            ...(patch && typeof patch === 'object' ? patch : {}),
        };
        next.enabled = Boolean(next.enabled);
        if (next.geometry !== 'polar' && next.geometry !== 'rectangular') {
            next.geometry = prev.geometry || 'rectangular';
        }
        next.m = Number.isFinite(Number(next.m)) ? clamp(Math.round(Number(next.m)), 0, 12) : prev.m;
        next.n = Number.isFinite(Number(next.n)) ? clamp(Math.round(Number(next.n)), 1, 12) : prev.n;
        next.parity = Number(next.parity) >= 0 ? 1 : -1;
        next.hz = Number.isFinite(Number(next.hz)) ? clamp(Number(next.hz), 20, 4000) : prev.hz;
        next.reliefDepth = Number.isFinite(Number(next.reliefDepth))
            ? clamp(Number(next.reliefDepth), 0, 2.5)
            : prev.reliefDepth;
        next.syncAudio = Boolean(next.syncAudio);
        next.sandEnabled = Boolean(next.sandEnabled);
        next.reliefEnabled = Boolean(next.reliefEnabled);
        next.alignmentEnabled = Boolean(next.alignmentEnabled);
        next.faradayWater = Boolean(next.faradayWater);

        const changed =
            next.enabled !== prev.enabled ||
            next.geometry !== prev.geometry ||
            next.m !== prev.m ||
            next.n !== prev.n ||
            next.parity !== prev.parity ||
            next.reliefEnabled !== prev.reliefEnabled ||
            next.reliefDepth !== prev.reliefDepth ||
            next.sandEnabled !== prev.sandEnabled ||
            next.alignmentEnabled !== prev.alignmentEnabled ||
            next.faradayWater !== prev.faradayWater;

        this._cymaticState = next;
        this._syncCymatics();
        if (changed) {
            this._disposeIdleRefine();
        }
        return {
            state: { ...this._cymaticState },
            alignment: this.getCymaticAlignment(),
            stats: this.getCymaticsStats(),
        };
    }

    getCymaticState() {
        return { ...this._cymaticState };
    }

    getCymaticAlignment() {
        return this._cymaticSand?.getAlignmentSummary?.() ?? null;
    }

    getCymaticsStats() {
        return (
            this._cymaticSand?.getStats?.() ?? {
                grainCount: 0,
                visible: false,
                alignedCount: 0,
                alignmentPct: 0,
            }
        );
    }

    _getOrBuildBvh(clayMode = false) {
        const wantClay = Boolean(clayMode);
        if (this._bvh && this._bvhClayMode === wantClay) return this._bvh;
        if (!this.tess) return null;
        this._bvh = buildSahBvh(this.tess, { clayMode: wantClay, includeGlass: true });
        this._bvhClayMode = wantClay;
        return this._bvh;
    }

    computeDaylightAudit(options = {}) {
        if (!this.model) return null;
        const bvh = this._getOrBuildBvh(false);
        const audit = computeDaylightAudit(this.model, bvh || this.tess, options);
        this._daylightAudit = audit;
        if (this._hybrid?.charts?.length) {
            this._fields.setDaylightField(audit, this._hybrid.charts, 256);
        }
        return audit;
    }

    getDaylightAudit() {
        return this._daylightAudit;
    }

    supportsPathTracedStill() {
        return Boolean(this._isNativeWebGPU() && this.renderer?.backend?.device);
    }

    isCapturingStill() {
        return Boolean(this._capturing);
    }

    saveNowStudioStill() {
        this._stillControl?.saveNow?.();
    }

    cancelStudioStill() {
        this._stillControl?.cancel?.();
    }

    _extractCameraBasis(width, height) {
        this.camera.updateMatrixWorld();
        const e = this.camera.matrixWorld.elements;
        const right = [e[0], e[1], e[2]];
        const up = [e[4], e[5], e[6]];
        const forward = [-e[8], -e[9], -e[10]];
        const norm = (v) => {
            const l = Math.hypot(v[0], v[1], v[2]) || 1;
            return [v[0] / l, v[1] / l, v[2] / l];
        };
        return {
            position: [this.camera.position.x, this.camera.position.y, this.camera.position.z],
            right: norm(right),
            up: norm(up),
            forward: norm(forward),
            fovDeg: this.camera.fov,
            aspect: width / Math.max(1, height),
        };
    }

    async studioStill(options = {}) {
        await this.ready;
        const renderer = this.renderer;
        if (!renderer || this._capturing || !this.model) throw Error('Studio Still requires an active view.');
        const model = this.model;
        const generation = this._daylight;
        const style = () => [this.overlay, this.clayMode, this.representation, this.environmentId, this.quality, this._highlightState.elementId].join('/');
        const initialStyle = style();
        const { width, height } = renderer.domElement;
        const isValid = () =>
            initialStyle === style() &&
            renderer === this.renderer &&
            model === this.model &&
            generation === this._daylight &&
            width === renderer.domElement.width &&
            height === renderer.domElement.height;
        this._capturing = true;
        try {
            // Strictly gate WebGPU Compute BVH Path Tracer to native non-constrained WebGPU.
            // WebGL2, software GL, and constrained/paravirtual WebGPU keep crisp raster export.
            if (this.supportsPathTracedStill() && !options.forceRaster) {
                const maxSamples = Math.max(1, Math.min(256, Math.floor(options.maxSamples ?? PATH_TRACER_MAX_SAMPLES)));
                const samplesPerStep = Math.max(1, Math.min(8, Math.floor(options.samplesPerStep ?? 2)));
                const bvh = this._getOrBuildBvh(this.clayMode);
                const activePreset = this._activeLightingPreset();
                const sunRgb = activePreset.sunRgb || this._hexRgb(activePreset.sunColor);
                const session = createPathTracerSession(
                    renderer.backend.device,
                    bvh,
                    this._extractCameraBasis(width, height),
                    {
                        width,
                        height,
                        maxSamples,
                        model: this.model,
                        denoise: options.denoise !== false,
                        sunDir: this._sunInfo.direction,
                        sunColor: sunRgb,
                        sunIntensity: activePreset.sunIntensity,
                        overcast: this.lightingMode === 'overcast',
                        exposure: activePreset.exposure,
                        clayMode: this.clayMode,
                    },
                );
                let saveNow = false;
                let cancelled = false;
                this._stillControl = {
                    saveNow: () => { saveNow = true; },
                    cancel: () => { cancelled = true; },
                    session,
                };
                const nextFrame = () =>
                    typeof requestAnimationFrame === 'function'
                        ? new Promise((resolve) => requestAnimationFrame(resolve))
                        : Promise.resolve();
                const buffer = typeof document !== 'undefined' ? document.createElement('canvas') : null;
                const ctx = buffer ? buffer.getContext('2d', { alpha: false }) : null;
                if (buffer) {
                    buffer.width = width;
                    buffer.height = height;
                }
                let lastPixels = null;
                try {
                    options.onProgress?.({ sample: 0, maxSamples, progress: 0, mode: 'path-tracer' });
                    while (!session.done && !cancelled && !saveNow) {
                        await nextFrame();
                        if (cancelled || saveNow) break;
                        if (!isValid()) throw Error('The view changed during Studio Still.');
                        session.step(samplesPerStep);
                        if (ctx || options.previewEveryStep) {
                            lastPixels = await session.readPixels();
                            if (ctx && typeof ImageData !== 'undefined') {
                                const imgData = new ImageData(lastPixels, width, height);
                                ctx.putImageData(imgData, 0, 0);
                                if (this._display && this.canvas) {
                                    if (this.canvas.width !== width) this.canvas.width = width;
                                    if (this.canvas.height !== height) this.canvas.height = height;
                                    this._display.drawImage(buffer, 0, 0);
                                }
                            }
                        }
                        options.onProgress?.({
                            sample: session.sampleCount,
                            maxSamples,
                            progress: session.progress,
                            mode: 'path-tracer',
                        });
                    }
                    if (cancelled) {
                        session.cancel();
                        return null;
                    }
                    if (!lastPixels || session.sampleCount === 0) {
                        if (session.sampleCount === 0) session.step(1);
                        lastPixels = await session.readPixels();
                    }
                    if (buffer && ctx && typeof ImageData !== 'undefined') {
                        ctx.putImageData(new ImageData(lastPixels, width, height), 0, 0);
                        return await encodeCanvasBlob(buffer);
                    }
                    return lastPixels;
                } finally {
                    session.dispose();
                    this._stillControl = null;
                }
            }
            return await progressiveStill(renderer, this.scene, this.camera, isValid);
        } finally {
            this._capturing = false;
            this._stillControl = null;
            this._lastFrame = 0;
            if (this._playback) this._fields.playback(...this._playback);
            this.renderFrame();
        }
    }

    _usesDoubleSidedShells() {
        return Boolean(this.model?.renderHints?.doubleSidedShells);
    }

    _clearVolume() {
        this.scene.remove(this.sunVolume);
        for (const mesh of this.sunVolume.children) {
            mesh.geometry.dispose();
            mesh.material.dispose();
        }
    }

    _rebuildSunVolume() {
        this._clearVolume();
        if (!this.model) {
            this.sunVolume = new T.Group();
            this.scene.add(this.sunVolume);
            return;
        }
        const preset = this._activeLightingPreset();
        this.sunVolume = clerestoryVolume(this.model, this._sunInfo.direction, this._hybrid.palette, {
            stainedGlass: this.representation === 'alabaster-stained',
            intensityBoost: Number.isFinite(preset?.shaftBoost)
                ? preset.shaftBoost
                : (this.lightingMode === 'golden' ? 1.35 : 1.0),
        });
        this.sunVolume.visible = !this._appleCPU && ['morning', 'golden', 'chiaroscuro', 'nocturne'].includes(this.lightingMode);
        this.scene.add(this.sunVolume);
    }

    // --- Model Loading & Geometry Management ---

    setModel(model, options = {}) {
        if (this._disposed) return this;
        this.model = model || null;
        this._bvh = null;
        this._bvhClayMode = null;
        this._daylightAudit = null;
        this._clearVolume();
        this._fields.source(model?.acoustics?.sourceDefault);
        this._clearBuildingMeshes();
        this._clearHighlights();
        this._clearBounceProbes();
        this.clearClapRipples();

        if (!this.model) {
            this.clearGhostTrace();
            this.tess = null;
            this._metrics.triangles = 0;
            this._metrics.drawCalls = 0;
            this._clearHybridLight();
            this._cymaticSand?.setModel(null, []);
            this._syncCymatics();
            this._environment?.dispose?.();
            this.horizonGround.visible = true;
            return this;
        }

        // Always tessellate with canonical default options so WorldView matches Building.glb 1:1
        // and clay mode toggles instantaneously without rebuilding geometry.
        const tess =
            options.tess && options.tess.buffers && options.tess.normals && options.tess.uvs
                ? options.tess
                : tessellateBuildingModel(this.model, {
                      quality: 'default',
                      clayMode: false,
                  });
        this.tess = tess;
        this.bounds = normalizeBounds(this.model, tess);
        this.shadowBounds = computeBuildingShadowBounds(this.model, this.bounds);
        this._syncSunInfo();
        this._hybrid.palette = harmonicPalette(this.model);
        this._rebuildSunVolume();

        // Index meshGroups by material and by elementId for O(1)/fast picking and highlights
        const groups = Array.isArray(tess.meshGroups) ? tess.meshGroups : [];
        for (const g of groups) {
            const matKey = resolveMaterialKey(g.material, { clayMode: false });
            if (!this._meshGroupsByMaterial.has(matKey)) {
                this._meshGroupsByMaterial.set(matKey, []);
            }
            this._meshGroupsByMaterial.get(matKey).push(g);
            if (g.elementId) {
                if (!this._meshGroupsByElement.has(g.elementId)) {
                    this._meshGroupsByElement.set(g.elementId, []);
                }
                this._meshGroupsByElement.get(g.elementId).push(g);
            }
        }

        let totalTriangles = 0;
        for (const [rawKey, pos] of Object.entries(tess.buffers || {})) {
            if (!pos || pos.length === 0) continue;
            const matKey = resolveMaterialKey(rawKey, { clayMode: false });
            const geo = new T.BufferGeometry();
            geo.setAttribute('position', new T.BufferAttribute(pos, 3));
            const nor = tess.normals?.[rawKey];
            if (nor && nor.length === pos.length) {
                geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
            } else {
                geo.computeVertexNormals();
            }
            const uv = tess.uvs?.[rawKey];
            if (uv && uv.length * 3 === pos.length * 2) {
                geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
            }
            geo.computeBoundingSphere();
            geo.computeBoundingBox();

            const mat = this.materials.get(matKey, {
                clayMode: this.clayMode,
                doubleSided: this._usesDoubleSidedShells(),
            });
            const mesh = new T.Mesh(geo, mat);
            mesh.name = matKey;
            mesh.userData = {
                materialKey: matKey,
                meshGroups: this._meshGroupsByMaterial.get(matKey) || [],
            };
            const isGlass = matKey === 'glazing_clear';
            const isWater = matKey === 'water_basin';
            mesh.castShadow = !isGlass && !isWater;
            mesh.receiveShadow = true;
            mesh.renderOrder = isGlass ? 2 : isWater ? 1 : 0;
            this.buildingGroup.add(mesh);
            this._buildingMeshes.push(mesh);
            totalTriangles += pos.length / 9;
        }

        this._buildingTriangles = Math.round(totalTriangles);
        this._metrics.triangles = this._buildingTriangles;
        this._metrics.drawCalls = this._buildingMeshes.length;
        this._modelFrameCount = 0;

        this._rebuildHybridLight();
        this._cymaticSand?.setModel(this.model, this._hybrid.basins);
        this._syncCymatics();
        this._rebuildFoliage();

        // Position horizon ground slightly below lowest site datum
        this.horizonGround.position.set(
            this.bounds.center[0],
            this.bounds.low[1] - 0.04,
            this.bounds.center[2],
        );
        if (this._appleCPU) {
            this.environmentGroup.visible = false;
            this.horizonGround.visible = true;
        } else {
            this._environment?.setEnvironment(this.environmentId, this.model, this._activeLightingPreset());
            this._disableEnvironmentShadowCast();
            this.environmentGroup.visible = true;
            this.horizonGround.visible = false;
        }

        // Rebuild bounded world-space indirect bounce probes & twilight architectural wash fixtures
        this._buildBounceProbes();
        this._rebuildWashLights();
        this._rebuildCsmRig();

        // Update sun position, tight shadow frustum, and lighting preset
        this._updateSunAndShadowFrustum();
        this._applyLightingPreset();

        // Bind or update walker
        if (options.walker) {
            this.bindWalker(options.walker);
        } else if (this.walker) {
            this.walker.applyModelUpdate(this.model);
            this._syncCameraFromWalker();
        } else {
            this.bindWalker(
                createWalker(this.model, {
                    levelHorizon: this.architecturalStillMode,
                    reducedMotion: this.reducedMotion,
                }),
            );
        }

        return this;
    }

    _clearBuildingMeshes() {
        for (const mesh of this._buildingMeshes) {
            mesh.geometry?.dispose();
        }
        this.buildingGroup.clear();
        this._buildingMeshes = [];
        this._meshGroupsByMaterial.clear();
        this._meshGroupsByElement.clear();
        if (this._washLights) {
            this.scene.remove(this._washLights.group);
            this._washLights.dispose();
            this._washLights = null;
        }
        this._disposeFoliage();
        this._disposeIdleRefine();
    }

    _disposeFoliage() {
        if (this._instancedFoliage) {
            this.foliageGroup.remove(this._instancedFoliage.group);
            this._instancedFoliage.dispose();
            this._instancedFoliage = null;
        }
        this.foliageGroup.clear();
    }

    _disableEnvironmentShadowCast() {
        if (!this._software || !this.environmentGroup) return;
        this.environmentGroup.traverse((obj) => {
            if (obj.isMesh || obj.isInstancedMesh) {
                obj.castShadow = false;
            }
        });
    }

    _canUseGodrays() {
        return Boolean(
            this.sunLight?.castShadow &&
            !this._csmRig?.active &&
            !this.sunLight.shadow?.shadowNode &&
            this.sunLight.shadow?.map?.depthTexture &&
            !this._appleCPU,
        );
    }

    _rebuildFoliage() {
        this._disposeFoliage();
        const canopies = Array.isArray(this.tess?.treeCanopies) ? this.tess.treeCanopies : [];
        const hasCanopies = canopies.length > 0 && Boolean(this.canvas) && !this._appleCPU && !this._software;
        if (hasCanopies) {
            this._instancedFoliage = createInstancedFoliage(canopies, {
                quality: this.quality,
                reducedMotion: this.reducedMotion,
                clayMode: this.clayMode,
                sunDirection: this._sunInfo.direction,
                webgpu: this._isNativeWebGPU(),
                useNodeMaterial: Boolean(this.canvas),
            });
            this.foliageGroup.add(this._instancedFoliage.group);
        }
        // Hide canonical faceted icosahedron foliage mesh in the live view when instanced botanical
        // canopies are active; canonical geometry remains intact for picking, triangle metrics & CAD export.
        for (const mesh of this._buildingMeshes) {
            if ((mesh.userData?.materialKey || mesh.name) === 'foliage') {
                mesh.visible = !this._instancedFoliage;
            }
        }
    }

    _disposeIdleRefine() {
        const ir = this._idleRefine;
        if (!ir) return;
        ir.session?.dispose?.();
        ir.session = null;
        ir.poseKey = '';
        ir.stillSinceMs = 0;
        ir.reading = false;
        ir.readyPixels = null;
        ir.sampleCount = 0;
    }

    _computeIdlePoseKey(width, height) {
        const p = this.camera.position;
        const r = this.camera.rotation;
        return [
            p.x.toFixed(3), p.y.toFixed(3), p.z.toFixed(3),
            r.x.toFixed(4), r.y.toFixed(4), this.camera.fov.toFixed(2),
            this.model?.revisionId || 'none',
            this.lightingMode,
            this.representation,
            this.environmentId,
            this.clayMode ? 1 : 0,
            this.overlay,
            this._sunInfo.direction.map((v) => v.toFixed(3)).join(','),
            width, height,
        ].join('|');
    }

    _tryDrawIdleRefine(now) {
        const ir = this._idleRefine;
        if (
            !ir ||
            !this.refineOnIdle ||
            this.overlay !== 'none' ||
            this._capturing ||
            !this.model ||
            !this.supportsPathTracedStill() ||
            !this.renderer
        ) {
            if (ir?.session) this._disposeIdleRefine();
            return false;
        }
        const width = this.renderer.domElement.width;
        const height = this.renderer.domElement.height;
        if (width < 2 || height < 2) return false;
        const poseKey = this._computeIdlePoseKey(width, height);
        if (poseKey !== ir.poseKey) {
            ir.poseKey = poseKey;
            ir.stillSinceMs = now;
            ir.readyPixels = null;
            ir.sampleCount = 0;
            if (ir.session && (ir.width !== width || ir.height !== height)) {
                ir.session.dispose();
                ir.session = null;
            }
            return false;
        }
        if (now - ir.stillSinceMs < 350) return false;

        if (!ir.session) {
            const bvh = this._getOrBuildBvh(this.clayMode);
            if (!bvh || bvh.triangleCount === 0) return false;
            const activePreset = this._activeLightingPreset();
            const sunRgb = activePreset.sunRgb || this._hexRgb(activePreset.sunColor);
            ir.session = createPathTracerSession(
                this.renderer.backend.device,
                bvh,
                this._extractCameraBasis(width, height),
                {
                    width,
                    height,
                    maxSamples: ir.maxSamples,
                    model: this.model,
                    denoise: true,
                    sunDir: this._sunInfo.direction,
                    sunColor: sunRgb,
                    sunIntensity: activePreset.sunIntensity,
                    overcast: this.lightingMode === 'overcast',
                    exposure: activePreset.exposure,
                    clayMode: this.clayMode,
                },
            );
            ir.width = width;
            ir.height = height;
            ir.sampleCount = 0;
        } else if (ir.sampleCount === 0) {
            const activePreset = this._activeLightingPreset();
            const sunRgb = activePreset.sunRgb || this._hexRgb(activePreset.sunColor);
            ir.session.reset(this._extractCameraBasis(width, height), {
                sunDir: this._sunInfo.direction,
                sunColor: sunRgb,
                sunIntensity: activePreset.sunIntensity,
                overcast: this.lightingMode === 'overcast',
                exposure: activePreset.exposure,
                clayMode: this.clayMode,
            });
        }

        if (!ir.session.done) {
            ir.session.step(2);
            ir.sampleCount = ir.session.sampleCount;
            if (!ir.reading && (ir.sampleCount >= 4 && (ir.sampleCount % 4 === 0 || ir.session.done))) {
                const snapKey = poseKey;
                ir.reading = true;
                ir.session.readPixels({ denoise: true }).then((pixels) => {
                    ir.reading = false;
                    if (ir.poseKey === snapKey && !this._disposed) {
                        ir.readyPixels = pixels;
                    }
                }).catch(() => {
                    ir.reading = false;
                });
            }
        }

        if (ir.readyPixels && typeof document !== 'undefined' && typeof ImageData !== 'undefined') {
            if (!ir.buffer) {
                ir.buffer = document.createElement('canvas');
                ir.ctx = ir.buffer.getContext('2d', { alpha: false });
            }
            if (ir.buffer.width !== width || ir.buffer.height !== height) {
                ir.buffer.width = width;
                ir.buffer.height = height;
            }
            ir.ctx.putImageData(new ImageData(ir.readyPixels, width, height), 0, 0);
            if (this.canvas.width !== width) this.canvas.width = width;
            if (this.canvas.height !== height) this.canvas.height = height;
            this._display.drawImage(ir.buffer, 0, 0);
            return true;
        }
        return false;
    }

    _syncSunInfo() {
        if (this._solarClock?.enabled) {
            const pos = computeSolarPosition(
                this._solarClock.latitudeDeg,
                this._solarClock.dayOfYear,
                this._solarClock.solarHour,
            );
            this._sunInfo = { azimuthDeg: pos.azimuthDeg, altitudeDeg: pos.altitudeDeg, direction: pos.direction };
            this._nishitaPreset = computeNishitaSunLight(pos.direction, { overcast: this.lightingMode === 'overcast' });
            return;
        }
        this._nishitaPreset = null;
        const base = resolveModelSun(this.model);
        const preset = LIGHTING_PRESETS[this.lightingMode];
        if (preset && (Number.isFinite(preset.sunAltitudeOverrideDeg) || Number.isFinite(preset.sunAzimuthOffsetDeg))) {
            const azimuthDeg = (base.azimuthDeg + (preset.sunAzimuthOffsetDeg || 0) + 360) % 360;
            const altitudeDeg = Number.isFinite(preset.sunAltitudeOverrideDeg) ? preset.sunAltitudeOverrideDeg : base.altitudeDeg;
            this._sunInfo = { azimuthDeg, altitudeDeg, direction: computeSunVector(azimuthDeg, altitudeDeg) };
        } else {
            this._sunInfo = base;
        }
    }

    _rebuildCsmRig() {
        this._csmRig?.dispose();
        this._csmRig = null;
        if (!this.renderer || !this._isNativeWebGPU() || this.quality === 'low') return;
        this._csmRig = createCascadedShadowRig(this.sunLight, this.camera, this.shadowBounds || this.bounds, {
            quality: this.quality,
            renderer: this.renderer,
            rendererKind: this.rendererKind,
            nativeWebGPU: this._isNativeWebGPU(),
            constrainedWebGPU: this._constrainedWebGPU,
        });
    }

    _rebuildWashLights() {
        if (this._washLights) {
            this.scene.remove(this._washLights.group);
            this._washLights.dispose();
            this._washLights = null;
        }
        if (!this.model) return;
        const preset = this._activeLightingPreset();
        this._washLights = buildArchitecturalWashLights(this.model, this.shadowBounds || this.bounds, {
            enabled: Boolean(preset?.architecturalWash),
            mode: this.lightingMode,
        });
        this.scene.add(this._washLights.group);
    }

    _clearBounceProbes() {
        this.bounceGroup.clear();
    }

    _hexRgb(hex) {
        return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
    }

    _isNativeWebGPU() {
        return Boolean(
            this.rendererKind === 'webgpu' &&
            this.renderer?.isWebGPURenderer &&
            this.renderer?.backend?.isWebGPUBackend &&
            !this._constrainedWebGPU,
        );
    }

    _detachCaustics() {
        if (!this._hybrid) return;
        for (const mat of this._hybrid.causticsBoundMaterials || []) {
            if (mat && '_baseEmissiveNode' in mat.userData) {
                mat.emissiveNode = mat.userData._baseEmissiveNode;
                delete mat.userData._baseEmissiveNode;
                mat.needsUpdate = true;
            }
        }
        this._hybrid.causticsBoundMaterials = [];
        this._hybrid.caustics?.dispose?.();
        this._hybrid.caustics = null;
    }

    _bindCausticsToMaterials(caustics) {
        if (!caustics?.node || !this.materials?.getAll) return;
        const targets = ['limestone_ashlar', 'limestone_honed', 'timber_soffit', 'timber_endgrain', 'court_gravel'];
        const bound = [];
        const doubleSided = this._usesDoubleSidedShells();
        for (const key of targets) {
            const mat = this.materials.get(key, { clayMode: false, doubleSided });
            if (!mat || !mat.isNodeMaterial) continue;
            if (!('_baseEmissiveNode' in mat.userData)) {
                mat.userData._baseEmissiveNode = mat.emissiveNode ?? null;
            }
            const base = mat.userData._baseEmissiveNode;
            mat.emissiveNode = base ? base.add(caustics.node) : caustics.node;
            mat.needsUpdate = true;
            bound.push(mat);
        }
        this._hybrid.causticsBoundMaterials = bound;
    }

    _syncCaustics() {
        const basins = this._appleCPU ? [] : this._hybrid.basins;
        const canRun = this._isNativeWebGPU() && this._enhancedWebGPU && !this._appleCPU;
        const shouldEnable = canRun && !this.clayMode && basins.length > 0;
        if (this._hybrid.caustics) {
            this._hybrid.caustics.update({
                enabled: shouldEnable,
                clayMode: this.clayMode,
                basins,
                sunDirection: this._sunInfo.direction,
                sunColor: LIGHTING_PRESETS[this.lightingMode].sunColor,
            });
            this._syncCymatics();
            return;
        }
        if (!shouldEnable || this._hybrid.causticsLoading) {
            this._syncCymatics();
            return;
        }
        this._hybrid.causticsLoading = true;
        import('./tsl-subset.mjs')
            .then((tsl) => {
                this._hybrid.causticsLoading = false;
                if (this._disposed || !this._isNativeWebGPU() || !this._enhancedWebGPU) return;
                if (!this._hybrid.basins.length) return;
                const caustics = buildShorelineCausticsNode(tsl, this._hybrid.basins, {
                    enabled: !this.clayMode,
                    clayMode: this.clayMode,
                    sunDirection: this._sunInfo.direction,
                    sunColor: LIGHTING_PRESETS[this.lightingMode].sunColor,
                });
                this._hybrid.caustics = caustics;
                this._bindCausticsToMaterials(caustics);
                this._syncCymatics();
            })
            .catch(() => {
                this._hybrid.causticsLoading = false;
            });
    }

    _clearHybridLight() {
        this._detachCaustics();
        this._hybrid.gpu?.dispose();
        this._hybrid.gpu = null;
        this._hybrid.water?.dispose();
        this._hybrid.water = null;
        this.waterGroup.clear();
        this._hybrid.baked = false;
        this._hybrid.basins = [];
        this._hybrid.charts = [];
        this._hybrid.lightmap = null;
        applyBakedLightmaps(this.materials, null, false);
    }

    _bindHybridLightmaps() {
        // Software WebGL, including Intel Firefox's Apple Software Renderer,
        // already spends the first-frame budget on geometry and shadows.
        // Keep the bake cached, and leave those paths on the previous fill.
        const active = Boolean(this._hybrid.baked && this._hybrid.lightmap?.texture && !this._software);
        applyBakedLightmaps(
            this.materials,
            active ? this._hybrid.lightmap.texture : null,
            active,
        );
        return active;
    }

    _rebuildWater() {
        this._hybrid.water?.dispose();
        this._hybrid.water = null;
        this.waterGroup.clear();
        const basins = this._appleCPU ? [] : this._hybrid.basins;
        if (!basins.length) {
            this.waterGroup.visible = false;
            this._syncCaustics();
            this._syncCymatics();
            return;
        }
        this._hybrid.water = createWaterSurface(basins, {
            palette: this._hybrid.palette,
            sun: this._sunInfo.direction,
            sunColor: LIGHTING_PRESETS[this.lightingMode].sunColor,
            webgpu: this._isNativeWebGPU() && this._enhancedWebGPU,
            constrainedWebGPU: this._constrainedWebGPU,
            clayMode: this.clayMode,
            quality: this.quality,
        });
        this.waterGroup.add(this._hybrid.water.group);
        this.waterGroup.visible = true;
        this._syncCaustics();
        this._syncCymatics();
    }

    _createGpuBake(atlasSize) {
        if (!this._isNativeWebGPU() || !this._enhancedWebGPU || !this._buildingMeshes.length) return null;
        const lighting = LIGHTING_PRESETS[this.lightingMode];
        return createGpuBakeSession(this.renderer, this.scene, this._buildingMeshes, {
            bounds: this.shadowBounds || this.bounds,
            quality: this.quality,
            atlasSize,
            constrainedWebGPU: this._constrainedWebGPU,
            model: this.model,
            charts: this._hybrid.charts,
            basins: this._hybrid.basins,
            palette: this._hybrid.palette,
            sun: this._sunInfo.direction,
            sunColor: this._hexRgb(lighting.sunColor),
            sunIntensity: lighting.sunIntensity,
            hemiSky: this._hexRgb(lighting.hemiSkyColor),
            hemiGround: this._hexRgb(lighting.hemiGroundColor),
            hemiIntensity: lighting.hemiIntensity,
        });
    }

    _syncWaterBackend() {
        if (!this.model) return;
        this._rebuildWater();
        if (this._isNativeWebGPU() && this._enhancedWebGPU && !this._hybrid.gpu && this._buildingMeshes.length) {
            const atlasSize = QUALITY_PRESETS[this.quality]?.lightmapSize ?? 512;
            this._hybrid.gpu = this._createGpuBake(atlasSize);
        }
    }

    _rebuildHybridLight() {
        if (!this.model || this._buildingMeshes.length === 0) {
            this._clearHybridLight();
            return;
        }
        this._hybrid.gpu?.dispose();
        this._hybrid.gpu = null;
        this._hybrid.inventory = inventoryBuild(this.model);
        this._hybrid.palette = harmonicPalette(this.model);
        this._hybrid.basins = resolveReflectingBasins(this.model, this.model?.recipe);
        tintGlazing(this.materials, this._hybrid.palette, this._hybrid.inventory);
        const atlasSize = QUALITY_PRESETS[this.quality]?.lightmapSize ?? 512;
        const packed = packLightmapUVs(this._buildingMeshes, atlasSize);
        this._hybrid.charts = packed.charts;
        if (this.model?.acoustics) {
            const art = solveAcousticRadiance(this.model);
            this._hybrid.art = this._fields.setArtField(art, packed.charts, Math.min(256, atlasSize));
        }
        const lighting = LIGHTING_PRESETS[this.lightingMode];
        const key = bakeCacheKey(
            this.model,
            this.lightingMode,
            this.quality,
            this._sunInfo.direction,
            this._hybrid.palette,
        );
        let baked = readBakeCache(key);
        if (!baked) {
            baked = bakeCpuIrradiance(this.model, {
                lighting: {
                    hemiSky: this._hexRgb(lighting.hemiSkyColor),
                    hemiGround: this._hexRgb(lighting.hemiGroundColor),
                    hemiIntensity: lighting.hemiIntensity,
                    sunColor: this._hexRgb(lighting.sunColor),
                    sunIntensity: lighting.sunIntensity,
                    bounceColor: this._hexRgb(lighting.bounceColor),
                    bounceIntensity: lighting.bounceIntensity,
                },
                sun: this._sunInfo.direction,
                palette: this._hybrid.palette,
                basins: this._hybrid.basins,
                charts: packed.charts,
                atlasSize,
                glazed: this._hybrid.inventory.glazed,
            });
            baked.chartCount = packed.chartCount;
            storeBake(key, baked);
        }
        this._hybrid.lightmap = baked;
        this._hybrid.baked = true;
        this._bindHybridLightmaps();
        this._rebuildWater();
        if (this._pipeline?.shaftTint?.value?.set && Array.isArray(this._hybrid.palette?.shaft)) {
            const [r, g, b] = this._hybrid.palette.shaft;
            this._pipeline.shaftTint.value.set(r, g, b);
        }
        if (this._isNativeWebGPU() && this._enhancedWebGPU) {
            this._hybrid.gpu = this._createGpuBake(atlasSize);
        }
    }

    _tickGpuBake() {
        const gpu = this._hybrid.gpu;
        if (!gpu || gpu.done || gpu.failed) return;
        // Let initial frames and audio startup settle before progressive GPU baking;
        // on heavy frames, bake at most every other frame.
        if (this._modelFrameCount < 6) return;
        if (this._drawMs > 35 && this._metrics.frameCount % 2 === 1) return;
        gpu.tick();
        const nextTex = gpu.texture || gpu.mapper?.texture;
        if (gpu.done && nextTex) {
            nextTex.channel = 1;
            nextTex.colorSpace = T.LinearSRGBColorSpace;
            this._hybrid.lightmap = { ...this._hybrid.lightmap, texture: nextTex };
            this._bindHybridLightmaps();
        }
    }

    _resolveShadowMapSize(quality) {
        if (this._appleCPU) return 256;
        if (this._software) return 1024;
        const target = QUALITY_PRESETS[quality]?.shadowMapSize ?? 2048;
        const maxTex = this.renderer?.capabilities?.maxTextureSize;
        if (Number.isFinite(maxTex) && maxTex > 0) {
            return Math.min(target, maxTex);
        }
        return target;
    }

    _buildBounceProbes() {
        // Localized PointLight bounce probes intentionally removed (T-04):
        // global indirect bounce is handled cleanly by hemisphereLight + upward bounceLight
        // with zero artificial circular hotspots on walls or floors.
        this._clearBounceProbes();
    }

    _updateSunAndShadowFrustum() {
        const [sx, sy, sz] = this._sunInfo.direction;
        const sb = this.shadowBounds || this.bounds;
        const [cx, cy, cz] = sb.center;
        const r = Math.max(12, sb.radius);

        // Directional light positioned along sun vector outside the building bounds
        const sunDist = r * 2.4;
        this.sunLight.position.set(cx + sx * sunDist, cy + sy * sunDist, cz + sz * sunDist);
        this.sunLight.target.position.set(cx, cy, cz);
        this.sunLight.target.updateMatrixWorld();

        // Tightly fit orthographic shadow camera to building footprint + 4 m margin
        const halfExtent = Math.max(sb.size[0], sb.size[2], sb.size[1]) * 0.5 + 4.0;
        const cam = this.sunLight.shadow.camera;
        cam.left = -halfExtent;
        cam.right = halfExtent;
        cam.top = halfExtent;
        cam.bottom = -halfExtent;
        cam.near = Math.max(0.5, sunDist - r * 1.5);
        cam.far = sunDist + r * 1.6;
        cam.updateProjectionMatrix();

        // Softer solar penumbra with slope-aware bias so grazing limestone stays sealed.
        this._hybrid.slope = estimateShadowSlope(this._buildingMeshes, this._sunInfo.direction);
        const shadow = sunShadowProfile(this.quality, this._hybrid.slope);
        this.sunLight.shadow.bias = shadow.bias;
        this.sunLight.shadow.normalBias = shadow.normalBias;
        this.sunLight.shadow.radius = shadow.radius;

        // Opposing upward warm bounce directional light (illuminates -Y timber soffits & shaded reveals)
        this.bounceLight.position.set(
            cx - sx * r * 0.55,
            cy - Math.max(8, r * 0.78),
            cz - sz * r * 0.55,
        );
        this.bounceLight.target.position.set(cx, cy + 2.0, cz);
        this.bounceLight.target.updateMatrixWorld();

        // Sync sky dome sun vector strictly with directional light
        this._skyUniforms.uSunDir.value.set(sx, sy, sz).normalize();
        this.materials?.setSunDirection?.(this._sunInfo.direction);
        this._csmRig?.updateBounds?.(sb);
    }

    _activeLightingPreset() {
        if (this._solarClock?.enabled && this._nishitaPreset) {
            return this._nishitaPreset;
        }
        return LIGHTING_PRESETS[this.lightingMode];
    }

    _applyLightingPreset() {
        const preset = this._activeLightingPreset();
        this.sunLight.color.setHex(preset.sunColor);
        this.sunLight.intensity = preset.sunIntensity;
        this.sunLight.castShadow = preset.castShadow;

        const fill = fillScaleWhenBaked(this._hybrid.baked && !this._software);
        this.hemisphereLight.color.setHex(preset.hemiSkyColor);
        this.hemisphereLight.groundColor.setHex(preset.hemiGroundColor);
        this.hemisphereLight.intensity = preset.hemiIntensity * fill.hemisphere;

        this.bounceLight.color.setHex(preset.bounceColor);
        this.bounceLight.intensity = preset.bounceIntensity * fill.bounce;
        this._hybrid.water?.setSun(this._sunInfo.direction, preset.sunColor);
        this._instancedFoliage?.setSunDirection?.(this._sunInfo.direction);
        this._syncCaustics();
        this._washLights?.setEnabled(Boolean(preset.architecturalWash), this.lightingMode);
        this._environment?.setLighting(preset, this._sunInfo.direction);
        this.materials?.setSunDirection?.(this._sunInfo.direction);
        this.scene.environmentIntensity = Number.isFinite(preset.envIntensity) ? preset.envIntensity : 0.42;

        this.sunVolume.visible = !this._appleCPU && ['morning', 'golden', 'chiaroscuro', 'nocturne'].includes(this.lightingMode);
        const key = [this.lightingMode, Boolean(preset.nishita), ...this._sunInfo.direction].join('/');
        if (this._skyKey !== key) {
            this._skyKey = key;
            this._daylight?.dispose();
            this._daylight = null;
            this.scene.environment = this.scene.background = null;
        }
        this.sunLight.shadow.needsUpdate = true;
        this.horizonGround.material.color.setHex(preset.horizonGroundColor);
        this.scene.fog = new T.FogExp2(preset.fogColor, preset.fogDensity);

        if (this.renderer) {
            this.renderer.toneMapping = this._software ? T.ACESFilmicToneMapping : T.AgXToneMapping;
            this.renderer.toneMappingExposure = preset.exposure;
        }
    }

    setSolarClock(clockPatch = {}) {
        const next = {
            ...this._solarClock,
            ...(clockPatch || {}),
        };
        next.enabled = Boolean(next.enabled);
        next.latitudeDeg = Number.isFinite(Number(next.latitudeDeg))
            ? clamp(Number(next.latitudeDeg), -60, 60)
            : DEFAULT_SOLAR_CLOCK.latitudeDeg;
        next.dayOfYear = Number.isFinite(Number(next.dayOfYear))
            ? clamp(Math.round(Number(next.dayOfYear)), 1, 365)
            : DEFAULT_SOLAR_CLOCK.dayOfYear;
        next.solarHour = Number.isFinite(Number(next.solarHour))
            ? clamp(Number(next.solarHour), 5, 20)
            : DEFAULT_SOLAR_CLOCK.solarHour;
        this._solarClock = next;

        if (next.enabled) {
            const pos = computeSolarPosition(next.latitudeDeg, next.dayOfYear, next.solarHour);
            this._sunInfo = { azimuthDeg: pos.azimuthDeg, altitudeDeg: pos.altitudeDeg, direction: pos.direction };
            this._nishitaPreset = computeNishitaSunLight(pos.direction, { overcast: this.lightingMode === 'overcast' });
        } else {
            this._nishitaPreset = null;
            this._sunInfo = resolveModelSun(this.model);
        }

        if (this.model) {
            this._rebuildSunVolume();
            this._rebuildHybridLight();
            this._updateSunAndShadowFrustum();
        } else {
            this._skyUniforms.uSunDir.value.set(...this._sunInfo.direction).normalize();
            this.materials?.setSunDirection?.(this._sunInfo.direction);
        }
        this._applyLightingPreset();
        this._pipeline?.dispose();
        this._pipeline = null;
        return this.getSolarClock();
    }

    getSolarClock() {
        const pos = computeSolarPosition(
            this._solarClock.latitudeDeg,
            this._solarClock.dayOfYear,
            this._solarClock.solarHour,
        );
        return {
            ...this._solarClock,
            azimuthDeg: pos.azimuthDeg,
            altitudeDeg: pos.altitudeDeg,
            sunriseHour: pos.sunriseHour,
            sunsetHour: pos.sunsetHour,
            sunKelvin: this._nishitaPreset?.sunKelvin ?? null,
        };
    }

    // --- Diagnostic & Inspection Modes ---

    setRepresentation(paletteId = DEFAULT_REPRESENTATION_ID) {
        const palette = getRepresentationPalette(paletteId);
        const prevStained = this.representation === 'alabaster-stained';
        this.representation = palette.id;
        this.materials.setRepresentation(palette.id);
        this.materials.setSunDirection(this._sunInfo.direction);

        const nextClay = Boolean(palette.clayMode);
        if (nextClay !== this.clayMode) {
            this.clayMode = nextClay;
            const doubleSided = this._usesDoubleSidedShells();
            for (const mesh of this._buildingMeshes) {
                const matKey = mesh.userData?.materialKey || mesh.name;
                mesh.material = this.materials.get(matKey, { clayMode: this.clayMode, doubleSided });
            }
            const causticsOn = !nextClay && this._hybrid.basins.length > 0 && this._isNativeWebGPU() && this._enhancedWebGPU;
            this._hybrid.water?.setCausticsEnabled(causticsOn, nextClay);
            this._hybrid.caustics?.update({ enabled: causticsOn, clayMode: nextClay, basins: this._hybrid.basins });
            this._instancedFoliage?.setClayMode?.(nextClay);
        }

        const nextStained = this.representation === 'alabaster-stained';
        if (this.model && nextStained !== prevStained) {
            this._rebuildSunVolume();
        }
        this._disposeIdleRefine();
        return this.representation;
    }

    getRepresentation() {
        return this.representation;
    }

    setEnvironment(envId = DEFAULT_ENVIRONMENT_ID) {
        this.environmentId = typeof envId === 'string' && envId.trim() ? envId.trim() : DEFAULT_ENVIRONMENT_ID;
        const preset = this._activeLightingPreset();
        if (this.model) {
            if (this._appleCPU) {
                this.environmentGroup.visible = false;
                this.horizonGround.visible = true;
            } else {
                this._environment.setEnvironment(this.environmentId, this.model, preset);
                this._disableEnvironmentShadowCast();
                this.environmentGroup.visible = true;
                this.horizonGround.visible = false;
            }
        }
        this._environment.setLighting(preset, this._sunInfo.direction);
        this._disposeIdleRefine();
        return this.getEnvironment();
    }

    getEnvironment() {
        const st = this._environment?.getState?.();
        if (this.model && st) return st;
        const proposalId = this.model?.recipe?.proposalId || this.model?.proposalId || '';
        return {
            requestedId: this.environmentId,
            activeId: resolveEnvironmentId(this.environmentId, proposalId),
            meshCount: st?.meshCount ?? 0,
            instanceCount: st?.instanceCount ?? 0,
            padBounds: st?.padBounds ?? null,
        };
    }

    setClayMode(enabled) {
        const next = Boolean(enabled);
        if (next === this.clayMode) return this.clayMode;
        const prevStained = this.representation === 'alabaster-stained';
        this.clayMode = next;
        const nextRep = next
            ? 'plaster-clay'
            : (this.materials.getLastNonClayRepresentation?.() || DEFAULT_REPRESENTATION_ID);
        this.representation = nextRep;
        this.materials.setRepresentation(nextRep);
        this.materials.setSunDirection(this._sunInfo.direction);
        const doubleSided = this._usesDoubleSidedShells();
        for (const mesh of this._buildingMeshes) {
            const matKey = mesh.userData?.materialKey || mesh.name;
            mesh.material = this.materials.get(matKey, { clayMode: this.clayMode, doubleSided });
        }
        const causticsOn = !next && this._hybrid.basins.length > 0 && this._isNativeWebGPU() && this._enhancedWebGPU;
        this._hybrid.water?.setCausticsEnabled(causticsOn, next);
        this._hybrid.caustics?.update({ enabled: causticsOn, clayMode: next, basins: this._hybrid.basins });
        this._instancedFoliage?.setClayMode?.(next);
        if (this.model && (this.representation === 'alabaster-stained') !== prevStained) {
            this._rebuildSunVolume();
        }
        this._disposeIdleRefine();
        return this.clayMode;
    }

    getClayMode() {
        return this.clayMode;
    }

    setLightingMode(mode) {
        if (!LIGHTING_PRESETS[mode]) {
            throw Error(`Unsupported lighting mode "${mode}". Expected one of: ${Object.keys(LIGHTING_PRESETS).join(', ')}.`);
        }
        if (mode === this.lightingMode) return mode;
        this.lightingMode = mode;
        this._syncSunInfo();
        if (this.model) {
            this._rebuildSunVolume();
            this._rebuildHybridLight();
            this._updateSunAndShadowFrustum();
        }
        this._applyLightingPreset();
        this._pipeline?.dispose();
        this._pipeline = null;
        return this.lightingMode;
    }

    getLightingMode() {
        return this.lightingMode;
    }

    setQuality(quality) {
        if (!QUALITY_PRESETS[quality]) {
            throw Error(`Unsupported quality tier "${quality}". Expected "low", "default", or "high".`);
        }
        if (quality === this.quality) return quality;
        this.quality = quality;
        const preset = QUALITY_PRESETS[quality];

        const smSize = this._resolveShadowMapSize(quality);
        this.sunLight.shadow.mapSize.set(smSize, smSize);
        this.materials.setAnisotropy(this._software ? 1 : preset.anisotropy);

        if (this.renderer) {
            this.resize(this._width, this._height);
            this._rebuildCsmRig();
            this.sunLight.shadow.needsUpdate = true;
        }
        if (this.model) {
            this._buildBounceProbes();
            this._rebuildHybridLight();
            this._rebuildFoliage();
            this._updateSunAndShadowFrustum();
        }
        this._cymaticSand?.setQuality(quality);
        this._pipeline?.dispose();
        this._pipeline = null;
        return this.quality;
    }

    getQuality() {
        return this.quality;
    }

    setArchitecturalStillMode(enabled) {
        this.architecturalStillMode = Boolean(enabled);
        if (this.architecturalStillMode) {
            this.camera.rotation.x = 0;
        }
        if (this.walker) {
            this.walker.setLevelHorizon(this.architecturalStillMode);
            this._syncCameraFromWalker();
        }
        return this.architecturalStillMode;
    }

    getArchitecturalStillMode() {
        return this.architecturalStillMode;
    }

    setReducedMotion(enabled) {
        this.reducedMotion = Boolean(enabled);
        if (this.walker) {
            this.walker.setReducedMotion(this.reducedMotion);
        }
        this._instancedFoliage?.setReducedMotion?.(this.reducedMotion);
        this._cymaticSand?.setReducedMotion(this.reducedMotion);
        this._pipeline?.dispose();
        this._pipeline = null;
        return this.reducedMotion;
    }

    setRefineOnIdle(enabled) {
        this.refineOnIdle = Boolean(enabled);
        if (!this.refineOnIdle) this._disposeIdleRefine();
        return this.refineOnIdle;
    }

    getRefineOnIdle() {
        return this.refineOnIdle;
    }

    _clearHighlights() {
        for (const child of this.highlightGroup.children) {
            child.geometry?.dispose();
            child.material?.dispose();
        }
        this.highlightGroup.clear();
    }

    setHighlightElement(elementId = null, relatedIds = []) {
        this._clearHighlights();
        const rel = Array.isArray(relatedIds) ? relatedIds.filter((id) => id && id !== elementId) : [];
        this._highlightState = { elementId: elementId || null, relatedIds: rel };
        if (!elementId && rel.length === 0) return this._highlightState;

        const addBoxHighlight = (id, colorHex, opacity) => {
            const groups = this._meshGroupsByElement.get(id);
            let mn = null;
            let mx = null;

            if (groups && groups.length > 0) {
                mn = [Infinity, Infinity, Infinity];
                mx = [-Infinity, -Infinity, -Infinity];
                for (const g of groups) {
                    const lo = g.bounds?.low || g.bounds?.min;
                    const hi = g.bounds?.high || g.bounds?.max;
                    if (!lo || !hi) continue;
                    for (let i = 0; i < 3; i++) {
                        if (lo[i] < mn[i]) mn[i] = lo[i];
                        if (hi[i] > mx[i]) mx[i] = hi[i];
                    }
                }
            } else {
                const el = this.model?.elements?.find((e) => e.id === id);
                if (el?.bounds?.low && el?.bounds?.high) {
                    mn = el.bounds.low;
                    mx = el.bounds.high;
                }
            }

            if (!mn || !mx || !Number.isFinite(mn[0])) return;
            const dx = Math.max(0.05, mx[0] - mn[0]) + 0.025;
            const dy = Math.max(0.05, mx[1] - mn[1]) + 0.025;
            const dz = Math.max(0.05, mx[2] - mn[2]) + 0.025;
            const cx = (mn[0] + mx[0]) * 0.5;
            const cy = (mn[1] + mx[1]) * 0.5;
            const cz = (mn[2] + mx[2]) * 0.5;

            const boxGeo = new T.BoxGeometry(dx, dy, dz);
            const edgesGeo = new T.EdgesGeometry(boxGeo);
            boxGeo.dispose();

            const lineMat = new T.LineBasicMaterial({
                color: colorHex,
                transparent: true,
                opacity,
                depthTest: true,
            });
            const wire = new T.LineSegments(edgesGeo, lineMat);
            wire.position.set(cx, cy, cz);
            wire.renderOrder = 5;
            wire.userData = { elementId: id };
            this.highlightGroup.add(wire);
        };

        if (elementId) addBoxHighlight(elementId, 0xe8a848, 0.92);
        for (const rid of rel) addBoxHighlight(rid, 0x6ec4c8, 0.72);
        return this._highlightState;
    }

    getHighlightState() {
        return {
            elementId: this._highlightState.elementId,
            relatedIds: [...this._highlightState.relatedIds],
            overlayCount: this.highlightGroup.children.length,
        };
    }

    // --- Single-Viewport Translucent Ghost Trace ---

    clearGhostTrace() {
        const children = [...this.ghostGroup.children];
        for (const child of children) {
            if (child.geometry) {
                child.geometry.dispose();
                this._ghostState.disposalCount++;
            }
            if (Array.isArray(child.material)) {
                for (const m of child.material) {
                    if (m) {
                        m.dispose();
                        this._ghostState.disposalCount++;
                    }
                }
            } else if (child.material) {
                child.material.dispose();
                this._ghostState.disposalCount++;
            }
        }
        this.ghostGroup.clear();
        this._ghostState = {
            mode: 'none',
            active: false,
            triangleCount: 0,
            meshCount: 0,
            disposalCount: this._ghostState.disposalCount,
            revisionId: null,
        };
        return this.getGhostState();
    }

    setGhostModel(ghostModel, options = {}) {
        if (this._disposed) return this.getGhostState();
        this.clearGhostTrace();
        const mode = options.mode && options.mode !== 'none' ? options.mode : 'neutral';
        if (!ghostModel || options.mode === 'none') {
            return this.getGhostState();
        }
        const tess =
            options.tess && options.tess.buffers
                ? options.tess
                : tessellateBuildingModel(ghostModel, {
                      quality: 'default',
                      clayMode: false,
                  });

        let triangleCount = 0;
        let meshCount = 0;
        for (const [rawKey, pos] of Object.entries(tess.buffers || {})) {
            if (!pos || pos.length === 0) continue;
            const geo = new T.BufferGeometry();
            geo.setAttribute('position', new T.BufferAttribute(pos, 3));
            const nor = tess.normals?.[rawKey];
            if (nor && nor.length === pos.length) {
                geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
            } else {
                geo.computeVertexNormals();
            }
            geo.computeBoundingSphere();
            geo.computeBoundingBox();

            const shellMat = new T.MeshBasicMaterial({
                color: 0x8ea4b8,
                transparent: true,
                opacity: 0.22,
                depthWrite: false,
                side: T.DoubleSide,
            });
            const shellMesh = new T.Mesh(geo, shellMat);
            shellMesh.name = `ghost-shell:${rawKey}`;
            shellMesh.castShadow = false;
            shellMesh.receiveShadow = false;
            shellMesh.renderOrder = 3;
            this.ghostGroup.add(shellMesh);

            const edgesGeo = new T.EdgesGeometry(geo, 24);
            const lineMat = new T.LineBasicMaterial({
                color: 0xb7cde0,
                transparent: true,
                opacity: 0.42,
                depthWrite: false,
            });
            const wire = new T.LineSegments(edgesGeo, lineMat);
            wire.name = `ghost-wire:${rawKey}`;
            wire.renderOrder = 4;
            this.ghostGroup.add(wire);

            triangleCount += pos.length / 9;
            meshCount += 2;
        }

        this._ghostState = {
            mode,
            active: meshCount > 0,
            triangleCount: Math.round(triangleCount),
            meshCount,
            disposalCount: this._ghostState.disposalCount,
            revisionId: ghostModel.revisionId || null,
        };
        return this.getGhostState();
    }

    getGhostState() {
        return { ...this._ghostState };
    }

    // --- Interactive Acoustic Clap Floor Ripple (1.8 s self-disposing) ---

    triggerClapRipple(pointOrPose = {}, options = {}) {
        if (this._disposed) return null;
        const x = Number.isFinite(pointOrPose?.x)
            ? pointOrPose.x
            : Array.isArray(pointOrPose?.position)
              ? pointOrPose.position[0]
              : this.camera.position.x;
        const z = Number.isFinite(pointOrPose?.z)
            ? pointOrPose.z
            : Array.isArray(pointOrPose?.position)
              ? pointOrPose.position[2]
              : this.camera.position.z;
        const rooms = Array.isArray(this.model?.rooms) ? this.model.rooms : [];
        let floorY = 0;
        if (Number.isFinite(pointOrPose?.floorY)) {
            floorY = pointOrPose.floorY;
        } else {
            const match = rooms.find((r) => {
                const poly = r.polygonXZ;
                if (!Array.isArray(poly) || poly.length < 3) return false;
                let inside = false;
                for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
                    const xi = poly[i][0];
                    const zi = poly[i][1];
                    const xj = poly[j][0];
                    const zj = poly[j][1];
                    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) {
                        inside = !inside;
                    }
                }
                return inside;
            });
            if (match && Number.isFinite(match.floorY)) {
                floorY = match.floorY;
            } else {
                const yVal = Number.isFinite(pointOrPose?.y)
                    ? pointOrPose.y
                    : Array.isArray(pointOrPose?.position)
                      ? pointOrPose.position[1]
                      : 1.6;
                floorY = Math.max(0, yVal - 1.6);
            }
        }

        const geometry = new T.RingGeometry(0.24, 0.34, 48);
        geometry.rotateX(-Math.PI / 2);
        const baseOpacity = 0.78;
        const material = new T.MeshBasicMaterial({
            color: 0xe8c786,
            transparent: true,
            opacity: baseOpacity,
            side: T.DoubleSide,
            depthWrite: false,
        });
        const mesh = new T.Mesh(geometry, material);
        mesh.name = 'cantus-clap-ripple';
        mesh.position.set(x, floorY + 0.04, z);
        mesh.renderOrder = 6;
        this.rippleGroup.add(mesh);

        const ripple = {
            mesh,
            geometry,
            material,
            elapsedSec: 0,
            durationSec: Number.isFinite(options.durationSec) ? Math.max(0.1, options.durationSec) : 1.8,
            baseOpacity,
            maxScale: Number.isFinite(options.maxScale) ? options.maxScale : 11.5,
        };
        this._clapRipples.push(ripple);
        return this.getClapRippleState();
    }

    _tickClapRipples(dtSec) {
        if (!this._clapRipples.length) return;
        const dt = Math.max(0, Number(dtSec) || 0);
        for (let i = this._clapRipples.length - 1; i >= 0; i--) {
            const r = this._clapRipples[i];
            r.elapsedSec += dt;
            if (r.elapsedSec >= r.durationSec) {
                this.rippleGroup.remove(r.mesh);
                r.geometry.dispose();
                r.material.dispose();
                this._clapDisposals++;
                this._clapRipples.splice(i, 1);
            } else {
                const t = r.elapsedSec / r.durationSec;
                const ease = 1 - (1 - t) * (1 - t);
                const scale = 1 + (r.maxScale - 1) * ease;
                r.mesh.scale.set(scale, 1, scale);
                r.material.opacity = r.baseOpacity * Math.pow(1 - t, 1.4);
            }
        }
    }

    clearClapRipples() {
        for (const r of this._clapRipples) {
            this.rippleGroup.remove(r.mesh);
            r.geometry.dispose();
            r.material.dispose();
            this._clapDisposals++;
        }
        this._clapRipples = [];
    }

    getClapRippleState() {
        return {
            activeCount: this._clapRipples.length,
            disposalCount: this._clapDisposals,
            ripples: this._clapRipples.map((r) => ({
                elapsedSec: r.elapsedSec,
                durationSec: r.durationSec,
                scale: r.mesh.scale.x,
                opacity: r.material.opacity,
            })),
        };
    }

    // --- Walker Binding & Camera Poses ---

    bindWalker(walker) {
        this.walker = walker || null;
        if (this.walker) {
            this.walker.setLevelHorizon(this.architecturalStillMode);
            this.walker.setReducedMotion(this.reducedMotion);
            this._syncCameraFromWalker();
        }
        return this.walker;
    }

    getWalker() {
        return this.walker;
    }

    _syncCameraFromWalker() {
        if (!this.walker) return;
        const p = this.walker.getPose();
        this.camera.position.set(p.x, p.y, p.z);
        this.camera.rotation.set(
            this.architecturalStillMode ? 0 : p.pitch,
            p.yaw,
            0,
            'YXZ',
        );
        if (Number.isFinite(p.fov) && p.fov > 10 && p.fov < 140 && this.camera.fov !== p.fov) {
            this.camera.fov = p.fov;
            this.camera.updateProjectionMatrix();
        }
        this.camera.updateMatrixWorld();

        const wt = this.walker.getWalkTarget?.();
        if (wt && wt.active && wt.markerPose) {
            this.walkRing.visible = true;
            this.walkRing.position.set(wt.markerPose.x, wt.markerPose.y, wt.markerPose.z);
        } else {
            this.walkRing.visible = false;
        }
    }

    setCameraPose({ x, y, z, yaw, pitch, fov } = {}) {
        if (Number.isFinite(x)) this.camera.position.x = x;
        if (Number.isFinite(y)) this.camera.position.y = y;
        if (Number.isFinite(z)) this.camera.position.z = z;
        const nextYaw = Number.isFinite(yaw) ? wrapAngle(yaw) : this.camera.rotation.y;
        // Preserve explicit non-zero pitch overrides (e.g. CAM-09 Lantern look-up 1.2847 rad,
        // CRITIC-02/03) even when architecturalStillMode is active.
        let nextPitch;
        if (Number.isFinite(pitch)) {
            nextPitch = clamp(pitch, -Math.PI * 0.47, Math.PI * 0.47);
        } else {
            nextPitch = this.architecturalStillMode ? 0 : this.camera.rotation.x;
        }
        this.camera.rotation.set(nextPitch, nextYaw, 0, 'YXZ');
        if (Number.isFinite(fov) && fov > 10 && fov < 140) {
            this.camera.fov = fov;
            this.camera.updateProjectionMatrix();
        }
        this.camera.updateMatrixWorld();
        return this.getCameraPose();
    }

    goToCamera(cameraId) {
        const cam = this.model?.cameras?.find((c) => c.id === cameraId);
        if (!cam) return { ok: false, pose: this.getCameraPose() };

        if (this.walker) {
            this.walker.jumpToCamera(cameraId);
        }
        this.setCameraPose({
            x: cam.position[0],
            y: cam.position[1],
            z: cam.position[2],
            yaw: cam.yaw,
            pitch: cam.pitch,
            fov: cam.fov,
        });
        return { ok: true, camera: cam, pose: this.getCameraPose() };
    }

    getCameraPose() {
        const walkerPose = this.walker?.getPose?.();
        return {
            x: this.camera.position.x,
            y: this.camera.position.y,
            z: this.camera.position.z,
            yaw: wrapAngle(this.camera.rotation.y),
            pitch: this.camera.rotation.x,
            fov: this.camera.fov,
            roomId: walkerPose?.roomId ?? null,
        };
    }

    // --- Raycasting & Element Picking ---

    raycastScreen(ndcX, ndcY) {
        if (!Number.isFinite(ndcX) || !Number.isFinite(ndcY)) {
            return { hit: false, elementId: null, roomId: null, worldPoint: null };
        }
        this.camera.updateMatrixWorld();
        this._raycaster.setFromCamera(new T.Vector2(ndcX, ndcY), this.camera);

        const hits = this._raycaster.intersectObjects(this._buildingMeshes, false);
        if (hits.length > 0) {
            const first = hits[0];
            const matKey = first.object.userData?.materialKey || first.object.name;
            const triIdx = Number.isFinite(first.faceIndex) ? first.faceIndex : -1;
            const groups = this._meshGroupsByMaterial.get(matKey) || [];
            let matched = null;
            if (triIdx >= 0) {
                for (const g of groups) {
                    if (triIdx >= g.triStart && triIdx < g.triStart + g.triCount) {
                        matched = g;
                        break;
                    }
                }
            }
            return {
                hit: true,
                elementId: matched?.elementId ?? null,
                roomId: matched?.roomId ?? null,
                material: matKey,
                worldPoint: [first.point.x, first.point.y, first.point.z],
                distance: first.distance,
                normal: first.face?.normal
                    ? [first.face.normal.x, first.face.normal.y, first.face.normal.z]
                    : null,
                meshGroup: matched,
            };
        }

        // Fallback to semantic walker ray pick if no tessellated mesh was hit
        if (this.walker) {
            const o = this._raycaster.ray.origin;
            const d = this._raycaster.ray.direction;
            const picked = this.walker.pickElementAtRay([o.x, o.y, o.z], [d.x, d.y, d.z]);
            if (picked) {
                return {
                    hit: true,
                    elementId: picked.elementId || null,
                    roomId: picked.roomId || null,
                    material: picked.material || null,
                    worldPoint: picked.point || null,
                    distance: picked.distance ?? null,
                    normal: null,
                    meshGroup: null,
                };
            }
        }

        return { hit: false, elementId: null, roomId: null, worldPoint: null };
    }

    // --- Interactive Controls (WASD/Arrows, Drag-to-Look, Click-to-Walk, Touch) ---

    _bindInputListeners() {
        if (this._listenersBound || !this.canvas || typeof window === 'undefined') return;
        this._listenersBound = true;

        const onKeyDown = (e) => {
            if (this.canvas?.closest?.('[hidden]') || document.querySelector('dialog[open]')) return;
            if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
            this._keysDown.add(e.code);
        };
        const onKeyUp = (e) => {
            this._keysDown.delete(e.code);
        };
        const onBlur = () => {
            this._keysDown.clear();
            this._dragState = null;
        };

        const onPointerDown = (e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            this._dragState = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                lastX: e.clientX,
                lastY: e.clientY,
                movedPx: 0,
            };
            this.canvas.setPointerCapture?.(e.pointerId);
        };

        const onPointerMove = (e) => {
            if (!this._dragState || this._dragState.pointerId !== e.pointerId) return;
            const dx = e.clientX - this._dragState.lastX;
            const dy = e.clientY - this._dragState.lastY;
            this._dragState.lastX = e.clientX;
            this._dragState.lastY = e.clientY;
            this._dragState.movedPx += Math.hypot(dx, dy);

            if (this.walker) {
                const sensitivity = 0.0042;
                this.walker.step(0, {
                    lookDeltaYaw: -dx * sensitivity,
                    lookDeltaPitch: this.architecturalStillMode ? 0 : -dy * sensitivity,
                });
                this._syncCameraFromWalker();
            }
        };

        const onPointerUp = (e) => {
            if (!this._dragState || this._dragState.pointerId !== e.pointerId) return;
            const wasClick = this._dragState.movedPx < 6;
            this._dragState = null;
            this.canvas.releasePointerCapture?.(e.pointerId);

            if (wasClick && this.walker && this.canvas) {
                const rect = this.canvas.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) {
                    const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
                    const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
                    const pick = this.raycastScreen(ndcX, ndcY);
                    if (pick.hit && pick.worldPoint && pick.normal && pick.normal[1] > 0.65) {
                        this.walker.setWalkTarget(pick.worldPoint[0], pick.worldPoint[2]);
                        this._syncCameraFromWalker();
                    }
                }
            }
        };

        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', onBlur);
        this.canvas.addEventListener('pointerdown', onPointerDown);
        this.canvas.addEventListener('pointermove', onPointerMove);
        this.canvas.addEventListener('pointerup', onPointerUp);
        this.canvas.addEventListener('pointercancel', onPointerUp);

        this._boundHandlers = {
            onKeyDown,
            onKeyUp,
            onBlur,
            onPointerDown,
            onPointerMove,
            onPointerUp,
        };

        if (typeof ResizeObserver !== 'undefined') {
            this._resizeObserver = new ResizeObserver(() => this.resize());
            this._resizeObserver.observe(this.canvas);
        }
    }

    _unbindInputListeners() {
        if (!this._listenersBound) return;
        this._listenersBound = false;
        const h = this._boundHandlers;
        if (typeof window !== 'undefined') {
            window.removeEventListener('keydown', h.onKeyDown);
            window.removeEventListener('keyup', h.onKeyUp);
            window.removeEventListener('blur', h.onBlur);
        }
        if (this.canvas) {
            this.canvas.removeEventListener('pointerdown', h.onPointerDown);
            this.canvas.removeEventListener('pointermove', h.onPointerMove);
            this.canvas.removeEventListener('pointerup', h.onPointerUp);
            this.canvas.removeEventListener('pointercancel', h.onPointerUp);
        }
        this._resizeObserver?.disconnect();
        this._resizeObserver = null;
        this._keysDown.clear();
        this._dragState = null;
    }

    _readKeyboardInput() {
        let forward = 0;
        let right = 0;
        if (this._keysDown.has('KeyW') || this._keysDown.has('ArrowUp')) forward += 1;
        if (this._keysDown.has('KeyS') || this._keysDown.has('ArrowDown')) forward -= 1;
        if (this._keysDown.has('KeyD') || this._keysDown.has('ArrowRight')) right += 1;
        if (this._keysDown.has('KeyA') || this._keysDown.has('ArrowLeft')) right -= 1;
        return { forward, right };
    }

    // --- Sizing, Frame Step, Render Loop & Metrics ---

    resize(width, height) {
        if (this._disposed) return;
        const w = Math.max(1, Math.round(width ?? this.canvas?.clientWidth ?? 1280));
        const h = Math.max(1, Math.round(height ?? this.canvas?.clientHeight ?? 720));
        this._width = w;
        this._height = h;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        if (this.renderer) {
            const preset = QUALITY_PRESETS[this.quality];
            const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
            const softwareWidth = this._appleCPU ? 384 : 576;
            this.renderer.setPixelRatio(this._software ? Math.min(1, softwareWidth / Math.max(w, h)) : Math.min(dpr, preset.maxPixelRatio));
            this.renderer.setSize(w, h, false);
        }
    }

    tick(dtSec, extraInput = {}) {
        if (this._disposed) return null;
        this._tickClapRipples(dtSec);
        if (!this.reducedMotion) {
            this._environment?.update?.(dtSec);
        }
        if (this._cymaticState?.enabled && this._cymaticState?.sandEnabled) {
            this._cymaticSand?.update(dtSec, Math.max(0.35, this._fields?.playbackLevel?.() || 0.5));
        }
        if (this.walker) {
            const kb = this._readKeyboardInput();
            const res = this.walker.step(dtSec, {
                forward: extraInput.forward ?? kb.forward,
                right: extraInput.right ?? kb.right,
                lookDeltaYaw: extraInput.lookDeltaYaw ?? 0,
                lookDeltaPitch: this.architecturalStillMode ? 0 : extraInput.lookDeltaPitch ?? 0,
                musicTimeSec: extraInput.musicTimeSec,
                speed: extraInput.speed,
            });
            this._syncCameraFromWalker();
            return res;
        }
        return null;
    }

    renderFrame() {
        if (this._disposed || this._capturing) return this.getMetrics();
        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (this.renderer) {
            try {
                this._draw(t0);
            } catch (error) {
                this._failRenderer(this.renderer, error.message);
                return this.getMetrics();
            }
            this._metrics.drawCalls = this.renderer.info?.render?.drawCalls ?? this._buildingMeshes.length;
            this._metrics.renderTriangles = this.renderer.info?.render?.triangles ?? this._buildingTriangles;
            // Keep `triangles` equal to canonical BuildingModel mesh count (matching Building.glb 1:1)
            this._metrics.triangles = this._buildingTriangles;
        } else {
            this.camera.updateMatrixWorld();
            this._metrics.drawCalls = this._buildingMeshes.length;
            this._metrics.triangles = this._buildingTriangles;
            this._metrics.renderTriangles = this._buildingTriangles;
        }
        const nowAfter = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const drawElapsed = Math.max(0.01, nowAfter - t0);
        this._drawMs = this._modelFrameCount <= 1 ? drawElapsed : this._drawMs * 0.75 + drawElapsed * 0.25;
        this._modelFrameCount++;
        const elapsed = this._lastFrame && this._rafId !== null ? t0 - this._lastFrame : 0;
        this._lastFrame = t0;
        const dt = elapsed || drawElapsed;
        this._metrics.frameMs = this._metrics.frameCount === 0 ? dt : this._metrics.frameMs * 0.85 + dt * 0.15;
        this._metrics.fps = Math.min(240, 1000 / Math.max(0.5, this._metrics.frameMs));
        this._metrics.frameCount++;
        return this.getMetrics();
    }

    start() {
        if (this._disposed || this._rafId !== null || typeof requestAnimationFrame === 'undefined') return;
        this._keysDown.clear();
        this._lastFrame = 0;
        this._lastTickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const loop = (now) => {
            if (this._disposed || this._rafId === null) return;
            const dt = Math.min(0.1, Math.max(0, (now - this._lastTickMs) / 1000));
            this._lastTickMs = now;
            this.tick(dt, this.readInput?.() ?? {});
            this.renderFrame();
            this._rafId = requestAnimationFrame(loop);
        };
        this._rafId = requestAnimationFrame(loop);
    }

    stop() {
        if (this._rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
            cancelAnimationFrame(this._rafId);
        }
        this._rafId = null;
    }

    getMetrics() {
        return {
            fps: Math.round(this._metrics.fps * 10) / 10,
            frameMs: Math.round(this._metrics.frameMs * 100) / 100,
            drawCalls: this._metrics.drawCalls,
            triangles: this._metrics.triangles,
            renderTriangles: this._metrics.renderTriangles,
            renderer: this.rendererKind,
            fallbackReason: this.fallbackReason,
            overlay: this.overlay,
            gtao: !!this._pipeline && this.quality !== 'low',
            ibl: !!this._daylight,
            shadowMapSize: this._resolveShadowMapSize(this.quality),
            quality: this.quality,
            lightingMode: this.lightingMode,
            clayMode: this.clayMode,
            representation: this.representation,
            environment: this._environment?.getState?.().activeId || 'none',
            environmentRequested: this.environmentId,
            doubleSidedShells: this._usesDoubleSidedShells(),
            architecturalStillMode: this.architecturalStillMode,
            bounceLightCount: this.bounceGroup.children.length,
            bakedGi: Boolean(this._hybrid.baked),
            ssgi: Boolean(this._pipeline?.ssgi),
            godrays: Boolean(this._pipeline?.godrays),
            ssr: Boolean(this._pipeline?.ssr),
            bloom: Boolean(this._pipeline?.bloom),
            taa: Boolean(this._pipeline?.taa),
            smaa: Boolean(this._pipeline?.smaa),
            contactShadows: Boolean(this._pipeline?.contactShadows),
            csmActive: Boolean(this._csmRig?.active),
            washLights: this._washLights?.isEnabled?.() ? this._washLights.lights.length : 0,
            refineOnIdle: Boolean(this.refineOnIdle),
            idleRefineSamples: this._idleRefine?.sampleCount ?? 0,
            foliageInstances: this._instancedFoliage?.instanceCount ?? 0,
            waterBasins: this._hybrid.basins.length,
            lightmapCharts: this._hybrid.lightmap?.chartCount ?? 0,
            artPatches: this._fields.artSummary()?.patchCount ?? 0,
            gpuBake: this._hybrid.gpu ? (this._hybrid.gpu.failed ? 'failed' : this._hybrid.gpu.done ? 'ready' : 'baking') : 'off',
            radiosityMode: this._hybrid.gpu?.mode || 'cpu',
            radiosityBounces: this._hybrid.gpu?.pass ?? 0,
            causticsActive: Boolean(this._hybrid.caustics?.active && !this.clayMode && this._hybrid.basins.length > 0 && this._isNativeWebGPU()),
            pathTracerReady: this.supportsPathTracedStill(),
            solarClockEnabled: Boolean(this._solarClock?.enabled),
            daylightMeanDfPct: this._daylightAudit?.meanDfPct ?? null,
            cymaticsEnabled: Boolean(this._cymaticState?.enabled),
            cymaticSandGrains: this._cymaticSand?.getStats?.().grainCount ?? 0,
            cymaticAlignmentPct: this._cymaticSand?.getAlignmentSummary?.()?.alignmentPct ?? null,
        };
    }

    getState() {
        return {
            quality: this.quality,
            lightingMode: this.lightingMode,
            clayMode: this.clayMode,
            representation: this.representation,
            environment: this.environmentId,
            architecturalStillMode: this.architecturalStillMode,
            reducedMotion: this.reducedMotion,
            sun: { ...this._sunInfo, direction: [...this._sunInfo.direction] },
            highlight: this.getHighlightState(),
            pose: this.getCameraPose(),
            disposed: this._disposed,
        };
    }

    dispose() {
        if (this._disposed) return;
        this._disposed = true;
        this._stillControl?.cancel?.();
        this._stillControl = null;
        this._bvh = null;
        this._bvhClayMode = null;
        this._daylightAudit = null;
        this.stop();
        this._unbindInputListeners();
        this._clearBuildingMeshes();
        this.clearGhostTrace();
        this._clearHighlights();
        this.clearClapRipples();
        this._clearBounceProbes();
        this._clearHybridLight();

        this._clearVolume();
        this.horizonGround.geometry?.dispose();
        this.horizonGround.material?.dispose();
        this.walkRing.geometry?.dispose();
        this.walkRing.material?.dispose();

        if (this.sunLight.shadow.map) {
            this.sunLight.shadow.map.dispose();
            this.sunLight.shadow.map = null;
        }
        this.materials.dispose();
        this._fields?.dispose?.();
        this._cymaticSand?.dispose?.();
        this._environment?.dispose?.();
        this._releaseRenderer();
        this.scene.clear();
        this.model = null;
        this.tess = null;
        this.walker = null;
    }
}

export function createWorldView(canvas = null, options = {}) {
    return new WorldView(canvas, options);
}
