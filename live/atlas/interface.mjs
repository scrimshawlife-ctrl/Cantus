import { strataPlate } from '../strata.mjs';

import { places, labels, materials, typeName } from './catalog.mjs';
import { surveys } from './surveys.mjs';
import {
    sel,
    btn,
    row,
    check,
    slider,
    num,
    refs,
    heading,
    blurb,
    mainButton,
    upload,
} from './panel-controls.mjs';
import { surveyPanel } from './panel-evidence.mjs';
import { walkPanel, physicsPanel } from './panel-physics.mjs';
export { metrics } from './panel-physics.mjs';

const modes = [
    ['reference', 'Reference plan'],
    ['hypothesis', 'Historical hypothesis'],
    ['custom', 'Custom building'],
    ['living', 'Living architecture'],
];
export const fmt = num;
export const title = {
    building: 'Architecture',
    physics: 'Acoustics',
    evidence: 'Survey comparison',
    design: 'Inverse design',
    source: 'Sound source',
    archive: 'Save & compare',
    walk: 'Explore',
    collection: 'Choose a building',
};
const grid =
    '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><path d="M2 2H8V8H2ZM12 2H18V8H12ZM2 12H8V18H2ZM12 12H18V18H12Z"/></svg>';
export const shell = `<div class="aTop">
<button class="aWord" data-do="collection" aria-label="Cantus architecture library"><svg width="38" height="38" viewBox="0 0 40 40" aria-hidden="true"><path d="M3 35V22Q3 9 20 3Q37 9 37 22V35M8 35V22Q8 12 20 8Q32 12 32 22V35M13 35V22Q13 16 20 13Q27 16 27 22V35M18 35V22L20 18L22 22V35" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>Cantus</button>
<div class="aNav" role="group" aria-label="Architectural tools">${btn('create', 'Create')}${btn('collection', grid + ' Library')}${btn('building', 'Building')}${btn('physics', 'Acoustics')}${btn('design', 'Design')}${btn('archive', 'Save')}</div>
<div class="aTools">${btn('walkthrough', 'Walk', 'aGlass')}${btn('classic', 'Eight studies ↗', 'aGlass')}${btn('hide', 'Hide', 'aGlass')}</div></div>
<div class="aLens" role="group" aria-label="Camera">${btn('view-walk', 'Walk')}${btn('view-orbit', 'Orbit')}${btn('view-section', 'Cutaway')}</div>
<div class="aTitle"><div class="aKicker" id="aType"></div><h1 id="aName"></h1><div class="aPlace"><span id="aPlace"></span><span id="aMode"></span></div>
<div class="aTransport"><button data-do="previous" aria-label="Previous building">‹</button><button data-do="toggle" id="aPlay" aria-label="Play">▶</button><button data-do="next" aria-label="Next building">›</button>
<button id="aSource" data-do="source"></button><span id="aTime"></span><input type="range" min="0" max="1" step=".01" data-key="level" value=".58" aria-label="Sound level"></div>
</div>
<div class="aMap"><button id="aMapButton" data-do="walk" aria-label="Explore listening positions"><canvas id="aPlan" width="352" height="222" aria-hidden="true"></canvas><span id="aRoom"></span></button><small>Drag to look · WASD to walk</small></div>
<aside class="aDrawer" aria-label="Architecture tools" hidden><div class="aTab"><h2 id="aPanelTitle"></h2>${btn('close', 'Close ×')}</div><div id="aContent"></div></aside>
<button data-do="hide" id="aRestore" hidden>Show controls</button>
<div id="aStatus" role="status" hidden></div>`;

function collectionPanel(c) {
    return (
        `<div class="aPlans">${places.map((q) => `<button data-do="choose-${q.id}" aria-current="${q.id === c.id}"><canvas width="300" height="163" data-plan="${q.id}" aria-hidden="true"></canvas><strong>${q.type}</strong><span>${q.site}</span></button>`).join('')}</div>` +
        blurb(
            'Select a plan to enter it. All 12 historical precedents are idealized interpretations in metres; open Walk or Create for the 5 music-driven proposals.',
        )
    );
}

