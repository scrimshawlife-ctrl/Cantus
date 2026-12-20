// @ts-check
import { spectrum } from './plate.mjs';
import { noteHz, timed } from './input.mjs';
// Diatonic step at the middle line, with C0 as step zero.
export const centers = { treble: 34, bass: 22, alto: 28, tenor: 26 };
const sharpOrder = [3, 0, 4, 1, 5, 2, 6];

export function pitch(row, note, carried) {
    const degree = centers[row.clef] + note.step;
    const i = degree % 7;
    const alter =
        note.accidental ??
        carried ??
        ((row.key > 0 ? sharpOrder.slice(0, row.key) : sharpOrder.slice(7 + row.key)).includes(i)
            ? Math.sign(row.key)
            : 0);
    const octave = Math.floor(degree / 7);
    const midi = 12 * (octave + 1) + [0, 2, 4, 5, 7, 9, 11][i] + alter;
    return {
        name: 'CDEFGAB'[i] + (alter > 0 ? '♯' : alter < 0 ? '♭' : '') + octave,
        hz: noteHz(midi),
    };
}

export function readings(row) {
    const events = [];
    let bar = 0;
    const carried = new Map();
    const bars = Array.isArray(row.bars) ? row.bars : [];
    for (const note of row.notes.slice().sort((a, b) => a.x - b.x)) {
        while (bar < bars.length && note.x >= bars[bar]) {
            carried.clear();
            bar++;
        }
        const p = pitch(row, note, carried.get(note.step));
        if (note.accidental != null) carried.set(note.step, note.accidental);
        events.push({ note, ...p });
    }
    return events;
}

function measureBounds(bars, x) {
    let lo = -Infinity;
    let hi = Infinity;
    for (const b of bars || []) {
        if (b <= x) lo = Math.max(lo, b);
        else if (b > x) {
            hi = Math.min(hi, b);
            break;
        }
    }
    return [lo, hi];
}

export function printedDrive(pages) {
    const events = [];
    let seconds = 0,
        uncertain = 0,
        staves = 0,
        systems = 0;
    const skipped = [],
        small = pages
            .filter((p) => p.enabled !== false && p.lowResolution && p.rows.length)
            .map((p) => p.number);
    for (const page of pages) {
        if (page.enabled === false) {
            skipped.push(page.number);
            continue;
        }
        /** @type {Array<Array<{ rowIndex: number, row: any }>>} */
        const systemRows = [];
        let any = false;
        for (const [rowIndex, row] of page.rows.entries()) {
            if (!row.joined || systemRows.length === 0) systemRows.push([]);
            const rowRests = Array.isArray(row.rests) ? row.rests : [];
            if (!row.enabled || (!row.notes.length && !rowRests.length)) continue;
            staves++;
            any = true;
            systemRows.at(-1).push({ rowIndex, row });
        }
        if (!any) skipped.push(page.number);
        for (const activeRows of systemRows) {
            if (!activeRows.length) continue;
            const group = [];
            for (const { rowIndex, row } of activeRows) {
                for (const { note, hz } of readings(row)) {
                    if (note.uncertain || (row.weakClef && !note.checked)) uncertain++;
                    group.push({
                        x: note.x,
                        gap: row.gap,
                        hz,
                        beats: note.beats,
                        voice: 'staff-' + rowIndex,
                        rest: false,
                    });
                }
                const rowRests = Array.isArray(row.rests) ? row.rests : [];
                for (const rest of rowRests) {
                    if (rest.kind === 'whole' && activeRows.length > 1) {
                        const [lo, hi] = measureBounds(row.bars, rest.x);
                        const covered = activeRows.some(
                            (other) =>
                                other.row !== row &&
                                other.row.notes.some((n) => n.x >= lo && n.x < hi),
                        );
                        if (covered) continue;
                    }
                    group.push({
                        x: rest.x,
                        gap: row.gap,
                        hz: null,
                        beats: rest.beats,
                        voice: 'staff-' + rowIndex,
                        rest: true,
                    });
                }
            }
            if (!group.length) continue;
            systems++;
            const columns = [];
            for (const q of group.sort((a, b) => a.x - b.x)) {
                if (!columns.length || q.x - columns.at(-1)[0].x > 0.65 * q.gap) columns.push([]);
                columns.at(-1).push(q);
            }
            let end = seconds;
            for (const chord of columns) {
                let advance = Infinity;
                for (const item of chord) {
                    const duration = item.beats * 0.5;
                    if (!item.rest) {
                        events.push({
                            hz: item.hz,
                            voice: item.voice,
                            start: seconds,
                            end: seconds + duration,
                            power: 1,
                        });
                    }
                    end = Math.max(end, seconds + duration);
                    advance = Math.min(advance, duration);
                }
                seconds += advance;
            }
            seconds = end;
        }
    }
    if (!events.length) throw Error('Keep at least one note on an enabled staff.');
    const result = spectrum(
        'Printed score',
        seconds,
        timed(events, seconds),
        `${events.length} ${events.length === 1 ? 'note' : 'notes'} · ${staves} ${staves === 1 ? 'staff' : 'staves'} · ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}. ${uncertain} flagged. ${skipped.length ? 'Skipped ' + (skipped.length === 1 ? 'page ' : 'pages ') + skipped.join(', ') + '. ' : ''}${small.length ? 'Low resolution on page ' + small.join(', ') + '. Try a larger image. ' : ''}Check the notes and clefs. Rhythm is estimated at 120 BPM.`,
    );
    result.scan = {
        pages: pages.length,
        skipped,
        small,
        staves,
        systems,
        notes: events.length,
        uncertain,
        tempoAssumption: 120,
    };
    return Object.defineProperty(result, 'events', { value: events });
}
