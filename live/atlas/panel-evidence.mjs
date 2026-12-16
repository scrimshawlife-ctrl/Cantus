import { bands } from './catalog.mjs';
import { surveys } from './surveys.mjs';
import finite from '../../docs/validation/finite.json' with { type: 'json' };
import risers from '../../docs/validation/ensemble.json' with { type: 'json' };
import localStudy from '../../docs/validation/local.json' with { type: 'json' };
import ambient from '../../docs/validation/pantheon-ambient.json' with { type: 'json' };
import decay from '../../docs/validation/decay.json' with { type: 'json' };
import records from '../../docs/validation/surveys.json' with { type: 'json' };
import { blurb, btn, heading, mainButton, num, refs, row } from './panel-controls.mjs';

function grid(label, values) {
    return `<table class="aSurvey"><caption>${label}</caption><thead><tr><th>Quantity</th><th>Source</th><th>Model</th></tr></thead><tbody>${values.map((v) => `<tr><td>${v.label} · ${v.unit}<small>${v.role || ''}</small></td><td>${num(v.observed)}</td><td>${num(v.predicted)}</td></tr>`).join('')}</tbody></table>`;
}

function series(d, key) {
    const unit = key === 'c80' ? 'dB' : key === 'd50' ? 'fraction' : 's';
    return `<table class="aSurvey"><caption>${key.toUpperCase()} · ${unit}</caption><thead><tr><th>Hz</th><th>Field</th><th>Raw</th>${d.fit ? '<th>Profile</th>' : ''}<th>Δ</th></tr></thead><tbody>${d.series[
        key
    ]
        .map((v) => {
            const x = d.fit ? v.profile : v.raw;
            const err = x !== null && v.observed !== null ? x - v.observed : null;
            return `<tr><td>${v.hz}${v.role === 'fit' ? ' *' : ''}</td><td>${num(v.observed)}</td><td>${num(v.raw)}</td>${d.fit ? '<td>' + num(x) + '</td>' : ''}<td>${num(err)}</td></tr>`;
        })
        .join('')}</tbody></table>`;
}

function theatreEvidence(d) {
    const theatre = localStudy.epidaurus;
    return (
        heading('Uncalibrated · finite returns') +
        blurb(
            `The model limits long trains of reflections and counts only confirmed early mirror paths. Mean T20 error is ${num(finite.s1.t20.after.mae, 3)} s for S1 and ${num(finite.s2.t20.after.mae, 3)} s for S2. The largest errors fell, but S1 mean absolute error rose. The four reserved T30 readings were overpredicted.`,
        ) +
        row(mainButton('finite-map', 'Explore finite returns')) +
        heading('Earlier three-centre models') +
        blurb(
            `The side sections follow wider arcs. Vertical seat faces send part of the reflection sideways. The edge model spreads some of that energy at later impacts. The combined model averages the two energy responses. All three calculations run without measured decay times.`,
        ) +
        row(mainButton('edge-map', 'Explore uncalibrated decay')) +
        blurb(
            `Average T20 error · S1 ${num(risers.s1.t20.after.mae, 3)} s and S2 ${num(risers.s2.t20.after.mae, 3)} s. S1 still runs short by 0.080 s on average. The largest S2 error rose to 0.584 s. In the balloon survey the earlier adaptive option was more accurate.`,
        ) +
        heading('Offset source · earlier model') +
        blurb(
            `Adaptive sampling spreads late reflections over a finite area. On ${theatre.s2.t20.paired.aperture.n} comparable S2 seats it lowers T20 error from ${num(theatre.s2.t20.paired.pooled.mae, 3)} to ${num(theatre.s2.t20.paired.aperture.mae, 3)} s. Worst error falls from ${num(theatre.s2.t20.paired.pooled.worst)} to ${num(theatre.s2.t20.paired.aperture.worst)} s.`,
        ) +
        blurb(
            `Only ${theatre.s2.quality.straight.n} of 228 S2 points pass both straightness checks in both bands. Sharp echoes can skew the decay slope. Use the outlier buttons to compare individual seats.`,
        ) +
        blurb(
            `At three separate June receivers, T30 error fell from ${num(theatre.june.common.pooled.mae, 3)} s to ${num(theatre.june.common.aperture.mae, 3)} s. The older method did better for another central source. See the field report for both tests.`,
        ) +
        row(mainButton('offset-map', 'Explore the S2 map')) +
        row(btn('calibrated-map', 'Compare calibrated decay')) +
        blurb(
            'Map calibration uses more distant rings on the same bearing. It changes the late 500 Hz and 1 kHz response at study positions only. On 454 readable points, 390 improved and 64 worsened. At the documented 5 m offset in a separate balloon survey, transferring the correction raised mean absolute T30 error from 0.061 to 0.542 s.',
        ) +
        blurb(
            'S1 and S2 use the Eindhoven setup at 14 °C and 86% humidity. The model splits energy at the tier edges. Sampling and source geometry still affect individual seats.',
        ) +
        heading('Patras · monitor sensitivity') +
        blurb(
            `An assumed directional monitor gave ${num(d.monitor.scores.monitor.mae)} dB mean C80 error on the previous six test seats. Omnidirectional error was ${num(d.monitor.scores.omni.mae)} dB. The monitor axis is inferred separately for each position. This comparison is retrospective.`,
        ) +
        row(mainButton('survey-load', 'Visit the Patras receivers')) +
        grid(
            'Patras · C80 at 500 Hz to 2 kHz',
            d.monitor.rows.map((r) => ({
                label: 'R' + r.receiver,
                unit: 'dB',
                observed: r.observed,
                predicted: r.monitor,
                role: r.training ? 'development' : 'previous test',
            })),
        ) +
        blurb(
            'The old gain correction remains disabled. The field report preserves the earlier experiment.',
        )
    );
}

