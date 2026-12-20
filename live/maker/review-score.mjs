// @ts-check
import { readings, printedDrive } from './score-events.mjs';
import { staffAt } from './staff.mjs';
const labels = { treble: 'Treble', bass: 'Bass', alto: 'Alto', tenor: 'Tenor' };
const options = (items) =>
    items.map(([id, label]) => `<option value="${id}">${label}</option>`).join('');
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const keyName = (n) =>
    n === 0
        ? 'No sharps or flats'
        : Math.abs(n) + (n < 0 ? ' flat' : ' sharp') + (Math.abs(n) === 1 ? '' : 's');
const flagged = (row, head) => head.uncertain || (row.weakClef && !head.checked);

export function noteStatus(row, head) {
    if (head.uncertain) return 'Check note';
    if (flagged(row, head)) return 'Check clef';
    return head.checked ? 'Checked' : 'Detected';
}

function itemConfidence(row, item, isNote) {
    if (item.checked && !item.uncertain) return 1;
    let c = Number.isFinite(item.confidence)
        ? item.confidence
        : item.uncertain
          ? 0.45
          : 0.85;
    if (isNote && row.weakClef && !item.checked) c *= 0.8;
    if (row.autoKey) c *= 0.95;
    return clamp(c, 0, 1);
}

/**
 * Partition enabled staves into measures and sort them lowest-confidence first.
 * @param {any[]} pages
 */
export function triageMeasures(pages) {
    const measures = [];
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
        const page = pages[pageIndex];
        if (!page || page.enabled === false) continue;
        const rows = Array.isArray(page.rows) ? page.rows : [];
        for (let staffIndex = 0; staffIndex < rows.length; staffIndex++) {
            const row = rows[staffIndex];
            if (!row || row.enabled === false) continue;
            const bars = (Array.isArray(row.bars) ? row.bars : [])
                .slice()
                .sort((a, b) => a - b);
            const buckets = Array.from({ length: bars.length + 1 }, () => ({
                notes: [],
                rests: [],
            }));
            const barOf = (x) => {
                let idx = 0;
                while (idx < bars.length && x >= bars[idx]) idx++;
                return idx;
            };
            for (const n of row.notes || []) buckets[barOf(n.x)].notes.push(n);
            for (const r of row.rests || []) buckets[barOf(r.x)].rests.push(r);
            for (let measureIndex = 0; measureIndex < buckets.length; measureIndex++) {
                const { notes: mNotes, rests: mRests } = buckets[measureIndex];
                if (!mNotes.length && !mRests.length) continue;
                const scores = [];
                let flaggedCount = 0;
                let focusNote = null;
                let lowestNoteScore = Infinity;
                for (const n of mNotes) {
                    const s = itemConfidence(row, n, true);
                    scores.push(s);
                    if (flagged(row, n)) flaggedCount++;
                    if (s < lowestNoteScore) {
                        lowestNoteScore = s;
                        focusNote = n;
                    }
                }
                for (const r of mRests) {
                    const s = itemConfidence(row, r, false);
                    scores.push(s);
                    if (r.uncertain && !r.checked) flaggedCount++;
                }
                const minConfidence = Math.min(...scores);
                const avgConfidence = scores.reduce((a, b) => a + b, 0) / scores.length;
                const confidence = Number((0.6 * minConfidence + 0.4 * avgConfidence).toFixed(3));
                const needsReview = flaggedCount > 0 || confidence < 0.75;
                const x0 = measureIndex === 0 ? row.x0 : bars[measureIndex - 1];
                const x1 = measureIndex < bars.length ? bars[measureIndex] : row.x1;
                measures.push({
                    pageIndex,
                    pageNumber: page.number ?? pageIndex + 1,
                    staffIndex,
                    measureIndex,
                    row,
                    notes: mNotes,
                    rests: mRests,
                    focusNote,
                    x0,
                    x1,
                    confidence,
                    minConfidence: Number(minConfidence.toFixed(3)),
                    flaggedCount,
                    needsReview,
                });
            }
        }
    }
    measures.sort(
        (a, b) =>
            a.confidence - b.confidence ||
            b.flaggedCount - a.flaggedCount ||
            a.pageIndex - b.pageIndex ||
            a.staffIndex - b.staffIndex ||
            a.measureIndex - b.measureIndex,
    );
    const lowConfidenceCount = measures.filter((m) => m.needsReview).length;
    return { measures, lowConfidenceCount };
}

