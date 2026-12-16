import { demos, clamp } from './concert.mjs';
export const $ = (s) => document.getElementById(s);
const icons = {
    play: 'M7 4.5 20 12 7 19.5Z',
    pause: 'M8 5v14M16 5v14',
    volume: 'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q7 7 0 14',
    mute: 'M3 9h4l5-4v14l-5-4H3zM16 9l6 6M22 9l-6 6',
    reset: 'M4 4v6h6M4 10a8 8 0 1 1 1.5 7',
    next: 'M8.5 5 16 12 8.5 19',
    prev: 'M15.5 5 8 12l7.5 7',
    expand: 'M3 9V4h5M16 4h5v5M3 15v5h5M21 15v5h-5',
    help: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9.4 9a2.7 2.7 0 1 1 4.2 2.2Q12 12 12 14M12 17h.01',
    wave: 'M2 10v4M6 7v10M10 3v18M14 8v8M18 5v14M22 10v4',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    x: 'M5 5l14 14M19 5 5 19',
    up: 'M6 15l6-6 6 6',
    compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M16 7l-2.5 6.5L7 17l3-7z',
};
export function icon(el, name) {
    const size = ['play', 'pause'].includes(name) ? 23 : name === 'grid' ? 15 : 19;
    el.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24" width="' +
        size +
        '" height="' +
        size +
        '" fill="' +
        (name === 'play' ? 'currentColor' : 'none') +
        '" stroke="currentColor" stroke-width="' +
        (name === 'pause' ? 3.5 : 1.6) +
        '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
        icons[name] +
        '"/></svg>';
}
export const time = (s) =>
    String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');
export const number = (n) => String(n).padStart(2, '0');
export const pct = (x) => Math.round(x * 100) + '%';
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const sourceLabels = {
    score: 'Bach · BWV 846',
    tone: 'Test tone',
    silence: 'Silence',
    mic: 'Microphone',
    file: 'Local audio',
    spectrum: 'Spectrum',
};
export function paint(input) {
    input.style.setProperty(
        '--v',
        pct((+input.value - Number(input.min)) / (+input.max - Number(input.min))),
    );
}
const button = (id, label, style = '') =>
    '<button id="' + id + '" class="' + style + '">' + label + '</button>';
const link = (id, label) => '<button data-panel="' + id + '" class="action">' + label + '</button>';
const choice = (k, i, label, active = false) =>
    '<button class="choice" data-' +
    k +
    '="' +
    i +
    '" aria-current="' +
    active +
    '">' +
    label +
    '</button>';
const select = (k, label, opts, value) =>
    '<label class="pair">' +
    label +
    '<select id="' +
    k +
    '">' +
    opts
        .map((item) => {
            let [v, s] = Array.isArray(item) ? item : [item, cap(item)];
            return (
                '<option value="' + v + '" ' + (value == v ? 'selected' : '') + '>' + s + '</option>'
            );
        })
        .join('') +
    '</select></label>';
const toggle = (k, label, v) =>
    '<label class="pair">' +
    label +
    '<input type="checkbox" id="' +
    k +
    '" ' +
    (v ? 'checked' : '') +
    '></label>';
function range(k, label, lo, hi, step, value) {
    return (
        '<label class="range"><output id="out-' +
        k +
        '">' +
        value +
        '</output>' +
        label +
        '<input id="' +
        k +
        '" type="range" min="' +
        lo +
        '" max="' +
        hi +
        '" step="' +
        step +
        '" value="' +
        value +
        '"></label>'
    );
}
const intro = (h, p) => '<h2>' + h + '</h2><p>' + p + '</p>';
const pace = (c) =>
    select(
        'profile',
        'Fidelity',
        [
            ['interactive', 'Interactive'],
            ['high', 'High Fidelity'],
            ['cinematic', 'Cinematic'],
        ],
        c.profile,
    );
