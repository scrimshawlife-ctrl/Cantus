import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { demonstrationForces } from '../audio.mjs';
import { analyzeAudio, analyzeEvents } from '../maker/analysis.mjs';
import { abcDrive } from '../maker/abc.mjs';
import { midiDrive } from '../maker/midi.mjs';
import {
    ARCHITECTURAL_PROPOSAL_IDS,
    contentHash,
    defaultRecipe,
    validateBuildingModel,
} from '../maker/schema.mjs';
import {
    PROPOSAL_IDS,
    generateBuildingModel,
    returningCourtExampleRecipe,
} from '../maker/proposals.mjs';
import {
    MAX_TIMBER_SPAN,
    MIN_CORRIDOR_WIDTH,
    MIN_HEADROOM,
    MIN_WALL_THICKNESS,
    certifyAndRepairLayout,
    extractSpatialProgramGraph,
    solveModularLayout,
} from '../maker/proposals/adaptive-grammar.mjs';
import { extractMusicalContext } from '../maker/proposals/shared.mjs';
import { tessellateBuildingModel, verifyTessellation } from '../maker/craft.mjs';
import {
    buildModelDrawings,
    buildModelGLB,
    buildSharePlateSVG,
    parseGLBBounds,
} from '../maker/exchange.mjs';
import { evaluateRoomAcoustics } from '../maker/acoustics.mjs';
import {
    createWalker,
    isPositionValid,
    verifyModelSightlines,
} from '../maker/walker.mjs';
import { worldTransport } from '../maker/world-transport.mjs';
import {
    ExperienceShell,
    PROPOSAL_CATALOG,
    createExperienceState,
    renderHudHTML,
} from '../maker/experience.mjs';

// ============================================================================
// SYNTHETIC MUSICAL FIXTURES (20 DIVERSE INPUTS)
// ============================================================================

function makeSectionForm(pattern, { restGap = 0 } = {}) {
    const palettes = {
        A: { hz: [261.63, 329.63, 392.0, 523.25], step: 0.375, power: 0.70 },
        B: { hz: [369.99, 440.0, 554.37, 739.99], step: 0.25, power: 0.90 },
        C: { hz: [220.0, 261.63, 329.63, 440.0], step: 0.50, power: 0.48 },
        D: { hz: [311.13, 392.0, 466.16, 622.25], step: 0.20, power: 0.85 },
    };
    const events = [];
    let t = 0;
    for (let pIdx = 0; pIdx < pattern.length; pIdx++) {
        const ch = pattern[pIdx];
        const pal = palettes[ch] || palettes.A;
        const count = Math.round(6.0 / pal.step);
        for (let i = 0; i < count; i++) {
            events.push({
                hz: pal.hz[i % pal.hz.length],
                start: t,
                end: t + pal.step * 0.85,
                power: pal.power,
            });
            t += pal.step;
        }
        if (restGap > 0 && pIdx < pattern.length - 1) {
            t += restGap;
        }
    }
    return analyzeEvents(events, t, { kind: 'Recording' });
}

function makeHarmonicContrast(kind) {
    // 'consonant' = pure C major triad; 'tense' = chromatic tritone/dim7; 'cadence' = I -> V7 -> I
    const events = [];
    let t = 0;
    if (kind === 'consonant') {
        const triad = [261.63, 329.63, 392.0, 523.25];
        for (let bar = 0; bar < 12; bar++) {
            for (const hz of triad) {
                events.push({ hz, start: t, end: t + 1.4, power: 0.65 });
            }
            t += 1.5;
        }
    } else if (kind === 'tense') {
        // Establish C major cleanly, then sustain intense tritone / diminished-7th / Neapolitan tension far on the Spiral Array
        const cMaj = [261.63, 329.63, 392.0, 523.25];
        const tenseChords = [
            [277.18, 369.99, 466.16, 554.37], // C#-F#-Bb-C# (remote fifths)
            [369.99, 440.0, 523.25, 622.25],  // F#-A-C-Eb (dim7 tritone)
            [277.18, 392.0, 493.88, 698.46],  // C#-G-B-F (double tritone)
        ];
        for (let bar = 0; bar < 12; bar++) {
            const ch = bar < 5 ? cMaj : tenseChords[(bar - 5) % tenseChords.length];
            for (const hz of ch) {
                events.push({ hz, start: t, end: t + 1.35, power: bar < 5 ? 0.72 : 0.96 });
            }
            t += 1.5;
        }
    } else {
        // Cadential V7 -> I progression with repeated harmonic momentum spikes
        const prog = [
            [261.63, 329.63, 392.0], // I
            [349.23, 440.0, 523.25], // IV
            [196.0, 246.94, 293.66, 349.23, 392.0], // V7
            [261.63, 329.63, 392.0, 523.25], // I
        ];
        for (let bar = 0; bar < 16; bar++) {
            const ch = prog[bar % prog.length];
            for (const hz of ch) {
                events.push({ hz, start: t, end: t + 0.9, power: bar % 4 === 2 ? 0.95 : 0.72 });
            }
            t += 1.0;
        }
    }
    return analyzeEvents(events, t, { kind: 'Recording' });
}

