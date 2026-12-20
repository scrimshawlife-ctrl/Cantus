// @ts-check
import { spectrum, slots } from './plate.mjs';

// A4 = 440 Hz, 12-tone equal temperament, binary64 octave-shift consistent with input.mjs.
const OCTAVE_FOUR = [
    261.6255653005986, 277.1826309768721, 293.6647679174076, 311.1269837220809,
    329.6275569128699, 349.2282314330039, 369.9944227116344, 391.99543598174927,
    415.3046975799451, 440, 466.1637615180899, 493.8833012561241,
];

/**
 * @param {number} midi
 * @returns {number}
 */
export function noteHz(midi) {
    if (!Number.isInteger(midi)) return 440 * 2 ** ((midi - 69) / 12);
    const octave = Math.floor(midi / 12);
    return OCTAVE_FOUR[midi - octave * 12] * 2 ** (octave - 5);
}

/**
 * @param {Array<{ hz: number, start: number, end: number, power: number }>} events
 * @param {number} total
 * @returns {Map<number, number[]>}
 */
function timedEvents(events, total) {
    const values = new Map();
    if (!(total > 0)) return values;
    for (const { hz, start, end, power } of events) {
        if (!Number.isFinite(hz) || hz < 10 || hz > 22000 || !(end > start) || !(power > 0))
            continue;
        let frames = values.get(hz);
        if (!frames) {
            frames = Array(slots).fill(0);
            values.set(hz, frames);
        }
        for (let i = 0; i < slots; i++) {
            frames[i] +=
                power *
                Math.max(
                    0,
                    Math.min(end, ((i + 1) * total) / slots) - Math.max(start, (i * total) / slots),
                );
        }
    }
    return values;
}

const MAJOR_KEY_NAMES = [
    'Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F',
    'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#',
];
const MINOR_KEY_NAMES = [
    'Abm', 'Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm',
    'Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'A#m',
];

const GM_DRUM_NAMES = {
    35: 'Acoustic Bass Drum',
    36: 'Bass Drum 1',
    38: 'Acoustic Snare',
    40: 'Electric Snare',
    42: 'Closed Hi-Hat',
    44: 'Pedal Hi-Hat',
    46: 'Open Hi-Hat',
    49: 'Crash Cymbal 1',
    51: 'Ride Cymbal 1',
};

/**
 * @param {ArrayBuffer | Uint8Array | ArrayBufferView} input
 * @returns {Uint8Array}
 */
function toUint8Array(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    throw Error('Unsupported MIDI input buffer.');
}

/**
 * @param {Uint8Array} bytes
 * @returns {boolean}
 */
export function isMidiBytes(bytes) {
    return (
        bytes instanceof Uint8Array &&
        bytes.length >= 14 &&
        bytes[0] === 0x4d &&
        bytes[1] === 0x54 &&
        bytes[2] === 0x68 &&
        bytes[3] === 0x64
    );
}

/**
 * Read big-endian unsigned integer.
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @param {number} width
 * @returns {number}
 */
function readUintBE(bytes, offset, width) {
    let val = 0;
    for (let i = 0; i < width; i++) {
        val = val * 256 + bytes[offset + i];
    }
    return val;
}

/**
 * Decode a Variable-Length Quantity (up to 4 bytes).
 * @param {Uint8Array} bytes
 * @param {number} pos
 * @param {number} end
 * @returns {{ value: number, next: number }}
 */
function readVLQ(bytes, pos, end) {
    let value = 0;
    for (let i = 0; i < 4; i++) {
        if (pos >= end) throw Error('Truncated MIDI variable-length quantity.');
        const b = bytes[pos++];
        value = (value << 7) | (b & 0x7f);
        if ((b & 0x80) === 0) return { value, next: pos };
    }
    throw Error('Malformed MIDI variable-length quantity.');
}

/**
 * Parse a Standard MIDI File (Format 0 or Format 1) into canonical Cantus events & metadata.
 * @param {ArrayBuffer | Uint8Array | ArrayBufferView} input
 * @param {{ maxEvents?: number }} [options]
 */
