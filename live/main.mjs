import {
    Concert,
    readSession,
    readSpectrum,
    demos,
    clamp,
    HZ,
    MAX_TICKS,
    asOBJ,
    measured,
    controller,
} from './concert.mjs';
import { AudioEngine, roomAcoustics, demonstrationForces } from './audio.mjs';
import { Nave, MeshQueue, view } from './render.mjs';
import { graphicsContext } from './webgl.mjs';
import { meshHall } from './mesh.mjs';
import { Studio } from './atlas/studio.mjs';
import { Maker } from './maker/designer.mjs';
import { analyzeEvents, analyzeAudio } from './maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe, PROPOSAL_IDS as V2_PROPOSAL_IDS } from './maker/proposals.mjs';
import { tessellateBuildingModel } from './maker/craft.mjs';
import { createGuideTour, createReverseWalkRoute, findActiveRoom, getEntrancePose, lookAtAngles } from './maker/walker.mjs';
import { createWorldView } from './maker/world-view.mjs';
import { worldTransport } from './maker/world-transport.mjs';
import { createSpatialAudioController } from './maker/acoustics.mjs';
import { optimizeAcousticParameters } from './maker/inverse-acoustics.mjs';
import {
    buildModelExportPackage,
    buildStudyModel,
    buildCymaticPlateModel,
    computePrintPreflight,
} from './maker/exchange.mjs';
import { ExperienceShell, explainEntity } from './maker/experience.mjs';
import { isPilotMode, mountPilotHarness } from './maker/pilot.mjs';
import {
    classifyProjectInput,
    migrateProject,
    defaultRecipe,
    normalizeProposalId,
    createDesignRevision,
} from './maker/schema.mjs';
import { defaults as plateDefaults } from './maker/plate.mjs';
import { localBytes, localText } from './maker/local-file.mjs';
import {
    $,
    paint,
    time,
    number,
    pct,
    cap,
    sourceLabels,
    content,
    diagnostic,
    icon,
} from './panels.mjs';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const prefs = {
    calm: reduced,
    steady: reduced,
    volume: 0.58,
    plot: 'energy',
    height: 0.46,
    bay: 0,
    mode: 2,
};
const canvas = $('hall'),
    audio = new AudioEngine(),
    keys = new Set(),
    downloadURLs = new Set();
let sim,
    studio,
    worldCtrl,
    view3d,
    queue,
    pose = view('threshold'),
    file,
    active = '',
    saved,
    reference,
    undoStack = [];
let running = false,
    busy = false,
    live = false,
    starting = false,
    dirty = true,
    drag = null,
    muteRestore = 0.58;
let frameTime = 0,
    meshTick = 0,
    uiTime = 0,
    audioTime = 0,
    startTime = 0,
    startTick = 0;
let fpsStart = 0,
    frames = 0,
    fps = 0,
    operation = 0,
    toastTimer,
    trigger,
    archiveEnd = null;
function notify(message, ms = 4100) {
    $('notice').textContent = message;
    $('notice').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($('notice').hidden = true), ms);
}
function failure(e) {
    const msg = e?.message || String(e);
    if ($('loading').hidden) notify(msg, 8000);
    else $('loading').lastElementChild.textContent = msg;
}
const download = (blob, filename) => {
    const url = URL.createObjectURL(blob),
        a = document.createElement('a');
    downloadURLs.add(url);
    a.href = url;
    a.download = 'Cantus-' + filename;
    a.click();
    setTimeout(() => {
        URL.revokeObjectURL(url);
        downloadURLs.delete(url);
    }, 30000);
};
function roomConfig() {
    return {
        ...sim.config,
        source: sim.source,
        volume: prefs.volume,
        wet: clamp(sim.config.wet * (sim.config.autonomous ? 0.65 + 0.72 * sim.response : 1)),
    };
}
function sound() {
    audio.update(roomConfig(), sim.acousticRoom(pose), pose);
}
let midiAccess = null,
    midiQueue = {},
    midiAt = 0;
