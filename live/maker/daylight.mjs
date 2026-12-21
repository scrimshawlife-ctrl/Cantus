// @ts-check
import * as T from 'three';
import { PMREMGenerator } from 'three/webgpu';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS = 6360000;
const ATMOSPHERE_RADIUS = 6420000;
const H_RAYLEIGH = 7994;
const H_MIE = 1200;
// Physical Rayleigh, Mie, and ozone extinction coefficients (m^-1) at RGB (680, 550, 440 nm)
const BETA_R = [5.802e-6, 13.558e-6, 33.1e-6];
const BETA_M_BASE = 21.0e-6;
const BETA_O = [0.65e-6, 1.881e-6, 0.085e-6];
const MIE_G = 0.76;

export const SOLAR_CLOCK_BOUNDS = Object.freeze({
    latitudeMin: -60,
    latitudeMax: 60,
    dayMin: 1,
    dayMax: 365,
    hourMin: 5,
    hourMax: 20,
});

export const DEFAULT_SOLAR_CLOCK = Object.freeze({
    enabled: false,
    latitudeDeg: 45,
    dayOfYear: 172,
    solarHour: 9.5,
});

export const ARCHITECTURAL_LIGHTING_PRESETS = Object.freeze({
    morning: Object.freeze({
        id: 'morning',
        nishita: true,
        turbidity: 2.0,
        sunColor: 0xfff0d8,
        sunIntensity: 3.35,
        hemiSkyColor: 0xdbe2ea,
        hemiGroundColor: 0xe2cba8,
        hemiIntensity: 0.56,
        bounceColor: 0xf4e3c8,
        bounceIntensity: 0.26,
        exposure: 1.08,
        envIntensity: 0.42,
        fogColor: 0xe9e1d4,
        fogDensity: 0.0032,
        horizonGroundColor: 0xb6afa0,
        skyZenith: Object.freeze([0.22, 0.44, 0.72]),
        skyHorizon: Object.freeze([0.96, 0.87, 0.74]),
        skyGround: Object.freeze([0.68, 0.64, 0.57]),
        sunDiscColor: Object.freeze([1.0, 0.95, 0.86]),
        sunDiscStrength: 1.1,
        castShadow: true,
        architecturalWash: false,
    }),
    golden: Object.freeze({
        id: 'golden',
        sunAltitudeOverrideDeg: 14,
        sunAzimuthOffsetDeg: 16,
        nishita: true,
        turbidity: 3.4,
        sunColor: 0xffba70,
        sunIntensity: 3.65,
        hemiSkyColor: 0x9cb5d8,
        hemiGroundColor: 0xd9a878,
        hemiIntensity: 0.48,
        bounceColor: 0xf0be86,
        bounceIntensity: 0.30,
        exposure: 1.06,
        envIntensity: 0.38,
        fogColor: 0xe6cdb0,
        fogDensity: 0.0040,
        horizonGroundColor: 0xa6947c,
        skyZenith: Object.freeze([0.16, 0.30, 0.54]),
        skyHorizon: Object.freeze([0.98, 0.68, 0.42]),
        skyGround: Object.freeze([0.64, 0.52, 0.40]),
        sunDiscColor: Object.freeze([1.0, 0.76, 0.48]),
        sunDiscStrength: 1.25,
        castShadow: true,
        architecturalWash: false,
    }),
    twilight: Object.freeze({
        id: 'twilight',
        sunAltitudeOverrideDeg: 4.5,
        sunAzimuthOffsetDeg: 32,
        nishita: true,
        turbidity: 2.8,
        sunColor: 0x98b4e6,
        sunIntensity: 0.38,
        hemiSkyColor: 0x4c6894,
        hemiGroundColor: 0x5c4738,
        hemiIntensity: 0.42,
        bounceColor: 0xd89d64,
        bounceIntensity: 0.18,
        exposure: 1.18,
        envIntensity: 0.34,
        fogColor: 0x2a3548,
        fogDensity: 0.0052,
        horizonGroundColor: 0x434852,
        skyZenith: Object.freeze([0.06, 0.12, 0.28]),
        skyHorizon: Object.freeze([0.46, 0.32, 0.28]),
        skyGround: Object.freeze([0.18, 0.16, 0.15]),
        sunDiscColor: Object.freeze([0.95, 0.62, 0.40]),
        sunDiscStrength: 0.45,
        castShadow: true,
        architecturalWash: true,
    }),
    overcast: Object.freeze({
        id: 'overcast',
        nishita: true,
        overcast: true,
        sunColor: 0xe8eff6,
        sunIntensity: 0.48,
        hemiSkyColor: 0xdce4ec,
        hemiGroundColor: 0xbcb5aa,
        hemiIntensity: 1.25,
        bounceColor: 0xdce2e8,
        bounceIntensity: 0.28,
        exposure: 1.14,
        envIntensity: 0.48,
        fogColor: 0xdce1e7,
        fogDensity: 0.0040,
        horizonGroundColor: 0xa6a39c,
        skyZenith: Object.freeze([0.68, 0.73, 0.78]),
        skyHorizon: Object.freeze([0.86, 0.88, 0.90]),
        skyGround: Object.freeze([0.64, 0.63, 0.60]),
        sunDiscColor: Object.freeze([0.92, 0.94, 0.96]),
        sunDiscStrength: 0.06,
        castShadow: true,
        architecturalWash: false,
    }),
});

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Format fractional solar hour (e.g. 9.5 -> "09:30").
 * @param {number} solarHour
 */
