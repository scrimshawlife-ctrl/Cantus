import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { landingPage } from '../web-page.mjs';

test('The library photograph fits its figure at 200% zoom and keeps its intrinsic aspect ratio', async () => {
    const file = {path:'sample',name:'Sample',bytes:120,sha256:'a'.repeat(64)};
    const html = landingPage({version:'sample',commit:'123abc',mac:file,page:file});
    assert.match(html, /<figure class="shot">\s*<img [^>]*width="1440" height="900"/);
    assert.match(html, /\.shot img\s*\{[^}]*width:\s*100%;[^}]*height:\s*auto;/);
    const styles = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    const tokens = [...styles.matchAll(/--[\w-]+: #[\da-f]{6,8};/g)];
    assert.equal(tokens.length, 10);
    for (const [declaration] of tokens) assert.ok(html.includes(declaration),declaration);
});
