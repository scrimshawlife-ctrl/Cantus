const PI = Math.PI;
const TAU = 2 * PI;
const DT = 1 / 30;
const SUBSTEPS = 2;
const WAVE_DT = DT / SUBSTEPS;
const SPEED = 24;
const PRESSURE_RESTORE = (TAU * 0.45 * WAVE_DT) ** 2;
const DIMENSIONS = [24, 48, 22];
const PROFILES = new Map([
    ['interactive', [13, 9]],
    ['high', [19, 13]],
    ['cinematic', [27, 19]],
]);
const MODES = [
    [1, 1, 0],
    [0, 2, 1],
    [1, 2, 1],
    [2, 1, 0],
    [1, 4, 1],
    [2, 3, 1],
    [1, 3, 2],
    [3, 2, 1],
];
const MATERIALS = new Map([
    ['ivory', { fundamental: 1.8, coupling: 0.37, mobility: 1.0, loss: 0.045 }],
    ['bronze', { fundamental: 2.6, coupling: 0.52, mobility: 1.24, loss: 0.016 }],
    ['slate', { fundamental: 1.5, coupling: 0.28, mobility: 0.72, loss: 0.093 }],
]);

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const number = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);
const unit = (value) => clamp(number(value), 0, 1);
const mix = (a, b, t) => a + (b - a) * t;
const materialFor = (name) => MATERIALS.get(name) ?? MATERIALS.get('ivory');

function seedComponent(seed, offset) {
    let hash = (seed ^ offset) >>> 0;
    hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
    hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

// Pressure eigenfunctions of the homogeneous rectangular Helmholtz problem.
export function rectangularMode(indices, u, v, w, boundary = 'reflect') {
    const axis = boundary === 'fixed' ? Math.sin : Math.cos;
    return axis(PI * indices[0] * u) * axis(PI * indices[1] * v) * axis(PI * indices[2] * w);
}

export function roomModeFrequency(indices, soundSpeed = 343) {
    return (
        soundSpeed *
        0.5 *
        Math.hypot(indices[0] / DIMENSIONS[0], indices[1] / DIMENSIONS[1], indices[2] / DIMENSIONS[2])
    );
}

function neighborPairs(size, stride) {
    const lower = new Int16Array(size);
    const upper = new Int16Array(size);
    if (size > 1) {
        lower.fill(-stride);
        upper.fill(stride);
        lower[0] = stride;
        upper[size - 1] = -stride;
    }
    return [lower, upper];
}

function wallDistance(x, y, z, n, h) {
    const plan = Math.min(x, y, n - 1 - x, n - 1 - y);
    return h === 1 ? plan : Math.min(plan, z, h - 1 - z);
}

function sourceWeights(n, h, source) {
    const weights = new Float32Array(n * n * h);
    const width = 0.058;
    let i = 0;
    for (let z = 0; z < h; z++) {
        const w = h === 1 ? source[2] : z / (h - 1);
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++, i++) {
                const r2 =
                    (x / (n - 1) - source[0]) ** 2 +
                    (y / (n - 1) - source[1]) ** 2 +
                    (w - source[2]) ** 2;
                if (r2 < (width * 3) ** 2) weights[i] = Math.exp((-0.5 * r2) / width ** 2);
            }
        }
    }
    return weights;
}

function prepareGrid(n, h, boundary) {
    const plane = n * n;
    const total = plane * h;
    const grid = {
        total,
        plane,
        h,
        uNeighbors: neighborPairs(n, 1),
        vNeighbors: neighborPairs(n, n),
        wNeighbors: neighborPairs(h, plane),
        edgeLoss: new Float32Array(total),
        dirichlet: new Uint8Array(total),
        open: new Float32Array(total).fill(1),
    };
    for (let z = 0, i = 0; z < h; z++) {
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++, i++) {
                const distance = wallDistance(x, y, z, n, h);
                if (boundary === 'fixed') grid.dirichlet[i] = Number(distance === 0);
                if (boundary === 'absorb') {
                    const width = Math.max(2, (h === 1 ? n : h) * 0.18);
                    grid.edgeLoss[i] = 0.49 * Math.max(0, 1 - distance / width) ** 2;
                }
            }
        }
    }
    return grid;
}