function disconnectMIDI() {
    if (midiAccess) {
        midiAccess.onstatechange = null;
        for (const port of midiAccess.inputs.values()) {
            port.onmidimessage = null;
            port.close().catch(() => {});
        }
    }
    midiAccess = null;
    prefs.midi = false;
    midiQueue = {};
}
async function midi() {
    if (midiAccess) {
        disconnectMIDI();
        if (active === 'performance') panel(active, false);
        return;
    }
    if (!navigator.requestMIDIAccess) return notify('Web MIDI is unavailable in this browser.');
    midiAccess = await navigator.requestMIDIAccess({ sysex: false });
    const wire = () => {
        for (const port of midiAccess.inputs.values())
            port.onmidimessage = (e) => {
                const patch = controller(e.data);
                if (patch && !busy) Object.assign(midiQueue, patch);
            };
    };
    wire();
    midiAccess.onstatechange = wire;
    prefs.midi = true;
    if (active === 'performance') panel(active, false);
    notify(midiAccess.inputs.size + ' MIDI inputs connected. Select Disconnect to stop listening.');
}
function buttons() {
    if (studio?.on) studio.update();
    for (const p of [$('play'), $('panelPlay')]) {
        p.setAttribute('aria-label', running || starting ? 'Pause' : 'Play');
        icon(p, running || starting ? 'pause' : 'play');
    }
    document.body.classList.toggle('playing', running);
    $('growing').hidden = !running;
    const m = $('mute');
    m.setAttribute('aria-label', prefs.volume ? 'Mute' : 'Unmute');
    icon(m, prefs.volume ? 'volume' : 'mute');
    $('volume').value = Math.round(100 * prefs.volume);
    paint($('volume'));
    $('sourceName').textContent =
        measured(sim.source) && !live ? 'Measurements' : sourceLabels[sim.source];
}
function updateTrack() {
    if (studio?.on) studio.update();
    const t = $('seek');
    const duration = measured(sim.config.source)
        ? sim.frames.length / HZ
        : Math.min(
              MAX_TICKS / HZ,
              Math.max(120, Math.ceil((sim.seconds + 1) / 60) * 60, archiveEnd / HZ || 0),
          );
    t.disabled = duration === 0 || busy;
    t.max = Math.max(duration, 1);
    if (!t.matches(':active')) {
        t.value = sim.seconds;
        paint(t);
        $('time').textContent = time(sim.seconds);
    }
    $('end').textContent = time(duration);
    if (running) {
        const bays = sim.hall.bays,
            avg = bays.reduce((s, b) => s + b.growth, 0) / 9;
        for (const b of bays) $('bars').children[b.id].style.height = 2 + 16 * b.growth + 'px';
        const change = sim.hall.events.at(-1);
        const message =
            sim.source === 'silence'
                ? 'Settling in silence'
                : sim.f.rms < 0.001
                  ? 'Waiting for sound'
                  : avg > 0.985
                    ? 'Vaults resonating'
                    : avg > 0.65
                      ? 'Joining the vaults'
                      : avg > 0.19
                        ? 'Branching supports'
                        : 'Seeding the piers';
        $('lineage').textContent =
            message + ' · ' + pct(avg) + (change ? ' · Bay ' + number(change.bay + 1) : '');
    }
    if (active === 'lab')
        diagnostic(sim, prefs, audio.stats, running ? fps : null, view3d.triangles);
    if (active === 'archive' && reference && $('difference')) {
        const now = summary();
        $('difference').textContent =
            'Pinned → current · growth ' +
            pct(reference.growth) +
            ' → ' +
            pct(now.growth) +
            ', mean energy ' +
            reference.energy.toFixed(3) +
            ' → ' +
            now.energy.toFixed(3) +
            ', decay ' +
            reference.rt.toFixed(2) +
            ' → ' +
            now.rt.toFixed(2) +
            ' s';
    }
}
function summary(c = sim) {
    return {
        growth: c.hall.bays.reduce((v, b) => v + b.growth, 0) / 9,
        energy: c.field.metrics.meanEnergy,
        rt: roomAcoustics(c.config, c.acousticRoom(pose), pose).rt60,
    };
}
function renderTitle() {
    const title = demos[sim.demo].title;
    $('title').innerHTML = title.replace(' of ', ' <em>of</em> ');
    const counter = 'Study ' + number(sim.demo + 1) + ' / 08';
    $('counter').textContent = counter;
    // Speech users name a control by its visible text, so the name starts with it.
    $('study').setAttribute('aria-label', counter + ', browse eight studies');
}
function refresh(replace = true) {
    meshTick = sim.tick;
    queue.enqueue(sim, replace);
    dirty = true;
    renderTitle();
    buttons();
    sound();
    updateTrack();
}
function stop() {
    operation++;
    running = starting = busy = false;
    audio.pause();
    if (sim) {
        buttons();
        updateTrack();
        if (queue && meshTick !== sim.tick) {
            queue.enqueue(sim);
            meshTick = sim.tick;
        }
    }
}
async function play() {
    if (busy) return;
    if (running || starting) {
        stop();
        return;
    }
    if (!sim.remaining) {
        notify('The 30-minute study is complete. Export it or reset to begin again.');
        return;
    }
    if (archiveEnd !== null && sim.tick >= archiveEnd) archiveEnd = null;
    if (measured(sim.source) && !live && sim.tick >= sim.frames.length) {
        if (!sim.frames.length) return notify('Choose a source in Performance.');
        await seek(0);
    }
    const token = ++operation;
    starting = true;
    buttons();
    const cfg = roomConfig();
    if (measured(sim.source) && !live) cfg.source = 'silence';
    sound();
    const ok = await audio.play(
        cfg,
        sim.source === 'score' ? sim.score / cfg.tempo : sim.seconds,
        file,
    );
    if (token !== operation) return;
    if (ok && studio?.on && audio.graph) {
        const t = audio.ctx.currentTime;
        audio.graph.classic.gain.cancelScheduledValues(t);
        audio.graph.classic.gain.setValueAtTime(0, t);
        studio.needsKernel = true;
        studio.audio();
    }
    starting = false;
    if (!ok) {
        buttons();
        notify(audio.error || 'Audio could not start. Try a different source.', 7000);
        return;
    }
    running = true;
    startTime = performance.now();
    startTick = sim.tick;
    fpsStart = startTime;
    frames = 0;
    buttons();
    sound();
}
function changeStudy(id, custom = {}, start = demos[id].start, external = null) {
    stop();
    const initial = {
        ...demos[id].config,
        profile: sim?.config.profile || 'interactive',
        ...custom,
    };
    sim = new Concert({ demo: id, initial, frames: external || [] }).run(start * HZ);
    live = !external && (initial.source === 'file' || initial.source === 'mic');
    if (initial.source !== 'file') file = null;
    undoStack = [];
    archiveEnd = null;
    pose = view('threshold');
    $('place').textContent = 'Threshold';
    if (queue) refresh();
}
async function seek(target, plan = sim.plan(), rebuildPanel = true) {
    stop();
    busy = true;
    const token = operation;
    const other = new Concert(plan);
    const end = clamp(Math.round(target), 0, MAX_TICKS);
    if (end > 4000) notify('Rebuilding the hall from the first tick…', 30000);
    while (other.tick < end) {
        const until = Math.min(end, other.tick + 550);
        while (other.tick < until) {
            if (!other.step()) {
                busy = false;
                return failure(Error('This timeline has missing input measurements.'));
            }
        }
        if (end > 1100) await new Promise(requestAnimationFrame);
        if (token !== operation) return;
    }
    if (end > 4000) $('notice').hidden = true;
    sim = other;
    busy = false;
    refresh();
    if (rebuildPanel && active) panel(active, false);
    return true;
}
async function fromSeed() {
    const current = { ...sim.config, quiet: false };
    const replayOnly = measured(current.source) && !live;
    const oldFrames = sim.frames;
    changeStudy(sim.demo, current, 0, replayOnly ? oldFrames : null);
    panel('');
    await play();
}
function edit(patch) {
    if (busy) return;
    undoStack.push(structuredClone(sim.changes));
    if (undoStack.length > 24) undoStack.shift();
    sim.edit(patch);
    refresh(false);
}
async function profile(name, seed = sim.initial.seed) {
    const plan = { ...sim.plan(), initial: { ...sim.initial, profile: name, seed } };
    await seek(sim.tick, plan);
}
function volume(v) {
    prefs.volume = clamp(v);
    if (v > 0) muteRestore = v;
    sound();
    buttons();
    if ($('gain')) {
        $('gain').value = Math.round(prefs.volume * 100);
        paint($('gain'));
        $('out-gain').textContent = $('gain').value;
    }
}
function move(forward, lateral) {
    if (studio?.on) return studio.move(forward, lateral);
    const x = pose.x + Math.cos(pose.yaw) * lateral - Math.sin(pose.yaw) * forward;
    const z = pose.z - Math.cos(pose.yaw) * forward - Math.sin(pose.yaw) * lateral;
    if (sim.hall.walkable(x, pose.z)) pose.x = x;
    if (sim.hall.walkable(pose.x, z)) pose.z = z;
    $('place').textContent = 'Bay ' + number(clamp(Math.floor((-pose.z / 48) * 9) + 1, 1, 9));
    dirty = true;
}
const heldSteps = new Map();
function touchAxes() {
    if (!heldSteps.size) return {};
    const steps = new Set(heldSteps.values());
    return {
        forward: Number(steps.has('forward')) - Number(steps.has('back')),
        right: Number(steps.has('right')) - Number(steps.has('left')),
    };
}
function walk(dt) {
    const axis = (p, n) => Number(keys.has(p)) - Number(keys.has(n));
    const touch = touchAxes();
    const a = touch.forward ?? axis('w', 's'),
        b = touch.right ?? axis('d', 'a'),
        l = axis('arrowleft', 'arrowright'),
        u = axis('arrowup', 'arrowdown');
    const speed =
        ((prefs.calm ? 1.8 : keys.has('shift') ? 6 : 3.25) * dt) / Math.max(1, Math.hypot(a, b));
    if (a || b) move(a * speed, b * speed);
    if (l || u) {
        if (studio?.on) return studio.turn(l * dt * 1.3, u * dt);
        pose.yaw += l * dt * 1.3;
        pose.pitch = clamp(pose.pitch + u * dt, -1.45, 1.46);
        dirty = true;
    }
}
function quietUI(value) {
    panel('');
    document.body.classList.toggle('clean', value);
    $('restore').hidden = !value;
    if (value) notify('H restores the controls.', 1500);
    else $('notice').hidden = true;
}
function panel(name, focus = true) {
    if (name === 'explore') name = '';
    if (focus && name && !active) trigger = document.activeElement;
    active = name;
    prefs.modeShapes = name === 'lab' && prefs.plot === 'structure';
    dirty = true;
    $('panel').hidden = !name;
    document.body.classList.toggle('open', !!name);
    for (const b of document.querySelectorAll('nav button'))
        b.setAttribute('aria-pressed', String(b.dataset.panel === (name || 'explore')));
    if (!name) {
        $('inside').replaceChildren();
        if (trigger?.isConnected && focus) trigger.focus({ preventScroll: true });
        trigger = null;
        return;
    }
    $('section').textContent =
        {
            walk: 'Exploration',
            studies: 'Collection',
            compose: 'Composer',
            lab: 'Laboratory',
            help: 'Guide & settings',
        }[name] || cap(name);
    $('inside').innerHTML = content(name, sim, prefs, saved, reference);
    for (const el of $('inside').querySelectorAll('input[type=range]')) paint(el);
    if ($('mic')) $('mic').disabled = true;
    if ($('load')) {
        $('load').disabled = !saved;
        $('replay').disabled = !saved && !sim.tick;
    }
    if (focus) {
        $('panel').scrollTop = 0;
        $('close').focus({ preventScroll: true });
    }
    updateTrack();
}
function navigate(value) {
    pose = view(value);
    $('place').textContent = cap(value);
    dirty = true;
    panel('');
    sound();
}
async function openArchive(data, replay = false) {
    const plan = readSession(data);
    if (!plan.ticks && replay) return notify('Let the hall grow before replaying it.');
    live = false;
    file = null;
    undoStack = [];
    archiveEnd = replay ? plan.ticks : null;
    await seek(replay ? 0 : plan.ticks, plan, false);
    panel('');
    if (replay) await play();
}
async function compare() {
    const target = sim.tick,
        plan = sim.plan();
    stop();
    busy = true;
    const token = operation;
    const other = new Concert({
        ...plan,
        initial: {
            ...plan.initial,
            boundary: sim.config.boundary === 'absorb' ? 'reflect' : 'absorb',
        },
        changes: plan.changes.map(({ at, patch }) => {
            const p = { ...patch };
            delete p.boundary;
            return { at, patch: p };
        }),
    });
    while (other.tick < target) {
        const before = other.tick;
        other.run(Math.min(600, target - other.tick));
        if (before === other.tick) {
            busy = false;
            throw Error('Missing input for comparison.');
        }
        if (token !== operation) return;
        await new Promise(requestAnimationFrame);
    }
    busy = false;
    if (!$('compareText')) return;
    const a = summary(),
        b = summary(other);
    const diff = Math.sqrt(
        sim.hall.bays.reduce((s, v, i) => s + (v.bend - other.hall.bays[i].bend) ** 2, 0) / 9,
    );
    $('compareText').textContent =
        cap(sim.config.boundary) +
        ' / ' +
        other.config.boundary +
        ' · same ' +
        target +
        ' ticks. Mean energy ' +
        a.energy.toFixed(4) +
        ' / ' +
        b.energy.toFixed(4) +
        '. Lateral bend RMS difference ' +
        diff.toFixed(5) +
        '.';
}
function snapshot() {
    const size = Math.min(
        4096 / innerWidth,
        3072 / innerHeight,
        Math.sqrt(10000000 / (innerWidth * innerHeight)),
    );
    view3d.draw(sim, pose, prefs, size);
    canvas.toBlob(
        (b) => (b ? download(b, 'hall.png') : notify('Capture failed. Choose a lower fidelity.')),
        'image/png',
    );
    dirty = true;
}
function external(type) {
    changeStudy(1, { ...sim.config, source: type, quiet: false }, 0);
    panel('');
    return play();
}
async function action(b) {
    const d = b.dataset,
        id = b.id;
    if (id === 'architecture') {
        panel('');
        studio.activate();
        return;
    }
    if (d.panel) return panel(active === d.panel ? '' : d.panel);
    if (d.demo !== undefined || id === 'next' || id === 'prev') {
        const index = d.demo !== undefined ? +d.demo : (sim.demo + (id === 'next' ? 1 : 7)) % 8;
        changeStudy(index);
        panel(index === 7 ? 'lab' : index === 6 ? 'walk' : '');
        return;
    }
    if (d.view) return navigate(d.view);
    if (d.input) {
        changeStudy(1, { ...sim.config, source: d.input, quiet: false }, 0);
        panel('');
        return play();
    }
    switch (id) {
        case 'play':
        case 'panelPlay':
            return play();
        case 'reset':
        case 'genesis':
            return fromSeed();
        case 'close':
            return panel('');
        case 'restore':
            return quietUI(false);
        case 'clean':
            return quietUI(true);
        case 'forward':
        case 'back':
            move(id === 'forward' ? 0.85 : -0.85, 0);
            return;
        case 'mute':
            return volume(prefs.volume ? 0 : muteRestore);
        case 'full':
            if (document.fullscreenElement) return document.exitFullscreen();
            return document.documentElement.requestFullscreen();
        case 'undo': {
            if (!undoStack.length) return notify('There is no earlier change to undo.');
            const changes = undoStack.at(-1);
            const end =
                measured(sim.config.source) && !changes.some((c) => c.patch.quiet)
                    ? Math.min(sim.tick, sim.frames.length)
                    : sim.tick;
            if (end < sim.tick) notify('Returning to the last recorded frame before silence.');
            if (await seek(end, { ...sim.plan(), changes })) undoStack.pop();
            return;
        }
        case 'mic':
            if ($('rights').checked) return external('mic');
            return;
        case 'midi':
            return midi();
        case 'quiet':
            stop();
            edit({ quiet: true });
            panel('');
            return play();
        case 'reseed':
            if (!$('seed').reportValidity() || !$('seed').value)
                return notify('Use a seed from 0 to 999999.');
            return profile(sim.config.profile, +$('seed').value);
        case 'compare':
            return compare();
        case 'session':
            return download(
                new Blob([JSON.stringify(sim.archive())], { type: 'application/json' }),
                'study.json',
            );
        case 'png':
            return snapshot();
        case 'obj':
            return download(
                new Blob(asOBJ(meshHall(sim.hall, sim.config)), { type: 'text/plain' }),
                'hall.obj',
            );
        case 'save':
            saved = structuredClone(sim.archive());
            panel('archive', false);
            return;
        case 'load':
            return openArchive(saved);
        case 'replay':
            return openArchive(saved || sim.archive(), true);
        case 'pin':
            reference = summary();
            panel('archive', false);
            return;
    }
}
async function input(el, event) {
    const k = el.id;
    if (el.type === 'range') {
        paint(el);
        if ($('out-' + k)) $('out-' + k).textContent = el.value;
        if (k === 'seek') {
            if (event === 'input') {
                $('time').textContent = time(+el.value);
                return;
            }
            return seek(+el.value * HZ);
        }
        if (k === 'gain' || k === 'volume') return volume(el.value / 100);
        if (k === 'height') {
            prefs.height = +el.value;
            return updateTrack();
        }
        if (event === 'input') return;
    } else if (event !== 'change') return;
    if (k === 'rights') {
        $('recording').disabled = $('mic').disabled = !el.checked;
        return;
    }
    if (k === 'import' || k === 'recording') {
        const data = el.files?.[0];
        if (!data) return;
        if (k === 'recording') {
            if (!$('rights').checked) return;
            if (data.size > 48 * 1024 ** 2) throw Error('Maximum audio size is 48 MiB.');
            file = data;
            return external('file');
        }
        if (data.size > 10 * 1024 ** 2) throw Error('Open a session smaller than 10 MiB.');
        const raw = await data.text();
        if (data.name.toLowerCase().endsWith('.csv')) {
            const frames = readSpectrum(raw);
            changeStudy(1, { source: 'spectrum' }, Math.min(35, frames.length / HZ), frames);
            panel('');
            notify('Classic spectrum loaded. Press reset for silent replay.');
            return;
        }
        const migrated = migrateProject(raw, data.name);
        if (migrated.workspace === 'studies') {
            const dataObj = readSession(migrated.session);
            saved = { ...dataObj, format: 'cantus/1' };
            return openArchive(saved);
        }
        if (migrated.workspace === 'world' && migrated.project.legacyConfig) {
            panel('');
            studio.activate();
            studio.restore({
                format: 'cantus/architecture/1',
                c: migrated.project.legacyConfig,
                pose: migrated.project.pose,
                fit: migrated.project.legacyFit ?? null,
                mode: migrated.project.pose?.lens || 'walk',
            });
            return;
        }
        if (worldCtrl) {
            panel('');
            worldCtrl.openMigrated(migrated, data.name);
            return;
        }
        const dataObj = readSession(JSON.parse(raw));
        saved = { ...dataObj, format: 'cantus/1' };
        return openArchive(saved);
    }
    if (k === 'profile') return profile(el.value);
    if (['calm', 'steady', 'plot', 'bay', 'mode'].includes(k)) {
        prefs[k] = k === 'bay' || k === 'mode' ? +el.value : k === 'plot' ? el.value : el.checked;
        prefs.modeShapes = prefs.plot === 'structure' && active === 'lab';
        if ($('shapes')) $('shapes').hidden = !prefs.modeShapes;
        dirty = true;
        return updateTrack();
    }
    if (k !== 'seed' && Object.hasOwn(sim.config, k)) {
        const v =
            typeof sim.config[k] === 'number'
                ? +el.value
                : el.type === 'checkbox'
                  ? el.checked
                  : el.value;
        edit({ [k]: v });
    }
}
// The designer owns review and validation. Canvas drops pass its validated
// source to Walk immediately. Errors leave the existing hall intact.
async function enterFiles(files) {
    const hint = $('drop-hint');
    if (!files.length || !studio || studio.maker?.busy) return;
    hint.textContent = 'Reading ' + files[0].name + ' on this device…';
    hint.hidden = false;
    worldCtrl.pause();
    try {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await studio.act('create');
        const maker = studio.maker;
        const reading = maker.loadFiles(files);
        // Warm the graphics backend while the file and scan workers are busy.
        if (!files.some(f => /\.(zip|json)$/i.test(f.name))) worldCtrl.prepare();
        if (await reading && maker.box.open && maker.ready) await maker.action('walk');
    } catch (err) {
        if (studio.maker?.box.open) studio.maker.message(err.message, true);
        else notify(err.message);
    } finally {
        hint.hidden = true;
        hint.textContent = 'Drop a score or recording to enter its hall';
    }
}
function listen() {
    const pad = $('walk-pad');
    pad.addEventListener('pointerdown', e => {
        const key = e.target.closest('[data-step]');
        if (!key) return;
        key.setPointerCapture(e.pointerId);
        heldSteps.set(e.pointerId, key.dataset.step);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
        pad.addEventListener(type, e => heldSteps.delete(e.pointerId));
    pad.addEventListener('click', e => {
        const key = e.target.dataset.step;
        if (!key || e.detail !== 0) return;
        heldSteps.set('tap', key);
        setTimeout(() => heldSteps.delete('tap'), 140);
    });
    window.addEventListener('blur', () => { heldSteps.clear(); keys.clear(); });
    const hint = $('drop-hint');
    const accepts = e => e.dataTransfer?.types.includes('Files') && !document.querySelector('dialog[open]');
    window.addEventListener('dragover', e => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        hint.hidden = false;
    });
    window.addEventListener('dragleave', e => { if (!e.relatedTarget) hint.hidden = true; });
    window.addEventListener('drop', e => {
        if (!e.dataTransfer?.files.length) return;
        e.preventDefault();
        if (!accepts(e) || e.target.closest('dialog')) return;
        enterFiles(Array.from(e.dataTransfer.files));
    });
    for (let i = 0; i < 9; i++) $('bars').append(document.createElement('i'));
    for (const el of document.querySelectorAll('[data-icon]')) icon(el, el.dataset.icon);
    document.addEventListener('click', (e) => {
        if (e.target.closest('#studio, #world-experience, #walk-pad, dialog')) return;
        const b = e.target.closest('button');
        if (b) action(b).catch(failure);
    });
    for (const name of ['input', 'change'])
        document.addEventListener(name, (e) => {
            if (!e.target.closest('#studio') && !e.target.closest('#world-experience'))
                input(e.target, name).catch(failure);
        });
    document.addEventListener('keydown', (e) => {
        if (worldCtrl?.active || e.target.closest('dialog')) return;
        const key = e.key.toLowerCase();
        if (key === 'escape') {
            if (studio?.on) return studio.setHidden(false);
            if (busy) stop();
            return quietUI(false);
        }
        if (e.ctrlKey || e.altKey || e.metaKey || e.target.closest('select,input,textarea,summary'))
            return;
        if (key === ' ' && e.target.closest('button')) return;
        if (
            [
                'w',
                's',
                'a',
                'd',
                'arrowup',
                'arrowdown',
                'arrowleft',
                'arrowright',
                'shift',
            ].includes(key)
        ) {
            keys.add(key);
            e.preventDefault();
        } else if (!e.repeat) {
            if (key === ' ') {
                e.preventDefault();
                play().catch(failure);
            }
            if (key === 'home') studio?.on ? studio.go(0) : navigate('threshold');
            if (key === 'h')
                studio?.on
                    ? studio.setHidden(!studio.hidden)
                    : quietUI(!document.body.classList.contains('clean'));
        }
    });
    document.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => {
        keys.clear();
        drag = null;
    });
    canvas.addEventListener('pointerdown', (e) => {
        canvas.setPointerCapture(e.pointerId);
        drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    });
    canvas.addEventListener('pointermove', (e) => {
        if (drag?.id !== e.pointerId) return;
        if (studio?.on) studio.turn((e.clientX - drag.x) * 0.004, (e.clientY - drag.y) * 0.004);
        else {
            pose.yaw += (e.clientX - drag.x) * 0.004;
            pose.pitch = clamp(pose.pitch + (e.clientY - drag.y) * 0.004, -1.45, 1.46);
        }
        drag.x = e.clientX;
        drag.y = e.clientY;
        dirty = true;
    });
    canvas.addEventListener('lostpointercapture', () => (drag = null));
    canvas.addEventListener(
        'wheel',
        (e) => {
            e.preventDefault();
            move(clamp(-e.deltaY * 0.008, -0.68, 0.68), 0);
        },
        { passive: false },
    );
    window.addEventListener('resize', () => {
        if (studio?.on) studio.dirty = true;
        dirty = true;
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) stop();
    });
    canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        stop();
        notify('Graphics paused. Save your session in Archive.', 12000);
    });
    canvas.addEventListener('webglcontextrestored', () => {
        if (studio?.on) studio.dirty = true;
        dirty = true;
        view3d.lastReflection = '';
        notify('Graphics restored.');
    });
    window.addEventListener('pagehide', (e) => {
        stop();
        disconnectMIDI();
        if (e.persisted) return;
        audio.dispose();
        studio?.destroy();
        worldCtrl?.destroy();
        queue.worker.terminate();
        for (const url of downloadURLs) URL.revokeObjectURL(url);
    });
}
function animate(now) {
    const dt = clamp((now - frameTime) / 1000, 0, 0.09);
    frameTime = now;
    if (worldCtrl?.active) {
        requestAnimationFrame(animate);
        return;
    }
    walk(dt);
    if (midiAccess && !busy && now - midiAt >= 125 && Object.keys(midiQueue).length) {
        const patch = midiQueue;
        midiQueue = {};
        midiAt = now;
        try {
            edit(patch);
            for (const [id, value] of Object.entries(patch))
                if ($(id)) {
                    $(id).value = value;
                    paint($(id));
                    $('out-' + id).textContent = $(id).value;
                }
        } catch (e) {
            disconnectMIDI();
            failure(e);
        }
    }
    if (running) {
        const loose = startTick + ((now - startTime) * HZ) / 1000;
        // The score advances at the audio clock, including across tempo changes.
        let limit =
            sim.source === 'score'
                ? sim.tick + ((audio.position() - sim.score) / sim.config.tempo) * HZ
                : loose;
        if (live && sim.source === 'file') limit = audio.position() * HZ;
        limit = Math.min(archiveEnd ?? MAX_TICKS, Math.floor(limit), sim.tick + 16);
        const snapshot = live && sim.source === 'mic' && sim.tick < limit ? audio.read() : null;
        while (sim.tick < limit) {
            const frame =
                live && sim.source === 'file' ? audio.readFileAt((sim.tick + 1) / HZ) : snapshot;
            if (!sim.step(frame)) {
                stop();
                break;
            }
            if (sim.source === 'silence' && audio.mode !== 'silence') {
                audio.pause();
                buttons();
            }
        }
        if (audio.error || audio.ended || sim.tick === (archiveEnd ?? MAX_TICKS)) {
            const msg = audio.error;
            stop();
            if (msg) notify(msg);
        }
        if (!studio?.on && (sim.tick - meshTick >= 4 || !running)) {
            queue.enqueue(sim);
            meshTick = sim.tick;
        }
        dirty = true;
    }
    if (now - audioTime >= 90) {
        sound();
        audioTime = now;
    }
    if (studio?.on) {
        studio.frame(now, { running, tick: sim.tick }, sim.f);
        dirty = false;
    } else if (dirty) {
        view3d.draw(sim, pose, prefs);
        dirty = false;
        frames++;
    }
    if (now - fpsStart > 1000) {
        fps = Math.round((frames * 1000) / (now - fpsStart));
        fpsStart = now;
        frames = 0;
        if (
            running &&
            sim.config.profile === 'interactive' &&
            fps > 0 &&
            fps < 40 &&
            view3d.scale > 0.72
        )
            view3d.scale -= 0.08;
        else if (fps > 56 && view3d.scale < 1) view3d.scale = Math.min(1, view3d.scale + 0.025);
        if (sim.config.profile !== 'interactive') view3d.scale = 1;
    }
    if (now - uiTime > 170) {
        uiTime = now;
        updateTrack();
    }
    requestAnimationFrame(animate);
}
function createWorldController() {
    const root = $('world-experience');
    const worldCanvas = $('world-canvas');
    const shellHost = $('world-shell');
    let worldLoading = null;
    let worldView = null;
    let shell = null;
    let acoustics = createSpatialAudioController();
    let revision = null;
    let tess = null;
    let analysis = null;
    let recipe = null;
    let plate = { ...plateDefaults };
    let sourceTitle = 'Example · BWV 846';
    let guideTour = null;
    let reverseRoute = null;
    let transport = null;
    let recording = null;
    let currentDrive = null;
    const revisionHistory = [];
    let activeGhostModel = null;

    function stripModelBuffers(m) {
        if (!m || typeof m !== 'object') return m;
        const copy = { ...m };
        delete copy.buffers;
        delete copy.normals;
        delete copy.uvs;
        return copy;
    }
    let syncTimer = null;

    // Self-contained manual Cymatic Pure-Tone Audition synthesizer (strictly user-initiated; never auto-starts)
    const toneSynth = (() => {
        let ctx = null;
        let masterGain = null;
        let fundOsc = null;
        let harmOsc = null;
        let harmGain = null;
        let active = false;
        let currentHz = 147;
        let stopTimer = null;

        function cleanupOscs() {
            if (stopTimer) {
                clearTimeout(stopTimer);
                stopTimer = null;
            }
            try { fundOsc?.stop(); } catch {}
            try { harmOsc?.stop(); } catch {}
            try { fundOsc?.disconnect(); } catch {}
            try { harmOsc?.disconnect(); } catch {}
            try { harmGain?.disconnect(); } catch {}
            try { masterGain?.disconnect(); } catch {}
            fundOsc = null;
            harmOsc = null;
            harmGain = null;
            masterGain = null;
        }

        function start(hz = currentHz) {
            const freq = clamp(Number.isFinite(Number(hz)) ? Number(hz) : currentHz, 40, 2000);
            currentHz = freq;
            if (active && fundOsc && harmOsc && ctx) {
                setFrequency(freq);
                return true;
            }
            const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
            if (!AudioCtx) return false;
            try {
                if (!ctx) ctx = new AudioCtx();
                if (ctx.state === 'suspended') ctx.resume?.().catch(() => {});
                cleanupOscs();
                const now = ctx.currentTime;
                masterGain = ctx.createGain();
                masterGain.gain.setValueAtTime(0.0001, now);
                masterGain.gain.linearRampToValueAtTime(0.12, now + 0.06);
                masterGain.connect(ctx.destination);

                fundOsc = ctx.createOscillator();
                fundOsc.type = 'sine';
                fundOsc.frequency.setValueAtTime(freq, now);
                fundOsc.connect(masterGain);

                harmGain = ctx.createGain();
                harmGain.gain.setValueAtTime(0.2, now); // -14 dB harmonic relative to fundamental
                harmGain.connect(masterGain);

                harmOsc = ctx.createOscillator();
                harmOsc.type = 'triangle';
                harmOsc.frequency.setValueAtTime(freq * 2, now);
                harmOsc.connect(harmGain);

                fundOsc.start(now);
                harmOsc.start(now);
                active = true;
                return true;
            } catch {
                active = false;
                return false;
            }
        }

        function setFrequency(hz) {
            const freq = clamp(Number.isFinite(Number(hz)) ? Number(hz) : currentHz, 40, 2000);
            currentHz = freq;
            if (!active || !ctx || !fundOsc || !harmOsc) return;
            const now = ctx.currentTime;
            fundOsc.frequency.setTargetAtTime(freq, now, 0.025);
            harmOsc.frequency.setTargetAtTime(freq * 2, now, 0.025);
        }

        function stop() {
            if (!active) return;
            active = false;
            if (ctx && masterGain) {
                const now = ctx.currentTime;
                try {
                    masterGain.gain.cancelScheduledValues(now);
                    masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
                    masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.06);
                } catch {}
                const oldFund = fundOsc;
                const oldHarm = harmOsc;
                const oldHarmGain = harmGain;
                const oldMaster = masterGain;
                fundOsc = harmOsc = harmGain = masterGain = null;
                stopTimer = setTimeout(() => {
                    stopTimer = null;
                    try { oldFund?.stop(); } catch {}
                    try { oldHarm?.stop(); } catch {}
                    try { oldFund?.disconnect(); } catch {}
                    try { oldHarm?.disconnect(); } catch {}
                    try { oldHarmGain?.disconnect(); } catch {}
                    try { oldMaster?.disconnect(); } catch {}
                }, 75);
            } else {
                cleanupOscs();
            }
        }

        function dispose() {
            active = false;
            cleanupOscs();
            if (ctx) {
                try { ctx.close?.(); } catch {}
                ctx = null;
            }
        }

        return {
            get active() { return active; },
            start,
            setFrequency,
            stop,
            dispose,
        };
    })();

    function syncCymaticsToView(cymState) {
        const res = worldView?.setCymaticState?.(cymState);
        if (toneSynth.active && Number.isFinite(cymState?.hz)) {
            toneSynth.setFrequency(cymState.hz);
        }
        if (res?.alignment && shell?.state?.cymatics) {
            const prev = shell.state.cymatics.alignment;
            const next = res.alignment;
            const changed =
                !prev ||
                prev.alignmentPct !== next.alignmentPct ||
                prev.alignedCount !== next.alignedCount ||
                prev.totalEvaluated !== next.totalEvaluated;
            shell.state.cymatics.alignment = next;
            if (changed) {
                const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
                const draggingSlider =
                    activeEl &&
                    activeEl.tagName === 'INPUT' &&
                    activeEl.type === 'range' &&
                    shellHost?.contains?.(activeEl);
                const alignEl = shellHost?.querySelector?.('[data-cx-cymatic-alignment]');
                if (draggingSlider) {
                    if (alignEl) {
                        alignEl.textContent = `${next.alignmentPct.toFixed(1)}% (${next.alignedCount}/${next.totalEvaluated} supports on nodal lines)`;
                    }
                } else {
                    shell.dispatch({ type: 'SET_CYMATICS', patch: { alignment: next } });
                }
            }
        }
        worldView?.renderFrame?.();
        return res;
    }

    function refreshPrintPreflight(printOpts = shell?.state?.print3d) {
        if (!revision?.model) return null;
        try {
            const preflight = computePrintPreflight(revision.model, tess, {
                ...(printOpts || {}),
                cymaticState: shell?.state?.cymatics,
            });
            shell?.dispatch({ type: 'SET_PRINT3D', patch: { preflight } });
            return preflight;
        } catch (error) {
            shell?.dispatch({ type: 'REPORT_SAFE_ERROR', error });
            return null;
        }
    }

    function export3dPrintFile(format, printOpts = shell?.state?.print3d, cymState = shell?.state?.cymatics) {
        if (!revision?.model) throw Error('No walkable building is loaded.');
        const slug = String(revision.recipe?.proposalId || revision.model?.proposalId || 'cantus');
        if (format === 'plaque-stl' || format === 'plaque-3mf') {
            const plaque = buildCymaticPlateModel(cymState || {}, {
                title: revision.model.title || slug,
            });
            const is3mf = format === 'plaque-3mf';
            const filename = is3mf ? `${plaque.filenameBase}.3mf` : `${plaque.filenameBase}.stl`;
            download(
                new Blob([is3mf ? plaque.threeMfBytes : plaque.stl], {
                    type: is3mf ? 'model/3mf' : 'model/stl',
                }),
                filename,
            );
            shell?.dispatch({
                type: 'SET_PRINT3D',
                patch: {
                    lastExportNote: `Exported ${filename} (${plaque.widthMm}×${plaque.depthMm}×${plaque.heightMm} mm)`,
                },
            });
            return plaque;
        }
        const study = buildStudyModel(revision.model, tess, {
            ...(printOpts || {}),
            cymaticState: cymState,
        });
        let filename = '';
        if (format === '3mf') {
            filename = `${slug}-1to${study.scale}.3mf`;
            download(new Blob([study.threeMfBytes], { type: 'model/3mf' }), filename);
        } else if (format === 'stl-body') {
            filename = `${slug}-1to${study.scale}-body.stl`;
            download(new Blob([study.bodyStl], { type: 'model/stl' }), filename);
        } else if (format === 'stl-roof') {
            filename = `${slug}-1to${study.scale}-roof.stl`;
            download(new Blob([study.roofLidStl], { type: 'model/stl' }), filename);
        } else if (format === 'stl-single') {
            filename = `${slug}-1to${study.scale}-single.stl`;
            download(new Blob([study.singlePieceStl], { type: 'model/stl' }), filename);
        } else if (format === 'obj') {
            filename = `${slug}-1to${study.scale}.obj`;
            download(new Blob([study.objText], { type: 'text/plain;charset=utf-8' }), filename);
        } else if (format === 'svg') {
            filename = `${slug}-1to${study.scale}-lasercut.svg`;
            download(new Blob([study.laserSvg], { type: 'image/svg+xml;charset=utf-8' }), filename);
        } else {
            throw Error(`Unsupported 3D print export format: ${format}`);
        }
        shell?.dispatch({
            type: 'SET_PRINT3D',
            patch: {
                preflight: study.preflight,
                lastExportNote: `Exported ${filename} (1:${study.scale}, ${study.preflight.widthMm}×${study.preflight.depthMm}×${study.preflight.heightMm} mm)`,
            },
        });
        return study;
    }

    function bwvAnalysis() {
        const events = demonstrationForces();
        const duration = Math.max(...events.map((e) => e.end));
        return analyzeEvents(events, duration, {
            kind: 'BWV 846',
            info: 'Bach · Prelude in C major (1866 Bach-Gesellschaft)',
        });
    }

    function ensureMounted() {
        if (!worldLoading && root && typeof document !== 'undefined') {
            worldLoading = document.createElement('div');
            worldLoading.className = 'cx-world-loading';
            worldLoading.setAttribute('data-cx-world-loading', 'true');
            worldLoading.setAttribute('role', 'status');
            worldLoading.setAttribute('aria-live', 'polite');
            worldLoading.hidden = true;
            worldLoading.innerHTML = '<span>Preparing 3D hall…</span>';
            root.insertBefore(worldLoading, shellHost);
        }
        if (!worldView) {
            worldView = createWorldView(worldCanvas, {
                quality: 'default',
                lightingMode: 'morning',
                preserveDrawingBuffer: QA_BUILD,
                reducedMotion: reduced,
            });
            worldCanvas.addEventListener('click', (e) => {
                if (!shell || shell.state.visitMode !== 'inspect' || !revision?.model) return;
                const rect = worldCanvas.getBoundingClientRect();
                if (!(rect.width > 0 && rect.height > 0)) return;
                const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
                const ndcY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
                const hit = worldView.raycastScreen(ndcX, ndcY);
                if (hit?.elementId) {
                    shell.dispatch({ type: 'SELECT_ENTITY', entityId: hit.elementId });
                    worldView.setHighlightElement(hit.elementId);
                }
            });
        }
        if (!shell) {
            shell = new ExperienceShell(shellHost, {
                onTryExample: () => openExample('returning-court'),
                onExploreLibrary: () => {
                    close();
                    studio?.activate();
                },
                onProposalChange: (proposalId) => {
                    const pid = normalizeProposalId(proposalId);
                    if (V2_PROPOSAL_IDS.includes(pid)) {
                        const nextRecipe = defaultRecipe(pid, {
                            ...(recipe?.generatorVersion !== undefined
                                ? { generatorVersion: recipe.generatorVersion }
                                : {}),
                            rules: recipe?.rules,
                            parameters: {
                                ...(recipe?.parameters || {}),
                                span: pid === 'returning-court' ? 36 : 24,
                            },
                        });
                        rebuild(nextRecipe, analysis || bwvAnalysis(), plate);
                    }
                },
                onRecipeChange: (nextRecipe) => rebuild(nextRecipe, analysis, plate, { preservePoseOnSameProposal: true }),
                onVisitModeChange: mode => transport.selectMode(mode),
                onSeek: fraction => transport.seek(fraction),
                onPreview: fraction => transport.preview(fraction),
                onOpenMaker: () => {
                    pause();
                    studio?.act('create').catch(err => shell.dispatch({type:'REPORT_SAFE_ERROR', error:err}));
                },
                onSaveProject: (exportOpts) => exportCurrentZip(true, exportOpts),
                onRendererInfo: () => {
                    const info = worldView.getMetrics();
                    if (info.renderer === 'headless') return 'Preparing the graphics device…';
                    return (info.renderer === 'webgpu' ? 'WebGPU' : 'WebGL 2') +
                        (info.gtao ? ' · Ambient occlusion' : '') +
                        ' · ' + info.drawCalls + ' draw calls · ' + info.triangles.toLocaleString() + ' triangles';
                },
                onAudioInfo: () => {
                    const s = transport.stats();
                    const modeLabel = s.spatialMode === 'binaural' ? 'Binaural FOA' : 'Stereo';
                    return s.playing ? s.backend + ' · ' + modeLabel + ' · ' + s.groups + ' acoustic groups · ' + s.portals + ' portals' : '';
                },
                onStill: async (opts = {}) => {
                    const blob = await worldView.studioStill({
                        onProgress: (p) => opts.onProgress?.({ ...p, active: true, canSaveNow: p.mode === 'path-tracer' }),
                    });
                    if (blob) download(blob, 'Cantus Studio Still.png');
                },
                onStillSaveNow: () => worldView?.saveNowStudioStill(),
                onStillCancel: () => worldView?.cancelStudioStill(),
                onDaylightAudit: () => worldView?.computeDaylightAudit() ?? null,
                onSectionChange: (nextRecipe, edited) => rebuild(nextRecipe, edited, plate, { preservePoseOnSameProposal: true }),
                onViewChange: (viewState) => {
                    if (!worldView) return;
                    const lightingMap = {
                        'morning-sun': 'morning',
                        'overcast-sky': 'overcast',
                        golden: 'golden',
                        chiaroscuro: 'chiaroscuro',
                        twilight: 'twilight',
                        nocturne: 'nocturne',
                        morning: 'morning',
                        overcast: 'overcast',
                    };
                    worldView.setLightingMode(lightingMap[viewState.lighting] || 'morning');
                    if (viewState.solarClock) {
                        worldView.setSolarClock(viewState.solarClock);
                    }
                    if (viewState.representation) {
                        worldView.setRepresentation?.(viewState.representation);
                    } else {
                        worldView.setClayMode(viewState.diagnostic === 'plain-plaster');
                    }
                    if (viewState.environment) {
                        worldView.setEnvironment?.(viewState.environment);
                    }
                    worldView.setOverlay(viewState.overlay || 'none');
                    worldView.setQuality(viewState.quality || 'default');
                    worldView.setArchitecturalStillMode(Boolean(viewState.levelVerticals));
                    worldView.setReducedMotion(Boolean(viewState.reducedMotion));
                    worldView.setRefineOnIdle?.(Boolean(viewState.refineOnIdle));
                    const walker = worldView.getWalker();
                    if (walker && Number.isFinite(viewState.eyeHeight)) {
                        walker.setAccessibleEyeHeight(viewState.eyeHeight < 1.4);
                    }
                    worldView.renderFrame();
                },
                onCameraAction: (kind, poseObj) => {
                    if (!worldView || !poseObj) return;
                    if (kind === 'pin-camera') return;
                    worldView.getWalker()?.jumpToCamera(poseObj);
                    worldView.setCameraPose(poseObj);
                    updateAcousticsAtPose(worldView.getCameraPose());
                    worldView.renderFrame();
                },
                onWalkTo: (hit) => {
                    const walker = worldView?.getWalker();
                    if (walker && hit) {
                        walker.setWalkTarget(hit.x, hit.z);
                    }
                },
                onShowEarlier: (family) => {
                    if (worldView && family?.familyIds?.length) {
                        worldView.setHighlightElement(family.familyIds[0], family.familyIds.slice(1));
                        worldView.renderFrame();
                    }
                },
                onJumpBeat: (beatIndex) => {
                    const cams = revision?.model?.cameras || [];
                    const cam = cams[Math.min(beatIndex, Math.max(0, cams.length - 1))];
                    if (cam && worldView) {
                        worldView.goToCamera(cam.id);
                        updateAcousticsAtPose(worldView.getCameraPose());
                        worldView.renderFrame();
                    }
                },
                onAcousticsChange: ({ acoustics: acState, cmd }) => {
                    acoustics.setSealedOpenings(acState.returnCutSealed ? ['op-return-cut'] : []);
                    acoustics.setSpatialMode(acState.spatialMode || 'stereo');
                    if (cmd === 'toggle-return-cut' || cmd.startsWith('spatial-mode:')) {
                        updateAcousticsAtPose(worldView.getCameraPose());
                    }
                    transport.change(cmd);
                },
                onClapHere: () => transport?.clapHere?.(),
                onAuditionBay: (roomId) => transport?.auditionBay?.(roomId),
                onGhostCompare: (mode) => applyGhostCompareMode(mode),
                onAcousticTarget: (targetSpec) => {
                    if (!recipe || !revision?.model) return;
                    try {
                        const baseRecipe = structuredClone(recipe);
                        if (baseRecipe.parameters?.acousticTuning) delete baseRecipe.parameters.acousticTuning;
                        if (targetSpec?.reset) {
                            rebuild(baseRecipe, analysis, plate, { preservePoseOnSameProposal: true });
                            shell.dispatch({ type: 'SET_ACOUSTICS', patch: { targetPreset: null, tuningResult: null } });
                            return;
                        }
                        const a = analysis || bwvAnalysis();
                        const p = plate || { ...plateDefaults };
                        const baseModel = generateBuildingModel(a, baseRecipe, p);
                        const res = optimizeAcousticParameters(baseModel, targetSpec.presetId === 'custom' ? { targetT30Sec: targetSpec.targetT30Sec } : targetSpec.presetId, {
                            pose: worldView?.getCameraPose?.(),
                        });
                        if (!res.ok) throw Error('Acoustic target optimization failed building certification.');
                        const tunedRecipe = structuredClone(baseRecipe);
                        tunedRecipe.parameters.acousticTuning = {
                            ...res.parameters,
                            target: res.target,
                            before: res.before,
                            after: res.after,
                            baselineParams: res.baselineParameters,
                        };
                        const t = tessellateBuildingModel(res.model);
                        const rev = createDesignRevision({
                            analysis: a,
                            recipe: tunedRecipe,
                            plate: p,
                            model: stripModelBuffers(res.model),
                            parentRevisionId: revision?.revisionId ?? null,
                        });
                        openRevision(rev, t, sourceTitle, recording, null, { preservePoseOnSameProposal: true });
                        shell.dispatch({
                            type: 'SET_ACOUSTICS',
                            patch: {
                                targetPreset: res.target.presetId,
                                customT30Sec: res.target.targetT30Sec,
                                tuningResult: {
                                    label: res.target.label,
                                    before: res.before,
                                    after: res.after,
                                    parameters: res.parameters,
                                    parameterDeltas: res.parameterDeltas,
                                    elapsedMs: res.elapsedMs,
                                    converged: res.converged,
                                },
                            },
                        });
                    } catch (error) {
                        shell.dispatch({ type: 'REPORT_SAFE_ERROR', error });
                    }
                },
                onFileLoad: files => enterFiles(files),
                onCymaticsChange: (cymState) => syncCymaticsToView(cymState),
                onCymaticsPreset: (preset, cymState) => {
                    const targetPid = preset?.proposalId ? normalizeProposalId(preset.proposalId) : null;
                    if (
                        cymState?.jumpToSite &&
                        targetPid &&
                        targetPid !== revision?.recipe?.proposalId &&
                        V2_PROPOSAL_IDS.includes(targetPid)
                    ) {
                        rebuild(
                            defaultRecipe(targetPid, {
                                ...(recipe?.generatorVersion !== undefined
                                    ? { generatorVersion: recipe.generatorVersion }
                                    : {}),
                                rules: recipe?.rules,
                                parameters: {
                                    ...(recipe?.parameters || {}),
                                    span: targetPid === 'returning-court' ? 36 : 24,
                                },
                            }),
                            analysis || bwvAnalysis(),
                            plate,
                        );
                    }
                    syncCymaticsToView(cymState);
                },
                onCymaticsToneToggle: (cymState) => {
                    if (cymState?.toneAudition) toneSynth.start(cymState.hz);
                    else toneSynth.stop();
                },
                onPrint3dChange: (printOpts) => refreshPrintPreflight(printOpts),
                onPrint3dPreflight: (printOpts) => refreshPrintPreflight(printOpts),
                onPrint3dExport: (format, printOpts, cymState) => {
                    try {
                        return export3dPrintFile(format, printOpts, cymState);
                    } catch (error) {
                        shell?.dispatch({ type: 'REPORT_SAFE_ERROR', error });
                        return null;
                    }
                },
            });
            transport = worldTransport(worldView, shell, acoustics);
            worldView.readInput = () => ({ ...touchAxes(), musicTimeSec: transport.frame() });
        }
    }

    function pause() {
        transport?.halt();
        if (shell?.state.playback.playing) shell.dispatch({ type: 'SET_PLAYBACK', patch: { playing: false } });
    }

    function updateAcousticsAtPose(poseObj) {
        if (!revision?.model?.acoustics || !poseObj) return null;
        try {
            const res = acoustics.updatePose(poseObj);
            transport?.setPose(poseObj);
            if (res?.accepted && res.response?.metrics && shell) {
                shell.dispatch({
                    type: 'SET_ACOUSTICS',
                    patch: { metrics: res.response.metrics },
                });
            }
            return res;
        } catch {
            return null;
        }
    }

    function syncTick() {
        if (root.hidden || !worldView || !revision?.model) return;
        const curPose = worldView.getCameraPose();
        if (curPose) syncPoseToShell(curPose);
    }

    function syncPoseToShell(poseObj) {
        if (!poseObj || !revision?.model) return poseObj;
        const room = findActiveRoom(revision.model, poseObj.x, poseObj.y ?? 1.6, poseObj.z);
        const enriched = {
            ...poseObj,
            roomId: room?.id ?? null,
            roomName: room?.name ?? null,
        };
        if (shell) shell.dispatch({ type: 'SET_POSE', pose: enriched });
        const roomEl = shellHost?.querySelector?.('[data-cx-field="room-name"]');
        if (roomEl) {
            const label = room?.name ?? 'Exterior';
            if (roomEl.textContent !== label) roomEl.title = roomEl.textContent = label;
        }
        updateAcousticsAtPose(enriched);
        return enriched;
    }

    function pushRevisionHistory(rev) {
        if (!rev?.revisionId || !rev?.model) return;
        const last = revisionHistory[revisionHistory.length - 1];
        if (last && last.revisionId === rev.revisionId) return;
        revisionHistory.push({
            revisionId: rev.revisionId,
            proposalId: rev.recipe?.proposalId || rev.model.proposalId,
            model: stripModelBuffers(rev.model),
        });
        if (revisionHistory.length > 24) revisionHistory.shift();
    }

    function applyGhostCompareMode(mode = shell?.state?.ghostCompare?.mode || 'none') {
        if (!worldView || !revision?.model) return null;
        if (mode === 'neutral') {
            const neutralRecipe = defaultRecipe(recipe?.proposalId || revision.model.proposalId, {
                ...(recipe?.generatorVersion !== undefined
                    ? { generatorVersion: recipe.generatorVersion }
                    : {}),
                parameters: { ...(recipe?.parameters || {}) },
                rules: {
                    motifs: false,
                    register: false,
                    rhythm: false,
                    tonal: false,
                    energy: false,
                    timbre: false,
                    plateInfluence: 0,
                    sourceInfluence: 0,
                },
            });
            activeGhostModel = stripModelBuffers(generateBuildingModel(analysis || bwvAnalysis(), neutralRecipe, plate));
            const st = worldView.setGhostModel(activeGhostModel, { mode: 'neutral' });
            shell?.setGhostModel(activeGhostModel);
            worldView.renderFrame();
            return st;
        }
        if (mode === 'previous') {
            const prevEntry = revisionHistory.length >= 2 ? revisionHistory[revisionHistory.length - 2] : null;
            if (!prevEntry?.model) {
                activeGhostModel = null;
                const st = worldView.clearGhostTrace();
                shell?.setGhostModel(null);
                worldView.renderFrame();
                return st;
            }
            activeGhostModel = prevEntry.model;
            const st = worldView.setGhostModel(activeGhostModel, { mode: 'previous' });
            shell?.setGhostModel(activeGhostModel);
            worldView.renderFrame();
            return st;
        }
        activeGhostModel = null;
        const st = worldView.clearGhostTrace();
        shell?.setGhostModel(null);
        worldView.renderFrame();
        return st;
    }

    function openRevision(rev, preTess = null, title = null, rawAudio = null, drive = null, opts = {}) {
        stop();
        ensureMounted();
        guideTour = null;
        reverseRoute = null;
        const prevProposalId = revision?.model?.proposalId ?? revision?.recipe?.proposalId ?? null;
        revision = rev;
        analysis = rev.analysis || analysis || bwvAnalysis();
        recipe = rev.recipe;
        plate = rev.plate || plate;
        if (drive || rev.sourceDrive || rev.legacyDrive) currentDrive = drive || rev.sourceDrive || rev.legacyDrive;
        else if (analysis?.source?.kind === 'BWV 846') currentDrive = null;
        sourceTitle = title || analysis?.source?.info || rev.model?.title || recipe.proposalId;
        const model = rev.model || generateBuildingModel(analysis, recipe, plate);
        tess = preTess || tessellateBuildingModel(model);
        if (!rev.model) {
            revision = createDesignRevision({
                analysis,
                recipe,
                plate,
                model,
                pose: rev.pose ?? null,
                parentRevisionId: rev.revisionId,
                provenance: rev.provenance,
            });
        }
        const wasHidden = root.hidden;
        pushRevisionHistory(revision);
        const prevEntry = revisionHistory.length >= 2 ? revisionHistory[revisionHistory.length - 2] : null;
        root.hidden = false;
        if (worldLoading) worldLoading.hidden = false;
        keys.clear();
        document.querySelector('main').inert = true;
        recording = rawAudio;
        worldView.setModel(revision.model, { tess });
        if (shell?.state?.view?.representation) {
            worldView.setRepresentation?.(shell.state.view.representation);
        }
        if (shell?.state?.view?.environment) {
            worldView.setEnvironment?.(shell.state.view.environment);
        }
        const nextProposalId = revision.model?.proposalId ?? revision.recipe?.proposalId ?? null;
        const keepSameDesignPose =
            Boolean(opts.preservePoseOnSameProposal) &&
            prevProposalId !== null &&
            prevProposalId === nextProposalId;
        if (revision.pose) {
            const savedPose = {
                x: Array.isArray(revision.pose.position) ? revision.pose.position[0] : revision.pose.x,
                y: Array.isArray(revision.pose.position) ? revision.pose.position[1] : revision.pose.y,
                z: Array.isArray(revision.pose.position) ? revision.pose.position[2] : revision.pose.z,
                yaw: revision.pose.yaw,
                pitch: revision.pose.pitch,
                fov: revision.pose.fov,
            };
            const jumped = worldView.getWalker().jumpToCamera(savedPose);
            worldView.setCameraPose({
                ...savedPose,
                fov: Number.isFinite(savedPose.fov) ? savedPose.fov : jumped.pose.fov,
            });
        } else if (!keepSameDesignPose) {
            const entry = getEntrancePose(revision.model);
            const jumped = worldView.getWalker().jumpToCamera(entry);
            worldView.setCameraPose({ ...entry, fov: jumped.pose.fov });
        }
        const appliedPose = worldView.getCameraPose();
        acoustics.setDesignRevision(revision.revisionId, revision.model);
        shell.sync({
            model: revision.model,
            pose: appliedPose,
            ghostModel: activeGhostModel,
            analysis,
            recipe,
            plate,
            sourceTitle,
            revisionId: revision.revisionId,
            provenance: revision.provenance,
            project: revision,
            hasPreviousRevision: Boolean(prevEntry),
            previousRevisionId: prevEntry?.revisionId ?? null,
        });
        transport.load(revision.model, analysis, rawAudio, currentDrive);
        if (wasHidden) shell.dispatch({ type: 'CLOSE_DRAWER' });
        shell.dispatch({ type: 'ENTER_EXPERIENCE', workspace: 'explore' });
        applyGhostCompareMode(shell.state.ghostCompare?.mode || 'none');
        if (shell.state.cymatics) {
            syncCymaticsToView(shell.state.cymatics);
        }
        if (shell.state.activeDrawer === 'print3d') {
            refreshPrintPreflight(shell.state.print3d);
        }
        worldCanvas.focus({ preventScroll: true });
        worldView.resize();
        syncPoseToShell(appliedPose);
        worldView.start();
        worldView.renderFrame();
        if (worldLoading) {
            const hideLoading = () => {
                if (worldLoading) worldLoading.hidden = true;
            };
            if (worldView.ready && typeof worldView.ready.then === 'function') {
                worldView.ready.then(hideLoading, hideLoading);
            } else {
                hideLoading();
            }
        }
        clearInterval(syncTimer);
        syncTimer = setInterval(syncTick, 250);
        return revision;
    }

    function openExample(proposalId = 'returning-court') {
        const a = bwvAnalysis();
        const r =
            proposalId === 'returning-court'
                ? returningCourtExampleRecipe()
                : defaultRecipe(proposalId);
        const m = generateBuildingModel(a, r, plateDefaults);
        const t = tessellateBuildingModel(m);
        const rev = createDesignRevision({
            analysis: a,
            recipe: r,
            plate: { ...plateDefaults },
            model: stripModelBuffers(m),
        });
        return openRevision(rev, t, 'Example · BWV 846');
    }

    function rebuild(nextRecipe, nextAnalysis = analysis, nextPlate = plate, opts = {}) {
        const a = nextAnalysis || bwvAnalysis();
        const r = nextRecipe || recipe || returningCourtExampleRecipe();
        const p = nextPlate || plate || { ...plateDefaults };
        const m = generateBuildingModel(a, r, p);
        const t = tessellateBuildingModel(m);
        const rev = createDesignRevision({
            analysis: a,
            recipe: r,
            plate: p,
            model: stripModelBuffers(m),
            parentRevisionId: revision?.revisionId ?? null,
        });
        return openRevision(rev, t, sourceTitle, recording, currentDrive, opts);
    }

    function openMigrated(migrated, filename = '') {
        if (migrated.workspace === 'studies' && migrated.session) {
            close();
            studio?.deactivate();
            return openArchive(migrated.session);
        }
        if (migrated.workspace === 'world' && migrated.project?.legacyConfig && studio) {
            close();
            studio.activate();
            studio.restore({
                format: 'cantus/architecture/1',
                c: migrated.project.legacyConfig,
                pose: migrated.project.pose,
                fit: migrated.project.legacyFit ?? null,
                mode: migrated.project.pose?.lens || 'walk',
            });
            return;
        }
        if (migrated.project) {
            const p = migrated.project;
            const normPid = normalizeProposalId(p.recipe.proposalId);
            const pid = V2_PROPOSAL_IDS.includes(normPid) ? normPid : 'returning-court';
            const nextRecipe =
                normPid === pid
                    ? p.recipe
                    : defaultRecipe(pid, {
                          ...(p.recipe.generatorVersion !== undefined
                              ? { generatorVersion: p.recipe.generatorVersion }
                              : {}),
                          rules: p.recipe.rules,
                      });
            const nextAnalysis = p.analysis || bwvAnalysis();
            const nextModel = p.model || generateBuildingModel(nextAnalysis, nextRecipe, p.plate || plateDefaults);
            const nextRev = p.model
                ? p
                : createDesignRevision({
                      analysis: nextAnalysis,
                      recipe: nextRecipe,
                      plate: p.plate || { ...plateDefaults },
                      model: nextModel,
                      pose: p.pose ?? null,
                      provenance: p.provenance,
                  });
            return openRevision(nextRev, null, filename || nextModel.title);
        }
    }

    function exportCurrentZip(triggerDownload = true, exportOpts = null) {
        if (!revision?.model) throw Error('No walkable building is loaded.');
        const pkg = buildModelExportPackage(revision, tess, {
            ...(exportOpts || {}),
            daylightAudit: worldView?.getDaylightAudit() || undefined,
        });
        if (triggerDownload) {
            download(
                new Blob([pkg.zipBytes], { type: 'application/zip' }),
                `${revision.recipe.proposalId}-Project.zip`,
            );
        }
        return pkg;
    }

    function close() {
        clearInterval(syncTimer);
        syncTimer = null;
        pause();
        toneSynth.stop();
        document.querySelector('main').inert = false;
        worldView?.stop();
        root.hidden = true;
    }

    function destroy() {
        close();
        toneSynth.dispose();
        worldView?.dispose();
        worldView = null;
        shell?.destroy();
        shell = null;
        transport?.dispose();
        transport = recording = null;
    }

    return {
        get active() {
            return !root.hidden;
        },
        get worldView() {
            return worldView;
        },
        get revision() {
            return revision;
        },
        get tess() {
            return tess;
        },
        get shell() {
            return shell;
        },
        get acoustics() {
            return acoustics;
        },
        prepare: ensureMounted,
        openRevision,
        openExample,
        pause,
        get listenerStats() { return transport?.stats() ?? null; },
        openMigrated,
        rebuild,
        exportCurrentZip,
        updateAcousticsAtPose,
        clapHere: () => transport?.clapHere?.(),
        auditionBay: (roomId = null) => transport?.auditionBay?.(roomId),
        setGhostCompare: (mode) => {
            if (shell) shell.dispatch({ type: 'SET_GHOST_COMPARE', mode });
            return applyGhostCompareMode(mode);
        },
        setCymaticState: (patch) => {
            if (shell) shell.dispatch({ type: 'SET_CYMATICS', patch });
            return syncCymaticsToView(shell?.state?.cymatics || patch);
        },
        setRepresentation: (paletteId) => {
            if (shell) shell.dispatch({ type: 'SET_VIEW', patch: { representation: paletteId } });
            const res = worldView?.setRepresentation?.(paletteId);
            worldView?.renderFrame?.();
            return res;
        },
        setEnvironment: (envId) => {
            if (shell) shell.dispatch({ type: 'SET_VIEW', patch: { environment: envId } });
            const res = worldView?.setEnvironment?.(envId);
            worldView?.renderFrame?.();
            return res;
        },
        getPrintPreflight: (printOpts) => refreshPrintPreflight(printOpts),
        export3dPrint: export3dPrintFile,
        close,
        destroy,
        setRule(ruleKey, value) {
            const next = structuredClone(recipe || returningCourtExampleRecipe());
            next.rules[ruleKey] = value;
            return rebuild(next, analysis, plate, { preservePoseOnSameProposal: true });
        },
        loadAudioSamples(samples, rate, label = 'Recording') {
            recording = { samples, rate };
            const a = analyzeAudio(samples, rate, { info: label });
            sourceTitle = label;
            return rebuild(recipe || returningCourtExampleRecipe(), a, plate, { preservePoseOnSameProposal: true });
        },
        loadDesignJson(jsonOrObj, filename = 'Design.json') {
            const migrated = migrateProject(jsonOrObj, filename);
            return openMigrated(migrated, filename);
        },
        stepFollowProgress(u) {
            if (!revision?.model || !worldView) return null;
            const walker = worldView.getWalker?.();
            let p = null;
            if (walker?.stepFollowWalk) {
                p = walker.stepFollowWalk(u, { normalized: true });
            } else {
                guideTour ??= createGuideTour(revision.model, {
                    durationSec: analysis?.source?.duration || 115.8,
                });
                p = guideTour.sampleAtProgress
                    ? guideTour.sampleAtProgress(u)
                    : guideTour.sampleAtTime(u * (analysis?.source?.duration || 115.8));
            }
            if (p) {
                worldView.setCameraPose(p);
                worldView.renderFrame();
                return syncPoseToShell(worldView.getCameraPose());
            }
            return p;
        },
        stepFollowWalk(t, opts = {}) {
            if (!revision?.model || !worldView) return null;
            const asProgress =
                opts?.normalized === true || (opts?.normalized === undefined && t >= 0 && t <= 1);
            if (asProgress) return this.stepFollowProgress(t);
            const walker = worldView.getWalker?.();
            let p = null;
            if (walker?.stepFollowWalk) {
                p = walker.stepFollowWalk(t, { normalized: false });
            } else {
                guideTour ??= createGuideTour(revision.model, {
                    durationSec: analysis?.source?.duration || 115.8,
                });
                p = guideTour.sampleAtTime(t);
            }
            if (p) {
                worldView.setCameraPose(p);
                worldView.renderFrame();
                return syncPoseToShell(worldView.getCameraPose());
            }
            return p;
        },
        stepReverseProgress(u) {
            if (!revision?.model || !worldView) return null;
            reverseRoute ??= createReverseWalkRoute(revision.model);
            const wps = reverseRoute?.waypoints || [];
            if (wps.length === 0) return null;
            const tNorm = Math.max(0, Math.min(1, Number(u) || 0));
            const totalS = wps.at(-1).sMetres || 1;
            const targetS = tNorm * totalS;
            let idx = 0;
            while (idx < wps.length - 2 && (wps[idx + 1].sMetres ?? 0) < targetS) idx++;
            const a = wps[idx];
            const b = wps[Math.min(idx + 1, wps.length - 1)];
            const segLen = Math.max(1e-6, (b.sMetres ?? 0) - (a.sMetres ?? 0));
            const f = Math.max(0, Math.min(1, (targetS - (a.sMetres ?? 0)) / segLen));
            const x = a.x + (b.x - a.x) * f;
            const y = (a.y ?? 1.6) + ((b.y ?? 1.6) - (a.y ?? 1.6)) * f;
            const z = a.z + (b.z - a.z) * f;
            const nextWp = wps[Math.min(idx + 1, wps.length - 1)];
            const distToNext = Math.hypot(nextWp.x - x, nextWp.z - z);
            const angles =
                distToNext > 0.15
                    ? lookAtAngles([x, y, z], [nextWp.x, y, nextWp.z])
                    : { yaw: b.yaw ?? a.yaw ?? 0, pitch: b.pitch ?? a.pitch ?? 0 };
            const p = { x, y, z, yaw: angles.yaw, pitch: angles.pitch };
            worldView.getWalker?.()?.jumpToCamera({
                position: [x, y, z],
                yaw: p.yaw,
                pitch: p.pitch,
            });
            worldView.setCameraPose(p);
            worldView.renderFrame();
            return syncPoseToShell(worldView.getCameraPose());
        },
        setCamera(camOrId) {
            if (!worldView) return null;
            if (typeof camOrId === 'string') {
                worldView.goToCamera(camOrId);
            } else if (camOrId && typeof camOrId === 'object') {
                const pos = camOrId.position;
                const x = Array.isArray(pos) ? pos[0] : camOrId.x;
                const y = Array.isArray(pos) ? pos[1] : camOrId.y;
                const z = Array.isArray(pos) ? pos[2] : camOrId.z;
                const yaw = camOrId.yaw;
                const pitch = camOrId.pitch;
                const fov = camOrId.fov;
                worldView.getWalker?.()?.jumpToCamera({
                    position: [x, y, z],
                    yaw,
                    pitch,
                    fov,
                });
                worldView.setCameraPose({ x, y, z, yaw, pitch, fov });
            }
            worldView.renderFrame();
            return syncPoseToShell(worldView.getCameraPose());
        },
        selectEntity(entityId) {
            if (!shell || !revision?.model) return null;
            shell.dispatch({ type: 'SELECT_ENTITY', entityId });
            shell.dispatch({ type: 'SET_DRAWER', drawer: 'inspect' });
            worldView?.setHighlightElement(entityId);
            worldView?.renderFrame();
            return explainEntity(revision.model, analysis, recipe, entityId);
        },
        openDrawer(name) {
            if (!shell) return null;
            const mapped = name === 'lighting' ? 'view' : name;
            shell.dispatch({ type: 'SET_DRAWER', drawer: mapped || null });
            return shell.state.activeDrawer;
        },
        setCustomAnalysis(customAnalysis, title = 'Custom Source') {
            sourceTitle = title;
            return rebuild(recipe || returningCourtExampleRecipe(), customAnalysis, plate, { preservePoseOnSameProposal: true });
        },
        syncPoseToShell,
    };
}

