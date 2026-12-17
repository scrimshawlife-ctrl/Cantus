# Validation and critique

For **Architecture 2.0 RC 11** (`cantus/architecture/2` — Returning Court, Branching Hall, Excavated Terrace, 3-cycle independent critique `38.75 → 67.50 → 87.50 / 100` PASS, 1,200-step event & 108-burst audio timing benchmarks, 12/12 DXF & Blender 5.0.1 `0.000000 m` parity, and open human/hardware gates), see [RC11-RELEASE-HANDOFF.md](../handoff/RC11-RELEASE-HANDOFF.md) and the [Capability Matrix](Capability-Matrix.md).

For the twelve-building workspace see [Architecture 2.0](../Architecture.md), [browser results](architecture-browser.json), [Blender imports](architecture-blender.json), [York errors](york.json) and [eleven further field comparisons](surveys.json). The records below cover the earlier eight studies and desktop release.

## Numerical and product evidence

The release packaging check rebuilt the single-file app from a fresh Git bundle clone with the pinned dependencies and compared it byte for byte with the delivered HTML. The ZIP verification read all 101 payload hashes, opened the guide from an extracted directory and followed its local link to the release instrument. All eight saved studies loaded at their specified cursors. The packaged playback, structural inspector and classic Python tests passed. The [three-minute real-time evidence](../benchmarks/soak.json) complements the accelerated half-hour run.

- **Classic path**. Nine Python tests passed. The original Blender vault and terrace smoke checks produced 296 and 216 plan entities, 2,802 and 1,805 sheet entities respectively and 40 pier checks in each. Tk constructed with the original 576 px preview. A mocked desktop open call resolved the packaged live document. The default application association itself was not changed.
- **Live path**. With the timing probe enabled, 37 Node tests passed. They cover signal analysis, modal and stencil solutions, stability, regeneration, topology, transfer and mesh integrity, deterministic replay, malformed sessions, measured silence and MIDI controllers. The [field evidence](fields.md) records reference equations and numerical tolerances. Source tests contain the executable acceptance conditions.
- **Browser**. The [integrated run](../benchmarks/browser.json) checked eight studies, seek and replay, state round-trip, microphone gating, malformed archive rejection, comparison, profile changes, file playback, measurement undo, movement, clean view, CSV interchange and three downloads. No page errors or external HTTP requests were observed. The submitted release build lacks the QA hook.
- **Acoustic output**. [Graph measurements](audio.json) include a simulated mic, opposite-phase file, pause and resume, orientation and rendered impulse tails. The microphone returned nonzero input RMS and zero output samples. The track stopped on Pause. A diagnostic WAV measured 330.08 Hz through an analyser and 329.96 Hz through the tick-indexed file route. Bronze tail energy from 0.30 to 1.20 seconds was 6.46 times the slate result. Dry tail energy was zero. The initial coupled delay graph could sustain an excessive tail. The shipped independent damped lines reduced terminal bronze energy to approximately 7.28 × 10⁻¹¹ on this fixture.
- **Blender**. A downloaded OBJ from a 1,216-tick session reopened with [all five groups](blender.json) and 93,082 triangles. The importer verified positive areas and unchanged counts after reopening the native scene. This does not establish manifoldness or fabrication readiness. The sandbox blocked a system thumbnail cache write. The blend file, its read-back and a full Cycles interior render all succeeded.
- **Accessibility**. The mobile browser run used 390×844 and reduced motion. The eight UI surfaces returned zero violations under the tested axe-core 4.11 WCAG 2 A, AA, 2.1 A and AA tags and no horizontal clipping in the measured containers. Keyboard walking, reset view and interface hiding were exercised. Color contrast over every moving background, assistive-device use and safe exposure for each person remain unverified. axe-core 4.14.1 adds the label-in-name rule (WCAG 2.5.3). It flagged the study counter and the room map button, whose fixed labels omitted their visible text. Both names now start with the visible text, and the classic and architecture runs return zero violations again.

## Independent visual assessment

The dedicated AI reviewer used the running browser at 1300×800, desktop and 390×844 samples, and a 12-frame montage from the walkthrough. The rubric uses 1 for unusable, 3 for functional with a recurring weakness, 4 for strong with a localized weakness and 5 for consistent exhibition polish. The first review found insufficient differentiation. In response, the implementation changed the actual supports, canopy and glazing of three studies and staggered growth by accumulated dose. Independent second-pass scores below precede minor adjustments to the sky and playback overlay.

| Criterion | Score | Evidence and residual issue |
|---|---:|---|
| Composition and wayfinding | 4/5 | The central aisle, converging supports and sanctuary landmark stay clear. Circulation remains largely longitudinal. |
| Architectural variety | 4/5 | Improved from 2/5. Leaf canopies, ruled diagonal planes and scalloped fan webs now change the silhouette and framing. They retain a shared floor rhythm. |
| Emergence | 3/5 | Low supports, stems, branches and roofs emerge in sequence. Neighboring bays still recruit in groups. Broad faces sometimes appear abruptly. |
| Materials and illumination | 3/5 | Warm/cool separation helps depth. Faceted lamps, bright apertures and fine intersection seams remain. |
| Control discovery | 3/5 | From seed is labeled. The playing state now reduces the title, shows nine growth bars and links directly to the field. The last overlay changes have browser checks only. |
| Motion and rendering | 3/5 provisional | The sampled views remained legible. Short callback timing tests and sampled frames cannot independently establish continuous smoothness or alias-free output. |

The spatial benchmark is the position-dependent reading of sound discussed in the [precedent matrix](../research/README.md). The geometric benchmark is a traversable sequence with readable load paths, surveyed vault logic and visibly different ruled and branching surfaces. No claim of parity with a built installation follows from this rubric. No independent human listener, architect or accessibility evaluator participated.

| Revised forest | Revised ruled chamber |
|---|---|
| ![Dark curving stems form layered leaf canopies](study-3.jpg) | ![Diagonal frames cross an angular chamber in slate](study-4.jpg) |

[Entry](entry.jpg) · [Playing](playing.jpg) · [Fan](study-7.jpg) · [Cinematic crossing](crossing-cinematic.jpg) · [Laboratory](laboratory.jpg) · [Phone layout](phone.jpg) · [Original vault](baseline.png)

## Security and reliability

The app starts paused. It performs no automatic microphone, MIDI, upload, network, persistent browser storage or cloud operation. Source permission is a deliberate UI step. Only controller messages from four CC numbers are accepted. The device sample limiter is not a guarantee of sound pressure at the listener. Local audio remains sensitive even though measured replay files omit raw samples.

The packaged HTML policy hashes the inline program, admits its local blob worker, blocks fetches and restricts media to object URLs. Never open an untrusted modified HTML document. JSON import uses an allowlist, finite numeric ranges, a version check, bounded frame values and ordered edits. Supplied topology and events never drive imported code or markup. Measurement coverage is checked over every non-silent interval. Undoing decay of a measured performance returns to the last available sample. Comparison fails if a simulation stops progressing. A back-forward cache pause keeps the worker usable.

File import limits compressed size before reading, tests duration through browser metadata and validates time and channel count after decoding. A malformed file can still cause decoder memory pressure. A ten MiB import cap, 30-minute timeline, 2,000 edits, 256 events, bounded worker queue and fixed candidate graph bound other major costs. Procedural mesh exports can consume substantially more memory than a compressed session. The dependency audit returned [zero listed advisories](npm-audit.json) at validation time. This is a registry result, with no penetration test or broad security guarantee.

No repository hosting configuration was changed. The only CI edits are local. The new npm verification has not run on GitHub-hosted runners.
