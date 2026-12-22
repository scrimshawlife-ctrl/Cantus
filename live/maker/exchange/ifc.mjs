// @ts-check
// Zero-dependency ISO 10303-21 (STEP SPF) IFC 4.3 (`IFC4X3_ADD2`) exporter
// for Cantus BuildingModel (`cantus/architecture/2`).
//
// Coordinate convention (standard BIM right-handed Z-up, metres):
//   Cantus (+X East, +Y Up, -Z North) -> IFC (+X East, +Y = -Z North, +Z = +Y Up).

import { MATERIAL_PALETTE, resolveMaterialKey } from '../craft.mjs';
import { SCHEMA_V2 } from '../schema.mjs';
import { ensureTessellation, summarizeRoomAcoustics } from './shared.mjs';

const IFC_SCHEMA = 'IFC4X3_ADD2';
const IFC_B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

/**
 * Deterministic 22-character IFC GlobalId encoded from a seed string using
 * the official IFC4/IFC4X3 base64 alphabet.
 * @param {string} seed
 * @returns {string}
 */
export function deterministicIfcGuid(seed) {
    // 4 independent 32-bit FNV-1a/Murmur-mixed lanes -> 128-bit UUID bytes
    const bytes = new Uint8Array(16);
    const s = String(seed ?? 'cantus');
    const seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca6b, 0xc2b2ae35];
    for (let lane = 0; lane < 4; lane++) {
        let h = seeds[lane] >>> 0;
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i) + ((lane + 1) * 31);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        h ^= s.length ^ (lane * 0x45d9f3b);
        h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
        h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
        h = (h ^ (h >>> 16)) >>> 0;
        bytes[lane * 4] = (h >>> 24) & 0xff;
        bytes[lane * 4 + 1] = (h >>> 16) & 0xff;
        bytes[lane * 4 + 2] = (h >>> 8) & 0xff;
        bytes[lane * 4 + 3] = h & 0xff;
    }
    // Set UUID v4/deterministic variant bits cleanly
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    let out = IFC_B64[(bytes[0] >> 6) & 0x03];
    out += IFC_B64[bytes[0] & 0x3f];
    for (let i = 1; i < 16; i += 3) {
        const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
        out += IFC_B64[(n >> 18) & 0x3f];
        out += IFC_B64[(n >> 12) & 0x3f];
        out += IFC_B64[(n >> 6) & 0x3f];
        out += IFC_B64[n & 0x3f];
    }
    return out;
}

/** @param {unknown} v */
function stepStr(v) {
    const raw = String(v ?? '');
    let out = '';
    for (let i = 0; i < raw.length; i++) {
        const code = raw.charCodeAt(i);
        if (code === 0x27) {
            out += "''";
        } else if (code === 0x5c) {
            out += '\\\\';
        } else if (code >= 0x20 && code <= 0x7e) {
            out += raw[i];
        } else if (code === 0x0a || code === 0x0d || code === 0x09) {
            out += ' ';
        } else {
            out += `\\X2\\${code.toString(16).toUpperCase().padStart(4, '0')}\\X0\\`;
        }
    }
    return `'${out}'`;
}

/** @param {number} n */
function stepReal(n) {
    if (!Number.isFinite(n)) return '0.';
    const v = Math.abs(n) < 1e-7 ? 0 : n;
    const s = Number(v.toFixed(6)).toString();
    return s.includes('.') || s.includes('e') || s.includes('E') ? s : `${s}.`;
}

/** @param {number[]} p */
function toIfcCoords(p) {
    // Cantus (+X East, +Y Up, -Z North) -> IFC (+X East, +Y North=-z, +Z Up=y)
    return /** @type {[number, number, number]} */ ([p[0], -p[2], p[1]]);
}

class StepBuilder {
    constructor() {
        /** @type {string[]} */
        this.lines = [];
        this.nextId = 1;
    }

    /**
     * Emits one STEP entity and returns its `#id` reference string.
     * @param {string} type
     * @param {string[]} args
     * @returns {string}
     */
    add(type, args) {
        const id = this.nextId++;
        this.lines.push(`#${id}=${type}(${args.join(',')});`);
        return `#${id}`;
    }

    /** @param {[number, number, number]} pt */
    pt3(pt) {
        return this.add('IFCCARTESIANPOINT', [`(${stepReal(pt[0])},${stepReal(pt[1])},${stepReal(pt[2])})`]);
    }

    /** @param {[number, number]} pt */
    pt2(pt) {
        return this.add('IFCCARTESIANPOINT', [`(${stepReal(pt[0])},${stepReal(pt[1])})`]);
    }