export function formatSolarHour(solarHour) {
    const h = clamp(Number.isFinite(solarHour) ? solarHour : 9.5, 0, 24);
    const totalMin = Math.round(h * 60);
    const hh = Math.floor(totalMin / 60) % 24;
    const mm = totalMin % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Format day-of-year (1..365) into human calendar date ("Jun 21").
 * @param {number} dayOfYear
 */
export function formatDayOfYear(dayOfYear) {
    let rem = Math.round(clamp(Number.isFinite(dayOfYear) ? dayOfYear : 172, 1, 365));
    for (let m = 0; m < MONTH_DAYS.length; m++) {
        if (rem <= MONTH_DAYS[m]) return `${MONTH_NAMES[m]} ${rem}`;
        rem -= MONTH_DAYS[m];
    }
    return 'Dec 31';
}

/**
 * Compute exact solar ephemeris using NOAA / Spencer (1971) equations.
 * Returns azimuth clockwise from North (-Z: 0=N, 90=E, 180=S, 270=W),
 * altitude above horizon in degrees, sunrise/sunset solar hours, and
 * Cantus world-space unit vector (+X East, +Y Up, -Z North).
 *
 * @param {number} [latDeg=45]
 * @param {number} [dayOfYear=172]
 * @param {number} [solarHour=9.5]
 */
export function computeSolarPosition(latDeg = 45, dayOfYear = 172, solarHour = 9.5) {
    const latitudeDeg = clamp(Number.isFinite(latDeg) ? latDeg : 45, -60, 60);
    const day = clamp(Number.isFinite(dayOfYear) ? dayOfYear : 172, 1, 365);
    const hour = clamp(Number.isFinite(solarHour) ? solarHour : 9.5, 0, 24);

    // NOAA/Spencer fractional year in radians
    const gamma = ((2 * Math.PI) / 365) * (day - 1 + (hour - 12) / 24);
    const cosG = Math.cos(gamma);
    const sinG = Math.sin(gamma);
    const cos2G = Math.cos(2 * gamma);
    const sin2G = Math.sin(2 * gamma);
    const cos3G = Math.cos(3 * gamma);
    const sin3G = Math.sin(3 * gamma);

    // Spencer (1971) solar declination (radians)
    const declRad =
        0.006918 -
        0.399912 * cosG +
        0.070257 * sinG -
        0.006758 * cos2G +
        0.000907 * sin2G -
        0.002697 * cos3G +
        0.00148 * sin3G;

    // Equation of time (minutes) for completeness
    const eqTimeMin =
        229.18 *
        (0.000075 +
            0.001868 * cosG -
            0.032077 * sinG -
            0.014615 * cos2G -
            0.040849 * sin2G);

    const latRad = latitudeDeg * DEG2RAD;
    const hourAngleRad = (hour - 12) * 15 * DEG2RAD;

    const sinLat = Math.sin(latRad);
    const cosLat = Math.cos(latRad);
    const sinDecl = Math.sin(declRad);
    const cosDecl = Math.cos(declRad);
    const cosH = Math.cos(hourAngleRad);
    const sinH = Math.sin(hourAngleRad);

    const sinAlt = clamp(sinLat * sinDecl + cosLat * cosDecl * cosH, -1, 1);
    const altRad = Math.asin(sinAlt);
    const cosAlt = Math.max(1e-6, Math.cos(altRad));

    // Clockwise from North: 0° = N, 90° = E, 180° = S, 270° = W
    const sinAz = (-cosDecl * sinH) / cosAlt;
    const cosAz = (sinDecl * cosLat - cosDecl * sinLat * cosH) / cosAlt;
    let azimuthDeg = Math.atan2(sinAz, cosAz) * RAD2DEG;
    if (azimuthDeg < 0) azimuthDeg += 360;

    const altitudeDeg = altRad * RAD2DEG;

    // Sunrise / sunset solar hours at geometric horizon (alt = 0°)
    const cosH0 = -Math.tan(latRad) * Math.tan(declRad);
    let sunriseHour = 6;
    let sunsetHour = 18;
    if (cosH0 <= -1) {
        sunriseHour = 0;
        sunsetHour = 24;
    } else if (cosH0 >= 1) {
        sunriseHour = 12;
        sunsetHour = 12;
    } else {
        const halfDay = (Math.acos(cosH0) * RAD2DEG) / 15;
        sunriseHour = 12 - halfDay;
        sunsetHour = 12 + halfDay;
    }

    const clampedAltRad = clamp(altitudeDeg, 1, 89) * DEG2RAD;
    const azRad = azimuthDeg * DEG2RAD;
    const cosClamped = Math.cos(clampedAltRad);
    const dx = Math.sin(azRad) * cosClamped;
    const dy = Math.sin(clampedAltRad);
    const dz = -Math.cos(azRad) * cosClamped;
    const dLen = Math.hypot(dx, dy, dz) || 1;

    return {
        latitudeDeg,
        dayOfYear: day,
        solarHour: hour,
        azimuthDeg,
        altitudeDeg,
        declinationDeg: declRad * RAD2DEG,
        equationOfTimeMin: eqTimeMin,
        sunriseHour,
        sunsetHour,
        aboveHorizon: altitudeDeg > 0,
        /** @type {[number, number, number]} */
        direction: [dx / dLen, dy / dLen, dz / dLen],
    };
}

/**
 * Ray-sphere exit distance from point (px, py, pz) along unit dir (dx, dy, dz) for sphere centered at origin.
 * @param {number} px
 * @param {number} py
 * @param {number} pz
 * @param {number} dx
 * @param {number} dy
 * @param {number} dz
 * @param {number} radius
 */
function raySphereExit(px, py, pz, dx, dy, dz, radius) {
    const b = px * dx + py * dy + pz * dz;
    const c = px * px + py * py + pz * pz - radius * radius;
    const disc = b * b - c;
    if (disc <= 0) return 0;
    return Math.max(0, -b + Math.sqrt(disc));
}

/**
 * Integrate Rayleigh, Mie, and Ozone optical depth from point (px, py, pz) along unit sunDir to top of atmosphere.
 * @param {number} px
 * @param {number} py
 * @param {number} pz
 * @param {number} sx
 * @param {number} sy
 * @param {number} sz
 * @param {number} steps
 */
function integrateSunOpticalDepth(px, py, pz, sx, sy, sz, steps) {
    // Check if Earth blocks the sun ray
    const bE = px * sx + py * sy + pz * sz;
    const cE = px * px + py * py + pz * pz - (EARTH_RADIUS - 500) * (EARTH_RADIUS - 500);
    if (bE < 0 && bE * bE - cE > 0) {
        return null;
    }
    const dist = raySphereExit(px, py, pz, sx, sy, sz, ATMOSPHERE_RADIUS);
    if (dist <= 0) return [0, 0, 0];
    const stepLen = dist / steps;
    let odR = 0;
    let odM = 0;
    let odO = 0;
    for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) * stepLen;
        const qx = px + sx * t;
        const qy = py + sy * t;
        const qz = pz + sz * t;
        const h = Math.max(0, Math.hypot(qx, qy, qz) - EARTH_RADIUS);
        odR += Math.exp(-h / H_RAYLEIGH) * stepLen;
        odM += Math.exp(-h / H_MIE) * stepLen;
        const oz = Math.max(0, 1 - Math.abs(h - 25000) / 15000);
        odO += oz * stepLen;
    }
    return [odR, odM, odO];
}

