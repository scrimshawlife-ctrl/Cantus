// @ts-check
import { createListener } from './listener.mjs';
import { evaluateClapAtPose, resolveBayAuditionTarget, synthesizeScoreExcerptBuffer } from './acoustics.mjs';
import { pcmChannels } from './pcm.mjs';
import { nearestStop, routeProgress, scoreStops } from './score-route.mjs';
import { SCORE_DURATION } from '../audio.mjs';

// Navigation and audio share a normalized clock. The authored tours keep their
// own easing and dwell times, even for a recording shorter than the walk.
export function worldTransport(view, shell, acoustics) {
    let context, listener, recording, currentAnalysis = null, currentDrive = null, tour, stops = [], pending = false, ticket = 0;
    let previewAt = null;
    let scoreDuration = 0, lastFrame = 0, lastMeter = 0, lastPose = 0;
    let levels = { rms: 0, hz: 0 };
    const walker = () => view.getWalker();
    const report = error => shell.dispatch({ type: 'REPORT_SAFE_ERROR', error });
    const patch = fields => shell.dispatch({ type: 'SET_PLAYBACK', patch: fields });
    const duration = source => source === 'bwv-846' ? SCORE_DURATION :
        source === 'local-recording' && recording ? pcmChannels(recording.samples)[0].length / recording.rate : scoreDuration;
    function setPose(pose = view.getCameraPose()) {
        const ac = shell.state.acoustics;
        listener?.setPose(pose, acoustics.activeResponse, {
            dry: ac.dryWet === 'dry',
            binaural: ac.spatialMode === 'binaural',
            sealed: ac.returnCutSealed ? ['op-return-cut'] : [],
        });
    }
    function halt() {
        ticket++;
        previewAt = null;
        pending = false;
        listener?.pause();
        levels = { rms: 0, hz: 0 };
    }
    function load(model, analysis, rawAudio, drive = null) {
        halt();
        recording = rawAudio;
        currentAnalysis = analysis || null;
        currentDrive = drive || null;
        listener?.setModel(model);
        // Short sources must not leave the listener parked for most of the
        // score just because the default walking speed implies a longer trip.
        if (analysis?.source?.duration > 0) walker().setMode('follow', { durationSec: analysis.source.duration });
        tour = walker().getTour();
        stops = scoreStops(model, tour);
        scoreDuration = analysis?.source?.duration || tour.durationSec;
        const source = recording ? 'local-recording' :
            analysis?.source?.kind === 'BWV 846' ? 'bwv-846' : 'test-impulse';
        shell.stops = stops;
        shell.hasRecording = !!recording;
        patch({ playing: false, source, timeSec: 0, durationSec: duration(source) });
        walker().setMode('free');
        shell.dispatch({ type: 'SET_VISIT_MODE', mode: 'free-walk' });
        lastFrame = lastMeter = 0;
    }
    async function audition(offset) {
        const { source } = shell.state.playback;
        const active = ++ticket;
        pending = true;
        try {
            if (source === 'silence') return;
            if (source === 'local-recording' && !recording) throw Error('Open a recording to hear it in this hall.');
            if (!context) {
                context = new AudioContext();
                listener = createListener(context);
                listener.setModel(view.model);
            }
            setPose();
            await listener.play(source === 'local-recording' ? recording : source, source === 'test-impulse' ? 0 : offset);
            if (active === ticket && listener.stats().playing) patch({ playing: true });
        } catch (err) {
            if (active === ticket) { patch({ playing: false }); report(err); }
        } finally {
            if (active === ticket) pending = false;
        }
    }
    function selectMode(mode) {
        const p = shell.state.playback;
        if (mode === 'follow-piece') {
            walker().setMode('follow', { timeSec: p.timeSec / p.durationSec * tour.durationSec });
        } else {
            walker().setMode(mode === 'inspect' ? 'inspect' : 'free');
        }
    }
    function preview(progress) {
        if (!Number.isFinite(progress)) return;
        previewAt = Math.max(0, Math.min(progress, 1));
        const pose = walker().stepFollowWalk(previewAt, {normalized:true});
        if (shell.state.visitMode !== 'follow-piece') selectMode(shell.state.visitMode);
        view.setCameraPose(pose);
        setPose(pose);
        const p = shell.state.playback;
        shell.updateClock({...p, timeSec:p.durationSec * previewAt}, nearestStop(stops, previewAt));
    }
    function seek(progress, move = true) {
        previewAt = null;
        if (!Number.isFinite(progress)) return;
        const p = shell.state.playback;
        const u = Math.max(0, Math.min(progress, 1));
        const timeSec = u * p.durationSec;
        if (move) {
            const follow = shell.state.visitMode === 'follow-piece';
            const pose = walker().stepFollowWalk(u, { normalized: true });
            if (!follow) selectMode(shell.state.visitMode);
            view.setCameraPose(pose);
            shell.dispatch({ type: 'MOVE_POSE', pose });
            setPose(pose);
        }
        patch({ timeSec });
        if (p.playing && p.source !== 'test-impulse') {
            if (u === 1) { halt(); patch({ playing: false }); }
            else audition(timeSec);
        }
    }
    function change(cmd) {
        const p = shell.state.playback;
        if (cmd === 'audio-toggle') {
            if (p.playing) audition(p.timeSec);
            else halt();
        } else if (cmd.startsWith('audio-source:')) {
            halt();
            patch({ durationSec: duration(p.source), timeSec: 0 });
        } else if (cmd === 'here') {
            const pose = view.getCameraPose();
            seek(routeProgress(tour, pose.x, pose.z), false);
        } else if (cmd.startsWith('pose-slot:')) {
            const ac = shell.state.acoustics;
            const pose = ac['pose' + ac.poseSlot];
            if (pose) {
                walker().jumpToCamera(pose);
                view.setCameraPose(pose);
                shell.dispatch({type: 'MOVE_POSE', pose});
            }
        }
        setPose();
    }
    function frame() {
        const now = performance.now();
        const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
        lastFrame = now;
        const p = shell.state.playback;
        const following = shell.state.visitMode === 'follow-piece';
        if (shell.container?.closest('[hidden]')) return;
        if (previewAt !== null) return previewAt * tour.durationSec;
        if (following && walker().getMode() !== 'follow') {
            shell.dispatch({ type: 'SET_VISIT_MODE', mode: 'free-walk' });
            return;
        }
        if (p.playing && listener && !pending) {
            if (now - lastPose > 32) { setPose(); lastPose = now; }
            const meter = listener.stats();
            levels = meter;
            if (p.source !== 'test-impulse') p.timeSec = Math.min(p.durationSec, meter.timeSec);
            if (!meter.playing) {
                patch({ playing: false, timeSec: p.timeSec });
                levels = { rms: 0, hz: 0 };
            }
        } else if (following && (p.source === 'silence' || p.source === 'test-impulse')) {
            p.timeSec = Math.min(p.durationSec, p.timeSec + dt);
        }
        if (now - lastMeter >= 50) {
            shell.updateClock(p, nearestStop(stops, p.timeSec / p.durationSec));
            view.setPlayback(p.timeSec, levels.rms, levels.hz);
            lastMeter = now;
        }
        return following ? tour.durationSec * p.timeSec / p.durationSec : undefined;
    }
    async function clapHere(pose = view.getCameraPose()) {
        if (!view?.model) return null;
        const ac = shell?.state?.acoustics || {};
        const sealed = ac.returnCutSealed ? ['op-return-cut'] : [];
        const clap = evaluateClapAtPose(view.model, pose, {
            sealedOpeningIds: sealed,
            sampleRate: context?.sampleRate || 48000,
        });
        view.triggerClapRipple?.(clap.pose);
        view.renderFrame?.();
        shell?.dispatch({
            type: 'SET_ACOUSTICS',
            patch: {
                metrics: clap.response.metrics,
                clapMetrics: {
                    ...clap.metrics,
                    timestamp: Date.now(),
                    roomName: shell?.state?.currentRoomName || clap.metrics.cellName || 'Active Bay',
                },
            },
        });
        try {
            if (typeof AudioContext !== 'undefined') {
                if (!context) {
                    context = new AudioContext();
                    listener = createListener(context);
                    listener.setModel(view.model);
                }
                await listener.playClap(clap.transient, clap.pose, clap.response, {
                    dry: ac.dryWet === 'dry',
                    sealed,
                });
            }
        } catch (err) {
            report(err);
        }
        return clap;
    }

    async function auditionBay(roomId = null, pose = view.getCameraPose()) {
        if (!view?.model) return null;
        const target = resolveBayAuditionTarget(view.model, currentAnalysis, pose, roomId);
        const ac = shell?.state?.acoustics || {};
        const sealed = ac.returnCutSealed ? ['op-return-cut'] : [];
        const active = ++ticket;
        pending = true;
        shell?.dispatch({
            type: 'SET_ACOUSTICS',
            patch: {
                auditionBay: {
                    roomId: target.roomId,
                    roomName: target.roomName,
                    sectionId: target.sectionId,
                    sectionLabel: target.sectionLabel,
                    startSec: target.startSec,
                    endSec: target.endSec,
                },
                ...(target.response?.metrics ? { metrics: target.response.metrics } : {}),
            },
        });
        try {
            if (typeof AudioContext !== 'undefined' && shell?.state?.playback?.source !== 'silence') {
                if (!context) {
                    context = new AudioContext();
                    listener = createListener(context);
                    listener.setModel(view.model);
                }
                let srcObj;
                let offset = 0;
                const events = currentDrive?.events || currentAnalysis?.events || null;
                if (recording) {
                    srcObj = recording;
                    offset = target.startSec;
                } else if (currentAnalysis?.source?.kind === 'BWV 846') {
                    srcObj = 'bwv-846';
                    offset = target.startSec;
                } else {
                    srcObj = synthesizeScoreExcerptBuffer(
                        events,
                        target.startSec,
                        target.endSec,
                        Math.min(48000, context.sampleRate || 24000),
                    );
                    offset = 0;
                }
                await listener.playExcerpt(
                    srcObj,
                    offset,
                    target.durationSec,
                    target.pose,
                    target.response,
                    { dry: ac.dryWet === 'dry', sealed },
                );
                if (active === ticket && listener.stats().playing) patch({ playing: true });
            }
        } catch (err) {
            if (active === ticket) {
                patch({ playing: false });
                report(err);
            }
        } finally {
            if (active === ticket) pending = false;
        }
        return target;
    }

    return { load, frame, change, preview, seek, selectMode, halt, setPose, clapHere, auditionBay,
        stats: () => listener?.stats() ?? { playing: false, rms: 0, backend: 'idle' },
        dispose() { halt(); listener?.dispose(); context?.close().catch(() => {}); },
    };
}
