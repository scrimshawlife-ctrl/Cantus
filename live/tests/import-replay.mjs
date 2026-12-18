// From the repository root after npm run build: node live/tests/import-replay.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { inputs } from './native-project.mjs';
import { target } from './print-fixture.mjs';
import { scannedPDF } from './scanned-pdf.mjs';

const mime = {
    musicxml: 'application/vnd.recordare.musicxml+xml',
    wav: 'audio/wav',
    pdf: 'application/pdf',
};
const fixtures = new Map(inputs().map(([ext, kind, bytes, hz]) => [
    ext, { kind, hz, buffer: Buffer.from(bytes) },
]));
fixtures.get('pdf').buffer = scannedPDF(target({ width: 947, height: 243, skew: 0.036 }));
const blank = {
    musicxml: Buffer.from('<score-partwise><part id="P1"><measure number="1"/></part></score-partwise>'),
    wav: Buffer.from(fixtures.get('wav').buffer).fill(0, 44),
    pdf: scannedPDF(target({ head: false })),
};
const errors = {
    musicxml: /MusicXML|No usable pitched notes/,
    wav: /PCM WAV|No measurable sound|recording is empty/,
    pdf: /PDF could not be read|No printed notes detected/,
};
const cases = {
    empty: () => Buffer.alloc(0),
    truncated: ext => fixtures.get(ext).buffer.subarray(0, 64),
    'wrong-extension': () => Buffer.from('Rehearsal room inventory\n'),
    blank: ext => blank[ext],
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const html = resolve('Cantus Live.html');
const output = resolve('artifacts/cantus-2030');
const timeout = 12000;
const report = {
    bundleSHA256: sha(await readFile(html)),
    actionTimeoutMs: timeout,
    cases: [],
    errors: [],
    externalRequests: [],
};
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
    channel: 'chromium',
    args: ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
});
report.chromium = browser.version();
try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(timeout);
    await page.context().setOffline(true);
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('console', m => {
        if (m.type() === 'error') report.errors.push(m.text());
    });
    page.on('request', r => {
        if (/^https?:/.test(r.url())) report.externalRequests.push(r.url());
    });
    await page.goto(pathToFileURL(html).href + '#create');
    const picker = page.locator('#cm-file');
    const button = id => page.locator('[data-cm="' + id + '"]');
    await page.locator('#cm[open]').waitFor();

    async function submit(file, drop = false) {
        if (drop) await button('close').click();
        const start = performance.now();
        if (drop) await page.locator('#hall').drop({ files: file });
        else await picker.setInputFiles(file);
        await page.locator('#cm[open] #cm-file:enabled').waitFor({ state: 'attached' });
        const ms = Math.round(performance.now() - start);
        assert.equal(await picker.inputValue(), '', file.name);
        assert.equal(await button('abort').isVisible(), false, file.name);
        assert.ok(await button('all').isEnabled(), file.name);
        const label = await page.locator('#cm-label').textContent();
        const status = await page.locator('#cm-status').innerText();
        return { ms, label, status };
    }

    // Hash the actual exported design, including settings, response and geometry.
    // This also checks that an error did not leave the export controls locked.
    async function design() {
        const [download] = await Promise.all([page.waitForEvent('download'), button('json').click()]);
        const bytes = await readFile(await download.path());
        const { drive } = JSON.parse(bytes);
        return { sha256: sha(bytes), kind: drive.kind, hz: drive.entries[0].hz };
    }

    async function valid(ext, name) {
        const { buffer, kind, hz } = fixtures.get(ext);
        const { ms, label, status } = await submit({ name, mimeType: mime[ext], buffer });
        assert.equal(label, name, status);
        assert.doesNotMatch(status, /Previous design retained/);
        assert.equal(await button('manual').isVisible(), false, name);
        const saved = await design();
        assert.equal(saved.kind, kind, name);
        assert.ok(Math.abs(saved.hz - hz) < 0.51, name);
        return { label, ms, ...saved };
    }

    // Cycle formats so that the next valid upload must replace the old drive.
    report.initial = await valid('pdf', 'reference.pdf');
    let previous = report.initial;
    for (const [reason, contents] of Object.entries(cases)) {
        for (const ext of Object.keys(mime)) {
            const name = reason + '.' + ext;
            const buffer = contents(ext);
            const drop = reason === 'wrong-extension';
            const row = {
                name, via: drop ? 'hall drop' : 'picker', bytes: buffer.length,
                inputSHA256: sha(buffer), previousSHA256: previous.sha256,
            };
            report.cases.push(row);
            row.rejection = await submit({ name, mimeType: mime[ext], buffer }, drop);
            assert.equal(row.rejection.label, previous.label, name);
            assert.match(row.rejection.status, /^Previous design retained\. /);
            assert.match(row.rejection.status, errors[ext]);
            row.retainedSHA256 = (await design()).sha256;
            assert.equal(row.retainedSHA256, previous.sha256, name);
            row.recovery = await valid(ext, name);
            assert.notEqual(row.recovery.sha256, previous.sha256, name);
            assert.deepEqual(report.errors, []);
            assert.deepEqual(report.externalRequests, []);
            previous = row.recovery;
        }
    }
    await page.close();
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.externalRequests, []);
    report.passed = true;
    console.log('Rejected, retained and recovered:', report.cases.length);
} catch (error) {
    report.passed = false;
    report.failure = error.message;
    console.error('Last case:', report.cases.at(-1)?.name ?? 'initial upload');
    throw error;
} finally {
    await browser.close();
    await writeFile(resolve(output, 'import-replay.json'), JSON.stringify(report, null, 2) + '\n');
}
