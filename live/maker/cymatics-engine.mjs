// @ts-check
/**
 * Zero-dependency pure-math Chladni & Bessel cymatics standing-wave engine.
 * @typedef {'rectangular' | 'polar'} CymaticGeometry
 * @typedef {{ geometry?: string, m?: number, n?: number, parity?: number, nodalThreshold?: number }} CymaticFieldParams
 * @typedef {{ minX: number, maxX: number, minZ: number, maxZ: number, floorY: number, centerX: number, centerZ: number, spanX: number, spanZ: number, radius: number }} CymaticBounds
 */

const { abs, cos, sin, min, max, hypot, sqrt, log, exp, atan2, floor, round: mr, PI } = Math;
const fin = Number.isFinite, num = (v, d) => (fin(v) ? v : d);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const rnd = (v, d = 4) => (fin(v) ? mr(v * 10 ** d) / 10 ** d : 0);
const ptXZ = (p) => (Array.isArray(p) ? [p[0], p.length > 2 ? p[2] : p[1]] : [p?.x, p?.z]);

export const DEFAULT_CYMATIC_STATE = Object.freeze({
  enabled: false, geometry: /** @type {CymaticGeometry} */ ('rectangular'), m: 3, n: 2, parity: -1, hz: 147,
  syncAudio: true, sandEnabled: true, reliefEnabled: true, reliefDepth: 1.0,
  alignmentEnabled: false, faradayWater: true, presetId: /** @type {string | null} */ (null),
});

/** @type {ReadonlyArray<Readonly<{ id: string, title: string, proposalId: string, subtitle: string, geometry: CymaticGeometry, m: number, n: number, parity: number, hz: number, reliefDepth: number, description: string }>>} */
export const CYMATIC_SITE_PRESETS = Object.freeze(/** @type {any[]} */ ([
  ['pantheon-oculus', 'Pantheon Oculus Radial', 'rome', 'Concentric dome coffers & central oculus node', 'polar', 0, 3, 1, 110, 1.25, 'Axisymmetric J0(α0,3 r) Bessel standing wave aligning concentric dome coffer rings around the open oculus.'],
  ['gothic-rose', 'Gothic Rose & Crossing', 'paris', '12-petal radial tracery & crossing vault ribs', 'polar', 6, 2, 1, 220, 1.15, 'Six-fold polar Bessel harmonic J6(α6,2 r) cos(6θ) mirroring Gothic rose window tracery and rib-vault symmetry.'],
  ['hagia-sophia-dome', 'Hagia Sophia Dome', 'istanbul', 'Pendentive diagonals & 4-fold dome drum harmonics', 'polar', 4, 2, 1, 147, 1.2, 'Four-fold pendentive Bessel mode aligning diagonal piers and radial dome ribs.'],
  ['cordoba-hypostyle', 'Córdoba Hypostyle Grid', 'cordoba', 'Repeating forest-of-columns standing-wave lattice', 'rectangular', 5, 3, 1, 174, 1.1, 'Symmetric rectangular Chladni lattice placing repeating column grids on standing-wave nodal intersections.'],
  ['epidaurus-filter', 'Epidaurus Acoustic Filter', 'epidaurus', 'Stepped limestone radial wave corrugation', 'polar', 2, 4, 1, 440, 1.0, 'High-radial-order polar standing mode demonstrating stepped seating acoustic filtering.'],
  ['karnak-axial', 'Karnak Hypostyle Hall', 'karnak', 'Monumental axial nave & side colonnade nodes', 'rectangular', 4, 2, -1, 98, 1.2, 'Deep low-frequency rectangular Chladni mode dividing monumental hypostyle bays along calm nodal aisles.'],
  ['cymatic-lab', 'Cymatic Hall Study', 'cymatic-hall', 'Live Chladni stone vault laboratory', 'rectangular', 3, 2, -1, 131, 1.3, 'Antisymmetric (3,2) stone plate eigenmode sculpting vaults and acoustic bays.'],
]).map(([id, title, proposalId, subtitle, geometry, m, n, parity, hz, reliefDepth, description]) =>
  Object.freeze({ id, title, proposalId, subtitle, geometry, m, n, parity, hz, reliefDepth, description })));

