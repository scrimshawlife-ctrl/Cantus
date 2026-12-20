// @ts-check
// Offline ?pilot evaluation harness for the N = 10 human study protocol.
// Zero network requests (strictly compatible with connect-src 'none').
// Exports a single anonymized local `pilot-session.json` Blob download.

export const PILOT_SESSION_SCHEMA = 'cantus/pilot-session/1';
export const DEFAULT_PILOT_SEED = 20300401;

const BLIND_PAIR_TEMPLATES = Object.freeze([
    {
        id: 'pair-form-return',
        prompt: 'Which building reflects a musical piece that returns to its opening theme?',
        musicalCue: 'Theme A returns identically after contrasting Episode B (ternary return)',
        matchLabel: 'Returning Court with sealed return cut & paired cloister bays',
        foilLabel: 'Unlooped linear through-hall with no return threshold',
    },
    {
        id: 'pair-register-height',
        prompt: 'Which chamber matches a passage moving sharply into a high treble register?',
        musicalCue: 'Sustained upper-register soprano line above sparse pedal bass',
        matchLabel: 'Raised clerestory lantern bay with slender vertical light slits',
        foilLabel: 'Low heavy-plinth crypt bay with compressed soffit',
    },
    {
        id: 'pair-rhythm-battens',
        prompt: 'Which bay wall reflects syncopated rapid rhythmic onsets?',
        musicalCue: 'Dense irregular rhythmic impulses with short inter-onset intervals',
        matchLabel: 'Clustered asymmetric timber battens and staggered daylight slits',
        foilLabel: 'Uniform wide-spaced ashlar bays with constant module',
    },
    {
        id: 'pair-silence-cut',
        prompt: 'Which space responds directly to a sustained musical silence / rest?',
        musicalCue: 'Extended full-ensemble pause before final cadential resolution',
        matchLabel: 'Open sky-cut threshold vestibule framing quiet daylight',
        foilLabel: 'Closed opaque reverberant chamber with continuous timber baffles',
    },
    {
        id: 'pair-tension-cadence',
        prompt: 'Which portal reflects high harmonic tension resolving to a tonic cadence?',
        musicalCue: 'Peak Spiral Array tensile strain followed by V7 -> I cloud momentum',
        matchLabel: 'Compressed deep-reveal portal opening into a wide sunlit resting bay',
        foilLabel: 'Flat unarticulated doorway connecting two identical volumes',
    },
    {
        id: 'pair-timbre-slats',
        prompt: 'Which surface finish aligns with a bright, harmonically rich timbre?',
        musicalCue: 'Elevated spectral centroid across sustained mid-high ensemble chords',
        matchLabel: 'More open acoustic timber slats and brighter reflective plaster',
        foilLabel: 'Deeply damped heavy earth-absorptive enclosure',
    },
]);

/**
 * Deterministic mulberry32 PRNG.
 * @param {number} seed
 */
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Generates 5 deterministic, shuffled blind A/B pairs for Task 2.
 * @param {number} [seed]
 */
export function buildBlindPairs(seed = DEFAULT_PILOT_SEED) {
    const rng = mulberry32(seed);
    const pool = BLIND_PAIR_TEMPLATES.slice();
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = pool[i];
        pool[i] = pool[j];
        pool[j] = tmp;
    }
    return pool.slice(0, 5).map((tpl, index) => {
        const correctIsA = rng() < 0.5;
        return {
            index,
            pairId: tpl.id,
            prompt: tpl.prompt,
            musicalCue: tpl.musicalCue,
            optionA: correctIsA ? tpl.matchLabel : tpl.foilLabel,
            optionB: correctIsA ? tpl.foilLabel : tpl.matchLabel,
            correctSide: /** @type {'A' | 'B'} */ (correctIsA ? 'A' : 'B'),
            presentedAtMs: /** @type {number | null} */ (null),
            answeredAtMs: /** @type {number | null} */ (null),
            reactionMs: /** @type {number | null} */ (null),
            chosenSide: /** @type {'A' | 'B' | null} */ (null),
            correct: /** @type {boolean | null} */ (null),
        };
    });
}

