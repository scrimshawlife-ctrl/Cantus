import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { withBrowser } from './native-driver.mjs';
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
        await withBrowser(browser, folder, process.argv[3] === '--library' ? checkLibrary : driver =>
            production(browser + ' ' + driver.capabilities.browserVersion, driver, folder,
                downloads, path => openPage(browser, driver.navigate, path)));
    } finally {
        await rm(folder, { recursive: true, force: true });
    }
} else throw Error('Choose chrome, firefox or safari');
