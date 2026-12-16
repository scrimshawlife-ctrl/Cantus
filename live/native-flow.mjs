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

const browser = process.argv[2];
const folder = await realpath(await mkdtemp(join(tmpdir(), 'Cantus-')));
const output = resolve('reports/native', browser);
await mkdir(output, { recursive: true });

async function openPage(navigate) {
    const page = resolve('Cantus Live.html');
    if (browser !== 'safari' && process.env.CANTUS_TEST_LOOPBACK !== '1')
        return navigate(pathToFileURL(page).href);
    // Exercise the Mac launcher's single-response server, including shutdown.
    const server = spawn(
        process.platform === 'win32' ? 'python' : 'python3',
        [
            '-B',
            '-c',
            'import start_live, pathlib, sys; start_live.serve(pathlib.Path(sys.argv[1]), lambda url: print(url, flush=True))',
            page,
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
    await openPage(navigate);
    const startup = await execute(`return {
        name: document.querySelector('#aName')?.textContent || document.querySelector('#loading [data-do=create]')?.textContent,
        message: document.querySelector('#loading')?.hidden ? null : document.querySelector('#loading')?.innerText,
        qa: typeof window.cantus, url: location.protocol, agent: navigator.userAgent
    }`);
    console.log('Startup', startup);
    assert.equal(startup.qa, 'undefined');
    assert.ok(startup.name, startup.message || 'No workspace on this page');
    await click('[data-do="create"]');
    await execute(`
        window.testErrors = [];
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
    async function upload(name, bytes, expected) {
        const file = join(folder, name);
        await writeFile(file, bytes);
        try {
            await selectFile('#cm-file', file);
        } catch (error) {
            if (
                browser !== 'safari' ||
                !/unsupported|not (?:currently )?(?:interactable|implemented|supported)|invalid argument|file (?:input|upload)/i.test(
                    error.message,
                )
            )
                throw error;
            console.log('SafariDriver file input fallback', error.message.split('/value ').at(-1));
            await execute(
                `
                const dt = new DataTransfer();
                const data = Uint8Array.from(atob(arguments[1]), c=>c.charCodeAt(0));
                const types = {pdf:'application/pdf', png:'image/png', wav:'audio/wav',
                    json:'application/json', musicxml:'application/vnd.recordare.musicxml+xml',
                    mxl:'application/vnd.recordare.musicxml'};
                const type = types[arguments[0].split('.').pop()];
                dt.items.add(new File([data.buffer], arguments[0], {type}));
                const picker = document.querySelector('#cm-file');
                picker.files = dt.files;
                picker.dispatchEvent(new Event('change', {bubbles:true}));
            `,
                name,
                Buffer.from(bytes).toString('base64'),
            );
        }
        await until(async () => {
            const state = await execute(`return [
                document.querySelector('#cm-label').textContent,
                document.querySelector('#cm-status').textContent,
                document.querySelector('[data-cm="all"]').disabled
            ]`);
            if (state[2]) return false;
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
                  /^Cantus-hall-Project(?: \d+)?\.zip$/.test(name),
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
            const name = (await archives()).find((file) => !before.has(file));
            if (name) {
                assert.ok((await readFile(join(downloads, name))).equals(bytes));
                diskCount++;
            }
        }
        return bytes;
    }
    const rows = [];
    for (const [ext, kind, bytes, frequency] of inputs()) {
        const name = 'calibration #1.' + ext;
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
        rows.push(row);
        console.log('Verified', JSON.stringify(row));
    }
    assert.notDeepEqual(rows[0].extents, rows.at(-1).extents);
    assert.deepEqual(await execute('return testErrors'), []);
    console.log('Matching on-disk ZIP downloads', diskCount, 'of 10');
    await writeFile(join(output, 'checks.json'), JSON.stringify(rows, null, 2));
    console.log(
        'Verified five sources, ten project exports, GLB positions, SVG, DXF and JSON reload in',
        browser,
    );
}
try {
    await withBrowser(browser, folder, run);
} finally {
    await rm(folder, { recursive: true, force: true });
}
