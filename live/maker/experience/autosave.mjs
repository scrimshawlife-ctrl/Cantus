// @ts-check
// Opt-in local autosave and reload recovery for Cantus Experience Shell.
// Never throws when localStorage is unavailable (file://, private browsing, quota limits).

export const AUTOSAVE_STORAGE_KEY = 'cantus.autosave.v1';
export const AUTOSAVE_ENABLED_KEY = 'cantus.autosave.enabled.v1';
export const AUTOSAVE_PROBE_KEY = '__cantus_autosave_probe__';
export const AUTOSAVE_VERSION = 1;

export const AUTOSAVE_UNAVAILABLE_NOTICE =
    'Local autosave is unavailable in this browser context (for example, restricted file:// storage or private mode). Your work still exports via Save ZIP.';

/**
 * Safely detect usable localStorage without ever throwing or logging errors.
 * Handles throwing getters on window.localStorage, SecurityError, and QuotaExceededError.
 * @param {any} [targetWindow]
 * @returns {{ available: boolean, storage: Storage | null, reason: string | null }}
 */
export function detectLocalStorage(targetWindow = typeof window !== 'undefined' ? window : null) {
    if (!targetWindow) {
        return { available: false, storage: null, reason: 'No browser window available.' };
    }
    let storage = null;
    try {
        storage = targetWindow.localStorage;
    } catch (err) {
        return {
            available: false,
            storage: null,
            reason: err?.message ? String(err.message) : 'localStorage access blocked.',
        };
    }
    if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function' || typeof storage.removeItem !== 'function') {
        return { available: false, storage: null, reason: 'localStorage is not supported.' };
    }
    try {
        storage.setItem(AUTOSAVE_PROBE_KEY, '1');
        const check = storage.getItem(AUTOSAVE_PROBE_KEY);
        storage.removeItem(AUTOSAVE_PROBE_KEY);
        if (check !== '1') {
            return { available: false, storage: null, reason: 'localStorage did not persist test value.' };
        }
    } catch (err) {
        return {
            available: false,
            storage: null,
            reason: err?.message ? String(err.message) : 'localStorage write failed.',
        };
    }
    return { available: true, storage, reason: null };
}

/**
 * Extract a compact JSON-serializable snapshot of the current experience state.
 * Raw audio waveforms are intentionally excluded so snapshots stay tiny and fast.
 */
export function buildAutosaveSnapshot({ state, recipe = null, plate = null, savedAt = new Date().toISOString() }) {
    const view = state?.view
        ? {
              lighting: state.view.lighting,
              representation: state.view.representation,
              environment: state.view.environment,
              diagnostic: state.view.diagnostic,
              overlay: state.view.overlay,
              quality: state.view.quality,
              eyeHeight: state.view.eyeHeight,
              levelVerticals: Boolean(state.view.levelVerticals),
              reducedMotion: Boolean(state.view.reducedMotion),
              ariaNarrationMuted: Boolean(state.view.ariaNarrationMuted),
              solarClock: state.view.solarClock ? { ...state.view.solarClock } : null,
          }
        : null;
    const pose =
        state?.pose && [state.pose.x, state.pose.y, state.pose.z].every(Number.isFinite)
            ? {
                  x: Number(state.pose.x),
                  y: Number(state.pose.y),
                  z: Number(state.pose.z),
                  yaw: Number.isFinite(state.pose.yaw) ? Number(state.pose.yaw) : 0,
                  pitch: Number.isFinite(state.pose.pitch) ? Number(state.pose.pitch) : 0,
              }
            : null;
    const cymatics = state?.cymatics
        ? {
              enabled: Boolean(state.cymatics.enabled),
              geometry: state.cymatics.geometry,
              m: state.cymatics.m,
              n: state.cymatics.n,
              parity: state.cymatics.parity,
              hz: state.cymatics.hz,
              reliefDepth: state.cymatics.reliefDepth,
              presetId: state.cymatics.presetId ?? null,
              sandEnabled: Boolean(state.cymatics.sandEnabled),
              reliefEnabled: Boolean(state.cymatics.reliefEnabled),
              alignmentEnabled: Boolean(state.cymatics.alignmentEnabled),
              faradayWater: Boolean(state.cymatics.faradayWater),
              syncAudio: Boolean(state.cymatics.syncAudio),
              jumpToSite: Boolean(state.cymatics.jumpToSite),
          }
        : null;
    return {
        version: AUTOSAVE_VERSION,
        savedAt,
        sourceTitle: String(state?.sourceTitle || 'Untitled study'),
        proposalId: String(state?.proposalId || recipe?.proposalId || 'returning-court'),
        visitMode: String(state?.visitMode || 'free-walk'),
        recipe: recipe ? structuredClone(recipe) : null,
        plate: plate ? structuredClone(plate) : null,
        pose,
        view,
        cymatics,
    };
}