export function parseMidi(input, options = {}) {
    const bytes = toUint8Array(input);
    const maxEvents = options.maxEvents ?? 100000;
    if (!isMidiBytes(bytes)) throw Error('Invalid MIDI file: missing MThd header.');
    const headerLen = readUintBE(bytes, 4, 4);
    if (headerLen < 6 || 8 + headerLen > bytes.length) {
        throw Error('Invalid MIDI header length.');
    }
    const format = readUintBE(bytes, 8, 2);
    if (format !== 0 && format !== 1) {
        throw Error(`Unsupported SMF format ${format}. Only Format 0 and Format 1 are supported.`);
    }
    const declaredTracks = readUintBE(bytes, 10, 2);
    const division = readUintBE(bytes, 12, 2);
    const isSMPTE = (division & 0x8000) !== 0;
    let ppqn = 480;
    let ticksPerSecondSMPTE = 0;
    if (isSMPTE) {
        const rawFps = (division >> 8) & 0xff;
        const signedFps = rawFps >= 128 ? rawFps - 256 : rawFps;
        const fps = signedFps === -29 ? 29.97 : Math.abs(signedFps) || 25;
        const tpf = division & 0xff || 40;
        ticksPerSecondSMPTE = fps * tpf;
    } else {
        ppqn = division || 480;
    }

    const decoder = new TextDecoder('utf-8', { fatal: false });
    /** @type {Array<{ tick: number, order: number, usPerQuarter: number, bpm: number }>} */
    const rawTempos = [{ tick: 0, order: 0, usPerQuarter: 500000, bpm: 120 }];
    /** @type {Array<{ tick: number, numerator: number, denominator: number, clocksPerClick: number, thirtySecondsPerQuarter: number }>} */
    const rawTimeSignatures = [];
    /** @type {Array<{ tick: number, sf: number, mode: 'major' | 'minor', label: string }>} */
    const rawKeySignatures = [];
    /** @type {Array<{ track: number, name: string }>} */
    const trackNames = [];
    /** @type {Array<{ track: number, ch: number, note: number, startTick: number, endTick: number, velocity: number }>} */
    const pitchedNotes = [];
    /** @type {Array<{ track: number, ch: number, note: number, tick: number, velocity: number, drumName: string }>} */
    const rawPercussion = [];

    let offset = 8 + headerLen;
    let trackIndex = 0;
    let tempoOrder = 1;
    let maxTick = 0;

    while (offset + 8 <= bytes.length && trackIndex < declaredTracks) {
        const tag = String.fromCharCode(
            bytes[offset],
            bytes[offset + 1],
            bytes[offset + 2],
            bytes[offset + 3],
        );
        const chunkLen = readUintBE(bytes, offset + 4, 4);
        const chunkStart = offset + 8;
        const chunkEnd = Math.min(bytes.length, chunkStart + chunkLen);
        if (tag !== 'MTrk') {
            offset = chunkEnd;
            continue;
        }

        let pos = chunkStart;
        let tick = 0;
        let runningStatus = 0;
        let trackTitle = '';

        /** @type {Map<string, Array<{ track: number, ch: number, note: number, startTick: number, velocity: number, keyReleased: boolean }>>} */
        const activeNotes = new Map();
        /** @type {boolean[]} */
        const sustain = Array(16).fill(false);

        const closeNote = (ch, note, endTick, fromPedalRelease = false) => {
            const key = `${ch}:${note}`;
            const stack = activeNotes.get(key);
            if (!stack || !stack.length) return;
            for (let i = stack.length - 1; i >= 0; i--) {
                const entry = stack[i];
                if (!fromPedalRelease && sustain[ch]) {
                    entry.keyReleased = true;
                } else if (!fromPedalRelease || entry.keyReleased) {
                    pitchedNotes.push({
                        track: entry.track,
                        ch: entry.ch,
                        note: entry.note,
                        startTick: entry.startTick,
                        endTick: Math.max(entry.startTick + 1, endTick),
                        velocity: entry.velocity,
                    });
                    stack.splice(i, 1);
                }
            }
            if (!stack.length) activeNotes.delete(key);
        };

        const releaseSustainedChannel = (ch, endTick) => {
            for (const [key, stack] of activeNotes.entries()) {
                if (!key.startsWith(`${ch}:`)) continue;
                for (let i = stack.length - 1; i >= 0; i--) {
                    if (stack[i].keyReleased) {
                        const entry = stack[i];
                        pitchedNotes.push({
                            track: entry.track,
                            ch: entry.ch,
                            note: entry.note,
                            startTick: entry.startTick,
                            endTick: Math.max(entry.startTick + 1, endTick),
                            velocity: entry.velocity,
                        });
                        stack.splice(i, 1);
                    }
                }
                if (!stack.length) activeNotes.delete(key);
            }
        };

        while (pos < chunkEnd) {
            const delta = readVLQ(bytes, pos, chunkEnd);
            tick += delta.value;
            pos = delta.next;
            if (pos >= chunkEnd) break;

            let status = bytes[pos];
            if (status >= 0x80) {
                pos++;
                if (status < 0xf0) {
                    runningStatus = status;
                } else {
                    runningStatus = 0;
                }
            } else {
                if (!runningStatus) {
                    throw Error(`Invalid MIDI running status at track ${trackIndex}.`);
                }
                status = runningStatus;
            }

            if (status === 0xff) {
                if (pos >= chunkEnd) break;
                const metaType = bytes[pos++];
                const metaLen = readVLQ(bytes, pos, chunkEnd);
                const dataStart = metaLen.next;
                const dataEnd = Math.min(chunkEnd, dataStart + metaLen.value);
                pos = dataEnd;

                if (metaType === 0x2f) {
                    break;
                } else if (metaType === 0x03) {
                    const name = decoder.decode(bytes.subarray(dataStart, dataEnd)).trim();
                    if (name) {
                        trackTitle = name;
                        trackNames.push({ track: trackIndex, name });
                    }
                } else if (metaType === 0x51 && dataEnd - dataStart >= 3) {
                    const usPerQuarter =
                        (bytes[dataStart] << 16) |
                        (bytes[dataStart + 1] << 8) |
                        bytes[dataStart + 2];
                    if (usPerQuarter > 0) {
                        rawTempos.push({
                            tick,
                            order: tempoOrder++,
                            usPerQuarter,
                            bpm: Math.round((60e6 / usPerQuarter) * 100) / 100,
                        });
                    }
                } else if (metaType === 0x58 && dataEnd - dataStart >= 4) {
                    const nn = bytes[dataStart];
                    const dd = bytes[dataStart + 1];
                    const cc = bytes[dataStart + 2];
                    const bb = bytes[dataStart + 3];
                    rawTimeSignatures.push({
                        tick,
                        numerator: nn || 4,
                        denominator: 2 ** Math.min(6, dd),
                        clocksPerClick: cc,
                        thirtySecondsPerQuarter: bb,
                    });
                } else if (metaType === 0x59 && dataEnd - dataStart >= 2) {
                    const rawSf = bytes[dataStart];
                    const sf = rawSf >= 128 ? rawSf - 256 : rawSf;
                    const mi = bytes[dataStart + 1];
                    const idx = Math.max(0, Math.min(14, sf + 7));
                    const mode = mi ? 'minor' : 'major';
                    const label = (mi ? MINOR_KEY_NAMES : MAJOR_KEY_NAMES)[idx] || 'C';
                    rawKeySignatures.push({ tick, sf, mode, label });
                }
                continue;
            }

            if (status === 0xf0 || status === 0xf7) {
                const sysLen = readVLQ(bytes, pos, chunkEnd);
                pos = Math.min(chunkEnd, sysLen.next + sysLen.value);
                continue;
            }

            const kind = status & 0xf0;
            const ch = status & 0x0f;
            const needTwo = kind !== 0xc0 && kind !== 0xd0;
            if (pos + (needTwo ? 2 : 1) > chunkEnd) break;

            const d1 = bytes[pos++];
            const d2 = needTwo ? bytes[pos++] : 0;

            if (kind === 0x90 && d2 > 0) {
                if (ch === 9) {
                    rawPercussion.push({
                        track: trackIndex,
                        ch: 10,
                        note: d1,
                        tick,
                        velocity: d2,
                        drumName: GM_DRUM_NAMES[d1] || `Perc ${d1}`,
                    });
                } else if (pitchedNotes.length + activeNotes.size < maxEvents) {
                    const key = `${ch}:${d1}`;
                    let stack = activeNotes.get(key);
                    if (stack && stack.length) {
                        // Force-close re-struck note so overlapping same-pitch strokes stay bounded.
                        const prev = stack.pop();
                        if (prev) {
                            pitchedNotes.push({
                                track: prev.track,
                                ch: prev.ch,
                                note: prev.note,
                                startTick: prev.startTick,
                                endTick: Math.max(prev.startTick + 1, tick),
                                velocity: prev.velocity,
                            });
                        }
                    } else if (!stack) {
                        stack = [];
                        activeNotes.set(key, stack);
                    }
                    stack.push({
                        track: trackIndex,
                        ch,
                        note: d1,
                        startTick: tick,
                        velocity: d2,
                        keyReleased: false,
                    });
                }
            } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
                if (ch !== 9) {
                    closeNote(ch, d1, tick, false);
                }
            } else if (kind === 0xb0) {
                if (d1 === 64) {
                    const down = d2 >= 64;
                    if (sustain[ch] && !down) {
                        releaseSustainedChannel(ch, tick);
                    }
                    sustain[ch] = down;
                } else if (d1 === 120 || d1 === 123) {
                    sustain[ch] = false;
                    for (const key of [...activeNotes.keys()]) {
                        if (key.startsWith(`${ch}:`)) {
                            const noteNum = Number(key.split(':')[1]);
                            closeNote(ch, noteNum, tick, true);
                        }
                    }
                }
            }
        }

        // Flush any held or sustained notes at end of track.
        const flushTick = Math.max(tick, 1);
        for (const stack of activeNotes.values()) {
            for (const entry of stack) {
                pitchedNotes.push({
                    track: entry.track,
                    ch: entry.ch,
                    note: entry.note,
                    startTick: entry.startTick,
                    endTick: Math.max(entry.startTick + 1, flushTick),
                    velocity: entry.velocity,
                });
            }
        }
        activeNotes.clear();
        if (trackTitle === '' && trackNames.length === 0 && tick > 0) {
            // Keep trackIndex accurate even without 0x03 meta text.
        }
        maxTick = Math.max(maxTick, flushTick);
        trackIndex++;
        offset = chunkEnd;
    }

    // Build tempo map across all tracks.
    rawTempos.sort((a, b) => a.tick - b.tick || a.order - b.order);
    /** @type {Array<{ tick: number, sec: number, usPerQuarter: number, bpm: number }>} */
    const tempos = [];
    for (const t of rawTempos) {
        const last = tempos[tempos.length - 1];
        if (last && last.tick === t.tick) {
            last.usPerQuarter = t.usPerQuarter;
            last.bpm = t.bpm;
        } else {
            const sec = last
                ? last.sec + ((t.tick - last.tick) / ppqn) * (last.usPerQuarter / 1e6)
                : 0;
            tempos.push({
                tick: t.tick,
                sec,
                usPerQuarter: t.usPerQuarter,
                bpm: t.bpm,
            });
        }
    }

    /**
     * @param {number} tickVal
     * @returns {number}
     */
    const tickToSec = (tickVal) => {
        if (isSMPTE && ticksPerSecondSMPTE > 0) {
            return Math.max(0, tickVal) / ticksPerSecondSMPTE;
        }
        let lo = 0;
        let hi = tempos.length;
        while (hi > lo + 1) {
            const mid = (lo + hi) >> 1;
            if (tempos[mid].tick <= tickVal) lo = mid;
            else hi = mid;
        }
        const t = tempos[lo];
        return t.sec + ((Math.max(0, tickVal) - t.tick) / ppqn) * (t.usPerQuarter / 1e6);
    };

    const trackNameMap = new Map(trackNames.map((t) => [t.track, t.name]));

    const events = pitchedNotes
        .map((n) => {
            const start = tickToSec(n.startTick);
            const end = Math.max(start + 0.02, tickToSec(n.endTick));
            const label = trackNameMap.get(n.track);
            const voice = label ? `${n.track}:${label}/ch${n.ch + 1}` : `${n.track}/ch${n.ch + 1}`;
            const velNorm = Math.max(0.05, Math.min(1, n.velocity / 127));
            return {
                hz: noteHz(n.note),
                voice,
                power: velNorm * velNorm,
                start,
                end,
            };
        })
        .sort((a, b) => a.start - b.start || a.hz - b.hz);

    const percussionPulses = rawPercussion
        .map((p) => {
            const velNorm = Math.max(0.05, Math.min(1, p.velocity / 127));
            return {
                t: tickToSec(p.tick),
                tick: p.tick,
                note: p.note,
                drumName: p.drumName,
                velocity: p.velocity,
                power: velNorm * velNorm,
                track: p.track,
            };
        })
        .sort((a, b) => a.t - b.t || a.note - b.note);

    const maxEventEnd = events.reduce((m, e) => Math.max(m, e.end), 0);
    const maxPercEnd = percussionPulses.reduce((m, p) => Math.max(m, p.t + 0.1), 0);
    const seconds = Math.max(maxEventEnd, maxPercEnd, tickToSec(maxTick), 0.25);

    const timeSignatures = rawTimeSignatures.map((ts) => ({
        ...ts,
        t: tickToSec(ts.tick),
    }));
    const keySignatures = rawKeySignatures.map((ks) => ({
        ...ks,
        t: tickToSec(ks.tick),
    }));

    return {
        events,
        percussionPulses,
        seconds,
        metadata: {
            format,
            ppqn,
            trackCount: trackIndex,
            trackNames,
            tempos,
            timeSignatures: timeSignatures.length
                ? timeSignatures
                : [{ tick: 0, t: 0, numerator: 4, denominator: 4, clocksPerClick: 24, thirtySecondsPerQuarter: 8 }],
            keySignatures,
            percussionCount: percussionPulses.length,
        },
    };
}

