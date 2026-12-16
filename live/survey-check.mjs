// Run from the repository root. All measurements are small numerical extractions from publications.
import { sensitivity, spectralStudy, outdoorStudy, romeStudy } from './spatial-study.mjs';
import { build } from './atlas/buildings.mjs';
import { surveys } from './atlas/surveys.mjs';
import { places, materials } from './atlas/catalog.mjs';
import { comparison, probes, theatre } from './atlas/probes.mjs';
import { evaluate, analyzeImpulse } from './atlas/decay.mjs';
import { impulse } from './atlas/kernel.mjs';
import { structureCheck } from './atlas/structure-check.mjs';
import residence from '../docs/validation/residence.json' with { type: 'json' };
import offsetStudy from '../docs/validation/transfer.json' with { type: 'json' };
import monitor from '../docs/validation/monitor.json' with { type: 'json' };
import { writeFile, readFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
function geometry(g) {
    const m = g.members,
        vs = (indices) => sum(indices.map((i) => g.cells[i].volume));
    const vertices = (role) => g.faces.filter((f) => f.role === role).flatMap((f) => f.p);
    const span = (axis, role = 'floor', filter = () => true) => {
        const v = vertices(role)
            .filter(filter)
            .map((p) => p[axis]);
        return Math.max(...v) - Math.min(...v);
    };
    const axis = (i) => g.bounds[2 * i + 1] - g.bounds[2 * i];
    const maxY = () => Math.max(...vertices('roof').map((v) => v[1]));
    const rows = [];
    const row = (label, predicted, observed, unit = 'm', role = 'constraint') => {
        assert(Number.isFinite(predicted));
        rows.push({ label, unit, predicted, observed, role });
    };
    switch (g.c.id) {
        case 'pattadakal':
            row('Interior air', vs([1, 2, 3, 4]), 1186, 'm³', 'volume input');
            row(
                'Hall piers',
                m.filter((p) => Math.abs(p.z) < 5 && Math.abs(p.x) < 7).length,
                16,
                'count',
            );
            break;
        case 'hampi': {
            row('Interior air', vs([0, 1, 2]), 1061, 'm³', 'volume input');
            const pavilion = build({ id: 'hampi' }, false);
            row(
                'Open pavilion · span',
                Math.max(
                    ...pavilion.faces
                        .filter((f) => f.role === 'floor')
                        .map((f) => Math.abs(f.p[0][0]) * 2),
                ),
                30.5,
            );
            row('Open pavilion · main piers', pavilion.members.length, 56, 'count');
            break;
        }
        case 'karnak':
            row('Transverse span', axis(0), 102);
            row('Axial span', axis(1), 52);
            for (const [type, name, count, height] of [
                ['lotus', 'Open', 12, 21.2],
                ['bud', 'Bud', 122, 13.17],
            ]) {
                const columns = m.filter((v) => v.style === type);
                row(name + ' papyri', columns.length, count, 'count');
                row(name + ' height', columns[0].h, height);
            }
            const largest = m.find((v) => v.style === 'lotus');
            const lip = g.faces
                .filter((f) => f.role === 'column')
                .flatMap((f) => f.p)
                .filter((v) => Math.abs(v[1] - (largest.h - 0.3 * largest.r)) < 1e-5)
                .map((v) => Math.hypot(v[0] - largest.x, v[2] - largest.z))
                .filter((r) => r < 3);
            row('Open capital diameter', 2 * Math.max(...lip), 5.4);
            row('Nave roof', maxY(), 24);
            row('Small shaft diameter', 2 * m.find((v) => v.style === 'bud').r, 2.8);
            break;
        case 'rome': {
            const crown = maxY(),
                eye =
                    2 *
                    Math.min(
                        ...vertices('roof')
                            .filter((p) => Math.abs(p[1] - crown) < 1e-6)
                            .map((p) => Math.hypot(p[0], p[2])),
                    );
            const diameter =
                2 *
                Math.max(
                    ...vertices('roof')
                        .filter((p) => Math.abs(p[1] - 21.65) < 1e-5)
                        .map((p) => Math.hypot(p[0], p[2])),
                );
            row('Rotunda', diameter, 43.3);
            row('Portico columns', g.portico.geometry.length, 16, 'count');
            row('Shaft length', g.portico.geometry[0].length, 11.7);
            row('Door width', g.entry.width, 4.45);
            row('Door height', g.entry.height, 7.53);
            row('Oculus', eye, 8.9, 'm', 'selected convention');
            row(
                'Virtual crown',
                crown + diameter / 2 - Math.sqrt((diameter / 2) ** 2 - (eye / 2) ** 2),
                43.3,
            );
            row(
                'Coffers',
                (g.faces.filter((f) => f.role === 'roof' && ['vaultLower', 'vaultUpper'].includes(f.m))
                    .length -
                    28 * 8) /
                    16,
                140,
                'count',
            );
            break;
        }
        case 'athens': {
            const per = m.filter((x) => x.style === 'doric' && x.h > 10),
                inner = g.faces.filter(
                    (f) => f.role === 'roof' && f.m === 'wood' && f.n[1] ** 2 > 0.999,
                )[0];
            row('Stylobate width', axis(0), 30.88);
            row('Length', axis(1), 69.503);
            row('Peristyle', per.length, 46, 'count');
            row('Column height', per[0].h, 10.433);
            row('Base diameter', 2 * per[0].r, 1.905);
            row('Room height', inner.center[1], 13.09);
            row('Naos width', Math.abs(inner.p[0][0]) * 2, 19.065);
            const wall = g.faces.find(
                (f) => f.role === 'wall' && Math.abs(f.center[2] + 8) < 0.0001 && f.area > 200,
            );
            row('Naos length', Math.max(...inner.p.map((v) => v[2])) - wall.center[2], 29.9);
            row('West chamber length', wall.center[2] - Math.min(...inner.p.map((v) => v[2])), 13.37);
            break;
        }
        case 'kanheri':
            row(
                'Length',
                span(2, 'floor', (p) => p[2] <= 12.8001),
                25.6,
            );
            row('Width', axis(0), 12.15);
            row('Crown', maxY(), 10.56);
            row('Pillars', m.length, 34, 'count');
            row('Front supports', m.filter((c) => Math.abs(c.z - 11.45) < 0.0001).length, 4, 'count');
            row('Facade openings', g.cave.apertures.filter((v) => v > 0).length, 3, 'count');
            row('Stupa height', g.cave.height, 4.9, 'm', 'Kail, secondary');
            row('Stupa height', g.cave.height, 6.7, 'm', 'ASI account');
            row(
                'Stupa diameter',
                Math.max(...g.blocks.map((b) => b.r || 0)) * 2,
                4.8768,
                'm',
                '16 ft converted',
            );
            break;
        case 'nara':
            row('Tower', Math.max(...g.faces.flatMap((f) => f.p.map((p) => p[1]))), 32.55);
            row('First core', g.pagoda.core[0], 6.421);
            row('Main hall width', g.kondo.W, 14.024, 'm', 'bay sum');
            row('Main hall depth', g.kondo.D, 10.792, 'm', 'bay sum');
            row('Upper core', g.pagoda.core[4], 3.234, 'm', 'two bays');
            row('Second eaves', g.pagoda.roofs[1], 14.27);
            row('Fifth eaves', g.pagoda.roofs[4], 9.69);
            break;
        case 'cordoba': {
            const early = build({ id: 'cordoba' }, false);
            row('Early width', early.bounds[1] * 2, 74);
            row('Early depth', -early.bounds[2] * 2, 37);
            row('Later width', axis(0), 128);
            row('Aisle bay pitch', m[1].z - m[0].z, 3.15);
            row('Shaft diameter', 2 * m[0].r, 0.44);
            row('Crossing', vs([1]), 22114, 'm³', 'scope check');
            row('Remaining hall', vs([2]), 134700, 'm³', 'scope check');
            break;
        }
        case 'istanbul': {
            const points = vertices('roof').filter((p) => Math.abs(p[1] - 40) < 0.0001);
            row('Overall width', axis(0), 70);
            row('Dome E–W', 2 * Math.max(...points.map((p) => p[2])), 32.8);
            row('Dome N–S', 2 * Math.max(...points.map((p) => p[0])), 31.2);
            row('Crown', maxY(), 55);
            row('Modelled length', axis(1), 92);
            row('Interior volume', vs([0, 1, 2, 3, 4, 5]), 150000, 'm³', 'scope check');
            break;
        }
        case 'paris':
            row('Length', span(2), 127);
            row('Transept span', span(0), 48);
            row('Crown', maxY(), 33);
            for (const [q, p, name] of [
                [0, 13, 'Nave'],
                [1, 12, 'Choir'],
            ]) {
                const face = g.faces
                    .filter(
                        (f) =>
                            f.role === 'floor' &&
                            f.center[0] === 0 &&
                            f.p.length === 4 &&
                            f.area > 300 &&
                            Math.sign(f.center[2]) === (q ? -1 : 1),
                    )
                    .sort((a, b) => b.area - a.area)[0];
                row(name + ' width', Math.abs(face.p[0][0]) * 2, p);
                row(name + ' length', face.area / p, q ? 38 : 60);
            }
            break;
        case 'epidaurus':
            row('Orchestra', g.seating.orchestra * 2, 20.3);
            row('Outer diameter', g.seating.end * 2, 117.96);
            row('Rows', g.faces.filter((f) => f.role === 'riser').length / 48, 55, 'count');
            row('Row pitch', g.seating.step, 0.746, 'm', 'periodic model comparison');
            break;
    }
    return rows;
}
const results = {};
for (const [id, s] of Object.entries(surveys)) {
    const mode = s.mode || 'reference',
        g = build({ id, mode, ...(id === 'epidaurus' ? { temp: 14, rh: 86 } : {}) }, false);
    const finishes = [...new Set(g.faces.map((f) => f.m))].map((m) => ({
        id: m,
        label: materials[m].name,
        alpha: materials[m].alpha,
    }));
    const d = {
        mode,
        title: places.find((p) => p.id === id).title,
        geometry: geometry(g),
        finishes,
        ...(s.metric ? comparison(g, s) : {}),
        ...(!s.metric ? { check: g.outside ? theatre(g) : structureCheck(g) } : {}),
    };
    if (g.portico) d.portico = g.portico.geometry;
    if (!d.pairs) d.pairs = probes(id);
    if (g.outside) {
        d.check.convergence = theatre(g, 8192).rows;
        d.spatial = outdoorStudy();
        d.transfer = offsetStudy;
        d.monitor = monitor;
    } else if (!d.fit) {
        d.scenarios = sensitivity(id);
        d.residence = residence[id];
        if (s.metric) d.spectral = spectralStudy(g, s);
        if (id === 'rome') d.romeStudy = romeStudy(g, s, d.spectral);
    }
    if (d.fit) {
        // A playback check at three fixed probes. This is self-consistency, separate from field error.
        d.rendered = [0, Math.floor(d.pairs.length / 2), d.pairs.length - 1].map((index) => {
            const { S, L } = d.pairs[index],
                pose = { x: L[0], y: L[1], z: L[2] };
            const r = evaluate(g, pose, d.fit, true, S);
            const ir = impulse(r, 0, 48000, 1);
            const ears = ir.channels.map((channel) => analyzeImpulse(channel, 48000).metrics);
            const field = s.metric;
            const sensitivity = [0.9, 1.1].map((multiplier) => {
                const scales = d.fit.scales.map((a) => a * multiplier);
                return evaluate(g, pose, { scales }, false, S).response.map((b) => b[field]);
            });
            return {
                index,
                seconds: ir.length,
                model: r.response.map((b) => b[field]),
                ears: ears.map((ear) => ear.map((b) => b[field])),
                sensitivity,
            };
        });
        assert(d.fit.scales.every((v) => v >= 0.35 && v <= 4.0001));
        assert(d.rawMae !== null && d.profileMae !== null);
    }
    results[id] = d;
    console.log(id, d.geometry.length, d.pairs?.length || '-', d.profileMae?.toFixed(3) || s.category);
}
const json = JSON.stringify(results, (_, v) => (typeof v === 'number' ? +v.toFixed(7) : v), 2) + '\n';
const file = 'docs/validation/surveys.json';
if (process.argv.includes('--check'))
    assert.equal(json, (await readFile(file, 'utf8')).replaceAll('\r', ''));
else await writeFile(file, json);
