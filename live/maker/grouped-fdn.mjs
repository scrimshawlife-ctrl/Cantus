// This function is also serialized into the offline worklet. Keep it closure-free.
export function createGroupedFDN(rate, config, initial) {
    const bound = (v, lo, hi) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
    rate = bound(rate, 8000, 192000);
    const groups = config.groups.slice(0, 16);
    const count = groups.length * 4;
    const delays = [], head = new Uint32Array(count);
    const previous = new Float64Array(count), tap = new Float64Array(count);
    const gain = new Float64Array(count), damping = new Float64Array(count);
    const mix = new Float64Array(groups.length), target = mix.slice();
    let local = 0, nextLocal = 0;
    const source = bound(config.source, 0, groups.length - 1) | 0;
    const step = 1 - Math.exp(-1 / (rate * 0.028));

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
        const listener = bound(pose.listener, 0, groups.length - 1) | 0;
        nextLocal = bound(pose.local, 0, 0.65);
        if (snap) local = nextLocal;
        for (let g = 0; g < groups.length; g++) {
            target[g] = g === listener ? 1 : 0;
            if (snap) mix[g] = target[g];
        }
        edges.forEach((edge, k) => {
            edge.s = bound(pose.transfers?.[k], 0, 0.85);
            edge.c = Math.sqrt(1 - edge.s * edge.s);
            if (snap) {
                edge.cos = edge.c;
                edge.sin = edge.s;
            }
        });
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
            for (let g = 0; g < groups.length; g++) {
                const i = g * 4;
                const a = tap[i], b = tap[i + 1], c = tap[i + 2], d = tap[i + 3];
                mix[g] += step * (target[g] - mix[g]);
                l += mix[g] * (a + b - c + d);
                r += mix[g] * (a - b + c + d);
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
            left[n] = bound(l * 0.5, -1, 1);
            right[n] = bound(r * 0.5, -1, 1);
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

export function workletSource() {
    return `
const makeFilter = ${createGroupedFDN.toString()};
registerProcessor('cantus-cell-field', class extends AudioWorkletProcessor {
    constructor(options) {
        super();
        const { config, pose } = options.processorOptions;
        this.filter = makeFilter(sampleRate, config, pose);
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
