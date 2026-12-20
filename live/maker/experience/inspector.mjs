// @ts-check
// Source-to-architecture entity resolution, causal explanation, rule-delta comparison, and section edits.

import {
    BOOLEAN_RULE_KEYS,
    SCALAR_RULE_KEYS,
    OPTIONAL_RULE_KEYS,
    SECTION_EDIT_OPS,
    addCuratorOverride,
    removeCuratorOverride,
} from '../schema.mjs';
import { applySectionEdits } from '../analysis.mjs';
import { generateBuildingModel } from '../proposals.mjs';
import {
    RULE_META,
    parseRuleKeyFromOffSwitch,
    formatIntervalSec,
    formatConfidence,
    formatCoords,
} from './shared.mjs';

// ============================================================================
// SOURCE-TO-ARCHITECTURE EXPLANATION & INTERVENTION ENGINE
// ============================================================================

export function resolveEntity(model, selection) {
    if (!model || !selection) return null;
    const id = typeof selection === 'string' ? selection : selection.id;
    const kindHint = typeof selection === 'string' ? null : selection.kind;
    if (!id) return null;

    if (!kindHint || kindHint === 'room') {
        const room = model.rooms?.find((r) => r.id === id);
        if (room) {
            const poly = room.polygonXZ || [];
            const cx = poly.length ? poly.reduce((s, p) => s + p[0], 0) / poly.length : 0;
            const cz = poly.length ? poly.reduce((s, p) => s + p[1], 0) / poly.length : 0;
            return {
                kind: 'room',
                id: room.id,
                name: room.name,
                roomId: room.id,
                roomName: room.name,
                beat: room.beat ?? null,
                coordinates: [cx, room.floorY ?? 0, cz],
                structuralRole: room.kind === 'open-court' ? 'open courtyard' : 'spatial chamber',
                acousticRole: room.kind === 'open-court' ? 'open-sky acoustic sink' : 'coupled acoustic cell',
                dimensions: room.ceilingY != null
                    ? `Clear height ${(room.ceilingY - (room.floorY ?? 0)).toFixed(2)} m · Volume ${room.clearVolumeM3 ?? '—'} m³`
                    : `Open sky · Nominal volume ${room.clearVolumeM3 ?? '—'} m³`,
                raw: room,
            };
        }
    }

    if (!kindHint || kindHint === 'opening') {
        const op = model.openings?.find((o) => o.id === id);
        if (op) {
            const host = model.elements?.find((e) => e.id === (op.hostElementId || op.elementId));
            const room = model.rooms?.find((r) => r.id === host?.roomId || op.connectsRooms?.includes(r.id));
            return {
                kind: 'opening',
                id: op.id,
                name: op.sealed
                    ? `Sealed Reveal (${op.id})`
                    : `${op.kind.replace(/-/g, ' ')} (${op.id})`,
                roomId: room?.id ?? host?.roomId ?? 'site',
                roomName: room?.name ?? 'Exterior / Court',
                beat: room?.beat ?? null,
                coordinates: op.center || [0, op.sillY ?? 0, 0],
                structuralRole: op.sealed ? 'recessed masonry infill' : 'wall aperture / portal',
                acousticRole: op.sealed
                    ? 'reflective sealed reveal'
                    : op.glazed
                      ? 'glazed daylight aperture'
                      : 'open acoustic portal',
                dimensions: `${(op.width ?? 0).toFixed(2)} m W × ${(op.height ?? 0).toFixed(2)} m H · Reveal ${(op.revealDepth ?? 0).toFixed(2)} m`,
                raw: op,
            };
        }
    }

    if (!kindHint || kindHint === 'joint') {
        const jt = model.joints?.find((j) => j.id === id);
        if (jt) {
            const firstEl = model.elements?.find((e) => jt.elementIds?.includes(e.id));
            const room = model.rooms?.find((r) => r.id === firstEl?.roomId);
            return {
                kind: 'joint',
                id: jt.id,
                name: `${jt.code} · ${jt.name}`,
                roomId: room?.id ?? firstEl?.roomId ?? 'site',
                roomName: room?.name ?? 'Building envelope',
                beat: room?.beat ?? null,
                coordinates: jt.position || [0, 0, 0],
                structuralRole: 'architectural construction joint',
                acousticRole: 'material seam / junction',
                dimensions: jt.materials ? jt.materials.join(' → ') : 'Detail joint',
                raw: jt,
            };
        }
    }

    if (!kindHint || kindHint === 'element') {
        const el = model.elements?.find((e) => e.id === id);
        if (el) {
            const room = model.rooms?.find((r) => r.id === el.roomId);
            const coords = el.solid?.origin || (el.bounds
                ? [
                      0.5 * (el.bounds.low[0] + el.bounds.high[0]),
                      el.bounds.low[1],
                      0.5 * (el.bounds.low[2] + el.bounds.high[2]),
                  ]
                : [0, 0, 0]);
            const sz = el.size || el.solid?.size;
            return {
                kind: 'element',
                id: el.id,
                name: `${el.kind.replace(/-/g, ' ')} (${el.id})`,
                roomId: room?.id ?? el.roomId ?? 'site',
                roomName: room?.name ?? 'Site / Envelope',
                beat: room?.beat ?? null,
                coordinates: coords,
                structuralRole: el.structuralRole || 'enclosure',
                acousticRole: el.acousticRole || 'wall',
                dimensions: Array.isArray(sz)
                    ? `${sz[0].toFixed(2)} × ${sz[1].toFixed(2)} × ${sz[2].toFixed(2)} m`
                    : 'Parametric solid',
                raw: el,
            };
        }
    }

    return null;
}

