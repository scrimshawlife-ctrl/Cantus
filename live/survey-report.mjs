import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { places, bands } from './atlas/catalog.mjs';
import { surveys } from './atlas/surveys.mjs';
import { dense, convergence } from './convergence.mjs';
import stability from '../docs/validation/seat-stability.json' with { type: 'json' };
import sources from '../docs/validation/decay-sources.json' with { type: 'json' };
import calibration from '../docs/validation/calibration.json' with { type: 'json' };
import balloons from '../docs/validation/balloon-predictions.json' with { type: 'json' };
import cal1 from '../docs/validation/s1-calibration.json' with { type: 'json' };
import cal2 from '../docs/validation/s2-calibration.json' with { type: 'json' };
const calibrated = { s1: cal1, s2: cal2 };
import localStudy from '../docs/validation/local.json' with { type: 'json' };
import ambient from '../docs/validation/pantheon-ambient.json' with { type: 'json' };
import arcData from '../docs/validation/arcs-predictions.json' with { type: 'json' };
import renderedDecay from '../docs/validation/decay-render.json' with { type: 'json' };
import decay from '../docs/validation/decay.json' with { type: 'json' };
import pool1 from '../docs/validation/s1-pooled.json' with { type: 'json' };
import pool2 from '../docs/validation/s2-pooled.json' with { type: 'json' };
import firstModel from '../docs/validation/s1-predictions.json' with { type: 'json' };
import secondModel from '../docs/validation/s2-predictions.json' with { type: 'json' };
import offset from '../docs/validation/offset.json' with { type: 'json' };
import external from '../docs/validation/external.json' with { type: 'json' };
import predicted from '../docs/validation/patras-predictions.json' with { type: 'json' };
import patras from '../docs/validation/patras.json' with { type: 'json' };
import checks from '../docs/validation/surveys.json' with { type: 'json' };
const num = (n, p = 2) =>
    Number.isFinite(n) ? (Math.abs(n) < 0.5 * 10 ** -p ? 0 : n).toFixed(p) : '—';
const entries = Object.entries(checks);
const ids = entries.map(([id]) => id);
const name = (id) => places.find((v) => v.id === id).site.split(' · ')[0];
const link = (id, label = name(id)) => `<a href="#${id}">${label}</a>`;
const table = (labels, rows) =>
    `<div class="scroll"><table><thead><tr>${labels.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((v, i) => (i ? `<td>${v}</td>` : `<th scope="row">${v}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
const folded = (label, body) => `<details><summary>${label}</summary>${body}</details>`;
const header = (tag, title) => `<div class="label">${tag}</div><h2>${title}</h2>`;
function plot(values) {
    const max = Math.ceil(Math.max(...values.flatMap((v) => [v.raw, v.observed, v.profile])) / 2) * 2;
    const x = (i) => 46 + i * 91,
        y = (v) => 204 - (v / max) * 181;
    const line = (key, color) => {
        let path = '',
            dots = '',
            start = true;
        for (const [i, q] of values.entries()) {
            const v = q[key];
            if (v == null) {
                start = true;
                continue;
            }
            path += (start ? 'M' : 'L') + x(i) + ' ' + y(v) + ' ';
            start = false;
            dots += `<circle cx="${x(i)}" cy="${y(v)}" r="${key === 'observed' ? 5.5 : 3.5}" fill="${key === 'observed' ? 'white' : color}" stroke="${color}" stroke-width="2"><title>${key} · ${q.hz} Hz · ${num(v)} s</title></circle>`;
        }
        return `<path d="${path}" stroke="${color}" fill="none" stroke-width="2.7" ${key === 'raw' ? 'stroke-dasharray="6 5"' : ''}/>${dots}`;
    };
    return `<svg viewBox="0 0 550 243" role="img" aria-label="Octave-band decay in seconds. The table gives exact values.">${[0, 0.25, 0.5, 0.75, 1].map((v) => `<path d="M44 ${y(max * v)}H508" stroke="#d6ded7"/><text x="34" y="${y(max * v) + 5}" text-anchor="end">${+num(max * v, 1)}</text>`).join('')}${bands.map((v, i) => `<text x="${x(i)}" y="227" text-anchor="middle">${v}</text>`).join('')}${line('raw', '#935e32')}${line('profile', '#007969')}${line('observed', '#162f3c')}</svg>`;
}
function bandTable(key, d) {
    const unit = key === 'c80' ? 'dB' : key === 'd50' ? 'ratio' : 's';
    return (
        `<h3>${key.toUpperCase()} · ${unit}</h3>` +
        table(
            ['Hz', 'Field', 'Raw', ...(d.fit ? ['Profile'] : []), 'Error', 'Use'],
            d.series[key].map((q) => {
                const result = d.fit ? q.profile : q.raw;
                const e = q.observed !== null && result !== null ? result - q.observed : null;
                return [
                    q.hz,
                    num(q.observed),
                    num(q.raw),
                    ...(d.fit ? [num(q.profile)] : []),
                    num(e),
                    q.role,
                ];
            }),
        )
    );
}
function performance(d) {
    const errors = [];
    const rows = d.rendered.map((r) => {
        const a = [];
        for (const ear of r.ears)
            ear.forEach((x, i) => {
                if (x > 0 && r.model[i] > 0) a.push(Math.abs(x - r.model[i]));
            });
        errors.push(...a);
        const span = r.sensitivity.map((x) => x[3]).sort((a, b) => a - b);
        return [
            r.index + 1,
            num(r.seconds),
            a.length + ' / 12',
            num(Math.max(...a)),
            span.map((x) => num(x)).join(' – '),
        ];
    });
    return folded(
        'Playback and loss sensitivity',
        `<p>At three study pairs the stereo impulse was rendered at 48 kHz with full return and no optional wave blend. The comparison uses each ear separately, six bands per ear. Errors here measure the difference from the solver at the same position. The last column shows predicted decay at 1 kHz with late loss multipliers varied by ±10%.</p>` +
            table(['Pair', 'Window, s', 'Resolved', 'Max error, s', 'Range, s'], rows),
    );
}
const comparison = (d) =>
    table(
        ['Quantity', 'Source', 'Model', 'Error', 'Basis'],
        d.map((v) => [
            v.label + ' · ' + v.unit,
            num(v.observed, 3),
            num(v.predicted, 3),
            num(v.predicted === null ? null : v.predicted - v.observed, 3),
            v.role,
        ]),
    );
