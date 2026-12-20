import test from 'node:test';
import assert from 'node:assert/strict';
import {
    threshold,
    removeStaffLines,
    findStaffs,
    connectsStaves,
    estimateStaffLineThickness,
} from '../maker/staff.mjs';
import { analyzePage } from '../maker/heads.mjs';
import { shapes } from '../maker/symbols.mjs';
import { printedDrive } from '../maker/score-events.mjs';
import { triageMeasures } from '../maker/review-score.mjs';
import { analyzeEvents } from '../maker/analysis.mjs';
import { target } from './print-fixture.mjs';

function makeStaffPlate({ width = 950, height = 240, gap = 12, clef = 'treble' } = {}) {
    const { gray } = target({ width, height, gap, head: false });
    const ink = (x, y, val = 10) => {
        if (x >= 0 && x < width && y >= 0 && y < height) gray[y * width + x] = val;
    };
    const stamp = (name, x, y, val = 10) => {
        const [w, base, ...rows] = shapes[name];
        for (const [j, bits] of rows.entries()) {
            for (let i = 0; i < w; i++) {
                if (Math.floor(bits / 2 ** i) % 2) ink(x + i, y + j - base, val);
            }
        }
    };
    const midY = Math.round(height / 2);
    if (clef) {
        const clefY = midY + { treble: 1, bass: -1, alto: 0 }[clef] * gap;
        stamp(clef, 44, clefY);
    }
    return { gray, width, height, gap, midY, ink, stamp };
}

function drawNotehead(ink, cx, cy, gap = 12) {
    for (let dy = -6; dy <= 6; dy++) {
        for (let dx = -7; dx <= 7; dx++) {
            const u = (dx + 0.45 * dy) / (0.57 * gap);
            const v = dy / (0.48 * gap);
            if (u * u + v * v < 1) ink(cx + dx, cy + dy);
        }
    }
}

function drawStem(ink, col, yStart, yEnd) {
    const lo = Math.min(yStart, yEnd);
    const hi = Math.max(yStart, yEnd);
    for (let y = lo; y <= hi; y++) {
        ink(col, y);
        ink(col + 1, y);
    }
}

function drawBarline(ink, x, midY, gap = 12) {
    for (let y = midY - 2 * gap; y <= midY + 2 * gap; y++) {
        ink(x, y);
        ink(x + 1, y);
    }
}

test('Sauvola adaptive thresholding recovers staves and notes under severe illumination gradients and bleed-through', () => {
    const { gray, width, height, midY } = makeStaffPlate({ gap: 12 });
    const [w, base, ...rows] = shapes.black;
    const noteX = 360;
    const noteY = midY + 6; // step -1 -> A4
    for (const [j, bits] of rows.entries()) {
        for (let i = 0; i < w; i++) {
            if (Math.floor(bits / 2 ** i) % 2) gray[(noteY + j - base) * width + noteX + i] = 10;
        }
    }
    for (let y = noteY - 42; y <= noteY; y++) {
        gray[y * width + noteX + 13] = 10;
        gray[y * width + noteX + 14] = 10;
    }

    // Apply strong left-to-right curved shadow gradient (bg 248 -> 72) + faint bleed-through (212)
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            const bg = Math.round(248 - 172 * (x / width));
            const isInk = gray[idx] < 128;
            if (isInk) {
                gray[idx] = Math.max(8, Math.round(bg * 0.35));
            } else {
                // Bleed-through blotches on bright left side
                const bleed = x < 300 && (x % 37 < 8) && (y % 29 < 6) ? 210 : bg;
                gray[idx] = Math.min(bg, bleed);
            }
        }
    }

    const bin = threshold(gray, width, height);
    // Bright bleed-through must not trigger false ink in empty space
    assert.equal(bin[10 * width + 150], 0);
    // Shadowed staff line at right must be detected as ink
    assert.equal(bin[midY * width + (width - 80)], 1);

    const page = analyzePage(findStaffs(gray, width, height));
    assert.equal(page.rows.length, 1);
    assert.equal(page.rows[0].clef, 'treble');
    assert.equal(page.rows[0].notes.length, 1);
    assert.equal(page.rows[0].notes[0].step, -1);
});

