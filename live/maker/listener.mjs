// @ts-check
import { renderDemonstration } from '../audio.mjs';
import { createClapTransientBuffer, createTestImpulseBuffer, liveCellLosses, locateAcousticCell } from './acoustics.mjs';
import { createGroupedFDN, workletSource } from './grouped-fdn.mjs';
import { pcmChannels } from './pcm.mjs';

const modules = new WeakMap();
const finite = (n, fallback = 0) => Number.isFinite(n) ? n : fallback;
const clip = (n, a, b) => Math.max(a, Math.min(b, finite(n)));

export function roomNetwork(model) {
    const all = model?.acoustics?.cells ?? [];
    if (!all.length) return { groups: [{ scale: 1, rt: 1, damping: 0.2 }], source: 0, edges: [] };
    const origin = locateAcousticCell(model, model.acoustics.sourceDefault).index;
    const losses = liveCellLosses(model);
    const cellIndices = all.slice(0, all.length > 16 ? 15 : 16).map((_, i) => i);
    if (origin >= cellIndices.length) cellIndices[cellIndices.length - 1] = origin;
    const source = cellIndices.indexOf(origin);
    const cells = cellIndices.map(i => all[i]);
    const cellCenter = (cell) => {
        const b = cell?.boundsXZ || [0, 0, 0, 0];
        const y0 = Number.isFinite(cell?.floorY) ? cell.floorY : 0;
        const y1 = Number.isFinite(cell?.ceilingY) ? cell.ceilingY : y0 + 3.2;
        return [0.5 * (b[0] + b[1]), 0.5 * (y0 + y1), 0.5 * (b[2] + b[3])];
    };
    const groups = cellIndices.map((i, idx) => ({ ...losses[i], center: cellCenter(cells[idx]) }));
    if (all.length > 16) {
        // Keep the source. Omitted cells share a diffuse return driven only
        // by the local response, with no invented portal to a retained room.
        const extra = losses.filter((_, i) => !cellIndices.includes(i));
        const mean = key => extra.reduce((sum, g) => sum + g[key] / extra.length, 0);
        groups.push({ scale: mean('scale'), rt: mean('rt'), damping: mean('damping'), center: [0, 1.6, 0] });
    }
    const ids = new Map(cells.map((cell, i) => [cell.id, i]));
    const closed = new Set((model.openings || []).filter(o => o.sealed).map(o => o.id));
    const edges = [];
    for (const p of model.acoustics.portals || []) {
        const a = ids.get(p.cellA), b = ids.get(p.cellB);
        if (a == null || b == null || a === b || closed.has(p.openingId)) continue;
        // Diffuse exchange rate cA/4V over a nominal 30 ms bounce. A symmetric
        // pair acts on pressure amplitudes, so use the square root of energy.
        const volume = Math.sqrt(cells[a].volumeM3 * cells[b].volumeM3);
        const k = 343 * p.areaM2 * clip(p.transmission ?? 1, 0, 1) / (4 * Math.max(8, volume));
        edges.push({ a, b, id: p.openingId, transfer: Math.sqrt(clip(1 - Math.exp(-0.03 * k), 0, 0.72)) });
        if (edges.length === 48) break;
    }
    return { groups, source, edges, cellIndices };
}

