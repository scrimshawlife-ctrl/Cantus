// End-to-end offline browser verification for Cantus Live (RC 15 gate).
// Run via: npm run verify:world
// Expects built Cantus Live.html and Cantus.qa.html at the repo root.
// Honors CANTUS_CHROME and CANTUS_TEST_GL=software (matching offline-browser.mjs).
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { launchOfflineBrowser } from './offline-browser.mjs';
import { PROPOSAL_IDS } from '../maker/proposals.mjs';
import { ENVIRONMENT_PRESETS } from '../maker/environments.mjs';
import { REPRESENTATION_PALETTES } from '../maker/material-palettes.mjs';
import { findActiveRoom } from '../maker/walker.mjs';

const MAX_HTML_BYTES = 6_000_000;
const LIGHTING_MODES = ['morning-sun', 'golden', 'chiaroscuro', 'twilight', 'nocturne', 'overcast-sky'];
const ENV_IDS = ENVIRONMENT_PRESETS.filter((e) => e.id !== 'auto').map((e) => e.id);
const PALETTE_IDS = REPRESENTATION_PALETTES.map((p) => p.id);
const ALL_DRAWERS = ['inspect', 'sections', 'view', 'acoustics', 'cymatics', 'print3d'];
const PRINT_CHECK_DESIGNS = ['returning-court', 'rome', 'cymatic-hall'];
const WELD_TOLERANCES_MM = [0.001, 0.01, 0.05];

const failures = [];
function fail(check, detail) {
    const msg = `[FAIL] ${check}: ${detail}`;
    console.error(msg);
    failures.push(msg);
}
function pass(check, detail = '') {
    console.log(`[PASS] ${check}${detail ? `: ${detail}` : ''}`);
}

function analyzeBinaryStl(buf, weldTolMm = 0.01) {
    assert.ok(buf.length >= 84, `STL too small (${buf.length} bytes)`);
    const triCount = buf.readUInt32LE(80);
    assert.equal(buf.length, 84 + triCount * 50, `STL size mismatch: ${buf.length} != ${84 + triCount * 50}`);
    assert.ok(triCount > 0, 'STL has 0 triangles');

    const quant = (v) => Math.round(v / weldTolMm);
    const keyOf = (x, y, z) => `${quant(x)},${quant(y)},${quant(z)}`;
    const undirected = new Map();
    const directed = new Map();
    let degenerate = 0;
    let signedVolume = 0;

    for (let i = 0; i < triCount; i++) {
        const off = 84 + i * 50 + 12;
        const ax = buf.readFloatLE(off), ay = buf.readFloatLE(off + 4), az = buf.readFloatLE(off + 8);
        const bx = buf.readFloatLE(off + 12), by = buf.readFloatLE(off + 16), bz = buf.readFloatLE(off + 20);
        const cx = buf.readFloatLE(off + 24), cy = buf.readFloatLE(off + 28), cz = buf.readFloatLE(off + 32);

        const abx = bx - ax, aby = by - ay, abz = bz - az;
        const acx = cx - ax, acy = cy - ay, acz = cz - az;
        const nx = aby * acz - abz * acy;
        const ny = abz * acx - abx * acz;
        const nz = abx * acy - aby * acx;
        const area2 = Math.hypot(nx, ny, nz);
        if (!(area2 > 1e-12)) degenerate++;

        signedVolume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;

        const ka = keyOf(ax, ay, az);
        const kb = keyOf(bx, by, bz);
        const kc = keyOf(cx, cy, cz);
        for (const [u, v] of [[ka, kb], [kb, kc], [kc, ka]]) {
            const uk = u < v ? `${u}|${v}` : `${v}|${u}`;
            undirected.set(uk, (undirected.get(uk) || 0) + 1);
            const dk = `${u}>${v}`;
            directed.set(dk, (directed.get(dk) || 0) + 1);
        }
    }

    let openEdges = 0;
    let nonManifoldEdges = 0;
    let badWinding = 0;
    for (const [uk, count] of undirected) {
        if (count === 1) openEdges++;
        else if (count !== 2) nonManifoldEdges++;
        else {
            const [u, v] = uk.split('|');
            const fwd = directed.get(`${u}>${v}`) || 0;
            const rev = directed.get(`${v}>${u}`) || 0;
            if (fwd !== 1 || rev !== 1) badWinding++;
        }
    }
    return { triCount, degenerate, openEdges, nonManifoldEdges, badWinding, signedVolume };
}

