import { reviewScore } from './review-score.mjs';
import { readPrinted, isPrinted } from './score-pages.mjs';
import { printedDrive } from './score-events.mjs';
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import { demonstration, readDrive } from './input.mjs';
import { materials, response, defaults, laboratory } from './plate.mjs';
import { families, generate, designDefaults } from './building.mjs';
import { sections, sheet, dxf, schedule } from './drawings.mjs';
import { Preview, renderField } from './preview.mjs';
import { localBytes, localText, takeSelection } from './local-file.mjs';
import { encodeCanvasBlob } from './canvas-encode.mjs';
import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents, analyzeAudio } from './analysis.mjs';
import {
    PROPOSAL_IDS as V2_PROPOSAL_IDS,
    generateBuildingModel,
} from './proposals.mjs';
import { tessellateBuildingModel, mapBuffersToLegacy } from './craft.mjs';
import {
    buildModelDrawings,
    buildModelExportPackage,
    buildModelGLB,
} from './exchange.mjs';
import {
    SCHEMA_V2,
    LEGACY_SCHEMAS,
    classifyProjectInput,
    migrateProject,
    defaultRecipe,
    normalizeProposalId,
    createDesignRevision,
} from './schema.mjs';

const V2_PROPOSAL_OPTIONS = [
    ['returning-court', 'Returning Court (Proposal A)'],
    ['branching-hall', 'Branching Hall (Proposal B)'],
    ['excavated-terrace', 'Excavated Terrace (Proposal C)'],
    ['adaptive-grammar', 'Adaptive Grammar (Proposal D)'],
];
const CORE_V2_PROPOSAL_IDS = V2_PROPOSAL_OPTIONS.map(([id]) => id);
const isCoreV2Proposal = (id) => CORE_V2_PROPOSAL_IDS.includes(id);

function deriveAnalysisFromDrive(drive, rawAudio = null) {
    if (rawAudio?.samples && rawAudio?.rate) {
        return analyzeAudio(rawAudio.samples, rawAudio.rate, {
            info: drive?.info || 'Recording',
        });
    }
    if (drive?.events?.length) {
        return analyzeEvents(drive.events, drive.seconds, { kind: drive.kind, info: drive.info });
    }
    if (drive?.kind === 'BWV 846') {
        const events = demonstrationForces();
        const duration = Math.max(...events.map((e) => e.end));
        return analyzeEvents(events, duration, {
            kind: 'BWV 846',
            info: 'Bach · Prelude in C major (1866 Bach-Gesellschaft)',
        });
    }
    const duration = Number.isFinite(drive?.seconds) && drive.seconds > 0 ? drive.seconds : 12;
    const entries = Array.isArray(drive?.entries) ? drive.entries : [];
    const events = [];
    for (const entry of entries) {
        if (!Number.isFinite(entry?.hz)) continue;
        if (Array.isArray(entry.frames) && entry.frames.length > 0) {
            const step = duration / entry.frames.length;
            for (let i = 0; i < entry.frames.length; i++) {
                const power = entry.frames[i];
                if (power > 0.001) {
                    events.push({
                        hz: entry.hz,
                        start: i * step,
                        end: (i + 1) * step,
                        power,
                    });
                }
            }
        } else {
            events.push({
                hz: entry.hz,
                start: 0,
                end: duration,
                power: Number.isFinite(entry.weight) ? entry.weight : 1,
            });
        }
    }
    return analyzeEvents(events, duration, {
        kind: drive?.kind || 'Events',
        info: drive?.info || '',
    });
}

const pct = (n) => Math.round(100 * n) + '%';
const slider = (name, label, a, b, step, unit = '') =>
    `<label class="cm-slide"><span>${label}<output id="cm-${name}"></output></span><input type="range" name="${name}" min="${a}" max="${b}" step="${step}" data-unit="${unit}"></label>`;
const select = (name, label, values) =>
    `<label class="cm-select">${label}<select name="${name}">${values.map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>`;