export function listenerPose(model, config, pose = null, response = null, options = {}) {
    const s = response?.source?.position ?? model?.acoustics?.sourceDefault ?? [0, 1.5, 0];
    const l = response?.listener?.position ?? model?.acoustics?.listenerDefault ?? [0, 1.6, 4];
    const pos = ['x', 'y', 'z'].map((key, i) => clip(finite(pose?.[key] ?? pose?.[i], l[i]), -10000, 10000));
    const [x, y, z] = pos.map((p, i) => clip(s[i], -10000, 10000) - p);
    const yaw = finite(pose?.yaw), pitch = finite(pose?.pitch);
    const fwd = -Math.sin(yaw) * x - Math.cos(yaw) * z;
    const direction = [
        Math.cos(yaw) * x - Math.sin(yaw) * z,
        Math.cos(pitch) * y - Math.sin(pitch) * fwd,
        -Math.cos(pitch) * fwd - Math.sin(pitch) * y,
    ];
    const distance = Math.hypot(x, y, z);
    if (distance < 0.001) direction[2] = -1;
    const loc = model ? locateAcousticCell(model, pos) : null;
    const index = loc?.index ?? 0;
    const slot = config.cellIndices?.indexOf(index) ?? index;
    const listener = slot < 0 ? config.groups.length - 1 : slot;
    const sealed = new Set(options.sealed === true ? config.edges.map(e => e.id).filter(Boolean)
        : options.sealed || response?.sealedOpeningIds || []);
    const occluded = response?.directVisible === false;
    const transmission = clip((response?.events?.[0]?.gains?.[3] ?? 0) * Math.hypot(distance, 0.8), 0, 1);
    const shade = occluded ? clip(transmission + (response?.detour ? 0.19 : 0.09), 0.09, 0.85) : 1;
    // Use the geometric solver's reflected and diffuse energy as a local
    // excitation in distant rooms. It never feeds back into the measured gain.
    const local = listener === config.source ? 0 : clip(10 ** (finite(response?.wetLevelDb, -120) / 20), 0, 0.65);
    const binaural = Boolean(options.binaural);
    const earlyTaps = [];
    if (binaural && Array.isArray(response?.events)) {
        const directDelay = finite(response?.events?.[0]?.delaySec, 0);
        const sorted = response.events.slice(0, 16);
        for (const ev of sorted) {
            if (!Array.isArray(ev?.gains) || ev.gains.length < 6) continue;
            const gLo = 0.5 * (finite(ev.gains[0]) + finite(ev.gains[1]));
            const gHi = 0.5 * (finite(ev.gains[4]) + finite(ev.gains[5]));
            const rms = Math.sqrt(ev.gains.reduce((acc, v) => acc + finite(v) * finite(v), 0) / ev.gains.length);
            if (!(rms > 1e-5)) continue;
            earlyTaps.push({
                delaySec: clip(finite(ev.delaySec) - directDelay, 0, 0.25),
                dir: Array.isArray(ev.arrivalDir) && ev.arrivalDir.length >= 3 ? ev.arrivalDir : [0, 0, -1],
                gain: clip(rms * 0.85, 0, 1.0),
                hfRatio: clip(gHi / Math.max(1e-5, gLo), 0.14, 1.0),
            });
        }
    }
    return {
        listener, cellId: loc?.cell?.id ?? null, local,
        transfers: config.edges.map(e => e.id && sealed.has(e.id) ? 0 : e.transfer),
        direction, occluded, cutoff: 580 + 16100 * shade * shade,
        direct: (0.25 + 0.53 * shade) / Math.sqrt(1 + distance / 12),
        dry: !!options.dry,
        binaural,
        yaw,
        pitch,
        listenerPos: pos,
        ...(binaural ? { earlyTaps } : {}),
    };
}

async function loadWorklet(ctx) {
    let url;
    try {
        if (!ctx.audioWorklet || !globalThis.AudioWorkletNode || globalThis.location?.protocol === 'file:') return false;
        url = URL.createObjectURL(new Blob([workletSource()], { type: 'text/javascript' }));
        await ctx.audioWorklet.addModule(url);
        return true;
    } catch {
        return false;
    } finally {
        if (url) URL.revokeObjectURL(url);
    }
}

function register(ctx) {
    if (!modules.has(ctx)) modules.set(ctx, loadWorklet(ctx));
    return modules.get(ctx);
}

