// Project ZIP backend selection for the Rust/Wasm pilot. The ordinary build
// has RUST_ZIP_PILOT=false and takes the original fflate path unchanged.
import { zipSync } from 'three/addons/libs/fflate.module.js';
import { getDefaultRustZip } from './zip-rust.mjs';

export const rustZipStats = { rust: 0, js: 0, fallbackReason: null, lastBackend: null, lastMs: null };
// QA builds get a stable reference for timing and backend assertions. Source
// imports (Node tests/benchmarks) expose it too; ordinary production builds do
// not add any QA timing object to the global namespace.
const qaBuild = typeof QA_BUILD !== 'undefined' && QA_BUILD;
if (typeof globalThis !== 'undefined' && (qaBuild || typeof RUST_ZIP_PILOT === 'undefined')) {
    globalThis.__CANTUS_ZIP_STATS__ = rustZipStats;
}

function backendOverride() {
    return typeof globalThis !== 'undefined' ? globalThis.__CANTUS_ZIP_BACKEND__ : undefined;
}

// fflate level 6 measured slowest here. miniz level 5 is ~2x faster on the
// reference ZIP while producing an archive about 2.6% larger. Rust levels are
// miniz levels (0..=10); project exports intentionally make this trade-off.
const PILOT_RUST_LEVEL = 5;

/**
 * Encode project files as a ZIP. The public contract is the same mapping of
 * names to bytes accepted by fflate.zipSync; compressed bytes are deliberately
 * not required to equal fflate's output, while every uncompressed entry is.
 */
export function zipProjectFiles(files, options = {}) {
    const pilotEnabled =
        (typeof RUST_ZIP_PILOT !== 'undefined' && RUST_ZIP_PILOT) || globalThis.__CANTUS_ZIP_PILOT__ === true;
    const override = backendOverride();
    if (override === 'js') {
        const started = performance.now();
        const output = zipSync(files, options);
        rustZipStats.js++;
        rustZipStats.lastBackend = 'js';
        rustZipStats.lastMs = performance.now() - started;
        return output;
    }
    if (!pilotEnabled) {
        if (override === 'rust') throw Error('Rust ZIP backend requested in a non-pilot build');
        const started = performance.now();
        const output = zipSync(files, options);
        rustZipStats.js++;
        rustZipStats.lastBackend = 'js';
        rustZipStats.lastMs = performance.now() - started;
        return output;
    }
    try {
        const injected = globalThis.__CANTUS_RUST_ZIP__;
        const rustZip = typeof injected === 'function' ? injected : getDefaultRustZip();
        if (!rustZip) throw Error('Rust ZIP module did not initialize');
        const started = performance.now();
        const output = rustZip(files, { ...options, level: PILOT_RUST_LEVEL });
        rustZipStats.rust++;
        rustZipStats.lastBackend = 'rust';
        rustZipStats.lastMs = performance.now() - started;
        return output;
    } catch (error) {
        if (override === 'rust') throw error;
        rustZipStats.js++;
        rustZipStats.fallbackReason = error?.message || String(error);
        const started = performance.now();
        const output = zipSync(files, options);
        rustZipStats.lastBackend = 'js';
        rustZipStats.lastMs = performance.now() - started;
        return output;
    }
}
