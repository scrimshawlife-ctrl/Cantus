import { build } from './buildings.mjs';
import { evaluate, calibrate, analyzeImpulse } from './decay.mjs';
import { refine } from './wave.mjs';
import { optimize } from './design.mjs';
import { impulse } from './kernel.mjs';
import { trace } from './paths.mjs';
let model, last;
self.onmessage = ({ data: req }) => {
    const { id, type, c, pose, fit, aim, rate, wet } = req;
    try {
        const sig = JSON.stringify(c);
        if (!model || sig !== last) {
            model = build(c, false);
            last = sig;
        }
        const here = sig + JSON.stringify([pose.x, pose.y, pose.z]);
        let result,
            transfer = [];
        if (type === 'impulse') {
            const sim = evaluate(model, pose, fit, true);
            result = impulse(
                sim,
                pose.yaw,
                rate,
                wet,
                req.wave?.key === here ? req.wave : null,
                c.seed,
            );
            transfer = result.channels.map((v) => v.buffer);
        } else if (type === 'wave') {
            const sim = evaluate(model, pose);
            const reference = refine(model, sim.S, sim.L, req.deep);
            const { coarse, fine, agreement, overlap, qualified } = reference;
            result = {
                coarse: { ...coarse, signal: undefined },
                fine: { ...fine, signal: undefined },
                agreement,
                overlap,
                qualified,
                blend: {
                    key: here,
                    qualified,
                    overlap,
                    fine: { signal: fine.signal, dt: fine.dt, seconds: fine.seconds },
                },
                ray: trace(model, sim.S, 2048, 9),
            };
            transfer = [fine.signal.buffer];
        } else if (type === 'search') result = optimize(c, aim);
        else if (type === 'fit') result = calibrate(model, pose, req.data);
        else if (type === 'ir') result = analyzeImpulse(req.data, rate);
        else throw Error('Unknown calculation');
        self.postMessage({ type, id, result }, transfer);
    } catch (e) {
        self.postMessage({ type, id, error: e.message });
    }
};
