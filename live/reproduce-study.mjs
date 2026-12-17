// One-command deterministic study reproduction CLI for Cantus (`cantus/architecture/2`).
// Usage:
//   node live/reproduce-study.mjs [--proposal returning-court|branching-hall|excavated-terrace] [--input Design.json|Project.zip] [--out reports/study-repro]
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { demonstrationForces } from './audio.mjs';
import { analyzeEvents } from './maker/analysis.mjs';
import { defaults as plateDefaults } from './maker/plate.mjs';
import {
    PROPOSAL_IDS,
    generateBuildingModel,
    returningCourtExampleRecipe,
} from './maker/proposals.mjs';
import { tessellateBuildingModel } from './maker/craft.mjs';
import { buildModelExportPackage } from './maker/exchange.mjs';
import {
    createDesignRevision,
    defaultRecipe,
    migrateProject,
    validateBuildingModel,
} from './maker/schema.mjs';

function parseArgs(argv) {
    const opts = {
        proposal: 'returning-court',
        input: null,
        out: 'reports/study-repro',
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--proposal' && argv[i + 1]) opts.proposal = argv[++i];
        else if (a === '--input' && argv[i + 1]) opts.input = argv[++i];
        else if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
    }
    return opts;
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const opts = parseArgs(process.argv.slice(2));
const outDir = resolve(opts.out);
await mkdir(outDir, { recursive: true });

let revision;
if (opts.input) {
    const raw = await readFile(resolve(opts.input));
    const migrated = migrateProject(new Uint8Array(raw), opts.input);
    if (!migrated.project) {
        throw Error(`Input "${opts.input}" is not an architectural project (${migrated.restoredFrom}).`);
    }
    revision = migrated.project;
    if (!revision.model) {
        const events = demonstrationForces();
        const duration = Math.max(...events.map((e) => e.end));
        const analysis = revision.analysis || analyzeEvents(events, duration, { kind: 'BWV 846' });
        const model = generateBuildingModel(analysis, revision.recipe, revision.plate || plateDefaults);
        revision = createDesignRevision({
            analysis,
            recipe: revision.recipe,
            plate: revision.plate || { ...plateDefaults },
            model,
            parentRevisionId: revision.revisionId,
            provenance: revision.provenance,
        });
    }
} else {
    if (!PROPOSAL_IDS.includes(opts.proposal)) {
        throw Error(`Unknown proposal "${opts.proposal}". Choose one of: ${PROPOSAL_IDS.join(', ')}`);
    }
    const events = demonstrationForces();
    const duration = Math.max(...events.map((e) => e.end));
    const analysis = analyzeEvents(events, duration, {
        kind: 'BWV 846',
        info: 'Bach · Prelude in C major (1866 Bach-Gesellschaft)',
    });
    const recipe =
        opts.proposal === 'returning-court'
            ? returningCourtExampleRecipe()
            : defaultRecipe(opts.proposal);
    const model = generateBuildingModel(analysis, recipe, plateDefaults);
    const cleanModel = { ...model };
    delete cleanModel.buffers;
    delete cleanModel.normals;
    delete cleanModel.uvs;
    revision = createDesignRevision({
        analysis,
        recipe,
        plate: { ...plateDefaults },
        model: cleanModel,
    });
}

const validation = validateBuildingModel(revision.model);
if (!validation.ok) {
    throw Error(
        'BuildingModel validation failed: ' +
            validation.errors.map((e) => `${e.code}:${e.message}`).join('; '),
    );
}

const tess = tessellateBuildingModel(revision.model);
const pkg = buildModelExportPackage(revision, tess);

const written = [];
for (const [name, bytes] of Object.entries(pkg.files)) {
    const dest = join(outDir, name);
    await writeFile(dest, bytes);
    written.push({ name, bytes: bytes.byteLength, sha256: sha256(bytes) });
}

const routesAndCameras = {
    schema: revision.schema,
    revisionId: revision.revisionId,
    proposalId: revision.recipe.proposalId,
    bounds: revision.model.bounds,
    cameras: revision.model.cameras || [],
    routes: revision.model.circulation?.routes || [],
    waypoints: revision.model.circulation?.waypoints || [],
    sightlines: revision.model.sightlines || [],
};
const rcBytes = Buffer.from(JSON.stringify(routesAndCameras, null, 2) + '\n');
await writeFile(join(outDir, 'routes-and-cameras.json'), rcBytes);
written.push({ name: 'routes-and-cameras.json', bytes: rcBytes.byteLength, sha256: sha256(rcBytes) });

const zipDest = join(outDir, 'Project.zip');
await writeFile(zipDest, pkg.zipBytes);
written.push({ name: 'Project.zip', bytes: pkg.zipBytes.byteLength, sha256: sha256(pkg.zipBytes) });

const summary = {
    schema: pkg.revision.schema,
    revisionId: pkg.revision.revisionId,
    proposalId: pkg.revision.recipe.proposalId,
    triangles: tess.stats?.totalTriangles ?? tess.triangleCount ?? 0,
    bounds: revision.model.bounds,
    outDir,
    files: written,
};
console.log(JSON.stringify(summary, null, 2));