async function sampleCanvasSignature(page) {
    return page.evaluate(() => {
        const c = document.querySelector('#world-canvas');
        if (!c || !c.width || !c.height) return { nonBlank: false, unique: 0, hash: '0' };
        const ctx = c.getContext('2d');
        if (!ctx) return { nonBlank: false, unique: 0, hash: 'no-2d' };
        const w = c.width, h = c.height;
        const rows = [Math.floor(h * 0.25), Math.floor(h * 0.5), Math.floor(h * 0.75)];
        const colors = new Set();
        let sum = 0;
        for (const y of rows) {
            const data = ctx.getImageData(0, y, w, 1).data;
            const u32 = new Uint32Array(data.buffer);
            for (let i = 0; i < u32.length; i += 4) {
                colors.add(u32[i]);
                sum = (sum * 31 + u32[i]) >>> 0;
            }
        }
        return { nonBlank: colors.size > 4, unique: colors.size, hash: sum.toString(16), w, h };
    });
}

async function waitForWorldRendered(page, label = 'world') {
    await page.waitForFunction(() => {
        const exp = document.querySelector('#world-experience');
        if (!exp || exp.hidden) return false;
        const c = document.querySelector('#world-canvas');
        const ctx = c?.getContext('2d');
        if (!c || !ctx || !c.width || !c.height) return false;
        const h = c.height;
        const rows = [Math.floor(h * 0.25), Math.floor(h * 0.5), Math.floor(h * 0.75)];
        const colors = new Set();
        for (const y of rows) {
            const u32 = new Uint32Array(ctx.getImageData(0, y, c.width, 1).data.buffer);
            for (let i = 0; i < u32.length; i += 4) colors.add(u32[i]);
        }
        return colors.size > 4;
    }, undefined, { timeout: 60000 }).catch((err) => {
        throw Error(`Timed out waiting for rendered pixels (${label}): ${err.message}`);
    });
}

async function attachErrorListeners(page, sink) {
    page.on('pageerror', (e) => sink.pageErrors.push(e.message));
    page.on('console', (m) => {
        if (m.type() === 'error') sink.consoleErrors.push(m.text());
    });
    page.on('request', (r) => {
        if (/^https?:/.test(r.url())) sink.externalRequests.push(r.url());
    });
    await page.addInitScript(() => {
        window.__verifyViolations = [];
        document.addEventListener('securitypolicyviolation', (e) => {
            window.__verifyViolations.push(`${e.effectiveDirective}:${e.blockedURI}`);
        });
    });
}

async function downloadBuffer(page, triggerFn) {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), triggerFn()]);
    const filePath = await dl.path();
    assert.ok(filePath, `Download failed for ${dl.suggestedFilename()}`);
    return { filename: dl.suggestedFilename(), bytes: await readFile(filePath) };
}

