// Browser/worker runtime decoder for build-time deflated validation JSON packs.
// Reuses fflate (already bundled via Three.js addons) with zero new dependencies.
import { inflateSync } from 'three/addons/libs/fflate.module.js';

const decoder = new TextDecoder();

export function createValidationLoader(base64) {
    let cache;
    return (name) => {
        if (!cache) {
            const binary = atob(base64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            cache = JSON.parse(decoder.decode(inflateSync(bytes)));
        }
        return cache[name];
    };
}
