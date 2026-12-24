// Opt-in kernel profiling for the Rust/Wasm pilot. This is not part of the
// shipped document and its timings are observations, not golden values.
//
// Usage:
//   node live/profile/run.mjs [--scenario name[,name]] [--json path] [--top N]
import inspector from 'node:inspector';
import { performance } from 'node:perf_hooks';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { target } from '../tests/print-fixture.mjs';
import { findStaffs } from '../maker/staff.mjs';
import { analyzePage } from '../maker/heads.mjs';
import { analyzeAudio, analyzeEvents, separateHarmonicPercussive } from '../maker/analysis.mjs';
import { demonstrationForces } from '../audio.mjs';
import { defaults as plateDefaults } from '../maker/plate.mjs';
import {
    PROPOSAL_IDS,
    generateBuildingModel,
    returningCourtExampleRecipe,
} from '../maker/proposals.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import { buildModelExportPackage } from '../maker/exchange.mjs';
import { createDesignRevision, defaultRecipe, validateBuildingModel } from '../maker/schema.mjs';
import { evaluateRoomAcoustics } from '../maker/acoustics.mjs';
import { optimizeAcousticParameters } from '../maker/inverse-acoustics.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const option = (name, fallback = null) => {
    const index = args.indexOf(name);
    return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const topN = Number(option('--top', '12'));

const round = (n) => Math.round(n * 1000) / 1000;
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))];
const summarize = (samples) => {
    const sorted = [...samples].sort((a, b) => a - b);
    return {
        n: sorted.length,
        p50: round(quantile(sorted, 0.5)),
        p95: round(quantile(sorted, 0.95)),
        worst: round(sorted.at(-1)),
        mean: round(sorted.reduce((a, b) => a + b, 0) / sorted.length),
    };
};

function measure(fn) {
    const start = performance.now();
    const result = fn();
    return { ms: performance.now() - start, result };
}

// --- Deterministic inputs -------------------------------------------------

function scannedPage() {
    // Six ledger rows from the repository's existing synthetic pitch chart.
    // This produces a dense, deterministic page without adding binary fixtures.
    const width = 1275;
    const rowHeight = 240;
    const rows = 6;
    const row = target({ width, height: rowHeight, gap: 15 });
    const gray = new Uint8Array(width * rowHeight * rows).fill(255);
    for (let i = 0; i < rows; i++) gray.set(row.gray, i * rowHeight * width);
    return { gray, width, height: rowHeight * rows };
}

function recording() {
    const sampleRate = 24000;
    const seconds = 24;
    const n = sampleRate * seconds;
    const samples = new Float32Array(n);
    let state = 123456789;
    for (let i = 0; i < n; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) | 0;
        const t = i / sampleRate;
        const noise = state / 2147483648;
        samples[i] =
            0.12 * Math.sin(2 * Math.PI * 220 * t) +
            0.04 * noise * (0.5 + 0.5 * Math.sin(2 * Math.PI * 1.7 * t));
    }
    return { samples, sampleRate };
}

function proposal(proposalId) {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    const analysis = analyzeEvents(events, duration, {
        kind: 'BWV 846',
        info: 'Bach · Prelude in C major (1866 Bach-Gesellschaft)',
    });
    const recipe = proposalId === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(proposalId);
    const model = generateBuildingModel(analysis, recipe, { ...plateDefaults });
    const clean = { ...model };
    delete clean.buffers;
    delete clean.normals;
    delete clean.uvs;
    const revision = createDesignRevision({
        analysis,
        recipe,
        plate: { ...plateDefaults },
        model: clean,
    });
    const validation = validateBuildingModel(revision.model);
    const tess = tessellateBuildingModel(revision.model);
    const exportPackage = buildModelExportPackage(revision, tess);
    return { revision, validation, tess, exportPackage };
}

// --- CPU sampling ---------------------------------------------------------

