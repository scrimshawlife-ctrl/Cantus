import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { macKit } from './mac-kit.mjs';
import { landingPage, notFoundPage } from './web-page.mjs';

// The hosted site: a landing page, Cantus Live at /live/, the Mac kit and the
// standalone document as downloads, and response headers for Cloudflare's
// static assets. Nothing else from the checkout is published: it may hold the
// owner's recordings, project paths and reports.
export const webRoot = 'dist/web';
export const heroImage = 'docs/validation/entry.jpg';
export const MAX_BUNDLE_BYTES = 6_000_000;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// The application's own policy already blocks every connection, so a
// visitor's files never leave the browser. A meta policy cannot forbid
// framing, so the header adds that. Microphone and MIDI stay available to the
// page itself. Each download path gets one rule, because Cloudflare joins
// repeated headers with commas.
export const headers = [
    '/*',
    "  Content-Security-Policy: frame-ancestors 'none'",
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '/download/Cantus-macOS.zip',
    '  Content-Disposition: attachment; filename="Cantus-macOS.zip"',
    // The offline page is stored without an extension, so it is served as a
    // file rather than a page. Cloudflare's zone features then leave its bytes,
    // and so its published checksum, unchanged.
    '/download/Cantus-Live',
    '  Content-Type: application/octet-stream',
    '  Content-Disposition: attachment; filename="Cantus Live.html"',
    '/assets/*',
    '  Cache-Control: public, max-age=86400',
    '',
].join('\n');

export function checkRelease(document) {
    const raw = Buffer.from(document);
    if (raw.byteLength > MAX_BUNDLE_BYTES)
        throw Error(`The offline document (${raw.byteLength} bytes) exceeds the ${MAX_BUNDLE_BYTES}-byte bundle budget`);
    const text = raw.toString('utf8');
    if (!/<meta http-equiv="Content-Security-Policy" content="[^"]*connect-src 'none'/.test(text))
        throw Error('The hosted document must keep its offline content policy');
    if (/\bcantus=\{studio\b/.test(text))
        throw Error('The QA build exposes a test hook and must not be hosted');
}

export function webKit(document, { macZip, image, version, commit }) {
    checkRelease(document);
    const page = Buffer.from(document);
    const zip = Buffer.from(macZip);
    const mac = {
        path: 'Cantus-macOS.zip',
        name: 'Cantus-macOS.zip',
        bytes: zip.length,
        sha256: sha256(zip),
    };
    const live = {
        path: 'Cantus-Live',
        name: 'Cantus Live.html',
        bytes: page.length,
        sha256: sha256(page),
    };
    return {
        'index.html': Buffer.from(landingPage({ version, commit, mac, page: live })),
        '404.html': Buffer.from(notFoundPage()),
        'live/index.html': page,
        'download/Cantus-macOS.zip': zip,
        'download/Cantus-Live': page,
        'download/SHA256SUMS.txt': Buffer.from(
            `${mac.sha256}  ${mac.name}\n${live.sha256}  ${live.name}\n`,
        ),
        'assets/cathedral.jpg': Buffer.from(image),
        _headers: Buffer.from(headers),
    };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const document = await readFile('Cantus Live.html');
    const { version } = JSON.parse(await readFile('package.json', 'utf8'));
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
    const dirty = git('status', '--porcelain', '--untracked-files=no') ? '+' : '';
    const files = webKit(document, {
        macZip: await macKit(document),
        image: await readFile(heroImage),
        version: version.replace(/-rc\.(\d+)$/, ' RC $1'),
        commit: git('rev-parse', '--short', 'HEAD') + dirty,
    });
    await rm(webRoot, { recursive: true, force: true });
    for (const [name, bytes] of Object.entries(files)) {
        const path = join(webRoot, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, bytes);
        console.log(sha256(bytes) + '  ' + path);
    }
}
