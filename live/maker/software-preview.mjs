import { Matrix4, Vector3 } from 'three';

// Orthographic projection has a constant w, so depth and world height
// interpolate linearly across a triangle. Keep the original mesh for export.
export class SoftwarePreview {
    constructor(canvas) {
        this.domElement = canvas;
        this.ctx = canvas.getContext('2d');
        this.clippingPlanes = [];
    }

    setSize(w, h) {
        const scale = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1500000 / (w * h)));
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
        if (this.image?.width === w && this.image?.height === h) return;
        this.domElement.width = w;
        this.domElement.height = h;
        this.image = this.ctx.createImageData(w, h);
        this.depth = new Float32Array(w * h);
    }

    render(group, camera) {
        if (!this.image) return;
        const { width: w, height: h, data } = this.image;
        const depth = this.depth;
        const top = this.clippingPlanes[0]?.constant ?? Infinity;
        data.fill(0);
        depth.fill(Infinity);
        camera.updateMatrixWorld();
        const projection = new Matrix4().multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse,
        );
        const a = new Vector3(),
            b = new Vector3(),
            c = new Vector3(),
            normal = new Vector3();
        const sun = new Vector3(-1.2, 2.7, 1.6).normalize();
        function project(point, positions, index) {
            point.fromBufferAttribute(positions, index).applyMatrix4(projection);
            point.x = ((1 + point.x) * w) / 2;
            point.y = ((1 - point.y) * h) / 2;
        }
        for (const mesh of group.children) {
            const { position, normal: normals } = mesh.geometry.attributes;
            const rgb = mesh.material.color.getHex();
            for (let i = 0; i < position.count; i += 3) {
                const y0 = position.getY(i),
                    y1 = position.getY(i + 1),
                    y2 = position.getY(i + 2);
                if (Math.min(y0, y1, y2) > top) continue;
                project(a, position, i);
                project(b, position, i + 1);
                project(c, position, i + 2);
                const bx = b.x - a.x,
                    by = b.y - a.y,
                    cx = c.x - a.x,
                    cy = c.y - a.y;
                const area = bx * cy - by * cx;
                if (Math.abs(area) < 1e-8) continue;
                const left = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
                const right = Math.min(w, Math.ceil(Math.max(a.x, b.x, c.x)));
                const start = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
                const end = Math.min(h, Math.ceil(Math.max(a.y, b.y, c.y)));
                if (left >= right || start >= end) continue;
                normal.fromBufferAttribute(normals, i);
                if (area > 0) normal.negate();
                const light = 0.62 + 0.14 * normal.y + 0.47 * Math.max(0, normal.dot(sun));
                const red = (rgb >> 16) * light;
                const green = ((rgb >> 8) & 255) * light;
                const blue = (rgb & 255) * light;
                for (let y = start; y < end; y++) {
                    const dy = y + 0.5 - a.y;
                    for (let x = left; x < right; x++) {
                        const dx = x + 0.5 - a.x;
                        const u = (dx * cy - dy * cx) / area;
                        const v = (dy * bx - dx * by) / area;
                        if (u < 0 || v < 0 || u + v > 1) continue;
                        if (y0 + u * (y1 - y0) + v * (y2 - y0) > top) continue;
                        const z = a.z + u * (b.z - a.z) + v * (c.z - a.z);
                        const p = y * w + x;
                        if (z < -1 || z > 1 || z >= depth[p]) continue;
                        depth[p] = z;
                        data[4 * p] = red;
                        data[4 * p + 1] = green;
                        data[4 * p + 2] = blue;
                        data[4 * p + 3] = 255;
                    }
                }
            }
        }
        this.ctx.putImageData(this.image, 0, 0);
    }
}