test('vertical run-length filtering erases staff lines while preserving crossing noteheads, stems, beams, and slurs', () => {
    const w = 320,
        h = 120,
        gap = 12,
        midY = 60;
    const ink = new Uint8Array(w * h);
    // 5 staff lines of thickness 2 px
    for (let j = -2; j <= 2; j++) {
        const ly = midY + j * gap;
        for (let x = 20; x < w - 20; x++) {
            ink[ly * w + x] = 1;
            ink[(ly + 1) * w + x] = 1;
        }
    }
    // Crossing notehead at x=100 on middle line (y=60)
    for (let dy = -5; dy <= 5; dy++)
        for (let dx = -6; dx <= 6; dx++)
            if ((dx / 6) ** 2 + (dy / 5) ** 2 <= 1) ink[(midY + dy) * w + (100 + dx)] = 1;
    // Crossing stem at x=160
    for (let y = 24; y <= 70; y++) {
        ink[y * w + 160] = 1;
        ink[y * w + 161] = 1;
    }
    // Crossing thick beam (5 px) across line 4 (y=48)
    for (let y = 46; y <= 50; y++) for (let x = 160; x <= 210; x++) ink[y * w + x] = 1;
    // Crossing thick slur (4 px) across line 2 (y=72)
    for (let x = 230; x <= 270; x++) {
        const sy = Math.round(72 + 4 * Math.sin(((x - 230) / 40) * Math.PI));
        for (let dy = -2; dy <= 1; dy++) ink[(sy + dy) * w + x] = 1;
    }

    const staff = {
        mid: midY,
        gap,
        x0: 20,
        x1: w - 20,
        anchors: [
            { x: 20, y: midY, d: gap },
            { x: w - 20, y: midY, d: gap },
        ],
    };
    const thickness = estimateStaffLineThickness(ink, w, h, staff);
    assert.equal(thickness, 2);
    const clean = removeStaffLines(ink, w, h, [staff], thickness);

    // Empty staff line pixel must be erased
    assert.equal(clean[midY * w + 50], 0);
    // Crossing notehead, stem, beam, and slur must be preserved
    assert.equal(clean[midY * w + 100], 1);
    assert.equal(clean[midY * w + 160], 1);
    assert.equal(clean[48 * w + 185], 1);
    assert.equal(clean[72 * w + 232], 1);
});

test('lightly broken grand-staff brace (~75% continuity, gaps <= 3 px) connects staves while isolated staves stay separate', () => {
    const width = 900,
        height = 360,
        gap = 12;
    const drawTwoStaves = (brokenPattern) => {
        const gray = new Uint8Array(width * height).fill(255);
        const ink = (x, y) => {
            if (x >= 0 && x < width && y >= 0 && y < height) gray[y * width + x] = 10;
        };
        const stamp = (name, x, y) => {
            const [w, base, ...rows] = shapes[name];
            for (const [j, bits] of rows.entries())
                for (let i = 0; i < w; i++) if (Math.floor(bits / 2 ** i) % 2) ink(x + i, y + j - base);
        };
        const topMid = 90,
            botMid = 230;
        for (const mid of [topMid, botMid]) {
            for (let j = -2; j <= 2; j++) {
                const ly = mid + j * gap;
                for (let x = 40; x < width - 40; x++) {
                    ink(x, ly);
                    ink(x, ly + 1);
                }
            }
        }
        stamp('treble', 52, topMid + gap);
        stamp('bass', 52, botMid - gap);
        stamp('black', 240, topMid);
        drawStem(ink, 253, topMid - 40, topMid);
        stamp('black', 240, botMid);
        drawStem(ink, 253, botMid - 40, botMid);
        if (brokenPattern) brokenPattern(ink, topMid, botMid);
        return gray;
    };

    // ~75% continuity (3 px ink, 1 px gap, or 6 px ink, 2 px gap)
    const grayJoined = drawTwoStaves((ink, topMid, botMid) => {
        for (let y = topMid - 2 * gap; y <= botMid + 2 * gap; y++) {
            if (y % 8 < 6) {
                ink(40, y);
                ink(41, y);
            }
        }
    });
    const joinedPage = analyzePage(findStaffs(grayJoined, width, height));
    assert.equal(joinedPage.rows.length, 2);
    assert.equal(joinedPage.rows[1].joined, true);

    // Negative control: large 20 px gap in the middle -> must NOT join
    const graySeparate = drawTwoStaves((ink, topMid, botMid) => {
        for (let y = topMid - 2 * gap; y <= botMid + 2 * gap; y++) {
            if (y < 140 || y > 185) {
                ink(40, y);
                ink(41, y);
            }
        }
    });
    const separatePage = analyzePage(findStaffs(graySeparate, width, height));
    assert.equal(separatePage.rows.length, 2);
    assert.equal(separatePage.rows[1].joined, false);
    assert.equal(connectsStaves(findStaffs(graySeparate, width, height), separatePage.rows[0], separatePage.rows[1]), false);
});