/**
 * Estimate Correlated Color Temperature (K) from linear sRGB color using McCamy's cubic approximation.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 */
function linearRgbToKelvin(r, g, b) {
    const lr = Math.max(1e-6, r);
    const lg = Math.max(1e-6, g);
    const lb = Math.max(1e-6, b);
    // Linear sRGB -> CIE XYZ (D65)
    const X = 0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb;
    const Y = 0.2126729 * lr + 0.7151522 * lg + 0.0721750 * lb;
    const Z = 0.0193339 * lr + 0.1191920 * lg + 0.9503041 * lb;
    const sum = X + Y + Z;
    if (sum <= 1e-9) return 2000;
    const x = X / sum;
    const y = Y / sum;
    const denom = 0.1858 - y;
    if (Math.abs(denom) < 1e-6) return 6500;
    const n = (x - 0.3320) / denom;
    const cct = 449 * n * n * n + 3525 * n * n + 6823.3 * n + 5520.33;
    return clamp(cct, 1800, 12000);
}

/**
 * Evaluate sea-level direct solar transmittance and color temperature for a unit sun direction.
 * @param {number[]} sunDir
 * @param {{ turbidity?: number, overcast?: boolean }} [options]
 */
function evaluateSunTransmittance(sunDir, options = {}) {
    const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
    const sx = sunDir[0] / sLen;
    const sy = Math.max(0.015, sunDir[1] / sLen);
    const sz = sunDir[2] / sLen;
    const norm = Math.hypot(sx, sy, sz) || 1;
    const usx = sx / norm;
    const usy = sy / norm;
    const usz = sz / norm;

    const turbidity = clamp(Number.isFinite(options.turbidity) ? options.turbidity : 2.2, 1.0, 8.0);
    const mieScale = turbidity / 2.2;
    const betaM = BETA_M_BASE * mieScale;

    const od = integrateSunOpticalDepth(0, EARTH_RADIUS + 1, 0, usx, usy, usz, 8);
    if (!od) {
        return {
            sunRgb: /** @type {[number, number, number]} */ ([0.95, 0.55, 0.25]),
            transmittance: /** @type {[number, number, number]} */ ([0.12, 0.06, 0.02]),
            sunKelvin: 2200,
        };
    }
    const [odR, odM, odO] = od;
    // Extraterrestrial solar spectrum (warm D58 slightly balanced toward physical blackbody 5778 K)
    const exo = [1.0, 0.985, 0.955];
    const tr = [
        exo[0] * Math.exp(-(BETA_R[0] * odR + 1.11 * betaM * odM + BETA_O[0] * odO)),
        exo[1] * Math.exp(-(BETA_R[1] * odR + 1.11 * betaM * odM + BETA_O[1] * odO)),
        exo[2] * Math.exp(-(BETA_R[2] * odR + 1.11 * betaM * odM + BETA_O[2] * odO)),
    ];
    const maxCh = Math.max(1e-5, tr[0], tr[1], tr[2]);
    /** @type {[number, number, number]} */
    const sunRgb = [tr[0] / maxCh, tr[1] / maxCh, tr[2] / maxCh];
    const sunKelvin = linearRgbToKelvin(sunRgb[0], sunRgb[1], sunRgb[2]);
    return {
        sunRgb,
        transmittance: /** @type {[number, number, number]} */ (tr),
        sunKelvin,
    };
}

