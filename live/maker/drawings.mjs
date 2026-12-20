// Section lines are cut from the actual Float32 triangles used by the GLB.
// A half-open rule avoids counting a vertex on both sides of the plane.
const format = (n, d = 3) => Number(n.toFixed(d));
export function cut(buffers, axis, value, project) {
    const segments = [];
    for (const [material, xyz] of Object.entries(buffers)) {
        for (let i = 0; i < xyz.length; i += 9) {
            const a = xyz[i + axis] >= value,
                b = xyz[i + 3 + axis] >= value,
                c = xyz[i + 6 + axis] >= value;
            if (a === b && b === c) continue;
            const crossing = (j, k) => {
                const t = (value - xyz[j + axis]) / (xyz[k + axis] - xyz[j + axis]);
                const lerp = (p) => xyz[j + p] + t * (xyz[k + p] - xyz[j + p]);
                return project(lerp(0), lerp(1), lerp(2));
            };
            const hit = [];
            if (a !== b) hit.push(crossing(i, i + 3));
            if (b !== c) hit.push(crossing(i + 3, i + 6));
            if (a !== c) hit.push(crossing(i + 6, i));
            if (Math.hypot(hit[0][0] - hit[1][0], hit[0][1] - hit[1][1]) > 1e-6)
                segments.push({ a: hit[0], b: hit[1], layer: 'CUT_' + material });
        }
    }
    return segments;
}
function projection(model) {
    const seen = new Set(),
        segments = [];
    for (const floor of model.floors)
        for (let j = 0; j < floor.length; j++) {
            const p = floor[j],
                q = floor[(j + 1) % floor.length],
                a = [p[0], p[2]],
                b = [q[0], q[2]];
            const k = [a, b]
                .map((x) => x.map((n) => format(n, 4)).join(','))
                .sort()
                .join('/');
            if (seen.has(k) || Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5) continue;
            seen.add(k);
            segments.push({ a, b, layer: 'FLOOR' });
        }
    return segments;
}
export function sections(model) {
    const { size, low, high } = model.bounds;
    const cy = Math.min(1.2, 0.26 * high[1]),
        cx = (low[0] + high[0]) / 2,
        cz = (low[2] + high[2]) / 2;
    const view = (name, at, axis, level, project, x, y, base, lines = []) => ({
        name,
        at,
        axis,
        level,
        w: x,
        h: y,
        base,
        lines: [...lines, ...cut(model.buffers, axis, level, project)],
    });
    return [
        view(
            'Floor plan',
            'Y = ' + cy.toFixed(3) + ' m',
            1,
            cy,
            (x, y, z) => [x, z],
            size[0],
            size[2],
            [low[0], low[2]],
            projection(model),
        ),
        view(
            'A  /  Transverse section',
            'Z = ' + cz.toFixed(3) + ' m',
            2,
            cz,
            (x, y) => [x, -y],
            size[0],
            size[1],
            [low[0], -high[1]],
        ),
        view(
            'B  /  Longitudinal section',
            'X = ' + cx.toFixed(3) + ' m',
            0,
            cx,
            (x, y, z) => [-z, -y],
            size[2],
            size[1],
            [-high[2], -high[1]],
        ),
    ];
}
export function dxf(view) {
    // One view per file, model space in millimetres. Negative Z is north.
    const out = [];
    const pair = (k, x) => out.push(k, x);
    const xy = (a, b, p) => {
        pair(a, format(1000 * p[0]));
        pair(b, format(-1000 * p[1]));
    };
    pair(0, 'SECTION');
    pair(2, 'HEADER');
    pair(9, '$ACADVER');
    pair(1, 'AC1015');
    let next = 0x100;
    const handle = () => pair(5, (next++).toString(16).toUpperCase());
    pair(9, '$HANDSEED');
    pair(5, (next + view.lines.length + 256).toString(16).toUpperCase());
    pair(9, '$INSUNITS');
    pair(70, 4);
    pair(9, '$MEASUREMENT');
    pair(70, 1);
    pair(9, '$EXTMIN');
    xy(10, 20, [view.base[0], view.base[1] + view.h]);
    pair(30, 0);
    pair(9, '$EXTMAX');
    xy(10, 20, [view.base[0] + view.w, view.base[1]]);
    pair(30, 0);
    pair(0, 'ENDSEC');
    pair(0, 'SECTION');
    pair(2, 'TABLES');
    const layers = new Set(['0', ...view.lines.map((l) => l.layer)]);
    pair(0, 'TABLE');
    pair(2, 'LAYER');
    pair(5, '2');
    pair(330, '0');
    pair(100, 'AcDbSymbolTable');
    pair(70, layers.size);
    for (const name of layers) {
        pair(0, 'LAYER');
        handle();
        pair(330, '2');
        pair(100, 'AcDbSymbolTableRecord');
        pair(100, 'AcDbLayerTableRecord');
        pair(2, name);
        pair(70, 0);
        pair(62, name === 'FLOOR' ? 8 : 7);
        pair(6, 'CONTINUOUS');
    }
    pair(0, 'ENDTAB');
    pair(0, 'ENDSEC');
    pair(0, 'SECTION');
    pair(2, 'ENTITIES');
    for (const { a, b, layer } of view.lines) {
        pair(0, 'LINE');
        handle();
        pair(100, 'AcDbEntity');
        pair(8, layer);
        pair(100, 'AcDbLine');
        xy(10, 20, a);
        xy(11, 21, b);
    }
    pair(0, 'ENDSEC');
    pair(0, 'EOF');
    return out.join('\r\n') + '\r\n';
}
const f = (x) => format(x, 2);
export function sheet(model, views, r, c, plate, drive) {
    const { size } = model.bounds;
    const configs = [
        [24, 54, 248, 305],
        [306, 54, 258, 134],
        [306, 222, 258, 137],
    ];
    const required = Math.max(
        ...views.map(
            ({ w, h }, i) => 1000 * Math.max(w / (configs[i][2] - 33), h / (configs[i][3] - 25)),
        ),
    );
    const ratio =
        [
            25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 600, 750, 1000, 1250, 1500, 2000, 2500,
            5000,
        ].find((v) => v >= required) || Math.ceil(required);
    const mm = 1000 / ratio;
    const ink = '#123446',
        accent = '#a04923',
        soft = '#547485',
        paper = '#fffefa';
    const text = (x, y, str, s = 3.3, fill = ink, anchor = 'start', style = '') =>
        `<text x="${f(x)}" y="${f(y)}" font-size="${s}" fill="${fill}" text-anchor="${anchor}" ${style}>${str}</text>`;
    const path = (d, color = ink, w = 0.28, style = '') =>
        `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" ${style}/>`;
    const dim = (x, y, len, label, turn = 0) =>
        `<g transform="translate(${f(x)} ${f(y)}) rotate(${turn})">${path('M0 0H' + f(len) + ' M-1 1L1 -1 M' + f(len - 1) + ' 1l2 -2', soft, 0.22)}${text(len / 2, -1.4, label, 3.1, soft, 'middle')}</g>`;
    const panels = views
        .map(({ name, at, w, h, base, lines }, i) => {
            const [left, top, width, height] = configs[i],
                W = w * mm,
                H = h * mm;
            const x = left + width / 2 - W / 2 + 2,
                y = top + height / 2 - H / 2 + 5;
            const pt = ([u, v]) => f(x + (u - base[0]) * mm) + ' ' + f(y + (v - base[1]) * mm);
            const line = (q) => 'M' + pt(q.a) + 'L' + pt(q.b);
            let d =
                text(left, top, '0' + (i + 1), 4, accent) +
                text(left + 10, top, name, 4.4, ink, 'start', 'font-weight="600"') +
                text(left + width, top, at, 3.4, soft, 'end');
            d +=
                path(
                    lines
                        .filter((q) => q.layer === 'FLOOR')
                        .map(line)
                        .join(''),
                    '#9bb3b7',
                    0.17,
                ) +
                path(
                    lines
                        .filter((q) => q.layer !== 'FLOOR')
                        .map(line)
                        .join(''),
                    ink,
                    0.38,
                );
            d +=
                dim(x, y + H + 5, W, Math.round(w * 1000)) +
                dim(x - 6, y + H, H, Math.round(h * 1000), -90);
            if (!i) {
                const X = f(x + W / 2),
                    Y = f(y + H / 2);
                d += path(
                    `M${f(x - 4)} ${Y}h${f(W + 8)}M${X} ${f(y - 4)}v${f(H + 8)}`,
                    accent,
                    0.21,
                    'stroke-dasharray="3 1 .5 1"',
                );
                d +=
                    text(x + W + 6, y + H / 2 + 1, 'A', 3.8, accent) +
                    text(x + W / 2, y - 5, 'B', 3.8, accent, 'middle');
                if (model.rules.rows) {
                    for (const [j, q] of model.rules.rows.entries()) {
                        const z = y + mm * ((q.z - model.rules.origin) * model.rules.scale - base[1]);
                        d += text(x + W + 2, z + 0.8, String(j + 1).padStart(2, '0'), 2.55, soft);
                        if (j) {
                            const step = (q.z - model.rules.rows[j - 1].z) * model.rules.scale;
                            if (step * mm > 9)
                                d += dim(x + W + 9, z, step * mm, Math.round(step * 1000), -90);
                        }
                    }
                }
            }
            return d;
        })
        .join('');
    const dominant = r.summary.top[0],
        label =
            drive.kind === 'Recording'
                ? 'Recording'
                : drive.kind === 'MusicXML'
                  ? 'MusicXML'
                  : drive.kind === 'MIDI'
                    ? 'MIDI'
                    : drive.kind === 'ABC'
                      ? 'ABC'
                      : drive.kind === 'Printed score'
                        ? 'Printed score'
                        : drive.kind === 'BWV 846'
                          ? 'Bach · BWV 846'
                          : 'Laboratory force';
    const bar = [1, 2, 5, 10, 20, 50, 100].filter((q) => q * mm < 76).at(-1) || 0.5;
    const body =
        path(
            'M14 14H580V406H14Z M14 40H580 M289 40V370 M289 206H580 M14 370H580 M14 395H580',
            soft,
            0.35,
        ) +
        text(24, 30, 'C A N T U S', 6.3, accent) +
        text(87, 30, model.title, 8.4, ink, 'start', 'font-family="Georgia,serif"') +
        text(568, 28, '01     /     FORM STUDY', 4, ink, 'end') +
        text(568, 34, 'Concept only · unsuitable for construction', 3.2, accent, 'end') +
        panels +
        text(24, 380, 'MODEL ENVELOPE     /     WIDTH × HEIGHT × DEPTH', 3, soft) +
        text(24, 389, size.map((s) => Math.round(s * 1000)).join(' × ') + ' mm', 5) +
        text(168, 380, 'PLATE     /     SIMPLY SUPPORTED', 3, soft) +
        text(
            168,
            389,
            `${r.summary.material.name}   ·   ${Math.round(plate.a * 1000)} × ${Math.round(plate.b * 1000)} × ${plate.mm} mm`,
            4,
        ) +
        text(312, 380, label.toUpperCase() + '     /     DOMINANT MODE', 3, soft) +
        text(
            312,
            389,
            `(${dominant.m}, ${dominant.n})   ·   ${f(dominant.hz)} Hz   ·   ${c.target} supports`,
            4,
        ) +
        text(466, 380, 'A2     /     1∶' + ratio + '  AT ACTUAL SIZE', 3, soft) +
        path(`M466 386v3h${f(bar * mm)}v-3`, ink, 0.58) +
        text(468 + bar * mm, 389, bar + ' m', 3.3) +
        text(
            24,
            402,
            'Dimensions in mm refer to overall extents. Pale lines show floor surfaces. Dark lines show actual cuts. Centre marks locate sections.',
            3,
            soft,
        ) +
        text(568, 402, 'CANTUS     /     A–01', 3.1, ink, 'end');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="594mm" height="420mm" viewBox="0 0 594 420" font-family="Arial,sans-serif"><title>Cantus · ${model.title} · measured geometry</title><rect width="594" height="420" fill="${paper}"/>${body}</svg>`;
}
export function schedule(model) {
    return (
        [
            'column,x_mm,y_mm,z_mm,height_mm,profile,material',
            ...model.members.map((q, i) =>
                [
                    i + 1,
                    ...[q.x, q.y, q.z, q.height].map((x) => format(1000 * x, 2)),
                    q.style,
                    q.material,
                ].join(','),
            ),
        ].join('\r\n') + '\r\n'
    );
}