test('elliptical diatonic-aware NMS preserves tight seconds and dense piano chords', () => {
    const { gray, width, height, gap, midY, ink } = makeStaffPlate({ gap: 12 });

    // 1. Tight diatonic second: F4 (step -3, left of stem) + G4 (step -2, right of stem)
    const stemX1 = 260;
    drawNotehead(ink, stemX1 - 6, midY + 18, gap); // step -3
    drawNotehead(ink, stemX1 + 7, midY + 12, gap); // step -2
    drawStem(ink, stemX1, midY - 24, midY + 18);

    // 2. Dense 4-note chord with a second: E4 (-4, left), F4 (-3, right), G4 (-2, left), B4 (0, left)
    const stemX2 = 460;
    drawNotehead(ink, stemX2 - 6, midY + 24, gap); // step -4
    drawNotehead(ink, stemX2 + 7, midY + 18, gap); // step -3
    drawNotehead(ink, stemX2 - 6, midY + 12, gap); // step -2
    drawNotehead(ink, stemX2 - 6, midY, gap);      // step 0
    drawStem(ink, stemX2, midY - 36, midY + 24);

    const page = analyzePage(findStaffs(gray, width, height));
    assert.equal(page.rows.length, 1);
    const steps = page.rows[0].notes.map((n) => n.step);
    assert.ok(steps.includes(-3) && steps.includes(-2), `Tight second missing: ${JSON.stringify(steps)}`);
    assert.equal(page.rows[0].notes.length, 6, `Expected 2 + 4 = 6 chord notes, got ${JSON.stringify(steps)}`);
});

test('multi-beam and multi-flag detection resolves 16th (0.25) and 32nd (0.125) note durations', () => {
    // A. Multi-beam 16th (2 beams) and 32nd (3 beams) including thinner 4 px beams
    for (const [beams, expectedBeats] of [
        [2, 0.25],
        [3, 0.125],
    ]) {
        const { gray, width, height, midY, ink, stamp } = makeStaffPlate({ gap: 12 });
        const x0 = 320;
        stamp('black', x0, midY + 6);
        drawStem(ink, x0 + 13, midY - 40, midY + 6);
        stamp('black', x0 + 44, midY + 6);
        drawStem(ink, x0 + 57, midY - 40, midY + 6);
        for (let b = 0; b < beams; b++) {
            for (let dy = 0; dy < 4; dy++) {
                for (let x = x0 + 13; x <= x0 + 58; x++) {
                    ink(x, midY - 40 + b * 8 + dy);
                }
            }
        }
        const page = analyzePage(findStaffs(gray, width, height));
        assert.equal(page.rows[0].notes.length, 2);
        assert.equal(page.rows[0].notes[0].beats, expectedBeats);
        assert.equal(page.rows[0].notes[1].beats, expectedBeats);
    }

    // B. Multi-flag 8th (1 flag), 16th (2 flags), 32nd (3 flags) on lone stems
    for (const [flags, expectedBeats] of [
        [1, 0.5],
        [2, 0.25],
        [3, 0.125],
    ]) {
        const { gray, width, height, midY, ink, stamp } = makeStaffPlate({ gap: 12 });
        const x0 = 360;
        stamp('black', x0, midY + 6);
        const col = x0 + 13;
        const tipY = midY - 42;
        drawStem(ink, col, tipY, midY + 6);
        for (let f = 0; f < flags; f++) {
            const fy = tipY + f * 9;
            for (let k = 0; k < 14; k++) {
                const dx = 2 + k;
                const dy = Math.round(k * 0.6);
                for (let t = 0; t < 3; t++) ink(col + dx, fy + dy + t);
            }
        }
        const page = analyzePage(findStaffs(gray, width, height));
        assert.equal(page.rows[0].notes.length, 1);
        assert.equal(
            page.rows[0].notes[0].beats,
            expectedBeats,
            `Failed for ${flags} flags: got ${page.rows[0].notes[0].beats}`,
        );
    }
});

