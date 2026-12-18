import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { until, withBrowser } from './native-driver.mjs';
import { launchOfflineBrowser } from './offline-browser.mjs';
import { openPage } from './open-page.mjs';
import { checkLibrary, production, productionChrome } from './production-smoke.mjs';

const browser = process.argv[2];
if (browser === 'chrome') {
    process.env.CANTUS_CHROME ||= {
        linux: '/usr/bin/google-chrome',
        darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        win32: join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
    }[process.platform];
    if (process.platform !== 'darwin') process.env.CANTUS_TEST_GL = 'software';
    const chrome = await launchOfflineBrowser();
    try {
        await productionChrome(chrome);
    } finally {
        await chrome.close();
    }
} else if (browser === 'firefox' || browser === 'safari') {
    if (browser === 'firefox' && process.platform === 'win32' && process.env.GECKOWEBDRIVER)
        process.env.GECKODRIVER ||= join(process.env.GECKOWEBDRIVER, 'geckodriver.exe');
    const safari = browser === 'safari';
    const folder = await mkdtemp(join(safari ? process.cwd() : tmpdir(), 'Cantus-Smoke-'));
    try {
        const downloads = safari ? join(homedir(), 'Downloads') : folder;
        await mkdir(downloads, { recursive: true });
        await withBrowser(browser, folder, process.argv[3] === '--candidate' ? checkCandidate :
            process.argv[3] === '--library' ? checkLibrary : driver =>
            production(browser + ' ' + driver.capabilities.browserVersion, driver, folder,
                downloads, path => openPage(browser, driver.navigate, path)));
    } finally {
        await rm(folder, { recursive: true, force: true });
    }
} else throw Error('Choose chrome, firefox or safari');

async function checkCandidate({ navigate, execute, click }) {
    await navigate(pathToFileURL(resolve('Cantus Live.html')).href + '#example');
    await until(() => execute(`
        if (!document.querySelector('#world-experience:not([hidden])')) return false;
        const canvas = document.querySelector('#world-canvas');
        const ctx = canvas.getContext('2d');
        const row = ctx.getImageData(0, canvas.height >> 1, canvas.width, 1);
        return new Set(new Uint32Array(row.data.buffer)).size > 8;
    `), 'rendered candidate walkthrough', 60000);
    await click('.cx-home[data-cx=explore-buildings]');
    await until(() => execute('return !!document.querySelector("#aName") && !document.querySelector("#world-experience:not([hidden])")'), 'return to library');
    console.log('Candidate build rendered the example and returned to the library');
}
