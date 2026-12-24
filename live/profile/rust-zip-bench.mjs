// Alternating Node/V8 comparison of the project export with fflate and the
// Rust/Wasm ZIP kernel. Outputs an ignored machine-specific report; timings
// are not CI criteria. Usage: node live/profile/rust-zip-bench.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { resolve } from 'node:path';
import { unzipSync, zipSync } from 'three/addons/libs/fflate.module.js';
import { createRustZip } from '../maker/exchange/zip-rust.mjs';
import { rustZipStats } from '../maker/exchange/zip-backend.mjs';
import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { defaults as plateDefaults } from '../maker/plate.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import { buildModelExportPackage } from '../maker/exchange.mjs';
import { createDesignRevision } from '../maker/schema.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const round = (n) => Math.round(n * 100) / 100;
const stats = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const q = (f) => sorted[Math.floor((sorted.length - 1) * f)];
    return { p50: round(q(0.5)), p95: round(q(0.95)), min: round(sorted[0]), max: round(sorted.at(-1)) };
};
const entriesEqual = (a, b, label) => {
    const left = unzipSync(a);
    const right = unzipSync(b);
    assert.deepEqual(Object.keys(left), Object.keys(right), `${label}: entry names/order`);
    for (const name of Object.keys(left)) {
        assert.ok(Buffer.from(left[name]).equals(Buffer.from(right[name])), `${label}: ${name} differs`);
    }
    return Object.keys(left).length;
};

const bytes = new Uint8Array(await readFile(resolve('rust/artifacts/cantus_zip.wasm')));
globalThis.__CANTUS_RUST_ZIP__ = createRustZip(bytes);
globalThis.__CANTUS_ZIP_PILOT__ = true;
const events = demonstrationForces();
const duration = Math.max(...events.map((event) => event.end));
const analysis = analyzeEvents(events, duration, { kind: 'BWV 846' });
const recipe = returningCourtExampleRecipe();
const generated = generateBuildingModel(analysis, recipe, { ...plateDefaults });
const clean = { ...generated };
delete clean.buffers;
delete clean.normals;
delete clean.uvs;
const revision = createDesignRevision({ analysis, recipe, plate: { ...plateDefaults }, model: clean });
const tess = tessellateBuildingModel(revision.model);

function run(backend) {
    globalThis.__CANTUS_ZIP_BACKEND__ = backend;
    const start = performance.now();
    const pkg = buildModelExportPackage(revision, tess);
    const totalMs = performance.now() - start;
    assert.equal(rustZipStats.lastBackend, backend);
    return { totalMs, zipMs: rustZipStats.lastMs, pkg };
}

// Correctness: compare complete exports and the raw fflate baseline.
const js = run('js');
const rust = run('rust');
assert.equal(entriesEqual(js.pkg.zipBytes, rust.pkg.zipBytes, 'project export'), 11);
const direct = zipSync(js.pkg.files, { level: 6 });
assert.equal(entriesEqual(js.pkg.zipBytes, direct, 'JS bridge vs fflate'), 11);
assert.equal(js.pkg.revision.revisionId, rust.pkg.revision.revisionId);
for (let i = 0; i < 3; i++) {
    run('js');
    run('rust');
}

// ABBA-style alternating order across repeated trials.
const total = { js: [], rust: [] };
const zip = { js: [], rust: [] };
for (let i = 0; i < 24; i++) {
    for (const backend of i % 2 ? ['rust', 'js'] : ['js', 'rust']) {
        const measured = run(backend);
        total[backend].push(measured.totalMs);
        zip[backend].push(measured.zipMs);
    }
}
const report = {
    generatedAt: new Date().toISOString(),
    environment: {
        node: process.version,
        v8: process.versions.v8,
        platform: process.platform,
        arch: process.arch,
        cpu: os.cpus()[0]?.model,
        logicalProcessors: os.cpus().length,
    },
    operation: 'buildModelExportPackage(returning-court, default options)',
    trialsPerBackend: 24,
    wasm: { bytes: bytes.byteLength, sha256: sha256(bytes) },
    rustConfig: { crate: 'miniz_oxide 0.8.9', minizLevel: 5 },
    fflateConfig: { level: 6 },
    outputs: {
        jsZipBytes: js.pkg.zipBytes.byteLength,
        rustZipBytes: rust.pkg.zipBytes.byteLength,
        archiveSizeIncreasePct: round((rust.pkg.zipBytes.byteLength / js.pkg.zipBytes.byteLength - 1) * 100),
        rustSha256: sha256(rust.pkg.zipBytes),
        entriesVerifiedIdentical: 11,
        revisionId: rust.pkg.revision.revisionId,
    },
    endToEndMs: {
        js: { ...stats(total.js), samples: total.js.map(round) },
        rust: { ...stats(total.rust), samples: total.rust.map(round) },
    },
    zipStageMs: {
        js: { ...stats(zip.js), samples: zip.js.map(round) },
        rust: { ...stats(zip.rust), samples: zip.rust.map(round) },
    },
};
report.endToEndMs.p50ImprovementPct = round((1 - report.endToEndMs.rust.p50 / report.endToEndMs.js.p50) * 100);
report.endToEndMs.p95ImprovementPct = round((1 - report.endToEndMs.rust.p95 / report.endToEndMs.js.p95) * 100);
report.zipStageMs.p50Speedup = round(report.zipStageMs.js.p50 / report.zipStageMs.rust.p50);
report.limits = [
    'Single-machine Node/V8 measurement, not browser end-to-end latency or a portable performance guarantee.',
    'Compressed ZIP bytes differ because the encoders differ; every uncompressed entry and project revision matched.',
    'The Rust archive is larger because miniz level 5 trades some compression ratio for speed.',
];
await mkdir('reports/rust-pilot', { recursive: true });
await writeFile('reports/rust-pilot/zip-bench.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