export function content(name, sim, prefs, saved, reference) {
    const c = sim.config;
    switch (name) {
        case 'studies':
            return (
                intro(
                    'Eight studies',
                    'Choose a starting point. Each scene grows from a field. Reset to watch from the first seed.',
                ) +
                demos
                    .map((d) =>
                        choice(
                            'demo',
                            d.id,
                            '<span class="num">' +
                                number(d.id + 1) +
                                '</span><span>' +
                                d.title +
                                '<small>' +
                                d.description +
                                '</small></span>',
                            sim.demo === d.id,
                        ),
                    )
                    .join('')
            );
        case 'walk':
            return (
                intro(
                    'Enter the hall',
                    'Drag to look around. Walk with WASD or use the buttons below. Arrow keys turn. Home returns here.',
                ) +
                ['threshold', 'crossing', 'chapel', 'rose', 'canopy']
                    .map((v, i) =>
                        choice(
                            'view',
                            v,
                            '<span class="num">' +
                                number(i + 1) +
                                '</span>' +
                                ['Threshold', 'Crossing', 'Side chapel', 'Rose window', 'Canopy'][i],
                        ),
                    )
                    .join('') +
                '<div class="actions">' +
                button('back', 'Step back') +
                button('forward', 'Step forward') +
                button('clean', 'Hide controls') +
                '</div>'
            );
        case 'compose':
            return (
                intro(
                    'Shape the hall',
                    'The field steers growth. A change here enters the replay timeline.',
                ) +
                select(
                    'grammar',
                    'Vault form',
                    ['vault', 'groin', 'fan', 'forest', 'shell', 'catenary'],
                    c.grammar,
                ) +
                select(
                    'material',
                    'Material',
                    [
                        ['ivory', 'Pale ceramic'],
                        ['bronze', 'Patinated bronze'],
                        ['slate', 'Polished slate'],
                    ],
                    c.material,
                ) +
                (c.source === 'score'
                    ? range('tempo', 'Score speed ×', 0.6, 1.5, 0.05, c.tempo)
                    : c.source === 'tone'
                      ? range('hz', 'Test frequency · Hz', 80, 880, 1, c.hz)
                      : '') +
                range('growth', 'Growth rate ×', 0.3, 2, 0.01, c.growth) +
                range('decay', 'Erosion in silence', 0, 1, 0.01, c.decay) +
                range('wet', 'Room reflections', 0, 1, 0.01, c.wet) +
                range('coupling', 'Field feedback', 0, 1, 0.01, c.coupling) +
                toggle('autonomous', 'Autonomous return', c.autonomous) +
                '<small>Let the room exert more influence on the next wave. The written score remains intact.</small>' +
                '<label class="pair">Seed<input type="number" min="0" max="999999" step="1" id="seed" value="' +
                c.seed +
                '"></label>' +
                '<div class="actions">' +
                button('reseed', 'Apply seed') +
                button('undo', 'Undo') +
                button('genesis', 'From seed', 'primary') +
                '</div>' +
                link('performance', 'Change source')
            );
        case 'performance':
            return (
                intro(
                    'Performance',
                    'Choose a local source to begin a new study. Start with the volume low. Pausing releases the microphone.',
                ) +
                '<h3>Built in</h3>' +
                choice('input', 'score', 'Bach · Prelude in C major') +
                choice('input', 'tone', 'Single sine · ' + c.hz + ' Hz') +
                '<p>BWV 846, adapted from Franz Kroll’s 1866 edition. The current room shapes its reflections.</p>' +
                range('gain', 'Listening level', 0, 100, 1, Math.round(prefs.volume * 100)) +
                '<h3>External input</h3><p>Analysis stays here. Only measurements enter a session. Microphone monitoring is off.</p>' +
                toggle('rights', 'I own or have permission to process and play this audio.', false) +
                '<label class="range">Local audio · 48 MiB, up to 5 min<input type="file" id="recording" accept="audio/*" disabled></label>' +
                '<div class="actions">' +
                button('mic', 'Enable microphone') +
                button('quiet', 'Let the hall decay') +
                '</div>' +
                '<small>Silence retains the current formation and applies the erosion setting. Microphone access needs browser permission.</small>' +
                '<h3>MIDI control</h3><small>CC 1 controls reflections, CC 11 growth, CC 10 phase and CC 74 damping. Note messages are ignored.</small>' +
                button('midi', prefs.midi ? 'Disconnect MIDI' : 'Connect MIDI controller', 'action')
            );
        case 'lab':
            return (
                intro(
                    'Field laboratory',
                    'Horizontal slice from entry to apse. Brightness is relative to this slice’s peak. Copper and blue mark opposite signs.',
                ) +
                select(
                    'plot',
                    'Readout',
                    [
                        'pressure',
                        'energy',
                        'node',
                        'antinode',
                        'persistence',
                        'coherence',
                        'phase',
                        'gradient',
                        'structure',
                    ],
                    prefs.plot,
                ) +
                '<div id="shapes" ' +
                (prefs.plot === 'structure' ? '' : 'hidden') +
                '>' +
                select(
                    'mode',
                    'Structural mode',
                    Array.from({ length: 9 }, (_, i) => [i, number(i + 1)]),
                    prefs.mode,
                ) +
                '<small>The dotted line is the selected eigenvector across the nine stations. Solid curves show the current response.</small></div>' +
                '<canvas class="labview" width="648" height="304" id="field" aria-label="Live field section or structural mode graph"></canvas><div id="meter"></div>' +
                range('height', 'Slice height · fraction', 0, 1, 0.02, prefs.height) +
                select(
                    'level',
                    'Field model',
                    [
                        [1, 'Analytic modes'],
                        [2, '2D wave'],
                        [3, '3D wave'],
                        [4, 'Geometry aware'],
                    ],
                    c.level,
                ) +
                select(
                    'boundary',
                    'Boundary',
                    [
                        ['reflect', 'Reflecting'],
                        ['absorb', 'Absorbing'],
                        ['fixed', 'Fixed'],
                    ],
                    c.boundary,
                ) +
                select(
                    'sources',
                    'Exciters',
                    [
                        [1, 'One'],
                        [2, 'Two'],
                    ],
                    c.sources,
                ) +
                range('phase', 'Source phase · radians', 0, 6.28, 0.01, c.phase) +
                range('damping', 'Damping', 0, 1, 0.01, c.damping) +
                '<div class="actions">' +
                button('compare', 'Compare boundaries') +
                button('undo', 'Undo') +
                '</div>' +
                '<div id="compareText" role="status"></div><details open><summary>Formation history</summary>' +
                select(
                    'bay',
                    'Bay',
                    Array.from({ length: 9 }, (_, i) => [i, number(i + 1)]),
                    prefs.bay,
                ) +
                '<div id="history"></div></details>' +
                '<small>Normalized wave energy, scaled time and a nine-station response model. Deposition is an artistic rule. No structural certification.</small>'
            );
        case 'archive':
            return (
                intro(
                    'Archive',
                    'Sessions store the seed, timeline, parameters, response and architecture. External sources replay silently from measurements.',
                ) +
                '<div class="actions">' +
                button('save', 'Hold snapshot') +
                button('load', 'Restore') +
                button('replay', 'Replay') +
                '</div>' +
                '<p id="memo">' +
                (saved
                    ? 'Held at ' + time(saved.ticks / 30) + '. Snapshot lasts until this tab closes.'
                    : 'Hold a snapshot here or load an exported session below.') +
                '</p>' +
                '<label class="range">Open session or classic spectrum.csv<input type="file" accept=".json,.csv" id="import"></label>' +
                '<h3>Export this moment</h3><div class="actions">' +
                button('session', 'Session JSON', 'primary') +
                button('obj', 'Mesh OBJ') +
                button('png', 'Still PNG') +
                '</div>' +
                '<p>OBJ preserves the generated architecture in metres. The staging floor, lighting and sound are separate. PNG captures a clean view.</p>' +
                '<h3>Comparison</h3>' +
                button('pin', reference ? 'Update reference' : 'Pin this hall', 'action') +
                '<div id="difference"></div>' +
                '<p>Pin a hall and change studies to compare growth, resonance and reverberation.</p>'
            );
        case 'help':
            return (
                intro(
                    'Inside Cantus',
                    'Play continues the selected study. The circular arrow returns to genesis. Open the study number to choose another hall.',
                ) +
                '<p><strong>W A S D</strong> walk · <strong>Arrows</strong> look · <strong>Space</strong> play or pause · <strong>H</strong> hide controls · <strong>Home</strong> return to the nave · <strong>Esc</strong> close panel.</p>' +
                pace(c) +
                toggle('calm', 'Reduce motion', prefs.calm) +
                toggle('steady', 'Steady lighting', prefs.steady) +
                '<p>Steady lighting suppresses sound-driven highlights and softens shafts. Reduced motion disables vibration and slows walking. The architecture still grows while playing.</p>' +
                range('gain', 'Listening level', 0, 100, 1, Math.round(prefs.volume * 100)) +
                '<p>Begin quietly. Volume limits the signal here. Device loudness also depends on system and headphone settings.</p>' +
                link('walk', 'Choose a viewpoint') +
                link('studies', 'Browse studies') +
                '<h3>About the model</h3><p>Sound excites an evolving grid. Persistent regions favor branches, and growing supports change the next wave and the stereo room. These are reduced, artistic models.</p><small>Cantus · Resonant Architecture · 1.0 RC 1</small>'
            );
    }
}
const meter = (k, v) => '<div class="meter"><span>' + k + '</span><span>' + v + '</span></div>';
export function diagnostic(sim, prefs, stats, fps, tris) {
    const field = $('field');
    if (!field) return;
    const cx = field.getContext('2d'),
        w = field.width,
        h = field.height;
    const { plot, height } = prefs;
    cx.fillStyle = '#081419';
    cx.fillRect(0, 0, w, h);
    if (plot === 'structure') {
        const plotLine = (read, color) => {
            cx.beginPath();
            cx.strokeStyle = color;
            cx.lineWidth = 3;
            for (let i = 0; i < 9; i++) cx.lineTo(36 + 72 * i, h / 2 - read(i) * 127);
            cx.stroke();
        };
        plotLine(() => 0, '#324348');
        plotLine((i) => sim.forces[i], '#8ea9af');
        const shape = sim.structure.modeShape(prefs.mode);
        cx.setLineDash([6, 7]);
        plotLine((i) => shape[i] * 1.55, '#d4a9ee');
        cx.setLineDash([]);
        plotLine((i) => clamp(sim.states[i].q * 6, -0.95, 0.95), '#ffca70');
        plotLine((i) => clamp(sim.states[i].stress * 6, 0, 0.95), '#7de4d6');
        cx.font = '21px Segoe UI';
        cx.fillStyle = '#cdd7d7';
        cx.fillText('Gray force   /   Gold motion ×6   /   Mint strain proxy ×6', 22, h - 15);
    } else {
        const n = sim.field.n,
            values = sim.field.slice(height);
        const numbers = values.map((s) =>
            plot === 'gradient'
                ? Math.hypot(...s.gradient)
                : plot === 'phase'
                  ? (s.phase / Math.PI) * Math.sqrt(s.energy)
                  : s[plot],
        );
        const peak = Math.max(1e-5, ...numbers.map(Math.abs));
        const b = document.createElement('canvas');
        b.width = b.height = n;
        const ctx = b.getContext('2d'),
            data = ctx.createImageData(n, n);
        for (let i = 0; i < n * n; i++) {
            const x = numbers[i];
            const v = clamp(Math.pow(Math.abs(x) / peak, 0.53));
            const rgb = x < 0 ? [88, 187, 228] : [254, 203, 122];
            const p = 4 * ((i % n) * n + Math.floor(i / n));
            data.data[p] = 9 + v * rgb[0];
            data.data[p + 1] = 24 + v * rgb[1];
            data.data[p + 2] = 31 + v * rgb[2];
            data.data[p + 3] = 255;
        }
        ctx.putImageData(data, 0, 0);
        cx.drawImage(b, 0, 0, w, h);
        cx.fillStyle = '#07191c55';
        cx.fillRect((w * prefs.bay) / 9, 0, w / 9, h);
        cx.strokeStyle = '#ffffff73';
        cx.lineWidth = 2;
        cx.strokeRect((w * prefs.bay) / 9, 1, w / 9, h - 2);
    }
    const b = sim.hall.bays[prefs.bay],
        f = sim.f;
    const mode = sim.field.modes.reduce((a, b) =>
        Math.abs(a.contribution) > Math.abs(b.contribution) ? a : b,
    );
    $('meter').innerHTML =
        meter('Pitch estimate · confidence', Math.round(f.fundamental) + ' Hz · ' + pct(f.confidence)) +
        meter('Coherence · flux · entropy', [f.coherence, f.flux, f.entropy].map(pct).join(' · ')) +
        meter(
            'Strongest mode · mean energy',
            mode.indices.join('·') + ' / ' + sim.field.metrics.meanEnergy.toExponential(2),
        ) +
        meter('Room decay · pan', stats.rt60.toFixed(2) + ' s · ' + stats.pan.toFixed(2)) +
        meter(
            'Bay ' + number(b.id + 1) + ' · stock · stress proxy',
            pct(b.growth) + ' · ' + pct(b.stress),
        ) +
        (plot === 'structure'
            ? meter(
                  'Mode ' + number(prefs.mode + 1) + ' · frequency',
                  sim.structure.modes[prefs.mode].frequency.toFixed(2) + ' Hz',
              )
            : '') +
        meter(
            'Field · triangles · render',
            sim.field.n +
                '² slice · ' +
                Math.round(tris / 1000) +
                'k · ' +
                (fps === null ? 'paused' : fps + ' fps'),
        );
    $('history').innerHTML =
        meter('Connected bays', b.connections.map((v) => number(v + 1)).join(', ') || 'None yet') +
        meter('Left · crown · right mass', b.branches.map((a) => pct(a.mass)).join(' · ')) +
        '<small>Flanking branches favor strong oscillation. The crown favors persistent quiet nodes inside an active field.</small>' +
        '<ol>' +
        sim.hall.events
            .filter((e) => e.bay === b.id)
            .slice(-7)
            .reverse()
            .map(
                (e) =>
                    '<li>' +
                    time(e.time) +
                    ' · ' +
                    cap(e.rule) +
                    ' · ' +
                    (e.resonance != null
                        ? (e.frequency ? Math.round(e.frequency) + ' Hz · ' : '') +
                          'resonance ' +
                          pct(e.resonance)
                        : 'bay ' + number(e.connection + 1)) +
                    '</li>',
            )
            .join('') +
        '</ol>';
}