const photos = await Promise.all(
    entries.map(async ([id, d]) => {
        try {
            const img = await readFile(
                'reports/atlas/' + id + (d.mode === 'survey' ? '-survey' : '') + '.jpg',
            );
            return `<img loading="lazy" alt="Cantus model of ${d.title}" src="data:image/jpeg;base64,${img.toString('base64')}">`;
        } catch (e) {
            if (e.code !== 'ENOENT') throw e;
            return '';
        }
    }),
);
// No source images are embedded. Draw inferred positions and numerical readings.
function mapPanel(metric, model) {
    const k = metric.key,
        title = (model ? 'Simulation' : 'Published map estimate') + ' · ' + metric.title;
    const colors = [
        '#392f60',
        '#414581',
        '#405f92',
        '#346e8e',
        '#2f828a',
        '#258d7e',
        '#2d9970',
        '#60ab63',
        '#84b959',
        '#b8c950',
        '#f0d064',
    ];
    const shade = (v) =>
        v === null
            ? '#bbb'
            : colors[
                  Math.min(
                      10,
                      Math.max(0, Math.floor((11 * (v - metric.min)) / (metric.max - metric.min))),
                  )
              ];
    const dots = external.rows
        .map((p, i) => {
            const x = 260 + p.L[0] * 4,
                z = 253 + p.L[2] * 4;
            const val = model ? p.raw[k] : p[k];
            const label = `Point ${i + 1} · ${p.radius} m · ${p.degrees}° · read ${num(p[k])} · raw ${num(p.raw[k])}`;
            return `<circle class="seat" data-seat="${i}" cx="${num(x, 1)}" cy="${num(z, 1)}" r="4.6" fill="${shade(val)}"><title>${label}</title></circle>`;
        })
        .join('');
    return `<div><h3>${title}</h3><svg role="img" aria-label="${title}. Readings for all locations follow in a table." viewBox="0 0 520 341">
 <path d="M24 291 A239 239 0 1 1 496 291 L311 261 A52 52 0 1 0 209 261Z" fill="#e8eae4"/>
 <path d="M260 253V12 M18 253H502" stroke="#bdcac1" stroke-dasharray="3 5"/>
 ${dots}<g class="mapEmitter"><circle cx="260" cy="253" r="5" fill="#183d3b"/><text x="260" y="279" text-anchor="middle">S1</text></g>
 ${colors.map((c, i) => `<rect x="${106 + i * 28}" y="308" width="29" height="10" fill="${c}"/>`).join('')}
 <text x="96" y="318" text-anchor="end">${metric.min}</text><text x="424" y="318">${metric.max}+ ${metric.unit}</text></svg></div>`;
}
function caveProfile() {
    const d = decay.kanheri;
    return `<h3>How well can a missing octave be predicted?</h3>
    <p class="score">${num(d.old, 3)} → ${num(d.six.mae, 3)} → ${num(d.mae, 3)} s<small>Mean absolute T10 error · previous trend, robust trend, then robust trend with two extra octaves</small></p>
    <p>Recomputing the mean of all ten octave means in <a href="${sources.kanheri.source}">Table 3</a> gives ${num(calibration.kanheri.meanT10, 6)} s, matching Table 5 at printed precision. Only two of four channels report 31.5 Hz. The six central octaves predict ${num(calibration.kanheri.edges[0].predicted, 3)} and ${num(calibration.kanheri.edges[1].predicted, 3)} s at 31.5 Hz and 16 kHz. Observed means are 17.313 and 0.221 s. These checks use the same receiver. No second acquisition was verified.</p>
    <p>The new trend takes the median of the slopes through each point and then their median across the spectrum. Every prediction omits the target octave across all four channels. The last column uses two more readings from Table 3, at 63 Hz and 8 kHz. It includes the acoustic model’s conversion back to wall loss.</p>
    ${table(
        ['Hz', 'Observed, s', 'Earlier, s', 'Six bands, s', 'Extended, s', 'Extended error, s'],
        d.six.rows.map((r, i) => [
            r.hz,
            num(r.observed, 3),
            num(checks.kanheri.spectral.folds[i].predicted, 3),
            num(r.predicted, 3),
            num(d.fit.after[i], 3),
            num(d.fit.after[i] - r.observed, 3),
        ]),
    )}
    <p>In the reverse direction, the six central octaves predict ${d.outer.map((x) => num(x.predicted, 3) + ' s at ' + x.hz + ' Hz (read ' + num(x.observed, 3) + ' s)').join(' and ')}. The largest remaining differences are in the two lowest central bands.</p>
    <p>Other metrics from the same recorder were excluded from fitting. Mean error in early decay fell from ${num(d.other.edt.raw, 3)} to ${num(d.other.edt.profile, 3)} s. Error in the energy fraction arriving in 50 ms fell from ${num(100 * d.other.d50.raw, 1)} to ${num(100 * d.other.d50.profile, 1)} percentage points. No second location was measured.</p>`;
}
function decayPanel() {
    const d = decay.epidaurus;
    const rows = [
        ['Single launch', 'single'],
        ['Four launches', 'pooled'],
        ['Radius trend · simulated', 'radial'],
        ['Radius and bearing · simulated', 'angular'],
        ['Whole ring omitted · map', 'ring'],
        ['Ring training mean', 'ringMean'],
        ['Whole sector omitted · map', 'sector'],
        ['Sector training mean', 'sectorMean'],
    ];
    const { june, monitor } = d;
    return `<h3>Seat decay · three different questions</h3>
    <p class="score">${num(d.s2.common.single.mae, 3)} → ${num(d.s2.common.pooled.mae, 3)} s<small>Direct T20 error with four launches at ${d.s2.common.single.n} common S2 positions</small></p>
    <p><strong>How much does sampling change?</strong> Four launches average scattered energy before calculating decay. Single-launch S2 clarity error was ${num(d.s2.c80.single.mae)} dB, increasing to ${num(d.s2.c80.pooled.mae)} dB. The pooled response is optional in Cantus Live. Each launch uses 16,384 rays.</p>
    <p><strong>How much can the geometry explain?</strong> A line through simulated decay versus seating radius reduces fluctuations but gives every seat at a radius the same estimate. On the S1 flanks it misses by ${num(d.s1.flank.radial.mae, 3)} s. Adding bearing helps there and increases S2 error overall.</p>
    <p><strong>What can nearby measurements predict?</strong> The map estimates exclude an entire ring, or matching angular sectors on both sides, before interpolating the four nearest remaining readings. Published contours are already smoothed. Mean errors below use identical positions in each column, including the earlier RC3 solver in the eligibility check.</p>
    ${table(
        ['T20 mean absolute error', 'S1 · ' + d.s1.common.single.n, 'S2 · ' + d.s2.common.single.n],
        rows.map(([label, key]) => [
            label,
            ...[d.s1, d.s2].map((v) => num(v.common[key].mae, 3) + ' s'),
        ]),
    )}
    <p>Using only the measured S1 map, a radius and bearing trend transferred to all S2 seats gave ${num(d.s2.all.s1.mae, 3)} s error. The S1 mean gave ${num(d.s2.all.constant.mae, 3)} s. The newer comparisons were made after both maps were available.</p>
    <h3>Separate 2011 receiver measurements</h3>
    <p><a href="https://www.eaa-saat.eu/SAAT2011/atti/AA2011-53_Psarras-Kountouras.pdf#page=7">Psarras &amp; Kountouras, Figs. 1 and 11</a> show T30 at three distances. Averages use 500 Hz and 1 kHz. The longer regression interval and different emitter arrangement make this an independent check of decay behaviour. It cannot verify the T20 contour values directly.</p>
    ${table(
        ['Radius, m', 'Figure T30, s', 'Single, s', 'Four launches, s', 'Radius trend, s'],
        june.rows
            .map((r) => [r.r, ...['observed', 'single', 'pooled', 'radial'].map((k) => num(r[k], 3))])
            .concat([
                [
                    'Mean absolute error',
                    '—',
                    ...['single', 'pooled', 'radial'].map((k) => num(june.scores[k].mae, 3)),
                ],
            ]),
    )}
    <p>For this comparison, the radius trend uses ${june.usable} resolved simulated locations on a separate 84-position grid. For the Patras monitor, ${monitor.common.single.n} of six prior test sites support a direct T20 comparison. Error changed from ${num(monitor.common.single.mae, 3)} to ${num(monitor.common.pooled.mae, 3)} s. Extra rays do not guarantee smaller field errors.</p>`;
}
function pantheon(d) {
    const q = d.romeStudy,
        d5 = decay.rome,
        f = d5.fit,
        sc = q.catt;
    const data = f.before.map((v, i) => ({
        hz: bands[i],
        observed: d5.observed[i],
        raw: v,
        profile: f.after[i],
    }));
    return `<h3>What changed at the Pantheon?</h3>
 <p class="score">${num(d5.oldMae, 3)} → ${num(d5.mae, 3)} s<small>Earlier and new profile errors across five published graph readings at the original twelve model pairs</small></p>
 <div class="grid"><div>${plot(data)}<div class="legend">◯ Graph　<b>– – Revised material model</b>　<strong>━ Optional estimate</strong></div></div>
 <div>${table(
     ['Hz', 'Graph', 'Raw', 'Earlier', 'Profile'],
     data.map((p, i) => [
         p.hz + (d5.trainingHz.includes(p.hz) ? ' *' : ''),
         num(p.observed),
         num(p.raw),
         num(q.fit.after[i]),
         num(p.profile),
     ]),
 )}</div></div>
 <p>* The four starred frequencies constrain the rate of energy loss to a constant plus a term proportional to frequency squared. The fit averages across each octave before measuring the slope. The earlier estimate used just 250 Hz and 2 kHz. At 125 Hz both estimates extrapolate beyond the graph.</p>
 <p class="warn">At 4 kHz the earlier estimate was ${num(q.fit.after[5])} s. The new estimate is ${num(f.after[5])} s against roughly 6.8 s on the curve. A second integration with 192 frequency samples differs by ${num(1000 * Math.abs(d5.integrated - d5.predicted), 2)} ms. This checks the numerical calculation. The historical recording conditions are unknown.</p>
 <p>Moving the four inputs by ±0.3 s in all sign combinations gives ${num(d5.corners.low)} to ${num(d5.corners.high)} s. The graph endpoint near 6.6 kHz reads roughly 4.95 s. The same law predicts ${num(d5.endpoint.predicted)} s. Neither high-frequency reading is a new experiment. The profile reproduces the trend with effective wall-loss multipliers as low as ${num(f.scales[5])}. These are estimates for this graph alone.</p>
 <h3>Different solver · two visitor scenarios</h3>
 <p>The 2012 Seville team used CATT for a 49,172 m³ rotunda. Cantus models ${Math.round(q.volume).toLocaleString('en-US')} m³. The finite recess faces span ${Math.round(q.recess.area).toLocaleString('en-US')} m². Late decay uses a 2,779 m² recess allowance from that paper to represent missing surface detail. Individual rays still see the simplified geometry. This difference contributes to disagreement in the energy check below.</p>
 ${table(
     ['F2 · Hz', 'Empty CATT', 'Empty Cantus', 'Tourist CATT', 'Tourist Cantus'],
     bands.map((v, i) => [v, ...sc.flatMap((r) => [num(r.source[i], 1), num(r.sim[i])])]),
 )}
 <p>As a separate test, estimating 4 kHz from the four lower CATT values gives ${num(d5.catt[0].reduced)} and ${num(d5.catt[1].reduced)} s instead of 4.0 and 2.5 s. The material model transfers better to these two scenarios.</p>
 <p>Approximate Fig. 6 T30, seconds. Fifteen approximate receivers, closed leaves and F2 near the south end. The figure values have about 0.2 s reading precision. The two models share material inputs. The comparison checks an occupancy effect and supplies no additional field recording. Full tourist coverage replaces the floor finish in the absorption calculation.</p>
 ${folded('Current room average · all 27 pairs', bandTable('rt', d))}`;
}
function transferTable() {
    const { s1, s2 } = checks.epidaurus.transfer;
    const rows = [
        ['S1 · C80, dB', s1.totals.c80],
        ['S2 · C80, dB', s2.totals.c80],
        ['S1 · T20, s', s1.totals.t20],
        ['S2 · T20, s', s2.totals.t20],
    ];
    return table(
        ['Measure', 'Paired / read', 'RC3', 'Revised', 'S1 mean', 'Repeat', 'Bias'],
        rows.map(([name, r]) => [
            name,
            r.all.n + ' / ' + r.available,
            ...['baseline', 'transport', 'constant', 'repeat'].map((k) => num(r.all[k].mae, 3)),
            num(r.all.transport.bias, 3),
        ]),
    );
}
const options8 = ['directional', 'edges', 'ensemble', 'finite'];
const sourceData = async (name) =>
    JSON.parse(await readFile('docs/validation/' + name + '.json', 'utf8'));