/**
 * Read opt-in flag safely. Defaults to false (strictly opt-in).
 * @param {Storage | null} storage
 */
export function readAutosaveEnabled(storage) {
    if (!storage) return false;
    try {
        return storage.getItem(AUTOSAVE_ENABLED_KEY) === '1';
    } catch {
        return false;
    }
}

/**
 * Persist opt-in flag safely.
 * @param {Storage | null} storage
 * @param {boolean} enabled
 */
export function writeAutosaveEnabled(storage, enabled) {
    if (!storage) return { ok: false, error: 'Storage unavailable.' };
    try {
        if (enabled) storage.setItem(AUTOSAVE_ENABLED_KEY, '1');
        else storage.removeItem(AUTOSAVE_ENABLED_KEY);
        return { ok: true, error: null };
    } catch (err) {
        return { ok: false, error: err?.message ? String(err.message) : 'Failed to update autosave preference.' };
    }
}

/**
 * Load and minimally validate a saved snapshot from localStorage.
 * Returns null if missing, corrupt, or incompatible.
 * @param {Storage | null} storage
 */
export function loadAutosave(storage) {
    if (!storage) return null;
    try {
        const raw = storage.getItem(AUTOSAVE_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || parsed.version !== AUTOSAVE_VERSION) return null;
        if (typeof parsed.proposalId !== 'string' || !parsed.proposalId) return null;
        return parsed;
    } catch {
        return null;
    }
}

/**
 * Persist snapshot safely to localStorage.
 * @param {Storage | null} storage
 * @param {object} snapshot
 */
export function saveAutosave(storage, snapshot) {
    if (!storage) return { ok: false, error: 'Storage unavailable.' };
    try {
        storage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(snapshot));
        return { ok: true, error: null };
    } catch (err) {
        return { ok: false, error: err?.message ? String(err.message) : 'Could not save locally.' };
    }
}

/**
 * Remove all Cantus autosave keys (both snapshot and opt-in flag) cleanly.
 * @param {Storage | null} storage
 */
export function deleteAutosave(storage) {
    if (!storage) return { ok: false, error: 'Storage unavailable.' };
    try {
        storage.removeItem(AUTOSAVE_STORAGE_KEY);
        storage.removeItem(AUTOSAVE_ENABLED_KEY);
        return { ok: true, error: null };
    } catch (err) {
        return { ok: false, error: err?.message ? String(err.message) : 'Could not delete saved session.' };
    }
}

/**
 * Format savedAt ISO timestamp concisely for UI banners.
 * @param {string | null | undefined} iso
 */
export function formatAutosaveTime(iso) {
    if (!iso || typeof iso !== 'string') return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    try {
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
        return iso.slice(11, 16);
    }
}

/**
 * Initial UI autosave state object for ExperienceShell.
 */
export function createAutosaveState(probe = { available: true, reason: null }, savedSnapshot = null, enabled = false) {
    return {
        available: Boolean(probe?.available),
        reason: probe?.reason ?? null,
        enabled: Boolean(probe?.available && enabled),
        hasSaved: Boolean(savedSnapshot),
        savedAt: savedSnapshot?.savedAt ?? null,
        savedTitle: savedSnapshot?.sourceTitle ?? '',
        savedProposalId: savedSnapshot?.proposalId ?? '',
        recoveryDismissed: false,
        notice: '',
    };
}
