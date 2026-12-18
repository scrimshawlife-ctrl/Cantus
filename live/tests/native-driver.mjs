// Small W3C WebDriver client for the installed browsers. No test bridge in the page.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { rename } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

async function freePort() {
    const socket = createServer().listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const port = socket.address().port;
    await new Promise((done) => socket.close(done));
    return port;
}

export async function until(check, description, limit = 60000) {
    const start = Date.now();
    do {
        const value = await check();
        if (value) return value;
        await delay(160);
    } while (Date.now() - start < limit);
    throw Error('Timed out waiting for ' + description);
}

export async function withBrowser(browser, folder, run, retryStart = true) {
    if (browser === 'chromium' || browser === 'webkit' || browser === 'gecko') {
        const { launchOfflineBrowser } = await import('./offline-browser.mjs');
        const { firefox, webkit } = await import('playwright');
        const app =
            browser === 'chromium'
                ? await launchOfflineBrowser()
                : await (browser === 'gecko' ? firefox : webkit).launch();
        try {
            const page = await app.newPage({ acceptDownloads: true });
            if (process.env.CANTUS_TEST_GL === 'broken') {
                await page.addInitScript(() => {
                    WebGL2RenderingContext.prototype.getShaderPrecisionFormat = () => null;
                });
            }
            if (process.env.CANTUS_TEST_GL === 'none') {
                await page.addInitScript(() => {
                    const context = HTMLCanvasElement.prototype.getContext;
                    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
                        return kind === 'webgl2' ? null : context.call(this, kind, ...args);
                    };
                });
            }
            // Publish only closed downloads. Windows can deny reads while
            // saveAs is still writing, even when the final size is visible.
            page.on('download', async (item) => {
                const pending = folder + '/project.part';
                await item.saveAs(pending);
                await rename(pending, folder + '/project.zip');
            });
            const localPages = browser === 'webkit' || process.argv[3] === '--selected';
            if (localPages) {
                // WebKit's emulated offline mode also rejects reads from local Blob objects.
                // Block every network request except the initial one-use document.
                await page.route(/^https?:/, (route) =>
                    route.request().isNavigationRequest() &&
                    new URL(route.request().url()).hostname === '127.0.0.1'
                        ? route.continue()
                        : route.abort(),
                );
            } else if (process.env.CANTUS_TEST_LOOPBACK !== '1')
                await page.context().setOffline(true);
            return await run({
                execute: (body, ...args) =>
                    page.evaluate(
                        '(function(){' + body + '}).apply(null,' + JSON.stringify(args) + ')',
                    ),
                click: (key) => page.locator(key).first().click(),
                navigate: async (url) => {
                    await page.goto(url);
                    if (!localPages) await page.context().setOffline(true);
                },
                selectFile: (key, file) => page.locator(key).setInputFiles(file),
            });
        } finally {
            await app.close();
        }
    }
    const safari = browser === 'safari';
    if (!safari && browser !== 'firefox')
        throw Error('Choose safari, firefox, chromium, webkit or gecko.');
    const exe = safari ? '/usr/bin/safaridriver' : process.env.GECKODRIVER || 'geckodriver';
    const port = await freePort();
    const driver = spawn(exe, ['--port', String(port)], {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'inherit'],
    });
    let failure, session;
    driver.on('error', (error) => (failure = error));
    async function command(endpoint, data, method = data ? 'POST' : 'GET') {
        const result = await fetch('http://127.0.0.1:' + port + endpoint, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: data && JSON.stringify(data),
            signal: AbortSignal.timeout(120000),
        });
        const { value } = await result.json();
        if (!result.ok) throw Error(endpoint + ' ' + value?.error + ' ' + value?.message);
        return value;
    }
    try {
        await until(
            async () => {
                if (failure) throw failure;
                if (driver.exitCode != null)
                    throw Error(exe + ' exited with ' + driver.exitCode);
                return command('/status').then(
                    () => true,
                    () => false,
                );
            },
            exe,
            15000,
        );
        const alwaysMatch = safari ? {} : { browserName: 'firefox' };
        if (!safari) {
            alwaysMatch['moz:firefoxOptions'] = {
                ...(process.env.FIREFOX_BINARY ? { binary: process.env.FIREFOX_BINARY } : {}),
                args: process.platform === 'win32' ? ['-headless'] : [],
                prefs: {
                    ...(process.env.CANTUS_SOFTWARE_GL === 'true' ? {
                        'webgl.force-enabled': true,
                        'webgl.forbid-software': false,
                        ...(process.platform === 'darwin' ? {
                            'webgl.disable-angle': true,
                            // Let the disposable runner identify Apple's software rasterizer
                            // so Cantus can select its reduced-cost rendering path.
                            'webgl.sanitize-unmasked-renderer': false,
                            'layout.css.devPixelsPerPx': '1.0',
                        } : {}),
                    } : {}),
                    'browser.download.folderList': 2,
                    'browser.download.dir': folder,
                    'browser.download.useDownloadDir': true,
                    'browser.helperApps.neverAsk.saveToDisk': 'application/zip,application/octet-stream,text/html',
                    'browser.download.alwaysOpenPanel': false,
                },
            };
        }
        const started = await command('/session', { capabilities: { alwaysMatch } });
        session = '/session/' + started.sessionId;
        const call = (endpoint, data) => command(session + endpoint, data);
        const execute = (script, ...args) => call('/execute/sync', { script, args });
        const element = async (selector) => {
            const found = await call('/element', { using: 'css selector', value: selector });
            return '/element/' + found['element-6066-11e4-a52e-4f735466cecf'];
        };
        const caps = started.capabilities;
        if (process.env.CANTUS_INTEL_MAC === 'true')
            await call('/window/rect', { width: 800, height: 640 });
        console.log(
            'Driver',
            caps.browserName,
            caps.browserVersion,
            caps.platformName,
            process.arch,
        );
        return await run({
            capabilities: caps,
            execute,
            travel: direction => call('/' + direction, {}),
            navigate: (url) => call('/url', { url }),
            click: async (selector) => {
                if (safari)
                    await execute(
                        'document.querySelector(arguments[0])?.scrollIntoView({block:"center"})',
                        selector,
                    );
                return call((await element(selector)) + '/click', {});
            },
            selectFile: async (selector, text) =>
                call((await element(selector)) + '/value', { text, value: [text] }),
        });
    } catch (error) {
        if (safari && retryStart && !session && (error.message === exe + ' exited with 1' ||
            error.message.includes('session timed out while connecting to a Safari instance'))) {
            console.warn('SafariDriver failed before session creation. Retrying once on a fresh port.');
            driver.kill();
            await delay(1500);
            return withBrowser(browser, folder, run, false);
        }
        throw error;
    } finally {
        if (session)
            await command(session, undefined, 'DELETE').catch((e) => console.warn(e.message));
        driver.kill();
    }
}
