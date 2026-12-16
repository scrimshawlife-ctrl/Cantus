# Maintenance verification

Compared `53d9878` with `65d4dfd` on Windows. Final documentation is separate from code. The comparison used Node 26.13.1, npm 11.20.0, CPython 3.13.13, NumPy 2.3.4, Ruff 0.17.7, Blender 5.3.0 and Playwright 1.56.1. The two Chromium builds were 151.0.7922.34 and 141.0.7390.37.

## Baseline and outcome

The unmodified checkout built, opened and passed all configured tests. The first wall-clock samples before source changes were 1.795 s for the build, 6.397 s for JavaScript and 3.194 s for Python. The comparison below uses medians of three paired runs in two source trees on the same machine, alternating which version ran first. Command launch is included. CANTUS_FIELD_BENCH was 1 throughout.

| Measure | RC10 baseline | Final code |
| --- | ---: | ---: |
| Build, median ms | 1,145 | 1,119 |
| JavaScript suite, median ms | 6,045 | 6,266 |
| Python suite, median ms | 2,180 | 4,684 |
| Node tests passed / skipped | 125 / 0 | 130 / 0 |
| unittest methods passed | 9 | 13 |
| Node line / branch / function coverage, % | 48.08 / 93.56 / 91.61 | 49.66 / 92.59 / 84.76 |
| Python statement coverage | 41% | 44% |
| Project checker statement coverage | 47% | 80% |
| Ruff errors / format mismatches | 0 / 0 | 0 / 0 |
| One-off JS lint diagnostics | 28 | 2 |
| Type checker | None configured | None configured |
| Direct npm production + dev / locked entries excluding root | 2 + 3 / 45 | 2 + 3 / 45 |
| Direct Python test dependencies | 2 | 2 |
| Outdated direct packages, npm / Python | 4 / 1 | 4 / 1 |
| Reported advisories, npm / Python | 0 / 0 | 0 / 0 |
| Offline HTML, bytes | 3,718,173 | 3,828,104 |
| Tracked code files / source bytes | 131 / 1,347,347 | 134 / 1,365,774 |
| Source lines / estimated non-comment lines | 33,276 / 32,294 | 33,711 / 32,686 |
| Runtime subset, estimated non-comment lines | 21,958 | 21,984 |
| Dedicated test directories, estimated non-comment lines | 3,274 | 3,531 |
| Static JS cycles found | 0 | 0 |

Raw paired wall times in milliseconds, in execution order within each version:

~~~text
             baseline             final
build        1220 1033 1145       1119 3106 1046
npm test     6045 5934 6071       6109 7538 6266
unittest     2180 2225 2104       6761 4123 4684
~~~

The spread does not support a speedup claim. The new Python tests generate fourteen real dimension cases plus corruption and duration fixtures. The separate Blender smoke test still takes longer. The browser importer checks now share a single QA build. The compatibility bundle accounts for 107,750 of the 109,931 extra HTML bytes. The same locked PDF.js version supplies the embedded compatibility code and its core-js notice. The final HTML SHA-256 is `d0e249cd172827387222aa5131bcfb73770f49a93bcdcd6394fb7ac90857024e` in both the working tree and an isolated staged checkout.

Coverage is for unit processes. Loading Studio in Node brings browser modules into V8's function census. Its UI and worker executions in Playwright are separate, so line coverage increased while function and branch percentages fell. Coverage.py 7.18.0 counted 556 of 1,352 statements before and 599 of 1,373 after. It does not instrument Blender or Tk.

## Hotspots and deletion review

The JS score uses non-merge commits touching the path through the fixed baseline, multiplied by one plus the file's decision nodes. Count ifs, loops, logical and ternary expressions, catch clauses and explicit switch cases in the Acorn 8.19.2 AST. Per-function counts exclude nested function bodies. The short development history limits prediction. This is an ordering tool.

| File under live/atlas | Changes | Baseline decisions including entry | Score | Final decisions including entry |
| --- | ---: | ---: | ---: | ---: |
| studio.mjs | 8 | 293 | 2,344 | 257 |
| east.mjs | 9 | 178 | 1,602 | 178 |
| interface.mjs | 9 | 150 | 1,350 | 150 |
| decay.mjs | 9 | 123 | 1,107 | 123 |
| buildings.mjs | 6 | 156 | 936 | 155 |
| outdoor.mjs | 11 | 82 | 902 | 82 |

The largest files by physical lines were `live/mesh.mjs` (1,478 → 1,476), `live/survey-report.mjs` (1,182), `live/audio.mjs` (1,059), `live/atlas/studio.mjs` (991 → 887) and `live/main.mjs` (949). Python's largest decision counts were in `engine/geometry.py` (114) and `engine/drawings.py` (94), with comprehensions counted as decisions.

**Parallel comparison.** The two trial copies ran the same 22 architecture and controller tests and a real browser restoration. Both passed. The original action handler spanned 261 lines with a decision count of 91. The single-file option reached 131 and 43, but its helpers accepted the whole mutable Studio. The chosen option reached 163 and 55. It keeps the UI effects in the controller and the study rules in pure functions accepting room data. Its two files totaled 993 lines against 992 just before extraction. The smaller single-file option was 982. Both scratch trials were removed.

The source count includes tracked MJS, PY, PYW, CSS, HTML and CMD files, counting nonblank lines without common whole-line comment prefixes. It includes test and build code. The runtime subset excludes CLI verification, capture, benchmark and test scripts. Static import checks exclude dynamic worker string references. For deletion review we also searched build scripts, CLI paths, tests, config, dynamic import sites and public exports. The only `forestBay` caller and definition were internal. The removed `rim` was module-private and unreferenced. Two namesakes have active callers and were retained.

