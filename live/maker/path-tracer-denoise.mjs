// @ts-check
// 3-Pass WebGPU Compute Edge-Avoiding À-Trous Wavelet Denoiser for Cantus Path Tracer.
//
// Zero Three.js / TSL imports — operates directly on raw WebGPU GPUDevice and flat
// HDR radiance + primary-hit G-buffer storage buffers (`accumBuffer`, `gbufAlbedoDepth`,
// `gbufNormalRough`), running 3 separable-weight 5x5 B3-spline wavelet passes at
// stepSize = 1, 2, 4 with normal, depth-gradient, albedo, and local radiance-variance
// edge-stopping, outputting final AgX tone-mapped + sRGB RGBA8 directly into `outputPixels`.

export const DENOISER_WORKGROUP = Object.freeze([8, 8, 1]);
export const DENOISER_STEP_SIZES = Object.freeze([1, 2, 4]);

const DENOISE_UNIFORM_BYTES = 48; // 3 x vec4 = 48 bytes

const GPU_BUFFER_USAGE = {
    COPY_DST: 0x0008,
    UNIFORM: 0x0040,
    STORAGE: 0x0080,
};

/**
 * Shared WGSL AgX tone mapping (Three.js r187 / Troy Sobotka Rec.2020 inset + outset
 * matrices and 6th-order contrast polynomial) + IEC 61966-2-1 linear-to-sRGB transfer.
 */
export function buildAgxTonemapWgsl() {
    return /* wgsl */ `
fn agx_default_contrast_approx(x: vec3<f32>) -> vec3<f32> {
    let x2 = x * x;
    let x4 = x2 * x2;
    return 15.5 * x4 * x2
        - 40.14 * x4 * x
        + 31.96 * x4
        - 6.868 * x2 * x
        + 0.4298 * x2
        + 0.1191 * x
        - 0.00232;
}

fn agx_tonemap(color_in: vec3<f32>) -> vec3<f32> {
    let linear_srgb_to_rec2020 = mat3x3<f32>(
        vec3<f32>(0.6274, 0.0691, 0.0164),
        vec3<f32>(0.3293, 0.9195, 0.0880),
        vec3<f32>(0.0433, 0.0113, 0.8956),
    );
    let agx_inset = mat3x3<f32>(
        vec3<f32>(0.856627153315983, 0.137318972929847, 0.11189821299995),
        vec3<f32>(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
        vec3<f32>(0.0482516061458583, 0.101439036467562, 0.811302368396859),
    );
    let agx_outset = mat3x3<f32>(
        vec3<f32>(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
        vec3<f32>(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
        vec3<f32>(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405),
    );
    let linear_rec2020_to_srgb = mat3x3<f32>(
        vec3<f32>(1.6605, -0.1246, -0.0182),
        vec3<f32>(-0.5876, 1.1329, -0.1006),
        vec3<f32>(-0.0728, -0.0083, 1.1187),
    );
    let agx_min_ev : f32 = -12.47393;
    let agx_max_ev : f32 = 4.026069;

    var c = max(color_in, vec3<f32>(0.0));
    c = linear_srgb_to_rec2020 * c;
    c = agx_inset * c;
    c = max(c, vec3<f32>(1e-10));
    c = log2(c);
    c = clamp((c - vec3<f32>(agx_min_ev)) / (agx_max_ev - agx_min_ev), vec3<f32>(0.0), vec3<f32>(1.0));
    c = agx_default_contrast_approx(c);
    c = agx_outset * c;
    c = pow(max(vec3<f32>(0.0), c), vec3<f32>(2.2));
    c = linear_rec2020_to_srgb * c;
    return clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linear_to_srgb(c: vec3<f32>) -> vec3<f32> {
    let lo = c * 12.92;
    let hi = 1.055 * pow(max(c, vec3<f32>(1e-6)), vec3<f32>(1.0 / 2.4)) - 0.055;
    return select(hi, lo, c <= vec3<f32>(0.0031308));
}
`;
}

/**
 * WGSL compute kernel for a single pass of the Edge-Avoiding À-Trous Wavelet Denoiser.
 * Uses a 5x5 B3-spline kernel (`[1/16, 1/4, 3/8, 1/4, 1/16]`) at `stepSize` (1, 2, 4)
 * with edge-stopping weights on:
 *   - surface normal dot product (`phi_n`)
 *   - linear depth & local depth gradient (`phi_z`)
 *   - procedural albedo difference (`phi_c`)
 *   - 3x3 local luminance variance (`phi_l`)
 * On the final pass (`isFinalPass != 0u`), applies AgX tone mapping + sRGB encoding
 * and packs RGBA8 directly into `outputPixels`.
 */
