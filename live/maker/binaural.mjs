// @ts-check
// Pure-JS, zero-dependency 1st-Order Ambisonics (SN3D / ACN: W, Y, Z, X)
// and analytical spherical-head binaural decoder (Woodworth ITD + Brown-Duda
// head-shadow ILD + subtle pinna shelf filter). Zero external SOFA files,
// zero network calls, and closure-free DSP factory for AudioWorklet serialization.

export const HEAD_RADIUS_M = 0.0875;
export const SPEED_OF_SOUND_M_S = 343;

/**
 * Clamp a number to [lo, hi], returning lo if non-finite.
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function clampFinite(v, lo, hi) {
    return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

/**
 * Encode a 3D world-space direction vector (Cantus convention: +X East, +Y Up, -Z North)
 * into 4-channel SN3D/ACN 1st-Order Ambisonics [W, Y, Z, X].
 *
 * At yaw=0, pitch=0 the listener faces North (-Z), so:
 *   X (ACN 3, front) = -dz
 *   Y (ACN 1, left)  = -dx
 *   Z (ACN 2, up)    = +dy
 *   W (ACN 0, omni)  = 1
 *
 * @param {number[]} dir
 * @returns {[number, number, number, number]}
 */
export function encodeFoaDirection(dir) {
    const dx = Number.isFinite(dir?.[0]) ? dir[0] : 0;
    const dy = Number.isFinite(dir?.[1]) ? dir[1] : 0;
    const dz = Number.isFinite(dir?.[2]) ? dir[2] : -1;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-10) return [1, 0, 0, 1];
    const ux = dx / len;
    const uy = dy / len;
    const uz = dz / len;
    // ACN order: [W, Y (left), Z (up), X (front)] with SN3D normalization (avoid -0)
    return [1, (-ux) || 0, uy || 0, (-uz) || 0];
}

/**
 * Encode spherical angles into SN3D/ACN 1st-Order Ambisonics [W, Y, Z, X].
 * Convention: azimuth > 0 is LEFT, azimuth < 0 is RIGHT, azimuth = 0 is FRONT;
 * elevation > 0 is UP.
 *
 * @param {number} azimuthRad
 * @param {number} [elevationRad=0]
 * @returns {[number, number, number, number]}
 */
export function encodeFoaAngles(azimuthRad, elevationRad = 0) {
    const az = Number.isFinite(azimuthRad) ? azimuthRad : 0;
    const el = clampFinite(elevationRad, -Math.PI * 0.5, Math.PI * 0.5);
    const cosEl = Math.cos(el);
    return [
        1,
        Math.sin(az) * cosEl, // Y (left)
        Math.sin(el),         // Z (up)
        Math.cos(az) * cosEl, // X (front)
    ];
}

/**
 * Rotate a 4-channel SN3D/ACN FOA vector [W, Y, Z, X] from world frame into the
 * listener's head frame given Cantus walker yaw and pitch (radians).
 *
 * Matches listener.mjs right-handed Y-up convention:
 *   yaw = 0 faces -Z (North); yaw = +PI/2 turns left to face -X (West);
 *   pitch > 0 looks upward toward +Y.
 *
 * Exact orthogonal SO(3) rotation on (Y, Z, X); W is invariant.
 *
 * @param {number[]} foa
 * @param {number} [yaw=0]
 * @param {number} [pitch=0]
 * @returns {[number, number, number, number]}
 */
