import { RenderPipeline, Vector3 } from 'three/webgpu';
import { pass, vec4, uniform } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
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

// Reconstruct geometric normals from depth to keep one architectural pass.
// Beauty stays in the pass HalfFloat target. SSGI and godrays run at reduced
// resolution and are added only when the caller enables them.
export function lightPipeline(renderer, scene, camera, studio = false) {
    const options = resolveOptions(studio);
    const pipeline = new RenderPipeline(renderer);
    const geometry = pass(scene, camera);
    const beauty = geometry.getTextureNode();
    const depth = geometry.getTextureNode('depth');
    const spill = uniform(Number.isFinite(options.spill) ? options.spill : 0.42);
    const shaftTint = uniform(toTintVector(options.shaftTint));
    const causticsActive = Boolean(options.caustics && !options.clayMode && !options.studio);
    const causticsStrength = uniform(causticsActive ? (Number.isFinite(options.causticsStrength) ? options.causticsStrength : 0.24) : 0);
    const causticsSunColor = uniform(toTintVector(options.causticsSunColor ?? options.shaftTint, [1, 0.9, 0.72]));
    const causticsSunDir = uniform(toUnitDirection(options.causticsSunDir));
    let effect, filter, gi, giFilter, rays;
    if (options.studio) {
        effect = ssgi(beauty, depth, null, camera);
        effect.sliceCount.value = 4;
        effect.stepCount.value = 12;
        effect.giIntensity.value = 3;
        effect.radius.value = 6;
        const indirect = effect.getGINode().rgb.mul(beauty.rgb);
        pipeline.outputNode = vec4(beauty.rgb.mul(effect.getAONode().r).add(indirect), 1);
    } else {
        effect = ao(depth, null, camera);
        effect.samples.value = 16;
        effect.radius.value = 1.35;
        effect.scale.value = 1.45;
        filter = denoise(effect.getTextureNode(), depth, null, camera);
        filter.radius.value = 4;
        let color = beauty.rgb.mul(filter.r.mul(0.7).add(0.3));
        if (options.ssgi) {
            gi = ssgi(beauty, depth, null, camera);
            gi.resolutionScale = options.quality === 'high' ? 0.55 : 0.4;
            gi.sliceCount.value = options.quality === 'high' ? 2 : 1;
            gi.stepCount.value = options.quality === 'high' ? 10 : 8;
            gi.giIntensity.value = 1.35;
            gi.radius.value = 4.5;
            giFilter = denoise(gi.getGINode(), depth, null, camera);
            giFilter.radius.value = 3;
            color = color.add(giFilter.rgb.mul(beauty.rgb).mul(spill));
        }
        if (options.godrays && options.light) {
            rays = godrays(depth, camera, options.light);
            rays.resolutionScale = 0.45;
            rays.raymarchSteps.value = options.quality === 'high' ? 48 : 32;
            rays.density.value = 0.42;
            rays.maxDensity.value = 0.28;
            color = color.add(rays.rgb.mul(shaftTint).mul(0.55));
        }
        pipeline.outputNode = vec4(color, 1);
    }
    return {
        spill,
        shaftTint,
        causticsStrength,
        causticsSunColor,
        causticsSunDir,
        caustics: causticsActive,
        ssgi: Boolean(options.ssgi || options.studio),
        godrays: Boolean(options.godrays && options.light && !options.studio),
        render: () => pipeline.render(),
        dispose() {
            pipeline.dispose();
            filter?.dispose();
            giFilter?.dispose();
            gi?.dispose();
            rays?.dispose();
            effect.dispose();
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
