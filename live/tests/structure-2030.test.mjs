import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeEvents, harmonicBoundaries, serializeAnalysis, deserializeAnalysis } from '../maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { validateBuildingModel } from '../maker/schema.mjs';
import { noteStatus } from '../maker/review-score.mjs';

test('Chord affinity is equivariant under pitch rotation and ignores rests and ambiguous roots', () => {
    const bins = (...indices) => ({ chroma: Array.from({ length: 12 }, (_, i) => +indices.includes(i)) });
    for (let root = 0; root < 12; root++) {
        const rotate = (...indices) => bins(...indices.map(i => (i + root) % 12));
        const a = rotate(7, 11, 2);
        const b = rotate(0, 4, 7);
        const h = harmonicBoundaries([a, a, b, b]);
        assert.equal(h[2].cadence, 1);
        assert.ok(h[2].novelty > h[1].novelty && h[2].novelty > h[3].novelty);
        assert.equal(harmonicBoundaries([b, a])[1].cadence, 0);
        assert.equal(harmonicBoundaries([rotate(7, 2), b])[1].cadence, 0);
        assert.equal(harmonicBoundaries([rotate(7, 11, 10, 2), b])[1].cadence, 0);
        assert.deepEqual(harmonicBoundaries([bins(), b])[1], { novelty: 0, cadence: 0 });
    }
});

test('Two sustained comb spectra yield a reproducible section boundary', () => {
    const probes = [71, 112, 265, 481, 989, 1811, 4199, 7389].map((hz, i) => {
        const start = (i % 2) * 14;
        return { hz, start, end: start + 14, power: 1 };
    });
    const a = analyzeEvents(probes, 28);
    assert.ok(a.sections.some(s => s.start === 14 && s.reason.includes('harmonic shift')));
    assert.deepEqual(a.similarity.harmony, analyzeEvents(probes.reverse(), 28).similarity.harmony);
    assert.deepEqual(deserializeAnalysis(serializeAnalysis(a)).sections, a.sections);
});

test('Concurrent labelled probes shape three strata with the register switch and floor datum intact', () => {
    const probes = [70, 275, 919].map((hz, i) => ({ hz, voice: String(i), start: 0, end: 1, power: 1 }));
    const a = analyzeEvents(probes, 1);
    assert.deepEqual(a.strata.voices.map(v => v.stratum), ['plinth', 'arcade', 'lantern']);
    assert.equal(a.strata.coverage, 1);
    assert.equal(analyzeEvents([...probes, { ...probes[0], voice: '' }], 1).strata.coverage, 0.75);
    assert.equal(analyzeEvents(probes.map((e, i) => ({ ...e, start: i, end: i + 1 })), 3).strata, null);
    assert.equal(analyzeEvents(probes.map(e => ({ ...e, voice: 'one' })), 1).strata, null);
    const model = register => generateBuildingModel(a, returningCourtExampleRecipe({ rules: { register } }), null);
    const on = model(true);
    const off = model(false);
    assert.ok(validateBuildingModel(on).ok);
    const element = (m, id) => m.elements.find(e => e.id === id);
    assert.equal(element(on, 'el-plinth').bounds.high[1], element(off, 'el-plinth').bounds.high[1]);
    for (const [id, axis] of [['el-plinth', 1], ['el-bay-03-pier', 2], ['el-clerestory-fin-primary', 1]]) {
        assert.ok(element(on, id).size[axis] > element(off, id).size[axis]);
    }
    assert.equal(off.provenance.filter(p => p.rule === 'register').length, 0);
    // Exercise each tower placement via the existing peak cue contract.
    for (const [groupIndex, id] of [[0, 'el-lantern-east-shaft'], [1, 'el-lantern-north-shaft'], [2, 'el-lantern-roof']]) {
        a.groups = [a.groups[0], a.groups[0], a.groups[0]];
        a.cues.energyPeak = { detected: true, groupIndex, drive: 1, prominence: 0.4 };
        const tower = model(true);
        assert.ok(validateBuildingModel(tower).ok);
        assert.ok(element(tower, id).bounds.high[1] > element(model(false), id).bounds.high[1]);
    }
});

test('Review status explains weak clefs independently of uncertain noteheads', () => {
    const weak = { weakClef: true };
    assert.equal(noteStatus({}, {}), 'Detected');
    assert.equal(noteStatus(weak, {}), 'Check clef');
    assert.equal(noteStatus(weak, { uncertain: true }), 'Check note');
    assert.equal(noteStatus(weak, { checked: true }), 'Checked');
});
