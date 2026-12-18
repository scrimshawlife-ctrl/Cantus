import { RenderPipeline } from 'three/webgpu';
import { pass, vec4 } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { encodeCanvasBlob } from './canvas-encode.mjs';

// Reconstruct geometric normals from depth to keep one architectural pass.
export function lightPipeline(renderer, scene, camera, studio = false) {
    const pipeline = new RenderPipeline(renderer);
    const geometry = pass(scene, camera);
    const beauty = geometry.getTextureNode();
    const depth = geometry.getTextureNode('depth');
    let effect, filter;
    if (studio) {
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
        pipeline.outputNode = vec4(beauty.rgb.mul(filter.r.mul(0.7).add(0.3)), 1);
    }
    return {
        render: () => pipeline.render(),
        dispose() { pipeline.dispose(); filter?.dispose(); effect.dispose(); geometry.dispose(); },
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