function fieldNode(ctx, config, pose, worklet) {
    if (worklet) {
        try {
            const node = new AudioWorkletNode(ctx, 'cantus-cell-field', {
                outputChannelCount: [2], channelCount: 1, channelCountMode: 'explicit',
                processorOptions: { config, pose },
            });
            return {
                node, backend: 'AudioWorklet',
                update: state => node.port.postMessage(state),
                stop() { node.port.postMessage(null); node.port.close(); },
            };
        } catch {
            // Some engines accept the module but reject node construction.
            modules.set(ctx, Promise.resolve(false));
        }
    }
    // Local documents and engines without module support run the same kernel.
    const node = ctx.createScriptProcessor(1024, 1, 2);
    const filter = createGroupedFDN(ctx.sampleRate, config, pose);
    node.onaudioprocess = ({ inputBuffer, outputBuffer }) =>
        filter.process(inputBuffer.getChannelData(0), outputBuffer.getChannelData(0), outputBuffer.getChannelData(1));
    return {
        node, backend: 'ScriptProcessor', update: filter.update,
        stop() { node.onaudioprocess = null; },
    };
}

// Read each ear separately. A mono analyser would cancel opposite phase.
function meter(ctx, bus) {
    const splitter = ctx.createChannelSplitter(2);
    bus.connect(splitter);
    const ears = [0, 1].map(i => {
        const ear = ctx.createAnalyser();
        ear.fftSize = 2048;
        splitter.connect(ear, i);
        return ear;
    });
    const data = new Float32Array(2048);
    const bins = new Uint8Array(1024);
    return {
        power() {
            let sum = 0;
            for (const ear of ears) {
                ear.getFloatTimeDomainData(data);
                for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
            }
            return finite(sum / (2 * data.length));
        },
        peakHz() {
            ears[0].getByteFrequencyData(bins);
            let peak = 0;
            for (let i = 1; i < bins.length; i++) if (bins[i] > bins[peak]) peak = i;
            return peak * ctx.sampleRate / data.length;
        },
        stop() { splitter.disconnect(); },
    };
}

const guard = Float32Array.from({ length: 2049 }, (_, i) => 0.94 * Math.tanh((i - 1024) / 960));

function audition(ctx, config, pose, worklet, buffer, offset, ended, durationSec = null) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const field = fieldNode(ctx, config, pose, worklet);
    const direct = ctx.createGain(), room = ctx.createGain(), dry = ctx.createGain();
    const match = ctx.createGain(), roomMix = ctx.createGain(), dryMix = ctx.createGain();
    const out = ctx.createGain(), lowpass = ctx.createBiquadFilter(), pan = ctx.createPanner();
    const limiter = ctx.createWaveShaper();
    limiter.curve = guard;
    pan.panningModel = 'HRTF';
    pan.rolloffFactor = 0;
    lowpass.type = 'lowpass';
    lowpass.Q.value = -3;
    dry.channelCountMode = 'explicit';
    dry.channelCount = 2;
    dry.gain.value = 0.26;
    room.gain.value = 0.8;
    src.connect(dry).connect(dryMix).connect(limiter);
    src.connect(lowpass).connect(pan).connect(direct).connect(room);
    src.connect(field.node).connect(room);
    room.connect(match).connect(roomMix).connect(limiter);
    limiter.connect(out);
    const ref = meter(ctx, dry), wet = meter(ctx, room), final = meter(ctx, out);
    let refEnergy = 0, wetEnergy = 0;
    function balance() {
        refEnergy = 0.9 * refEnergy + 0.1 * ref.power();
        wetEnergy = 0.9 * wetEnergy + 0.1 * wet.power();
        if (refEnergy > 1e-9 && wetEnergy > 1e-9)
            match.gain.setTargetAtTime(clip(Math.sqrt(refEnergy / wetEnergy), 0.25, 4), ctx.currentTime, 0.16);
    }
    function update(state, initial = false) {
        const now = ctx.currentTime;
        function smooth(param, value) {
            if (initial) param.value = value;
            else param.setTargetAtTime(value, now, 0.024);
        }
        smooth(lowpass.frequency, Math.min(ctx.sampleRate * 0.45, state.cutoff));
        smooth(direct.gain, state.binaural ? 0 : state.direct);
        smooth(roomMix.gain, state.dry ? 0 : 1);
        smooth(dryMix.gain, state.dry ? 1 : 0);
        smooth(pan.positionX, state.direction[0]);
        smooth(pan.positionY, state.direction[1]);
        smooth(pan.positionZ, state.direction[2]);
        if (!initial) field.update(state);
    }
    update(pose, true);
    out.connect(ctx.destination);
    const start = ctx.currentTime;
    out.gain.setValueAtTime(0, start);
    out.gain.linearRampToValueAtTime(1, start + 0.006);
    if (Number.isFinite(durationSec) && durationSec > 0) src.start(start, offset, durationSec);
    else src.start(start, offset);
    const timer = setInterval(balance, 32);
    let tail;
    src.onended = () => {
        const decay = Math.max(...config.groups.map(g => clip(g.rt, 0.3, 5)));
        tail = setTimeout(ended, 1000 * decay + 100);
    };
    return {
        backend: field.backend, update,
        time: () => Math.min(buffer.duration, offset + Math.max(0, ctx.currentTime - start)),
        levels: () => ({ rms: Math.sqrt(final.power()), hz: final.peakHz(), matchGain: match.gain.value }),
        stop() {
            clearInterval(timer);
            clearTimeout(tail);
            src.onended = null;
            const now = ctx.currentTime;
            out.gain.cancelScheduledValues(now);
            out.gain.setValueAtTime(out.gain.value, now);
            out.gain.linearRampToValueAtTime(0, now + 0.01);
            src.stop(now + 0.012);
            setTimeout(() => {
                field.stop();
                for (const m of [ref, wet, final]) m.stop();
                for (const node of [src, direct, room, dry, match, roomMix, dryMix, out, lowpass, pan, limiter, field.node])
                    node.disconnect();
            }, 40);
        },
    };
}