function modelControls(c, keys, outside) {
    if (c.mode === 'hypothesis') return blurb(keys[3] + ' · one hypothetical condition.');
    if (c.mode === 'survey') return blurb(surveys[c.id].note);
    if (c.mode === 'reference')
        return blurb('Geometry locked. Choose Custom or Living to edit the model.');
    return (
        slider('width', keys[0], c.width, 0.8, 1.2, 0.01, ' ×') +
        slider('rise', keys[1], c.rise, 0.74, 1.26, 0.01, ' ×') +
        slider('opening', keys[2], c.opening, 0.55, 1.45, 0.01, ' ×') +
        ([
            'pattadakal',
            'york',
            'karnak',
            'rome',
            'athens',
            'kanheri',
            'nara',
            'cordoba',
            'paris',
        ].includes(c.id)
            ? slider('door', 'Clear door fraction', c.door, 0, 1, 0.05)
            : '') +
        sel('finish', 'Floor', c.finish, [
            ['original', 'Original palette'],
            ['marble', 'Marble'],
            ['carpet', 'Textile'],
            ['wood', 'Timber'],
            ['tile', 'Tile'],
        ]) +
        (!outside
            ? sel('support', 'Supports', c.support, [
                  ['original', 'As modeled'],
                  ...['wood', 'granite', 'stone', 'marble', 'sand', 'brick'].map((k) => [
                      k,
                      materials[k].name,
                  ]),
              ]) +
              sel('ceiling', 'Soffit finish', c.ceiling, [
                  ['original', 'As modeled'],
                  ...['granite', 'plaster', 'wood', 'cedar', 'stone', 'brick', 'roman'].map((k) => [
                      k,
                      materials[k].name,
                  ]),
              ])
            : '')
    );
}

function buildingPanel(s, p, studyButton) {
    const { c, g, structure } = s;
    const keys = labels[c.id].slice();
    if (c.surveyBase) keys[2] = c.id === 'hampi' ? 'Missing panel span' : 'Bay pitch';
    return (
        `<div class="aKicker">${typeName(p, c.surveyBase)}</div><h3>${p.title}</h3>` +
        blurb(p.structure) +
        sel(
            'mode',
            'Model',
            c.mode,
            surveys[c.id]?.mode ? [modes[0], ['survey', 'Survey interior'], ...modes.slice(1)] : modes,
        ) +
        studyButton +
        modelControls(c, keys, g.outside) +
        (c.mode === 'living'
            ? heading('Feedback') +
              slider('returnGain', 'Acoustic return', c.returnGain, 0, 1, 0.05) +
              sel('feedback', 'Experiment', s.feedback, [
                  ['live', 'Coupled'],
                  ['frozen', 'Freeze first return'],
                  ['off', 'No return'],
              ]) +
              row(btn('seed', 'Reset growth'), btn('toggle', 'Play / pause')) +
              '<p id="aLive"></p>'
            : row(mainButton('live', 'Grow with sound'), btn('reset', 'Reset model'))) +
        heading('Structural response') +
        blurb(
            structure.family +
                ' · ' +
                structure.count +
                ' members. Representative mode ' +
                num(structure.member.frequency, 1) +
                ' Hz. Estimated range ' +
                num(structure.min, 1) +
                '–' +
                num(structure.max, 1) +
                ' Hz. Reduced model only.',
        ) +
        blurb(
            materials[structure.member.m].name +
                ' · ' +
                materials[structure.member.m].rho +
                ' kg/m³ · ' +
                num(materials[structure.member.m].E / 1e9, 1) +
                ' GPa · damping ratio ' +
                num(structure.member.loss, 3) +
                '. These are material estimates.',
        ) +
        blurb(
            'Reference motion at 1 Pa and 125 Hz · ' +
                s.deflection +
                ' nm. No strength or safety rating.',
        ) +
        heading('Basis of the model') +
        blurb(c.surveyBase ? surveys[c.id].scope : keys[4]) +
        blurb(
            'Proportions and finishes are approximate. ' +
                g.faces.length.toLocaleString('en-US') +
                ' acoustic faces. ' +
                s.art.triangles.toLocaleString('en-US') +
                ' rendered triangles.',
        ) +
        blurb(refs(p))
    );
}

function sourcePanel(s, positions) {
    const { c, g } = s;
    const { source, hz, wet } = s.host.info();
    return (
        heading('Performance') +
        row(btn('score', 'Bach · BWV 846'), btn('tone', 'Test tone'), btn('silence', 'Silence')) +
        blurb(
            'Bach, Prelude in C major · 1866 Bach-Gesellschaft edition. Existing Cantus reference performance.',
        ) +
        (source === 'tone' ? slider('tone', 'Frequency', hz, 80, 880, 1, ' Hz') : '') +
        slider('wet', 'Room return', wet, 0, 1, 0.01) +
        sel('source', 'Emitter', c.source, positions) +
        sel('pattern', 'Radiation', c.pattern, [
            ['omni', 'Omnidirectional'],
            ['cardioid', 'Cardioid'],
            ...(g.outside ? [['monitor', 'Monitor proxy']] : []),
        ]) +
        (c.pattern === 'monitor'
            ? blurb(
                  'A squared cardioid pressure pattern. Study pairs aim it horizontally at the selected receiver. The archived monitor pattern is unknown.',
              )
            : '') +
        (c.pattern === 'cardioid' || (c.pattern === 'monitor' && !g.probe)
            ? slider('orientation', 'Azimuth from −Z', c.orientation, -180, 180, 5, '°')
            : '') +
        heading('Local sound') +
        check('permission', 'I have permission to use this recording or microphone.', s.permission) +
        upload('file', 'Open audio · 48 MiB / 5 min', 'audio/*') +
        row(btn('mic', 'Microphone · analysis only'), btn('restart', 'Restart')) +
        blurb(
            'Local files stay on this device. The microphone drives growth silently. Use Living architecture to see the room respond.',
        )
    );
}

