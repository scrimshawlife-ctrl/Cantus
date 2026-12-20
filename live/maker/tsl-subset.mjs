// @ts-check
// Minimal named re-export of the exact `three/tsl` symbols needed by
// `webgpu-radiosity.mjs` and `water-surface.mjs`. Using explicit named imports
// lets esbuild tree-shake `three/tsl` instead of bundling the entire namespace.
export {
    Fn,
    uniform,
    storage,
    instanceIndex,
    vec2,
    vec3,
    vec4,
    float,
    sin,
    cos,
    abs,
    min,
    max,
    clamp,
    smoothstep,
    length,
    pow,
    Loop,
    If,
    time,
    positionWorld,
    normalWorld,
    StorageBufferAttribute,
} from 'three/tsl';
