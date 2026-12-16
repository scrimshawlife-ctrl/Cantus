import { bands, materials } from './catalog.mjs';
import { matchedRecord } from './decay.mjs';
import { surveys } from './surveys.mjs';
import localStudy from '../../docs/validation/local.json' with { type: 'json' };
import { linearity } from './linearity.mjs';
import decay from '../../docs/validation/decay.json' with { type: 'json' };
import records from '../../docs/validation/surveys.json' with { type: 'json' };
import { mapPairs } from './probes.mjs';
import first from '../../docs/validation/eindhoven.json' with { type: 'json' };
import second from '../../docs/validation/offset.json' with { type: 'json' };
import { microphones } from './york.mjs';
import {
    blurb,
    btn,
    check,
    heading,
    mainButton,
    num,
    refs,
    row,
    sel,
    slider,
    upload,
} from './panel-controls.mjs';

function yorkMic(c, pose) {
    // Centre and York R02 share a floor location but have different ear heights.
    return c.id === 'york' && c.mode === 'reference'
        ? microphones.findIndex((m) => pose.x === m.x && pose.y === m.y && pose.z === m.z)
        : -1;
}

function listener(c, positions, mic) {
    return mic < 0
        ? sel('station', 'Listener', c.station, positions)
        : sel('station', 'Listener', -1, [
              [-1, microphones[mic].name + ' · 1.2 m', true],
              ...positions,
          ]);
}

export function walkPanel(s, p, positions) {
    const { c, pose } = s;
    return (
        listener(c, positions, yorkMic(c, pose)) +
        sel('source', 'Source', c.source, positions) +
        '<canvas id="aLargePlan" width="640" height="388" role="img" aria-label="Walkable plan. Select a point to move the listener."></canvas>' +
        blurb(
            'Select a clear point on the plan. Gold marks the source. The arrow shows your direction.',
        ) +
        row(btn('left', 'Turn left'), btn('forward', 'Forward'), btn('right', 'Turn right')) +
        row(btn('lower', 'Look down'), btn('back', 'Back'), btn('higher', 'Look up')) +
        check('paths', 'Show reflection paths', s.paths) +
        blurb(
            'Drag to look. Walk with W A S D or the wheel. Orbit and Cutaway keep the listener in place. H hides controls. Escape restores them.',
        ) +
        blurb(p.test)
    );
}

function studyPair({ S, L, receiver, training, seat, radius, degrees, location, distance }, i) {
    if (seat) return `${seat} · ${radius} m · ${degrees}°`;
    if (location) return `F2 · ${location} · diagram`;
    if (receiver) return `R${receiver} · ${training ? 'development' : 'withheld'} · ${distance} m`;
    return `${i + 1} · ${Math.hypot(...L.map((v, j) => v - S[j])).toFixed(1)} m · ear ${L[1]} m`;
}

function studyPairs(c, g, study) {
    if (study?.mode !== c.mode) return '';
    const pairs = g.outside && c.campaign !== 'patras' ? mapPairs(c.campaign) : study.pairs;
    if (!pairs) return '';
    return sel('probe', 'Study pair', c.probe, [
        [-1, 'Use stations'],
        ...pairs.map((pair, i) => [i, studyPair(pair, i)]),
    ]);
}