// The acoustic model has a single emitter. Preserve its usual channel mean,
// but use a strong channel in blocks where destructive interference would
// remove almost all of the sound. Fade changes over 5 ms, without altering
// the original channels or allocating a second full-length scratch buffer.
export function pointSourceBuffer(ctx, samples, rate) {
    if (!Number.isFinite(rate) || rate < 8000 || rate > 192000)
        throw Error('Choose a decoded recording, the Bach demonstration or a test impulse.');
    const channels = pcmChannels(samples);
    const frames = channels[0].length;
    const audio = ctx.createBuffer(1, frames, rate);
    const target = audio.getChannelData(0);
    if (channels.length === 1) {
        const mono = channels[0];
        for (let i = 0; i < frames; i++) target[i] = clip(mono[i], -1, 1);
        return audio;
    }
    const block = Math.round(rate * 0.025), fade = Math.round(rate * 0.005);
    const power = new Float64Array(channels.length);
    let previous = null;
    for (let start = 0; start < frames; start += block) {
        const end = Math.min(frames, start + block);
        power.fill(0);
        let averagePower = 0, mixPower = 0;
        for (let i = start; i < end; i++) {
            let sum = 0;
            for (let c = 0; c < channels.length; c++) {
                const v = finite(channels[c][i]);
                power[c] += v * v;
                sum += v;
            }
            const mean = sum / channels.length;
            target[i] = clip(mean, -1, 1);
            mixPower += mean * mean;
        }
        let strongest = 0;
        for (let c = 0; c < power.length; c++) {
            averagePower += power[c] / channels.length;
            if (power[c] > power[strongest]) strongest = c;
        }
        // Below one sixteenth of the input power, hold the prior channel
        // when levels are similar so a near tie cannot flip the polarity.
        let selected = null;
        if (mixPower < averagePower / 16)
            selected = previous !== null && power[previous] >= power[strongest] / 2 ? previous : strongest;
        if (start === 0) previous = selected;
        if (selected !== null || previous !== null) {
            for (let i = start; i < end; i++) {
                const from = previous === null ? target[i] : finite(channels[previous][i]);
                const to = selected === null ? target[i] : finite(channels[selected][i]);
                const t = Math.min(1, (i - start + 1) / fade);
                target[i] = clip(from + t * (to - from), -1, 1);
            }
        }
        previous = selected;
    }
    return audio;
}