/** Positive zeros α_{m,k} of J_m(x) for m = 0..8, k = 1..5. */
export const BESSEL_ZEROS = Object.freeze([
  [2.40483, 5.52008, 8.65373, 11.79153, 14.93092], [3.83171, 7.01559, 10.17347, 13.32369, 16.47063],
  [5.13562, 8.41724, 11.61984, 14.79595, 17.95982], [6.38016, 9.76102, 13.01520, 16.22347, 19.40942],
  [7.58834, 11.06471, 14.37254, 17.61597, 20.82693], [8.77148, 12.33860, 15.70017, 18.98013, 22.21780],
  [9.93611, 13.58929, 17.00382, 20.32079, 23.58608], [11.08637, 14.82127, 18.28758, 21.64154, 24.93493],
  [12.22509, 16.03777, 19.55454, 22.94517, 26.26681],
].map((r) => Object.freeze(r)));

const PEAKS = [1, 0.581865, 0.486499, 0.434394, 0.399699, 0.374122, 0.354141, 0.337904, 0.32438];

/** @param {number} m @param {number} x @returns {number} */
export function besselJ(m, x) {
  const o = max(0, mr(Number(m) || 0));
  if (!fin(x)) return 0;
  if (abs(x) < 1e-12) return o ? 0 : 1;
  if (x < 0) return (o & 1 ? -1 : 1) * besselJ(o, -x);
  if (x > 50 && x > 2 * o + 20) {
    const mu = 4 * o * o, x8 = 8 * x, x82 = x8 * x8, th = x - (o * 0.5 + 0.25) * PI;
    return sqrt(2 / (PI * x)) * ((1 - (mu - 1) * (mu - 9) / (2 * x82)) * cos(th) - ((mu - 1) / x8 - (mu - 1) * (mu - 9) * (mu - 25) / (6 * x82 * x8)) * sin(th));
  }
  let y1 = 0, y0 = 1e-30, tgt = 0, norm = 0;
  for (let k = max(o, floor(x)) + 40; k >= 1; k--) {
    const yp = (2 * k / x) * y0 - y1;
    if (k === o) tgt = y0;
    if (!(k & 1)) norm += 2 * y0;
    y1 = y0; y0 = yp;
    if (abs(y0) > 1e100) { y1 *= 1e-100; y0 *= 1e-100; tgt *= 1e-100; norm *= 1e-100; }
  }
  if (!o) tgt = y0;
  return (norm += y0) ? tgt / norm : 0;
}

const pVal = (u, v, m, a, ip) => {
  const r = hypot(u, v);
  return besselJ(m, a * r) * ip * (m ? cos(m * atan2(v, u)) : 1) * (r > 1 ? exp(-6 * (r - 1) ** 2) : 1);
};

/** @param {number} u @param {number} v @param {CymaticFieldParams} [params] */
export function evalCymaticField(u, v, params = {}) {
  const uu = num(u, 0), vv = num(v, 0);
  if (params?.geometry === 'polar') {
    const m = clamp(mr(num(params.m, 3)), 0, 8), k = clamp(mr(num(params.n, 2)), 1, 5);
    const a = BESSEL_ZEROS[m][k - 1], ip = 1 / PEAKS[m], e = 1e-4, value = pVal(uu, vv, m, a, ip);
    return { value, absValue: abs(value), dWdu: (pVal(uu + e, vv, m, a, ip) - pVal(uu - e, vv, m, a, ip)) / (2 * e), dWdv: (pVal(uu, vv + e, m, a, ip) - pVal(uu, vv - e, m, a, ip)) / (2 * e) };
  }
  const s = (params?.parity ?? -1) >= 0 ? 1 : -1;
  let m = clamp(mr(num(params?.m, 3)), 0, 12), n = clamp(mr(num(params?.n, 2)), 0, 12);
  if (m === n && s < 0) n = m + 1;
  if (!m && !n) n = 1;
  const x = (uu + 1) * 0.5 * PI, y = (vv + 1) * 0.5 * PI, k = -0.25 * PI;
  const cmx = cos(m * x), smx = sin(m * x), cny = cos(n * y), sny = sin(n * y);
  const cnx = cos(n * x), snx = sin(n * x), cmy = cos(m * y), smy = sin(m * y);
  const value = 0.5 * (cmx * cny + s * cnx * cmy);
  return { value, dWdu: k * (m * smx * cny + s * n * snx * cmy), dWdv: k * (n * cmx * sny + s * m * cnx * smy), absValue: abs(value) };
}