const modelSet = async (name) => {
    const [score, s1, s2] = await Promise.all([name, name + '-s1', name + '-s2'].map(sourceData));
    return { score, s1, s2 };
};
const [directional, edges, ensemble, finite, remaining, longDecay, reverse] = await Promise.all([
    modelSet('directional'),
    modelSet('risers'),
    modelSet('ensemble'),
    modelSet('finite'),
    sourceData('patras-remaining'),
    sourceData('patras-long'),
    Promise.all(
        ['s1', 's2'].flatMap((source) =>
            ['aperture', ...options8].map((name) => sourceData('reverse-' + name + '-' + source)),
        ),
    ),
]);
const rawModels = { directional, edges, ensemble, finite };
const modelTitles = {
    aperture: 'Adaptive',
    directional: 'Lateral only',
    edges: 'Edge scattering',
    ensemble: 'Combined',
    finite: 'Finite returns',
};
function rawReport() {
    const f = (x) => num(x, 3);
    const { s1, s2 } = finite.score;
    const rows = ['s1', 's2'].flatMap((k) =>
        ['aperture', ...options8].map((m) => {
            const old = m === 'aperture',
                v = old ? ensemble.score[k] : rawModels[m].score[k],
                which = old ? 'before' : 'after';
            const t = v.t20[which];
            return [
                k.toUpperCase() + ' · ' + modelTitles[m],
                t.n,
                f(t.mae),
                f(t.bias),
                f(t.p90),
                f(t.worst),
                f(v.core[which].mae),
                f(v.flanks[which].mae),
                num(v.c80[which].mae),
                v.straight[old ? 0 : 1] + '/228',
            ];
        }),
    );
    const external = finite.score.external;
    const testNames = {
        central: 'Angelakis · central',
        elevated: 'Angelakis · raised',
        june: 'June · centre',
        monitor: 'Patras · T20',
        patrasT30: 'Patras · T30',
        'balloon-5-1.2': 'Balloon · 5 m',
        'balloon-6.7-1.2': 'Balloon · 6.7 m',
    };
    return `<h3>How much can the physical model explain?</h3>
    <p class="score">${f(s2.t20.before.mae)} → ${f(s2.t20.after.mae)} s<small>S2 mean absolute T20 error · uncalibrated predictions at all ${s2.t20.after.n} readable points</small></p>
    <p>Three centres define the seating arcs in the new models. One treatment scatters sound laterally at vertical joints. The other spreads more of that energy at later seat edges. The combined model averages their simulated scattered energies before adding the direct and image arrivals. Finite returns count only confirmed early mirror arrivals through order three and attenuate later connections with repeated seat-face encounters. No measured decay enters these calculations. We examined both published maps when developing the alternatives.</p>
    ${table(['Source · model', 'Read', 'MAE, s', 'Bias, s', 'P90, s', 'Worst, s', 'Core, s', 'Flanks, s', 'C80 MAE, dB', 'Straight'], rows)}
    <p>Core positions lie within 45° of the centre. Flanks start at 75°. The final column requires a straight decay in both octaves. The map plots interpolate positions and the last digits show numerical differences rather than field precision.</p>
    <p class="warn">Against the combined treatment, finite returns reduced T20 error at ${s1.vsCombined.t20.improved + s2.vsCombined.t20.improved} points. S1 bias fell to ${f(s1.t20.after.bias)} s but mean absolute error increased. S2 mean absolute error fell and clarity error increased. Inspect S1 point ${s1.t20.worst[0]} and S2 point ${s2.t20.worst[0]} above.</p>
    ${folded(
        'Ray density, seed and source reversal',
        table(
            [
                'Source',
                'Primary MAE, s',
                'New seed, s',
                'Twice the rays, s',
                'Mean shift with seed, s',
                'Mean shift with rays, s',
            ],
            [s1, s2].map((v, i) => [
                'S' + (i + 1),
                ...[
                    v.t20.after.mae,
                    v.repeat.after.mae,
                    v.dense.after.mae,
                    v.repeatChange.mae,
                    v.denseChange.mae,
                ].map(f),
            ]),
        ) +
            '<p>Each method uses the same source location and the same map points. The reversal diagnostic below swaps the endpoints of scattered transport on twelve selected paths per source. The ideal result is zero. These are numerical differences.</p>' +
            table(
                ['Source · method', 'T20 difference, s', 'C80 difference, dB'],
                reverse.map((r) => [
                    r.campaign.toUpperCase() + ' · ' + modelTitles[r.sampling],
                    f(r.t20.mae),
                    f(r.c80.mae),
                ]),
            ),
    )}
    <h3>Tests at other source positions</h3>
    <p>Mean absolute errors in seconds. The comparisons use T30 except where marked. The experiments have different emitter patterns, receiver coordinates and noise levels. Each row uses its own paired subset. The two balloon rows refer to the same three measurements at alternative source offsets. The paper gives 5 m.</p>
    ${table(
        [
            'Measurement',
            'Pairs',
            'Adaptive',
            'Lateral only',
            'Edge scattering',
            'Combined',
            'Finite returns',
        ],
        Object.entries(testNames).map(([key, label]) => {
            const q = external[key];
            return [
                label,
                q.after.n,
                f(q.before.mae),
                ...options8.map((name) => f(rawModels[name].score.external[key]?.after.mae)),
            ];
        }),
    )}
    <p>None of the new treatments is consistently better across the independent surveys. Use the earlier adaptive option to compare. The revised Patras T30 check uses the original one-second impulses. None of these six observed midband pairs passed a 0.99 fit threshold in both octaves.</p>
    ${folded(
        'Patras · recorded and predicted T30',
        table(
            [
                'Receiver',
                'Measured, s',
                'Adaptive, s',
                'Combined, s',
                'Finite, s',
                'R² at 500 Hz',
                'R² at 1 kHz',
            ],
            external.patrasT30.rows.map((p, i) => [
                'R' + p.point,
                ...[
                    p.observed,
                    p.before,
                    ensemble.score.external.patrasT30.rows[i].after,
                    p.after,
                    ...longDecay.observations[i].bands.map((v) => v.t30r2),
                ].map(f),
            ]),
        ),
    )}
    <h3>Four reserved Patras T30 readings</h3>
    <p>Predictions were saved before measuring this additional decay interval in the April 2004 files. Other metrics at these receivers were already known. Mean absolute error was ${f(external.remaining.vsCombined.before.mae)} s for the combined treatment and ${f(external.remaining.after.mae)} s for finite returns.</p>
    ${table(
        ['Receiver', 'Recorded, s', 'Adaptive, s', 'Combined, s', 'Finite, s', '500 Hz R²', '1 kHz R²'],
        external.remaining.rows.map((q, i) => [
            'R' + q.point,
            ...[
                q.observed,
                q.before,
                q.combined,
                q.after,
                ...remaining.observations[i].bands.map((v) => v.t30r2),
            ].map(f),
        ]),
    )}
    <p>See the <a href="https://www.ime.gr/choros/epidaurus/en/exhibit/theater/desc.html">seating plan description</a>, <a href="https://etheses.whiterose.ac.uk/id/eprint/14905/2/443879_vol2.pdf#page=41">wing dimensions</a> and <a href="https://ancientacoustics2011.upatras.gr/extra.html">university archive</a>. Reproducible methods are in docs/validation/Finite.md and docs/validation/Directional.md in the source package.</p>`;
}

