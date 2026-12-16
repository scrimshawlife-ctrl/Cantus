import * as T from 'three';
import { vertex, surface, floorShader, skyShader, finish } from './shaders.mjs';
import { clamp } from './concert.mjs';

export const viewpoints = {
    threshold: [0, 2.26, -1.8, 0, 0.265],
    crossing: [-1.38, 2.08, -19.2, -0.095, 0.43],
    chapel: [7.98, 1.8, -13.35, 0.96, 0.295],
    rose: [0, 2.1, -37.7, 0, 0.48],
    canopy: [0.27, 1.8, -21.5, 0.07, 1.39],
};
export function view(name) {
    const [x, y, z, yaw, pitch] = viewpoints[name];
    return { x, y, z, yaw, pitch };
}
const colors = {
    ivory: [[0.86, 0.74, 0.585], [1, 0.725, 0.365], [0.26, 0.43, 0.55], 0.54],
    bronze: [[0.38, 0.52, 0.48], [0.95, 0.52, 0.24], [0.24, 0.38, 0.44], 0.11],
    slate: [[0.335, 0.41, 0.51], [0.84, 0.705, 0.46], [0.12, 0.26, 0.41], 0.05],
};
const uniform = (value) => ({ value });
const sceneTarget = () => new T.WebGLRenderTarget(1, 1, { depthBuffer: true, stencilBuffer: false });
export class Nave {
    constructor(canvas) {
        this.canvas = canvas;
        this.renderer = new T.WebGLRenderer({
            canvas,
            alpha: false,
            antialias: false,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: true,
        });
        const r = this.renderer;
        r.info.autoReset = false;
        this.scene = new T.Scene();
        this.final = new T.Scene();
        this.camera = new T.PerspectiveCamera(65, 1, 0.08, 180);
        this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.reflect = sceneTarget();
        this.beauty = sceneTarget();
        this.beauty.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType);
        this.u = {
            beauty: uniform(this.beauty.texture),
            zTex: uniform(this.beauty.depthTexture),
            reflection: uniform(this.reflect.texture),
            viewport: uniform(new T.Vector2(1, 1)),
            inverseProject: uniform(this.camera.projectionMatrixInverse),
            world: uniform(this.camera.matrixWorld),
            stoneColor: uniform(new T.Vector3()),
            trimColor: uniform(new T.Vector3()),
            skyColor: uniform(new T.Vector3()),
            stations: uniform(new Float32Array(9)),
            spans: uniform(new Float32Array(9)),
            diag: uniform(0),
            motion: uniform(0),
            air: uniform(1),
            grain: uniform(1),
            warmth: uniform(0.5),
            activity: uniform(0),
        };
        const make = (parent, geo, vs, fs, params = {}) => {
            const mesh = new T.Mesh(
                geo,
                new T.ShaderMaterial({
                    uniforms: this.u,
                    vertexShader: vs,
                    fragmentShader: fs,
                    side: T.DoubleSide,
                    ...params,
                }),
            );
            mesh.frustumCulled = false;
            parent.add(mesh);
            return mesh;
        };
        this.sky = make(
            this.scene,
            new T.SphereGeometry(125, 24, 12),
            'varying vec3 direction; void main(){direction=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}',
            skyShader,
            { depthWrite: false },
        );
        this.sky.renderOrder = -4;
        this.floor = make(
            this.scene,
            new T.PlaneGeometry(38, 68).rotateX(-Math.PI / 2).translate(0, 0, -24),
            vertex,
            floorShader,
        );
        this.objects = {};
        for (const [role, key] of ['stone', 'trim', 'glass', 'glow', 'dark'].entries()) {
            const g = new T.BufferGeometry();
            const mesh = make(this.scene, g, vertex, surface, {
                uniforms: { ...this.u, role: uniform(role) },
            });
            mesh.visible = false;
            this.objects[key] = mesh;
        }
        make(
            this.final,
            new T.PlaneGeometry(2, 2),
            'varying vec2 tex; void main(){tex=uv; gl_Position=vec4(position.xy,0.,1.);}',
            finish,
            { depthTest: false },
        );
        this.revision = 0;
        this.triangles = 0;
        this.gpu = r.getContext().getExtension('WEBGL_debug_renderer_info');
        this.gpu = this.gpu ? r.getContext().getParameter(this.gpu.UNMASKED_RENDERER_WEBGL) : 'unknown';
        this.lastReflection = '';
        this.scale = 1;
    }
    setGeometry(groups) {
        this.triangles = 0;
        this.revision++;
        for (const [key, mesh] of Object.entries(this.objects)) {
            const coords = groups[key];
            mesh.visible = Boolean(coords?.length);
            if (!mesh.visible) continue;
            this.triangles += coords.length / 9;
            if (mesh.geometry.attributes.position?.array.length === coords.length) {
                const a = mesh.geometry.attributes.position;
                a.array = coords;
                a.needsUpdate = true;
            } else {
                mesh.geometry.dispose();
                mesh.geometry = new T.BufferGeometry();
                mesh.geometry.setAttribute(
                    'position',
                    new T.BufferAttribute(coords, 3).setUsage(T.DynamicDrawUsage),
                );
            }
        }
    }
    draw(c, pose, settings = {}, capture = 0) {
        const camera = this.camera,
            u = this.u,
            r = this.renderer;
        const { profile, material } = c.config;
        const level = ['interactive', 'high', 'cinematic'].indexOf(profile);
        const viewport = u.viewport.value;
        const w = window.innerWidth,
            h = window.innerHeight;
        const scale =
            capture ||
            Math.min(
                devicePixelRatio * [1, 1.25, 1.65][level],
                Math.sqrt([1850000, 3200000, 6500000][level] / (w * h)),
            ) * this.scale;
        const width = Math.max(1, Math.round(w * scale)),
            height = Math.max(1, Math.round(h * scale));
        if (width !== viewport.x || height !== viewport.y || this.profile !== profile) {
            r.setSize(width, height, false);
            viewport.set(width, height);
            this.beauty.setSize(width, height);
            this.reflect.setSize(
                Math.ceil(width * [0.38, 0.55, 0.75][level]),
                Math.ceil(height * [0.38, 0.55, 0.75][level]),
            );
            camera.aspect = width / height;
            camera.fov = clamp(64 / Math.pow(camera.aspect / 1.55, 0.25), 56, 92);
            camera.updateProjectionMatrix();
            this.lastReflection = '';
            this.profile = profile;
        }
        const { x, y, z, pitch, yaw } = pose;
        const [stone, trim, sky, warmth] = colors[material];
        u.stoneColor.value.fromArray(stone);
        u.trimColor.value.fromArray(trim);
        u.skyColor.value.fromArray(sky);
        u.warmth.value = warmth;
        u.motion.value = settings.calm ? 0 : 1;
        u.air.value = settings.steady ? 0.34 : 1;
        u.grain.value = settings.steady ? 0 : 1;
        u.activity.value = settings.steady ? 0 : clamp(c.f.rms * 2.4);
        u.diag.value = settings.modeShapes ? 1 : 0;
        for (const b of c.hall.bays) {
            u.spans.value[b.id] = b.span;
            u.stations.value[b.id] = c.states?.[b.id]?.q || 0;
        }
        r.info.reset();
        const reflectionKey = [x, y, z, pitch, yaw, this.revision, material, settings.modeShapes].join(
            '/',
        );
        if (this.lastReflection !== reflectionKey) {
            camera.position.set(x, -y, z);
            camera.rotation.set(-pitch, yaw, 0, 'YXZ');
            this.floor.visible = false;
            r.setRenderTarget(this.reflect);
            r.render(this.scene, camera);
            this.lastReflection = reflectionKey;
        }
        this.floor.visible = true;
        camera.position.set(x, y, z);
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        r.setRenderTarget(this.beauty);
        r.render(this.scene, camera);
        r.setRenderTarget(null);
        r.render(this.final, this.flat);
    }
}

export class MeshQueue {
    constructor(deliver, onerror) {
        this.serial = 0;
        this.pending = null;
        this.busy = false;
        this.deliver = deliver;
        const url = URL.createObjectURL(new Blob([MESH_WORKER], { type: 'text/javascript' }));
        this.worker = new Worker(url);
        URL.revokeObjectURL(url);
        this.worker.onmessage = ({ data }) => {
            this.busy = false;
            if (data.error) onerror(data.error);
            else if (data.id >= this.minimum) this.deliver(data.geometry);
            if (this.pending) this.send();
        };
        this.worker.onerror = (e) => {
            this.busy = false;
            onerror(e.message || 'Geometry worker unavailable.');
        };
        this.minimum = 0;
    }
    enqueue(c, replace = false) {
        const id = ++this.serial;
        if (replace) this.minimum = id;
        this.pending = { id, bays: c.hall.bays, config: c.config };
        if (!this.busy) this.send();
    }
    send() {
        this.busy = true;
        this.worker.postMessage(this.pending);
        this.pending = null;
    }
}
