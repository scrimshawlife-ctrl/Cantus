import test from 'node:test';
import assert from 'node:assert/strict';
import { usableContext } from '../webgl.mjs';
import { createWorldView } from '../maker/world-view.mjs';
import { generateBuildingModel, PROPOSAL_IDS, returningCourtExampleRecipe } from '../maker/proposals.mjs';

test('WebGL 2 requires a live context and high precision in both shader stages', () => {
    const gl = {
        VERTEX_SHADER: 0, FRAGMENT_SHADER: 1,
        isContextLost: () => false,
        getShaderPrecisionFormat: () => ({ precision: 23 }),
    };
    assert.equal(usableContext(gl), true);
    assert.equal(usableContext(null), false);
    assert.equal(usableContext({ ...gl, isContextLost: () => true }), false);
    for (const stage of [0, 1]) {
        assert.equal(usableContext({ ...gl, getShaderPrecisionFormat: s => s === stage ? null : { precision: 23 } }), false);
    }
});

test('every proposal projects finite daylight slices down the model sun vector', async () => {
    const view = createWorldView(null, { useTextures: false });
    assert.equal(await view.ready, 'headless');
    try {
        for (const proposalId of PROPOSAL_IDS) {
            view.setModel(generateBuildingModel(null, { ...returningCourtExampleRecipe(), proposalId }));
            const [slices, motes] = view.sunVolume.children;
            const p = slices.geometry.getAttribute('position');
            assert.ok(p.array.every(Number.isFinite) && motes.geometry.attributes.position.array.every(Number.isFinite));
            const sun = view.getState().sun.direction;
            const advance = p.getY(0) - p.getY(6);
            assert.ok(advance > 0);
            assert.ok(Math.abs((p.getX(0) - p.getX(6)) / advance - sun[0] / sun[1]) < 0.0001);
            assert.ok(Math.abs((p.getZ(0) - p.getZ(6)) / advance - sun[2] / sun[1]) < 0.0001);
            view.setLightingMode('overcast');
            assert.equal(view.sunVolume.visible, false);
            view.setLightingMode('morning');
            assert.equal(view.sunVolume.visible, true);
        }
        assert.throws(() => view.setOverlay('unknown'));
        await assert.rejects(view.studioStill(), /active view/);
    } finally {
        view.dispose();
    }
});
