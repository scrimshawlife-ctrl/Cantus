import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function launchOfflineBrowser() {
    const args = [
        '--mute-audio',
        '--enable-gpu',
        '--ignore-gpu-blocklist',
        '--disable-background-networking',
    ];
    // Explicit CPU rendering for the headless Linux runner's local test files.
    if (process.env.CANTUS_TEST_GL === 'software')
        args.push('--use-gl=angle', '--use-angle=swiftshader');
    return chromium.launch({ executablePath: process.env.CANTUS_CHROME || undefined, args });
}

export async function openInstrument(page, document = 'Cantus.qa.html') {
    await page.goto(pathToFileURL(resolve(document)).href);
    // The architecture workspace initializes synchronously. Report the visible
    // failure instead of waiting for a button that cannot exist without WebGL.
    const loading = page.locator('#loading');
    if (await loading.isVisible()) throw Error(await loading.innerText());
    await page.locator('#aName').waitFor();
}