function html() {
    return `<header><div><span class="cm-mark">C A N T U S</span><h2 id="cm-title">Form from sound</h2></div><div><button data-cm="walk" class="cm-primary">Walk</button><button data-cm="all">Download project ↓</button><button data-cm="close" aria-label="Close designer">Close ×</button></div></header>
    <div class="cm-body"><aside>
        <h3><span>01</span> Score or recording</h3>
        <label class="cm-open">Open score or recording<input id="cm-file" type="file" multiple accept=".pdf,.jpg,.jpeg,.jfif,.png,.webp,.bmp,.avif,application/pdf,image/png,image/jpeg,image/webp,.xml,.musicxml,.mxl,.mid,.midi,.abc,audio/midi,audio/x-midi,.json,.zip,application/zip,audio/*,.wav,.flac,.mp3,.m4a,.ogg"></label>
        <p>Choose a recording, MIDI, ABC, MusicXML, or printed score to review it first. Drop a file on the hall to walk straight in. Files stay on this device.</p>
        <div class="cm-signal"><strong id="cm-label"></strong><span id="cm-info"></span><button data-cm="demo">Bach example</button> <button data-cm="lab">Use a test frequency</button></div>
        <button data-cm="review" hidden>Review detected notes</button>
        <button data-cm="manual" hidden>Mark the new score manually</button>
<button data-cm="abort" hidden>Cancel import</button>
        <div id="cm-test">${slider('hz', 'Test force', 30, 1200, 1, ' Hz')}</div>
        <h3><span>02</span> Vibrating plate</h3>
        ${select(
            'metal',
            'Material',
            Object.entries(materials).map(([k, v]) => [k, v.name]),
        )}
        ${slider('mm', 'Thickness', 1, 5, 0.1, ' mm')}
        <details><summary>Size, loss and drive point</summary>
        ${slider('a', 'Width', 0.25, 1, 0.01, ' m')}${slider('b', 'Length', 0.25, 1, 0.01, ' m')}
        ${slider('eta', 'Loss factor', 0.002, 0.1, 0.002)}
        ${slider('u', 'Force X', 0.01, 0.99, 0.01)}${slider('v', 'Force Z', 0.01, 0.99, 0.01)}
        <p>Simply supported along all four edges. In Plate view, click to move the force.</p></details>
        <h3><span>03</span> Architecture</h3>
        ${select('id', 'Building type', [
            ...families.map((f) => [f.id, f.type]),
            ...V2_PROPOSAL_OPTIONS,
        ])}
        ${select('target', 'Place supports near', [
            ['quiet', 'Low motion'],
            ['active', 'High motion'],
        ])}
        ${slider('strength', 'Field influence', 0, 1, 0.01)}
        ${slider('span', 'Overall width', 8, 120, 0.5, ' m')}
        ${slider('bays', 'Bays', 4, 12, 1)}
        <p id="cm-rule"></p>
        <button data-cm="reset">Reset settings</button>
        <button type="button" data-cm="walk-aside" class="cm-primary cm-aside-walk">Walk this building →</button>
    </aside>
    <section class="cm-main">
        <div class="cm-nav"><div role="group" aria-label="Inspect design"><button data-cm="model">3D model</button><button data-cm="plate">Plate</button><button data-cm="sheet">Blueprint</button></div><div id="cm-camera"><button data-cm="clip">Cutaway</button><button data-cm="home">Fit</button></div><button data-cm="zoom">Enlarge</button></div>
        <div class="cm-stage">
          <canvas id="cm-world" aria-label="Building preview. Drag to rotate, scroll to zoom."></canvas>
          <canvas id="cm-field" aria-label="Normalized plate displacement with a movable point force"></canvas>
          <div id="cm-sheet"></div>
          <span id="cm-hint"></span>
        </div>
        <div class="cm-caption"><div><span id="cm-sub"></span><h3 id="cm-name"></h3></div><div id="cm-size"></div></div>
        <div class="cm-output"><div><button data-cm="glb">3D · GLB</button><button data-cm="svg">Sheet · SVG</button><button data-cm="dxf">CAD · DXF</button><button data-cm="json">Design · JSON</button></div><small>Concept drawings only</small></div>
        <p id="cm-status" role="status"></p>
    </section></div>`;
}
export class Maker {
    static hooks = {};
    constructor(download, options = {}) {
        this.download = download;
        this.onEnterWorld = options.onEnterWorld || Maker.hooks.onEnterWorld || null;
        this.onExternalProject = options.onExternalProject || Maker.hooks.onExternalProject || null;
        this.rawAudio = null;
        this.analysis = null;
        this.v2Revision = null;
        this.v2Model = null;
        this.v2Tess = null;
        this.v2Recipe = null;
        const box = (this.box = document.createElement('dialog'));
        box.id = 'cm';
        box.setAttribute('aria-labelledby', 'cm-title');
        box.innerHTML = html();
        document.body.append(box);
        const el = (this.el = (id) => box.querySelector('#cm-' + id));
        this.buttons = (key) => box.querySelector('[data-cm="' + key + '"]');
        this.inputs = Object.fromEntries(
            Array.from(box.querySelectorAll('[name]'), (e) => [e.name, e]),
        );
        this.drive = demonstration();
        this.label = 'Example · BWV 846';
        this.tab = 'model';
        this.setValues({ ...defaults, ...designDefaults, hz: 235 });
        box.addEventListener('keydown', (e) => e.stopPropagation());
        box.addEventListener('click', (e) => {
            const button = e.target.closest('[data-cm]');
            if (button)
                this.action(button.dataset.cm).catch((err) => this.message(err.message, true));
        });
        box.addEventListener('input', (e) => {
            if (!e.target.name) return;
            this.updateValues();
            const changed = e.target.name;
            if (changed === 'hz') this.drive = laboratory(+e.target.value);
            if (['span', 'id'].includes(changed)) this.needsFit = true;
            clearTimeout(this.pending);
            this.pending = setTimeout(() => this.rebuild(), 70);
        });
        const picker = el('file');
        picker.onchange = () => this.loadFiles(Array.from(picker.files));
        // The drag data store is readable only during drop. Retain Files before
        // awaiting the first read, including every page of a multi-image score.
        const zone = picker.closest('.cm-open');
        box.addEventListener('dragover', (e) => {
            if (!e.dataTransfer?.types.includes('Files')) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = this.busy ? 'none' : 'copy';
            zone.classList.toggle('receiving', !this.busy);
        });
        box.addEventListener('dragleave', (e) => {
            if (!box.contains(e.relatedTarget)) zone.classList.remove('receiving');
        });
        box.addEventListener('drop', (e) => {
            zone.classList.remove('receiving');
            if (!e.dataTransfer?.files.length) return;
            e.preventDefault();
            this.loadFiles(Array.from(e.dataTransfer.files));
        });
        this.loadFiles = async (files) => {
            const file = files[0];
            if (!file || this.busy) return;
            if (this.pending) this.rebuild();
            this.manual = null;
            this.buttons('manual').hidden = true;
            const controller = (this.controller = new AbortController());
            this.lock(true);
            this.message('Reading the local file…');
            try {
                let pages = null,
                    drive,
                    rawAudio = null,
                    restoredV2 = null,
                    label = file.name;
                if (files.length > 1 || isPrinted(file)) {
                    this.buttons('abort').hidden = false;
                    pages = await readPrinted(
                        files,
                        (text) => this.message(text),
                        controller.signal,
                    );
                    controller.signal.throwIfAborted();
                    if (files.length > 1) label += ' + ' + (files.length - 1);
                    if (!pages.some((p) => p.rows.length)) {
                        this.manual = { pages, label };
                        this.buttons('manual').hidden = false;
                        throw Error(
                            'No printed notes detected. Use a clear upright score, or mark the staff and notes manually.',
                        );
                    }
                    drive = printedDrive(pages);
                } else if (/\.(json|zip)$/i.test(file.name)) {
                    const isZip = /\.zip$/i.test(file.name);
                    if (!isZip && file.size > 10e6) throw Error('Design file too large.');
                    if (isZip && file.size > 48 * 1024 * 1024)
                        throw Error('Project ZIP file too large.');
                    const rawInput = isZip
                        ? new Uint8Array(await localBytes(file))
                        : await localText(file);
                    controller.signal.throwIfAborted();
                    const classified = classifyProjectInput(rawInput, file.name);
                    const innerKind =
                        classified.kind === 'zip-project' ? classified.innerKind : classified.kind;
                    if (innerKind === 'plate-v1') {
                        const q = classified.data;
                        const def = { ...q.plate, ...q.design };
                        if (
                            ![
                                'Recording',
                                'MusicXML',
                                'MIDI',
                                'ABC',
                                'Laboratory force',
                                'BWV 846',
                                'Printed score',
                            ].includes(q.drive.kind)
                        )
                            throw Error('Unknown drive type.');
                        generate(response(def, q.drive), def);
                        this.setValues({
                            ...def,
                            hz: q.drive.kind === 'Laboratory force' ? q.drive.entries[0].hz : 235,
                        });
                        drive = q.drive;
                        label = q.drive.kind + ' · restored';
                    } else if (innerKind === 'architecture-v2') {
                        const migrated = migrateProject(rawInput, file.name);
                        restoredV2 = migrated.project;
                        const pid = restoredV2.recipe.proposalId;
                        const uiId = pid === 'cymatic-hall' ? 'hall' : pid;
                        const plateCfg = restoredV2.plate || defaults;
                        this.setValues({
                            ...defaults,
                            ...plateCfg,
                            id: uiId,
                            span: restoredV2.recipe.parameters.span,
                            bays: restoredV2.recipe.parameters.bays,
                            target: restoredV2.recipe.parameters.target,
                            strength: restoredV2.recipe.rules.plateInfluence,
                        });
                        drive = restoredV2.legacyDrive || demonstration();
                        label =
                            (restoredV2.analysis?.source?.info ||
                                restoredV2.model?.title ||
                                pid) + ' · restored';
                    } else if (
                        innerKind === 'architecture-v1' ||
                        innerKind === 'session-v1'
                    ) {
                        const migrated = migrateProject(rawInput, file.name);
                        if (this.onExternalProject) {
                            this.box.close();
                            await this.onExternalProject(migrated);
                            return;
                        }
                        throw Error('Open a Form from sound design JSON.');
                    } else {
                        throw Error('Open a Form from sound design JSON.');
                    }
                } else {
                    drive = await readDrive(file, (f) => {
                        controller.signal.throwIfAborted();
                        this.message('Measuring spectrum · ' + pct(f));
                    }, (channels, rate) => {
                        controller.signal.throwIfAborted();
                        // The analyzer combines channel powers. Keep the individual
                        // waveforms until the listener needs a point source.
                        rawAudio = { samples: channels, rate };
                    });
                    controller.signal.throwIfAborted();
                }
                this.#applySource({ drive, label, printed: pages, rawAudio, restoredV2 });
                return true;
            } catch (err) {
                this.message(
                    controller.signal.aborted
                        ? 'Import cancelled. Previous design retained.'
                        : 'Previous design retained. ' + err.message,
                    !controller.signal.aborted,
                );
            } finally {
                // Keep file access alive through asynchronous reads. Reset for reselection.
                el('file').value = '';
                this.controller = null;
                this.buttons('abort').hidden = true;
                this.lock(false);
            }
        };
        // Close and Escape must cancel before a pending file read resumes.
        // The dialog's close event can arrive after Create has reopened.
        box.addEventListener('cancel', () => this.controller?.abort());
        box.addEventListener('close', () => {
            if (box.open) return;
            zone.classList.remove('receiving');
            this.controller?.abort();
            this.manual = null;
            this.buttons('manual').hidden = true;
        });
        el('field').onclick = (e) => {
            if (!this.locate || this.busy) return;
            const [u, v] = this.locate(e);
            this.setValues({ u: u.toFixed(2), v: v.toFixed(2) });
            this.rebuild();
        };
        new ResizeObserver(() => this.paint()).observe(el('field'));
    }
    show() {
        // This dialog is reused. A previous close event may still be queued.
        this.box.removeAttribute('data-opened-by-link');
        this.box.showModal();
        if (!this.preview) this.preview = new Preview(this.el('world'));
        this.needsFit = true;
        this.rebuild();
        const file = takeSelection();
        if (file) this.loadFiles([file]);
    }
    lock(on) {
        this.busy = on;
        for (const e of this.box.querySelectorAll('input,select,button'))
            if (e.dataset.cm !== 'close' && e.dataset.cm !== 'abort') e.disabled = on;
    }
    message(text, error = false) {
        this.el('status').textContent = text;
        this.el('status').classList.toggle('error', error);
    }
    setValues(q) {
        for (const [name, e] of Object.entries(this.inputs))
            if (Object.hasOwn(q, name)) e.value = q[name];
        this.updateValues();
    }
    updateValues() {
        for (const e of Object.values(this.inputs))
            if (e.type === 'range')
                this.el(e.name).textContent =
                    e.name === 'strength' ? pct(+e.value) : e.value + e.dataset.unit;
        this.inputs.bays.parentElement.hidden = this.inputs.id.value !== 'hall';
    }
    settings(defaults) {
        return Object.fromEntries(
            Object.entries(defaults).map(([k, v]) => [
                k,
                typeof v === 'number' ? +this.inputs[k].value : this.inputs[k].value,
            ]),
        );
    }
    rebuild() {
        clearTimeout(this.pending);
        this.pending = null;
        this.ready = false;
        try {
            const { drive, label, printed, needsFit } = this;
            this.#applySource({ drive, label, printed, fit: needsFit });
        } catch (err) {
            this.message('Preview out of date. ' + err.message, true);
        }
    }
    // A readable score can lie outside the plate bandwidth. Let imports and
    // review edits fail before replacing the last exportable design.
    #applySource({ drive, label, printed, fit = true, rawAudio = this.rawAudio, restoredV2 = null }) {
        const plate = this.settings(defaults),
            design = this.settings(designDefaults);
        const key = JSON.stringify(plate);
        const r = this.source === drive && this.key === key ? this.r : response(plate, drive);
        let model, views, svg, v2Revision = null, v2Model = null, v2Tess = null, v2Recipe = null, analysis = null;
        if (restoredV2 || isCoreV2Proposal(design.id)) {
            const v2Pid = normalizeProposalId(restoredV2?.recipe?.proposalId || design.id);
            analysis =
                restoredV2?.analysis ||
                (this.source === drive && this.rawAudio === rawAudio && this.analysis
                    ? this.analysis
                    : deriveAnalysisFromDrive(drive, rawAudio));
            v2Recipe =
                restoredV2?.recipe ||
                defaultRecipe(v2Pid, {
                    generatorVersion: this.v2Recipe?.generatorVersion ?? 2,
                    rules: {
                        ...(this.v2Recipe?.rules || {}),
                        plateInfluence: design.strength,
                    },
                    parameters: {
                        span: design.span,
                        bays: design.bays,
                        target: design.target,
                        eyeHeight: 1.6,
                    },
                    curatorOverrides: this.v2Recipe?.curatorOverrides || [],
                    sectionEdits: this.v2Recipe?.sectionEdits || [],
                });
            v2Model = restoredV2?.model || generateBuildingModel(analysis, v2Recipe, { ...plate, response: r });
            v2Tess = tessellateBuildingModel(v2Model);
            const cleanV2Model = { ...v2Model };
            delete cleanV2Model.buffers;
            delete cleanV2Model.normals;
            delete cleanV2Model.uvs;
            v2Revision =
                restoredV2 ||
                createDesignRevision({
                    analysis,
                    recipe: v2Recipe,
                    plate,
                    model: cleanV2Model,
                    parentRevisionId: this.v2Revision?.revisionId ?? null,
                });
            const drawings = buildModelDrawings(v2Model, v2Tess, analysis);
            svg = drawings.blueprintSvg;
            views = [];
            model = {
                buffers: mapBuffersToLegacy(v2Tess.buffers),
                bounds: v2Tess.bounds,
                members: v2Model.members || [],
                floors: [],
                title: v2Model.title || design.id,
                rules: {
                    kind: 'Architectural proposal',
                    description:
                        (v2Model.title || design.id) +
                        ' · ' +
                        v2Revision.revisionId +
                        ' · Select Walk to enter and hear the building.',
                    rows: null,
                },
            };
        } else {
            model = generate(r, design);
            views = sections(model);
            svg = sheet(model, views, r, design, plate, drive);
        }
        this.preview.set(model, fit);
        this.preview.cut(this.clipped);
        Object.assign(this, {
            drive,
            label,
            printed,
            rawAudio,
            source: drive,
            key,
            r,
            plate,
            design,
            model,
            views,
            svg,
            analysis,
            v2Revision,
            v2Model,
            v2Tess,
            v2Recipe,
        });
        this.needsFit = false;
        this.ready = true;
        const { el } = this;
        el('label').textContent = label;
        el('info').textContent =
            drive.kind === 'Printed score' && !printed
                ? 'Restored from the saved spectrum. Open the original pages to read them again.'
                : drive.info;
        this.buttons('review').hidden = !printed;
        this.buttons('demo').hidden = drive.kind === 'BWV 846';
        this.buttons('lab').hidden = drive.kind === 'Laboratory force';
        el('test').hidden = !this.buttons('lab').hidden;
        el('rule').textContent = model.rules.description;
        el('sheet').innerHTML = svg;
        this.page(this.tab);
    }
    paint() {
        if (this.box.open && this.tab === 'plate' && this.ready)
            this.locate = renderField(this.el('field'), this.r, this.plate, this.model.rules.rows);
    }
    page(key) {
        this.tab = key;
        const { el, model } = this;
        const plate = key === 'plate',
            sheet = key === 'sheet',
            world = key === 'model';
        for (const name of ['model', 'plate', 'sheet'])
            this.buttons(name).setAttribute('aria-pressed', name === key);
        el('world').hidden = el('camera').hidden = !world;
        el('field').hidden = !plate;
        el('sheet').hidden = this.buttons('zoom').hidden = !sheet;
        el('hint').textContent = plate
            ? model?.rules.rows
                ? 'Gold · low motion    ◉ force    • columns'
                : 'Gold shows low motion · white ring marks the force'
            : sheet
              ? 'A2 · overall dimensions in mm'
              : 'Drag to orbit · scroll to zoom';
        if (!this.ready) return;
        const { top, firstHz, retained, accepted, driveHz } = this.r.summary,
            t = top[0];
        this.paint();
        if (world) this.preview.resize();
        el('sub').textContent = plate
            ? 'STRONGEST MODE  /  ' + pct(t.share) + ' OF RESPONSE'
            : model.rules.kind.toUpperCase() + '  /  ' + model.members.length + ' COLUMNS';
        el('name').textContent = plate
            ? '(' + t.m + ', ' + t.n + ')  ·  ' + t.hz.toFixed(2) + ' Hz'
            : model.title;
        const [w, h, d] = model.bounds.size;
        el('size').textContent = plate
            ? 'First mode ' +
              firstHz.toFixed(2) +
              ' Hz · principal drive ' +
              driveHz.toFixed(2) +
              ' Hz'
            : [w, d, h].map((v) => v.toFixed(2)).join(' × ') + ' m  ·  W × D × H';
        this.message(
            'Plate model · ' +
                pct(accepted) +
                ' of sampled drive power in use · ' +
                pct(retained) +
                ' of computed response retained.' +
                (accepted < 0.9 ? ' Out-of-band or weak components were omitted.' : ''),
            accepted < 0.7 || retained < 0.9,
        );
    }
    async action(key) {
        if (key === 'close') {
            this.controller?.abort();
            this.box.close();
            return;
        }
        if (key === 'abort') {
            this.controller?.abort();
            return;
        }
        if (this.busy) return;
        if (this.pending) this.rebuild();
        if (key === 'manual' && this.manual) {
            const { pages, label } = this.manual;
            return reviewScore(pages, (result, drive) => {
                this.#applySource({ drive, label, printed: result, rawAudio: null });
                this.buttons('manual').hidden = true;
                this.manual = null;
            });
        }
        if (key === 'review' && this.printed) {
            return reviewScore(this.printed, (pages, drive) => {
                this.#applySource({ drive, label: this.label, printed: pages, fit: false });
            });
        }
        if (key === 'demo') {
            this.printed = null;
            this.drive = demonstration();
            this.rawAudio = null;
            this.label = 'Example · BWV 846';
            this.needsFit = true;
            this.rebuild();
            return;
        }
        if (key === 'reset' || key === 'lab') {
            if (key === 'reset') this.setValues({ ...defaults, ...designDefaults, hz: 235 });
            if (key === 'lab' || this.drive.kind === 'Laboratory force') {
                this.printed = null;
                this.drive = laboratory(+this.inputs.hz.value);
                this.rawAudio = null;
                this.label = 'Laboratory force';
            }
            this.needsFit = true;
            this.rebuild();
            return;
        }
        if (!this.ready) throw Error('Resolve the input or plate settings before exporting.');
        if (['plate', 'model', 'sheet'].includes(key)) return this.page(key);
        if (key === 'walk' || key === 'walk-aside') {
            if (!this.onEnterWorld) return;
            let rev = this.v2Revision;
            let tess = this.v2Tess;
            if (!rev) {
                const pid = normalizeProposalId(this.design.id);
                const targetPid = V2_PROPOSAL_IDS.includes(pid) ? pid : 'returning-court';
                const analysis = this.analysis || deriveAnalysisFromDrive(this.drive, this.rawAudio);
                const recipe = defaultRecipe(targetPid, {
                    generatorVersion: this.v2Recipe?.generatorVersion ?? 2,
                    rules: { plateInfluence: this.design.strength },
                    parameters: {
                        span: this.design.span,
                        bays: this.design.bays,
                        target: this.design.target,
                        eyeHeight: 1.6,
                    },
                });
                const v2Model = generateBuildingModel(analysis, recipe, {
                    ...this.plate,
                    response: this.r,
                });
                tess = tessellateBuildingModel(v2Model);
                const cleanV2Model = { ...v2Model };
                delete cleanV2Model.buffers;
                delete cleanV2Model.normals;
                delete cleanV2Model.uvs;
                rev = createDesignRevision({
                    analysis,
                    recipe,
                    plate: this.plate,
                    model: cleanV2Model,
                });
            }
            this.box.close();
            this.onEnterWorld(rev, tess, this.label, this.rawAudio, this.drive);
            return;
        }
        if (key === 'zoom') {
            this.buttons('zoom').textContent = this.el('sheet').classList.toggle('big')
                ? 'Fit sheet'
                : 'Enlarge';
            return;
        }
        if (key === 'home') return this.preview.reset();
        if (key === 'clip') {
            this.clipped = !this.clipped;
            this.preview.cut(this.clipped);
            this.buttons('clip').setAttribute('aria-pressed', this.clipped);
            return;
        }
        this.lock(true);
        this.message('Preparing geometry…');
        try {
            const { drive, design, plate, model, r, views } = this,
                stem = design.id + '-';
            const save = (bytes, name, mime) =>
                this.download(new Blob([bytes], { type: mime }), stem + name);
            if (this.v2Revision && this.v2Model) {
                const tess = this.v2Tess || tessellateBuildingModel(this.v2Model);
                const drawings = buildModelDrawings(this.v2Model, tess, this.analysis);
                if (key === 'svg') save(drawings.blueprintSvg, 'Blueprint.svg', 'image/svg+xml');
                else if (key === 'json')
                    save(
                        JSON.stringify(this.v2Revision, null, 2),
                        'Design.json',
                        'application/json',
                    );
                else if (key === 'glb')
                    save(buildModelGLB(this.v2Model, tess), 'Building.glb', 'model/gltf-binary');
                else if (key === 'dxf') {
                    save(
                        zipSync(
                            {
                                'Plan.dxf': strToU8(drawings.planDxf),
                                'Section-A.dxf': strToU8(drawings.sectionADxf),
                                'Section-B.dxf': strToU8(drawings.sectionBDxf),
                                'Developed-Section.dxf': strToU8(drawings.developedSectionDxf),
                            },
                            { level: 5 },
                        ),
                        'Drawings.zip',
                        'application/zip',
                    );
                } else {
                    const canvas = document.createElement('canvas');
                    renderField(canvas, r, plate, null, true);
                    let platePng;
                    try {
                        platePng = new Uint8Array(
                            await localBytes(await encodeCanvasBlob(canvas, 'image/png')),
                        );
                    } catch {
                        platePng = undefined;
                    }
                    const pkg = buildModelExportPackage(this.v2Revision, tess, { platePng });
                    save(pkg.zipBytes, 'Project.zip', 'application/zip');
                }
                this.message(
                    'Export ready (' +
                        SCHEMA_V2 +
                        '). Full 3D model, drawings, share plate and Design.json included.',
                );
                return;
            }
            const data = {
                schema: 'cantus-plate-1',
                drive,
                plate,
                design,
                calculation: r.summary,
                rules: model.rules,
                bounds: model.bounds,
                cuts: views.map(({ name, axis, level }) => ({ name, axis, level })),
                units: 'Building in metres, Y up. DXF files use millimetres. Plate thickness in mm, lengths in m. E in Pa. Frequency in Hz.',
            };
            const json = JSON.stringify(data, null, 2);
            if (key === 'svg') save(this.svg, 'Blueprint.svg', 'image/svg+xml');
            else if (key === 'json') save(json, 'Design.json', 'application/json');
            else if (key === 'glb')
                save(await this.preview.glb(), 'Building.glb', 'model/gltf-binary');
            else {
                const files = Object.fromEntries(
                    views.map((v, i) => [
                        ['Plan', 'Section-A', 'Section-B'][i] + '.dxf',
                        strToU8(dxf(v)),
                    ]),
                );
                if (key === 'all') {
                    const canvas = document.createElement('canvas');
                    renderField(canvas, r, plate, model.rules.rows, true);
                    const png = await encodeCanvasBlob(canvas, 'image/png').catch((error) => {
                        throw Error('Plate image could not be encoded. ' + error.message);
                    });
                    files['Plate.png'] = new Uint8Array(await localBytes(png));
                    const n = r.summary.N + 1;
                    const responseCSV = Array.from({ length: n }, (_, j) =>
                        Array.from(r.field.subarray(j * n, j * n + n), (v) => v.toFixed(7)).join(
                            ',',
                        ),
                    ).join('\n');
                    Object.assign(files, {
                        'Design.json': strToU8(json),
                        'Building.glb': await this.preview.glb(),
                        'Blueprint.svg': strToU8(this.svg),
                        'Columns.csv': strToU8(schedule(model)),
                        'Plate.csv': strToU8(responseCSV),
                        'Read me.txt': strToU8(`CANTUS    /    ${model.title}

Open Blueprint.svg to view the A2 concept sheet. Import Building.glb in metres. The three DXF files are separate full-size cuts in mm. Model coordinates are right handed with Y up. Plan axes are X and -Z. Section A shows X and Y. Section B shows -Z and Y. All cuts come from the exported triangles. FLOOR gives projection context. A section can cross open space.

Open Design.json under Create to regenerate the model. It includes spectral measurements, time order and settings, without the input file. Plate.png shows low motion in gold, the force point as a white ring and any hall support paths as fine lines. Plate.csv records relative RMS displacement in [0,1], with rows running from -Z to +Z, columns from -X to +X. The plate has four simply supported edges, sinusoidal point forcing per frequency, and structural loss. Recorded levels approximate relative forces. Musical pitches use equal temperament. Repeats are read once. The calculation omits nonlinear grain motion, forcing transients and unmodelled modes.

${drive.kind === 'Printed score' ? 'Optical reading of printed notation. Clefs, keys, noteheads and durations are estimates. Simultaneous notes share a column. Rests, repeats, ornaments and expressive timing are omitted. Design.json retains the aggregate frequencies and timing windows. Page images are excluded.' : ''}
${drive.kind === 'BWV 846' ? 'Study based on J. S. Bach, BWV 846, Cantus adaptation of the 1866 Bach-Gesellschaft score edited by Franz Kroll.' : ''}
${model.rules.description}

These are artistic design rules for a conceptual building. Plate dynamics do not predict load capacity, room acoustics, safe circulation or code compliance. Professional design and engineering are required before any construction.`),
                    });
                }
                save(
                    zipSync(files, { level: 5 }),
                    key === 'all' ? 'Project.zip' : 'Drawings.zip',
                    'application/zip',
                );
            }
            this.message(
                'Export ready. The full building is included in 3D exports, even in cutaway view.',
            );
        } finally {
            this.lock(false);
        }
    }
}