function encodeVLQ(n) {
    const bytes = [n & 0x7f];
    let v = n >> 7;
    while (v > 0) {
        bytes.unshift((v & 0x7f) | 0x80);
        v >>= 7;
    }
    return bytes;
}

function makeMidiBytes({ format = 0, ppqn = 480, tracks = [] }) {
    const chunks = [];
    const header = new Uint8Array(14);
    header.set([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6], 0);
    header[8] = (format >> 8) & 0xff;
    header[9] = format & 0xff;
    header[10] = (tracks.length >> 8) & 0xff;
    header[11] = tracks.length & 0xff;
    header[12] = (ppqn >> 8) & 0xff;
    header[13] = ppqn & 0xff;
    chunks.push(header);
    for (const body of tracks) {
        const len = body.length;
        const trk = new Uint8Array(8 + len);
        trk.set([0x4d, 0x54, 0x72, 0x6b], 0);
        trk[4] = (len >>> 24) & 0xff;
        trk[5] = (len >>> 16) & 0xff;
        trk[6] = (len >>> 8) & 0xff;
        trk[7] = len & 0xff;
        trk.set(body, 8);
        chunks.push(trk);
    }
    const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
    let off = 0;
    for (const c of chunks) {
        out.set(c, off);
        off += c.length;
    }
    return out;
}

function makeMidiAnalysis(format) {
    const buildNotes = (notes, ch = 0) => {
        const b = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20];
        for (const [midi, dur] of notes) {
            b.push(0x00, 0x90 | ch, midi, 96);
            b.push(...encodeVLQ(dur), 0x80 | ch, midi, 0);
        }
        b.push(0x00, 0xff, 0x2f, 0x00);
        return b;
    };
    const melA = [[60, 480], [64, 480], [67, 480], [72, 480]];
    const melB = [[66, 240], [69, 240], [73, 240], [78, 240], [73, 240], [69, 240], [66, 240], [62, 240]];
    const tracks = format === 0
        ? [buildNotes([...melA, ...melA, ...melB, ...melB, ...melA, ...melA])]
        : [
              buildNotes([...melA, ...melB, ...melA], 0),
              buildNotes([[48, 960], [55, 960], [54, 960], [50, 960], [48, 960], [55, 960]], 1),
          ];
    const drive = midiDrive(makeMidiBytes({ format, tracks }));
    return analyzeEvents(drive.events, drive.seconds, { kind: 'MIDI' });
}

function makeAbcAnalysis(kind) {
    const text = kind === 'ABA'
        ? [
              'X:1',
              'T:Ternary Study',
              'M:4/4',
              'L:1/4',
              'Q:1/4=120',
              'K:C',
              'C E G c | C E G c | C E G c | C E G c |',
              '^F A ^c ^f | ^F A ^c ^f | ^F A ^c ^f | ^F A ^c ^f |',
              'C E G c | C E G c | C E G c | C E G c |]',
          ].join('\n')
        : [
              'X:2',
              'T:Through Composed Study',
              'M:4/4',
              'L:1/4',
              'Q:1/4=116',
              'K:D',
              'D F A d | D F A d |',
              'G B d g | G B d g |',
              '_B d f _b | _B d f _b |',
              'E ^G B e | E ^G B e |]',
          ].join('\n');
    const drive = abcDrive(text);
    return analyzeEvents(drive.events, drive.seconds, { kind: 'ABC' });
}

