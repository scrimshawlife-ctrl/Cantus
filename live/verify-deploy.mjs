// Read-only production verification after `npm run deploy:web`.
// No credentials are needed. Exits nonzero if the live site is stale or a
// published file/header does not match the locally packaged release.
//
// Usage:
//   node live/verify-deploy.mjs [--expected <revision>] [--base https://cantus.zer0state.com] [--local-dir dist/web]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback = null) => {
    const index = args.indexOf(name);
    return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const base = option('--base', 'https://cantus.zer0state.com');
const localRoot = resolve(option('--local-dir', 'dist/web'));
const expected =
    option('--expected') ||
    process.env.CANTUS_EXPECT_REVISION ||
    execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const round = (bytes) => new Intl.NumberFormat('en-US').format(bytes);
const checks = [];
function check(name, passed, detail = '') {
    checks.push({ name, passed: Boolean(passed), detail });
    console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const local = {};
for (const rel of [
    'index.html',
    '404.html',
    'live/index.html',
    'download/Cantus-Live',
    'download/Cantus-macOS.zip',
    'download/SHA256SUMS.txt',
    'assets/cathedral.jpg',
]) {
    try {
        local[rel] = await readFile(resolve(localRoot, rel));
    } catch (error) {
        console.error(`FAIL  local release is incomplete: ${rel} (${error.code || error.message})`);
        console.error('Run `npm run package:web` in a clean checkout first.');
        process.exit(2);
    }
}

async function get(path) {
    const url = new URL(path.replace(/^\//, ''), base.endsWith('/') ? base : base + '/');
    const response = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(45_000),
        headers: { 'cache-control': 'no-cache' },
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    return { response, bytes, url: url.href };
}

try {
    const root = await get('/');
    const rootText = root.bytes.toString('utf8');
    check('homepage responds 200', root.response.status === 200, `${root.response.status} ${root.url}`);
    const revision = /Cantus Live[^<]*?build <code>([^<]+)<\/code>/.exec(rootText)?.[1] ?? null;
    const revisionOk =
        revision !== null &&
        (revision === expected || (!revision.includes('+') && revision.length >= 7 && expected.startsWith(revision)));
    check('homepage reports the expected clean revision', revisionOk, `live=${revision ?? 'not found'}, expected=${expected}`);
    check(
        'homepage security headers',
        /frame-ancestors 'none'/.test(root.response.headers.get('content-security-policy') || '') &&
            root.response.headers.get('x-content-type-options')?.toLowerCase() === 'nosniff' &&
            root.response.headers.get('referrer-policy')?.toLowerCase() === 'no-referrer',
        'frame-ancestors none; nosniff; no-referrer',
    );

    const live = await get('/live/');
    const liveText = live.bytes.toString('utf8');
    check('hosted Cantus Live responds 200', live.response.status === 200, `${live.response.status}, ${round(live.bytes.length)} bytes`);
    check('hosted document keeps the offline policy', liveText.includes("connect-src 'none'"));
    check('hosted document carries the Rust/Wasm permission', liveText.includes("'wasm-unsafe-eval'"));
    check('hosted page is not a QA build', !/\bcantus=\{studio\b/.test(liveText));

    const expectedLiveSha = sha256(local['live/index.html']);
    check(
        'local release copies are the same document',
        expectedLiveSha === sha256(local['download/Cantus-Live']),
        `sha256 ${expectedLiveSha}`,
    );
    const download = await get('/download/Cantus-Live');
    const downloadSha = sha256(download.bytes);
    check('offline download responds 200', download.response.status === 200, `${round(download.bytes.length)} bytes`);
    check(
        'offline download is served as an attachment',
        /application\/octet-stream/i.test(download.response.headers.get('content-type') || '') &&
            /attachment/i.test(download.response.headers.get('content-disposition') || '') &&
            /Cantus Live\.html/i.test(download.response.headers.get('content-disposition') || ''),
        `${download.response.headers.get('content-type')} / ${download.response.headers.get('content-disposition')}`,
    );
    check(
        'published offline document matches the local build byte for byte',
        downloadSha === expectedLiveSha && download.bytes.length === local['download/Cantus-Live'].length,
        `${round(download.bytes.length)} bytes, sha256 ${downloadSha}`,
    );

    const sums = await get('/download/SHA256SUMS.txt');
    const published = new Map(
        sums.bytes
            .toString('utf8')
            .trim()
            .split(/\r?\n/)
            .map((line) => {
                const match = /^([0-9a-f]{64}) [ *](.+)$/.exec(line.trim());
                return match ? [match[2], match[1]] : null;
            })
            .filter(Boolean),
    );
    const expectedMacSha = sha256(local['download/Cantus-macOS.zip']);
    check('published SHA256SUMS matches the built Live document', published.get('Cantus Live.html') === expectedLiveSha);
    check('published SHA256SUMS matches the built Mac kit', published.get('Cantus-macOS.zip') === expectedMacSha);
    check('published archive checksum matches its listed checksum', downloadSha === published.get('Cantus Live.html'));

    const mac = await get('/download/Cantus-macOS.zip');
    const macSha = sha256(mac.bytes);
    check('Mac kit responds 200', mac.response.status === 200, `${round(mac.bytes.length)} bytes`);
    check(
        'Mac kit is an attachment and matches the local build byte for byte',
        /application\/zip/i.test(mac.response.headers.get('content-type') || '') &&
            /attachment/i.test(mac.response.headers.get('content-disposition') || '') &&
            macSha === expectedMacSha &&
            mac.bytes.length === local['download/Cantus-macOS.zip'].length,
        `sha256 ${macSha}`,
    );

    const hero = await get('/assets/cathedral.jpg');
    check(
        'hero image matches local bytes and has the documented cache rule',
        hero.response.status === 200 &&
            sha256(hero.bytes) === sha256(local['assets/cathedral.jpg']) &&
            /max-age=86400/.test(hero.response.headers.get('cache-control') || ''),
        hero.response.headers.get('cache-control') || 'no cache-control',
    );

    const missing = await get('/__cantus_deployment_check_missing__');
    check('unknown path returns the custom 404 page', missing.response.status === 404 && missing.bytes.length > 0, `status ${missing.response.status}`);
} catch (error) {
    check('verification request completed', false, error?.message || String(error));
}

const failed = checks.filter((entry) => !entry.passed);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed for ${base} (expected revision ${expected}).`);
if (failed.length) {
    console.error('Deployment verification FAILED. The live site may be stale or incompletely deployed.');
    process.exit(1);
}
console.log('Deployment verification PASSED.');
