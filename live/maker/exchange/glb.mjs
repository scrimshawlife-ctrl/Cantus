// @ts-check
// Binary glTF 2.0 (.glb) exporter and bounds reader for Cantus BuildingModel.

import { MATERIAL_PALETTE, resolveMaterialKey } from '../craft.mjs';
import { SCHEMA_V2, CANONICAL_UNITS } from '../schema.mjs';
import {
    fmt,
    hexToLinearRGBA,
    pad4,
    ensureTessellation,
    getMaterialAcousticSummary,
    summarizeProvenance,
    summarizeRoomAcoustics,
} from './shared.mjs';

const GLB_MAGIC = 0x46546c67; // 'glTF'
const GLB_VERSION = 2;
const GLB_CHUNK_JSON = 0x4e4f534a; // 'JSON'
const GLB_CHUNK_BIN = 0x004e4942; // 'BIN\0'

function computeFlatNormals(pos) {
    const nor = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 9) {
        const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
        const bx = pos[i + 3], by = pos[i + 4], bz = pos[i + 5];
        const cx = pos[i + 6], cy = pos[i + 7], cz = pos[i + 8];
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-10) {
            nx /= len;
            ny /= len;
            nz /= len;
        } else {
            nx = 0;
            ny = 1;
            nz = 0;
        }
        nor[i] = nx; nor[i + 1] = ny; nor[i + 2] = nz;
        nor[i + 3] = nx; nor[i + 4] = ny; nor[i + 5] = nz;
        nor[i + 6] = nx; nor[i + 7] = ny; nor[i + 8] = nz;
    }
    return nor;
}

function computePlanarUVs(pos, nor) {
    const count = pos.length / 3;
    const uvs = new Float32Array(count * 2);
    for (let v = 0; v < count; v++) {
        const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
        const ax = Math.abs(nor[v * 3]);
        const ay = Math.abs(nor[v * 3 + 1]);
        const az = Math.abs(nor[v * 3 + 2]);
        if (ay >= ax && ay >= az) {
            uvs[v * 2] = x;
            uvs[v * 2 + 1] = z;
        } else if (az >= ax) {
            uvs[v * 2] = x;
            uvs[v * 2 + 1] = y;
        } else {
            uvs[v * 2] = z;
            uvs[v * 2 + 1] = y;
        }
    }
    return uvs;
}

// ============================================================================
// 1. BINARY glTF 2.0 (.glb) EXPORTER & READ-BACK PARSER
// ============================================================================

/**
 * Builds a valid binary glTF 2.0 (.glb) in metres, Y-up, with named mesh nodes
 * per material and PBR values from MATERIAL_PALETTE, using exact vertex buffers
 * from tessellateBuildingModel(model).
 *
 * @param {any} model BuildingModel (`cantus/architecture/2`)
 * @param {any} [tess] Optional precomputed tessellation from tessellateBuildingModel(model)
 * @param {any} [options] Optional export options
 * @returns {Uint8Array} Binary .glb payload
 */