function makeNoisePcm(durationSec = 5.0, sampleRate = 8000) {
    const len = Math.round(durationSec * sampleRate);
    const samples = new Float32Array(len);
    let seed = 4242;
    for (let i = 0; i < len; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        samples[i] = (((seed >>> 16) - 32768) / 32768) * 0.45;
    }
    return analyzeAudio(samples, sampleRate, { kind: 'Recording' });
}

function makeSingleEventPcm(sampleRate = 8000) {
    const samples = new Float32Array(sampleRate * 5);
    const start = Math.round(1.8 * sampleRate);
    const burst = Math.round(0.2 * sampleRate);
    for (let i = 0; i < burst; i++) {
        samples[start + i] = Math.sin((Math.PI * i) / burst) * 0.85 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }
    return analyzeAudio(samples, sampleRate, { kind: 'Recording' });
}

function makeMultiStrataPcm(durationSec = 6.0, sampleRate = 8000) {
    const len = Math.round(durationSec * sampleRate);
    const samples = new Float32Array(len);
    for (let i = 0; i < len; i++) {
        const t = i / sampleRate;
        const bass = 0.35 * Math.sin(2 * Math.PI * 110 * t);
        const mid = 0.25 * Math.sin(2 * Math.PI * 440 * t);
        const treble = t > 2.5 ? 0.25 * Math.sin(2 * Math.PI * 1320 * t) : 0;
        const click = (i % Math.round(sampleRate * 0.5)) < 24 ? 0.45 : 0;
        samples[i] = bass + mid + treble + click;
    }
    return analyzeAudio(samples, sampleRate, { kind: 'Recording' });
}

function getBwvAnalysis() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    return analyzeEvents(events, duration, { kind: 'BWV 846' });
}

function getReversedBwvAnalysis() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    const rev = events
        .map((e) => ({ ...e, start: Math.max(0, duration - e.end), end: Math.max(0.01, duration - e.start) }))
        .sort((a, b) => a.start - b.start);
    return analyzeEvents(rev, duration, { kind: 'Recording' });
}

// ============================================================================
// TEST 1: 20-INPUT FUZZ & FULL PIPELINE CERTIFICATION
// ============================================================================

