# Cantus 2030 local verification • 17 December 2026

This is the original Windows snapshot, dated in Pacific time. The source tree for local commit `d62f450` is preserved in `8150254`. The [PR #18 review and hosted checks](https://github.com/scrimshawlife-ctrl/Cantus/pull/18) cover later revisions. The original measurements and file hashes below apply only to this snapshot.

Local branch `feat/cantus-2030` starts at `c4c94a5` (2.0.0-rc.11). The tested source ends at `d62f450`. This record and the captures follow in a separate commit. No push, deployment, account change or change to existing tests or benchmark files.

| Work | Commit |
|---|---|
| [Selected study and four alternatives](artifacts/cantus-2030/selection.md) | `b4f8641` |
| Harmony, voices and score review | `6e3c020` |
| [Walkable routes and clearance](docs/validation/Walker-2030.md) | `eda118e` |
| Renderer, overlays, stills and recovery | `a10501f` |
| [Acoustic network and policy bounds](docs/validation/Bounds-2030.md) | `d69f1cb` |
| [Shared design](DESIGN.md), import, transport and listener integration | `f53cb00` |
| Library image at high zoom and palette regression | `d62f450` |

## VERIFY

[Process receipts and file hashes](artifacts/cantus-2030/commands.json) · [Before](artifacts/cantus-2030/before) · [After](artifacts/cantus-2030/after) · [Native zoom](artifacts/cantus-2030/zoom) · [Controls](artifacts/cantus-2030/controls) · [Walk](artifacts/cantus-2030/walk)

| PowerShell command | Exit | Observed result |
|---|---:|---|
| `npm.cmd run build && npm.cmd run package:web` | 0 | 5,045,063 bytes (5.045063 MB). Single file, live route and downloadable payload share a digest. |
| `npm.cmd test` | 0 | 266 tests, 265 passed, 0 failed, 1 platform skip. |
| `npm.cmd run verify:imports` | 0 | 13 same-mesh packages. Score, audio, saved project, scan formats, review, phone, recovery and cancellation passed. |
| `npm.cmd run verify:architecture` | 0 | [12 geometries](artifacts/cantus-2030/architecture.json), empty error, network, layout and axis lists. |
| `node live/verify-2030.mjs` | 0 | [11 captures](artifacts/cantus-2030/after/capture.json). Both routes at widths 320, 390, 768, 1440 and 720 at 2× density, plus an offline launch. Zero console or page errors, external requests, blocked resources, broken images, horizontal overflow or measured layout shift. |
| `node live/tests/native-zoom.mjs` | 0 | [Both pages](artifacts/cantus-2030/zoom/capture.json) at 200% via Chromium tabs API, viewport 720 × 450, scroll and client widths both 720. |
| `node live/tests/controls-2030.mjs` | 0 | [28 checks](artifacts/cantus-2030/controls/report.json), including touch travel at 320, 390 and 768 px and keyboard operation at 1440 px. |
| `node live/tests/import-replay.mjs` | 0 | [12 malformed inputs](artifacts/cantus-2030/import-replay.json) rejected. Each preserved the prior project and recovered on a valid file with the same name. |
| `node live/tests/render-paths.mjs --require-webgpu` | 0 | Native NVIDIA WebGPU at 165.00 FPS, 1280 × 720. WebGL 2 at 165.00, 164.97 and 164.95 FPS with null adapter, absent API and stalled startup. Simulated duplicate loss ended on WebGL 2 with the same display canvas. |
| `node live/tests/render-paths.mjs --software` | 0 | SwiftShader at 23.50 FPS, capped at 576 × 324. Still decoded. |
| `node live/tests/world-browser.mjs ../../work` | 0 | [7 imports, 21 station visits, 42 finite nonzero channel readings](artifacts/cantus-2030/walk/report.json). All 7 ZIP exports opened with 11 entries each. |
| `node live/check-design.mjs` | 0 | [13 local Hallmark checks](artifacts/cantus-2030/after/design.json) across 6 source files. 0 critical, 0 major, 0 minor. The rubric implements the supplied brief. No independent Hallmark tool ran. |

The [built policy](artifacts/cantus-2030/after/capture.json) has `default-src 'none'`, `connect-src 'none'` and `worker-src blob:`. SHA-256 pins the inline script. The element directive additionally allows local Blob modules for Chromium audio. The release digest below matched the offline app, both packaged copies, native zoom, screen captures, malformed imports and walk reports.

```text
89a6d539bd5d43ceec71e4e52e5fab6b2cc60f8fe2fd847ade43a8fe36d22443
```

## Generated court

Chromium 160.0.8195.19 on Windows, NVIDIA GeForce RTX 5060 Ti. Short 1440 × 900 samples count rendered frames and submitted draws. The library measured 164.99 FPS and 8 draws per active frame over 1.2001 s. The court samples below each cover 1.8001 s. The 95th percentile frame interval was 6.2 ms in all four samples.

| Court launch | Frames | FPS | Draws | Draws/frame | Late field |
|---|---:|---:|---:|---:|---|
| Preferred graphics | 291 | 161.66 | 3,503 | 12.04 | AudioWorklet |
| Forced WebGL 2 | 292 | 162.21 | 3,221 | 11.03 | AudioWorklet |
| Double-click file | 290 | 161.10 | 3,477 | 11.99 | ScriptProcessor |

Chromium refused the worklet Blob module on the file origin. The offline file used the same DSP kernel in the deprecated ScriptProcessor API. The loopback runs used AudioWorklet. [Studio Still](artifacts/cantus-2030/walk/Studio%20Still.png) averages 12 screen-space samples. [Radiance](artifacts/cantus-2030/walk/wav-native-radiance.jpg) and [relief](artifacts/cantus-2030/walk/wav-native-relief.jpg) are visual estimates. The bounds document gives their limitations and the deterministic chord features.

| Dropped file, preferred graphics | Feedback | Hall painted | ZIP bytes |
|---|---:|---:|---:|
| BWV 846, 128 events, MusicXML | 81 ms | 905 ms | 252,988 |
| Scanned page, PNG | 2 ms | 1,218 ms | 271,334 |
| Five-page scan, PDF | 4 ms | 1,917 ms | 285,399 |
| Steady broadband noise, PCM WAV | 1 ms | 1,205 ms | 275,163 |
| Shaped broadband noise, PCM WAV | 2 ms | 1,168 ms | 282,789 |

Each channel window contains 4,096 samples after limiting. Across the 42 windows, RMS ranged from 0.002349 to 0.112829 and peak magnitude reached 0.228408. The shaped WAV on the preferred path gave the following readings.

| View | Resolved room | Left RMS | Right RMS |
|---|---|---:|---:|
| [South entry](artifacts/cantus-2030/walk/wav-native-South.jpg) | Entry Vestibule & South Gallery | 0.003237 | 0.002599 |
| [North crossing](artifacts/cantus-2030/walk/wav-native-North.jpg) | North Split — Bright Court Gallery | 0.008306 | 0.006176 |
| [West lantern](artifacts/cantus-2030/walk/wav-native-West.jpg) | West Lantern Chamber | 0.032653 | 0.026863 |

All seven runs selected the same three guide stations. Only the shaped WAV generated a distinct West Lantern Chamber. The other designs resolved that station to West North Gallery. WAV tests played imported PCM. Score and scan tests used the built-in Bach reference in the imported geometry. They do not establish faithful performance of a scan. The [page review](artifacts/cantus-2030/walk/png-native-review.jpg) flagged 129 of 180 detections. PDF review flagged 380 of 579 detections and skipped page 5. No optical recognition accuracy was inferred.

## Replay inputs

Run from the checkout with Node 26.13.1, npm 11.20.0 and the lockfile dependencies. The browser binaries and local Python 3.14.10 environment were under `../../work`. The environment provided a working `python3.exe` alias for the existing DXF check. The field benchmark was enabled.

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = (Resolve-Path ../../work/pw).Path
$env:PATH = (Resolve-Path ../../work/verification/Scripts).Path + ';' + $env:PATH
$env:CANTUS_FIELD_BENCH = '1'
```

[Score source](live/tests/score-source.mjs) writes eight bars of Bach, BWV 846 from the existing Kroll 1866 reading to three MusicXML voices in memory. Save the [Library of Congress 1883 scan](https://tile.loc.gov/storage-services/public/music/mussm-sm1883-17251/mussm-sm1883-17251.pdf#page=2) as `../../work/loc.pdf` when reproducing elsewhere. The input directory on this machine already contains the PDF, page raster and both noise files. No download occurs at runtime.

```powershell
pdftoppm -f 2 -l 2 -singlefile -scale-to 2000 -png ../../work/loc.pdf ../../work/loc-2
ffmpeg -nostdin -v error -f lavfi -i "anoisesrc=d=24:c=pink:r=24000:a=0.4:s=2030" -c:a pcm_s16le ../../work/pink.wav
ffmpeg -nostdin -v error -f lavfi -i "anoisesrc=d=24:c=pink:r=24000:a=0.55:s=2030" -af "volume='if(between(t,17,20),1,0.21)':eval=frame" -c:a pcm_s16le ../../work/court.wav
```

## Permanent tests

[Bounds](live/tests/bounds-2030.test.mjs) · [Empty WAV](live/tests/empty-recording.test.mjs) · [Landing](live/tests/landing-2030.test.mjs) · [Listener](live/tests/listener-2030.test.mjs) · [Renderer](live/tests/renderer.test.mjs) · [Scan workers](live/tests/scan-pool.test.mjs) · [Score route](live/tests/score-route-2030.test.mjs) · [Structure](live/tests/structure-2030.test.mjs) · [Walker](live/tests/walker-2030.test.mjs)

## BLOCKERS

No failing command. The existing [launcher test](live/tests/launcher.test.mjs) excludes Windows. Its POSIX assertion remains unverified here. A POSIX host can run `node --test live/tests/launcher.test.mjs` for that remaining platform check.

All workstreams closed locally. Five studies ran in staggered batches under the available concurrency limit. Four losing worktrees were removed. Headless runs used finite replay suites. The requested background clock-only mode was unavailable. No persistent job remains active.