    /** @param {[number, number, number]} dir */
    dir3(dir) {
        const len = Math.hypot(dir[0], dir[1], dir[2]);
        const x = len > 1e-10 ? dir[0] / len : 0;
        const y = len > 1e-10 ? dir[1] / len : 0;
        const z = len > 1e-10 ? dir[2] / len : 1;
        return this.add('IFCDIRECTION', [`(${stepReal(x)},${stepReal(y)},${stepReal(z)})`]);
    }

    /** @param {[number, number]} dir */
    dir2(dir) {
        const len = Math.hypot(dir[0], dir[1]);
        const x = len > 1e-10 ? dir[0] / len : 1;
        const y = len > 1e-10 ? dir[1] / len : 0;
        return this.add('IFCDIRECTION', [`(${stepReal(x)},${stepReal(y)})`]);
    }

    /**
     * @param {[number, number, number]} origin
     * @param {[number, number, number]} [zAxis]
     * @param {[number, number, number]} [xAxis]
     */
    axis2Placement3D(origin, zAxis = [0, 0, 1], xAxis = [1, 0, 0]) {
        return this.add('IFCAXIS2PLACEMENT3D', [this.pt3(origin), this.dir3(zAxis), this.dir3(xAxis)]);
    }

    /**
     * @param {string | null} parentPlacement
     * @param {[number, number, number]} origin
     * @param {[number, number, number]} [zAxis]
     * @param {[number, number, number]} [xAxis]
     */
    localPlacement(parentPlacement, origin, zAxis = [0, 0, 1], xAxis = [1, 0, 0]) {
        return this.add('IFCLOCALPLACEMENT', [
            parentPlacement || '$',
            this.axis2Placement3D(origin, zAxis, xAxis),
        ]);
    }

    /**
     * @param {string} name
     * @param {string | number | boolean | null} value
     * @param {'str' | 'real' | 'bool'} [kind]
     */
    propSingle(name, value, kind = 'str') {
        let typed;
        if (value === null || value === undefined) {
            typed = '$';
        } else if (kind === 'real' && typeof value === 'number' && Number.isFinite(value)) {
            typed = `IFCREAL(${stepReal(value)})`;
        } else if (kind === 'bool') {
            typed = `IFCBOOLEAN(${value ? '.T.' : '.F.'})`;
        } else {
            typed = `IFCTEXT(${stepStr(value)})`;
        }
        return this.add('IFCPROPERTYSINGLEVALUE', [stepStr(name), '$', typed, '$']);
    }
}

/** @param {string} kind */
function mapElementToIfcEntity(kind) {
    switch (kind) {
        case 'wall':
        case 'retaining-wall':
        case 'screen':
            return 'IFCWALL';
        case 'pier':
        case 'column':
            return 'IFCCOLUMN';
        case 'beam':
        case 'truss':
            return 'IFCBEAM';
        case 'slab':
        case 'sill':
        case 'bench':
            return 'IFCSLAB';
        case 'roof':
        case 'lantern':
            return 'IFCROOF';
        case 'stair':
            return 'IFCSTAIR';
        case 'ramp':
            return 'IFCRAMP';
        case 'glazing':
            return 'IFCWINDOW';
        case 'water-basin':
        case 'earth-mass':
            return 'IFCGEOGRAPHICELEMENT';
        case 'handrail':
            return 'IFCRAILING';
        default:
            return 'IFCBUILDINGELEMENTPROXY';
    }
}

/** @param {string} kind */
function mapOpeningToIfcEntity(kind, glazed) {
    if (glazed || kind === 'window' || kind === 'clerestory' || kind === 'skylight' || kind === 'lantern-slit') {
        return 'IFCWINDOW';
    }
    if (kind === 'doorway' || kind === 'portal' || kind === 'gate' || kind === 'arch' || kind === 'threshold') {
        return 'IFCDOOR';
    }
    return 'IFCWINDOW';
}

/**
 * Extracts box parameters in Cantus coordinates from an element solid.
 * @param {any} el
 */
function extractBox(el) {
    const s = el?.solid;
    if (s && Array.isArray(s.origin) && Array.isArray(s.size)) {
        return {
            cx: Number(s.origin[0]) || 0,
            yBot: Number(s.origin[1]) || 0,
            cz: Number(s.origin[2]) || 0,
            dx: Math.max(0.01, Number(s.size[0]) || 0.2),
            dy: Math.max(0.01, Number(s.size[1]) || 0.2),
            dz: Math.max(0.01, Number(s.size[2]) || 0.2),
            rotationY: Number.isFinite(s.rotationY) ? Number(s.rotationY) : 0,
        };
    }
    const low = el?.bounds?.low;
    const high = el?.bounds?.high;
    if (Array.isArray(low) && Array.isArray(high)) {
        const dx = Math.max(0.01, high[0] - low[0]);
        const dy = Math.max(0.01, high[1] - low[1]);
        const dz = Math.max(0.01, high[2] - low[2]);
        return {
            cx: (low[0] + high[0]) * 0.5,
            yBot: low[1],
            cz: (low[2] + high[2]) * 0.5,
            dx,
            dy,
            dz,
            rotationY: 0,
        };
    }
    return null;
}

