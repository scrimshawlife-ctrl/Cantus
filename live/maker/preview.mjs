import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { materials } from '../atlas/catalog.mjs';
import { limit } from './plate.mjs';
import { SoftwarePreview } from './software-preview.mjs';
import { graphicsContext } from '../webgl.mjs';

export function renderField(canvas, r, p, rows, printing = false) {
    const box = canvas.getBoundingClientRect(),
        scale = printing ? 2 : Math.min(2, devicePixelRatio || 1);
    const w = (canvas.width = Math.round((box.width || 800) * scale)),
        h = (canvas.height = Math.round((box.height || 540) * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: printing });
    ctx.fillStyle = '#0f282e';
    ctx.fillRect(0, 0, w, h);
    const fit = 0.94 * Math.min(w / p.a, h / p.b),
        W = Math.round(fit * p.a),
        H = Math.round(fit * p.b);
    if (W < 2 || H < 2) return;
    const sx = Math.floor((w - W) / 2),
        sy = Math.floor((h - H) / 2);
    const data = ctx.createImageData(W, H);
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const v = r.at(x / (W - 1), y / (H - 1)),
                i = 4 * (y * W + x);
            const s = Math.exp(-((v / 0.073) ** 2)),
                a = limit(v ** 0.8);
            const c = Math.min(1, Math.abs(v * 7 - Math.round(v * 7)) * 24);
            for (let k = 0; k < 3; k++) {
                const rgb = [12, 40, 48][k] + [39, 107, 100][k] * a + 13 * (1 - c);
                data.data[i + k] = Math.round(rgb + ([251, 216, 153][k] - rgb) * s);
            }
            data.data[i + 3] = 255;
        }
    ctx.putImageData(data, sx, sy);
    if (rows)
        for (const k of [0, 1]) {
            ctx.strokeStyle = '#ffffffae';
            ctx.fillStyle = '#13393d';
            ctx.lineWidth = scale;
            ctx.beginPath();
            const path = rows.map((q) => [sx + (0.5 + q.x[k] / 24) * W, sy + q.sample * H]);
            for (const [x, y] of path) ctx.lineTo(x, y);
            ctx.stroke();
            for (const [x, y] of path) {
                ctx.beginPath();
                ctx.arc(x, y, 3.2 * scale, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            }
        }
    const x = sx + p.u * (W - 1),
        y = sy + p.v * (H - 1);
    for (const [radius, color, line] of [
        [6, '#102e35', 4],
        [6, '#fff', 1.5],
        [1, '#fff', 1.5],
    ]) {
        ctx.beginPath();
        ctx.arc(x, y, radius * scale, 0, 2 * Math.PI);
        ctx.strokeStyle = color;
        ctx.lineWidth = line * scale;
        ctx.stroke();
    }
    return (e) => [
        limit((scale * (e.clientX - box.left) - sx) / (W - 1), 0.01, 0.99),
        limit((scale * (e.clientY - box.top) - sy) / (H - 1), 0.01, 0.99),
    ];
}
export class Preview {
    constructor(canvas) {
        const options = { alpha: true, antialias: true, preserveDrawingBuffer: true };
        const context = graphicsContext(canvas, options);
        if (context) {
            const renderer = (this.renderer = new T.WebGLRenderer({ canvas, context, ...options }));
            renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.65));
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = T.PCFShadowMap;
        } else {
            // A canvas bound to a failed GL context cannot switch to 2D.
            if (!canvas.getContext('2d')) {
                const replacement = canvas.cloneNode(false);
                canvas.replaceWith(replacement);
                canvas = replacement;
            }
            this.renderer = new SoftwarePreview(canvas);
        }
        this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 2000);
        const scene = (this.scene = new T.Scene());
        this.object = new T.Group();
        this.outline = new T.Group();
        scene.add(this.object, this.outline);
        const sun = (this.sun = new T.DirectionalLight(0xfff5de, 2.25));
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.bias = -0.00015;
        scene.add(new T.HemisphereLight(0xfff8ed, 0xe7d6c6, 1.7), sun, sun.target);
        const floor = (this.floor = new T.Mesh(
            new T.PlaneGeometry(3000, 3000),
            new T.ShadowMaterial({ opacity: 0.19, color: 0x443c31 }),
        ));
        floor.rotation.x = -Math.PI / 2;
        floor.receiveShadow = true;
        scene.add(floor);
        this.controls = new OrbitControls(this.camera, canvas);
        Object.assign(this.controls, {
            minZoom: 0.25,
            maxZoom: 14,
            maxPolarAngle: Math.PI * 0.49,
            screenSpacePanning: true,
        });
        this.controls.addEventListener('change', () => this.draw());
        this.sizing = new ResizeObserver(() => this.resize());
        this.sizing.observe(canvas);
    }
    draw() {
        if (this.model && this.renderer.domElement.clientWidth)
            this.renderer.render(
                this.renderer instanceof SoftwarePreview ? this.object : this.scene,
                this.camera,
            );
    }
    resize() {
        const canvas = this.renderer.domElement,
            w = canvas.clientWidth,
            h = canvas.clientHeight;
        if (!this.model || !w || !h) return;
        const s = this.radius * 1.04,
            aspect = w / h,
            dx = s * Math.max(1, aspect),
            dy = s * Math.max(1, 1 / aspect);
        Object.assign(this.camera, { left: -dx, right: dx, top: dy, bottom: -dy });
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h, false);
        this.draw();
    }
    reset() {
        this.camera.position
            .copy(this.center)
            .addScaledVector(new T.Vector3(0.95, 0.95, 1.55), this.radius * 2);
        this.camera.zoom = 1;
        // Fit the projected bounding box for the current aspect ratio.
        this.camera.lookAt(this.center);
        this.camera.updateMatrixWorld();
        const { low, high } = this.model.bounds;
        this.resize();
        let extent = 0;
        for (const x of [low[0], high[0]])
            for (const y of [low[1], high[1]])
                for (const z of [low[2], high[2]]) {
                    const p = new T.Vector3(x, y, z).project(this.camera);
                    extent = Math.max(extent, Math.abs(p.x), Math.abs(p.y));
                }
        if (Number.isFinite(extent) && extent > 0) this.camera.zoom = Math.min(4, 0.88 / extent);
        this.controls.target.copy(this.center);
        this.controls.update();
        this.resize();
    }
    set(model, reset = true) {
        this.model = model;
        for (const group of [this.object, this.outline]) {
            for (const q of group.children) {
                q.geometry.dispose();
                q.material.dispose();
            }
            group.clear();
        }
        for (const [key, xyz] of Object.entries(model.buffers)) {
            if (!xyz.length) continue;
            const geo = new T.BufferGeometry();
            geo.setAttribute('position', new T.BufferAttribute(xyz, 3));
            geo.computeVertexNormals();
            const color = new T.Color(materials[key].color);
            const mat = new T.MeshStandardMaterial({
                name: key,
                side: T.DoubleSide,
                color,
                roughness: 0.84,
            });
            const mesh = new T.Mesh(geo, mat);
            mesh.name = key;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            this.object.add(mesh);
            if (this.renderer instanceof SoftwarePreview) continue;
            const outline = new T.LineSegments(
                new T.EdgesGeometry(geo, 32),
                new T.LineBasicMaterial({ color: 0x463a2f, transparent: true, opacity: 0.21 }),
            );
            this.outline.add(outline);
        }
        const { size, low, high } = model.bounds;
        const s = (this.radius = Math.hypot(...size) / 2);
        this.center = new T.Vector3(...low.map((v, i) => (v + high[i]) / 2));
        this.sun.position.copy(this.center).addScaledVector(new T.Vector3(-1.2, 2.7, 1.6), s);
        this.sun.target.position.copy(this.center);
        this.sun.shadow.normalBias = s * 0.0009;
        Object.assign(this.sun.shadow.camera, {
            left: -s,
            right: s,
            top: s,
            bottom: -s,
            near: 0.01,
            far: s * 6,
        });
        this.sun.shadow.camera.updateProjectionMatrix();
        this.floor.position.y = low[1] - 0.01;
        if (reset) this.reset();
        else this.resize();
    }
    cut(on) {
        const top = this.model.bounds.high[1],
            base = this.model.bounds.low[1];
        this.renderer.clippingPlanes = on
            ? [new T.Plane(new T.Vector3(0, -1, 0), base + 0.34 * (top - base))]
            : [];
        this.draw();
    }
    async glb() {
        return new Uint8Array(await new GLTFExporter().parseAsync(this.object, { binary: true }));
    }
}
