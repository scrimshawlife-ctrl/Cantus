# Room panels and York listener height

This review compares `757c5b3` with `b65d9c3` on `maintenance/cantus-quality`. The [earlier verification](Quality.md) covers the work leading to this baseline. The application runs locally. No change was made to its acoustic model, geometry, saved data, public exports, package versions or deployment.

## What changed for listeners

In York, Centre and survey microphone R02 share a floor location. Centre is 1.6 m high and R02 is 1.2 m high. The old selector ignored height. A user listening at Centre could read R02 in the microphone list even though the acoustic calculation was running 0.4 m higher. After choosing R02 the station selector still displayed Centre.

The first run of `node --test live/tests/york-panel.test.mjs` against the old renderer produced this failure.

~~~text
AssertionError [ERR_ASSERTION]: Centre is above R02
1 !== -1
~~~

These are the observed values of the two selectors and the listener height in the running app. The value −1 marks an inactive selector. Both lists number their first entry zero.

| Action | Old station / microphone | Fixed station / microphone | Height in both versions |
| --- | --- | --- | ---: |
| Select Centre | 1 / 1 | 1 / −1 | 1.6 m |
| Select R02 | 1 / 1 | −1 / 1 | 1.2 m |
| Return to Centre | 1 / 1 | 1 / −1 | 1.6 m |

`008c945` checks X, Y and Z, marks a selected microphone by name and height in the station list and refreshes the drawer after the move. The test checks all eleven survey locations and offsets of ±0.4 m. Exact microphone selections are checked in both Explore and Acoustics. The browser test also exercises the round trip above. The correction affects labels and selection, leaving the receiver coordinates unchanged.

## How the refactor was checked

Six tests in `live/tests/panels.test.mjs` passed against the starting source before restructuring. They cover all twelve rooms, editable controls, survey and fitted data, S1 and S2 navigation, microphone permissions, signed differences, outdoor search and saved comparisons. They were committed in `75dcb4f`.

The initial review deferred this change because it lacked a way to compare all the panels. Two local alternatives now had the same 29 focused tests, a render comparison and a browser comparison. Both passed. The single-file version had 980 lines and a highest function decision count of 17. The four-file trial totaled 994 lines with a maximum of 19. We chose the latter so that a survey citation, a listener control and a shared form element each have a clear owner. The largest resulting module is 403 lines. Both trial directories were removed. No tracked file, package, test or public export was deleted.

`b65d9c3` retains the existing interface exports and only constructs station lists where needed. The four finished modules have 995 physical lines against 879 in the original file. Aggregate file decision counts rose from 150 to 157 including module entry points. The change reduces how much logic a developer needs to follow in a single function. It adds 997 bytes to the offline document.

| Check | Observation |
| --- | --- |
| Rendered markup and metrics | 76 configurations, 1,241 strings. Of these, 38 changed between the original and the York correction, all in York reference mode. Both trials and the final refactor matched the corrected snapshot exactly. |
| Browser panel titles and HTML | 95 available room and panel combinations at each of 1,366 and 390 px. York has no separate survey drawer. Across 190 comparisons there were zero changes and no horizontal drawer overflow. |
| Screenshots | The Pantheon and Epidaurus survey views matched byte for byte at both widths before and after the refactor. York captures separately document the intended selector changes. |
| Full architecture run | `{"errors":[],"layout":[],"axes":[]}`. This includes verifying that clearing Rome's historical fit changes the 4 kHz calculation. |
| Offline import run | MusicXML, MXL, WAV, project reload, 13 export packages, PDF, PNG, JPEG, WebP, batch edits, mobile layout, recovery, cancellation, GLB and drawing checks passed. |
| Release HTML | In Chromium 141 and 151 the offline document opened without the QA bridge. The initial checks passed for the York round trip, the finite map with 228 Epidaurus seats and applying and clearing the historical profile in Rome. |

### Extra Rome assertion

After those smoke checks I added a separate expectation that a local **Fit absorption to decay** button would appear after clearing the Pantheon spectrum. Both browsers confirmed that the historical label and **Clear fit** control disappeared. Both then failed the extra assertion in the temporary harness at line 20. I stopped that check without a third run.

~~~text
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
0 !== 1
~~~

The historical spectrum and a measurement for the listener position are different sources. The initial and final renderers both require a measurement to offer local fitting. Inspecting the actual configuration returned `{"room":"rome","mode":"reference","probe":0,"profile":"spectrum","matchedRecord":null}`. No local measurement had been imported. The extra check expected a control that should be absent. Both failures and the harness are retained in the evidence. The application and repository tests were left unchanged in response.