/**
 * Builds a valid ISO 10303-21 IFC 4.3 (`IFC4X3_ADD2`) STEP string from a Cantus BuildingModel.
 * @param {any} model
 * @param {any} [tess]
 * @param {any} [options]
 * @returns {string}
 */
export function buildModelIFC(model, tess = null, options = {}) {
    if (!model || typeof model !== 'object') {
        throw Error('buildModelIFC requires a valid BuildingModel.');
    }

    const t = ensureTessellation(model, tess);
    const sb = new StepBuilder();
    const proposalId = String(model.proposalId || 'returning-court');
    const revisionId = String(options.revisionId || model.revisionId || 'unrevisioned');
    const title = String(model.title || proposalId);
    const guid = (key) => stepStr(deterministicIfcGuid(`cantus:${proposalId}:${revisionId}:${key}`));

    const roomAcoustics = options.roomAcoustics || summarizeRoomAcoustics(model, options);
    const rooms = Array.isArray(model.rooms) ? model.rooms : [];
    const elements = Array.isArray(model.elements) ? model.elements : [];
    const openings = Array.isArray(model.openings) ? model.openings : [];
    const provenance = Array.isArray(model.provenance) ? model.provenance : [];

    // Index provenance records touching each elementId
    /** @type {Map<string, any[]>} */
    const provByElement = new Map();
    for (const p of provenance) {
        if (!p || !Array.isArray(p.elementIds)) continue;
        for (const eid of p.elementIds) {
            let list = provByElement.get(eid);
            if (!list) {
                list = [];
                provByElement.set(eid, list);
            }
            list.push(p);
        }
    }

    // Index tessellation meshGroups by elementId for mesh/curved fallback
    /** @type {Map<string, any[]>} */
    const groupsByElement = new Map();
    for (const g of t.meshGroups || []) {
        if (!g?.elementId) continue;
        let list = groupsByElement.get(g.elementId);
        if (!list) {
            list = [];
            groupsByElement.set(g.elementId, list);
        }
        list.push(g);
    }

    // Owner history
    const person = sb.add('IFCPERSON', ['$', stepStr('Cantus'), '$', '$', '$', '$', '$', '$']);
    const org = sb.add('IFCORGANIZATION', ['$', stepStr('Cantus Exchange'), stepStr('Conceptual architectural study'), '$', '$']);
    const personAndOrg = sb.add('IFCPERSONANDORGANIZATION', [person, org, '$']);
    const app = sb.add('IFCAPPLICATION', [org, stepStr('2.0'), stepStr('Cantus'), stepStr('CANTUS')]);
    const ownerHistory = sb.add('IFCOWNERHISTORY', [personAndOrg, app, '$', '.NOCHANGE.', '$', '$', '$', '0']);

    // Units (SI metres, square metres, cubic metres, radians)
    const uLength = sb.add('IFCSIUNIT', ['*', '.LENGTHUNIT.', '$', '.METRE.']);
    const uArea = sb.add('IFCSIUNIT', ['*', '.AREAUNIT.', '$', '.SQUARE_METRE.']);
    const uVol = sb.add('IFCSIUNIT', ['*', '.VOLUMEUNIT.', '$', '.CUBIC_METRE.']);
    const uAngle = sb.add('IFCSIUNIT', ['*', '.PLANEANGLEUNIT.', '$', '.RADIAN.']);
    const unitAssign = sb.add('IFCUNITASSIGNMENT', [`(${uLength},${uArea},${uVol},${uAngle})`]);

    // Representation context
    const worldOrigin = sb.axis2Placement3D([0, 0, 0], [0, 0, 1], [1, 0, 0]);
    const trueNorth = sb.dir2([0, 1]);
    const geomCtx = sb.add('IFCGEOMETRICREPRESENTATIONCONTEXT', [
        '$',
        stepStr('Model'),
        '3',
        '1.E-05',
        worldOrigin,
        trueNorth,
    ]);
    const bodyCtx = sb.add('IFCGEOMETRICREPRESENTATIONSUBCONTEXT', [
        stepStr('Body'),
        stepStr('Model'),
        '*',
        '*',
        '*',
        '*',
        geomCtx,
        '$',
        '.MODEL_VIEW.',
        '$',
    ]);

    // Spatial hierarchy: Project -> Site -> Building -> Storey
    const project = sb.add('IFCPROJECT', [
        guid('project'),
        ownerHistory,
        stepStr(title),
        stepStr(`Cantus ${SCHEMA_V2} (${proposalId})`),
        '$',
        '$',
        '$',
        `(${geomCtx})`,
        unitAssign,
    ]);

    const sitePlace = sb.localPlacement(null, [0, 0, 0]);
    const site = sb.add('IFCSITE', [
        guid('site'),
        ownerHistory,
        stepStr(`${title} Site`),
        stepStr('Conceptual study site'),
        '$',
        sitePlace,
        '$',
        '$',
        '.ELEMENT.',
        '$',
        '$',
        '$',
        '$',
        '$',
    ]);

    const bldgPlace = sb.localPlacement(sitePlace, [0, 0, 0]);
    const building = sb.add('IFCBUILDING', [
        guid('building'),
        ownerHistory,
        stepStr(title),
        stepStr(`Proposal ${proposalId}, revision ${revisionId}`),
        '$',
        bldgPlace,
        '$',
        '$',
        '.ELEMENT.',
        '$',
        '$',
        '$',
    ]);

    const storeyPlace = sb.localPlacement(bldgPlace, [0, 0, 0]);
    const storey = sb.add('IFCBUILDINGSTOREY', [
        guid('storey-0'),
        ownerHistory,
        stepStr('Level 00 — Main Floor'),
        stepStr('Primary walkable datum'),
        '$',
        storeyPlace,
        '$',
        '$',
        '.ELEMENT.',
        '0.',
    ]);

    sb.add('IFCRELAGGREGATES', [guid('agg-proj-site'), ownerHistory, '$', '$', project, `(${site})`]);
    sb.add('IFCRELAGGREGATES', [guid('agg-site-bldg'), ownerHistory, '$', '$', site, `(${building})`]);
    sb.add('IFCRELAGGREGATES', [guid('agg-bldg-storey'), ownerHistory, '$', '$', building, `(${storey})`]);

    // Project-level Pset_CantusMusicalProvenance
    const projProvProps = [
        sb.propSingle('Schema', SCHEMA_V2),
        sb.propSingle('RevisionId', revisionId),
        sb.propSingle('ProposalId', proposalId),
        sb.propSingle('ProvenanceCount', provenance.length, 'real'),
        sb.propSingle('Disclaimer', 'Conceptual architectural study only; unsuitable for construction.'),
    ];
    const projPset = sb.add('IFCPROPERTYSET', [
        guid('pset-proj-prov'),
        ownerHistory,
        stepStr('Pset_CantusMusicalProvenance'),
        '$',
        `(${projProvProps.join(',')})`,
    ]);
    sb.add('IFCRELDEFINESBYPROPERTIES', [
        guid('rel-proj-prov'),
        ownerHistory,
        '$',
        '$',
        `(${project})`,
        projPset,
    ]);

    const extDirZ = sb.dir3([0, 0, 1]);

    /**
     * Emits an IfcShapeRepresentation using IfcTriangulatedFaceSet from raw Cantus triangles.
     * @param {Float32Array | number[]} positions
     * @param {number[] | null} [indices]
     * @returns {string | null}
     */
    const emitTriangulatedShape = (positions, indices = null) => {
        if (!positions || positions.length < 9) return null;
        /** @type {string[]} */
        const ptList = [];
        /** @type {string[]} */
        const coordIdx = [];

        if (Array.isArray(indices) && indices.length >= 3) {
            const vCount = Math.floor(positions.length / 3);
            for (let i = 0; i < vCount; i++) {
                const c = toIfcCoords([positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]);
                ptList.push(`(${stepReal(c[0])},${stepReal(c[1])},${stepReal(c[2])})`);
            }
            for (let i = 0; i + 2 < indices.length; i += 3) {
                const a = indices[i] + 1;
                const b = indices[i + 1] + 1;
                const c = indices[i + 2] + 1;
                if (a >= 1 && b >= 1 && c >= 1 && a <= vCount && b <= vCount && c <= vCount) {
                    coordIdx.push(`(${a},${b},${c})`);
                }
            }
        } else {
            const vCount = Math.floor(positions.length / 3);
            const triCount = Math.floor(vCount / 3);
            for (let i = 0; i < triCount * 3; i++) {
                const c = toIfcCoords([positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]);
                ptList.push(`(${stepReal(c[0])},${stepReal(c[1])},${stepReal(c[2])})`);
            }
            for (let i = 0; i < triCount; i++) {
                const base = i * 3 + 1;
                coordIdx.push(`(${base},${base + 1},${base + 2})`);
            }
        }
        if (!ptList.length || !coordIdx.length) return null;
        const pointList = sb.add('IFCCARTESIANPOINTLIST3D', [`(${ptList.join(',')})`, '$']);
        const tfs = sb.add('IFCTRIANGULATEDFACESET', [pointList, '$', '.F.', `(${coordIdx.join(',')})`, '$']);
        return sb.add('IFCSHAPEREPRESENTATION', [bodyCtx, stepStr('Body'), stepStr('Tessellation'), `(${tfs})`]);
    };

    /**
     * Emits an IfcShapeRepresentation using IfcExtrudedAreaSolid for a box solid.
     * @param {{ dx: number, dy: number, dz: number }} box
     */
    const emitBoxExtrusion = (box) => {
        const profPlace = sb.add('IFCAXIS2PLACEMENT2D', [sb.pt2([0, 0]), sb.dir2([1, 0])]);
        const profile = sb.add('IFCRECTANGLEPROFILEDEF', [
            '.AREA.',
            '$',
            profPlace,
            stepReal(box.dx),
            stepReal(box.dz),
        ]);
        const solidPlace = sb.axis2Placement3D([0, 0, 0], [0, 0, 1], [1, 0, 0]);
        const solid = sb.add('IFCEXTRUDEDAREASOLID', [profile, solidPlace, extDirZ, stepReal(box.dy)]);
        return sb.add('IFCSHAPEREPRESENTATION', [bodyCtx, stepStr('Body'), stepStr('SweptSolid'), `(${solid})`]);
    };

    /**
     * Emits an IfcShapeRepresentation for an extruded 2D polygon in XZ.
     * @param {number[][]} polyXZ
     * @param {number} height
     */
    const emitPolyExtrusion = (polyXZ, height) => {
        const pts = polyXZ.map((p) => sb.pt2([p[0], -p[1]]));
        if (pts.length < 3) return null;
        const loop = [...pts, pts[0]];
        const curve = sb.add('IFCPOLYLINE', [`(${loop.join(',')})`]);
        const profile = sb.add('IFCARBITRARYCLOSEDPROFILEDEF', ['.AREA.', '$', curve]);
        const solidPlace = sb.axis2Placement3D([0, 0, 0], [0, 0, 1], [1, 0, 0]);
        const solid = sb.add('IFCEXTRUDEDAREASOLID', [profile, solidPlace, extDirZ, stepReal(Math.max(0.05, height))]);
        return sb.add('IFCSHAPEREPRESENTATION', [bodyCtx, stepStr('Body'), stepStr('SweptSolid'), `(${solid})`]);
    };

    // 1. Rooms -> IfcSpace
    /** @type {string[]} */
    const spaceRefs = [];
    for (const room of rooms) {
        const poly = Array.isArray(room.polygonXZ) && room.polygonXZ.length >= 3 ? room.polygonXZ : null;
        const fY = Number.isFinite(room.floorY) ? Number(room.floorY) : 0;
        const cY = Number.isFinite(room.ceilingY) ? Number(room.ceilingY) : fY + 4.0;
        const h = Math.max(0.5, cY - fY);
        const spacePlace = sb.localPlacement(storeyPlace, [0, 0, fY]);
        const shapeRep = poly ? emitPolyExtrusion(poly, h) : null;
        const prodDef = shapeRep ? sb.add('IFCPRODUCTDEFINITIONSHAPE', ['$', '$', `(${shapeRep})`]) : '$';
        const space = sb.add('IFCSPACE', [
            guid(`space:${room.id}`),
            ownerHistory,
            stepStr(room.name || room.id),
            stepStr(`${room.kind || 'space'} · beat ${room.beat || ''}`),
            '$',
            spacePlace,
            prodDef,
            stepStr(room.id),
            '.ELEMENT.',
            room.kind === 'interior' ? '.INTERNAL.' : '.EXTERNAL.',
            stepReal(fY),
        ]);
        spaceRefs.push(space);

        const ra = roomAcoustics[room.id] || {};
        const acProps = [
            sb.propSingle('RoomId', room.id),
            sb.propSingle('RoomKind', room.kind || 'interior'),
            sb.propSingle('ClearVolumeM3', Number.isFinite(room.clearVolumeM3) ? room.clearVolumeM3 : null, 'real'),
            sb.propSingle('T30_Sec', Number.isFinite(ra.t30Sec) ? ra.t30Sec : null, 'real'),
            sb.propSingle('C80_Db', Number.isFinite(ra.c80Db) ? ra.c80Db : null, 'real'),
            sb.propSingle('DaylightFactorPct', Number.isFinite(ra.dfPct) ? ra.dfPct : null, 'real'),
        ];
        const psetAc = sb.add('IFCPROPERTYSET', [
            guid(`pset-ac:${room.id}`),
            ownerHistory,
            stepStr('Pset_CantusAcoustics'),
            '$',
            `(${acProps.join(',')})`,
        ]);
        sb.add('IFCRELDEFINESBYPROPERTIES', [
            guid(`rel-ac:${room.id}`),
            ownerHistory,
            '$',
            '$',
            `(${space})`,
            psetAc,
        ]);
    }
    if (spaceRefs.length) {
        sb.add('IFCRELAGGREGATES', [guid('agg-storey-spaces'), ownerHistory, '$', '$', storey, `(${spaceRefs.join(',')})`]);
    }

    // 2. Elements -> typed IFC entities
    /** @type {string[]} */
    const containedRefs = [];
    /** @type {Map<string, string>} */
    const ifcRefByElementId = new Map();
    let triangulatedCount = 0;
    let extrudedCount = 0;

    for (const el of elements) {
        const s = el?.solid || {};
        const entityType = mapElementToIfcEntity(el.kind);
        const matKey = resolveMaterialKey(el.material || 'limestone_ashlar');
        const matDef = MATERIAL_PALETTE[matKey] || MATERIAL_PALETTE.limestone_ashlar;
        let place = storeyPlace;
        /** @type {string | null} */
        let shapeRep = null;

        if (s.shape === 'mesh' && Array.isArray(s.positions) && s.positions.length >= 9) {
            shapeRep = emitTriangulatedShape(s.positions, Array.isArray(s.indices) ? s.indices : null);
            if (shapeRep) triangulatedCount++;
        } else if (s.shape === 'wedge' || Array.isArray(s.slopeY)) {
            const groups = groupsByElement.get(el.id) || [];
            /** @type {number[]} */
            const merged = [];
            for (const g of groups) {
                const buf = t.buffers?.[g.material];
                if (buf instanceof Float32Array) {
                    const start = g.startVertex * 3;
                    const end = (g.startVertex + g.vertexCount) * 3;
                    for (let i = start; i < end; i++) merged.push(buf[i]);
                }
            }
            if (merged.length >= 9) {
                shapeRep = emitTriangulatedShape(merged, null);
                if (shapeRep) triangulatedCount++;
            }
        } else if ((s.shape === 'extruded-poly' || s.shape === 'prism') && Array.isArray(s.points) && s.points.length >= 3) {
            const y0 = Array.isArray(s.origin) && Number.isFinite(s.origin[1]) ? s.origin[1] : 0;
            const h = Number.isFinite(s.thickness) ? s.thickness : 0.3;
            place = sb.localPlacement(storeyPlace, [0, 0, y0]);
            shapeRep = emitPolyExtrusion(s.points, h);
            if (shapeRep) extrudedCount++;
        }

        if (!shapeRep) {
            const box = extractBox(el);
            if (box) {
                const origin = toIfcCoords([box.cx, box.yBot, box.cz]);
                const cosR = Math.cos(box.rotationY);
                const sinR = Math.sin(box.rotationY);
                // Cantus rotationY around +Y (East->South) maps into IFC around +Z: (cosR, sinR, 0)
                place = sb.localPlacement(storeyPlace, origin, [0, 0, 1], [cosR, sinR, 0]);
                shapeRep = emitBoxExtrusion(box);
                if (shapeRep) extrudedCount++;
            }
        }

        const prodDef = shapeRep ? sb.add('IFCPRODUCTDEFINITIONSHAPE', ['$', '$', `(${shapeRep})`]) : '$';
        /** @type {string[]} */
        const commonArgs = [
            guid(`el:${el.id}`),
            ownerHistory,
            stepStr(el.name || el.id),
            stepStr(`${el.kind || 'element'} · ${matKey}`),
            stepStr(el.kind || 'element'),
            place,
            prodDef,
            stepStr(el.id),
        ];

        // Entity-specific trailing PredefinedType argument required in IFC4X3
        let elRef;
        if (entityType === 'IFCWALL') {
            elRef = sb.add(entityType, [...commonArgs, '.SOLIDWALL.']);
        } else if (entityType === 'IFCCOLUMN') {
            elRef = sb.add(entityType, [...commonArgs, '.COLUMN.']);
        } else if (entityType === 'IFCBEAM') {
            elRef = sb.add(entityType, [...commonArgs, '.BEAM.']);
        } else if (entityType === 'IFCSLAB') {
            elRef = sb.add(entityType, [...commonArgs, el.kind === 'slab' ? '.FLOOR.' : '.NOTDEFINED.']);
        } else if (entityType === 'IFCROOF') {
            elRef = sb.add(entityType, [...commonArgs, '.FLAT_ROOF.']);
        } else if (entityType === 'IFCSTAIR') {
            elRef = sb.add(entityType, [...commonArgs, '.STRAIGHT_RUN_STAIR.']);
        } else if (entityType === 'IFCRAMP') {
            elRef = sb.add(entityType, [...commonArgs, '.STRAIGHT_RUN_RAMP.']);
        } else if (entityType === 'IFCRAILING') {
            elRef = sb.add(entityType, [...commonArgs, '.HANDRAIL.']);
        } else if (entityType === 'IFCWINDOW') {
            const box = extractBox(el);
            elRef = sb.add(entityType, [
                ...commonArgs,
                stepReal(box ? box.dy : 1.2),
                stepReal(box ? box.dx : 1.2),
                '.WINDOW.',
                '.SINGLE_PANEL.',
                '$',
            ]);
        } else if (entityType === 'IFCGEOGRAPHICELEMENT') {
            elRef = sb.add(entityType, [...commonArgs, el.kind === 'water-basin' ? '.USERDEFINED.' : '.TERRAIN.']);
        } else {
            elRef = sb.add(entityType, [...commonArgs, '.NOTDEFINED.']);
        }

        ifcRefByElementId.set(el.id, elRef);
        containedRefs.push(elRef);

        // Acoustic property set on element
        const alpha = Array.isArray(matDef.acousticAlpha) ? matDef.acousticAlpha : [0.05, 0.05, 0.05, 0.05, 0.05, 0.05];
        const alphaMean = alpha.reduce((a, b) => a + b, 0) / Math.max(1, alpha.length);
        const roomId = el.roomId || null;
        const ra = roomId ? roomAcoustics[roomId] || {} : {};
        const acProps = [
            sb.propSingle('Material', matKey),
            sb.propSingle('AcousticAlpha500Hz', alpha[2] ?? alphaMean, 'real'),
            sb.propSingle('AcousticAlphaMean', Number(alphaMean.toFixed(4)), 'real'),
            sb.propSingle('Scatter', Number.isFinite(matDef.scatter) ? matDef.scatter : 0.15, 'real'),
            sb.propSingle('RoomId', roomId),
            sb.propSingle('T30_Sec', Number.isFinite(ra.t30Sec) ? ra.t30Sec : null, 'real'),
            sb.propSingle('C80_Db', Number.isFinite(ra.c80Db) ? ra.c80Db : null, 'real'),
        ];
        const psetAc = sb.add('IFCPROPERTYSET', [
            guid(`pset-el-ac:${el.id}`),
            ownerHistory,
            stepStr('Pset_CantusAcoustics'),
            '$',
            `(${acProps.join(',')})`,
        ]);
        sb.add('IFCRELDEFINESBYPROPERTIES', [
            guid(`rel-el-ac:${el.id}`),
            ownerHistory,
            '$',
            '$',
            `(${elRef})`,
            psetAc,
        ]);

        // Musical provenance property set when provenance record references this element
        const pList = provByElement.get(el.id);
        if (pList && pList.length) {
            const p = pList[0];
            const provProps = [
                sb.propSingle('Rule', p.rule || null),
                sb.propSingle('OffSwitch', p.offSwitch || null),
                sb.propSingle('MusicalFeature', p.musicalFeature || null),
                sb.propSingle('Parameter', p.parameter || null),
                sb.propSingle('Confidence', Number.isFinite(p.confidence) ? p.confidence : null, 'real'),
                sb.propSingle('Reason', p.reason || null),
                sb.propSingle('RevisionId', revisionId),
            ];
            const psetProv = sb.add('IFCPROPERTYSET', [
                guid(`pset-el-prov:${el.id}`),
                ownerHistory,
                stepStr('Pset_CantusMusicalProvenance'),
                '$',
                `(${provProps.join(',')})`,
            ]);
            sb.add('IFCRELDEFINESBYPROPERTIES', [
                guid(`rel-el-prov:${el.id}`),
                ownerHistory,
                '$',
                '$',
                `(${elRef})`,
                psetProv,
            ]);
        }
    }

    // 3. Openings -> IfcDoor / IfcWindow (+ IfcOpeningElement void relation)
    for (const op of openings) {
        if (!op?.id || !Array.isArray(op.center)) continue;
        const w = Math.max(0.2, Number(op.width) || 1.2);
        const h = Math.max(0.2, Number(op.height) || 2.1);
        const d = Math.max(0.15, Number(op.revealDepth) || 0.45);
        const origin = toIfcCoords([op.center[0], op.center[1] - h * 0.5, op.center[2]]);
        const nx = Number(op.normal?.[0]) || 0;
        const nz = Number(op.normal?.[2]) || 1;
        // Align opening local X tangent to wall face
        /** @type {[number, number, number]} */
        const xAxis = Math.abs(nx) > Math.abs(nz) ? [0, 1, 0] : [1, 0, 0];
        const opPlace = sb.localPlacement(storeyPlace, origin, [0, 0, 1], xAxis);
        const shapeRep = emitBoxExtrusion({ dx: w, dy: h, dz: d });
        const prodDef = sb.add('IFCPRODUCTDEFINITIONSHAPE', ['$', '$', `(${shapeRep})`]);
        const opType = mapOpeningToIfcEntity(op.kind, Boolean(op.glazed));
        const opRef = sb.add(opType, [
            guid(`op:${op.id}`),
            ownerHistory,
            stepStr(op.id),
            stepStr(`${op.kind || 'opening'}${op.sealed ? ' (sealed)' : ''}`),
            stepStr(op.kind || 'opening'),
            opPlace,
            prodDef,
            stepStr(op.id),
            stepReal(h),
            stepReal(w),
            opType === 'IFCDOOR' ? '.DOOR.' : '.WINDOW.',
            opType === 'IFCDOOR' ? '.SINGLE_SWING_LEFT.' : '.SINGLE_PANEL.',
            '$',
        ]);
        containedRefs.push(opRef);

        const hostId = op.hostElementId || op.elementId;
        const hostRef = hostId ? ifcRefByElementId.get(hostId) : null;
        if (hostRef) {
            const voidEl = sb.add('IFCOPENINGELEMENT', [
                guid(`void:${op.id}`),
                ownerHistory,
                stepStr(`Void-${op.id}`),
                '$',
                '$',
                opPlace,
                prodDef,
                stepStr(`void-${op.id}`),
                '.OPENING.',
            ]);
            sb.add('IFCRELVOIDSELEMENT', [guid(`rel-void:${op.id}`), ownerHistory, '$', '$', hostRef, voidEl]);
            sb.add('IFCRELFILLSELEMENT', [guid(`rel-fill:${op.id}`), ownerHistory, '$', '$', voidEl, opRef]);
        }
    }

    if (containedRefs.length) {
        sb.add('IFCRELCONTAINEDINSPATIALSTRUCTURE', [
            guid('rel-contain-storey'),
            ownerHistory,
            stepStr('Storey Contents'),
            '$',
            `(${containedRefs.join(',')})`,
            storey,
        ]);
    }

    const timestamp = '2026-01-01T00:00:00';
    return [
        'ISO-10303-21;',
        'HEADER;',
        `FILE_DESCRIPTION(('ViewDefinition [${IFC_SCHEMA}]','Cantus Architectural Study'),'2;1');`,
        `FILE_NAME(${stepStr(`${proposalId}.ifc`)},${stepStr(timestamp)},('Cantus'),('Cantus'),'Cantus Exchange','Cantus','Conceptual study only');`,
        `FILE_SCHEMA(('${IFC_SCHEMA}'));`,
        'ENDSEC;',
        'DATA;',
        ...sb.lines,
        'ENDSEC;',
        'END-ISO-10303-21;',
        '',
    ].join('\n');
}