test('quarter, eighth, sixteenth, whole, and half rests are detected and advance measure timing accurately', () => {
    const scenarios = [
        {
            kind: 'quarter',
            expectedBeats: 1,
            expectedSeconds: 1.5, // 0.5s note + 0.5s rest + 0.5s note
            drawRest: ({ midY, stamp }) => stamp('rest', 380, midY),
        },
        {
            kind: 'eighth',
            expectedBeats: 0.5,
            expectedSeconds: 1.25, // 0.5s note + 0.25s rest + 0.5s note
            drawRest: ({ midY, stamp }) => stamp('eighthRest', 380, midY),
        },
        {
            kind: 'sixteenth',
            expectedBeats: 0.25,
            expectedSeconds: 1.125, // 0.5s note + 0.125s rest + 0.5s note
            drawRest: ({ midY, stamp }) => stamp('sixteenthRest', 380, midY),
        },
        {
            kind: 'whole',
            expectedBeats: 4,
            expectedSeconds: 3.0, // 0.5s note + 2.0s rest + 0.5s note
            drawRest: ({ midY, ink }) => {
                // Bar-rest rectangle hanging below line 4 (midY - 12 .. midY - 7)
                for (let y = midY - 12; y <= midY - 7; y++)
                    for (let x = 376; x < 392; x++) ink(x, y);
            },
        },
        {
            kind: 'half',
            expectedBeats: 2,
            expectedSeconds: 2.0, // 0.5s note + 1.0s rest + 0.5s note
            drawRest: ({ midY, ink }) => {
                // Bar-rest rectangle sitting on line 3 (midY - 5 .. midY)
                for (let y = midY - 5; y <= midY; y++)
                    for (let x = 376; x < 392; x++) ink(x, y);
            },
        },
    ];

    for (const sc of scenarios) {
        const { gray, width, height, midY, ink, stamp } = makeStaffPlate({ gap: 12 });
        // Note 1 at x=240 (quarter)
        stamp('black', 240, midY + 6);
        drawStem(ink, 253, midY - 40, midY + 6);
        // Rest at x=380
        sc.drawRest({ midY, ink, stamp });
        // Barline at x=450, Note 2 at x=520 (quarter)
        drawBarline(ink, 450, midY, 12);
        stamp('black', 520, midY - 6);
        drawStem(ink, 533, midY - 50, midY - 6);

        const page = { ...analyzePage(findStaffs(gray, width, height)), number: 1 };
        assert.equal(page.rows.length, 1);
        assert.equal(page.rows[0].notes.length, 2, `${sc.kind}: expected 2 notes`);
        assert.equal(page.rows[0].rests.length, 1, `${sc.kind}: expected 1 rest, got ${JSON.stringify(page.rows[0].rests)}`);
        assert.equal(page.rows[0].rests[0].kind, sc.kind);
        assert.equal(page.rows[0].rests[0].beats, sc.expectedBeats);

        const drive = printedDrive([page]);
        assert.equal(drive.seconds, sc.expectedSeconds, `${sc.kind}: total seconds`);
        assert.equal(drive.events.length, 2);
        assert.equal(drive.events[0].start, 0);
        assert.equal(drive.events[0].end, 0.5);
        assert.equal(drive.events[1].start, sc.expectedSeconds - 0.5);
        assert.equal(drive.events[1].end, sc.expectedSeconds);

        const analysis = analyzeEvents(drive.events, drive.seconds);
        assert.ok(analysis.groups.some((g) => g.silenceRatio > 0), `${sc.kind}: expected architectural silenceRatio > 0`);
    }
});

