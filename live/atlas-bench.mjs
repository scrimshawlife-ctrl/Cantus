// System identification with a repeatable nonmusical feature vector.
import { build } from './atlas/buildings.mjs';
import { places, settings } from './atlas/catalog.mjs';
import { evaluate, point } from './atlas/decay.mjs';
import { evolve, initialMemory, mechanics, optimize } from './atlas/design.mjs';
import { refine } from './atlas/wave.mjs';
import { trace } from './atlas/paths.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const rows = [],
    seen = new Set();
const input = { rms: 0.18, bands: [0.11, 0.23, 0.08, 0.16, 0.04, 0.19, 0.11, 0.08], fundamental: 145 };
const run = (id, control, config = {}) => {
    const c = settings({ id, growth: 0.12, mode: 'living', ...config });
    const state = initialMemory(c);
    let result;
    for (let i = 0; i < 16; i++) {
        const g = build({ ...c, growth: state.value }, false),
            r = evaluate(g);
        evolve(c, state, input, r, mechanics(g), 0.5, Array.isArray(control) ? control[i] : control);
        result = {
            growth: state.value,
            assembly: g.assembly,
            acousticFaces: g.faces.length,
            returnLevel: state.returnEnergy,
        };
    }
    return { ...result, sequence: state.log.map((e) => 1 - Math.exp(-5 * Math.sqrt(e.reflected))) };
};
for (const { id } of places) {
    const g = build({ id }, false);
    const mask = [];
    for (let z = -78; z < 78; z += 0.25)
        for (let x = -72; x < 72; x += 0.25) mask.push(Number(g.walkable(x, z)));
    const hash = createHash('sha256').update(Buffer.from(mask)).digest('hex');
    assert(!seen.has(hash));
    seen.add(hash);
    const live = run(id, 'live'),
        frozen = run(id, 'frozen'),
        off = run(id, 'off'),
        shuffle = run(id, live.sequence.slice().reverse());
    const r = evaluate(g),
        quick = refine(g, g.source(), point(g.pose())),
        rays = trace(g, g.source(), 512, 7);
    const wave =
        quick.qualified && quick.overlap >= 24 ? quick : refine(g, g.source(), point(g.pose()), true);
    const search = optimize({ id }, { t30: 2.4, c80: 0 });
    assert(live.growth > off.growth, id);
    assert(search.options[0].score <= search.base.score + 0.00001);
    const { coarse, fine, agreement, qualified, overlap } = wave;
    const pressure = {
        deep: wave !== quick,
        coarseCells: coarse.N,
        fineCells: fine.N,
        coarseSpacing: coarse.dx,
        fineSpacing: fine.dx,
        coarseBand: overlap,
        fineBand: fine.limit,
        agreement,
        blendAvailable: qualified && overlap >= 24,
        firstThreshold: fine.arrival,
        sourceError: fine.sourceError,
        listenerError: fine.listenerError,
    };
    const output = {
        id,
        hash,
        walkableSamples: mask.reduce((s, v) => s + v, 0),
        pathLengths: r.route.events.map((p) => p.length),
        t30: r.response.map((x) => x.t30),
        rays,
        pressure,
        growth: { live, frozen, off, shuffle },
        inverse: { start: search.base, chosen: search.options[0], count: search.count },
    };
    rows.push(output);
    console.log(
        id,
        pressure.fineBand.toFixed(1),
        pressure.blendAvailable,
        live.growth.toFixed(4),
        off.growth.toFixed(4),
    );
}
const door = ['live', 'frozen', 'off'].map((control) => ({
    control,
    sealed: run('pattadakal', control, { station: 2, door: 0 }),
    open: run('pattadakal', control, { station: 2, door: 1 }),
}));
await mkdir('reports', { recursive: true });
await writeFile(
    'reports/architecture.json',
    JSON.stringify(
        {
            node: process.version,
            scope: 'Local numerical regressions. Same 0.25 m grid covering x [-72,72), z [-78,78). Eight seconds, 16 causal updates. Reversal reuses the return values in reverse. No acoustic playback or physical validation.',
            input,
            door,
            rows,
        },
        null,
        2,
    ),
);
