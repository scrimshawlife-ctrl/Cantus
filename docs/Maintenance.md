# Cantus maintenance guide

This pass covers the offline browser application, the classic Python and Blender application, their tests and build tooling. It starts at `53d9878` on the RC10 feature line. The local main branch did not contain the current browser application. The inferred mode was audit and fix. No product roadmap or deployment target was supplied. Direct score import, architecture selection and matching geometry across exports were treated as the workflows to protect.

[Findings and decisions](Quality.md) · [Measurements and reproduction](validation/Quality.md) · [Developer setup](Developer.md)

## Follow an input

| Boundary | Processing | Observable result |
| --- | --- | --- |
| Create, local PDF or image | `maker/designer` → `score-pages` → embedded PDF.js if needed → `reader` worker → `staff` and `heads` → `score-events` | A numerical drive and editable markers. The review dialog stages changes. Page images stay out of exports. |
| MusicXML, MXL, recording or saved design | `maker/input` parses or decodes source material. The designer validates a saved plate and drive on restore. | All sources reach `plate.response` and `building.generate`. The resulting surface coordinates feed `drawings`, preview, GLB and ZIP. |
| Library, project or measurement | `main` → `atlas/studio` → `catalog`, `buildings`, `fabric` → propagation and decay modules. `study-actions` selects rooms and seats from committed evidence. | Studio owns the view, playback requests, feedback, downloads and worker lifetime. The controller validates the fitted response before changing the view. |
| Original eight studies | `main` → `concert`, `fields`, `form` → mesh worker → renderer. Audio and DSP have separate device lifetimes. | Real-time geometry, local sound and replay data. Session time advances in solver ticks. |
| Classic CLI or Tk | `cantus.py` or `Cantus.pyw` → offline Blender subprocess → `engine/build.py` → analysis, design, drawings, geometry and scene → `check_project.py` | Project directory containing the scene, OBJ, drawings, schedules and diagnostics. |

Browser paths above are relative to `live/`. The renderer, web workers and command-line tools use shared numerical code. Dependencies on validation JSON are intentional. A file can be loaded by the build, a worker, a CLI or a Blender entry point without appearing in the main screen's imports.

## Room panels

Keep `shell`, `title`, `details`, `fmt` and `metrics` available from `live/atlas/interface.mjs`. The dispatcher selects the requested panel. `panel-controls.mjs` builds shared markup, `panel-evidence.mjs` presents survey records and `panel-physics.mjs` renders Explore, Acoustics and the metrics. Studio handles events, changes the listener pose and refreshes the open panel. Preserve the `data-key` and `data-do` values used by Studio and the browser tests.

In the York reference room a station and a microphone may share a floor location. Identify a survey microphone by its complete X, Y and Z position in metres. Selecting it leaves a disabled microphone label in the station list so the user can return to any station. See the [panel checks](validation/Panels.md) for the height regression and comparison method.

## Change rules

1. **Preserve contracts.** Treat the architecture project, classic session, design JSON, DXF layers, coordinate units and study records as separate contracts. Keep zero-based probes inside the solver and one-based seat numbers in published rankings. Keep Y up in the web model and millimetres in the drawings. Use the writer's multiplication and rounding order at unit boundaries.
2. **Keep computation local.** Keep numerical selection and geometry independent of the DOM. Give UI code responsibility for lifecycle, cancellation, status and downloads. Check the active signal after asynchronous reads, before changing state. Stage a candidate before replacing an exportable design. A failed edit should stay available for correction.
3. **Keep offline builds reproducible.** Use the lock and `npm ci --ignore-scripts`. Keep worker code, decoders, licenses and CSP hashes in the document. Run a file-URL smoke test with network disabled and use the Chromium version shipped for the pinned Playwright release. Check for new PDF.js decoder URLs and core-js license changes during upgrades. See [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/) and [Playwright CI](https://playwright.dev/docs/ci).
4. **Follow local idioms.** Keep ES modules, four-space indentation, single quotes and explicit units. Prefer narrow named functions and ordinary data over another event framework. Python uses the existing [Ruff configuration](https://docs.astral.sh/ruff/configuration/) and standard-library [unittest](https://docs.python.org/3.13/library/unittest.html). Avoid unrelated formatting churn.
5. **Test the failure first.** Capture the input and observable result before a refactor. Test the invariant across neighboring cases and keep fixes separate from restructuring. Use the [Node test runner](https://nodejs.org/api/test.html) for pure checks and [Playwright's waiting assertions and locators](https://playwright.dev/docs/best-practices) at browser boundaries. Use real temporary exports for reader checks. Preserve error messages with the file or interval when safe. Keep local paths, original recordings and logs out of Git.
6. **Protect research data.** Change a measured value, solver, comparison protocol or historical interpretation only in an explicitly scoped study. Separate predicted values, fitted values and held-out comparisons. Document numerical drift before updating any reference.

## Comparable codebases

- [Three.js](https://github.com/mrdoob/three.js/) separates the JavaScript graphics library from examples. Cantus keeps renderer setup and preview controls out of the numeric surface generators.
- [Mozilla PDF.js](https://mozilla.github.io/pdf.js/examples/) exposes asynchronous document, page and render operations. Keep cleanup and cancellation at that boundary. Its browser compatibility matters even when compilation succeeds.
- [OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay) renders structured MusicXML in the browser. Cantus keeps written score parsing separate from its optical estimator. The latter requires a review loop. Neither this comparison nor the audit introduced another notation engine.
