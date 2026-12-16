import assert from 'node:assert/strict';
import test from 'node:test';
import { Studio } from '../atlas/studio.mjs';

test('rejecting a project fit leaves the active view and feedback unchanged', () => {
    // Exercise the project boundary without starting the renderer or its workers.
    const studio = Object.create(Studio.prototype);
    const project = {
        format: 'cantus/architecture/1',
        c: { id: 'rome', mode: 'reference' },
        mode: 'section',
        feedback: 'frozen',
    };
    const band = Array(6).fill(1);
    const fit = { id: 'rome', scales: band, before: band, after: band, target: band };
    let loads = 0;
    studio.load = () => loads++;
    for (const lens of ['walk', 'orbit']) {
        for (const feedback of ['live', 'off']) {
            studio.lens = lens;
            studio.feedback = feedback;
            for (const invalid of [
                { scales: null },
                { scales: [0.14, 1, 1, 1, 1, 1] },
                { scales: [1, 1, 1, 1, 1, 6.01] },
                { before: band.slice(1) },
                { after: 'unknown' },
                { target: [1, 1, '2', 1, 1, 1] },
            ]) {
                assert.throws(
                    () => studio.restore({ ...project, fit: { ...fit, ...invalid } }),
                    /Invalid loss coefficients/,
                );
                assert.equal(loads, 0);
                assert.deepEqual([studio.lens, studio.feedback], [lens, feedback]);
            }
        }
    }
    studio.restore({ ...project, fit });
    assert.equal(loads, 1);
    assert.deepEqual([studio.lens, studio.feedback], [project.mode, project.feedback]);
});

// Record commands at the room boundary. No meshes, devices or solver jobs
// are needed to check seat numbering, configuration or export contents.
function studioFor(id, config = {}) {
    const calls = [];
    const record =
        (action) =>
        (...args) => {
            calls.push([action, ...args]);
        };
    const studio = Object.assign(Object.create(Studio.prototype), {
        c: { id, mode: 'reference', ...config },
        g: {},
        lens: 'orbit',
        calls,
        host: {
            info: () => ({}),
            source: record('source'),
            download: record('download'),
            stop: record('stop'),
            edit: record('edit'),
        },
        load: record('load'),
        panel: record('panel'),
        message: record('message'),
    });
    return studio;
}
test('only a confirmed microphone can switch the source to mic', async () => {
    const s = studioFor('rome');
    await assert.rejects(s.act('mic'), /Confirm permission/);
    assert.deepEqual(s.calls, []);
    for (const name of ['silence', 'tone', 'score', 'mic']) {
        s.permission = name === 'mic';
        await s.act(name);
        assert.deepEqual(s.calls.splice(0), [
            ['source', name],
            ['panel', 'source', true],
        ]);
    }
});
test('seat maps retain weather and move between recorded one-based error ranks', async () => {
    for (const [command, sampling] of [
        ['finite-map', 'finite'],
        ['edge-map', 'ensemble'],
        ['calibrated-map', 'calibrated'],
        ['offset-map', 'aperture'],
    ]) {
        const s = studioFor('epidaurus');
        await s.act(command);
        assert.equal(s.lens, 'walk');
        assert.deepEqual(s.calls, [
            ['load', { id: 'epidaurus', campaign: 's2', probe: 0, temp: 14, rh: 86, sampling }],
            ['panel', 'physics'],
        ]);
    }
    for (const [command, campaign, sampling, seat, next, result] of [
        ['largest-miss', 's1', 'single', 38, 26, 'aperture'],
        ['largest-miss', 's2', 'calibrated', 95, 197, 'calibrated'],
        ['previous-miss', 's2', 'aperture', 209, 10, 'aperture'],
        ['calibrated-miss', 's2', 'aperture', 204, 3, 'calibrated'],
        ['edge-miss', 's1', 'directional', 11, 2, 'directional'],
        ['edge-miss', 's2', 'edges', 204, 12, 'edges'],
        ['edge-miss', 's2', 'ensemble', 204, 226, 'ensemble'],
        ['edge-miss', 's2', 'finite', 166, 144, 'finite'],
        ['edge-miss', 's2', 'aperture', 0, 204, 'ensemble'],
    ]) {
        const s = studioFor('epidaurus', { campaign, sampling, probe: seat - 1 });
        s.g.threeCentres = seat !== 0;
        await s.act(command);
        assert.equal(s.lens, 'walk');
        assert.deepEqual(s.calls, [
            [
                'load',
                { id: 'epidaurus', campaign, probe: next - 1, sampling: result, temp: 14, rh: 86 },
            ],
            ['panel', 'physics'],
        ]);
    }
    for (const [id, cmd] of [
        ['rome', 'finite-map'],
        ['epidaurus', 'edge-miss'],
        ['kanheri', 'curve-fit'],
        ['york', 'survey-load'],
    ]) {
        const s = studioFor(id, { campaign: 'patras' });
        await s.act(cmd);
        assert.deepEqual(s.calls, []);
        assert.equal(s.lens, 'orbit');
    }
});
test('survey loads preserve the selected room, source and optional profile', async () => {
    for (const [id, mode, source, station, pattern] of [
        ['cordoba', 'survey', 0, 1, 'omni'],
        ['hampi', 'survey', 1, 0, 'omni'],
        ['epidaurus', 'reference', 1, 0, 'monitor'],
    ]) {
        for (const action of ['survey-load', 'survey-fit']) {
            const s = studioFor(id);
            await s.act(action);
            const [[load, cfg, pose, fit], panel, [method, message]] = s.calls;
            assert.equal(load, 'load');
            assert.deepEqual(cfg, { id, mode, source, station, probe: 0, pattern });
            assert.equal(pose, null);
            assert.equal(Boolean(fit), action === 'survey-fit' && id !== 'epidaurus');
            assert.deepEqual(panel, ['panel', 'physics']);
            assert.equal(method, 'message');
            assert.match(message, fit ? /profile applied/ : /model loaded/);
        }
    }
});
test('survey exports keep room-specific evidence and names', async () => {
    for (const id of ['epidaurus', 'rome', 'kanheri']) {
        const s = studioFor(id);
        await s.act('survey-export');
        const [[method, file, name]] = s.calls;
        assert.equal(method, 'download');
        assert.equal(file.type, 'application/json');
        assert.equal(name, id + '.survey.json');
        const data = JSON.parse(await file.text());
        assert.ok(data.survey && data.results && data.decay);
        assert.equal('ambient' in data, id === 'rome');
        assert.equal('uncalibrated' in data, id === 'epidaurus');
        if (data.uncalibrated)
            assert.deepEqual(Object.keys(data.uncalibrated), [
                'direction',
                'revised',
                'ensemble',
                'finite',
            ]);
    }
});
