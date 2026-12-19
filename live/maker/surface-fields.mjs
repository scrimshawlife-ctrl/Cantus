// Shared TSL nodes compile to WGSL and GLSL. The fields are illustrative,
// independent of the calibrated impulse response and structural calculations.
import { Vector3 } from 'three';
import { uniform, vec3, uv, normalWorld, positionWorld, positionView, materialNormal, faceDirection } from 'three/tsl';

export function createSurfaceFields() {
    const source = uniform(new Vector3());
    const radiance = uniform(0);
    const relief = uniform(0);
    const level = uniform(0);
    const phase = uniform(0);
    const order = uniform(2);

    // Direct incident energy + first floor image. Finite emitter radius
    // regularizes 1/r², and the cosine term projects flux onto the wall.
    function incident(origin) {
        const ray = origin.sub(positionWorld);
        const d2 = ray.dot(ray).add(0.25);
        return ray.dot(normalWorld).max(0).div(d2.sqrt()).div(d2);
    }
    const image = source.mul(vec3(1, -1, 1));
    const flux = incident(source).add(incident(image).mul(0.55)).mul(level.pow(2).mul(240).add(8));
    const heat = flux.div(flux.add(1));
    const emission = vec3(0.04, 0.48, 0.56).mix(vec3(1.6, 0.42, 0.06), heat)
        .mul(heat.sqrt()).mul(radiance);

    // Antisymmetric square-plate mode in local stone coordinates. Vary
    // integer mode by pitch, displacement by the playback envelope and phase.
    const p = uv().mul(Math.PI / 1.8);
    const a = p.mul(order).cos();
    const b = p.mul(order.add(1)).cos();
    const displacement = a.x.mul(b.y).sub(a.y.mul(b.x));
    const ridge = displacement.abs().smoothstep(0.02, 0.18).oneMinus().mul(relief);
    const height = ridge.mul(level.mul(0.012).add(0.006))
        .add(displacement.mul(relief).mul(phase).mul(level).mul(0.007));
    const dx = positionView.dFdx(), dy = positionView.dFdy();
    const r1 = dy.cross(materialNormal), r2 = materialNormal.cross(dx);
    const det = dx.dot(r1).mul(faceDirection);
    const grad = r1.mul(height.dFdx()).add(r2.mul(height.dFdy()));
    const normal = materialNormal.sub(grad.mul(det.sign()).div(det.abs().max(1e-8))).normalize();

    return {
        bind(material, key) {
            if (['foliage', 'court_earth', 'glazing_clear'].includes(key)) return;
            const stone = key.startsWith('limestone') || key === 'plain_plaster';
            material.emissiveNode = stone ? emission.add(vec3(0.6, 0.39, 0.16).mul(ridge)) : emission;
            if (stone) material.normalNode = normal;
        },
        source(position) { source.value.fromArray(position ?? [0, 1.5, 0]); },
        overlay(mode) {
            radiance.value = Number(mode === 'radiance');
            relief.value = Number(mode === 'chladni');
        },
        playback(seconds, rms, hz) {
            level.value = Number.isFinite(rms) ? Math.min(1, Math.max(0, rms * 4)) : 0;
            order.value = Number.isFinite(hz) ? Math.max(1, Math.min(9, Math.round(Math.sqrt(hz > 0 ? hz / 55 : 4)))) : 2;
            phase.value = Number.isFinite(seconds) ? Math.sin((seconds % 1) * Math.PI * 4) : 0;
        },
        playbackLevel() {
            return level.value;
        },
    };
}
