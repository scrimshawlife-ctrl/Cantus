// Study selections are data. Studio owns the player, room loading and panel updates.
import finite from '../../docs/validation/finite.json' with { type: 'json' };
import ensemble from '../../docs/validation/ensemble.json' with { type: 'json' };
import direction from '../../docs/validation/directional.json' with { type: 'json' };
import revised from '../../docs/validation/risers.json' with { type: 'json' };
import calibration from '../../docs/validation/calibration.json' with { type: 'json' };
import localStudy from '../../docs/validation/local.json' with { type: 'json' };
import ambient from '../../docs/validation/pantheon-ambient.json' with { type: 'json' };
import decay from '../../docs/validation/decay.json' with { type: 'json' };
import records from '../../docs/validation/surveys.json' with { type: 'json' };
import { surveys } from './surveys.mjs';

const mapSampling = {
    'finite-map': 'finite',
    'edge-map': 'ensemble',
    'calibrated-map': 'calibrated',
    'offset-map': 'aperture',
};
const edgeResults = { finite, directional: direction, edges: revised, ensemble };

export function surveyEvidence(id) {
    return {
        survey: surveys[id],
        results: records[id],
        decay: decay[id],
        recent: localStudy[id],
        calibration: calibration[id],
        uncalibrated: id === 'epidaurus' ? { direction, revised, ensemble, finite } : undefined,
        air: localStudy.air[id],
        ambient: id === 'rome' ? ambient : undefined,
    };
}

function nextMiss(action, { campaign, probe, sampling }, threeCentres) {
    if (campaign === 'patras') return;
    let order;
    let mode = sampling === 'calibrated' ? 'calibrated' : 'aperture';
    switch (action) {
        case 'edge-miss': {
            const study = Object.hasOwn(edgeResults, sampling) ? edgeResults[sampling] : ensemble;
            order = study[campaign].t20.worst;
            mode = threeCentres ? sampling : 'ensemble';
            break;
        }
        case 'calibrated-miss':
            order = calibration.epidaurus[campaign].worst;
            mode = 'calibrated';
            break;
        case 'previous-miss':
            order = localStudy.epidaurus[campaign].oldWorst;
            break;
        case 'largest-miss':
            order = localStudy.epidaurus[campaign].worst;
            break;
        default:
            return;
    }
    // The published rankings start at seat 1. An unranked probe starts at the first miss.
    const next = (order.indexOf(probe + 1) + 1) % order.length;
    return { campaign, probe: order[next] - 1, sampling: mode };
}

export function studySeat(action, c, threeCentres) {
    if (c.id !== 'epidaurus') return;
    const seat = Object.hasOwn(mapSampling, action)
        ? { campaign: 's2', probe: 0, sampling: mapSampling[action] }
        : nextMiss(action, c, threeCentres);
    if (seat) return { id: c.id, ...seat, temp: 14, rh: 86 };
}

export function studyRoom(action, id) {
    const data = records[id];
    switch (action) {
        case 'spectrum-fit':
            if (!decay[id]?.fit) return;
            return {
                config: { id, probe: 0 },
                fit: decay[id].fit,
                message: 'Late decay profile active. Clear fit to restore the material model.',
            };
        case 'curve-fit':
            if (id !== 'rome') return;
            return {
                config: { id, probe: 0 },
                fit: data.romeStudy.fit,
                message: 'Graph estimate active. Clear fit for the material model.',
            };
        case 'survey-fit':
        case 'survey-load': {
            if (!data) return;
            const fit = action === 'survey-fit' ? data.fit : null;
            return {
                config: {
                    id,
                    mode: data.mode,
                    source: id === 'cordoba' ? 0 : 1,
                    station: id === 'cordoba' ? 1 : 0,
                    probe: data.pairs ? 0 : -1,
                    pattern: id === 'epidaurus' ? 'monitor' : 'omni',
                },
                fit,
                message: fit ? 'Survey loss profile applied.' : 'Survey comparison model loaded.',
            };
        }
    }
}