test('Adaptive Grammar passes 100% validation, structural bounds, clearance, sightlines, walk loops, exports, and acoustics across 20 diverse musical inputs', () => {
    const fixtures = [
        ['01-bwv846', getBwvAnalysis(), {}],
        ['02-bwv846-reversed', getReversedBwvAnalysis(), {}],
        ['03-binary-AB', makeSectionForm(['A', 'B']), {}],
        ['04-ternary-ABA', makeSectionForm(['A', 'B', 'A']), {}],
        ['05-rondo-ABACA', makeSectionForm(['A', 'B', 'A', 'C', 'A']), {}],
        ['06-through-ABCD', makeSectionForm(['A', 'B', 'C', 'D']), {}],
        ['07-bar-AAB', makeSectionForm(['A', 'A', 'B']), {}],
        ['08-strophic-AAAA', makeSectionForm(['A', 'A', 'A', 'A']), {}],
        ['09-high-tension', makeHarmonicContrast('tense'), {}],
        ['10-consonant-triad', makeHarmonicContrast('consonant'), {}],
        ['11-cadential-V7-I', makeHarmonicContrast('cadence'), {}],
        ['12-sparse-rests', makeSectionForm(['A', 'B', 'A'], { restGap: 2.2 }), {}],
        ['13-silent-pcm', analyzeAudio(new Float32Array(8000 * 4), 8000, { kind: 'Recording' }), {}],
        ['14-single-event', makeSingleEventPcm(), {}],
        ['15-unpitched-noise', makeNoisePcm(), {}],
        ['16-midi-fmt0', makeMidiAnalysis(0), {}],
        ['17-midi-fmt1-multitrack', makeMidiAnalysis(1), {}],
        ['18-abc-ABA', makeAbcAnalysis('ABA'), {}],
        ['19-abc-ABCD', makeAbcAnalysis('ABCD'), {}],
        ['20-multistrata-pcm', makeMultiStrataPcm(), { rules: { water: 'on' } }],
    ];

    assert.equal(fixtures.length, 20);

    for (const [label, analysis, overrides] of fixtures) {
        const recipe = defaultRecipe('adaptive-grammar', {
            rules: { plateInfluence: 0, ...(overrides.rules || {}) },
        });
        const model = generateBuildingModel(analysis, recipe, null);

        // 1. Schema validation (0 errors, single connected floor graph)
        const v = validateBuildingModel(model);
        assert.equal(v.ok, true, `${label}: validateBuildingModel failed: ${JSON.stringify(v.errors)}`);
        assert.equal(v.errors.length, 0, `${label}: expected 0 validation errors`);
        assert.equal(v.stats.floorComponents, 1, `${label}: expected 1 connected walkable floor component`);

        // 2. Certifier & Cantus buildable masonry-and-timber invariants
        const cert = model.rules.summary.certification;
        assert.equal(cert.certified, true, `${label}: certifier must certify`);
        assert.ok(cert.minWallThicknessM >= MIN_WALL_THICKNESS - 1e-6, `${label}: bearing wall ${cert.minWallThicknessM} < 0.45 m`);
        assert.ok(cert.maxTimberSpanM <= MAX_TIMBER_SPAN + 1e-6, `${label}: timber span ${cert.maxTimberSpanM} > 12.0 m`);
        assert.ok(cert.minCorridorWidthM >= MIN_CORRIDOR_WIDTH - 1e-6, `${label}: corridor width ${cert.minCorridorWidthM} < 1.50 m`);
        assert.ok(cert.minHeadroomM >= MIN_HEADROOM - 1e-6, `${label}: headroom ${cert.minHeadroomM} < 2.60 m`);
        assert.equal(cert.wallOverlapsRemaining, 0, `${label}: unintended wall overlap`);
        assert.equal(cert.slabOverlapsRemaining, 0, `${label}: unintended slab overlap`);
        assert.equal(cert.hasForwardAndReverseLoop, true, `${label}: missing forward+reverse loop`);

        // Directly audit elements[], openings[], and floors[] independently of certifier summary
        for (const el of model.elements) {
            if ((el.kind === 'wall' || el.kind === 'retaining-wall') && el.structuralRole === 'primary-bearing') {
                assert.ok(
                    Math.min(el.size[0], el.size[2]) >= MIN_WALL_THICKNESS - 1e-4,
                    `${label}: wall ${el.id} thickness < 0.45 m`,
                );
            }
            if (el.kind === 'beam' || el.kind === 'truss') {
                assert.ok(
                    Math.max(el.size[0], el.size[2]) <= MAX_TIMBER_SPAN + 1e-4,
                    `${label}: ${el.kind} ${el.id} span > 12.0 m`,
                );
            }
        }
        for (const op of model.openings) {
            if (op.kind === 'doorway') {
                assert.ok(op.width >= MIN_CORRIDOR_WIDTH - 1e-4, `${label}: doorway ${op.id} width ${op.width} < 1.50 m`);
                assert.ok(op.height >= MIN_HEADROOM - 1e-4, `${label}: doorway ${op.id} height ${op.height} < 2.60 m`);
            }
        }
        for (const fl of model.circulation.floors) {
            assert.ok(fl.width >= MIN_CORRIDOR_WIDTH - 1e-4, `${label}: floor ${fl.id} width ${fl.width} < 1.50 m`);
            assert.ok(fl.clearHeight >= MIN_HEADROOM - 1e-4, `${label}: floor ${fl.id} clearHeight ${fl.clearHeight} < 2.60 m`);
        }

        // 3. Sightlines check
        const slCheck = verifyModelSightlines(model);
        const slList = Array.isArray(slCheck) ? slCheck : slCheck.results || [];
        assert.ok(slList.length >= 1, `${label}: must declare sightlines`);
        for (const sl of slList) {
            assert.equal(sl.ok, true, `${label}: sightline ${sl.id} failed: ${JSON.stringify(sl)}`);
        }

        // 4. Forward & Reverse walk loop via createWalker + worldTransport
        const routeKinds = new Set(model.circulation.routes.map((r) => r.kind));
        assert.ok(routeKinds.has('primary') && routeKinds.has('reverse'), `${label}: must expose primary and reverse routes`);
        for (const rt of model.circulation.routes) {
            const walker = createWalker(model, { routeId: rt.id });
            const tour = walker.getTour();
            assert.equal(tour.blockedAt, null, `${label} ${rt.id}: tour blocked at ${tour.blockedAt}`);
            for (let k = 0; k <= 24; k++) {
                const u = k / 24;
                const pose = walker.stepFollowWalk(u, { normalized: true });
                assert.equal(pose.blocked, false, `${label} ${rt.id} u=${u}: pose blocked`);
                const valid = isPositionValid(model, pose.x, pose.z, { refY: pose.floorY, maxStepDelta: 1e-6 });
                assert.equal(valid.valid, true, `${label} ${rt.id} u=${u}: invalid pose (${valid.reason})`);
                assert.ok(valid.clearance >= 0.55 - 1e-4, `${label} ${rt.id} u=${u}: clearance ${valid.clearance} < 0.55 m`);
            }
        }
        // Verify worldTransport loads & seeks cleanly on the primary loop
        const primaryWalker = createWalker(model);
        const shell = new ExperienceShell(null);
        shell.sync({ model, analysis });
        const mockView = {
            model,
            getWalker: () => primaryWalker,
            getCameraPose: () => primaryWalker.getPose(),
            setCameraPose() {},
            setPlayback() {},
        };
        const transport = worldTransport(mockView, shell, {});
        transport.load(model, analysis, null);
        transport.seek(0);
        transport.seek(0.5);
        transport.seek(1.0);
        transport.dispose();
        shell.destroy();

        // 5. Tessellation + GLB + DXF + SVG exports
        const tess = tessellateBuildingModel(model, { quality: 'default' });
        const tv = verifyTessellation(tess);
        assert.equal(tv.ok, true, `${label}: craft tessellation failed: ${JSON.stringify(tv.errors)}`);

        const glb = buildModelGLB(model, tess);
        assert.ok(glb instanceof Uint8Array && glb.byteLength > 1000, `${label}: GLB empty`);
        const glbInfo = parseGLBBounds(glb);
        assert.equal(glbInfo.triangleCount, tess.stats.totalTriangles, `${label}: GLB triangle count mismatch`);
        for (let axis = 0; axis < 3; axis++) {
            assert.ok(
                Math.abs(glbInfo.bounds.low[axis] - model.bounds.low[axis]) < 0.002,
                `${label}: GLB low[${axis}] diff`,
            );
            assert.ok(
                Math.abs(glbInfo.bounds.high[axis] - model.bounds.high[axis]) < 0.002,
                `${label}: GLB high[${axis}] diff`,
            );
        }

        const drawings = buildModelDrawings(model, tess, analysis);
        assert.ok(drawings.planDxf.includes('SECTION') && drawings.planDxf.includes('EOF'), `${label}: invalid Plan.dxf`);
        assert.ok(drawings.sectionADxf.includes('SECTION') && drawings.sectionADxf.includes('EOF'), `${label}: invalid Section-A.dxf`);
        assert.ok(drawings.blueprintSvg.includes('<svg') && drawings.blueprintSvg.includes('</svg>'), `${label}: invalid Blueprint.svg`);
        const shareSvg = buildSharePlateSVG(model, analysis, recipe, { tess });
        assert.ok(shareSvg.includes('<svg') && shareSvg.includes('</svg>'), `${label}: invalid Share-Plate.svg`);

        // 6. Finite room acoustics (T30 > 0)
        const ac = evaluateRoomAcoustics(model);
        assert.ok(Number.isFinite(ac.metrics.t30Sec) && ac.metrics.t30Sec > 0, `${label}: expected finite T30 > 0, got ${ac.metrics.t30Sec}`);
        assert.ok(Number.isFinite(ac.metrics.edtSec) && ac.metrics.edtSec > 0, `${label}: expected finite EDT > 0`);
        assert.ok(Number.isFinite(ac.metrics.earlyToLateDb), `${label}: expected finite C80 / earlyToLateDb`);
        assert.ok(Array.isArray(ac.metrics.bandT30) && ac.metrics.bandT30.every((v) => Number.isFinite(v) && v > 0), `${label}: expected finite bandT30 > 0`);
    }
});