export function buildAtrousDenoiserWgsl() {
    return /* wgsl */ `
struct DenoiseParams {
    dims: vec4<u32>,    // x=width, y=height, z=stepSize (1, 2, 4), w=isFinalPass (0 or 1)
    weights: vec4<f32>, // x=phi_n, y=phi_z, z=phi_c, w=phi_l
    tone: vec4<f32>,    // x=exposure, y=sampleCount, z=0, w=0
};

@group(0) @binding(0) var<uniform> params : DenoiseParams;
@group(0) @binding(1) var<storage, read> colorIn : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> gbufAlbedoDepth : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> gbufNormalRough : array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> colorOut : array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> outputPixels : array<u32>;
${buildAgxTonemapWgsl()}
fn luma(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn b3_weight(d: i32) -> f32 {
    let a = abs(d);
    if (a == 0) { return 0.375; }
    if (a == 1) { return 0.25; }
    return 0.0625;
}

fn pixel_index_clamped(px: i32, py: i32, w: i32, h: i32) -> u32 {
    let cx = clamp(px, 0, w - 1);
    let cy = clamp(py, 0, h - 1);
    return u32(cy * w + cx);
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
    let width = params.dims.x;
    let height = params.dims.y;
    if (gid.x >= width || gid.y >= height) { return; }

    let w_i = i32(width);
    let h_i = i32(height);
    let cx = i32(gid.x);
    let cy = i32(gid.y);
    let step_i = max(1, i32(params.dims.z));
    let is_final = params.dims.w;
    let pixel_idx = gid.y * width + gid.x;

    let c_rad = colorIn[pixel_idx].rgb;
    let c_ad = gbufAlbedoDepth[pixel_idx];
    let c_nr = gbufNormalRough[pixel_idx];
    let c_albedo = c_ad.rgb;
    let c_depth = c_ad.w;
    let c_normal = c_nr.xyz;
    let c_rough = clamp(c_nr.w, 0.02, 1.0);
    let is_sky = c_depth > 5000.0;

    var filtered = c_rad;

    if (!is_sky) {
        let phi_n = max(1e-4, params.weights.x);
        let phi_z = max(1e-4, params.weights.y);
        let phi_c = max(1e-4, params.weights.z);
        let phi_l = max(1e-4, params.weights.w);
        let c_luma = luma(c_rad);

        // Local 3x3 luminance variance for SVGF-style radiance edge stopping
        var sum_l = 0.0;
        var sum_l2 = 0.0;
        for (var vy = -1; vy <= 1; vy = vy + 1) {
            for (var vx = -1; vx <= 1; vx = vx + 1) {
                let q_idx = pixel_index_clamped(cx + vx, cy + vy, w_i, h_i);
                let ql = luma(colorIn[q_idx].rgb);
                sum_l = sum_l + ql;
                sum_l2 = sum_l2 + ql * ql;
            }
        }
        let mean_l = sum_l * (1.0 / 9.0);
        let var_l = max(0.0, sum_l2 * (1.0 / 9.0) - mean_l * mean_l);
        // Tighten luminance filter slightly on glossy honed/bronze surfaces to keep crisp reflections
        let gloss_scale = mix(0.45, 1.0, smoothstep(0.08, 0.55, c_rough));
        let sigma_l = max(0.03, phi_l * gloss_scale * (sqrt(var_l) + 0.04));

        // Conservative 1-pixel linear depth gradient (min of left/right to avoid silhouette blowup)
        let z_l = gbufAlbedoDepth[pixel_index_clamped(cx - 1, cy, w_i, h_i)].w;
        let z_r = gbufAlbedoDepth[pixel_index_clamped(cx + 1, cy, w_i, h_i)].w;
        let z_u = gbufAlbedoDepth[pixel_index_clamped(cx, cy - 1, w_i, h_i)].w;
        let z_d = gbufAlbedoDepth[pixel_index_clamped(cx, cy + 1, w_i, h_i)].w;
        let dz_dx = min(abs(z_r - c_depth), abs(c_depth - z_l));
        let dz_dy = min(abs(z_d - c_depth), abs(c_depth - z_u));

        var acc_col = vec3<f32>(0.0);
        var acc_w = 0.0;

        for (var dy = -2; dy <= 2; dy = dy + 1) {
            let ky = b3_weight(dy);
            let qy = cy + dy * step_i;
            if (qy < 0 || qy >= h_i) { continue; }
            for (var dx = -2; dx <= 2; dx = dx + 1) {
                let qx = cx + dx * step_i;
                if (qx < 0 || qx >= w_i) { continue; }
                let k_w = b3_weight(dx) * ky;
                let q_idx = u32(qy * w_i + qx);

                if (dx == 0 && dy == 0) {
                    acc_col = acc_col + c_rad * k_w;
                    acc_w = acc_w + k_w;
                    continue;
                }

                let q_ad = gbufAlbedoDepth[q_idx];
                let q_depth = q_ad.w;
                if (q_depth > 5000.0) { continue; }

                let q_nr = gbufNormalRough[q_idx];
                let q_rad = colorIn[q_idx].rgb;

                // Normal edge-stopping (preserves ashlar bevels, piers, corners)
                let n_diff = max(0.0, 1.0 - dot(c_normal, q_nr.xyz));
                let w_n = exp(-n_diff / phi_n);

                // Linear depth-gradient edge-stopping (preserves silhouette discontinuities)
                let z_tol = max(0.025, dz_dx * f32(abs(dx * step_i)) + dz_dy * f32(abs(dy * step_i)) + c_depth * 0.015);
                let w_z = exp(-abs(c_depth - q_depth) / (phi_z * z_tol));

                // Albedo edge-stopping (preserves mortar joints & material boundaries)
                let a_diff = length(c_albedo - q_ad.rgb);
                let w_c = exp(-a_diff / phi_c);

                // Radiance variance edge-stopping (preserves sharp sun shafts & shadows)
                let l_diff = abs(c_luma - luma(q_rad));
                let w_l = exp(-l_diff / sigma_l);

                let w = k_w * w_n * w_z * w_c * w_l;
                acc_col = acc_col + q_rad * w;
                acc_w = acc_w + w;
            }
        }

        if (acc_w > 1e-6) {
            filtered = acc_col / acc_w;
        }
    }

    colorOut[pixel_idx] = vec4<f32>(filtered, 1.0);

    if (is_final != 0u) {
        let mapped = linear_to_srgb(agx_tonemap(filtered * params.tone.x));
        let r8 = u32(clamp(mapped.r * 255.0 + 0.5, 0.0, 255.0));
        let g8 = u32(clamp(mapped.g * 255.0 + 0.5, 0.0, 255.0));
        let b8 = u32(clamp(mapped.b * 255.0 + 0.5, 0.0, 255.0));
        outputPixels[pixel_idx] = r8 | (g8 << 8u) | (b8 << 16u) | (255u << 24u);
    }
}
`;
}

