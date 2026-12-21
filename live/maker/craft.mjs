// Architectural detailing, material palette, and solid-to-mesh tessellation
// for Cantus BuildingModel (`cantus/architecture/2`).
//
// Coordinate convention (single source of truth across WebGL, GLB, DXF, SVG, Blender):
//   Units: metres (m), right-handed Cartesian: +X East, +Y Up, -Z North.
//   Non-indexed Float32Arrays: positions (xyz), normals (nx,ny,nz), uvs (u,v in metres).

const EPS = 1e-6;
const MIN_TRI_AREA = 1e-8;
const DEFAULT_MAX_TRIANGLES = 65000;

// --- 1. Architectural Material Palette (Spec Section 6.1 + Landscape/Clay) ---

export const MATERIAL_PALETTE = Object.freeze({
    limestone_ashlar: Object.freeze({
        id: 'limestone_ashlar',
        label: 'Coursed Limestone Ashlar',
        role: 'Coursed bearing walls, piers, reveals, parapets',
        hex: '#DDD3C2',
        color: 0xddd3c2,
        roughness: 0.78,
        metalness: 0.0,
        opacity: 1.0,
        transparent: false,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.02, 0.02, 0.03, 0.04, 0.05, 0.05]),
        scatter: 0.12,
        uvScaleM: Object.freeze([0.9, 0.45]),
        legacy: 'stone',
    }),
    limestone_honed: Object.freeze({
        id: 'limestone_honed',
        label: 'Honed Limestone',
        role: 'Interior floors, plinths, sills, benches, treads, copings',
        hex: '#D3C7B4',
        color: 0xd3c7b4,
        roughness: 0.56,
        metalness: 0.0,
        opacity: 1.0,
        transparent: false,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.01, 0.01, 0.02, 0.02, 0.03, 0.03]),
        scatter: 0.06,
        uvScaleM: Object.freeze([1.2, 0.9]),
        legacy: 'tile',
    }),
    timber_soffit: Object.freeze({
        id: 'timber_soffit',
        label: 'Oiled Structural Timber Soffit',
        role: 'Structural soffits, beams, roof decks, trusses, frames',
        hex: '#5B4330',
        color: 0x5b4330,
        roughness: 0.62,
        metalness: 0.0,
        opacity: 1.0,
        transparent: false,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.14, 0.1, 0.08, 0.09, 0.11, 0.14]),
        scatter: 0.18,
        uvScaleM: Object.freeze([2.4, 0.24]),
        legacy: 'cedar',
    }),
    timber_endgrain: Object.freeze({
        id: 'timber_endgrain',
        label: 'End-Grain Timber & Acoustic Slats',
        role: 'End-grain floor inlays, acoustic wall slats',
        hex: '#4A3728',
        color: 0x4a3728,
        roughness: 0.68,
        metalness: 0.0,
        opacity: 1.0,
        transparent: false,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.16, 0.14, 0.12, 0.14, 0.18, 0.22]),
        scatter: 0.26,
        uvScaleM: Object.freeze([1.0, 0.18]),
        legacy: 'cedar',
    }),
    bronze_patinated: Object.freeze({
        id: 'bronze_patinated',
        label: 'Patinated Architectural Bronze',
        role: 'Thresholds, handrails, mullions, scuppers, knife-plates, nosings',
        hex: '#3E352B',
        color: 0x3e352b,
        roughness: 0.38,
        metalness: 0.82,
        opacity: 1.0,
        transparent: false,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.01, 0.01, 0.01, 0.02, 0.02, 0.02]),
        scatter: 0.08,
        uvScaleM: Object.freeze([0.5, 0.5]),
        legacy: 'bronzeLeaf',
    }),
    glazing_clear: Object.freeze({
        id: 'glazing_clear',
        label: 'Recessed Clear Architectural Glazing',
        role: 'Recessed clear architectural glazing (zero emissive)',
        hex: '#C9DCE2',
        color: 0xc9dce2,
        roughness: 0.08,
        metalness: 0.05,
        opacity: 0.24,
        transparent: true,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.18, 0.08, 0.05, 0.04, 0.03, 0.03]),
        scatter: 0.05,
        uvScaleM: Object.freeze([1.0, 1.0]),
        legacy: 'glass',
    }),
    court_gravel: Object.freeze({
        id: 'court_gravel',
        label: 'Mineral Court Gravel',
        role: 'Perimeter drainage trenches, court walks, gravel paths',
        hex: '#B8AFA0',
        color: 0xb8afa0,
        roughness: 0.92,
        metalness: 0.0,
        opacity: 1.0,
        transparent: false,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.08, 0.14, 0.22, 0.3, 0.38, 0.45]),
        scatter: 0.35,
        uvScaleM: Object.freeze([1.0, 1.0]),
        legacy: 'soil',
    }),
    court_earth: Object.freeze({
        id: 'court_earth',
        label: 'Planted Court Earth & Turf',
        role: 'Planted court beds, embankment earth, hillside turf',
        hex: '#666E54',
        color: 0x666e54,
        roughness: 0.9,
        metalness: 0.0,
        opacity: 1.0,
        transparent: false,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.12, 0.2, 0.32, 0.44, 0.56, 0.66]),
        scatter: 0.42,
        uvScaleM: Object.freeze([2.0, 2.0]),
        legacy: 'soil',
    }),
    foliage: Object.freeze({
        id: 'foliage',
        label: 'Architectural Courtyard Foliage',
        role: 'Muted olive-green layered tree canopies and shrubs',
        hex: '#576348',
        color: 0x576348,
        roughness: 0.88,
        metalness: 0.0,
        opacity: 1.0,
        transparent: false,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.15, 0.24, 0.36, 0.48, 0.6, 0.7]),
        scatter: 0.5,
        uvScaleM: Object.freeze([1.0, 1.0]),
        legacy: 'soil',
    }),
    plain_plaster: Object.freeze({
        id: 'plain_plaster',
        label: 'Plain Diagnostic Plaster',
        role: 'Blind clay-model spatial form audit override',
        hex: '#E6E0D5',
        color: 0xe6e0d5,
        roughness: 0.88,
        metalness: 0.0,
        opacity: 1.0,
        transparent: false,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.04, 0.04, 0.05, 0.06, 0.07, 0.08]),
        scatter: 0.15,
        uvScaleM: Object.freeze([1.0, 1.0]),
        legacy: 'plaster',
    }),
    water_basin: Object.freeze({
        id: 'water_basin',
        label: 'Reflecting Water Basin',
        role: 'Still shallow reflecting water surface over recessed stone basin',
        hex: '#2F4852',
        color: 0x2f4852,
        roughness: 0.08,
        metalness: 0.10,
        opacity: 0.72,
        transparent: true,
        emissive: 0x000000,
        acousticAlpha: Object.freeze([0.01, 0.01, 0.01, 0.01, 0.01, 0.01]),
        scatter: 0.05,
        uvScaleM: Object.freeze([2.0, 2.0]),
        legacy: 'glass',
    }),
});

export const MATERIAL_ALIASES = Object.freeze({
    limestone: 'limestone_ashlar',
    limestone_reveal: 'limestone_ashlar',
    paving_stone: 'limestone_honed',
    timber_frame: 'timber_soffit',
    bronze: 'bronze_patinated',
    glazing: 'glazing_clear',
    gravel: 'court_gravel',
    earth: 'court_earth',
    plaster: 'plain_plaster',
    water: 'water_basin',
    // Legacy atlas/catalog material names
    stone: 'limestone_ashlar',
    sandstone: 'limestone_ashlar',
    granite: 'limestone_ashlar',
    marble: 'limestone_honed',
    trim: 'limestone_honed',
    tile: 'limestone_honed',
    cedar: 'timber_soffit',
    wood: 'timber_endgrain',
    bronzeLeaf: 'bronze_patinated',
    gilt: 'bronze_patinated',
    glass: 'glazing_clear',
    soil: 'court_earth',
    slate: 'court_gravel',
    roman: 'limestone_ashlar',
    brick: 'limestone_ashlar',
    sand: 'court_gravel',
    clay: 'court_gravel',
    rock: 'limestone_ashlar',
    andstone: 'limestone_ashlar',
    andvault: 'limestone_ashlar',
    arteson: 'timber_soffit',
    mosaic: 'bronze_patinated',
    paving: 'limestone_honed',
    tierFace: 'limestone_ashlar',
    tierTop: 'limestone_honed',
    floorRome: 'limestone_honed',
    drumRome: 'limestone_ashlar',
    recessRome: 'limestone_ashlar',
    shaftRome: 'limestone_ashlar',
    vaultLower: 'limestone_ashlar',
    vaultUpper: 'limestone_ashlar',
});

export function resolveMaterialKey(key, options = {}) {
    const raw = typeof key === 'string' && key.trim() ? key.trim() : 'limestone_ashlar';
    const canonical = MATERIAL_PALETTE[raw]
        ? raw
        : MATERIAL_ALIASES[raw] || 'limestone_ashlar';
    if (options.clayMode) {
        if (canonical === 'glazing_clear') {
            return options.omitGlazingInClay ? null : 'glazing_clear';
        }
        return 'plain_plaster';
    }
    return canonical;
}

export function toLegacyMaterial(key) {
    const canonical = resolveMaterialKey(key, { clayMode: false });
    return MATERIAL_PALETTE[canonical]?.legacy || 'stone';
}

export function mapBuffersToLegacy(buffers) {
    const grouped = new Map();
    for (const [mat, arr] of Object.entries(buffers || {})) {
        if (!arr || arr.length === 0) continue;
        const legacy = toLegacyMaterial(mat);
        if (!grouped.has(legacy)) grouped.set(legacy, []);
        grouped.get(legacy).push(arr);
    }
    const out = {};
    for (const [legacy, chunks] of grouped.entries()) {
        let total = 0;
        for (const c of chunks) total += c.length;
        const merged = new Float32Array(total);
        let offset = 0;
        for (const c of chunks) {
            merged.set(c, offset);
            offset += c.length;
        }
        out[legacy] = merged;
    }
    return out;
}

// --- 2. Vector & Math Utilities ---

function vecSub(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vecAdd(a, b) {
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vecScale(a, s) {
    return [a[0] * s, a[1] * s, a[2] * s];
}

function vecDot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vecCross(a, b) {
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ];
}

function vecLen(a) {
    return Math.hypot(a[0], a[1], a[2]);
}

function vecNorm(a, fallback = [0, 1, 0]) {
    const l = vecLen(a);
    if (!Number.isFinite(l) || l < 1e-10) return fallback.slice();
    return [a[0] / l, a[1] / l, a[2] / l];
}

function rotatePointY(p, cx, cz, cosY, sinY) {
    const dx = p[0] - cx;
    const dz = p[2] - cz;
    return [cx + dx * cosY + dz * sinY, p[1], cz - dx * sinY + dz * cosY];
}

function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}