export function rotateFoa(foa, yaw = 0, pitch = 0) {
    const W = Number.isFinite(foa?.[0]) ? foa[0] : 0;
    const Yw = Number.isFinite(foa?.[1]) ? foa[1] : 0;
    const Zw = Number.isFinite(foa?.[2]) ? foa[2] : 0;
    const Xw = Number.isFinite(foa?.[3]) ? foa[3] : 0;
    const cy = Math.cos(Number.isFinite(yaw) ? yaw : 0);
    const sy = Math.sin(Number.isFinite(yaw) ? yaw : 0);
    const cp = Math.cos(Number.isFinite(pitch) ? pitch : 0);
    const sp = Math.sin(Number.isFinite(pitch) ? pitch : 0);

    // Yaw around +Z (up): maps world (front=Xw, left=Yw) into yawed frame
    const front0 = sy * Yw + cy * Xw;
    const left0 = cy * Yw - sy * Xw;
    const up0 = Zw;

    // Pitch around left0 axis (looking up rotates +up into +front)
    const front = cp * front0 + sp * up0;
    const up = -sp * front0 + cp * up0;
    return [W, left0, up, front];
}

/**
 * Analytical Woodworth spherical-head Interaural Time Difference (seconds).
 * Convention: azimuthRad > 0 is LEFT -> returns positive ITD (left ear arrives earlier);
 * azimuthRad < 0 is RIGHT -> returns negative ITD (right ear arrives earlier).
 *
 * @param {number} azimuthRad
 * @param {number} [headRadiusM=0.0875]
 * @param {number} [speedOfSound=343]
 * @returns {number}
 */
export function woodworthItdSec(azimuthRad, headRadiusM = HEAD_RADIUS_M, speedOfSound = SPEED_OF_SOUND_M_S) {
    const az = Number.isFinite(azimuthRad) ? azimuthRad : 0;
    // Lateral angle theta in [-PI/2, +PI/2] from median plane (sin(theta) = sin(az))
    const sinTheta = Math.max(-1, Math.min(1, Math.sin(az)));
    const theta = Math.asin(sinTheta);
    return (headRadiusM / speedOfSound) * (theta + sinTheta);
}

/**
 * Analytical Woodworth per-ear propagation delays (non-negative, relative to ipsilateral contact)
 * and ear incidence angles [0, PI] for a head-frame unit vector [front, left, up].
 *
 * @param {number[]} dirHead - [front (X_a), left (Y_a), up (Z_a)]
 * @param {number} [headRadiusM=0.0875]
 * @param {number} [speedOfSound=343]
 * @returns {{ delayLeftSec: number, delayRightSec: number, itdSec: number, angleLeftRad: number, angleRightRad: number }}
 */
export function woodworthEarDelaysSec(dirHead, headRadiusM = HEAD_RADIUS_M, speedOfSound = SPEED_OF_SOUND_M_S) {
    const fx = Number.isFinite(dirHead?.[0]) ? dirHead[0] : 1;
    const ly = Number.isFinite(dirHead?.[1]) ? dirHead[1] : 0;
    const uz = Number.isFinite(dirHead?.[2]) ? dirHead[2] : 0;
    const len = Math.hypot(fx, ly, uz) || 1;
    const y = Math.max(-1, Math.min(1, ly / len));
    const tau0 = headRadiusM / speedOfSound;
    const angleLeftRad = Math.acos(y);
    const angleRightRad = Math.acos(-y);
    const delayForAngle = (alpha) =>
        alpha <= Math.PI * 0.5
            ? tau0 * (1 - Math.cos(alpha))
            : tau0 * (1 + (alpha - Math.PI * 0.5));
    const delayLeftSec = delayForAngle(angleLeftRad);
    const delayRightSec = delayForAngle(angleRightRad);
    // Positive itdSec means left ear leads right ear (source on left, y > 0)
    return {
        delayLeftSec,
        delayRightSec,
        itdSec: delayRightSec - delayLeftSec,
        angleLeftRad,
        angleRightRad,
    };
}

/**
 * Brown-Duda (1998) structural spherical-head shadow filter (1st-order bilinear IIR).
 * Guarantees unity DC gain (waves diffract around head at low frequency) and
 * smooth head-shadow attenuation on the contralateral ear at high frequency.
 * Strictly stable (|a1| < 1) for all sample rates.
 *
 * @param {number} earAngleRad - Incidence angle to ear axis in [0, PI] (0 = ipsilateral, PI = contralateral)
 * @param {number} sampleRate
 * @param {number} [headRadiusM=0.0875]
 * @param {number} [speedOfSound=343]
 * @returns {{ b0: number, b1: number, a1: number, alphaInf: number }}
 */