const seatCSV = (() => {
    const lines = [
        [
            'source',
            'point',
            'radius_m',
            'bearing_deg',
            'map_T20_s',
            'single_T20_s',
            'pooled_T20_s',
            'adaptive_T20_s',
            'pooled_minus_map_s',
            'adaptive_minus_map_s',
            'map_C80_dB',
            'single_C80_dB',
            'pooled_C80_dB',
            'adaptive_C80_dB',
            'adaptive_minus_map_dB',
            'adaptive_500_Hz_slope',
            'adaptive_1000_Hz_slope',
            'map_sector_T20_s',
            'simulated_radius_T20_s',
            'dense_T20_s',
            'dense_C80_dB',
            'dense_minus_map_s',
            'calibrated_T20_s',
            'calibrated_minus_map_s',
            'calibrated_C80_dB',
            'donor_radius_1_m',
            'donor_radius_2_m',
            'target_T20_s',
            'tilt_per_s',
            'calibrated_500_Hz_slope',
            'calibrated_1000_Hz_slope',
            'sector_response_T20_s',
            'other_source_response_T20_s',
            'three_centre_ear_elevation_m',
            ...options8.flatMap((k) =>
                [
                    'T20_s',
                    'T20_error_s',
                    'T30_s',
                    'C80_dB',
                    'C80_error_dB',
                    '500_Hz_slope',
                    '1000_Hz_slope',
                ].map((a) => k + '_' + a),
            ),
        ],
    ];
    const error = (m, k) =>
        Number.isFinite(m[k]) && Number.isFinite(m.observed) ? +(m[k] - m.observed).toFixed(6) : null;
    for (const key of ['s1', 's2'])
        for (const r of localStudy.epidaurus[key].rows) {
            const { point, radius, degrees, t20: t, c80: c, quality } = r,
                v = decay.epidaurus[key].rows[point - 1],
                m = calibrated[key].rows[point - 1];
            lines.push([
                key.toUpperCase(),
                point,
                radius,
                degrees,
                t.observed,
                t.single,
                t.pooled,
                t.aperture,
                error(t, 'pooled'),
                error(t, 'aperture'),
                c.observed,
                c.single,
                c.pooled,
                c.aperture,
                error(c, 'aperture'),
                ...quality,
                v.sector,
                v.radial,
                dense[key].rows[point - 1].t20,
                dense[key].rows[point - 1].c80,
                error({ ...t, dense: dense[key].rows[point - 1].t20 }, 'dense'),
                m.t20,
                error({ ...t, adjusted: m.t20 }, 'adjusted'),
                m.c80,
                m.radii[0],
                m.radii[1],
                m.target,
                m.beta,
                ...m.quality,
                m.sector,
                m.transfer,
                ensemble[key].rows[point - 1].y,
                ...options8.flatMap((name) => {
                    const d = rawModels[name][key].rows[point - 1];
                    return [
                        d.t20,
                        error({ ...t, raw: d.t20 }, 'raw'),
                        d.t30,
                        d.c80,
                        error({ ...c, raw: d.c80 }, 'raw'),
                        ...d.quality,
                    ];
                }),
            ]);
        }
    return lines.map((r) => r.join(',')).join('\r\n') + '\r\n';
})();
function calibratedComparison() {
    const { s1, s2, balloon } = calibration.epidaurus;
    const b = balloon[0];
    const fmt = (v) => num(v, 3);
    const rows = [s1, s2].flatMap((q, i) =>
        [
            ['raw', 'Adaptive'],
            ['shifted', 'Single bias correction'],
            ['constant', 'Mean of eligible rings'],
            ['t20', 'Calibrated · ring buffer'],
            ['sector', 'Bilateral sector withheld'],
            ['transfer', 'Other source map'],
        ].map(([k, title]) => {
            const m = q.all[k];
            return [
                'S' + (i + 1) + ' · ' + title,
                m.n,
                ...[m.mae, m.bias, m.p90, m.worst, q.flanks[k].mae].map(fmt),
            ];
        }),
    );
    return `<h3>Can the maps correct the short decay?</h3>
    <p class="score">${s1.improved + s2.improved} of ${s1.all.raw.n + s2.all.raw.n}<small>Readable positions with lower absolute T20 error in the calibrated response. ${s1.worsened + s2.worsened} got worse.</small></p>
    <p>Calibration uses the same source map, skipping the target ring and the ring on either side. The model estimates T20 along the same bearing and redistributes scattered energy after 80 ms in two bands. It preserves band energy and C80. The contour plots are already smoothed. The smaller errors describe reconstruction of these maps.</p>
    ${table(['Method · T20 in seconds', 'Seats', 'Mean abs.', 'Bias', '90th pct.', 'Worst', 'Flank MAE'], rows)}
    <p>Bias is prediction minus observation. Flanks begin at 75° on either side. The mean and single correction use the same excluded rings. The sector alternative drops both matching 18° sectors and uses four neighboring points. Changing source maps leaves a substantial bias. Neither challenge is a new acquisition.</p>
    <p class="warn">Only ${s1.straight} of 228 S1 and ${s2.straight} of 228 S2 calibrated responses pass the straightness checks in both octaves, down from ${s1.rawStraight} and ${s2.rawStraight}. Most decays remain uneven. The largest calibrated errors occur at points ${s1.worst[0]} and ${s2.worst[0]}. Use the menu above to inspect each.</p>
    ${folded(
        'Compare the late response and the two rendered channels',
        table(
            ['Map · point', 'Plot, s', 'Adaptive, s', 'Calibrated, s', 'Left, s', 'Right, s'],
            Object.entries(calibrated).flatMap(([k, a]) =>
                a.rows
                    .filter((q) => q.ears)
                    .map((q) => [
                        k.toUpperCase() + ' · ' + q.point,
                        ...[
                            localStudy.epidaurus[k].rows[q.point - 1].t20.observed,
                            q.raw,
                            q.t20,
                            ...q.ears,
                        ].map(fmt),
                    ]),
            ),
        ) +
            '<p>Full room return, 48 kHz, zero yaw. These are individual simulated impulse responses. The stereo rendering can change the fitted slope.</p>',
    )}
    <h3>Does the correction transfer to a separate survey?</h3>
    <p>We saved the predictions before reading the plotted T30 values in <a href="${sources.epidaurus.source}">Rees and James, Figure 5</a>. The predeclared plan estimate of 6.7 m is shown below. The paper also specifies a 5 m offset in the text. That position was included in the original sensitivity test. Each observation averages two series at 500 Hz and 1 kHz.</p>
    ${table(['Balloon · T30 at 6.7 m', 'Observed, s', 'Adaptive, s', 'Transferred, s'], [...b.rows.map((q) => ['R' + q.receiver, ...[q.observed, q.raw, q.transfer].map(fmt)]), ['Mean absolute error', '—', fmt(b.raw.mae), fmt(b.transfer.mae)]])}
    <p class="warn">At the documented 5 m offset, mean absolute error rises from ${fmt(balloon[1].raw.mae)} to ${fmt(balloon[1].transfer.mae)} s on transfer. The adaptive model has lower error across all four registrations. Cantus restricts the correction to the original map positions and conditions. This comparison tests T30 at approximate positions, with T20 from the central Eindhoven map used only to form the transferred estimate.</p>
    ${folded(
        'Coordinate sensitivity',
        table(
            ['Source x, m', 'Ear height, m', 'Adaptive MAE, s', 'Transferred MAE, s'],
            balloon.map((q) => [q.x, q.height, fmt(q.raw.mae), fmt(q.transfer.mae)]),
        ),
    )}
    `;
}
function receiverComparison() {
    const q = localStudy.epidaurus;
    const rows = [q.s1, q.s2];
    return `<h3>Where do isolated reflections skew the result?</h3>
    <p>A late path at S1 point 208 travelled about 326 m, with a final leg of only 0.81 m. Concentrating its energy at a point gave 10.40 s for a contour reading near 1.73 s. Averaging over a finite area gives 1.64 s. At S2 point 209 the estimate changes from 4.04 to 1.55 s against 1.29 s.</p>
    ${table(
        [
            'T20 error, s',
            'Pairs',
            'RC5 mean',
            'Adaptive mean',
            'RC5 worst',
            'Adaptive worst',
            'Adaptive bias',
        ],
        rows.map((s, i) => {
            const { pooled: p, aperture: a } = s.t20.paired;
            return [
                'S' + (i + 1),
                p.n,
                ...[p.mae, a.mae, p.worst, a.worst, a.bias].map((x) => num(x, 3)),
            ];
        }),
    )}
    <p>Each comparison uses the same seats in the two methods. Bias is predicted minus published. On the flanks, the three-method subset gives ${num(q.s1.t20.flanks.aperture.mae, 3)} s for S1 and ${num(q.s2.t20.flanks.aperture.mae, 3)} s for S2. Mean C80 error changes from ${num(q.s1.c80.common.pooled.mae)} to ${num(q.s1.c80.common.aperture.mae)} dB for S1 and from ${num(q.s2.c80.common.pooled.mae)} to ${num(q.s2.c80.common.aperture.mae)} dB for S2.</p>
    <p class="warn">Only ${q.s1.quality.straight.n} S1 and ${q.s2.quality.straight.n} S2 positions out of 228 each pass both slope checks in both bands. The open theatre produces stepped decay. The tables retain irregular results. See <a href="https://odeon.dk/pdf/A30-ActaAcustica_2023_Rindel.pdf">Rindel, section 2.2</a>.</p>
    <p>The adaptive calculation uses four sets of 16,384 rays. As the ray travels, the last reflection is spread over a disk equal in area to four nominal ray footprints, with a broader directional response. Deterministic paths remain unchanged. This numerical approximation cannot recover missing site details.</p>
    <h3>Does a denser calculation agree?</h3>
    <p>Each launch doubles from 16,384 to 32,768 rays. More rays also shrink the numerical footprint. The difference measures sensitivity to both changes. Choose Dense check in the map to inspect a position.</p>
    ${table(
        ['T20, s', 'Paired seats', 'Adaptive MAE', 'Dense MAE', 'Mean change¹', 'Largest change¹'],
        ['s1', 's2'].map((k) => {
            const r = convergence(k);
            return [
                k.toUpperCase(),
                r.base.n,
                ...[r.base.mae, r.dense.mae, r.moves.mae, r.moves.worst].map((v) => num(v, 3)),
            ];
        }),
    )}
    <p>¹ Absolute changes use all positions with simulated slopes. The field comparison requires an available map reading as well.</p>
    ${folded(
        'Microphone shifts and repeat launches',
        table(
            ['Point', 'Map', 'Adaptive', 'Other seed', 'Double rays', 'Shift range, s'],
            ['s1', 's2'].flatMap((k) =>
                stability[k].map((r) => {
                    const shifts = r.shifts.map((v) => v.t20).filter(Number.isFinite);
                    return [
                        k.toUpperCase() + ' · ' + r.index,
                        ...[r.observed, r.t20, r.repeat, r.double].map((x) => num(x, 3)),
                        num(Math.min(...shifts), 3) + '–' + num(Math.max(...shifts), 3),
                    ];
                }),
            ),
        ) +
            '<p>Move each receiver ±0.5° along its ring and ±0.10 m vertically in separate runs. The repeat uses a different base seed with the same launch count.</p>',
    )}
    <h3>Comparisons outside the Eindhoven maps</h3>
    ${table(
        ['Mean absolute error, s', 'Groups or seats', 'Single', 'Four launches', 'Adaptive'],
        [
            ['Central · T30', q.central],
            ['Elevated · T30', q.elevated],
            ['June · T30', q.june],
            ['Monitor · T20', q.monitor],
        ].map(([name, v]) => [
            name,
            v.common.aperture.n,
            ...['single', 'pooled', 'aperture'].map((k) => num(v.common[k].mae, 3)),
        ]),
    )}
    <p><a href="https://odeon.dk/pdf/AA2011_51_Angelakis_Rindel_Gade.pdf#page=3">Angelakis, Rindel and Gade, Figs. 1–3</a> provide an additional independent comparison at two source heights. We grouped the visible symbols by distance. The plotted ranges exceed the model by about ${num(q.central.distanceBias, 1)} m for the central source and ${num(q.elevated.distanceBias, 1)} m for the elevated one. This limits the comparison to trends. The central source has one unresolved single-launch group. More sampling sometimes increased the error.</p>
    ${folded(
        'Distance groups from the additional survey',
        table(
            ['Source', 'Symbols', 'Graph m', 'Model m', 'Graph T30', 'Single', 'Pooled', 'Adaptive'],
            [q.central, q.elevated].flatMap((p, i) =>
                p.rows.map((r) => [
                    i ? 'Elevated' : 'Central',
                    r.count,
                    ...[
                        r.measuredDistance,
                        r.modelDistance,
                        r.observed,
                        r.single,
                        r.pooled,
                        r.aperture,
                    ].map((v) => num(v)),
                ]),
            ),
        ),
    )}
    <p><a download="Cantus Epidaurus seat errors.csv" href="data:text/csv;base64,${Buffer.from(seatCSV).toString('base64')}">Download the 456 seat comparisons · CSV</a></p>`;
}
function siteData(id) {
    if (!localStudy.air[id]) return '';
    const air = localStudy.air[id],
        c = localStudy.kanheri;
    const details =
        id === 'rome'
            ? `<h3>Independent recordings inside the Pantheon</h3>
      <p class="warn">An <a href="${sources.rome.source}">unverified secondary account</a> gives empty RT60 of 5.8 and 5.2 s at 500 Hz and 1 kHz, falling to 4.2 and 3.8 s with visitors. No traceable field series or protocol was found. These claims are excluded from calibration and scoring.</p>
      <p>In <a href="https://econtact.ca/7_2/godman_acousticspace.pdf#page=7">Godman’s article</a>, a photograph of the Pantheon illustrates how an acoustic space can be captured. We found no measured Rome impulse or decay series there. The historical graph remains the single numerical comparison.</p>
      <p>Two CC0 crowd recordings document busy interiors. Both were analysed from compressed previews without changing gain. The numbers describe fluctuations in each file. They cannot establish absolute sound level or reverberation time.</p>
      ${table(
          ['Preview', 'Duration, s', '4 kHz spread, dB', '4 kHz contrast, dB', 'Isolated decay'],
          ambient.map((r) => [
              `<a href="${r.page}">${r.author} · ${r.year}</a>`,
              num(r.seconds),
              num(r.bands[5].spreadDb),
              num(r.bands[5].maxContrastDb),
              'None verified',
          ]),
      )}
      <p>Spread is the 90th minus the 10th percentile of 125 ms band levels. Contrast compares the loudest local increase to typical levels on both sides. None of the twelve octave checks reached a 35 dB separation. Neither file was used to fit the room.</p>`
            : `<h3>One capsule and one frequency withheld</h3>
      <p>The four channels share a single microphone position. Exclude one capsule across the spectrum and remove the target band from all the others. Average error falls from ${num(c.all.six.mae, 3)} to ${num(c.all.extended.mae, 3)} s with adjacent bands, but the worst error increases from ${num(c.all.six.worst, 3)} to ${num(c.all.extended.worst, 3)} s.</p>
      ${table(
          ['Hz', 'Predictions', 'Six-band MAE, s', 'Extended MAE, s'],
          c.byHz.map((r) => [r.hz, r.six.n, num(r.six.mae, 3), num(r.extended.mae, 3)]),
      )}
      <p>No second Cave 3 airborne measurement with documented conditions was found. These checks cannot verify position-to-position differences.</p>`;
    return (
        details +
        folded(
            'Within-octave air attenuation at 4 kHz',
            table(
                ['Assumed spectrum', 'Positions', 'Raw ' + air[0].metric.toUpperCase() + ', s'],
                air.map((r, i) => [
                    [
                        'Study reference',
                        'Pink · equal per octave',
                        'White · equal per Hz',
                        'Falling · inverse frequency squared',
                    ][i],
                    r.n,
                    num(r.mean, 3),
                ]),
            ) +
                '<p>All three alternatives integrate 48 equally energetic samples inside each octave for direct, reflected and late energy. Same assumed atmosphere, 20 °C and 50% humidity. The historical source spectra are unknown.</p>',
        )
    );
}

