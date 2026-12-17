// Compare standard File reads on a minimal page, separate from the Cantus parser.
// Only synthetic documents created in this process are selected or removed.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withBrowser, until } from './tests/native-driver.mjs';

const browser = process.argv[2] || 'safari';
const expected = 'Cantus file check';
const root = resolve('reports/native');
await mkdir(root, { recursive: true });
const folders = [['project', root]];
if (browser === 'safari' && process.env.RUNNER_ENVIRONMENT === 'github-hosted') {
    folders.push(
        ['temporary', tmpdir()],
        ['shared', '/Users/Shared'],
        ['downloads', join(homedir(), 'Downloads')],
    );
}
const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><label>Document <input type=file multiple></label>');
}).listen(0, '127.0.0.1');
await once(server, 'listening');
try {
    await withBrowser(browser, root, async ({ execute, navigate, selectFile }) => {
        await navigate('http://127.0.0.1:' + server.address().port + '/');
        const read = async (kind) => {
            await execute(
                `
                window.check=null;
                const picker=document.querySelector('input');
                if (arguments[0]==='transfer') {
                    const transfer=new DataTransfer();
                    transfer.items.add(new File(['Cantus file check'],'space #1.pdf',{type:'application/pdf'}));
                    picker.files=transfer.files;
                }
                const file=arguments[0]==='memory'?new File(['Cantus file check'],'test.pdf'):picker.files[0];
                if (!file) {window.check={size:null,values:['no file']};return;}
                const get = async (fn) => {try {return await fn()} catch(e){return e.name}};
                const url=URL.createObjectURL(file);
                const reader = () => new Promise((resolve,reject)=>{
                    const r=new FileReader();
                    r.onload=()=>resolve(r.result);
                    r.onerror=()=>reject(r.error);
                    r.readAsText(file);
                });
                const worker = () => new Promise((resolve,reject)=>{
                    const src=URL.createObjectURL(new Blob(["onmessage=e=>{try{postMessage(new FileReaderSync().readAsText(e.data))}catch(error){postMessage(error.name)}}"],{type:"text/javascript"}));
                    const w=new Worker(src);
                    const done=v=>{resolve(v);w.terminate();URL.revokeObjectURL(src)};
                    w.onmessage=e=>done(e.data);
                    w.onerror=()=>done('worker error');
                    w.postMessage(file);
                });
                Promise.all([get(()=>file.text()),get(reader),get(()=>fetch(url).then(r=>r.text())),get(worker),get(()=>new Response(file).text())]).then(
                    values=>{URL.revokeObjectURL(url);window.check={size:file.size,values};});
            `,
                kind,
            );
            return until(() => execute('return window.check'), 'file API controls', 10000);
        };
        const control = await read('memory');
        console.log('In-memory file', JSON.stringify(control));
        assert.equal(control.values[0], expected);
        const transfer = await read('transfer');
        console.log('Browser FileList', JSON.stringify(transfer));
        assert.equal(transfer.size, expected.length);
        for (const [label, base] of folders) {
            await mkdir(base, { recursive: true });
            const scratch = await realpath(await mkdtemp(join(base, 'Cantus-')));
            try {
                for (const [name, encoding] of [
                    ['ordinary.pdf', 'path'],
                    ['space #1.pdf', 'path'],
                    ...(browser === 'safari' ? [['space #1.pdf', 'encoded']] : []),
                ]) {
                    const file = join(scratch, name);
                    await writeFile(file, expected);
                    const arg = encoding === 'path' ? file : pathToFileURL(file).pathname;
                    await execute("document.querySelector('input').value=''");
                    try {
                        await selectFile('input', arg);
                    } catch (error) {
                        if (
                            !error.message.includes('could not be selected') &&
                            !(
                                encoding === 'encoded' &&
                                error.message.includes('does not exist or could not be read')
                            )
                        )
                            throw error;
                        console.log('Selection rejected', label, name, encoding);
                        continue;
                    }
                    const result = await read('disk');
                    console.log('Disk file', label, name, encoding, JSON.stringify(result));
                    // Safari 27.2 on macOS 26 accepted the path but left the input empty.
                    if (result.values[0] === 'no file') continue;
                    assert.equal(result.size, expected.length);
                    for (const value of result.values)
                        assert.ok(
                            [expected, 'NotReadableError', 'TypeError'].includes(value),
                            value,
                        );
                }
            } finally {
                await rm(scratch, { recursive: true, force: true });
            }
        }
    });
} finally {
    server.close();
}