export function buildModelGLB(model, tess = null, options = {}) {
    if (!model || typeof model !== 'object') {
        throw Error('buildModelGLB requires a valid BuildingModel.');
    }
    const t = ensureTessellation(model, tess);
    const buffers = t.buffers || {};
    const normalsMap = t.normals || {};
    const uvsMap = t.uvs || {};

    const entries = Object.entries(buffers).filter(
        ([, pos]) => pos instanceof Float32Array && pos.length >= 9 && pos.length % 9 === 0,
    );
    if (entries.length === 0) {
        throw Error('buildModelGLB: tessellation contains no non-empty triangle buffers.');
    }

    const binParts = [];
    let binByteOffset = 0;

    const bufferViews = [];
    const accessors = [];
    const materials = [];
    const meshes = [];
    const nodes = [];

    const globalLow = [Infinity, Infinity, Infinity];
    const globalHigh = [-Infinity, -Infinity, -Infinity];
    let totalTriangles = 0;

    // Semantic metadata computed once per export (default-on, zero binary layout changes)
    const roomAcoustics = options.roomAcoustics || summarizeRoomAcoustics(model, options);
    const provenanceSummary = summarizeProvenance(model);
    /** @type {Record<string, { material: string, acousticAlpha: number[], scatter: number }>} */
    const materialAcousticsMap = {};
    /** @type {Map<string, { elementIds: Set<string>, roomIds: Set<string> }>} */
    const groupsByMat = new Map();
    for (const g of t.meshGroups || []) {
        if (!g?.material) continue;
        let rec = groupsByMat.get(g.material);
        if (!rec) {
            rec = { elementIds: new Set(), roomIds: new Set() };
            groupsByMat.set(g.material, rec);
        }
        if (g.elementId) rec.elementIds.add(g.elementId);
        if (g.roomId) rec.roomIds.add(g.roomId);
    }

    const appendBytes = (typedArray, target) => {
        const raw = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
        const alignedOffset = pad4(binByteOffset);
        if (alignedOffset > binByteOffset) {
            binParts.push(new Uint8Array(alignedOffset - binByteOffset));
            binByteOffset = alignedOffset;
        }
        const bvIndex = bufferViews.length;
        bufferViews.push({
            buffer: 0,
            byteOffset: binByteOffset,
            byteLength: raw.byteLength,
            ...(target ? { target } : {}),
        });
        binParts.push(raw);
        binByteOffset += raw.byteLength;
        return bvIndex;
    };

    for (const [matName, pos] of entries) {
        const vertCount = pos.length / 3;
        const triCount = vertCount / 3;
        totalTriangles += triCount;

        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < pos.length; i += 3) {
            const x = pos[i];
            const y = pos[i + 1];
            const z = pos[i + 2];
            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
                throw Error(`buildModelGLB: non-finite vertex in material "${matName}".`);
            }
            if (x < min[0]) min[0] = x;
            if (y < min[1]) min[1] = y;
            if (z < min[2]) min[2] = z;
            if (x > max[0]) max[0] = x;
            if (y > max[1]) max[1] = y;
            if (z > max[2]) max[2] = z;
        }
        for (let k = 0; k < 3; k++) {
            if (min[k] < globalLow[k]) globalLow[k] = min[k];
            if (max[k] > globalHigh[k]) globalHigh[k] = max[k];
        }

        const nor =
            normalsMap[matName] instanceof Float32Array && normalsMap[matName].length === pos.length
                ? normalsMap[matName]
                : computeFlatNormals(pos);
        const uv =
            uvsMap[matName] instanceof Float32Array && uvsMap[matName].length === vertCount * 2
                ? uvsMap[matName]
                : computePlanarUVs(pos, nor);

        // Little-endian Float32 copies (safe across architectures)
        const posBv = appendBytes(pos, 34962); // ARRAY_BUFFER
        const norBv = appendBytes(nor, 34962);
        const uvBv = appendBytes(uv, 34962);

        const posAcc = accessors.length;
        accessors.push({
            bufferView: posBv,
            componentType: 5126, // FLOAT
            count: vertCount,
            type: 'VEC3',
            min: [min[0], min[1], min[2]],
            max: [max[0], max[1], max[2]],
        });

        const norAcc = accessors.length;
        accessors.push({
            bufferView: norBv,
            componentType: 5126,
            count: vertCount,
            type: 'VEC3',
        });

        const uvAcc = accessors.length;
        accessors.push({
            bufferView: uvBv,
            componentType: 5126,
            count: vertCount,
            type: 'VEC2',
        });

        const canonicalKey = resolveMaterialKey(matName);
        const matDef = MATERIAL_PALETTE[matName] || MATERIAL_PALETTE[canonicalKey] || MATERIAL_PALETTE.limestone_ashlar;
        const matAc = getMaterialAcousticSummary(matName);
        materialAcousticsMap[matName] = matAc;
        const isTransparent = Boolean(matDef.transparent) || (matDef.opacity ?? 1) < 0.999;

        const matIndex = materials.length;
        const gltfMat = {
            name: matName,
            pbrMetallicRoughness: {
                baseColorFactor: hexToLinearRGBA(matDef.hex, matDef.opacity ?? 1),
                metallicFactor: fmt(matDef.metalness ?? 0, 4),
                roughnessFactor: fmt(matDef.roughness ?? 0.8, 4),
            },
            ...(isTransparent ? { alphaMode: 'BLEND', doubleSided: true } : { doubleSided: false }),
            extras: {
                cantusMaterial: matName,
                hex: matDef.hex,
                label: matDef.label,
                acousticAlpha: matAc.acousticAlpha,
                scatter: matAc.scatter,
            },
        };
        materials.push(gltfMat);

        const groupRec = groupsByMat.get(matName);
        const elementIds = groupRec ? Array.from(groupRec.elementIds) : [];
        const roomIds = groupRec ? Array.from(groupRec.roomIds) : [];
        const elSet = new Set(elementIds);
        const nodeProvenance = provenanceSummary
            .filter((p) => p.elementIds.some((id) => elSet.has(id)))
            .map((p) => ({ id: p.id, rule: p.rule, offSwitch: p.offSwitch, parameter: p.parameter, confidence: p.confidence }));
        /** @type {Record<string, { t30Sec: number | null, c80Db: number | null, dfPct: number | null }>} */
        const nodeRoomAcoustics = {};
        for (const rid of roomIds) {
            if (roomAcoustics[rid]) {
                nodeRoomAcoustics[rid] = {
                    t30Sec: roomAcoustics[rid].t30Sec,
                    c80Db: roomAcoustics[rid].c80Db,
                    dfPct: roomAcoustics[rid].dfPct,
                };
            }
        }
        const primaryRoomAc = roomIds.length ? nodeRoomAcoustics[roomIds[0]] || null : null;

        const meshIndex = meshes.length;
        meshes.push({
            name: matName,
            primitives: [
                {
                    attributes: {
                        POSITION: posAcc,
                        NORMAL: norAcc,
                        TEXCOORD_0: uvAcc,
                    },
                    material: matIndex,
                    mode: 4, // TRIANGLES
                },
            ],
            extras: {
                material: matName,
                triangleCount: triCount,
            },
        });

        nodes.push({
            name: matName,
            mesh: meshIndex,
            extras: {
                material: matName,
                triangleCount: triCount,
                ...(elementIds.length === 1 ? { elementId: elementIds[0] } : {}),
                elementIds,
                ...(roomIds.length === 1 ? { roomId: roomIds[0] } : {}),
                roomIds,
                acousticAlpha: matAc.acousticAlpha,
                scatter: matAc.scatter,
                provenance: nodeProvenance,
                ...(primaryRoomAc ? { t30Sec: primaryRoomAc.t30Sec, c80Db: primaryRoomAc.c80Db, dfPct: primaryRoomAc.dfPct } : {}),
                roomAcoustics: nodeRoomAcoustics,
            },
        });
    }

    const paddedBinLen = pad4(binByteOffset);
    if (paddedBinLen > binByteOffset) {
        binParts.push(new Uint8Array(paddedBinLen - binByteOffset));
        binByteOffset = paddedBinLen;
    }

    const binBuffer = new Uint8Array(binByteOffset);
    let cursor = 0;
    for (const part of binParts) {
        binBuffer.set(part, cursor);
        cursor += part.byteLength;
    }

    const bounds = {
        low: globalLow.slice(),
        high: globalHigh.slice(),
        size: [
            globalHigh[0] - globalLow[0],
            globalHigh[1] - globalLow[1],
            globalHigh[2] - globalLow[2],
        ],
    };

    const cantusMeta = {
        schema: model.schema || SCHEMA_V2,
        revisionId: options.revisionId || model.revisionId || null,
        proposal: model.proposalId || null,
        proposalId: model.proposalId || null,
        title: model.title || null,
        units: model.units || CANONICAL_UNITS,
        provenance: provenanceSummary,
        rooms: roomAcoustics,
        materials: materialAcousticsMap,
    };

    const extras = {
        schema: model.schema || SCHEMA_V2,
        revisionId: options.revisionId || model.revisionId || null,
        proposalId: model.proposalId || null,
        title: model.title || null,
        units: model.units || CANONICAL_UNITS,
        bounds,
        triangleCount: totalTriangles,
        cantus: cantusMeta,
    };

    const gltf = {
        asset: {
            version: '2.0',
            generator: 'Cantus Exchange (cantus/architecture/2)',
            extras,
        },
        scene: 0,
        scenes: [
            {
                name: model.proposalId || 'CantusBuilding',
                nodes: nodes.map((_, i) => i),
                extras,
            },
        ],
        nodes,
        meshes,
        materials,
        accessors,
        bufferViews,
        buffers: [{ byteLength: binBuffer.byteLength }],
    };

    const jsonRaw = new TextEncoder().encode(JSON.stringify(gltf));
    const jsonPaddedLen = pad4(jsonRaw.byteLength);
    const jsonChunk = new Uint8Array(jsonPaddedLen);
    jsonChunk.set(jsonRaw);
    for (let i = jsonRaw.byteLength; i < jsonPaddedLen; i++) jsonChunk[i] = 0x20; // space padding per glTF 2.0 spec

    const totalByteLength = 12 + 8 + jsonPaddedLen + 8 + binBuffer.byteLength;
    const out = new Uint8Array(totalByteLength);
    const dv = new DataView(out.buffer);

    // 12-byte GLB header
    dv.setUint32(0, GLB_MAGIC, true);
    dv.setUint32(4, GLB_VERSION, true);
    dv.setUint32(8, totalByteLength, true);

    // JSON chunk header + payload
    dv.setUint32(12, jsonPaddedLen, true);
    dv.setUint32(16, GLB_CHUNK_JSON, true);
    out.set(jsonChunk, 20);

    // BIN chunk header + payload
    const binHeaderOff = 20 + jsonPaddedLen;
    dv.setUint32(binHeaderOff, binBuffer.byteLength, true);
    dv.setUint32(binHeaderOff + 4, GLB_CHUNK_BIN, true);
    out.set(binBuffer, binHeaderOff + 8);

    return out;
}