function fieldMaps() {
    const plot = (m) => `<div class="grid map">${mapPanel(m, false)}${mapPanel(m, true)}</div>`;
    const details = checks.epidaurus.transfer.s2.totals;
    const monitor = checks.epidaurus.monitor;
    return `<h3>Change the source · Eindhoven</h3>
 <p class="score">${num(finite.score.s2.t20.after.mae, 3)} s<small>Finite returns · mean absolute T20 error at 228 S2 positions</small></p>
 <p>S1 informed development. The RC3 and RC4 S2 predictions were saved before extracting the offset-source contour values. S2 changes the emitter in the same campaign. The earlier Patras experiment is separate.</p>
 <div class="controls"><label>Source <select id="mapSource"><option value="1">S2 · offset test</option><option value="0">S1 · centre</option></select></label>
 <label>Estimate <select id="mapModel"><option value="13" selected>Finite returns</option><option value="12">Three centres · combined</option><option value="10">Lateral only</option><option value="11">Edge scattering</option><option value="7">Adaptive footprint</option><option value="9">Calibrated · ring buffer</option><option value="8">Dense check · twice the rays</option><option value="3">Four launches</option><option value="0">Single launch · RC4</option><option value="1">Single launch · RC3</option><option value="2">RC4 · second seed</option><option value="4">Radius trend · simulation</option><option value="5">Withhold a ring · map</option><option value="6">Withhold a sector · map</option></select></label>
 <label>Jump to<select id="worst"><option value="">Choose a comparison</option><option value="finite">Finite returns largest T20 error</option><option value="combined">Combined largest T20 error</option><option value="oldWorst">RC5 largest T20 error</option><option value="worst">Adaptive largest T20 error</option><option value="calibrated">Calibrated largest T20 error</option></select></label></div>
 ${plot({ key: 'c80', title: 'C80', min: 0, max: 20, unit: 'dB' })}
 <div class="readout"><label for="seat">Position</label> <input type="range" min="1" max="228" id="seat" value="1"><output for="seat" id="readout" aria-live="polite"></output></div>
 <p>Choose a dot or use the slider and arrow keys. The estimate read from the figure comes first. Grey marks are unavailable. Cantus Live uses the same position numbers. The radius trend and simple ring and sector predictions estimate T20 only. For those choices C80 stays on four launches.</p>
 ${plot({ key: 't20', title: 'T20', min: 0, max: 2, unit: 's' })}
 <p>Both maps use averages at 500 Hz and 1 kHz. Positions are inferred from the plotted rings. The centre and offset sources are at 1.5 m, with receivers 0.8 m above their treads, 14 °C and 86% humidity. Colour samples from Van Loenen Fig. 8 and Hoekstra Fig. 3 approximate interpolated values. Adjacent readings share information.</p>
 ${rawReport()}
 ${calibratedComparison()}
 ${receiverComparison()}
 <h3>RC5 results · before the adaptive footprint</h3>
 ${decayPanel()}
 <h3>Archived RC3 and RC4 comparison</h3>
 ${transferTable()}
 <p>Columns through Repeat are mean absolute errors on matching positions. S1 mean applies one constant everywhere. Repeat changes the ray seed. Bias gives the signed revised prediction minus the map estimate. S2 had ${details.t20.oldSupport} resolved RC3 decays and ${details.t20.newSupport} revised, of which ${details.t20.all.n} could be compared directly.</p>
 <p class="warn">RC4 improved over RC3. A constant predicted S2 decay better than either single launch. Its clarity error is within 0.02 dB of the revised solver. The small difference cannot establish overall superiority. On the flank the revised clarity error is ${num(details.c80.flank.transport.mae)} dB against ${num(details.c80.flank.baseline.mae)} dB previously.</p>
 ${folded(
     'All 228 S2 positions · figure and revised values',
     table(
         ['Point', 'Radius, m', 'Bearing', 'C80, dB', 'Model, dB', 'T20, s', 'Model, s'],
         offset.records.map((r, i) => [
             i + 1,
             r.radius,
             r.degrees + '°',
             num(r.c80),
             num(secondModel.rows[i].transport.c80),
             num(r.t20),
             num(secondModel.rows[i].transport.t20),
         ]),
     ),
 )}
 <h3>Patras · influence of speaker direction</h3>
 <p>R10 now uses 45° from Table I. The model aims a hypothetical speaker at each receiver in turn. The actual radiation pattern and aim are unknown. All ten measurements were already known when this experiment began.</p>
 ${table(
     ['Position', 'Field', 'Omni', 'Cardioid', 'Monitor', 'Narrow'],
     monitor.rows.map((r) => [
         'R' + r.receiver,
         ...['observed', 'omni', 'cardioid', 'monitor', 'narrow'].map((k) => num(r[k])),
     ]),
 )}
 <p>At the previous six test positions, mean absolute C80 error was ${num(monitor.scores.omni.mae)} dB omnidirectional and ${num(monitor.scores.monitor.mae)} dB for the illustrative monitor. Refitting a single multiplier on the first four development positions made the latter error worse at ${num(monitor.scores.adjusted.mae)} dB. No residual multiplier is applied.</p>
 ${folded('Archived RC3 experiment · original receiver split', spatialStudy(checks.epidaurus.spatial))}
 <h3>Separate 48-position numerical grid</h3>`;
}
function spatialStudy(q) {
    const s = q.scores;
    return `<h3>Patras · six withheld positions</h3>
 <p class="score">${num(s.raw.mae)} → ${num(s.profile.mae)} dB <small>Mean absolute C80 error after fitting four different positions. Their mean alone gave ${num(s.constant.mae)} dB.</small></p>
 <p class="warn">The fitted model loses to a constant prediction here and worsens the error in the independent campaign. This is the earlier RC3 result, saved using a nominal 38° at R10.</p>
 <p>Each row represents one archived response. All channels and bands at each test position were withheld together. The predictions were saved before those six responses were scored. The late energy multiplier is ${num(q.scale, 4)}. C80 averages 500 Hz, 1 kHz and 2 kHz in decibels. Δ is adjusted minus measured.</p>
 ${table(
     ['Position', 'Use', 'Measured, dB', 'Raw', 'Adjusted', 'Δ'],
     q.pairs.map((p) => [
         'R' + p.receiver,
         p.training ? 'Training' : 'Test',
         num(p.observed),
         num(p.raw),
         num(p.adjusted),
         num(p.adjusted - p.observed),
     ]),
 )}
 <p>At the withheld positions, adjusted bias is ${num(s.profile.bias)} dB. The largest error is ${num(s.profile.worst)} dB at R9. Mean absolute D50 error is ${num(100 * s.d50.mae)} percentage points. Only ${s.t20.n} of six T20 pairs support a comparison. The residuals reflect model, signal and placement uncertainty.</p>
 ${folded(
     'Receiver height, distance and ray count',
     table(
         ['Adjusted C80 case', 'MAE, dB', 'Bias, dB', 'Worst, dB'],
         [
             ['Nominal · 16,384 rays', 'profile'],
             ['8,192 rays', 'coarse'],
             ['2,048 rays', 'live'],
             ['Ear 0.8 m', 'lower'],
             ['Ear 1.5 m', 'higher'],
             ['Slant range', 'slant'],
         ].map(([name, key]) => [name, num(s[key].mae), num(s[key].bias), num(s[key].worst)]),
     ) +
         `<p>The nominal ear height is 1.2 m. S1 is 1.5 m above the orchestra. The tenth bearing is inferred. The nominal atmosphere is 20 °C and 50% relative humidity. The results above do not change these choices.</p>`,
 )}
 <p>On the S1 map, this correction increased mean absolute error from 4.12 to 9.35 dB. Rees and James reported centre times of about 14 and 16 ms. RC3 estimated 9.64 and 10.04 ms for nominal positions with uncertain filtering.</p>`;
}
function chartShape(row, i) {
    const points = (v) => v.map((x, j) => [116 + 92 * x, 192 - 39 * j]);
    const trace = (vs, c, dashed) =>
        `<polyline points="116,231 ${points(vs)
            .map((v) => v.join(','))
            .join(
                ' ',
            )}" fill="none" stroke="${c}" stroke-width="2.4" ${dashed ? 'stroke-dasharray="6 4"' : ''}/>${points(
            vs,
        )
            .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="${c}"/>`)
            .join('')}`;
    return `<div><h3>Mode ${i + 1} · ${num(row.frequency, 1)} Hz</h3><svg viewBox="0 0 236 250" role="img" aria-label="Mode ${i + 1} floor motion, MAC ${num(row.mac)}">
 <path d="M116 17V231" stroke="#9bada3"/><path d="M20 231H224" stroke="#9bada3"/>
 ${row.measured.map((_, j) => `<path d="M20 ${192 - 39 * j}h204" stroke="#ced9d2"/><text x="3" y="${196 - 39 * j}">${j + 1}</text>`).join('')}
 ${trace(row.measured, '#00594e', false)}${trace(row.predicted, '#a85429', true)}</svg>
 <strong>MAC ${num(row.mac, 3)}</strong><p>Digitisation check · ${row.offsetRange.map((v) => num(v, 3)).join('–')}</p></div>`;
}
function structural(q) {
    if (q.tower)
        return `<h3>Does each floor move in the right direction?</h3>
 <p>Solid green shows offsets read from the Nara survey. Dashed brown shows the model. Each curve is scaled to its largest displacement and aligned in sign. The vertical scale counts floors. A ±3 pixel perturbation at each level gives the range shown for the 32 corner combinations.</p>
 <div class="shapes">${q.tower.shapes.map(chartShape).join('')}</div>
 <p class="warn">The third period is close, but the floor pattern is poor. A good frequency match can hide a wrong mode shape.</p>
 <p>Equivalent storey weights, bottom to top, were ${q.tower.weights.join(', ')} kN. Treating the entire additional 112 kN post and spire as top mass and refitting the first two periods gives ${num(q.heavy.periods[2], 3)} s for the third. This is a sensitivity case. The sources may share field observations.</p>`;
    if (q.frame)
        return `<p>The 2025 ultrasonic study of ancient Pentelic stone reports directional ranges. With the same idealized geometry, the corresponding rigid-shaft frequencies span ${q.marble.normal.hz.map((v) => num(v)).join('–')} Hz across the layers and ${q.marble.parallel.hz.map((v) => num(v)).join('–')} Hz along them. This sensitivity calculation does not recalibrate any airborne loss.</p><p>With an additional shaft-equivalent spring at each end and the original west scale, east in-plane, east transverse and north in-plane predictions become ${q.restrained.map((v) => num(v)).join(', ')} Hz. The survey did not measure that restraint. Its west peak cannot identify all the joints.</p>`;
    if (q.stone)
        return `<p>Samples at the Ramesses III temple give 18–25% porosity and 1,500–1,870 kg/m³ density. Substituting those densities into the loose-block calculation yields ${q.proxy.modulus.map((v) => num(v)).join('–')} GPa. These specimens are from another building in the complex.</p><p>A constant transit time fitted on ${q.stone.samples.length} paths through M1-3615 is ${num(q.stone.fittedUs, 1)} µs per 10 cm. Test it on 31 other direct paths, grouped by block. The separate crack traverse, including a reported zero, and all semidirect paths are excluded.</p>${table(
            ['Other block', 'Paths', 'Mean transit, µs', 'Bias, µs', 'MAE, µs'],
            q.stone.specimens.map((r) => [
                r.block,
                r.values.length,
                num(r.meanUs),
                num(r.biasUs),
                num(r.maeUs),
            ]),
        )}`;
    return '';
}
function alternate(d, id) {
    if (!d.scenarios) return '';
    const q = d.residence,
        s = d.spectral;
    return (
        (s
            ? `<h3>Predict one frequency at a time</h3>
 <p>Withhold an entire band and predict its mean decay using the other usable bands. A bounded effective loss trend gives ${num(s.mae)} s mean absolute error, against ${num(s.rawMae)} s raw, over ${s.n} of ${s.folds.length} bands. A prediction requires three other bands with a bracketed solution. No receiver is withheld in this test.</p>
 ${table(
     ['Hz', 'Other bands used, Hz', 'Source, s', 'Raw, s', 'Predicted, s', 'Δ, s'],
     s.folds.map((r) => [
         r.hz,
         r.train.join(', '),
         num(r.observed),
         num(r.raw),
         num(r.predicted),
         num(r.delta),
     ]),
 )}
 ${id === 'rome' ? `<p class="warn">The octave calculation averages energy at twelve logarithmically spaced frequencies. A single 4 kHz tone would lose 60 dB to air over ${num(d.scenarios[0].air.airOnlySeconds[5])} s of travel at 20 °C and 50% humidity. The whole octave decays differently. A single-frequency limit cannot rule out a longer octave result.</p>` : `<p>Three portals and four front supports follow the archaeological description. The 4.9 m stupa follows the account attributed to Kail. A separate 6.7 m alternative tests the ASI description. Their reference levels remain uncertain. The two ear heights are 1.2 and 1.5 m. Eight positions per height include both aisles, the nave and the rear passage. The 86 ft Gazetteer case also changes the width and crown. The 86½ ft case changes the length alone.</p>`}`
            : '') +
        `<h3>How the assumptions affect the simulation</h3>
 <p>Each row gives a mean over resolved pairs at 500 Hz. Escape is the energy fraction that leaves from the first source within 12 reflections in a 2,048-ray diagnostic. The two loss cases scale surface absorption. An isolated room can drop out of the mean.</p>
 ${table(
     ['Case', 'T20 pairs', 'T20, s', 'C80, dB', 'Escape', ...(id === 'rome' ? ['4 kHz T30, s'] : [])],
     d.scenarios.map((v) => [
         v.label,
         v.t20.valid + ' / ' + d.pairs.length,
         num(v.t20.mean),
         num(v.c80.mean),
         num(100 * v.escape, 1) + '%',
         ...(id === 'rome' ? [num(v.highT30.mean)] : []),
     ]),
 )}
 ${id === 'rome' ? '<p>Warm and humid uses 28 °C and 80% relative humidity. Cool and dry uses 12 °C and 35%. The historical conditions are unknown.</p>' : ''}
 <h3>Independent calculation of stored energy</h3>
 <p>Release unit energy at each of ${q.rows.length} positions. Integrate the energy remaining throughout the space at 500 Hz. Coupled rooms give ${num(q.diffuse, 3)} s on average. Tracing individual rays gives ${num(q.short, 3)}–${num(q.long, 3)} s. The difference between the two ray conventions is how far an escaping ray travels after its last reflection.</p>
 <p>These methods share a mesh and materials. The comparison measures numerical disagreement. It cannot validate a historical room. The times are energy integrals, distinct from T20.</p>
 ${folded(
     'All source locations · energy residence in seconds',
     table(
         ['Coordinates, m · X Y Z', 'Zone', 'Rooms', 'Last hit', 'Outer box', 'Repeat Δ'],
         q.rows.map((r) => [
             r.L.map((x) => num(x, 1)).join('　'),
             r.zone,
             num(r.diffuse, 3),
             num(r.short, 3),
             num(r.long, 3),
             num(r.repeat, 3),
         ]),
     ) +
         '<p>Repeat Δ is the absolute difference between two runs of 1,024 rays each using the last-hit convention.</p>',
 )}`
    );
}

function rendering(id) {
    const r = renderedDecay[id];
    if (!r) return '';
    return folded(
        'Stereo playback check · ' + r.metric.toUpperCase(),
        `<p>Three model positions, both ears, 48 kHz and full room return. Re-measure the rendered impulse and compare it with the numerical energy decay. This checks the signal path separately from the field comparison. ${id === 'epidaurus' ? 'These S2 tests use four launches. Other map estimates do not change the sound.' : 'The new profile is active.'} A missing slope is excluded from the mean.</p>` +
            table(
                ['Hz', 'Usable ears of six', 'Mean absolute difference, s'],
                r.results.map((v, i) => [bands[i], v.n, num(v.mae, 3)]),
            ),
    );
}
function section([id, d], index) {
    const s = surveys[id],
        key = s.metric,
        measured = d.series?.[key];
    const score = d.fit
        ? `<p class="score">${num(d.rawMae)} → ${num(d.profileMae)} s <small>Mean absolute error on ${measured.filter((q) => q.role === 'other band').length} other bands</small></p>`
        : '';
    const room = measured
        ? `<div class="grid"><div>${plot(measured)}<div class="legend">◯ Field　<b>– – Raw</b>　${d.fit ? '<strong>━ Profile</strong>' : ''}</div><p>${d.pairs.length} simulated pairs · Hz horizontally, seconds vertically.</p></div><div>${bandTable(key, d)}</div></div>`
        : '';
    let support = '';
    if (d.check) {
        const q = d.check;
        support =
            `<p>${q.method || 'T20 uses 500 Hz and 1 kHz. C80 uses 500 Hz to 2 kHz. Orchestra timing is relative to the direct path. The far observation is the midpoint of a reported interval.'}</p>` +
            comparison(q.rows);
        if (q.convergence)
            support += `<p class="warn">The outdoor decay is unresolved as a venue average. At 8,192 rays ${q.convergence[2].role}. At 16,384 rays ${q.rows[2].role}. The resolved subset changes with ray count. The estimated C80 uses S1 alone.</p>`;
        if (q.dynamicGPa)
            support += `<p>Inferred dynamic modulus spans ${q.dynamicGPa.map((v) => num(v)).join('–')} GPa under the assumed density and Poisson ratio. The standing columns retain a separate material prior.</p>`;
        if (q.rigidHz)
            support += `<p>The nominal continuous-member calculation gives ${num(q.rigidHz)} Hz. The two stiffness ratios inferred at the west colonnade are ${q.factors.map((v) => num(v, 3)).join(' and ')}.</p>`;
    }
    return `<article id="${id}">${header(String(index + 1).padStart(2, '0') + ' / ' + name(id) + '　·　' + s.category, d.title)}<div class="grid"><div><h3>${s.scope}</h3><p>${s.note}</p>${score}</div>${photos[index]}</div>
        ${d.romeStudy ? pantheon(d) : room}${id === 'kanheri' ? caveProfile() : ''}${d.spatial ? fieldMaps() : ''}${siteData(id)}${rendering(id)}${support}${d.check ? structural(d.check) : ''}${alternate(d, id)}
        ${
            measured
                ? Object.keys(d.series)
                      .filter((k) => k !== key)
                      .map((k) => folded(k.toUpperCase() + ' comparison', bandTable(k, d)))
                      .join('')
                : ''
        }
        ${d.positions ? folded('Single-slope field decays at individual positions', comparison(d.positions.map((q) => ({ ...q, predicted: q.profile, role: 'profile T30 proxy' })))) : ''}
        ${d.rendered ? performance(d) : ''}
        ${
            d.portico
                ? folded(
                      'Portico shaft dimensions · 11.7 m long',
                      table(
                          ['Shaft', 'Lower radius, m', 'Upper radius, m', 'Basis'],
                          d.portico.map((v) => [
                              v.id,
                              num(v.lower, 3),
                              num(v.upper, 3),
                              v.measured ? 'Table 1' : 'Mean proxy',
                          ]),
                      ),
                  )
                : ''
        }