// ============================================================================
// TEST 2: DISTINCT MUSICAL FORMS COMPILE INTO DISTINCT ROOM TOPOLOGIES
// ============================================================================

test('Distinct musical forms (ABA, ABACA, AB, ABCD, silent) compile into measurably distinct room topologies', () => {
    const recipe = defaultRecipe('adaptive-grammar', { rules: { plateInfluence: 0 } });
    const mABA = generateBuildingModel(makeSectionForm(['A', 'B', 'A']), recipe, null);
    const mABACA = generateBuildingModel(makeSectionForm(['A', 'B', 'A', 'C', 'A']), recipe, null);
    const mAB = generateBuildingModel(makeSectionForm(['A', 'B']), recipe, null);
    const mABCD = generateBuildingModel(makeSectionForm(['A', 'B', 'C', 'D']), recipe, null);
    const mSilent = generateBuildingModel(analyzeAudio(new Float32Array(8000 * 4), 8000), recipe, null);

    assert.equal(mABA.rules.summary.topologyKind, 'cloister-loop');
    assert.equal(mABACA.rules.summary.topologyKind, 'rondo-cluster');
    assert.equal(mAB.rules.summary.topologyKind, 'binary-paired');
    assert.equal(mABCD.rules.summary.topologyKind, 'axial-procession');
    assert.equal(mSilent.rules.summary.topologyKind, 'sanctuary-cell');

    // Distinct room sets, counts, and silhouettes across topologies
    const roomSig = (m) => m.rooms.map((r) => r.id).sort().join('|');
    const sigs = new Set([roomSig(mABA), roomSig(mABACA), roomSig(mAB), roomSig(mABCD), roomSig(mSilent)]);
    assert.equal(sigs.size, 5, 'All 5 canonical forms must compile into distinct room sets');

    // Verify court closure vs axial procession vs sanctuary-cell differences
    assert.equal(mABA.rules.summary.hasCourt, true);
    assert.equal(mABACA.rules.summary.hasCourt, true);
    assert.equal(mABCD.rules.summary.hasCourt, false);
    assert.equal(mSilent.rules.summary.hasRotatedWing, false);
    assert.equal(mABACA.rules.summary.hasRotatedWing, true);
    assert.ok(mABCD.rooms.length > mSilent.rooms.length, 'Through-composed ABCD must produce more rooms than silent sanctuary');
    assert.ok(
        mABACA.elements.some((e) => Math.abs(e.solid?.rotationY || 0) > 0.5),
        'Rondo ABACA must emit a 45° rotated sanctuary wing',
    );
});