/** @param {number} hz @param {{ widthM?: number, depthM?: number, geometry?: string, parity?: number }} [options] */
export function resolveCymaticModeFromHz(hz, options = {}) {
  const cHz = clamp(num(hz, 147), 60, 880), parity = (options?.parity ?? -1) >= 0 ? 1 : -1;
  const geometry = /** @type {CymaticGeometry} */ (options?.geometry === 'polar' ? 'polar' : 'rectangular');
  const w = clamp(num(options?.widthM, 24), 4, 120), d = clamp(num(options?.depthM, 24), 4, 120), wavelengthM = rnd(343 / cHz, 3);
  let bm = geometry === 'polar' ? 0 : 1, bn = geometry === 'polar' ? 1 : 2, bEx = 65, bErr = Infinity;
  if (geometry === 'polar') {
    for (let m = 0; m <= 6; m++) for (let k = 1; k <= 4; k++) {
      const ex = 22.5 * BESSEL_ZEROS[m][k - 1] ** 1.22, err = abs(log(ex / cHz));
      if (err < bErr) [bErr, bm, bn, bEx] = [err, m, k, ex];
    }
    return { geometry, m: bm, n: bn, parity, hz: rnd(cHz, 2), exactHz: rnd(bEx, 2), nodalSpacingM: rnd(PI * 0.5 * min(w, d) / BESSEL_ZEROS[bm][bn - 1], 3), wavelengthM };
  }
  const rx = clamp(sqrt(w / d), 0.72, 1.38), rz = 1 / rx;
  for (let m = 1; m <= 7; m++) for (let n = 1; n <= 6; n++) {
    if ((parity < 0 && m === n) || (m === 1 && n === 1) || (abs(w - d) < 0.5 && m < n && !(m === 1 && n === 2))) continue;
    const ex = 10.35 * ((m / rx) ** 2 + (n / rz) ** 2), err = abs(log(ex / cHz));
    if (err < bErr) [bErr, bm, bn, bEx] = [err, m, n, ex];
  }
  return { geometry, m: bm, n: bn, parity, hz: rnd(cHz, 2), exactHz: rnd(bEx, 2), nodalSpacingM: rnd(1 / hypot(bm / w, bn / d), 3), wavelengthM };
}

function elXZ(el) {
  const b = el?.bounds, o = el?.solid?.origin, s = el?.size || el?.solid?.size;
  if (b?.low?.length > 2 && b?.high?.length > 2 && b.low.every(fin) && b.high.every(fin))
    return [min(b.low[0], b.high[0]), max(b.low[0], b.high[0]), min(b.low[2], b.high[2]), max(b.low[2], b.high[2]), min(b.low[1], b.high[1])];
  return o?.length > 2 && s?.length > 2 && o.every(fin) && s.every(fin)
    ? [o[0] - abs(s[0]) * 0.5, o[0] + abs(s[0]) * 0.5, o[2] - abs(s[2]) * 0.5, o[2] + abs(s[2]) * 0.5, o[1]] : null;
}