async function init() {
    worldCtrl = createWorldController();
    Maker.hooks = {
        onEnterWorld: (rev, preTess, label, rawAudio, drive) => worldCtrl.openRevision(rev, preTess, label, rawAudio, drive),
        onExternalProject: (migrated) => worldCtrl.openMigrated(migrated),
    };
    if (
        !graphicsContext(canvas, {
            alpha: false,
            antialias: false,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: true,
        })
    ) {
        const home = $('loading');
        for (const child of home.parentElement.children) child.hidden = child !== home;
        home.setAttribute('role', 'region');
        home.setAttribute('aria-label', 'Create a building');
        home.querySelector('small').textContent =
            'WebGL 2 is unavailable. You can still open a score or recording, explore a 3D model and download the drawings. Enable graphics acceleration for walk-throughs.';
        const create = document.createElement('button');
        create.className = 'pill';
        create.dataset.do = 'create';
        create.textContent = 'Create a building';
        let maker;
        create.onclick = () => {
            maker ??= new Maker(download);
            maker.show();
        };
        home.append(create);
        return;
    }
    view3d = new Nave(canvas);
    studio = new Studio(view3d.renderer, {
        audio,
        download,
        play,
        stop,
        edit,
        restart: fromSeed,
        level: volume,
        info: () => ({
            running: running || starting,
            tick: sim.tick,
            source: sim.source,
            level: prefs.volume,
            hz: sim.config.hz,
            wet: sim.config.wet,
        }),
        source(type, data) {
            if (data) file = data;
            changeStudy(1, { ...sim.config, source: type, quiet: false }, 0);
            return play();
        },
        close() {
            view3d.profile = null;
            view3d.lastReflection = '';
            refresh();
        },
        openWorld() {
            studio?.deactivate();
            if (worldCtrl.revision) {
                return worldCtrl.openRevision(
                    worldCtrl.revision,
                    worldCtrl.tess,
                    undefined,
                    undefined,
                    undefined,
                    { preservePoseOnSameProposal: true },
                );
            }
            return worldCtrl.openExample('returning-court');
        },
    });
    listen();
    changeStudy(1);
    queue = new MeshQueue((data) => {
        view3d.setGeometry(data);
        dirty = true;
        if (!$('loading').hidden) {
            if (!studio?.on) view3d.draw(sim, pose, prefs);
            $('loading').hidden = true;
        }
    }, failure);
    refresh();
    if (!new URLSearchParams(location.search).has('studies')) {
        studio.activate();
        studio.frame(performance.now(), { running: false, tick: sim.tick }, sim.f);
        $('loading').hidden = true;
    }
    if (isPilotMode()) {
        mountPilotHarness(document.body);
    }
    if (QA_BUILD) {
        window.cantus = {
            studio,
            get sim() {
                return sim;
            },
            get pose() {
                return pose;
            },
            get running() {
                return running;
            },
            get busy() {
                return busy;
            },
            prefs,
            audio,
            queue,
            view3d,
            changeStudy,
            seek,
            stop,
            play,
            panel,
            navigate,
            summary,
            meshHall,
            edit,
            move,
            quietUI,
        };
        window.__cantusQA = {
            openWorld: (proposalId = 'returning-court') => worldCtrl.openExample(proposalId),
            closeWorld: () => worldCtrl.close(),
            get worldView() {
                return worldCtrl.worldView;
            },
            get revision() {
                return worldCtrl.revision;
            },
            get shell() {
                return worldCtrl.shell;
            },
            get acoustics() {
                return worldCtrl.acoustics;
            },
            setProposal: (id) => {
                if (!worldCtrl.active) return worldCtrl.openExample(id);
                const nextRecipe =
                    id === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(id);
                return worldCtrl.rebuild(nextRecipe);
            },
            setLighting: (mode) => {
                worldCtrl.worldView?.setLightingMode(mode);
                worldCtrl.worldView?.renderFrame();
            },
            setClay: (on) => {
                worldCtrl.worldView?.setClayMode(Boolean(on));
                worldCtrl.worldView?.renderFrame();
            },
            setRepresentation: (paletteId) => worldCtrl.setRepresentation(paletteId),
            setEnvironment: (envId) => worldCtrl.setEnvironment(envId),
            setQuality: (q) => {
                worldCtrl.worldView?.setQuality(q);
                worldCtrl.worldView?.renderFrame();
            },
            setRule: (key, val) => worldCtrl.setRule(key, val),
            setCamera: (camOrId) => worldCtrl.setCamera(camOrId),
            goToCamera: (camId) => worldCtrl.setCamera(camId),
            setCameraPose: (p) => worldCtrl.setCamera(p),
            setEyeHeight: (h) => {
                worldCtrl.worldView?.getWalker()?.setAccessibleEyeHeight(h < 1.4);
                worldCtrl.worldView?.renderFrame();
            },
            setLevelVerticals: (on) => {
                worldCtrl.worldView?.setArchitecturalStillMode(Boolean(on));
                worldCtrl.worldView?.renderFrame();
            },
            stepFollowWalk: (t, opts) => worldCtrl.stepFollowWalk(t, opts),
            stepFollowProgress: (u) => worldCtrl.stepFollowProgress(u),
            stepReverseProgress: (u) => worldCtrl.stepReverseProgress(u),
            selectEntity: (entityId) => worldCtrl.selectEntity(entityId),
            openDrawer: (name) => worldCtrl.openDrawer(name),
            setCustomAnalysis: (customAnalysis, title) =>
                worldCtrl.setCustomAnalysis(customAnalysis, title),
            analyzeEvents: (events, duration, opts) => analyzeEvents(events, duration, opts),
            demonstrationForces: () => demonstrationForces(),
            setQuietView: (on) => {
                worldCtrl.shell?.dispatch({ type: 'TOGGLE_QUIET_VIEW', value: Boolean(on) });
            },
            setAudioSealedOpening: (ids) => {
                worldCtrl.acoustics.setSealedOpenings(ids);
                return worldCtrl.updateAcousticsAtPose(worldCtrl.worldView?.getCameraPose());
            },
            getListenerStats: () => worldCtrl.listenerStats,
            getAudioMetrics: () => worldCtrl.acoustics.activeResponse?.metrics || null,
            clapHere: () => worldCtrl.clapHere(),
            auditionBay: (roomId = null) => worldCtrl.auditionBay(roomId),
            setGhostCompare: (mode) => worldCtrl.setGhostCompare(mode),
            getGhostState: () => worldCtrl.worldView?.getGhostState() || null,
            setCymaticState: (patch) => worldCtrl.setCymaticState(patch),
            getPrintPreflight: (printOpts) => worldCtrl.getPrintPreflight(printOpts),
            export3dPrint: (format, printOpts, cymState) =>
                worldCtrl.export3dPrint(format, printOpts, cymState),
            exportCurrentZip: () => worldCtrl.exportCurrentZip(false),
            loadDesignJson: (data, name) => worldCtrl.loadDesignJson(data, name),
            loadAudioSamples: (samples, rate, label) =>
                worldCtrl.loadAudioSamples(samples, rate, label),
            getMetrics: () => worldCtrl.worldView?.getMetrics() || null,
            raycastAndExplain: (ndcX, ndcY) => {
                const hit = worldCtrl.worldView?.raycastScreen(ndcX, ndcY);
                if (!hit?.elementId) return null;
                return {
                    hit,
                    explanation: explainEntity(
                        worldCtrl.revision.model,
                        worldCtrl.revision.analysis,
                        worldCtrl.revision.recipe,
                        hit.elementId,
                    ),
                };
            },
        };
    }
    requestAnimationFrame(animate);
}