function isFiniteVec3(v) {
    return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function computePlanarUV(p, n, grainAxis = null) {
    if (grainAxis) {
        // Align U along member span axis in metres, V orthogonal
        const uAxis = vecNorm(grainAxis, [1, 0, 0]);
        let ref = Math.abs(uAxis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const vAxis = vecNorm(vecCross(n, uAxis), ref);
        return [vecDot(p, uAxis), vecDot(p, vAxis)];
    }
    const ax = Math.abs(n[0]);
    const ay = Math.abs(n[1]);
    const az = Math.abs(n[2]);
    if (ay >= ax && ay >= az) {
        // Horizontal surface (floor/roof/sill/coping): U = X (East), V = Z (South)
        return [p[0], p[2]];
    }
    if (az >= ax) {
        // North/South facing wall: stone courses horizontal along X, vertical along Y
        return [p[0], p[1]];
    }
    // East/West facing wall: stone courses horizontal along Z, vertical along Y
    return [p[2], p[1]];
}

// --- 3. Non-Indexed Mesh Accumulator with Group Tracking ---

class MeshBuilder {
    constructor(options = {}) {
        this.clayMode = Boolean(options.clayMode);
        this.omitGlazingInClay = Boolean(options.omitGlazingInClay);
        this.quality = ['low', 'default', 'high'].includes(options.quality)
            ? options.quality
            : 'default';
        this.buckets = new Map();
        this.meshGroups = [];
        this.treeCanopies = [];
        this.warnings = [];
        this.currentGroup = null;
    }

    _bucket(materialKey) {
        const resolved = resolveMaterialKey(materialKey, {
            clayMode: this.clayMode,
            omitGlazingInClay: this.omitGlazingInClay,
        });
        if (!resolved) return null;
        if (!this.buckets.has(resolved)) {
            this.buckets.set(resolved, {
                material: resolved,
                positions: [],
                normals: [],
                uvs: [],
            });
        }
        return this.buckets.get(resolved);
    }

    beginGroup({ elementId, roomId = 'site', role = 'enclosure', material, name }) {
        const resolved = resolveMaterialKey(material, {
            clayMode: this.clayMode,
            omitGlazingInClay: this.omitGlazingInClay,
        });
        if (!resolved) {
            this.currentGroup = null;
            return null;
        }
        const b = this._bucket(resolved);
        const startVertex = b.positions.length / 3;
        this.currentGroup = {
            name: name || elementId,
            elementId,
            roomId,
            role,
            material: resolved,
            startVertex,
            min: [Infinity, Infinity, Infinity],
            max: [-Infinity, -Infinity, -Infinity],
        };
        return this.currentGroup;
    }

    endGroup() {
        const g = this.currentGroup;
        this.currentGroup = null;
        if (!g) return;
        const b = this.buckets.get(g.material);
        if (!b) return;
        const endVertex = b.positions.length / 3;
        const vertexCount = endVertex - g.startVertex;
        if (vertexCount <= 0) return;
        this.meshGroups.push({
            name: g.name,
            elementId: g.elementId,
            roomId: g.roomId,
            role: g.role,
            material: g.material,
            startVertex: g.startVertex,
            vertexCount,
            triStart: g.startVertex / 3,
            triCount: vertexCount / 3,
            bounds: {
                min: g.min.slice(),
                max: g.max.slice(),
                low: g.min.slice(),
                high: g.max.slice(),
            },
        });
    }

    addTri(materialKey, p0, p1, p2, opts = {}) {
        const b = this._bucket(materialKey);
        if (!b) return false;
        if (!isFiniteVec3(p0) || !isFiniteVec3(p1) || !isFiniteVec3(p2)) {
            this.warnings.push('Skipped triangle with non-finite vertex.');
            return false;
        }
        let v0 = p0;
        let v1 = p1;
        let v2 = p2;
        let e1 = vecSub(v1, v0);
        let e2 = vecSub(v2, v0);
        let cr = vecCross(e1, e2);
        let len = vecLen(cr);
        if (!Number.isFinite(len) || len * 0.5 <= MIN_TRI_AREA) {
            return false;
        }
        let n = [cr[0] / len, cr[1] / len, cr[2] / len];

        let uv0 = opts.uv0 || null;
        let uv1 = opts.uv1 || null;
        let uv2 = opts.uv2 || null;

        if (opts.outward && vecDot(n, opts.outward) < 0) {
            // Flip winding to guarantee outward-facing normal
            const tmpV = v1;
            v1 = v2;
            v2 = tmpV;
            const tmpUV = uv1;
            uv1 = uv2;
            uv2 = tmpUV;
            n = [-n[0], -n[1], -n[2]];
        }

        const grain = opts.grainAxis || null;
        if (!uv0) uv0 = computePlanarUV(v0, n, grain);
        if (!uv1) uv1 = computePlanarUV(v1, n, grain);
        if (!uv2) uv2 = computePlanarUV(v2, n, grain);

        const pos = b.positions;
        const nor = b.normals;
        const uvs = b.uvs;

        pos.push(v0[0], v0[1], v0[2], v1[0], v1[1], v1[2], v2[0], v2[1], v2[2]);
        nor.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
        uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);

        if (this.currentGroup && this.currentGroup.material === b.material) {
            const mn = this.currentGroup.min;
            const mx = this.currentGroup.max;
            for (const v of [v0, v1, v2]) {
                if (v[0] < mn[0]) mn[0] = v[0];
                if (v[1] < mn[1]) mn[1] = v[1];
                if (v[2] < mn[2]) mn[2] = v[2];
                if (v[0] > mx[0]) mx[0] = v[0];
                if (v[1] > mx[1]) mx[1] = v[1];
                if (v[2] > mx[2]) mx[2] = v[2];
            }
        }
        return true;
    }

    addQuad(materialKey, p0, p1, p2, p3, opts = {}) {
        const a = this.addTri(materialKey, p0, p1, p2, {
            outward: opts.outward,
            grainAxis: opts.grainAxis,
            uv0: opts.uv0,
            uv1: opts.uv1,
            uv2: opts.uv2,
        });
        const b = this.addTri(materialKey, p0, p2, p3, {
            outward: opts.outward,
            grainAxis: opts.grainAxis,
            uv0: opts.uv0,
            uv1: opts.uv2,
            uv2: opts.uv3,
        });
        return a || b;
    }

    addMesh(materialKey, solid) {
        const b = this._bucket(materialKey);
        if (!b || !solid) return 0;
        const pos = solid.positions;
        if (!pos || pos.length < 9 || pos.length % 3 !== 0) return 0;
        const norIn = solid.normals && solid.normals.length === pos.length ? solid.normals : null;
        const indices = solid.indices && solid.indices.length >= 3 ? solid.indices : null;
        const vertCount = Math.floor(pos.length / 3);
        const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(pos.length / 9);
        const outPos = b.positions;
        const outNor = b.normals;
        const outUv = b.uvs;
        const groupActive = Boolean(this.currentGroup && this.currentGroup.material === b.material);
        const mn = groupActive ? this.currentGroup.min : null;
        const mx = groupActive ? this.currentGroup.max : null;

        let emitted = 0;
        for (let t = 0; t < triCount; t++) {
            const i0 = indices ? indices[t * 3] : t * 3;
            const i1 = indices ? indices[t * 3 + 1] : t * 3 + 1;
            const i2 = indices ? indices[t * 3 + 2] : t * 3 + 2;
            if (
                i0 < 0 || i0 >= vertCount ||
                i1 < 0 || i1 >= vertCount ||
                i2 < 0 || i2 >= vertCount
            ) {
                continue;
            }
            const o0 = i0 * 3, o1 = i1 * 3, o2 = i2 * 3;
            const p0 = [pos[o0], pos[o0 + 1], pos[o0 + 2]];
            const p1 = [pos[o1], pos[o1 + 1], pos[o1 + 2]];
            const p2 = [pos[o2], pos[o2 + 1], pos[o2 + 2]];
            if (!isFiniteVec3(p0) || !isFiniteVec3(p1) || !isFiniteVec3(p2)) continue;

            const e1 = vecSub(p1, p0);
            const e2 = vecSub(p2, p0);
            const cr = vecCross(e1, e2);
            const len = vecLen(cr);
            if (!Number.isFinite(len) || len * 0.5 <= MIN_TRI_AREA) continue;
            const gN = [cr[0] / len, cr[1] / len, cr[2] / len];

            const resolveNormal = (off) => {
                if (!norIn) return gN;
                const raw = [norIn[off], norIn[off + 1], norIn[off + 2]];
                if (!isFiniteVec3(raw)) return gN;
                const nl = vecLen(raw);
                if (!Number.isFinite(nl) || nl < 1e-8) return gN;
                const unit = [raw[0] / nl, raw[1] / nl, raw[2] / nl];
                // Preserve smooth shading while guaranteeing normals never oppose triangle winding
                return vecDot(gN, unit) < 0.05 ? gN : unit;
            };

            const n0 = resolveNormal(o0);
            const n1 = resolveNormal(o1);
            const n2 = resolveNormal(o2);
            const uv0 = computePlanarUV(p0, n0);
            const uv1 = computePlanarUV(p1, n1);
            const uv2 = computePlanarUV(p2, n2);

            outPos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
            outNor.push(n0[0], n0[1], n0[2], n1[0], n1[1], n1[2], n2[0], n2[1], n2[2]);
            outUv.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);

            if (mn && mx) {
                for (const v of [p0, p1, p2]) {
                    if (v[0] < mn[0]) mn[0] = v[0];
                    if (v[1] < mn[1]) mn[1] = v[1];
                    if (v[2] < mn[2]) mn[2] = v[2];
                    if (v[0] > mx[0]) mx[0] = v[0];
                    if (v[1] > mx[1]) mx[1] = v[1];
                    if (v[2] > mx[2]) mx[2] = v[2];
                }
            }
            emitted++;
        }
        return emitted;
    }

    // Closed axis-aligned or Y-rotated box, with optional chamfered vertical edges.
    addBox(materialKey, cx, yBot, cz, dx, dy, dz, opts = {}) {
        if (!(dx > 1e-4 && dy > 1e-4 && dz > 1e-4)) return;
        const rotY = opts.rotationY || 0;
        const cosY = Math.cos(rotY);
        const sinY = Math.sin(rotY);
        const xform = rotY !== 0 ? (p) => rotatePointY(p, cx, cz, cosY, sinY) : (p) => p;
        const xformN =
            rotY !== 0
                ? (n) => [n[0] * cosY + n[2] * sinY, n[1], -n[0] * sinY + n[2] * cosY]
                : (n) => n;

        const bevel =
            opts.bevel && this.quality !== 'low'
                ? Math.min(opts.bevel, dx * 0.18, dz * 0.18)
                : 0;

        const isTimber =
            materialKey === 'timber_soffit' ||
            materialKey === 'timber_endgrain' ||
            materialKey === 'timber_frame';
        let grainAxis = opts.grainAxis || null;
        if (!grainAxis && isTimber) {
            if (dx >= dy && dx >= dz) grainAxis = xformN([1, 0, 0]);
            else if (dz >= dx && dz >= dy) grainAxis = xformN([0, 0, 1]);
            else grainAxis = [0, 1, 0];
        }

        if (bevel >= 0.005) {
            // 8-vertex chamfered footprint extruded cleanly from yBot to yBot + dy
            const hx = dx * 0.5;
            const hz = dz * 0.5;
            const poly = [
                [cx - hx + bevel, cz + hz],
                [cx + hx - bevel, cz + hz],
                [cx + hx, cz + hz - bevel],
                [cx + hx, cz - hz + bevel],
                [cx + hx - bevel, cz - hz],
                [cx - hx + bevel, cz - hz],
                [cx - hx, cz - hz + bevel],
                [cx - hx, cz + hz - bevel],
            ];
            const pts = rotY !== 0 ? poly.map(([px, pz]) => {
                const r = rotatePointY([px, yBot, pz], cx, cz, cosY, sinY);
                return [r[0], r[2]];
            }) : poly;
            this.addExtrudedPolygon(materialKey, pts, yBot, dy, { grainAxis });
            return;
        }

        const x0 = cx - dx * 0.5;
        const x1 = cx + dx * 0.5;
        const y0 = yBot;
        const y1 = yBot + dy;
        const z0 = cz - dz * 0.5;
        const z1 = cz + dz * 0.5;

        const p000 = xform([x0, y0, z0]);
        const p100 = xform([x1, y0, z0]);
        const p101 = xform([x1, y0, z1]);
        const p001 = xform([x0, y0, z1]);
        const p010 = xform([x0, y1, z0]);
        const p110 = xform([x1, y1, z0]);
        const p111 = xform([x1, y1, z1]);
        const p011 = xform([x0, y1, z1]);

        // +Y top
        this.addQuad(materialKey, p011, p111, p110, p010, { outward: [0, 1, 0], grainAxis });
        // -Y bottom
        this.addQuad(materialKey, p000, p100, p101, p001, { outward: [0, -1, 0], grainAxis });
        // +Z south
        this.addQuad(materialKey, p001, p101, p111, p011, { outward: xformN([0, 0, 1]), grainAxis });
        // -Z north
        this.addQuad(materialKey, p100, p000, p010, p110, { outward: xformN([0, 0, -1]), grainAxis });
        // +X east
        this.addQuad(materialKey, p101, p100, p110, p111, { outward: xformN([1, 0, 0]), grainAxis });
        // -X west
        this.addQuad(materialKey, p000, p001, p011, p010, { outward: xformN([-1, 0, 0]), grainAxis });
    }

    // Closed watertight chamfered architectural prism (8-sided vertical arris chamfers with optional
    // top/bottom crown bevels) so raking sunlight catches crisp 8-14 mm stone specular edges while
    // preserving exact outer bounds across all quality tiers.
    addBeveledBox(materialKey, cx, yBot, cz, dx, dy, dz, bevel = 0.012, opts = {}) {
        if (!(dx > 1e-4 && dy > 1e-4 && dz > 1e-4)) return;
        const rotY = opts.rotationY || 0;
        const cosY = Math.cos(rotY);
        const sinY = Math.sin(rotY);
        const xform = rotY !== 0 ? (p) => rotatePointY(p, cx, cz, cosY, sinY) : (p) => p;
        const xformN =
            rotY !== 0
                ? (n) => [n[0] * cosY + n[2] * sinY, n[1], -n[0] * sinY + n[2] * cosY]
                : (n) => n;

        const isTimber =
            materialKey === 'timber_soffit' ||
            materialKey === 'timber_endgrain' ||
            materialKey === 'timber_frame';
        let grainAxis = opts.grainAxis || null;
        if (!grainAxis && isTimber) {
            if (dx >= dy && dx >= dz) grainAxis = xformN([1, 0, 0]);
            else if (dz >= dx && dz >= dy) grainAxis = xformN([0, 0, 1]);
            else grainAxis = [0, 1, 0];
        }

        if (this.quality === 'low') {
            this.addBox(materialKey, cx, yBot, cz, dx, dy, dz, { rotationY: rotY, bevel: 0, grainAxis });
            return;
        }

        const rawV = Number.isFinite(bevel) ? bevel : 0.012;
        const rawTop = Number.isFinite(opts.topBevel) ? opts.topBevel : 0;
        const rawBot = Number.isFinite(opts.bottomBevel) ? opts.bottomBevel : 0;

        const vBevel = rawV > 0 ? Math.min(rawV, dx * 0.18, dz * 0.18) : 0;
        const topB = rawTop > 0 ? Math.min(rawTop, dx * 0.16, dz * 0.16, dy * 0.18) : 0;
        const botB = rawBot > 0 ? Math.min(rawBot, dx * 0.16, dz * 0.16, dy * 0.18) : 0;

        const hasV = vBevel >= 0.004;
        const hasTop = topB >= 0.004 && dy - topB - (botB >= 0.004 ? botB : 0) > 0.008;
        const hasBot = botB >= 0.004 && dy - botB - (hasTop ? topB : 0) > 0.008;

        if (!hasV && !hasTop && !hasBot) {
            this.addBox(materialKey, cx, yBot, cz, dx, dy, dz, { rotationY: rotY, bevel: 0, grainAxis });
            return;
        }

        const hx = dx * 0.5;
        const hz = dz * 0.5;
        const makeRing = (y, rx, rz, ch) => {
            const pts2 = hasV
                ? [
                      [cx + rx - ch, cz + rz],
                      [cx - rx + ch, cz + rz],
                      [cx - rx, cz + rz - ch],
                      [cx - rx, cz - rz + ch],
                      [cx - rx + ch, cz - rz],
                      [cx + rx - ch, cz - rz],
                      [cx + rx, cz - rz + ch],
                      [cx + rx, cz + rz - ch],
                  ]
                : [
                      [cx + rx, cz + rz],
                      [cx - rx, cz + rz],
                      [cx - rx, cz - rz],
                      [cx + rx, cz - rz],
                  ];
            return pts2.map(([px, pz]) => xform([px, y, pz]));
        };

        const chMain = hasV ? vBevel : 0;
        const chCap = (capB) => (hasV ? Math.max(0.003, Math.min(chMain, (hx - capB) * 0.4, (hz - capB) * 0.4)) : 0);

        const rings = [];
        if (hasBot) {
            rings.push(makeRing(yBot, hx - botB, hz - botB, chCap(botB)));
            rings.push(makeRing(yBot + botB, hx, hz, chMain));
        } else {
            rings.push(makeRing(yBot, hx, hz, chMain));
        }
        if (hasTop) {
            rings.push(makeRing(yBot + dy - topB, hx, hz, chMain));
            rings.push(makeRing(yBot + dy, hx - topB, hz - topB, chCap(topB)));
        } else {
            rings.push(makeRing(yBot + dy, hx, hz, chMain));
        }

        const k = rings[0].length;
        for (let r = 0; r < rings.length - 1; r++) {
            const rA = rings[r];
            const rB = rings[r + 1];
            for (let i = 0; i < k; i++) {
                const j = (i + 1) % k;
                const e = vecSub(rA[j], rA[i]);
                const v = vecSub(rB[i], rA[i]);
                const outN = vecNorm(vecCross(v, e), [0, 1, 0]);
                this.addQuad(materialKey, rA[i], rA[j], rB[j], rB[i], { outward: outN, grainAxis });
            }
        }

        // Convex end caps (watertight fan triangulation)
        const botRing = rings[0];
        const topRing = rings[rings.length - 1];
        for (let i = 1; i + 1 < k; i++) {
            this.addTri(materialKey, botRing[0], botRing[i], botRing[i + 1], { outward: [0, -1, 0], grainAxis });
            this.addTri(materialKey, topRing[0], topRing[i + 1], topRing[i], { outward: [0, 1, 0], grainAxis });
        }
    }

    // Closed sloped box / wedge: flat bottom at yBot, sloped top [yTop0, yTop1] along slopeAxis ('x' or 'z').
    addSlopedBox(materialKey, cx, yBot, cz, dx, dy, dz, slopeY, opts = {}) {
        if (!(dx > 1e-4 && dz > 1e-4)) return;
        const rotY = opts.rotationY || 0;
        const cosY = Math.cos(rotY);
        const sinY = Math.sin(rotY);
        const xform = rotY !== 0 ? (p) => rotatePointY(p, cx, cz, cosY, sinY) : (p) => p;
        const xformN =
            rotY !== 0
                ? (n) => [n[0] * cosY + n[2] * sinY, n[1], -n[0] * sinY + n[2] * cosY]
                : (n) => n;

        const axis = opts.slopeAxis === 'z' || opts.slopeAxis === 'Z' ? 'z' : 'x';
        let yTopA = yBot + Math.max(0.01, dy);
        let yTopB = yTopA;
        if (Array.isArray(slopeY) && slopeY.length >= 2) {
            const [s0, s1] = slopeY;
            if (Number.isFinite(s0) && Number.isFinite(s1)) {
                yTopA = Math.max(yBot, s0);
                yTopB = Math.max(yBot, s1);
            }
        }

        const x0 = cx - dx * 0.5;
        const x1 = cx + dx * 0.5;
        const z0 = cz - dz * 0.5;
        const z1 = cz + dz * 0.5;

        const y00 = axis === 'x' ? yTopA : yTopA;
        const y10 = axis === 'x' ? yTopB : yTopA;
        const y11 = axis === 'x' ? yTopB : yTopB;
        const y01 = axis === 'x' ? yTopA : yTopB;

        const p000 = xform([x0, yBot, z0]);
        const p100 = xform([x1, yBot, z0]);
        const p101 = xform([x1, yBot, z1]);
        const p001 = xform([x0, yBot, z1]);
        const p010 = xform([x0, y00, z0]);
        const p110 = xform([x1, y10, z0]);
        const p111 = xform([x1, y11, z1]);
        const p011 = xform([x0, y01, z1]);

        const topN = vecNorm(vecCross(vecSub(p111, p011), vecSub(p010, p011)), [0, 1, 0]);
        const grainAxis = opts.grainAxis || null;

        this.addQuad(materialKey, p011, p111, p110, p010, { outward: topN, grainAxis });
        this.addQuad(materialKey, p000, p100, p101, p001, { outward: [0, -1, 0], grainAxis });
        this.addQuad(materialKey, p001, p101, p111, p011, { outward: xformN([0, 0, 1]), grainAxis });
        this.addQuad(materialKey, p100, p000, p010, p110, { outward: xformN([0, 0, -1]), grainAxis });
        this.addQuad(materialKey, p101, p100, p110, p111, { outward: xformN([1, 0, 0]), grainAxis });
        this.addQuad(materialKey, p000, p001, p011, p010, { outward: xformN([-1, 0, 0]), grainAxis });
    }

    // Closed oriented rectangular bar / beam / handrail / truss chord from p0 to p1.
    addBeam(materialKey, p0, p1, width, height) {
        const dir = vecSub(p1, p0);
        const len = vecLen(dir);
        if (!(len > 1e-4 && width > 1e-4 && height > 1e-4)) return;
        const axis = vecScale(dir, 1 / len);
        const worldUp = Math.abs(axis[1]) < 0.96 ? [0, 1, 0] : [1, 0, 0];
        const right = vecNorm(vecCross(axis, worldUp));
        const up = vecNorm(vecCross(right, axis));

        const hw = width * 0.5;
        const hh = height * 0.5;
        const corner = (base, rSign, uSign) =>
            vecAdd(vecAdd(base, vecScale(right, rSign * hw)), vecScale(up, uSign * hh));

        const a0 = corner(p0, -1, -1);
        const a1 = corner(p0, 1, -1);
        const a2 = corner(p0, 1, 1);
        const a3 = corner(p0, -1, 1);
        const b0 = corner(p1, -1, -1);
        const b1 = corner(p1, 1, -1);
        const b2 = corner(p1, 1, 1);
        const b3 = corner(p1, -1, 1);

        // Sides
        this.addQuad(materialKey, a3, a2, b2, b3, { outward: up, grainAxis: axis });
        this.addQuad(materialKey, a1, a0, b0, b1, { outward: vecScale(up, -1), grainAxis: axis });
        this.addQuad(materialKey, a2, a1, b1, b2, { outward: right, grainAxis: axis });
        this.addQuad(materialKey, a0, a3, b3, b0, { outward: vecScale(right, -1), grainAxis: axis });
        // End caps
        this.addQuad(materialKey, a0, a1, a2, a3, { outward: vecScale(axis, -1) });
        this.addQuad(materialKey, b1, b0, b3, b2, { outward: axis });
    }

    // Closed vertical cylinder (or tapered frustum when rTop != rBot) with outward normals.
    addCylinder(materialKey, cx, yBot, cz, rBot, height, opts = {}) {
        const rTop = opts.rTop !== undefined ? opts.rTop : rBot;
        if (!(height > 1e-4 && (rBot > 1e-4 || rTop > 1e-4))) return;
        const defaultSegs = this.quality === 'high' ? 20 : this.quality === 'low' ? 8 : 12;
        const segs = Math.max(5, opts.segments || defaultSegs);
        const yTop = yBot + height;

        const botRing = [];
        const topRing = [];
        for (let i = 0; i < segs; i++) {
            const theta = (i / segs) * Math.PI * 2;
            const c = Math.cos(theta);
            const s = Math.sin(theta);
            botRing.push([cx + rBot * c, yBot, cz + rBot * s]);
            topRing.push([cx + rTop * c, yTop, cz + rTop * s]);
        }

        const botCenter = [cx, yBot, cz];
        const topCenter = [cx, yTop, cz];
        const perim = 2 * Math.PI * Math.max(rBot, rTop);

        for (let i = 0; i < segs; i++) {
            const j = (i + 1) % segs;
            const u0 = (i / segs) * perim;
            const u1 = ((i + 1) / segs) * perim;
            const midTheta = ((i + 0.5) / segs) * Math.PI * 2;
            const outN = [Math.cos(midTheta), 0, Math.sin(midTheta)];

            if (rBot > 1e-4 && rTop > 1e-4) {
                this.addQuad(materialKey, botRing[j], botRing[i], topRing[i], topRing[j], {
                    outward: outN,
                    uv0: [u1, yBot],
                    uv1: [u0, yBot],
                    uv2: [u0, yTop],
                    uv3: [u1, yTop],
                });
            } else if (rBot > 1e-4) {
                this.addTri(materialKey, botRing[j], botRing[i], topCenter, { outward: outN });
            }

            if (rTop > 1e-4) {
                this.addTri(materialKey, topCenter, topRing[j], topRing[i], { outward: [0, 1, 0] });
            }
            if (rBot > 1e-4) {
                this.addTri(materialKey, botCenter, botRing[i], botRing[j], { outward: [0, -1, 0] });
            }
        }
    }

    // Closed extruded 2D XZ polygon (supports convex & concave via ear-clipping).
    addExtrudedPolygon(materialKey, pointsXZ, yBot, height, opts = {}) {
        if (!Array.isArray(pointsXZ) || pointsXZ.length < 3 || !(height > 1e-4)) return;
        // Deduplicate consecutive identical points
        const pts = [];
        for (const pt of pointsXZ) {
            const x = Array.isArray(pt) ? pt[0] : pt.x;
            const z = Array.isArray(pt) ? (pt.length === 3 ? pt[2] : pt[1]) : pt.z;
            if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
            const prev = pts[pts.length - 1];
            if (prev && Math.hypot(x - prev[0], z - prev[1]) < 1e-5) continue;
            pts.push([x, z]);
        }
        if (pts.length >= 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-5) {
            pts.pop();
        }
        if (pts.length < 3) return;

        // Signed area in (X, Z): positive means CCW in (X, Z) plane (CW viewed from +Y)
        let area2 = 0;
        for (let i = 0; i < pts.length; i++) {
            const [x0, z0] = pts[i];
            const [x1, z1] = pts[(i + 1) % pts.length];
            area2 += x0 * z1 - x1 * z0;
        }
        if (Math.abs(area2) < 1e-6) return;
        // Ensure standard winding so outward side normals are deterministic
        const poly = area2 > 0 ? pts.slice() : pts.slice().reverse();
        const yTop = yBot + height;
        const grainAxis = opts.grainAxis || null;

        // Side faces: for poly with area2 > 0 in (x, z), outward normal of edge (p_i -> p_j) is (dz, 0, -dx)
        for (let i = 0; i < poly.length; i++) {
            const [x0, z0] = poly[i];
            const [x1, z1] = poly[(i + 1) % poly.length];
            const ex = x1 - x0;
            const ez = z1 - z0;
            const outN = vecNorm([ez, 0, -ex], [1, 0, 0]);
            this.addQuad(
                materialKey,
                [x0, yBot, z0],
                [x1, yBot, z1],
                [x1, yTop, z1],
                [x0, yTop, z0],
                { outward: outN, grainAxis },
            );
        }

        // Cap triangulation via ear-clipping
        const tris = triangulate2D(poly);
        for (const [ia, ib, ic] of tris) {
            const a = poly[ia];
            const b = poly[ib];
            const c = poly[ic];
            this.addTri(materialKey, [a[0], yTop, a[1]], [c[0], yTop, c[1]], [b[0], yTop, b[1]], {
                outward: [0, 1, 0],
                grainAxis,
            });
            this.addTri(materialKey, [a[0], yBot, a[1]], [b[0], yBot, b[1]], [c[0], yBot, c[1]], {
                outward: [0, -1, 0],
                grainAxis,
            });
        }
    }

    finalize() {
        const buffers = {};
        const normals = {};
        const uvs = {};
        const byMaterial = {};
        let totalTriangles = 0;

        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];

        for (const [mat, b] of this.buckets.entries()) {
            if (b.positions.length === 0) continue;
            const pos = new Float32Array(b.positions);
            const nor = new Float32Array(b.normals);
            const uv = new Float32Array(b.uvs);
            buffers[mat] = pos;
            normals[mat] = nor;
            uvs[mat] = uv;
            const tris = pos.length / 9;
            byMaterial[mat] = tris;
            totalTriangles += tris;

            for (let i = 0; i < pos.length; i += 3) {
                const x = pos[i];
                const y = pos[i + 1];
                const z = pos[i + 2];
                if (x < min[0]) min[0] = x;
                if (y < min[1]) min[1] = y;
                if (z < min[2]) min[2] = z;
                if (x > max[0]) max[0] = x;
                if (y > max[1]) max[1] = y;
                if (z > max[2]) max[2] = z;
            }
        }

        if (!Number.isFinite(min[0])) {
            min[0] = min[1] = min[2] = 0;
            max[0] = max[1] = max[2] = 0;
        }

        const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
        return {
            buffers,
            normals,
            uvs,
            meshGroups: this.meshGroups,
            bounds: { min, max, low: min.slice(), high: max.slice(), size },
            stats: {
                totalTriangles,
                byMaterial,
                warnings: this.warnings.slice(),
            },
        };
    }
}

