import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { demonstrationForces } from '../audio.mjs';
import { analyzeAudio, analyzeEvents } from '../maker/analysis.mjs';
import {
    PROPOSAL_IDS,
    returningCourtExampleRecipe,
    generateBuildingModel,
} from '../maker/proposals.mjs';
import { tessellateBuildingModel } from '../maker/craft.mjs';
import {
    SCHEMA_V2,
    classifyProjectInput,
    migrateProject,
    defaultRecipe,
} from '../maker/schema.mjs';
import {
    buildModelGLB,
    parseGLBBounds,
    buildModelDrawings,
    buildSharePlateSVG,
    buildModelExportPackage,
} from '../maker/exchange.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DXF_VERIFY_PY = path.join(REPO_ROOT, 'live/dxf_verify.py');

function getBwv846Analysis() {
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    return analyzeEvents(events, duration, { kind: 'BWV 846', name: 'BWV 846' });
}

function makeBurstPcm(burstSec, durationSec = 10.24, sampleRate = 8000) {
    const len = Math.round(durationSec * sampleRate);
    const samples = new Float32Array(len);
    const startIdx = Math.round(burstSec * sampleRate);
    const burstLen = Math.round(0.18 * sampleRate);
    for (let i = 0; i < burstLen && startIdx + i < len; i++) {
        const env = Math.sin((Math.PI * i) / burstLen);
        samples[startIdx + i] = env * 0.85 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }
    return { samples, sampleRate };
}

test('GLB round-trip bounds match model.bounds and tess.bounds within < 1 mm for all 3 proposals', () => {
    const analysis = getBwv846Analysis();

    for (const pid of PROPOSAL_IDS) {
        const recipe = pid === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(pid);
        const model = generateBuildingModel(analysis, recipe);
        const tess = tessellateBuildingModel(model);
        const glb = buildModelGLB(model, tess);
        const parsed = parseGLBBounds(glb);

        assert.equal(parsed.triangleCount, tess.stats.totalTriangles, `${pid}: GLB triangle count mismatch`);
        assert.ok(parsed.nodes.length >= 4, `${pid}: expected multiple named material nodes`);
        assert.ok(parsed.nodes.includes('limestone_ashlar'), `${pid}: missing limestone_ashlar node`);
        assert.equal(parsed.extras?.schema, SCHEMA_V2, `${pid}: GLB extras schema`);
        assert.equal(parsed.extras?.proposalId, pid, `${pid}: GLB extras proposalId`);

        for (let axis = 0; axis < 3; axis++) {
            const diffTessLow = Math.abs(parsed.bounds.low[axis] - tess.bounds.low[axis]);
            const diffTessHigh = Math.abs(parsed.bounds.high[axis] - tess.bounds.high[axis]);
            const diffModelLow = Math.abs(parsed.bounds.low[axis] - model.bounds.low[axis]);
            const diffModelHigh = Math.abs(parsed.bounds.high[axis] - model.bounds.high[axis]);

            assert.ok(diffTessLow < 0.001, `${pid} axis ${axis}: GLB vs tess low diff ${diffTessLow}`);
            assert.ok(diffTessHigh < 0.001, `${pid} axis ${axis}: GLB vs tess high diff ${diffTessHigh}`);
            assert.ok(diffModelLow < 0.001, `${pid} axis ${axis}: GLB vs model low diff ${diffModelLow}`);
            assert.ok(diffModelHigh < 0.001, `${pid} axis ${axis}: GLB vs model high diff ${diffModelHigh}`);
        }
    }
});