export function brownDudaShadowCoeffs(earAngleRad, sampleRate, headRadiusM = HEAD_RADIUS_M, speedOfSound = SPEED_OF_SOUND_M_S) {
    const fs = clampFinite(sampleRate, 8000, 192000);
    const angle = clampFinite(earAngleRad, 0, Math.PI);
    const alphaMin = 0.14;
    const thetaMin = (150 * Math.PI) / 180;
    const clampedAngle = Math.min(angle, thetaMin);
    // Normalize so median plane (PI/2) is close to 1.0, ipsilateral boosts ~1.48x, contralateral shadows to ~0.14x
    const rawAlpha = (1 + alphaMin * 0.5) + (1 - alphaMin * 0.5) * Math.cos((clampedAngle / thetaMin) * Math.PI);
    const alphaInf = Math.max(alphaMin, Math.min(2.0, rawAlpha / 1.05));
    // Bilinear transform of H(s) = (1 + alphaInf * s / w0) / (1 + s / w0), w0 = 2 * c / a
    const K = (fs * headRadiusM) / speedOfSound;
    const denom = 1 + K;
    return {
        b0: (1 + alphaInf * K) / denom,
        b1: (1 - alphaInf * K) / denom,
        a1: (1 - K) / denom,
        alphaInf,
    };
}

/**
 * Subtle 1st-order pinna shelf filter for front/back and elevation cues.
 * Unity DC gain; gentle high-frequency lift in front/above, mild roll-off behind/below.
 *
 * @param {number} front - Head-frame X_a in [-1, 1]
 * @param {number} up - Head-frame Z_a in [-1, 1]
 * @param {number} sampleRate
 * @returns {{ b0: number, b1: number, a1: number, hfGain: number }}
 */
export function pinnaShelfCoeffs(front, up, sampleRate) {
    const fs = clampFinite(sampleRate, 8000, 192000);
    const x = clampFinite(front, -1, 1);
    const z = clampFinite(up, -1, 1);
    const hfGain = Math.max(0.72, Math.min(1.25, 1 + 0.14 * x + 0.10 * z));
    const fc = 3600;
    const w0 = 2 * Math.PI * Math.min(fc, fs * 0.42);
    const K = (2 * fs) / w0;
    const denom = 1 + K;
    return {
        b0: (1 + hfGain * K) / denom,
        b1: (1 - hfGain * K) / denom,
        a1: (1 - K) / denom,
        hfGain,
    };
}

/**
 * Closure-free 1st-Order Ambisonics (SN3D/ACN) to Binaural decoder using a
 * 6-point octahedral virtual speaker layout with analytical Woodworth ITD,
 * Brown-Duda spherical-head shadow ILD filters, and subtle pinna shelves.
 *
 * IMPORTANT: Keep this function 100% closure-free so grouped-fdn.mjs can serialize
 * it directly into the offline AudioWorklet Blob via `.toString()`.
 *
 * @param {number} sampleRate
 * @param {{ headRadiusM?: number, speedOfSound?: number }} [options]
 */
