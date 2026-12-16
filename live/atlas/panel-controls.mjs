export const sel = (key, label, v, values) =>
    `<label class="field"><span>${label}</span><select data-key="${key}" aria-label="${label}">${values.map(([value, name, disabled]) => `<option value="${value}" ${String(v) === String(value) ? 'selected' : ''}${disabled ? ' disabled' : ''}>${name}</option>`).join('')}</select></label>`;
export const btn = (action, label, c = '') =>
    `<button data-do="${action}" class="${c}">${label}</button>`;
export const row = (...items) => '<div class="aRow">' + items.join('') + '</div>';
export const check = (key, label, value = false) =>
    `<label class="aCheck"><input type="checkbox" data-key="${key}" ${value ? 'checked' : ''}>${label}</label>`;
export const slider = (key, label, v, min, max, step, suffix = '') =>
    `<label class="aSlider"><span>${label}<output>${+v.toFixed(3)}${suffix}</output></span><input data-key="${key}" data-unit="${suffix}" type="range" min="${min}" max="${max}" step="${step}" value="${v}" aria-label="${label}"></label>`;
export const num = (n, precision = 2) =>
    Number.isFinite(n) ? (Math.abs(n) < 0.5 * 10 ** -precision ? 0 : n).toFixed(precision) : '—';
export const refs = (p) =>
    p.refs
        .map(
            ([label, url]) =>
                `<a href="${url}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`,
        )
        .join(' · ');
export const heading = (name) => '<h3>' + name + '</h3>';
export const blurb = (message) => '<p>' + message + '</p>';
export const mainButton = (name, label) => btn(name, label, 'aMain');
export const upload = (key, label, accept) =>
    `<label class="upload">${label}<input type="file" data-key="${key}" accept="${accept}"></label>`;
