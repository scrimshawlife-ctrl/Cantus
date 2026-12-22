import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { createDeflatedTextPlugin, createValidationPackPlugin } from '../build.mjs';
import { donorModel } from '../atlas/late-field.mjs';

const execFileAsync = promisify(execFile);

const BASELINE_BUNDLE_BYTES = 5_937_462;
const MIN_SAVINGS_BYTES = 307_200; // 300 KiB
const MAX_TARGET_BYTES = BASELINE_BUNDLE_BYTES - MIN_SAVINGS_BYTES; // 5,630,262

const MAIN_VALIDATION_FILES = [
    'surveys.json',
    'local.json',
    'decay.json',
    'offset.json',
    'eindhoven.json',
    'finite.json',
    'york.json',
    'ensemble.json',
    'risers.json',
    'directional.json',
    'calibration.json',
    'pantheon-ambient.json',
];

const WORKER_VALIDATION_FILES = ['eindhoven.json', 'offset.json'];

async function loadBundledValidation(files) {
    const imports = files
        .map((f, i) => `import d${i} from './docs/validation/${f}' with { type: 'json' };`)
        .join('\n');
    const exportsObj = files.map((f, i) => `${JSON.stringify(f)}: d${i}`).join(', ');
    const plugin = await createValidationPackPlugin(files, { root: process.cwd() });
    const res = await build({
        bundle: true,
        write: false,
        format: 'cjs',
        platform: 'neutral',
        target: 'es2022',
        minify: true,
        legalComments: 'none',
        charset: 'utf8',
        plugins: [plugin],
        stdin: {
            contents: `${imports}\nmodule.exports = { ${exportsObj} };`,
            resolveDir: process.cwd(),
            sourcefile: 'weight-parity-entry.js',
        },
    });
    const code = res.outputFiles[0].text;
    const mod = { exports: {} };
    // Execute the bundled neutral JS module in memory using Function constructor.
    new Function('module', 'exports', code)(mod, mod.exports);
    return { data: mod.exports, bundledBytes: Buffer.byteLength(code) };
}

async function bundleSurveyPanels(withPack) {
    const plugins = withPack ? [await createValidationPackPlugin(MAIN_VALIDATION_FILES, { root: process.cwd() })] : [];
    const res = await build({
        bundle: true,
        write: false,
        format: 'cjs',
        platform: 'neutral',
        target: 'es2022',
        minify: true,
        legalComments: 'none',
        charset: 'utf8',
        plugins,
        stdin: {
            contents: `
                import { surveyPanel } from './live/atlas/panel-evidence.mjs';
                import { surveyEvidence } from './live/atlas/study-actions.mjs';
                import { surveys } from './live/atlas/surveys.mjs';
                module.exports = { surveyPanel, surveyEvidence, surveys };
            `,
            resolveDir: process.cwd(),
            sourcefile: 'weight-panel-entry.js',
        },
    });
    const mod = { exports: {} };
    new Function('module', 'exports', res.outputFiles[0].text)(mod, mod.exports);
    return mod.exports;
}

test('all 12 validation JSONs round-trip 100% identically through the main pack plugin', async () => {
    const { data, bundledBytes } = await loadBundledValidation(MAIN_VALIDATION_FILES);
    let rawMinSum = 0;
    for (const file of MAIN_VALIDATION_FILES) {
        const raw = await readFile(resolve('docs/validation', file), 'utf8');
        const expected = JSON.parse(raw);
        rawMinSum += Buffer.byteLength(JSON.stringify(expected));
        assert.deepStrictEqual(data[file], expected, `Mismatch in ${file}`);
    }
    assert.ok(
        bundledBytes < rawMinSum * 0.4,
        `Expected packed main bundle (${bundledBytes} B) to be < 40% of minified JSON (${rawMinSum} B)`,
    );
});

