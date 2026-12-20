// @ts-check
import { spectrum, slots } from './plate.mjs';
import { noteHz } from './midi.mjs';

const STEP_SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

// Fifths offset relative to C major (0).
const MAJOR_FIFTHS = {
    C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7,
    F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7,
};
const MODE_FIFTHS_SHIFT = {
    maj: 0, major: 0, ion: 0, ionian: 0,
    min: -3, minor: -3, m: -3, aeo: -3, aeolian: -3,
    dor: -2, dorian: -2,
    phr: -4, phrygian: -4,
    lyd: 1, lydian: 1,
    mix: -1, mixolydian: -1,
    loc: -5, locrian: -5,
};

const slotsTimer = (events, total) => {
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
};

/**
 * Heuristic check for ABC 2.1 text.
 * @param {string} text
 * @returns {boolean}
 */
export function isAbcText(text) {
    if (typeof text !== 'string' || !text.trim()) return false;
    const head = text.slice(0, 4096);
    if (/^\s*</.test(head)) return false;
    const hasX = /(?:^|\r?\n)\s*X:\s*\d+/m.test(head);
    const hasK = /(?:^|\r?\n)\s*K:\s*[A-Za-z]/m.test(head);
    const hasMLT = /(?:^|\r?\n)\s*(?:T:|M:|L:|Q:|V:)/m.test(head);
    return (hasX && (hasK || hasMLT)) || (hasK && hasMLT);
}

/**
 * Parse M: field value into { num, den, ratio }.
 * @param {string} raw
 * @returns {{ num: number, den: number, ratio: number }}
 */
function parseMeter(raw) {
    const clean = String(raw || '').trim();
    if (!clean || /^none$/i.test(clean)) return { num: 4, den: 4, ratio: 1 };
    if (clean === 'C') return { num: 4, den: 4, ratio: 1 };
    if (clean === 'C|') return { num: 2, den: 2, ratio: 1 };
    const m = clean.match(/^(\d+(?:\s*\+\s*\d+)*)\s*\/\s*(\d+)/);
    if (!m) return { num: 4, den: 4, ratio: 1 };
    const num = m[1]
        .split('+')
        .map((s) => Number(s.trim()))
        .reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
    const den = Number(m[2]) || 4;
    if (!(num > 0) || !(den > 0)) return { num: 4, den: 4, ratio: 1 };
    return { num, den, ratio: num / den };
}

/**
 * Parse L: field value into whole-note fraction.
 * @param {string} raw
 * @returns {number}
 */
function parseUnitLength(raw) {
    const m = String(raw || '').trim().match(/^(\d+)\s*\/\s*(\d+)/);
    if (!m) return 1 / 8;
    const num = Number(m[1]);
    const den = Number(m[2]);
    if (num > 0 && den > 0) return num / den;
    return 1 / 8;
}

/**
 * Parse Q: field value into seconds per whole note.
 * @param {string} raw
 * @param {number} defaultBeatWhole
 * @returns {{ bpm: number, beatWhole: number, secPerWhole: number }}
 */
function parseTempo(raw, defaultBeatWhole = 0.25) {
    const clean = String(raw || '')
        .replace(/"[^"]*"/g, '')
        .trim();
    const eqIdx = clean.indexOf('=');
    let beatWhole = defaultBeatWhole;
    let bpm = 120;
    if (eqIdx >= 0) {
        const lhs = clean.slice(0, eqIdx).trim();
        const rhs = clean.slice(eqIdx + 1).trim();
        const lhsMatches = [...lhs.matchAll(/(\d+)\s*\/\s*(\d+)/g)];
        if (lhsMatches.length) {
            beatWhole = lhsMatches.reduce(
                (sum, m) => sum + Number(m[1]) / (Number(m[2]) || 4),
                0,
            );
        }
        const rhsNum = Number(rhs.match(/\d+(?:\.\d+)?/)?.[0]);
        if (rhsNum > 0 && Number.isFinite(rhsNum)) bpm = rhsNum;
    } else {
        const num = Number(clean.match(/\d+(?:\.\d+)?/)?.[0]);
        if (num > 0 && Number.isFinite(num)) bpm = num;
    }
    bpm = Math.max(15, Math.min(480, bpm));
    beatWhole = Math.max(1 / 32, Math.min(2, beatWhole));
    const secPerWhole = 60 / (bpm * beatWhole);
    return { bpm, beatWhole, secPerWhole };
}