// Ear-clipping triangulation for a simple 2D polygon with positive signed area in (x, z)
function triangulate2D(poly) {
    const n = poly.length;
    if (n < 3) return [];
    if (n === 3) return [[0, 1, 2]];

    const idx = Array.from({ length: n }, (_, i) => i);
    const tris = [];

    const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const inTri = (p, a, b, c) => {
        const c1 = cross2(a, b, p);
        const c2 = cross2(b, c, p);
        const c3 = cross2(c, a, p);
        return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
    };

    let guard = n * n + 16;
    while (idx.length > 3 && guard-- > 0) {
        let clipped = false;
        for (let i = 0; i < idx.length; i++) {
            const prev = idx[(i - 1 + idx.length) % idx.length];
            const curr = idx[i];
            const next = idx[(i + 1) % idx.length];
            const a = poly[prev];
            const b = poly[curr];
            const c = poly[next];
            if (cross2(a, b, c) <= 1e-9) continue;
            let containsOther = false;
            for (let k = 0; k < idx.length; k++) {
                const j = idx[k];
                if (j === prev || j === curr || j === next) continue;
                if (inTri(poly[j], a, b, c)) {
                    containsOther = true;
                    break;
                }
            }
            if (!containsOther) {
                tris.push([prev, curr, next]);
                idx.splice(i, 1);
                clipped = true;
                break;
            }
        }
        if (!clipped) break;
    }
    if (idx.length === 3) {
        tris.push([idx[0], idx[1], idx[2]]);
    } else if (idx.length > 3) {
        // Fallback fan if polygon was nearly collinear
        for (let i = 1; i + 1 < idx.length; i++) {
            tris.push([idx[0], idx[i], idx[i + 1]]);
        }
    }
    return tris;
}

// --- 4. Opening Carving & 3D Architectural Reveal Assembly ---

function resolveElementBox(el) {
    const s = el.solid;
    if (s && isFiniteVec3(s.origin) && isFiniteVec3(s.size)) {
        return {
            cx: s.origin[0],
            yBot: s.origin[1],
            cz: s.origin[2],
            dx: s.size[0],
            dy: s.size[1],
            dz: s.size[2],
            rotationY: s.rotationY || 0,
            shape: s.shape || 'box',
            slopeY: s.slopeY,
            slopeAxis: s.slopeAxis,
        };
    }
    if (el.bounds && isFiniteVec3(el.bounds.low) && isFiniteVec3(el.bounds.high)) {
        const [x0, y0, z0] = el.bounds.low;
        const [x1, y1, z1] = el.bounds.high;
        return {
            cx: (x0 + x1) * 0.5,
            yBot: y0,
            cz: (z0 + z1) * 0.5,
            dx: x1 - x0,
            dy: y1 - y0,
            dz: z1 - z0,
            rotationY: 0,
            shape: 'box',
        };
    }
    return null;
}

function openingBasis(op) {
    const nRaw = isFiniteVec3(op.normal) ? op.normal : [0, 0, 1];
    const isSky = op.kind === 'sky-cut' || Math.abs(nRaw[1]) > 0.85;
    if (isSky) {
        return { isSky: true, N: [0, 1, 0], T: [1, 0, 0], U: [0, 0, 1] };
    }
    const N = vecNorm([nRaw[0], 0, nRaw[2]], [0, 0, 1]);
    const U = [0, 1, 0];
    const T = vecNorm(vecCross(U, N), [1, 0, 0]);
    return { isSky: false, N, T, U };
}

function emitOrientedBox(mb, mat, center, T, U, N, sizeT, sizeU, sizeN, opts = {}) {
    if (!(sizeT > 1e-4 && sizeU > 1e-4 && sizeN > 1e-4)) return;
    const ht = sizeT * 0.5;
    const hu = sizeU * 0.5;
    const hn = sizeN * 0.5;
    const pt = (st, su, sn) => [
        center[0] + T[0] * (st * ht) + U[0] * (su * hu) + N[0] * (sn * hn),
        center[1] + T[1] * (st * ht) + U[1] * (su * hu) + N[1] * (sn * hn),
        center[2] + T[2] * (st * ht) + U[2] * (su * hu) + N[2] * (sn * hn),
    ];

    const p000 = pt(-1, -1, -1);
    const p100 = pt(1, -1, -1);
    const p101 = pt(1, -1, 1);
    const p001 = pt(-1, -1, 1);
    const p010 = pt(-1, 1, -1);
    const p110 = pt(1, 1, -1);
    const p111 = pt(1, 1, 1);
    const p011 = pt(-1, 1, 1);

    const grainAxis = opts.grainAxis || null;
    mb.addQuad(mat, p011, p111, p110, p010, { outward: U, grainAxis });
    mb.addQuad(mat, p000, p100, p101, p001, { outward: vecScale(U, -1), grainAxis });
    mb.addQuad(mat, p001, p101, p111, p011, { outward: N, grainAxis });
    mb.addQuad(mat, p100, p000, p010, p110, { outward: vecScale(N, -1), grainAxis });
    mb.addQuad(mat, p101, p100, p110, p111, { outward: T, grainAxis });
    mb.addQuad(mat, p000, p001, p011, p010, { outward: vecScale(T, -1), grainAxis });
}

