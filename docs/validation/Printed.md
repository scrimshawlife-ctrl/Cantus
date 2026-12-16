# Reading printed sheet music

**Create → Open score or recording** accepts a PDF or one or more images directly. The reader estimates the notes, then sends the result to the [same plate and building calculation](Cymatics.md) used by MusicXML. Generation is silent. Every architectural family and the separate Cymatic hall use this input.

## Review before exporting

- Start with upright, high-contrast, evenly lit pages of conventional five-line notation. Check the file order, number of pages, staff count and skipped pages. A 48-page or 120 MiB import is the maximum. Each source image is limited to 80 megapixels. The browser must decode the selected format. PNG, JPEG and WebP were exercised. BMP, JFIF and AVIF are accepted when supported. Use an unlocked PDF. Import score images and PDFs separately from audio or project files.
- Select **Review detected notes**. Each circle marks a proposed notehead. Orange means the reader found a reason to check the note or staff. Blue shows the selection. Green can still be wrong. Zoom, compare the page against the markers and use **Next flag** or select a marker. Correct the clef and key first, then pitch, accidentals and length. A checked marker records your review in the current session.
- Use **Include page** to omit advertisements or unrelated works. Use **Include this staff** for separate parts or teaching examples. Use **Align with staff above** for simultaneous staves. A blank page contributes no time. If a note is missing, choose the correct staff and use **Add note**. For a missing staff, choose **Add staff**, mark its top and bottom lines and enter notes. The manual grid follows the estimated page slope. Confirm the clef, key and accidentals yourself.
- **Rebuild design** applies the changes. **Cancel** leaves the last applied version intact. A failed or cancelled import preserves the previous design. When no notes are found, **Mark the new score manually** offers a fallback on the rendered page. Clearer scans are preferable for long works.
- **Download project** includes the model, drawings, field and Design.json. Opening that file regenerates the design from the corrected numerical spectrum. The page images and editable markings stay in memory during review. They are excluded from the download. Reopening the original score starts a fresh reading.

## Methods