/**
 * Validate structural integrity of the À-Trous denoiser WGSL shader.
 * @param {string} [wgsl]
 */
export function validateDenoiserWgsl(wgsl = buildAtrousDenoiserWgsl()) {
    const errors = [];
    if (typeof wgsl !== 'string' || wgsl.length < 200) {
        return { ok: false, errors: ['Empty denoiser WGSL shader source'] };
    }
    const requiredTokens = [
        'struct DenoiseParams',
        '@group(0) @binding(0)',
        '@group(0) @binding(1)',
        '@group(0) @binding(2)',
        '@group(0) @binding(3)',
        '@group(0) @binding(4)',
        '@group(0) @binding(5)',
        '@compute @workgroup_size(8, 8, 1)',
        'fn main(',
        'agx_tonemap',
        'linear_to_srgb',
        'b3_weight',
        'gbufAlbedoDepth',
        'gbufNormalRough',
        'outputPixels',
    ];
    for (const tok of requiredTokens) {
        if (!wgsl.includes(tok)) errors.push(`Missing denoiser WGSL token: ${tok}`);
    }
    let depth = 0;
    for (let i = 0; i < wgsl.length; i++) {
        if (wgsl[i] === '{') depth++;
        else if (wgsl[i] === '}') depth--;
        if (depth < 0) {
            errors.push('Unbalanced closing brace in denoiser WGSL');
            break;
        }
    }
    if (depth !== 0) errors.push(`Unbalanced braces in denoiser WGSL (depth=${depth})`);
    return { ok: errors.length === 0, errors };
}

