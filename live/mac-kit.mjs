import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { zipSync } from 'three/addons/libs/fflate.module.js';
import { calibrationWave, png } from './tests/native-project.mjs';
import { target } from './tests/print-fixture.mjs';
import { scannedPDF } from './tests/scanned-pdf.mjs';

// Never walk the working directory. It may contain the owner's recordings,
// local project paths, scratch output and browser test reports.
const sources = [
    'LICENSE',
    'Guide.html',
    'Start Cantus Live.command',
    'Open File in Safari.command',
    'start_live.py',
    'Start Cantus.command',
    'Cantus.pyw',
    'cantus.py',
    'check_project.py',
    'engine/build.py',
    'engine/geometry.py',
    'engine/design.py',
    'engine/drawings.py',
    'engine/scene.py',
    'engine/example.json',
    'examples/terrace.png',
    'examples/vault.png',
];
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function macKit(document) {
    const [guide, ...contents] = await Promise.all(
        ['docs/Mac.txt', ...sources].map((name) => readFile(name)),
    );
    const page = target({ width: 947, height: 243, skew: 0.036 });
    const entries = [
        ['Start here.txt', guide],
        ['Cantus Live.html', document],
        ...sources.map((name, i) => [name, contents[i]]),
        ['Try/Scan.pdf', scannedPDF(page)],
        ['Try/Score #1.png', png(page)],
        ['Try/Measurement.wav', calibrationWave()],
    ];
    const checks = entries.map(([name, data]) => hash(data) + '  ' + name + '\n').join('');
    entries.push(['SHA256SUMS.txt', Buffer.from(checks)]);
    const files = {};
    for (const [name, bytes] of entries) {
        const launch = name.endsWith('.command');
        if (launch && bytes.includes(13)) throw Error('Use LF line endings in ' + name);
        // Store regular Unix files and preserve execute bits from Windows too.
        const mode = launch ? 0o100755 : 0o100644;
        files['Cantus/' + name] = [bytes, { os: 3, attrs: mode << 16 }];
    }
    return zipSync(files, { mtime: new Date(1980, 0, 1), level: 9 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const archive = await macKit(await readFile('Cantus Live.html'));
    await mkdir('dist', { recursive: true });
    const path = 'dist/Cantus-macOS.zip';
    await writeFile(path, archive);
    console.log(hash(archive) + '  ' + path);
}
