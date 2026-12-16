// Deterministic, allocation-conscious source-domain feature analysis.
export const clamp = (value, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, value));
export const number = (value, fallback) => (Number.isFinite(value) ? value : fallback);
export const EDGES = Object.freeze([90, 180, 360, 720, 1440, 2880, 5760]);
export function bandOf(hz) {
    let band = 0;
    while (band < EDGES.length && hz >= EDGES[band]) band++;
    return band;
}
export const SILENCE = Object.freeze({
    rms: 0,
    centroid: 0,
    fundamental: 0,
    confidence: 0,
    flux: 0,
    entropy: 0,
    coherence: 0,
    sustain: 0,
    consonance: 0,
    onset: 0,
    bpm: 0,
    tempoConfidence: 0,
    dynamicRange: 0,
    transient: 0,
    partials: Object.freeze([]),
    bands: Object.freeze(Array(8).fill(0)),
});

export function roughness(peaks) {
    let total = 0;
    let weight = 0;
    for (let i = 0; i < peaks.length; i++) {
        for (let j = i + 1; j < peaks.length; j++) {
            const a = peaks[i];
            const b = peaks[j];
            const x = (0.24 * Math.abs(a.hz - b.hz)) / (0.0207 * Math.min(a.hz, b.hz) + 18.96);
            const pair = Math.min(a.strength, b.strength);
            total += pair * (Math.exp(-3.5 * x) - Math.exp(-5.75 * x));
            weight += pair;
        }
    }
    return weight > 0 ? clamp((7.0 * total) / weight) : 0;
}

class Spectrum {
    constructor(size) {
        this.size = size;
        this.real = new Float64Array(size);
        this.imag = new Float64Array(size);
        this.window = new Float64Array(size);
        this.reverse = new Uint32Array(size);
        this.cos = new Float64Array(size / 2);
        this.sin = new Float64Array(size / 2);
        this.magnitude = new Float64Array(size / 2);
        let windowSum = 0;
        for (let i = 0; i < size; i++) {
            this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
            windowSum += this.window[i];
            if (i) this.reverse[i] = (this.reverse[i >> 1] >> 1) | ((i & 1) * (size / 2));
        }
        for (let i = 0; i < size / 2; i++) {
            this.cos[i] = Math.cos((-2 * Math.PI * i) / size);
            this.sin[i] = Math.sin((-2 * Math.PI * i) / size);
        }
        this.scale = 2 / windowSum;
    }

    run(samples, end, mean) {
        const { size, window, reverse, real, imag, cos, sin, magnitude, scale } = this;
        const start = end - size;
        imag.fill(0);
        for (let i = 0; i < size; i++) real[reverse[i]] = (samples[start + i] - mean) * window[i];
        for (let span = 2; span <= size; span *= 2) {
            const half = span / 2;
            const stride = size / span;
            for (let offset = 0; offset < size; offset += span) {
                for (let cell = 0; cell < half; cell++) {
                    const a = offset + cell;
                    const b = a + half;
                    const twiddle = cell * stride;
                    const r = real[b] * cos[twiddle] - imag[b] * sin[twiddle];
                    const q = real[b] * sin[twiddle] + imag[b] * cos[twiddle];
                    real[b] = real[a] - r;
                    imag[b] = imag[a] - q;
                    real[a] += r;
                    imag[a] += q;
                }
            }
        }
        magnitude[0] = 0;
        for (let i = 1; i < magnitude.length; i++) {
            magnitude[i] = scale * Math.sqrt(real[i] * real[i] + imag[i] * imag[i]);
        }
        return magnitude;
    }
}

export class SignalAnalyzer {
    constructor(sampleRate) {
        this.rate = clamp(number(sampleRate, 48000), 8000, 192000);
        this.size = 2 ** clamp(Math.round(Math.log2(this.rate * 0.17)), 10, 15);
        this.shortSize = this.size / 4;
        this.long = new Spectrum(this.size);
        this.short = new Spectrum(this.shortSize);
        this.samples = new Float32Array(this.size);
        this.previous = new Float64Array(this.shortSize / 2);
        this.decimation = Math.max(1, Math.floor(this.rate / 11025));
        this.pitchSamples = new Float32Array(Math.floor(this.size / this.decimation));
        this.maxLag = Math.ceil(this.rate / this.decimation / 47);
        this.yin = new Float64Array(this.maxLag + 2);
        this.beats = new Float64Array(121);
        this.onsets = [];
        this.active = false;
        this.lastOnset = -1;
        this.lastTime = -1;
        this.fluxAverage = 0.1;
        this.energyAverage = 0;
        this.peakEnvelope = 0;
        this.last = SILENCE;
    }

