import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { until } from './native-driver.mjs';
import { png } from './native-project.mjs';
import { scannedPDF } from './scanned-pdf.mjs';
import { target } from './print-fixture.mjs';

// Supply the bytes through a real DOM FileList in the open page. This tests
// event handling, not the OS dialog or WebDriver's separate send-keys grant.
export async function deliver(execute, files, drop) {
    const input = files.map(({ name, bytes }) => ({
        name,
        bytes: Buffer.from(bytes).toString('base64'),
    }));
    const expected = files.map(({ name, bytes }) => [
        name,
        createHash('sha256').update(bytes).digest('hex'),
    ]);
    const prevented = await execute(
        `
        const entries=arguments[0], drop=arguments[1], transfer=new DataTransfer();
        const types={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',json:'application/json',
            wav:'audio/wav',musicxml:'application/vnd.recordare.musicxml+xml',mxl:'application/vnd.recordare.musicxml'};
        for (const {name,bytes} of entries) {
            const raw=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0));
            transfer.items.add(new File([raw],name,{type:types[name.split('.').pop()]}));
        }
        const picker=document.querySelector('#cm-file');
        if (!drop) picker.files=transfer.files;
        window.delivery=null;
        const files=drop?transfer.files:picker.files;
        Promise.all(Array.from(files,async f=>{
            const digest=await crypto.subtle.digest('SHA-256',await f.arrayBuffer());
            return [f.name,Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')];
        })).then(rows=>window.delivery=rows, e=>window.delivery=e.name);
        if(drop){
            const options={dataTransfer:transfer,bubbles:true,cancelable:true};
            const target=picker.closest('.cm-open');
            const over=target.dispatchEvent(new DragEvent('dragover',options));
            const accepted=target.dispatchEvent(new DragEvent('drop',options));
            return !over && !accepted;
        }
        picker.dispatchEvent(new Event('input',{bubbles:true}));
        picker.dispatchEvent(new Event('change',{bubbles:true}));
        return true;
    `,
        input,
        drop,
    );
    assert.ok(prevented, 'File drop must stay in the application');
    assert.deepEqual(
        await until(() => execute('return window.delivery'), 'input file digest', 15000),
        expected,
    );
}

export async function checkBatch(execute, drop, browser) {
    // Compare the bytes actually sent to the notation reader. Keep the
    // release bundle unmodified and remove the observer after this import.
    // Geckodriver runs these scripts in a sandbox that sees the page through
    // Xray wrappers. Patch the page's own prototype there, and test the typed
    // array without instanceof, which fails across realms.
    await execute(`
        const page=window.wrappedJSObject||window;
        window.hashes=[];
        window.grays=[];
        window.posts=0;
        window.originalPost=page.Worker.prototype.postMessage;
        page.Worker.prototype.postMessage=function(data,...rest) {
            posts++;
            const gray=data&&data.gray;
            if (gray&&ArrayBuffer.isView(gray)&&gray.BYTES_PER_ELEMENT===1) {
                const index=hashes.push(null)-1;
                grays[index]=gray.slice();
                crypto.subtle.digest('SHA-256',gray).then(hash=>{
                    hashes[index]=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
                });
            }
            return originalPost.call(this,data,...rest);
        };
    `);
    const page = target({ width: 947, height: 243, skew: 0.036 });
    const name = 'Étude # 夢.pdf';
    try {
        await deliver(
            execute,
            [
                { name, bytes: scannedPDF(page) },
                { name: 'page #2.png', bytes: png(page) },
            ],
            drop,
        );
        const result = await until(
            () =>
                execute(`
            if (document.querySelector('[data-cm="all"]').disabled) return null;
            const [scan,image]=grays;
            let changed=0,largest=0;
            for (let i=0;image && i<image.length;i++) {
                const step=Math.abs(scan[i]-image[i]);
                if (step) changed++;
                if (step>largest) largest=step;
            }
            return {
                name:document.querySelector('#cm-label').textContent,
                summary:document.querySelector('#cm-info').textContent,
                status:document.querySelector('#cm-status').textContent,
                hashes,
                posts,
                sizes:grays.map(g=>g.length),
                changed,
                largest
            };
        `),
            'PDF and image batch',
        );
        assert.equal(result.name, name + ' + 1', result.status);
        assert.match(result.summary, /^2 notes · 2 staves · 2 pages\./);
        const expected = 'b8f2d3f8e261b29060a6f1e6c68e856f45c5a2a93b58931ce23fa737a00e5906';
        if (browser !== 'safari') {
            assert.deepEqual(
                result.hashes,
                [expected, expected],
                'Reader pages after ' + result.posts + ' worker messages',
            );
            console.log('Matched scan and PNG', expected, result.summary);
            return;
        }
        // Safari 26.3.1 color-manages an untagged grayscale PNG while decoding
        // it, even with colorSpaceConversion: 'none'. The scan must still match
        // exactly. The PNG copy may differ from it by at most one gray level.
        assert.equal(result.hashes[0], expected, 'Scanned PDF page');
        assert.equal(result.sizes.length, 2);
        assert.equal(result.sizes[1], result.sizes[0], 'PNG and scan sizes');
        assert.ok(
            result.largest <= 1,
            'PNG differs from the scan by ' + result.largest + ' gray levels',
        );
        console.log(
            'Matched scan',
            expected,
            '; PNG',
            result.hashes[1].slice(0, 8),
            'within one gray level at',
            result.changed,
            'of',
            result.sizes[0],
            'pixels;',
            result.summary,
        );
    } finally {
        await execute(
            '(window.wrappedJSObject||window).Worker.prototype.postMessage=originalPost;delete window.originalPost;delete window.hashes;delete window.grays;delete window.posts',
        );
    }
}
