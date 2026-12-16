// Simulation coordinates are metres in the mesh and normalized field coordinates here.
const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const unit = (x) => (Number.isFinite(x) ? clamp(x) : 0);
const signed = (x) => (Number.isFinite(x) ? clamp(x, -1, 1) : 0);
const STEP = 1 / 30;
const BAY_LENGTH = 48 / 9;
const SAMPLE_U = [0.27, 0.5, 0.73];
const SAMPLE_W = [0.46, 0.79, 0.46];
export const VAULT_RISE = Object.freeze({
    vault: 0,
    forest: 1.65,
    groin: -0.75,
    fan: -1.2,
    shell: -2.35,
    catenary: 0.55,
});

function initialBay(id, seed) {
    // Axial harmonic cadence. A seed changes the architectural proportions predictably.
    const rhythm = Math.cos(((id - 4) * Math.PI) / 4);
    const phase = ((Math.imul(seed | 0, 2654435761) >>> 0) / 4294967296) * Math.PI * 2;
    return {
        id,
        center: -(id + 0.5) * BAY_LENGTH,
        rhythm,
        span: 5.68 + 0.36 * rhythm + 0.14 * Math.cos(phase + id * 0.8),
        height: 16.0 + 1.35 * rhythm + 0.4 * Math.sin(phase + id * 0.68),
        growth: 0,
        induction: 0,
        activator: 0,
        inhibitor: 0,
        memory: 0,
        stress: 0,
        bend: 0,
        voicing: 0,
        lastVoicing: 0,
        branches: [0, 1, 2].map((lane) => ({ lane, mass: 0, signal: 0, phase: 0, active: false })),
        connections: [],
        stage: 0,
        quiet: 0,
    };
}

export class Hall {
    constructor(config = {}) {
        this.config = config;
        this.ticks = 0;
        this.bays = Array.from({ length: 9 }, (_, id) => initialBay(id, config.seed || 0));
        this.events = [];
        this.obstacles = [];
        this.room = {
            width: 24,
            height: 15,
            length: 48,
            density: 0.18,
            openness: 0.85,
            feedback: 0.24,
        };
        this.updateRoom();
    }

    record(bay, rule, conditions, extra = {}) {
        this.events.push({
            tick: this.ticks,
            time: this.ticks * STEP,
            bay: bay.id,
            rule,
            grammar: this.config.grammar || 'vault',
            growth: bay.growth,
            ...conditions,
            ...extra,
        });
        if (this.events.length > 256) this.events.splice(0, this.events.length - 256);
    }