function createCpuSampler() {
    let session = null;
    let active = false;
    const post = (method, params = {}) =>
        new Promise((resolvePost, reject) => {
            session.post(method, params, (error, value) => (error ? reject(error) : resolvePost(value)));
        });
    return {
        async start() {
            session = new inspector.Session();
            session.connect();
            await post('Profiler.enable');
            await post('Profiler.setSamplingInterval', { interval: 100 });
            await post('Profiler.start');
            active = true;
        },
        async stop() {
            if (!active) return [];
            const { profile } = await post('Profiler.stop');
            active = false;
            session.disconnect();
            session = null;
            const byFunction = new Map();
            for (const node of profile.nodes) {
                if (!node.hitCount) continue;
                const frame = node.callFrame;
                const name = frame.functionName || '(anonymous)';
                if (name === '(idle)' || name === '(program)') continue;
                let url = frame.url || '';
                if (url.startsWith('file:')) {
                    try {
                        url = relative(repoRoot, fileURLToPath(url)).replaceAll('\\', '/');
                    } catch {
                        // Keep an unreadable URL as-is rather than losing the sample.
                    }
                }
                const key = `${name} @ ${url || '(native)'}:${frame.lineNumber + 1}`;
                byFunction.set(key, (byFunction.get(key) || 0) + node.hitCount);
            }
            const total = [...byFunction.values()].reduce((a, b) => a + b, 0) || 1;
            return [...byFunction.entries()]
                .map(([fn, hits]) => ({ fn, hits, approxMs: round((hits * 0.1)), sharePct: round((hits / total) * 100) }))
                .sort((a, b) => b.hits - a.hits)
                .slice(0, topN);
        },
    };
}

// --- Scenarios ------------------------------------------------------------

const scenarios = {
    async 'omr.page'({ sample, profile }) {
        const { gray, width, height } = scannedPage();
        let noteCount = 0;
        const run = () => {
            const t0 = performance.now();
            const staffs = findStaffs(gray, width, height);
            const t1 = performance.now();
            const page = analyzePage(staffs);
            const t2 = performance.now();
            noteCount = page.rows.reduce((n, row) => n + row.notes.length, 0);
            return { staffMs: t1 - t0, headsMs: t2 - t1, totalMs: t2 - t0 };
        };
        await profile(async () => {
            run();
            run();
            for (let i = 0; i < 10; i++) {
                const result = run();
                sample('omr.page', result.totalMs);
                sample('omr.findStaffs', result.staffMs);
                sample('omr.analyzePage', result.headsMs);
            }
        });
        return { bytes: gray.byteLength, width, height, notesDetected: noteCount };
    },

    async 'audio.analysis'({ sample, profile }) {
        const { samples, sampleRate } = recording();
        let events = 0;
        await profile(async () => {
            for (let i = 0; i < 8; i++) {
                const whole = measure(() => analyzeAudio([samples], sampleRate, { kind: 'Recording', info: 'profile' }));
                sample('audio.analyzeAudio', whole.ms);
                events = whole.result.events?.length ?? whole.result.groups?.length ?? whole.result.notes?.length ?? 0;
                const hpss = measure(() => separateHarmonicPercussive([samples], sampleRate));
                sample('audio.separateHarmonicPercussive', hpss.ms);
            }
        });
        return { samples: samples.length, sampleRate, seconds: samples.length / sampleRate, events };
    },

    async 'model.export'({ sample, profile }) {
        const summary = {};
        for (const id of PROPOSAL_IDS) {
            // Build once outside the CPU profile to keep one-time module/JIT
            // costs visible in the end-to-end baseline.
            const cold = measure(() => proposal(id));
            sample(`model.${id}.cold`, cold.ms);
            const first = cold.result;
            summary[id] = {
                triangles: first.tess.stats?.totalTriangles ?? first.tess.triangleCount ?? null,
                files: Object.keys(first.exportPackage.files).length,
                zipBytes: first.exportPackage.zipBytes.byteLength,
                valid: first.validation.ok,
            };
            await profile(async () => {
                for (let i = 0; i < 4; i++) {
                    const whole = measure(() => proposal(id));
                    sample(`model.${id}.total`, whole.ms);
                }
            });
        }
        return summary;
    },

    async 'acoustic.tune'({ sample, profile }) {
        const events = demonstrationForces();
        const duration = Math.max(...events.map((e) => e.end));
        const analysis = analyzeEvents(events, duration, { kind: 'BWV 846' });
        const model = generateBuildingModel(analysis, returningCourtExampleRecipe(), { ...plateDefaults });
        const base = evaluateRoomAcoustics(model);
        // Warm up module caches and JIT before measuring.
        optimizeAcousticParameters(model, 'recital-court', { baselineResponse: base });
        let evaluations = 0;
        await profile(async () => {
            for (let i = 0; i < 5; i++) {
                const whole = measure(() =>
                    optimizeAcousticParameters(model, 'recital-court', { baselineResponse: base }),
                );
                sample('acoustic.optimize', whole.ms);
                evaluations = whole.result.evaluations;
            }
        });
        return { optimizerEvaluations: evaluations };
    },
};