ESLint 9.39.5 was used out of tree to inspect unused variables and private members, duplicate keys/imports, unreachable code, constant conditions, unsafe finally, switch fallthrough and self-assignment. No lint rule was relaxed. Of the original 28 diagnostics, 25 unused bindings were removed and the mic switch now has an explicit check. Two deliberate rest exclusions remain. This analyzer is a development snapshot, not a new pinned tool. jscpd 4.3.0 reported zero exact clones over the matched files at 12 lines and 100 tokens. It scanned 104 then 106 JS files and ten Python files. This is partial coverage. The duplicated seat navigation was semantic.

## Failures before fixes

| Case | Failing output excerpt | Verified behavior |
| --- | --- | --- |
| DIM | `ValueError: Missing principal dimensions`, `FAILED (failures=2, errors=6)` | Round-trip accepted at 0.500125 and adjacent scales. Corrupt labels rejected. |
| CANCEL | `actual: 'pitch.musicxml', expected: 'Laboratory force'` | Prior source and geometry survive a late completion after Close and Escape. |
| RESTORE | `+ 'section', + 'frozen'` versus `- 'walk', - 'live'` | Bad loss coefficients keep walk/live. Subsequent valid section/off restore succeeds. |
| CSV | `AssertionError: ValueError not raised`, `FAILED (failures=16)` | Corrupt intervals fail with file and location. Missing and extra rows remain rejected. |
| BAND | `Preview out of date. The drive exceeds the modal bandwidth.` | Prior reviewed source remains exportable. Invalid review stays open for correction. |
| PDF | `this[#i].getOrInsertComputed is not a function` | Chromium 141 and 151 can open the chart and read the two annotated historical PDF samples. |

The first parallel compatibility run completed its PDF measurements but failed the additional test setup with `Error: Please use browser.newContext()`. Both workers attempted a second page in a Playwright single-page context. That approach was stopped. An independent offline page in its own context passed the same checks. The standard browser installer stalled after downloading the Windows shell. The successful run used the matching Playwright CDN archive in an isolated folder. An unrecognized `--formats` option in the scratch duplication command was corrected to `--format`. Local YAML validation used js-yaml after `No module named 'yaml'` in the auxiliary interpreter.

## Commands and evidence

Use the [developer guide](../Developer.md) for coverage flags, browser setup and the opt-in timing sample. For classic Python, install with the hash-locked command in [CONTRIBUTING](../../CONTRIBUTING.md). For each code change an isolated copy of the staged index was built and ran the complete JS and Python unit suites and Ruff. Browser or Blender checks were added according to the changed path. Commits and tests are indexed in the [findings log](../Quality.md).

~~~text
npm ci --ignore-scripts --offline --no-fund --no-audit
npm run build
npm test
python cantus.py --help
python -m unittest discover -s tests -v
python -m ruff check .
python -m ruff format --check .
python tests/smoke_blender.py
npm run verify:imports
node live/atlas-browser.mjs
node live/browser.mjs
node live/verify-audio.mjs
npm run verify:finite:summary
npm run verify:risers:summary
npm audit --json
npm outdated --json --long
~~~

The npm cache was populated locally. A fresh connected checkout can omit `--offline`. Selected final output:

~~~text
Built offline Cantus · 3828104 bytes
tests 130   pass 130   fail 0   skipped 0
Ran 13 tests    OK
All checks passed!
52 files already formatted
Verified MusicXML, MXL, WAV, JSON reload and 13 same-mesh export packages.
PDF, PNG, JPEG, WebP, batch, edits, phone, recovery, cancellation, GLB, sheets and JSON passed.
No external requests or uncaught page errors.
{"errors":[],"layout":[],"axes":[]}
vault 296 plan entities, 2802 sheet entities, 40 pier locations checked
terrace 216 plan entities, 1805 sheet entities, 40 pier locations checked
Identical 10 output files
~~~

The file-URL release ran offline in Chromium 151. The same A4 calibration PDF followed by a rejected A6 score left `Outside.musicxml` active at baseline and correctly kept `Calibration.pdf` in the release. The reviewed Easy Winners study produced the same ten extracted project files byte for byte, including 9,510 triangles and cuts with 1,674, 194 and 259 lines. The two [published score checks](Printed.md) retained their 21/21 and 40/44 pitch matches. No optical accuracy change is claimed. The companion evidence archive contains sanitized logs and before/after screenshots.

The lock lists five direct npm dependencies and platform-specific optional binaries. Nine packages were installed on Windows. [npm outdated](https://docs.npmjs.com/cli/v11/commands/npm-outdated/) found newer axe-core (4.11.0 → 4.14.1), esbuild (0.25.12 → 0.28.2), Playwright (1.56.1 → 1.66.0) and Three.js (0.180.0 → 0.187.0). PDF.js 6.5.438 was current. [PyPI release metadata](https://docs.pypi.org/api/json/) showed newer NumPy (2.3.4 → 2.5.5) and current Ruff. [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/) and the two pinned Python release advisory lists reported zero matches. This snapshot is time-sensitive. No dependency version changed.

A local scan of 42 commits through the final code found zero path matches for private-key headers and common GitHub or AWS token patterns. Current tracked text was also checked for simple credential assignments. This limited check cannot rule out every secret. No credentials or external uploads were needed. Outbound package lookups used public package names and versions.

**Boundaries.** No hosted CI, Linux or macOS runtime, physical device, full Tk interaction or GPU context loss test was performed. The CLI and both Blender styles were exercised. Scientific summary checks used the committed comparisons. Long dense recomputations, archive re-digitization and endurance runs were outside this verification. No deployment, API change, schema migration, package upgrade, retuning or rewritten history occurred.