async function runPhaseProduction(browser) {
    console.log('\n=== Phase A: Production Cantus Live.html (offline) ===');
    const htmlPath = resolve('Cantus Live.html');
    const info = await stat(htmlPath);
    if (info.size > MAX_HTML_BYTES) {
        fail('bundle-size', `Cantus Live.html is ${info.size} bytes (limit ${MAX_HTML_BYTES})`);
    } else {
        pass('bundle-size', `${info.size} bytes (<= ${MAX_HTML_BYTES})`);
    }

    const htmlText = await readFile(htmlPath, 'utf8');
    if (!htmlText.includes("connect-src 'none'")) {
        fail('offline-csp', "Missing connect-src 'none' in Cantus Live.html");
    } else {
        pass('offline-csp', "connect-src 'none' present");
    }

    const sink = { pageErrors: [], consoleErrors: [], externalRequests: [] };
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await context.setOffline(true);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    await attachErrorListeners(page, sink);

    try {
        await page.goto(pathToFileURL(htmlPath).href + '#example');
        await waitForWorldRendered(page, 'initial returning-court');
        pass('load-offline', 'Cantus Live.html#example rendered offline');

        const revText = (await page.locator('[data-cx-field="revision-id"]').textContent())?.trim() || '';
        if (!revText.startsWith('rev ')) fail('revision-badge', `Unexpected revision badge: "${revText}"`);
        else pass('revision-badge', revText);

        // 1. Walk through the building
        const beforeWalk = await sampleCanvasSignature(page);
        await page.locator('#world-canvas').click({ position: { x: 720, y: 450 } });
        const waitFrames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        await page.keyboard.down('KeyW');
        await waitFrames();
        await page.waitForTimeout(350);
        await page.keyboard.up('KeyW');
        await page.keyboard.down('ArrowRight');
        await waitFrames();
        await page.waitForTimeout(300);
        await page.keyboard.up('ArrowRight');
        await waitFrames();
        const afterWalk = await sampleCanvasSignature(page);
        if (!afterWalk.nonBlank || afterWalk.hash === beforeWalk.hash) {
            fail('walk-movement', `Canvas did not change after KeyW + ArrowRight (${beforeWalk.hash} -> ${afterWalk.hash})`);
        } else {
            pass('walk-movement', `pixels changed (${beforeWalk.hash} -> ${afterWalk.hash})`);
        }

        // Also test jumping to a stop via the dropdown
        const stopSel = page.locator('[data-cx-stop]');
        const stopCount = await stopSel.locator('option').count();
        if (stopCount < 2) {
            fail('stop-select', `Expected >= 2 stops, got ${stopCount}`);
        } else {
            const beforeStop = await sampleCanvasSignature(page);
            await stopSel.selectOption({ index: Math.min(2, stopCount - 1) });
            await page.waitForTimeout(350);
            const afterStop = await sampleCanvasSignature(page);
            const roomText = (await page.locator('[data-cx-field="room-name"]').textContent())?.trim() || '';
            if (!afterStop.nonBlank || !roomText) {
                fail('stop-jump', `Blank frame or empty room name after stop jump ("${roomText}")`);
            } else {
                pass('stop-jump', `jumped across ${stopCount} stops, room="${roomText}", hash ${beforeStop.hash}->${afterStop.hash}`);
            }
        }

        // 2. Open every drawer and close cleanly
        const act = (cmd) => page.locator(`[data-cx="${cmd}"]`).first().click();
        for (const drawer of ALL_DRAWERS) {
            await act(`drawer:${drawer}`);
            const visible = await page.locator('.cx-drawer').isVisible();
            if (!visible) {
                fail(`drawer:${drawer}`, 'Drawer did not become visible');
            } else {
                const heading = (await page.locator('.cx-drawer h2').first().textContent())?.trim() || '';
                pass(`drawer:${drawer}`, `opened "${heading}"`);
            }
            await act('close-drawer');
            const stillVisible = await page.locator('.cx-drawer').isVisible().catch(() => false);
            if (stillVisible) fail(`drawer:${drawer}`, 'Drawer failed to close');
        }

        // 3. Light drawer: moods, environments, and palettes
        await act('drawer:view');
        const rendererNote = (await page.locator('[data-cx-renderer]').textContent())?.trim() || '';
        console.log(`[INFO] Renderer note: ${rendererNote}`);

        for (const mood of LIGHTING_MODES) {
            const btn = page.locator(`[data-cx="lighting:${mood}"]`);
            await btn.click();
            await page.waitForTimeout(100);
            const pressed = await btn.getAttribute('aria-pressed');
            if (pressed !== 'true') fail(`lighting:${mood}`, `aria-pressed="${pressed}"`);
        }
        pass('lighting-moods', `cycled all ${LIGHTING_MODES.length} moods`);

        for (const envId of ENV_IDS) {
            const btn = page.locator(`[data-cx="environment:${envId}"]`);
            await btn.click();
            await page.waitForTimeout(100);
            const pressed = await btn.getAttribute('aria-pressed');
            if (pressed !== 'true') fail(`environment:${envId}`, `aria-pressed="${pressed}"`);
        }
        pass('environments', `cycled all ${ENV_IDS.length} environments`);

        for (const palId of PALETTE_IDS) {
            const btn = page.locator(`[data-cx="representation:${palId}"]`);
            await btn.click();
            await page.waitForTimeout(100);
            const pressed = await btn.getAttribute('aria-pressed');
            if (pressed !== 'true') fail(`palette:${palId}`, `aria-pressed="${pressed}"`);
        }
        pass('palettes', `cycled all ${PALETTE_IDS.length} palettes`);
        await act('close-drawer');

        // 4. Cymatics drawer interactions
        await act('drawer:cymatics');
        await act('cymatics:toggle');
        await page.waitForTimeout(150);
        const jumpCheck = page.locator('[data-cx-cymatic-check="jumpToSite"]');
        if (await jumpCheck.isChecked()) await jumpCheck.uncheck();
        await act('cymatics-preset:gothic-rose');
        await page.waitForTimeout(150);
        await act('cymatics:geom:polar');
        await page.waitForTimeout(100);
        const hzSlider = page.locator('[data-cx-cymatic="hz"]');
        await hzSlider.fill('432');
        await hzSlider.dispatchEvent('input');
        await hzSlider.dispatchEvent('change');
        await page.waitForTimeout(200);
        const hzReadout = (await page.locator('[data-cx-cymatic-hz-readout]').textContent())?.trim() || '';
        const hasAlignment = await page.locator('[data-cx-cymatic-alignment]').isVisible().catch(() => false);
        if (!hzReadout.includes('432')) fail('cymatics-hz', `Expected 432 Hz readout, got "${hzReadout}"`);
        else pass('cymatics-controls', `${hzReadout}, alignmentVisible=${hasAlignment}`);
        await act('close-drawer');

        // 5. Project ZIP download
        const zipDl = await downloadBuffer(page, () => act('save-project'));
        try {
            const entries = unzipSync(new Uint8Array(zipDl.bytes));
            const names = Object.keys(entries);
            for (const req of ['Design.json', 'Building.glb', 'Blueprint.svg']) {
                if (!entries[req] || entries[req].length === 0) {
                    fail('project-zip', `Missing or empty entry "${req}" in ${zipDl.filename}`);
                }
            }
            const design = JSON.parse(new TextDecoder().decode(entries['Design.json']));
            if (design?.model?.proposalId !== 'returning-court') {
                fail('project-zip', `Expected proposalId "returning-court", got "${design?.model?.proposalId}"`);
            } else {
                pass('project-zip', `${zipDl.filename} (${zipDl.bytes.length} bytes, ${names.length} entries)`);
            }
        } catch (err) {
            fail('project-zip', `Invalid ZIP ${zipDl.filename}: ${err.message}`);
        }

        // 6. 3D Print downloads & manifold checks across returning-court, rome, cymatic-hall
        const proposalSelect = page.locator('[data-cx-select="proposal"]');
        let renderedCount = 0;
        for (const pid of PROPOSAL_IDS) {
            await proposalSelect.selectOption(pid);
            let renderedOk = false;
            try {
                await waitForWorldRendered(page, `proposal:${pid}`);
                renderedOk = true;
                renderedCount++;
            } catch (err) {
                fail(`proposal-render:${pid}`, err.message);
            }
            const roomName = (await page.locator('[data-cx-field="room-name"]').textContent())?.trim() || '';
            if (!roomName) {
                fail(`proposal:${pid}`, 'Empty room name after switching design');
            }
            if (renderedOk && PRINT_CHECK_DESIGNS.includes(pid)) {
                await act('drawer:print3d');
                await page.locator('[data-cx-print3d-preflight]').waitFor({ timeout: 30000 });
                if (pid === 'returning-court') {
                    await page.locator('[data-cx-print3d="printerId"]').selectOption('prusa-mk4');
                    await page.waitForTimeout(150);
                    const threeMf = await downloadBuffer(page, () => act('print3d-export:3mf'));
                    try {
                        const entries = unzipSync(new Uint8Array(threeMf.bytes));
                        const modelXml = entries['3D/3dmodel.model'];
                        if (!modelXml || !new TextDecoder().decode(modelXml).includes('<mesh')) {
                            fail('print-3mf:returning-court', 'Missing 3D/3dmodel.model mesh in 3MF');
                        } else {
                            pass('print-3mf:returning-court', `${threeMf.filename} (${threeMf.bytes.length} bytes)`);
                        }
                    } catch (err) {
                        fail('print-3mf:returning-court', `Invalid 3MF: ${err.message}`);
                    }
                }
                const stl = await downloadBuffer(page, () => act('print3d-export:stl-body'));
                try {
                    const statsByTol = {};
                    let bad = false;
                    for (const tol of WELD_TOLERANCES_MM) {
                        const s = analyzeBinaryStl(stl.bytes, tol);
                        statsByTol[tol] = s;
                        if (s.openEdges > 0 || s.nonManifoldEdges > 0 || s.badWinding > 0 || s.degenerate > 0 || !(s.signedVolume > 0)) {
                            bad = true;
                        }
                    }
                    const s = statsByTol[0.01];
                    const summary = `tris=${s.triCount} open(0.001/0.01/0.05)=${statsByTol[0.001].openEdges}/${s.openEdges}/${statsByTol[0.05].openEdges} nonManifold=${s.nonManifoldEdges} badWinding=${s.badWinding} degen=${s.degenerate} vol=${s.signedVolume.toFixed(1)}mm3`;
                    if (bad) fail(`print-stl-manifold:${pid}`, summary);
                    else pass(`print-stl-manifold:${pid}`, `${stl.filename} ${summary}`);
                } catch (err) {
                    fail(`print-stl-manifold:${pid}`, err.message);
                }
                await act('close-drawer');
            }
        }
        if (renderedCount === PROPOSAL_IDS.length) {
            pass('all-proposals-rendered', `switched through all ${PROPOSAL_IDS.length} designs`);
        } else {
            fail('all-proposals-rendered', `only ${renderedCount}/${PROPOSAL_IDS.length} designs rendered non-blank pixels`);
        }

        const violations = await page.evaluate(() => window.__verifyViolations || []);
        if (violations.length) fail('csp-violations', violations.join('; '));
        else pass('csp-violations', '0 CSP violations');
        if (sink.externalRequests.length) fail('external-requests', sink.externalRequests.join('; '));
        else pass('external-requests', '0 external HTTP(S) requests');
        if (sink.pageErrors.length) fail('page-errors', sink.pageErrors.join(' | '));
        else pass('page-errors', '0 uncaught page errors');
        if (sink.consoleErrors.length) fail('console-errors', sink.consoleErrors.join(' | '));
        else pass('console-errors', '0 console errors');
    } finally {
        await context.close();
    }
}