// Keep unknown names in the list so the validation below reports them instead
// of silently filtering the request down to a successful empty/no-op report.
const requested = option('--scenario', Object.keys(scenarios).join(',')).split(',');
for (const name of requested) {
    if (!(name in scenarios)) throw Error(`Unknown profiling scenario: ${name}`);
}

const report = {
    generatedAt: new Date().toISOString(),
    environment: {
        node: process.version,
        v8: process.versions.v8,
        platform: process.platform,
        arch: process.arch,
        cpu: (await import('node:os')).cpus()[0]?.model,
        logicalProcessors: (await import('node:os')).cpus().length,
    },
    limits: [
        'Microbenchmark timings are hardware- and runtime-specific; no timing threshold is enforced.',
        'Sampling self-time is approximate and excludes idle/program samples.',
        'Node scenarios isolate compute kernels; they are not browser end-to-end latency.',
    ],
    scenarios: {},
};

for (const name of requested) {
    if (name === 'audio.analysis' || name === 'omr.page') {
        // Dedicated JIT warm-up per module owner only; the scenario's own
        // warm-up calls are included in its profile setup, not its sample set.
        if (name === 'omr.page') {
            const page = scannedPage();
            analyzePage(findStaffs(page.gray, page.width, page.height));
        } else {
            const { samples, sampleRate } = recording();
            analyzeAudio([samples], sampleRate, { kind: 'Recording', info: 'warmup' });
        }
    }
    const samples = {};
    const sample = (key, ms) => {
        (samples[key] ||= []).push(ms);
    };
    const profiler = createCpuSampler();
    const hotByFunction = new Map();
    const profile = async (work) => {
        await profiler.start();
        try {
            await work();
        } finally {
            const samples = await profiler.stop();
            for (const entry of samples) {
                const existing = hotByFunction.get(entry.fn);
                if (existing) existing.hits += entry.hits;
                else hotByFunction.set(entry.fn, { ...entry });
            }
        }
    };
    const scenario = scenarios[name];
    const started = performance.now();
    const details = await scenario({ sample, profile });
    const elapsed = performance.now() - started;
    report.scenarios[name] = {
        elapsedMs: round(elapsed),
        rssMiB: round(process.memoryUsage().rss / 2 ** 20),
        details,
        timings: Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, summarize(values)])),
        hot: (() => {
            const all = [...hotByFunction.values()];
            const total = all.reduce((sum, entry) => sum + entry.hits, 0) || 1;
            return all
                .map((entry) => ({
                    ...entry,
                    approxMs: round(entry.hits * 0.1),
                    sharePct: round((entry.hits / total) * 100),
                }))
                .sort((a, b) => b.hits - a.hits)
                .slice(0, topN);
        })(),
    };
    console.log(`\n## ${name} (${round(elapsed)} ms)`);
    for (const [key, value] of Object.entries(report.scenarios[name].timings)) {
        console.log(`  ${key}: p50 ${value.p50} ms, p95 ${value.p95} ms, worst ${value.worst} ms (n=${value.n})`);
    }
    for (const line of report.scenarios[name].hot.slice(0, Math.min(topN, 8))) {
        console.log(`    ${line.approxMs.toFixed(1).padStart(8)} ms ${line.sharePct.toFixed(1).padStart(5)}%  ${line.fn}`);
    }
}

const jsonPath = option('--json', 'reports/rust-pilot/profile.json');
const absoluteJson = resolve(repoRoot, jsonPath);
await mkdir(dirname(absoluteJson), { recursive: true });
await writeFile(absoluteJson, JSON.stringify(report, null, 2) + '\n');
console.log(`\nWrote ${relative(repoRoot, absoluteJson)}`);
