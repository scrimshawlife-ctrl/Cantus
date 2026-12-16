/** Transverse displacement transfer of an isotropic, simply supported plate.
 * Positive-frequency steady state. Frequencies are incoherent, modes at a
 * given frequency add as complex displacements before squaring.
 */
export const materials = {
    aluminium: { name: 'Aluminium 5052', E: 70.3e9, rho: 2700, nu: 0.33 },
    steel: { name: 'Stainless steel 304', E: 193e9, rho: 8000, nu: 0.29 },
};
export const defaults = { metal: 'aluminium', a: 0.6, b: 0.45, mm: 2, eta: 0.02, u: 0.37, v: 0.31 };
export const slots = 12;
export const limit = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export function plateProperties(config) {
    const { a, b, mm, eta, u, v, metal } = config;
    const material = materials[metal];
    if (
        !Object.hasOwn(materials, metal) ||
        ![a, b, mm, eta, u, v].every(Number.isFinite) ||
        Math.min(a, b) < 0.25 ||
        Math.max(a, b) > 1 ||
        mm < 1 ||
        mm > 5 ||
        eta < 0.002 ||
        eta > 0.1 ||
        Math.min(u, v) < 0.01 ||
        Math.max(u, v) > 0.99
    )
        throw Error('Plate settings are outside the supported range.');
    return simplySupported(a, b, mm / 1000, material);
}
export function simplySupported(a, b, h, material) {
    const { E, rho, nu } = material;
    const D = (E * h ** 3) / (12 * (1 - nu * nu));
    const mass = (rho * h * a * b) / 4;
    const factor = (Math.PI / 2) * Math.sqrt(D / (rho * h));
    return { D, mass, factor, material, frequency: (m, n) => factor * ((m / a) ** 2 + (n / b) ** 2) };
}
export function spectrum(kind, seconds, values, info = '') {
    const list = [...values]
        .map(([hz, frames]) => ({ hz, frames, power: frames.reduce((a, b) => a + b, 0) }))
        .filter((q) => q.power > 0 && q.hz > 0)
        .sort((a, b) => b.power - a.power || a.hz - b.hz);
    if (!list.length || !(seconds > 0))
        throw Error('No usable pitched notes or audio energy. Choose a different file.');
    const total = list.reduce((a, b) => a + b.power, 0);
    const entries = list
        .slice(0, 512)
        .map((q) => ({ hz: q.hz, frames: Array.from(q.frames, (x) => x / total) }));
    return { kind, seconds, entries, info };
}
// A single steady laboratory excitation for exploring a known plate mode.
export function laboratory(hz = 235) {
    return spectrum(
        'Laboratory force',
        1,
        [[hz, Array(slots).fill(1)]],
        'One steady frequency. No playback.',
    );
}
const sq = (x) => x * x;
const sine = (m, u) => (u === 0 || u === 1 ? 0 : Math.sin(Math.PI * m * u));
export function response(config, drive, order = 24, N = 96, keep = 64) {
    const { u, v, eta } = config;
    const { frequency, D, mass, material } = plateProperties(config);
    const cutoff = 0.8 * Math.min(frequency(1, order + 1), frequency(order + 1, 1));
    const modes = [];
    for (let m = 1; m <= order; m++)
        for (let n = 1; n <= order; n++) {
            const hz = frequency(m, n),
                omega2 = sq(2 * Math.PI * hz);
            modes.push({
                m,
                n,
                hz,
                omega2,
                imag: eta * omega2,
                force: (sine(m, u) * sine(n, v)) / mass,
            });
        }
    const parts = [];
    let accepted = 0;
    if (!Array.isArray(drive.entries) || drive.entries.length > 512) throw Error('Invalid spectrum.');
    for (const { hz, frames } of drive.entries) {
        if (
            !Number.isFinite(hz) ||
            hz <= 0 ||
            !Array.isArray(frames) ||
            frames.length !== slots ||
            frames.some((f) => !Number.isFinite(f) || f < 0 || f > 1.000001)
        )
            throw Error('Invalid spectral sample.');
        if (hz > cutoff) continue;
        const power = frames.reduce((a, b) => a + b, 0);
        accepted += power;
        const w2 = sq(2 * Math.PI * hz);
        let norm = 0;
        for (const q of modes) norm += sq(q.force) / (sq(q.omega2 - w2) + sq(q.imag));
        parts.push({ hz, w2, power, frames, weight: power * norm });
    }
    parts.sort((a, b) => b.weight - a.weight);
    const total = parts.reduce((s, t) => s + t.weight, 0);
    if (!(total > 0))
        throw Error('The drive exceeds the modal bandwidth. Reduce plate size or increase thickness.');
    const retained = parts.slice(0, keep),
        side = N + 1;
    const basis = Array.from({ length: side }, (_, k) =>
        Float64Array.from({ length: order }, (_, j) => sine(j + 1, k / N)),
    );
    const field = new Float64Array(side * side),
        time = new Float64Array(slots);
    const modal = new Float64Array(modes.length);
    const xre = new Float64Array(order),
        xim = xre.slice(),
        re = new Float64Array(modes.length),
        im = re.slice();
    for (const p of retained) {
        for (let k = 0; k < slots; k++) time[k] += (p.frames[k] * p.weight) / (p.power || 1);
        modes.forEach(({ omega2, imag, force }, j) => {
            const delta = omega2 - p.w2,
                amp = force / (sq(delta) + sq(imag));
            re[j] = amp * delta;
            im[j] = -amp * imag;
            modal[j] += p.power * (sq(re[j]) + sq(im[j]));
        });
        for (let i = 1; i < N; i++) {
            xre.fill(0);
            xim.fill(0);
            for (let m = 0; m < order; m++) {
                const c = basis[i][m];
                for (let n = 0; n < order; n++) {
                    xre[n] += c * re[m * order + n];
                    xim[n] += c * im[m * order + n];
                }
            }
            for (let j = 1; j < N; j++) {
                let a = 0,
                    b = 0;
                for (let n = 0; n < order; n++) {
                    a += basis[j][n] * xre[n];
                    b += basis[j][n] * xim[n];
                }
                field[j * side + i] += p.power * (a * a + b * b);
            }
        }
    }
    const max = Math.sqrt(field.reduce((a, b) => Math.max(a, b), 0));
    if (!(max > 0)) throw Error('No plate motion resolved at this force point.');
    for (let i = 0; i < field.length; i++) field[i] = Math.sqrt(field[i]) / max;
    const sum = retained.reduce((s, p) => s + p.weight, 0);
    const motion = Array.from(time, (q) => Math.sqrt((q * slots) / sum));
    const top = modes
        .map(({ m, n, hz }, i) => ({ m, n, hz, share: modal[i] / sum }))
        .sort((a, b) => b.share - a.share)
        .slice(0, 12);
    const summary = {
        material,
        D,
        mass,
        order,
        N,
        cutoff,
        accepted,
        components: retained.length,
        retained: sum / total,
        peakTransfer: max,
        firstHz: frequency(1, 1),
        top,
        driveHz: retained[0].hz,
        motion,
    };
    const at = (s, t) => {
        const x = limit(s) * N,
            y = limit(t) * N,
            i = Math.min(N - 1, Math.floor(x)),
            j = Math.min(N - 1, Math.floor(y));
        const lerp = (r) => field[r * side + i] * (1 - x + i) + field[r * side + i + 1] * (x - i);
        return (1 - y + j) * lerp(j) + (y - j) * lerp(j + 1);
    };
    return { at, field, summary };
}