/**
 * Physically based single-scattering Rayleigh + Mie + Ozone Nishita atmospheric sky model.
 * Pure JS, deterministic, runs identically in Node and browser.
 *
 * @param {number[]} dir - Unit view ray direction [x, y, z] (+Y up)
 * @param {number[]} sunDir - Unit vector toward the sun [x, y, z]
 * @param {{ turbidity?: number, overcast?: boolean, cloudCover?: number, sunIntensity?: number, groundAlbedo?: number[], includeSunDisc?: boolean }} [options]
 */
export function evaluateNishitaSky(dir, sunDir, options = {}) {
    const dLen = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const dx = dir[0] / dLen;
    const dy = dir[1] / dLen;
    const dz = dir[2] / dLen;

    const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
    const sx = sunDir[0] / sLen;
    const sy = sunDir[1] / sLen;
    const sz = sunDir[2] / sLen;

    const turbidity = clamp(Number.isFinite(options.turbidity) ? options.turbidity : 2.2, 1.0, 8.0);
    const cloudCover = options.overcast
        ? 1.0
        : clamp(Number.isFinite(options.cloudCover) ? options.cloudCover : 0, 0, 1);
    const sunStrength = Number.isFinite(options.sunIntensity) ? options.sunIntensity : 14.0;
    const groundAlbedo = Array.isArray(options.groundAlbedo) && options.groundAlbedo.length >= 3
        ? options.groundAlbedo
        : [0.34, 0.31, 0.27];

    const sunMetrics = evaluateSunTransmittance([sx, Math.max(0.015, sy), sz], { turbidity });
    const mieScale = turbidity / 2.2;
    const betaM = BETA_M_BASE * mieScale;

    // Lower hemisphere: grounded warm stone/earth bounce modulated by sun elevation
    if (dy < 0) {
        const sunElev = clamp(sy, 0.02, 1);
        const skyFill = 0.28 + 0.52 * sunElev;
        const mixGround = clamp(-dy / 0.22, 0, 1);
        const horizonSample = evaluateNishitaSky([dx, 0.02, dz], [sx, sy, sz], {
            ...options,
            includeSunDisc: false,
        });
        const gr = groundAlbedo[0] * skyFill * (0.65 + 0.35 * sunMetrics.sunRgb[0]);
        const gg = groundAlbedo[1] * skyFill * (0.65 + 0.35 * sunMetrics.sunRgb[1]);
        const gb = groundAlbedo[2] * skyFill * (0.65 + 0.35 * sunMetrics.sunRgb[2]);
        const r = horizonSample.r * (1 - mixGround) + gr * mixGround;
        const g = horizonSample.g * (1 - mixGround) + gg * mixGround;
        const b = horizonSample.b * (1 - mixGround) + gb * mixGround;
        const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        return {
            r,
            g,
            b,
            rgb: /** @type {[number, number, number]} */ ([r, g, b]),
            luminance,
            sunRgb: sunMetrics.sunRgb,
            sunKelvin: sunMetrics.sunKelvin,
        };
    }

    // Fast-path exact CIE Standard Overcast Sky when fully overcast (cloudCover === 1)
    if (cloudCover >= 1.0) {
        const sunElevVis = clamp((sy + 0.08) / 1.08, 0.04, 1);
        const cieRatio = (1 + 2 * clamp(dy, 0, 1)) / 3;
        const overcastLz = 0.95 * (0.45 + 0.55 * sunElevVis);
        const r = Math.max(0, overcastLz * cieRatio * 0.93);
        const g = Math.max(0, overcastLz * cieRatio * 0.97);
        const b = Math.max(0, overcastLz * cieRatio * 1.03);
        const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        return {
            r,
            g,
            b,
            rgb: /** @type {[number, number, number]} */ ([r, g, b]),
            luminance,
            sunRgb: sunMetrics.sunRgb,
            sunKelvin: sunMetrics.sunKelvin,
        };
    }

    // Clamp view elevation slightly above 0 to avoid singular horizon grazing
    const vy = Math.max(0.004, dy);
    const vNorm = Math.hypot(dx, vy, dz) || 1;
    const vx = dx / vNorm;
    const uvy = vy / vNorm;
    const vz = dz / vNorm;

    const mu = clamp(vx * sx + uvy * sy + vz * sz, -1, 1);
    const phaseR = (3 / (16 * Math.PI)) * (1 + mu * mu);
    const g2 = MIE_G * MIE_G;
    const phaseM =
        (3 * (1 - g2)) /
        (8 * Math.PI * (2 + g2)) *
        ((1 + mu * mu) / Math.pow(Math.max(1e-4, 1 + g2 - 2 * MIE_G * mu), 1.5));

    const viewDist = raySphereExit(0, EARTH_RADIUS + 1, 0, vx, uvy, vz, ATMOSPHERE_RADIUS);
    const nView = 8;
    const stepLen = viewDist / nView;

    let sumR0 = 0, sumR1 = 0, sumR2 = 0;
    let sumM0 = 0, sumM1 = 0, sumM2 = 0;
    let viewOdR = 0;
    let viewOdM = 0;
    let viewOdO = 0;

    const clampedSunY = Math.max(0.01, sy);
    const sNorm2 = Math.hypot(sx, clampedSunY, sz) || 1;
    const usx = sx / sNorm2;
    const usy = clampedSunY / sNorm2;
    const usz = sz / sNorm2;

    for (let i = 0; i < nView; i++) {
        const t = (i + 0.5) * stepLen;
        const px = vx * t;
        const py = EARTH_RADIUS + 1 + uvy * t;
        const pz = vz * t;
        const h = Math.max(0, Math.hypot(px, py, pz) - EARTH_RADIUS);

        const dR = Math.exp(-h / H_RAYLEIGH) * stepLen;
        const dM = Math.exp(-h / H_MIE) * stepLen;
        const dO = Math.max(0, 1 - Math.abs(h - 25000) / 15000) * stepLen;

        viewOdR += dR * 0.5;
        viewOdM += dM * 0.5;
        viewOdO += dO * 0.5;

        const sunOd = integrateSunOpticalDepth(px, py, pz, usx, usy, usz, 4);
        if (sunOd) {
            const totR = viewOdR + sunOd[0];
            const totM = viewOdM + sunOd[1];
            const totO = viewOdO + sunOd[2];

            const attR = Math.exp(-(BETA_R[0] * totR + 1.11 * betaM * totM + BETA_O[0] * totO));
            const attG = Math.exp(-(BETA_R[1] * totR + 1.11 * betaM * totM + BETA_O[1] * totO));
            const attB = Math.exp(-(BETA_R[2] * totR + 1.11 * betaM * totM + BETA_O[2] * totO));

            sumR0 += dR * attR;
            sumR1 += dR * attG;
            sumR2 += dR * attB;
            sumM0 += dM * attR;
            sumM1 += dM * attG;
            sumM2 += dM * attB;
        }

        viewOdR += dR * 0.5;
        viewOdM += dM * 0.5;
        viewOdO += dO * 0.5;
    }

    // Multiple-scattering floor keeps zenith/twilight readable without muddiness
    const sunElevVis = clamp((sy + 0.08) / 1.08, 0.04, 1);
    const ms = 0.045 * sunElevVis;

    let r = sunStrength * (sumR0 * BETA_R[0] * phaseR + sumM0 * betaM * phaseM) + ms * 0.72;
    let g = sunStrength * (sumR1 * BETA_R[1] * phaseR + sumM1 * betaM * phaseM) + ms * 0.85;
    let b = sunStrength * (sumR2 * BETA_R[2] * phaseR + sumM2 * betaM * phaseM) + ms * 1.12;

    // Optional physical solar disc (~0.53° angular diameter)
    if (options.includeSunDisc !== false && cloudCover < 0.85 && sy > 0) {
        const disc = clamp((mu - 0.9994) / (0.99992 - 0.9994), 0, 1);
        const discSmooth = disc * disc * (3 - 2 * disc);
        const discBoost = (1 - cloudCover) * 6.5 * discSmooth;
        r += sunMetrics.sunRgb[0] * discBoost;
        g += sunMetrics.sunRgb[1] * discBoost;
        b += sunMetrics.sunRgb[2] * discBoost;
    }

    // Blend toward CIE Standard Overcast Sky luminance distribution L(theta) = Lz * (1 + 2*sin(theta)) / 3
    if (cloudCover > 0) {
        const cieRatio = (1 + 2 * clamp(dy, 0, 1)) / 3;
        const overcastLz = 0.95 * (0.45 + 0.55 * sunElevVis);
        const oR = overcastLz * cieRatio * 0.93;
        const oG = overcastLz * cieRatio * 0.97;
        const oB = overcastLz * cieRatio * 1.03;
        r = r * (1 - cloudCover) + oR * cloudCover;
        g = g * (1 - cloudCover) + oG * cloudCover;
        b = b * (1 - cloudCover) + oB * cloudCover;
    }

    r = Math.max(0, r);
    g = Math.max(0, g);
    b = Math.max(0, b);
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    return {
        r,
        g,
        b,
        rgb: /** @type {[number, number, number]} */ ([r, g, b]),
        luminance,
        sunRgb: sunMetrics.sunRgb,
        sunKelvin: sunMetrics.sunKelvin,
    };
}

