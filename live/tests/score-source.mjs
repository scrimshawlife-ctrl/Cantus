// First eight bars of J.S. Bach's BWV 846. Transcribe Cantus's existing
// Bach-Gesellschaft XIV (Kroll, 1866) reading into three MusicXML voices.
import { demonstrationForces } from '../audio.mjs';
export function krollExcerpt() {
    const first = demonstrationForces().slice(0, 128);
    const measure = index => {
        const events = first.slice(index * 16, index * 16 + 16);
        const note = (i, duration, voice) => {
            const key = Math.round(69 + 12 * Math.log2(events[i].hz / 440));
            const step = 'CCDDEFFGGAAB'[key % 12];
            const alter = [1,3,6,8,10].includes(key % 12) ? '<alter>1</alter>' : '';
            return '<note><pitch><step>' + step + '</step>' + alter + '<octave>' + (Math.floor(key / 12) - 1) +
                '</octave></pitch><duration>' + duration + '</duration><voice>' + voice + '</voice></note>';
        };
        const rest = (duration,voice) => '<note><rest/><duration>' + duration + '</duration><voice>' + voice + '</voice></note>';
        const back = '<backup><duration>16</duration></backup>';
        let xml = '<measure number="' + (index + 1) + '">';
        if (!index) xml += '<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><sound tempo="72"/></direction>';
        for (const i of [0,8]) xml += note(i,8,3);
        xml += back;
        for (const i of [0,8]) xml += rest(1,2) + note(i + 1,7,2);
        xml += back;
        for (const i of [0,8]) {
            xml += rest(2,1);
            for (let j = 2; j < 8; j++) xml += note(i + j,1,1);
        }
        return xml + '</measure>';
    };
    return '<score-partwise version="4.0"><work><work-title>BWV 846 · Kroll 1866</work-title></work>' +
        '<part-list><score-part id="P1"><part-name>Keyboard</part-name></score-part></part-list><part id="P1">' +
        Array.from({ length: 8 }, (_,i) => measure(i)).join('') + '</part></score-partwise>';
}