function prepareModes(n, grid, boundary, sourceA, sourceB) {
    const boundaryType = boundary === 'fixed' ? 'fixed' : 'reflect';
    return MODES.map((indices) => {
        // A separate (2,2,1) fixed-wall mode avoids duplicating (1,2,1).
        const mode =
            boundary === 'fixed' && indices[0] === 0
                ? [2, 2, 1]
                : indices.map((index) => (boundary === 'fixed' ? Math.max(1, index) : index));
        if (grid.h === 1) mode[2] = boundary === 'fixed' ? 1 : 0;
        const shape = new Float32Array(grid.total);
        const basis = boundaryType === 'fixed' ? Math.sin : Math.cos;
        const u = Float32Array.from({ length: n }, (_, x) => basis((PI * mode[0] * x) / (n - 1)));
        const v = Float32Array.from({ length: n }, (_, y) => basis((PI * mode[1] * y) / (n - 1)));
        const w = Float32Array.from({ length: grid.h }, (_, z) =>
            basis(PI * mode[2] * (grid.h === 1 ? 0.5 : z / (grid.h - 1))),
        );
        for (let z = 0, i = 0; z < grid.h; z++) {
            for (let y = 0; y < n; y++) {
                for (let x = 0; x < n; x++, i++) shape[i] = u[x] * v[y] * w[z];
            }
        }
        const eigenIndices = grid.h === 1 ? [mode[0], mode[1], 0] : mode;
        return {
            indices: mode,
            frequency: roomModeFrequency(eigenIndices),
            projectionA: rectangularMode(
                mode,
                sourceA[0],
                sourceA[1],
                grid.h === 1 ? 0.5 : sourceA[2],
                boundaryType,
            ),
            projectionB: rectangularMode(
                mode,
                sourceB[0],
                sourceB[1],
                grid.h === 1 ? 0.5 : sourceB[2],
                boundaryType,
            ),
            shape,
            real: 0,
            imaginary: 0,
            budget: 0,
        };
    });
}

function updateObstacles(grid, n, obstacles) {
    const { h, plane, open } = grid;
    open.fill(1);
    grid.hasObstacles = false;
    if (!Array.isArray(obstacles)) return;
    const edge = 0.72 / (n - 1);
    for (const obstacle of obstacles) {
        if (
            !Number.isFinite(obstacle?.r) ||
            obstacle.r <= 0 ||
            !Number.isFinite(obstacle.u) ||
            !Number.isFinite(obstacle.v) ||
            !Number.isFinite(obstacle.w)
        )
            continue;
        grid.hasObstacles = true;
        const u = unit(obstacle.u),
            v = unit(obstacle.v),
            w = unit(obstacle.w);
        const radius = clamp(obstacle.r, 0, 1);
        const reach = radius + edge;
        const xStart = Math.max(0, Math.ceil((u - reach) * (n - 1)));
        const xEnd = Math.min(n - 1, Math.floor((u + reach) * (n - 1)));
        const yStart = Math.max(0, Math.ceil((v - reach) * (n - 1)));
        const yEnd = Math.min(n - 1, Math.floor((v + reach) * (n - 1)));
        const zStart = Math.max(0, Math.ceil((w - reach) * (h - 1)));
        const zEnd = Math.min(h - 1, Math.floor((w + reach) * (h - 1)));
        for (let z = zStart; z <= zEnd; z++) {
            const dz = z / (h - 1) - w;
            for (let y = yStart; y <= yEnd; y++) {
                const base = z * plane + y * n;
                const dy = y / (n - 1) - v;
                for (let x = xStart; x <= xEnd; x++) {
                    const dx = x / (n - 1) - u;
                    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
                    const blend = clamp((distance - radius + edge) / (2 * edge), 0, 1);
                    const amount =
                        1 - (1 - blend * blend * (3 - 2 * blend)) * Math.min(1, radius / edge);
                    open[base + x] = Math.min(open[base + x], amount);
                }
            }
        }
    }
}

function mixVolume(values, i, dx, dy, dz, x, y, z) {
    const a = mix(mix(values[i], values[i + dx], x), mix(values[i + dy], values[i + dx + dy], x), y);
    const b = mix(
        mix(values[i + dz], values[i + dx + dz], x),
        mix(values[i + dy + dz], values[i + dx + dy + dz], x),
        y,
    );
    return mix(a, b, z);
}