function bindFragmentLinks() {
    // History can dismiss only what a link opened. Leave manual edits, reviews
    // and pending imports alone, even when Back returns to an example URL.
    let example = null;
    async function follow(hash) {
        const box = $('cm');
        if (hash && hash !== '#create' && hash !== '#example') return;
        if (document.querySelector('dialog[open]:not(#cm)') || $('cm-file')?.disabled) return;
        if (box?.open) {
            if (!box.hasAttribute('data-opened-by-link') || hash === '#create') return;
            box.close();
        }
        if (hash === '#create') {
            if (worldCtrl.active) worldCtrl.pause();
            if (studio) await studio.act('create');
            else $('loading')?.querySelector('[data-do="create"]')?.click();
            const creator = $('cm');
            if (creator?.open) creator.setAttribute('data-opened-by-link', '');
        } else if (hash === '#example' && studio && !worldCtrl.active) {
            example = worldCtrl.openExample('returning-court');
        } else if (!hash && example && worldCtrl.active && worldCtrl.revision === example) {
            worldCtrl.close();
            example = null;
        }
    }
    const navigate = () => follow(location.hash.toLowerCase()).catch(failure);
    window.addEventListener('hashchange', navigate);
    // The Finder launcher supplies a single local selection on first load.
    return $('cantus-input') ? follow('#create') : navigate();
}

init().then(bindFragmentLinks).catch(failure);
