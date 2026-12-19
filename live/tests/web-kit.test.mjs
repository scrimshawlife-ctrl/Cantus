import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { MAX_BUNDLE_BYTES, headers, webKit, webRoot } from '../web-kit.mjs';

const policy =
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src \'none\'">';
const release = Buffer.from('<title>Cantus Live</title>' + policy);
const extras = {
    macZip: Buffer.from('PK mac kit'),
    image: Buffer.from('jpeg bytes'),
    version: '2.0.0 RC 10',
    commit: 'abc1234',
};
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('Web kit publishes the landing page, the application and the two downloads only', () => {
    const files = webKit(release, extras);
    assert.deepEqual(Object.keys(files).sort(), [
        '404.html',
        '_headers',
        'assets/cathedral.jpg',
        'download/Cantus-Live',
        'download/Cantus-macOS.zip',
        'download/SHA256SUMS.txt',
        'index.html',
        'live/index.html',
    ]);
    assert.deepEqual(files['live/index.html'], release);
    assert.deepEqual(files['download/Cantus-Live'], release);
    assert.deepEqual(files['download/Cantus-macOS.zip'], extras.macZip);
    assert.equal(
        files['download/SHA256SUMS.txt'].toString(),
        `${sha256(extras.macZip)}  Cantus-macOS.zip\n${sha256(release)}  Cantus Live.html\n`,
    );
});

test('Landing page links each download with its checksum and loads nothing external', () => {
    const files = webKit(release, extras);
    for (const name of ['index.html', '404.html']) {
        const page = files[name].toString();
        assert.match(page, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'/);
        assert.doesNotMatch(page, /<script/i);
        // Only the canonical link names the public address; nothing is loaded from it.
        assert.doesNotMatch(page, /\ssrc="(https?:)?\/\//);
        assert.doesNotMatch(page, /<link rel="(?!canonical")[^"]*" href="(https?:)?\/\//);
        assert.match(page, /href="\/live\/"/);
    }
    const landing = files['index.html'].toString();
    assert.match(landing, /href="\/download\/Cantus-macOS\.zip"/);
    assert.match(landing, /href="\/download\/Cantus-Live"/);
    assert.ok(landing.includes(sha256(extras.macZip)));
    assert.ok(landing.includes(sha256(release)));
    assert.match(landing, /Cantus Live 2\.0\.0 RC 10/);
    assert.match(landing, /build <code>abc1234<\/code>/);
    assert.match(landing, /href="https:\/\/github\.com\/scrimshawlife-ctrl\/Cantus\/blob\/main\/LICENSE">MIT License<\/a>/);
    assert.match(files['404.html'].toString(), /<meta name="robots" content="noindex">/);
});

test('Both hosted footers provide studio links without changing the offline page', () => {
    const files = webKit(release, extras);
    for (const name of ['index.html', '404.html']) {
        const footer = files[name].toString().match(/<footer>([\s\S]*?)<\/footer>/)?.[1];
        assert.ok(footer?.includes('aria-label="Zero State"'));
        assert.ok(footer.includes('href="https://zer0state.com/" aria-label="Zero State home">ZERØ STATE</a>'));
        assert.ok(footer.includes('href="https://zer0state.com/work.html">Portfolio</a>'));
        assert.ok(footer.includes('href="https://zer0state.com/#contact">Contact</a>'));
    }
    assert.deepEqual(files['download/Cantus-Live'], release);
});

test('Package and lockfile agree on the Cantus release', async () => {
    const [pkg, lock] = await Promise.all(['package.json', 'package-lock.json'].map(async path =>
        JSON.parse(await readFile(path, 'utf8'))));
    assert.equal(lock.version, pkg.version);
    assert.equal(lock.packages[''].version, pkg.version);
});

test('Headers forbid framing and name each download once', () => {
    const files = webKit(release, extras);
    assert.equal(files._headers.toString(), headers);
    assert.match(headers, /^\/\*\n/);
    assert.match(headers, /frame-ancestors 'none'/);
    assert.doesNotMatch(headers, /Permissions-Policy/);
    // Cloudflare joins a header repeated by overlapping rules with commas.
    assert.equal(headers.match(/Content-Disposition/g).length, 2);
    assert.doesNotMatch(headers, /^\/download\/\*/m);
    assert.match(
        headers,
        /\/download\/Cantus-Live\n {2}Content-Type: application\/octet-stream\n {2}Content-Disposition: attachment; filename="Cantus Live\.html"/,
    );
});

test('Web kit refuses the QA build, oversized bundles, and a document without the offline policy', () => {
    assert.throws(() => webKit(Buffer.from('<title>Cantus Live</title>'), extras), /offline content policy/);
    assert.throws(
        () => webKit(Buffer.from(policy + '<script>window.cantus={studio:a}</script>'), extras),
        /QA build/,
    );
    const oversized = Buffer.concat([Buffer.from(policy), Buffer.alloc(MAX_BUNDLE_BYTES + 1, 0x20)]);
    assert.throws(() => webKit(oversized, extras), /bundle budget/);
    assert.equal(MAX_BUNDLE_BYTES, 6_000_000);
});

test('Worker configuration serves the web kit on the Cantus subdomain only', async () => {
    const config = JSON.parse(await readFile('wrangler.jsonc', 'utf8'));
    assert.equal(config.assets.directory, './' + webRoot);
    assert.equal(config.assets.not_found_handling, '404-page');
    assert.equal(config.main, undefined);
    assert.deepEqual(config.routes, [{ pattern: 'cantus.zer0state.com', custom_domain: true }]);
    assert.equal(config.workers_dev, false);
    assert.equal(config.preview_urls, false);
});