test('ATLAS_WORKER validation pack matches untouched eindhoven.json and offset.json 100% including donorModel', async () => {
    const { data } = await loadBundledValidation(WORKER_VALIDATION_FILES);
    for (const file of WORKER_VALIDATION_FILES) {
        const expected = JSON.parse(await readFile(resolve('docs/validation', file), 'utf8'));
        assert.deepStrictEqual(data[file], expected, `Worker mismatch in ${file}`);
        for (const site of expected.records) {
            assert.deepStrictEqual(
                donorModel(data[file].records, site),
                donorModel(expected.records, site),
                `donorModel mismatch in ${file} for radius=${site.radius} deg=${site.degrees}`,
            );
        }
    }
});

test('every survey site evidence record and rendered surveyPanel HTML matches untouched JSON identically', async () => {
    const [packed, plain] = await Promise.all([bundleSurveyPanels(true), bundleSurveyPanels(false)]);
    assert.deepStrictEqual(Object.keys(packed.surveys), Object.keys(plain.surveys));
    for (const id of Object.keys(plain.surveys)) {
        assert.deepStrictEqual(packed.surveyEvidence(id), plain.surveyEvidence(id), `surveyEvidence(${id})`);
        const htmlPacked = packed.surveyPanel({ id, mode: plain.surveys[id].mode || 'reference' });
        const htmlPlain = plain.surveyPanel({ id, mode: plain.surveys[id].mode || 'reference' });
        assert.equal(htmlPacked, htmlPlain, `surveyPanel HTML mismatch for ${id}`);
    }
});

test('deflated text pack plugin round-trips worker source lazily and byte-identically', async () => {
    const { writeFile, mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = await mkdtemp(join(tmpdir(), 'cantus-pdf-pack-'));
    try {
        const target = join(dir, 'consumer.mjs');
        await writeFile(target, 'export const getPdf = () => PDF_BUNDLE;\n', 'utf8');
        const sample = '/* PDF worker é — \\n "\\\" */' + 'function f(a){return a+1;}'.repeat(200);
        const stats = {};
        const plugin = createDeflatedTextPlugin('PDF_BUNDLE', '__cantusPdfBundle', sample, {
            root: process.cwd(),
            targetFile: target,
            stats,
        });
        const res = await build({
            bundle: true,
            write: false,
            format: 'cjs',
            platform: 'neutral',
            target: 'es2022',
            minify: true,
            legalComments: 'none',
            charset: 'utf8',
            plugins: [plugin],
            entryPoints: [target],
        });
        const mod = { exports: {} };
        new Function('module', 'exports', res.outputFiles[0].text)(mod, mod.exports);
        assert.equal(mod.exports.getPdf(), sample);
        assert.ok(stats.base64Bytes < stats.rawBytes, 'expected deflated base64 < raw bytes');
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('offline bundle recovers >= 300 KiB vs 03733f5, keeps MAX_BUNDLE_BYTES = 6_000_000 and connect-src none', async () => {
    const buildSrc = await readFile('live/build.mjs', 'utf8');
    assert.match(buildSrc, /const MAX_BUNDLE_BYTES = 6_000_000;/);

    const { stdout } = await execFileAsync(process.execPath, ['live/build.mjs'], {
        cwd: process.cwd(),
    });
    const html = await readFile('Cantus Live.html', 'utf8');
    const bytes = Buffer.byteLength(html);

    assert.ok(
        bytes <= MAX_TARGET_BYTES,
        `Cantus Live.html (${bytes} B) exceeds target <= ${MAX_TARGET_BYTES} B (need >= ${MIN_SAVINGS_BYTES} B savings vs ${BASELINE_BUNDLE_BYTES} B)`,
    );
    assert.match(html, /connect-src 'none'/);
    // Per-module size report must be emitted on build.
    assert.match(stdout, /Bundle breakdown|Top modules/i);
    assert.match(stdout, /PDF_BUNDLE/);
    assert.match(stdout, /ATLAS_WORKER/);
    assert.match(stdout, /MESH_WORKER/);
});