// Closed watertight oriented prism with chamfered horizontal arris edges (8-12 mm) and optional
// recessed underside water-drip groove (throating) for window sills, lintels, copings, and steps.
function emitBeveledOrientedBox(mb, mat, center, T, U, N, sizeT, sizeU, sizeN, opts = {}) {
    if (!(sizeT > 1e-4 && sizeU > 1e-4 && sizeN > 1e-4)) return;
    if (mb.quality === 'low') {
        emitOrientedBox(mb, mat, center, T, U, N, sizeT, sizeU, sizeN, opts);
        return;
    }

    const rawB = Number.isFinite(opts.bevel) ? opts.bevel : 0.010;
    const b = Math.min(rawB, sizeU * 0.26, sizeN * 0.18);
    const bTopFront = opts.bevelTopFront !== false && b >= 0.004 ? b : 0;
    const bTopBack = opts.bevelTopBack === true && b >= 0.004 ? b : 0;
    const bBotFront = opts.bevelBotFront === true && b >= 0.004 ? b : 0;
    const wantDrip = Boolean(opts.dripGroove) && sizeU >= 0.045 && sizeN >= 0.14;

    if (bTopFront === 0 && bTopBack === 0 && bBotFront === 0 && !wantDrip) {
        emitOrientedBox(mb, mat, center, T, U, N, sizeT, sizeU, sizeN, opts);
        return;
    }

    const ht = sizeT * 0.5;
    const hu = sizeU * 0.5;
    const hn = sizeN * 0.5;

    // Build CCW 2D cross-section polygon in (n, u) coordinates
    const rawPoly = [];
    rawPoly.push([-hn, -hu]);

    if (wantDrip) {
        const dripOff = Math.min(0.024, sizeN * 0.16);
        const dripW = 0.012;
        const dripH = Math.min(0.008, sizeU * 0.18);
        const nLeft = hn - dripOff - dripW;
        const nRight = hn - dripOff;
        if (nLeft > -hn + 0.02 && nRight < hn - bBotFront - 0.004 && dripH >= 0.004) {
            rawPoly.push([nLeft, -hu]);
            rawPoly.push([nLeft, -hu + dripH]);
            rawPoly.push([nRight, -hu + dripH]);
            rawPoly.push([nRight, -hu]);
        }
    }

    if (bBotFront > 0) {
        rawPoly.push([hn - bBotFront, -hu]);
        rawPoly.push([hn, -hu + bBotFront]);
    } else {
        rawPoly.push([hn, -hu]);
    }

    if (bTopFront > 0) {
        rawPoly.push([hn, hu - bTopFront]);
        rawPoly.push([hn - bTopFront, hu]);
    } else {
        rawPoly.push([hn, hu]);
    }

    if (bTopBack > 0) {
        rawPoly.push([-hn + bTopBack, hu]);
        rawPoly.push([-hn, hu - bTopBack]);
    } else {
        rawPoly.push([-hn, hu]);
    }

    // Deduplicate adjacent identical vertices
    const poly = [];
    for (const p of rawPoly) {
        const prev = poly[poly.length - 1];
        if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-5) {
            poly.push(p);
        }
    }
    if (poly.length >= 2 && Math.hypot(poly[0][0] - poly[poly.length - 1][0], poly[0][1] - poly[poly.length - 1][1]) < 1e-5) {
        poly.pop();
    }
    if (poly.length < 3) {
        emitOrientedBox(mb, mat, center, T, U, N, sizeT, sizeU, sizeN, opts);
        return;
    }

    const pt = (t, n, u) => [
        center[0] + T[0] * t + N[0] * n + U[0] * u,
        center[1] + T[1] * t + N[1] * n + U[1] * u,
        center[2] + T[2] * t + N[2] * n + U[2] * u,
    ];
    const grainAxis = opts.grainAxis || null;

    // Swept side faces along T
    for (let i = 0; i < poly.length; i++) {
        const [n0, u0] = poly[i];
        const [n1, u1] = poly[(i + 1) % poly.length];
        const dn = n1 - n0;
        const du = u1 - u0;
        // Outward normal for CCW (n, u) edge (dn, du) is (+du, -dn) in (N, U)
        const outN = vecNorm(vecAdd(vecScale(N, du), vecScale(U, -dn)), N);
        mb.addQuad(
            mat,
            pt(-ht, n0, u0),
            pt(ht, n0, u0),
            pt(ht, n1, u1),
            pt(-ht, n1, u1),
            { outward: outN, grainAxis },
        );
    }

    // Triangulated end caps at +ht and -ht
    const tris = triangulate2D(poly);
    const negT = vecScale(T, -1);
    for (const [ia, ib, ic] of tris) {
        const a = poly[ia];
        const bPt = poly[ib];
        const c = poly[ic];
        mb.addTri(mat, pt(ht, a[0], a[1]), pt(ht, bPt[0], bPt[1]), pt(ht, c[0], c[1]), {
            outward: T,
            grainAxis,
        });
        mb.addTri(mat, pt(-ht, a[0], a[1]), pt(-ht, c[0], c[1]), pt(-ht, bPt[0], bPt[1]), {
            outward: negT,
            grainAxis,
        });
    }
}

const SHADOW_GAP_HEIGHT_M = 0.016;
const SHADOW_GAP_INSET_M = 0.014;
const SHADOW_GAP_END_INSET_M = 0.0;

// Emits a recessed 16 mm dark patinated-bronze architectural shadow-gap plinth strip beneath
// a floor-bearing interior wall segment (strictly inset within the wall's footprint).
function emitWallShadowGapStrips(mb, el, roomId, strips, rotationY = 0) {
    if (!strips || strips.length === 0) return;
    mb.beginGroup({
        elementId: el.id,
        roomId,
        role: 'shadow-gap-plinth',
        material: 'bronze_patinated',
        name: `${el.id}-shadow-gap`,
    });
    for (const st of strips) {
        mb.addBox('bronze_patinated', st.cx, st.yBot, st.cz, st.dx, st.dy, st.dz, {
            rotationY,
            bevel: 0,
        });
    }
    mb.endGroup();
}

// Carves openings out of an axis-aligned wall box if any openings overlap its interior.
// Returns true if the wall was carved & emitted; false if caller should emit normally.
function tryEmitCarvedWall(mb, el, box, hostOpenings, shadowGapStrips = null) {
    if (!hostOpenings || hostOpenings.length === 0) return false;
    if (box.shape !== 'box' || Math.abs(box.rotationY) > 1e-4) return false;

    const alongX = box.dx >= box.dz;
    const wallMinA = alongX ? box.cx - box.dx * 0.5 : box.cz - box.dz * 0.5;
    const wallMaxA = alongX ? box.cx + box.dx * 0.5 : box.cz + box.dz * 0.5;
    const wallThickCenter = alongX ? box.cz : box.cx;
    const wallThick = alongX ? box.dz : box.dx;
    const wallY0 = box.yBot;
    const wallY1 = box.yBot + box.dy;

    // Filter to openings whose center genuinely overlaps this wall box
    const overlapping = [];
    for (const op of hostOpenings) {
        if (!isFiniteVec3(op.center) || !(op.width > 0.05 && op.height > 0.05)) continue;
        const { isSky } = openingBasis(op);
        if (isSky) continue;
        const opA = alongX ? op.center[0] : op.center[2];
        const opThick = alongX ? op.center[2] : op.center[0];
        const opY0 = Number.isFinite(op.sillY) ? op.sillY : op.center[1] - op.height * 0.5;
        const opY1 = opY0 + op.height;
        const a0 = Math.max(wallMinA, opA - op.width * 0.5);
        const a1 = Math.min(wallMaxA, opA + op.width * 0.5);
        if (a1 - a0 < 0.04) continue;
        if (Math.abs(opThick - wallThickCenter) > wallThick * 0.85 + 0.35) continue;
        if (opY1 <= wallY0 + 0.02 || opY0 >= wallY1 - 0.02) continue;
        overlapping.push({ a0, a1, y0: Math.max(wallY0, opY0), y1: Math.min(wallY1, opY1) });
    }

    if (overlapping.length === 0) return false;

    overlapping.sort((u, v) => u.a0 - v.a0);
    const mat = el.material || 'limestone_ashlar';
    const canonicalMat = resolveMaterialKey(mat);
    const bevel = canonicalMat === 'limestone_ashlar' || canonicalMat === 'limestone_honed' ? 0.012 : 0;

    const emitSeg = (a0, a1, y0, y1) => {
        const span = a1 - a0;
        let segY0 = y0;
        let h = y1 - y0;
        if (span < 0.02 || h < 0.02) return;
        const midA = (a0 + a1) * 0.5;
        if (
            shadowGapStrips &&
            Math.abs(y0 - wallY0) < 1e-4 &&
            span >= 0.35 &&
            h > SHADOW_GAP_HEIGHT_M + 0.15 &&
            wallThick > SHADOW_GAP_INSET_M * 2 + 0.04
        ) {
            const stripSpan = Math.max(0.08, span - SHADOW_GAP_END_INSET_M * 2);
            const stripThick = wallThick - SHADOW_GAP_INSET_M * 2;
            shadowGapStrips.push(
                alongX
                    ? { cx: midA, yBot: wallY0, cz: wallThickCenter, dx: stripSpan, dy: SHADOW_GAP_HEIGHT_M, dz: stripThick }
                    : { cx: wallThickCenter, yBot: wallY0, cz: midA, dx: stripThick, dy: SHADOW_GAP_HEIGHT_M, dz: stripSpan },
            );
            segY0 = wallY0 + SHADOW_GAP_HEIGHT_M;
            h = y1 - segY0;
        }
        if (alongX) {
            mb.addBox(mat, midA, segY0, wallThickCenter, span, h, wallThick, { bevel });
        } else {
            mb.addBox(mat, wallThickCenter, segY0, midA, wallThick, h, span, { bevel });
        }
    };

    let cursor = wallMinA;
    for (const cut of overlapping) {
        if (cut.a0 > cursor + 0.02) {
            emitSeg(cursor, cut.a0, wallY0, wallY1);
        }
        // Sill wall below opening
        if (cut.y0 > wallY0 + 0.02) {
            emitSeg(Math.max(cursor, cut.a0), cut.a1, wallY0, cut.y0);
        }
        // Lintel wall above opening
        if (cut.y1 < wallY1 - 0.02) {
            emitSeg(Math.max(cursor, cut.a0), cut.a1, cut.y1, wallY1);
        }
        cursor = Math.max(cursor, cut.a1);
    }
    if (wallMaxA > cursor + 0.02) {
        emitSeg(cursor, wallMaxA, wallY0, wallY1);
    }
    return true;
}

