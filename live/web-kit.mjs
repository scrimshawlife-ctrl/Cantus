import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The hosted copy is the release document served as index.html, with response
// headers for Cloudflare's static assets. Nothing else from the checkout is
// published: it may hold the owner's recordings, project paths and reports.
export const webRoot = 'dist/web';

// The document's own policy already blocks every connection, so a visitor's
// files never leave the browser. A meta policy cannot forbid framing, so the
// header adds that. Microphone and MIDI stay available to the page itself.
export const headers = [
    '/*',
    "  Content-Security-Policy: frame-ancestors 'none'",
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '',
].join('\n');

export function webKit(document) {
    const text = Buffer.from(document).toString('utf8');
    if (!/<meta http-equiv="Content-Security-Policy" content="[^"]*connect-src 'none'/.test(text))
        throw Error('The hosted document must keep its offline content policy');
    if (/\bcantus=\{studio\b/.test(text))
        throw Error('The QA build exposes a test hook and must not be hosted');
    return { 'index.html': Buffer.from(document), _headers: Buffer.from(headers) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const files = webKit(await readFile('Cantus Live.html'));
    await rm(webRoot, { recursive: true, force: true });
    await mkdir(webRoot, { recursive: true });
    for (const [name, bytes] of Object.entries(files)) {
        await writeFile(join(webRoot, name), bytes);
        console.log(createHash('sha256').update(bytes).digest('hex') + '  ' + join(webRoot, name));
    }
}
