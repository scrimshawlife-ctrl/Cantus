// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';

import { demonstrationForces } from '../audio.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { defaults as plateDefaults } from '../maker/plate.mjs';
import { defaultRecipe } from '../maker/schema.mjs';
import { generateBuildingModel, returningCourtExampleRecipe } from '../maker/proposals.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import { buildStudyModel } from '../maker/exchange.mjs';

import {
    ENVIRONMENT_PRESETS,
    DEFAULT_ENVIRONMENT_ID,
    resolveEnvironmentId,
    createEnvironmentSystem,
} from '../maker/environments.mjs';
import {
    DEFAULT_REPRESENTATION_ID,
    REPRESENTATION_PALETTES,
    getRepresentationPalette,
} from '../maker/material-palettes.mjs';
import { ARCHITECTURAL_LIGHTING_PRESETS, clerestoryVolume, skyCloudNoise } from '../maker/daylight.mjs';
import { createMaterialLibrary } from '../maker/materials.mjs';
import { WorldView } from '../maker/world-view.mjs';
import {
    createExperienceState,
    reduceExperienceState,
    renderViewLightingPanelHTML,
} from '../maker/experience.mjs';

const events = demonstrationForces();
const analysis = analyzeEvents(events, Math.max(...events.map((e) => e.end)), { kind: 'BWV 846', info: 'Test' });
const returningCourt = generateBuildingModel(analysis, returningCourtExampleRecipe(), plateDefaults);
const returningCourtTess = tessellateBuildingModel(returningCourt);
const pantheon = generateBuildingModel(analysis, defaultRecipe('rome'), plateDefaults);
const notreDame = generateBuildingModel(analysis, defaultRecipe('paris'), plateDefaults);
const hagiaSophia = generateBuildingModel(analysis, defaultRecipe('istanbul'), plateDefaults);

test('Reference Monuments: double-sided shell hints and landmark oculus/rose openings', () => {
    assert.equal(pantheon.renderHints?.doubleSidedShells, true);
    assert.equal(notreDame.renderHints?.doubleSidedShells, true);
    assert.equal(hagiaSophia.renderHints?.doubleSidedShells, true);
    assert.equal(Boolean(returningCourt.renderHints?.doubleSidedShells), false);

    // Pantheon has oculus opening & bronze ring
    const oculus = (pantheon.openings || []).find((o) => o.kind === 'oculus');
    assert.ok(oculus, 'Pantheon should expose an oculus opening for volumetric sunbeams');
    assert.ok((pantheon.elements || []).some((e) => e.id === 'el-rome-oculus-bronze'));

    // Notre-Dame has rose window glazing + bronze tracery + clerestory openings
    assert.ok((notreDame.elements || []).some((e) => e.id === 'el-paris-rose-glazing'));
    assert.ok((notreDame.elements || []).some((e) => e.id === 'el-paris-rose-tracery'));
    assert.ok((notreDame.openings || []).some((o) => o.kind === 'clerestory'));

    // Hagia Sophia has dome drum cornice + drum clerestory ring
    assert.ok((hagiaSophia.elements || []).some((e) => e.id === 'el-istanbul-drum-cornice'));
    assert.ok((hagiaSophia.openings || []).filter((o) => o.id?.startsWith('op-istanbul-drum-')).length >= 6);

    // WorldView applies DoubleSide material variants to bridged monuments, FrontSide to canonical buildings
    const wv = new WorldView(null, { quality: 'low' });
    wv.setModel(pantheon);
    assert.equal(wv.getMetrics().doubleSidedShells, true);
    assert.ok(wv._buildingMeshes.some((m) => m.material?.side === 2), 'Bridged monument meshes should use THREE.DoubleSide');

    wv.setModel(returningCourt, { tess: returningCourtTess });
    assert.equal(wv.getMetrics().doubleSidedShells, false);
    wv.dispose();
});

test('Environments: 6 render-only landscapes build cleanly and stay 100% excluded from 3D print exports', () => {
    assert.equal(ENVIRONMENT_PRESETS.length, 7);
    assert.equal(DEFAULT_ENVIRONMENT_ID, 'auto');
    assert.equal(resolveEnvironmentId('auto', 'rome'), 'acropolis');
    assert.equal(resolveEnvironmentId('auto', 'karnak'), 'desert');
    assert.equal(resolveEnvironmentId('auto', 'paris'), 'grove');
    assert.equal(resolveEnvironmentId('auto', 'branching-hall'), 'alpine');
    assert.equal(resolveEnvironmentId('auto', 'cymatic-hall'), 'obsidian-void');

    const env = createEnvironmentSystem();
    assert.equal(env.group.userData?.renderOnly, true);

    for (const preset of ENVIRONMENT_PRESETS) {
        if (preset.id === 'auto') continue;
        env.setEnvironment(preset.id, returningCourt, ARCHITECTURAL_LIGHTING_PRESETS.morning);
        env.setLighting(ARCHITECTURAL_LIGHTING_PRESETS.nocturne, [0.5, 0.34, -0.79]);
        env.update(0.033);
        const st = env.getState();
        assert.equal(st.activeId, preset.id);
        assert.ok(st.meshCount >= 2, `${preset.id} should create environment meshes`);
    }
    env.dispose();

    // Critical invariant: switching environments NEVER changes canonical building triangles or 3D print STL bytes!
    const wv = new WorldView(null, { quality: 'low' });
    wv.setModel(returningCourt, { tess: returningCourtTess });
    const baseTris = wv.getMetrics().triangles;
    const stlBefore = buildStudyModel(returningCourt, returningCourtTess, { scale: 200 }).bodyStl;

    wv.setEnvironment('alpine');
    assert.equal(wv.getMetrics().environment, 'alpine');
    assert.equal(wv.getMetrics().triangles, baseTris, 'Environment must never add to canonical building triangles');

    wv.setEnvironment('desert');
    assert.equal(wv.getMetrics().environment, 'desert');
    assert.equal(wv.getMetrics().triangles, baseTris);

    const stlAfter = buildStudyModel(returningCourt, returningCourtTess, { scale: 200 }).bodyStl;
    assert.deepEqual(stlBefore, stlAfter, '3D print STL must remain bit-identical regardless of active environment');
    wv.dispose();
});

