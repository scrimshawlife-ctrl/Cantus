import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { createRustZip, getDefaultRustZip } from '../maker/exchange/zip-rust.mjs';
import { rustZipStats, zipProjectFiles } from '../maker/exchange/zip-backend.mjs';
import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { defaults as plateDefaults } from '../maker/plate.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import { buildModelExportPackage } from '../maker/exchange.mjs';
import { createDesignRevision } from '../maker/schema.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const artifact = `${root}rust/artifacts/cantus_zip.wasm`;
const bytes = new Uint8Array(readFileSync(artifact));
const encoder = new TextEncoder();

function withEncoder(fn) {
    const saved = {
        pilot: globalThis.__CANTUS_ZIP_PILOT__,
        backend: globalThis.__CANTUS_ZIP_BACKEND__,
        injected: globalThis.__CANTUS_RUST_ZIP__,
    };
    try {
        globalThis.__CANTUS_ZIP_PILOT__ = true;
        globalThis.__CANTUS_RUST_ZIP__ = createRustZip(bytes);
        return fn();
    } finally {
        if (saved.pilot === undefined) delete globalThis.__CANTUS_ZIP_PILOT__;
        else globalThis.__CANTUS_ZIP_PILOT__ = saved.pilot;
        if (saved.backend === undefined) delete globalThis.__CANTUS_ZIP_BACKEND__;
        else globalThis.__CANTUS_ZIP_BACKEND__ = saved.backend;
        if (saved.injected === undefined) delete globalThis.__CANTUS_RUST_ZIP__;
        else globalThis.__CANTUS_RUST_ZIP__ = saved.injected;
    }
}

function equalBytes(actual, expected, label) {
    assert.equal(actual.byteLength, expected.byteLength, `${label}: length`);
    assert.ok(Buffer.from(actual).equals(Buffer.from(expected)), `${label}: exact bytes`);
}

test('checked-in Wasm is import-free, exposes the pinned ABI, and matches its checksum', () => {
    const digest = createHash('sha256').update(bytes).digest('hex');
    const pinned = readFileSync(`${artifact}.sha256`, 'utf8').trim().split(/\s+/)[0];
    assert.equal(digest, pinned);
    const module = new WebAssembly.Module(bytes);
    assert.deepEqual(WebAssembly.Module.imports(module), []);
    const names = WebAssembly.Module.exports(module).map((entry) => entry.name);
    for (const required of [
        'memory',
        'cantus_abi_version',
        'cantus_alloc',
        'cantus_free',
        'cantus_zip_create',
        'cantus_last_ptr',
        'cantus_last_len',
    ]) {
        assert.ok(names.includes(required), `missing export ${required}`);
    }
    const instance = new WebAssembly.Instance(module, {});
    assert.equal(instance.exports.cantus_abi_version(), 1);
});

test('Rust ZIP round-trips stored, deflated, empty, binary, and repeated entries', () => {
    const rustZip = createRustZip(bytes);
    const entries = {
        'repeat.txt': encoder.encode('the same line\n'.repeat(4096)),
        'empty': new Uint8Array(0),
        'random.bin': Uint8Array.from({ length: 4097 }, (_, i) => (Math.imul(i, 2654435761) >>> 24) & 255),
        'tiny.txt': encoder.encode('abc'),
    };
    const first = rustZip(entries, { level: 5 });
    const second = rustZip(entries, { level: 5 });
    equalBytes(first, second, 'deterministic archive');
    const unpacked = unzipSync(first);
    assert.deepEqual(Object.keys(unpacked), Object.keys(entries));
    for (const [name, value] of Object.entries(entries)) equalBytes(unpacked[name], value, name);
    // Empty archive is a valid EOCD-only ZIP.
    assert.equal(unzipSync(rustZip({})).constructor, Object);
});

test('raw adapter rejects invalid arguments and missing or malformed modules', () => {
    const rustZip = createRustZip(bytes);
    assert.throws(() => rustZip({ 'x': encoder.encode('x') }, { level: 11 }), /Invalid deflate level/);
    assert.throws(() => rustZip({ 'x': 'not bytes' }), /must be bytes/);
    assert.throws(() => createRustZip(new Uint8Array(0)), /missing/);
    assert.throws(() => createRustZip(encoder.encode('not wasm')), /WebAssembly/);
    assert.equal(getDefaultRustZip(), null, 'normal Node imports embed only the null stub');
});

test('forced Rust project export preserves every file and is byte-identical when repeated', () => {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((event) => event.end));
    const analysis = analyzeEvents(events, duration, { kind: 'BWV 846' });
    const recipe = returningCourtExampleRecipe();
    const model = generateBuildingModel(analysis, recipe, { ...plateDefaults });
    const clean = { ...model };
    delete clean.buffers;
    delete clean.normals;
    delete clean.uvs;
    const revision = createDesignRevision({ analysis, recipe, plate: { ...plateDefaults }, model: clean });
    const tess = tessellateBuildingModel(revision.model);
    withEncoder(() => {
        globalThis.__CANTUS_ZIP_BACKEND__ = 'js';
        const js = buildModelExportPackage(revision, tess);
        const beforeRust = rustZipStats.rust;
        globalThis.__CANTUS_ZIP_BACKEND__ = 'rust';
        const rust = buildModelExportPackage(revision, tess);
        const repeat = buildModelExportPackage(revision, tess);
        assert.equal(rustZipStats.rust, beforeRust + 2, 'Rust backend was actually called');
        equalBytes(rust.zipBytes, repeat.zipBytes, 'Rust archive reproducibility');
        // fflate stamps archives with the current time, so JS archives are not
        // expected to be byte-identical between calls; their entries are
        // checked below. The Rust path uses a fixed DOS timestamp.
        assert.deepEqual(Object.keys(rust.files), Object.keys(js.files));
        assert.equal(rust.revision.revisionId, js.revision.revisionId);
        assert.deepEqual(rust.revision.model, js.revision.model);
        const jsEntries = unzipSync(js.zipBytes);
        const rustEntries = unzipSync(rust.zipBytes);
        assert.deepEqual(Object.keys(rustEntries), Object.keys(jsEntries));
        for (const name of Object.keys(jsEntries)) equalBytes(rustEntries[name], jsEntries[name], name);
        assert.ok(rust.zipBytes.byteLength > 0 && rust.zipBytes.byteLength < js.zipBytes.byteLength * 1.1);
    });
});

test('automatic mode falls back to JS when embedded bytes are unavailable; forced Rust fails', () => {
    withEncoder(() => {
        // Override the injected pilot function with the ordinary null stub.
        delete globalThis.__CANTUS_RUST_ZIP__;
        const files = { 'x.txt': encoder.encode('x'.repeat(100)) };
        globalThis.__CANTUS_ZIP_BACKEND__ = 'auto';
        const out = zipProjectFiles(files, { level: 6 });
        equalBytes(unzipSync(out)['x.txt'], files['x.txt'], 'fallback output');
        assert.match(rustZipStats.fallbackReason, /did not initialize/);
        globalThis.__CANTUS_ZIP_BACKEND__ = 'rust';
        assert.throws(() => zipProjectFiles(files), /did not initialize/);
    });
});