// ============================================================================
// TEST 3: FULL SPIRAL ARRAY TENSION AUTHORITY & WATER RULE
// ============================================================================

test('Spiral Array tension authority governs room proportions & portal reveals with provenance, and water rule toggles reflecting basins cleanly', () => {
    const consonant = makeHarmonicContrast('consonant');
    const tense = makeHarmonicContrast('tense');
    const aba = makeSectionForm(['A', 'B', 'A']);

    const recOn = defaultRecipe('adaptive-grammar', { rules: { tonal: true, plateInfluence: 0 } });
    const recOff = defaultRecipe('adaptive-grammar', { rules: { tonal: false, plateInfluence: 0 } });

    const mCons = generateBuildingModel(consonant, recOn, null);
    const mTense = generateBuildingModel(tense, recOn, null);
    const mNoTonal = generateBuildingModel(tense, recOff, null);

    assert.ok(
        mTense.rules.summary.spiralAuthority.meanStrain > mCons.rules.summary.spiralAuthority.meanStrain,
        'Chromatic tritone/dim7 fixture must have higher Spiral Array tensileStrain than consonant triad',
    );
    assert.ok(
        mTense.rules.summary.spiralAuthority.lanternH > mCons.rules.summary.spiralAuthority.lanternH,
        'Higher Spiral Array tensileStrain must raise lantern chamber vertical proportion',
    );
    assert.ok(
        mTense.rules.summary.spiralAuthority.portalRevealDepth > mCons.rules.summary.spiralAuthority.portalRevealDepth,
        'Higher Spiral Array tensileStrain must deepen masonry portal reveals',
    );
    assert.ok(
        mTense.provenance.some((p) => p.rule === 'tonal' && p.offSwitch === 'tonal' && p.musicalFeature === 'tonal.spiralArray'),
        'Must emit explicit Spiral Array provenance under offSwitch=tonal',
    );
    assert.equal(mNoTonal.rules.summary.spiralAuthority.active, false, 'tonal: false must disable Spiral Array authority');
    assert.ok(
        !mNoTonal.provenance.some((p) => p.rule === 'tonal'),
        'tonal: false must omit tonal provenance',
    );

    // Water rule: auto (on for closed ABA court), on, off
    const mWaterAuto = generateBuildingModel(aba, defaultRecipe('adaptive-grammar', { rules: { water: 'auto' } }), null);
    const mWaterOn = generateBuildingModel(aba, defaultRecipe('adaptive-grammar', { rules: { water: 'on' } }), null);
    const mWaterOff = generateBuildingModel(aba, defaultRecipe('adaptive-grammar', { rules: { water: 'off' } }), null);
    assert.ok(mWaterAuto.elements.some((e) => e.kind === 'water-basin'), 'Closed ABA court must include water-basin under water: auto');
    assert.ok(mWaterOn.elements.some((e) => e.kind === 'water-basin'), 'water: on must emit water-basin');
    assert.equal(mWaterOff.elements.some((e) => e.kind === 'water-basin'), false, 'water: off must omit water-basin');

    // Non-court topology respects water: 'on' and 'off'
    const abcd = makeSectionForm(['A', 'B', 'C', 'D']);
    const mProcOff = generateBuildingModel(abcd, defaultRecipe('adaptive-grammar', { rules: { water: 'off' } }), null);
    const mProcOn = generateBuildingModel(abcd, defaultRecipe('adaptive-grammar', { rules: { water: 'on' } }), null);
    assert.equal(mProcOff.elements.some((e) => e.kind === 'water-basin'), false);
    assert.ok(mProcOn.elements.some((e) => e.kind === 'water-basin'));
    assert.ok(mProcOn.provenance.some((p) => p.rule === 'water' && p.offSwitch === 'water'));
});