test('Material Representations & Dramatic Lighting Moods: 7 palettes, 6 lighting moods, clouds & oculus shafts', () => {
    assert.equal(REPRESENTATION_PALETTES.length, 7);
    assert.equal(DEFAULT_REPRESENTATION_ID, 'travertine-bronze');
    assert.equal(getRepresentationPalette('basalt-gold').id, 'basalt-gold');
    assert.equal(getRepresentationPalette('alabaster-stained').stainedGlass, 1.0);
    assert.equal(getRepresentationPalette('unknown-id').id, DEFAULT_REPRESENTATION_ID);

    // Cloud noise deterministic & bounded
    const c1 = skyCloudNoise(1.2, -0.7);
    const c2 = skyCloudNoise(1.2, -0.7);
    assert.equal(c1, c2);
    assert.ok(c1 >= 0 && c1 <= 1);

    // 6 lighting presets exist and keep morning/overcast calibration intact
    for (const id of ['morning', 'golden', 'chiaroscuro', 'twilight', 'nocturne', 'overcast']) {
        assert.ok(ARCHITECTURAL_LIGHTING_PRESETS[id], `Missing lighting preset ${id}`);
    }
    assert.equal(ARCHITECTURAL_LIGHTING_PRESETS.morning.exposure, 1.08);
    assert.equal(ARCHITECTURAL_LIGHTING_PRESETS.overcast.exposure, 1.14);
    assert.equal(ARCHITECTURAL_LIGHTING_PRESETS.nocturne.starfield, true);

    // Volumetric oculus shaft & stained-glass shafts
    const oculusVol = clerestoryVolume(pantheon, [0.55, 0.72, 0.42], null, { intensityBoost: 1.8 });
    assert.ok(oculusVol.children.length >= 2, 'Pantheon oculus should emit volumetric beam & dust motes');
    const stainedVol = clerestoryVolume(notreDame, [0.65, 0.52, 0.55], null, { stainedGlass: true, intensityBoost: 1.5 });
    assert.ok(stainedVol.children.length >= 1, 'Notre-Dame should emit stained-glass volumetric shafts');

    // Material library representation switching & double-sided caching
    const lib = createMaterialLibrary({ quality: 'low', useTextures: false });
    for (const p of REPRESENTATION_PALETTES) {
        lib.setRepresentation(p.id);
        assert.equal(lib.getRepresentation(), p.id);
    }
    const dsMat = lib.get('limestone_ashlar', { doubleSided: true });
    assert.equal(dsMat.side, 2);
    lib.dispose();

    // WorldView transitions across representations & dramatic lighting
    const wv = new WorldView(null, { quality: 'low' });
    wv.setModel(returningCourt, { tess: returningCourtTess });
    wv.setRepresentation('basalt-gold');
    assert.equal(wv.getRepresentation(), 'basalt-gold');
    assert.equal(wv.getClayMode(), false);

    wv.setRepresentation('plaster-clay');
    assert.equal(wv.getClayMode(), true);

    wv.setClayMode(false);
    assert.equal(wv.getRepresentation(), 'basalt-gold');

    wv.setLightingMode('chiaroscuro');
    assert.equal(wv.getLightingMode(), 'chiaroscuro');
    wv.setLightingMode('nocturne');
    assert.equal(wv.getLightingMode(), 'nocturne');
    wv.dispose();
});

test('Experience UI: Representation & Environment chips and bidirectional clay sync', () => {
    let state = createExperienceState({ model: returningCourt });
    assert.equal(state.view.representation, DEFAULT_REPRESENTATION_ID);
    assert.equal(state.view.environment, DEFAULT_ENVIRONMENT_ID);

    state = reduceExperienceState(state, { type: 'SET_VIEW', patch: { representation: 'alabaster-stained', environment: 'obsidian-void', lighting: 'chiaroscuro' } });
    assert.equal(state.view.representation, 'alabaster-stained');
    assert.equal(state.view.diagnostic, 'architectural');
    assert.equal(state.view.environment, 'obsidian-void');
    assert.equal(state.view.lighting, 'chiaroscuro');

    const html = renderViewLightingPanelHTML(state);
    assert.ok(html.includes('Architectural Representation'));
    assert.ok(html.includes('Obsidian Basalt &amp; Molten Gold'));
    assert.ok(html.includes('Translucent Alabaster &amp; Stained Glass'));
    assert.ok(html.includes('Surrounding Environment'));
    assert.ok(html.includes('Mediterranean Acropolis'));
    assert.ok(html.includes('Cathedral Chiaroscuro'));
    assert.ok(html.includes('Celestial Nocturne'));
    assert.ok(html.includes('excluded from 3D print'));

    // Bidirectional clay sync
    state = reduceExperienceState(state, { type: 'SET_VIEW', patch: { representation: 'plaster-clay' } });
    assert.equal(state.view.diagnostic, 'plain-plaster');
    state = reduceExperienceState(state, { type: 'SET_VIEW', patch: { diagnostic: 'architectural' } });
    assert.equal(state.view.representation, DEFAULT_REPRESENTATION_ID);
});
