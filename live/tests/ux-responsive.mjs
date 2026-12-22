// Comprehensive responsive, accessibility, keyboard/touch, autosave & offline UX test.
// Run via: CANTUS_CHROME=... CANTUS_TEST_GL=software node live/tests/ux-responsive.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const qaUrl = pathToFileURL(resolve('Cantus.qa.html')).href;

const VIEWPORTS = [
    [320, 700],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1440, 900],
];

const DRAWERS = ['inspect', 'sections', 'view', 'acoustics', 'cymatics', 'print3d'];

const browser = await chromium.launch({
    ...(process.env.CANTUS_CHROME ? { executablePath: process.env.CANTUS_CHROME } : { channel: 'chromium' }),
    args: [
        '--enable-gpu',
        '--ignore-gpu-blocklist',
        '--mute-audio',
        ...(process.env.CANTUS_TEST_GL === 'software' ? ['--use-gl=angle', '--use-angle=swiftshader'] : []),
    ],
});

const failures = [];
function fail(check, detail) {
    const msg = `[FAIL] ${check}: ${detail}`;
    console.error(msg);
    failures.push(msg);
}
function pass(check, detail = '') {
    console.log(`[PASS] ${check}${detail ? `: ${detail}` : ''}`);
}

async function createPage(opts = {}) {
    const context = await browser.newContext({
        viewport: opts.viewport || { width: 1440, height: 900 },
        deviceScaleFactor: opts.deviceScaleFactor || 1,
        hasTouch: Boolean(opts.hasTouch),
    });
    await context.setOffline(true);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    const network = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text().slice(0, 300)}`);
    });
    page.on('request', (r) => {
        if (/^https?:/.test(r.url())) network.push(r.url());
    });
    await page.addInitScript({ path: axePath });
    if (opts.blockLocalStorage) {
        await page.addInitScript(() => {
            Object.defineProperty(window, 'localStorage', {
                configurable: true,
                get() {
                    throw new DOMException('Access to localStorage is denied.', 'SecurityError');
                },
            });
        });
    }
    return { context, page, errors, network };
}

async function checkLayoutAndAxe(page, label) {
    await page.waitForTimeout(120);
    return page.evaluate(async (tag) => {
        const audit = await axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        });
        const isActuallyVisible = (el) => {
            if (!el) return false;
            if (el.closest('[hidden], [inert]')) return false;
            const closedDetails = el.closest('details:not([open])');
            if (closedDetails && !el.closest('summary')) return false;
            const s = getComputedStyle(el);
            if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        };

        // 1. Scroll overflow check on drawers, HUD bars, dialogs
        const overflow = [...document.querySelectorAll('dialog[open], .cx-drawer, .cx-hud-top, .cx-hud-bottom, .cx-drawer-triggers, .cx-score, .cx-group')]
            .filter((el) => isActuallyVisible(el) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
            .map((el) => ({ cls: el.id || el.className, cw: el.clientWidth, sw: el.scrollWidth }));

        // 2. Clipped controls outside viewport or outside their HUD bar / drawer horizontal bounds
        const clipped = [];
        for (const el of document.querySelectorAll('.cx-hud button, .cx-hud summary, .cx-hud select, .cx-hud input[type="range"], .cx-drawer button, dialog[open] button')) {
            if (!isActuallyVisible(el)) continue;
            const r = el.getBoundingClientRect();
            const inScrollDrawer = Boolean(el.closest('.cx-drawer'));
            if (r.left < -1 || r.right > innerWidth + 1 || (!inScrollDrawer && (r.top < -1 || r.bottom > innerHeight + 1))) {
                clipped.push({ text: (el.textContent || el.getAttribute('aria-label') || el.className).trim().slice(0, 30), left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth });
            }
            if (inScrollDrawer) {
                const dr = el.closest('.cx-drawer').getBoundingClientRect();
                if (r.left < dr.left - 1 || r.right > dr.right + 1) {
                    clipped.push({ text: (el.textContent || el.getAttribute('aria-label') || el.className).trim().slice(0, 30), reason: 'outside-drawer', r: [Math.round(r.left), Math.round(r.right)], dr: [Math.round(dr.left), Math.round(dr.right)] });
                }
            }
            const bar = el.closest('.cx-hud-top, .cx-hud-bottom');
            if (bar && !el.closest('.cx-nav-actions')) {
                const br = bar.getBoundingClientRect();
                if (r.left < br.left - 1 || r.right > br.right + 1 || r.top < br.top - 1 || r.bottom > br.bottom + 1) {
                    clipped.push({ text: (el.textContent || el.getAttribute('aria-label') || el.className).trim().slice(0, 30), reason: 'outside-bar', r: [Math.round(r.left), Math.round(r.right)], br: [Math.round(br.left), Math.round(br.right)] });
                }
            }
        }

        // 3. Pairwise overlap inside top & bottom HUD bars (excluding nested controls inside open popovers)
        const overlaps = [];
        for (const barSel of ['.cx-hud-top', '.cx-hud-bottom']) {
            const bar = document.querySelector(barSel);
            if (!bar || !isActuallyVisible(bar)) continue;
            const items = [...bar.querySelectorAll('button, summary, select, input[type="range"], .cx-time-readout, .cx-group-label')]
                .filter((el) => isActuallyVisible(el) && !el.closest('.cx-nav-actions'));
            for (let i = 0; i < items.length; i++) {
                for (let j = i + 1; j < items.length; j++) {
                    const a = items[i], b = items[j];
                    if (a.contains(b) || b.contains(a)) continue;
                    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
                    const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
                    const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
                    if (ix > 1 && iy > 1) {
                        overlaps.push({
                            bar: barSel,
                            a: (a.textContent || a.getAttribute('aria-label') || a.tagName).trim().slice(0, 24),
                            b: (b.textContent || b.getAttribute('aria-label') || b.tagName).trim().slice(0, 24),
                            ix: Math.round(ix * 10) / 10,
                            iy: Math.round(iy * 10) / 10,
                        });
                    }
                }
            }
        }

        // 4. Scrubber must have usable width whenever visible (never collapse to 0px!)
        const seek = document.querySelector('.cx-score [data-cx-seek]');
        const seekVisible = seek && !seek.closest('[hidden]') && getComputedStyle(seek).display !== 'none' && getComputedStyle(seek).visibility !== 'hidden';
        const seekWidth = seekVisible ? Math.round(seek.getBoundingClientRect().width) : null;
        const stop = document.querySelector('[data-cx-stop]');
        const stopVisible = stop && !stop.closest('[hidden]') && getComputedStyle(stop).display !== 'none' && getComputedStyle(stop).visibility !== 'hidden';
        const stopWidth = stopVisible ? Math.round(stop.getBoundingClientRect().width) : null;

        // 5. Duplicate "Inspect" check & Walk/Listen/Look/Make grouping check
        const visibleButtons = [...document.querySelectorAll('.cx-hud button, .cx-hud summary')].filter(isActuallyVisible);
        const inspectCount = visibleButtons.filter((el) => /^Inspect$/i.test(el.textContent.trim())).length;
        const groupLabels = [...document.querySelectorAll('.cx-hud [role="group"][aria-label]')].map((g) => g.getAttribute('aria-label'));

        // 6. Mid-word wrapping check on mode buttons
        const wrappedModeBtns = [...document.querySelectorAll('.cx-mode-btn')]
            .filter(isActuallyVisible)
            .filter((el) => el.scrollWidth > el.clientWidth + 1 || (el.textContent.trim() === 'Inspect' && el.getBoundingClientRect().width < 58))
            .map((el) => ({ text: el.textContent.trim(), w: Math.round(el.getBoundingClientRect().width) }));

        // 7. Cross-element overlap: #walk-pad and .cx-banner must not collide with HUD bars
        const crossOverlaps = [];
        const intersect = (ra, rb) => {
            const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
            const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
            return ix > 1 && iy > 1 ? { ix: Math.round(ix * 10) / 10, iy: Math.round(iy * 10) / 10 } : null;
        };
        const topBar = document.querySelector('.cx-hud-top');
        const bottomBar = document.querySelector('.cx-hud-bottom');
        const walkPad = document.querySelector('#walk-pad');
        if (walkPad && isActuallyVisible(walkPad)) {
            const pr = walkPad.getBoundingClientRect();
            for (const [name, bar] of [['cx-hud-top', topBar], ['cx-hud-bottom', bottomBar]]) {
                if (bar && isActuallyVisible(bar)) {
                    const hit = intersect(pr, bar.getBoundingClientRect());
                    if (hit) crossOverlaps.push({ a: '#walk-pad', b: name, ...hit, padRect: [Math.round(pr.top), Math.round(pr.bottom)], barRect: [Math.round(bar.getBoundingClientRect().top), Math.round(bar.getBoundingClientRect().bottom)] });
                }
            }
        }
        for (const banner of document.querySelectorAll('.cx-banner')) {
            if (!isActuallyVisible(banner)) continue;
            const bnr = banner.getBoundingClientRect();
            for (const [name, bar] of [['cx-hud-top', topBar], ['cx-hud-bottom', bottomBar]]) {
                if (bar && isActuallyVisible(bar)) {
                    const hit = intersect(bnr, bar.getBoundingClientRect());
                    if (hit) crossOverlaps.push({ a: banner.className, b: name, ...hit, bannerRect: [Math.round(bnr.top), Math.round(bnr.bottom)], barRect: [Math.round(bar.getBoundingClientRect().top), Math.round(bar.getBoundingClientRect().bottom)] });
                }
            }
        }

        return {
            tag,
            overflow,
            clipped,
            overlaps,
            crossOverlaps,
            seekWidth,
            stopWidth,
            inspectCount,
            groupLabels,
            wrappedModeBtns,
            axeViolations: audit.violations.map((v) => ({
                id: v.id,
                impact: v.impact,
                nodes: v.nodes.slice(0, 4).map((n) => n.target),
            })),
        };
    }, label);
}

try {
    // =========================================================================
    // 1. Responsive matrix: 320, 390, 768, 1024, 1440 px (closed & open drawers)
    // =========================================================================
    for (const [w, h] of VIEWPORTS) {
        const isTouch = w < 900;
        const { context, page, errors, network } = await createPage({ viewport: { width: w, height: h }, hasTouch: isTouch });
        try {
            await page.goto(qaUrl + '#example');
            await page.evaluate(async () => { await __cantusQA.worldView.ready; });

            const closed = await checkLayoutAndAxe(page, `closed@${w}x${h}`);
            if (closed.overflow.length) fail(`overflow@${w}`, JSON.stringify(closed.overflow));
            if (closed.clipped.length) fail(`clipped@${w}`, JSON.stringify(closed.clipped));
            if (closed.overlaps.length) fail(`overlaps@${w}`, JSON.stringify(closed.overlaps));
            if (closed.crossOverlaps.length) fail(`cross-overlaps@${w}`, JSON.stringify(closed.crossOverlaps));
            if (closed.axeViolations.length) fail(`axe@${w}`, JSON.stringify(closed.axeViolations));
            if (closed.inspectCount > 1) fail(`duplicate-inspect@${w}`, `Found ${closed.inspectCount} visible "Inspect" controls`);
            if (closed.wrappedModeBtns.length) fail(`mode-wrap@${w}`, JSON.stringify(closed.wrappedModeBtns));
            if (closed.seekWidth !== null && closed.seekWidth < 50) fail(`scrubber-width@${w}`, `seekWidth=${closed.seekWidth}px (< 50px)`);
            if (closed.stopWidth !== null && closed.stopWidth < 80) fail(`stop-width@${w}`, `stopWidth=${closed.stopWidth}px (< 80px)`);

            const hasFourGroups = ['Walk', 'Listen', 'Look', 'Make'].every((name) =>
                closed.groupLabels.some((lbl) => lbl && lbl.toLowerCase().includes(name.toLowerCase()))
            );
            if (!hasFourGroups) fail(`groups@${w}`, `Missing Walk/Listen/Look/Make groups; got ${JSON.stringify(closed.groupLabels)}`);

            if (isTouch) {
                const pad = page.locator('[data-step="forward"]');
                const box = await pad.boundingBox();
                assert.ok(box && box.width >= 44 && box.height >= 44, `Touch pad too small at ${w}: ${JSON.stringify(box)}`);
                const from = await page.evaluate(() => __cantusQA.worldView.getCameraPose());
                const cdp = await context.newCDPSession(page);
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
                await page.waitForTimeout(300);
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                await page.waitForTimeout(150);
                const to = await page.evaluate(() => __cantusQA.worldView.getCameraPose());
                const moved = Math.hypot(to.x - from.x, to.z - from.z);
                if (moved <= 0.03) fail(`touch-walk@${w}`, `Touch forward moved only ${moved.toFixed(4)}m`);
            }

            // Open & audit all 6 drawers on 320, 390, 1024, 1440 (and core 4 on 768)
            const drawersToCheck = w === 768 ? ['sections', 'view', 'acoustics', 'inspect'] : DRAWERS;
            for (const drawer of drawersToCheck) {
                await page.locator(`[data-cx="drawer:${drawer}"]:visible`).first().click();
                await page.locator('.cx-drawer').waitFor({ state: 'visible' });
                const open = await checkLayoutAndAxe(page, `drawer:${drawer}@${w}x${h}`);
                if (open.overflow.length) fail(`drawer-overflow:${drawer}@${w}`, JSON.stringify(open.overflow));
                if (open.clipped.length) fail(`drawer-clipped:${drawer}@${w}`, JSON.stringify(open.clipped));
                if (open.axeViolations.length) fail(`drawer-axe:${drawer}@${w}`, JSON.stringify(open.axeViolations));
                // Close by Escape to verify keyboard dismissal
                await page.keyboard.press('Escape');
                await page.waitForTimeout(80);
                const stillOpen = await page.locator('.cx-drawer').isVisible().catch(() => false);
                if (stillOpen) fail(`escape-close:${drawer}@${w}`, 'Drawer did not close on Escape');
            }

            if (errors.length) fail(`errors@${w}`, JSON.stringify(errors));
            if (network.length) fail(`network@${w}`, JSON.stringify(network));
            pass(`viewport@${w}x${h}`, `seek=${closed.seekWidth}px stop=${closed.stopWidth}px inspectCount=${closed.inspectCount}`);
        } finally {
            await context.close();
        }
    }

    // =========================================================================
    // 2. 200% zoom check (halved 1440x900 viewport -> 720x450 at 2x DPR)
    // =========================================================================
    {
        const { context, page, errors, network } = await createPage({
            viewport: { width: 720, height: 450 },
            deviceScaleFactor: 2,
        });
        try {
            await page.goto(qaUrl + '#example');
            await page.evaluate(async () => { await __cantusQA.worldView.ready; });
            const z = await checkLayoutAndAxe(page, 'zoom200@720x450@2x');
            if (z.overflow.length) fail('zoom200-overflow', JSON.stringify(z.overflow));
            if (z.clipped.length) fail('zoom200-clipped', JSON.stringify(z.clipped));
            if (z.overlaps.length) fail('zoom200-overlaps', JSON.stringify(z.overlaps));
            if (z.axeViolations.length) fail('zoom200-axe', JSON.stringify(z.axeViolations));
            if (z.inspectCount > 1) fail('zoom200-duplicate-inspect', `count=${z.inspectCount}`);

            // Also verify 1 open drawer at 200% zoom
            await page.locator('[data-cx="drawer:view"]:visible').first().click();
            await page.locator('.cx-drawer').waitFor({ state: 'visible' });
            const zo = await checkLayoutAndAxe(page, 'zoom200-drawer:view');
            if (zo.overflow.length) fail('zoom200-drawer-overflow', JSON.stringify(zo.overflow));
            if (zo.axeViolations.length) fail('zoom200-drawer-axe', JSON.stringify(zo.axeViolations));
            await page.keyboard.press('Escape');

            if (errors.length) fail('zoom200-errors', JSON.stringify(errors));
            if (network.length) fail('zoom200-network', JSON.stringify(network));
            pass('zoom-200%', `720x450@2x clean (seek=${z.seekWidth}px)`);
        } finally {
            await context.close();
        }
    }

    // =========================================================================
    // 3. Keyboard navigation (Tab / Enter / Space / Escape)
    // =========================================================================
    {
        const { context, page, errors } = await createPage({ viewport: { width: 1440, height: 900 } });
        try {
            await page.goto(qaUrl + '#example');
            await page.evaluate(async () => { await __cantusQA.worldView.ready; });

            // Focus the Light drawer trigger and activate with Enter
            await page.locator('[data-cx="drawer:view"]').focus();
            await page.keyboard.press('Enter');
            await page.locator('.cx-view-panel').waitFor({ state: 'visible' });
            // Press Escape to close
            await page.keyboard.press('Escape');
            assert.equal(await page.locator('.cx-view-panel').isVisible().catch(() => false), false, 'Escape must close Light drawer');

            // Focus the Why here / inspect trigger and activate with Space
            await page.locator('[data-cx="drawer:inspect"]').focus();
            await page.keyboard.press('Space');
            await page.locator('.cx-inspector').waitFor({ state: 'visible' });
            await page.keyboard.press('Escape');
            assert.equal(await page.locator('.cx-inspector').isVisible().catch(() => false), false, 'Escape must close Inspect drawer');

            // Tab moves focus across HUD controls
            await page.locator('.cx-hud [data-cx="explore-buildings"]').focus();
            await page.keyboard.press('Tab');
            const nextTag = await page.evaluate(() => document.activeElement?.getAttribute('data-cx') || document.activeElement?.getAttribute('data-cx-select') || document.activeElement?.tagName);
            if (!nextTag || nextTag === 'BODY') fail('keyboard-tab', 'Tab did not advance focus to next control');
            if (errors.length) fail('keyboard-errors', JSON.stringify(errors));
            pass('keyboard-nav', `Enter/Space/Escape/Tab verified (next=${nextTag})`);
        } finally {
            await context.close();
        }
    }

    // =========================================================================
    // 4. Opt-in Local Autosave, Reload Recovery, and Delete
    // =========================================================================
    {
        const { context, page, errors, network } = await createPage({ viewport: { width: 1440, height: 900 } });
        try {
            await page.goto(qaUrl + '#example');
            await page.evaluate(async () => { await __cantusQA.worldView.ready; });

            // By default, autosave is opt-in (must NOT write to localStorage automatically!)
            const initialKeys = await page.evaluate(() => Object.keys(localStorage));
            if (initialKeys.length !== 0) fail('autosave-opt-in', `Expected empty localStorage before opt-in, found ${JSON.stringify(initialKeys)}`);

            // Open Autosave menu and opt in
            await page.locator('[data-cx="autosave-menu"]').click();
            const toggle = page.locator('[data-cx-autosave-toggle]');
            await toggle.waitFor({ state: 'visible' });
            await toggle.check();
            await page.waitForTimeout(100);

            // Change a real architectural/view setting: switch lighting mood to Twilight
            await page.locator('[data-cx="drawer:view"]').click();
            await page.locator('[data-cx="lighting:twilight"]').click();
            await page.waitForTimeout(150);
            await page.keyboard.press('Escape');

            // Reload page offline
            await page.reload();
            await page.evaluate(async () => { await __cantusQA.worldView.ready; });

            // Recovery prompt must appear!
            const recoverBtn = page.locator('[data-cx="autosave:recover"]:visible');
            await recoverBtn.waitFor({ state: 'visible', timeout: 5000 });
            await recoverBtn.click();
            await page.waitForTimeout(200);

            // Verify Twilight mood was recovered!
            await page.locator('[data-cx="drawer:view"]').click();
            const twilightPressed = await page.locator('[data-cx="lighting:twilight"]').getAttribute('aria-pressed');
            if (twilightPressed !== 'true') fail('autosave-recover-lighting', `Expected lighting:twilight aria-pressed="true", got "${twilightPressed}"`);
            await page.keyboard.press('Escape');

            // Delete saved session via UI control
            await page.locator('[data-cx="autosave-menu"]').click();
            await page.locator('.cx-autosave-panel [data-cx="autosave:delete"]').click();
            await page.waitForTimeout(100);
            const afterDeleteKeys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cantus.autosave')));
            if (afterDeleteKeys.length !== 0) fail('autosave-delete', `Expected autosave keys cleared, found ${JSON.stringify(afterDeleteKeys)}`);

            // Reload again -> recovery prompt must NOT appear
            await page.reload();
            await page.evaluate(async () => { await __cantusQA.worldView.ready; });
            const recoveryVisible = await page.locator('[data-cx="autosave:recover"]').isVisible().catch(() => false);
            if (recoveryVisible) fail('autosave-gone-after-delete', 'Recovery prompt still visible after delete + reload');

            if (errors.length) fail('autosave-errors', JSON.stringify(errors));
            if (network.length) fail('autosave-network', JSON.stringify(network));
            pass('autosave-lifecycle', 'opt-in -> edit -> reload -> recover -> delete -> gone');
        } finally {
            await context.close();
        }
    }

    // =========================================================================
    // 5. Unavailable localStorage (throws SecurityError) handled cleanly
    //    at 320, 390, 768, 1024 px with zero banner/HUD/walk-pad overlaps
    // =========================================================================
    for (const [w, h] of [[320, 700], [390, 844], [768, 1024], [1024, 768]]) {
        const { context, page, errors, network } = await createPage({
            viewport: { width: w, height: h },
            hasTouch: w < 900,
            blockLocalStorage: true,
        });
        try {
            await page.goto(qaUrl + '#example');
            await page.evaluate(async () => { await __cantusQA.worldView.ready; });

            const notice = page.locator('[data-cx-autosave-unavailable]:visible');
            await notice.waitFor({ state: 'visible', timeout: 5000 });
            const text = (await notice.textContent())?.trim() || '';
            if (!/unavailable/i.test(text)) fail(`localstorage-notice@${w}`, `Unexpected notice text: "${text}"`);

            const audit = await checkLayoutAndAxe(page, `storage-unavailable@${w}x${h}`);
            if (audit.axeViolations.length) fail(`storage-unavailable-axe@${w}`, JSON.stringify(audit.axeViolations));
            if (audit.overlaps.length) fail(`storage-unavailable-overlaps@${w}`, JSON.stringify(audit.overlaps));
            if (audit.crossOverlaps.length) fail(`storage-unavailable-cross-overlaps@${w}`, JSON.stringify(audit.crossOverlaps));
            if (audit.clipped.length) fail(`storage-unavailable-clipped@${w}`, JSON.stringify(audit.clipped));

            if (errors.length) fail(`storage-unavailable-errors@${w}`, JSON.stringify(errors));
            if (network.length) fail(`storage-unavailable-network@${w}`, JSON.stringify(network));
            pass(`localstorage-unavailable@${w}`, `clean banner clearance + 0 errors`);
        } finally {
            await context.close();
        }
    }

    // =========================================================================
    // 6. Mid-session QuotaExceededError surfaces clearly in UI (unchecks toggle,
    //    shows unavailable notice banner, 0 console/page errors)
    // =========================================================================
    {
        const { context, page, errors, network } = await createPage({ viewport: { width: 1024, height: 768 } });
        try {
            await page.addInitScript(() => {
                const origSetItem = Storage.prototype.setItem;
                Storage.prototype.setItem = function (key, value) {
                    if (key === 'cantus.autosave.v1') {
                        throw new DOMException('Quota exceeded.', 'QuotaExceededError');
                    }
                    return origSetItem.call(this, key, value);
                };
            });
            await page.goto(qaUrl + '#example');
            await page.evaluate(async () => { await __cantusQA.worldView.ready; });

            await page.locator('[data-cx="autosave-menu"]').click();
            await page.locator('[data-cx-autosave-toggle]').click();
            await page.waitForTimeout(120);

            const notice = page.locator('[data-cx-autosave-unavailable]:visible');
            await notice.waitFor({ state: 'visible', timeout: 5000 });
            await page.locator('[data-cx="autosave-menu"]').click();
            const checkedAfterFail = await page.locator('[data-cx-autosave-toggle]').isChecked();
            if (checkedAfterFail) fail('quota-exceeded-checkbox', 'Autosave checkbox stayed checked after QuotaExceededError');
            const statusText = (await page.locator('[data-cx-autosave-status]').textContent())?.trim() || '';
            if (!/unavailable|quota/i.test(statusText)) fail('quota-exceeded-status', `Expected unavailable/quota status, got "${statusText}"`);
            if (errors.length) fail('quota-exceeded-errors', JSON.stringify(errors));
            if (network.length) fail('quota-exceeded-network', JSON.stringify(network));
            pass('localstorage-quota-exceeded', `checkbox unchecked, notice visible, status="${statusText.slice(0, 60)}"`);
        } finally {
            await context.close();
        }
    }

    // =========================================================================
    // 7. Walkthrough, Story Card, Popovers, Unified Nav & Polish (1440x900)
    // =========================================================================
    {
        const { context, page, errors, network } = await createPage({ viewport: { width: 1440, height: 900 } });
        try {
            await page.goto(qaUrl + '#example');
            await page.evaluate(async () => { await __cantusQA.worldView.ready; });

            // 7a. Hint pill visible on desktop without overlapping HUD or minimap
            const hint = page.locator('[data-cx-hint-pill]');
            await hint.waitFor({ state: 'visible' });
            const hintCheck = await page.evaluate(() => {
                const hit = (a, b) => {
                    if (!a || !b) return false;
                    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
                    return Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left) > 1 && Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > 1;
                };
                const h = document.querySelector('[data-cx-hint-pill]');
                return {
                    top: hit(h, document.querySelector('.cx-hud-top')),
                    bottom: hit(h, document.querySelector('.cx-hud-bottom')),
                    map: hit(h, document.querySelector('.cx-minimap-dock')),
                };
            });
            if (hintCheck.top || hintCheck.bottom || hintCheck.map) fail('hint-pill-overlap', JSON.stringify(hintCheck));

            // 7b. Summary button heights match adjacent HUD buttons (±1px)
            const heights = await page.evaluate(() => {
                const h = (sel) => document.querySelector(sel)?.getBoundingClientRect().height || 0;
                return {
                    move: h('.cx-move-menu summary'),
                    export: h('.cx-export-menu summary'),
                    autosave: h('.cx-autosave-menu summary'),
                    saveZip: h('[data-cx="save-project"]'),
                };
            });
            if (Math.abs(heights.move - heights.saveZip) > 1 || Math.abs(heights.export - heights.saveZip) > 1 || Math.abs(heights.autosave - heights.saveZip) > 1) {
                fail('summary-heights', JSON.stringify(heights));
            }

            // 7c. Single-active popovers & Row 1 clearance
            await page.locator('.cx-move-menu summary').click();
            await page.waitForTimeout(80);
            await page.locator('.cx-export-menu summary').click();
            await page.waitForTimeout(80);
            const popState = await page.evaluate(() => {
                const moveOpen = document.querySelector('.cx-move-menu')?.hasAttribute('open');
                const expOpen = document.querySelector('.cx-export-menu')?.hasAttribute('open');
                const panel = document.querySelector('.cx-export-menu[open] > .cx-nav-actions');
                const bar = document.querySelector('.cx-hud-bottom');
                const pr = panel?.getBoundingClientRect();
                const br = bar?.getBoundingClientRect();
                return { moveOpen, expOpen, clearsBar: pr && br ? pr.bottom <= br.top + 1 : false, panelBottom: pr?.bottom, barTop: br?.top };
            });
            if (popState.moveOpen || !popState.expOpen) fail('single-active-popover', JSON.stringify(popState));
            if (!popState.clearsBar) fail('popover-overlap-row1', JSON.stringify(popState));
            await page.keyboard.press('Escape');

            // 7d. Walkthrough 4-step tour + axe + Follow the Piece story card
            await page.locator('[data-cx="tour:start"]').click();
            await page.locator('[data-cx-tour-card]').waitFor({ state: 'visible' });
            const tourAxe = await checkLayoutAndAxe(page, 'tour-card');
            if (tourAxe.axeViolations.length) fail('tour-card-axe', JSON.stringify(tourAxe.axeViolations));
            await page.locator('[data-cx="tour:step:next"]').click();
            await page.locator('[data-cx="tour:step:next"]').click();
            await page.locator('[data-cx="tour:step:next"]').click();
            const stepAttr = await page.locator('[data-cx-tour-card]').getAttribute('data-step');
            if (stepAttr !== '3') fail('tour-step-4', `Expected data-step="3", got "${stepAttr}"`);
            await page.locator('[data-cx="tour:step:prev"]').click();
            await page.locator('[data-cx="tour:step:prev"]').click();
            await page.locator('[data-cx="tour:step:prev"]').click();
            await page.locator('[data-cx="tour:play-follow"]').click();
            await page.locator('[data-cx-story-card]').waitFor({ state: 'visible' });
            const storyTextBefore = (await page.locator('[data-cx-story-text]').textContent())?.trim() || '';
            const storyAxe = await checkLayoutAndAxe(page, 'story-card');
            if (storyAxe.axeViolations.length) fail('story-card-axe', JSON.stringify(storyAxe.axeViolations));
            if (storyTextBefore.length < 12) fail('story-card-text', `Too short: "${storyTextBefore}"`);
            await page.locator('[data-cx="tour:next-stop"]').click();
            await page.waitForTimeout(150);
            const kickerAfter = (await page.locator('[data-cx-story-kicker]').textContent())?.trim() || '';
            if (!/^Stop 2 \/ /.test(kickerAfter)) fail('story-next-stop', `Expected Stop 2, got "${kickerAfter}"`);
            // Pause audio/follow cleanly
            await page.locator('[data-cx="mode:free-walk"]').click();

            // 7e. Auto-populated "Why here" & single-line Close button in Light drawer
            await page.locator('[data-cx="drawer:inspect"]').click();
            await page.locator('.cx-inspector').waitFor({ state: 'visible' });
            const hasExplain = await page.locator('.cx-inspector .cx-explain-card').isVisible();
            if (!hasExplain) fail('why-here-autopopulate', 'Expected room explanation card above the fold when opening Why here');
            const orderOk = await page.evaluate(() => {
                const card = document.querySelector('.cx-inspector .cx-explain-card');
                const ghost = document.querySelector('.cx-inspector .cx-compare-strip');
                return Boolean(card && ghost && card.getBoundingClientRect().top < ghost.getBoundingClientRect().top);
            });
            if (!orderOk) fail('why-here-order', 'Explanation card should render above Ghost Trace Overlay');
            await page.locator('[data-cx="drawer:view"]').click();
            await page.locator('.cx-view-panel').waitFor({ state: 'visible' });
            const closeBtnH = await page.locator('.cx-view-panel .cx-drawer-head button').evaluate((el) => el.getBoundingClientRect().height);
            if (closeBtnH > 42) fail('light-close-wrap', `Light drawer Close button wrapped (${closeBtnH}px)`);

            // 7f. Unified navigation: World (with 3D Print open) -> Library (Atlas) -> Walk button -> back to World (drawer reset)
            await page.locator('[data-cx="drawer:print3d"]').click();
            await page.locator('.cx-print3d-panel').waitFor({ state: 'visible' });
            await page.locator('.cx-home[data-cx="explore-buildings"]').click();
            await page.locator('#aName').waitFor({ state: 'visible' });
            const walkBtn = page.locator('#studio [data-do="walkthrough"]');
            await walkBtn.waitFor({ state: 'visible' });
            const atlasAxe = await checkLayoutAndAxe(page, 'atlas-with-walk');
            if (atlasAxe.axeViolations.length) fail('atlas-walk-axe', JSON.stringify(atlasAxe.axeViolations));
            await walkBtn.click();
            await page.locator('#world-experience:not([hidden])').waitFor({ state: 'visible' });
            const stalePrint = await page.locator('.cx-print3d-panel').isVisible().catch(() => false);
            if (stalePrint) fail('stale-drawer-reset', '3D Print drawer remained open after Library -> Walk');

            // 7g. Create sidebar CTA
            await page.locator('[data-cx="create"]').click();
            await page.locator('#cm[open]').waitFor({ state: 'visible' });
            await page.locator('#cm .cm-aside-walk').waitFor({ state: 'visible' });
            const createAxe = await checkLayoutAndAxe(page, 'create-aside-walk');
            if (createAxe.axeViolations.length) fail('create-walk-axe', JSON.stringify(createAxe.axeViolations));
            await page.locator('#cm .cm-aside-walk').click();
            await page.locator('#world-experience:not([hidden])').waitFor({ state: 'visible' });

            if (errors.length) fail('rc16-ux-errors', JSON.stringify(errors));
            if (network.length) fail('rc16-ux-network', JSON.stringify(network));
            pass('rc16-walkthrough-and-unified-nav', `heights=${JSON.stringify(heights)} closeBtnH=${Math.round(closeBtnH)}px`);
        } finally {
            await context.close();
        }
    }
} finally {
    await browser.close();
}

if (failures.length) {
    console.error(`\nux-responsive FAILED (${failures.length} failures)`);
    process.exit(1);
}
console.log('\nux-responsive PASSED (all checks green)');
