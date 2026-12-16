import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from '../atlas/buildings.mjs';
import { bands, places } from '../atlas/catalog.mjs';
import { mechanics } from '../atlas/design.mjs';
import { details, metrics } from '../atlas/interface.mjs';
import { microphones } from '../atlas/york.mjs';

// Real model, fixed acoustic readings. These tests exercise the presentation
// contract without tracing rays, creating WebGL resources or asking for audio.
function room(id, options = {}) {
    const g = build({ id, ...options }, false);
    const [x, y, z] = g.probe?.L ?? [];
    const pose = g.probe ? { x, y, z } : g.pose(g.c.station);
    return {
        g,
        c: g.c,
        pose,
        structure: mechanics(g),
        deflection: '0.200',
        art: { triangles: 0 },
        aim: { t30: 2.4, c80: 0 },
        solution: {
            a: 0,
            b: 0,
            L: [pose.x, pose.y, pose.z],
            openAir: g.outside,
            route: { direct: 7, speed: 343, visible: true, events: [] },
            response: bands.map(() => ({ t30: 6, edt: 5, c80: 3, t20: 6, t20r2: 1 })),
        },
    };
}
const panel = (s, pane) => details({ ...s, pane });

test('all twelve buildings keep their own editable controls and survey access', () => {
    assert.equal(places.length, 12);
    for (const { id } of places) {
        const s = room(id);
        const plan = panel(s, 'building');
        const edited = panel(room(id, { mode: 'custom' }), 'building');
        const physics = panel(s, 'physics');
        const interior = ['hampi', 'cordoba'].includes(id);
        assert.doesNotMatch(plan, /data-key="width"/, id);
        assert.match(edited, /data-key="width"/, id);
        assert.equal(
            edited.includes('data-key="door"'),
            !['hampi', 'istanbul', 'epidaurus'].includes(id),
            id,
        );
        assert.equal(edited.includes('data-key="ceiling"'), id !== 'epidaurus', id);
        assert.equal(plan.includes('value="survey"'), interior, id);
        assert.equal(physics.includes('data-key="visitors"'), id === 'rome', id);
        assert.equal(physics.includes('data-key="stupa"'), id === 'kanheri', id);
        assert.equal(physics.includes('data-key="campaign"'), id === 'epidaurus', id);
        assert.equal(physics.includes('data-key="probe"'), !interior && id !== 'york', id);
        for (const html of [plan, physics])
            assert.equal(html.includes('data-do="evidence"'), id !== 'york', id);
        if (id === 'york') continue;
        const survey = panel(s, 'evidence');
        assert.match(survey, /data-do="survey-export"/, id);
        assert.equal(survey.includes('data-do="spectrum-fit"'), ['rome', 'kanheri'].includes(id), id);
        assert.equal(
            survey.includes('data-do="survey-fit"'),
            ['pattadakal', 'hampi', 'cordoba', 'istanbul', 'paris'].includes(id),
            id,
        );
    }
});

test('survey interiors expose study pairs, fitted profiles and their own opening controls', () => {
    for (const [id, opening] of [
        ['hampi', 'Missing panel span'],
        ['cordoba', 'Bay pitch'],
    ]) {
        const s = room(id, { mode: 'survey' });
        assert.match(panel(s, 'physics'), /data-key="probe"/);
        const fitted = panel({ ...s, fit: { kind: 'survey', after: bands.map(() => 2.2) } }, 'physics');
        assert.match(fitted, /Profile mean · T30/);
        assert.match(fitted, /data-do="unfit"/);
        assert.doesNotMatch(fitted, /data-do="fit"/);
        const custom = room(id, { mode: 'custom', surveyBase: true });
        assert.ok(panel(custom, 'building').includes('aria-label="' + opening + '"'));
        assert.doesNotMatch(
            panel(room(id, { mode: 'custom' }), 'building'),
            /Missing panel span|Bay pitch/,
        );
    }
});