test('polyphonic grand staff with tacit whole-bar rest on one staff does not delay active voice', () => {
    const page = {
        number: 1,
        enabled: true,
        lowResolution: false,
        rows: [
            {
                clef: 'treble',
                joined: false,
                key: 0,
                bars: [300],
                enabled: true,
                gap: 12,
                notes: [
                    { x: 120, y: 100, step: -1, beats: 2 },
                    { x: 200, y: 100, step: -1, beats: 2 },
                    { x: 360, y: 100, step: -1, beats: 2 },
                ],
                rests: [],
            },
            {
                clef: 'bass',
                joined: true,
                key: 0,
                bars: [300],
                enabled: true,
                gap: 12,
                notes: [{ x: 360, y: 200, step: 0, beats: 2 }],
                rests: [{ x: 160, y: 190, beats: 4, kind: 'whole' }],
            },
        ],
    };
    const drive = printedDrive([page]);
    assert.equal(drive.seconds, 3.0); // 2 + 2 + 2 beats = 6 beats = 3.0 s (NOT 5.0 s!)
});

test('triageMeasures sorts lowest-confidence measures first and computes badge count', () => {
    const pages = [
        {
            number: 1,
            enabled: true,
            rows: [
                {
                    x0: 0,
                    x1: 600,
                    gap: 12,
                    enabled: true,
                    weakClef: false,
                    autoKey: false,
                    bars: [200, 400],
                    notes: [
                        // M1: high confidence
                        { x: 100, y: 100, step: 0, beats: 1, uncertain: false, checked: true, confidence: 0.92 },
                        // M2: very low confidence + uncertain
                        { x: 260, y: 100, step: 1, beats: 1, uncertain: true, checked: false, confidence: 0.54 },
                        { x: 320, y: 100, step: 2, beats: 1, uncertain: true, checked: false, confidence: 0.61 },
                        // M3: moderately low confidence
                        { x: 460, y: 100, step: 0, beats: 1, uncertain: false, checked: false, confidence: 0.68 },
                    ],
                    rests: [],
                },
            ],
        },
        {
            number: 2,
            enabled: false,
            rows: [
                {
                    x0: 0,
                    x1: 300,
                    gap: 12,
                    enabled: true,
                    weakClef: true,
                    bars: [],
                    notes: [{ x: 100, y: 100, step: 0, beats: 1, uncertain: true, confidence: 0.3 }],
                    rests: [],
                },
            ],
        },
    ];

    const result = triageMeasures(pages);
    assert.equal(result.lowConfidenceCount, 2); // M2 and M3 (page 2 is disabled)
    assert.equal(result.measures.length, 3);
    assert.equal(result.measures[0].measureIndex, 1); // M2 lowest confidence first
    assert.equal(result.measures[0].flaggedCount, 2);
    assert.equal(result.measures[1].measureIndex, 2); // M3 second
    assert.equal(result.measures[2].measureIndex, 0); // M1 checked last

    // Mark M2 notes checked and verify badge count drops
    for (const n of pages[0].rows[0].notes.slice(1, 3)) {
        n.uncertain = false;
        n.checked = true;
    }
    const updated = triageMeasures(pages);
    assert.equal(updated.lowConfidenceCount, 1);
    assert.equal(updated.measures[0].measureIndex, 2);
});