/**
 * Convert linear [r, g, b] in [0, 1+] to sRGB 24-bit hex integer.
 * @param {number[]} rgb
 */
function linearRgbToHex(rgb) {
    const enc = (c) => {
        const v = clamp(c, 0, 1);
        const s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
        return Math.round(clamp(s, 0, 1) * 255);
    };
    return (enc(rgb[0]) << 16) | (enc(rgb[1]) << 8) | enc(rgb[2]);
}

/**
 * Derive a complete WorldView-compatible lighting preset from the physical Nishita atmosphere
 * for any given sun direction (used when the collapsible Solar Clock is enabled).
 *
 * @param {number[]} sunDir
 * @param {{ turbidity?: number, overcast?: boolean }} [options]
 */
export function computeNishitaSunLight(sunDir, options = {}) {
    const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
    const sun = [sunDir[0] / sLen, sunDir[1] / sLen, sunDir[2] / sLen];
    const zenith = evaluateNishitaSky([0, 1, 0], sun, { ...options, includeSunDisc: false });
    const horizon = evaluateNishitaSky([sun[0], 0.06, sun[2]], sun, { ...options, includeSunDisc: false });
    const ground = evaluateNishitaSky([0, -1, 0], sun, { ...options, includeSunDisc: false });
    const sunMetrics = evaluateSunTransmittance(sun, options);

    const elev = clamp(sun[1], 0, 1);
    const overcast = Boolean(options.overcast);
    const sunIntensity = overcast ? 0.45 : clamp(0.65 + 2.85 * Math.pow(elev, 0.55), 0.4, 3.35);
    const hemiIntensity = overcast ? 1.32 : clamp(0.45 + 0.48 * elev, 0.42, 0.95);
    const exposure = overcast ? 1.14 : clamp(1.16 - 0.14 * elev, 0.98, 1.18);

    const tonemap = (c) => c / (1 + c);
    const zenithSdr = [tonemap(zenith.r * 1.4), tonemap(zenith.g * 1.4), tonemap(zenith.b * 1.4)];
    const horizonSdr = [tonemap(horizon.r * 1.25), tonemap(horizon.g * 1.25), tonemap(horizon.b * 1.25)];
    const groundSdr = [tonemap(ground.r * 1.6), tonemap(ground.g * 1.6), tonemap(ground.b * 1.6)];

    return {
        id: overcast ? 'overcast' : 'nishita',
        nishita: !overcast,
        exposure,
        sunColor: linearRgbToHex(sunMetrics.sunRgb),
        sunRgb: sunMetrics.sunRgb,
        sunKelvin: sunMetrics.sunKelvin,
        sunIntensity,
        hemiSkyColor: linearRgbToHex(zenithSdr),
        hemiGroundColor: linearRgbToHex(groundSdr),
        hemiIntensity,
        bounceColor: linearRgbToHex([
            clamp(sunMetrics.sunRgb[0] * 0.92 + 0.08, 0, 1),
            clamp(sunMetrics.sunRgb[1] * 0.88 + 0.08, 0, 1),
            clamp(sunMetrics.sunRgb[2] * 0.82 + 0.08, 0, 1),
        ]),
        bounceIntensity: clamp(0.18 + 0.14 * elev, 0.16, 0.32),
        skyZenith: zenithSdr,
        skyHorizon: horizonSdr,
        skyGround: groundSdr,
        sunDiscColor: sunMetrics.sunRgb,
        sunDiscStrength: overcast ? 0.06 : 1.15,
        fogColor: linearRgbToHex([
            horizonSdr[0] * 0.88 + 0.10,
            horizonSdr[1] * 0.88 + 0.10,
            horizonSdr[2] * 0.88 + 0.10,
        ]),
        fogDensity: 0.0043,
        horizonGroundColor: 0xb6afa0,
        castShadow: true,
        zenithLuminance: zenith.luminance,
        horizonLuminance: horizon.luminance,
    };
}