export function createFoaBinauralDecoder(sampleRate, options) {
    const fs = Number.isFinite(sampleRate) ? Math.max(8000, Math.min(192000, sampleRate)) : 48000;
    const headR = Number.isFinite(options?.headRadiusM) ? options.headRadiusM : 0.0875;
    const speed = Number.isFinite(options?.speedOfSound) ? options.speedOfSound : 343;
    const tau0 = headR / speed;

    // 6 octahedral virtual speakers in head frame: [front (X), left (Y), up (Z)]
    // Exact 1st-order spherical 3-design; pure lateral speakers (+/-Y) preserve full Woodworth ITD & Brown-Duda ILD.
    const speakers = [
        [0, 1, 0],   // Left (+90 deg)
        [0, -1, 0],  // Right (-90 deg)
        [1, 0, 0],   // Front (0 deg)
        [-1, 0, 0],  // Back (180 deg)
        [0, 0, 1],   // Up (+90 deg el)
        [0, 0, -1],  // Down (-90 deg el)
    ];

    const alphaMin = 0.14;
    const thetaMin = (150 * Math.PI) / 180;
    const Kbd = (fs * headR) / speed;
    const bdDenom = 1 + Kbd;
    const pinnaW0 = 2 * Math.PI * Math.min(3600, fs * 0.42);
    const Kp = (2 * fs) / pinnaW0;
    const pDenom = 1 + Kp;

    // Delay line length: max Woodworth delay ~ 0.7 ms -> 256 samples covers up to 192 kHz comfortably
    const delayMask = 255;
    const delaySize = 256;

    const makeFilterSpec = (vx, vy, vz, earSign) => {
        // earSign: +1 = Left ear (+Y), -1 = Right ear (-Y)
        const angle = Math.acos(Math.max(-1, Math.min(1, vy * earSign)));
        const delaySec = angle <= Math.PI * 0.5
            ? tau0 * (1 - Math.cos(angle))
            : tau0 * (1 + (angle - Math.PI * 0.5));
        const delaySamples = delaySec * fs;
        const clampedAngle = Math.min(angle, thetaMin);
        const rawAlpha = (1 + alphaMin * 0.5) + (1 - alphaMin * 0.5) * Math.cos((clampedAngle / thetaMin) * Math.PI);
        const alphaInf = Math.max(alphaMin, Math.min(2.0, rawAlpha / 1.05));
        const bdB0 = (1 + alphaInf * Kbd) / bdDenom;
        const bdB1 = (1 - alphaInf * Kbd) / bdDenom;
        const bdA1 = (1 - Kbd) / bdDenom;
        const hfGain = Math.max(0.72, Math.min(1.25, 1 + 0.14 * vx + 0.10 * vz));
        const pB0 = (1 + hfGain * Kp) / pDenom;
        const pB1 = (1 - hfGain * Kp) / pDenom;
        const pA1 = (1 - Kp) / pDenom;
        return {
            delayInt: Math.floor(delaySamples),
            delayFrac: delaySamples - Math.floor(delaySamples),
            bdB0, bdB1, bdA1,
            pB0, pB1, pA1,
            bdX1: 0, bdY1: 0,
            pX1: 0, pY1: 0,
        };
    };

    const spkState = speakers.map(([vx, vy, vz]) => ({
        vx, vy, vz,
        buf: new Float32Array(delaySize),
        head: 0,
        left: makeFilterSpec(vx, vy, vz, 1),
        right: makeFilterSpec(vx, vy, vz, -1),
    }));

    const outPair = [0, 0];

    /**
     * Process a single SN3D/ACN FOA sample (W, Y, Z, X) in world frame, rotated by (yaw, pitch),
     * returning a reusable 2-element [left, right] array.
     *
     * @param {number} W
     * @param {number} Yw
     * @param {number} Zw
     * @param {number} Xw
     * @param {number} [yaw=0]
     * @param {number} [pitch=0]
     * @returns {number[]}
     */
    function processSample(W, Yw, Zw, Xw, yaw = 0, pitch = 0) {
        const cy = Math.cos(yaw);
        const sy = Math.sin(yaw);
        const cp = Math.cos(pitch);
        const sp = Math.sin(pitch);

        const front0 = sy * Yw + cy * Xw;
        const left0 = cy * Yw - sy * Xw;
        const X = cp * front0 + sp * Zw;
        const Y = left0;
        const Z = -sp * front0 + cp * Zw;

        let outL = 0;
        let outR = 0;
        // Strictly non-negative in-phase 1st-order decode across 6 octahedral virtual speakers:
        // sum of weights === 1, strictly monotonic Woodworth ITD and Brown-Duda ILD from 0 to +/-90 deg.
        const invN = 1 / 6;
        for (let s = 0; s < 6; s++) {
            const st = spkState[s];
            const feed = invN * (W + (st.vx * X + st.vy * Y + st.vz * Z));
            const h = st.head;
            st.buf[h] = feed;

            // Left ear fractional Woodworth delay -> Brown-Duda shadow -> Pinna shelf
            const fl = st.left;
            const iL0 = (h - fl.delayInt) & delayMask;
            const iL1 = (iL0 - 1) & delayMask;
            const dL = st.buf[iL0] + fl.delayFrac * (st.buf[iL1] - st.buf[iL0]);
            const bdL = fl.bdB0 * dL + fl.bdB1 * fl.bdX1 - fl.bdA1 * fl.bdY1;
            fl.bdX1 = dL;
            fl.bdY1 = bdL;
            const pL = fl.pB0 * bdL + fl.pB1 * fl.pX1 - fl.pA1 * fl.pY1;
            fl.pX1 = bdL;
            fl.pY1 = pL;
            outL += pL;

            // Right ear fractional Woodworth delay -> Brown-Duda shadow -> Pinna shelf
            const fr = st.right;
            const iR0 = (h - fr.delayInt) & delayMask;
            const iR1 = (iR0 - 1) & delayMask;
            const dR = st.buf[iR0] + fr.delayFrac * (st.buf[iR1] - st.buf[iR0]);
            const bdR = fr.bdB0 * dR + fr.bdB1 * fr.bdX1 - fr.bdA1 * fr.bdY1;
            fr.bdX1 = dR;
            fr.bdY1 = bdR;
            const pR = fr.pB0 * bdR + fr.pB1 * fr.pX1 - fr.pA1 * fr.pY1;
            fr.pX1 = bdR;
            fr.pY1 = pR;
            outR += pR;

            st.head = (h + 1) & delayMask;
        }
        outPair[0] = outL;
        outPair[1] = outR;
        return outPair;
    }

    function reset() {
        for (let s = 0; s < 6; s++) {
            const st = spkState[s];
            st.buf.fill(0);
            st.head = 0;
            st.left.bdX1 = st.left.bdY1 = st.left.pX1 = st.left.pY1 = 0;
            st.right.bdX1 = st.right.bdY1 = st.right.pX1 = st.right.pY1 = 0;
        }
    }

    return { processSample, reset, sampleRate: fs };
}

