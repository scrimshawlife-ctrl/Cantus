// Raw WebAssembly adapter for the Rust ZIP kernel. No network or filesystem
// access: the module is a self-contained byte sequence supplied by the build.
import EMBEDDED_WASM_BASE64 from './zip-wasm-bytes.mjs';

const REQUIRED_EXPORTS = [
    'memory',
    'cantus_alloc',
    'cantus_free',
    'cantus_abi_version',
    'cantus_zip_create',
    'cantus_last_ptr',
    'cantus_last_len',
];

function decodeBase64(text) {
    if (typeof atob === 'function') {
        const raw = atob(text);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        return bytes;
    }
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(text, 'base64'));
    throw Error('No base64 decoder is available for the embedded ZIP module');
}

/**
 * Compile the checked-in kernel once and return a synchronous ZIP encoder.
 * `bytes` is the raw .wasm module, used by tests and the embedded pilot build.
 */
export function createRustZip(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
        throw Error('Rust ZIP module bytes are missing');
    }
    const module = new WebAssembly.Module(bytes);
    const imports = WebAssembly.Module.imports(module);
    if (imports.length) throw Error('Rust ZIP module has unexpected imports');
    const instance = new WebAssembly.Instance(module, {});
    const exports = instance.exports;
    for (const name of REQUIRED_EXPORTS) {
        if (!(name in exports)) throw Error(`Rust ZIP module is missing export ${name}`);
    }
    if (exports.cantus_abi_version() !== 1) throw Error('Unsupported Rust ZIP ABI version');
    const memory = exports.memory;
    const encoder = new TextEncoder();

    return function zipWithRust(files, options = {}) {
        const level = options.level ?? 6;
        if (!Number.isInteger(level) || level < 0 || level > 10) throw Error('Invalid deflate level');
        if (!files || typeof files !== 'object') throw TypeError('ZIP entries must be an object');
        const entries = Object.entries(files).map(([name, value]) => {
            if (typeof name !== 'string' || name.length === 0) throw TypeError('Invalid ZIP entry name');
            const encodedName = encoder.encode(name);
            if (encodedName.length > 65535) throw Error('ZIP entry name is too long');
            if (!(value instanceof Uint8Array)) throw TypeError(`ZIP entry ${name} must be bytes`);
            return { encodedName, value };
        });
        let inputBytes = 4;
        for (const entry of entries) {
            if (entry.encodedName.length + entry.value.byteLength > 0xffff_ffff) throw Error('ZIP input is too large');
            inputBytes += 8 + entry.encodedName.length + entry.value.byteLength;
        }
        if (inputBytes > 0x7fff_ffff) throw Error('ZIP input exceeds the Wasm allocator limit');

        // Allocate after computing the exact size so this needs only one input
        // allocation per archive. `memory.buffer` is refreshed after allocation.
        const inputPtr = exports.cantus_alloc(inputBytes) >>> 0;
        if (inputPtr === 0) throw Error('Rust ZIP input allocation failed');
        try {
            let view = new DataView(memory.buffer);
            view.setUint32(inputPtr, entries.length, true);
            let cursor = inputPtr + 4;
            for (const { encodedName, value } of entries) {
                view.setUint32(cursor, encodedName.length, true);
                view.setUint32(cursor + 4, value.byteLength, true);
                cursor += 8;
                new Uint8Array(memory.buffer, cursor, encodedName.length).set(encodedName);
                cursor += encodedName.length;
                new Uint8Array(memory.buffer, cursor, value.byteLength).set(value);
                cursor += value.byteLength;
            }
            const status = exports.cantus_zip_create(inputPtr, inputBytes, level) | 0;
            if (status !== 0) throw Error(`Rust ZIP kernel rejected the archive (status ${status})`);
            const outputPtr = exports.cantus_last_ptr() >>> 0;
            const outputLen = exports.cantus_last_len() >>> 0;
            if (outputPtr === 0 || outputLen === 0) throw Error('Rust ZIP kernel returned an empty result');
            // Copy before any later allocation can grow memory or replace the
            // kernel's result buffer.
            return new Uint8Array(memory.buffer, outputPtr, outputLen).slice();
        } finally {
            exports.cantus_free(inputPtr, inputBytes);
        }
    };
}

let defaultZip;
let defaultFailed = false;

/** Lazily instantiate the embedded pilot module. Returns null after failure. */
export function getDefaultRustZip() {
    if (!EMBEDDED_WASM_BASE64) return null;
    if (defaultFailed) return null;
    if (!defaultZip) {
        try {
            defaultZip = createRustZip(decodeBase64(EMBEDDED_WASM_BASE64));
        } catch (error) {
            defaultFailed = true;
            if (typeof console !== 'undefined') console.warn('Cantus ZIP pilot falling back to JS:', error.message);
            return null;
        }
    }
    return defaultZip;
}

/** Test helper; does not affect modules created explicitly with `createRustZip`. */
export function resetDefaultRustZip() {
    defaultZip = undefined;
    defaultFailed = false;
}

/** Decode the embedded module without instantiating it (size accounting/tests). */
export function embeddedRustZipBytes() {
    return EMBEDDED_WASM_BASE64 ? decodeBase64(EMBEDDED_WASM_BASE64) : null;
}