/**
 * Lightweight STEP SPF structural validator for automated tests and diagnostics.
 * Checks header/footer framing, duplicate IDs, dangling `#id` references, and entity counts.
 * @param {string} ifcText
 */
export function inspectIFC(ifcText) {
    const text = String(ifcText ?? '');
    const hasHeader = text.startsWith('ISO-10303-21;') && text.includes('HEADER;') && text.includes(`FILE_SCHEMA(('${IFC_SCHEMA}'));`);
    const hasData = text.includes('DATA;');
    const hasFooter = text.trimEnd().endsWith('END-ISO-10303-21;') && text.includes('ENDSEC;');

    /** @type {Set<number>} */
    const definedIds = new Set();
    /** @type {number[]} */
    const duplicateIds = [];
    /** @type {Map<string, number>} */
    const entityCounts = new Map();
    /** @type {Set<number>} */
    const referencedIds = new Set();

    const dataStart = text.indexOf('DATA;');
    const dataEnd = dataStart >= 0 ? text.indexOf('ENDSEC;', dataStart) : -1;
    const dataBlock = dataStart >= 0 && dataEnd > dataStart ? text.slice(dataStart + 5, dataEnd) : '';

    const lineRe = /^#(\d+)=([A-Z0-9_]+)\((.*)\);$/gm;
    let m;
    while ((m = lineRe.exec(dataBlock)) !== null) {
        const id = Number(m[1]);
        const entity = m[2];
        const body = m[3];
        if (definedIds.has(id)) duplicateIds.push(id);
        definedIds.add(id);
        entityCounts.set(entity, (entityCounts.get(entity) || 0) + 1);
        const refRe = /#(\d+)/g;
        let rm;
        while ((rm = refRe.exec(body)) !== null) {
            referencedIds.add(Number(rm[1]));
        }
    }

    /** @type {number[]} */
    const danglingRefs = [];
    for (const ref of referencedIds) {
        if (!definedIds.has(ref)) danglingRefs.push(ref);
    }

    return {
        ok: hasHeader && hasData && hasFooter && duplicateIds.length === 0 && danglingRefs.length === 0 && definedIds.size > 0,
        schema: IFC_SCHEMA,
        hasHeader,
        hasData,
        hasFooter,
        entityCount: definedIds.size,
        duplicateIds,
        danglingRefs,
        counts: Object.fromEntries(entityCounts),
    };
}