export function findEarlierOccurrence(model, analysis, entity) {
    if (!model || !entity) {
        return { available: false, summary: 'No recurring earlier occurrence for this element.' };
    }

    // 1. Opening with bayIndex (e.g. paired aperture or sealed reveal in bay 33 -> earlier paired bay)
    if (entity.kind === 'opening' && Number.isFinite(entity.raw?.bayIndex)) {
        const curBay = entity.raw.bayIndex;
        const family = (model.openings || []).filter(
            (o) =>
                Number.isFinite(o.bayIndex) &&
                ['paired-aperture', 'sealed-reveal', 'single-aperture'].includes(o.kind),
        );
        const earlier = family
            .filter((o) => o.bayIndex < curBay && !o.sealed)
            .sort((a, b) => a.bayIndex - b.bayIndex)[0];
        if (earlier) {
            const familyIds = family.map((o) => o.id);
            return {
                available: true,
                earlierId: earlier.id,
                earlierLabel: `Bay ${earlier.bayIndex + 1} paired reveal (${earlier.id})`,
                familyIds,
                lookAt: earlier.center,
                summary: entity.raw.sealed
                    ? `This sealed reveal breaks the paired opening pattern established earlier at Bay ${earlier.bayIndex + 1}.`
                    : `Repeats the paired reveal family first established at Bay ${earlier.bayIndex + 1}.`,
            };
        }
    }

    // 2. Opening of same kind earlier in sequence
    if (entity.kind === 'opening') {
        const sameKind = (model.openings || []).filter((o) => o.kind === entity.raw?.kind);
        const idx = sameKind.findIndex((o) => o.id === entity.id);
        if (idx > 0) {
            const earlier = sameKind[0];
            return {
                available: true,
                earlierId: earlier.id,
                earlierLabel: `${earlier.kind.replace(/-/g, ' ')} (${earlier.id})`,
                familyIds: sameKind.map((o) => o.id),
                lookAt: earlier.center,
                summary: `Part of a recurring family of ${sameKind.length} ${entity.raw.kind.replace(/-/g, ' ')} openings; first occurs at ${earlier.id}.`,
            };
        }
    }

    // 3. Room linked to returning section or earlier beat
    if (entity.kind === 'room') {
        const secIds = entity.raw?.sectionIds || [];
        if (analysis?.sections?.length && secIds.length) {
            const curSec = analysis.sections.find((s) => secIds.includes(s.id));
            if (curSec) {
                const baseLetter = curSec.label.replace(/'$/, '');
                const earlierSec = analysis.sections.find(
                    (s) => s.id !== curSec.id && s.start < curSec.start && s.label.replace(/'$/, '') === baseLetter,
                );
                if (earlierSec) {
                    const earlierRoom = model.rooms?.find(
                        (r) => r.id !== entity.id && r.sectionIds?.includes(earlierSec.id),
                    );
                    if (earlierRoom) {
                        const resolved = resolveEntity(model, { kind: 'room', id: earlierRoom.id });
                        return {
                            available: true,
                            earlierId: earlierRoom.id,
                            earlierLabel: `${earlierRoom.name} (${earlierSec.label})`,
                            familyIds: [earlierRoom.id, entity.id],
                            lookAt: resolved?.coordinates || [0, 1.6, 0],
                            summary: `Echoes earlier section "${earlierSec.label}" (${formatIntervalSec([earlierSec.start, earlierSec.end])}) in ${earlierRoom.name}.`,
                        };
                    }
                }
            }
        }
        // Return room -> Entry vestibule sightline pair
        if (entity.beat === '06-return' || /return/i.test(entity.id)) {
            const entryRoom = model.rooms?.find((r) => r.beat === '01-entry' || /entry/i.test(r.id));
            if (entryRoom && entryRoom.id !== entity.id) {
                const resolved = resolveEntity(model, { kind: 'room', id: entryRoom.id });
                return {
                    available: true,
                    earlierId: entryRoom.id,
                    earlierLabel: entryRoom.name,
                    familyIds: [entryRoom.id, entity.id],
                    lookAt: resolved?.coordinates || [-9, 1.6, 12],
                    summary: `Closes the architectural loop back toward ${entryRoom.name}, 6.0 m across the return screen.`,
                };
            }
        }
    }

    // 4. Element of same kind/material earlier in the model
    if (entity.kind === 'element') {
        const sameFamily = (model.elements || []).filter(
            (e) => e.kind === entity.raw?.kind && e.structuralRole === entity.raw?.structuralRole,
        );
        const idx = sameFamily.findIndex((e) => e.id === entity.id);
        if (idx > 0) {
            const earlier = sameFamily[0];
            const resolved = resolveEntity(model, { kind: 'element', id: earlier.id });
            return {
                available: true,
                earlierId: earlier.id,
                earlierLabel: `${earlier.kind} (${earlier.id})`,
                familyIds: sameFamily.slice(0, 12).map((e) => e.id),
                lookAt: resolved?.coordinates || [0, 1.6, 0],
                summary: `Shares structural family with ${sameFamily.length} ${entity.raw.kind} elements; first instance is ${earlier.id}.`,
            };
        }
    }

    return { available: false, summary: 'This is the first or sole occurrence of its architectural family.' };
}

export function explainEntity(model, analysis, recipe, selection) {
    const entity = resolveEntity(model, selection);
    if (!entity) return null;

    const allProv = Array.isArray(model?.provenance) ? model.provenance : [];
    let matchedProv = allProv.filter((p) => {
        if (entity.kind === 'opening' && p.openingIds?.includes(entity.id)) return true;
        if (entity.kind === 'element' && p.elementIds?.includes(entity.id)) return true;
        if (entity.kind === 'joint' && entity.raw?.elementIds?.some((eid) => p.elementIds?.includes(eid))) return true;
        if (entity.kind === 'room') {
            const roomElIds = new Set((model.elements || []).filter((e) => e.roomId === entity.id).map((e) => e.id));
            if (p.elementIds?.some((eid) => roomElIds.has(eid))) return true;
        }
        return false;
    });

    // Fallback: if an element/opening/joint has no direct provenance ID match, inherit its owning room's provenance
    if (matchedProv.length === 0 && entity.roomId && entity.roomId !== 'site') {
        const roomElIds = new Set((model.elements || []).filter((e) => e.roomId === entity.roomId).map((e) => e.id));
        const roomOpIds = new Set(
            (model.openings || [])
                .filter((o) => roomElIds.has(o.hostElementId || o.elementId) || o.connectsRooms?.includes(entity.roomId))
                .map((o) => o.id),
        );
        matchedProv = allProv.filter(
            (p) => p.elementIds?.some((eid) => roomElIds.has(eid)) || p.openingIds?.some((oid) => roomOpIds.has(oid)),
        );
    }

    const primary = matchedProv[0] || null;
    const ruleKey = primary
        ? parseRuleKeyFromOffSwitch(primary.offSwitch) ||
          (primary.rule === 'plate'
              ? 'plateInfluence'
              : BOOLEAN_RULE_KEYS.includes(primary.rule) || OPTIONAL_RULE_KEYS.includes(primary.rule)
                ? primary.rule
                : 'sourceInfluence')
        : 'sourceInfluence';

    const confidence = formatConfidence(primary?.confidence ?? (analysis?.topology?.confidence ?? 0));
    const interval = primary?.timeIntervalSec ?? null;
    const whyHere = primary?.reason ||
        `Part of the ${model.title || model.proposalId} architectural baseline (${entity.structuralRole}).`;

    const earlier = findEarlierOccurrence(model, analysis, entity);

    const existingOverride = (recipe?.curatorOverrides || []).find(
        (o) => o.targetId === entity.id && o.enabled !== false,
    );

    return {
        entity,
        whyHere,
        musicalInterval: formatIntervalSec(interval),
        timeIntervalSec: interval,
        musicalFeature: primary?.musicalFeature || 'baseline.architecture',
        confidence,
        structuralRole: entity.structuralRole,
        acousticRole: entity.acousticRole,
        coordinatesText: formatCoords(entity.coordinates),
        dimensions: entity.dimensions,
        ruleKey,
        ruleMeta: RULE_META[ruleKey] || RULE_META.sourceInfluence,
        provenanceEntries: matchedProv,
        earlier,
        curatorPin: {
            pinned: Boolean(existingOverride),
            overrideId: existingOverride?.id ?? `pin-${entity.id}`,
            removable: true,
            targetId: entity.id,
            property: primary?.parameter || (entity.kind === 'opening' ? 'sealed' : 'position'),
            value: primary?.computedValue ?? entity.coordinates,
            reason: existingOverride?.reason || `Curator kept ${entity.name} during regeneration.`,
        },
    };
}

// ============================================================================
// RULE OFF-SWITCH DELTA COMPARISON ("Compare without this influence")
// ============================================================================

function modelSummaryMetrics(model) {
    const bounds = model?.bounds;
    const maxHeightM = bounds?.high && bounds?.low ? bounds.high[1] - bounds.low[1] : 0;
    const openingCount = Array.isArray(model?.openings) ? model.openings.length : 0;
    const sealedCount = Array.isArray(model?.openings)
        ? model.openings.filter((o) => o.sealed).length
        : 0;
    const primaryRoute = model?.circulation?.routes?.find((r) => r.kind === 'primary') || model?.circulation?.routes?.[0];
    const routeLengthM = Number(primaryRoute?.totalLengthM) || 0;
    const roomCount = Array.isArray(model?.rooms) ? model.rooms.length : 0;
    const totalVolumeM3 = (model?.rooms || []).reduce((s, r) => s + (Number(r.clearVolumeM3) || 0), 0);
    const elementCount = Array.isArray(model?.elements) ? model.elements.length : 0;
    return {
        maxHeightM: Number(maxHeightM.toFixed(3)),
        openingCount,
        sealedCount,
        routeLengthM: Number(routeLengthM.toFixed(3)),
        roomCount,
        totalVolumeM3: Number(totalVolumeM3.toFixed(1)),
        elementCount,
    };
}

export function computeRuleDelta(baseModel, offModel, ruleKey) {
    const base = modelSummaryMetrics(baseModel);
    const off = modelSummaryMetrics(offModel);

    const heightDeltaM = Number((off.maxHeightM - base.maxHeightM).toFixed(3));
    const openingCountDelta = off.openingCount - base.openingCount;
    const sealedCountDelta = off.sealedCount - base.sealedCount;
    const routeLengthDeltaM = Number((off.routeLengthM - base.routeLengthM).toFixed(3));
    const volumeDeltaM3 = Number((off.totalVolumeM3 - base.totalVolumeM3).toFixed(1));
    const elementCountDelta = off.elementCount - base.elementCount;

    // Also check if any opening positions/sizes shifted even when counts match
    let maxOpeningShiftM = 0;
    if (Array.isArray(baseModel?.openings) && Array.isArray(offModel?.openings)) {
        const offById = new Map(offModel.openings.map((o) => [o.id, o]));
        for (const o of baseModel.openings) {
            const other = offById.get(o.id);
            if (!other || !o.center || !other.center) continue;
            const d = Math.hypot(
                other.center[0] - o.center[0],
                other.center[1] - o.center[1],
                other.center[2] - o.center[2],
            );
            if (d > maxOpeningShiftM) maxOpeningShiftM = d;
        }
    }
    maxOpeningShiftM = Number(maxOpeningShiftM.toFixed(3));

    const changed =
        Math.abs(heightDeltaM) >= 0.01 ||
        openingCountDelta !== 0 ||
        sealedCountDelta !== 0 ||
        Math.abs(routeLengthDeltaM) >= 0.01 ||
        Math.abs(volumeDeltaM3) >= 0.5 ||
        elementCountDelta !== 0 ||
        maxOpeningShiftM >= 0.01;

    const ruleLabel = RULE_META[ruleKey]?.label || ruleKey;
    const parts = [];
    if (Math.abs(heightDeltaM) >= 0.01) {
        parts.push(`height ${heightDeltaM > 0 ? '+' : ''}${heightDeltaM.toFixed(2)} m`);
    }
    if (openingCountDelta !== 0) {
        parts.push(`openings ${openingCountDelta > 0 ? '+' : ''}${openingCountDelta}`);
    }
    if (sealedCountDelta !== 0) {
        parts.push(`sealed reveals ${sealedCountDelta > 0 ? '+' : ''}${sealedCountDelta}`);
    }
    if (Math.abs(routeLengthDeltaM) >= 0.01) {
        parts.push(`route ${routeLengthDeltaM > 0 ? '+' : ''}${routeLengthDeltaM.toFixed(2)} m`);
    }
    if (maxOpeningShiftM >= 0.01 && parts.length === 0) {
        parts.push(`aperture shift up to ${maxOpeningShiftM.toFixed(2)} m`);
    }
    if (Math.abs(volumeDeltaM3) >= 0.5 && parts.length === 0) {
        parts.push(`volume ${volumeDeltaM3 > 0 ? '+' : ''}${volumeDeltaM3.toFixed(1)} m³`);
    }
    if (elementCountDelta !== 0 && parts.length === 0) {
        parts.push(`elements ${elementCountDelta > 0 ? '+' : ''}${elementCountDelta}`);
    }

    const summary = changed
        ? `Without ${ruleLabel}: ${parts.join(', ')}.`
        : `No change — turning off ${ruleLabel} produces no measurable architectural change for this source.`;

    return {
        ruleKey,
        ruleLabel,
        changed,
        base,
        off,
        heightDeltaM,
        openingCountDelta,
        sealedCountDelta,
        routeLengthDeltaM,
        volumeDeltaM3,
        elementCountDelta,
        maxOpeningShiftM,
        summary,
    };
}

export function compareWithoutRule(analysis, recipe, plate, ruleKey, generatorFn = generateBuildingModel) {
    if (!recipe || !ruleKey) {
        throw Error('compareWithoutRule requires a valid recipe and ruleKey.');
    }
    const offRecipe = structuredClone(recipe);
    if (BOOLEAN_RULE_KEYS.includes(ruleKey)) {
        offRecipe.rules[ruleKey] = false;
    } else if (SCALAR_RULE_KEYS.includes(ruleKey)) {
        offRecipe.rules[ruleKey] = 0;
    } else if (ruleKey === 'water') {
        offRecipe.rules.water = 'off';
    } else {
        throw Error(`Unknown rule key "${ruleKey}".`);
    }

    const baseModel = generatorFn(analysis, recipe, plate);
    const offModel = generatorFn(analysis, offRecipe, plate);
    const delta = computeRuleDelta(baseModel, offModel, ruleKey);
    return { ruleKey, offRecipe, baseModel, offModel, delta };
}

export function toggleCuratorPin(recipe, pinSpec) {
    const id = pinSpec.overrideId || `pin-${pinSpec.targetId}`;
    const exists = (recipe.curatorOverrides || []).some((o) => o.id === id);
    if (exists) {
        return {
            pinned: false,
            recipe: removeCuratorOverride(recipe, id),
        };
    }
    return {
        pinned: true,
        recipe: addCuratorOverride(recipe, {
            id,
            targetId: pinSpec.targetId,
            property: pinSpec.property || 'position',
            value: pinSpec.value ?? true,
            reason: pinSpec.reason || `Curator pinned ${pinSpec.targetId} during regeneration.`,
            enabled: true,
        }),
    };
}

// ============================================================================
// SECTION EDIT DISPATCH (PRESERVING UNRELATED LOCKS)
// ============================================================================

export function dispatchSectionEdit(analysis, recipe, edit) {
    if (!analysis || !recipe || !edit) {
        throw Error('dispatchSectionEdit requires analysis, recipe, and edit.');
    }
    if (!SECTION_EDIT_OPS.includes(edit.op)) {
        throw Error(`Unsupported section edit op "${edit.op}".`);
    }
    if (typeof edit.sectionId !== 'string' || !edit.sectionId.trim()) {
        throw Error('Section edit requires a non-empty sectionId.');
    }

    const nextRecipe = structuredClone(recipe);
    const entry = {
        id: edit.id || `se-${Date.now()}-${(nextRecipe.sectionEdits?.length ?? 0) + 1}`,
        op: edit.op,
        sectionId: edit.sectionId,
        payload: edit.payload ? structuredClone(edit.payload) : {},
        enabled: edit.enabled ?? true,
    };
    nextRecipe.sectionEdits = [...(nextRecipe.sectionEdits || []), entry];

    // Apply only the new edit to the current analysis (preserving all existing unrelated locks)
    const updatedAnalysis = applySectionEdits(analysis, [entry]);
    return {
        analysis: updatedAnalysis,
        recipe: nextRecipe,
        appliedEdit: entry,
    };
}
