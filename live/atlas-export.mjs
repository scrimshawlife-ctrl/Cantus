import { chromium } from 'playwright';
import { writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { places, labels, materials, typeName } from './atlas/catalog.mjs';
import { build } from './atlas/buildings.mjs';
import { surveys } from './atlas/surveys.mjs';
import { evaluate } from './atlas/decay.mjs';
const root = 'reports/atlas/models';
await mkdir(root, { recursive: true });
const b = await chromium.launch({
    executablePath: process.env.CANTUS_CHROME || undefined,
    args: ['--mute-audio', '--disable-background-networking', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const all = [];
try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await p.goto(pathToFileURL(resolve('Cantus.qa.html')).href);
    await p.waitForFunction(() => !!window.cantus?.studio);
    for (const { id, title, type, site, refs } of places)
        for (const variant of id === 'epidaurus'
            ? ['reference', 'three-centres']
            : surveys[id]?.mode
              ? ['reference', 'survey']
              : ['reference']) {
            const extra = variant === 'three-centres';
            const mode = extra ? 'reference' : variant;
            const name = variant === 'reference' ? id : id + '-' + variant;
            const options = extra ? { id, mode, sampling: 'ensemble' } : { id, mode };
            const g = build(options),
                sim = evaluate(g);
            const lo = [Infinity, Infinity, Infinity],
                hi = lo.map((x) => -x);
            let tris = 0;
            for (const v of Object.values(g.buffers)) {
                for (let i = 0; i < v.length; i++) {
                    const j = i % 3;
                    lo[j] = Math.min(lo[j], v[i]);
                    hi[j] = Math.max(hi[j], v[i]);
                }
                tris += v.length / 9;
            }
            await p.evaluate((c) => cantus.studio.load(c), options);
            if (extra) {
                await p.evaluate(() => cantus.studio.panel(''));
                await p.evaluate(
                    () =>
                        new Promise((resolve) =>
                            requestAnimationFrame(() => requestAnimationFrame(resolve)),
                        ),
                );
                await p.screenshot({ path: 'reports/atlas/' + name + '.jpg', quality: 90 });
            }
            const download = p.waitForEvent('download');
            await p.evaluate(() => cantus.studio.act('glb'));
            await (await download).saveAs(root + '/' + name + '.glb');
            const meta = {
                id: name,
                building: id,
                title: extra ? title + ' · Three centres' : title,
                ...(extra ? { sampling: 'ensemble', variant } : {}),
                type: typeName({ id, type }, mode === 'survey'),
                site,
                mode,
                approximation: extra
                    ? 'Three-centre seating with tangent wing arcs and an assumed 3.5 m radius extension. Emitter and listener are demonstration positions.'
                    : mode === 'survey'
                      ? surveys[id].note
                      : labels[id][4],
                units: 'metres, Y up, Hz, seconds',
                extents: lo.map((v, i) => hi[i] - v),
                tris,
                finishes: Object.keys(g.buffers).map((k) => ({ id: k, ...materials[k] })),
                stations: g.stations,
                volumes: g.cells,
                portals: g.ports,
                estimatedT30: sim.response.map((a) => a.t30),
                refs: surveys[id]?.sources || refs,
            };
            all.push(meta);
            console.log(
                id,
                tris,
                meta.extents.map((v) => v.toFixed(2)),
            );
        }
    await writeFile(root + '/catalog.json', JSON.stringify(all, null, 2));
} finally {
    await b.close();
}
