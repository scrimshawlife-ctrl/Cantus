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
    chiaroscuro: Object.freeze({
        id: 'chiaroscuro',
        sunAltitudeOverrideDeg: 22,
        sunAzimuthOffsetDeg: 22,
        nishita: true,
        turbidity: 2.9,
        sunColor: 0xffd296,
        sunIntensity: 4.35,
        hemiSkyColor: 0x566c8a,
        hemiGroundColor: 0x5c4632,
        hemiIntensity: 0.26,
        bounceColor: 0xe8a85e,
        bounceIntensity: 0.22,
        exposure: 1.04,
        envIntensity: 0.28,
        fogColor: 0x3b3532,
        fogDensity: 0.0048,
        horizonGroundColor: 0x4b433b,
        skyZenith: Object.freeze([0.09, 0.16, 0.30]),
        skyHorizon: Object.freeze([0.78, 0.54, 0.34]),
        skyGround: Object.freeze([0.22, 0.19, 0.16]),
        sunDiscColor: Object.freeze([1.0, 0.84, 0.56]),
        sunDiscStrength: 1.35,
        castShadow: true,
        architecturalWash: true,
        shaftBoost: 1.85,
        cloudCoverage: 0.52,
    }),
    nocturne: Object.freeze({
        id: 'nocturne',
        sunAltitudeOverrideDeg: 20,
        sunAzimuthOffsetDeg: 46,
        nishita: false,
        starfield: true,
        sunColor: 0x9cbef5,
        sunIntensity: 0.62,
        hemiSkyColor: 0x223659,
        hemiGroundColor: 0x2e241c,
        hemiIntensity: 0.28,
        bounceColor: 0xd9944e,
        bounceIntensity: 0.20,
        exposure: 1.24,
        envIntensity: 0.26,
        fogColor: 0x101829,
        fogDensity: 0.0044,
        horizonGroundColor: 0x1a202c,
        skyZenith: Object.freeze([0.015, 0.032, 0.095]),
        skyHorizon: Object.freeze([0.08, 0.13, 0.24]),
        skyGround: Object.freeze([0.03, 0.04, 0.06]),
        sunDiscColor: Object.freeze([0.82, 0.90, 1.0]),
        sunDiscStrength: 0.95,
        castShadow: true,
        architecturalWash: true,
        shaftBoost: 0.85,
        cloudCoverage: 0.28,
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

/**
 * Fast deterministic integer lattice hash on a 2D periodic grid -> [0, 1].
 * @param {number} ix
 * @param {number} iy
 * @param {number} period
 */
function periodicHash2D(ix, iy, period) {
    const px = ((ix % period) + period) % period;
    const py = ((iy % period) + period) % period;
    let h = Math.imul(px, 374761393) + Math.imul(py, 668265263) + Math.imul(period, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) * (1 / 4294967295);
}

/**
 * Zero-allocation C2-continuous 2D periodic value noise in [0, 1].
 * @param {number} x
 * @param {number} y
 * @param {number} period
 */
function valueNoise2D(x, y, period) {
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const tx = x - fx;
    const ty = y - fy;
    const sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
    const sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
    const v00 = periodicHash2D(fx, fy, period);
    const v10 = periodicHash2D(fx + 1, fy, period);
    const v01 = periodicHash2D(fx, fy + 1, period);
    const v11 = periodicHash2D(fx + 1, fy + 1, period);
    const nx0 = v00 + (v10 - v00) * sx;
    const nx1 = v01 + (v11 - v01) * sx;
    return nx0 + (nx1 - nx0) * sy;
}

/**
 * Deterministic 2-octave periodic fBm cloud noise in [0, 1].
 * Zero allocations for tight per-texel equirectangular sky dome synthesis.
 * @param {number} u
 * @param {number} v
 */
export function skyCloudNoise(u, v) {
    const n1 = valueNoise2D(u * 1.15 + 3.7, v * 0.85 + 1.9, 64);
    const n2 = valueNoise2D(u * 2.45 + 11.3 + n1 * 0.45, v * 2.15 + 7.1 - n1 * 0.35, 128);
    return n1 * 0.65 + n2 * 0.35;
}

/**
 * Fast deterministic 32-bit integer grid hash for crisp night-sky starfields.
 * @param {number} ix
 * @param {number} iz
 */
function starCellHash(ix, iz) {
    let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Resolve physical cloud lighting palette & coverage parameters for a sky dome preset.
 * @param {any} preset
 * @param {boolean} isOvercast
 * @param {number[]} sunRgb
 * @param {number} sunY
 * @param {any} options
 * @param {number} height
 */
function resolveCloudProfile(preset, isOvercast, sunRgb, sunY, options, height) {
    const id = String(preset?.id || '');
    const isStarfield = Boolean(preset?.starfield);
    const starGrid = Math.max(24, Math.round(height * 0.34));
    const coverage = clamp(
        Number.isFinite(options?.cloudCoverage)
            ? Number(options.cloudCoverage)
            : Number.isFinite(preset?.cloudCoverage)
              ? Number(preset.cloudCoverage)
              : isOvercast
                ? 0.82
                : id === 'golden'
                  ? 0.42
                  : id === 'twilight'
                    ? 0.38
                    : id === 'morning'
                      ? 0.26
                      : 0.30,
        0,
        1,
    );
    const threshold = clamp(0.76 - coverage * 0.56, 0.14, 0.78);
    const softness = 0.26 + 0.12 * coverage;

    if (isOvercast) {
        return {
            coverage,
            threshold,
            softness,
            starGrid,
            opacity: 0.34,
            shadowR: 0.60, shadowG: 0.65, shadowB: 0.72,
            litR: 0.88, litG: 0.91, litB: 0.95,
            rimR: 0.14, rimG: 0.15, rimB: 0.17,
        };
    }
    if (id === 'nocturne' || isStarfield) {
        return {
            coverage,
            threshold,
            softness,
            starGrid,
            opacity: 0.62,
            shadowR: 0.025, shadowG: 0.042, shadowB: 0.095,
            litR: 0.14, litG: 0.20, litB: 0.32,
            rimR: 0.46, rimG: 0.56, rimB: 0.74,
        };
    }
    if (id === 'twilight') {
        return {
            coverage,
            threshold,
            softness,
            starGrid,
            opacity: 0.66,
            shadowR: 0.08, shadowG: 0.11, shadowB: 0.22,
            litR: 0.74, litG: 0.36, litB: 0.30,
            rimR: 0.95, rimG: 0.48, rimB: 0.32,
        };
    }
    if (id === 'chiaroscuro') {
        return {
            coverage,
            threshold,
            softness,
            starGrid,
            opacity: 0.74,
            shadowR: 0.16, shadowG: 0.21, shadowB: 0.32,
            litR: 0.96, litG: 0.66, litB: 0.38,
            rimR: 1.55, rimG: 1.08, rimB: 0.56,
        };
    }
    if (id === 'golden' || sunY < 0.26) {
        return {
            coverage,
            threshold,
            softness,
            starGrid,
            opacity: 0.68,
            shadowR: 0.34, shadowG: 0.27, shadowB: 0.34,
            litR: 1.14, litG: 0.64, litB: 0.38,
            rimR: 1.45, rimG: 0.82, rimB: 0.40,
        };
    }
    const sr = Number.isFinite(sunRgb?.[0]) ? sunRgb[0] : 1.0;
    const sg = Number.isFinite(sunRgb?.[1]) ? sunRgb[1] : 0.96;
    const sb = Number.isFinite(sunRgb?.[2]) ? sunRgb[2] : 0.90;
    return {
        coverage,
        threshold,
        softness,
        starGrid,
        opacity: 0.58,
        shadowR: 0.44, shadowG: 0.52, shadowB: 0.64,
        litR: 0.96 * sr, litG: 0.94 * sg, litB: 0.90 * sb,
        rimR: 0.95 * sr, rimG: 0.86 * sg, rimB: 0.68 * sb,
    };
}

/**
 * Blend procedural volumetric cloud deck (up > 0.04) and optional pinpoint starfield (up > 0.08)
 * into outRgb[0..2] in-place with zero allocations.
 * @param {Float64Array} outRgb
 * @param {number} dirX
 * @param {number} up
 * @param {number} dirZ
 * @param {number} cosSun
 * @param {ReturnType<typeof resolveCloudProfile>} profile
 * @param {boolean} starfield
 */
function blendSkyCloudsAndStars(outRgb, dirX, up, dirZ, cosSun, profile, starfield) {
    let cloudDensity = 0;
    if (up > 0.04 && profile.coverage > 0.001) {
        const invH = 0.42 / (up + 0.18);
        const cu = dirX * invH;
        const cv = dirZ * invH;
        const n = skyCloudNoise(cu, cv);
        const horizonFade = clamp((up - 0.04) / 0.20, 0, 1);
        const hSmooth = horizonFade * horizonFade * (3 - 2 * horizonFade);
        const raw = clamp((n - profile.threshold) / profile.softness, 0, 1);
        cloudDensity = raw * raw * (3 - 2 * raw) * hSmooth;
        if (cloudDensity > 1e-4) {
            const forward = cosSun > 0.5 ? Math.pow((cosSun - 0.5) * 2.0, 2.3) : 0;
            const litFactor = clamp(0.32 + 0.48 * (1 - cloudDensity * 0.55) + 0.28 * Math.max(0, cosSun), 0, 1);
            const rim = forward * clamp(1.0 - cloudDensity * 0.6, 0.28, 1.0);
            const cr = profile.shadowR + (profile.litR - profile.shadowR) * litFactor + profile.rimR * rim;
            const cg = profile.shadowG + (profile.litG - profile.shadowG) * litFactor + profile.rimG * rim;
            const cb = profile.shadowB + (profile.litB - profile.shadowB) * litFactor + profile.rimB * rim;
            const alpha = cloudDensity * profile.opacity;
            const invA = 1 - alpha;
            outRgb[0] = outRgb[0] * invA + cr * alpha;
            outRgb[1] = outRgb[1] * invA + cg * alpha;
            outRgb[2] = outRgb[2] * invA + cb * alpha;
        }
    }

    // Subtle Milky Way / high-altitude nocturnal sheen only; crisp 1-px pinpoint stars are rendered by
    // the 3D starfield dome in environments.mjs so low-res equirectangular texels never produce blurry blobs.
    if (starfield && up > 0.10) {
        const band = Math.exp(-Math.pow((dirX * 0.65 - dirZ * 0.76) * 2.4, 2));
        const cloudVis = clamp(1 - cloudDensity * 1.15, 0, 1);
        const elevFade = clamp((up - 0.10) / 0.25, 0, 1);
        const milky = band * cloudVis * elevFade * 0.022;
        outRgb[0] += milky * 0.72;
        outRgb[1] += milky * 0.84;
        outRgb[2] += milky * 1.15;
    }
    return;
    if (false && starfield && up > 0.08) {
        const lambert = Math.sqrt(2 / (1 + up));
        const sx = dirX * lambert * profile.starGrid;
        const sz = dirZ * lambert * profile.starGrid;
        const ix = Math.floor(sx);
        const iz = Math.floor(sz);
        const h = starCellHash(ix, iz);
        if ((h & 0xffff) > 61200) {
            const jx = 0.18 + ((h >>> 16) & 0xff) * (0.64 / 255);
            const jz = 0.18 + ((h >>> 24) & 0xff) * (0.64 / 255);
            const ddx = sx - ix - jx;
            const ddz = sz - iz - jz;
            const dist2 = ddx * ddx + ddz * ddz;
            const r2 = 0.19;
            if (dist2 < r2) {
                const falloff = 1 - dist2 / r2;
                const core = falloff * falloff * falloff;
                const h2 = starCellHash(ix + 131, iz - 97);
                const magRand = (h2 & 0xffff) * (1 / 65535);
                const tempRand = ((h2 >>> 16) & 0xffff) * (1 / 65535);
                const mag = 0.35 + 2.1 * magRand * magRand * magRand;
                const elevFade = clamp((up - 0.08) / 0.18, 0, 1);
                const cloudVis = clamp(1 - cloudDensity * 1.25, 0, 1);
                const moonFade = cosSun > 0.8 ? clamp(1 - Math.pow((cosSun - 0.8) * 5, 2) * 0.85, 0.15, 1) : 1;
                const power = core * mag * elevFade * cloudVis * moonFade;
                let sr = 0.98;
                let sg = 0.97;
                let sb = 0.94;
                if (tempRand < 0.36) {
                    sr = 0.74; sg = 0.86; sb = 1.0;
                } else if (tempRand > 0.72) {
                    sr = 1.0; sg = 0.83; sb = 0.60;
                }
                outRgb[0] += sr * power;
                outRgb[1] += sg * power;
                outRgb[2] += sb * power;
            }
        }
    }
}

// Same scene-linear sky for direct view and roughness-filtered reflections.
// Lower hemisphere represents warm paving, with a cooler open zenith.
// Supports canonical presets, dramatic chiaroscuro/nocturne moods, and physical Nishita sky
// with procedural sunlit volumetric cloud decks and optional starfield.
/**
 * @param {any} renderer
 * @param {any} preset
 * @param {number[]} sun
 * @param {{ nishita?: boolean, turbidity?: number, overcast?: boolean, cloudCoverage?: number, width?: number, height?: number }} [options]
 */
export function daylight(renderer, preset, sun, options = {}) {
    const useNishita = Boolean(options?.nishita !== undefined ? options.nishita : preset?.nishita);
    const width = Number.isFinite(options?.width) ? Math.max(32, Math.round(Number(options.width))) : 256;
    const height = Number.isFinite(options?.height) ? Math.max(16, Math.round(Number(options.height))) : Math.round(width / 2);
    const data = new Uint16Array(width * height * 4);
    const half = T.DataUtils.toHalfFloat;
    /** @param {number} v */
    const safeHalf = (v) => half(Number.isFinite(v) ? clamp(v, 0, 65000) : 0);

    const sLen = Math.hypot(sun?.[0] || 0, sun?.[1] || 0, sun?.[2] || 0) || 1;
    const sunX = (sun?.[0] || 0) / sLen;
    const sunY = (sun?.[1] || 0) / sLen;
    const sunZ = (sun?.[2] || 0) / sLen;
    const sunVec = [sunX, sunY, sunZ];
    const hasStarfield = Boolean(preset?.starfield);
    const outRgb = new Float64Array(3);

    const cosPhiTable = new Float32Array(width);
    const sinPhiTable = new Float32Array(width);
    for (let x = 0; x < width; x++) {
        const phi = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
        cosPhiTable[x] = Math.cos(phi);
        sinPhiTable[x] = Math.sin(phi);
    }

    if (useNishita) {
        const isOvercast = Boolean(
            options?.overcast !== undefined
                ? options.overcast
                : preset?.overcast || preset?.id === 'overcast',
        );
        const turbidity = clamp(
            Number.isFinite(options?.turbidity)
                ? Number(options.turbidity)
                : Number.isFinite(preset?.turbidity)
                  ? Number(preset.turbidity)
                  : 2.2,
            1.0,
            8.0,
        );
        const includeSunDisc = !isOvercast && preset?.id !== 'twilight';
        const sunMetrics = evaluateSunTransmittance([sunX, Math.max(0.015, sunY), sunZ], { turbidity });
        const cloudProfile = resolveCloudProfile(preset, isOvercast, sunMetrics.sunRgb, sunY, options, height);
        const duskFactor = !isOvercast && sunY < 0.12 ? Math.pow(clamp((0.12 - sunY) / 0.12, 0, 1), 0.72) : 0;
        const sunHorizLen = Math.hypot(sunX, sunZ) || 1;
        const sunHx = sunX / sunHorizLen;
        const sunHz = sunZ / sunHorizLen;
        const groundAlbedo = [0.34, 0.31, 0.27];
        const skyFill = 0.28 + 0.52 * clamp(sunY, 0.02, 1);
        const grBase = groundAlbedo[0] * skyFill * (0.65 + 0.35 * sunMetrics.sunRgb[0]);
        const ggBase = groundAlbedo[1] * skyFill * (0.65 + 0.35 * sunMetrics.sunRgb[1]);
        const gbBase = groundAlbedo[2] * skyFill * (0.65 + 0.35 * sunMetrics.sunRgb[2]);

        const mieScale = turbidity / 2.2;
        const betaM = BETA_M_BASE * mieScale;
        const betaMExt = 1.11 * betaM;
        const g2 = MIE_G * MIE_G;
        const miePhasePrefactor = (3 * (1 - g2)) / (8 * Math.PI * (2 + g2));
        const rayleighPhasePrefactor = 3 / (16 * Math.PI);
        const sunStrength = 14.0;
        const sunElevVis = clamp((sunY + 0.08) / 1.08, 0.04, 1);
        const msR = 0.045 * sunElevVis * 0.72;
        const msG = 0.045 * sunElevVis * 0.85;
        const msB = 0.045 * sunElevVis * 1.12;
        const clampedSunY = Math.max(0.01, sunY);
        const sNorm2 = Math.hypot(sunX, clampedSunY, sunZ) || 1;
        const usx = sunX / sNorm2;
        const usy = clampedSunY / sNorm2;
        const usz = sunZ / sNorm2;
        const rOrigin = EARTH_RADIUS + 1;
        const rOrigin2 = rOrigin * rOrigin;
        const rEarthBlock2 = (EARTH_RADIUS - 500) * (EARTH_RADIUS - 500);
        const rAtmo2 = ATMOSPHERE_RADIUS * ATMOSPHERE_RADIUS;

        // Precompute azimuth tables & horizon ring once per column
        const horizonR = new Float32Array(width);
        const horizonG = new Float32Array(width);
        const horizonB = new Float32Array(width);
        const azGlowTable = new Float32Array(width);
        const azSunDotTable = new Float32Array(width);
        const azUsunDotTable = new Float32Array(width);
        const horizonOpts = { turbidity, overcast: isOvercast, includeSunDisc: false };

        for (let x = 0; x < width; x++) {
            const cPhi = cosPhiTable[x];
            const sPhi = sinPhiTable[x];
            azSunDotTable[x] = cPhi * sunX + sPhi * sunZ;
            azUsunDotTable[x] = cPhi * usx + sPhi * usz;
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

        // Reusable 8-step view-ray buffers & 25-sample azimuth optical-depth LUT per row
        const nView = 8;
        const stepDR = new Float64Array(nView);
        const stepDM = new Float64Array(nView);
        const stepMidOdR = new Float64Array(nView);
        const stepMidOdM = new Float64Array(nView);
        const stepMidOdO = new Float64Array(nView);
        const stepPxScale = new Float64Array(nView);
        const stepPy = new Float64Array(nView);
        const stepP2 = new Float64Array(nView);
        const azBins = 24;
        const azSamples = azBins + 1;
        const lutR0 = new Float64Array(azSamples);
        const lutR1 = new Float64Array(azSamples);
        const lutR2 = new Float64Array(azSamples);
        const lutM0 = new Float64Array(azSamples);
        const lutM1 = new Float64Array(azSamples);
        const lutM2 = new Float64Array(azSamples);
        const usunHoriz = Math.hypot(usx, usz);
        const overcastLz = 0.95 * (0.45 + 0.55 * sunElevVis);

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
                    data[i] = safeHalf(horizonR[x] * oneMinus + grBase * mixGround);
                    data[i + 1] = safeHalf(horizonG[x] * oneMinus + ggBase * mixGround);
                    data[i + 2] = safeHalf(horizonB[x] * oneMinus + gbBase * mixGround);
                    data[i + 3] = half(1);
                }
            } else if (isOvercast) {
                const cieRatio = (1 + 2 * clamp(up, 0, 1)) / 3;
                const baseR = Math.max(0, overcastLz * cieRatio * 0.93);
                const baseG = Math.max(0, overcastLz * cieRatio * 0.97);
                const baseB = Math.max(0, overcastLz * cieRatio * 1.03);
                for (let x = 0; x < width; x++) {
                    outRgb[0] = baseR;
                    outRgb[1] = baseG;
                    outRgb[2] = baseB;
                    if (up > 0.04) {
                        const dirX = cosLat * cosPhiTable[x];
                        const dirZ = cosLat * sinPhiTable[x];
                        const cosSun = clamp(cosLat * azSunDotTable[x] + up * sunY, -1, 1);
                        blendSkyCloudsAndStars(outRgb, dirX, up, dirZ, cosSun, cloudProfile, hasStarfield);
                    }
                    const i = rowOffset + x * 4;
                    data[i] = safeHalf(outRgb[0]);
                    data[i + 1] = safeHalf(outRgb[1]);
                    data[i + 2] = safeHalf(outRgb[2]);
                    data[i + 3] = half(1);
                }
            } else {
                const horizonBand = duskFactor > 0 ? Math.exp(-Math.pow(up / 0.13, 1.45)) : 0;
                const zenithLift = duskFactor > 0 ? duskFactor * clamp((up - 0.05) / 0.65, 0, 1) : 0;

                const vy = Math.max(0.004, up);
                const vNorm = Math.hypot(cosLat, vy) || 1;
                const cosLatNorm = cosLat / vNorm;
                const uvy = vy / vNorm;
                const bView = rOrigin * uvy;
                const discView = bView * bView - (rOrigin2 - rAtmo2);
                const viewDist = discView > 0 ? Math.max(0, -bView + Math.sqrt(discView)) : 0;
                const stepLen = viewDist / nView;

                let cumOdR = 0;
                let cumOdM = 0;
                let cumOdO = 0;
                for (let s = 0; s < nView; s++) {
                    const t = (s + 0.5) * stepLen;
                    const p2 = t * t + 2 * rOrigin * uvy * t + rOrigin2;
                    const h = Math.max(0, Math.sqrt(p2) - EARTH_RADIUS);
                    const dR = Math.exp(-h / H_RAYLEIGH) * stepLen;
                    const dM = Math.exp(-h / H_MIE) * stepLen;
                    const dO = Math.max(0, 1 - Math.abs(h - 25000) / 15000) * stepLen;
                    stepDR[s] = dR;
                    stepDM[s] = dM;
                    stepMidOdR[s] = cumOdR + dR * 0.5;
                    stepMidOdM[s] = cumOdM + dM * 0.5;
                    stepMidOdO[s] = cumOdO + dO * 0.5;
                    stepPxScale[s] = cosLatNorm * t;
                    stepPy[s] = rOrigin + uvy * t;
                    stepP2[s] = p2;
                    cumOdR += dR;
                    cumOdM += dM;
                    cumOdO += dO;
                }

                // Populate smooth azimuth in-scattering LUT across azUsun in [-usunHoriz, +usunHoriz]
                for (let k = 0; k < azSamples; k++) {
                    const azUsun = ((2 * k) / azBins - 1) * usunHoriz;
                    let sumR0 = 0, sumR1 = 0, sumR2 = 0;
                    let sumM0 = 0, sumM1 = 0, sumM2 = 0;
                    for (let s = 0; s < nView; s++) {
                        const p2 = stepP2[s];
                        const bS = stepPxScale[s] * azUsun + stepPy[s] * usy;
                        const cE = p2 - rEarthBlock2;
                        if (bS < 0 && bS * bS - cE > 0) continue;

                        const discS = bS * bS - (p2 - rAtmo2);
                        let sunOdR = 0;
                        let sunOdM = 0;
                        let sunOdO = 0;
                        if (discS > 0) {
                            const distS = Math.max(0, -bS + Math.sqrt(discS));
                            const stepS = distS * 0.25;
                            for (let j = 0; j < 4; j++) {
                                const ts = (j + 0.5) * stepS;
                                const q2 = p2 + 2 * bS * ts + ts * ts;
                                const hs = Math.max(0, Math.sqrt(q2) - EARTH_RADIUS);
                                sunOdR += Math.exp(-hs / H_RAYLEIGH) * stepS;
                                sunOdM += Math.exp(-hs / H_MIE) * stepS;
                                sunOdO += Math.max(0, 1 - Math.abs(hs - 25000) / 15000) * stepS;
                            }
                        }

                        const totR = stepMidOdR[s] + sunOdR;
                        const totM = stepMidOdM[s] + sunOdM;
                        const totO = stepMidOdO[s] + sunOdO;
                        const attR = Math.exp(-(BETA_R[0] * totR + betaMExt * totM + BETA_O[0] * totO));
                        const attG = Math.exp(-(BETA_R[1] * totR + betaMExt * totM + BETA_O[1] * totO));
                        const attB = Math.exp(-(BETA_R[2] * totR + betaMExt * totM + BETA_O[2] * totO));

                        const dR = stepDR[s];
                        const dM = stepDM[s];
                        sumR0 += dR * attR;
                        sumR1 += dR * attG;
                        sumR2 += dR * attB;
                        sumM0 += dM * attR;
                        sumM1 += dM * attG;
                        sumM2 += dM * attB;
                    }
                    lutR0[k] = sumR0;
                    lutR1[k] = sumR1;
                    lutR2[k] = sumR2;
                    lutM0[k] = sumM0;
                    lutM1[k] = sumM1;
                    lutM2[k] = sumM2;
                }

                const invUsunHoriz = usunHoriz > 1e-6 ? 1 / usunHoriz : 0;
                for (let x = 0; x < width; x++) {
                    const azSun = azSunDotTable[x];
                    const azUsun = azUsunDotTable[x];
                    const uNorm = usunHoriz > 1e-6 ? clamp((azUsun * invUsunHoriz + 1) * 0.5, 0, 1) * azBins : azBins * 0.5;
                    const idx0 = Math.min(azBins - 1, Math.floor(uNorm));
                    const frac = uNorm - idx0;
                    const idx1 = idx0 + 1;

                    const sumR0 = lutR0[idx0] + (lutR0[idx1] - lutR0[idx0]) * frac;
                    const sumR1 = lutR1[idx0] + (lutR1[idx1] - lutR1[idx0]) * frac;
                    const sumR2 = lutR2[idx0] + (lutR2[idx1] - lutR2[idx0]) * frac;
                    const sumM0 = lutM0[idx0] + (lutM0[idx1] - lutM0[idx0]) * frac;
                    const sumM1 = lutM1[idx0] + (lutM1[idx1] - lutM1[idx0]) * frac;
                    const sumM2 = lutM2[idx0] + (lutM2[idx1] - lutM2[idx0]) * frac;

                    const mu = clamp(cosLatNorm * azSun + uvy * sunY, -1, 1);
                    const onePlusMu2 = 1 + mu * mu;
                    const phaseR = rayleighPhasePrefactor * onePlusMu2;
                    const phaseM = miePhasePrefactor * (onePlusMu2 / Math.pow(Math.max(1e-4, 1 + g2 - 2 * MIE_G * mu), 1.5));

                    let r = sunStrength * (sumR0 * BETA_R[0] * phaseR + sumM0 * betaM * phaseM) + msR;
                    let g = sunStrength * (sumR1 * BETA_R[1] * phaseR + sumM1 * betaM * phaseM) + msG;
                    let b = sunStrength * (sumR2 * BETA_R[2] * phaseR + sumM2 * betaM * phaseM) + msB;

                    if (includeSunDisc && sunY > 0 && mu > 0.9994) {
                        const disc = clamp((mu - 0.9994) / (0.99992 - 0.9994), 0, 1);
                        const discBoost = 6.5 * disc * disc * (3 - 2 * disc);
                        r += sunMetrics.sunRgb[0] * discBoost;
                        g += sunMetrics.sunRgb[1] * discBoost;
                        b += sunMetrics.sunRgb[2] * discBoost;
                    }

                    if (duskFactor > 0) {
                        const rim = duskFactor * horizonBand * azGlowTable[x];
                        r += rim * 0.62 + zenithLift * 0.015;
                        g += rim * 0.29 + zenithLift * 0.032;
                        b += rim * 0.13 + zenithLift * 0.085;
                    }

                    outRgb[0] = Math.max(0, r);
                    outRgb[1] = Math.max(0, g);
                    outRgb[2] = Math.max(0, b);
                    if (up > 0.04) {
                        const dirX = cosLat * cosPhiTable[x];
                        const dirZ = cosLat * sinPhiTable[x];
                        const cosSun = clamp(cosLat * azSun + up * sunY, -1, 1);
                        blendSkyCloudsAndStars(outRgb, dirX, up, dirZ, cosSun, cloudProfile, hasStarfield);
                    }

                    const i = rowOffset + x * 4;
                    data[i] = safeHalf(outRgb[0]);
                    data[i + 1] = safeHalf(outRgb[1]);
                    data[i + 2] = safeHalf(outRgb[2]);
                    data[i + 3] = half(1);
                }
            }
        }
    } else {
        const zenith = new T.Color(...preset.skyZenith);
        const horizon = new T.Color(...preset.skyHorizon);
        const ground = new T.Color(...preset.skyGround);
        const sunColor = new T.Color(...preset.sunDiscColor);
        const cloudProfile = resolveCloudProfile(preset, Boolean(preset?.overcast), preset.sunDiscColor || [1, 1, 1], sunY, options, height);
        const base = new T.Color();
        for (let y = 0; y < height; y++) {
            const lat = ((y + 0.5) / height - 0.5) * Math.PI;
            const up = Math.sin(lat);
            const cosLat = Math.cos(lat);
            base.copy(horizon).lerp(
                up < 0 ? ground : zenith,
                up < 0 ? T.MathUtils.smoothstep(-up, 0, 0.16) : up ** 0.58,
            );
            const rowOffset = y * width * 4;
            for (let x = 0; x < width; x++) {
                const dirX = cosLat * cosPhiTable[x];
                const dirZ = cosLat * sinPhiTable[x];
                const cosRaw = up * sunY + dirX * sunX + dirZ * sunZ;
                const cosine = Math.max(0, cosRaw);
                const glow = 0.22 * cosine ** 16 + 2 * T.MathUtils.smoothstep(cosine, 0.9985, 0.9996);
                const discScale = preset.sunDiscStrength * glow;
                outRgb[0] = base.r + sunColor.r * discScale;
                outRgb[1] = base.g + sunColor.g * discScale;
                outRgb[2] = base.b + sunColor.b * discScale;
                if (up > 0.04) {
                    blendSkyCloudsAndStars(outRgb, dirX, up, dirZ, clamp(cosRaw, -1, 1), cloudProfile, hasStarfield);
                }
                const i = rowOffset + x * 4;
                data[i] = safeHalf(outRgb[0]);
                data[i + 1] = safeHalf(outRgb[1]);
                data[i + 2] = safeHalf(outRgb[2]);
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

const STAINED_GLASS_JEWEL_PALETTE = Object.freeze([
    Object.freeze([1.0, 0.26, 0.34]), // ruby
    Object.freeze([0.24, 0.56, 1.0]), // sapphire
    Object.freeze([1.0, 0.76, 0.22]), // amber gold
    Object.freeze([0.24, 0.88, 0.54]), // emerald
]);

/** @param {any} model */
function shaftOpenings(model) {
    const openings = Array.isArray(model?.openings) ? model.openings : [];
    const clerestory = [];
    const oculi = [];
    const glazed = [];
    for (const o of openings) {
        if (!o || o.sealed || !(o.center?.[1] > 0)) continue;
        const isHorizontalSky = Math.abs(o.normal?.[1] || 0) > 0.7;
        if (o.kind === 'clerestory') clerestory.push(o);
        else if (o.kind === 'oculus' || isHorizontalSky) oculi.push(o);
        else if (o.glazed && o.center[1] > 1.2) glazed.push(o);
    }
    return clerestory.concat(oculi, glazed);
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
// projection of the glazed aperture (or circular oculus beam cone) along -sun,
// terminating at floor level or the host room boundary. Clerestory openings
// stay first so existing sun-vector checks keep reading the same leading vertices.
/**
 * @param {any} model
 * @param {number[]} sun
 * @param {any} [palette=null]
 * @param {{ stainedGlass?: boolean, intensityBoost?: number }} [options={}]
 */
export function clerestoryVolume(model, sun, palette = null, options = {}) {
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
    const rayY = Math.max(1e-4, ray.y);
    const stainedGlass = Boolean(options?.stainedGlass);
    const intensityBoost = clamp(
        Number.isFinite(options?.intensityBoost) ? Number(options.intensityBoost) : 1.0,
        0.4,
        2.2,
    );
    let seed = 13;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const openings = shaftOpenings(model);
    const rooms = new Map((model?.rooms || []).map((room) => [room.id, room]));
    openings.forEach((o, index) => {
        const center = new T.Vector3(o.center[0], o.center[1], o.center[2]);
        const room = rooms.get(o.connectsRooms?.[0]) || rooms.get(o.connectsRooms?.[1]);
        const travel = clippedTravel(center, ray, room);
        const tint = stainedGlass
            ? STAINED_GLASS_JEWEL_PALETTE[index % STAINED_GLASS_JEWEL_PALETTE.length]
            : palette?.glass?.[index % (palette.glass.length || 1)] || palette?.shaft || [1, 0.87, 0.64];

        if (o.kind === 'oculus') {
            const floorY = Number.isFinite(room?.floorY) ? Number(room.floorY) : 0;
            const drop = Math.max(0.2, center.y - floorY) * travel;
            const rawW = Number.isFinite(o.width) ? Number(o.width) : Number.isFinite(o.radius) ? Number(o.radius) * 2 : 2.4;
            const rawH = Number.isFinite(o.height) ? Number(o.height) : rawW;
            const radius = Math.max(0.35, (rawW + rawH) * 0.25);
            const sides = 8;
            const cosOct = new Float64Array(sides + 1);
            const sinOct = new Float64Array(sides + 1);
            for (let s = 0; s <= sides; s++) {
                const ang = (s / sides) * Math.PI * 2;
                cosOct[s] = Math.cos(ang);
                sinOct[s] = Math.sin(ang);
            }

            // Nested octagonal soft volumetric beam cone shells projecting along -sun to floorY.
            // Shell 0 keeps constant radius with axial strips so leading vertices strictly match -sun.
            const shells = [
                { topScale: 0.92, bottomScale: 0.92, bands: 8, weight: 1.0 },
                { topScale: 0.72, bottomScale: 0.78, bands: 4, weight: 1.05 },
                { topScale: 1.0, bottomScale: 1.14, bands: 4, weight: 0.85 },
                { topScale: 1.04, bottomScale: 1.28, bands: 4, weight: 0.65 },
                { topScale: 1.08, bottomScale: 1.42, bands: 4, weight: 0.45 },
            ];
            for (const shell of shells) {
                const tr = tint[0] * shell.weight;
                const tg = tint[1] * shell.weight;
                const tb = tint[2] * shell.weight;
                for (let s = 0; s < sides; s++) {
                    const c0 = cosOct[s];
                    const s0 = sinOct[s];
                    const c1 = cosOct[s + 1];
                    const s1 = sinOct[s + 1];
                    for (let i = 0; i < shell.bands; i++) {
                        const t0 = i / shell.bands;
                        const t1 = (i + 1) / shell.bands;
                        const d0 = (t0 * drop) / rayY;
                        const d1 = (t1 * drop) / rayY;
                        const r0 = radius * (shell.topScale + (shell.bottomScale - shell.topScale) * t0);
                        const r1 = radius * (shell.topScale + (shell.bottomScale - shell.topScale) * t1);

                        const ax0 = center.x + c0 * r0 - ray.x * d0;
                        const ay0 = center.y - ray.y * d0;
                        const az0 = center.z + s0 * r0 - ray.z * d0;

                        const bx0 = center.x + c1 * r0 - ray.x * d0;
                        const by0 = ay0;
                        const bz0 = center.z + s1 * r0 - ray.z * d0;

                        const ax1 = center.x + c0 * r1 - ray.x * d1;
                        const ay1 = center.y - ray.y * d1;
                        const az1 = center.z + s0 * r1 - ray.z * d1;

                        const bx1 = center.x + c1 * r1 - ray.x * d1;
                        const by1 = ay1;
                        const bz1 = center.z + s1 * r1 - ray.z * d1;

                        slices.push(
                            ax0, ay0, az0,
                            bx0, by0, bz0,
                            bx1, by1, bz1,
                            ax0, ay0, az0,
                            bx1, by1, bz1,
                            ax1, ay1, az1,
                        );
                        for (let k = 0; k < 6; k++) sliceColors.push(tr, tg, tb);
                    }
                }
            }

            // Horizontal octagonal volumetric cross-sections for rich glow from steep/upward views
            for (let i = 0; i < layers; i++) {
                const t = (i + 0.5) / layers;
                const d = (t * drop) / rayY;
                const cx = center.x - ray.x * d;
                const cy = center.y - ray.y * d;
                const cz = center.z - ray.z * d;
                const rSlice = radius * (1.0 + 0.22 * t);
                const fade = 1.0 - 0.25 * t;
                const sr = tint[0] * fade;
                const sg = tint[1] * fade;
                const sb = tint[2] * fade;
                for (let s = 0; s < sides; s++) {
                    slices.push(
                        cx, cy, cz,
                        cx + cosOct[s] * rSlice, cy, cz + sinOct[s] * rSlice,
                        cx + cosOct[s + 1] * rSlice, cy, cz + sinOct[s + 1] * rSlice,
                    );
                    for (let k = 0; k < 3; k++) sliceColors.push(sr, sg, sb);
                }
            }

            // Golden dust motes sparkling inside the descending oculus sunbeam
            const moteTint = stainedGlass ? tint : [1.0, 0.88, 0.62];
            for (let i = 0; i < 180; i++) {
                const t = random();
                const d = (t * drop) / rayY;
                const rMote = radius * (0.95 + 0.22 * t) * Math.sqrt(random());
                const ang = random() * Math.PI * 2;
                const px = center.x + Math.cos(ang) * rMote - ray.x * d;
                const py = center.y - ray.y * d;
                const pz = center.z + Math.sin(ang) * rMote - ray.z * d;
                const sz = 0.004 + 0.010 * random();
                particles.push(px - sz, py, pz, px + sz, py, pz + sz, px, py + 2 * sz, pz);
                for (let k = 0; k < 3; k++) particleColors.push(moteTint[0], moteTint[1], moteTint[2]);
            }
            return;
        }

        const isHorizontal = Math.abs(o.normal?.[1] || 0) > 0.7;
        const uArr = isHorizontal ? [1, 0, 0] : Math.abs(o.normal?.[0] || 0) > 0.5 ? [0, 0, 1] : [1, 0, 0];
        const vArr = isHorizontal ? [0, 0, 1] : [0, 1, 0];
        const u = new T.Vector3(uArr[0], uArr[1], uArr[2]).multiplyScalar(o.width);
        const v = new T.Vector3(vArr[0], vArr[1], vArr[2]).multiplyScalar(o.height);
        const point = (a, b, t) => {
            const p = center.clone().addScaledVector(u, a).addScaledVector(v, b);
            return p.addScaledVector(ray, -t * travel * p.y / rayY);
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
    add(slices, sliceColors, (0.105 / layers) * intensityBoost);
    add(particles, particleColors, Math.min(0.95, 0.45 * intensityBoost));
    return group;
}
