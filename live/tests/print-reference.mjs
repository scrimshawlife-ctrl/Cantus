// Manual annotations from explicitly identified public-domain editions.
// These data are for evaluating a page, never imported by the reader.
// Horizontal coordinates come from the Poppler crops in Printed.md.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
function reference(hash) {
    if (hash === '16db46aecde453e6936107663663a8f526fbf86f23b798865db10b96d78aa8aa') {
        // Scott Joplin, The Easy Winners, 1901. First treble staff on PDF page two.
        const x = [
            239, 318, 389, 442, 492, 544, 633, 682, 759, 815, 891, 939, 1020, 1070, 1121, 1173, 1227,
            1279, 1332, 1384, 1476,
        ].map((v) => ((v + 405) * 1900) / 2670);
        const steps = [-4, 1, 1, 0, -1, -2, -3, -4, -5, -6, -7, -8, -9, -8, -7, -6, -5, -4, -3, -2, -1];
        const expected = x.map((u, i) => [u, steps[i], [0, 1, 7, 9, 20].includes(i) ? 0.5 : 0.25]);
        return { expected, staff: 0, key: -4, study: 'The Easy Winners, 1901', source: 'development' };
    }
    if (hash === '248d92a9476245dd548b22cb4eae94cde3eab3ab5d8745666af354a7b6ae90b1') {
        // Joplin, School of Ragtime, 1908. Exercise 1, piano treble,
        // beneath the separate teaching line. Each entry gives the centre
        // of a note column, written duration, and positions on that staff.
        const sample = [
            [254, 0.5, 6, -1],
            [358, 0.25, 6, -1],
            [413, 0.25, 4, 1],
            [475, 0.5, 6, -1],
            [608, 0.5, 6, -1],
            [705, 0.25, 6, -1],
            [755, 0.25, 5, -2],
            [842, 0.25, 5, -2],
            [892, 0.25, 3, 1],
            [949, 0.5, 5, -2],
            [1054, 0.5, 5, -2],
            [1162, 0.25, 5, -2],
            [1216, 0.25, 5, -2],
            [1307, 0.25, 5, -2],
            [1360, 0.25, 2, 0],
            [1417, 0.25, 5, -2],
            [1469, 0.25, 0],
            [1529, 0.25, 2],
            [1586, 0.5, 5, -2],
            [1688, 0.25, 1, -4],
            [1768, 1, 1, -4],
            [1884, 0.5, 1, -4],
            [1951, 0.25, 1, -4],
        ];
        const expected = sample.flatMap(([x, d, ...steps]) =>
            steps.map((step) => [((x + 455) * 1900) / 2968, step, d]),
        );
        return {
            expected,
            staff: 1,
            key: 0,
            study: 'School of Ragtime, 1908',
            source: 'separate page',
        };
    }
}
export async function comparePage(p, input) {
    const ref = reference(
        createHash('sha256')
            .update(await readFile(input))
            .digest('hex'),
    );
    if (!ref) return;
    const { r, w } = await p.evaluate((i) => {
        const page = cantus.studio.maker.printed[1];
        return { r: page.rows[i], w: page.width };
    }, ref.staff);
    assert.equal(r.clef, 'treble');
    assert.equal(r.key, ref.key);
    const used = new Set();
    let pitch = 0,
        length = 0,
        both = 0;
    for (const [x, step, d] of ref.expected) {
        const n = r.notes
            .filter(
                (n) =>
                    !used.has(n) &&
                    Math.abs(n.x - (x * w) / 1900) < 0.75 * r.gap &&
                    Math.abs(n.step - step) <= 1,
            )
            .sort((a, b) => Math.abs(a.step - step) - Math.abs(b.step - step))[0];
        if (!n) continue;
        used.add(n);
        const right = step === n.step && n.accidental == null;
        pitch += Number(right);
        length += Number(n.beats === d);
        both += Number(right && n.beats === d);
    }
    console.log(
        ref.study,
        ref.source,
        JSON.stringify({
            printed: ref.expected.length,
            detected: r.notes.length,
            matched: used.size,
            pitch,
            length,
            both,
            extra: r.notes.length - used.size,
        }),
    );
}
