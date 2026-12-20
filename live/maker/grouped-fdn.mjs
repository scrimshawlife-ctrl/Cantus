// @ts-check
import { createFoaBinauralDecoder } from './binaural.mjs';

// This function is also serialized into the offline worklet. Keep it closure-free.
function createGroupedFDNCore(rate, config, initial, makeBinaural) {
    const bound = (v, lo, hi) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
    rate = bound(rate, 8000, 192000);
    const groups = config.groups.slice(0, 16);
    const count = groups.length * 4;
    const delays = [], head = new Uint32Array(count);
    const previous = new Float64Array(count), tap = new Float64Array(count);
    const gain = new Float64Array(count), damping = new Float64Array(count);
    const mix = new Float64Array(groups.length), target = mix.slice();
    const groupDir = groups.map((g) => {
        const c = g?.center;
        return Array.isArray(c) && c.length >= 3 && c.every(Number.isFinite) ? [c[0], c[1], c[2]] : null;
    });
    const relY = new Float64Array(groups.length);
    const relZ = new Float64Array(groups.length);
    const relX = new Float64Array(groups.length);
    let local = 0, nextLocal = 0;
    let binaural = false, yaw = 0, nextYaw = 0, pitch = 0, nextPitch = 0;
    const source = bound(config.source, 0, groups.length - 1) | 0;
    const step = 1 - Math.exp(-1 / (rate * 0.028));

    // Read-only opt-in binaural post-stage state (never feeds back into FDN delays)
    let binauralDecoder = null;
    const earlyMask = 32767;
    const earlyRing = new Float32Array(earlyMask + 1);
    let earlyHead = 0;
    /** @type {Array<{ delay: number, w: number, y: number, z: number, x: number, gain: number, lp: number, lpState: number }>} */
    let earlyTaps = [];

    for (let i = 0; i < count; i++) {
        const group = groups[i >> 2];
        const size = bound(group.scale, 0.65, 1.55);
        const length = Math.round(rate * size * [0.0181, 0.0233, 0.0317, 0.0419][i % 4]) | 1;
        delays.push(new Float32Array(length));
        gain[i] = Math.min(0.965, 10 ** (-3 * length / rate / bound(group.rt, 0.12, 5)));
        damping[i] = bound(group.damping, 0.03, 0.48);
    }

    const edges = config.edges.slice(0, 48).map(({ a, b }, index) => ({
        i: 4 * (bound(a, 0, groups.length - 1) | 0) + index % 4,
        j: 4 * (bound(b, 0, groups.length - 1) | 0) + (index + 1) % 4,
        sin: 0, cos: 1, s: 0, c: 1,
    }));

    function update(pose, snap = false) {
        const listener = bound(pose?.listener, 0, groups.length - 1) | 0;
        nextLocal = bound(pose?.local, 0, 0.65);
        if (snap) local = nextLocal;
        for (let g = 0; g < groups.length; g++) {
            target[g] = g === listener ? 1 : 0;
            if (snap) mix[g] = target[g];
        }
        edges.forEach((edge, k) => {
            edge.s = bound(pose?.transfers?.[k], 0, 0.85);
            edge.c = Math.sqrt(1 - edge.s * edge.s);
            if (snap) {
                edge.cos = edge.c;
                edge.sin = edge.s;
            }
        });
        const nextBin = Boolean(pose?.binaural);
        if (nextBin && !binauralDecoder && typeof makeBinaural === 'function') {
            binauralDecoder = makeBinaural(rate);
        }
        binaural = nextBin && binauralDecoder !== null;
        nextYaw = Number.isFinite(pose?.yaw) ? pose.yaw : 0;
        nextPitch = bound(pose?.pitch, -Math.PI * 0.49, Math.PI * 0.49);
        if (snap) {
            yaw = nextYaw;
            pitch = nextPitch;
        }
        const lPos = Array.isArray(pose?.listenerPos) && pose.listenerPos.length >= 3 ? pose.listenerPos : null;
        for (let g = 0; g < groups.length; g++) {
            const c = groupDir[g];
            if (c && lPos) {
                const dx = c[0] - lPos[0], dy = c[1] - lPos[1], dz = c[2] - lPos[2];
                const len = Math.hypot(dx, dy, dz);
                if (len > 1e-4) {
                    relY[g] = -dx / len;
                    relZ[g] = dy / len;
                    relX[g] = -dz / len;
                } else {
                    relY[g] = 0; relZ[g] = 0; relX[g] = 1;
                }
            } else {
                // Deterministic isotropic fallback angle per group
                const ang = (g * 2.399963229728653) % (Math.PI * 2);
                relY[g] = Math.sin(ang);
                relZ[g] = 0;
                relX[g] = Math.cos(ang);
            }
        }
        if (Array.isArray(pose?.earlyTaps)) {
            const nextTaps = [];
            const maxTaps = Math.min(16, pose.earlyTaps.length);
            for (let t = 0; t < maxTaps; t++) {
                const et = pose.earlyTaps[t];
                if (!et) continue;
                const dSamp = Math.max(0, Math.min(earlyMask - 1, Math.round(bound(et.delaySec, 0, 0.25) * rate)));
                const dir = Array.isArray(et.dir) && et.dir.length >= 3 ? et.dir : [0, 0, -1];
                const dLen = Math.hypot(dir[0], dir[1], dir[2]) || 1;
                const ux = dir[0] / dLen, uy = dir[1] / dLen, uz = dir[2] / dLen;
                const gTap = bound(et.gain, 0, 1.2);
                const lp = bound(et.hfRatio, 0.12, 1.0);
                if (gTap > 1e-5) {
                    nextTaps.push({
                        delay: dSamp,
                        w: 1,
                        y: -ux,
                        z: uy,
                        x: -uz,
                        gain: gTap,
                        lp,
                        lpState: 0,
                    });
                }
            }
            earlyTaps = nextTaps;
        }
    }
    update(initial, true);

    // With zero input, use stored delay energy plus sum(damping * previous^2).
    // Jensen bounds each two-tap FIR output by the energy removed from storage.
    // Normalized Hadamard and portal rotations preserve norm. Smoothing matrices
    // by convex combination cannot increase it. Reinjection costs <= .965²
    // times that energy, even while walking. Each original slot is read within one longest delay.
    function process(input, left, right) {
        for (let n = 0; n < left.length; n++) {
            const x = Number.isFinite(input?.[n]) ? bound(input[n], -1, 1) : 0;
            local += step * (nextLocal - local);
            for (let i = 0; i < count; i++) {
                const y = delays[i][head[i]];
                tap[i] = y + damping[i] * (previous[i] - y);
                previous[i] = y;
            }
            let l = 0, r = 0;
            let foaW = 0, foaY = 0, foaZ = 0, foaX = 0;
            for (let g = 0; g < groups.length; g++) {
                const i = g * 4;
                const a = tap[i], b = tap[i + 1], c = tap[i + 2], d = tap[i + 3];
                mix[g] += step * (target[g] - mix[g]);
                l += mix[g] * (a + b - c + d);
                r += mix[g] * (a - b + c + d);
                if (binaural) {
                    // Read-only FOA SN3D/ACN projection of the 4 orthogonal group delay taps:
                    // combines room-directional return with diffuse decorrelated spatial components.
                    const mg = mix[g] * 0.25;
                    const mono = a + b + c + d;
                    const diffY = a - b + c - d;
                    const diffZ = a + b - c - d;
                    const diffX = a - b - c + d;
                    foaW += mg * mono;
                    foaY += mg * (0.45 * mono * relY[g] + 0.55 * diffY);
                    foaZ += mg * (0.45 * mono * relZ[g] + 0.55 * diffZ);
                    foaX += mg * (0.45 * mono * relX[g] + 0.55 * diffX);
                }
                tap[i] = (a + b + c + d) * 0.5;
                tap[i + 1] = (a - b + c - d) * 0.5;
                tap[i + 2] = (a + b - c - d) * 0.5;
                tap[i + 3] = (a - b - c + d) * 0.5;
            }
            for (let k = 0; k < edges.length; k++) {
                const e = edges[k], a = tap[e.i], b = tap[e.j];
                e.sin += step * (e.s - e.sin);
                e.cos += step * (e.c - e.cos);
                tap[e.i] = a * e.cos - b * e.sin;
                tap[e.j] = a * e.sin + b * e.cos;
            }
            for (let i = 0; i < count; i++) {
                const weight = (i >> 2) === source ? 1 : local * mix[i >> 2];
                const drive = weight * x * (i % 4 === 2 ? -0.18 : 0.18);
                const line = delays[i];
                line[head[i]] = bound(drive + gain[i] * tap[i], -4, 4);
                if (++head[i] === line.length) head[i] = 0;
            }
            if (binaural) {
                earlyRing[earlyHead] = x;
                for (let t = 0; t < earlyTaps.length; t++) {
                    const et = earlyTaps[t];
                    const raw = earlyRing[(earlyHead - et.delay) & earlyMask];
                    et.lpState += et.lp * (raw - et.lpState);
                    const s = et.lpState * et.gain;
                    foaW += s * et.w;
                    foaY += s * et.y;
                    foaZ += s * et.z;
                    foaX += s * et.x;
                }
                earlyHead = (earlyHead + 1) & earlyMask;
                yaw += step * (nextYaw - yaw);
                pitch += step * (nextPitch - pitch);
                const pair = binauralDecoder.processSample(foaW, foaY, foaZ, foaX, yaw, pitch);
                left[n] = bound(pair[0], -1, 1);
                right[n] = bound(pair[1], -1, 1);
            } else {
                left[n] = bound(l * 0.5, -1, 1);
                right[n] = bound(r * 0.5, -1, 1);
            }
        }
    }
    function energy() {
        let total = 0;
        for (let i = 0; i < count; i++) {
            total += damping[i] * previous[i] ** 2;
            for (const v of delays[i]) total += v * v;
        }
        return total;
    }
    return { process, update, energy };
}

/**
 * Create a coupled multi-room Grouped FDN with optional opt-in FOA binaural output stage.
 * Default (Stereo) preserves the orthogonal Hadamard + Givens feedback kernel and passive
 * contraction energy bound untouched.
 *
 * @param {number} rate
 * @param {any} config
 * @param {any} initial
 * @param {any} [makeBinaural]
 */
export function createGroupedFDN(rate, config, initial, makeBinaural = createFoaBinauralDecoder) {
    return createGroupedFDNCore(rate, config, initial, makeBinaural);
}

export function workletSource() {
    return `
const makeBinaural = ${createFoaBinauralDecoder.toString()};
const makeFilter = ${createGroupedFDNCore.toString()};
registerProcessor('cantus-cell-field', class extends AudioWorkletProcessor {
    constructor(options) {
        super();
        const { config, pose } = options.processorOptions;
        this.filter = makeFilter(sampleRate, config, pose, makeBinaural);
        this.port.onmessage = ({ data }) => {
            if (data === null) this.filter = null;
            else this.filter?.update(data);
        };
    }
    process(inputs, outputs) {
        if (!this.filter) return false;
        this.filter.process(inputs[0][0], outputs[0][0], outputs[0][1]);
        return true;
    }
});`;
}
