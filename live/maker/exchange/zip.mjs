// @ts-check
// Complete project ZIP package builder for cantus/architecture/2 revisions.

import { strToU8 } from 'three/addons/libs/fflate.module.js';
import { zipProjectFiles } from './zip-backend.mjs';
import { SCHEMA_V2, createDesignRevision, defaultRecipe } from '../schema.mjs';
import { computeDaylightAudit, summarizeDaylightAudit } from '../daylight-audit.mjs';
import { ensureTessellation } from './shared.mjs';
import { buildModelGLB } from './glb.mjs';
import { buildModelDrawings, buildSharePlateSVG } from './svg.mjs';
import { buildModelIFC } from './ifc.mjs';
import { buildStudyModel } from './study-model.mjs';

// ============================================================================
// 4. COMPLETE PROJECT ZIP PACKAGE
// ============================================================================

export function stripTypedArraysForJson(model) {
    if (!model || typeof model !== 'object') return model;
    const copy = { ...model };
    // Remove raw Float32Array geometry buffers from Design.json (exported verbatim in Building.glb)
    delete copy.buffers;
    delete copy.normals;
    delete copy.uvs;
    return copy;
}

/**
 * Packages an immutable `cantus/architecture/2` revision into a complete
 * downloadable ZIP archive containing:
 *   Design.json, Building.glb, Blueprint.svg, Plan.dxf, Section-A.dxf,
 *   Section-B.dxf, Developed-Section.dxf, Columns.csv, Share-Plate.svg,
 *   Provenance.json, optional Plate.png / Plate.csv, and README.txt.
 */
