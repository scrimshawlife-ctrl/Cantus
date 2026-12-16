// López-Martín et al., Acústica 2012, Figs. 3 and 6, Table 1.
// Area and dimensionless octave coefficients are inputs to their simulation.
// No observation of audience presence is implied by the coverage control.
export const rotunda = {
    bronzeLeaf: [151.8, [0.15, 0.11, 0.1, 0.07, 0.06, 0.06], [0.12, 0.12, 0.12, 0.12, 0.12, 0.12]],
    vaultLower: [1742.1, [0.06, 0.06, 0.07, 0.08, 0.09, 0.1], [0.2, 0.3, 0.4, 0.5, 0.5, 0.5]],
    vaultUpper: [673, [0.06, 0.06, 0.07, 0.08, 0.09, 0.12], [0.2, 0.3, 0.4, 0.5, 0.5, 0.5]],
    shaftRome: [655.6, [0.01, 0.01, 0.01, 0.02, 0.02, 0.02], [0.2, 0.3, 0.4, 0.5, 0.55, 0.6]],
    drumRome: [1883, [0.01, 0.01, 0.01, 0.02, 0.02, 0.02], [0.15, 0.2, 0.25, 0.3, 0.3, 0.3]],
    floorRome: [1531, [0.01, 0.01, 0.01, 0.02, 0.02, 0.02], [0.15, 0.2, 0.25, 0.3, 0.3, 0.3]],
    visitors: [1531, [0.1, 0.21, 0.41, 0.65, 0.75, 0.71], [0.3, 0.4, 0.5, 0.6, 0.7, 0.7]],
    recessRome: [2778.9, [0.08, 0.09, 0.11, 0.12, 0.12, 0.12], [0.15, 0.15, 0.15, 0.15, 0.15, 0.15]],
};
// Approximate registration using the floor circle in Fig. 3. The drawing
// places north to the right. Use X across the nave and +Z toward the doors.
// Source and ear heights are assumptions. F2 is away from all 15 listeners.
export function pantheonPairs() {
    const points = [
        [11, -9.7, -15],
        [12, 0, -10.65],
        [13, 9.8, -15],
        [21, -9.7, -7.5],
        [23, 9.8, -7.5],
        [30, -16.2, 0],
        [31, -9.7, 0],
        [32, 0, 0],
        [33, 9.8, 0],
        [34, 16.2, 0],
        [41, -9.7, 7.5],
        [43, 9.8, 7.5],
        [51, -9.7, 15],
        [52, 0, 10.65],
        [53, 9.8, 15],
    ];
    return points.map(([location, x, z]) => ({ location, S: [0, 1.5, -18.4], L: [x, 1.2, z] }));
}
export function treatments(g, R, H, rise) {
    // Coefficients belong to acoustic faces, independently of surface tint.
    const threshold =
        H + rise * (rotunda.vaultLower[0] / (rotunda.vaultLower[0] + rotunda.vaultUpper[0]));
    const niche = [];
    for (const f of g.faces) {
        if (f.role === 'door') {
            f.m = 'bronzeLeaf';
            continue;
        }
        if (f.role === 'floor') {
            if (g.c.finish === 'original') f.m = 'floorRome';
            continue;
        }
        if (f.role === 'column') {
            if (g.c.support === 'original') f.m = 'shaftRome';
            continue;
        }
        if (f.role === 'roof' && f.center[1] >= H - 1e-4) {
            if (g.c.ceiling === 'original') f.m = f.center[1] < threshold ? 'vaultLower' : 'vaultUpper';
            continue;
        }
        if (f.role === 'roof' && g.c.ceiling !== 'original') continue;
        const recessed = f.p.some(([x, , z]) => Math.hypot(x, z) > R + 0.01);
        f.m = recessed ? 'recessRome' : 'drumRome';
        if (recessed) niche.push(f);
    }
    // Replace only the incomplete recess area in the diffuse calculation.
    // Early paths still interact with seven finite, shallow modelled bays.
    const area = niche.reduce((s, f) => s + f.area, 0);
    const effectiveArea = rotunda.recessRome[0] * (R / 21.65);
    if (area > 0 && g.c.recess === 'effective')
        for (const f of niche) f.exposed = [[0, (f.area * effectiveArea) / area]];
    g.recess = { area, effectiveArea: g.c.recess === 'effective' ? effectiveArea : area };
}