// Emits 3D architectural detailing for an opening: beveled jambs, sloped sill + bronze drip (J-04),
// recessed glazing + bronze mullions, acoustic screen blades, or recessed sealed-reveal stone infill.
function emitOpeningDetail(mb, op, roomId) {
    if (!isFiniteVec3(op.center) || !(op.width > 0.05 && op.height > 0.05)) return;
    const { isSky, N, T, U } = openingBasis(op);
    if (isSky) {
        // Sky cut: bronze perimeter drip flashing curb
        const curbT = 0.06;
        const curbH = 0.09;
        mb.beginGroup({
            elementId: op.id,
            roomId,
            role: 'opening-frame',
            material: 'bronze_patinated',
            name: `${op.id}-curb`,
        });
        const cx = op.center[0];
        const cy = op.center[1];
        const cz = op.center[2];
        const w = op.width;
        const d = op.height;
        mb.addBox('bronze_patinated', cx, cy, cz - d * 0.5, w, curbH, curbT);
        mb.addBox('bronze_patinated', cx, cy, cz + d * 0.5, w, curbH, curbT);
        mb.addBox('bronze_patinated', cx - w * 0.5, cy, cz, curbT, curbH, d);
        mb.addBox('bronze_patinated', cx + w * 0.5, cy, cz, curbT, curbH, d);
        mb.endGroup();
        return;
    }

    const w = op.width;
    const h = op.height;
    const sillY = Number.isFinite(op.sillY) ? op.sillY : op.center[1] - h * 0.5;
    const headY = sillY + h;
    const midY = (sillY + headY) * 0.5;
    const D = Math.max(0.24, Number.isFinite(op.revealDepth) ? op.revealDepth : 0.45);
    const center = [op.center[0], midY, op.center[2]];

    // 1. Sealed reveal: coursed limestone infill set back 0.12 m from interior face (shadow ghost!)
    if (op.sealed) {
        const inset = 0.12;
        const infillDepth = Math.max(0.16, D - inset);
        const shiftN = -inset * 0.5; // recessed from inner face (+N or -N)
        const infillCenter = vecAdd(center, vecScale(N, shiftN));
        mb.beginGroup({
            elementId: op.id,
            roomId,
            role: 'sealed-reveal',
            material: 'limestone_ashlar',
            name: `${op.id}-sealed-infill`,
        });
        emitOrientedBox(mb, 'limestone_ashlar', infillCenter, T, U, N, w - 0.01, h - 0.01, infillDepth);
        mb.endGroup();
    }

    // 2. Honed limestone sloped sill + bronze drip flashing (J-04) for window/aperture openings
    const OPEN_PASSAGE_KINDS = new Set([
        'doorway',
        'passage',
        'portal',
        'low-cut',
        'return-cut',
        'through-cut',
    ]);
    const isDoorway = OPEN_PASSAGE_KINDS.has(op.kind) || sillY <= 0.05;
    if (!isDoorway) {
        const sillH = 0.075;
        const overhang = 0.036;
        const sillD = D + overhang * 2;
        const sillCenter = [op.center[0], sillY - sillH * 0.5 + 0.015, op.center[2]];
        mb.beginGroup({
            elementId: op.id,
            roomId,
            role: 'sill',
            material: 'limestone_honed',
            name: `${op.id}-sill`,
        });
        emitBeveledOrientedBox(mb, 'limestone_honed', sillCenter, T, U, N, w + 0.072, sillH, sillD, {
            bevel: 0.010,
            bevelTopFront: true,
            bevelTopBack: true,
            bevelBotFront: true,
            dripGroove: true,
        });
        mb.endGroup();

        // Recessed bronze drip flashing beneath outer sill lip
        const dripCenter = vecAdd([op.center[0], sillY - sillH + 0.006, op.center[2]], vecScale(N, D * 0.5 + overhang * 0.5));
        mb.beginGroup({
            elementId: op.id,
            roomId,
            role: 'sill-drip',
            material: 'bronze_patinated',
            name: `${op.id}-drip`,
        });
        emitOrientedBox(mb, 'bronze_patinated', dripCenter, T, U, N, w + 0.064, 0.014, 0.022);
        mb.endGroup();
    }

    // 3. Crisp stone reveal jamb linings (inset 4 mm from carved wall faces to prevent coplanar overlap)
    if (mb.quality !== 'low') {
        const jambW = 0.03;
        const jambClear = 0.004;
        const jambH = Math.max(0.05, h - jambClear * 2);
        const jambD = Math.max(0.08, D - 0.028);
        mb.beginGroup({
            elementId: op.id,
            roomId,
            role: 'reveal-jamb',
            material: 'limestone_honed',
            name: `${op.id}-jambs`,
        });
        for (const side of [-1, 1]) {
            const jCenter = vecAdd(center, vecScale(T, side * (w * 0.5 - jambW * 0.5 - jambClear)));
            emitOrientedBox(mb, 'limestone_honed', jCenter, T, U, N, jambW, jambH, jambD);
        }
        // Head soffit / lintel reveal lining with crisp 8 mm front-bottom arris chamfer
        const headCenter = [op.center[0], headY - 0.015 - jambClear, op.center[2]];
        emitBeveledOrientedBox(
            mb,
            'limestone_honed',
            headCenter,
            T,
            U,
            N,
            Math.max(0.05, w - (jambW + jambClear) * 2),
            0.03,
            jambD,
            { bevel: 0.008, bevelTopFront: false, bevelTopBack: false, bevelBotFront: true },
        );
        mb.endGroup();
    }

    // 4. Acoustic screen vertical limestone-and-bronze fins
    if (op.kind === 'acoustic-screen' && !op.sealed) {
        const openFrac = clamp(Number.isFinite(op.openFraction) ? op.openFraction : 0.34, 0.15, 0.8);
        const pitch = 0.18;
        const count = Math.max(2, Math.floor(w / pitch));
        const bladeW = Math.max(0.025, (w / count) * (1 - openFrac));
        const bladeD = Math.min(D * 0.72, 0.28);

        mb.beginGroup({
            elementId: op.id,
            roomId,
            role: 'acoustic-screen',
            material: 'limestone_honed',
            name: `${op.id}-fins`,
        });
        for (let i = 0; i < count; i++) {
            const offsetT = -w * 0.5 + ((i + 0.5) / count) * w;
            const bCenter = vecAdd(center, vecScale(T, offsetT));
            emitOrientedBox(mb, 'limestone_honed', bCenter, T, U, N, bladeW, h - 0.08, bladeD);
        }
        mb.endGroup();

        // Top & bottom bronze carrier rails
        mb.beginGroup({
            elementId: op.id,
            roomId,
            role: 'acoustic-screen-frame',
            material: 'bronze_patinated',
            name: `${op.id}-rails`,
        });
        emitOrientedBox(mb, 'bronze_patinated', [op.center[0], sillY + 0.03, op.center[2]], T, U, N, w, 0.04, 0.06);
        emitOrientedBox(mb, 'bronze_patinated', [op.center[0], headY - 0.03, op.center[2]], T, U, N, w, 0.04, 0.06);
        mb.endGroup();
        return;
    }

    // 5. Recessed clear glazing + thin patinated bronze frame & mullions
    // NEVER emit glazing or cross-mullions inside open walkable doorways/passages/portals/low-cuts!
    if (op.glazed === true && !op.sealed && !OPEN_PASSAGE_KINDS.has(op.kind)) {
        const inset = clamp(Number.isFinite(op.glazingInset) ? op.glazingInset : 0.22, 0.08, D - 0.06);
        const frameN = D * 0.5 - inset;
        const frameCenter = vecAdd(center, vecScale(N, frameN));
        const frameT = 0.044;
        const frameD = 0.064;
        const clear = 0.038; // clear of jamb lining (30 mm + 4 mm + 4 mm)

        mb.beginGroup({
            elementId: op.id,
            roomId,
            role: 'glazing-frame',
            material: 'bronze_patinated',
            name: `${op.id}-frame`,
        });
        const innerW = Math.max(0.08, w - clear * 2);
        const innerH = Math.max(0.08, h - clear * 2);
        // Perimeter bronze frame (left, right, bottom, top)
        for (const side of [-1, 1]) {
            emitOrientedBox(
                mb,
                'bronze_patinated',
                vecAdd(frameCenter, vecScale(T, side * (innerW * 0.5 - frameT * 0.5))),
                T,
                U,
                N,
                frameT,
                innerH,
                frameD,
            );
        }
        emitOrientedBox(
            mb,
            'bronze_patinated',
            vecAdd([op.center[0], sillY + clear + frameT * 0.5, op.center[2]], vecScale(N, frameN)),
            T,
            U,
            N,
            Math.max(0.04, innerW - frameT * 2),
            frameT,
            frameD,
        );
        emitOrientedBox(
            mb,
            'bronze_patinated',
            vecAdd([op.center[0], headY - clear - frameT * 0.5, op.center[2]], vecScale(N, frameN)),
            T,
            U,
            N,
            Math.max(0.04, innerW - frameT * 2),
            frameT,
            frameD,
        );
        // Intermediate vertical bronze mullions + horizontal transoms for wide glazed apertures (>= 1.4 m)
        if (w >= 1.4) {
            const spans = Math.max(2, Math.round(w / 1.2));
            const mullionH = Math.max(0.04, innerH - frameT * 2 - 0.004);
            const mullionD = Math.min(D - 0.04, frameD * 1.25);
            for (let i = 1; i < spans; i++) {
                const offT = -innerW * 0.5 + (i / spans) * innerW;
                emitOrientedBox(
                    mb,
                    'bronze_patinated',
                    vecAdd(frameCenter, vecScale(T, offT)),
                    T,
                    U,
                    N,
                    0.036,
                    mullionH,
                    mullionD,
                );
            }
            // Crisp horizontal bronze transom bar(s) on tall wide glazed openings
            if (mb.quality !== 'low' && innerH >= 1.35) {
                const transomFracs = innerH >= 2.6 ? [0.36, 0.72] : [0.66];
                const transomW = Math.max(0.04, innerW - frameT * 2 - 0.004);
                const transomD = Math.min(D - 0.05, frameD * 1.05);
                for (const frac of transomFracs) {
                    const transomY = sillY + clear + frameT + (innerH - frameT * 2) * frac;
                    emitOrientedBox(
                        mb,
                        'bronze_patinated',
                        vecAdd([op.center[0], transomY, op.center[2]], vecScale(N, frameN)),
                        T,
                        U,
                        N,
                        transomW,
                        0.034,
                        transomD,
                    );
                }
            }
        }
        mb.endGroup();

        // Clear glazing pane (closed 16 mm slab so normals are valid on both faces)
        mb.beginGroup({
            elementId: op.id,
            roomId,
            role: 'glazing',
            material: 'glazing_clear',
            name: `${op.id}-glazing`,
        });
        emitOrientedBox(
            mb,
            'glazing_clear',
            frameCenter,
            T,
            U,
            N,
            Math.max(0.04, innerW - frameT * 2 - 0.004),
            Math.max(0.04, innerH - frameT * 2 - 0.004),
            0.016,
        );
        mb.endGroup();
    } else if (op.kind === 'doorway' && !op.sealed) {
        // Open doorway: crisp dark patinated bronze jamb edge inlay strips ONLY (100% unobstructed walk-through!)
        const frameT = 0.026;
        const frameD = 0.068;
        const clear = 0.038;
        const doorH = Math.max(0.1, h - clear - 0.008);
        const doorMidY = sillY + 0.006 + doorH * 0.5;
        mb.beginGroup({
            elementId: op.id,
            roomId,
            role: 'door-frame',
            material: 'bronze_patinated',
            name: `${op.id}-doorframe`,
        });
        for (const side of [-1, 1]) {
            emitOrientedBox(
                mb,
                'bronze_patinated',
                vecAdd([op.center[0], doorMidY, op.center[2]], vecScale(T, side * (w * 0.5 - clear - frameT * 0.5))),
                T,
                U,
                N,
                frameT,
                doorH,
                frameD,
            );
        }
        emitOrientedBox(
            mb,
            'bronze_patinated',
            [op.center[0], headY - clear - frameT * 0.5, op.center[2]],
            T,
            U,
            N,
            Math.max(0.08, w - (clear + frameT) * 2),
            frameT,
            frameD,
        );
        mb.endGroup();
    }
}

// --- 5. Timber Soffit Coffer Battens & Acoustic Slat Detailing ---

function emitTimberSoffitAssembly(mb, el, box) {
    if (mb.quality === 'low') return;
    const isHorizontalSoffit = box.dy < Math.min(box.dx, box.dz) * 0.45 && box.dx > 1.2 && box.dz > 1.2;
    if (!isHorizontalSoffit) return;

    // Coffered timber battens suspended cleanly beneath soffit (0.06 x 0.11 m) with perimeter shadow gap
    const spanAlongX = box.dx >= box.dz;
    const runLen = spanAlongX ? box.dx : box.dz;
    const crossLen = spanAlongX ? box.dz : box.dx;
    const shadowGap = 0.05;
    const pitch = mb.quality === 'high' ? 0.45 : 0.72;
    const count = Math.min(28, Math.max(2, Math.floor((runLen - shadowGap * 2) / pitch)));
    const battenW = 0.055;
    const battenH = 0.1;
    const battenLen = Math.max(0.2, crossLen - shadowGap * 2);
    // Embed top 4 mm inside roof slab so top face is never coplanar with soffit underside
    const yBot = box.yBot - battenH;
    const embedH = battenH + 0.004;

    mb.beginGroup({
        elementId: el.id,
        roomId: el.roomId || 'site',
        role: 'soffit-coffers',
        material: 'timber_endgrain',
        name: `${el.id}-coffers`,
    });
    for (let i = 0; i < count; i++) {
        const frac = (i + 0.5) / count - 0.5;
        const offset = frac * (runLen - shadowGap * 2);
        if (spanAlongX) {
            mb.addBox('timber_endgrain', box.cx + offset, yBot, box.cz, battenW, embedH, battenLen, {
                rotationY: box.rotationY,
            });
        } else {
            mb.addBox('timber_endgrain', box.cx, yBot, box.cz + offset, battenLen, embedH, battenW, {
                rotationY: box.rotationY,
            });
        }
    }
    mb.endGroup();
}

function emitTimberSlatWall(mb, el, box) {
    const openFrac = clamp(el.openFraction || 0.28, 0.12, 0.75);
    const alongX = box.dx >= box.dz;
    const runLen = alongX ? box.dx : box.dz;
    const thick = alongX ? box.dz : box.dx;
    const pitch = mb.quality === 'low' ? 0.36 : 0.22;
    const count = Math.min(48, Math.max(3, Math.floor(runLen / pitch)));
    const slatW = Math.max(0.025, (runLen / count) * (1 - openFrac));
    const slatD = Math.max(0.05, thick * 0.7);

    mb.beginGroup({
        elementId: el.id,
        roomId: el.roomId || 'site',
        role: 'acoustic-slats',
        material: el.material || 'timber_endgrain',
        name: `${el.id}-slats`,
    });
    for (let i = 0; i < count; i++) {
        const off = -runLen * 0.5 + ((i + 0.5) / count) * runLen;
        if (alongX) {
            mb.addBox('timber_endgrain', box.cx + off, box.yBot, box.cz, slatW, box.dy, slatD, {
                rotationY: box.rotationY,
            });
        } else {
            mb.addBox('timber_endgrain', box.cx, box.yBot, box.cz + off, slatD, box.dy, slatW, {
                rotationY: box.rotationY,
            });
        }
    }
    mb.endGroup();
}

// --- 6. Modeled 3D Tectonic Joints (J-01 through J-08, Spec Section 6.2) ---

function mm(dims, key, fallbackMm) {
    const v = dims && Number.isFinite(dims[key]) ? dims[key] : fallbackMm;
    return v * 0.001;
}

function jointBasis(orientation) {
    const raw = isFiniteVec3(orientation) ? orientation : [0, 0, 1];
    const N = vecNorm([raw[0], 0, raw[2]], [0, 0, 1]);
    const U = [0, 1, 0];
    const T = vecNorm(vecCross(U, N), [1, 0, 0]);
    return { T, U, N };
}