/**
 * Decode a 4-channel SN3D/ACN FOA buffer [W, Y, Z, X] into binaural stereo { left, right },
 * applying live listener yaw/pitch rotation and analytical spherical-head binaural decoding.
 *
 * @param {Float32Array[]} foaChannels - [W, Y, Z, X]
 * @param {number} [sampleRate=48000]
 * @param {{ yaw?: number, pitch?: number, headRadiusM?: number, speedOfSound?: number }} [options]
 * @returns {{ left: Float32Array, right: Float32Array }}
 */
export function decodeFoaBufferToBinaural(foaChannels, sampleRate = 48000, options = {}) {
    if (!Array.isArray(foaChannels) || foaChannels.length < 4) {
        throw Error('decodeFoaBufferToBinaural requires 4 SN3D/ACN channels [W, Y, Z, X].');
    }
    const [W, Y, Z, X] = foaChannels;
    const len = W.length;
    const yaw = Number.isFinite(options.yaw) ? options.yaw : 0;
    const pitch = Number.isFinite(options.pitch) ? options.pitch : 0;
    const decoder = createFoaBinauralDecoder(sampleRate, options);
    const left = new Float32Array(len);
    const right = new Float32Array(len);
    for (let i = 0; i < len; i++) {
        const pair = decoder.processSample(W[i], Y[i], Z[i], X[i], yaw, pitch);
        left[i] = pair[0];
        right[i] = pair[1];
    }
    return { left, right };
}