async function runPhaseSpawnQA(browser) {
    console.log('\n=== Phase B: Spawn pose & room-label agreement (Cantus.qa.html offline) ===');
    const qaPath = resolve('Cantus.qa.html');
    const sink = { pageErrors: [], consoleErrors: [], externalRequests: [] };
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.setOffline(true);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    await attachErrorListeners(page, sink);

    // Build an order that starts at returning-court and switches across ALL 17 designs
    // (including returning-court -> rome -> paris -> returning-court -> remaining).
    const order = ['returning-court', 'rome', 'paris', 'cymatic-hall',
        ...PROPOSAL_IDS.filter((id) => !['returning-court', 'rome', 'paris', 'cymatic-hall'].includes(id))];

    try {
        await page.goto(pathToFileURL(qaPath).href + '#example');
        await page.evaluate(async () => { await __cantusQA.worldView.ready; });
        const proposalSelect = page.locator('[data-cx-select="proposal"]');

        for (const pid of order) {
            await proposalSelect.selectOption(pid);
            await page.waitForFunction((expected) =>
                __cantusQA.revision?.model?.proposalId === expected, pid, { timeout: 30000 });
            await page.waitForTimeout(300);

            const snap = await page.evaluate(() => {
                const pose = __cantusQA.worldView.getCameraPose();
                const hit = __cantusQA.worldView.raycastScreen(0, 0);
                const model = __cantusQA.revision.model;
                const headerRoom = document.querySelector('[data-cx-field="room-name"]')?.textContent?.trim() || '';
                const rooms = (model.rooms || []).map((r) => ({
                    id: r.id,
                    name: r.name,
                    kind: r.kind,
                    floorY: r.floorY,
                    ceilingY: r.ceilingY,
                    clearVolumeM3: r.clearVolumeM3,
                    polygonXZ: r.polygonXZ,
                    polygon: r.polygon,
                    bounds: r.bounds,
                }));
                const floors = (model.circulation?.floors || []).map((f) => ({
                    id: f.id,
                    roomId: f.roomId,
                    elevationY: f.elevationY,
                    y: f.y,
                    exterior: f.exterior,
                    polygonXZ: f.polygonXZ,
                    polygon: f.polygon,
                    bounds: f.bounds,
                }));
                return {
                    pose,
                    headerRoom,
                    forwardHit: hit?.hit ? { distance: hit.distance, elementId: hit.elementId, material: hit.material } : null,
                    modelLite: { rooms, circulation: { floors } },
                };
            });

            const { pose, headerRoom, forwardHit, modelLite } = snap;
            // Check rooms[].polygonXZ directly (no exterior floor-bbox fallback, which masks Pantheon spawning outside).
            const activeRoom = findActiveRoom({ rooms: modelLite.rooms }, pose.x, pose.y ?? 1.6, pose.z);
            const fallbackRoom = activeRoom ? null : findActiveRoom(modelLite, pose.x, pose.y ?? 1.6, pose.z);
            const issues = [];
            if (!activeRoom) {
                issues.push(
                    `pose (${pose.x.toFixed(2)}, ${(pose.y ?? 0).toFixed(2)}, ${pose.z.toFixed(2)}) is OUTSIDE all room polygons` +
                        (fallbackRoom ? ` (floor fallback "${fallbackRoom.name}", header "${headerRoom}")` : ''),
                );
            } else if (headerRoom !== activeRoom.name) {
                issues.push(`header room "${headerRoom}" != actual room "${activeRoom.name}" at (${pose.x.toFixed(2)}, ${pose.z.toFixed(2)})`);
            }
            if (forwardHit && forwardHit.distance < 2.0) {
                issues.push(`forward view blocked at ${forwardHit.distance.toFixed(2)} m (< 2.0 m, ${forwardHit.elementId || forwardHit.material || 'mesh'})`);
            }
            if (issues.length) {
                fail(`spawn:${pid}`, issues.join('; '));
            } else {
                const distStr = forwardHit ? `${forwardHit.distance.toFixed(2)} m` : 'open';
                pass(`spawn:${pid}`, `room="${activeRoom.name}", view=${distStr}`);
            }
        }

        if (sink.pageErrors.length) fail('qa-page-errors', sink.pageErrors.join(' | '));
        if (sink.consoleErrors.length) fail('qa-console-errors', sink.consoleErrors.join(' | '));
        if (sink.externalRequests.length) fail('qa-external-requests', sink.externalRequests.join('; '));
    } finally {
        await context.close();
    }
}

const browser = await launchOfflineBrowser();
try {
    console.log(`Browser: ${browser.version()}`);
    await runPhaseProduction(browser);
    await runPhaseSpawnQA(browser);
} finally {
    await browser.close();
}

console.log(`\n=== Summary: ${failures.length} failure(s) ===`);
if (failures.length > 0) {
    process.exitCode = 1;
}