function emitJoint(mb, jt) {
    if (!isFiniteVec3(jt.position)) return false;
    const pos = jt.position;
    const { T, U, N } = jointBasis(jt.orientation);
    const d = jt.dimensionsMm || {};
    const code = String(jt.code || '').toUpperCase();
    const roomId = jt.roomId || 'joint';

    if (code === 'J-01') {
        // Bronze-to-stone floor threshold bar + recessed stone mat well curbs.
        // Note: proposals may pass bar depth (120 mm) as `width` — disambiguate cleanly.
        const rawW = Number.isFinite(d.width) ? d.width : null;
        const barSpan = Number.isFinite(d.span)
            ? mm(d, 'span', 1800)
            : Number.isFinite(d.length)
              ? mm(d, 'length', 1800)
              : rawW && rawW >= 500
                ? rawW * 0.001
                : 1.8;
        const barDepth = Number.isFinite(d.depth)
            ? mm(d, 'depth', 120)
            : rawW && rawW < 500
              ? rawW * 0.001
              : 0.12;
        const barH = mm(d, 'proud', Number.isFinite(d.proudHeight) ? d.proudHeight : 15);

        // Lift 3 mm above floor datum so bottom face never coplanar-fights with slab
        const baseY = pos[1] + 0.003;
        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J01', material: 'bronze_patinated', name: `${jt.id}-bronze` });
        emitOrientedBox(mb, 'bronze_patinated', [pos[0], baseY + barH * 0.5, pos[2]], T, U, N, barSpan, barH, barDepth);
        // Only emit vertical jamb edge inlay strips when explicitly requested AND strictly at jamb edges
        if (Number.isFinite(d.edgeHeight) && d.edgeHeight > 0 && barSpan >= 0.9) {
            const edgeH = d.edgeHeight * 0.001;
            for (const side of [-1, 1]) {
                const stripCenter = vecAdd([pos[0], baseY + edgeH * 0.5, pos[2]], vecScale(T, side * (barSpan * 0.5 - 0.014)));
                emitOrientedBox(mb, 'bronze_patinated', stripCenter, T, U, N, 0.024, edgeH, barDepth * 0.55);
            }
        }
        mb.endGroup();

        // Recessed stone mat-well border strips flanking the bronze threshold
        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J01-well', material: 'limestone_honed', name: `${jt.id}-well` });
        for (const side of [-1, 1]) {
            const curbCenter = vecAdd([pos[0], baseY + 0.004, pos[2]], vecScale(N, side * (barDepth * 0.5 + 0.056)));
            emitOrientedBox(mb, 'limestone_honed', curbCenter, T, U, N, barSpan + 0.14, 0.01, 0.088);
        }
        mb.endGroup();
        return true;
    }

    if (code === 'J-02') {
        // Timber soffit-to-pier seat: 40 mm recessed stone shadow collar + 20 mm bronze bearing plate
        const collarW = mm(d, 'width', 540);
        const collarD = mm(d, 'depth', 540);
        const collarH = mm(d, 'collarHeight', 40);
        const plateH = mm(d, 'plateHeight', 20);

        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J02-collar', material: 'limestone_honed', name: `${jt.id}-collar` });
        emitOrientedBox(mb, 'limestone_honed', [pos[0], pos[1] - collarH * 0.5, pos[2]], T, U, N, collarW, collarH, collarD);
        mb.endGroup();

        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J02-plate', material: 'bronze_patinated', name: `${jt.id}-plate` });
        emitOrientedBox(mb, 'bronze_patinated', [pos[0], pos[1] + plateH * 0.5, pos[2]], T, U, N, collarW * 0.86, plateH, collarD * 0.86);
        mb.endGroup();
        return true;
    }

    if (code === 'J-03') {
        // Corner masonry return / miter quoin block
        const w = mm(d, 'thickness', 450);
        const h = mm(d, 'height', 3100);
        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J03', material: 'limestone_ashlar', name: `${jt.id}-quoin` });
        emitOrientedBox(mb, 'limestone_ashlar', [pos[0], pos[1] + h * 0.5, pos[2]], T, U, N, w, h, w);
        mb.endGroup();
        return true;
    }

    if (code === 'J-04') {
        // Sill drain & recessed glazing stop OR roof parapet coping/gutter/scupper
        const width = mm(d, 'width', 925);
        const depth = mm(d, 'depth', 650);
        const overhang = mm(d, 'overhang', 30);
        const sillH = mm(d, 'height', 80);

        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J04-sill', material: 'limestone_honed', name: `${jt.id}-sill` });
        emitBeveledOrientedBox(mb, 'limestone_honed', [pos[0], pos[1], pos[2]], T, U, N, width + 0.08, sillH, depth + overhang * 2, {
            bevel: 0.010,
            bevelTopFront: true,
            bevelTopBack: true,
            bevelBotFront: true,
            dripGroove: true,
        });
        mb.endGroup();

        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J04-bronze', material: 'bronze_patinated', name: `${jt.id}-drip` });
        const dripPos = vecAdd([pos[0], pos[1] - sillH * 0.5 - 0.006, pos[2]], vecScale(N, depth * 0.5 + overhang * 0.5));
        emitOrientedBox(mb, 'bronze_patinated', dripPos, T, U, N, width + 0.06, 0.014, 0.024);
        const stopPos = vecAdd([pos[0], pos[1] + sillH * 0.5 + 0.03, pos[2]], vecScale(N, depth * 0.5 - 0.22));
        emitOrientedBox(mb, 'bronze_patinated', stopPos, T, U, N, width, 0.06, 0.05);
        mb.endGroup();
        return true;
    }

    if (code === 'J-05') {
        // Patinated bronze handrail jamb termination: carved limestone recess, flush escutcheon plate,
        // and 90-degree return elbow. Only emits a full rail span when `length` is explicitly passed (clamped <= 3.0 m).
        const hasExplicitLen = Number.isFinite(d.length) && d.length > 0;
        const length = hasExplicitLen ? Math.min(3.0, d.length * 0.001) : 0;
        const radius = mm(d, 'diameter', 42) * 0.5;
        const standoff = mm(d, 'standoff', 70);
        const railY = pos[1];

        // Carved limestone recess collar on jamb (offset 3 mm proud of jamb face)
        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J05-recess', material: 'limestone_honed', name: `${jt.id}-recess` });
        emitOrientedBox(mb, 'limestone_honed', vecAdd([pos[0], railY, pos[2]], vecScale(N, 0.003)), T, U, N, 0.12, 0.12, 0.02);
        mb.endGroup();

        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J05-rail', material: 'bronze_patinated', name: `${jt.id}-rail` });
        // Flush bronze escutcheon plate
        const escPos = vecAdd([pos[0], railY, pos[2]], vecScale(N, 0.018));
        emitOrientedBox(mb, 'bronze_patinated', escPos, T, U, N, 0.075, 0.075, 0.014);

        // 90-degree return stub from jamb into handrail line
        const railStart = vecAdd([pos[0], railY, pos[2]], vecScale(N, standoff));
        mb.addBeam('bronze_patinated', escPos, railStart, radius * 1.9, radius * 1.9);

        if (length > 0.05) {
            const railEnd = vecAdd(railStart, vecScale(T, length));
            mb.addBeam('bronze_patinated', railStart, railEnd, radius * 2.0, radius * 2.0);
            const bracketCount = Math.max(2, Math.ceil(length / 1.5) + 1);
            for (let i = 1; i < bracketCount; i++) {
                const s = (i / (bracketCount - 1)) * length;
                const bRail = vecAdd(railStart, vecScale(T, s));
                const bWall = vecAdd([pos[0], railY - 0.04, pos[2]], vecScale(T, s));
                mb.addBeam('bronze_patinated', bWall, bRail, 0.022, 0.022);
            }
        }
        mb.endGroup();
        return true;
    }

    if (code === 'J-06') {
        // Roof parapet stone coping, gutter trough, and projecting bronze rainwater scupper spout
        const copingW = mm(d, 'copingWidth', 530);
        const copingH = mm(d, 'copingHeight', 120);
        const runLen = mm(d, 'length', 1200);
        const scupW = mm(d, 'scupperWidth', 180);
        const scupH = mm(d, 'scupperHeight', 140);
        const scupProj = mm(d, 'scupperProjection', 350);

        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J06-coping', material: 'limestone_honed', name: `${jt.id}-coping` });
        emitBeveledOrientedBox(mb, 'limestone_honed', [pos[0], pos[1] + copingH * 0.5, pos[2]], T, U, N, runLen, copingH, copingW, {
            bevel: 0.010,
            bevelTopFront: true,
            bevelTopBack: true,
            bevelBotFront: true,
            dripGroove: true,
        });
        mb.endGroup();

        // Open-top U-channel bronze scupper spout (bottom + 2 side walls)
        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J06-scupper', material: 'bronze_patinated', name: `${jt.id}-scupper` });
        const wallT = 0.014;
        const spoutCenter = vecAdd([pos[0], pos[1] - scupH * 0.5, pos[2]], vecScale(N, copingW * 0.5 + scupProj * 0.5 - 0.04));
        // Bottom plate
        emitOrientedBox(mb, 'bronze_patinated', [spoutCenter[0], spoutCenter[1] - scupH * 0.5 + wallT * 0.5, spoutCenter[2]], T, U, N, scupW, wallT, scupProj);
        // Side cheeks
        for (const side of [-1, 1]) {
            const cheek = vecAdd(spoutCenter, vecScale(T, side * (scupW * 0.5 - wallT * 0.5)));
            emitOrientedBox(mb, 'bronze_patinated', cheek, T, U, N, wallT, scupH, scupProj);
        }
        mb.endGroup();
        return true;
    }

    if (code === 'J-07') {
        // Step tread nosing & undercut shadow riser
        const width = mm(d, 'width', 2400);
        const treadD = mm(d, 'tread', 380);
        const riserH = mm(d, 'riser', 150);
        const undercut = mm(d, 'undercut', 30);
        const treadThick = 0.048;

        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J07-tread', material: 'limestone_honed', name: `${jt.id}-tread` });
        // Tread slab with crisp 10 mm front-top arris chamfer
        emitBeveledOrientedBox(mb, 'limestone_honed', [pos[0], pos[1] - treadThick * 0.5, pos[2]], T, U, N, width, treadThick, treadD, {
            bevel: 0.010,
            bevelTopFront: true,
            bevelTopBack: false,
            bevelBotFront: false,
        });
        // Undercut shadow riser below
        const riserCenter = vecAdd([pos[0], pos[1] - treadThick - (riserH - treadThick) * 0.5, pos[2]], vecScale(N, -undercut * 0.5));
        emitOrientedBox(mb, 'limestone_honed', riserCenter, T, U, N, width, Math.max(0.03, riserH - treadThick), Math.max(0.06, treadD - undercut));
        mb.endGroup();

        // Recessed bronze nosing strip flush at leading edge
        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J07-nosing', material: 'bronze_patinated', name: `${jt.id}-nosing` });
        const nosePos = vecAdd([pos[0], pos[1] + 0.002, pos[2]], vecScale(N, treadD * 0.5 - 0.018));
        emitOrientedBox(mb, 'bronze_patinated', nosePos, T, U, N, width - 0.02, 0.01, 0.025);
        mb.endGroup();
        return true;
    }

    if (code === 'J-08') {
        // Timber truss-to-stone knife-plate & pin connectors (Branching Hall transfer header)
        const shoeH = mm(d, 'shoeHeight', 350);
        const shoeW = mm(d, 'shoeWidth', 560);
        const plateThick = mm(d, 'plateThickness', 20);
        const plateH = mm(d, 'plateHeight', 620);
        const plateW = mm(d, 'plateWidth', 380);

        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J08-shoe', material: 'limestone_honed', name: `${jt.id}-shoe` });
        emitOrientedBox(mb, 'limestone_honed', [pos[0], pos[1] - shoeH * 0.5, pos[2]], T, U, N, shoeW, shoeH, shoeW);
        mb.endGroup();

        mb.beginGroup({ elementId: jt.id, roomId, role: 'joint-J08-plate', material: 'bronze_patinated', name: `${jt.id}-knifeplate` });
        // Base bearing plate
        emitOrientedBox(mb, 'bronze_patinated', [pos[0], pos[1] + 0.014, pos[2]], T, U, N, shoeW * 0.84, 0.028, shoeW * 0.84);
        // Slotted vertical bronze knife-plate
        emitOrientedBox(mb, 'bronze_patinated', [pos[0], pos[1] + plateH * 0.5, pos[2]], T, U, N, plateThick, plateH, plateW);
        // 4 bronze pin/bolt bosses projecting through timber header cheeks
        const boltYOffsets = [plateH * 0.35, plateH * 0.72];
        const boltNOffsets = [-plateW * 0.28, plateW * 0.28];
        for (const by of boltYOffsets) {
            for (const bn of boltNOffsets) {
                const bCenter = vecAdd([pos[0], pos[1] + by, pos[2]], vecScale(N, bn));
                emitOrientedBox(mb, 'bronze_patinated', bCenter, T, U, N, 0.48, 0.032, 0.032);
            }
        }
        mb.endGroup();
        return true;
    }

    return false;
}

// --- 7. Site & Landscape Tessellation (Grounded Plinth, Drainage, Berms, Sculptural Trees) ---

// Deterministic 20-face icosahedral foliage cluster with subtle organic facet variation
const ICO_PHI = (1 + Math.sqrt(5)) * 0.5;
const ICO_VERTS = [
    [-1, ICO_PHI, 0], [1, ICO_PHI, 0], [-1, -ICO_PHI, 0], [1, -ICO_PHI, 0],
    [0, -1, ICO_PHI], [0, 1, ICO_PHI], [0, -1, -ICO_PHI], [0, 1, -ICO_PHI],
    [ICO_PHI, 0, -1], [ICO_PHI, 0, 1], [-ICO_PHI, 0, -1], [-ICO_PHI, 0, 1],
].map((v) => vecNorm(v));
const ICO_FACES = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

function emitFacetedFoliageCluster(mb, mat, cx, cy, cz, rx, ry, rz, seed = 1) {
    const verts = ICO_VERTS.map((v, i) => {
        const h = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453;
        const jitter = 0.86 + (h - Math.floor(h)) * 0.28; // [0.86, 1.14] organic architectural variation
        return [
            cx + v[0] * rx * jitter,
            cy + v[1] * ry * jitter,
            cz + v[2] * rz * jitter,
        ];
    });
    const center = [cx, cy, cz];
    for (const [ia, ib, ic] of ICO_FACES) {
        const p0 = verts[ia];
        const p1 = verts[ib];
        const p2 = verts[ic];
        const mid = [
            (p0[0] + p1[0] + p2[0]) / 3,
            (p0[1] + p1[1] + p2[1]) / 3,
            (p0[2] + p1[2] + p2[2]) / 3,
        ];
        const out = vecSub(mid, center);
        mb.addTri(mat, p0, p1, p2, { outward: out });
    }
}

function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 1000) + 1;
}

function emitArchitecturalTreeTrunk(mb, id, roomId, box, { emitCurb = true } = {}) {
    const cx = box.cx;
    const yBot = box.yBot;
    const cz = box.cz;
    const h = Math.max(1.2, box.dy);
    const seed = hashSeed(id);
    const rot = (seed % 6) * 0.52;

    // Beveled honed-limestone planter curb (skipped if proposal already modeled a curb) + dark earth bed
    const bedSize = 1.44;
    const curbH = 0.14;
    const curbT = 0.11;
    const yCurb = yBot + 0.008;
    if (emitCurb) {
        mb.beginGroup({ elementId: id, roomId, role: 'tree-planter', material: 'limestone_honed', name: `${id}-planter` });
        mb.addBox('limestone_honed', cx, yCurb, cz - bedSize * 0.5 + curbT * 0.5, bedSize, curbH, curbT);
        mb.addBox('limestone_honed', cx, yCurb, cz + bedSize * 0.5 - curbT * 0.5, bedSize, curbH, curbT);
        mb.addBox('limestone_honed', cx - bedSize * 0.5 + curbT * 0.5, yCurb, cz, curbT, curbH, bedSize - curbT * 2);
        mb.addBox('limestone_honed', cx + bedSize * 0.5 - curbT * 0.5, yCurb, cz, curbT, curbH, bedSize - curbT * 2);
        mb.endGroup();
    }

    mb.beginGroup({ elementId: id, roomId, role: 'tree-bed', material: 'court_earth', name: `${id}-earth` });
    mb.addCylinder('court_earth', cx, yCurb + 0.006, cz, bedSize * 0.42, curbH * 0.55, { rTop: bedSize * 0.36, segments: 8 });
    mb.endGroup();

    // Multi-stem tapered dark-timber architectural trunks & splayed upper branches
    mb.beginGroup({ elementId: id, roomId, role: 'tree-trunk', material: 'timber_soffit', name: `${id}-trunks` });
    const trunkR = clamp(Math.max(box.dx, box.dz) * 0.36, 0.06, 0.11);
    const segs = mb.quality === 'low' ? 6 : 8;
    mb.addCylinder('timber_soffit', cx, yCurb + 0.06, cz, trunkR, h * 0.92, { rTop: trunkR * 0.55, segments: segs });

    const branches = [
        [0.42, 0.18, 0.38, 1.08],
        [-0.36, -0.26, 0.44, 1.04],
        [0.12, -0.4, 0.52, 0.98],
    ];
    for (const [bx, bz, startFrac, endFrac] of branches) {
        const rx = bx * Math.cos(rot) - bz * Math.sin(rot);
        const rz = bx * Math.sin(rot) + bz * Math.cos(rot);
        mb.addBeam(
            'timber_soffit',
            [cx, yCurb + h * startFrac, cz],
            [cx + rx, yCurb + h * endFrac, cz + rz],
            trunkR * 0.85,
            trunkR * 0.85,
        );
    }
    mb.endGroup();
}

