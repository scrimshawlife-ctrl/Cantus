# Direct file import and score recognition

The five published scores now produce identical musical inputs, GLBs, SVGs, three DXF views, column schedules and plate CSVs across the three Windows test engines. Native Safari still has an open verification issue. Its automated file selection returned a file size but no readable contents, even on a page containing only a file picker. The two final hosted runs stopped before checkout. Neither tested the new release on a Mac. The [native Mac run](Mac-native.md) on macOS 26.3.1 later covered Chrome, the kit, Blender and Safari 26.3.1 automation. The SafariDriver disk path was still unreadable there, while the launcher route, FileList and drop flows passed.

## Using the Mac package

Extract the full kit. From that directory run `sh "./Start Cantus Live.command"` with Python 3. In **Create**, use **Open score or recording** or drop downloaded files onto the designer. A batch of images or PDFs becomes one score in the order supplied by the browser. Check the page order and use **Review detected notes** before **Rebuild design**. Open the plate, model and sheet views, choose **Download project** and keep `Design.json`. Reopening the design restores the spectrum and geometry. Retain the source separately to review the notation again.

If Safari cannot read a local file, run `sh "./Open File in Safari.command"` and choose that file in Finder. This route passes the app and one chosen file in a single loopback response and exits. Firefox also supports direct selection of several pages. Neither route requires cloud storage.

## What Safari could read