function listeningControls(s, positions, studyButton) {
    const { c, g, pose } = s;
    const mic = yorkMic(c, pose);
    const atProbe = g.probe && g.probe.L.every((v, i) => v === [pose.x, pose.y, pose.z][i]);
    const study = records[c.id];
    return (
        (g.probe
            ? sel('station', 'Listener', -1, [
                  [-1, atProbe ? 'Study receiver' : 'Free position'],
                  ...positions,
              ])
            : listener(c, positions, mic)) +
        sel(
            'source',
            'Emitter',
            g.probe ? -1 : c.source,
            g.probe ? [[-1, 'Study source'], ...positions] : positions,
        ) +
        (g.outside && c.mode === 'reference'
            ? sel('campaign', 'Study source', c.campaign, [
                  ['patras', 'Patras · monitor'],
                  ['s1', 'Eindhoven · S1 centre'],
                  ['s2', 'Eindhoven · S2 offset'],
              ])
            : '') +
        (g.outside
            ? sel('sampling', 'Ray sampling', c.sampling, [
                  ['single', 'Single launch'],
                  ['pooled', 'Four launches · slower'],
                  ['aperture', 'Adaptive footprint · four launches'],
                  ...(c.outdoor === 'transport'
                      ? [
                            ['finite', 'Three centres · finite returns'],
                            ['ensemble', 'Three centres · combined'],
                            ['edges', 'Three centres · edge scattering'],
                            ['directional', 'Three centres · lateral only'],
                        ]
                      : []),
                  ['dense', 'Dense check · twice the rays'],
                  ...(g.probe?.seat
                      ? [['calibrated', 'Map calibration · restore study conditions']]
                      : []),
              ])
            : '') +
        studyPairs(c, g, study) +
        (g.probe
            ? blurb(
                  g.probe.receiver
                      ? `R${g.probe.receiver} · ${g.probe.degrees}° · published C80 ${num(study.monitor.rows[c.probe].observed)} dB. Ear height is assumed 1.2 m above the tread. Walking retains S1.`
                      : 'Simulated coordinates. Choose a station to return to the standard positions. Walking keeps the study source.',
              )
            : '') +
        studyButton +
        (c.id === 'york' && c.mode === 'reference'
            ? sel('survey', 'York microphone', mic, [
                  [-1, 'Select a position', true],
                  ...microphones.map((m, i) => [i, m.name]),
              ]) + blurb('Approximate locations from Figure 1 at 1.2 m. East side is S1. Centre is S2.')
            : '') +
        check('paths', 'Show sound paths', s.paths) +
        '<div id="aStats"></div>' +
        row(btn('walk', 'Move listener'), btn('source', 'Source settings'))
    );
}

function waveCheck(s) {
    const { reference } = s;
    return (
        heading('Low-frequency wave check') +
        blurb(
            'Solve the current room twice with a 3D pressure grid. Hold your position during the calculation.',
        ) +
        check('deep', 'Fine grid · longer calculation', s.deep) +
        row(mainButton('wave', s.task === 'wave' ? 'Solving…' : 'Run wave check')) +
        (reference
            ? blurb(
                  `${reference.coarse.N.toLocaleString('en-US')} → ${reference.fine.N.toLocaleString('en-US')} cells. Fine spacing ${num(reference.fine.dx)} m. Common band to ${num(reference.overlap, 1)} Hz. Spectral similarity ${num(reference.agreement, 3)}. Fine-grid peaks ${
                      reference.fine.peaks
                          .slice(0, 4)
                          .map((a) => num(a[0], 1))
                          .join(', ') || 'unresolved'
                  } Hz.`,
              ) +
              blurb(
                  'Ray check · ' +
                      reference.ray.count +
                      ' rays. At 500 Hz, ' +
                      num(reference.ray.escaped[2] * 100, 1) +
                      '% escaped and ' +
                      num(reference.ray.loss[2] * 100, 1) +
                      '% was absorbed within nine hits.',
              ) +
              (reference.qualified && reference.overlap >= 24
                  ? check('hybrid', 'Blend resolved low band into playback', s.hybrid)
                  : blurb(
                        'No blend. Grid agreement, usable bandwidth or receiver separation is insufficient.',
                    ))
            : '')
    );
}

function comparison({ c, g, measured, fit }) {
    const ref = measured || matchedRecord(c);
    return (
        heading('Measured comparison') +
        (c.id === 'york' && c.mode === 'reference'
            ? mainButton('york', 'Use York 2019 research profile') +
              blurb(
                  'Eight measured pairs used for fitting. Across ten further pairs, median errors were 1.42% for T30, 3.48% for EDT and 0.61 dB for C80 at 500 Hz–2 kHz. Worst C80 error 3.73 dB. Development test at full room return.',
              ) +
              blurb(
                  '<a href="https://zenodo.org/records/4040994" target="_blank" rel="noopener noreferrer">Álvarez-Morales, Lopez &amp; Álvarez-Corbacho</a> · fitted parameters from a CC BY-NC-SA 4.0 research dataset.',
              )
            : '') +
        (ref
            ? blurb(ref.source) +
              blurb('Measured T30 in seconds · ' + ref.t30.map((x) => num(x)).join(' / '))
            : blurb(
                  'No pose-specific reference. Import a room impulse for this position or inspect the published observations in Survey comparison.',
              )) +
        (fit
            ? blurb(
                  (fit.kind === 'spectrum'
                      ? 'Study mean · ' + fit.metric.toUpperCase() + ' (s) · '
                      : fit.kind === 'curve'
                        ? 'Historical graph · T30 proxy (s) · '
                        : fit.kind === 'survey'
                          ? 'Profile mean · ' + surveys[c.id].metric.toUpperCase() + ' (s) · '
                          : 'Fitted at the calibration point · ') +
                      fit.after.map((x) => num(x)).join(' / '),
              ) +
              blurb(
                  fit.kind === 'spectrum'
                      ? c.id === 'rome'
                          ? 'Historical spectrum active. The 4 kHz graph value was excluded.'
                          : 'Cave spectrum active. Each band was estimated using the others and two adjacent bands.'
                      : fit.kind === 'curve'
                        ? '250 Hz and 2 kHz anchored to a secondary graph. No microphone-specific calibration.'
                        : fit.kind === 'survey'
                          ? 'Two-band profile applied. The live result depends on position.'
                          : fit.kind === 'york-training'
                            ? 'York S1 training profile. The table compares the current prediction with published whole-room averages.'
                            : 'In-sample fit. Further positions are predictions.',
              ) +
              btn('unfit', 'Clear fit')
            : ref && !g.outside
              ? mainButton('fit', 'Fit absorption to decay')
              : '') +
        (c.id === 'hampi' && c.mode !== 'survey'
            ? blurb(
                  'Published Hampi averages have a different measurement footprint. The open pavilion is excluded from automatic fitting.',
              )
            : '') +
        upload('ir', 'Load local room impulse · mono WAV', '.wav,audio/wav') +
        (measured
            ? row(btn('measured', 'Measured / simulated'), btn('forget', 'Clear measurement')) +
              blurb(
                  'Measured playback is available only at the imported position and room state. Loading a second position preserves the first fit for testing.',
              )
            : '') +
        blurb(
            'Use only impulse responses you can process locally. No audio is saved with a project. Published averages are calibration targets. They do not establish accuracy at a listener.',
        )
    );
}