function emitArchitecturalTreeCanopy(mb, id, roomId, box) {
    const cx = box.cx;
    const cy = box.yBot + box.dy * 0.5;
    const cz = box.cz;
    const rx = Math.max(0.55, box.dx * 0.48);
    const ry = Math.max(0.4, box.dy * 0.46);
    const rz = Math.max(0.55, box.dz * 0.48);
    const seed = hashSeed(id);
    const rot = (seed % 7) * 0.45;
    const rotXZ = (ox, oz) => [ox * Math.cos(rot) - oz * Math.sin(rot), ox * Math.sin(rot) + oz * Math.cos(rot)];

    // Record canonical canopy ellipsoid metadata so render-only instanced botanical foliage
    // aligns 1:1 with canonical CAD/GLB tree positions.
    mb.treeCanopies.push({
        id,
        roomId,
        cx,
        cy,
        cz,
        rx,
        ry,
        rz,
        seed,
    });

    mb.beginGroup({ elementId: id, roomId, role: 'tree-canopy', material: 'foliage', name: `${id}-canopy` });
    // Central main architectural crown + 3–4 layered asymmetric side foliage clusters
    emitFacetedFoliageCluster(mb, 'foliage', cx, cy + ry * 0.12, cz, rx * 0.78, ry * 0.68, rz * 0.78, seed);
    const lobes = mb.quality === 'low'
        ? [
              [0.42, -0.1, 0.22, 0.56, 0.48],
              [-0.38, -0.05, -0.26, 0.54, 0.46],
          ]
        : [
              [0.44, -0.12, 0.2, 0.58, 0.48],
              [-0.4, -0.06, -0.28, 0.55, 0.46],
              [0.14, 0.26, -0.36, 0.5, 0.44],
              [-0.24, 0.34, 0.3, 0.46, 0.4],
          ];
    lobes.forEach(([ox, oy, oz, rScale, yScale], idx) => {
        const [wx, wz] = rotXZ(ox * rx, oz * rz);
        emitFacetedFoliageCluster(
            mb,
            'foliage',
            cx + wx,
            cy + oy * ry,
            cz + wz,
            rx * rScale,
            ry * yScale,
            rz * rScale,
            seed + idx * 17 + 3,
        );
    });
    mb.endGroup();
}

function emitCourtyardTree(mb, feat, existingBoxes = []) {
    const b = feat.box;
    if (!b) return;
    const cx = b.origin ? b.origin[0] : b.low ? (b.low[0] + b.high[0]) * 0.5 : 0;
    const yBot = b.origin ? b.origin[1] : b.low ? b.low[1] : -0.18;
    const cz = b.origin ? b.origin[2] : b.low ? (b.low[2] + b.high[2]) * 0.5 : 0;
    const dx = b.size ? b.size[0] : b.high ? b.high[0] - b.low[0] : 2.6;
    const dy = b.size ? b.size[1] : b.high ? b.high[1] - b.low[1] : 4.6;
    const dz = b.size ? b.size[2] : b.high ? b.high[2] - b.low[2] : 2.6;

    // Skip outer curb if proposal already emitted a stone planter curb centered near (cx, cz)
    const hasExistingCurb = existingBoxes.some(
        (e) =>
            Math.abs((e.x0 + e.x1) * 0.5 - cx) < 0.4 &&
            Math.abs((e.z0 + e.z1) * 0.5 - cz) < 0.4 &&
            e.y1 - e.y0 < 0.5 &&
            e.x1 - e.x0 >= 1.0 &&
            e.x1 - e.x0 <= 3.0,
    );

    emitArchitecturalTreeTrunk(
        mb,
        feat.id,
        'site',
        { cx, yBot, cz, dx: 0.24, dy: dy * 0.58, dz: 0.24 },
        { emitCurb: !hasExistingCurb },
    );
    emitArchitecturalTreeCanopy(mb, feat.id, 'site', {
        cx,
        yBot: yBot + dy * 0.48,
        cz,
        dx,
        dy: dy * 0.52,
        dz,
    });
}

function boxFromFeature(feat) {
    const b = feat?.box || feat;
    if (b?.origin && b?.size) {
        return {
            cx: b.origin[0],
            yBot: b.origin[1],
            cz: b.origin[2],
            dx: b.size[0],
            dy: b.size[1],
            dz: b.size[2],
        };
    }
    if (b?.low && b?.high) {
        return {
            cx: (b.low[0] + b.high[0]) * 0.5,
            yBot: b.low[1],
            cz: (b.low[2] + b.high[2]) * 0.5,
            dx: b.high[0] - b.low[0],
            dy: b.high[1] - b.low[1],
            dz: b.high[2] - b.low[2],
        };
    }
    return null;
}

function isDuplicateBox(box, existingBoxes, tol = 0.25) {
    if (!box || !existingBoxes) return false;
    const x0 = box.cx - box.dx * 0.5;
    const x1 = box.cx + box.dx * 0.5;
    const y0 = box.yBot;
    const y1 = box.yBot + box.dy;
    const z0 = box.cz - box.dz * 0.5;
    const z1 = box.cz + box.dz * 0.5;
    for (const e of existingBoxes) {
        const ox = Math.min(x1, e.x1) - Math.max(x0, e.x0);
        const oy = Math.min(y1, e.y1) - Math.max(y0, e.y0);
        const oz = Math.min(z1, e.z1) - Math.max(z0, e.z0);
        if (ox > Math.min(box.dx, e.x1 - e.x0) * 0.7 && oy > Math.min(box.dy, e.y1 - e.y0) * 0.5 && oz > Math.min(box.dz, e.z1 - e.z0) * 0.7) {
            if (Math.abs(x0 - e.x0) < tol && Math.abs(x1 - e.x1) < tol && Math.abs(z0 - e.z0) < tol && Math.abs(z1 - e.z1) < tol) {
                return true;
            }
        }
    }
    return false;
}

function emitSiteContext(mb, site, existingBoxes = [], coplanarGuard = null) {
    if (!site || typeof site !== 'object') return;

    // 1. Perimeter drainage gravel trenches + limestone curb lips
    if (Array.isArray(site.perimeterDrainage)) {
        for (const drain of site.perimeterDrainage) {
            const box = boxFromFeature(drain);
            if (!box || isDuplicateBox(box, existingBoxes)) continue;
            const adj = coplanarGuard ? coplanarGuard.resolve(box, { isThinOverlay: true }) : box;
            const mat = drain.material || 'court_gravel';
            mb.beginGroup({
                elementId: drain.id || 'site-drain',
                roomId: 'site',
                role: 'perimeter-drainage',
                material: mat,
                name: drain.id || 'site-drain',
            });
            mb.addBox(mat, adj.cx, adj.yBot, adj.cz, adj.dx, Math.max(0.08, adj.dy), adj.dz);
            mb.endGroup();
        }
    }

    // 2. Horizon features: sculpted earth berms, garden walls with copings, courtyard trees, service alcoves
    if (Array.isArray(site.horizonFeatures)) {
        for (const feat of site.horizonFeatures) {
            if (!feat) continue;
            if (feat.kind === 'tree') {
                emitCourtyardTree(mb, feat, existingBoxes);
                continue;
            }
            const rawBox = boxFromFeature(feat);
            if (!rawBox || isDuplicateBox(rawBox, existingBoxes)) continue;
            const box = coplanarGuard ? coplanarGuard.resolve(rawBox, { isThinOverlay: false }) : rawBox;
            if (feat.kind === 'berm') {
                // Sculpted sloped earth berm (flat top + battered embankment)
                mb.beginGroup({
                    elementId: feat.id || 'site-berm',
                    roomId: 'site',
                    role: 'horizon-berm',
                    material: feat.material || 'court_earth',
                    name: feat.id || 'site-berm',
                });
                const lowerH = box.dy * 0.55;
                const upperH = box.dy - lowerH;
                mb.addBox(feat.material || 'court_earth', box.cx, box.yBot, box.cz, box.dx, lowerH, box.dz);
                mb.addBox(
                    feat.material || 'court_earth',
                    box.cx,
                    box.yBot + lowerH,
                    box.cz,
                    Math.max(0.4, box.dx * 0.72),
                    upperH,
                    Math.max(0.4, box.dz * 0.72),
                );
                mb.endGroup();
                continue;
            }
            if (feat.kind === 'garden-wall') {
                const mat = feat.material || 'limestone_ashlar';
                mb.beginGroup({
                    elementId: feat.id || 'site-garden-wall',
                    roomId: 'site',
                    role: 'garden-wall',
                    material: mat,
                    name: feat.id || 'site-garden-wall',
                });
                mb.addBox(mat, box.cx, box.yBot, box.cz, box.dx, Math.max(0.1, box.dy - 0.08), box.dz, { bevel: 0.015 });
                mb.endGroup();
                mb.beginGroup({
                    elementId: feat.id || 'site-garden-wall',
                    roomId: 'site',
                    role: 'garden-wall-coping',
                    material: 'limestone_honed',
                    name: `${feat.id || 'site-garden-wall'}-coping`,
                });
                mb.addBeveledBox(
                    'limestone_honed',
                    box.cx,
                    box.yBot + Math.max(0.1, box.dy - 0.08),
                    box.cz,
                    box.dx + 0.06,
                    0.08,
                    box.dz + 0.06,
                    0.010,
                    { topBevel: 0.010 },
                );
                mb.endGroup();
                continue;
            }
            if (feat.kind === 'service-edge') {
                const mat = feat.material || 'bronze_patinated';
                mb.beginGroup({
                    elementId: feat.id || 'site-service',
                    roomId: 'site',
                    role: 'service-edge',
                    material: mat,
                    name: feat.id || 'site-service',
                });
                mb.addBox(mat, box.cx, box.yBot, box.cz, box.dx, box.dy, box.dz);
                mb.endGroup();
                continue;
            }
            // Generic site feature
            const mat = feat.material || 'court_earth';
            mb.beginGroup({
                elementId: feat.id || 'site-feature',
                roomId: 'site',
                role: feat.kind || 'site',
                material: mat,
                name: feat.id || 'site-feature',
            });
            mb.addBox(mat, box.cx, box.yBot, box.cz, box.dx, box.dy, box.dz);
            mb.endGroup();
        }
    }
}

// --- 8. Coplanar Overlap Relief Guard (Eliminates Cycles/WebGL Z-Fighting) ---

class CoplanarGuard {
    constructor(reliefM = 0.004) {
        this.relief = reliefM;
        this.planes = new Map();
    }

    _bucketKey(face, val) {
        return `${face}:${Math.round(val * 250)}`; // 4 mm quantization buckets
    }

    _overlaps(face, val, u0, u1, w0, w1) {
        const base = Math.round(val * 250);
        for (let d = -1; d <= 1; d++) {
            const list = this.planes.get(`${face}:${base + d}`);
            if (!list) continue;
            for (const p of list) {
                if (Math.abs(p.v - val) >= 0.003) continue;
                const ou = Math.min(u1, p.u1) - Math.max(u0, p.u0);
                const ow = Math.min(w1, p.w1) - Math.max(w0, p.w0);
                if (ou > 0.01 && ow > 0.01) return true;
            }
        }
        return false;
    }

    _register(face, val, u0, u1, w0, w1) {
        const key = this._bucketKey(face, val);
        if (!this.planes.has(key)) this.planes.set(key, []);
        this.planes.get(key).push({ v: val, u0, u1, w0, w1 });
    }

    // Adjusts only colliding same-facing planes by a crisp 4 mm relief while preserving primary outer bounds.
    resolve(box, { isThinOverlay = false } = {}) {
        if (!box || Math.abs(box.rotationY || 0) > 1e-4) return box;
        let x0 = box.cx - box.dx * 0.5;
        let x1 = box.cx + box.dx * 0.5;
        let y0 = box.yBot;
        let y1 = box.yBot + box.dy;
        let z0 = box.cz - box.dz * 0.5;
        let z1 = box.cz + box.dz * 0.5;
        const r = this.relief;

        let iter = 0;
        while (this._overlaps('+y', y1, x0, x1, z0, z1) && iter++ < 4) {
            if (isThinOverlay && box.dy <= 0.25) y1 += r;
            else if (y1 - y0 > r * 3) y1 -= r;
            else break;
        }
        iter = 0;
        while (this._overlaps('-y', y0, x0, x1, z0, z1) && y1 - y0 > r * 3 && iter++ < 4) {
            y0 += r;
        }
        iter = 0;
        while (this._overlaps('+x', x1, y0, y1, z0, z1) && x1 - x0 > r * 3 && iter++ < 4) {
            x1 -= r;
        }
        iter = 0;
        while (this._overlaps('-x', x0, y0, y1, z0, z1) && x1 - x0 > r * 3 && iter++ < 4) {
            x0 += r;
        }
        iter = 0;
        while (this._overlaps('+z', z1, x0, x1, y0, y1) && z1 - z0 > r * 3 && iter++ < 4) {
            z1 -= r;
        }
        iter = 0;
        while (this._overlaps('-z', z0, x0, x1, y0, y1) && z1 - z0 > r * 3 && iter++ < 4) {
            z0 += r;
        }

        this._register('+x', x1, y0, y1, z0, z1);
        this._register('-x', x0, y0, y1, z0, z1);
        this._register('+y', y1, x0, x1, z0, z1);
        this._register('-y', y0, x0, x1, z0, z1);
        this._register('+z', z1, x0, x1, y0, y1);
        this._register('-z', z0, x0, x1, y0, y1);

        return {
            ...box,
            cx: (x0 + x1) * 0.5,
            yBot: y0,
            cz: (z0 + z1) * 0.5,
            dx: x1 - x0,
            dy: y1 - y0,
            dz: z1 - z0,
        };
    }
}

// --- 9. Main Tessellation Entry Point ---