    pitch() {
        const { rate, decimation, maxLag, samples, pitchSamples, yin } = this;
        let input = samples.length - pitchSamples.length * decimation;
        for (let i = 0; i < pitchSamples.length; i++) {
            let sum = 0;
            for (let n = 0; n < decimation; n++) sum += samples[input++];
            pitchSamples[i] = sum / decimation;
        }
        const comparison = Math.min(
            pitchSamples.length - maxLag - 2,
            Math.ceil((rate / decimation) * 0.047),
        );
        const start = pitchSamples.length - comparison - maxLag - 1;
        let running = 0;
        yin[0] = 1;
        for (let lag = 1; lag <= maxLag + 1; lag++) {
            let difference = 0;
            for (let i = start; i < start + comparison; i++) {
                const delta = pitchSamples[i] - pitchSamples[i + lag];
                difference += delta * delta;
            }
            running += difference;
            yin[lag] = running > 1e-14 ? (lag * difference) / running : 1;
        }
        const minLag = Math.max(2, Math.floor(rate / decimation / 1800));
        for (let lag = minLag; lag <= maxLag; lag++) {
            if (yin[lag] < 0.19) {
                while (lag < maxLag && yin[lag + 1] < yin[lag]) lag++;
                const left = yin[lag - 1];
                const mid = yin[lag];
                const right = yin[lag + 1];
                const divisor = left + right - 2 * mid;
                const delta = divisor > 1e-9 ? clamp((0.5 * (left - right)) / divisor, -0.5, 0.5) : 0;
                return [rate / decimation / (lag + delta), clamp(1 - mid)];
            }
        }
        return [0, 0];
    }

    period(time) {
        this.onsets = this.onsets.filter((onset) => time - onset <= 12).slice(-32);
        const { onsets, beats } = this;
        if (onsets.length < 5 || time - onsets.at(-1) > 3) return [0, 0];
        beats.fill(0);
        for (let end = 1; end < onsets.length; end++) {
            for (let start = Math.max(0, end - 6); start < end; start++) {
                const span = onsets[end] - onsets[start];
                const intervals = end - start;
                for (let subdivision = 1; subdivision <= 3; subdivision++) {
                    const bpm = (60 * intervals) / (span * subdivision);
                    if (bpm < 60 || bpm > 180) continue;
                    const bin = Math.round(bpm) - 60;
                    const weight = (1 - 0.045 * (intervals - 1)) / subdivision ** 1.25;
                    for (let offset = -2; offset <= 2; offset++) {
                        const cell = bin + offset;
                        if (cell >= 0 && cell < beats.length)
                            beats[cell] += weight * (1 - 0.22 * Math.abs(offset));
                    }
                }
            }
        }
        const value = Math.max(...beats);
        const best = beats.indexOf(value);
        const votes = beats.reduce((sum, current) => sum + current, 0);
        const confidence = clamp(((5 * value) / Math.max(1, votes)) * Math.min(1, onsets.length / 10));
        return value <= 0 || confidence < 0.22 ? [0, 0] : [best + 60, confidence];
    }