${folded('Geometry · ' + d.geometry.length + ' checks', comparison(d.geometry))}
        ${folded(
            'Material absorption by octave',
            table(
                ['Finish', ...bands],
                d.finishes.map((f) => [f.label, ...f.alpha.map((v) => num(v, 3))]),
            ),
        )}
        <div class="refs">${s.sources.map(([label, url]) => `<a href="${url.replaceAll('&', '&amp;')}">${label} ↗</a>`).join('')}</div>
        <a href="#top" class="back">↑ Overview</a>
    </article>`;
}
const data = Buffer.from(
    JSON.stringify(
        {
            surveys,
            results: checks,
            external,
            predicted,
            patras,
            firstModel,
            secondModel,
            offset,
            decay,
            localStudy,
            rawModels,
            remaining,
            longDecay,
            reverse,
            calibrated,
            calibration,
            balloons,
            sources,
            stability,
            dense,
            ambient,
            arcData,
            renderedDecay,
            pool1,
            pool2,
        },
        null,
        2,
    ),
).toString('base64');
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Cantus · Field comparisons</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui;color:#17383c;background:#f9f7f1}header{background:#0d3034;color:#faf5e9}header div,main{width:min(1090px,92%);margin:auto}header div{padding:42px 0}header a{color:#9ee1dc}h1,h2,.score{font:normal clamp(32px,4.5vw,54px)/1.06 Georgia;margin:14px 0}h2{font-size:clamp(30px,4vw,40px)}h3{margin:.5em 0}p{max-width:78ch}a{color:#00685a;text-underline-offset:3px}article,section{border-top:1px solid #bacbc4;padding:36px 0}nav,.refs{display:flex;flex-wrap:wrap;gap:8px 20px;margin:24px 0}nav a,.label,header span,.back{font-size:13px;letter-spacing:1.2px;text-transform:uppercase;font-weight:650}.label,b{color:#865328}strong{color:#00695b}header span{color:#efd4a3}.grid{display:grid;grid-template-columns:1fr 1fr;gap:28px;align-items:center;margin:15px 0}img,svg{width:100%;display:block}img{border-radius:3px}svg text{font:13px system-ui;fill:#345254}.legend,.refs,.score small{font:14px/1.5 system-ui}.legend{text-align:center}.score{font-size:34px;color:#007465}.score small{display:block;color:#354c52}.scroll{overflow:auto}table{font:14px/1.5 system-ui;font-variant-numeric:tabular-nums;border-collapse:collapse;width:100%}td,th{padding:8px 6px;border-bottom:1px solid #d8e1db;text-align:right}th:first-child{text-align:left}thead{background:#e1ece4}tbody th{font-weight:550}details{border-top:1px solid #ccd7cf;padding:10px 0}summary{cursor:pointer;font-weight:550}details[open] summary{margin-bottom:14px}.warn{border-left:3px solid #ad7446;padding-left:16px}footer{padding:16px;border-top:1px solid #aac6be;font-size:14px} @media(max-width:760px){.grid{grid-template-columns:1fr;gap:10px}body{font-size:15px}td,th{font-size:12px;padding:6px 4px}article{padding:26px 0}}@media print{article{break-before:page}details>*,details:not([open])>*{display:block}tr,img,svg{break-inside:avoid}header{color:#123;background:none}img{max-width:320px}}
.grid>*{min-width:0}.shapes{display:grid;grid-template-columns:repeat(3,1fr);gap:22px}.shapes p{font-size:14px;margin:2px 0}.shapes>div,.map>div{padding:14px 15px;background:#f2f1e9;border-radius:6px}.map h3,.shapes h3{font-size:16px;text-align:center}.readout{background:#17383c;color:#fff6df;padding:16px;border-radius:5px;font-size:15px;font-variant-numeric:tabular-nums}.readout input{width:min(310px,93%);accent-color:#e7bd80;vertical-align:middle;margin-left:10px}.readout output{display:block;margin-top:6px}.seat{cursor:pointer;stroke:#f6f5ed;stroke-width:.7}.seat.chosen,.seat:hover{stroke:#9d2916;stroke-width:3.8} @media(max-width:640px){.shapes{grid-template-columns:1fr}.shapes svg{max-width:250px;margin:auto}.readout input{margin-left:0}}
.controls{display:flex;align-items:center;gap:20px;flex-wrap:wrap;background:#e1ece4;padding:16px}.controls label{font-size:14px;font-weight:600}.controls select{display:block;font:16px system-ui;background:#fffdfa;color:#17383c;padding:7px;border:1px solid #79958f;border-radius:4px;margin-top:4px;max-width:100%}.mapEmitter text{font-weight:bold}
</style></head><body><header id="top"><div><span>Cantus　/　Directional edition　·　December 2026</span><h1>Field comparisons</h1>
<p>Eleven buildings and ${entries.reduce((n, [, d]) => n + d.geometry.length, 0)} dimensional checks. Explore the <a href="#epidaurus">Epidaurus receiver maps</a>, compare <a href="#nara">pagoda mode shapes</a> or inspect the <a href="#rome">Pantheon high-frequency test</a>.</p>
<a href="Cantus%20Live.html">Open Cantus</a>　　 <a href="data:application/json;base64,${data}" download="Cantus-surveys.json">Download observations and results</a></div></header>
<main><nav>${ids.map((id) => link(id)).join('')}</nav><section>${header('01　/　Findings', 'How well do the other bands agree?')}
<p>Cantus adjusted late energy loss at 250 Hz and 2 kHz. The table compares mean absolute errors in seconds on the other reported bands. All five comparisons use published averages from the same campaign. Hampi uses a volume proxy. Different measurement methods limit cross-site comparisons.</p>
${table(
    ['Site', 'Measure', 'Other bands', 'Raw, s', 'Profile, s'],
    entries
        .filter(([, d]) => d.fit)
        .map(([id, d]) => [
            link(id),
            surveys[id].metric.toUpperCase(),
            d.series[surveys[id].metric].filter((q) => q.role === 'other band').length,
            num(d.rawMae, 3),
            num(d.profileMae, 3),
        ]),
)}
<p>Explore <a href="#epidaurus">seat decay</a> across two source maps, compare the <a href="#rome">4 kHz estimate</a> with the Pantheon graph and test <a href="#kanheri">unseen octave bands</a> in Cave 3. Rome and Kanheri each have a separate late decay profile in Cantus Live. Karnak, the Parthenon and Hōryū-ji have material or vibration evidence without a matching airborne room measurement.</p>
<p class="warn">A small decay error cannot establish source direction, clarity, the exact surface material, structural safety or the sound of a lost historical interior. No fieldwork was performed for this edition.</p>
${folded('Methods and reading the charts', `<p>Field gives published numbers or approximate figure readings. Raw uses the revised geometry and material priors. Some papers also derived material inputs by calibration. For the five sites listed above, Profile adjusts only late-field losses using bounded positive factors from 0.35 to 4. Intervening bands use logarithmic interpolation of the two factors. Outside the fit range, the nearest factor is held constant. Error is model minus field, using the profile where shown. A dash indicates missing or unresolved data.</p><p>Decay times are extrapolations to 60 dB. T10, T20 and T30 regress from −5 dB to −15, −25 and −35 dB respectively. EDT uses the first 10 dB. C80 splits energy at 80 ms. D50 gives the energy fraction before 50 ms. Rome has an unspecified decay interval, so T30 is only a proxy. Unless indicated otherwise, conditions use 20 °C, 50% RH and standard pressure. Probe coordinates are approximate or synthetic. The data file gives every simulated pair in metres with Y up. The geometry tables distinguish inputs from useful comparisons of differing scope.</p>`)}
</section>${entries.map(section).join('')}<footer>Cantus · Numerical study. See the <a href="Cantus%20Architecture%20Guide.html">architecture guide</a> for the York experiment and solver limits.</footer></main><script>
const maps=${JSON.stringify(
    [firstModel, secondModel].map((q, i) =>
        q.rows.map((v, j) => {
            const r = i ? offset.records[j] : external.rows[j];
            const row = (i ? pool2 : pool1).rows[j],
                trend = (i ? decay.epidaurus.s2 : decay.epidaurus.s1).rows[j];
            return [
                r.radius,
                r.degrees,
                ...[r, v.transport, v.baseline, v.repeat, row].flatMap((x) => [x.c80, x.t20]),
                row.c80,
                trend.radial,
                row.c80,
                trend.ring,
                row.c80,
                trend.sector,
                ...(() => {
                    const a = localStudy.epidaurus[i ? 's2' : 's1'].rows[j];
                    const m = calibrated[i ? 's2' : 's1'].rows[j];
                    const raw = options8.map((k) => rawModels[k][i ? 's2' : 's1'].rows[j]);
                    const fine = dense[i ? 's2' : 's1'].rows[j];
                    return [
                        a.c80.aperture,
                        a.t20.aperture,
                        fine.c80,
                        fine.t20,
                        m.c80,
                        m.t20,
                        ...raw.flatMap((r) => [r.c80, r.t20]),
                        a.quality.join(' / '),
                        fine.quality.map((q) => q.status).join(' / '),
                        m.quality.join(' / '),
                        ...raw.map((r) => r.quality.join(' / ')),
                        m.radii.join(' and '),
                        m.beta,
                        ...raw.map((r) => r.t30),
                    ];
                })(),
            ];
        }),
    ),
)};
const slider=document.getElementById('seat'),readout=document.getElementById('readout'),source=document.getElementById('mapSource'),method=document.getElementById('mapModel');
const order=${JSON.stringify(
    ['s1', 's2'].map((k) => {
        const v = localStudy.epidaurus[k];
        return {
            oldWorst: v.oldWorst[0] - 1,
            worst: v.worst[0] - 1,
            calibrated: calibration.epidaurus[k].worst[0] - 1,
            combined: ensemble.score[k].t20.worst[0] - 1,
            finite: finite.score[k].t20.worst[0] - 1,
        };
    }),
)};
const colors=['#392f60','#414581','#405f92','#346e8e','#2f828a','#258d7e','#2d9970','#60ab63','#84b959','#b8c950','#f0d064'];
const f=x=>x===null?'—':x.toFixed(2);
function showSeat(n){
 const data=maps[+source.value][n],offset=4+2*Number(method.value);
 document.querySelectorAll('.chosen').forEach(d=>d.classList.remove('chosen'));
 document.querySelectorAll('[data-seat="'+n+'"]').forEach(d=>d.classList.add('chosen'));
 slider.value=Number(n)+1;
 readout.textContent='Point '+slider.value+' of 228　·　'+data[0]+' m at '+data[1]+'°　·　C80 '+f(data[2])+' / '+f(data[offset])+' dB　·　T20 '+f(data[3])+' / '+f(data[offset+1])+' s';
 if(+method.value>=7){
   const error=data[3]===null||data[offset+1]===null?'—':f(data[offset+1]-data[3])+' s';
   readout.textContent+='　·　T20 error '+error+'　·　500 Hz / 1 kHz '+data[32+(+method.value-7)];
   if(+method.value===9)readout.textContent+='　·　Donor radii '+data[39]+' m　·　Rate '+f(data[40])+' /s';
   if(+method.value>=10)readout.textContent+='　·　Raw T30 '+f(data[41+(+method.value-10)])+' s';
 }
}
function update(){
 document.querySelectorAll('.map svg').forEach((svg,i)=>{
 const index=i<2?0:1, offset=i%2?4+2*Number(method.value):2;
 svg.querySelectorAll('.seat').forEach(d=>{
 const n=+d.dataset.seat,v=maps[+source.value][n][offset+index],max=index?2:20;
 d.setAttribute('fill',v===null?'#bbb':colors[Math.min(10,Math.max(0,Math.floor(11*v/max)))]);
 d.firstElementChild.textContent='Point '+(n+1)+' · '+f(v)+(index?' s':' dB');
 });
 if(i%2){
    const label=method.selectedOptions[0].text;
    const heading=(index || +method.value<4 || +method.value>=7 ? label : 'Four launches')+' · '+(index?'T20':'C80');
    svg.previousElementSibling.textContent=heading;
    svg.setAttribute('aria-label',heading);
 }
 const marker=svg.querySelector('.mapEmitter');
 marker.setAttribute('transform',+source.value?'translate(-23 14.2)':'translate(0 0)');
 marker.querySelector('text').textContent=+source.value?'S2':'S1';
 });
 showSeat(slider.value-1);
}
document.getElementById('worst').addEventListener('change',e=>{
 const key=e.target.value;
 if(!key)return;
 method.value=key==='finite'?'13':key==='combined'?'12':key==='calibrated'?'9':'7'; slider.value=String(order[+source.value][key]+1);
 e.target.value='';update();
});
source.addEventListener('change',update);
method.addEventListener('change',update);
slider.addEventListener('input',()=>showSeat(slider.value-1));
document.addEventListener('click',e=>{if(e.target.matches('.seat'))showSeat(e.target.dataset.seat)});
update();
</script></body></html>`;
await mkdir('reports', { recursive: true });
await writeFile('reports/Cantus Field Comparisons.html', html);
await writeFile('reports/Cantus Epidaurus seat errors.csv', seatCSV);