export function tessellateBuildingModel(model, options = {}) {
    if (!model || typeof model !== 'object') {
        throw new Error('tessellateBuildingModel requires a BuildingModel object.');
    }

    const materialMode =
        options.clayMode === true
            ? 'plain-plaster'
            : options.clayMode === false
              ? 'architectural'
              : model.recipe?.parameters?.materialMode || 'architectural';
    const clayMode = materialMode === 'plain-plaster';
    const quality = ['low', 'default', 'high'].includes(options.quality)
        ? options.quality
        : 'default';

    const mb = new MeshBuilder({
        clayMode,
        omitGlazingInClay: Boolean(options.omitGlazingInClay),
        quality,
    });

    const elements = Array.isArray(model.elements) ? model.elements : [];
    const openings = Array.isArray(model.openings) ? model.openings : [];
    const joints = Array.isArray(model.joints) ? model.joints : [];

    // Group openings by hostElementId / elementId for automatic wall carving
    const openingsByHost = new Map();
    const elementRoomMap = new Map();
    const roomById = new Map();
    for (const rm of Array.isArray(model.rooms) ? model.rooms : []) {
        if (rm?.id) roomById.set(rm.id, rm);
    }
    for (const el of elements) {
        if (el?.id) elementRoomMap.set(el.id, el.roomId || 'site');
    }
    for (const op of openings) {
        if (!op) continue;
        const hostId = op.hostElementId || op.elementId;
        if (hostId) {
            if (!openingsByHost.has(hostId)) openingsByHost.set(hostId, []);
            openingsByHost.get(hostId).push(op);
        }
    }

    // Structural members schedule (for Columns.csv and structural legibility checks)
    const members = [];
    const coplanarGuard = new CoplanarGuard(0.004);
    const existingElementBoxes = [];

    // 1. Tessellate all semantic elements[]
    for (const el of elements) {
        if (!el || typeof el !== 'object') continue;
        const mat = el.material || 'limestone_ashlar';
        const s = el.solid || {};
        const rawBox = resolveElementBox(el);
        const role = el.structuralRole || el.kind || 'enclosure';
        const roomId = el.roomId || 'site';

        if (rawBox) {
            existingElementBoxes.push({
                x0: rawBox.cx - rawBox.dx * 0.5,
                x1: rawBox.cx + rawBox.dx * 0.5,
                y0: rawBox.yBot,
                y1: rawBox.yBot + rawBox.dy,
                z0: rawBox.cz - rawBox.dz * 0.5,
                z1: rawBox.cz + rawBox.dz * 0.5,
            });
        }

        // Sculptural courtyard trees (replace solid cube trunks/canopies with organic multi-stem trees & planter beds)
        if (rawBox && typeof el.id === 'string') {
            if (/tree-trunk/i.test(el.id)) {
                emitArchitecturalTreeTrunk(mb, el.id, roomId, rawBox);
                continue;
            }
            if (/tree-canopy/i.test(el.id) || el.kind === 'tree') {
                emitArchitecturalTreeCanopy(mb, el.id, roomId, rawBox);
                continue;
            }
        }

        // Semantic reflecting water basin: emit cleanly into its own water_basin mesh group
        // separate from opaque limestone so it never Z-fights with WaterSurface and exports cleanly in GLB.
        if (el.kind === 'water-basin' && rawBox) {
            const waterMat = el.material || 'water_basin';
            mb.beginGroup({
                elementId: el.id,
                roomId,
                role: 'water-basin',
                material: waterMat,
                name: el.id,
            });
            mb.addBox(waterMat, rawBox.cx, rawBox.yBot, rawBox.cz, rawBox.dx, Math.max(0.02, rawBox.dy), rawBox.dz, {
                rotationY: rawBox.rotationY,
                bevel: 0,
            });
            mb.endGroup();
            continue;
        }

        const isThinOverlay =
            (el.kind === 'earth-mass' || el.kind === 'slab' || el.kind === 'sill') &&
            (el.structuralRole === 'site' || el.structuralRole === 'finish' || mat === 'court_gravel');
        const box =
            rawBox && (!s.shape || s.shape === 'box')
                ? coplanarGuard.resolve(rawBox, { isThinOverlay })
                : rawBox;

        // Record primary vertical/spanning structural members
        if (
            box &&
            (el.kind === 'pier' ||
                el.kind === 'column' ||
                el.kind === 'beam' ||
                el.kind === 'truss' ||
                el.structuralRole === 'primary-bearing')
        ) {
            if (el.kind === 'pier' || el.kind === 'column' || el.kind === 'beam' || el.kind === 'truss') {
                members.push({
                    id: el.id,
                    x: box.cx,
                    y: box.yBot,
                    z: box.cz,
                    height: box.dy,
                    width: box.dx,
                    depth: box.dz,
                    style: el.kind,
                    material: resolveMaterialKey(mat, { clayMode }),
                });
            }
        }

        // Acoustic timber slat screen wall
        if (
            box &&
            s.shape !== 'mesh' &&
            (el.kind === 'screen' || mat === 'timber_endgrain') &&
            Number.isFinite(el.openFraction) &&
            el.openFraction > 0.05 &&
            el.openFraction < 0.95
        ) {
            emitTimberSlatWall(mb, el, box);
            continue;
        }

        mb.beginGroup({
            elementId: el.id,
            roomId,
            role,
            material: mat,
            name: el.id,
        });

        const shape = s.shape || 'box';
        let pendingShadowGapStrips = null;
        if (shape === 'mesh') {
            mb.addMesh(mat, s);
        } else if (shape === 'extruded-poly' || shape === 'prism') {
            const pts = Array.isArray(s.points) ? s.points : null;
            const h = Number.isFinite(s.thickness)
                ? s.thickness
                : box
                  ? box.dy
                  : 0.3;
            const y0 = isFiniteVec3(s.origin) ? s.origin[1] : box ? box.yBot : 0;
            if (pts && pts.length >= 3) {
                mb.addExtrudedPolygon(mat, pts, y0, h);
            } else if (box) {
                mb.addBox(mat, box.cx, box.yBot, box.cz, box.dx, box.dy, box.dz, {
                    rotationY: box.rotationY,
                });
            }
        } else if (shape === 'cylinder' && box) {
            const radius = Math.max(box.dx, box.dz) * 0.5;
            mb.addCylinder(mat, box.cx, box.yBot, box.cz, radius, box.dy);
        } else if ((shape === 'wedge' || Array.isArray(s.slopeY)) && box) {
            const inferredAxis =
                s.slopeAxis || (box.dx >= box.dz ? 'x' : 'z');
            mb.addSlopedBox(mat, box.cx, box.yBot, box.cz, box.dx, box.dy, box.dz, s.slopeY, {
                rotationY: box.rotationY,
                slopeAxis: inferredAxis,
            });
        } else if (box) {
            // Standard box solid — carve any overlapping host openings automatically
            const canonicalMat = resolveMaterialKey(mat);
            const isStoneMat =
                canonicalMat === 'limestone_ashlar' || canonicalMat === 'limestone_honed';
            const roomMeta = roomById.get(roomId);
            const wallSpan = Math.max(box.dx, box.dz);
            const wallThick = Math.min(box.dx, box.dz);
            const wantShadowGap =
                mb.quality !== 'low' &&
                el.kind === 'wall' &&
                isStoneMat &&
                roomMeta?.kind === 'interior' &&
                Math.abs(box.yBot - (Number.isFinite(roomMeta.floorY) ? roomMeta.floorY : 0)) <= 0.22 &&
                wallSpan >= 1.5 &&
                box.dy >= 2.0 &&
                wallThick >= 0.18;

            const hostOps = openingsByHost.get(el.id);
            const shadowGapStrips = wantShadowGap ? [] : null;
            const carved = tryEmitCarvedWall(mb, el, box, hostOps, shadowGapStrips);
            if (carved) {
                if (shadowGapStrips && shadowGapStrips.length > 0) {
                    pendingShadowGapStrips = shadowGapStrips;
                }
            } else {
                const isProminentPier =
                    (el.kind === 'pier' || el.kind === 'column') &&
                    box.dx >= 0.25 &&
                    box.dz >= 0.25 &&
                    box.dy >= 1.5;
                const isStoneTrimOrStep =
                    el.kind === 'sill' || el.kind === 'stair' || el.kind === 'bench';
                if (isProminentPier && isStoneMat) {
                    mb.addBeveledBox(mat, box.cx, box.yBot, box.cz, box.dx, box.dy, box.dz, 0.012, {
                        rotationY: box.rotationY,
                        topBevel: 0.010,
                    });
                } else if (isStoneTrimOrStep && isStoneMat) {
                    mb.addBeveledBox(mat, box.cx, box.yBot, box.cz, box.dx, box.dy, box.dz, 0.010, {
                        rotationY: box.rotationY,
                        topBevel: 0.010,
                    });
                } else if (wantShadowGap) {
                    const alongX = box.dx >= box.dz;
                    const stripSpan = Math.max(0.1, wallSpan - SHADOW_GAP_END_INSET_M * 2);
                    const stripThick = Math.max(0.04, wallThick - SHADOW_GAP_INSET_M * 2);
                    pendingShadowGapStrips = [
                        alongX
                            ? {
                                  cx: box.cx,
                                  yBot: box.yBot,
                                  cz: box.cz,
                                  dx: stripSpan,
                                  dy: SHADOW_GAP_HEIGHT_M,
                                  dz: stripThick,
                              }
                            : {
                                  cx: box.cx,
                                  yBot: box.yBot,
                                  cz: box.cz,
                                  dx: stripThick,
                                  dy: SHADOW_GAP_HEIGHT_M,
                                  dz: stripSpan,
                              },
                    ];
                    mb.addBeveledBox(
                        mat,
                        box.cx,
                        box.yBot + SHADOW_GAP_HEIGHT_M,
                        box.cz,
                        box.dx,
                        box.dy - SHADOW_GAP_HEIGHT_M,
                        box.dz,
                        0.012,
                        { rotationY: box.rotationY },
                    );
                } else {
                    const useBevel =
                        (el.kind === 'pier' ||
                            el.kind === 'bench' ||
                            el.kind === 'sill' ||
                            el.kind === 'wall' ||
                            el.kind === 'retaining-wall') &&
                        isStoneMat;
                    mb.addBox(mat, box.cx, box.yBot, box.cz, box.dx, box.dy, box.dz, {
                        rotationY: box.rotationY,
                        bevel: useBevel ? 0.012 : 0,
                    });
                }
            }
        }

        mb.endGroup();

        if (pendingShadowGapStrips && pendingShadowGapStrips.length > 0) {
            emitWallShadowGapStrips(mb, el, roomId, pendingShadowGapStrips, box?.rotationY || 0);
        }

        // Add coffered timber soffit ribs beneath timber roof/ceiling assemblies
        if (box && shape !== 'mesh' && (el.kind === 'roof' || el.kind === 'slab') && resolveMaterialKey(mat) === 'timber_soffit') {
            emitTimberSoffitAssembly(mb, el, box);
        }
    }

    // 2. Tessellate all openings[] architectural detailing (jambs, sills, drip, glazing, mullions, sealed infill)
    for (const op of openings) {
        if (!op) continue;
        const hostId = op.hostElementId || op.elementId;
        const roomId =
            (Array.isArray(op.connectsRooms) && op.connectsRooms[0]) ||
            elementRoomMap.get(hostId) ||
            'site';
        emitOpeningDetail(mb, op, roomId);
    }

    // 3. Tessellate all modeled 3D joints[] (J-01 .. J-08)
    let jointsBuilt = 0;
    for (const jt of joints) {
        if (emitJoint(mb, jt)) jointsBuilt++;
    }

    // 4. Tessellate site & landscape context (drainage trenches, berms, garden walls, courtyard trees)
    emitSiteContext(mb, model.site, existingElementBoxes, coplanarGuard);

    const finalized = mb.finalize();
    finalized.stats.jointsBuilt = jointsBuilt;
    finalized.stats.quality = quality;
    finalized.stats.clayMode = clayMode;
    if (finalized.stats.totalTriangles > DEFAULT_MAX_TRIANGLES) {
        finalized.stats.warnings.push(
            `Triangle count (${finalized.stats.totalTriangles}) exceeds default 60fps WebGL budget (${DEFAULT_MAX_TRIANGLES}).`,
        );
    }

    return {
        buffers: finalized.buffers,
        normals: finalized.normals,
        uvs: finalized.uvs,
        meshGroups: finalized.meshGroups,
        members,
        treeCanopies: mb.treeCanopies,
        bounds: finalized.bounds,
        stats: finalized.stats,
    };
}

// --- 9. Strict Geometry Integrity Validator ---

export function verifyTessellation(tess, options = {}) {
    const errors = [];
    const warnings = [];
    const maxTriangles = options.maxTriangles ?? DEFAULT_MAX_TRIANGLES;

    if (!tess || typeof tess !== 'object') {
        return { ok: false, errors: ['Tessellation result must be an object.'], warnings, stats: null };
    }

    const { buffers, normals, uvs, bounds } = tess;
    if (!buffers || typeof buffers !== 'object') {
        errors.push('Missing buffers map.');
        return { ok: false, errors, warnings, stats: null };
    }

    let totalTriangles = 0;
    let degenerateTriangles = 0;
    let reversedNormals = 0;
    let nonUnitNormals = 0;
    let nonFiniteCount = 0;

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];

    for (const [mat, pos] of Object.entries(buffers)) {
        if (!(pos instanceof Float32Array)) {
            errors.push(`Buffer "${mat}" is not a Float32Array.`);
            continue;
        }
        if (pos.length % 9 !== 0) {
            errors.push(`Buffer "${mat}" length (${pos.length}) is not a multiple of 9.`);
            continue;
        }
        const nor = normals?.[mat];
        const uv = uvs?.[mat];
        if (!(nor instanceof Float32Array) || nor.length !== pos.length) {
            errors.push(`Normals for "${mat}" missing or length mismatch.`);
            continue;
        }
        if (!(uv instanceof Float32Array) || uv.length * 3 !== pos.length * 2) {
            errors.push(`UVs for "${mat}" missing or length mismatch.`);
            continue;
        }

        const triCount = pos.length / 9;
        totalTriangles += triCount;

        for (let i = 0; i < pos.length; i += 9) {
            const p0 = [pos[i], pos[i + 1], pos[i + 2]];
            const p1 = [pos[i + 3], pos[i + 4], pos[i + 5]];
            const p2 = [pos[i + 6], pos[i + 7], pos[i + 8]];

            if (!isFiniteVec3(p0) || !isFiniteVec3(p1) || !isFiniteVec3(p2)) {
                nonFiniteCount++;
                continue;
            }
            for (const p of [p0, p1, p2]) {
                if (p[0] < min[0]) min[0] = p[0];
                if (p[1] < min[1]) min[1] = p[1];
                if (p[2] < min[2]) min[2] = p[2];
                if (p[0] > max[0]) max[0] = p[0];
                if (p[1] > max[1]) max[1] = p[1];
                if (p[2] > max[2]) max[2] = p[2];
            }

            const cr = vecCross(vecSub(p1, p0), vecSub(p2, p0));
            const area = 0.5 * vecLen(cr);
            if (!Number.isFinite(area) || area <= MIN_TRI_AREA) {
                degenerateTriangles++;
            }

            const gN = area > MIN_TRI_AREA ? vecScale(cr, 1 / (2 * area)) : null;

            for (let v = 0; v < 3; v++) {
                const ni = i + v * 3;
                const n = [nor[ni], nor[ni + 1], nor[ni + 2]];
                if (!isFiniteVec3(n)) {
                    nonFiniteCount++;
                    continue;
                }
                const nl = vecLen(n);
                if (Math.abs(nl - 1) > 1e-2) {
                    nonUnitNormals++;
                }
                if (gN && vecDot(gN, n) < -1e-3) {
                    reversedNormals++;
                }
            }

            const uvStart = (i / 3) * 2;
            for (let k = 0; k < 6; k++) {
                if (!Number.isFinite(uv[uvStart + k])) nonFiniteCount++;
            }
        }
    }

    if (nonFiniteCount > 0) errors.push(`Found ${nonFiniteCount} non-finite vertex/normal/UV entries.`);
    if (degenerateTriangles > 0) errors.push(`Found ${degenerateTriangles} degenerate triangles (area <= ${MIN_TRI_AREA} m^2).`);
    if (nonUnitNormals > 0) errors.push(`Found ${nonUnitNormals} non-unit normals.`);
    if (reversedNormals > 0) errors.push(`Found ${reversedNormals} reversed normals opposing triangle winding.`);

    if (!bounds || !isFiniteVec3(bounds.min) || !isFiniteVec3(bounds.max) || !isFiniteVec3(bounds.size)) {
        errors.push('Missing or non-finite bounds.');
    } else if (totalTriangles > 0) {
        for (let axis = 0; axis < 3; axis++) {
            if (Math.abs(bounds.min[axis] - min[axis]) > 1e-3 || Math.abs(bounds.max[axis] - max[axis]) > 1e-3) {
                errors.push(`Bounds mismatch on axis ${axis}.`);
            }
        }
    }

    if (totalTriangles > maxTriangles) {
        warnings.push(`Triangle count ${totalTriangles} exceeds target budget ${maxTriangles}.`);
    }

    return {
        ok: errors.length === 0,
        errors,
        warnings,
        stats: {
            totalTriangles,
            degenerateTriangles,
            reversedNormals,
            nonUnitNormals,
            nonFiniteCount,
            withinBudget: totalTriangles <= maxTriangles,
        },
    };
}