/**
 * Pack DenoiseParams uniform buffer (48 bytes = 3 x vec4).
 * @param {number} width
 * @param {number} height
 * @param {number} stepSize
 * @param {boolean} isFinalPass
 * @param {{ phiN: number, phiZ: number, phiC: number, phiL: number, exposure: number, sampleCount: number }} cfg
 */
function packDenoiseParams(width, height, stepSize, isFinalPass, cfg) {
    const buf = new ArrayBuffer(DENOISE_UNIFORM_BYTES);
    const u32 = new Uint32Array(buf);
    const f32 = new Float32Array(buf);

    u32[0] = width;
    u32[1] = height;
    u32[2] = stepSize;
    u32[3] = isFinalPass ? 1 : 0;

    f32[4] = cfg.phiN;
    f32[5] = cfg.phiZ;
    f32[6] = cfg.phiC;
    f32[7] = cfg.phiL;

    f32[8] = cfg.exposure;
    f32[9] = cfg.sampleCount;
    f32[10] = 0;
    f32[11] = 0;

    return buf;
}

/**
 * Create a 3-pass WebGPU Compute Edge-Avoiding À-Trous Wavelet Denoiser over a raw `GPUDevice`.
 * Runs step sizes 1, 2, 4 in a single command encoder with dedicated per-pass uniform buffers
 * and writes final AgX tone-mapped + sRGB RGBA8 directly into `outputBuffer`.
 *
 * @param {any} device - Native WebGPU GPUDevice
 * @param {number} width
 * @param {number} height
 * @param {{ phiN?: number, phiZ?: number, phiC?: number, phiL?: number }} [defaults]
 */
