// Rindel (2023), Acta Acustica 7, 20, section 2.2. These are
// diagnostics. The measured map does not supply equivalent per-band flags.
export function linearity(v) {
    const xi = Number.isFinite(v.t20r2) ? 1000 * (1 - v.t20r2) : null;
    const curvature = v.t20 > 0 && v.t30 > 0 ? 100 * (v.t30 / v.t20 - 1) : null;
    const status =
        !(v.t20 > 0) || xi === null
            ? 'missing'
            : v.t20r2 < 0.99 || (curvature !== null && Math.abs(curvature) > 10 + 1e-12)
              ? 'irregular'
              : curvature === null
                ? 'partial'
                : 'straight';
    return { xi, curvature, status };
}
export const midband = (response, k) => {
    const values = response.slice(2, 4).map((v) => v[k]);
    return values.length === 2 && values.every(Number.isFinite) ? (values[0] + values[1]) / 2 : null;
};