export function createListener(ctx) {
    let model = null, config = roomNetwork(null), pose = listenerPose(null, config);
    let graph = null, clapGraph = null, cached = null, buffer = null, generation = 0, disposed = false;
    let timeSec = 0, backend = 'idle';
    function stopClap() {
        if (!clapGraph) return;
        clapGraph.stop();
        clapGraph = null;
    }
    function pause() {
        generation++;
        stopClap();
        if (!graph) return;
        timeSec = graph.time();
        graph.stop();
        graph = null;
    }
    function prepare(source) {
        if (source === cached && buffer) return buffer;
        let pcm = source;
        if (source === 'bwv-846') pcm = renderDemonstration();
        if (source === 'test-impulse') pcm = createTestImpulseBuffer(ctx.sampleRate);
        const rate = pcm?.rate ?? pcm?.sampleRate;
        const audio = pointSourceBuffer(ctx, pcm?.samples, rate);
        cached = source;
        buffer = audio;
        return audio;
    }
    return {
        setModel(next) {
            if (model === next) return;
            pause();
            model = next;
            config = roomNetwork(model);
            pose = listenerPose(model, config);
            cached = buffer = null;
            timeSec = 0;
        },
        setPose(position, response, options) {
            pose = listenerPose(model, config, position, response, options);
            graph?.update(pose);
        },
        async play(source, offsetSec = 0) {
            pause();
            const ticket = generation;
            if (disposed || source === 'silence') {
                timeSec = 0;
                return;
            }
            const audio = prepare(source);
            await ctx.resume();
            const ready = await register(ctx);
            if (ticket !== generation) return;
            timeSec = clip(offsetSec, 0, audio.duration);
            if (timeSec === audio.duration) timeSec = 0;
            graph = audition(ctx, config, pose, ready, audio, timeSec, pause);
            backend = graph.backend;
        },
        async playExcerpt(source, offsetSec = 0, durationSec = 4.5, customPose = null, response = null, options = {}) {
            pause();
            const ticket = generation;
            if (disposed || source === 'silence') {
                return;
            }
            let pcm = source;
            if (source === 'bwv-846') pcm = renderDemonstration();
            if (source === 'test-impulse') pcm = createTestImpulseBuffer(ctx.sampleRate);
            const rate = pcm?.rate ?? pcm?.sampleRate;
            const audio = pointSourceBuffer(ctx, pcm?.samples, rate);
            await ctx.resume();
            const ready = await register(ctx);
            if (ticket !== generation) return;
            const clampedOffset = clip(offsetSec, 0, Math.max(0, audio.duration - 0.1));
            const maxDur = Math.max(0.25, Math.min(durationSec, audio.duration - clampedOffset));
            const bayPose = customPose ? listenerPose(model, config, customPose, response, options) : pose;
            graph = audition(ctx, config, bayPose, ready, audio, clampedOffset, pause, maxDur);
            backend = graph.backend;
        },
        async playClap(transientPcm = null, customPose = null, response = null, options = {}) {
            if (disposed) return;
            stopClap();
            const ticket = generation;
            const pcm = transientPcm?.samples ? transientPcm : createClapTransientBuffer(ctx.sampleRate);
            const audio = pointSourceBuffer(ctx, pcm.samples, pcm.rate || ctx.sampleRate);
            await ctx.resume();
            const ready = await register(ctx);
            if (ticket !== generation || disposed) return;
            const clapPose = customPose ? listenerPose(model, config, customPose, response, options) : pose;
            clapGraph = audition(ctx, config, clapPose, ready, audio, 0, stopClap);
            backend = clapGraph.backend;
        },
        pause,
        dispose() { pause(); disposed = true; cached = buffer = model = null; },
        stats() {
            return {
                playing: !!graph, timeSec: graph?.time() ?? timeSec, durationSec: buffer?.duration ?? 0,
                backend, groups: config.groups.length, portals: config.edges.length,
                cellId: pose.cellId, occluded: pose.occluded,
                spatialMode: pose.binaural ? 'binaural' : 'stereo',
                ...(graph?.levels() ?? { rms: 0, hz: 0, matchGain: 1 }),
            };
        },
    };
}
