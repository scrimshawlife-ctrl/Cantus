// Compare identical source bytes across installed engines. Keep only hashes
// and counts in the report, never the page pixels or recognized score.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { basename } from 'node:path';
import assert from 'node:assert/strict';
import { firefox, webkit } from 'playwright';
import { launchOfflineBrowser } from './tests/offline-browser.mjs';
import { target, pdfTarget } from './tests/print-fixture.mjs';
import { png } from './tests/native-project.mjs';
import { scannedPDF } from './tests/scanned-pdf.mjs';

const html = await readFile('Cantus.qa.html');
const server = createServer((req, res) => {
    if (req.url !== '/') {
        res.writeHead(404).end();
        return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(html);
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port + '/';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const mark = target({ width: 947, height: 243, skew: 0.036 });
const files = [
    { name: 'scan.pdf', mimeType: 'application/pdf', buffer: scannedPDF(mark) },
    { name: 'mark.png', mimeType: 'image/png', buffer: png(mark) },
    { name: 'vector.pdf', mimeType: 'application/pdf', buffer: pdfTarget([mark]) },
    ...(await Promise.all(
        process.argv
            .slice(2)
            .filter((p) => p !== '--firefox')
            .map(async (path) => ({
                name: basename(path),
                mimeType: /\.pdf$/i.test(path) ? 'application/pdf' : 'image/jpeg',
                buffer: await readFile(path),
            })),
    )),
];
const results = {};
const errors = [];
async function inspect(browser, engine) {
    const page = await browser.newPage();
    page.setDefaultTimeout(120000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/^https?:/, (route) => {
        if (route.request().url() === origin && route.request().isNavigationRequest())
            return route.continue();
        errors.push('Unexpected network request');
        return route.abort();
    });
    await page.goto(origin);
    await page.locator('[data-do=create]').first().click();
    await page.evaluate(() => {
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (data, ...args) {
            if (data?.gray instanceof Uint8Array)
                window.inputHashes.push(
                    crypto.subtle
                        .digest('SHA-256', data.gray)
                        .then((hash) =>
                            Array.from(new Uint8Array(hash), (n) =>
                                n.toString(16).padStart(2, '0'),
                            ).join(''),
                        ),
                );
            return post.call(this, data, ...args);
        };
    });
    const all = (results[engine] = []);
    for (const file of files) {
        await page.evaluate(() => (window.inputHashes = []));
        await page.locator('#cm-file').setInputFiles(file);
        await page.waitForFunction(() => !cantus.studio.maker.busy, null, { timeout: 120000 });
        const state = await page.evaluate(async () => {
            const { drive, printed, label } = cantus.studio.maker;
            const rows = printed?.map((p) =>
                p.rows.map((r) => [r.clef, r.key, r.weakClef, r.joined, r.notes]),
            );
            return {
                label,
                status: document.querySelector('#cm-status').textContent,
                scan: drive.scan,
                inputs: await Promise.all(window.inputHashes),
                rows: JSON.stringify(rows),
                drive: JSON.stringify(drive),
            };
        });
        assert.equal(state.label, file.name, state.status);
        assert.equal(state.inputs.length, state.scan.pages);
        const row = {
            file: file.name,
            source: sha(file.buffer),
            pages: state.inputs,
            marks: sha(state.rows),
            drive: sha(state.drive),
            scan: state.scan,
        };
        console.log(
            engine,
            row.file,
            row.scan.notes,
            row.scan.uncertain,
            row.marks.slice(0, 12),
            row.drive.slice(0, 12),
        );
        all.push(row);
    }
}
try {
    for (const [engine, launch] of [
        ...(process.argv.includes('--firefox') ? [['Firefox', () => firefox.launch()]] : []),
        ['Chromium', launchOfflineBrowser],
        ['WebKit', () => webkit.launch()],
    ]) {
        const browser = await launch();
        try {
            await inspect(browser, engine);
        } finally {
            await browser.close();
        }
    }
    await mkdir('reports/printed', { recursive: true });
    await writeFile('reports/printed/parity.json', JSON.stringify(results, null, 2));
    assert.deepEqual(errors, []);
    for (const [engine, pages] of Object.entries(results)) {
        assert.equal(pages.length, results.Chromium.length);
        for (const [index, page] of pages.entries())
            assert.deepEqual(page, results.Chromium[index], engine + ' ' + page.file);
        const [scan, image] = pages;
        assert.deepEqual(
            image.pages,
            scan.pages,
            'A PDF and a PNG with identical ink must agree',
        );
        assert.equal(image.marks, scan.marks);
    }
    console.log('All page pixels, markings and drive values agree.');
} finally {
    server.close();
}
