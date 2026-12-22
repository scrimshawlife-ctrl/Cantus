import { Maker } from '../maker/designer.mjs';
import { settings, clamp, places, bands, typeName } from './catalog.mjs';
import { build } from './buildings.mjs';
import { evaluate } from './decay.mjs';
import { mechanics, evolve, initialMemory, responseAt } from './design.mjs';
import { Gallery, plan } from './view.mjs';
import { microphones } from './york.mjs';
import decay from '../../docs/validation/decay.json' with { type: 'json' };
import records from '../../docs/validation/surveys.json' with { type: 'json' };
import fieldStudy from '../../docs/validation/york.json' with { type: 'json' };
import { studyRoom, studySeat, surveyEvidence } from './study-actions.mjs';
import { install } from './kernel.mjs';
import { shell, details, title, metrics, fmt } from './interface.mjs';
const $ = (id) => document.getElementById(id);
const modeNames = {
    reference: 'Reference model',
    survey: 'Survey interior',
    hypothesis: 'Hypothesis',
    custom: 'Custom model',
    living: 'Living architecture',
};
function roomHeader(bytes) {
    const h = new DataView(bytes);
    if (bytes.byteLength < 44 || h.getUint32(0) !== 0x52494646 || h.getUint32(8) !== 0x57415645)
        throw Error('Expected a mono WAV impulse response.');
    let fmt = false,
        payload = 0;
    for (let pos = 12; pos + 8 <= bytes.byteLength; ) {
        const len = h.getUint32(pos + 4, true),
            key = h.getUint32(pos);
        if (len > bytes.byteLength - pos - 8) throw Error('Truncated WAV chunk.');
        if (key === 0x666d7420) {
            if (len < 16 || fmt) throw Error('Invalid WAV header.');
            const encoding = h.getUint16(pos + 8, true),
                channels = h.getUint16(pos + 10, true),
                rate = h.getUint32(pos + 12, true),
                align = h.getUint16(pos + 20, true),
                bits = h.getUint16(pos + 22, true);
            if (
                ![1, 3].includes(encoding) ||
                channels !== 1 ||
                rate < 16000 ||
                rate > 192000 ||
                align * 8 !== bits ||
                ![16, 24, 32].includes(bits)
            )
                throw Error('Use a 16–192 kHz mono PCM or float WAV impulse.');
            fmt = { rate, align };
        }
        if (key === 0x64617461) payload += len;
        pos += 8 + len + (len & 1);
    }
    if (!fmt || payload / (fmt.align * fmt.rate) > 20 || payload / (fmt.align * fmt.rate) < 0.22)
        throw Error('Choose a response from 0.22 to 20 seconds.');
}
const safePose = (g, p) => {
    if (g.probe) {
        const { S, L } = g.probe;
        if (!p)
            return {
                x: L[0],
                y: L[1],
                z: L[2],
                yaw: Math.atan2(L[0] - S[0], L[2] - S[2]),
                pitch: 0.07,
            };
        if (
            p.x === L[0] &&
            p.y === L[1] &&
            p.z === L[2] &&
            Number.isFinite(p.yaw) &&
            Number.isFinite(p.pitch)
        )
            return {
                x: p.x,
                y: p.y,
                z: p.z,
                yaw: p.yaw % (2 * Math.PI),
                pitch: clamp(p.pitch, -1.46, 1.46),
            };
    }
    if (!p || ![p.x, p.z, p.yaw, p.pitch].every(Number.isFinite) || !g.walkable(p.x, p.z))
        return g.pose(g.c.station);
    return {
        x: p.x,
        z: p.z,
        y: g.ground(p.x, p.z) + (g.c.id === 'york' && p.y === 1.2 ? 1.2 : 1.6),
        yaw: p.yaw % (Math.PI * 2),
        pitch: clamp(p.pitch, -1.46, 1.46),
    };
};
const key = (p) => [p.x, p.y, p.z].join('/');
const ctrl = (root, what) => root.querySelectorAll(what);
function validateFit(f, id, mode) {
    if (f?.kind === 'spectrum')
        return mode === 'reference' && f.id === id ? (decay[id]?.fit ?? null) : null;
    if (f?.kind === 'curve')
        return id === 'rome' && mode === 'reference' ? records.rome.romeStudy.fit : null;
    if (f?.kind === 'survey') return records[id]?.mode === mode ? records[id].fit : null;
    if (!f || f.id !== id) return null;
    if (
        ![f.scales, f.before, f.after, f.target].every(
            (a) =>
                Array.isArray(a) && a.length === 6 && a.every((v) => v == null || Number.isFinite(v)),
        ) ||
        !f.scales.every((v) => v >= 0.15 && v <= 6)
    )
        throw Error('Invalid loss coefficients.');
    const diffuse =
        Array.isArray(f.diffuse) &&
        f.diffuse.length === 6 &&
        f.diffuse.every((x) => Number.isFinite(x) && x >= 0.18 && x <= 5)
            ? f.diffuse
            : bands.map(() => 1);
    return {
        id,
        scales: f.scales,
        diffuse,
        before: f.before,
        after: f.after,
        target: f.target,
        source: 'Imported fit',
        kind: f.kind === 'york-training' ? 'york-training' : 'in-sample',
    };
}
export class Studio {
    constructor(renderer, host) {
        this.host = host;
        this.art = new Gallery(renderer);
        this.root = $('studio');
        this.root.innerHTML = shell;
        this.drawer = this.root.querySelector('aside');
        this.on = false;
        this.hidden = false;
        this.c = settings({ id: 'cordoba' });
        this.pane = '';
        this.paths = false;
        this.lens = 'walk';
        this.feedback = 'live';
        this.aim = { t30: 2.4, c80: 0 };
        this.dirty = true;
        this.version = 0;
        this.lastSolve = 0;
        this.serial = 0;
        this.jobs = {};
        this.permission = false;
        this.previewCache = new Map();
        this.worker = this.makeWorker();
        this.soundWorker = this.makeWorker();
        this.root.addEventListener('click', (e) => {
            const b = e.target.closest('[data-do]');
            if (b) this.act(b.dataset.do).catch((e) => this.message(e.message));
        });
        this.root.addEventListener('input', (e) => {
            const a = e.target;
            if (a.type === 'range') {
                if (a.parentElement.querySelector('output'))
                    a.parentElement.querySelector('output').textContent =
                        a.value + (a.dataset.unit || '');
                if (a.dataset.key === 'level') this.host.level(+a.value);
            }
        });
        this.root.addEventListener('change', (e) =>
            this.input(e.target).catch((e) => this.message(e.message)),
        );
        this.root.addEventListener('keydown', (e) => {
            if (e.key === 'Tab' && this.pane) {
                const items = Array.from(ctrl(this.drawer, 'button,select,input,a')).filter(
                    (x) => !x.disabled,
                );
                if (e.shiftKey && document.activeElement === items[0]) {
                    e.preventDefault();
                    items.at(-1).focus();
                } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
                    e.preventDefault();
                    items[0].focus();
                }
            }
        });
    }
    makeWorker() {
        const url = URL.createObjectURL(new Blob([ATLAS_WORKER], { type: 'text/javascript' })),
            w = new Worker(url);
        URL.revokeObjectURL(url);
        w.onmessage = ({ data }) => {
            const job = this.jobs[data.id];
            if (!job) return;
            delete this.jobs[data.id];
            if (data.error) job.reject(Error(data.error));
            else job.resolve(data.result);
        };
        w.onerror = () => {
            for (const job of Object.values(this.jobs))
                job.reject(Error('Calculation failed. Reopen Cantus.'));
            this.jobs = {};
        };
        return w;
    }
    ask(type, extra = {}) {
        const id = ++this.serial;
        return new Promise((resolve, reject) => {
            this.jobs[id] = { resolve, reject };
            (type === 'impulse' ? this.soundWorker : this.worker).postMessage({
                type,
                id,
                c: this.c,
                pose: this.pose,
                fit: this.fit,
                ...extra,
            });
        });
    }
    message(text) {
        clearTimeout(this.timer);
        $('aStatus').textContent = text;
        $('aStatus').hidden = false;
        this.timer = setTimeout(() => ($('aStatus').hidden = true), 4600);
    }
    activate() {
        this.on = true;
        document.body.classList.add('atlas-on');
        this.root.hidden = false;
        if (!this.g) this.load(this.c);
        else {
            this.dirty = true;
            this.acousticChange = true;
        }
        this.update();
    }
    deactivate() {
        this.on = false;
        this.version++;
        this.setHidden(false);
        this.panel('');
        this.art.reset();
        document.body.classList.remove('atlas-on');
        this.root.hidden = true;
        install(this.host.audio, null);
        this.host.close();
    }
    load(user, pose = null, fit = null, continuing = false) {
        const c = settings(user),
            g = build(c);
        this.c = g.c;
        if (!continuing) $('aStatus').hidden = true;
        this.g = g;
        this.pose = safePose(g, pose);
        this.fit = fit;
        this.orbit = this.orbit && continuing ? this.orbit : { pitch: 0.62, yaw: 0.56, zoom: 1.32 };
        this.p = places.find((x) => x.id === c.id);
        this.art.set(g);
        this.structure = mechanics(g);
        this.deflection = responseAt(this.structure.member, 125) * 1e9;
        this.deflection = this.deflection.toPrecision(3);
        if (!continuing) {
            this.state = initialMemory(c);
            this.search = null;
            this.lastGrowth = this.host.info().tick;
        }
        this.raw = null;
        this.rawMode = false;
        this.measured = null;
        this.triggerChange();
        this.solve();
        this.update();
        if (this.pane && !continuing) this.panel(this.pane, true);
    }
    triggerChange() {
        this.version++;
        this.reference = null;
        this.wave = null;
        this.hybrid = false;
        this.acousticChange = true;
        this.dirty = true;
        if (this.rawMode && this.rawKey !== key(this.pose)) this.rawMode = false;
        if (this.measured && this.rawKey !== key(this.pose)) {
            this.measured = null;
            this.raw = null;
        }
    }
    solve() {
        this.solution = evaluate(this.g, this.pose, this.fit, false);
        this.art.lines(this.solution, this.paths);
        this.lastSolve = performance.now();
        this.acousticChange = false;
        this.needsKernel = true;
        this.map();
        this.stats();
    }
    map() {
        plan($('aPlan'), this.g, this.pose, this.solution, this.paths);
        const canvas = $('aLargePlan');
        if (canvas) this.toWorld = plan(canvas, this.g, this.pose, this.solution, this.paths);
        const room = this.g.cells[this.g.zone(this.pose.x, this.pose.z, this.pose.y)].name;
        $('aRoom').textContent = room + '  ↗';
        // Speech users name a control by its visible text, so the name starts with it.
        $('aMapButton').setAttribute('aria-label', room + ', explore listening positions');
    }
    stats() {
        if ($('aStats')) $('aStats').innerHTML = metrics(this);
        if ($('aLive'))
            $('aLive').textContent =
                'Growth ' +
                fmt(this.state.value * 100, 1) +
                '% · return ' +
                fmt(this.state.returnEnergy * 100, 1) +
                '% · ' +
                this.state.steps +
                ' updates. ' +
                (this.g.assembly
                    ? this.g.assembly.complete +
                      ' of ' +
                      this.g.assembly.total +
                      ' ' +
                      this.g.assembly.kind +
                      ' segments complete. '
                    : '') +
                'Start playback to advance.';
    }
    update() {
        if (!this.g) return;
        const { running, source, level, tick } = this.host.info(),
            t = Math.floor(tick / 30),
            i = places.indexOf(this.p);
        $('aName').textContent = this.p.title;
        $('aType').textContent =
            String(i + 1).padStart(2, '0') + ' / 12   ·   ' + typeName(this.p, this.c.surveyBase);
        $('aPlace').textContent = this.p.site;
        $('aMode').textContent =
            modeNames[this.c.mode] +
            (this.c.mode === 'living' ? ' · ' + Math.round(this.state.value * 100) + '%' : '');
        $('aSource').textContent =
            {
                score: 'Bach · BWV 846',
                file: 'Local recording',
                mic: 'Microphone',
                tone: 'Test tone',
                spectrum: 'Spectrum',
                silence: 'Silence',
            }[source] + '  ↗';
        $('aTime').textContent = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
        const button = $('aPlay');
        button.textContent = running ? 'Ⅱ' : '▶';
        button.setAttribute('aria-label', running ? 'Pause' : 'Play');
        const volume = this.root.querySelector('[data-key=level]');
        if (!volume.matches(':active')) volume.value = level;
        for (const b of ctrl(this.root, '.aLens button'))
            b.setAttribute('aria-pressed', String(b.dataset.do === 'view-' + this.lens));
    }
    panel(name, retain = false) {
        if (name && !this.pane) this.opener = document.activeElement;
        const scroll = retain ? this.drawer.scrollTop : 0;
        this.pane = name;
        this.drawer.hidden = !name;
        this.drawer.classList.toggle('library', name === 'collection');
        for (const el of ctrl(this.root, '.aTop,.aTitle,.aLens,.aMap')) el.inert = !!name;
        if (!name) {
            $('aContent').replaceChildren();
            this.opener?.focus?.({ preventScroll: true });
            this.opener = null;
            return;
        }
        $('aPanelTitle').textContent = title[name];
        $('aContent').innerHTML = details(this);
        if (!retain) this.drawer.querySelector('button').focus({ preventScroll: true });
        if (name === 'collection')
            for (const canvas of ctrl(this.drawer, 'canvas[data-plan]')) {
                const id = canvas.dataset.plan;
                if (!this.previewCache.has(id)) {
                    const g = build({ id }, false);
                    plan(canvas, g, null);
                    this.previewCache.set(id, canvas.toDataURL());
                } else {
                    const im = new Image();
                    im.onload = () => canvas.getContext('2d').drawImage(im, 0, 0);
                    im.src = this.previewCache.get(id);
                }
            }
        const big = $('aLargePlan');
        if (big) {
            this.map();
            big.onclick = (e) => {
                const box = big.getBoundingClientRect(),
                    [x, z] = this.toWorld(
                        ((e.clientX - box.left) * big.width) / box.width,
                        ((e.clientY - box.top) * big.height) / box.height,
                    );
                if (!this.g.walkable(x, z))
                    return this.message('Select a clear position within the plan.');
                this.pose = safePose(this.g, { ...this.pose, x, z });
                this.lens = 'walk';
                this.triggerChange();
                this.solve();
                this.update();
            };
        }
        this.stats();
        this.drawer.scrollTop = scroll;
    }
    setHidden(hidden) {
        this.panel('');
        this.hidden = hidden;
        this.root.dataset.hide = String(hidden);
        $('aRestore').hidden = !hidden;
        for (const el of ctrl(this.root, '.aTop,.aTitle,.aLens,.aMap')) el.inert = hidden;
    }
    turn(dx, dy) {
        if (this.lens === 'walk') {
            this.pose.yaw += dx;
            this.pose.pitch = clamp(this.pose.pitch + dy, -1.48, 1.48);
            this.needsKernel = true;
            this.map();
        } else {
            this.orbit.yaw -= dx;
            this.orbit.pitch = clamp(this.orbit.pitch + dy, 0.05, 1.535);
        }
        this.dirty = true;
    }
    move(fwd, side) {
        if (this.lens !== 'walk') {
            this.orbit.zoom = clamp(this.orbit.zoom - fwd * 0.09, 0.38, 2.3);
            this.orbit.yaw += side * 0.06;
            this.dirty = true;
            return;
        }
        const p = this.pose,
            y = p.yaw,
            prev = key(p);
        this.g.move(p, Math.cos(y) * side - Math.sin(y) * fwd, -Math.cos(y) * fwd - Math.sin(y) * side);
        if (key(p) !== prev) this.triggerChange();
    }
    go(index) {
        if (this.g.probe) return this.load({ ...this.c, probe: -1, station: index }, null, this.fit);
        this.c.station = index;
        this.pose = this.g.pose(index);
        this.lens = 'walk';
        this.search = null;
        this.triggerChange();
        this.solve();
        this.panel(this.pane, true);
        this.update();
    }
    choose(id) {
        this.panel('');
        this.lens = 'walk';
        this.load({
            id,
            mode: this.c.mode,
            temp: this.c.temp,
            rh: this.c.rh,
            pattern: this.c.pattern,
            orientation: this.c.orientation,
            returnGain: this.c.returnGain,
        });
    }
    frame(now, info, f) {
        if (!this.on) return;
        const growing = info.running && this.c.mode === 'living';
        if (growing && info.tick - this.lastGrowth >= 15) {
            this.lastGrowth = info.tick;
            const value = evolve(
                this.c,
                this.state,
                f,
                this.solution,
                this.structure,
                0.5,
                this.feedback,
            );
            if (Math.abs(value - this.c.growth) > 0.002) {
                this.load({ ...this.c, growth: value }, this.pose, null, true);
            } else this.stats();
        } else if (info.tick < this.lastGrowth) this.lastGrowth = info.tick;
        if (this.acousticChange && now - this.lastSolve > 86) this.solve();
        if (info.running && this.needsKernel && now - (this.kernelAt || 0) > 240 && !this.pending)
            this.audio();
        // If a growth redraw stalled the next animation frame, give input a
        // frame before painting the latest geometry. Never drop solver steps.
        const lastDraw = this.lastGrowthDraw;
        this.lastGrowthDraw = null;
        if (growing && this.dirty && lastDraw != null && now - lastDraw > 250) {
            this.reducedPreview = true;
            return;
        }
        if (!growing && this.reducedPreview) {
            this.reducedPreview = false;
            this.dirty = true;
        }
        if (this.dirty) {
            this.art.draw(this.pose, this.lens, this.orbit, this.reducedPreview ? 0.5 : 1);
            if (growing) this.lastGrowthDraw = now;
            this.dirty = false;
        }
    }
    async audio() {
        const audio = this.host.audio;
        if (!audio.ctx || !audio.graph || !this.on || this.pending) return;
        this.needsKernel = false;
        this.kernelAt = performance.now();
        this.pending = true;
        const previous = this.c,
            rawMode = this.rawMode;
        try {
            if (rawMode && this.raw) {
                const ratio = this.rawRate / audio.ctx.sampleRate;
                const v =
                    ratio === 1
                        ? this.raw
                        : Float32Array.from({ length: Math.floor(this.raw.length / ratio) }, (_, i) => {
                              const x = i * ratio,
                                  k = Math.floor(x);
                              return this.raw[k] * (k + 1 - x) + (this.raw[k + 1] || 0) * (x - k);
                          });
                install(audio, { channels: [v], rate: audio.ctx.sampleRate });
                return;
            }
            const k = await this.ask('impulse', {
                rate: audio.ctx.sampleRate,
                wave: this.hybrid ? this.wave : null,
                wet: this.host.info().wet,
            });
            if (this.on && previous === this.c && !this.rawMode && k.usedWave === this.hybrid) {
                install(audio, k);
                this.usedWave = k.usedWave;
            } else this.needsKernel = true;
        } catch (e) {
            this.message(e.message);
        } finally {
            this.pending = false;
        }
    }
    async run(type, extra = {}) {
        if (this.task) return this.message('Wait for the current calculation.');
        if (this.c.mode === 'living' && this.host.info().running) this.host.stop();
        const version = this.version;
        this.task = type;
        this.panel(this.pane, true);
        try {
            const result = await this.ask(type, extra);
            if (version !== this.version || !this.on) {
                if (this.on) this.message('The room changed. Run the calculation again.');
                return;
            }
            if (type === 'wave') {
                this.wave = result.blend;
                delete result.blend;
                this.hybrid = false;
                this.needsKernel = true;
                this.reference = result;
                this.message('Pressure calculation complete.');
            }
            if (type === 'search') {
                this.search = result;
            }
            if (type === 'fit') {
                this.fit = result;
                this.rawMode = false;
                this.solve();
            }
            if (type === 'ir') {
                this.measured = result;
                this.rawKey = key(this.pose);
                this.rawMode = false;
                this.needsKernel = true;
            }
        } finally {
            this.task = null;
            if (this.on && this.pane) this.panel(this.pane, true);
        }
    }
    snapshot() {
        return {
            format: 'cantus/architecture/1',
            name: this.p.title,
            c: { ...this.c },
            pose: { ...this.pose },
            fit: this.fit,
            decay: this.solution.response[2].t30,
            mode: this.lens,
            feedback: this.feedback,
        };
    }
    restore(data) {
        if (
            data?.format !== 'cantus/architecture/1' ||
            !data.c ||
            !places.some((p) => p.id === data.c.id)
        )
            throw Error('Choose a Cantus architecture project.');
        const fit = validateFit(data.fit, data.c.id, data.c.mode);
        this.lens = ['walk', 'orbit', 'section'].includes(data.mode) ? data.mode : 'walk';
        this.feedback = ['off', 'live', 'frozen'].includes(data.feedback) ? data.feedback : 'live';
        this.load(data.c, data.pose, fit);
    }
    async input(el) {
        const k = el.dataset.key;
        if (!k) return;
        const v =
            el.type === 'checkbox'
                ? el.checked
                : el.type === 'range' || ['station', 'source'].includes(k)
                  ? +el.value
                  : el.value;
        if (k === 'level') return;
        if (k === 'permission') {
            this.permission = v;
            return;
        }
        if (k === 'sampling' && v === 'calibrated' && this.g.probe?.seat) {
            this.lens = 'walk';
            return this.load({
                id: 'epidaurus',
                campaign: this.c.campaign,
                probe: this.c.probe,
                temp: 14,
                rh: 86,
                sampling: v,
            });
        }
        if (k === 'sampling' && this.g.outside) {
            const exact = this.g.probe?.L.every(
                (v, i) => v === [this.pose.x, this.pose.y, this.pose.z][i],
            );
            // Both three-centre modes have their own tread heights. Return to
            // the newly registered receiver rather than keeping the old y.
            return this.load({ ...this.c, sampling: v }, exact ? null : this.pose);
        }
        if (k === 'campaign' && this.c.id === 'epidaurus') {
            this.lens = 'walk';
            const pat = v === 'patras';
            return this.load({
                id: 'epidaurus',
                campaign: v,
                sampling: this.c.sampling,
                probe: 0,
                pattern: pat ? 'monitor' : 'omni',
                temp: pat ? 20 : 14,
                rh: pat ? 50 : 86,
            });
        }
        if (k === 'probe') {
            this.lens = 'walk';
            return this.load({ ...this.c, probe: Number(v) }, null, this.fit);
        }
        if (k === 'station') return this.go(v);
        if (k === 'source') {
            this.load({ ...this.c, source: v, probe: -1 }, this.pose, this.fit);
            return;
        }
        if (k === 'survey' && microphones[+v]) {
            this.pose = { ...microphones[+v] };
            this.lens = 'walk';
            this.triggerChange();
            this.solve();
            this.panel(this.pane, true);
            this.update();
            return;
        }
        if (k === 'paths') {
            this.paths = v;
            this.art.lines(this.solution, v);
            this.map();
            this.dirty = true;
            return;
        }
        if (k === 'deep') {
            this.deep = v;
            return;
        }
        if (k === 'hybrid') {
            this.hybrid = v;
            this.needsKernel = true;
            this.stats();
            return;
        }
        if (k === 'feedback') {
            this.feedback = v;
            return;
        }
        if (k === 'targetT' || k === 'targetC') {
            this.aim[k === 'targetT' ? 't30' : 'c80'] = v;
            this.search = null;
            this.panel('design', true);
            return;
        }
        if (k === 'tone' || k === 'wet') {
            this.host.edit({ [k === 'tone' ? 'hz' : 'wet']: v });
            this.needsKernel = true;
            return;
        }
        if (el.type === 'file') {
            const file = el.files[0];
            if (!file) return;
            el.value = '';
            if (k === 'file') {
                if (!this.permission) throw Error('Confirm permission first.');
                if (file.size > 48 * 1024 ** 2) throw Error('Choose audio under 48 MiB.');
                this.panel('');
                return this.host.source('file', file);
            }
            if (k === 'open') {
                if (file.size > 1024 ** 2) throw Error('Project exceeds 1 MiB.');
                this.restore(JSON.parse(await file.text()));
                this.panel('');
                return;
            }
            if (k === 'ir') {
                if (file.size > 20 * 1024 ** 2) throw Error('Response exceeds 20 MiB.');
                this.host.stop();
                const version = this.version;
                const buf = await file.arrayBuffer();
                roomHeader(buf);
                const rate = this.host.audio.ctx?.sampleRate || 48000;
                const ctx = new OfflineAudioContext(1, 1, rate),
                    data = await ctx.decodeAudioData(buf);
                if (data.numberOfChannels !== 1 || data.duration > 20 || data.duration < 0.22)
                    throw Error('Use mono WAV between 0.22 and 20 s.');
                if (version !== this.version) throw Error('Keep the same position while importing.');
                const raw = data.getChannelData(0).slice();
                await this.run('ir', { data: raw, rate });
                if (version === this.version && this.measured) {
                    this.raw = raw;
                    this.rawRate = rate;
                }
                return;
            }
        }
        if (k in this.c) {
            const p = { ...this.c, [k]: v };
            if (k === 'mode') {
                p.growth = 0.25;
            }
            this.load(p, k === 'mode' ? null : this.pose);
        }
    }
    async act(a) {
        if (a === 'create') {
            this.host.stop();
            this.panel('');
            this.maker ??= new Maker(this.host.download);
            this.maker.show();
            return;
        }
        if (Object.hasOwn(title, a)) return this.panel(a);
        if (a.startsWith('view-')) {
            this.lens = a.slice(5);
            this.dirty = true;
            this.update();
            return;
        }
        if (a.startsWith('choose-')) return this.choose(a.slice(7));
        if (a.startsWith('apply-')) {
            const q = this.search.options[+a.slice(6)];
            this.panel('');
            this.load(q.cfg);
            this.message('Applied custom design. Check the acoustic results.');
            return;
        }
        const c = this.c,
            host = this.host,
            info = host.info(),
            save = (data, ext) =>
                host.download(
                    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
                    c.id + ext + '.json',
                );
        switch (a) {
            case 'walkthrough':
                return host.openWorld?.();
            case 'classic':
                return this.deactivate();
            case 'hide':
                return this.setHidden(!this.hidden);
            case 'close':
                return this.panel('');
            case 'toggle':
                return host.play();
            case 'restart':
                return host.restart();
            case 'previous':
            case 'next':
                return this.choose(places[(places.indexOf(this.p) + (a === 'next' ? 1 : 11)) % 12].id);
            case 'reset':
                return this.load({ id: c.id });
            case 'seed':
                return this.load({ ...c, growth: 0.05 });
            case 'live':
                this.load({ ...c, mode: 'living', growth: 0.1 }, this.pose);
                if (!info.running) return host.play();
                return;
            case 'pin':
                this.comparison = this.snapshot();
                this.message('Pinned ' + this.p.title);
                return this.panel(this.pane, true);
            case 'swap': {
                if (!this.comparison) return this.message('Pin a room first.');
                const other = this.comparison;
                this.comparison = this.snapshot();
                return this.restore(other);
            }
            case 'save':
                return save(this.snapshot(), '-project');
            case 'report':
                return save(
                    {
                        ...this.snapshot(),
                        provenance: this.p,
                        estimate: this.solution,
                        structure: this.structure,
                        volumes: this.g.cells,
                        portals: this.g.ports,
                        feedbackLog: this.state.log,
                        wave: this.reference,
                        measurement: this.measured,
                        search: this.search,
                        units: 'metres, seconds, Hz, dB. Idealized model. Uncalibrated pressure.',
                    },
                    '-report',
                );
            case 'glb':
                return host.download(
                    new Blob([await this.art.export()], { type: 'model/gltf-binary' }),
                    c.id + '.glb',
                );
            case 'image':
                this.art.draw(this.pose, this.lens, this.orbit, 1.4);
                $('hall').toBlob((blob) => blob && host.download(blob, c.id + '.png'));
                this.dirty = true;
                return;
            case 'mic':
            case 'tone':
            case 'score':
            case 'silence':
                if (a === 'mic' && !this.permission) throw Error('Confirm permission first.');
                await host.source(a);
                this.panel('source', true);
                return;
            case 'survey-export':
                return save(surveyEvidence(c.id), '.survey');
            case 'york': {
                if (c.id !== 'york' || c.mode !== 'reference') return;
                host.stop();
                host.edit({ wet: 1 });
                this.load({ ...settings({ id: 'york' }), source: 0 }, microphones[0], {
                    ...fieldStudy.fit,
                    kind: 'york-training',
                });
                this.message('York research profile applied · S1 to R01 · full room return.');
                return;
            }
            case 'fit':
                return this.run('fit', { data: this.measured || undefined });
            case 'unfit':
                this.fit = null;
                this.solve();
                return this.panel(this.pane, true);
            case 'forget':
                this.measured = this.raw = null;
                this.rawMode = false;
                this.needsKernel = true;
                return this.panel('physics', true);
            case 'measured':
                if (!this.raw || this.rawKey !== key(this.pose))
                    throw Error('Reload the measured response at this position.');
                this.rawMode = !this.rawMode;
                this.needsKernel = true;
                return this.stats();
            case 'wave':
                return this.run('wave', { deep: this.deep });
            case 'search':
                this.go(c.station);
                return this.run('search', { aim: this.aim });
            case 'forward':
            case 'back':
                this.move(a === 'forward' ? 1 : -1, 0);
                break;
            case 'left':
            case 'right':
                this.turn(a === 'left' ? 0.33 : -0.33, 0);
                break;
            case 'lower':
            case 'higher':
                this.turn(0, a === 'higher' ? 0.23 : -0.23);
                break;
            default: {
                const seat = studySeat(a, c, this.g?.threeCentres);
                if (seat) {
                    this.lens = 'walk';
                    this.load(seat);
                    this.panel('physics');
                    return;
                }
                const room = studyRoom(a, c.id);
                if (!room) return;
                this.load(room.config, null, room.fit);
                this.panel('physics');
                this.message(room.message);
            }
        }
    }
    destroy() {
        this.worker.terminate();
        this.soundWorker.terminate();
        this.art.reset();
    }
}
