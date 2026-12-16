import { bands, materials, clamp, settings, rand32 } from './catalog.mjs';
import { build } from './buildings.mjs';
import { evaluate } from './decay.mjs';
import { trace } from './paths.mjs';
const pi = Math.PI;
// Reduced member dynamics. The member is an ideal oscillator, not a structural certification.
export function mechanics(g) {
    const timber = g.kind === 'timber',
        rock = g.kind === 'rock',
        tier = g.outside;
    const members = g.members.length
        ? g.members
        : [{ h: g.seating.rise, r: g.seating.step / 2, m: 'stone', style: 'tier' }];
    const loadArea =
        g.faces.reduce((a, f) => a + (f.role === 'roof' ? f.area * Math.abs(f.n[1]) : 0), 0) /
        members.length;
    const list = members.map(({ h, r, m, style }) => {
        const { E, rho, loss } = materials[m],
            sq = ['square', 'pier', 'tier'].includes(style),
            A = sq ? (1.7 * r) ** 2 : pi * r * r,
            I = sq ? (1.7 * r) ** 4 / 12 : (pi * r ** 4) / 4;
        // A first cantilever trial function with a translational compliance from joint rotation.
        const K = (3 * E * I) / h ** 3,
            joint = timber || m === 'wood' ? (0.45 * E * I) / h : Infinity;
        const stiffness = 1 / (1 / K + (h * h) / joint);
        const roofLoad =
            g.c.ceiling === 'original'
                ? timber
                    ? 95
                    : 540
                : materials[g.c.ceiling].rho * (g.c.ceiling === 'plaster' ? 0.045 : 0.18);
        const roofMass = rock || tier ? 0 : loadArea * roofLoad;
        const mass = 0.236 * rho * A * h + roofMass;
        const frequency = rock
            ? Math.sqrt(E / rho) / (4 * h)
            : tier
              ? Math.sqrt(E / rho) / (2 * (r * 2))
              : Math.sqrt(stiffness / mass) / (2 * pi);
        return {
            m,
            h,
            r,
            stiffness: rock || tier ? mass * (2 * pi * frequency) ** 2 : stiffness,
            mass,
            frequency,
            loss,
            gravityMPa: (9.80665 * (rho * A * h + roofMass)) / (A * 1e6),
            area: 2 * r * h,
        };
    });
    list.sort((a, b) => a.frequency - b.frequency);
    const representative = list[Math.floor(list.length / 2)],
        span =
            g.c.id === 'rome'
                ? 43.3 * g.params.w
                : g.c.id === 'paris'
                  ? 13 * g.params.w
                  : Math.sqrt(Math.max(1, loadArea)),
        rise = 0.3 * span * g.params.h;
    return {
        family: rock
            ? 'Rock path · quarter wave'
            : timber
              ? 'Timber · compliant joint'
              : tier
                ? 'Tier · axial mode'
                : 'Masonry · flexural estimate',
        count: list.length,
        member: representative,
        min: list[0].frequency,
        max: list.at(-1).frequency,
        gravityMPa: Math.max(...list.map((m) => m.gravityMPa)),
        thrustKN:
            timber || rock || tier || !loadArea
                ? null
                : (540 * 9.80665 * span ** 2) / (8 * rise * 1000),
        span,
        rise,
    };
}
export function responseAt(member, hz, pressure = 1) {
    const ratio = hz / member.frequency;
    return (
        (pressure * member.area) /
        member.stiffness /
        Math.sqrt((1 - ratio ** 2) ** 2 + (2 * member.loss * ratio) ** 2)
    );
}
export function initialMemory(c) {
    return {
        value: c.growth,
        returnEnergy: 0,
        activity: 0,
        bend: 0,
        age: 0,
        previous: Array(6).fill(0),
        recurrence: 0,
        steps: 0,
        signature: [],
        log: [],
    };
}
// A slow, bounded design decision after the preceding acoustic state is stable.
// Returns always multiply an input, so an empty room cannot excite itself.
export function evolve(c, state, frame, sim, structure, dt = 0.5, intervention = 'live') {
    const rms = clamp(frame.rms * 4),
        bandsIn = bands.map((_, i) => Math.max(0, Number(frame.bands?.[i + 1] || 0)));
    const sum = bandsIn.reduce((a, b) => a + b, 0);
    const weight = bandsIn.map((b) => (sum > 1e-8 ? b / sum : 1 / 6));
    const energy = sim.response.map((r, i) =>
        Math.max(
            0,
            r.energy -
                sim.route.events
                    .filter((p) => p.type === 'direct')
                    .reduce((s, p) => s + p.gains[i] ** 2, 0),
        ),
    );
    const returned = energy.reduce((s, e, i) => s + weight[i] * e, 0);
    // The absolute return and a normalized change since the first accepted state
    // contribute separately. Only the bounded creative rule consumes this contrast.
    const level = Math.sqrt(returned);
    if (state.firstPower == null && rms > 0) state.firstPower = energy.slice();
    const initialBand = state.firstPower || energy;
    const shift = energy.reduce(
        (s, e, i) => s + weight[i] * Math.log((1e-5 + e) / (1e-5 + initialBand[i])),
        0,
    );
    const measured = clamp((level / (level + 0.18)) * (1 + 0.62 * Math.tanh(shift * 3)));
    if (state.initial == null) state.initial = measured;
    const feedback =
        intervention === 'off'
            ? 0
            : intervention === 'frozen'
              ? state.initial
              : typeof intervention === 'number'
                ? intervention
                : measured;
    state.returnEnergy += (feedback - state.returnEnergy) * (1 - Math.exp(-dt / 0.65));
    const mode = structure.member,
        frequency =
            frame.fundamental > 0 ? frame.fundamental : bands[weight.indexOf(Math.max(...weight))];
    state.bend = responseAt(mode, frequency, rms);
    state.activity = rms;
    const resonance = clamp(state.bend / ((mode.area / mode.stiffness) * 2));
    const similarity = state.signature.reduce(
        (best, s) =>
            Math.max(
                best,
                weight.reduce((q, x, i) => q + Math.sqrt(x * s[i]), 0),
            ),
        0,
    );
    state.recurrence = rms > 0 ? similarity : 0;
    if (state.steps % 4 === 0 && rms > 0.05) {
        state.signature.push(weight);
        if (state.signature.length > 16) state.signature.shift();
    }
    const deposition =
        rms *
        (0.026 +
            0.064 * c.returnGain * state.returnEnergy +
            0.012 * resonance +
            0.008 * state.recurrence);
    const loss = 0.012 * (1 - rms) * state.value;
    state.value = clamp(state.value + dt * (deposition * (1 - state.value) - loss));
    state.steps++;
    state.age += dt;
    state.log.push({
        second: state.age,
        growth: state.value,
        reflected: returned,
        feedback: state.returnEnergy,
        dominantHz: bands[weight.indexOf(Math.max(...weight))],
        paths: sim.route.events.length,
        modeHz: mode.frequency,
        recurrence: state.recurrence,
    });
    if (state.log.length > 128) state.log.shift();
    return state.value;
}
export function objectives(g, aim, station = g.c.station) {
    const run = evaluate(g, g.pose(station)),
        stats = run.response.slice(2, 5);
    const mean = (k) =>
        stats.every((a) => Number.isFinite(a[k])) ? stats.reduce((a, r) => a + r[k], 0) / 3 : null;
    const decay = mean('t30'),
        clarity = mean('c80'),
        arrival = run.route.events[0]?.delay;
    let score = clarity == null ? 1e4 : Math.abs(clarity - aim.c80) / 3;
    if (!g.outside) score += decay == null ? 100 : Math.abs(Math.log(decay / aim.t30)) * 3;
    if (!Number.isFinite(arrival)) score += 100;
    return { score, decay, clarity, arrival };
}
export function optimize(user, target) {
    const c = settings(user),
        aim = { t30: clamp(+target.t30 || 2, 0.3, 18), c80: clamp(+target.c80 || 0, -20, 20) };
    c.probe = -1; // Design compares the named stations, retaining an interior's topology.
    if (c.source === c.station) throw Error('Select a listener away from the source before searching.');
    const initial = build(c, false),
        base = objectives(initial, aim);
    const list = [],
        seen = new Set();
    const trial = (cfg) => {
        const t = settings({ ...cfg, mode: 'custom' }),
            key = [t.finish, t.width, t.rise, t.opening].join('/');
        if (seen.has(key)) return;
        seen.add(key);
        const model = build(t, false),
            metrics = objectives(model, aim);
        list.push({ cfg: t, ...metrics });
    };
    const random = rand32(c.seed);
    for (const finish of ['original', 'wood', 'marble', 'carpet']) {
        trial({ ...c, finish });
        for (let i = 0; i < 7; i++)
            trial({
                ...c,
                finish,
                width: 0.8 + 0.4 * random(),
                rise: 0.74 + 0.52 * random(),
                opening: 0.55 + 0.9 * random(),
            });
    }
    list.sort((a, b) => a.score - b.score);
    const best = list[0];
    for (const key of ['width', 'rise', 'opening'])
        for (const amount of [-0.07, 0.07]) trial({ ...best.cfg, [key]: best.cfg[key] + amount });
    list.sort((a, b) => a.score - b.score);
    const options = [];
    for (const t of list)
        if (!options.some((r) => r.cfg.finish === t.cfg.finish)) {
            const g = build(t.cfg, false),
                rays = trace(g, g.source(), 320, 7),
                variation = [0.9, 1.1].map(
                    (a) =>
                        objectives(build({ ...t.cfg, absorption: t.cfg.absorption * a }, false), aim)
                            .decay,
                );
            const alternative = objectives(g, aim, 3 - t.cfg.station - t.cfg.source);
            options.push({ ...t, alternative, escaped: rays.escaped[2], variation });
            if (options.length === 3) break;
        }
    return { aim, base, count: list.length, options };
}
