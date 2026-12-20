// @ts-check
// Chew's 3D helical Spiral Array harmonic tension engine (zero-dependency, deterministic).
// Reference: Elaine Chew, "Towards a Mathematical Model of Tonality" (2000).
// Pitch classes sit along the line of fifths on a helix of radius r = 1 and pitch height h = sqrt(2/15).

export const SPIRAL_RADIUS = 1;
export const SPIRAL_HEIGHT = Math.sqrt(2 / 15);

/** @type {readonly string[]} */
export const PITCH_CLASS_NAMES = Object.freeze([
    'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B',
]);

// Canonical line-of-fifths index mod 12 mapped from pitch class pc in 0..11:
// 0=C->0, 7=G->1, 2=D->2, 9=A->3, 4=E->4, 11=B->5, 6=F#->6, 1=Db->7, 8=Ab->8, 3=Eb->9, 10=Bb->10, 5=F->11.
const PC_TO_FIFTH_MOD12 = Object.freeze([0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5]);
const FIFTH_MOD12_TO_PC = Object.freeze([0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5]);

// Chew's canonical triad/key weights (w1 > w2 > w3, sum = 1)
const MAJOR_TRIAD_WEIGHTS = Object.freeze([0.516, 0.315, 0.169]); // root (k), fifth (k+1), third (k+4)
const MINOR_TRIAD_WEIGHTS = Object.freeze([0.516, 0.315, 0.169]); // root (k), fifth (k+1), minor third (k-3)
const KEY_CHORD_WEIGHTS = Object.freeze([0.536, 0.274, 0.19]); // I, V, IV (major) or i, v, iv (minor)

/**
 * @param {number} x
 * @param {number} [d=4]
 */
function round(x, d = 4) {
    if (!Number.isFinite(x)) return 0;
    const f = 10 ** d;
    return Math.round(x * f) / f;
}

/**
 * @param {[number, number, number]} a
 * @param {[number, number, number]} b
 * @returns {number}
 */
