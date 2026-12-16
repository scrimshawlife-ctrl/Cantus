// Receiver connections at each reflection, with a free escape boundary.
// A ray carries 1/N of source energy. Multiplication by 4π converts
// radiance at the receiver to the 1/r² convention of the direct ray.
import { add, sub, mul, unit, norm, dot } from './fabric.mjs';
import { air, cast, alpha, scatter, stripPower, stripProjection, emitterPower } from './paths.mjs';
import { lateralRay, lateralDensity, scatterBranch } from './lateral.mjs';
import { bands, rand32 } from './catalog.mjs';
// 4π times the density per steradian. A full-sphere exponential around
// the mirror direction has unit integral, as does its folded hemisphere.
export function specularDensity(cos, mu, muMirror, k = 100) {
    return (
        ((2 * k) / (1 - Math.exp(-2 * k))) *
        (Math.exp(k * (cos - 1)) + Math.exp(k * (cos - 2 * mu * muMirror - 1)))
    );
}
export function redistribute(s, strip, range, hz, speed) {
    const F = stripPower(strip.width, strip.cos2, strip.distance, range, hz, speed);
    // Secondary illuminated edges are incoherent. Only the fraction s
    // of the remaining mirror power is exposed to this additional split.
    return strip.secondary ? s + (1 - s) * (1 - F) * s : 1 - (1 - s) * F;
}
// This is a sensitivity model, not a material constant. After three riser
// encounters, accumulate squared flights relative to a right-angle chord.
// A normal first hit has the strongest radial alignment. Use the same
// 0.1 direction-cosine width as the unbroadened fan. See Finite.md.
export function trainSurvival(legs2, radius, tangent) {
    const exposure = legs2 / (2 * radius * radius);
    const aligned = Math.exp(-50 * tangent * tangent);
    return Math.exp(-0.5 * exposure * exposure * (2 - aligned));
}
function reflectors(g, S, count) {
    g.large ??= g.faces
        .slice()
        .sort((a, b) => b.area - a.area)
        .slice(0, 52);
    const finite = g.c.sampling === 'finite';
    const key = [
        finite,
        ...S,
        count,
        g.c.seed,
        g.c.pattern,
        g.c.orientation,
        g.c.absorption,
        g.c.temp,
        g.c.rh,
        g.transport,
        g.threeCentres,
        g.edgeSpread,
        g.c.beamOrder,
    ].join('/');
    if (g.outdoorCache?.key === key) return g.outdoorCache.nodes;
    const rng = rand32(g.c.seed),
        nodes = [],
        reach = g.scale * 3,
        atm = air(g.c);
    const angle = (g.c.orientation * Math.PI) / 180,
        axis = [Math.sin(angle), 0, -Math.cos(angle)];
    const sphere = (y, a) => [
        Math.cos(a) * Math.sqrt(1 - y * y),
        y,
        Math.sin(a) * Math.sqrt(1 - y * y),
    ];
    // Split both lobes at the first bounce. For subsequent bounces use weighted
    // sampling across six bands, including band-dependent edge scattering.
    const send = (
        x,
        d,
        energy,
        length,
        bounce,
        mixed,
        previous = null,
        firstLarge = false,
        train = null,
    ) => {
        if (bounce >= (g.transport ? 32 : 16)) return;
        const hit = cast(g, x, add(x, mul(d, reach)));
        if (!hit) return;
        const { face, point } = hit,
            r = hit.t * reach;
        const n = dot(face.n, d) < 0 ? face.n : mul(face.n, -1);
        const mirror = sub(d, mul(n, 2 * dot(n, d)));
        const reflected = energy.map(
            (e, i) =>
                e *
                (1 - alpha(g, face.m, i)) *
                10 ** ((-atm.db[i] * r) / 10) *
                (previous
                    ? stripPower(
                          previous.width,
                          previous.cos2,
                          previous.distance,
                          r,
                          bands[i],
                          atm.speed,
                      )
                    : 1),
        );
        const weight = bands.map((_, i) => scatter(face.m, i));
        const next = add(point, mul(n, 0.0004));
        const sharp = g.large?.includes(face) ?? false;
        // Order two is explicitly traced only for pairs inside the image budget.
        const beam = mixed || bounce >= 2 || (bounce === 1 && !(sharp && firstLarge));
        const lateral = g.threeCentres && face.role === 'riser' && face.m === 'tierFace';
        const secondary = lateral && beam && g.edgeSpread;
        const strip =
            face.strip && (!(g.transport && beam) || secondary)
                ? { width: face.strip.width, cos2: stripProjection(face, d), distance: r, secondary }
                : null;
        // Track geometry along the same launches in both scattering banks.
        // Do not kill walkers or consume a different random sequence.
        let history = null;
        if (finite) {
            const previousCount = train?.count ?? 0;
            history = {
                order: bounce + 1,
                count: previousCount + Number(lateral),
                tangent: !previousCount && lateral ? d[0] * n[2] - d[2] * n[0] : (train?.tangent ?? 1),
                legs2: (train?.legs2 ?? 0) + (previousCount >= 3 ? r * r : 0),
            };
        }
        nodes.push({
            history,
            vertical: lateral ? d[1] : null,
            point,
            n,
            mirror,
            energy: reflected,
            weight,
            length: length + r,
            beam,
            face,
            strip,
        });
        let split = weight;
        // For resolved coherent paths, redirect half the finite-size
        // deficit into a cosine lobe. The other half escapes over the open
        // edge. This bilateral split is an assumption. Late rays instead
        // use the empirical scattering fractions. For secondary riser edges
        // all redirected energy stays in the scattering budget. Other late
        // paths use surface scattering alone, including unresolved losses
        // from the specular direction. Evaluate the specular range to the next
        // collision here and to the actual listener on receiver connections.
        if (g.transport && strip) {
            const nextHit = cast(g, next, add(next, mul(mirror, reach)));
            const r2 = nextHit ? nextHit.t * reach : Infinity;
            split = weight.map((s, i) => redistribute(s, strip, r2, bands[i], atm.speed));
        }
        const view = secondary ? 1 : 0.5;
        const wide = (i) => weight[i] + view * (split[i] - weight[i]);
        const propagate = (diffuse, prob) => {
            let e = reflected.map((v, i) => (v * (diffuse ? wide(i) : 1 - split[i])) / prob);

            let direction = diffuse ? unit(add(n, sphere(2 * rng() - 1, rng() * Math.PI * 2))) : mirror;
            if (diffuse && lateral) {
                const branch = scatterBranch(
                    e,
                    weight,
                    bands.map((_, i) => wide(i)),
                    rng(),
                );
                e = branch.energy;
                if (branch.fan) direction = lateralRay(n, d[1], rng());
            }
            send(
                next,
                direction,
                e,
                length + r,
                bounce + 1,
                mixed || diffuse,
                diffuse || g.transport ? null : strip,
                sharp,
                history,
            );
        };
        if (!bounce) {
            propagate(false, 1);
            propagate(true, 1);
            return;
        }
        const sum = reflected.reduce((a, b) => a + b, 0);
        if (sum < 1e-14 / count) return;
        const probability = Math.max(
            0.05,
            Math.min(0.95, reflected.reduce((s, v, i) => s + v * wide(i), 0) / sum),
        );
        const diffuse = rng() < probability;
        propagate(diffuse, diffuse ? probability : 1 - probability);
    };
    for (let k = 0; k < count; k++) {
        const d = sphere((2 * (k + 0.5)) / count - 1, k * 2.399963229728653 + g.c.seed);
        const gain = emitterPower(g.c, dot(d, axis));
        send(
            S,
            d,
            bands.map(() => gain / count),
            0,
            0,
            false,
        );
    }
    g.outdoorCache = { key, nodes };
    return nodes;
}
// Project a disk covering four nominal launch directions at the cumulative
// path range. Its exact solid angle divided by its area tends to 1/d².
// The angular mean of a uniform cone is (1 + cos(theta))/2. Multiply it
// by the resultant of the incident vMF lobe and invert coth(k)-1/k.
// This is a spatial estimator. It does not add a new reflection or delay.
export function footprint(distance, travel, count, cells = 4) {
    const radius2 = (4 * cells * travel * travel) / count;
    const hyp = Math.hypot(distance, Math.sqrt(radius2));
    const extent = 2 / (hyp * (hyp + distance));
    const m = (0.99 * (1 + distance / hyp)) / 2;
    let k = 1 / (1 - m);
    if (k < 13) {
        for (let j = 0; j < 4; j++) {
            const c = 1 / Math.tanh(k);
            k -= (c - 1 / k - m) / (1 - c * c + 1 / (k * k));
        }
    }
    return { k, extent };
}
export function openField(g, S, L, dt, count = 2048) {
    const atm = air(g.c),
        bins = bands.map(() => new Float64Array(Math.ceil(5 / dt)));
    // Fold the normalized spherical lobe into the reflecting hemisphere.
    // This avoids clipping its energy at grazing incidence.
    for (const p of reflectors(g, S, count)) {
        const delta = sub(L, p.point),
            d = norm(delta);
        if (d < 0.001) continue;
        const dir = mul(delta, 1 / d),
            mu = dot(dir, p.n);
        if (mu <= 0 || cast(g, p.point, L, p.face)) continue;
        const t = Math.round((p.length + d) / (atm.speed * dt));
        if (t >= bins[0].length) continue;
        const patch =
            (g.c.sampling === 'aperture' ||
                g.c.sampling === 'dense' ||
                g.c.sampling === 'calibrated' ||
                g.threeCentres) &&
            p.beam
                ? footprint(d, p.length, count, g.threeCentres ? 32 : 4)
                : null;
        // Through order three, count only confirmed mirror arrivals from
        // the image calculation. Scattered lobes still connect. Unresolved
        // early mirrors are omitted, so this is a conservative estimate.
        const history = p.history;
        const survival =
            history && history.count >= 3
                ? trainSurvival(history.legs2 + d * d, g.seating.end, history.tangent)
                : 1;
        const beam =
            p.beam && (!history || history.order > 3)
                ? specularDensity(dot(dir, p.mirror), mu, dot(p.mirror, p.n), patch?.k)
                : 0;
        const fan = p.vertical === null ? null : lateralDensity(dir[1], mu, p.vertical, patch?.k);
        for (let i = 0; i < 6; i++) {
            const s =
                    g.transport && p.strip
                        ? redistribute(p.weight[i], p.strip, d, bands[i], atm.speed)
                        : p.weight[i],
                gain =
                    (fan === null
                        ? 4 * (p.weight[i] + 0.5 * (s - p.weight[i])) * mu
                        : fan * p.weight[i] + (p.strip?.secondary ? 4 : 2) * (s - p.weight[i]) * mu) +
                    beam *
                        (1 - s) *
                        (p.strip && !g.transport
                            ? stripPower(
                                  p.strip.width,
                                  p.strip.cos2,
                                  p.strip.distance,
                                  d,
                                  bands[i],
                                  atm.speed,
                              )
                            : 1);
            const power = p.energy[i] * survival * gain * 10 ** ((-atm.db[i] * d) / 10);
            bins[i][t] += patch ? power * patch.extent : power / Math.max(0.25, d * d);
        }
    }
    return bins;
}

