import test from 'node:test';
import assert from 'node:assert/strict';
import { createWalker } from '../maker/walker.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { generateBuildingModel, returningCourtExampleRecipe, PROPOSAL_IDS } from '../maker/proposals.mjs';
import { ExperienceShell } from '../maker/experience.mjs';
import { nearestStop, routeProgress, scoreStops } from '../maker/score-route.mjs';
import { worldTransport } from '../maker/world-transport.mjs';

test('Every measured bay and authored stop has a finite reversible clock across all proposals', () => {
    for (const proposalId of PROPOSAL_IDS) {
        const model = generateBuildingModel(null, { ...returningCourtExampleRecipe(), proposalId });
        const tour = createWalker(model).getTour();
        const stops = scoreStops(model, tour);
        assert.equal(stops.length, tour.stations.length +
            new Set(model.openings.map(op => op.bayIndex).filter(Number.isInteger)).size);
        for (const [i,stop] of stops.entries()) {
            assert.ok(stop.progress >= 0 && stop.progress <= 1);
            if (i) assert.ok(stops[i-1].progress <= stop.progress);
            assert.equal(stops[nearestStop(stops,stop.progress)].progress,stop.progress);
        }
        // At a dwell any time in the dwell maps to the same point. At a
        // self-intersection either visit is valid, so compare space, not time.
        for (let i=0;i<=120;i++) {
            const sample=tour.sampleAtProgress(i/120);
            const progress=routeProgress(tour,sample.x,sample.z);
            const again=tour.sampleAtProgress(progress);
            assert.ok(Math.hypot(again.x-sample.x,again.z-sample.z)<0.002,proposalId+' sample '+i);
        }
        assert.equal(routeProgress(tour, NaN, 0),0);
        assert.equal(nearestStop([],0),-1);
    }
});

test('Short recordings use the entire guide, seek without autoplay and let manual movement interrupt', () => {
    const a = analyzeEvents([{hz:321,start:0,end:24,power:1}],24);
    const model = generateBuildingModel(a,returningCourtExampleRecipe());
    const walker = createWalker(model);
    const shell = new ExperienceShell(null);
    shell.sync({model,analysis:a});
    const view = {
        model, getWalker:()=>walker, getCameraPose:walker.getPose, setCameraPose(){}, setPlayback(){},
    };
    const transport=worldTransport(view,shell,{});
    transport.load(model,a,{rate:8000,samples:new Float32Array(24*8000)});
    const west=shell.stops.find(s=>s.name==='West Lantern Reveal');
    assert.ok(Math.abs(west.progress-.8)<.01);
    transport.preview(west.progress);
    assert.equal(walker.getPose().roomId,'rm-west-lantern');
    transport.seek(west.progress);
    assert.ok(Math.abs(shell.state.playback.timeSec-19.2)<.01);
    assert.equal(shell.state.playback.playing,false);
    assert.equal(transport.stats().backend,'idle');
    transport.seek(0);
    transport.seek(1);
    assert.equal(shell.state.playback.timeSec,24);
    transport.change('here');
    assert.ok(shell.state.playback.timeSec>20);
    shell.dispatch({type:'SET_VISIT_MODE',mode:'follow-piece'});
    transport.selectMode('follow-piece');
    assert.equal(walker.getMode(),'follow');
    walker.step(1/60,{forward:1});
    transport.frame();
    assert.equal(shell.state.visitMode,'free-walk');
    transport.dispose();
    shell.destroy();
});
