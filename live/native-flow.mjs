// Exercise the released document in the installed Firefox or Safari.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withBrowser, until } from './tests/native-driver.mjs';
import { inputs, verifyProject } from './tests/native-project.mjs';
import { checkBatch, deliver } from './tests/file-events.mjs';

const browser = process.argv[2];
const selected = process.argv[3] === '--selected';
const events = process.argv[3] === '--file-list' || process.argv[3] === '--drop';
const drop = process.argv[3] === '--drop';
const output = resolve(
    'reports/native',
    browser + (selected ? '-selected' : events ? (drop ? '-drop' : '-list') : ''),
);
await mkdir(output, { recursive: true });
// SafariDriver has its own sandbox. Use real, project-local source documents
// instead of another process's private Darwin temporary directory.
const folder = await realpath(
    await mkdtemp(join(browser === 'safari' ? output : tmpdir(), 'Cantus-')),
);

async function openPage(navigate, file) {
    const page = resolve('Cantus Live.html');
    if (!file && browser !== 'safari' && process.env.CANTUS_TEST_LOOPBACK !== '1')
        return navigate(pathToFileURL(page).href);
    // Exercise the Mac launcher's single-response server, including shutdown.
    const server = spawn(
        process.platform === 'win32' ? 'python' : 'python3',
        [
            '-B',
            '-c',
            'import start_live, pathlib, sys; start_live.serve(pathlib.Path(sys.argv[1]), lambda url: print(url, flush=True), source=pathlib.Path(sys.argv[2]) if sys.argv[2] else None)',
            page,
            file || '',
        ],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const closed = once(server, 'close');
    try {
        let url = '';
        for await (const bytes of server.stdout) {
            url += bytes;
            if (url.includes('\n')) break;
        }
        assert.match(url.trim(), /^http:\/\/127\.0\.0\.1:\d+\/[\w-]+$/);
        await navigate(url.trim());
        assert.equal((await closed)[0], 0);
    } finally {
        server.kill();
    }
}

async function run({ execute, navigate, click, selectFile }) {
    async function start(file) {
        await openPage(navigate, file);
        const startup = await execute(`return {
        name: document.querySelector('#aName')?.textContent || document.querySelector('#loading [data-do=create]')?.textContent,
        message: document.querySelector('#loading')?.hidden ? null : document.querySelector('#loading')?.innerText,
        qa: typeof window.cantus, url: location.protocol, agent: navigator.userAgent
    }`);
        console.log('Startup', startup);
        assert.equal(startup.qa, 'undefined');
        assert.ok(startup.name, startup.message || 'No workspace on this page');
        if (file) {
            assert.equal(
                await execute(
                    'return !!document.querySelector("#cm[open]") && !document.getElementById("cantus-input")',
                ),
                true,
            );
        } else await click('[data-do="create"]');
        await execute(`
        window.testErrors = [];
        window.readProbe = {};
        document.querySelector('#cm-file').addEventListener('change', (event) => {
            const file = event.target.files[0];
            const probe = window.readProbe = { bytes: file?.size, online: navigator.onLine };
            // Separate a driver that cannot supply even a file header from a parser failure.
            if (file) file.slice(0, 8).arrayBuffer().then(
                bytes => probe.header = Array.from(new Uint8Array(bytes)),
                error => probe.error = error.name
            );
        }, true);
        for (const k of ['error', 'unhandledrejection'])
            addEventListener(k, e => testErrors.push(String(e.message || e.reason)));
        const original = URL.createObjectURL;
        URL.createObjectURL = function (blob) {
            if (blob.type === 'application/zip') {
                const reader = new FileReader();
                reader.onload = () => window.testArchive = reader.result.split(',')[1];
                reader.onerror = () => testErrors.push(reader.error.message);
                reader.readAsDataURL(blob);
            }
            return original.call(URL, blob);
        };
    `);
    }
    if (!selected) await start();
    if (events) await checkBatch(execute, drop, browser);
    async function upload(name, bytes, expected) {
        const file = join(folder, name);
        await writeFile(file, bytes);
        if (selected) await start(file);
        else if (events) await deliver(execute, [{ name, bytes: await readFile(file) }], drop);
        else await selectFile('#cm-file', file);
        await until(async () => {
            const state = await execute(`return [
                document.querySelector('#cm-label').textContent,
                document.querySelector('#cm-status').textContent,
                document.querySelector('[data-cm="all"]').disabled
            ]`);
            if (state[2]) return false;
            if (state[0] !== expected)
                console.log('File access', await execute('return readProbe'));
            assert.equal(state[0], expected, state[1]);
            return true;
        }, name);
    }
    // Look only for archives created during this run on disposable Apple runners.
    const safariDownloads = browser === 'safari' && process.env.GITHUB_ACTIONS === 'true';
    const downloads = join(homedir(), 'Downloads');
    if (safariDownloads) await mkdir(downloads, { recursive: true });
    const archives = async () =>
        safariDownloads
            ? (await readdir(downloads)).filter((name) =>
                  /^Cantus-hall-Project(?:[ -]\d+| \(\d+\))?\.zip$/i.test(name),
              )
            : [];
    let diskCount = 0;
    async function save() {
        const before = new Set(await archives());
        await execute('window.testArchive = null');
        await click('[data-cm="all"]');
        const size = await until(async () => {
            const state = await execute(`return [
                window.testArchive?.length,document.querySelector('#cm-status').textContent,
                document.querySelector('[data-cm="all"]').disabled, window.testErrors
            ]`);
            assert.deepEqual(state[3], []);
            if (!state[2] && !state[1].includes('Export ready')) throw Error(state[1]);
            return state[0];
        }, 'project ZIP');
        const chunks = [];
        for (let offset = 0; offset < size; offset += 196608)
            chunks.push(
                await execute('return testArchive.slice(arguments[0],arguments[0]+196608)', offset),
            );
        const bytes = Buffer.from(chunks.join(''), 'base64');
        if (browser !== 'safari') {
            const path = await until(
                async () => {
                    const name = (await readdir(folder)).find((k) => k.endsWith('.zip'));
                    if (!name) return false;
                    const file = join(folder, name);
                    return (await readFile(file)).length === bytes.length && file;
                },
                'browser download',
                30000,
            );
            assert.ok((await readFile(path)).equals(bytes));
            await rm(path);
            diskCount++;
        } else if (safariDownloads) {
            // Safari saves asynchronously. Move our verified test download out of
            // the way on hosted runners so the next save has the same basename.
            const name = await until(
                async () => {
                    const found = (await archives()).find((file) => !before.has(file));
                    if (!found) return false;
                    const data = await readFile(join(downloads, found));
                    if (data.length !== bytes.length) return false;
                    assert.ok(data.equals(bytes), 'Safari download differs from the exported ZIP');
                    return found;
                },
                'Safari ZIP in Downloads',
                15000,
            );
            diskCount++;
            console.log('Verified Safari download', diskCount, name);
            if (process.env.RUNNER_ENVIRONMENT === 'github-hosted') {
                const { rename } = await import('node:fs/promises');
                await rename(join(downloads, name), join(folder, 'checked-' + diskCount + '.zip'));
            }
        }
        return bytes;
    }
    const rows = [];
    async function check([ext, kind, bytes, frequency], prefix) {
        const name = prefix + '.' + ext;
        console.log('Loading', ext);
        await upload(name, bytes, name);
        if (ext === 'pdf') {
            await click('[data-cm="review"]');
            await until(
                () => execute('return !!document.querySelector("#cs[open]")'),
                'score review',
            );
            assert.equal(
                await execute('return document.querySelector("#cs-pitch").textContent'),
                'A4',
            );
            await click('#cs-apply');
        }
        await click('[data-cm="plate"]');
        await click('[data-cm="sheet"]');
        assert.equal(
            await execute('return document.querySelector("#cm-sheet svg").getAttribute("width")'),
            '594mm',
        );
        await click('[data-cm="model"]');
        const archive = await save();
        const { files, design, triangles, segments } = verifyProject(archive, kind, frequency);
        await writeFile(join(output, ext + '.zip'), archive);
        await writeFile(join(output, ext + '.glb'), files['Building.glb']);
        await upload('reload.json', files['Design.json'], kind + ' · restored');
        const second = verifyProject(await save(), kind, frequency);
        assert.deepEqual(second.design, design);
        for (const key of [
            'Building.glb',
            'Blueprint.svg',
            'Plan.dxf',
            'Section-A.dxf',
            'Section-B.dxf',
        ])
            assert.ok(Buffer.from(second.files[key]).equals(files[key]), 'Reopen changed ' + key);
        const row = {
            id: ext,
            kind,
            hz: design.drive.entries[0].hz,
            tris: triangles,
            segments,
            extents: design.bounds.size,
        };
        console.log('Verified', JSON.stringify(row));
        return row;
    }
    const sources = inputs();
    // Check normal Finder names separately from paths containing URL delimiters.
    const plain = [],
        failures = [];
    async function series(prefix, results) {
        for (const source of sources) {
            try {
                results.push(await check(source, prefix));
            } catch (error) {
                console.error(prefix, source[0], error.message);
                failures.push(error);
            }
        }
    }
    if (browser === 'safari' && !selected && !events) await series('Calibration', plain);
    await series('calibration #1', rows);
    if (failures.length) throw new AggregateError(failures, 'Project validation failed');
    assert.equal(rows.length, 5);
    if (plain.length) assert.deepEqual(plain, rows);
    assert.notDeepEqual(rows[0].extents, rows.at(-1).extents);
    assert.deepEqual(await execute('return testErrors'), []);
    const count = 2 * (plain.length + rows.length);
    console.log('Matching on-disk ZIP downloads', diskCount, 'of', count);
    if (safariDownloads || browser !== 'safari') assert.equal(diskCount, count);
    await writeFile(join(output, 'checks.json'), JSON.stringify(rows, null, 2));
    console.log(
        'Verified five formats,',
        count,
        'project exports, GLB positions, SVG, DXF and JSON reload in',
        browser,
    );
}
try {
    await withBrowser(browser, folder, run);
} finally {
    await rm(folder, { recursive: true, force: true });
}
