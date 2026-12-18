import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';

export async function openPage(browser, navigate, page, file) {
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