// Same scene-linear sky for direct view and roughness-filtered reflections.
// Lower hemisphere represents warm paving, with a cooler open zenith.
// Supports both canonical presets (Morning / Overcast) and physical Nishita sky.
/**
 * @param {any} renderer
 * @param {any} preset
 * @param {number[]} sun
 * @param {{ nishita?: boolean, turbidity?: number, overcast?: boolean }} [options]
 */
export function daylight(renderer, preset, sun, options = {}) {
    const useNishita = Boolean(options?.nishita || preset?.nishita);
    const width = 512;
    const height = 256;
    const data = new Uint16Array(width * height * 4);
    const half = T.DataUtils.toHalfFloat;
    /** @param {number} v */
    const safeHalf = (v) => half(Number.isFinite(v) ? clamp(v, 0, 65000) : 0);

    const sLen = Math.hypot(sun?.[0] || 0, sun?.[1] || 0, sun?.[2] || 0) || 1;
    const sunVec = [(sun?.[0] || 0) / sLen, (sun?.[1] || 0) / sLen, (sun?.[2] || 0) / sLen];
    const sunY = sunVec[1];

    if (useNishita) {
        const isOvercast = Boolean(
            options?.overcast !== undefined
                ? options.overcast
                : preset?.overcast || preset?.id === 'overcast',
        );
        const turbidity = Number.isFinite(options?.turbidity)
            ? options.turbidity
            : Number.isFinite(preset?.turbidity)
              ? preset.turbidity
              : 2.2;
        const nOpts = {
            turbidity,
            overcast: isOvercast,
            includeSunDisc: !isOvercast && preset?.id !== 'twilight',
        };
        const sunMetrics = evaluateSunTransmittance([sunVec[0], Math.max(0.015, sunY), sunVec[2]], { turbidity });
        const duskFactor = !isOvercast && sunY < 0.12 ? Math.pow(clamp((0.12 - sunY) / 0.12, 0, 1), 0.72) : 0;
        const sunHorizLen = Math.hypot(sunVec[0], sunVec[2]) || 1;
        const sunHx = sunVec[0] / sunHorizLen;
        const sunHz = sunVec[2] / sunHorizLen;
        const groundAlbedo = [0.34, 0.31, 0.27];
        const skyFill = 0.28 + 0.52 * clamp(sunY, 0.02, 1);
        const grBase = groundAlbedo[0] * skyFill * (0.65 + 0.35 * sunMetrics.sunRgb[0]);
        const ggBase = groundAlbedo[1] * skyFill * (0.65 + 0.35 * sunMetrics.sunRgb[1]);
        const gbBase = groundAlbedo[2] * skyFill * (0.65 + 0.35 * sunMetrics.sunRgb[2]);

        // Precompute horizon ring once per azimuth column for clean, fast lower-hemisphere grounding
        const horizonR = new Float32Array(width);
        const horizonG = new Float32Array(width);
        const horizonB = new Float32Array(width);
        const cosPhiTable = new Float32Array(width);
        const sinPhiTable = new Float32Array(width);
        const azGlowTable = new Float32Array(width);
        const horizonOpts = { ...nOpts, includeSunDisc: false };

        for (let x = 0; x < width; x++) {
            const phi = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
            const cPhi = Math.cos(phi);
            const sPhi = Math.sin(phi);
            cosPhiTable[x] = cPhi;
            sinPhiTable[x] = sPhi;
            const azCos = cPhi * sunHx + sPhi * sunHz;
            const azGlow = 0.28 + 0.72 * Math.pow(clamp(azCos * 0.5 + 0.5, 0, 1), 2.2);
            azGlowTable[x] = azGlow;

            const hs = evaluateNishitaSky([cPhi, 0.02, sPhi], sunVec, horizonOpts);
            let hr = hs.r;
            let hg = hs.g;
            let hb = hs.b;
            if (duskFactor > 0) {
                const rim = duskFactor * azGlow * 0.92;
                hr += rim * 0.62;
                hg += rim * 0.29;
                hb += rim * 0.13;
            }
            horizonR[x] = hr;
            horizonG[x] = hg;
            horizonB[x] = hb;
        }

        for (let y = 0; y < height; y++) {
            const lat = ((y + 0.5) / height - 0.5) * Math.PI;
            const up = Math.sin(lat);
            const cosLat = Math.cos(lat);
            const rowOffset = y * width * 4;

            if (up < 0) {
                const mixGround = clamp(-up / 0.22, 0, 1);
                const oneMinus = 1 - mixGround;
                for (let x = 0; x < width; x++) {
                    const i = rowOffset + x * 4;
                    const r = horizonR[x] * oneMinus + grBase * mixGround;
                    const g = horizonG[x] * oneMinus + ggBase * mixGround;
                    const b = horizonB[x] * oneMinus + gbBase * mixGround;
                    data[i] = safeHalf(r);
                    data[i + 1] = safeHalf(g);
                    data[i + 2] = safeHalf(b);
                    data[i + 3] = half(1);
                }
            } else {
                const horizonBand = duskFactor > 0 ? Math.exp(-Math.pow(up / 0.13, 1.45)) : 0;
                const zenithLift = duskFactor > 0 ? duskFactor * clamp((up - 0.05) / 0.65, 0, 1) : 0;
                for (let x = 0; x < width; x++) {
                    const dir = [cosLat * cosPhiTable[x], up, cosLat * sinPhiTable[x]];
                    const sample = evaluateNishitaSky(dir, sunVec, nOpts);
                    let r = sample.r;
                    let g = sample.g;
                    let b = sample.b;
                    if (duskFactor > 0) {
                        const rim = duskFactor * horizonBand * azGlowTable[x];
                        r += rim * 0.62 + zenithLift * 0.015;
                        g += rim * 0.29 + zenithLift * 0.032;
                        b += rim * 0.13 + zenithLift * 0.085;
                    }
                    const i = rowOffset + x * 4;
                    data[i] = safeHalf(r);
                    data[i + 1] = safeHalf(g);
                    data[i + 2] = safeHalf(b);
                    data[i + 3] = half(1);
                }
            }
        }
    } else {
        const zenith = new T.Color(...preset.skyZenith);
        const horizon = new T.Color(...preset.skyHorizon);
        const ground = new T.Color(...preset.skyGround);
        const sunColor = new T.Color(...preset.sunDiscColor);
        const rgb = new T.Color();
        for (let y = 0; y < height; y++) {
            const lat = ((y + 0.5) / height - 0.5) * Math.PI;
            const up = Math.sin(lat);
            const base = horizon.clone().lerp(up < 0 ? ground : zenith,
                up < 0 ? T.MathUtils.smoothstep(-up, 0, 0.16) : up ** 0.58);
            for (let x = 0; x < width; x++) {
                const phi = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
                const cosine = Math.max(0, up * sunVec[1] + Math.cos(lat) * (Math.cos(phi) * sunVec[0] + Math.sin(phi) * sunVec[2]));
                const glow = 0.22 * cosine ** 16 + 2 * T.MathUtils.smoothstep(cosine, 0.9985, 0.9996);
                rgb.copy(sunColor).multiplyScalar(preset.sunDiscStrength * glow).add(base);
                const i = (y * width + x) * 4;
                data[i] = safeHalf(rgb.r);
                data[i + 1] = safeHalf(rgb.g);
                data[i + 2] = safeHalf(rgb.b);
                data[i + 3] = half(1);
            }
        }
    }

    const sky = new T.DataTexture(data, width, height, T.RGBAFormat, T.HalfFloatType);
    sky.mapping = T.EquirectangularReflectionMapping;
    sky.magFilter = sky.minFilter = T.LinearFilter;
    sky.needsUpdate = true;
    const generator = new PMREMGenerator(renderer);
    try {
        const target = generator.fromEquirectangular(sky);
        return { sky, environment: target.texture, dispose() { sky.dispose(); target.dispose(); } };
    } catch (error) {
        sky.dispose();
        throw error;
    } finally {
        generator.dispose();
    }
}