function decayEvidence(id, study) {
    return (
        heading(id === 'rome' ? 'Predict 4 kHz' : 'Predict each missing octave') +
        (id === 'rome'
            ? blurb(
                  `Fitting 250 Hz through 2 kHz predicts ${num(study.predicted)} s at 4 kHz. Curve B reads roughly 6.8 s. The earlier two-band estimate gave ${num(study.old)} s. Changing the four readings by ±0.3 s gives a range of ${num(study.corners.low)} to ${num(study.corners.high)} s.`,
              ) +
              blurb(
                  'A frequency-dependent decay rate describes this curve. It cannot identify the room climate or a unique wall treatment. 125 Hz is extrapolated for a continuous low-frequency response.',
              )
            : blurb(
                  `T10 mean error with each band withheld fell from ${num(study.old, 3)} to ${num(study.six.mae, 3)} s. Including 63 Hz and 8 kHz gives ${num(study.mae, 3)} s. All four channels come from one recorder. The sixteen listener locations are hypotheses.`,
              )) +
        (id === 'rome'
            ? blurb(
                  `Two independent crowd recordings had maximum 4 kHz contrasts of ${num(ambient[0].bands[5].maxContrastDb)} and ${num(ambient[1].bands[5].maxContrastDb)} dB. Neither supplies an isolated decay measurement. An additional account quotes empty and occupied times without a traceable measurement series. Those values are excluded.`,
              )
            : blurb(
                  `Withholding one capsule and one frequency together gives ${num(localStudy.kanheri.all.extended.mae, 3)} s error on 24 estimates. All are from the same recorder. The ten band means reproduce the study’s 4.538 s T10, including the two reported channels at 31.5 Hz.`,
              )) +
        row(mainButton('spectrum-fit', 'Apply decay profile'), btn('survey-load', 'Materials only')) +
        blurb(
            'Both choices reset the weather and geometry. The profile adjusts the late return. The table shows the mean over study positions.',
        ) +
        grid(
            id === 'rome' ? 'Historical curve · T30 proxy' : 'Cave 3 · T10',
            bands.flatMap((hz, i) =>
                study.fit.target[i] === null
                    ? []
                    : [
                          {
                              label: hz + ' Hz',
                              unit: 's',
                              observed:
                                  id === 'rome' ? study.observed[i] : study.expanded.rows[i].observed,
                              predicted: study.fit.after[i],
                              role:
                                  id === 'rome' && i < 5
                                      ? i
                                          ? 'training'
                                          : 'extrapolated'
                                      : 'withheld band',
                          },
                      ],
            ),
        ) +
        (id === 'rome' ? row(btn('curve-fit', 'Earlier two-band estimate')) : '')
    );
}

function spectralEvidence(d, study) {
    return (
        heading(study?.fit ? 'Earlier loss model' : 'Withhold one frequency') +
        blurb(
            `The late-loss trend could predict ${d.spectral.n} of ${d.spectral.folds.length} bands from other bands. Mean absolute error was ${num(d.spectral.rawMae)} s raw and ${num(d.spectral.mae)} s on that subset. This tests frequency dependence only.`,
        ) +
        grid(
            'Exploratory decay · no profile applied',
            d.spectral.folds.map((f) => ({
                label: f.hz + ' Hz',
                unit: 's',
                observed: f.observed,
                predicted: f.predicted,
                role: f.predicted === null ? 'insufficient data' : 'withheld band',
            })),
        )
    );
}