// ============================================================================
// TEST 4: EXACT GEOMETRIC CERTIFIER DETERMINISTIC FALLBACK REPAIR
// ============================================================================

test('Certifier detects and deterministically repairs thin walls, oversized spans, narrow portals, overlapping walls, and disconnected floors', () => {
    const aba = makeSectionForm(['A', 'B', 'A']);
    const recipe = defaultRecipe('adaptive-grammar', { rules: { plateInfluence: 0 } });
    const ctx = extractMusicalContext(aba, recipe);
    const graph = extractSpatialProgramGraph(ctx, recipe);
    const layout = solveModularLayout(graph, ctx, recipe, null);

    // Deliberately inject 5 geometric violations
    layout.boxes.push({
        id: 'el-bad-thin-wall',
        roomId: 'rm-ag-anchor-south',
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: 0, y0: 0, cz: 30, dx: 4.0, dy: 3.5, dz: 0.22,
        rotationY: 0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
    });
    layout.boxes.push({
        id: 'el-bad-long-beam',
        roomId: 'rm-ag-anchor-south',
        kind: 'beam',
        material: 'timber_frame',
        cx: 0, y0: 3.4, cz: 30, dx: 18.0, dy: 0.36, dz: 0.28,
        rotationY: 0, structuralRole: 'primary-bearing', acousticRole: 'beam', collision: false,
    });
    layout.boxes.push({
        id: 'el-bad-overlap-wall',
        roomId: 'rm-ag-anchor-south',
        kind: 'wall',
        material: 'limestone_ashlar',
        cx: 1.0, y0: 0, cz: 30, dx: 2.0, dy: 3.5, dz: 0.50,
        rotationY: 0, structuralRole: 'primary-bearing', acousticRole: 'wall', collision: false,
    });
    layout.openings.push({
        id: 'op-bad-narrow-door',
        hostElementId: 'el-bad-thin-wall',
        kind: 'doorway',
        center: [0, 1.0, 30],
        width: 1.05,
        height: 2.05,
        sillY: 0,
        revealDepth: 0.5,
        normal: [0, 0, 1],
        glazed: false,
        connectsRooms: ['rm-ag-anchor-south', 'exterior'],
    });
    layout.floors.push({
        id: 'fl-bad-disconnected',
        roomId: 'rm-ag-anchor-south',
        polygon: [[28, 28], [30, 28], [30, 30], [28, 30]],
        bounds: [28, 30, 28, 30],
        elevationFn: { kind: 'flat', y: 0 },
        connects: [],
        clearHeight: 2.2,
        width: 1.1,
        walkable: true,
        exterior: false,
    });

    const report = certifyAndRepairLayout(layout, graph);
    assert.equal(report.certified, true);
    assert.ok(report.minWallThicknessM >= MIN_WALL_THICKNESS);
    assert.ok(report.maxTimberSpanM <= MAX_TIMBER_SPAN);
    assert.ok(report.minHeadroomM >= MIN_HEADROOM);
    assert.equal(report.reachableFloors, report.totalFloors);

    const repairChecks = new Set(report.repairs.map((r) => r.check));
    assert.ok(repairChecks.has('bearing-wall-thickness'), 'Must repair thin bearing wall');
    assert.ok(repairChecks.has('timber-span-limit'), 'Must repair oversized timber span > 12.0 m');
    assert.ok(repairChecks.has('wall-self-intersection'), 'Must repair wall self-intersection');
    assert.ok(repairChecks.has('portal-clear-width'), 'Must repair narrow doorway < 1.50 m');
    assert.ok(repairChecks.has('portal-headroom'), 'Must repair low doorway headroom < 2.60 m');
    assert.ok(repairChecks.has('floor-reachability'), 'Must repair disconnected floor');
});