    step(features = {}, field, states = []) {
        this.ticks++;
        const drive = clamp(Math.sqrt(unit(features.rms)) * 2.7);
        const harmony =
            0.38 * unit(features.coherence) +
            0.32 * unit(features.consonance) +
            0.3 * unit(features.sustain);
        const rate = clamp(this.config.growth ?? 1, 0.3, 2);
        const decay = unit(this.config.decay ?? 0.3);
        const activators = this.bays.map((b) => b.activator);
        for (const b of this.bays) {
            const v = (b.id + 0.5) / 9;
            const samples = SAMPLE_U.map((u, i) => field?.sample?.(u, v, SAMPLE_W[i]) || {});
            const potential = samples.map((p, i) => {
                // The middle branch favours nodes and flanking branches favour antinodes.
                const site = i === 1 ? unit(p.node) : unit(p.antinode);
                return (
                    0.28 * Math.sqrt(unit(p.energy)) +
                    0.23 * unit(p.persistence) +
                    0.22 * site +
                    0.17 * unit(p.coherence) +
                    0.1 * harmony
                );
            });
            const strongest = Math.max(...potential);
            const left = activators[Math.max(0, b.id - 1)];
            const right = activators[Math.min(8, b.id + 1)];
            const state = states[b.id] || {};
            const stress = unit(state.stress);
            b.stress += 0.025 * (stress - b.stress);
            b.activator = clamp(
                b.activator +
                    STEP *
                        (0.95 * drive * (0.3 + 0.7 * strongest) -
                            0.52 * b.activator +
                            0.42 * (left + right - 2 * activators[b.id]) -
                            0.13 * b.inhibitor),
            );
            b.inhibitor += STEP * 0.13 * (b.activator - b.inhibitor);
            b.memory = clamp(
                b.memory +
                    STEP *
                        (drive * (0.013 + 0.038 * harmony) * (1 - b.memory) -
                            0.002 * decay * (1 - drive) * b.memory),
            );
            const reinforcement = 1 - Math.exp(-35 * b.stress);
            const support = 0.14 * reinforcement;
            b.quiet = drive < 0.04 ? b.quiet + 1 : 0;
            const erosion = b.quiet > 60 ? decay * 0.012 * (1 - b.memory * 0.75) : 0;
            const fieldContribution = Math.max(0, strongest - 0.1 * harmony);
            const capacity = clamp(0.18 + 7.2 * fieldContribution + 0.16 * harmony);
            // A site's accumulated acoustic dose recruits it into the growing nave.
            const cadence = 0.5 + 0.5 * Math.sin((b.id + 1) * 1.92 + (this.config.seed || 0) * 0.013);
            b.induction = clamp(
                b.induction +
                    STEP *
                        drive *
                        (0.055 + 0.22 * fieldContribution + 0.1 * strongest + 0.035 * (left + right)),
                0,
                3,
            );
            const threshold = 0.08 + 1.95 * cadence;
            const recruitment = 0.17 + clamp((b.induction - threshold) * 2.8);
            const deposition = b.growth < capacity ? recruitment : 0;
            b.growth = clamp(
                b.growth +
                    STEP *
                        (deposition *
                            rate *
                            drive *
                            (0.016 +
                                0.023 * b.activator +
                                0.012 * strongest +
                                0.011 * harmony +
                                support * 0.025) -
                            erosion),
            );
            // Register and the octave-folded interval to the local modal frequency
            // gradually retune the crown even once its masonry stock is full.
            const pitch = features.fundamental || 0;
            const confidence = unit(features.confidence);
            const register = pitch > 0 ? signed(Math.log2(pitch / 392) / 1.4) : 0;
            const interval =
                pitch > 0 && state.frequency > 0
                    ? Math.cos(2 * Math.PI * Math.log2(pitch / state.frequency))
                    : 0;
            const colour = features.centroid > 0 ? signed(Math.log2(features.centroid / 700) / 1.8) : 0;
            const voicing = confidence * (0.58 * register + 0.25 * interval) + 0.17 * colour;
            b.voicing += STEP * drive * (0.32 + 0.25 * strongest) * (signed(1.9 * voicing) - b.voicing);
            const gradient = signed(samples[1].gradient?.[0]);
            const targetBend = clamp(0.8 * (potential[2] - potential[0]) + 0.32 * gradient, -1, 1);
            b.bend += STEP * drive * 0.16 * (targetBend - b.bend);
            const conditions = {
                frequency: Number.isFinite(features.fundamental) ? features.fundamental : 0,
                modeFrequency: Number.isFinite(state.frequency) ? state.frequency : 0,
                resonance: strongest,
                harmonicCoherence: harmony,
                stress: b.stress,
            };
            for (const branch of b.branches) {
                const i = branch.lane;
                const p = samples[i];
                branch.signal += 0.055 * (potential[i] - branch.signal);
                branch.phase += STEP * drive * 0.16 * (Math.sin(p.phase || 0) - branch.phase);
                const advantage = branch.signal - strongest * 0.72;
                const differentiator = i === 1 ? 0.012 * harmony : 0.016 * reinforcement;
                const localCapacity = clamp(
                    0.055 +
                        1.34 * branch.signal +
                        0.09 * b.memory +
                        (i === 1 ? 0 : 0.28 * reinforcement) -
                        0.38 * Math.max(0, strongest - branch.signal),
                );
                const receptive = branch.mass < localCapacity ? 1 : 0;
                branch.mass = clamp(
                    branch.mass +
                        STEP *
                            (receptive *
                                rate *
                                drive *
                                (0.003 +
                                    0.054 * Math.max(0, advantage + 0.1) +
                                    differentiator +
                                    0.013 * b.memory) -
                                erosion * 1.35),
                );
                if (!branch.active && branch.mass >= 0.19) {
                    branch.active = true;
                    this.record(b, 'branch', conditions, { lane: i, source: 'persistent resonance' });
                } else if (branch.active && branch.mass < 0.09) {
                    branch.active = false;
                    this.record(b, 'prune', conditions, { lane: i });
                }
            }
            if (b.growth > 0.78 && Math.abs(b.voicing - b.lastVoicing) > 0.26) {
                this.record(b, 'retune', conditions, { voicing: b.voicing });
                b.lastVoicing = b.voicing;
            }
            const stage = [0.045, 0.24, 0.48, 0.76, 0.97].filter((level) => b.growth >= level).length;
            if (stage !== b.stage) {
                this.record(
                    b,
                    stage < b.stage
                        ? 'erosion'
                        : ['seed', 'accrete', 'bifurcate', 'knit', 'stabilize'][stage - 1],
                    conditions,
                    { stage },
                );
                b.stage = stage;
            }
        }
        // Update shared connections only after all nine bays finish the local step.
        for (let i = 0; i < 8; i++) {
            const b = this.bays[i],
                next = this.bays[i + 1];
            const linked = b.connections.includes(i + 1);
            const strength = Math.min(b.growth, next.growth, b.branches[1].mass, next.branches[1].mass);
            if (!linked && strength > 0.31) {
                b.connections.push(i + 1);
                next.connections.push(i);
                this.record(b, 'fuse', { strength }, { connection: i + 1 });
            } else if (linked && strength < 0.12) {
                b.connections = b.connections.filter((id) => id !== i + 1);
                next.connections = next.connections.filter((id) => id !== i);
                this.record(b, 'unfuse', { strength }, { connection: i + 1 });
            }
        }
        if (this.ticks % 6 === 0) this.updateRoom();
    }