[Apple describes the isolation of automated Safari windows](https://developer.apple.com/documentation/webkit/about-webdriver-for-safari). [WebDriver file selection](https://www.w3.org/TR/webdriver2/#element-send-keys) supplies a pathname to a file control. A person interacting with Finder uses a different mechanism. [WebKit issue 322034](https://bugs.webkit.org/show_bug.cgi?id=322034) describes related file authorization work. Its reported symptom differs from ours, so the issue does not establish the cause here.

The [control script](../../live/safari-access.mjs) used newly written 17-byte test files on a minimal local page without Cantus code. The [Intel](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49724668836/job/153176440438) and [Apple Silicon](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49724668836/job/153176440062) jobs ran installed Safari 27.2 on macOS 15.8.3. They agreed in all four locations, covering the project, temporary directory, shared folder and Downloads.

| Selection method | Result on both Macs |
| --- | --- |
| Browser-created File and a FileList populated through DataTransfer | Five readers returned the expected string on the control page. |
| SafariDriver disk path with an ordinary name | Correct size. Blob text, FileReader and worker FileReaderSync returned `NotReadableError`. Blob fetch and Response returned `TypeError`. |
| Space and number sign in the filename | SafariDriver rejected both literal and encoded paths. |
| One source included through the existing local launcher | Five inputs and their reloads produced ten matching ZIP downloads per Mac. The test provided the selected path after the dialog step. |

The [control run](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49724668836) and [companion CI](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49724668805) passed 12 jobs at local `9a167c1`, private `780c534`. They precede the recognition and drop changes. The original direct-disk failure remains visible in the [earlier Safari run](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49720895665).

[First native attempt](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49726787374) and [CI](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49726787332), then [final native attempt](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49728346462) and [CI](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49728346547), each recorded 13 failed jobs with zero steps. On the first attempt the log service returned `404 BlobNotFound`. The connector did not expose the annotations and the local GitHub CLI returned `401 Bad credentials`. The cause of the pre-start failures is unknown. Further attempts stopped at two. The final private [test commit](https://github.com/scrimshawlife-ctrl/Cantus/commit/3234381d3ae698d26d2aac081990666f022b8d86) has the same tree as local `36cf028`. The Mac handoff subsequently incorporated the verification notes. No recordings or document scans went to the branch.

The [drop handler](../../live/maker/designer.mjs) follows the [browser file drop model](https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API/File_drag_and_drop). It captures all files synchronously and keeps the page open. Drop, change and launcher inputs share validation and cancellation. If reading fails, the previous design remains available. No filesystem access was broadened. The actual Safari picker, a physical Finder drag and the final release on macOS 15, macOS 26 and Linux ARM64 remain unverified. No manual click or OS file grant is implied by a test that sets a FileList.

## Why the sheets changed

At `4d5e065`, every one of the 25 published PDF pages had different grayscale hashes in Chromium and WebKit. The [canvas specification](https://html.spec.whatwg.org/multipage/canvas.html) permits different scaling algorithms. The [PDF.js API](https://mozilla.github.io/pdf.js/api/) exposes the page operations. Cantus uses these to recognize a single unrotated page-filling scan. It disables native image decoding shortcuts in the PDF worker and samples supported RGB and RGBA scans directly. Crops, masks, overlays, rotated pages, other pixel formats and composite drawings stay with the full renderer. It uses a whole-number intermediate scale when this fits within 10 million pixels and 6,400 pixels per side.

The [sampler](../../live/maker/scan-raster.mjs) integrates covered area for reductions, composites transparency on white and uses pixel centres when enlarging. Explicit PDF interpolation requests retain linear filtering. An earlier trial of linear filtering for all enlargements produced a spurious staff on the cover of *The Entertainer*. That trial was rejected. Standalone pictures are decoded at native resolution in strips for resampling. The controlled PDF and PNG now send the same bytes to the worker. A fractional-scale vector test originally gave different Firefox edge pixels with unchanged notes. The whole-scale pass aligned the pixels too.

One pitch at MIDI 63 differed in the last floating-point digit across engines even with identical markings. Shared equal-tempered reference pitches and exact octave shifts remove that source of variation. Fractional pitches still use the general formula. No drawing format, plate equation, recognition threshold or saved schema changed.

| Score | Original Chromium candidates / flags | Original WebKit candidates / flags | Final in all three |
| --- | ---: | ---: | ---: |
| Foster | 810 / 680 | 810 / 679 | 812 / 722 |
| The Entertainer | 1,980 / 717 | 1,976 / 687 | 1,959 / 732 |
| The Easy Winners | 1,593 / 494 | 1,591 / 492 | 1,603 / 506 |
| School of Ragtime | 962 / 223 | 962 / 224 | 943 / 210 |
| Ave Maria | 2,044 / 1,487 | 2,070 / 1,470 | 2,080 / 1,470 |

The [source editions and annotated staves](Printed.md) give a separate accuracy check. On the 44-head sample, correct pitches rose from 40 to 43 and correct pitch with duration from 24 to 26. Six extra candidates remain. On the 21-head sample, pitches remained 21 and joint matches 20. The samples have a single annotator. No ground truth exists here for the other pages. The catalogue on page five of *Ave Maria* contributed one more detected staff and should be excluded for a study of the work itself. Some flag counts rose. Review chords, durations, clefs, teaching staves and extra pages. Agreement on these files cannot guarantee agreement on arbitrary fonts, scans, color profiles, photos or handwriting.

## Verification on the release

Windows tests used Chromium 151, Playwright Firefox 142.0.1 and Playwright WebKit 26.0. Installed Firefox 162 with geckodriver stopped twice during session setup with `Failed to decode response from marionette`. The separate Playwright Firefox ran all local tests. Playwright's installer stalled during extraction. The matching browser archive from its distribution URL was extracted into the test workspace. No system browser was replaced.

- The QA comparison matched the source hashes, all 32 grayscale inputs, recognition markings including flags and serialized drive data. This covers 25 PDF pages from five historical editions, four standalone JPEGs from those scans and three calibration pages. The report retains hashes and counts.
- The packaged release independently imported all five historical PDFs in each engine, opened review, displayed plate, sheet and model, downloaded each project, reopened the design and exported again. Every model, plan, section and schedule matched across the three independent imports for each score. A separate WebKit-to-Chromium restore of the 1848 and 1902 examples also matched.
- Each engine exercised file selection, a DOM FileList, a drop event and the one-use launcher with PDF, PNG, MusicXML, MXL and PCM WAV. The two DOM tests also supplied a mixed PDF and PNG with Unicode and URL punctuation in the name. Each of the 60 cases downloaded twice, checking the saved archive against the generated bytes and comparing geometry after restoration. All 120 comparisons passed. The harness now publishes completed downloads by rename to avoid a Windows `EBUSY` race. The event tests construct browser Files using calibration bytes. They do not operate Finder.
- The 347 Hz test WAV gave the expected peak in all engines. Chromium and Firefox GLBs matched. The largest WebKit difference from Chromium was 0.00191 mm per GLB coordinate and 0.002 mm in DXF numeric fields. Browser audio decoding and spectral arithmetic remain separate from printed pitch normalization. Chromium's FLAC matched the PCM model and drawings. Lossy MP3 produced a different model at the same dominant frequency. Blender desktop jobs also opened both compressed formats.
- Blender 5.3.0 checked 92 GLBs. ezdxf 1.4.3 audited 276 drawings containing 250,403 line entities, with zero repairs. Counts include repeat inputs across routes, the 13 design choices, 15 historical browser imports, two more printed checks and two compressed audio inputs. Tests also checked A2 SVG dimensions, column schedules and sections against exported geometry. These are conceptual designs. No structural engineering or construction approval is implied.
- Both distribution archives unpacked on Windows, retained the same 19 files and executable launcher modes, and passed the guide, import, export and Tk checks. The desktop smoke test also built scenes and renders from the extracted Mac kit. Chromium passed the architecture gallery and legacy browser suites, CPU preview, shader failure and loopback checks.

## Baseline and final measurements

| Measure | `4d5e065` | Final |
| --- | ---: | ---: |
| Node / Python passing | 143 / 22 | 148 / 22 |
| Build / Node / Python elapsed seconds | 2.898 / 10.398 / 9.417 | 3.695 / 8.016 / 6.148 |
| Standalone HTML bytes | 3,834,611 | 3,838,359 |
| Tracked source files / estimated code lines | 154 / 34,421 | 160 / 35,114 |
| JS lines / branches / functions covered, % | 52.48 / 92.42 / 86.26 | 51.99 / 92.49 / 86.17 |
| Python core / including launcher, % | 45 / 47 | 45 / 47 |
| Ruff issues / existing JS unused-variable findings | 0 / 2 | 0 / 2 |

Single wall-clock samples include startup and concurrent checks. Coverage includes unloaded modules and excludes browser and worker execution. New browser harnesses increase the denominator. The two existing findings remain `byBand` in `patras-check.mjs` and `tail` in `york-check.mjs`. The largest source files remain `mesh.mjs` at 1,476 lines and `survey-report.mjs` at 1,182. No dependency changes, type-check configuration changes, migrations or deletions. This verification pass ended before the Mac handoff and pull request.

## Reproduce

Run from the source checkout with the tools in [Developer setup](../Developer.md). Provide the installed Chromium executable with `CANTUS_CHROME` when necessary. Use the original published files in [the score record](Printed.md) for optional arguments to `scan-parity.mjs`. The verification archive includes the local scripts, before and after hashes, browser logs and independent read-back records.

~~~sh
npm ci --ignore-scripts
npm run build
npm test
python3 -m unittest discover -s tests -v
npm run verify:imports
npm run verify:architecture
npm run verify
npx playwright install webkit firefox
node live/scan-parity.mjs --firefox
node live/native-flow.mjs chromium
node live/native-flow.mjs gecko --file-list
node live/native-flow.mjs webkit --drop
node live/native-flow.mjs webkit --selected
~~~

On a Mac with Safari automation enabled, run `node live/safari-access.mjs` independently from `node live/native-flow.mjs safari`. Run `--selected`, `--drop` and `--file-list` separately. For the human check, open Create in Safari, choose a local score using Finder, then drag a different local file onto the designer. Verify the displayed name, page count or measured frequency, review and project download. Reopen the saved design and compare the GLB, SVG and DXF files. Record the macOS version, Safari version and specific operation if access fails.