/**
 * Creates a fresh offline pilot study session state (strictly anonymized, zero PII).
 * @param {{ seed?: number, nowMs?: number, sessionId?: string }} [options]
 */
export function createPilotSession(options = {}) {
    const seed = Number.isFinite(options.seed) ? Number(options.seed) : DEFAULT_PILOT_SEED;
    const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
    const rng = mulberry32(seed ^ (nowMs & 0xffff));
    const anonHex = Math.floor(rng() * 0xffffffff).toString(16).padStart(8, '0');
    const sessionId = options.sessionId || `pilot-${anonHex}`;

    return {
        schema: PILOT_SESSION_SCHEMA,
        sessionId,
        seed,
        offline: true,
        networkCalls: 0,
        createdAtMs: nowMs,
        task1: {
            startedAtMs: nowMs,
            musicUploadAtMs: /** @type {number | null} */ (null),
            walkStartAtMs: /** @type {number | null} */ (null),
            ruleToggleAtMs: /** @type {number | null} */ (null),
            timeToUploadMs: /** @type {number | null} */ (null),
            timeToWalkMs: /** @type {number | null} */ (null),
            timeToRuleToggleMs: /** @type {number | null} */ (null),
            completedFirstMinute: false,
        },
        task2: {
            activeIndex: 0,
            pairs: buildBlindPairs(seed),
            completed: false,
            correctCount: 0,
            totalPairs: 5,
            accuracy: /** @type {number | null} */ (null),
        },
    };
}

/**
 * Records a Task 1 milestone timestamp without overwriting an earlier completion.
 * @param {ReturnType<typeof createPilotSession>} session
 * @param {'music-upload' | 'walk-start' | 'rule-toggle'} eventKind
 * @param {number} [nowMs]
 */
export function recordTask1Event(session, eventKind, nowMs = Date.now()) {
    const t1 = { ...session.task1 };
    const elapsed = Math.max(0, Math.round(nowMs - t1.startedAtMs));
    if (eventKind === 'music-upload' && t1.musicUploadAtMs === null) {
        t1.musicUploadAtMs = nowMs;
        t1.timeToUploadMs = elapsed;
    } else if (eventKind === 'walk-start' && t1.walkStartAtMs === null) {
        t1.walkStartAtMs = nowMs;
        t1.timeToWalkMs = elapsed;
    } else if (eventKind === 'rule-toggle' && t1.ruleToggleAtMs === null) {
        t1.ruleToggleAtMs = nowMs;
        t1.timeToRuleToggleMs = elapsed;
    }
    t1.completedFirstMinute =
        t1.musicUploadAtMs !== null &&
        t1.walkStartAtMs !== null &&
        t1.ruleToggleAtMs !== null;
    return { ...session, task1: t1 };
}

/**
 * Marks the currently active Task 2 blind pair as presented at `nowMs`.
 * @param {ReturnType<typeof createPilotSession>} session
 * @param {number} [nowMs]
 */
export function presentActivePair(session, nowMs = Date.now()) {
    const idx = session.task2.activeIndex;
    if (idx < 0 || idx >= session.task2.pairs.length) return session;
    const pairs = session.task2.pairs.map((p, i) =>
        i === idx && p.presentedAtMs === null ? { ...p, presentedAtMs: nowMs } : p,
    );
    return { ...session, task2: { ...session.task2, pairs } };
}

/**
 * Records a participant's blind A/B response for the given pair index.
 * @param {ReturnType<typeof createPilotSession>} session
 * @param {number} pairIndex
 * @param {'A' | 'B'} choice
 * @param {number} [nowMs]
 */