    // samples may alias the internal analyser input. It must contain the newest size samples.
    analyze(samples, seconds) {
        if (samples.length < this.size) return SILENCE;
        const time = number(seconds, 0);
        if (time <= this.lastTime) return this.last;
        const dt = this.lastTime >= 0 ? clamp(time - this.lastTime, 0, 0.25) : 1 / 30;
        this.lastTime = time;
        const { rate, size, shortSize, last } = this;
        if (samples !== this.samples) {
            const offset = samples.length - size;
            for (let i = 0; i < size; i++)
                this.samples[i] = clamp(number(samples[offset + i], 0), -4, 4);
        }
        let sum = 0;
        let square = 0;
        let peak = 0;
        for (let i = size - shortSize; i < size; i++) {
            const sample = this.samples[i];
            sum += sample;
            square += sample * sample;
            peak = Math.max(peak, Math.abs(sample));
        }
        const mean = sum / shortSize;
        const rms = Math.sqrt(Math.max(0, square / shortSize - mean * mean));
        this.peakEnvelope = Math.max(rms, this.peakEnvelope * Math.exp(-dt / 2));
        this.energyAverage += (rms - this.energyAverage) * (1 - Math.exp(-dt / 0.28));
        this.active = rms >= (this.active ? 0.00155 : 0.0031);
        if (!this.active) {
            this.previous.fill(0);
            this.fluxAverage *= Math.exp(-dt / 0.2);
            this.last = SILENCE;
            return SILENCE;
        }

        const short = this.short.run(this.samples, size, mean);
        const long = this.long.run(this.samples, size, mean);
        let positive = 0;
        let magnitudeSum = 0;
        for (let i = 1; i < short.length && (i * rate) / shortSize < 12000; i++) {
            const compressed = Math.log1p(30 * short[i]);
            positive += Math.max(0, compressed - this.previous[i]);
            magnitudeSum += compressed;
            this.previous[i] = compressed;
        }
        const flux = clamp(positive / Math.max(0.001, magnitudeSum));
        const onset = Number(
            time - this.lastOnset > 0.085 &&
                rms > 0.008 &&
                flux > Math.max(0.17, this.fluxAverage * 2.05 + 0.055),
        );
        this.fluxAverage += (flux - this.fluxAverage) * (1 - Math.exp(-dt / 0.42));
        if (onset) {
            this.lastOnset = time;
            this.onsets.push(time);
        }

        const hzPerBin = rate / size;
        const bandPowers = Array(8).fill(0);
        const limit = Math.min(long.length - 1, Math.floor(15000 / hzPerBin));
        let total = 0;
        let weighted = 0;
        let logPower = 0;
        const peaks = [];
        for (let i = Math.max(1, Math.ceil(25 / hzPerBin)); i <= limit; i++) {
            const hz = i * hzPerBin;
            const power = long[i] ** 2;
            total += power;
            weighted += power * hz;
            if (power > 0) logPower += power * Math.log(power);
            bandPowers[bandOf(hz)] += power;
            if (long[i] > 0.004 && long[i] >= long[i - 1] && long[i] > long[i + 1]) {
                const slope = long[i - 1] + long[i + 1] - 2 * long[i];
                const offset =
                    slope < 0 ? clamp((0.5 * (long[i - 1] - long[i + 1])) / slope, -0.5, 0.5) : 0;
                peaks.push({ hz: (i + offset) * hzPerBin, strength: long[i] });
            }
        }
        if (total < 1e-12) {
            this.last = SILENCE;
            return SILENCE;
        }

        const [pitch, confidence] = this.pitch();
        const priorPitch = last.fundamental;
        const fundamental =
            pitch > 0 && priorPitch > 0 && Math.abs(Math.log(pitch / priorPitch)) < 0.04
                ? priorPitch + (pitch - priorPitch) * 0.48
                : pitch;
        const partials = [];
        if (fundamental > 0) {
            for (let order = 1; order <= 12; order++) {
                const index = Math.round((fundamental * order) / hzPerBin);
                if (index >= limit) break;
                const observed = Math.max(long[index - 1] ?? 0, long[index] ?? 0, long[index + 1] ?? 0);
                const prior = last.partials[order - 1];
                const strength =
                    prior && priorPitch && Math.abs(Math.log(fundamental / priorPitch)) < 0.04
                        ? prior.strength * 0.34 + observed * 0.66
                        : observed;
                partials.push({ order, hz: fundamental * order, strength: clamp(strength) });
            }
        }
        const [bpm, tempoConfidence] = this.period(time);
        const entropy = clamp((Math.log(total) - logPower / total) / Math.log(limit));
        peaks.sort((a, b) => b.strength - a.strength);
        const steady = confidence * (1 - flux);
        const sustained =
            last.sustain + (steady - last.sustain) * (1 - Math.exp(-dt / (onset ? 0.28 : 0.18)));
        this.last = {
            rms: clamp(rms),
            centroid: weighted / total,
            fundamental,
            confidence,
            flux,
            entropy,
            coherence: clamp(0.7 * steady + 0.3 * (1 - entropy) * (1 - flux)),
            sustain: clamp(sustained),
            consonance: clamp(
                (1 - roughness(peaks.slice(0, 14))) * (0.72 + 0.28 * confidence) * (1 - entropy),
            ),
            onset,
            bpm,
            tempoConfidence,
            partials,
            dynamicRange: clamp(
                (20 * Math.log10(Math.max(1, this.peakEnvelope / Math.max(1e-5, this.energyAverage)))) /
                    36,
            ),
            transient: clamp(flux * 0.7 + Math.max(0, peak / Math.max(rms, 0.001) - 1.5) * 0.13),
            bands: bandPowers.map((power) => Math.sqrt(power / total)),
        };
        return this.last;
    }
}
