// Run against the release file. All navigation after the first load stays in one tab.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchOfflineBrowser } from './offline-browser.mjs';
import { calibrationWave } from './native-project.mjs';

const browser = await launchOfflineBrowser();
const url = pathToFileURL(resolve('Cantus Live.html')).href;
const errors = [];
async function page() {
    const p = await browser.newPage();
    p.setDefaultTimeout(15000);
    await p.context().setOffline(true);
    p.on('pageerror', e => errors.push(e.message));
    p.on('request', req => {
        if (/^https?:/.test(req.url())) errors.push(req.url());
    });
    return p;
}

function changeFragment(p, fragment) {
    return p.evaluate(value => new Promise(resolve => {
        window.addEventListener('hashchange', () => resolve(), { once: true });
        location.hash = value;
    }), fragment);
}

async function checkManualReopen(p, button) {
    await p.locator('#cm[open]').waitFor();
    // Reuse the same dialog before the previous close event is delivered.
    await p.evaluate(selector => {
        document.querySelector('#cm [data-cm=close]').click();
        document.querySelector(selector).click();
    }, button);
    await changeFragment(p, '#example');
    assert.ok(await p.locator('#cm[open]').isVisible(), 'History closed a manually reopened editor');
    assert.equal(await p.locator('#world-experience').isVisible(), false);
}

try {
    const p = await page();
    await p.goto(url);
    await p.locator('#aName').waitFor();
    const creator = p.locator('#cm[open]');
    const hall = p.locator('#world-experience:not([hidden])');
    const go = fragment => changeFragment(p, fragment);

    await go('#create');
    await creator.waitFor();
    await p.goBack();
    await creator.waitFor({ state: 'hidden' });
    await p.goForward();
    await creator.waitFor();
    await go('#example');
    await creator.waitFor({ state: 'hidden' });
    await hall.waitFor();
    assert.match(await p.locator('.cx-source-title').innerText(), /BWV 846/);
    await go('#CREATE');
    await creator.waitFor();
    await p.goBack();
    await creator.waitFor({ state: 'hidden' });
    await hall.waitFor();
    await go('');
    await hall.waitFor({ state: 'hidden' });
    await p.locator('#aName').waitFor();

    await go('#create');
    await checkManualReopen(p, '.aNav [data-do=create]');
    await go('');
    await p.locator('[data-cm=close]').click();

    // Neither an unrelated fragment nor a link to the demo may replace a user's project.
    await p.locator('.aNav [data-do=create]').click();
    await p.locator('#cm-file').setInputFiles({
        name: 'measurement.wav', mimeType: 'audio/wav', buffer: calibrationWave(),
    });
    await p.waitForFunction(() => document.querySelector('#cm-label').textContent === 'measurement.wav');
    await go('#example');
    assert.ok(await creator.isVisible());
    await p.locator('[data-cm=walk]').click();
    await hall.waitFor();
    const title = p.locator('.cx-source-title');
    assert.equal(await title.innerText(), 'measurement.wav');
    await go('#create');
    await creator.waitFor();
    await go('#example');
    await creator.waitFor({ state: 'hidden' });
    await go('#other');
    await go('');
    assert.ok(await hall.isVisible());
    assert.equal(await title.innerText(), 'measurement.wav');
    await p.close();

    const fallback = await page();
    await fallback.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            return type === 'webgl2' ? null : get.call(this, type, ...args);
        };
    });
    await fallback.goto(url + '#example');
    await fallback.locator('#loading [data-do=create]').waitFor();
    await fallback.goto(url + '#create');
    await fallback.locator('#cm[open]').waitFor();
    await checkManualReopen(fallback, '#loading [data-do=create]');
    await fallback.close();
    assert.deepEqual(errors, []);
    console.log('Fragment navigation, history, manual reopen, recording preservation and the no-WebGL creator passed.');
} finally {
    await browser.close();
}