/**
 * Independent binary glTF 2.0 (.glb) read-back parser for automated verification.
 * Reads actual Float32 vertex coordinates directly from the BIN chunk.
 *
 * @param {Uint8Array | ArrayBuffer} glbBytes
 */
export function parseGLBBounds(glbBytes) {
    const bytes = glbBytes instanceof ArrayBuffer ? new Uint8Array(glbBytes) : glbBytes;
    if (!(bytes instanceof Uint8Array) || bytes.byteLength < 20) {
        throw Error('parseGLBBounds: input is not a valid GLB buffer.');
    }
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const magic = dv.getUint32(0, true);
    const version = dv.getUint32(4, true);
    const totalLength = dv.getUint32(8, true);

    if (magic !== GLB_MAGIC) throw Error(`parseGLBBounds: invalid GLB magic 0x${magic.toString(16)}.`);
    if (version !== 2) throw Error(`parseGLBBounds: unsupported glTF version ${version}.`);
    if (totalLength !== bytes.byteLength) {
        throw Error(`parseGLBBounds: declared length ${totalLength} !== actual ${bytes.byteLength}.`);
    }

    let offset = 12;
    let json = null;
    let binSlice = null;

    while (offset + 8 <= bytes.byteLength) {
        const chunkLen = dv.getUint32(offset, true);
        const chunkType = dv.getUint32(offset + 4, true);
        const dataStart = offset + 8;
        const dataEnd = dataStart + chunkLen;
        if (dataEnd > bytes.byteLength) {
            throw Error('parseGLBBounds: truncated GLB chunk.');
        }
        if (chunkType === GLB_CHUNK_JSON) {
            const text = new TextDecoder().decode(bytes.subarray(dataStart, dataEnd));
            json = JSON.parse(text);
        } else if (chunkType === GLB_CHUNK_BIN) {
            binSlice = bytes.subarray(dataStart, dataEnd);
        }
        offset = dataEnd;
    }

    if (!json || !binSlice) {
        throw Error('parseGLBBounds: missing JSON or BIN chunk in GLB.');
    }

    const binDv = new DataView(binSlice.buffer, binSlice.byteOffset, binSlice.byteLength);
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    let triangleCount = 0;
    let vertexCount = 0;

    for (const mesh of json.meshes || []) {
        for (const prim of mesh.primitives || []) {
            const posIdx = prim.attributes?.POSITION;
            if (posIdx === undefined) continue;
            const acc = json.accessors[posIdx];
            const bv = json.bufferViews[acc.bufferView];
            if (acc.componentType !== 5126 || acc.type !== 'VEC3') {
                throw Error('parseGLBBounds: unsupported POSITION accessor format.');
            }
            const stride = bv.byteStride || 12;
            const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
            for (let i = 0; i < acc.count; i++) {
                const p = base + i * stride;
                const x = binDv.getFloat32(p, true);
                const y = binDv.getFloat32(p + 4, true);
                const z = binDv.getFloat32(p + 8, true);
                if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
                    throw Error('parseGLBBounds: non-finite vertex coordinate found in GLB BIN buffer.');
                }
                if (x < low[0]) low[0] = x;
                if (y < low[1]) low[1] = y;
                if (z < low[2]) low[2] = z;
                if (x > high[0]) high[0] = x;
                if (y > high[1]) high[1] = y;
                if (z > high[2]) high[2] = z;
            }
            vertexCount += acc.count;
            if (prim.indices !== undefined) {
                const idxAcc = json.accessors[prim.indices];
                triangleCount += Math.floor(idxAcc.count / 3);
            } else {
                triangleCount += Math.floor(acc.count / 3);
            }
        }
    }

    if (vertexCount === 0) {
        throw Error('parseGLBBounds: GLB contains zero vertices.');
    }

    return {
        bounds: {
            low,
            high,
            size: [high[0] - low[0], high[1] - low[1], high[2] - low[2]],
        },
        triangleCount,
        vertexCount,
        nodes: (json.nodes || []).map((n) => n.name),
        materials: (json.materials || []).map((m) => m.name),
        extras: json.scenes?.[0]?.extras || json.asset?.extras || null,
        json,
    };
}