/** @param {any} model @returns {CymaticBounds} */
export function computeBuildingCymaticBounds(model) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, rY = Infinity, sY = Infinity;
  const exp = (x, z) => { if (fin(x) && fin(z)) { x0 = min(x0, x); x1 = max(x1, x); z0 = min(z0, z); z1 = max(z1, z); } };
  for (const r of model?.rooms || []) if (r && r.id !== 'site' && r.kind !== 'site') {
    if (fin(r.floorY)) rY = min(rY, r.floorY);
    for (const p of r.polygonXZ || []) exp(...ptXZ(p));
  }
  for (const el of model?.elements || []) if (el && el.structuralRole !== 'site' && el.roomId !== 'site' && el.kind !== 'terrain' && el.kind !== 'ground') {
    const b = elXZ(el);
    if (b) { exp(b[0], b[2]); exp(b[1], b[3]); if (el.kind === 'slab' || el.acousticRole === 'floor') sY = min(sY, b[4]); }
  }
  if (!fin(x0) || x1 - x0 < 0.25 || z1 - z0 < 0.25) {
    const mb = model?.bounds;
    [x0, x1, z0, z1] = mb?.low?.every(fin) && mb?.high?.every(fin) && mb.high[0] - mb.low[0] >= 0.25 && mb.high[2] - mb.low[2] >= 0.25
      ? [mb.low[0], mb.high[0], mb.low[2], mb.high[2]] : [-8, 8, -8, 8];
  }
  const floorY = fin(rY) ? rY : fin(sY) ? sY : 0, spanX = max(0.5, x1 - x0), spanZ = max(0.5, z1 - z0);
  return { minX: rnd(x0), maxX: rnd(x1), minZ: rnd(z0), maxZ: rnd(z1), floorY: rnd(floorY), centerX: rnd(0.5 * (x0 + x1)), centerZ: rnd(0.5 * (z0 + z1)), spanX: rnd(spanX), spanZ: rnd(spanZ), radius: rnd(0.5 * min(spanX, spanZ)) };
}

const SUPPORTS = new Set(['pier', 'column', 'wall', 'rib', 'buttress']);

/** @param {any} model @param {CymaticFieldParams} [params] */
export function analyzeNodalAlignment(model, params = {}) {
  const bounds = computeBuildingCymaticBounds(model), nodalThreshold = clamp(num(params?.nodalThreshold, 0.24), 0.02, 0.95);
  const hx = max(0.25, bounds.spanX * 0.5), hz = max(0.25, bounds.spanZ * 0.5);
  const at = (x, z) => evalCymaticField(clamp((x - bounds.centerX) / hx, -1, 1), clamp((z - bounds.centerZ) / hz, -1, 1), params).absValue;
  /** @type {string[]} */ const alignedIds = [];
  /** @type {string[]} */ const antinodeIds = [];
  const seen = new Set();
  let alignedCount = 0, totalEvaluated = 0, sum = 0;

  const rec = (id, v) => {
    if (!id || seen.has(id) || !fin(v)) return;
    seen.add(id); totalEvaluated++; sum += v;
    if (v <= nodalThreshold) { alignedCount++; alignedIds.push(id); }
    else if (v >= max(0.5, nodalThreshold + 0.15)) antinodeIds.push(id);
  };
  (model?.elements || []).forEach((el, i) => {
    if (!el || el.structuralRole === 'site' || el.roomId === 'site' || !SUPPORTS.has(el.kind)) return;
    const b = elXZ(el);
    if (!b) return;
    const id = el.id || `el-${i}`, cx = 0.5 * (b[0] + b[1]), cz = 0.5 * (b[2] + b[3]);
    if (el.kind === 'wall') {
      const dx = b[1] - b[0], dz = b[3] - b[2], h = 0.5 * max(dx, dz), rot = num(el.solid?.rotationY, 0);
      let ex = dx >= dz ? h : 0, ez = dx >= dz ? 0 : h;
      if (abs(rot) > 1e-5) [ex, ez] = [ex * cos(rot) + ez * sin(rot), -ex * sin(rot) + ez * cos(rot)];
      rec(id, (at(cx, cz) + at(cx - ex, cz - ez) + at(cx + ex, cz + ez)) / 3);
    } else rec(id, at(cx, cz));
  });
  (model?.members || []).forEach((m, i) => { if (m && fin(m.x) && fin(m.z) && m.style !== 'beam' && m.style !== 'truss') rec(m.id || `mem-${i}`, at(m.x, m.z)); });
  if (!totalEvaluated) (model?.rooms || []).forEach((r, i) => {
    if (!r || r.id === 'site' || !r.polygonXZ?.length) return;
    let sx = 0, sz = 0, c = 0;
    for (const p of r.polygonXZ) { const [x, z] = ptXZ(p); if (fin(x) && fin(z)) { sx += x; sz += z; c++; } }
    if (c) rec(r.id || `room-${i}`, at(sx / c, sz / c));
  });
  return { alignmentPct: totalEvaluated ? rnd(alignedCount / totalEvaluated * 100, 1) : 0, alignedCount, totalEvaluated, alignedIds, antinodeIds, meanNodalResidual: totalEvaluated ? rnd(sum / totalEvaluated, 4) : 0, nodalThreshold, bounds };
}