export function recordTask2Answer(session, pairIndex, choice, nowMs = Date.now()) {
    if (choice !== 'A' && choice !== 'B') {
        throw Error('recordTask2Answer: choice must be "A" or "B".');
    }
    if (pairIndex < 0 || pairIndex >= session.task2.pairs.length) {
        throw Error(`recordTask2Answer: invalid pairIndex ${pairIndex}.`);
    }
    const pairs = session.task2.pairs.map((p, i) => {
        if (i !== pairIndex) return p;
        const start = p.presentedAtMs ?? session.task1.startedAtMs;
        return {
            ...p,
            presentedAtMs: start,
            answeredAtMs: nowMs,
            reactionMs: Math.max(0, Math.round(nowMs - start)),
            chosenSide: choice,
            correct: choice === p.correctSide,
        };
    });
    const answeredCount = pairs.filter((p) => p.chosenSide !== null).length;
    const correctCount = pairs.filter((p) => p.correct === true).length;
    const completed = answeredCount === pairs.length;
    const nextIdx = Math.min(pairs.length - 1, pairs.findIndex((p) => p.chosenSide === null) >= 0 ? pairs.findIndex((p) => p.chosenSide === null) : pairs.length - 1);

    return {
        ...session,
        task2: {
            ...session.task2,
            pairs,
            activeIndex: nextIdx,
            completed,
            correctCount,
            totalPairs: pairs.length,
            accuracy: completed ? Number((correctCount / pairs.length).toFixed(3)) : null,
        },
    };
}

/**
 * Serializes an anonymized, strictly local `pilot-session.json` export string.
 * @param {ReturnType<typeof createPilotSession>} session
 * @returns {string}
 */
export function exportPilotSessionJSON(session) {
    const payload = {
        schema: PILOT_SESSION_SCHEMA,
        sessionId: session.sessionId,
        seed: session.seed,
        offline: true,
        networkCalls: 0,
        exportedAtMs: Date.now(),
        task1: {
            timeToUploadMs: session.task1.timeToUploadMs,
            timeToWalkMs: session.task1.timeToWalkMs,
            timeToRuleToggleMs: session.task1.timeToRuleToggleMs,
            completedFirstMinute: session.task1.completedFirstMinute,
        },
        task2: {
            completed: session.task2.completed,
            correctCount: session.task2.correctCount,
            totalPairs: session.task2.totalPairs,
            accuracy: session.task2.accuracy,
            responses: session.task2.pairs.map((p) => ({
                pairId: p.pairId,
                correctSide: p.correctSide,
                chosenSide: p.chosenSide,
                correct: p.correct,
                reactionMs: p.reactionMs,
            })),
        },
    };
    return JSON.stringify(payload, null, 2);
}

/**
 * Returns true when `?pilot` appears in the provided search string.
 * @param {string} [search]
 */
export function isPilotMode(search = typeof location !== 'undefined' ? location.search : '') {
    try {
        return new URLSearchParams(search).has('pilot');
    } catch {
        return false;
    }
}

/**
 * Mounts the minimal, offline, zero-network `?pilot` overlay panel in the browser.
 * @param {HTMLElement} parent
 * @param {{ seed?: number, onDownload?: (json: string, filename: string) => void, onClose?: () => void }} [options]
 */