// Repeat the complete stratified launch with independent rotations and
// scattering choices. Average scattered energies before the detector and
// the decay regression. The direct and image contributions enter only once.
export const offsets = [0, 8261, 30307, 65537];
export function sampleField(g, S, L, dt, count = 2048) {
    const a = launchSet(g, S, L, dt, count);
    if (!['ensemble', 'finite'].includes(g.c.sampling)) return a;
    // Two physical assumptions on the same geometry, with the same
    // launches. Average scattered energies before adding image paths.
    const bank = Object.create(g);
    bank.edgeSpread = true;
    bank.poolCache = g.edgePool ??= [];
    bank.outdoorCache = g.edgeCache;
    const b = launchSet(bank, S, L, dt, count);
    g.edgeCache = bank.outdoorCache;
    for (let i = 0; i < a.length; i++)
        for (let j = 0; j < a[i].length; j++) a[i][j] = 0.5 * (a[i][j] + b[i][j]);
    return a;
}
function launchSet(g, S, L, dt, count) {
    if (g.c.sampling === 'dense') count *= 2;
    const result = openField(g, S, L, dt, count);
    if (
        ![
            'pooled',
            'aperture',
            'dense',
            'calibrated',
            'directional',
            'edges',
            'ensemble',
            'finite',
        ].includes(g.c.sampling)
    )
        return result;
    // Share the mesh, keeping one set of cached collisions per launch.
    const cache = (g.poolCache ??= []);
    for (let k = 1; k < offsets.length; k++) {
        const scene = Object.create(g);
        scene.c = { ...g.c, seed: (g.c.seed + offsets[k]) >>> 0 };
        scene.outdoorCache = cache[k];
        const next = openField(scene, S, L, dt, count);
        cache[k] = scene.outdoorCache;
        for (let i = 0; i < result.length; i++) {
            const h = result[i],
                x = next[i];
            for (let j = 0; j < h.length; j++) h[j] += x[j];
        }
    }
    for (const h of result) for (let j = 0; j < h.length; j++) h[j] /= offsets.length;
    return result;
}