export function buildModelExportPackage(revision, tess = null, options = {}) {
    if (!revision || typeof revision !== 'object') {
        throw Error('buildModelExportPackage requires a revision or { model, recipe, analysis } object.');
    }

    const rawModel = revision.model || (revision.schema === SCHEMA_V2 && revision.elements ? revision : null);
    if (!rawModel) {
        throw Error('buildModelExportPackage: missing BuildingModel in revision.');
    }

    const t = ensureTessellation(rawModel, tess);
    const analysis = revision.analysis ?? options.analysis ?? null;
    const recipe = revision.recipe ?? options.recipe ?? defaultRecipe(rawModel.proposalId || 'returning-court');
    const plate = revision.plate ?? options.plate ?? null;
    const pose = revision.pose ?? options.pose ?? null;

    // Ensure Design.json is a valid, immutable cantus/architecture/2 revision that round-trips cleanly
    const cleanModel = stripTypedArraysForJson(rawModel);
    const canonicalRevision = createDesignRevision({
        analysis,
        recipe,
        plate,
        model: cleanModel,
        parentRevisionId: revision.parentRevisionId ?? null,
        requestId: revision.requestId ?? null,
        pose,
        provenance: revision.provenance ?? {
            restoredFrom: null,
            partial: false,
            missing: [],
            notes: [],
        },
    });

    const glbBytes = buildModelGLB(rawModel, t, { revisionId: canonicalRevision.revisionId });
    const drawings = buildModelDrawings(rawModel, t, analysis, {
        ...options,
        revisionId: canonicalRevision.revisionId,
    });
    const sharePlateSvg = buildSharePlateSVG(rawModel, analysis, recipe, {
        ...(options.metrics || {}),
        tess: t,
    });

    // Compute CIE Standard Overcast Sky Daylight Audit summary without mutating
    // recipe/model/analysis so legacy revisionId remains strictly bit-identical.
    const daylightAuditSummary =
        options.includeDaylightAudit === false
            ? null
            : summarizeDaylightAudit(
                  options.daylightAudit || computeDaylightAudit(rawModel, t),
              );

    const designJsonPayload = daylightAuditSummary
        ? { ...canonicalRevision, daylightAudit: daylightAuditSummary }
        : canonicalRevision;

    const provenanceJson = JSON.stringify(
        {
            schema: SCHEMA_V2,
            revisionId: canonicalRevision.revisionId,
            proposalId: recipe.proposalId,
            rules: recipe.rules,
            curatorOverrides: recipe.curatorOverrides || [],
            sectionEdits: recipe.sectionEdits || [],
            modelProvenance: rawModel.provenance || [],
            ...(daylightAuditSummary ? { daylightAudit: daylightAuditSummary } : {}),
        },
        null,
        2,
    );

    const includeIfc = Boolean(options.includeIfc);
    const includeStudyModel = Boolean(options.includeStudyModel);
    const studyModelScale = options.studyModelScale === 200 ? 200 : 100;

    const readmeLines = [
        `CANTUS ARCHITECTURAL PROJECT PACKAGE (${SCHEMA_V2})`,
        `Title: ${rawModel.title || recipe.proposalId}`,
        `Proposal: ${recipe.proposalId}`,
        `Revision: ${canonicalRevision.revisionId}`,
        '',
        'FILES:',
        '  Design.json            - Immutable cantus/architecture/2 project (reopen in Cantus)',
        '  Building.glb           - Binary glTF 2.0 3D model in metres (+X East, +Y Up, -Z North)',
        '  Blueprint.svg          - A2 architectural sheet (594 x 420 mm) with developed walk section',
        '  Plan.dxf               - Full-size CAD floor plan in millimetres ($INSUNITS=4)',
        '  Section-A.dxf          - Full-size CAD transverse section in millimetres',
        '  Section-B.dxf          - Full-size CAD longitudinal section in millimetres',
        '  Developed-Section.dxf  - Full-size CAD unfolded walk section in millimetres',
        '  Columns.csv            - Structural support schedule in metres',
        '  Share-Plate.svg        - Privacy-safe standalone architectural share plate',
        '  Provenance.json        - Rule-to-element musical provenance audit trail',
    ];
    if (includeIfc) {
        readmeLines.push('  Building.ifc           - OpenBIM IFC 4.3 (IFC4X3_ADD2) STEP model with Cantus property sets');
    }
    if (includeStudyModel) {
        readmeLines.push(
            `  Study-Model-1-${studyModelScale}.3mf         - Watertight sectional 3MF (body + lift-off roof lid)`,
            `  Study-Model-1-${studyModelScale}-Body.stl    - Binary STL body and baseplate (mm, 1:${studyModelScale})`,
            `  Study-Model-1-${studyModelScale}-Roof-Lid.stl - Binary STL lift-off roof lid (mm, 1:${studyModelScale})`,
            `  Study-Model-1-${studyModelScale}-Laser.svg   - 600x300 mm laser-cut sheet (red cut / blue score)`,
        );
    }
    readmeLines.push(
        '',
        'DISCLAIMER:',
        '  Conceptual architectural study only. Unsuitable for construction or structural engineering.',
        '',
    );
    const readmeTxt = readmeLines.join('\r\n');

    /** @type {Record<string, Uint8Array>} */
    const files = {
        'Design.json': strToU8(JSON.stringify(designJsonPayload, null, 2)),
        'Building.glb': glbBytes,
        'Blueprint.svg': strToU8(drawings.blueprintSvg),
        'Plan.dxf': strToU8(drawings.planDxf),
        'Section-A.dxf': strToU8(drawings.sectionADxf),
        'Section-B.dxf': strToU8(drawings.sectionBDxf),
        'Developed-Section.dxf': strToU8(drawings.developedSectionDxf),
        'Columns.csv': strToU8(drawings.columnsCsv),
        'Share-Plate.svg': strToU8(sharePlateSvg),
        'Provenance.json': strToU8(provenanceJson),
        'README.txt': strToU8(readmeTxt),
    };

    let studyModelStats = null;
    if (includeIfc) {
        const ifcText = buildModelIFC(rawModel, t, {
            revisionId: canonicalRevision.revisionId,
            daylightSummary: options.daylightSummary,
        });
        files['Building.ifc'] = strToU8(ifcText);
    }
    if (includeStudyModel) {
        const sm = buildStudyModel(rawModel, t, { scale: studyModelScale });
        files[`Study-Model-1-${studyModelScale}.3mf`] = sm.threeMfBytes;
        files[`Study-Model-1-${studyModelScale}-Body.stl`] = sm.bodyStl;
        files[`Study-Model-1-${studyModelScale}-Roof-Lid.stl`] = sm.roofLidStl;
        files[`Study-Model-1-${studyModelScale}-Laser.svg`] = strToU8(sm.laserSvg);
        studyModelStats = sm.stats;
    }

    if (options.platePng instanceof Uint8Array) {
        files['Plate.png'] = options.platePng;
    }
    if (typeof options.plateCsv === 'string') {
        files['Plate.csv'] = strToU8(options.plateCsv);
    }

    const zipBytes = zipProjectFiles(files, { level: 6 });

    return {
        zipBytes,
        files,
        revision: canonicalRevision,
        daylightAudit: daylightAuditSummary,
        drawingsMeta: drawings.meta,
        studyModelStats,
        manifest: Object.entries(files).map(([name, bytes]) => ({
            name,
            bytes: bytes.byteLength,
        })),
    };
}
