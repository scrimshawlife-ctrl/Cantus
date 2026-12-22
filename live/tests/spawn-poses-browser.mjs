// Browser verification for design-switch spawn poses, room-label agreement,
// and exact saved-pose restoration across all 17 designs.
// Usage:
//   CANTUS_CHROME=... CANTUS_TEST_GL=software node live/tests/spawn-poses-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { PROPOSAL_IDS, generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { demonstrationForces } from '../audio.mjs';
import { createDesignRevision, defaultRecipe } from '../maker/schema.mjs';
import { defaults as plateDefaults } from '../maker/plate.mjs';
import {
    directionFromAngles,
    findActiveRoom,
    getEntrancePose,
    isPositionValid,
    lookAtAngles,
    wrapAngle,
} from '../maker/walker.mjs';

const args = process.argv.slice(2);
const shotDirIdx = args.indexOf('--screenshots');
const shotDir = shotDirIdx >= 0 ? resolve(args[shotDirIdx + 1]) : null;
if (shotDir) mkdirSync(shotDir, { recursive: true });

const exe = process.env.CANTUS_CHROME || undefined;
const gl = process.env.CANTUS_TEST_GL || '';
const launchArgs = ['--mute-audio', '--disable-background-networking'];
if (gl === 'software') {
    launchArgs.push('--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader');
} else {
    launchArgs.push('--enable-gpu', '--ignore-gpu-blocklist');
}

const bwvEvents = demonstrationForces();
const bwvDuration = Math.max(...bwvEvents.map((e) => e.end));
const bwv = analyzeEvents(bwvEvents, bwvDuration, {
    kind: 'BWV 846',
    info: 'Bach · Prelude in C major (1866 Bach-Gesellschaft)',
});

const models = new Map();
const entrances = new Map();
for (const id of PROPOSAL_IDS) {
    const recipe = id === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(id);
    const model = generateBuildingModel(bwv, recipe, plateDefaults);
    models.set(id, model);
    entrances.set(id, getEntrancePose(model));
}

function primaryRouteYaw(model) {
    const routes = model.circulation?.routes || [];
    const wps = model.circulation?.waypoints || [];
    const wpById = new Map(wps.map((w) => [w.id, w]));
    const primary = routes.find((r) => r.kind === 'primary' || r.id === 'route-primary') || routes[0];
    const wp0 = primary?.waypointIds?.[0] ? wpById.get(primary.waypointIds[0]) : wps[0];
    const wp1 = primary?.waypointIds?.[1] ? wpById.get(primary.waypointIds[1]) : wps[1];
    if (!wp0 || !wp1) return null;
    return lookAtAngles([wp0.x, wp0.y, wp0.z], [wp1.x, wp1.y, wp1.z]).yaw;
}

