# Cantus · Resonant Architecture 1.0 RC 1

Historical release record. For the new default workspace see [Architecture 2.0](Architecture.md).

**15 December 2026 · Local release candidate for evaluation.** The delivery includes a standalone offline instrument, the classic desktop tool and build sources, eight reproducible studies, a replayable browser download with an editable Blender example, a 36-second walkthrough and the numerical and visual evidence. No changes were submitted to the remote repository. No deployment, external release, merge or change to branch protections occurred.

## Where to start

Open **Cantus Live.html**, then select **From seed**. The default study reconstructs a hall from Bach’s C-major Prelude. Press H to enter a clean view. Try Forest and Xenakis for contrasting growth systems, then use Comparative Laboratory to isolate the effect of a boundary change. [Full instructions](Guide.md) · [Scientific classification](architecture/README.md) · [Independent assessment](validation/README.md) · [Benchmarks](benchmarks/README.md).

## Acceptance review

| Criterion | Evidence | Status |
|---|---|---|
| 1–2 · Formation and fields | Eight replay checks, a spatial-field reversal at constant level, analytic and manufactured wave references and a paired boundary experiment | Exercised locally |
| 3–4 · Architecture and structure | Six form families, connected central and lateral routes, stress-only ablation changing 1,560 triangles | Exercised in an authored nine-bay plan |
| 5–6 · Perception and navigation | Direct and reflected paths, material-dependent impulse tails, stereo rotation, keyboard travel and viewpoint tests | Functional. General audibility and subjective quality await listeners. |
| 7–8 · Reproducibility and integrity | JSON reconstruction, exact same-runtime state checks and an exported OBJ that rebuilt byte-for-byte in a second runtime | Passed in tested environments. Cross-engine floating-point state may differ. |
| 9 · Hardware measurement | Three browser profiles, a three-minute real-time run and an accelerated half-hour simulation | Measured on one Windows PC |
| 10 · Artistic quality | Independent AI review and a second geometric pass. Shared circulation and remaining seams are visible in some views. | Candidate for human review |
| 11 · Stability | Finite sampled states, capped events and jobs, zero reported underruns in the browser sample, impulse-tail regression | Limited to stated duration and fixtures |
| 12 · Retained value | Original nine tests and both Blender workflows passed. Classic CSV and live OBJ exchange were tested. | Passed locally |
| 13–14 · Documentation and examples | Research, contracts, equations, presets, command lines, observations, frame samples, film and native scene | Included |
| 15 · Release risks | See below and [security assessment](validation/README.md) | No known fatal blocker for local evaluation |

## Remaining limits

The built-in performance is an adaptation of Bach’s BWV 846 from Franz Kroll’s 1866 edition. Autonomous operation changes the room and excitation around that score. There is no engine composing new music. The actual form is constrained to a longitudinal plan. The wave grid drives formation at a compressed frequency scale. Structural stress is a normalized proxy. The room renderer uses stereo paths and synthetic late reflections. Treat these as models for an artwork.

A physical microphone, physical MIDI controller, cross-browser and macOS/Linux runs, assistive technology, human comfort, calibrated listening, sustained performance through a full 30-minute real-time session and hosted CI remain unverified. Before an external release, assess those boundaries and inspect thin roof seams and abrupt surface transitions. No claim of engineering soundness, egress compliance, predicted hall acoustics, unqualified accessibility or fabrication readiness is made.

The file import path checks metadata before decoding but cannot bound the browser decoder’s transient allocations for hostile containers. Measured recordings replay without the original audio. A large export or rebuild may pause a low-memory device. MIDI is control-only. There is no cloud sync or automatic saving. The maximum timeline is 30 minutes and the archive retains the latest 256 event annotations. Replaying the input regenerates earlier events.

The output formats chosen here are Live JSON, image PNG, surface OBJ, the optional Blender conversion, and the existing DXF/SVG/OBJ/Blender project. The development capture produces MP4. No fabrication STL, GLB, DAW project, MIDI score, automatic microphone recording, calibrated impulse-response library, inverse solver or native compute extension is included.