/**
 * Convert a Standard MIDI File buffer into a Cantus drive with non-enumerable `events` & `percussionPulses`.
 * @param {ArrayBuffer | Uint8Array | ArrayBufferView} input
 * @param {{ fileName?: string, maxEvents?: number }} [options]
 */
export function midiDrive(input, options = {}) {
    const parsed = parseMidi(input, options);
    if (!parsed.events.length) {
        if (parsed.percussionPulses.length > 0) {
            throw Error('MIDI file contains only channel 10 percussion and no usable pitched notes.');
        }
        throw Error('No usable pitched notes found in this MIDI file.');
    }
    const { metadata, events, percussionPulses, seconds } = parsed;
    const tempoSummary =
        metadata.tempos.length > 1
            ? `${metadata.tempos.length} tempo changes`
            : `${Math.round(metadata.tempos[0]?.bpm || 120)} BPM`;
    const ts = metadata.timeSignatures[0];
    const tsSummary = ts ? `${ts.numerator}/${ts.denominator}` : '4/4';
    const keySummary = metadata.keySignatures[0]?.label ? ` · ${metadata.keySignatures[0].label}` : '';
    const percSummary =
        percussionPulses.length > 0 ? ` · ${percussionPulses.length} ch10 percussion pulses filtered` : '';
    const info =
        `${events.length} pitched notes · SMF Format ${metadata.format} · ${tsSummary} · ${tempoSummary}${keySummary}${percSummary} · sustain pedal applied.`;

    const drive = spectrum('MIDI', seconds, timedEvents(events, seconds), info);
    Object.defineProperty(drive, 'events', { value: events });
    Object.defineProperty(drive, 'percussionPulses', { value: percussionPulses });
    Object.defineProperty(drive, 'metadata', { value: metadata });
    return drive;
}