export function mountPilotHarness(parent, options = {}) {
    let session = createPilotSession({ seed: options.seed });
    session = presentActivePair(session);

    const panel = document.createElement('aside');
    panel.className = 'cx-pilot-overlay';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Cantus Offline Pilot Study');
    panel.style.cssText =
        'position:fixed;right:16px;top:64px;z-index:900;width:min(380px,calc(100% - 32px));max-height:calc(100% - 96px);overflow:auto;padding:16px;border-radius:12px;background:rgba(12,21,23,0.96);color:#f3eee2;border:1px solid rgba(232,199,134,0.45);font:13px/1.45 system-ui,sans-serif;';

    const fmtMs = (ms) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : '—');
    const esc = (s) =>
        String(s ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');

    const render = () => {
        const t1 = session.task1;
        const t2 = session.task2;
        const pair = t2.pairs[t2.activeIndex];
        panel.innerHTML = [
            '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">',
            '<strong style="font-size:14px;">Pilot Study Harness (Offline)</strong>',
            '<button type="button" data-pilot="close" style="background:none;color:#f3eee2;border:1px solid rgba(255,255,255,0.25);border-radius:6px;padding:2px 8px;cursor:pointer;">Close</button>',
            '</div>',
            `<div style="font-size:11px;opacity:0.75;margin-bottom:10px;">Session ${esc(session.sessionId)} · Seed ${session.seed} · Zero network</div>`,
            '<section style="border-top:1px solid rgba(255,255,255,0.14);padding-top:10px;margin-bottom:12px;">',
            '<div style="font-weight:600;margin-bottom:6px;">Task 1 · First-Minute Entry</div>',
            `<div style="display:grid;grid-template-columns:1fr auto;gap:4px 8px;font-size:12px;margin-bottom:8px;">
              <span>Music upload</span><span>${fmtMs(t1.timeToUploadMs)}</span>
              <span>Begin walk</span><span>${fmtMs(t1.timeToWalkMs)}</span>
              <span>Rule toggle</span><span>${fmtMs(t1.timeToRuleToggleMs)}</span>
            </div>`,
            '<div style="display:flex;flex-wrap:wrap;gap:6px;">',
            '<button type="button" data-pilot="t1:music-upload" style="padding:4px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.25);background:#1b2c30;color:#f3eee2;cursor:pointer;">Log upload</button>',
            '<button type="button" data-pilot="t1:walk-start" style="padding:4px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.25);background:#1b2c30;color:#f3eee2;cursor:pointer;">Log walk</button>',
            '<button type="button" data-pilot="t1:rule-toggle" style="padding:4px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.25);background:#1b2c30;color:#f3eee2;cursor:pointer;">Log rule toggle</button>',
            '</div></section>',
            '<section style="border-top:1px solid rgba(255,255,255,0.14);padding-top:10px;margin-bottom:12px;">',
            `<div style="font-weight:600;margin-bottom:6px;">Task 2 · Blind A/B (${t2.completed ? 'Complete' : `Pair ${t2.activeIndex + 1} / ${t2.totalPairs}`})</div>`,
            t2.completed
                ? `<div style="font-size:12px;">Score: ${t2.correctCount} / ${t2.totalPairs} (${Math.round((t2.accuracy || 0) * 100)}%)</div>`
                : `<p style="margin:0 0 6px;font-size:12px;">${esc(pair.prompt)}</p>
                   <p style="margin:0 0 8px;font-size:11px;opacity:0.8;">Cue: ${esc(pair.musicalCue)}</p>
                   <div style="display:flex;flex-direction:column;gap:6px;">
                     <button type="button" data-pilot="t2:A" style="text-align:left;padding:6px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.25);background:#1b2c30;color:#f3eee2;cursor:pointer;"><strong>A:</strong> ${esc(pair.optionA)}</button>
                     <button type="button" data-pilot="t2:B" style="text-align:left;padding:6px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.25);background:#1b2c30;color:#f3eee2;cursor:pointer;"><strong>B:</strong> ${esc(pair.optionB)}</button>
                   </div>`,
            '</section>',
            '<div style="display:flex;gap:8px;border-top:1px solid rgba(255,255,255,0.14);padding-top:10px;">',
            '<button type="button" data-pilot="export" style="flex:1;padding:6px 10px;border-radius:6px;border:none;background:#e8c786;color:#0c1517;font-weight:600;cursor:pointer;">Download pilot-session.json</button>',
            '</div>',
        ].join('');
    };

    const onClick = (e) => {
        const btn = e.target?.closest?.('[data-pilot]');
        if (!btn) return;
        const cmd = btn.dataset.pilot;
        if (cmd === 'close') {
            destroy();
            options.onClose?.();
        } else if (cmd.startsWith('t1:')) {
            session = recordTask1Event(session, /** @type {any} */ (cmd.slice(3)));
            render();
        } else if (cmd === 't2:A' || cmd === 't2:B') {
            session = recordTask2Answer(session, session.task2.activeIndex, cmd === 't2:A' ? 'A' : 'B');
            session = presentActivePair(session);
            render();
        } else if (cmd === 'export') {
            const json = exportPilotSessionJSON(session);
            if (options.onDownload) {
                options.onDownload(json, 'pilot-session.json');
            } else if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
                a.download = 'pilot-session.json';
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1500);
            }
        }
    };

    const destroy = () => {
        panel.removeEventListener('click', onClick);
        panel.remove();
    };

    panel.addEventListener('click', onClick);
    parent.appendChild(panel);
    render();

    return {
        get session() {
            return session;
        },
        recordTask1: (kind) => {
            session = recordTask1Event(session, kind);
            render();
        },
        exportJSON: () => exportPilotSessionJSON(session),
        destroy,
    };
}