function designPanel(s, positions) {
    const { c, g, aim } = s;
    return (
        blurb(
            'For a recording or MusicXML score, open Create. It exports one building and its concept drawings.',
        ) +
        row(mainButton('create', 'Create from sound')) +
        `<figure class="cx-register"><figcaption>Voices in section · Concept study</figcaption>${strataPlate}</figure>` +
        blurb(
            'Search the same architectural family at named stations. The solver uses unfitted models at 500 Hz, 1 kHz and 2 kHz. Study pairs are cleared for this search.',
        ) +
        sel('station', 'Listener', c.station, positions) +
        sel('source', 'Emitter', c.source, positions) +
        (g.outside
            ? blurb('Outdoor search uses early clarity only.')
            : slider('targetT', 'Target T30', aim.t30, 0.3, 18, 0.1, ' s')) +
        slider('targetC', 'Target clarity C80', aim.c80, -20, 20, 0.5, ' dB') +
        row(
            mainButton('search', s.task === 'search' ? 'Searching…' : 'Find designs'),
            btn('pin', 'Pin current'),
        ) +
        (s.search
            ? heading('Closest finishes') +
              blurb(
                  s.search.count +
                      ' trials · baseline error ' +
                      num(s.search.base.score) +
                      '. Lower is closer. Search uses unfitted material priors.',
              ) +
              s.search.options
                  .map(
                      (q, j) =>
                          `<div class="aResult"><strong>${q.cfg.finish === 'original' ? 'Original' : materials[q.cfg.finish].name} · error ${num(q.score)}</strong>${blurb((g.outside ? '' : num(q.decay) + ' s · ') + num(q.clarity, 1) + ' dB · ' + num(q.arrival * 1000, 1) + ' ms to first arrival') + blurb('Width ' + num(q.cfg.width) + ' × · height ' + num(q.cfg.rise) + ' × · opening ' + num(q.cfg.opening) + ' ×') + blurb('Third station C80 ' + num(q.alternative.clarity, 1) + ' dB. ' + (g.outside ? '' : 'T30 at ±10% absorption · ' + q.variation.map((n) => num(n)).join(' / ') + ' s.')) + btn('apply-' + j, 'Use this design')}</div>`,
                  )
                  .join('')
            : '') +
        blurb(
            'Applying a result makes an editable copy. Check the new position with the low-frequency solver. These are model predictions. A target may be unreachable.',
        )
    );
}

function archivePanel({ comparison, solution: sim }, p) {
    return (
        heading('Project') +
        row(mainButton('save', 'Save project'), btn('report', 'Acoustic report')) +
        upload('open', 'Open a Cantus project', '.json,application/json') +
        blurb(
            'Projects keep the geometry, pose, mode and fitted coefficients. Audio and microphone data stay out. Original study sessions can be opened from Eight studies.',
        ) +
        heading('Export') +
        row(btn('glb', '3D model · GLB'), btn('image', 'Image · PNG')) +
        blurb(
            'Metres · Y up. The 3D model uses portable material colors. Procedural grain and lighting belong to the live viewer.',
        ) +
        heading('Compare') +
        row(btn('pin', 'Pin current'), btn('swap', 'Swap A / B')) +
        (comparison
            ? blurb(
                  comparison.name +
                      ' · ' +
                      num(comparison.decay) +
                      ' s at 500 Hz. Current · ' +
                      num(sim.response[2].t30) +
                      ' s.',
              )
            : blurb(
                  'Pin one room, choose a second and switch between them with the same sound source.',
              )) +
        heading('About these studies') +
        blurb(
            'All twelve spaces are reduced models. Dimensions with no survey are inferred. Energy, member response and wave checks are experimental. Living mode maps sound to form artistically.',
        ) +
        blurb(refs(p))
    );
}

const place = (id) => places.find((p) => p.id === id);
const stations = (g) => g.stations.map((station, index) => [index, station.name]);
const surveyLink = (id) => (surveys[id] ? row(btn('evidence', 'Survey comparison ↗')) : '');

export function details(s) {
    const { c, g, pane } = s;
    switch (pane) {
        case 'collection':
            return collectionPanel(c);
        case 'building':
            return buildingPanel(s, place(c.id), surveyLink(c.id));
        case 'walk':
            return walkPanel(s, place(c.id), stations(g));
        case 'source':
            return sourcePanel(s, stations(g));
        case 'physics':
            return physicsPanel(s, place(c.id), stations(g), surveyLink(c.id));
        case 'evidence':
            return surveys[c.id] ? surveyPanel(c) : '';
        case 'design':
            return designPanel(s, stations(g));
        case 'archive':
            return archivePanel(s, place(c.id));
        default:
            return '';
    }
}