test('Epidaurus preserves S1 and S2 map estimates while walking changes the live reading', () => {
    for (const [campaign, estimate] of [
        ['s1', '8.10 dB · T20 1.36 s'],
        ['s2', '10.88 dB · T20 1.23 s'],
    ]) {
        const s = room('epidaurus', { campaign, probe: 0, sampling: 'finite', temp: 14, rh: 86 });
        const physics = panel(s, 'physics');
        assert.ok(physics.includes('value="' + campaign + '" selected'));
        assert.match(physics, /value="calibrated"/);
        const atSeat = metrics(s);
        assert.ok(atSeat.includes('Point 1 · ' + campaign.toUpperCase()));
        assert.ok(atSeat.includes('Map estimate · C80 ' + estimate));
        assert.match(atSeat, /Live model · C80 3.00 dB/);
        assert.match(atSeat, /Uncalibrated · finite returns/);
        s.solution.L[0] += 1;
        s.solution.response[2].c80 = -1;
        const moved = metrics(s);
        assert.ok(moved.includes('Map estimate · C80 ' + estimate));
        assert.match(moved, /After walking · C80 1\.00 dB/);
        assert.match(moved, /data-do="calibrated-miss"/);
    }
    const monitor = panel(room('epidaurus', { probe: 0, pattern: 'monitor' }), 'physics');
    assert.match(monitor, /R1 .*published C80/);
    assert.doesNotMatch(monitor, /value="calibrated"/);
});

test('York reference controls and signed decay comparisons follow the active measurement', () => {
    const s = room('york');
    const research = panel({ ...s, pose: microphones[0] }, 'physics');
    assert.match(research, /value="0" selected>R01/);
    assert.match(research, /data-do="york"/);
    const custom = room('york', { mode: 'custom' });
    assert.doesNotMatch(panel(custom, 'physics'), /data-do="york"|data-key="survey"/);
    assert.doesNotMatch(metrics(custom), /ΔT s/);
    assert.match(metrics(s), /published spatial average/);
    assert.match(metrics(s), /<th>125<\/th>(?:<td>[^<]*<\/td>){3}<td>1\.00<\/td>/);
    s.measured = { source: 'Local measurement', t30: bands.map(() => 6.25) };
    assert.match(metrics(s), /the local measurement/);
    assert.match(metrics(s), /<td>-0\.25<\/td>/);
    assert.match(panel(s, 'physics'), /data-do="forget"/);
});

test('permission, source frequency and monitor direction track source state', () => {
    function sourcePanel(s, permission, source) {
        return panel(
            { ...s, permission, host: { info: () => ({ source, hz: 220, wet: 0.5 }) } },
            'source',
        );
    }
    const indoor = sourcePanel(room('rome'), false, 'score');
    assert.match(indoor, /data-key="permission"/);
    assert.doesNotMatch(indoor, /data-key="permission"[^>]*checked|data-key="tone"|value="monitor"/);
    const free = sourcePanel(room('epidaurus', { pattern: 'monitor' }), true, 'tone');
    assert.match(free, /data-key="permission"[^>]*checked/);
    assert.match(free, /data-key="tone"[^>]*value="220"/);
    assert.match(free, /data-key="orientation"/);
    const fixed = sourcePanel(room('epidaurus', { pattern: 'monitor', probe: 0 }), true, 'tone');
    assert.doesNotMatch(fixed, /data-key="orientation"/);
});

test('design search uses clarity outdoors and the archive reports the pinned 500 Hz comparison', () => {
    const s = room('paris');
    assert.match(panel(s, 'design'), /data-key="targetT"/);
    const outside = room('epidaurus');
    const search = panel({ ...outside, task: 'search' }, 'design');
    assert.match(search, /data-key="targetC"/);
    assert.doesNotMatch(search, /data-key="targetT"/);
    assert.match(search, /Searching/);
    assert.doesNotMatch(panel(s, 'archive'), /Current ·/);
    s.solution.response[2].t30 = 3.45;
    s.comparison = { name: 'Pinned hall', decay: 1.23 };
    assert.match(panel(s, 'archive'), /Pinned hall · 1\.23 s at 500 Hz\. Current · 3\.45 s/);
});
