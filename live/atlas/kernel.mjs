import { bands, clamp, rand32 } from './catalog.mjs';
import { step } from './decay.mjs';
import { octave } from './octave.mjs';
// Generate a linear-phase complementary octave bank for early arrivals and a seeded
// two-channel, energy-normalized diffuse late impulse. No source material is baked in.
function crossover(rate, f, n) {
    const k = new Float64Array(2 * n + 1);
    let sum = 0;
    for (let i = -n; i <= n; i++) {
        const x = (2 * Math.PI * f) / rate;
        k[i + n] =
            (i ? Math.sin(x * i) / (Math.PI * i) : x / Math.PI) *
            (0.5 + 0.5 * Math.cos((Math.PI * i) / n));
        sum += k[i + n];
    }
    return k.map((x) => x / sum);
}
const filter = (v, rate, cut) => {
    const c = 1 - Math.exp((-2 * Math.PI * cut) / rate);
    let a = 0,
        b = 0;
    for (let i = 0; i < v.length; i++) {
        a += c * (v[i] - a);
        b += c * (a - b);
        v[i] = b;
    }
    a = b = 0;
    for (let i = v.length - 1; i >= 0; i--) {
        a += c * (v[i] - a);
        b += c * (a - b);
        v[i] = b;
    }
};
export function impulse(sim, yaw, rate = 48000, wet = 0.68, reference = null, seed = 846) {
    // Long cathedral tails need enough decay for a usable octave-band noise floor.
    // Preserve the published York benchmark's render window.
    const cap =
        sim.site && sim.site !== 'york'
            ? Math.min(16, Math.max(6.4, ...sim.response.map((x) => 1.12 * (x.t30 || x.t20 || 0))))
            : 6.4;
    const length = Math.min(cap, Math.max(0.34, ...sim.response.map((x) => x.tail.length * step)));
    const n = Math.round(0.006 * rate),
        size = Math.ceil(rate * length) + 2 * n;
    const cross = bands.slice(0, -1).map((f) => crossover(rate, f * Math.SQRT2, n));
    const channels = [];
    for (const ear of [-1, 1]) {
        const out = new Float32Array(size);
        for (const e of sim.route.events.slice(0, 80)) {
            const p = clamp((e.arrival[0] * Math.cos(yaw) - e.arrival[2] * Math.sin(yaw)) * ear, -1, 1);
            const t = Math.round((e.delay - 0.00031 * p) * rate),
                gain = e.type === 'direct' ? 1 : wet;
            const g = e.gains.map(
                (v, k) => (gain * v * (1 + 0.12 * p)) / (1 + Math.max(-p, 0) * (bands[k] / 2800)),
            );
            const center = t + n;
            if (center >= 0 && center < out.length) out[center] += g[5];
            for (let j = 0; j < 5; j++) {
                const kernel = cross[j],
                    delta = g[j] - g[j + 1];
                for (let i = Math.max(0, -t); i < kernel.length && i + t < out.length; i++)
                    out[i + t] += kernel[i] * delta;
            }
        }
        const lr = 16000,
            m = Math.ceil(length * lr),
            diffuse = new Float32Array(m);
        for (let band = 0; band < 6; band++) {
            const tail = sim.response[band].tail,
                random = rand32(seed + band * 713 + ear * 359);
            const noise = octave(
                Float32Array.from({ length: m }, () => random() - 0.5),
                lr,
                bands[band],
            );
            let square = 0;
            for (let i = 0; i < m; i++) square += noise[i] ** 2;
            // A unit broadband impulse deposits only the fractional octave bandwidth in
            // each band. Account for interpolation from the lower-rate diffuse process.
            const bw = bands[band] / Math.SQRT2,
                x = (Math.PI * bands[band]) / lr;
            const interp = Math.pow(Math.sin(x) / x, 2);
            const scale =
                (wet *
                    Math.sqrt(
                        (m / (Math.max(square, 1e-16) * step * lr)) * ((2 * bw) / rate) * (lr / rate),
                    )) /
                interp;
            for (let i = 0; i < m; i++) {
                const q = i / (step * lr),
                    j = q | 0;
                if (j >= tail.length) break;
                diffuse[i] +=
                    noise[i] * scale * Math.sqrt((1 - q + j) * tail[j] + (q - j) * (tail[j + 1] || 0));
            }
        }
        for (let i = 0; i < size - n; i++) {
            const t = (i * lr) / rate,
                j = Math.floor(t);
            out[i + n] += (diffuse[j] || 0) * (1 + j - t) + (diffuse[j + 1] || 0) * (t - j);
        }
        // Optional, only after a coarse/fine check. Preserve the geometric path above
        // the supported low band. Match energy, never claim absolute pressure.
        if (reference?.qualified && reference.overlap >= 24) {
            const low = out.slice(),
                q = new Float32Array(size),
                wave = reference.fine;
            const trim = Math.min(100, reference.overlap * 0.66);
            filter(low, rate, trim);
            const stop = Math.min(size - n, Math.floor(rate * wave.seconds));
            for (let i = 0; i < stop; i++) {
                const a = i / (wave.dt * rate),
                    j = Math.floor(a);
                q[i + n] = (wave.signal[j] || 0) * (1 + j - a) + (wave.signal[j + 1] || 0) * (a - j);
            }
            filter(q, rate, trim);
            let energyQ = 0,
                energyL = 0;
            for (let i = 0; i < stop; i++) {
                energyL += low[i] ** 2;
                energyQ += q[i] ** 2;
            }
            const ratio = Math.min(12, Math.sqrt(energyL / (energyQ || 1)));
            for (let i = 0; i < stop; i++)
                out[i] += clamp((stop - i) / (0.16 * rate)) * (q[i] * ratio - low[i]);
        }
        for (let i = 0; i < size; i++) out[i] *= clamp((size - i) / (0.08 * rate));
        channels.push(out);
    }
    return {
        channels,
        rate,
        length,
        latency: n / rate,
        usedWave: Boolean(reference?.qualified && reference.overlap >= 24),
    };
}
// Swap complete convolution paths at the existing Cantus limiter input.
export function install(engine, kernel) {
    const { ctx, graph } = engine;
    if (!graph) return;
    const old = graph.branch,
        t = ctx.currentTime,
        entry = graph.entry;
    graph.classic.gain.cancelScheduledValues(t);
    graph.classic.gain.setTargetAtTime(kernel ? 0 : 1, t, 0.012);
    if (kernel) {
        const { channels, rate } = kernel,
            buffer = ctx.createBuffer(channels.length, channels[0].length, rate);
        channels.forEach((x, i) => buffer.copyToChannel(x, i));
        const conv = ctx.createConvolver(),
            gain = ctx.createGain(),
            mono = ctx.createGain();
        mono.channelCount = 1;
        mono.channelCountMode = 'explicit';
        conv.normalize = false;
        conv.buffer = buffer;
        gain.gain.setValueAtTime(0, t);
        entry.connect(mono).connect(conv).connect(gain).connect(graph.bus);
        gain.gain.linearRampToValueAtTime(1, t + 0.09);
        graph.branch = { conv, gain, mono };
    } else graph.branch = null;
    if (old) {
        old.gain.gain.cancelScheduledValues(t);
        old.gain.gain.setTargetAtTime(0, t, 0.022);
        setTimeout(() => {
            entry.disconnect(old.mono);
            old.mono.disconnect();
            old.conv.disconnect();
            old.gain.disconnect();
        }, 152);
    }
}