function sampleGradient(values, i, dx, dy, dz, x, y, z, planScale, heightScale) {
    const u = mix(
        mix(values[i + dx] - values[i], values[i + dx + dy] - values[i + dy], y),
        mix(values[i + dx + dz] - values[i + dz], values[i + dx + dy + dz] - values[i + dy + dz], y),
        z,
    );
    const v = mix(
        mix(values[i + dy] - values[i], values[i + dy + dx] - values[i + dx], x),
        mix(values[i + dy + dz] - values[i + dz], values[i + dy + dz + dx] - values[i + dz + dx], x),
        z,
    );
    const w = mix(
        mix(values[i + dz] - values[i], values[i + dx + dz] - values[i + dx], x),
        mix(values[i + dy + dz] - values[i + dy], values[i + dx + dy + dz] - values[i + dx + dy], x),
        y,
    );
    return [clamp(u * planScale, -1, 1), clamp(v * planScale, -1, 1), clamp(w * heightScale, -1, 1)];
}

export class Field {
    constructor(config = {}) {
        this.config = config ?? {};
        this.configure();
    }

    configure() {
        const level = clamp(Math.round(number(this.config.level, 1)), 1, 4);
        const boundary =
            this.config.boundary === 'fixed' || this.config.boundary === 'absorb'
                ? this.config.boundary
                : 'reflect';
        const [n, height] = PROFILES.get(this.config.profile) ?? PROFILES.get('interactive');
        const h = level === 2 ? 1 : height;
        const seed = number(this.config.seed) | 0;
        if (level === this.level && boundary === this.boundary && n === this.n && seed === this.seed)
            return;

        Object.assign(this, { level, boundary, n, seed });
        const grid = (this.grid = prepareGrid(n, h, boundary));
        const u = 0.24 + 0.065 * seedComponent(seed, 0x67d57e35);
        const v = 0.36 + 0.23 * seedComponent(seed, 0x6ea27b83);
        const w = 0.38 + 0.21 * seedComponent(seed, 0x9e3779b9);
        const sourceA = [u, v, w];
        const sourceB = [1 - u, v, w];
        this.sources = [sourceWeights(n, h, sourceA), sourceWeights(n, h, sourceB)];
        this.modalBasis = prepareModes(n, grid, boundary, sourceA, sourceB);
        this.modes = this.modalBasis.map(({ indices, frequency }) => ({
            indices,
            frequency,
            contribution: 0,
        }));
        this.weights = DIMENSIONS.map(
            (length, i) => ((SPEED * WAVE_DT * ((i === 2 ? h : n) - 1)) / length) ** 2,
        );
        this.metrics = {
            resolution: [n, n, h],
            cflSquared: this.weights.reduce((sum, value) => sum + value, PRESSURE_RESTORE / 4),
            driveFrequency: 0,
            meanEnergy: 0,
        };
        this.tick = 0;
        this.clockPhase = 0;
        this.driveFrequency = 0;
        this.activity = 0;
        const state = () => new Float32Array(grid.total);
        this.previous = state();
        this.wave = state();
        this.pressure = state();
        this.energy = state();
        this.persistent = state();
        this.real = state();
        this.imaginary = state();
    }

