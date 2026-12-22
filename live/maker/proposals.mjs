// @ts-check
// Generative Architectural Geometry & Spatial Organization Engine for Cantus (cantus/architecture/2).
// Public barrel & dispatcher for architectural proposals:
//   - Proposal A: 'returning-court'   (Flagship: 36x30m ambulatory, 24x18m planted court, 6 spatial beats)
//   - Proposal B: 'branching-hall'    (Counterpoint: twin asymmetric timber frames, bridges, king-post truss hall)
//   - Proposal C: 'excavated-terrace' (Geological: sloped earth cut, 1:16 ramp, stepped chambers & transverse sky courts)
//   - Proposal D: 'adaptive-grammar'  (Topology-First: spatial program graph compiler on 3.0 m masonry-and-timber kit)
//
// ZERO piece/composer/filename hardcoding: every geometric decision emerges from MusicalAnalysis + Recipe + Plate.

import {
    PRECEDENT_IDS,
    defaultRecipe,
    normalizeProposalId,
    validateRecipe,
} from './schema.mjs';
import {
    createPlateSampler,
    extractMusicalContext,
    returningCourtExampleRecipe as baseReturningCourtExampleRecipe,
} from './proposals/shared.mjs';
import { buildReturningCourt } from './proposals/returning-court.mjs';
import { buildBranchingHall } from './proposals/branching-hall.mjs';
import { buildExcavatedTerrace } from './proposals/excavated-terrace.mjs';
import { buildAdaptiveGrammar } from './proposals/adaptive-grammar.mjs';
import { buildBridgedProposal } from './proposals/precedent-bridge.mjs';
import { applyAcousticTuningToModel } from './inverse-acoustics.mjs';

export const PROPOSAL_IDS = Object.freeze([
    'returning-court',
    'branching-hall',
    'excavated-terrace',
    'adaptive-grammar',
    'cymatic-hall',
    ...PRECEDENT_IDS,
]);

/** @param {any} [overrides] */
export function returningCourtExampleRecipe(overrides = {}) {
    const rec = /** @type {any} */ (baseReturningCourtExampleRecipe(overrides));
    if (overrides.generatorVersion !== undefined) {
        rec.generatorVersion = overrides.generatorVersion;
    }
    return rec;
}

// ============================================================================
// PUBLIC GENERATOR ENTRYPOINT
// ============================================================================

export function generateBuildingModel(analysis, recipeInput = null, plate = null) {
    const pid = normalizeProposalId(recipeInput?.proposalId || 'returning-court');
    if (!PROPOSAL_IDS.includes(pid)) {
        throw Error(`Unsupported architectural proposal "${recipeInput?.proposalId}". Expected one of: ${PROPOSAL_IDS.join(', ')}.`);
    }
    const recipe = recipeInput ? defaultRecipe(pid, recipeInput) : defaultRecipe(pid);
    const check = validateRecipe(recipe);
    if (!check.ok) {
        throw Error('Invalid recipe: ' + check.errors.map((e) => e.message).join(' '));
    }

    const ctx = extractMusicalContext(analysis, recipe);
    const plateSampler = createPlateSampler(plate, recipe.rules.plateInfluence);

    let model;
    if (pid === 'returning-court') model = buildReturningCourt(ctx, recipe, plateSampler);
    else if (pid === 'branching-hall') model = buildBranchingHall(ctx, recipe, plateSampler);
    else if (pid === 'excavated-terrace') model = buildExcavatedTerrace(ctx, recipe, plateSampler);
    else if (pid === 'adaptive-grammar') model = buildAdaptiveGrammar(ctx, recipe, plateSampler);
    else model = buildBridgedProposal(pid, ctx, recipe, plate);

    if (recipe.parameters?.acousticTuning) {
        return applyAcousticTuningToModel(model, recipe.parameters.acousticTuning, {
            target: recipe.parameters.acousticTuning.target,
            before: recipe.parameters.acousticTuning.before,
            after: recipe.parameters.acousticTuning.after,
            baselineParams: recipe.parameters.acousticTuning.baselineParams,
        }).model;
    }
    return model;
}