const MS = [[], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [], [[0, 2]], [[3, 2]], [[2, 3]], [[0, 2]], [], [[1, 2]], [[3, 1]], [[0, 1]], [[3, 0]], []];

/** @param {CymaticFieldParams} [params] @param {number} [resolution=36] @returns {Array<[number, number, number, number]>} */
export function sampleNodalContours(params = {}, resolution = 36) {
  const res = clamp(mr(num(resolution, 36)), 6, 128), pol = params?.geometry === 'polar';
  const st = res + 1, h = 2 / res, g = new Float64Array(st * st);
  for (let j = 0; j <= res; j++) for (let i = 0; i <= res; i++) {
    const v = evalCymaticField(-1 + i * h, -1 + j * h, params).value;
    g[j * st + i] = abs(v) < 1e-12 ? 1e-12 : v;
  }
  /** @type {Array<[number, number, number, number]>} */ const segs = [];
  const ep = (e, u, v, a, b, c, d) =>
    e === 0 ? [u + clamp(-a / (b - a), 0, 1) * h, v] : e === 1 ? [u + h, v + clamp(-b / (c - b), 0, 1) * h]
      : e === 2 ? [u + clamp(-d / (c - d), 0, 1) * h, v + h] : [u, v + clamp(-a / (d - a), 0, 1) * h];
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const u0 = -1 + i * h, v0 = -1 + j * h;
    if (pol && (u0 + 0.5 * h) ** 2 + (v0 + 0.5 * h) ** 2 > 1.15) continue;
    const r0 = j * st, a = g[r0 + i], b = g[r0 + i + 1], c = g[r0 + st + i + 1], d = g[r0 + st + i];
    const m = (a > 0 ? 1 : 0) | (b > 0 ? 2 : 0) | (c > 0 ? 4 : 0) | (d > 0 ? 8 : 0);
    if (!m || m === 15) continue;
    const fc = m === 5 || m === 10 ? 0.25 * (a + b + c + d) : 0;
    const ps = m === 5 ? (fc > 0 ? [[3, 2], [0, 1]] : [[3, 0], [1, 2]]) : m === 10 ? (fc > 0 ? [[3, 0], [1, 2]] : [[3, 2], [0, 1]]) : MS[m];
    for (const [e0, e1] of ps) {
      const p0 = ep(e0, u0, v0, a, b, c, d), p1 = ep(e1, u0, v0, a, b, c, d);
      if ((p1[0] - p0[0]) ** 2 + (p1[1] - p0[1]) ** 2 < 1e-12) continue;
      if (pol && (0.5 * (p0[0] + p1[0])) ** 2 + (0.5 * (p0[1] + p1[1])) ** 2 > 1.02) continue;
      segs.push([p0[0], p0[1], p1[0], p1[1]]);
    }
  }
  return segs;
}