function materialsPanel({ g, c }, p) {
    return (
        heading('Air & materials') +
        (localStudy.air[c.id]
            ? sel('airModel', 'Air loss within each octave', c.airModel, [
                  [
                      'reference',
                      c.id === 'rome' ? 'Study · 12 log samples' : 'Study · centre frequency',
                  ],
                  ['pink', '48 samples · equal per octave'],
                  ['white', '48 samples · equal per Hz'],
                  ['falling', '48 samples · falling spectrum'],
              ]) +
              blurb(
                  'This changes how air attenuates frequencies within each band. Total input per band is unchanged. Changing this option clears the fitted profile.',
              )
            : '') +
        (c.id === 'rome'
            ? slider('visitors', 'Visitor coverage', c.visitors, 0, 1, 0.05, '') +
              blurb(
                  '0 means an empty floor. 1 uses the published tourist scenario over the whole marble floor. Coverage is an area fraction. Changes clear fitted profiles.',
              ) +
              sel('recess', 'Niche surface area', c.recess, [
                  ['effective', '2012 model allowance'],
                  ['mesh', 'Rendered surfaces'],
              ])
            : '') +
        (c.id === 'kanheri'
            ? sel('stupa', 'Stupa height', c.stupa, [
                  ['low', '4.9 m · Kail account'],
                  ['tall', '6.7 m · ASI account'],
              ])
            : '') +
        slider('temp', 'Temperature', c.temp, 0, 40, 1, ' °C') +
        slider('rh', 'Relative humidity', c.rh, 10, 95, 1, ' %') +
        slider('absorption', 'Absorption multiplier', c.absorption, 0.3, 4, 0.05, ' ×') +
        blurb(
            'Effective absorption at 125 / 250 / 500 / 1k / 2k / 4k Hz before fitting. Nominal values for individual materials.',
        ) +
        Array.from(new Set(g.faces.map((f) => f.m)))
            .map((m) => blurb(materials[m].name + ' · ' + materials[m].alpha.join(' / ')))
            .join('') +
        blurb(refs(p))
    );
}

export function physicsPanel(s, p, positions, studyButton) {
    return (
        listeningControls(s, positions, studyButton) +
        waveCheck(s) +
        comparison(s) +
        materialsPanel(s, p)
    );
}

