# Cantus handoff

See the [release notes](CHANGELOG.md) for the current package version (`2.0.0-rc.14`) and the [production checks](docs/production-smoke.md) for live verification.

## Architecture 2.0 RC 14 — Monumental Reference Models, 6 Environments, 7 Material Palettes & Dramatic Lighting

- **Reference Monuments, Environments & Materiality:** Fixed single-sided shell backface culling on all 12 bridged historical monuments (Pantheon dome, Notre-Dame Gothic vaults, Hagia Sophia pendentives) with landmark bronze oculus/rose tracery and volumetric sunbeam apertures; added 6 render-only selectable procedural environments (`environments.mjs`, strictly excluded from 3D print/CAD); added 7 real-time TSL architectural representation palettes (`material-palettes.mjs`, including Basalt & Molten Gold, Translucent Alabaster & Stained Glass, Board-Formed Concrete & Corten, Carrara Marble & Lapis, and Museum Basswood Maquette); and added **Cathedral Chiaroscuro**, **Celestial Nocturne** (680-star dome), procedural sunlit clouds, and oculus/stained-glass volumetric shafts (`373/373` tests passing, `5.93 MB` offline bundle, `0` Dawn WebGPU errors).

## Architecture 2.0 RC 13 — Living Cymatics Lab, WebGPU Visual Fidelity & 3D Print Studio

Shipped to `main` and deployed live to `https://cantus.zer0state.com`:

- **3-Phase WebGPU Visual & Rendering Fidelity (`8562868`):** Procedural TSL PBR materials with Sobel micro-normals, MRT WebGPU pass (albedo-corrected SSGI, SSR, contact shadows, bloom, FXAA), Nishita physical sky + Golden Hour + Twilight architectural wash + 3-cascade CSM shadows, 3×3 spatial sub-patch GI/radiosity, procedural WGSL BVH path tracer with 32 skylight portals + 3-pass edge-stopping À-Trous denoiser + **Refine on Idle**, and beveled craft + 1-draw-call instanced botanical foliage.
- **Living Cymatics Lab & First-Class 3D Print Studio (`f4f1851`):** Pure-JS rectangular Chladni and polar Bessel dome/rose eigenmode solver, 7 ancient-site & cathedral resonance presets (Pantheon, Notre-Dame, Hagia Sophia, Córdoba, Epidaurus, Karnak, Cymatic Hall), render-only GPU cymatic sand grain migration (`6k–22k` grains), world-mapped TSL stone nodal relief, architectural nodal alignment overlay (`%`), Faraday water basin caustics, pure-tone audition synth, and a dedicated **3D Print Studio** with carved openings (see [Capability-Matrix.md](docs/validation/Capability-Matrix.md) for current closed-mesh verification status), automatic minimum wall thickness (`1.2 mm` FDM / `0.8 mm` SLA), snap-fit roof registration pins, embossed cymatic floor relief, standalone `120 mm` Cymatic Resonance Plaques, printer build-plate Auto-Fit preflight, and one-click `.3MF` / `.STL` / `.OBJ` / `.SVG` downloads.
- **Verification (`2.0.0-rc.13`):** `npm run typecheck` (`0` errors), `npm run package:web` (`Cantus Live.html` `5.87 MB` under the `6.00 MB` budget), `node live/check-design.mjs` (`0` critical/major/minor), `npm test` (**369 passed, 0 failed**, `1` platform skip), and Chromium Dawn WebGPU validation (`0` uncaptured GPU errors, `0` CSP errors).
- **Remaining External / Human Gates:** Physical Apple Silicon Mac Safari 27.2 Arm / Finder picker check, real desktop/mobile GPU walkthrough profiling, Cloudflare zone-level Web Analytics beacon exclusion, and the 10-person human pilot remain tracked openly on the [Cantus Project Board](https://github.com/users/scrimshawlife-ctrl/projects/9).

## Architecture 2.0 RC 11 — The Returning Court & Walkable Music Architecture

Merged to `main` via [PR #17](https://github.com/scrimshawlife-ctrl/Cantus/pull/17) (`af40c6b`). Open `Cantus Live.html` (or `/live/#example`), choose **Create → Returning Court → Walk** (or **Branching Hall** / **Excavated Terrace**), and press **`H`** for zero-chrome **Quiet View**. See [RC11-RELEASE-HANDOFF.md](docs/handoff/RC11-RELEASE-HANDOFF.md) for the complete 3-cycle independent critique (`38.75 → 67.50 → 87.50 / 100` PASS), 1,200-step timing & 108-burst audio proofs, CAD/Blender `0.000000 m` parity, `Capability-Matrix.md`, and open hardware/human pilot gates.

## Open the application (Mac kit)

Extract `Cantus-macOS.zip`. If you received the complete transfer archive, its `Cantus` folder is already the extracted application. Keep the folder together. Open `Cantus Live.html` in Firefox or Chrome, choose **Create** and select `Try/Scan.pdf`. This works offline without installing development tools. [Start here](docs/Mac.txt) covers the Safari launchers, the desktop Blender workflow and how to reopen a design.

To check the transfer, open the extracted Cantus folder in Terminal and run `shasum -a 256 -c SHA256SUMS.txt`. The sample PDF and PNG should each show one A4 in **Review detected notes**. The WAV should give a different building from the score. Download a project and reopen its `Design.json`. Save source material separately. A restored design contains the analysis and geometry settings.

## Continue development

Clone the [public repository](https://github.com/scrimshawlife-ctrl/Cantus) and run the following in a new working directory.

~~~sh
git clone https://github.com/scrimshawlife-ctrl/Cantus.git Cantus-source
cd Cantus-source
git status -sb
npm ci --ignore-scripts
npm test
npm run package:mac
~~~

Node 22.13 or later is required for the build. The portable kit is written to `dist/Cantus-macOS.zip`. A source checkout does not include the built HTML. The [developer guide](docs/Developer.md) also covers Python, browser drivers and Blender.

If using the offline source backup, run `git clone -b main Cantus-main.bundle Cantus-source` from the directory containing the bundle instead of the first command above. To reconnect that clone later, run `git remote set-url origin https://github.com/scrimshawlife-ctrl/Cantus.git` inside it, then `git fetch origin`. The bundle contains the repository history. The first dependency install still needs network access or a populated package cache.

## Recording limits

The PR review identified a large allocation risk from compressed files. Create now checks media duration before Web Audio decodes a compressed file. Use up to five minutes or the section-based desktop workflow for longer material. Integer PCM WAV uses its header to check the sample count before decoding. The browser checks the decoded result against eight channels and 48 million float samples. Incorrect metadata can still cause transient decoder allocations.

## Open verification on Mac

The [first native Mac run](docs/validation/Mac-native.md) used an Apple M4 with macOS 26.3.1, Safari 26.3.1, Chrome 159 and Blender 5.3.0. The Node, Python, Mac kit, Chrome import and Blender checks passed. `Start Cantus.command` now finds a Python with Tk behind Homebrew's default `python3`. Safari automation then ran. A file set by SafariDriver's disk path is still unreadable, as on macOS 15. The loopback launcher route, a DataTransfer FileList and a synthetic drop all passed with every format. Safari shifts an untagged grayscale PNG by one gray level, so the batch check now allows that in Safari only. If SafariDriver times out launching Safari, open Safari first. The physical picker and Finder drag remain untested. NumPy 2.5.5, Playwright 1.66.0, Three.js 0.187.0 and esbuild 0.28.2 were merged after the combined tree passed the same checks on this Mac. While the repository was private, hosted CI jobs did not start because of an account billing or spending limit. It has been public under the MIT License since 17 December 2026, so hosted CI runs again. CI passed on Windows, Ubuntu and macOS, with Blender 5.3. The native Firefox jobs and the Safari job on macOS 15 Intel pass. The Safari jobs on Arm runners still fail, as [the work order](docs/handoff/NEXT.md) describes.

The unresolved case is the direct Safari disk grant. Record the macOS and Safari versions and whether the machine is Intel or Apple Silicon. Open the designer with `sh "./Start Cantus Live.command"`. Test the picker with `Try/Scan.pdf` and a Finder drag with `Try/Score #1.png`. Check the displayed filename, review, model and downloaded ZIP. If access fails, test the same file through `sh "./Open File in Safari.command"` and compare the results. These launchers need Python 3.

For engineering follow-up, keep the [Safari control and app checks](docs/validation/Direct-import.md) separate. A browser-created FileList cannot establish that Finder supplied a readable file. Check the latest PR and Actions results before assuming a hosted runner started. Do not upload user files for diagnostics.

## Direct import and sheet recognition

Use **Create** to choose or drop a file. Drop several PDF or image pages together, then review their order and the recognized notes. If Safari cannot read a file, run `sh "./Open File in Safari.command"` from the extracted Mac kit and select the document in Finder. The launcher requires Python 3.

The [new report](docs/validation/Direct-import.md) compares 32 pages in Chromium, Firefox and WebKit on Windows. Independent imports of five historical scores gave identical design inputs, GLBs and drawing sets in these engines. Results include optical errors and need review. Independent checks covered 92 model imports and 276 DXF views with repeats.

The [native Safari controls](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49724668836) reproduced an unreadable disk file on a blank input before the application ran. Both subsequent hosted attempts during that comparison failed before checkout. The [tested source snapshot](https://github.com/scrimshawlife-ctrl/Cantus/commit/3234381d3ae698d26d2aac081990666f022b8d86) matches local `36cf028`. The handoff includes the subsequent recording guard. The launcher scripts are unchanged.

## Earlier Intel macOS, Linux ARM64, Firefox and Safari checks

For Firefox, open **Cantus Live.html**, choose **Create** and then **Open score or recording**. On a Mac with Safari, extract the complete kit and run `sh "./Open File in Safari.command"` with Python 3 installed. Select one score, recording or design in Finder. Use **Review detected notes** for printed scores before rebuilding and downloading. Keep **Design.json** for repeatable work across browsers.

The [compatibility report](docs/validation/Compatibility.md) covers [native browser and desktop verification](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49722336412), [CI](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49722336362), the [findings](docs/Quality.md) and [conventions](docs/Maintenance.md). Safari on Intel and Apple Silicon and Firefox on Intel and ARM Linux each produced ten verified project downloads. Independent read-back in Blender and ezdxf covered 37 models and 111 drawings, including repeat checks. The design remains a concept study.

SafariDriver could not read files selected in Safari's web control in the [earlier run](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49720895665). The Mac launcher transfers one selected file through a one-use loopback document instead. The automated tests use real file paths after the system selection step. Finder clicks and operating-system permissions still need a manual check. Use Firefox for batch page images. CPU rendering supports design and export. Interactive walk-throughs need WebGL 2.

The local branch is `maintenance/cantus-cross-browser`. The verified source at `c5fc56d` shares its Git tree with [the launcher branch](https://github.com/scrimshawlife-ctrl/Cantus/tree/test/safari-launch-fcab01a) at `c81e67e`. Its parent work is preserved on `test/platforms-641b110`. Documentation follows locally. Main is unchanged.

## Earlier Linux and macOS review

Start with **Cantus Live.html** for PDF, image, MusicXML or audio input. Choose **Create** and then **Open score or recording**. Select **Download project** to save the GLB, concept plan, sections, DXFs and supporting data. The [classic desktop setup](README.md#classic-desktop-setup) uses Python with Tk and Blender 5.3. In the extracted folder run `sh "./Start Cantus.command"` on Linux or macOS. Windows retains its existing launcher.

The checked-out branch is `maintenance/cantus-platforms`. Its tested source at `a94324a` has the same Git tree as [the test branch](https://github.com/scrimshawlife-ctrl/Cantus/tree/test/platforms-641b110) at `d20f1ea`. The two histories differ because the test branch started with a snapshot of earlier local work. Only the final documentation and evidence notes follow that source locally. Main is unchanged. There is no deployment.

All six [native jobs](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49701042154) passed. See the [versions, limitations and recovery steps](docs/validation/Platforms.md), [findings](docs/Quality.md) and [conventions](docs/Maintenance.md). The software-rendered Linux runner needed adaptive resolution during live growth. Pausing restored the normal preview size. Geometry, acoustic measurements and export units remain unchanged. Intel macOS, Linux ARM64, Safari, Firefox, interactive system dialogs and hardware performance still lack native qualification.

## Room panels and listener height

On `maintenance/cantus-quality` the panel review started at `757c5b3`. The York correction is `008c945`, the characterization tests are `75dcb4f` and the panel refactor is `b65d9c3`. See the [comparison and reproduction steps](docs/validation/Panels.md), [findings](docs/Quality.md) and [module boundaries](docs/Maintenance.md). Earlier sections below describe their respective snapshots.

In York, open Acoustics and select Centre, then R02, then Centre again. The listener should move from 1.6 m to 1.2 m and back. Only R02 should activate the survey microphone. The other eleven buildings retain the same panel output. The solver, model formats, geometry and dependencies are unchanged.

After `npm ci --ignore-scripts` run `npm run build` to create **Cantus Live.html**. Use `npm run verify:architecture` for the room interactions and `npm run verify:imports` for file input. All 137 Node tests and 13 Python tests passed locally. The initial release checks passed in Chromium 141 and 151 on Windows. An [extra assertion](docs/validation/Panels.md#extra-rome-assertion) failed in both browsers because it expected a fitting button without a local measurement. The check was stopped. Hosted CI, other operating systems and physical devices were outside this run. The numerical geometry work in `east.mjs` remains deferred.

## Maintenance after RC10

Branch `maintenance/cantus-quality` starts from `53d9878`. The reviewed code ends at `65d4dfd`. Start with [the maintenance guide](docs/Maintenance.md), [findings and deferrals](docs/Quality.md) and [validation evidence](docs/validation/Quality.md).

The six corrected failures concerned CAD rounding and label matches, CSV time coverage, cancellation, failed room restores, rejected plate inputs and PDF compatibility. Design formats, acoustic evidence and the package lock are unchanged. The two experimental refactor copies were removed. `live/atlas/study-actions.mjs` selects survey records and seats. The controller remains responsible for visible changes.

The full unit suites passed with 130 JavaScript tests and 13 Python methods. Both classic Blender styles rendered. Chromium 141 and 151 passed the import checks. The reviewed example's ten outputs matched byte for byte. Use `npm run verify:imports` after `npm ci --ignore-scripts`. Use `npm run verify:architecture` for room changes. The checked-out source builds its own Cantus Live.html. The earlier release archives remain historical.

The compatible PDF renderer adds about 108 KB. Real drawing fixtures increase Python test time. The main remaining maintenance costs are the large panel renderer and geometry builders. The existing scientific and optical limits still apply. Hosted CI and non-Windows execution were not verified. No remote changes were made.

## Architecture 2.0 RC 10

Open **Cantus Live.html → Create → Open score or recording**. PDF, PNG and JPEG scores go straight to the plate calculation. Check clefs, signatures, pitches and note lengths in **Review detected notes**. Local page recognition, correction controls and error cases are described in [Printed scores](docs/validation/Printed.md). Run `npm run verify:scans` from a checkout after `npm ci --ignore-scripts` with Node 22.13 or newer and Chromium available. All PDF.js code and the notation reader are bundled into the single offline HTML file. Original pages remain outside the exported project.

## Architecture 2.0 RC 9

Open **Cantus Live.html → Create**. The main workflow and sources are in [Cymatics](docs/validation/Cymatics.md) and `live/maker`. Run `npm run verify:creator` after installation for a real browser import, project reload and export of every type. The optional Blender and CAD checks read the generated files. The source package includes an example from the existing 1866 Bach adaptation.

The [finite return study](docs/validation/Finite.md) is a separate option in the Epidaurus survey. The calculation does not determine the architectural mapping. Keep combined RC8 available to reproduce the previous study. The four reserved T30 readings remain overpredicted. The two indoor sites still lack a second verified reverberation series.

## Architecture 2.0 RC 1

The default entry point is the twelve-building workspace. See [Architecture](docs/Architecture.md) for the scope, tests, source records and limits. New modules are under `live/atlas`. Original replay uses `?studies` or the Eight studies button. Architecture snapshots have their own version. The numerical York check needs a separate study archive. The earlier guide, release notes and benchmark records below describe the original workspaces. Retain f89add6 as the previous baseline.

## Original 1.0 RC 1 handoff

Start with [release status](docs/Release.md), [test evidence](docs/validation/README.md), [reproduction](docs/Developer.md) and [the shared contracts](docs/architecture/README.md). The upstream is [scrimshawlife-ctrl/Cantus](https://github.com/scrimshawlife-ctrl/Cantus). Main at audit was ad2ccecfe96646b64c5206592849a9f5ba845ba9. Development is local on feature/resonant-architecture. The delivered bundle identifies its exact head via `git bundle list-heads Cantus.bundle`. The previous source and hosted repository are unchanged.

## Resume locally

1. Clone the feature branch from the included bundle into a fresh folder or use the supplied working sources. Run `git status -sb` and verify the branch tip. Recheck remote changes before integration. Do not publish private example measurements.
2. Rebuild with `npm ci --ignore-scripts` and `npm run build`. Run `npm test`, `npm run bench`, `npm run verify`, `npm run verify:audio` and `node live/soak.mjs` using Chromium. Keep QA HTML and temporary reports outside public distributions. Run Python tests and both Blender styles as described in CONTRIBUTING.
3. Compare the cumulative chamber stock, branch histories, modal response, field residuals and export counts to [simulation evidence](docs/benchmarks/simulation.json). Keep 30 Hz time semantics and validate any change to descriptor packing or basis ordering with an archive migration.
4. Before public release, run independent human listening, comfort, accessibility and physical-input trials. Compare chamber transitions at fixed listener height. Inspect contact and closure at intermediate stock and revisit the fixed route graph for stronger spatial variety. Measure frame and audio behavior on integrated graphics and a second browser.

A reference regression was a long-decay instability in an earlier audio design. Retain the impulse-tail checks and the independent bounded delay lines. Another was a partially measured history that could stall comparison after silence. Keep interval validation and the no-progress exit. Local sessions and exports deserve the same privacy handling as audio measurements.

Rollback uses a fresh checkout of the recorded main commit, or simply continues the classic desktop pipeline. The live module is independent from classic geometry. No migration of original projects, workstation settings or remote services is required.