export function createAtrousDenoiser(device, width, height, defaults = {}) {
    if (
        !device ||
        typeof device.createBuffer !== 'function' ||
        typeof device.createShaderModule !== 'function' ||
        typeof device.createComputePipeline !== 'function' ||
        typeof device.createBindGroup !== 'function'
    ) {
        throw Error('createAtrousDenoiser requires a native WebGPU GPUDevice.');
    }

    const w = Math.max(16, Math.floor(width));
    const h = Math.max(16, Math.floor(height));
    const pixelCount = w * h;
    const hdrBytes = pixelCount * 16;

    const baseWeights = {
        phiN: Number.isFinite(defaults.phiN) ? defaults.phiN : 0.08,
        phiZ: Number.isFinite(defaults.phiZ) ? defaults.phiZ : 1.25,
        phiC: Number.isFinite(defaults.phiC) ? defaults.phiC : 0.12,
        phiL: Number.isFinite(defaults.phiL) ? defaults.phiL : 1.85,
    };

    /** @type {any[]} */
    const allocatedBuffers = [];
    const makeBuf = (size, usage, label) => {
        const aligned = Math.max(16, Math.ceil(size / 16) * 16);
        const buf = device.createBuffer({ size: aligned, usage, label });
        allocatedBuffers.push(buf);
        return buf;
    };

    const wgsl = buildAtrousDenoiserWgsl();
    const shaderModule = device.createShaderModule({ code: wgsl, label: 'cantus-atrous-denoiser-wgsl' });
    const pipeline = device.createComputePipeline({
        label: 'cantus-atrous-denoiser-pipeline',
        layout: 'auto',
        compute: { module: shaderModule, entryPoint: 'main' },
    });

    const pingBuffer = makeBuf(hdrBytes, GPU_BUFFER_USAGE.STORAGE, 'pt-denoise-ping');
    const pongBuffer = makeBuf(hdrBytes, GPU_BUFFER_USAGE.STORAGE, 'pt-denoise-pong');
    const uniformBuffers = DENOISER_STEP_SIZES.map((step) =>
        makeBuf(
            DENOISE_UNIFORM_BYTES,
            GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
            `pt-denoise-u-s${step}`,
        ),
    );

    const layout = pipeline.getBindGroupLayout(0);
    const makePassBindGroup = (uBuf, inBuf, gbufAD, gbufNR, outBuf, outputPixelsBuf, label) =>
        device.createBindGroup({
            label,
            layout,
            entries: [
                { binding: 0, resource: { buffer: uBuf } },
                { binding: 1, resource: { buffer: inBuf } },
                { binding: 2, resource: { buffer: gbufAD } },
                { binding: 3, resource: { buffer: gbufNR } },
                { binding: 4, resource: { buffer: outBuf } },
                { binding: 5, resource: { buffer: outputPixelsBuf } },
            ],
        });

    /** @type {WeakMap<object, { gbufAD: any, gbufNR: any, outputBuffer: any, groups: any[] }>} */
    const cachedPassSets = new WeakMap();
    const wgX = Math.ceil(w / DENOISER_WORKGROUP[0]);
    const wgY = Math.ceil(h / DENOISER_WORKGROUP[1]);

    let disposed = false;
    let disposedBufferCount = 0;

    return {
        width: w,
        height: h,
        wgsl,
        stepSizes: DENOISER_STEP_SIZES,
        get disposed() { return disposed; },
        get bufferCount() { return allocatedBuffers.length; },
        get disposedBufferCount() { return disposedBufferCount; },

        /**
         * Encode the 3-pass Edge-Avoiding À-Trous wavelet filter into `encoder`.
         * Final pass writes AgX tone-mapped + sRGB RGBA8 directly into `outputBuffer`.
         *
         * @param {any} encoder - GPUCommandEncoder
         * @param {any} accumBuffer - Source HDR radiance storage buffer (`vec4<f32>`)
         * @param {any} gbufAlbedoDepth - Primary-hit albedo + linearDepth (`vec4<f32>`)
         * @param {any} gbufNormalRough - Primary-hit normal + roughness (`vec4<f32>`)
         * @param {any} outputBuffer - Destination packed RGBA8 storage buffer (`u32`)
         * @param {{ exposure?: number, sampleCount?: number, phiN?: number, phiZ?: number, phiC?: number, phiL?: number }} [runOpts]
         */
        run(encoder, accumBuffer, gbufAlbedoDepth, gbufNormalRough, outputBuffer, runOpts = {}) {
            if (disposed) throw Error('À-Trous denoiser is already disposed.');
            const cfg = {
                phiN: Number.isFinite(runOpts.phiN) ? runOpts.phiN : baseWeights.phiN,
                phiZ: Number.isFinite(runOpts.phiZ) ? runOpts.phiZ : baseWeights.phiZ,
                phiC: Number.isFinite(runOpts.phiC) ? runOpts.phiC : baseWeights.phiC,
                phiL: Number.isFinite(runOpts.phiL) ? runOpts.phiL : baseWeights.phiL,
                exposure: Number.isFinite(runOpts.exposure) ? runOpts.exposure : 1.08,
                sampleCount: Math.max(1, Math.floor(runOpts.sampleCount ?? 2)),
            };

            for (let i = 0; i < DENOISER_STEP_SIZES.length; i++) {
                const isFinal = i === DENOISER_STEP_SIZES.length - 1;
                device.queue.writeBuffer(
                    uniformBuffers[i],
                    0,
                    packDenoiseParams(w, h, DENOISER_STEP_SIZES[i], isFinal, cfg),
                );
            }

            let entry = cachedPassSets.get(accumBuffer);
            if (
                !entry ||
                entry.gbufAD !== gbufAlbedoDepth ||
                entry.gbufNR !== gbufNormalRough ||
                entry.outputBuffer !== outputBuffer
            ) {
                entry = {
                    gbufAD: gbufAlbedoDepth,
                    gbufNR: gbufNormalRough,
                    outputBuffer,
                    groups: [
                        makePassBindGroup(
                            uniformBuffers[0],
                            accumBuffer,
                            gbufAlbedoDepth,
                            gbufNormalRough,
                            pingBuffer,
                            outputBuffer,
                            'pt-denoise-bg-s1',
                        ),
                        makePassBindGroup(
                            uniformBuffers[1],
                            pingBuffer,
                            gbufAlbedoDepth,
                            gbufNormalRough,
                            pongBuffer,
                            outputBuffer,
                            'pt-denoise-bg-s2',
                        ),
                        makePassBindGroup(
                            uniformBuffers[2],
                            pongBuffer,
                            gbufAlbedoDepth,
                            gbufNormalRough,
                            pingBuffer,
                            outputBuffer,
                            'pt-denoise-bg-s4',
                        ),
                    ],
                };
                cachedPassSets.set(accumBuffer, entry);
            }

            for (let i = 0; i < entry.groups.length; i++) {
                const pass = encoder.beginComputePass();
                pass.setPipeline(pipeline);
                pass.setBindGroup(0, entry.groups[i]);
                pass.dispatchWorkgroups(wgX, wgY, 1);
                pass.end();
            }
        },

        dispose() {
            if (disposed) return;
            disposed = true;
            for (const buf of allocatedBuffers) {
                if (buf && typeof buf.destroy === 'function') {
                    buf.destroy();
                    disposedBufferCount++;
                }
            }
        },
    };
}
