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
import { AudioEngine, roomAcoustics } from './audio.mjs';
import { Nave, MeshQueue, view } from './render.mjs';
import { graphicsContext } from './webgl.mjs';
import { meshHall } from './mesh.mjs';
import { Studio } from './atlas/studio.mjs';
import { Maker } from './maker/designer.mjs';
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
function walk(dt) {
    const axis = (p, n) => Number(keys.has(p)) - Number(keys.has(n));
    const a = axis('w', 's'),
        b = axis('d', 'a'),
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
function listen() {
    for (let i = 0; i < 9; i++) $('bars').append(document.createElement('i'));
    for (const el of document.querySelectorAll('[data-icon]')) icon(el, el.dataset.icon);
    document.addEventListener('click', (e) => {
        if (e.target.closest('#studio')) return;
        const b = e.target.closest('button');
        if (b) action(b).catch(failure);
    });
    for (const name of ['input', 'change'])
        document.addEventListener(name, (e) => {
            if (!e.target.closest('#studio')) input(e.target, name).catch(failure);
        });
    document.addEventListener('keydown', (e) => {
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
        queue.worker.terminate();
        for (const url of downloadURLs) URL.revokeObjectURL(url);
    });
}
function animate(now) {
    const dt = clamp((now - frameTime) / 1000, 0, 0.09);
    frameTime = now;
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
async function init() {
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
    if (QA_BUILD)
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
    requestAnimationFrame(animate);
}
init()
    .then(() => {
        if (!document.getElementById('cantus-input')) return;
        if (studio) return studio.act('create');
        $('loading').querySelector('[data-do="create"]').click();
    })
    .catch(failure);