/** @param {any} room */
function roomBounds(room) {
    const poly = Array.isArray(room?.polygonXZ) ? room.polygonXZ : [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of poly) {
        if (!Array.isArray(p) || p.length < 2) continue;
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minZ) minZ = p[1];
        if (p[1] > maxZ) maxZ = p[1];
    }
    if (!Number.isFinite(minX)) return null;
    return { minX, maxX, minZ, maxZ };
}

/** @param {any} model */
function shaftOpenings(model) {
    const openings = Array.isArray(model?.openings) ? model.openings : [];
    const clerestory = [];
    const glazed = [];
    for (const o of openings) {
        if (!o || o.sealed || !(o.center?.[1] > 0)) continue;
        if (o.kind === 'clerestory') clerestory.push(o);
        else if (o.glazed && o.center[1] > 1.2) glazed.push(o);
    }
    return clerestory.concat(glazed);
}

/**
 * @param {T.Vector3} center
 * @param {T.Vector3} ray
 * @param {any} room
 */
function clippedTravel(center, ray, room) {
    const bounds = roomBounds(room);
    if (!bounds || !(ray.y > 1e-4)) return 1;
    const floorY = Number.isFinite(room?.floorY) ? room.floorY : 0;
    const drop = Math.max(0.2, center.y - floorY);
    let tMax = 1;
    for (let step = 1; step <= 8; step++) {
        const t = step / 8;
        const y = center.y - t * drop;
        const scale = (center.y - y) / ray.y;
        const x = center.x - ray.x * scale;
        const z = center.z - ray.z * scale;
        if (x < bounds.minX - 0.35 || x > bounds.maxX + 0.35 || z < bounds.minZ - 0.35 || z > bounds.maxZ + 0.35) {
            tMax = Math.max(0.2, (step - 1) / 8);
            break;
        }
    }
    return tMax;
}

