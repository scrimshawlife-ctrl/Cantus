// The distribution is one offline document. File URLs never fetch modules.
import { build, transform } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const exclude = /<\/script/i;
const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const options = {
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    legalComments: 'none',
    minify: true,
    charset: 'utf8',
    metafile: true,
};

export const MAIN_VALIDATION_FILES = [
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

export const WORKER_VALIDATION_FILES = ['eindhoven.json', 'offset.json'];

// Build-time lossless validation JSON packer. Source files under docs/validation/
// are never modified; every imported JSON resolves to a bit-for-bit identical
// parsed object inflated once synchronously via the already-bundled fflate library.
export async function createValidationPackPlugin(files, { root = repoRoot, stats = null } = {}) {
    const allowed = new Set(files);
    const valDir = resolve(root, 'docs/validation');
    const loaderPath = resolve(root, 'live/atlas/data-compact.mjs');
    const combined = {};
    let rawMinBytes = 0;
    for (const file of files) {
        const raw = await readFile(resolve(valDir, file), 'utf8');
        const parsed = JSON.parse(raw);
        combined[file] = parsed;
        rawMinBytes += Buffer.byteLength(JSON.stringify(parsed));
    }
    const packed = deflateRawSync(JSON.stringify(combined), { level: 9 });
    const base64 = packed.toString('base64');
    if (stats) {
        stats.files = files.length;
        stats.rawMinBytes = rawMinBytes;
        stats.deflatedBytes = packed.length;
        stats.base64Bytes = Buffer.byteLength(base64);
    }
    const packId = '\0cantus-validation-pack';
    return {
        name: 'cantus-validation-pack',
        setup(b) {
            b.onResolve({ filter: /\.json$/ }, (args) => {
                if (args.kind !== 'import-statement') return null;
                const resolved = resolve(args.resolveDir, args.path);
                if (dirname(resolved) !== valDir) return null;
                const file = basename(resolved);
                if (!allowed.has(file)) return null;
                return { path: file, namespace: 'cantus-validation-entry' };
            });
            b.onResolve({ filter: /^\0cantus-validation-pack$/ }, () => ({
                path: packId,
                namespace: 'cantus-validation-pack',
            }));
            b.onLoad({ filter: /.*/, namespace: 'cantus-validation-entry' }, (args) => ({
                contents: `import { get } from ${JSON.stringify(packId)};\nexport default get(${JSON.stringify(args.path)});`,
                loader: 'js',
            }));
            b.onLoad({ filter: /.*/, namespace: 'cantus-validation-pack' }, () => ({
                contents: `import { createValidationLoader } from ${JSON.stringify(loaderPath)};\nexport const get = createValidationLoader(${JSON.stringify(base64)});`,
                loader: 'js',
                resolveDir: root,
            }));
        },
    };
}

// Build-time lossless lazy text packer for large embedded worker strings (e.g. PDF_BUNDLE).
// Decodes synchronously on first use only via the already-bundled fflate library,
// preserving byte-identical worker source with zero startup cost.
export function createDeflatedTextPlugin(symbol, exportName, text, { root = repoRoot, targetFile, stats = null } = {}) {
    const loaderPath = resolve(root, 'live/atlas/data-compact.mjs');
    const resolvedTarget = resolve(root, targetFile);
    const rawBytes = Buffer.byteLength(text);
    const packed = deflateRawSync(text, { level: 9 });
    const base64 = packed.toString('base64');
    const packId = `\0cantus-text-pack-${exportName}`;
    const symbolRe = new RegExp(`\\b${symbol}\\b`, 'g');
    if (stats) {
        stats.rawBytes = rawBytes;
        stats.deflatedBytes = packed.length;
        stats.base64Bytes = Buffer.byteLength(base64);
    }
    return {
        name: `cantus-text-pack-${exportName}`,
        setup(b) {
            b.onResolve({ filter: new RegExp(`^\\0cantus-text-pack-${exportName}$`) }, () => ({
                path: packId,
                namespace: 'cantus-text-pack',
            }));
            b.onLoad({ filter: /.*/, namespace: 'cantus-text-pack' }, () => ({
                contents: `import { createTextLoader } from ${JSON.stringify(loaderPath)};\nexport const ${exportName} = createTextLoader(${JSON.stringify(base64)});`,
                loader: 'js',
                resolveDir: root,
            }));
            b.onLoad({ filter: /\.mjs$/ }, async (args) => {
                if (resolve(args.path) !== resolvedTarget) return null;
                const src = await readFile(args.path, 'utf8');
                const replaced = src.replace(symbolRe, `${exportName}()`);
                if (replaced === src) {
                    throw Error(`Expected ${symbol} reference in ${targetFile}`);
                }
                return {
                    contents: `import { ${exportName} } from ${JSON.stringify(packId)};\n${replaced}`,
                    loader: 'js',
                    resolveDir: dirname(args.path),
                };
            });
        },
    };
}

function formatBytes(n) {
    return n.toLocaleString('en-US') + ' B';
}

export function formatBundleReport({
    htmlBytes,
    maxBytes,
    mainBytes,
    mainMeta,
    workers,
    cssRawBytes,
    cssMinBytes,
    templateBytes,
    creditsBytes,
    mainValStats,
    workerValStats,
    wasm,
}) {
    const out = Object.values(mainMeta.outputs)[0];
    const entries = Object.entries(out.inputs)
        .map(([k, v]) => [k, v.bytesInOutput])
        .sort((a, b) => b[1] - a[1]);
    const groups = new Map();
    for (const [k, b] of entries) {
        let g;
        if (k.startsWith('cantus-text-pack:')) g = 'PDF_BUNDLE (deflated)';
        else if (k.startsWith('cantus-validation-')) g = 'validation pack (deflated)';
        else if (k.startsWith('docs/validation/')) g = 'docs/validation/*.json';
        else if (k.includes('three.webgpu')) g = 'three/webgpu';
        else if (k.includes('three.core')) g = 'three/core';
        else if (k.includes('three.module')) g = 'three/webgl (three.module)';
        else if (k.includes('three.tsl')) g = 'three/tsl';
        else if (k.includes('three/examples/jsm')) g = 'three/addons';
        else if (k.includes('node_modules/pdfjs-dist')) g = 'pdfjs-dist';
        else if (k.startsWith('live/maker/')) g = 'live/maker/*';
        else if (k.startsWith('live/atlas/')) g = 'live/atlas/*';
        else g = 'other';
        groups.set(g, (groups.get(g) || 0) + b);
    }
    const lines = [
        `Bundle breakdown (${formatBytes(htmlBytes)} / ${formatBytes(maxBytes)} budget):`,
        `  main.js:       ${formatBytes(mainBytes)}`,
        `  PDF_BUNDLE:    ${formatBytes(workers.pdfRaw)} raw / ${formatBytes(workers.pdfDeflated)} deflated / ${formatBytes(workers.pdfEnc)} b64 embedded`,
        `  ATLAS_WORKER:  ${formatBytes(workers.atlasRaw)} raw / ${formatBytes(workers.atlasEnc)} embedded`,
        `  MESH_WORKER:   ${formatBytes(workers.meshRaw)} raw / ${formatBytes(workers.meshEnc)} embedded`,
        `  SCORE_READER:  ${formatBytes(workers.readerRaw)} raw / ${formatBytes(workers.readerEnc)} embedded`,
        `  CSS:           ${formatBytes(cssMinBytes)} minified (${formatBytes(cssRawBytes)} raw)`,
        `  HTML shell:    ${formatBytes(templateBytes)}`,
        `  Credits:       ${formatBytes(creditsBytes)}`,
        ...(wasm ? [`  Rust ZIP Wasm: ${formatBytes(wasm.rawBytes)} raw / ${formatBytes(wasm.base64Bytes)} base64 embedded`] : []),
        `  Validation:    main ${mainValStats.files} files ${formatBytes(mainValStats.rawMinBytes)} min-JSON -> ${formatBytes(mainValStats.deflatedBytes)} deflated (${formatBytes(mainValStats.base64Bytes)} b64); worker ${workerValStats.files} files ${formatBytes(workerValStats.rawMinBytes)} min-JSON -> ${formatBytes(workerValStats.deflatedBytes)} deflated (${formatBytes(workerValStats.base64Bytes)} b64)`,
        'Top modules (main):',
    ];
    for (const [k, b] of entries.slice(0, 15)) {
        lines.push(`  ${String(b).padStart(9)}  ${k}`);
    }
    lines.push('Groups (main):');
    for (const [g, b] of [...groups.entries()].sort((a, b) => b[1] - a[1])) {
        lines.push(`  ${String(b).padStart(9)}  ${g}`);
    }
    return lines.join('\n');
}

async function minifyCss(text) {
    return (await transform(text, { loader: 'css', minify: true, charset: 'utf8' })).code;
}

// The Rust/Wasm pilot embeds the checked-in module as base64. Ordinary builds
// resolve the same import to a null stub and never ship or instantiate it.
function createRustZipPackPlugin(base64) {
    const stub = resolve(repoRoot, 'live/maker/exchange/zip-wasm-bytes.mjs');
    const virtualId = '\0cantus-rust-zip-bytes';
    return {
        name: 'cantus-rust-zip-bytes',
        setup(b) {
            b.onResolve({ filter: /^\.\/zip-wasm-bytes\.mjs$/ }, (args) => {
                const candidate = resolve(args.resolveDir, args.path);
                return candidate.toLowerCase() === stub.toLowerCase()
                    ? { path: virtualId, namespace: 'cantus-rust-zip' }
                    : null;
            });
            b.onLoad({ filter: /.*/, namespace: 'cantus-rust-zip' }, () => ({
                contents: `export default ${JSON.stringify(base64)};`,
                loader: 'js',
            }));
        },
    };
}

// PDF.js normally loads its image decoders from separate resource URLs.
// Compile its JavaScript fallbacks into the embedded worker. The embedding
// itself has no wasm dependency, eval permission, CDN, file server or network.
const pdfRoot = resolve(dirname(require.resolve('pdfjs-dist')), '..');
async function pdfBundle() {
    const source = await readFile(resolve(pdfRoot, 'legacy/build/pdf.worker.mjs'), 'utf8');
    const linked = source.replace(
        /await import\(\s*\/\*webpackIgnore: true\*\/\s*\/\*@vite-ignore\*\/\s*`\$\{WasmImage\.#wasmUrl\}\$\{this\._noWasmFilename\}`\)/,
        "(this._noWasmFilename.startsWith('jbig2') ? await import('./wasm/jbig2_nowasm_fallback.js') : await import('./wasm/openjpeg_nowasm_fallback.js'))",
    );
    if (linked === source)
        throw Error('Review PDF.js offline decoder links after upgrading the package.');
    return build({
        ...options,
        format: 'iife',
        define: { 'import.meta.url': 'self.location.href' },
        stdin: { contents: linked, resolveDir: pdfRoot, sourcefile: 'cantus-pdf-worker.mjs' },
    });
}
async function notices() {
    const docs = await Promise.all(
        [
            'LICENSE',
            'wasm/LICENSE_JBIG2',
            'wasm/LICENSE_OPENJPEG',
            'wasm/LICENSE_PDFJS_JBIG2',
            'wasm/LICENSE_PDFJS_OPENJPEG',
            'wasm/LICENSE_QCMS',
            'wasm/LICENSE_PDFJS_QCMS',
        ].map((k) => readFile(resolve(pdfRoot, k), 'utf8')),
    );
    docs.push(
        'core-js 3.51.0 (PDF.js compatibility build)',
        ...(await Promise.all([
            readFile('live/maker/core-js-LICENSE.txt', 'utf8'),
            readFile('live/maker/Bravura-LICENSE.txt', 'utf8'),
        ])),
    );
    return (
        'PDF.js 6.5.438, adapted for offline decoding. Copyright Mozilla Foundation.\n' +
        docs.join('\n')
    ).replaceAll('--', '- -');
}
// Credit the Three.js and fflate copies that are bundled, read from the
// installed package, so a dependency update cannot leave the credits stale.
const threeRoot = resolve(dirname(require.resolve('three')), '..');
async function bundledVersions() {
    const [pkg, fflate] = await Promise.all([
        readFile(resolve(threeRoot, 'package.json'), 'utf8'),
        readFile(resolve(threeRoot, 'examples/jsm/libs/fflate.module.js'), 'utf8'),
    ]);
    const three = /^0\.(\d+)\.\d+$/.exec(JSON.parse(pkg).version)?.[1];
    const deflate = /^version (\d+\.\d+\.\d+)$/m.exec(fflate.slice(0, 400))?.[1];
    if (!three || !deflate) throw Error('Unreadable Three.js or fflate version');
    return { three: 'r' + three, fflate: deflate };
}

async function runBuild() {
    const qaBuild = process.argv.includes('--qa');
    // Rust ZIP deflate passed its parity and end-to-end gates and is the
    // default project export backend. `--no-rust-pilot` builds the original
    // JS-only document for comparison. The explicit pilot flag keeps its
    // separately named artifact for browser experiments.
    const rustPilot = !process.argv.includes('--no-rust-pilot');
    const isolatedOutput = process.argv.includes('--rust-pilot') || !rustPilot;
    const mainValStats = {};
    const workerValStats = {};
    const [mainPackPlugin, workerPackPlugin] = await Promise.all([
        createValidationPackPlugin(MAIN_VALIDATION_FILES, { stats: mainValStats }),
        createValidationPackPlugin(WORKER_VALIDATION_FILES, { stats: workerValStats }),
    ]);
    const [
        worker,
        template,
        cssRaw,
        license,
        atlas,
        atelierRaw,
        makerRaw,
        experienceCssRaw,
        pdf,
        reader,
        noticesText,
        versions,
    ] = await Promise.all([
        build({ ...options, entryPoints: ['live/worker.mjs'] }),
        readFile('live/layout.html', 'utf8'),
        readFile('live/style.css', 'utf8'),
        readFile(resolve(threeRoot, 'LICENSE'), 'utf8'),
        build({ ...options, entryPoints: ['live/atlas/jobs.mjs'], plugins: [workerPackPlugin] }),
        readFile('live/atlas/studio.css', 'utf8'),
        readFile('live/maker/designer.css', 'utf8'),
        readFile('live/maker/experience.css', 'utf8'),
        pdfBundle(),
        build({ ...options, entryPoints: ['live/maker/reader.mjs'] }),
        notices(),
        bundledVersions(),
    ]);
    const [css, atelier, maker, experienceCss] = await Promise.all([
        minifyCss(cssRaw),
        minifyCss(atelierRaw),
        minifyCss(makerRaw),
        minifyCss(experienceCssRaw),
    ]);
    const pdfStats = {};
    let rustZipStats = null;
    let rustLicenseText = '';
    const pdfPackPlugin = createDeflatedTextPlugin('PDF_BUNDLE', '__cantusPdfBundle', pdf.outputFiles[0].text, {
        targetFile: 'live/maker/score-pages.mjs',
        stats: pdfStats,
    });
    const readerEnc = JSON.stringify(reader.outputFiles[0].text);
    const meshEnc = JSON.stringify(worker.outputFiles[0].text);
    const atlasEnc = JSON.stringify(atlas.outputFiles[0].text);
    const mainPlugins = [mainPackPlugin, pdfPackPlugin];
    if (rustPilot) {
        const wasmBytes = await readFile(resolve(repoRoot, 'rust/artifacts/cantus_zip.wasm'));
        if (wasmBytes.length < 8 || wasmBytes.readUInt32LE(0) !== 0x6d736100) {
            throw Error('rust/artifacts/cantus_zip.wasm is not a WebAssembly module; run npm run build:wasm');
        }
        const base64 = wasmBytes.toString('base64');
        rustZipStats = { rawBytes: wasmBytes.length, base64Bytes: Buffer.byteLength(base64) };
        const [minizLicense, adlerLicense] = await Promise.all([
            readFile(resolve(repoRoot, 'rust/vendor/miniz_oxide-0.8.9/LICENSE-MIT.md'), 'utf8'),
            readFile(resolve(repoRoot, 'rust/vendor/adler2-2.0.1/LICENSE-MIT'), 'utf8'),
        ]);
        rustLicenseText =
            '\n\nRust ZIP backend: cantus-core / cantus-wasm (MIT).\n' +
            'miniz_oxide 0.8.9:\n' +
            minizLicense +
            '\nadler2 2.0.1:\n' +
            adlerLicense;
        if (rustLicenseText.includes('--')) throw Error('The Rust licence text cannot sit inside an HTML comment');
        mainPlugins.push(createRustZipPackPlugin(base64));
    }
    const mainResult = await build({
        ...options,
        entryPoints: ['live/main.mjs'],
        plugins: mainPlugins,
        define: {
            SCORE_READER: readerEnc,
            MESH_WORKER: meshEnc,
            ATLAS_WORKER: atlasEnc,
            QA_BUILD: JSON.stringify(qaBuild),
            RUST_ZIP_PILOT: JSON.stringify(rustPilot),
        },
    });
    const js = mainResult.outputFiles[0].text;
    if (exclude.test(js)) throw Error('Unsafe inline script');
    // Every copy of the document carries Cantus's own license with the bundled ones.
    const cantusLicense = await readFile('LICENSE', 'utf8');
    if (cantusLicense.includes('--')) throw Error('The license cannot sit inside an HTML comment');
    const hash = createHash('sha256').update(js).digest('base64');
    let pilotTemplate = template;
    if (rustPilot) {
        pilotTemplate = pilotTemplate
            .replace("script-src 'sha256-HASH';", "script-src 'sha256-HASH' 'wasm-unsafe-eval';")
            .replace("script-src-elem 'sha256-HASH' blob:;", "script-src-elem 'sha256-HASH' blob: 'wasm-unsafe-eval';");
        const wasmPermissions = (pilotTemplate.match(/'wasm-unsafe-eval'/g) || []).length;
        if (wasmPermissions !== 2 || pilotTemplate === template) {
            throw Error('Could not add the narrow wasm-unsafe-eval permission to the pilot CSP');
        }
    }
    const html = pilotTemplate
        .replace('/*STYLES*/', () => css + '\n' + atelier + '\n' + maker + '\n' + experienceCss)
        .replaceAll("'sha256-HASH'", "'sha256-" + hash + "'")
        .replace('/*CODE*/', () => js)
        .replace(
            '<!--CREDITS-->',
            () =>
                '<!-- Cantus\n' +
                cantusLicense +
                '\nThree.js ' +
                versions.three +
                '\n' +
                license +
                '\nfflate ' +
                versions.fflate +
                '\n' +
                license.replace(/Copyright[^\n]+/, 'Copyright (c) 2023 Arjun Barrett') +
                '\n' +
                noticesText +
                rustLicenseText +
                '-->',
        );
    const outputFile = isolatedOutput
        ? rustPilot
            ? qaBuild
                ? 'Cantus.pilot.qa.html'
                : 'Cantus.pilot.html'
            : qaBuild
              ? 'Cantus.javascript.qa.html'
              : 'Cantus.javascript.html'
        : qaBuild
          ? 'Cantus.qa.html'
          : 'Cantus Live.html';
    await writeFile(outputFile, html);
    const outputBytes = Buffer.byteLength(html);
    const mainBytes = Buffer.byteLength(js);
    const cssRawBytes = Buffer.byteLength(cssRaw + '\n' + atelierRaw + '\n' + makerRaw + '\n' + experienceCssRaw);
    const cssMinBytes = Buffer.byteLength(css + '\n' + atelier + '\n' + maker + '\n' + experienceCss);
    const templateBytes = Buffer.byteLength(template);
    const creditsBytes = outputBytes - mainBytes - cssMinBytes - templateBytes;
    console.log('Built offline Cantus · ' + outputBytes + ' bytes');
    const MAX_BUNDLE_BYTES = 6_000_000;
    console.log(
        formatBundleReport({
            htmlBytes: outputBytes,
            maxBytes: MAX_BUNDLE_BYTES,
            mainBytes,
            mainMeta: mainResult.metafile,
            workers: {
                pdfRaw: pdfStats.rawBytes,
                pdfDeflated: pdfStats.deflatedBytes,
                pdfEnc: pdfStats.base64Bytes,
                atlasRaw: Buffer.byteLength(atlas.outputFiles[0].text),
                atlasEnc: Buffer.byteLength(atlasEnc),
                meshRaw: Buffer.byteLength(worker.outputFiles[0].text),
                meshEnc: Buffer.byteLength(meshEnc),
                readerRaw: Buffer.byteLength(reader.outputFiles[0].text),
                readerEnc: Buffer.byteLength(readerEnc),
            },
            cssRawBytes,
            cssMinBytes,
            templateBytes,
            creditsBytes,
            mainValStats,
            workerValStats,
            wasm: rustZipStats,
        }),
    );
    if (!qaBuild && outputBytes > MAX_BUNDLE_BYTES) {
        throw Error(`Offline bundle ${outputFile} (${outputBytes} bytes) exceeds ${MAX_BUNDLE_BYTES}-byte CI budget.`);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    await runBuild();
}
