// Conservative exchange with absorbing sinks. U is column stochastic if all
// exterior losses vanish. Uniformisation sums non-negative Poisson terms, then
// squares back to the requested step. The result is exp(A dt), not a split
// between loss and transfer. Matrices are tiny and cached during each decay.
export function propagator({ V, transfer, loss, rate }, dt) {
    const n = V.length,
        size = n * n;
    const identity = () => Float64Array.from({ length: size }, (_, k) => Number(k % (n + 1) === 0));
    if (!rate || !dt) return identity();
    const multiply = (a, b) => {
        const product = new Float64Array(size);
        for (let i = 0; i < n; i++)
            for (let k = 0; k < n; k++)
                for (let j = 0; j < n; j++) product[i * n + j] += a[i * n + k] * b[k * n + j];
        return product;
    };
    const u = identity();
    for (let j = 0; j < n; j++) u[j * n + j] -= loss[j] / rate;
    for (const { a, b, K } of transfer) {
        for (const [i, j] of [
            [a, b],
            [b, a],
        ]) {
            const p = K / (rate * V[j]);
            u[i * n + j] += p;
            u[j * n + j] -= p;
        }
    }
    for (let j = 0; j < n; j++) u[j * n + j] = Math.max(0, u[j * n + j]);
    const splits = Math.max(0, Math.ceil(Math.log2(2 * rate * dt))),
        t = (rate * dt) / 2 ** splits;
    let power = identity(),
        weight = Math.exp(-t),
        sum = new Float64Array(size);
    for (let j = 0; j < 24; j++) {
        for (let k = 0; k < size; k++) sum[k] += weight * power[k];
        weight *= t / (j + 1);
        if (weight < 1e-18) break;
        power = multiply(power, u);
    }
    for (let j = 0; j < splits; j++) sum = multiply(sum, sum);
    return sum;
}
export function evolve(E, cf, dt, temp) {
    if (cf.dt !== dt) {
        cf.step = propagator(cf, dt);
        cf.dt = dt;
    }
    let k = 0;
    for (let j = 0; j < E.length; j++) {
        let v = 0;
        for (let i = 0; i < E.length; i++) v += cf.step[k++] * E[i];
        temp[j] = v;
    }
    E.set(temp);
    return E;
}