    step(features = {}, obstacles = []) {
        features ??= {};
        this.configure();
        const rms = unit(features.rms);
        const sustain = unit(features.sustain);
        const coherence = unit(features.coherence);
        const entropy = unit(features.entropy);
        const onset = Math.max(unit(features.onset), unit(features.flux) * 0.6);
        const fundamental = number(features.fundamental);
        const centroid = clamp(number(features.centroid), 0, 20_000);
        const confidence = fundamental > 0 ? unit(features.confidence) : 0;
        const bands = features.bands;
        const low = (unit(bands?.[0]) + unit(bands?.[1]) + unit(bands?.[2])) / 3;
        const high = (unit(bands?.[5]) + unit(bands?.[6]) + unit(bands?.[7])) / 3;
        const pitch = mix(centroid > 0 ? centroid * 0.28 : 118, fundamental, confidence);
        const pitchPosition = clamp(
            Math.log2(Math.max(50, pitch) / 50) / 4.3 + 0.14 * (high - low),
            0,
            1,
        );
        const driveFrequency = mix(0.96, 2.65, pitchPosition);
        const selectionFrequency = mix(10, 27, pitchPosition);
        const bandwidth = mix(4.2, 6.8, 0.65 * entropy + 0.35 * (1 - confidence));
        const level = this.level;
        const damping = unit(this.config.damping);
        const material = materialFor(this.config.material);
        const phase = number(this.config.phase) % TAU;
        const dual = this.config.sources === 2;
        const amplitude = rms / (rms + 0.15);
        const target = amplitude * (0.78 + 0.22 * Math.max(coherence, sustain));
        this.activity = mix(this.activity, target, target > this.activity ? 0.28 : 0.09);
        this.driveFrequency = mix(this.driveFrequency || driveFrequency, driveFrequency, 0.22);
        if (level === 4 && this.tick % 6 === 0) updateObstacles(this.grid, this.n, obstacles);
        this.tick++;

        const advance = TAU * this.driveFrequency * WAVE_DT;
        const gain = 0.12 * amplitude * (1 + 0.26 * onset + 0.2 * low);
        const share = dual ? 0.5 : 1;
        for (let substep = 0; substep < SUBSTEPS; substep++) {
            this.clockPhase = (this.clockPhase + advance) % TAU;
            if (level === 1) continue;
            const a = gain * share * Math.cos(this.clockPhase);
            const b = dual ? gain * share * Math.cos(this.clockPhase + phase) : 0;
            this.advanceWave(a, b, 0.026 + damping * 0.056 + material.loss * 0.31);
        }

        const cosDrive = Math.cos(this.clockPhase),
            sinDrive = Math.sin(this.clockPhase);
        const cosRelative = Math.cos(phase),
            sinRelative = Math.sin(phase);
        const resonantHold = clamp(0.15 + 0.24 * damping + 0.18 * onset - 0.065 * sustain, 0.08, 0.6);
        const intonation = unit(features.consonance);
        let modalBudget = 0;
        for (const mode of this.modalBasis) {
            const detune = (mode.frequency - selectionFrequency) / bandwidth;
            const response = amplitude / (1 + detune * detune);
            const a = share * (mode.projectionA + (dual ? mode.projectionB * cosRelative : 0));
            const b = dual ? share * mode.projectionB * sinRelative : 0;
            mode.real = mix(mode.real, response * (a + detune * b), resonantHold);
            mode.imaginary = mix(mode.imaginary, response * (b - detune * a), resonantHold);
            mode.budget = mix(
                mode.budget,
                response * Math.hypot(a, b) * Math.sqrt(1 + detune * detune),
                resonantHold,
            );
            modalBudget += mode.budget;
        }

        const { total, edgeLoss, open, dirichlet } = this.grid;
        const { pressure, energy, persistent, real, imaginary } = this;
        pressure.fill(0);
        const modeGain =
            ((level === 1 ? 1.31 : 0.88) * (1 + 0.19 * intonation)) / Math.max(1, modalBudget);
        for (let m = 0; m < this.modalBasis.length; m++) {
            const mode = this.modalBasis[m];
            const contribution = modeGain * (mode.real * cosDrive - mode.imaginary * sinDrive);
            this.modes[m].contribution = contribution;
            for (let i = 0; i < total; i++) pressure[i] += mode.shape[i] * contribution;
        }

        let energySum = 0;
        const waveGain = level === 2 ? 0.9 : 0.76;
        for (let i = 0; i < total; i++) {
            const modal = pressure[i] * (1 - edgeLoss[i] * 1.7) * open[i];
            const pressureHere = dirichlet[i] ? 0 : clamp(modal + waveGain * this.wave[i], -1, 1);
            pressure[i] = pressureHere;
            energy[i] += (pressureHere * pressureHere - energy[i]) * 0.105;
            persistent[i] += (energy[i] - persistent[i]) * (energy[i] > persistent[i] ? 0.033 : 0.029);
            real[i] += (pressureHere * cosDrive - real[i]) * 0.053;
            imaginary[i] += (pressureHere * sinDrive - imaginary[i]) * 0.053;
            energySum += energy[i];
        }
        this.metrics.meanEnergy = energySum / total;
        this.metrics.driveFrequency = this.driveFrequency;
    }

