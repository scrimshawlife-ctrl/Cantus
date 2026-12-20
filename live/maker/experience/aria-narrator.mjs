// @ts-check
// Polite ARIA spatial room narrator for Cantus.
// Announces room transitions, acoustic character (T30), daylight character (DF%),
// and musical origin ONLY when crossing into a new room/bay (debounced & deduplicated).

const ROOM_KIND_DESCRIPTIONS = Object.freeze({
    interior: 'enclosed limestone interior chamber',
    'covered-exterior': 'covered timber-and-stone colonnade gallery',
    terrace: 'open terraced limestone court',
    service: 'sheltered threshold passage',
});

/**
 * Formats a concise, deterministic screen-reader narration string for a room transition.
 * @param {any} model
 * @param {string | null} roomId
 * @param {{ metrics?: any, daylight?: any, lighting?: string }} [options]
 * @returns {string}
 */
export function formatRoomNarration(model, roomId, options = {}) {
    if (!model || !roomId) return '';
    const room = (model.rooms || []).find((r) => r.id === roomId);
    if (!room) return '';

    const name = String(room.name || roomId);
    const kindDesc = ROOM_KIND_DESCRIPTIONS[room.kind] || 'architectural bay';

    // Acoustic character (T30)
    const m = options.metrics || {};
    const t30 = Number.isFinite(m.t30Sec) ? m.t30Sec : Number.isFinite(m.t30) ? m.t30 : null;
    const acousticPart = t30 !== null ? `, T30 ${t30.toFixed(2)} s` : '';

    // Daylight character (explicit DF% when provided, else honest qualitative hint)
    const dlEntry = options.daylight?.rooms?.[roomId] ?? options.daylight?.[roomId] ?? null;
    const rawDf =
        typeof dlEntry === 'number'
            ? dlEntry
            : dlEntry?.meanDfPct ?? dlEntry?.dfPct ?? (Number.isFinite(room.daylightFactorPct) ? room.daylightFactorPct : null);
    let daylightPart = '';
    const lighting = options.lighting === 'overcast-sky' || options.lighting === 'overcast' ? 'overcast' : 'morning sunlit';
    if (Number.isFinite(rawDf)) {
        const tone = rawDf >= 40 ? 'bright' : rawDf >= 10 ? 'balanced' : 'intimate';
        daylightPart = `, ${tone} ${lighting} daylight (DF ${Math.round(rawDf)}%)`;
    } else if (room.kind === 'terrace') {
        daylightPart = `, open ${lighting} daylight`;
    } else if (room.kind === 'covered-exterior') {
        daylightPart = `, shaded ${lighting} daylight`;
    } else {
        daylightPart = `, filtered ${lighting} interior light`;
    }

    // Musical origin from provenance touching this room's sections or elements
    let originPart = '';
    const sectionIds = Array.isArray(room.sectionIds) ? room.sectionIds : [];
    const roomElementIds = new Set(
        (model.elements || []).filter((e) => e.roomId === roomId).map((e) => e.id),
    );
    const provMatch = (model.provenance || []).find(
        (p) =>
            p &&
            Array.isArray(p.elementIds) &&
            p.elementIds.some((id) => roomElementIds.has(id)),
    );
    if (sectionIds.length) {
        originPart = `, shaped by section ${sectionIds[0].replace(/^sec-/i, '').toUpperCase()}`;
    } else if (provMatch?.rule) {
        originPart = `, shaped by ${provMatch.rule} rule`;
    }

    return `Entering ${name} — ${kindDesc}${acousticPart}${daylightPart}${originPart}.`;
}

/**
 * Stateful ARIA spatial narrator controller with room-crossing deduplication,
 * debounce protection, and mute toggle. Works in both Node.js and the browser.
 * @param {{ muted?: boolean, debounceMs?: number, liveElement?: HTMLElement | null }} [options]
 */
export function createAriaNarrator(options = {}) {
    let muted = Boolean(options.muted ?? false);
    const debounceMs = Number.isFinite(options.debounceMs) ? Number(options.debounceMs) : 250;
    /** @type {string | null} */
    let lastRoomId = null;
    let lastAnnouncedAtMs = -Infinity;
    let lastText = '';
    /** @type {string[]} */
    const history = [];
    let liveElement = options.liveElement || null;

    const ensureLiveElement = (container) => {
        if (liveElement || !container || typeof document === 'undefined') return liveElement;
        const el = document.createElement('div');
        el.className = 'cx-sr-only cx-aria-narrator';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.setAttribute('aria-atomic', 'true');
        el.setAttribute('data-cx-aria-narrator', 'true');
        el.style.cssText =
            'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;';
        container.appendChild(el);
        liveElement = el;
        return el;
    };

    /**
     * Checks for a room transition and updates the polite live region if changed.
     * @param {{ model: any, roomId: string | null, metrics?: any, daylight?: any, lighting?: string, nowMs?: number }} params
     */
    const update = ({ model, roomId, metrics, daylight, lighting, nowMs = Date.now() }) => {
        if (!roomId || roomId === lastRoomId) {
            return { announced: false, text: lastText, roomId: lastRoomId };
        }
        if (nowMs - lastAnnouncedAtMs < debounceMs) {
            return { announced: false, text: lastText, roomId: lastRoomId };
        }
        lastRoomId = roomId;
        if (muted) {
            return { announced: false, text: '', roomId };
        }
        const text = formatRoomNarration(model, roomId, { metrics, daylight, lighting });
        if (!text) {
            return { announced: false, text: '', roomId };
        }
        lastAnnouncedAtMs = nowMs;
        lastText = text;
        history.push(text);
        if (history.length > 32) history.shift();
        if (liveElement) {
            liveElement.textContent = text;
        }
        return { announced: true, text, roomId };
    };

    return {
        attach(container) {
            return ensureLiveElement(container);
        },
        update,
        reset() {
            lastRoomId = null;
            lastAnnouncedAtMs = -Infinity;
            lastText = '';
            if (liveElement) liveElement.textContent = '';
        },
        isMuted: () => muted,
        setMuted(value) {
            muted = Boolean(value);
            if (muted && liveElement) liveElement.textContent = '';
            return muted;
        },
        toggleMute() {
            muted = !muted;
            if (muted && liveElement) liveElement.textContent = '';
            return muted;
        },
        getLastText: () => lastText,
        getHistory: () => history.slice(),
        destroy() {
            if (liveElement && liveElement.parentNode) {
                liveElement.parentNode.removeChild(liveElement);
            }
            liveElement = null;
        },
    };
}
