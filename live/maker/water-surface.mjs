// Render-only reflecting basins. Geometry stays out of tessellation, picking,
// and CAD export. WebGPU uses WaterMesh when the backend can host it; every
// other path gets a depth-tinted standard surface with shoreline fade.

import * as T from 'three';
import { WaterMesh } from 'three/addons/objects/WaterMesh.js';

function waterNormalTexture() {
    const size = 32;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = (x + 0.5) / size;
            const v = (y + 0.5) / size;
            const nx = Math.sin(u * Math.PI * 6) * 0.35 + Math.cos(v * Math.PI * 4) * 0.2;
            const ny = Math.cos(u * Math.PI * 5) * 0.3 + Math.sin(v * Math.PI * 7) * 0.18;
            const i = (y * size + x) * 4;
            data[i] = Math.round((nx * 0.5 + 0.5) * 255);
            data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
            data[i + 2] = 255;
            data[i + 3] = 255;
        }
    }
    const texture = new T.DataTexture(data, size, size, T.RGBAFormat);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.colorSpace = T.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
}

function shorelineGeometry(basin) {
    const width = Math.max(0.4, basin.maxX - basin.minX);
    const depth = Math.max(0.4, basin.maxZ - basin.minZ);
    const geo = new T.PlaneGeometry(width, depth, 12, 12);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const alphas = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const edge = Math.min(width * 0.5 - Math.abs(x), depth * 0.5 - Math.abs(z));
        const fade = Math.max(0, Math.min(1, edge / 0.55));
        colors[i * 3] = fade;
        colors[i * 3 + 1] = fade;
        colors[i * 3 + 2] = fade;
        alphas[i] = 0.28 + 0.64 * fade;
        pos.setY(i, 0.012 * Math.sin((x + basin.minX) * 1.7) * Math.cos((z + basin.minZ) * 1.3));
    }
    geo.setAttribute('color', new T.BufferAttribute(colors, 3));
    geo.setAttribute('shore', new T.BufferAttribute(alphas, 1));
    geo.computeVertexNormals();
    return geo;
}

function fallbackMaterial(palette) {
    // WaterMesh needs a native WebGPU backend. WebGL2 and software paths use
    // MeshStandardMaterial, which this renderer already draws for the building.
    const color = palette?.water || [0.18, 0.40, 0.46];
    const mat = new T.MeshStandardMaterial({
        color: new T.Color(color[0], color[1], color[2]),
        roughness: 0.08,
        metalness: 0.12,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        vertexColors: true,
        envMapIntensity: 1.35,
    });
    mat.userData = { materialKey: 'water_basin', isWater: true };
    return mat;
}

export function createWaterSurface(basins, options = {}) {
    const group = new T.Group();
    group.name = 'cantus-water';
    const palette = options.palette;
    const sun = options.sun || [0.83, 0.53, 0.176];
    const native = Boolean(options.webgpu);
    const meshes = [];
    let normals = null;
    if (!Array.isArray(basins) || basins.length === 0) {
        return {
            group,
            meshes,
            basins: [],
            dispose() {},
            setSun() {},
        };
    }
    if (native) normals = waterNormalTexture();
    for (const basin of basins) {
        const geo = shorelineGeometry(basin);
        let mesh;
        if (native && normals) {
            try {
                mesh = new WaterMesh(geo, {
                    waterNormals: normals,
                    alpha: 0.86,
                    size: 1.4,
                    resolutionScale: options.quality === 'high' ? 0.5 : 0.35,
                    sunColor: options.sunColor || 0xffe4bc,
                    sunDirection: new T.Vector3(sun[0], sun[1], sun[2]),
                    waterColor: new T.Color(...(palette?.water || [0.22, 0.38, 0.42])),
                    distortionScale: 8,
                });
            } catch {
                mesh = new T.Mesh(geo, fallbackMaterial(palette));
            }
        } else {
            mesh = new T.Mesh(geo, fallbackMaterial(palette));
        }
        mesh.name = basin.id;
        mesh.position.set(
            (basin.minX + basin.maxX) * 0.5,
            basin.floorY + 0.015,
            (basin.minZ + basin.maxZ) * 0.5,
        );
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.renderOrder = 1;
        mesh.userData = { basinId: basin.id, roomId: basin.roomId, renderOnly: true };
        group.add(mesh);
        meshes.push(mesh);
    }
    return {
        group,
        meshes,
        basins,
        setSun(direction, colorHex) {
            for (const mesh of meshes) {
                if (mesh.isWaterMesh && mesh.sunDirection) {
                    mesh.sunDirection.value.set(direction[0], direction[1], direction[2]);
                    if (colorHex != null) mesh.sunColor.value.setHex(colorHex);
                }
            }
        },
        dispose() {
            for (const mesh of meshes) {
                mesh.geometry?.dispose();
                if (mesh.material && !mesh.material.isWaterMaterial) mesh.material.dispose?.();
            }
            normals?.dispose();
            group.clear();
        },
    };
}
