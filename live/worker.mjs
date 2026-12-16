import { meshHall } from './mesh.mjs';
self.onmessage = ({ data: { id, bays, config } }) => {
    try {
        const raw = meshHall({ bays }, config),
            geometry = {};
        for (const [key, arr] of Object.entries(raw)) {
            geometry[key] = new Float32Array(arr);
        }
        self.postMessage(
            { id, geometry },
            Object.values(geometry).map((g) => g.buffer),
        );
    } catch (e) {
        self.postMessage({ id, error: e.message });
    }
};