function markup(pages) {
    return `<div class="cs-head"><h2 id="cs-title">Review detected notes</h2><button id="cs-discard">Cancel</button><button id="cs-apply">Rebuild design</button></div>
    <div class="cs-layout"><div class="cs-work">
    <div class="cs-nav"><button id="cs-prev" aria-label="Previous page">‹</button>
    <select id="cs-page" aria-label="Page">${options(pages.map((p, i) => [i, 'Page ' + (i + 1) + ' of ' + pages.length]))}</select>
    <button id="cs-next" aria-label="Next page">›</button>
    <button id="cs-minus" aria-label="Zoom out">−</button><button id="cs-fit">Fit</button><button id="cs-plus" aria-label="Zoom in">+</button>
    </div>
    <div id="cs-scroll"><div id="cs-stage"><img id="cs-image" draggable="false" alt="Original printed score"><svg id="cs-overlay" aria-label="Detected notes"></svg></div></div>
    <div class="cs-legend"><span>○ Detected</span><span>◇ Check</span><span>◎ Selected</span><span>✓ Checked</span><button id="cs-triage" aria-pressed="false">Review Lowest-Confidence Measures <span id="cs-triage-badge" class="cs-badge">0</span></button><button id="cs-flags">Next flag</button></div>
    </div>
    <div class="cs-settings">
      <p id="cs-summary" role="status"></p>
      <div id="cs-triage-panel" hidden><div id="cs-triage-list" role="list" aria-label="Lowest-confidence measures"></div></div>
<div class="cs-inline"><label><input type="checkbox" id="cs-page-use"> Include page</label><button id="cs-new" aria-pressed="false">Add staff</button></div>
      <fieldset id="cs-settings"><legend>Staff</legend>
      <select id="cs-staff" aria-label="Staff"></select>
      <label><input type="checkbox" id="cs-enabled"> Include this staff</label>
      <label><input type="checkbox" id="cs-join"> Align with staff above</label>
      <label>Clef<select id="cs-clef">${options(Object.entries(labels))}</select></label>
      <label>Key signature<select id="cs-key">${options(Array.from({ length: 15 }, (_, i) => [i - 7, keyName(i - 7)]))}</select></label>
      <div class="cs-inline"><button id="cs-add" aria-pressed="false">Add note</button><button id="cs-remove">Remove</button></div>
      </fieldset>
      <fieldset id="cs-note"><legend>Selected note</legend>
      <output id="cs-status" aria-live="polite"></output>
      <div class="cs-inline"><button id="cs-back" aria-label="Previous note">‹</button><strong id="cs-pitch"></strong><button id="cs-forward" aria-label="Next note">›</button></div>
      <div class="cs-inline"><button id="cs-down">Step down</button><button id="cs-up">Step up</button></div>
      <label>Accidental<select id="cs-acc">${options([
          ['auto', 'Follow key and bar'],
          [-1, 'Flat'],
          [0, 'Natural'],
          [1, 'Sharp'],
      ])}</select></label>
      <label>Note length<select id="cs-beats">${options([
          [0.125, '32nd'],
          [0.25, '16th'],
          [0.375, 'Dotted 16th'],
          [0.5, 'Eighth'],
          [0.75, 'Dotted eighth'],
          [1, 'Quarter'],
          [1.5, 'Dotted quarter'],
          [2, 'Half'],
          [3, 'Dotted half'],
          [4, 'Whole'],
          [6, 'Dotted whole'],
      ])}</select></label>
      <button id="cs-confirm">Mark checked</button>
      </fieldset>
      <p>Select a marker to edit it. Choose Add note and click a missing notehead. If a whole staff is missing, choose Add staff, mark its outer lines and enter the notes. Check the clef and key.</p>
      <p>Timing follows note columns and estimated lengths at 120 BPM. Rests, repeats, ornaments, ties and separate voice rhythms can change the result.</p>
      <p id="cs-error" role="alert"></p>
    </div></div>`;
}