## Baseline and result

Windows, Node 26.13.1, npm 11.20.0, CPython 3.13.13, Ruff 0.17.7 and Playwright 1.56.1. The first unmodified build took 1,107 ms. The initial Node and Python runs took 5,336 ms and 3,631 ms. The table uses three subsequent paired wall-clock samples with the starting version alternating. Each sample includes command launch. All 18 commands succeeded. The timing variation precludes a speed claim.

| Measure | Starting version | Final code |
| --- | ---: | ---: |
| Build times → median, ms | 3,419 / 1,061 / 1,044 → 1,061 | 1,135 / 1,114 / 2,432 → 1,135 |
| Node times → median, ms | 6,593 / 5,974 / 6,717 → 6,593 | 5,915 / 6,071 / 6,597 → 6,071 |
| Python times → median, ms | 4,513 / 4,252 / 7,255 → 4,513 | 4,219 / 3,878 / 4,039 → 4,039 |
| Passed Node / Python | 130 / 13 | 137 / 13 |
| Failed / skipped in repository suites | 0 / 0 | 0 / 0 |
| Node line / branch / function coverage | 49.66 / 92.59 / 84.76% | 52.94 / 92.76 / 86.37% |
| Python statement coverage | 44% | 44% |
| Ruff errors / formatting mismatches | 0 / 0 | 0 / 0 |
| One-off ESLint diagnostics / static import cycles | 2 / 0 | 2 / 0 |
| Project type checker | None configured | None configured |
| Direct npm packages / locked entries excluding root | 5 / 45 | 5 / 45 |
| Python test dependency pins | 2 | 2 |
| HTML size in bytes | 3,828,104 | 3,829,101 |
| Tracked code files / bytes | 134 / 1,365,774 | 139 / 1,375,217 |
| Physical lines / estimated non-comment lines | 33,711 / 32,686 | 34,037 / 32,970 |
| `details` lines / decision count | 472 / 77 | 23 / 10 |
| Maximum function decision count in panel code | 77 | 19 |

The largest files remain `live/mesh.mjs` (1,476 lines), `live/survey-report.mjs` (1,182) and `live/audio.mjs` (1,059). The highest remaining function count is 58 in `live/maker/heads.mjs`. The [original method](Quality.md#hotspots-and-deletion-review) holds churn history fixed through `53d9878`. The former interface scored 9 × 150 = 1,350. The extracted files have no history in that window, so comparing their churn scores would mislead. Of the 284 added non-comment lines, 196 are tests and browser checks.

The earlier dependency audit reported four outdated direct npm packages, one outdated Python package and zero reported advisories. This is the same locked dependency set. No new registry query was made during this continuation. The two existing JS diagnostics are intentional rest exclusions in `patras-check.mjs` and `york-check.mjs`. Ruff, formatting checks and the local secret scan found no new issues. The duplicate scan found no exact clone in 111 matched JS files. Coverage measures the unit processes only. It excludes browser, worker, Blender and desktop UI execution.

## Reproduction

From the repository root with the [developer prerequisites](../Developer.md) installed, set `CANTUS_FIELD_BENCH` to `1` and `CANTUS_CHROME` to the selected Chromium executable. The install used the cached lockfile packages. The same build, both suites, Ruff and format checks ran on isolated copies of the staged source before commits.

~~~sh
npm ci --ignore-scripts
npm run build
node --test live/tests/york-panel.test.mjs live/tests/panels.test.mjs
npm test
python -m unittest discover -s tests -v
python -m ruff check .
python -m ruff format --check .
npm run verify:architecture
npm run verify:imports
~~~

Use the [unit coverage commands](../Developer.md#check-reader-and-room-changes) for the reported coverage scope. The evidence archive contains the comparison scripts, raw measurements, before and after hashes and screenshots. The standalone HTML SHA-256 is `a606b7ed46f2def086860446a432c6a4f3a7e6f29debbfb80c7411396eeaec48`. The staged build and working checkout produced identical documents.

The measurements apply to this Windows machine. No hosted CI, physical device, macOS or Linux run was performed in this continuation. The receipt of identical markup is evidence about the interface. Independent validation of acoustic response and surface geometry remains separate. See the [remaining work and reasons](../Quality.md#defer-with-reasons).