    advanceWave(sourceA, sourceB, baseLoss) {
        const { n, wave, previous, sources, grid } = this;
        const { h, open, edgeLoss, dirichlet } = grid;
        const [weightU, weightV, weightW] = this.weights;
        const [uLow, uHigh] = grid.uNeighbors;
        const [vLow, vHigh] = grid.vNeighbors;
        const [wLow, wHigh] = grid.wNeighbors;
        const [spatialA, spatialB] = sources;
        const geometry = grid.hasObstacles;
        for (let z = 0, i = 0; z < h; z++) {
            const back = wLow[z],
                front = wHigh[z];
            for (let y = 0; y < n; y++) {
                const near = vLow[y],
                    far = vHigh[y];
                for (let x = 0; x < n; x++, i++) {
                    const cell = wave[i];
                    const openness = open[i];
                    if (dirichlet[i] || openness < 0.035) {
                        previous[i] = 0;
                        continue;
                    }
                    const left = i + uLow[x],
                        right = i + uHigh[x];
                    let laplacian;
                    if (geometry) {
                        laplacian =
                            weightU *
                                (transmission(openness, open[left]) * (wave[left] - cell) +
                                    transmission(openness, open[right]) * (wave[right] - cell)) +
                            weightV *
                                (transmission(openness, open[i + near]) * (wave[i + near] - cell) +
                                    transmission(openness, open[i + far]) * (wave[i + far] - cell)) +
                            weightW *
                                (transmission(openness, open[i + back]) * (wave[i + back] - cell) +
                                    transmission(openness, open[i + front]) * (wave[i + front] - cell));
                    } else {
                        laplacian =
                            weightU * (wave[left] + wave[right] - 2 * cell) +
                            weightV * (wave[i + near] + wave[i + far] - 2 * cell) +
                            weightW * (wave[i + back] + wave[i + front] - 2 * cell);
                    }
                    const loss = baseLoss + edgeLoss[i] + 0.24 * (1 - openness);
                    const force = openness * (sourceA * spatialA[i] + sourceB * spatialB[i]);
                    previous[i] =
                        cell +
                        ((1 - loss) * (cell - previous[i]) +
                            laplacian +
                            force -
                            PRESSURE_RESTORE * cell) /
                            (1 + loss);
                }
            }
        }
        this.previous = wave;
        this.wave = previous;
    }

    sample(u, v, w = 0.5) {
        const { n, grid, energy, pressure, real, imaginary, persistent } = this;
        const { h, plane } = grid;
        const nu = unit(u) * (n - 1),
            nv = unit(v) * (n - 1),
            nw = unit(w) * (h - 1);
        const x0 = Math.min(n - 2, Math.floor(nu)),
            y0 = Math.min(n - 2, Math.floor(nv));
        const z0 = h === 1 ? 0 : Math.min(h - 2, Math.floor(nw));
        const x = nu - x0,
            y = nv - y0,
            z = nw - z0;
        const dz = h === 1 ? 0 : plane;
        const i = x0 + y0 * n + z0 * plane;
        const localEnergy = mixVolume(energy, i, 1, n, dz, x, y, z);
        const I = mixVolume(real, i, 1, n, dz, x, y, z);
        const Q = mixVolume(imaginary, i, 1, n, dz, x, y, z);
        const gradient = sampleGradient(energy, i, 1, n, dz, x, y, z, (n - 1) * 3.4, (h - 1) * 3.4);
        const activity = clamp(this.activity * 4 + 6 * Math.sqrt(this.metrics.meanEnergy), 0, 1);
        const antinode = energyDisplay(localEnergy);
        const contrast = clamp(
            0.44 + 2.5 * (Math.abs(gradient[0]) + Math.abs(gradient[1]) + Math.abs(gradient[2])),
            0,
            1,
        );
        const openness = grid.hasObstacles ? mixVolume(grid.open, i, 1, n, dz, x, y, z) : 1;
        return {
            pressure: mixVolume(pressure, i, 1, n, dz, x, y, z),
            energy: localEnergy,
            node: activity * openness * (1 - antinode) ** 2 * contrast,
            antinode,
            phase: I === 0 && Q === 0 ? 0 : Math.atan2(-Q, I),
            coherence: activity * clamp((2 * (I * I + Q * Q)) / (localEnergy + 0.0015), 0, 1),
            persistence: energyDisplay(mixVolume(persistent, i, 1, n, dz, x, y, z)),
            gradient,
        };
    }