test('All 4 DXFs pass independent Python dxf_verify.py with mm units, finite coords, and bounds agreement', () => {
    const analysis = getBwv846Analysis();
    const model = generateBuildingModel(analysis, returningCourtExampleRecipe());
    const tess = tessellateBuildingModel(model);
    const drawings = buildModelDrawings(model, tess, analysis);

    const dir = mkdtempSync(path.join(tmpdir(), 'cantus-dxf-'));
    try {
        const files = [
            ['Plan.dxf', drawings.planDxf],
            ['Section-A.dxf', drawings.sectionADxf],
            ['Section-B.dxf', drawings.sectionBDxf],
            ['Developed-Section.dxf', drawings.developedSectionDxf],
        ];
        const filePaths = files.map(([name, content]) => {
            const fp = path.join(dir, name);
            writeFileSync(fp, content, 'utf8');
            return fp;
        });

        const stdout = execFileSync('python3', [DXF_VERIFY_PY, ...filePaths, '--json'], {
            encoding: 'utf8',
        });
        const report = JSON.parse(stdout);
        assert.equal(report.ok, true, `dxf_verify.py failed: ${JSON.stringify(report.files)}`);
        assert.equal(report.count, 4);

        for (const f of report.files) {
            assert.equal(f.ok, true, `${f.file}: ${f.errors.join('; ')}`);
            assert.equal(f.insunits, 4, `${f.file}: expected $INSUNITS=4 (mm)`);
            assert.equal(f.measurement, 1, `${f.file}: expected $MEASUREMENT=1`);
            assert.ok(f.lineCount > 20, `${f.file}: expected > 20 LINE entities, got ${f.lineCount}`);
            assert.ok(f.usedLayers.includes('CUT'), `${f.file}: missing CUT layer`);
        }

        // Plan DXF covers full building width (80 m = 80000 mm)
        const planRes = report.files[0];
        assert.ok(
            planRes.extentsMm.size[0] >= tess.bounds.size[0] * 1000 - 5,
            `Plan X extent ${planRes.extentsMm.size[0]} mm too small`,
        );

        // Developed Section DXF has ROUTE (1.60 m eye datum) and PROJECTION layers
        const devRes = report.files[3];
        assert.ok(devRes.usedLayers.includes('ROUTE'), 'Developed-Section.dxf missing ROUTE (1.60 m datum)');
        assert.ok(devRes.usedLayers.includes('PROJECTION'), 'Developed-Section.dxf missing PROJECTION layer');

        // Blueprint SVG is A2 landscape (594 x 420 mm) with developed section + musical change diagram
        assert.ok(drawings.blueprintSvg.includes('viewBox="0 0 594 420"'));
        assert.ok(drawings.blueprintSvg.includes('Developed Longitudinal Walk Section'));
        assert.ok(drawings.blueprintSvg.includes('Source-Driven Design Change Diagram'));
        assert.ok(drawings.blueprintSvg.includes('1.60m'));

        // Columns CSV in metres
        const csvLines = drawings.columnsCsv.trim().split(/\r?\n/);
        assert.equal(csvLines[0], 'elementId,roomId,material,x_m,y_m,z_m,width_m,height_m,depth_m,style');
        assert.ok(csvLines.length > 10, 'Columns.csv should contain structural piers/supports');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('Timing intervention (1.024 s vs 8.192 s PCM) shifts clerestory fin >= 0.25 m in GLB, Developed-Section.dxf, and Blueprint.svg', () => {
    const pcmEarly = makeBurstPcm(1.024);
    const pcmLate = makeBurstPcm(8.192);
    const aEarly = analyzeAudio(pcmEarly.samples, pcmEarly.sampleRate, { kind: 'Recording', name: 'early.wav' });
    const aLate = analyzeAudio(pcmLate.samples, pcmLate.sampleRate, { kind: 'Recording', name: 'late.wav' });

    const recipe = returningCourtExampleRecipe();
    const mEarly = generateBuildingModel(aEarly, recipe);
    const mLate = generateBuildingModel(aLate, recipe);
    const tEarly = tessellateBuildingModel(mEarly);
    const tLate = tessellateBuildingModel(mLate);

    const glbEarly = parseGLBBounds(buildModelGLB(mEarly, tEarly));
    const glbLate = parseGLBBounds(buildModelGLB(mLate, tLate));

    // Extract exact bronze_patinated vertex X centroid in the South clerestory fin height band (Y in [2.8, 3.8], Z > 13.5)
    const finMeanXFromGLB = (parsed, glbBytes) => {
        const dv = new DataView(glbBytes.buffer, glbBytes.byteOffset, glbBytes.byteLength);
        const jsonLen = dv.getUint32(12, true);
        const binOff = 20 + jsonLen + 8;
        const binDv = new DataView(glbBytes.buffer, glbBytes.byteOffset + binOff);
        const mesh = parsed.json.meshes.find((m) => m.name === 'bronze_patinated');
        assert.ok(mesh, 'bronze_patinated mesh missing from GLB');
        const acc = parsed.json.accessors[mesh.primitives[0].attributes.POSITION];
        const bv = parsed.json.bufferViews[acc.bufferView];
        const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
        let sumX = 0;
        let count = 0;
        for (let i = 0; i < acc.count; i++) {
            const x = binDv.getFloat32(base + i * 12, true);
            const y = binDv.getFloat32(base + i * 12 + 4, true);
            const z = binDv.getFloat32(base + i * 12 + 8, true);
            if (y >= 2.8 && y <= 4.0 && z >= 13.5 && z <= 14.6) {
                sumX += x;
                count++;
            }
        }
        assert.ok(count > 0, 'Expected bronze_patinated clerestory fin vertices in GLB');
        return sumX / count;
    };

    const glbBytesEarly = buildModelGLB(mEarly, tEarly);
    const glbBytesLate = buildModelGLB(mLate, tLate);
    const glbShiftM = Math.abs(
        finMeanXFromGLB(glbLate, glbBytesLate) - finMeanXFromGLB(glbEarly, glbBytesEarly),
    );
    assert.ok(glbShiftM >= 0.25, `Expected GLB fin shift >= 0.25 m, got ${glbShiftM.toFixed(4)} m`);

    // Check Developed-Section.dxf and Blueprint.svg
    const dEarly = buildModelDrawings(mEarly, tEarly, aEarly);
    const dLate = buildModelDrawings(mLate, tLate, aLate);

    const extractDxfFinSMm = (dxfText) => {
        const m = dxfText.match(/el-clerestory-fin-primary s=([0-9.-]+)m/);
        assert.ok(m, 'Missing el-clerestory-fin-primary label in Developed-Section.dxf');
        return parseFloat(m[1]) * 1000;
    };
    const dxfShiftMm = Math.abs(
        extractDxfFinSMm(dLate.developedSectionDxf) - extractDxfFinSMm(dEarly.developedSectionDxf),
    );
    assert.ok(dxfShiftMm >= 250, `Expected Developed-Section.dxf shift >= 250 mm, got ${dxfShiftMm.toFixed(1)} mm`);

    const extractSvgFinSMm = (svgText) => {
        const m = svgText.match(/data-element-id="el-clerestory-fin-primary"[^>]*data-timing-s-mm="([0-9.-]+)"/);
        assert.ok(m, 'Missing timing marker data attribute in Blueprint.svg');
        return parseFloat(m[1]);
    };
    const svgShiftMm = Math.abs(
        extractSvgFinSMm(dLate.blueprintSvg) - extractSvgFinSMm(dEarly.blueprintSvg),
    );
    assert.ok(svgShiftMm >= 250, `Expected Blueprint.svg shift >= 250 mm, got ${svgShiftMm.toFixed(1)} mm`);
});

test('Share Plate SVG is privacy-safe, has scale bar, attribution, disclaimer, and accessible alt text', () => {
    const analysis = getBwv846Analysis();
    const recipe = returningCourtExampleRecipe();
    const model = generateBuildingModel(analysis, recipe);
    const tess = tessellateBuildingModel(model);

    // Inject a sensitive path into a cloned title/source to verify sanitization
    const dirtyModel = { ...model, title: '/Users/secret/private/BWV846_take3.wav' };
    const svg = buildSharePlateSVG(dirtyModel, analysis, recipe, { rt60: 1.42, tess });

    assert.ok(svg.startsWith('<svg '), 'Share plate must be valid SVG');
    assert.ok(svg.includes('<title>') && svg.includes('<desc>'), 'Missing accessible <title>/<desc>');
    assert.ok(svg.includes('metric-scale-bar'), 'Missing metric scale bar');
    assert.ok(/Bach-Gesellschaft 1866/.test(svg), 'Missing Bach-Gesellschaft 1866 attribution');
    assert.ok(/unsuitable for construction/i.test(svg), 'Missing conceptual architecture disclaimer');
    assert.ok(!svg.includes('/Users/secret'), 'Absolute Unix path leaked into Share Plate!');
    assert.ok(!svg.includes('C:\\'), 'Absolute Windows path leaked into Share Plate!');
    assert.ok(!svg.includes('Float32Array'), 'Raw audio/typed array leaked into Share Plate!');

    // Verify Share-Plate.svg wraps plan & developed section in explicit <clipPath> across all 3 proposals
    for (const pid of PROPOSAL_IDS) {
        const rec = pid === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(pid);
        const mod = generateBuildingModel(analysis, rec);
        const ts = tessellateBuildingModel(mod);
        const plateSvg = buildSharePlateSVG(mod, analysis, rec, { tess: ts });
        assert.ok(plateSvg.includes('<clipPath id="share-clip-plan">'), `${pid}: missing share-clip-plan`);
        assert.ok(plateSvg.includes('<clipPath id="share-clip-dev">'), `${pid}: missing share-clip-dev`);
        assert.ok(plateSvg.includes('clip-path="url(#share-clip-plan)"'), `${pid}: plan not clipped`);
        assert.ok(plateSvg.includes('clip-path="url(#share-clip-dev)"'), `${pid}: dev section not clipped`);
    }
});

test('ZIP project package contains all required files and Design.json round-trips cleanly through schema.mjs', () => {
    const analysis = getBwv846Analysis();
    const recipe = returningCourtExampleRecipe();
    const model = generateBuildingModel(analysis, recipe);
    const tess = tessellateBuildingModel(model);

    const pkg = buildModelExportPackage({ model, analysis, recipe }, tess);
    const expectedFiles = [
        'Design.json',
        'Building.glb',
        'Blueprint.svg',
        'Plan.dxf',
        'Section-A.dxf',
        'Section-B.dxf',
        'Developed-Section.dxf',
        'Columns.csv',
        'Share-Plate.svg',
        'Provenance.json',
        'README.txt',
    ];
    for (const name of expectedFiles) {
        assert.ok(pkg.files[name] instanceof Uint8Array && pkg.files[name].byteLength > 0, `Missing ${name} in package`);
    }

    // Round-trip the ZIP archive directly through schema.mjs classifyProjectInput + migrateProject
    const classifiedZip = classifyProjectInput(pkg.zipBytes, 'ReturningCourt.zip');
    assert.equal(classifiedZip.kind, 'zip-project');
    assert.equal(classifiedZip.innerKind, 'architecture-v2');

    const migrated = migrateProject(pkg.zipBytes, 'ReturningCourt.zip');
    assert.equal(migrated.ok, true);
    assert.equal(migrated.fromZip, true);
    assert.equal(migrated.restoredFrom, SCHEMA_V2);
    assert.equal(migrated.project.revisionId, pkg.revision.revisionId);
    assert.equal(migrated.project.recipe.proposalId, 'returning-court');

    // Canonical revisionId parity across Design.json, Building.glb, Blueprint.svg, and Provenance.json
    const glbParsed = parseGLBBounds(pkg.files['Building.glb']);
    const svgText = new TextDecoder().decode(pkg.files['Blueprint.svg']);
    const provJson = JSON.parse(new TextDecoder().decode(pkg.files['Provenance.json']));
    assert.equal(glbParsed.extras.revisionId, pkg.revision.revisionId, 'GLB revisionId must match Design.json');
    assert.equal(provJson.revisionId, pkg.revision.revisionId, 'Provenance.json revisionId must match Design.json');
    assert.ok(svgText.includes(pkg.revision.revisionId), 'Blueprint.svg must print canonical revisionId');
});

test('Blueprint.svg enforces per-panel clipPaths, deduplicates Panel 05 captions, and staggers Panel 04 labels across all 3 proposals', () => {
    const analysis = getBwv846Analysis();
    const requiredClips = [
        'clip-panel-plan',
        'clip-panel-sec-a',
        'clip-panel-sec-b',
        'clip-panel-dev',
        'clip-panel-diag',
    ];

    for (const pid of PROPOSAL_IDS) {
        const recipe = pid === 'returning-court' ? returningCourtExampleRecipe() : defaultRecipe(pid);
        const model = generateBuildingModel(analysis, recipe);
        const tess = tessellateBuildingModel(model);
        const drawings = buildModelDrawings(model, tess, analysis);
        const svg = drawings.blueprintSvg;

        for (const id of requiredClips) {
            assert.ok(svg.includes(`<clipPath id="${id}">`), `${pid}: missing <clipPath id="${id}">`);
            assert.ok(svg.includes(`clip-path="url(#${id})"`), `${pid}: missing clip-path="url(#${id})"`);
        }

        // Verify Panel 05 provenance caption has no duplicated rule=value items
        const diagStart = svg.indexOf('clip-panel-diag"');
        const diagSection = svg.slice(diagStart);
        const matches = [...diagSection.matchAll(/motifs:\s*sealed=true/g)];
        assert.ok(matches.length <= 1, `${pid}: duplicate "motifs: sealed=true" caption in Panel 05`);

        // Verify Panel 04 timing callout labels have distinct Y positions (no vertical collision)
        const timingYs = [...svg.matchAll(/data-element-id="[^"]+"[\s\S]*?<text[^>]*y="([0-9.]+)"[^>]*>Timing /g)].map((m) =>
            parseFloat(m[1]),
        );
        for (let i = 0; i < timingYs.length; i++) {
            for (let j = i + 1; j < timingYs.length; j++) {
                assert.ok(
                    Math.abs(timingYs[i] - timingYs[j]) >= 3.0,
                    `${pid}: Panel 04 timing callout labels collide at y=${timingYs[i]} and y=${timingYs[j]}`,
                );
            }
        }
    }
});