[PDF.js](https://mozilla.github.io/pdf.js/examples/index.html) renders pages from a local byte array. Cantus packages its worker, JavaScript image decoders and notices into the standalone HTML. Browser image decoding handles photos. [Page ingestion](../../live/maker/score-pages.mjs) renders in sequence on a white ground with a target width of 1,900 pixels, height up to 3,200 and a nominal six-megapixel limit. Resampling cannot restore missing lines. The UI warns when an image needed more than 1.5× enlargement or a detected staff has less than eight pixels between lines.

The optical reader runs in a separate local worker. The design draws on the distinction between staff scale, geometry and notehead detection in the Audiveris documentation on [scale](https://audiveris.github.io/audiveris/_pages/explanation/steps/scale/), [grid](https://audiveris.github.io/audiveris/_pages/explanation/steps/grid/) and [head templates](https://audiveris.github.io/audiveris/_pages/explanation/steps/heads/). [Research on staff-aware recognition](https://www.mdpi.com/2076-3417/13/16/9360) also illustrates why staff position is important in camera images. Cantus uses its own deterministic implementation. No Audiveris installation or remote recognition service is involved.

1. [Staff analysis](../../live/maker/staff.mjs) thresholds against local brightness. A projection of upper ink edges estimates skew over slopes of about ±0.15. Repeated line spacings, contrast in the four spaces, continuity and local offsets support a five-line grid. Scans with weak lines can use the prevailing interline spacing on that page. The reader follows small changes in slope across a staff. Large rotations, perspective distortion, folded pages and isolated fragments can fail.
2. [Symbol recognition](../../live/maker/heads.mjs) samples each staff at twelve pixels per space. It measures filled elliptical shapes, hollow heads, stem support, ledger strokes, dots, flags, beam thickness and clef and accidental templates. Staff-line pixels are suppressed in shape comparisons. Beam measurement includes the line crossing and requires ink outside it. Symbol masks come from the [Bravura font](https://github.com/steinbergmedia/bravura) under [SIL OFL 1.1](../../live/maker/Bravura-LICENSE.txt). The optional [generator](../../live/maker/music_masks.py) uses Pillow with Bravura.otf, SHA-256 `cdf0f893ee1fdb64b7f6713d71ee0dcfc349c0ac01429a8e451b01a9e79f5f3b`. The font is unnecessary at runtime.
3. [Pitch and time](../../live/maker/score-events.mjs) use written pitches, equal temperament and A4 at 440 Hz. The reader estimates treble, bass and alto clefs. A weak or missing clef can fall back to treble or a joined lower staff's bass clef. Review includes tenor. A page-wide vote can fill unclear key signatures. An explicit alteration carries through the same staff position to the next detected barline. Review key changes and transposing instruments.
4. Connected staves can form a system. Noteheads within 0.65 staff spaces horizontally share an onset. A column advances by its shortest estimated note. The system ends at the latest estimated release. Each note contributes the same relative power over its duration at 120 quarter notes per minute. The existing calculation aggregates these data in twelve time windows. This is an approximation of written notes. Independent rhythms, rests, repeats, ties, expressive timing, ottava signs, ornaments and instrument transpositions are not reconstructed reliably. Do not infer the duration or spectrum of a performance from this reading. Handwriting, percussion, tablature and complex page layouts are outside the tested scope.

## Checks on published scores

These are observations on the offline Windows Chromium build. Detected symbols and flags are counts before user edits. Only staves contributing detections are counted. A flag is a review aid without a calibrated probability. Counts do not measure correctness.

| Public-domain printed source | Pages | Detected staves by page | Note candidates | Flagged |
| --- | ---: | --- | ---: | ---: |
| [Foster, 1848](https://tile.loc.gov/storage-services/public/music/mussm2-sm1848-440920/mussm2-sm1848-440920.pdf) | 3 | 10, 12, 12 | 810 | 680 |
| [Bach–Gounod, Ave Maria, 1885](https://tile.loc.gov/storage-services/public/music/mussm-sm1885-20954/mussm-sm1885-20954.pdf) | 7 | 0, 11, 10, 12, 22, 0, 0 | 2,044 | 1,487 |
| [Joplin, The Easy Winners, 1901](https://www.loc.gov/item/2023864236/) | 5 | 0, 8, 10, 11, 12 | 1,593 | 494 |
| [Joplin, The Entertainer, 1902](https://www.loc.gov/item/2023864238/) | 6 | 0, 8, 10, 12, 12, 8 | 1,980 | 717 |
| [Joplin, School of Ragtime, 1908](https://www.loc.gov/item/2023864271/) | 4 | 0, 6, 9, 9 | 962 | 223 |

The Entertainer cover was skipped. A small 634-pixel-wide image of its second page recovered eight staves but only 245 proposed notes. The full PDF page produced more. Page five of Ave Maria contains a catalogue of other pieces printed in two columns. Its music was detected too. Exclude that page for a study of Ave Maria. In School of Ragtime, disable the teaching line above the playable piano parts.

### Two hand-counted staff samples

| Sample on PDF page 2 | Printed heads | Correct pitch | Correct pitch and length | Missed | Extra |
| --- | ---: | ---: | ---: | ---: | ---: |
| The Easy Winners, first treble staff, development | 21 | 21 | 20 | 0 | 0 |
| School of Ragtime, exercise 1, piano treble below the teaching line, separate check | 44 | 40 | 24 | 4 | 6 |

The first pass on The Easy Winners found all 21 pitches, with one false detection on the final barline and ten correct lengths. Beam and barline handling was revised using that staff. The second sample was annotated before reading its predictions and was held outside those changes. Its printed chords, ties and vertical teaching guides are challenging. It was checked by the developer in this session, with no second annotator. These small samples from one composer cannot establish general accuracy.

[Reference measurements](../../live/tests/print-reference.mjs) compare individual heads at the same horizontal position within 0.75 staff spaces and at most one diatonic step, using each proposal at most once. An exact pitch also requires the correct step, clef, key and no spurious accidental. Length means the printed value of that head before any tie. Reference x coordinates use page two at widths of 2,670 and 2,968 pixels with left crops of 405 and 455 pixels respectively. The test checks file hashes before applying annotations.

### Reproduce

Run `npm ci --ignore-scripts`, `npm test` and `npm run verify:scans` in a source checkout with Node 22.13 or later. Provide Chromium through Playwright or CANTUS_CHROME. The [browser check](../../live/scan-check.mjs) blocks networking and opens the QA build from disk. It checks a vector PDF, PNG, JPEG, WebP, blank and mixed pages, corrections, navigation on a narrow viewport, cancellation, malformed files, page limits, a manual fallback, a real project download, three regenerated DXF cuts and JSON reload. [Unit tests](../../live/tests/scan.test.mjs) cover line spacing, curvature, skew, clefs, filled and hollow heads, ledger lines, beam crossings, accidental carry, chords and excluded pages. The controlled symbol tests reuse the reader's glyph set. The skew and outline tests use a separate geometric target. A separate browser-printed PDF with Bravura notation yielded one A4 at 440 Hz.

For the optional staff checks download the two Library of Congress PDFs for [The Easy Winners](https://tile.loc.gov/storage-services/public/music/musihas-200033250/musihas-200033250.pdf) and [School of Ragtime](https://tile.loc.gov/storage-services/public/music/musihas-200033489/musihas-200033489.pdf). After building the QA document run `node live/scan-check.mjs path/to/winners.pdf path/to/school.pdf`. Public scans are outside the release. Browser rasterization can change individual detections.

### Example in the release

The worked example uses just the first treble staff of The Easy Winners, PDF page two. The ninth note was corrected from an eighth to a sixteenth through the review screen and the two remaining flags were checked. The 21 printed notes yielded 11 distinct frequencies and 3.25 seconds of modeled excitation. The default hall measures 24.00 m wide, 38.70 m deep and 10.58 m high. Blender 5.3 reopened the 9,510 triangles with seven materials, matching extents and zero near-zero-area faces. An independent ezdxf 1.4.3 audit found 2,127 lines in millimetres across the three cuts with no repairs. The companion A2 PDF is a print of the generated SVG. The building is a conceptual study requiring professional review for construction.