    slice(w = 0.5) {
        const n = this.n;
        const result = new Array(n * n);
        for (let y = 0, i = 0; y < n; y++) {
            for (let x = 0; x < n; x++, i++) result[i] = this.sample(x / (n - 1), y / (n - 1), w);
        }
        return result;
    }
}

const transmission = (a, b) => {
    const open = Math.min(a, b);
    return open < 0.035 ? 0 : open;
};
const energyDisplay = (energy) => {
    const root = Math.sqrt(Math.max(0, energy));
    return root / (root + 0.088);
};

const STATIONS = 9;
const BASIS = Array.from({ length: STATIONS }, (_, mode) =>
    Float64Array.from(
        { length: STATIONS },
        (_, station) =>
            Math.sqrt((mode === 0 ? 1 : 2) / STATIONS) *
            Math.cos((PI * mode * (station + 0.5)) / STATIONS),
    ),
);

export class Structure {
    modeShape(index) {
        return Array.from(BASIS[index]);
    }

    constructor(config = {}) {
        this.config = config ?? {};
        this.displacement = new Float64Array(STATIONS);
        this.velocity = new Float64Array(STATIONS);
        this.stationForces = new Float64Array(STATIONS);
        this.stationQ = new Float64Array(STATIONS);
        this.stationV = new Float64Array(STATIONS);
        this.configure();
        this.state = this.integrate([]);
    }

    configure() {
        const material = materialFor(this.config.material);
        const damping = unit(this.config.damping);
        if (this.material === material && this.damping === damping) return;
        this.material = material;
        this.damping = damping;
        this.dampingRatio = 0.09 + material.loss + 0.24 * damping;
        this.driveAcceleration = 24 * material.mobility;
        const base = TAU * material.fundamental;
        this.modes = Array.from({ length: STATIONS }, (_, mode) => {
            const eigenvalue =
                base * base * (1 + material.coupling * 2 * (1 - Math.cos((PI * mode) / STATIONS)));
            const omega = Math.sqrt(eigenvalue);
            const alpha = omega * this.dampingRatio;
            const dampedOmega = Math.sqrt(eigenvalue - alpha * alpha);
            return {
                eigenvalue,
                frequency: omega / TAU,
                alpha,
                decay: Math.exp(-alpha * DT),
                cosine: Math.cos(dampedOmega * DT),
                sineScale: Math.sin(dampedOmega * DT) / dampedOmega,
            };
        });
    }

    step(forces) {
        this.configure();
        this.state = this.integrate(forces);
        return this.state;
    }

    integrate(forces) {
        const { stationForces, stationQ, stationV, displacement, velocity } = this;
        for (let i = 0; i < STATIONS; i++) stationForces[i] = clamp(number(forces?.[i]), -1, 1);
        stationQ.fill(0);
        stationV.fill(0);
        for (let m = 0; m < STATIONS; m++) {
            const shape = BASIS[m];
            const { eigenvalue, alpha, decay, cosine, sineScale } = this.modes[m];
            let force = 0;
            for (let i = 0; i < STATIONS; i++) force += shape[i] * stationForces[i];
            const target = (force * this.driveAcceleration) / eigenvalue;
            const offset = displacement[m] - target;
            const speed = velocity[m];
            displacement[m] = target + decay * (offset * cosine + (speed + alpha * offset) * sineScale);
            velocity[m] = decay * (speed * cosine - (alpha * speed + eigenvalue * offset) * sineScale);
            for (let i = 0; i < STATIONS; i++) {
                stationQ[i] += shape[i] * displacement[m];
                stationV[i] += shape[i] * velocity[m];
            }
        }
        return Array.from(stationQ, (q, i) => {
            const strain =
                Math.abs(q - stationQ[Math.max(0, i - 1)]) +
                Math.abs(q - stationQ[Math.min(STATIONS - 1, i + 1)]);
            const velocityLoad = Math.abs(stationV[i]) / (TAU * this.material.fundamental);
            return {
                q: clamp(q, -1, 1),
                stress: clamp(0.62 * Math.abs(q) + 0.78 * strain + 0.12 * velocityLoad, 0, 1),
                frequency: this.modes[i].frequency,
            };
        });
    }
}
