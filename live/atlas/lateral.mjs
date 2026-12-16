// A vertical joint scatters in the horizontal plane. The diffuse component
// of a riser and its finite-strip deficit are separate energy channels.
// See docs/validation/Directional.md for assumptions and sensitivity.
import { add, mul } from './fabric.mjs';

export function lateralRay(n, vertical, u) {
    const s = 2 * u - 1;
    const across = [n[2], 0, -n[0]];
    const radial = add(mul(n, Math.sqrt(Math.max(0, 1 - s * s))), mul(across, s));
    return add([0, vertical, 0], mul(radial, Math.sqrt(Math.max(0, 1 - vertical * vertical))));
}

// Gaussian receiver kernel in vertical direction cosine y. Reflect at +/-1
// to retain power at grazing incidence. For k >= 1.7 the omitted images
// are beyond ten standard deviations. dOmega = d(azimuth) dy.
export function lateralDensity(y, mu, vertical, k = 100) {
    if (mu <= 0 || Math.abs(y) >= 1) return 0;
    const gaussian = (x) => Math.exp(-0.5 * k * x * x);
    let g = 0;
    const count = k >= 36 ? 1 : 2;
    for (let i = -count; i <= count; i++) {
        g += gaussian(y - vertical + 4 * i) + gaussian(2 - y - vertical + 4 * i);
    }
    const cosine = Math.min(1, mu / Math.sqrt(1 - y * y));
    // 4 pi times cos(phi)/2 times the folded vertical density.
    return Math.sqrt(2 * Math.PI * k) * cosine * g;
}

// Importance-sample one branch for the full spectrum. The proposal
// uses the two central bands, but each octave retains its own weight.
export function scatterBranch(energy, material, wide, u) {
    const total = wide[2] + wide[3];
    // If only the lowest bands diffract, a proposal based solely on the
    // mid frequencies could miss that branch entirely.
    const both = material.some((v) => v > 0) && wide.some((v, i) => v > material[i]);
    const mid = total > 0 ? (material[2] + material[3]) / total : 0.5;
    const probability = both
        ? Math.min(0.95, Math.max(0.05, mid))
        : material.some((v) => v > 0)
          ? 1
          : 0;
    const fan = probability >= 1 || u < probability;
    const draw = fan ? probability : 1 - probability;
    return {
        fan,
        energy: energy.map((e, i) => {
            const share = fan ? material[i] : wide[i] - material[i];
            return wide[i] > 0 ? (e * share) / (draw * wide[i]) : 0;
        }),
    };
}
