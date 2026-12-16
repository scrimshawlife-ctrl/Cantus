import first from '../docs/validation/s1-dense.json' with { type: 'json' };
import second from '../docs/validation/s2-dense.json' with { type: 'json' };
import study from '../docs/validation/local.json' with { type: 'json' };
import { stats } from './local-study.mjs';
import assert from 'node:assert/strict';
export const dense = { s1: first, s2: second };
export function convergence(key) {
    const q = dense[key];
    assert.equal(q.rays, 32768);
    const groups = study.epidaurus[key].rows.map(({ point, radius, degrees, t20 }) => {
        const v = q.rows[point - 1];
        assert.equal(v.radius, radius);
        assert.equal(v.degrees, degrees);
        return { ...t20, dense: v.t20 };
    });
    const both = groups.filter((r) => Number.isFinite(r.dense) && Number.isFinite(r.aperture));
    const common = both.filter((r) => Number.isFinite(r.observed));
    return {
        moves: stats(both, (r) => r.dense - r.aperture),
        base: stats(common, (r) => r.aperture - r.observed),
        dense: stats(common, (r) => r.dense - r.observed),
    };
}