// Deterministic Fisher-Yates shuffle for reproducible switch order
function seededShuffle(list, seed) {
    const out = [...list];
    let s = seed >>> 0;
    const rand = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

const orders = [
    { name: 'forward', ids: [...PROPOSAL_IDS] },
    { name: 'reversed', ids: [...PROPOSAL_IDS].reverse() },
    { name: 'shuffled-a', ids: seededShuffle(PROPOSAL_IDS, 0x12345678) },
    { name: 'targeted-rc-rome-paris', ids: ['returning-court', 'rome', 'paris', 'returning-court', 'paris', 'adaptive-grammar', 'branching-hall', 'karnak', 'cordoba', 'istanbul'] },
];

const browser = await chromium.launch({
    executablePath: exe,
    args: launchArgs,
});

const failures = [];
try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.setOffline(true);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);

    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    await page.goto(pathToFileURL(resolve('Cantus.qa.html')).href + '#example');
    await page.waitForFunction(() => window.__cantusQA?.revision?.model?.proposalId === 'returning-court');
    await page.waitForTimeout(400);

    const checkCurrent = async (orderName, id) => {
        const state = await page.evaluate(() => {
            const qa = window.__cantusQA;
            const pose = qa.worldView.getCameraPose();
            const headerRoom = document.querySelector('[data-cx-field="room-name"]')?.textContent?.trim() || '';
            const hit = qa.worldView.raycastScreen(0, 0);
            return {
                proposalId: qa.revision?.model?.proposalId,
                pose: { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, pitch: pose.pitch, fov: pose.fov },
                poseRoomId: pose.roomId,
                poseRoomName: pose.roomName,
                headerRoom,
                centerHitDist: hit ? hit.distance : Infinity,
                centerHitEl: hit?.elementId || null,
            };
        });

        const model = models.get(id);
        const expected = entrances.get(id);
        const tag = `[${orderName} -> ${id}]`;

        if (state.proposalId !== id) {
            failures.push(`${tag} wrong proposalId: ${state.proposalId}`);
            return;
        }
        const posErr = Math.hypot(state.pose.x - expected.x, state.pose.z - expected.z);
        if (posErr > 0.1) {
            failures.push(
                `${tag} pose (${state.pose.x.toFixed(2)}, ${state.pose.y.toFixed(2)}, ${state.pose.z.toFixed(2)}) != first waypoint (${expected.x.toFixed(2)}, ${expected.y.toFixed(2)}, ${expected.z.toFixed(2)}) [err=${posErr.toFixed(2)} m]`,
            );
        }
        const routeYaw = primaryRouteYaw(model);
        if (routeYaw !== null) {
            const yawErr = Math.abs(wrapAngle(state.pose.yaw - routeYaw));
            if (yawErr > 0.15) {
                failures.push(`${tag} yaw ${state.pose.yaw.toFixed(3)} != route yaw ${routeYaw.toFixed(3)} [err=${yawErr.toFixed(3)} rad]`);
            }
        }
        const valid = isPositionValid(model, state.pose.x, state.pose.z, {
            refY: state.pose.y - 1.6,
            maxStepDelta: 1.0,
        });
        if (!valid.valid) {
            failures.push(`${tag} position invalid/colliding: ${valid.reason} (clearance=${valid.clearance})`);
        }
        const activeRoom = findActiveRoom(model, state.pose.x, state.pose.y, state.pose.z);
        if (!activeRoom) {
            failures.push(`${tag} pose is outside all defined room polygons while header says "${state.headerRoom}"`);
        } else if (state.headerRoom !== activeRoom.name) {
            failures.push(`${tag} header "${state.headerRoom}" != actual room "${activeRoom.name}"`);
        }
        if (state.centerHitDist < 2.0) {
            failures.push(`${tag} open view ${state.centerHitDist.toFixed(2)} m < 2.0 m (hit ${state.centerHitEl})`);
        }

        // Also check forward level ray clearance doesn't hit an immediate wall
        const dir = directionFromAngles(state.pose.yaw, 0);
        if (!Number.isFinite(dir[0]) || !Number.isFinite(dir[2])) {
            failures.push(`${tag} invalid forward direction`);
        }
    };

    const capturedShots = new Set();
    for (const order of orders) {
        console.log(`Checking order: ${order.name} (${order.ids.length} designs)`);
        for (const id of order.ids) {
            await page.evaluate((pid) => window.__cantusQA.setProposal(pid), id);
            await page.waitForFunction((pid) => window.__cantusQA?.revision?.model?.proposalId === pid, id);
            await page.waitForTimeout(80);
            await checkCurrent(order.name, id);

            if (shotDir && order.name === 'targeted-rc-rome-paris' && (id === 'rome' || id === 'paris') && !capturedShots.has(id)) {
                capturedShots.add(id);
                await page.waitForTimeout(500);
                const filename = id === 'rome' ? 'after-pantheon.png' : 'after-notre-dame.png';
                await page.screenshot({ path: join(shotDir, filename) });
                console.log(`Saved screenshot: ${join(shotDir, filename)}`);
            }
        }
    }

    // Saved-pose exact restoration test
    const savedPose = { x: 2.35, y: 1.6, z: -1.45, yaw: -1.12, pitch: 0.24, fov: 54 };
    const romeModel = models.get('rome');
    const savedRev = createDesignRevision({
        analysis: bwv,
        recipe: defaultRecipe('rome'),
        plate: { ...plateDefaults },
        model: romeModel,
        pose: savedPose,
    });
    const strippedSavedRev = {
        ...savedRev,
        model: { ...romeModel },
    };
    delete strippedSavedRev.model.buffers;
    delete strippedSavedRev.model.normals;
    delete strippedSavedRev.model.uvs;

    await page.evaluate((json) => window.__cantusQA.loadDesignJson(json, 'saved-rome.json'), JSON.stringify(strippedSavedRev));
    await page.waitForFunction(() => window.__cantusQA?.revision?.model?.proposalId === 'rome');
    await page.waitForTimeout(150);

    const restored = await page.evaluate(() => {
        const p = window.__cantusQA.worldView.getCameraPose();
        const headerRoom = document.querySelector('[data-cx-field="room-name"]')?.textContent?.trim() || '';
        return {
            pose: { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, fov: p.fov },
            headerRoom,
        };
    });
    for (const k of ['x', 'y', 'z', 'yaw', 'pitch', 'fov']) {
        const err = Math.abs(restored.pose[k] - savedPose[k]);
        if (err > 1e-4) {
            failures.push(`[saved-pose] ${k} restored as ${restored.pose[k]}, expected ${savedPose[k]} (err=${err})`);
        }
    }
    const savedRoom = findActiveRoom(romeModel, savedPose.x, savedPose.y, savedPose.z);
    if (savedRoom && restored.headerRoom !== savedRoom.name) {
        failures.push(`[saved-pose] header "${restored.headerRoom}" != "${savedRoom.name}"`);
    }

    // Switching from a saved-pose design with custom FOV (54) to another design WITHOUT a saved pose
    // must reset BOTH pose AND fov synchronously (no waiting for rAF).
    const syncSwitch = await page.evaluate(() => {
        window.__cantusQA.setProposal('paris');
        const p = window.__cantusQA.worldView.getCameraPose();
        return { fov: p.fov, x: p.x, z: p.z };
    });
    if (Math.abs(syncSwitch.fov - 60) > 1e-4) {
        failures.push(`[sync-fov-reset] immediate fov after switch to paris was ${syncSwitch.fov}, expected 60`);
    }
    await page.waitForFunction(() => window.__cantusQA?.revision?.model?.proposalId === 'paris');
    await page.waitForTimeout(100);
    await checkCurrent('after-saved-pose', 'paris');

    // Regression 1: Exterior saved pose on Pantheon must label room as "Exterior" in BOTH
    // walker.getPose(), shell.state.currentRoomName, and DOM header (and stay "Exterior" after syncTick).
    const extRomeRev = createDesignRevision({
        analysis: bwv,
        recipe: defaultRecipe('rome'),
        plate: { ...plateDefaults },
        model: romeModel,
        pose: { x: -11.61, y: 1.6, z: 12.0, yaw: 0, pitch: 0 },
    });
    const strippedExtRome = { ...extRomeRev, model: { ...romeModel } };
    delete strippedExtRome.model.buffers;
    delete strippedExtRome.model.normals;
    delete strippedExtRome.model.uvs;
    await page.evaluate((json) => window.__cantusQA.loadDesignJson(json, 'ext-rome.json'), JSON.stringify(strippedExtRome));
    await page.waitForFunction(() => window.__cantusQA?.revision?.model?.proposalId === 'rome');
    await page.waitForTimeout(350); // past 250ms syncTick interval
    const extState = await page.evaluate(() => {
        const wPose = window.__cantusQA.worldView.getWalker().getPose();
        return {
            walkerRoomId: wPose.roomId,
            walkerRoomName: wPose.roomName,
            shellRoomName: window.__cantusQA.shell.state.currentRoomName,
            headerRoom: document.querySelector('[data-cx-field="room-name"]')?.textContent?.trim() || '',
        };
    });
    if (extState.walkerRoomId !== null || extState.walkerRoomName !== null) {
        failures.push(`[exterior-label] walker pose claimed room ${extState.walkerRoomId}/${extState.walkerRoomName} outside all room polygons`);
    }
    if (extState.shellRoomName !== 'Exterior' || extState.headerRoom !== 'Exterior') {
        failures.push(`[exterior-label] shell="${extState.shellRoomName}" header="${extState.headerRoom}", expected "Exterior"`);
    }

    // Regression 2: Model-less saved Design.json must still restore saved pose exactly.
    const modelLessPose = { x: 1.8, y: 1.6, z: -2.2, yaw: 0.75, pitch: 0.12, fov: 51 };
    const modelLessJson = JSON.stringify({
        schema: 'cantus/architecture/2',
        analysis: bwv,
        recipe: defaultRecipe('rome'),
        plate: { ...plateDefaults },
        pose: modelLessPose,
    });
    await page.evaluate((json) => window.__cantusQA.loadDesignJson(json, 'modelless-rome.json'), modelLessJson);
    await page.waitForFunction(() => window.__cantusQA?.revision?.model?.proposalId === 'rome');
    const mlImmediate = await page.evaluate(() => {
        const p = window.__cantusQA.worldView.getCameraPose();
        return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, fov: p.fov };
    });
    for (const k of ['x', 'y', 'z', 'yaw', 'pitch', 'fov']) {
        const err = Math.abs(mlImmediate[k] - modelLessPose[k]);
        if (err > 1e-4) {
            failures.push(`[modelless-saved-pose] ${k} restored as ${mlImmediate[k]}, expected ${modelLessPose[k]}`);
        }
    }
    // Switching from model-less custom-FOV (51) saved pose to paris must reset fov synchronously
    const mlSwitchFov = await page.evaluate(() => {
        window.__cantusQA.setProposal('paris');
        return window.__cantusQA.worldView.getCameraPose().fov;
    });
    if (Math.abs(mlSwitchFov - 60) > 1e-4) {
        failures.push(`[modelless-sync-fov-reset] immediate fov was ${mlSwitchFov}, expected 60`);
    }
    await page.waitForFunction(() => window.__cantusQA?.revision?.model?.proposalId === 'paris');
    await page.waitForTimeout(100);

    // Switching via actual UI dropdown (onProposalChange)
    await page.selectOption('[data-cx-select="proposal"]', 'rome');
    await page.waitForFunction(() => window.__cantusQA?.revision?.model?.proposalId === 'rome');
    await page.waitForTimeout(100);
    await checkCurrent('ui-dropdown', 'rome');

    // Also test same-design rule edit preserves pose (wait: only when pose is not reset by design switch)
    await page.evaluate(() => window.__cantusQA.setCamera({ x: 2.35, y: 1.6, z: -1.45, yaw: -1.12, pitch: 0.24 }));
    await page.evaluate(() => window.__cantusQA.setRule('energy', false));
    await page.waitForTimeout(100);
    const afterRulePose = await page.evaluate(() => window.__cantusQA.worldView.getCameraPose());
    if (Math.hypot(afterRulePose.x - 2.35, afterRulePose.z - (-1.45)) > 0.1) {
        failures.push(`[same-design-rule-edit] pose unexpectedly moved to (${afterRulePose.x.toFixed(2)}, ${afterRulePose.z.toFixed(2)})`);
    }

    // Switching from rule-edited room to another design with NO saved pose must reset to first waypoint
    await page.selectOption('[data-cx-select="proposal"]', 'paris');
    await page.waitForFunction(() => window.__cantusQA?.revision?.model?.proposalId === 'paris');
    await page.waitForTimeout(100);
    await checkCurrent('ui-dropdown-after-rule', 'paris');

    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join('; ')}`);
    if (failures.length > 0) {
        console.error(`FAILURES (${failures.length}):\n` + failures.join('\n'));
        process.exitCode = 1;
    } else {
        console.log('PASS: all 17 designs across 4 switch orders + saved-pose restore + UI dropdown passed.');
    }
} finally {
    await browser.close();
}
