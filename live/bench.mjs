import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { Concert, demos, readSession, asOBJ, HZ, MAX_TICKS } from './concert.mjs';
import { roomAcoustics } from './audio.mjs';
import { meshHall } from './mesh.mjs';
import assert from 'node:assert/strict';
const clock = () => performance.now();
const round = (n) => +n.toFixed(4);
const dist = (arr) => {
    arr.sort((a, b) => a - b);
    const at = (q) => round(arr[Math.floor(q * (arr.length - 1))]);
    return {
        n: arr.length,
        p50: at(0.5),
        p95: at(0.95),
        p99: at(0.99),
        max: at(1),
        mean: round(arr.reduce((s, x) => s + x, 0) / arr.length),
    };
};
const sha = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const results = {
    cpu: os.cpus()[0].model.trim(),
    node: process.version,
    platform: process.platform,
    profiles: {},
    studies: [],
};
const meshCount = (g) => Object.values(g).reduce((n, a) => n + a.length / 9, 0);
await mkdir('reports', { recursive: true });
for (const profile of ['interactive', 'high', 'cinematic']) {
    const config = { ...demos[1].config, profile };
    const c = new Concert({ initial: config });
    c.run(50);
    const ticks = [],
        mesh = [];
    const rss0 = process.memoryUsage().rss;
    for (let t = 0; t < 1500; t++) {
        const before = clock();
        c.step();
        ticks.push(clock() - before);
        if (t % 12 === 0) {
            const start = clock();
            meshHall(c.hall, c.config);
            mesh.push(clock() - start);
        }
    }
    const g = meshHall(c.hall, c.config);
    const start = clock();
    const file = new Blob(asOBJ(g));
    const exportMs = clock() - start;
    const checkpoint = clock();
    const data = JSON.stringify(c.archive());
    const replay = new Concert(readSession(JSON.parse(data))).run(c.tick);
    const replayMs = clock() - checkpoint;
    assert.equal(sha(replay.hall.bays), sha(c.hall.bays));
    results.profiles[profile] = {
        tickMs: dist(ticks),
        meshCallMs: dist(mesh),
        triangles: meshCount(g),
        objBytes: file.size,
        objMs: round(exportMs),
        jsonBytes: data.length,
        replay1550TicksMs: round(replayMs),
        rssStartMiB: round(rss0 / 2 ** 20),
        rssEndMiB: round(process.memoryUsage().rss / 2 ** 20),
    };
}
for (const demo of demos) {
    const c = new Concert({ demo: demo.id });
    const at = demo.start || 12;
    const rt = () =>
        round(roomAcoustics(c.config, c.acousticRoom(), { x: 0, y: 2, z: -1, yaw: 0 }).rt60);
    const bare = rt();
    c.run(at * HZ);
    const summary = {
        id: demo.id + 1,
        name: demo.title,
        seconds: at,
        parameters: c.initial,
        growth: c.hall.bays.map((b) => round(b.growth)),
        meanEnergy: round(c.field.metrics.meanEnergy),
        events: c.hall.events.length,
        triangles: meshCount(meshHall(c.hall, c.config)),
        rt60Bare: bare,
        rt60At: rt(),
        topologySHA256: sha(c.hall.bays),
        firstGrowthS: round(c.hall.events[0]?.time || 0),
    };
    const restore = new Concert(readSession(JSON.parse(JSON.stringify(c.archive())))).run(c.tick);
    assert.equal(sha(restore.hall.bays), summary.topologySHA256);
    if (demo.id === 4) {
        c.run(45 * HZ);
        summary.after45Silent = c.hall.bays.map((b) => round(b.growth));
        assert.ok(summary.after45Silent.some((v, i) => v < summary.growth[i]));
    }
    results.studies.push(summary);
}
const conditions = (changes = {}) =>
    new Concert({ initial: { ...demos[1].config, ...changes } }).run(900);
const reflect = conditions(),
    absorb = conditions({ boundary: 'absorb' }),
    couplingOff = conditions({ coupling: 0 });
function diff(a, b) {
    let pressure = 0;
    const aa = a.field.slice(0.5),
        bb = b.field.slice(0.5);
    for (let i = 0; i < aa.length; i++) pressure += (aa[i].pressure - bb[i].pressure) ** 2;
    const rms = (prop) =>
        Math.sqrt(
            a.hall.bays.reduce((s, bay, i) => s + (prop(bay) - prop(b.hall.bays[i])) ** 2, 0) / 9,
        );
    return {
        pressureRMS: round(Math.sqrt(pressure / aa.length)),
        bendRMS: round(rms((b) => b.bend)),
        branchRMS: round(rms((b) => b.branches[1].mass)),
        sideBranchRMS: round(rms((b) => b.branches[0].mass)),
        stockRMS: round(rms((b) => b.growth)),
    };
}
const noMode = new Concert();
noMode.structure.step = () => Array.from({ length: 9 }, () => ({ q: 0, stress: 0, frequency: 0 }));
noMode.run(900);
results.sameScore30Seconds = {
    boundary: diff(reflect, absorb),
    controlledReturn: diff(reflect, couplingOff),
    structure: diff(reflect, noMode),
};
const noStress = new Concert(),
    solve = noStress.structure.step.bind(noStress.structure);
noStress.structure.step = (forces) => solve(forces).map((s) => ({ ...s, stress: 0 }));
noStress.run(1200);
reflect.run(300);
results.stressOnly40Seconds = {
    ...diff(reflect, noStress),
    normalTriangles: meshCount(meshHall(reflect.hall, reflect.config)),
    ablatedTriangles: meshCount(meshHall(noStress.hall, noStress.config)),
};
assert.ok(results.stressOnly40Seconds.sideBranchRMS > 0.01);
const study = new Concert({ demo: 5 }),
    mem = [];
let maxEvents = 0,
    peak = 0,
    maxStress = 0;
const began = clock();
for (let t = 0; t < MAX_TICKS; t++) {
    assert.ok(study.step());
    if (t % 30) continue;
    for (const b of study.hall.bays) {
        assert.ok(
            Number.isFinite(b.bend) &&
                b.growth >= 0 &&
                b.growth <= 1 &&
                b.branches.every((a) => a.mass >= 0 && a.mass <= 1),
        );
        maxStress = Math.max(maxStress, b.stress);
    }
    assert.ok(study.hall.events.length <= 256 && study.hall.obstacles.length <= 36);
    assert.ok(study.field.wave.every(Number.isFinite));
    peak = Math.max(peak, study.field.metrics.meanEnergy);
    maxEvents = Math.max(maxEvents, study.hall.events.length);
    if (t % 1800 === 0) {
        meshHall(study.hall, study.config);
        mem.push(round(process.memoryUsage().rss / 2 ** 20));
    }
}
assert.equal(study.step(), false);
results.endurance = {
    ticks: study.tick,
    simulatedSeconds: study.seconds,
    elapsedMs: round(clock() - began),
    maxEvents,
    peakMeanEnergy: round(peak),
    peakStress: round(maxStress),
    rssMiBEachSimMinute: mem,
    finalTopologySHA256: sha(study.hall.bays),
};
await writeFile('reports/simulation.json', JSON.stringify(results, null, 2) + '\n');
console.log(
    JSON.stringify(
        {
            profiles: results.profiles,
            control: results.sameScore30Seconds,
            stability: results.endurance,
        },
        null,
        2,
    ),
);