// Integrate a sparse volume with depth-tested slices. Each slab is a
// projection of the glazed aperture along -sun, terminating at floor level
// or the host room boundary. Clerestory openings stay first so existing
// sun-vector checks keep reading the same leading vertices.
/**
 * @param {any} model
 * @param {number[]} sun
 * @param {any} [palette=null]
 */
export function clerestoryVolume(model, sun, palette = null) {
    const group = new T.Group();
    /** @type {number[]} */
    const slices = [];
    /** @type {number[]} */
    const particles = [];
    /** @type {number[]} */
    const sliceColors = [];
    /** @type {number[]} */
    const particleColors = [];
    const layers = 32;
    const ray = new T.Vector3(sun[0], sun[1], sun[2]);
    let seed = 13;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const openings = shaftOpenings(model);
    const rooms = new Map((model?.rooms || []).map((room) => [room.id, room]));
    openings.forEach((o, index) => {
        const center = new T.Vector3(o.center[0], o.center[1], o.center[2]);
        const uArr = o.normal?.[0] ? [0, 0, 1] : [1, 0, 0];
        const vArr = o.normal?.[1] ? [0, 0, 1] : [0, 1, 0];
        const u = new T.Vector3(uArr[0], uArr[1], uArr[2]).multiplyScalar(o.width);
        const v = new T.Vector3(vArr[0], vArr[1], vArr[2]).multiplyScalar(o.height);
        const room = rooms.get(o.connectsRooms?.[0]) || rooms.get(o.connectsRooms?.[1]);
        const travel = clippedTravel(center, ray, room);
        const tint = palette?.glass?.[index % (palette.glass.length || 1)] || palette?.shaft || [1, 0.87, 0.64];
        const point = (a, b, t) => {
            const p = center.clone().addScaledVector(u, a).addScaledVector(v, b);
            return p.addScaledVector(ray, -t * travel * p.y / Math.max(1e-4, ray.y));
        };
        for (let i = 0; i < layers; i++) {
            const t = (i + 0.5) / layers;
            for (const [a, b] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]) {
                slices.push(...point(a * 0.5, b * 0.5, t).toArray());
                sliceColors.push(tint[0], tint[1], tint[2]);
            }
        }
        for (let i = 0; i < 110; i++) {
            const p = point(random() - 0.5, random() - 0.5, random());
            const s = 0.003 + 0.008 * random();
            particles.push(p.x - s, p.y, p.z, p.x + s, p.y, p.z + s, p.x, p.y + 2 * s, p.z);
            for (let k = 0; k < 3; k++) particleColors.push(tint[0], tint[1], tint[2]);
        }
    });
    /**
     * @param {number[]} vertices
     * @param {number[]} colors
     * @param {number} opacity
     */
    function add(vertices, colors, opacity) {
        if (!vertices.length) return;
        const geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
        geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
        const material = new T.MeshBasicMaterial({
            transparent: true, color: 0xffffff, vertexColors: true, depthWrite: false, side: T.DoubleSide,
            blending: T.AdditiveBlending, opacity, forceSinglePass: true,
        });
        group.add(new T.Mesh(geometry, material));
    }
    add(slices, sliceColors, 0.105 / layers);
    add(particles, particleColors, 0.45);
    return group;
}