function scenarios(d) {
    return (
        heading('What changes the result?') +
        `<table class="aSurvey"><caption>Simulated at 500 Hz</caption><thead><tr><th>Case</th><th>T20 · s</th><th>C80 · dB</th></tr></thead><tbody>${d.scenarios.map((r) => `<tr><td>${r.label}<small>${r.t20.valid} / ${d.pairs.length} T20</small></td><td>${num(r.t20.mean)}</td><td>${num(r.c80.mean)}</td></tr>`).join('')}</tbody></table>` +
        blurb(
            'Means include only resolved pairs. The loss cases vary surface absorption by 20%. A sealed chamber can lose all paths to the other rooms.',
        ) +
        heading('Stored energy · 500 Hz') +
        blurb(
            `Across ${d.residence.rows.length} source locations the diffuse model retains energy for ${num(d.residence.diffuse, 3)} s on average. Ray tracing gives ${num(d.residence.short, 3)}–${num(d.residence.long, 3)} s depending on where escaping rays stop. This checks two models against each other.`,
        ) +
        row(mainButton('survey-load', 'Explore simulated pairs'))
    );
}

export function surveyPanel(c) {
    const d = records[c.id],
        info = surveys[c.id];
    const lead = info.mode === 'survey' ? 'Survey interior' : 'Reference plan';
    const measured = d.series?.[info.metric];
    const study = decay[c.id];
    const actions = row(btn('physics', 'Acoustics'), btn('survey-export', 'Data · JSON'));
    return (
        `<div class="aKicker">${info.category}</div><h3>${info.scope}</h3>` +
        blurb(
            'Fixed comparison · ' +
                lead +
                '. ' +
                (d.pairs ? d.pairs.length + ' simulated pairs. ' : '') +
                'These results stay fixed as you move or edit.',
        ) +
        (d.mode !== c.mode ? row(mainButton('survey-load', 'Open ' + lead.toLowerCase())) : '') +
        (measured
            ? series(d, info.metric) +
              blurb(
                  (d.fit ? '* Fit at 250 and 2000 Hz. Δ is profile' : 'Δ is raw model') +
                      ' minus field. A dash means unavailable.',
              )
            : '') +
        (d.fit
            ? blurb(
                  `Mean absolute error on the other bands changed from ${num(d.rawMae)} to ${num(d.profileMae)} s. Same campaign. The profile changes late loss only.`,
              ) +
              row(mainButton('survey-fit', 'Load fitted profile'), btn('survey-load', 'Raw model')) +
              blurb(
                  'Both reset this building to the study geometry, 20 °C and 50% RH. The live emitter and listener are examples.',
              )
            : '') +
        (d.spatial ? theatreEvidence(d) : '') +
        (study?.fit ? decayEvidence(c.id, study) : '') +
        (d.spectral ? spectralEvidence(d, study) : '') +
        (d.check
            ? grid(
                  d.check.method ? 'Material or structural comparison' : 'Open-air observations',
                  d.check.rows,
              ) +
              blurb(
                  d.check.method ||
                      'The separate numerical grid at 14 °C and 86% RH includes only resolved T20 slopes. This subset cannot give a venue average.',
              )
            : '') +
        blurb(info.note) +
        (d.check?.marble
            ? blurb(
                  'Ancient Pentelic stone gave ultrasonic stiffness ranges of 5.55–15.45 GPa across the layers and 11.43–29.76 GPa along them. These are specimen estimates. Joint motion still dominates the uncertainty.',
              )
            : '') +
        (d.check?.proxy
            ? blurb(
                  'At the neighbouring Ramesses III temple, sandstone density was 1,500–1,870 kg/m³ and porosity 18–25%. Neither measurement determines how much airborne sound the standing columns absorb.',
              )
            : '') +
        (d.scenarios ? scenarios(d) : '') +
        (d.series
            ? Object.keys(d.series)
                  .filter((k) => k !== info.metric)
                  .map((k) => series(d, k))
                  .join('')
            : '') +
        (d.positions
            ? grid(
                  'Single-slope checks · T30 proxy',
                  d.positions.map((v) => ({ ...v, predicted: v.profile })),
              )
            : '') +
        heading('Architectural dimensions') +
        grid('Constraints and scope checks', d.geometry) +
        blurb(
            'Matching an input dimension tests the builder. It provides no independent acoustic evidence.',
        ) +
        heading('Surface absorption') +
        blurb(
            'Raw energy fractions in the six octave bands, 125–4000 Hz. Most are estimates. The site profile applies an additional late-field scale.',
        ) +
        d.finishes
            .map((f) =>
                blurb(
                    `<strong>${f.label}</strong><br>${f.alpha.map((v) => +v.toFixed(3)).join(' · ')}`,
                ),
            )
            .join('') +
        heading('Studies') +
        blurb(refs({ refs: info.sources })) +
        actions
    );
}