function seatReading(c, s, atProbe) {
    const revised = localStudy.epidaurus[c.campaign].rows[c.probe].t20;
    const prediction = decay.epidaurus[c.campaign].rows[c.probe];
    const m = (c.campaign === 's2' ? second : first).records[c.probe];
    const avg = (k) => {
        const a = s.solution.response.slice(2, 4).map((q) => q[k]);
        return a.every(Number.isFinite) ? (a[0] + a[1]) / 2 : null;
    };
    return (
        heading('Point ' + (c.probe + 1) + ' · ' + c.campaign.toUpperCase()) +
        blurb(`Map estimate · C80 ${num(m.c80)} dB · T20 ${num(m.t20)} s`) +
        blurb(
            `${atProbe ? 'Live model' : 'After walking'} · C80 ${num(avg('c80'))} dB · T20 ${num(avg('t20'))} s. Both average 500 Hz and 1 kHz. The map stays fixed.`,
        ) +
        blurb(
            `Study T20 · Four launches ${num(revised.pooled)} s · Adaptive ${num(revised.aperture)} s. Browse the ten largest absolute errors for each method. The first two buttons keep calibration if selected. Next raw outlier uses the selected three-centre model or starts the combined model.`,
        ) +
        row(btn('previous-miss', 'Next RC5 outlier'), btn('largest-miss', 'Next adaptive outlier')) +
        row(btn('edge-miss', 'Next raw outlier'), btn('calibrated-miss', 'Next calibrated outlier')) +
        blurb(
            `At the marked seat · simulated ring trend ${num(prediction.radial)} s. Neighbour estimate with this sector withheld ${num(prediction.sector)} s. These reference values stay fixed and do not shape playback.`,
        )
    );
}

export function metrics(s) {
    const { g, solution: r } = s,
        fit = r.calibration,
        ref = s.measured || matchedRecord(g.c);
    return (
        (g.threeCentres
            ? blurb(
                  g.c.sampling === 'finite'
                      ? 'Uncalibrated · finite returns. Some early mirrors are omitted.'
                      : g.c.sampling === 'ensemble'
                        ? 'Uncalibrated · combined energy from both three-centre models.'
                        : g.edgeSpread
                          ? 'Uncalibrated · three centres and secondary edge scattering.'
                          : 'Uncalibrated · lateral scattering. Long returns can overstate decay near the wings.',
              )
            : '') +
        (g.probe?.seat
            ? seatReading(
                  g.c,
                  s,
                  g.probe.L.every((v, i) => v === r.L[i]),
              )
            : '') +
        (fit
            ? blurb(
                  `Map calibration active · raw T20 ${num(fit.raw, 3)} s → ${num(fit.time, 3)} s. Donor radii ${fit.radii.join(' and ')} m. The target ring and its neighbors are excluded. The model preserves C80. Walking away restores the raw response.`,
              )
            : g.c.sampling === 'calibrated'
              ? blurb('Map calibration inactive. Using the adaptive model at this position.')
              : '') +
        blurb(
            g.cells[r.a].name +
                ' → ' +
                g.cells[r.b].name +
                ' · ' +
                num(r.route.direct, 1) +
                ' m. ' +
                (r.route.visible ? 'Direct line open.' : 'Direct sound blocked.') +
                ' ' +
                r.route.events.length +
                ' arrivals. ' +
                num(r.route.speed, 1) +
                ' m/s.',
        ) +
        `<table><caption>Predicted decay and clarity</caption><thead><tr><th>Hz</th><th>T30 s</th><th>EDT s</th><th>C80 dB</th>${ref ? '<th>ΔT s</th>' : ''}</tr></thead><tbody>${r.response.map((q, i) => `<tr><th>${bands[i]}</th><td>${num(q.t30)}</td><td>${num(q.edt)}</td><td>${num(q.c80, 1)}</td>${ref ? '<td>' + num(ref.t30[i] && q.t30 ? q.t30 - ref.t30[i] : null) + '</td>' : ''}</tr>`).join('')}</tbody></table>` +
        (r.openAir
            ? blurb(
                  'T20 slope check · ' +
                      [2, 3]
                          .map((i) => {
                              const q = linearity(r.response[i]);
                              return (
                                  bands[i] + ' Hz ' + num(r.response[i].t20) + ' s (' + q.status + ')'
                              );
                          })
                          .join(' · ') +
                      '. Irregular decay can give a misleading time. A partial check lacks T30.',
              )
            : '') +
        blurb(
            (ref
                ? 'ΔT is prediction minus ' +
                  (s.measured ? 'the local measurement. ' : 'a published spatial average. ')
                : '') +
                (r.openAir ? 'Open air · favor arrival times and clarity over global decay. ' : '') +
                'A dash marks an unresolved fit. Band estimates use full room return. ' +
                (s.rawMode
                    ? 'Measured mono response.'
                    : s.hybrid
                      ? 'Wave blend active.'
                      : 'Simulated stereo.'),
        ) +
        '<div class="aStrip">' +
        r.route.events
            .slice(0, 4)
            .map((e) => '<span>' + e.type + ' · ' + num(1000 * e.delay, 1) + ' ms</span>')
            .join('') +
        '</div>'
    );
}