/**
 * Parse K: field value into key signature map { C..B -> -2..+2 } and octave shift.
 * @param {string} raw
 * @returns {{ label: string, sig: Record<string, number>, octaveShift: number }}
 */
function parseKey(raw) {
    /** @type {Record<string, number>} */
    const sig = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
    const clean = String(raw || '').trim();
    if (!clean || /^none$/i.test(clean)) {
        return { label: 'none', sig, octaveShift: 0 };
    }
    let octaveShift = 0;
    const octMatch = clean.match(/\boctave\s*=\s*([+-]?\d+)/i);
    if (octMatch) octaveShift += Number(octMatch[1]) || 0;
    const transpMatch = clean.match(/\btranspose\s*=\s*([+-]?\d+)/i);
    const transposeSemis = transpMatch ? Number(transpMatch[1]) || 0 : 0;

    let label = 'C';
    const keyMatch = clean.match(/^([A-Ga-g])\s*([#b])?\s*([A-Za-z]+)?/);
    if (keyMatch && !/^(none|clef|middle|octave|transpose)/i.test(keyMatch[0])) {
        const letter = keyMatch[1].toUpperCase();
        const acc = keyMatch[2] || '';
        const modeRaw = (keyMatch[3] || '').toLowerCase();
        const tonic = letter + acc;
        const baseFifths = MAJOR_FIFTHS[tonic] ?? 0;
        let shift = 0;
        for (const [prefix, delta] of Object.entries(MODE_FIFTHS_SHIFT)) {
            if (modeRaw && (modeRaw === prefix || modeRaw.startsWith(prefix))) {
                shift = delta;
                break;
            }
        }
        const fifths = Math.max(-7, Math.min(7, baseFifths + shift));
        if (fifths > 0) {
            for (let i = 0; i < fifths; i++) sig[SHARP_ORDER[i]] = 1;
        } else if (fifths < 0) {
            for (let i = 0; i < -fifths; i++) sig[FLAT_ORDER[i]] = -1;
        }
        label = tonic + (modeRaw ? ' ' + modeRaw : '');
    }

    // Explicit key accidental overrides like `K:D ^f =c`
    const rest = clean.replace(/\b(?:clef|middle|octave|transpose|stafflines|stem)\s*=\s*\S+/gi, '');
    for (const m of rest.matchAll(/(\^\^|\^|__|_|=)([A-Ga-g])/g)) {
        const sym = m[1];
        const step = m[2].toUpperCase();
        sig[step] = sym === '^^' ? 2 : sym === '^' ? 1 : sym === '__' ? -2 : sym === '_' ? -1 : 0;
    }

    return { label, sig, octaveShift: octaveShift + transposeSemis / 12 };
}

/**
 * Parse ABC duration suffix after a note, rest, or chord.
 * @param {string} str
 * @param {number} startPos
 * @returns {{ mult: number, next: number }}
 */
function readDurationSuffix(str, startPos) {
    let pos = startPos;
    let num = 1;
    let hasNum = false;
    const numMatch = str.slice(pos).match(/^(\d+)/);
    if (numMatch) {
        num = Number(numMatch[1]);
        pos += numMatch[1].length;
        hasNum = true;
    }
    let den = 1;
    if (str[pos] === '/') {
        let slashes = 0;
        while (str[pos] === '/') {
            slashes++;
            pos++;
        }
        const denMatch = str.slice(pos).match(/^(\d+)/);
        if (denMatch) {
            den = Number(denMatch[1]) || 2;
            pos += denMatch[1].length;
        } else {
            den = 2 ** slashes;
        }
    } else if (!hasNum) {
        return { mult: 1, next: startPos };
    }
    const mult = Math.max(1 / 64, Math.min(64, num / Math.max(1, den)));
    return { mult, next: pos };
}

/**
 * Parse single note pitch `[acc]letter[octaveTicks]` starting at `pos`.
 * @param {string} str
 * @param {number} pos
 * @returns {{ step: string, octave: number, explicitAcc: number | null, next: number } | null}
 */
function readPitch(str, pos) {
    let p = pos;
    /** @type {number | null} */
    let explicitAcc = null;
    if (str.startsWith('^^', p)) {
        explicitAcc = 2;
        p += 2;
    } else if (str[p] === '^') {
        explicitAcc = 1;
        p += 1;
    } else if (str.startsWith('__', p)) {
        explicitAcc = -2;
        p += 2;
    } else if (str[p] === '_') {
        explicitAcc = -1;
        p += 1;
    } else if (str[p] === '=') {
        explicitAcc = 0;
        p += 1;
    }

    const ch = str[p];
    if (!ch || !/[A-Ga-g]/.test(ch)) return null;
    p++;
    const step = ch.toUpperCase();
    let octave = ch === step ? 4 : 5;
    while (p < str.length && (str[p] === "'" || str[p] === ',')) {
        if (str[p] === "'") octave++;
        else octave--;
        p++;
    }
    return { step, octave, explicitAcc, next: p };
}

/**
 * Expand repeat bars (`|:`, `:|`, `::`, `[1`, `[2`, `|1`, `|2`) deterministically & bounded.
 * @param {Array<any>} tokens
 * @returns {Array<any>}
 */
function expandRepeats(tokens) {
    /** @type {Array<any>} */
    const out = [];
    const expandedBarIndices = new Set();
    let loopStart = 0;
    let pass = 1;
    let i = 0;
    let guard = 0;
    const maxSteps = Math.max(256, tokens.length * 4);

    while (i < tokens.length && guard++ < maxSteps) {
        const tok = tokens[i];
        if (tok.type === 'bar') {
            if (pass === 2 && tok.ending === 1) {
                // Skip first ending until ending 2 or repeat end / section boundary.
                i++;
                while (i < tokens.length) {
                    const t = tokens[i];
                    if (t.type === 'bar' && (t.ending === 2 || t.repeatEnd || t.resetStart)) break;
                    i++;
                }
                continue;
            }
            if (tok.repeatEnd && !expandedBarIndices.has(i)) {
                expandedBarIndices.add(i);
                if (tok.repeatStart) {
                    // `::` expands repeat first, then updates loopStart on second pass.
                }
                i = loopStart;
                pass = 2;
                continue;
            }
            if (tok.repeatStart) {
                loopStart = i + 1;
                pass = 1;
            } else if (tok.resetStart && pass === 1) {
                loopStart = i + 1;
            }
            if (tok.ending === 2) {
                pass = 1;
            }
            out.push(tok);
            i++;
            continue;
        }
        out.push(tok);
        i++;
    }
    return out;
}

/**
 * Tokenize an ABC music line into structured musical tokens for one voice.
 * @param {string} line
 * @param {Array<any>} tokens
 */
function tokenizeAbcBody(line, tokens) {
    let i = 0;
    while (i < line.length) {
        const ch = line[i];

        // Skip whitespace and line continuation backslash.
        if (ch === ' ' || ch === '\t' || ch === '\\') {
            i++;
            continue;
        }
        // Comment
        if (ch === '%') break;

        // Guitar chord / annotation "..."
        if (ch === '"') {
            const end = line.indexOf('"', i + 1);
            i = end >= 0 ? end + 1 : line.length;
            continue;
        }

        // Decorations !...! or +...+
        if (ch === '!' || ch === '+') {
            const end = line.indexOf(ch, i + 1);
            if (end > i) {
                i = end + 1;
                continue;
            }
        }

        // Grace notes {...}
        if (ch === '{') {
            const end = line.indexOf('}', i + 1);
            i = end >= 0 ? end + 1 : line.length;
            continue;
        }

        // Tuplet (p[:q[:r]]
        if (ch === '(' && i + 1 < line.length && /\d/.test(line[i + 1])) {
            const m = line.slice(i + 1).match(/^(\d+)(?::(\d*))?(?::(\d*))?/);
            if (m) {
                const p = Number(m[1]);
                const q = m[2] ? Number(m[2]) : null;
                const r = m[3] ? Number(m[3]) : p;
                tokens.push({ type: 'tuplet', p, q, r });
                i += 1 + m[0].length;
                continue;
            }
        }

        // Slur open/close
        if (ch === '(' || ch === ')') {
            i++;
            continue;
        }

        // Inline field [X:...]
        if (ch === '[' && i + 2 < line.length && /^[A-Za-z]:/.test(line.slice(i + 1, i + 3))) {
            const close = line.indexOf(']', i + 1);
            if (close > i + 2) {
                const key = line[i + 1].toUpperCase();
                const val = line.slice(i + 3, close).trim();
                tokens.push({ type: 'field', key, val });
                i = close + 1;
                continue;
            }
        }

        // Repeat / Barlines (`|:`, `:|`, `::`, `||`, `|]`, `[|`, `|1`, `[1`, `|2`, `[2`, `|`)
        if (ch === '|' || ch === ':' || (ch === '[' && /^\[(?:\||\d)/.test(line.slice(i)))) {
            const m = line.slice(i).match(/^(?::\|:|::|:\||\|:|\|\||\|\]|\[\||\|)(?:\s*(\d+))?|^\[(\d+)/);
            if (m) {
                const barStr = m[0];
                const ending = Number(m[1] || m[2] || 0) || 0;
                const repeatStart = barStr.includes('|:') || barStr.startsWith('::');
                const repeatEnd = barStr.includes(':|') || barStr.startsWith('::');
                const resetStart = barStr.startsWith('||') || barStr.startsWith('[|');
                tokens.push({
                    type: 'bar',
                    raw: barStr,
                    repeatStart,
                    repeatEnd,
                    resetStart,
                    ending,
                });
                i += barStr.length;
                continue;
            }
        }

        // Chord `[CEG]2`
        if (ch === '[') {
            const close = line.indexOf(']', i + 1);
            if (close > i) {
                const inner = line.slice(i + 1, close);
                const chordNotes = [];
                let k = 0;
                while (k < inner.length) {
                    if (/\s/.test(inner[k])) {
                        k++;
                        continue;
                    }
                    const p = readPitch(inner, k);
                    if (p) {
                        const dur = readDurationSuffix(inner, p.next);
                        chordNotes.push({ ...p, mult: dur.mult });
                        k = dur.next;
                        if (inner[k] === '-') {
                            chordNotes[chordNotes.length - 1].tie = true;
                            k++;
                        }
                    } else {
                        k++;
                    }
                }
                const after = readDurationSuffix(line, close + 1);
                let pNext = after.next;
                let tie = false;
                if (line[pNext] === '-') {
                    tie = true;
                    pNext++;
                }
                if (chordNotes.length) {
                    tokens.push({
                        type: 'chord',
                        notes: chordNotes,
                        mult: after.mult,
                        tie,
                    });
                }
                i = pNext;
                continue;
            }
        }

        // Broken rhythm > / <
        if (ch === '>' || ch === '<') {
            let count = 0;
            while (line[i + count] === ch) count++;
            tokens.push({ type: 'broken', dir: ch, count: Math.min(3, count) });
            i += count;
            continue;
        }

        // Rests z, x, Z, X
        if (ch === 'z' || ch === 'x' || ch === 'Z' || ch === 'X') {
            const isWholeMeasure = ch === 'Z' || ch === 'X';
            const dur = readDurationSuffix(line, i + 1);
            tokens.push({ type: 'rest', wholeMeasure: isWholeMeasure, mult: dur.mult });
            i = dur.next;
            continue;
        }

        // Note
        const pitch = readPitch(line, i);
        if (pitch) {
            const dur = readDurationSuffix(line, pitch.next);
            let nextPos = dur.next;
            let tie = false;
            if (line[nextPos] === '-') {
                tie = true;
                nextPos++;
            }
            tokens.push({
                type: 'note',
                step: pitch.step,
                octave: pitch.octave,
                explicitAcc: pitch.explicitAcc,
                mult: dur.mult,
                tie,
            });
            i = nextPos;
            continue;
        }

        // Tie outside note or miscellaneous decoration symbol (~, ., H, L, etc.)
        i++;
    }
}

/**
 * Parse ABC 2.1 text into canonical Cantus events & metadata.
 * @param {string} text
 * @param {{ defaultBpm?: number }} [options]
 */
export function parseAbc(text, options = {}) {
    if (typeof text !== 'string' || !text.trim()) {
        throw Error('Empty ABC tune.');
    }
    const lines = text.replace(/\r\n?/g, '\n').split('\n');

    let reference = '1';
    let title = '';
    let meter = { num: 4, den: 4, ratio: 1 };
    let unitLength = null;
    let tempo = parseTempo(String(options.defaultBpm || 120), 0.25);
    let key = parseKey('C');
    let inBody = false;
    let activeVoice = '1';

    /** @type {Map<string, { id: string, name: string, tokens: Array<any>, octaveShift: number }>} */
    const voiceMap = new Map();
    const ensureVoice = (id) => {
        const cleanId = String(id || '1').trim() || '1';
        let v = voiceMap.get(cleanId);
        if (!v) {
            v = { id: cleanId, name: cleanId, tokens: [], octaveShift: 0 };
            voiceMap.set(cleanId, v);
        }
        return v;
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('%')) continue;

        const fieldMatch = line.match(/^([A-Za-z]):(.*)$/);
        if (fieldMatch) {
            const fKey = fieldMatch[1];
            const fVal = fieldMatch[2].replace(/%.*$/, '').trim();
            if (fKey === 'X') {
                if (inBody) break; // Parse the first tune in a tunebook.
                reference = fVal || '1';
                continue;
            }
            if (fKey === 'T') {
                if (!title) title = fVal;
                continue;
            }
            if (fKey === 'M') {
                if (inBody) {
                    ensureVoice(activeVoice).tokens.push({ type: 'field', key: 'M', val: fVal });
                } else {
                    meter = parseMeter(fVal);
                }
                continue;
            }
            if (fKey === 'L') {
                if (inBody) {
                    ensureVoice(activeVoice).tokens.push({ type: 'field', key: 'L', val: fVal });
                } else {
                    unitLength = parseUnitLength(fVal);
                }
                continue;
            }
            if (fKey === 'Q') {
                if (inBody) {
                    ensureVoice(activeVoice).tokens.push({ type: 'field', key: 'Q', val: fVal });
                } else {
                    tempo = parseTempo(fVal, unitLength ?? 0.25);
                }
                continue;
            }
            if (fKey === 'V') {
                const parts = fVal.split(/\s+/);
                const id = parts[0] || '1';
                const v = ensureVoice(id);
                const nameMatch = fVal.match(/\bname\s*=\s*"([^"]+)"/i) || fVal.match(/\bnm\s*=\s*"([^"]+)"/i);
                if (nameMatch) v.name = nameMatch[1];
                const octMatch = fVal.match(/\boctave\s*=\s*([+-]?\d+)/i);
                if (octMatch) v.octaveShift = Number(octMatch[1]) || 0;
                activeVoice = id;
                continue;
            }
            if (fKey === 'K') {
                if (!inBody) {
                    key = parseKey(fVal);
                    inBody = true;
                } else {
                    ensureVoice(activeVoice).tokens.push({ type: 'field', key: 'K', val: fVal });
                }
                continue;
            }
            // Other header / lyric fields (C:, R:, w:, W:, P:, etc.)
            continue;
        }

        // Music line without preceding K: is treated as body if valid ABC starts or wait for K:
        inBody = true;
        tokenizeAbcBody(line, ensureVoice(activeVoice).tokens);
    }

    const baseUnitLength = unitLength ?? (meter.ratio < 0.75 ? 1 / 16 : 1 / 8);

    // Pre-route inline [V:id] switches if a single stream mixed voices via inline `[V:...]`.
    if (voiceMap.size >= 1) {
        const collected = [...voiceMap.values()];
        for (const v of collected) {
            if (!v.tokens.some((t) => t.type === 'field' && t.key === 'V')) continue;
            const original = v.tokens;
            v.tokens = [];
            let targetVoice = v;
            for (const t of original) {
                if (t.type === 'field' && t.key === 'V') {
                    const id = String(t.val).split(/\s+/)[0] || v.id;
                    targetVoice = ensureVoice(id);
                } else {
                    targetVoice.tokens.push(t);
                }
            }
        }
    }

    /** @type {Array<{ hz: number, voice: string, power: number, start: number, end: number }>} */
    const events = [];
    let measureCount = 0;

    for (const voiceObj of voiceMap.values()) {
        if (!voiceObj.tokens.length) continue;
        const expanded = expandRepeats(voiceObj.tokens);

        let curMeter = { ...meter };
        let curUnit = baseUnitLength;
        let curTempo = { ...tempo };
        let curKey = {
            label: key.label,
            sig: { ...key.sig },
            octaveShift: key.octaveShift + voiceObj.octaveShift,
        };
        /** @type {Map<string, number>} */
        const barAcc = new Map();
        /** @type {Map<number, { hz: number, voice: string, power: number, start: number, end: number }>} */
        const tiedEvents = new Map();

        let timeSec = 0;
        let tupletLeft = 0;
        let tupletScale = 1;
        let pendingBroken = null;
        let voiceMeasures = 1;

        for (let idx = 0; idx < expanded.length; idx++) {
            const tok = expanded[idx];
            if (tok.type === 'field') {
                if (tok.key === 'M') curMeter = parseMeter(tok.val);
                else if (tok.key === 'L') curUnit = parseUnitLength(tok.val);
                else if (tok.key === 'Q') curTempo = parseTempo(tok.val, curUnit);
                else if (tok.key === 'K') {
                    const nextKey = parseKey(tok.val);
                    curKey = {
                        label: nextKey.label,
                        sig: nextKey.sig,
                        octaveShift: nextKey.octaveShift + voiceObj.octaveShift,
                    };
                    barAcc.clear();
                }
                continue;
            }
            if (tok.type === 'bar') {
                barAcc.clear();
                voiceMeasures++;
                continue;
            }
            if (tok.type === 'tuplet') {
                const p = Math.max(2, tok.p);
                let q = tok.q;
                if (!q) {
                    if (p === 3) q = 2;
                    else if (p === 2 || p === 4 || p === 8) q = 3;
                    else if (p === 6) q = 2;
                    else q = curMeter.num % 3 === 0 && curMeter.den === 8 ? 3 : 2;
                }
                tupletScale = q / p;
                tupletLeft = Math.max(1, tok.r || p);
                continue;
            }
            if (tok.type === 'broken') {
                pendingBroken = tok;
                continue;
            }

            // Look ahead for broken rhythm operator right after this rhythmic item.
            let brokenFactor = 1;
            if (pendingBroken) {
                const amt = 1 - 0.5 ** pendingBroken.count;
                brokenFactor = pendingBroken.dir === '>' ? 1 - amt : 1 + amt;
                pendingBroken = null;
            } else if (expanded[idx + 1]?.type === 'broken') {
                const br = expanded[idx + 1];
                const amt = 1 - 0.5 ** br.count;
                brokenFactor = br.dir === '>' ? 1 + amt : 1 - amt;
            }

            const tupletFactor = tupletLeft > 0 ? tupletScale : 1;
            if (tupletLeft > 0) tupletLeft--;

            if (tok.type === 'rest') {
                const wholes = tok.wholeMeasure
                    ? curMeter.ratio * tok.mult
                    : curUnit * tok.mult * brokenFactor * tupletFactor;
                timeSec += wholes * curTempo.secPerWhole;
                continue;
            }

            if (tok.type === 'note') {
                const pitchKey = `${tok.step}${tok.octave}`;
                if (tok.explicitAcc !== null) barAcc.set(pitchKey, tok.explicitAcc);
                const acc = barAcc.has(pitchKey)
                    ? /** @type {number} */ (barAcc.get(pitchKey))
                    : curKey.sig[tok.step] ?? 0;
                const midi =
                    12 * (tok.octave + 1 + curKey.octaveShift) +
                    STEP_SEMITONE[tok.step] +
                    acc;
                const durSec =
                    curUnit * tok.mult * brokenFactor * tupletFactor * curTempo.secPerWhole;
                const start = timeSec;
                const end = start + Math.max(0.02, durSec);
                const tied = tiedEvents.get(midi);
                if (tied && Math.abs(tied.end - start) < 0.02) {
                    tied.end = end;
                    if (!tok.tie) tiedEvents.delete(midi);
                } else {
                    const ev = {
                        hz: noteHz(midi),
                        voice: voiceObj.id,
                        power: 0.65,
                        start,
                        end,
                    };
                    events.push(ev);
                    if (tok.tie) tiedEvents.set(midi, ev);
                }
                timeSec = end;
                continue;
            }

            if (tok.type === 'chord') {
                const leadMult = tok.notes[0]?.mult ?? 1;
                const stepWholes = curUnit * leadMult * tok.mult * brokenFactor * tupletFactor;
                const stepSec = Math.max(0.02, stepWholes * curTempo.secPerWhole);
                const chordPower = Math.max(0.25, 0.7 / Math.sqrt(tok.notes.length));
                for (const cn of tok.notes) {
                    const pitchKey = `${cn.step}${cn.octave}`;
                    if (cn.explicitAcc !== null) barAcc.set(pitchKey, cn.explicitAcc);
                    const acc = barAcc.has(pitchKey)
                        ? /** @type {number} */ (barAcc.get(pitchKey))
                        : curKey.sig[cn.step] ?? 0;
                    const midi =
                        12 * (cn.octave + 1 + curKey.octaveShift) +
                        STEP_SEMITONE[cn.step] +
                        acc;
                    const noteWholes =
                        curUnit * cn.mult * tok.mult * brokenFactor * tupletFactor;
                    const noteEnd =
                        timeSec + Math.max(0.02, noteWholes * curTempo.secPerWhole);
                    const tied = tiedEvents.get(midi);
                    if (tied && Math.abs(tied.end - timeSec) < 0.02) {
                        tied.end = noteEnd;
                        if (!tok.tie && !cn.tie) tiedEvents.delete(midi);
                    } else {
                        const ev = {
                            hz: noteHz(midi),
                            voice: voiceObj.id,
                            power: chordPower,
                            start: timeSec,
                            end: noteEnd,
                        };
                        events.push(ev);
                        if (tok.tie || cn.tie) tiedEvents.set(midi, ev);
                    }
                }
                timeSec += stepSec;
            }
        }
        measureCount = Math.max(measureCount, voiceMeasures);
    }

    events.sort((a, b) => a.start - b.start || a.hz - b.hz);
    const seconds = Math.max(
        events.reduce((m, e) => Math.max(m, e.end), 0),
        0.25,
    );

    return {
        events,
        seconds,
        title: title || `ABC Tune ${reference}`,
        metadata: {
            reference,
            title: title || `ABC Tune ${reference}`,
            meter: `${meter.num}/${meter.den}`,
            unitLength: baseUnitLength,
            tempo: Math.round(tempo.bpm),
            key: key.label,
            voices: [...voiceMap.values()].map((v) => ({ id: v.id, name: v.name })),
            measureCount,
        },
    };
}

/**
 * Convert ABC 2.1 text into a Cantus drive with non-enumerable `events` & `metadata`.
 * @param {string} text
 * @param {{ defaultBpm?: number }} [options]
 */
export function abcDrive(text, options = {}) {
    const parsed = parseAbc(text, options);
    if (!parsed.events.length) {
        throw Error('No usable pitched notes found in this ABC score.');
    }
    const { events, seconds, title, metadata } = parsed;
    const voiceWord = metadata.voices.length === 1 ? 'voice' : 'voices';
    const info =
        `${title} · ${events.length} pitched notes · ${metadata.voices.length} ${voiceWord} · ${metadata.meter} · K:${metadata.key} · ${metadata.tempo} BPM.`;

    const drive = spectrum('ABC', seconds, slotsTimer(events, seconds), info);
    Object.defineProperty(drive, 'events', { value: events });
    Object.defineProperty(drive, 'metadata', { value: metadata });
    return drive;
}
