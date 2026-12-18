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
    for (const note of row.notes.slice().sort((a, b) => a.x - b.x)) {
        while (bar < row.bars.length && note.x >= row.bars[bar]) {
            carried.clear();
            bar++;
        }
        const p = pitch(row, note, carried.get(note.step));
        if (note.accidental != null) carried.set(note.step, note.accidental);
        events.push({ note, ...p });
    }
    return events;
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
        const groups = [];
        let any = false;
        for (const [rowIndex, row] of page.rows.entries()) {
            if (!row.joined || groups.length === 0) groups.push([]);
            if (!row.enabled || !row.notes.length) continue;
            staves++;
            any = true;
            for (const { note, hz } of readings(row)) {
                if (note.uncertain || (row.weakClef && !note.checked)) uncertain++;
                groups.at(-1).push({ x: note.x, gap: row.gap, hz, beats: note.beats, voice: 'staff-' + rowIndex });
            }
        }
        if (!any) skipped.push(page.number);
        for (const group of groups) {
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
                for (const note of chord) {
                    const duration = note.beats * 0.5;
                    events.push({ hz: note.hz, voice: note.voice, start: seconds, end: seconds + duration, power: 1 });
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
