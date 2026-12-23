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

## Browser and platform conventions

- Build the [Mac kit](Mac.txt) with `npm run package:mac`. Keep the input list explicit. Never include local projects, personal recordings, machine configuration or the QA document. Verify the ZIP from a fresh extraction with spaces and punctuation in the path. Preserve Unix launcher modes, line endings and the internal checksum manifest.
- Build the hosted site with `npm run package:web`. It publishes the landing and not-found pages, the release document at `/live/` and as a download, the Mac kit, their checksums, one hero image and the `_headers` file. The owner asked for both downloads. Never add the QA document, source files or anything else from the working tree without the owner's decision. When the Mac kit's input list changes, check that the landing page still describes what the ZIP contains. Deploy with `npm run deploy:web` only when the owner agrees. Keep the document's offline policy, because hosting must not let a visitor's files leave the browser.

- Use [the compatibility checks](validation/Compatibility.md) for creation and export changes. Test the release document with its normal user controls. Exercise the ordinary file picker and the optional local launcher as separate entry points. A WebKit port alone cannot establish a Safari result.
- Keep raw inputs local. `start_live.py` serves a single response at a random loopback address. Only an explicitly selected file may be included, as inert base64 with an escaped basename. The URL never carries a path or file data. The document removes the template before import. Keep the script hash and the network policy intact.
- Selection, drop and launcher inputs feed `Maker.loadFiles`. Snapshot files synchronously during a drop. Preserve cancellation, size limits, reset after completion and the last successful design if import fails. Never discard a pending input by starting a second load. The browser analyzes recordings without requiring playback.
- Compare [recognition inputs and results](validation/Direct-import.md) in stages. Check the source hash, grayscale bytes for every page, note markings, drive and exported geometry. Recheck annotated samples separately. Keep compound PDFs on the full renderer. Test an ordinary disk selection separately from assigning a DOM FileList.
- Check shader capabilities before constructing a renderer. The preview can change how it paints. It must leave geometry and coordinates unchanged. Rebuild the cuts from the positions in the GLB and verify files after reloading a design.
- Treat distribution Blender, the GUI interpreter and bundled Blender as distinct runtimes. Check the rendering features available in the process actually doing the work. Never enable arbitrary user startup scripts to make system packages visible.

## Room panels

Keep `shell`, `title`, `details`, `fmt` and `metrics` available from `live/atlas/interface.mjs`. The dispatcher selects the requested panel. `panel-controls.mjs` builds shared markup, `panel-evidence.mjs` presents survey records and `panel-physics.mjs` renders Explore, Acoustics and the metrics. Studio handles events, changes the listener pose and refreshes the open panel. Preserve the `data-key` and `data-do` values used by Studio and the browser tests.

In the York reference room a station and a microphone may share a floor location. Identify a survey microphone by its complete X, Y and Z position in metres. Selecting it leaves a disabled microphone label in the station list so the user can return to any station. See the [panel checks](validation/Panels.md) for the height regression and comparison method.

## Desktop portability

Keep the browser entry point self-contained. The classic app can open it, and each app can run separately. Preserve `Start Cantus.command` as an executable file with Unix line endings. Check the release file names on a case-sensitive system. The desktop worker changes directory before launch. Use absolute executable paths, keep POSIX symlink names and pass each path as a single argument. Only the macOS application bundle needs a translation to its inner executable.

Use `tests/test_platforms.py` for discovery and opener policy, `tests/smoke_desktop.py` for Tk and `tests/smoke_blender.py` for real background renders. The release HTML must remain free of the QA bridge and browser-driver flags. See the [platform record](validation/Platforms.md).

When a moving preview falls behind, coalesce the screen redraw. Keep the solver, listener, acoustic response, mesh and export scales independent of this display decision. Free obsolete geometry on each rebuild and keep a material only while the next mesh still uses that finish. A pause or change to a static room must repaint at normal resolution.

## Change rules

1. **Preserve contracts.** Treat the architecture project, classic session, design JSON, DXF layers, coordinate units and study records as separate contracts. Keep zero-based probes inside the solver and one-based seat numbers in published rankings. Keep Y up in the web model and millimetres in the drawings. Use the writer's multiplication and rounding order at unit boundaries.
2. **Keep computation local.** Keep numerical selection and geometry independent of the DOM. Give UI code responsibility for lifecycle, cancellation, status and downloads. Check the active signal after asynchronous reads, before changing state. Stage a candidate before replacing an exportable design. A failed edit should stay available for correction.
3. **Keep offline builds reproducible.** Use the lock and `npm ci --ignore-scripts`. Keep worker code, decoders, licenses and CSP hashes in the document. Run a file-URL smoke test with network disabled and use the Chromium version shipped for the pinned Playwright release. Check for new PDF.js decoder URLs and core-js license changes during upgrades. The Rust ZIP kernel follows the same rule: normal builds consume the checked-in `rust/artifacts/cantus_zip.wasm` and its SHA-256; rebuild only with the pinned toolchain and vendored crates via `npm run build:wasm`, keep its licence texts in the offline credits, and rerun parity plus the offline CSP/fallback browser check when changing it. See [Rust/ZIP validation](validation/Rust-ZIP.md), [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/) and [Playwright CI](https://playwright.dev/docs/ci).
4. **Follow local idioms.** Keep ES modules, four-space indentation, single quotes and explicit units. Prefer narrow named functions and ordinary data over another event framework. Python uses the existing [Ruff configuration](https://docs.astral.sh/ruff/configuration/) and standard-library [unittest](https://docs.python.org/3.13/library/unittest.html). Avoid unrelated formatting churn.
5. **Test the failure first.** Capture the input and observable result before a refactor. Test the invariant across neighboring cases and keep fixes separate from restructuring. Use the [Node test runner](https://nodejs.org/api/test.html) for pure checks and [Playwright's waiting assertions and locators](https://playwright.dev/docs/best-practices) at browser boundaries. Use real temporary exports for reader checks. Preserve error messages with the file or interval when safe. Keep local paths, original recordings and logs out of Git.
6. **Protect research data.** Change a measured value, solver, comparison protocol or historical interpretation only in an explicitly scoped study. Separate predicted values, fitted values and held-out comparisons. Document numerical drift before updating any reference.

## Comparable codebases

- [Three.js](https://github.com/mrdoob/three.js/) separates the JavaScript graphics library from examples. Cantus keeps renderer setup and preview controls out of the numeric surface generators.
- [Mozilla PDF.js](https://mozilla.github.io/pdf.js/examples/) exposes asynchronous document, page and render operations. Keep cleanup and cancellation at that boundary. Its browser compatibility matters even when compilation succeeds.
- [OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay) renders structured MusicXML in the browser. Cantus keeps written score parsing separate from its optical estimator. The latter requires a review loop. Neither this comparison nor the audit introduced another notation engine.
