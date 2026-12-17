import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { headers, webKit, webRoot } from '../web-kit.mjs';

const policy =
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src \'none\'">';

test('Web kit hosts only the release document and its response headers', () => {
    const release = Buffer.from('<title>Cantus Live</title>' + policy);
    const files = webKit(release);
    assert.deepEqual(Object.keys(files).sort(), ['_headers', 'index.html']);
    assert.deepEqual(files['index.html'], release);
    assert.equal(files._headers.toString(), headers);
    assert.match(headers, /^\/\*\n/);
    assert.match(headers, /frame-ancestors 'none'/);
    assert.doesNotMatch(headers, /Permissions-Policy/);
});

test('Web kit refuses the QA build and a document without the offline policy', () => {
    assert.throws(() => webKit(Buffer.from('<title>Cantus Live</title>')), /offline content policy/);
    assert.throws(
        () => webKit(Buffer.from(policy + '<script>window.cantus={studio:a}</script>')),
        /QA build/,
    );
});

test('Worker configuration serves the web kit on the Cantus subdomain only', async () => {
    const config = JSON.parse(await readFile('wrangler.jsonc', 'utf8'));
    assert.equal(config.assets.directory, './' + webRoot);
    assert.equal(config.main, undefined);
    assert.deepEqual(config.routes, [{ pattern: 'cantus.zer0state.com', custom_domain: true }]);
    assert.equal(config.workers_dev, false);
    assert.equal(config.preview_urls, false);
});