export function spiralDistance(a, b) {
    const dx = a[0] - b[0];
    const dy = a[1] - b[1];
    const dz = a[2] - b[2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Map a pitch class (0=C..11=B) to its closest integer line-of-fifths index
 * within [refFifth - 5, refFifth + 6] so diatonic neighbors stay adjacent on the helix.
 * @param {number} pitchClass
 * @param {number} [refFifth=0]
 * @returns {number}
 */
export function pitchClassToFifth(pitchClass, refFifth = 0) {
    const pc = ((Math.round(pitchClass) % 12) + 12) % 12;
    const raw = PC_TO_FIFTH_MOD12[pc];
    const refMod = ((Math.round(refFifth) % 12) + 12) % 12;
    let diff = ((raw - refMod) % 12 + 12) % 12;
    if (diff > 6) diff -= 12;
    return Math.round(refFifth) + diff;
}

/**
 * Embed an integer line-of-fifths index k onto Chew's 3D Spiral Array helix.
 * P(k) = [r * sin(k * pi/2), r * cos(k * pi/2), k * h].
 * @param {number} fifthIndex
 * @param {{ radius?: number, height?: number }} [options]
 * @returns {[number, number, number]}
 */
export function pitchClassToSpiral(fifthIndex, options = {}) {
    const r = Number.isFinite(options.radius) ? options.radius : SPIRAL_RADIUS;
    const h = Number.isFinite(options.height) ? options.height : SPIRAL_HEIGHT;
    const k = Number.isFinite(fifthIndex) ? fifthIndex : 0;
    const angle = k * (Math.PI * 0.5);
    return [
        round(r * Math.sin(angle), 6),
        round(r * Math.cos(angle), 6),
        round(k * h, 6),
    ];
}

/**
 * Compute canonical triad Center of Effect (CE) in Spiral Array space.
 * @param {number} rootFifth
 * @param {'major' | 'minor'} mode
 * @returns {[number, number, number]}
 */
function triadCE(rootFifth, mode) {
    const thirdOffset = mode === 'major' ? 4 : -3;
    const pRoot = pitchClassToSpiral(rootFifth);
    const pFifth = pitchClassToSpiral(rootFifth + 1);
    const pThird = pitchClassToSpiral(rootFifth + thirdOffset);
    const w = mode === 'major' ? MAJOR_TRIAD_WEIGHTS : MINOR_TRIAD_WEIGHTS;
    return [
        w[0] * pRoot[0] + w[1] * pFifth[0] + w[2] * pThird[0],
        w[0] * pRoot[1] + w[1] * pFifth[1] + w[2] * pThird[1],
        w[0] * pRoot[2] + w[1] * pFifth[2] + w[2] * pThird[2],
    ];
}

/**
 * Compute canonical key Center of Effect (CE) from I, V, IV triads.
 * @param {number} keyFifth
 * @param {'major' | 'minor'} mode
 * @returns {[number, number, number]}
 */
export function keyCenterOfEffect(keyFifth, mode = 'major') {
    const cTonic = triadCE(keyFifth, mode);
    const cDom = triadCE(keyFifth + 1, mode === 'major' ? 'major' : 'major');
    const cSub = triadCE(keyFifth - 1, mode);
    const w = KEY_CHORD_WEIGHTS;
    return [
        w[0] * cTonic[0] + w[1] * cDom[0] + w[2] * cSub[0],
        w[0] * cTonic[1] + w[1] * cDom[1] + w[2] * cSub[1],
        w[0] * cTonic[2] + w[1] * cDom[2] + w[2] * cSub[2],
    ];
}

/**
 * Convert a 12-bin chroma vector into weighted 3D Spiral Array points relative to refFifth.
 * @param {ArrayLike<number>} chroma
 * @param {number} [refFifth=0]
 * @param {number} [minWeight=0.05]
 * @returns {Array<{ position: [number, number, number], weight: number, pitchClass: number, fifthIndex: number }>}
 */
export function chromaToSpiralPoints(chroma, refFifth = 0, minWeight = 0.05) {
    if (!chroma || chroma.length < 12) return [];
    let maxVal = 0;
    for (let pc = 0; pc < 12; pc++) {
        const v = Number(chroma[pc]) || 0;
        if (v > maxVal) maxVal = v;
    }
    if (maxVal <= 1e-12) return [];
    const cutoff = maxVal * Math.max(0, minWeight);
    /** @type {Array<{ position: [number, number, number], weight: number, pitchClass: number, fifthIndex: number }>} */
    const points = [];
    for (let pc = 0; pc < 12; pc++) {
        const weight = Number(chroma[pc]) || 0;
        if (weight <= cutoff) continue;
        const fifthIndex = pitchClassToFifth(pc, refFifth);
        points.push({
            position: pitchClassToSpiral(fifthIndex),
            weight,
            pitchClass: pc,
            fifthIndex,
        });
    }
    return points;
}

/**
 * Compute the weighted Center of Effect (CE) for either:
 * - a 12-bin chroma vector (number[]) mapped relative to refFifth, OR
 * - an array of weighted 3D points ({ position, weight } or { pos, weight } or [x, y, z]).
 * @param {ArrayLike<number> | Array<{ position?: [number, number, number], pos?: [number, number, number], weight?: number } | [number, number, number]>} input
 * @param {number} [refFifth=0]
 * @returns {[number, number, number] | null}
 */
export function computeCenterOfEffect(input, refFifth = 0) {
    if (!input || !input.length) return null;

    // 12-bin chroma vector path
    if (typeof input[0] === 'number' && input.length === 12) {
        const points = chromaToSpiralPoints(/** @type {ArrayLike<number>} */ (input), refFifth, 0);
        if (!points.length) return null;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let wSum = 0;
        for (const p of points) {
            sx += p.position[0] * p.weight;
            sy += p.position[1] * p.weight;
            sz += p.position[2] * p.weight;
            wSum += p.weight;
        }
        if (wSum <= 1e-12) return null;
        return [round(sx / wSum, 6), round(sy / wSum, 6), round(sz / wSum, 6)];
    }

    // Weighted point list path
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let wSum = 0;
    for (let i = 0; i < input.length; i++) {
        const item = input[i];
        if (!item) continue;
        let pos = null;
        let weight = 1;
        if (Array.isArray(item) && item.length >= 3) {
            pos = item;
        } else if (typeof item === 'object' && !Array.isArray(item)) {
            pos = item.position ?? item.pos ?? null;
            if (Number.isFinite(item.weight)) weight = item.weight;
        }
        if (!pos || weight <= 0) continue;
        const x = Number(pos[0]);
        const y = Number(pos[1]);
        const z = Number(pos[2]);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
        sx += x * weight;
        sy += y * weight;
        sz += z * weight;
        wSum += weight;
    }
    if (wSum <= 1e-12) return null;
    return [round(sx / wSum, 6), round(sy / wSum, 6), round(sz / wSum, 6)];
}

/**
 * Compute Cloud Diameter: maximum pairwise Euclidean distance between active points
 * in a pitch-class cloud. Tritones and diminished/dominant-seventh clouds yield strictly
 * larger diameters than consonant fifths or triads.
 * @param {Array<{ position: [number, number, number] } | [number, number, number]>} points
 * @returns {number}
 */
export function computeCloudDiameter(points) {
    if (!Array.isArray(points) || points.length < 2) return 0;
    let maxDist = 0;
    for (let i = 0; i < points.length; i++) {
        const rawA = points[i];
        const a = Array.isArray(rawA) ? rawA : rawA?.position;
        if (!a) continue;
        for (let j = i + 1; j < points.length; j++) {
            const rawB = points[j];
            const b = Array.isArray(rawB) ? rawB : rawB?.position;
            if (!b) continue;
            const d = spiralDistance(/** @type {[number, number, number]} */ (a), /** @type {[number, number, number]} */ (b));
            if (d > maxDist) maxDist = d;
        }
    }
    return round(maxDist, 4);
}

/**
 * Estimate the global key Center of Effect across a sequence of 12-bin chroma vectors.
 * Evaluates all 12 major and 12 minor candidate keys strictly on the circle of fifths
 * (transposition-invariant, zero bias toward C major).
 * @param {Array<ArrayLike<number>>} chromas
 * @returns {{ keyFifth: number, keyPitchClass: number, keyName: string, mode: 'major' | 'minor', keyCE: [number, number, number] } | null}
 */
export function findGlobalKey(chromas) {
    if (!Array.isArray(chromas) || !chromas.length) return null;
    const globalChroma = new Float64Array(12);
    let totalEnergy = 0;
    for (const c of chromas) {
        if (!c || c.length < 12) continue;
        let normSq = 0;
        for (let pc = 0; pc < 12; pc++) {
            const v = Number(c[pc]) || 0;
            normSq += v * v;
        }
        if (normSq <= 1e-12) continue;
        for (let pc = 0; pc < 12; pc++) {
            const v = Number(c[pc]) || 0;
            globalChroma[pc] += v;
            totalEnergy += v;
        }
    }
    if (totalEnergy <= 1e-12) return null;

    // Combine Euclidean proximity of global CE to canonical key CE with diatonic pitch-class support
    // so both chordal sequences (e.g. C -> G7 -> C) and balanced I/V cadences select the true tonic.
    const MAJOR_OFFSETS = [0, 2, 4, 5, 7, 9, 11];
    const MINOR_OFFSETS = [0, 2, 3, 5, 7, 8, 10];
    let bestScore = Infinity;
    /** @type {{ keyFifth: number, keyPitchClass: number, keyName: string, mode: 'major' | 'minor', keyCE: [number, number, number] } | null} */
    let best = null;

    for (let k0 = 0; k0 < 12; k0++) {
        const rootPC = FIFTH_MOD12_TO_PC[k0];
        const ce = computeCenterOfEffect(globalChroma, k0);
        if (!ce) continue;
        for (const mode of /** @type {const} */ (['major', 'minor'])) {
            const kCE = keyCenterOfEffect(k0, mode);
            const ceDist = spiralDistance(ce, kCE);
            const offsets = mode === 'major' ? MAJOR_OFFSETS : MINOR_OFFSETS;
            let inKey = 0;
            for (const off of offsets) inKey += globalChroma[(rootPC + off) % 12];
            const outOfKeyPenalty = (1 - inKey / totalEnergy) * 2.0;
            const rootSupport = globalChroma[rootPC] / totalEnergy;
            const thirdSupport = globalChroma[(rootPC + (mode === 'major' ? 4 : 3)) % 12] / totalEnergy;
            const score = ceDist + outOfKeyPenalty - 0.35 * rootSupport - 0.15 * thirdSupport;
            if (score < bestScore - 1e-9) {
                bestScore = score;
                best = {
                    keyFifth: k0,
                    keyPitchClass: rootPC,
                    keyName: `${PITCH_CLASS_NAMES[rootPC]} ${mode}`,
                    mode,
                    keyCE: [round(kCE[0], 6), round(kCE[1], 6), round(kCE[2], 6)],
                };
            }
        }
    }
    return best;
}

/**
 * Analyze a sequence of analysis groups or raw 12-bin chroma vectors using Chew's Spiral Array.
 * Produces deterministic `tensileStrain`, `cloudMomentum`, and `cloudDiameter` curves.
 * @param {Array<{ chroma?: ArrayLike<number> } | ArrayLike<number>>} groupsOrChromas
 * @param {{ keyFifth?: number, mode?: 'major' | 'minor', activeThreshold?: number }} [options]
 */
export function analyzeSpiralArray(groupsOrChromas, options = {}) {
    const items = Array.isArray(groupsOrChromas) ? groupsOrChromas : [];
    const chromas = items.map((g) => (Array.isArray(g) ? g : (/** @type {{ chroma?: ArrayLike<number> }} */ (g)?.chroma || [])));
    const activeThreshold = Number.isFinite(options.activeThreshold) ? options.activeThreshold : 0.08;

    let key = null;
    if (Number.isInteger(options.keyFifth)) {
        const kf = ((options.keyFifth % 12) + 12) % 12;
        const mode = options.mode === 'minor' ? 'minor' : 'major';
        const pc = FIFTH_MOD12_TO_PC[kf];
        const kCE = keyCenterOfEffect(kf, mode);
        key = {
            keyFifth: kf,
            keyPitchClass: pc,
            keyName: `${PITCH_CLASS_NAMES[pc]} ${mode}`,
            mode,
            keyCE: /** @type {[number, number, number]} */ ([round(kCE[0], 6), round(kCE[1], 6), round(kCE[2], 6)]),
        };
    } else {
        key = findGlobalKey(chromas);
    }

    if (!key) {
        return {
            key: null,
            keyCE: null,
            tensileStrain: chromas.map(() => 0),
            cloudMomentum: chromas.map(() => 0),
            cloudDiameter: chromas.map(() => 0),
            summary: {
                meanStrain: 0,
                maxStrain: 0,
                meanMomentum: 0,
                maxMomentum: 0,
                meanDiameter: 0,
                maxDiameter: 0,
            },
        };
    }

    /** @type {number[]} */
    const tensileStrain = [];
    /** @type {number[]} */
    const cloudMomentum = [];
    /** @type {number[]} */
    const cloudDiameter = [];
    /** @type {[number, number, number] | null} */
    let prevCE = null;

    let strainSum = 0;
    let maxStrain = 0;
    let momentumSum = 0;
    let maxMomentum = 0;
    let diameterSum = 0;
    let maxDiameter = 0;
    let activeCount = 0;

    for (let i = 0; i < chromas.length; i++) {
        const chroma = chromas[i];
        const points = chromaToSpiralPoints(chroma, key.keyFifth, activeThreshold);
        const ce = points.length ? computeCenterOfEffect(points, key.keyFifth) : null;
        if (!ce) {
            tensileStrain.push(0);
            cloudMomentum.push(0);
            cloudDiameter.push(0);
            prevCE = null;
            continue;
        }
        const strain = round(spiralDistance(ce, key.keyCE), 4);
        const momentum = prevCE ? round(spiralDistance(ce, prevCE), 4) : 0;
        const diameter = computeCloudDiameter(points);
        prevCE = ce;

        tensileStrain.push(strain);
        cloudMomentum.push(momentum);
        cloudDiameter.push(diameter);

        strainSum += strain;
        if (strain > maxStrain) maxStrain = strain;
        momentumSum += momentum;
        if (momentum > maxMomentum) maxMomentum = momentum;
        diameterSum += diameter;
        if (diameter > maxDiameter) maxDiameter = diameter;
        activeCount++;
    }

    const denom = Math.max(1, activeCount);
    const momDenom = Math.max(1, activeCount - 1);
    return {
        key: {
            pitchClass: key.keyPitchClass,
            name: key.keyName,
            mode: key.mode,
            fifthIndex: key.keyFifth,
        },
        keyCE: key.keyCE,
        tensileStrain,
        cloudMomentum,
        cloudDiameter,
        summary: {
            meanStrain: round(strainSum / denom, 4),
            maxStrain: round(maxStrain, 4),
            meanMomentum: round(momentumSum / momDenom, 4),
            maxMomentum: round(maxMomentum, 4),
            meanDiameter: round(diameterSum / denom, 4),
            maxDiameter: round(maxDiameter, 4),
        },
    };
}
