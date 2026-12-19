// The distribution is one offline document. File URLs never fetch modules.
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
const exclude = /<\/script/i;
const require = createRequire(import.meta.url);
const options = {
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    legalComments: 'none',
    minify: true,
    charset: 'utf8',
};
// PDF.js normally loads its image decoders from separate resource URLs.
// Compile its JavaScript fallbacks into the embedded worker. The embedding
// has no wasm dependency, eval permission, CDN, file server or network.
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
const [worker, template, css, license, atlas, atelier, maker, experienceCss, pdf, reader, noticesText, versions] =
    await Promise.all([
        build({ ...options, entryPoints: ['live/worker.mjs'] }),
        readFile('live/layout.html', 'utf8'),
        readFile('live/style.css', 'utf8'),
        readFile(resolve(threeRoot, 'LICENSE'), 'utf8'),
        build({ ...options, entryPoints: ['live/atlas/jobs.mjs'] }),
        readFile('live/atlas/studio.css', 'utf8'),
        readFile('live/maker/designer.css', 'utf8'),
        readFile('live/maker/experience.css', 'utf8'),
        pdfBundle(),
        build({ ...options, entryPoints: ['live/maker/reader.mjs'] }),
        notices(),
        bundledVersions(),
    ]);
const js = (
    await build({
        ...options,
        entryPoints: ['live/main.mjs'],
        define: {
            PDF_BUNDLE: JSON.stringify(pdf.outputFiles[0].text),
            SCORE_READER: JSON.stringify(reader.outputFiles[0].text),
            MESH_WORKER: JSON.stringify(worker.outputFiles[0].text),
            ATLAS_WORKER: JSON.stringify(atlas.outputFiles[0].text),
            QA_BUILD: JSON.stringify(process.argv.includes('--qa')),
        },
    })
).outputFiles[0].text;
if (exclude.test(js)) throw Error('Unsafe inline script');
// Every copy of the document carries Cantus's own license with the bundled ones.
const cantusLicense = await readFile('LICENSE', 'utf8');
if (cantusLicense.includes('--')) throw Error('The license cannot sit inside an HTML comment');
const hash = createHash('sha256').update(js).digest('base64');
const html = template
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
            '-->',
    );
await writeFile(process.argv.includes('--qa') ? 'Cantus.qa.html' : 'Cantus Live.html', html);
const outputBytes = Buffer.byteLength(html);
console.log('Built offline Cantus · ' + outputBytes + ' bytes');
const MAX_BUNDLE_BYTES = 6_000_000;
if (!process.argv.includes('--qa') && outputBytes > MAX_BUNDLE_BYTES) {
    throw Error(`Offline bundle Cantus Live.html (${outputBytes} bytes) exceeds ${MAX_BUNDLE_BYTES}-byte CI budget.`);
}