export function reviewScore(input, commit) {
    const pages = structuredClone(input),
        box = document.createElement('dialog');
    box.id = 'cs';
    box.setAttribute('aria-labelledby', 'cs-title');
    box.innerHTML = markup(pages);
    document.body.append(box);
    const $ = (name) => /** @type {any} */ (box.querySelector('#cs-' + name));
    const button = (name, fn) => ($(name).onclick = fn);
    const change = (name, fn) => ($(name).onchange = (e) => fn(e.target));
    const url = pages.map((p) => URL.createObjectURL(p.preview));
    let page,
        staff,
        note,
        pageIndex,
        zoom = 1,
        adding = false,
        placing = false,
        triageOnly = false,
        activeMeasure = null,
        top = null;
    const screenY = (x, y) => y + page.slope * (x - page.width / 2);
    const local = (x, y) => y - page.slope * (x - page.width / 2);
    const selected = (row, head) => staff === row && note === head;

    function markers() {
        const svg = $('overlay');
        let s =
            top === null
                ? ''
                : `<line x1="0" x2="${page.width}" y1="${screenY(0, top)}" y2="${screenY(page.width, top)}" stroke="#254cdb" stroke-width="2"/>`;
        for (const [i, row] of page.rows.entries()) {
            if (row === staff && page.enabled !== false) {
                const start = row.x0,
                    end = row.x1,
                    y = screenY(start, row.mid),
                    v = screenY(end, row.mid),
                    r = row.gap * 2.8;
                s += `<polygon points="${start},${y - r} ${end},${v - r} ${end},${v + r} ${start},${y + r}" fill="#0f857b" opacity=".095"/>`;
            }
            if (
                triageOnly &&
                activeMeasure &&
                activeMeasure.pageIndex === pageIndex &&
                activeMeasure.row === row &&
                page.enabled !== false
            ) {
                const mx0 = activeMeasure.x0,
                    mx1 = activeMeasure.x1,
                    my0 = screenY(mx0, row.mid),
                    my1 = screenY(mx1, row.mid),
                    mr = row.gap * 2.6;
                s += `<polygon points="${mx0},${my0 - mr} ${mx1},${my1 - mr} ${mx1},${my1 + mr} ${mx0},${my0 + mr}" fill="#e6b84d" opacity=".16"/>`;
            }
            for (const [j, h] of row.notes.entries()) {
                // Keep uncertainty visible while selected. Only the circular
                // target receives clicks, including through the extra glyphs.
                const sel = selected(row, h);
                const check = flagged(row, h);
                const enabled = row.enabled && page.enabled !== false;
                const status = enabled ? noteStatus(row, h) : 'Excluded';
                const color = !enabled ? '#686e70' : check ? '#a54408' : '#1d6b62';
                s += `<g transform="translate(${h.x} ${screenY(h.x, h.y)}) scale(${row.gap})" stroke="${color}">
                    <title>Staff ${i + 1}, note ${j + 1} · ${status}</title>
                    <circle data-i="${i}" data-j="${j}" r=".7" fill="${color}" fill-opacity=".18" stroke-width="${check ? 0 : 0.14}"/>`;
                if (check) s += '<path pointer-events="none" d="M0 -1 L1 0 0 1 -1 0 Z" fill="none" stroke-width=".2"/>';
                else if (h.checked) s += '<path pointer-events="none" d="M.2 -.64 l.32 .32 .55 -.76" fill="none" stroke-width=".22"/>';
                if (sel) s += '<circle pointer-events="none" r="1.22" stroke="#254cdb" stroke-width=".18" fill="none"/>';
                s += '</g>';
            }
            for (const r of row.rests || []) {
                const enabled = row.enabled && page.enabled !== false;
                const color = !enabled ? '#686e70' : r.uncertain ? '#a54408' : '#1d6b62';
                s += `<g pointer-events="none" transform="translate(${r.x} ${screenY(r.x, r.y)}) scale(${row.gap})" stroke="${color}">
                    <rect x="-.55" y="-.35" width="1.1" height=".7" rx=".15" fill="${color}" fill-opacity=".16" stroke-width=".14"/>
                </g>`;
            }
        }
        svg.innerHTML = s;
        svg.style.cursor = adding || placing ? 'crosshair' : 'pointer';
    }

    function focusNote() {
        if (!note) return;
        const area = $('scroll'),
            rect = $('overlay').getBoundingClientRect();
        const x = (note.x / page.width) * rect.width,
            y = (screenY(note.x, note.y) / page.height) * rect.height;
        area.scrollTo({ left: x - area.clientWidth / 2, top: y - area.clientHeight / 2 });
    }

    function renderTriageList(triage) {
        $('triage-badge').textContent = String(triage.lowConfidenceCount);
        $('triage').setAttribute('aria-pressed', String(triageOnly));
        $('triage').disabled = !triage.measures.length;
        $('triage-panel').hidden = !triageOnly;
        if (!triageOnly) return;
        const list = $('triage-list');
        if (!triage.measures.length) {
            list.innerHTML = '<p class="cs-triage-empty">No enabled measures to review.</p>';
            return;
        }
        const items = triage.measures.slice(0, 24);
        list.innerHTML = items
            .map((m, idx) => {
                const pct = Math.round(m.confidence * 100);
                const isCurrent =
                    activeMeasure &&
                    activeMeasure.pageIndex === m.pageIndex &&
                    activeMeasure.staffIndex === m.staffIndex &&
                    activeMeasure.measureIndex === m.measureIndex;
                const flagText = m.flaggedCount
                    ? `${m.flaggedCount} flagged`
                    : m.needsReview
                      ? 'low conf'
                      : 'checked';
                return `<button type="button" role="listitem" class="cs-triage-item${m.needsReview ? ' is-low' : ''}" data-triage-idx="${idx}" aria-current="${isCurrent ? 'true' : 'false'}"><span>P${m.pageNumber} · S${m.staffIndex + 1} · M${m.measureIndex + 1}</span><span>${pct}% · ${flagText}</span></button>`;
            })
            .join('');
        for (const el of /** @type {NodeListOf<HTMLElement>} */ (
            list.querySelectorAll('[data-triage-idx]')
        )) {
            el.onclick = () => {
                const m = items[+el.dataset.triageIdx];
                if (!m) return;
                activeMeasure = m;
                show(m.pageIndex, m.row, m.focusNote || m.row.notes[0]);
            };
        }
    }

    function refresh(focus = false) {
        const rows = page.rows.filter((r) => r.enabled);
        const used = rows.flatMap((r) => r.notes);
        const pending = rows.reduce((sum, row) => sum + row.notes.filter((h) => flagged(row, h)).length, 0);
        const triage = triageMeasures(pages);
        $('page-use').checked = page.enabled !== false;
        $('new').setAttribute('aria-pressed', String(placing));
        $('new').disabled = page.enabled === false;
        $('summary').textContent =
            page.enabled === false
                ? 'This page is excluded.'
                : placing
                  ? top === null
                      ? 'Click the top line of the missing staff.'
                      : 'Click the bottom line of the same staff.'
                  : page.rows.length
                    ? `${used.length} ${used.length === 1 ? 'note' : 'notes'} included on page ${page.number}. ${pending} flagged. ${staff?.weakClef ? 'Check this clef. ' : ''}${adding ? 'Click a notehead on the chosen staff.' : ''}`
                    : 'No notes detected. Add a staff or leave the page blank to skip it.';
        $('error').textContent = '';
        $('prev').disabled = !pageIndex;
        $('next').disabled = pageIndex === pages.length - 1;
        $('settings').disabled = !staff || placing || page.enabled === false;
        $('note').disabled = !note || placing || page.enabled === false;
        $('staff').innerHTML = options(
            page.rows.map((r, i) => [
                i,
                `Staff ${i + 1} · ${labels[r.clef]} · ${r.notes.length} ${r.notes.length === 1 ? 'note' : 'notes'}`,
            ]),
        );
        $('staff').value = String(page.rows.indexOf(staff));
        $('add').setAttribute('aria-pressed', String(adding));
        $('remove').disabled = !note;
        if (staff) {
            $('enabled').checked = staff.enabled;
            $('join').checked = staff.joined;
            $('join').disabled = page.rows[0] === staff;
            $('clef').value = staff.clef;
            $('key').value = String(staff.key);
        }
        $('pitch').textContent = note ? readings(staff).find((q) => q.note === note)?.name ?? '—' : '—';
        $('acc').value = note?.accidental ?? 'auto';
        $('beats').value = String(note?.beats ?? 1);
        $('status').textContent = !note ? '' : !staff.enabled || page.enabled === false ? 'Excluded' : noteStatus(staff, note);
        $('confirm').disabled = !note || !staff.enabled || !flagged(staff, note);
        renderTriageList(triage);
        markers();
        if (focus) focusNote();
    }

    function setZoom(z) {
        zoom = clamp(z, 1, 4);
        $('stage').style.width = zoom * 100 + '%';
        $('minus').disabled = zoom === 1;
        $('plus').disabled = zoom === 4;
        if (zoom > 1) focusNote();
    }

    function show(i, row = undefined, head = undefined) {
        placing = false;
        top = null;
        pageIndex = i;
        page = pages[i];
        staff = row || page.rows[0];
        note = head || staff?.notes[0];
        adding = false;
        $('page').value = String(i);
        $('image').src = url[i];
        $('overlay').setAttribute('viewBox', `0 0 ${page.width} ${page.height}`);
        $('stage').style.aspectRatio = page.width + '/' + page.height;
        $('scroll').scrollTo(0, 0);
        refresh(!!head);
    }

    function advance(dir, flags = false) {
        const all = [];
        if (triageOnly && flags) {
            const { measures } = triageMeasures(pages);
            for (const m of measures) {
                for (const n of m.notes) all.push([m.pageIndex, m.row, n, m]);
            }
        } else {
            pages.forEach((p, i) => p.rows.forEach((r) => r.notes.forEach((n) => all.push([i, r, n, null]))));
        }
        const start = Math.max(0, all.findIndex((q) => q[2] === note));
        for (let j = 1; j <= all.length; j++) {
            const q = all[(start + dir * j + all.length) % all.length];
            if (!flags || (pages[q[0]].enabled !== false && q[1].enabled && flagged(q[1], q[2]))) {
                activeMeasure = q[3];
                show(q[0], q[1], q[2]);
                return;
            }
        }
        $('summary').textContent = 'No flagged notes left. Other recognition errors can still occur.';
    }

    const edit = (fn) => {
        if (!note) return;
        fn();
        note.uncertain = false;
        note.checked = true;
        refresh();
    };
    const transpose = (dir) =>
        edit(() => {
            note.step = clamp(note.step + dir, -18, 18);
            const at = staffAt(staff, note.x);
            note.y = at.y - (note.step * at.d) / 2;
        });
    button('down', () => transpose(-1));
    button('up', () => transpose(1));
    button('back', () => advance(-1));
    button('forward', () => advance(1));
    button('flags', () => advance(1, true));
    button('triage', () => {
        triageOnly = !triageOnly;
        if (triageOnly) {
            const { measures } = triageMeasures(pages);
            const first = measures[0];
            if (first) {
                activeMeasure = first;
                show(first.pageIndex, first.row, first.focusNote || first.row.notes[0]);
                return;
            }
        } else {
            activeMeasure = null;
        }
        refresh();
    });
    button('confirm', () => edit(() => {}));
    change('beats', (e) =>
        edit(() => {
            note.beats = Number(e.value);
        }),
    );
    change('acc', (e) =>
        edit(() => {
            note.accidental = e.value === 'auto' ? null : Number(e.value);
        }),
    );
    change('staff', (e) => {
        staff = page.rows[+e.value];
        note = staff.notes[0];
        adding = false;
        refresh(true);
    });
    change('page-use', (e) => {
        page.enabled = e.checked;
        placing = adding = false;
        top = null;
        refresh();
    });
    button('new', () => {
        placing = !placing;
        top = null;
        adding = false;
        refresh();
    });
    change('enabled', (e) => {
        staff.enabled = e.checked;
        refresh();
    });
    change('join', (e) => {
        staff.joined = e.checked;
        refresh();
    });
    change('clef', (e) => {
        staff.clef = e.value;
        staff.weakClef = false;
        refresh();
    });
    change('key', (e) => {
        staff.key = Number(e.value);
        refresh();
    });
    change('page', (e) => show(+e.value));
    button('prev', () => show(pageIndex - 1));
    button('next', () => show(pageIndex + 1));
    button('plus', () => setZoom(zoom + 0.5));
    button('minus', () => setZoom(zoom - 0.5));
    button('fit', () => setZoom(1));
    button('remove', () => {
        const i = staff.notes.indexOf(note);
        staff.notes.splice(i, 1);
        note = staff.notes[i] ?? staff.notes.at(-1);
        refresh();
    });
    button('add', () => {
        adding = !adding;
        refresh();
    });
    $('overlay').onclick = (e) => {
        const rect = $('overlay').getBoundingClientRect(),
            x = ((e.clientX - rect.left) * page.width) / rect.width,
            y = local(x, ((e.clientY - rect.top) * page.height) / rect.height);
        if (page.enabled === false) return;
        if (placing) {
            if (top === null) {
                top = y;
                refresh();
                return;
            }
            const gap = (y - top) / 4;
            if (gap < 2 || gap > page.height / 4) {
                $('error').textContent = 'Click below the blue guide on the fifth line.';
                return;
            }
            const mid = (top + y) / 2;
            staff = {
                x0: 0,
                x1: page.width,
                mid,
                gap,
                anchors: [
                    { x: 0, y: mid, d: gap },
                    { x: page.width, y: mid, d: gap },
                ],
                notes: [],
                rests: [],
                clef: 'treble',
                key: 0,
                bars: [],
                weakClef: true,
                enabled: true,
                joined: false,
            };
            page.rows.push(staff);
            page.rows.sort((a, b) => a.mid - b.mid);
            placing = false;
            top = null;
            note = null;
            adding = true;
            refresh();
            return;
        }
        if (adding && staff) {
            const pos = staffAt(staff, x);
            const step = Math.round((2 * (pos.y - y)) / pos.d);
            if (Math.abs(step) > 18) {
                $('error').textContent = 'Use a position closer to the selected staff.';
                return;
            }
            note = {
                x,
                y: pos.y - (step * pos.d) / 2,
                step,
                beats: 1,
                accidental: null,
                uncertain: false,
                checked: true,
            };
            staff.notes.push(note);
            staff.notes.sort((a, b) => a.x - b.x);
            adding = false;
        } else if (e.target.dataset.i !== undefined) {
            staff = page.rows[+e.target.dataset.i];
            note = staff.notes[+e.target.dataset.j];
        } else if (page.rows.length) {
            staff = page.rows.reduce((a, b) => (Math.abs(a.mid - y) < Math.abs(b.mid - y) ? a : b));
            note = staff.notes
                .slice()
                .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
        }
        refresh();
    };
    button('discard', () => box.close());
    button('apply', () => {
        try {
            const result = printedDrive(pages);
            commit(pages, result);
            box.close();
        } catch (err) {
            $('error').textContent = err.message;
        }
    });
    box.onkeydown = (e) => e.stopPropagation();
    box.onclose = () => {
        url.forEach((u) => URL.revokeObjectURL(u));
        box.remove();
    };
    const start = pages.findIndex((p) => p.rows.length);
    show(Math.max(0, start));
    box.showModal();
    setZoom(1);
    if (staff) focusNote();
}
