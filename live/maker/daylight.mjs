import * as T from 'three';
import { PMREMGenerator } from 'three/webgpu';

// Same scene-linear sky for direct view and roughness-filtered reflections.
// Lower hemisphere represents warm paving, with a cooler open zenith.
export function daylight(renderer, preset, sun) {
    const width = 512, height = width / 2;
    const data = new Uint16Array(width * height * 4);
    const zenith = new T.Color(...preset.skyZenith);
    const horizon = new T.Color(...preset.skyHorizon);
    const ground = new T.Color(...preset.skyGround);
    const sunColor = new T.Color(...preset.sunDiscColor);
    const rgb = new T.Color();
    const half = T.DataUtils.toHalfFloat;
    for (let y = 0; y < height; y++) {
        const lat = ((y + 0.5) / height - 0.5) * Math.PI;
        const up = Math.sin(lat);
        const base = horizon.clone().lerp(up < 0 ? ground : zenith,
            up < 0 ? T.MathUtils.smoothstep(-up, 0, 0.16) : up ** 0.58);
        for (let x = 0; x < width; x++) {
            const phi = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
            const cosine = Math.max(0, up * sun[1] + Math.cos(lat) * (Math.cos(phi) * sun[0] + Math.sin(phi) * sun[2]));
            const glow = 0.22 * cosine ** 16 + 2 * T.MathUtils.smoothstep(cosine, 0.9985, 0.9996);
            rgb.copy(sunColor).multiplyScalar(preset.sunDiscStrength * glow).add(base);
            const i = (y * width + x) * 4;
            data[i] = half(rgb.r); data[i + 1] = half(rgb.g); data[i + 2] = half(rgb.b); data[i + 3] = half(1);
        }
    }
    const sky = new T.DataTexture(data, width, height, T.RGBAFormat, T.HalfFloatType);
    sky.mapping = T.EquirectangularReflectionMapping;
    sky.magFilter = sky.minFilter = T.LinearFilter;
    sky.needsUpdate = true;
    const generator = new PMREMGenerator(renderer);
    try {
        const target = generator.fromEquirectangular(sky);
        return { sky, environment: target.texture, dispose() { sky.dispose(); target.dispose(); } };
    } catch (error) {
        sky.dispose();
        throw error;
    } finally {
        generator.dispose();
    }
}

// Integrate a sparse volume with depth-tested slices. Each slab is a
// projection of the glazed aperture along -sun, terminating at floor level.
export function clerestoryVolume(model, sun) {
    const group = new T.Group();
    const slices = [], particles = [];
    const layers = 32;
    const ray = new T.Vector3(...sun);
    let seed = 13;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const o of model?.openings ?? []) {
        if (o.kind !== 'clerestory' || o.sealed || !(o.center?.[1] > 0)) continue;
        const center = new T.Vector3(...o.center);
        const u = new T.Vector3(...(o.normal?.[0] ? [0, 0, 1] : [1, 0, 0])).multiplyScalar(o.width);
        const v = new T.Vector3(...(o.normal?.[1] ? [0, 0, 1] : [0, 1, 0])).multiplyScalar(o.height);
        const point = (a, b, t) => {
            const p = center.clone().addScaledVector(u, a).addScaledVector(v, b);
            return p.addScaledVector(ray, -t * p.y / ray.y);
        };
        for (let i = 0; i < layers; i++) {
            const t = (i + 0.5) / layers;
            for (const [a, b] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]) {
                slices.push(...point(a * 0.5, b * 0.5, t).toArray());
            }
        }
        for (let i = 0; i < 110; i++) {
            const p = point(random() - 0.5, random() - 0.5, random());
            const s = 0.003 + 0.008 * random();
            particles.push(p.x - s, p.y, p.z, p.x + s, p.y, p.z + s, p.x, p.y + 2 * s, p.z);
        }
    }
    function add(vertices, opacity) {
        if (!vertices.length) return;
        const geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
        const material = new T.MeshBasicMaterial({
            transparent: true, color: 0xffdfa4, depthWrite: false, side: T.DoubleSide,
            blending: T.AdditiveBlending, opacity, forceSinglePass: true,
        });
        group.add(new T.Mesh(geometry, material));
    }
    add(slices, 0.105 / layers);
    add(particles, 0.45);
    return group;
}