    updateRoom() {
        let mass = 0,
            membranes = 0,
            height = 0;
        const obstacles = [];
        for (const b of this.bays) {
            mass += b.growth;
            membranes += b.branches.reduce((sum, branch) => sum + branch.mass / 3, 0);
            height +=
                4.5 +
                (b.height + (VAULT_RISE[this.config.grammar] || 0) + 1.25 * b.voicing - 4.5) * b.growth;
            for (const side of [-1, 1]) {
                obstacles.push({
                    u: (12 + side * b.span) / 24,
                    v: clamp(-b.center / 48 - 0.5 / 9),
                    w: 0.2,
                    r: 0.025 + 0.014 * b.growth,
                });
                if (b.branches[side + 1].active)
                    obstacles.push({
                        u: (12 + side * b.span * 0.6) / 24,
                        v: -b.center / 48,
                        w: 0.54,
                        r: 0.014 + 0.023 * b.branches[side + 1].mass,
                    });
            }
        }
        mass /= 9;
        membranes /= 9;
        // Open groves, scalloped roofs and folded continuous slabs return different enclosures.
        const coverage = { forest: -0.19, fan: -0.09, groin: 0.08 }[this.config.grammar] || 0;
        this.room = {
            width: 24,
            length: 48,
            height: height / 9 + 1.4 * mass,
            density: clamp(0.17 + (0.42 + coverage) * mass + 0.22 * membranes),
            openness: clamp(0.86 - (0.37 + coverage) * mass - 0.24 * membranes),
            feedback: clamp(0.2 + (0.23 + coverage * 0.45) * mass + 0.18 * membranes),
        };
        this.obstacles = obstacles;
    }

    walkable(x, z) {
        if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 10.98 || z > 0.8 || z < -46.92)
            return false;
        for (const b of this.bays) {
            const dz = z - (b.center + BAY_LENGTH / 2);
            if (Math.hypot(Math.abs(x) - b.span, dz) < 1.05 + 0.23 * b.growth) return false;
            if (Math.abs(x) > 9.9 && Math.abs(dz) < 0.65) return false;
        }
        return true;
    }
}