// ============================================================================
// TEST 5: HARD INVARIANTS — EXISTING PROPOSAL PARITY & UI INTEGRATION
// ============================================================================

test('Hard invariants: Returning Court, Branching Hall, and Excavated Terrace keep identical revisionId and Adaptive Grammar is wired in HUD & Create', () => {
    const bwv = getBwvAnalysis();
    const rc = generateBuildingModel(bwv, returningCourtExampleRecipe(), null);
    const bh = generateBuildingModel(bwv, defaultRecipe('branching-hall'), null);
    const et = generateBuildingModel(bwv, defaultRecipe('excavated-terrace'), null);

    assert.equal(rc.revisionId, 'mdl-78121c5cb3a9c056', 'Returning Court revisionId must remain untouched');
    assert.equal(bh.revisionId, 'mdl-66139f6ac68c74e5', 'Branching Hall revisionId must remain untouched');
    assert.equal(et.revisionId, 'mdl-2553b6bf71ca4294', 'Excavated Terrace revisionId must remain untouched');

    // Enum & UI integration verification
    assert.ok(ARCHITECTURAL_PROPOSAL_IDS.includes('adaptive-grammar'));
    assert.ok(PROPOSAL_IDS.includes('adaptive-grammar'));
    assert.ok(
        PROPOSAL_CATALOG.some((p) => p.id === 'adaptive-grammar' && p.title === 'Adaptive Grammar' && p.group === 'proposals'),
    );

    const agModel = generateBuildingModel(bwv, defaultRecipe('adaptive-grammar'), null);
    const state = createExperienceState({
        model: agModel,
        analysis: bwv,
        sourceTitle: 'Bach · BWV 846',
        entryVisible: false,
    });
    const hudHtml = renderHudHTML(state);
    assert.ok(hudHtml.includes('value="adaptive-grammar"'), 'HUD proposal switcher must include adaptive-grammar option');
    assert.ok(hudHtml.includes('Adaptive Grammar'), 'HUD proposal switcher must display Adaptive Grammar title');

    // Create selector in designer.mjs includes adaptive-grammar
    const designerSrc = readFileSync(new URL('../maker/designer.mjs', import.meta.url), 'utf8');
    assert.ok(designerSrc.includes("'adaptive-grammar'"), 'designer.mjs must register adaptive-grammar in Create selector');
    assert.ok(designerSrc.includes('Adaptive Grammar'), 'designer.mjs must label Adaptive Grammar');

    // Determinism & neutral independence on adaptive-grammar
    const neutralA = generateBuildingModel(bwv, defaultRecipe('adaptive-grammar', { rules: { sourceInfluence: 0, plateInfluence: 0 } }), null);
    const neutralB = generateBuildingModel(makeNoisePcm(), defaultRecipe('adaptive-grammar', { rules: { sourceInfluence: 0, plateInfluence: 0 } }), null);
    assert.equal(neutralA.revisionId, neutralB.revisionId);
    assert.equal(contentHash(neutralA), contentHash(neutralB));
});
