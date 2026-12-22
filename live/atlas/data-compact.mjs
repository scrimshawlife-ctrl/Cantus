// Browser/worker runtime decoder for build-time deflated offline payloads.
// Reuses fflate (already bundled via Three.js addons) with zero new dependencies.
import { inflateSync } from 'three/addons/libs/fflate.module.js';

const decoder = new TextDecoder();

export function inflateText(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return decoder.decode(inflateSync(bytes));
}

export function createTextLoader(base64) {
    let cache;
    return () => (cache ??= inflateText(base64));
}

export function createValidationLoader(base64) {
    let cache;
    return (name) => (cache ??= JSON.parse(inflateText(base64)))[name];
}
