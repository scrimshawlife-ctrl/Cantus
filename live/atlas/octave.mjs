// Butterworth prototype -> bandpass via prewarped bilinear transform.
// Each complex pole pair is realized in its own double-precision second-order section.
export function octave(input, rate, center, order = 4) {
    const v = Float64Array.from(input);
    const lo = Math.tan((Math.PI * center) / Math.SQRT2 / rate),
        hi = Math.tan((Math.PI * center * Math.SQRT2) / rate),
        B = hi - lo,
        W = hi * lo;
    const w = 2 * Math.atan(Math.sqrt(W));
    let count = 0;
    for (let j = 0; j < order; j++) {
        const t = ((2 * j + 1 + order) * Math.PI) / (2 * order),
            a = B * Math.cos(t),
            b = B * Math.sin(t);
        // Solve s² - B p s + W = 0. Keep the upper half-plane poles.
        const X = a * a - b * b - 4 * W,
            Y = 2 * a * b,
            m = Math.hypot(X, Y);
        const p = Math.sqrt(Math.max(0, (m + X) * 0.5)),
            q = Math.sign(Y || 1) * Math.sqrt(Math.max(0, (m - X) * 0.5));
        for (const s of [-1, 1]) {
            const re = (a + s * p) / 2,
                im = (b + s * q) / 2;
            if (im <= 0) continue;
            const den = (1 - re) ** 2 + im ** 2,
                r = (1 - re * re - im * im) / den,
                k = (2 * im) / den;
            const A = -2 * r,
                D = r * r + k * k;
            const gain =
                Math.hypot(
                    1 + A * Math.cos(w) + D * Math.cos(2 * w),
                    A * Math.sin(w) + D * Math.sin(2 * w),
                ) /
                (2 * Math.sin(w));
            let u = 0,
                l = 0;
            for (let i = 0; i < v.length; i++) {
                const x = v[i] * gain,
                    y = x + u;
                u = l - A * y;
                l = -x - D * y;
                v[i] = y;
            }
            count++;
        }
    }
    if (count !== order) throw Error('Octave filter is unresolved at this sample rate.');
    return v;
}
