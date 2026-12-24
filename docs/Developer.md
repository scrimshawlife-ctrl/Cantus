# Developer guide

See [maintenance conventions](Maintenance.md) for the current module boundaries and [verification](validation/Quality.md) for measured results.

## Build the local document

The source repository contains the classic app and the new instrument. The Mac ZIP includes the built HTML and is ready to open. For a fresh source checkout, clone [the repository](https://github.com/scrimshawlife-ctrl/Cantus) or use the [Mac handoff](../HANDOFF.md). Generated HTML, projects and distribution archives are excluded from Git.

Use Node 22.13 or later. CI selects Node 26. The validation machine used Node 26.13.1 and npm 11.20.0. Install the locked dependencies from the project directory.

~~~sh
npm ci --ignore-scripts
npm run build
npm test
npm run bench
~~~

To produce a portable Mac folder after installing dependencies, run `npm run package:mac`. It builds the release document and writes `dist/Cantus-macOS.zip`. The [packaging script](../live/mac-kit.mjs) reads a fixed set of application files. It generates the single-pitch scan and the 347 Hz calibration file locally. Extract the archive before using the [Mac instructions](Mac.txt). From the extracted Cantus folder, run `shasum -a 256 -c SHA256SUMS.txt` to check each file. The manifest detects accidental changes after packaging.

The build script bundles the application, worker sources, PDF decoders and license notices into one offline document and sets its script digest in the document policy. It never loads a CDN. The installer has no project lifecycle scripts. The plain Node suite does not need a graphics device. The timing probe is opt-in. In PowerShell, run `$env:CANTUS_FIELD_BENCH = '1'` before `npm test` to include it. The baseline Blender instructions remain in [CONTRIBUTING](../CONTRIBUTING.md).

### Rust/Wasm project ZIP backend

`npm run build` embeds the checked-in `rust/artifacts/cantus_zip.wasm` and uses it for the deflate stage of project ZIP exports. Ordinary builds need only Node; they do not invoke Cargo. The original fflate encoder remains in the document as the automatic runtime fallback and can be built alone for comparison with `npm run build:javascript` (`Cantus.javascript.html`). `npm run build:pilot` and `npm run build:pilot:qa` produce separately named pilot documents for browser experiments.

The Rust workspace is under [rust/](../rust/README.md). `cantus-core` contains the safe ZIP/CRC/deflate code; `cantus-wasm` is the validated raw ABI adapter. Toolchain version, targets, and vendored crates are pinned in `rust/rust-toolchain.toml`, `rust/Cargo.lock`, `rust/.cargo/config.toml`, and `rust/vendor/`. After changing Rust code, install Rust 1.100.1 with the `wasm32-unknown-unknown` target and run:

~~~sh
npm run build:wasm       # offline, locked Cargo release build; updates artifact + SHA-256
npm run test:rust        # Node tests against the checked-in Wasm and JS parity/fallback
cargo test --manifest-path rust/Cargo.toml --offline -p cantus-core
npm run bench:rust-zip   # alternating Node measurements -> reports/rust-pilot/
~~~

The native Cargo tests require a host linker. For the Chromium offline pilot check, build `node live/build.mjs --qa`, set `CANTUS_CHROME` to a Playwright-compatible executable if needed, and run `node live/tests/rust-zip-browser.mjs Cantus.qa.html`. It verifies the CSP, embedded Wasm execution, byte-identical archive entries, fallback under an injected kernel failure, and zero network requests. Measurements and limits are recorded in [validation/Rust-ZIP.md](validation/Rust-ZIP.md). The embedded module is lazily compiled on first project export, has no host imports, and adds only `'wasm-unsafe-eval'` to the two script directives. Project exports map fflate level 6 to miniz level 5: the ZIP is faster but about 2.6% larger, with a fixed archive timestamp for reproducible Rust output. Every uncompressed entry must remain identical before a kernel change is accepted.

## Host Cantus Live

Cantus Live can be served as static files because it makes no network requests. `npm run package:web` builds the release document and writes the site to `dist/web`:

- a landing page at `/` and a not-found page, both from [web-page.mjs](../live/web-page.mjs), with no scripts and no requests beyond the site's own hero image;
- Cantus Live at `/live/`;
- the Mac kit from `npm run package:mac`'s input list at `/download/Cantus-macOS.zip`, and the release document at `/download/Cantus-Live`, which saves as `Cantus Live.html`;
- `download/SHA256SUMS.txt` with both checksums, which the landing page also shows beside each download with its size;
- the hero image from `docs/validation/entry.jpg`, and a `_headers` file.

The [web kit script](../live/web-kit.mjs) refuses the QA build and any document that has lost its offline content policy. The headers forbid framing, MIME sniffing and referrers, and make both downloads save as files. The offline page is stored as `download/Cantus-Live`, with no extension, so it is served as `application/octet-stream` rather than as a page. Zone features that rewrite HTML, such as the AI Search tags on zer0state.com, then leave its bytes and its published checksum unchanged. The zone's Web Analytics also injects a beacon script into each page. The pages' content policy blocks it, and [the work order](handoff/NEXT.md) describes how to exclude the hostname. Each header is set by one rule only, because Cloudflare joins repeated values with commas. The document's own policy still blocks every connection, so visitors' files stay in their browser.

[`wrangler.jsonc`](../wrangler.jsonc) serves that folder as a Cloudflare Worker with static assets only, on the custom domain `cantus.zer0state.com`. The `workers.dev` and preview addresses are off. Unknown paths get `404.html` with status 404. `npm run deploy:web` packages the page and deploys it with Wrangler 4.175.0 using existing Cloudflare credentials: a Wrangler login on the executing machine or `CLOUDFLARE_API_TOKEN` (with `CLOUDFLARE_ACCOUNT_ID` when account discovery is ambiguous), normally supplied by the environment or ignored `.env`. Deploying creates or updates the Worker, and on first deploy the DNS record and certificate. It publishes the page, so run it only with the owner's agreement. Hosted CI does not deploy.

For a credentialed handoff, use [DEPLOYMENT.md](../DEPLOYMENT.md). It gives the clean-checkout preflight, production command, optional `.env.example`, post-deploy `npm run verify:deploy` checks and report-back requirements. The verifier is read-only and needs no credentials.

To try the hosted form locally, run `npm run package:web` and then `npx wrangler@4.175.0 dev --ip 127.0.0.1 --port 8799`. Open http://127.0.0.1:8799/, then `/live/` and both downloads, and stop the process with Ctrl+C. `npx wrangler@4.175.0 deploy --dry-run` lists the files that would be uploaded.

## Open the local document

Open **Cantus Live.html** locally. For browsers requiring localhost for media devices, first copy just that HTML to an empty directory, change into that directory and run `python -m http.server 8077 --bind 127.0.0.1`. Open [the loopback document](http://127.0.0.1:8077/Cantus%20Live.html) and stop the process with Ctrl+C when finished. Keep private files, repositories and projects outside that directory.

## Check reader and room changes

For a quick check of the [room panels and York listener heights](validation/Panels.md), run `node --test live/tests/panels.test.mjs live/tests/york-panel.test.mjs`. The browser check also moves between Centre and R02 using the actual selectors.

Run `npm run verify:imports` to build the QA document once and exercise both the MusicXML, recording and project checks and the direct PDF and image checks in Chromium. The checks may write to reports/creator. Use `npm run verify:creator` or `npm run verify:scans` for one suite. Run `npm run verify:architecture` to exercise all twelve rooms and accessibility checks. Run `npm run reproduce:study` to deterministically export the `cantus/architecture/2` Returning Court study (`Design.json`, `Building.glb`, clipped `Blueprint.svg`, four millimetre DXFs including `Developed-Section.dxf`, `Columns.csv`, and `Share-Plate.svg`), then verify DXFs with `python3 live/dxf_verify.py` and Blender 5.x bounds/renders with `blender --background --factory-startup --disable-autoexec --offline-mode --python-exit-code 1 --python live/blender_compare.py -- <export_dir> <out_dir>`. The [architecture guide](Architecture.md) lists the slower checks against numerical reference data.

For coverage on Node 26, set CANTUS_FIELD_BENCH as above. Use the following command to measure the unit tests.

~~~sh
node --test --experimental-test-coverage --test-coverage-include="live/**/*.mjs" --test-coverage-exclude="live/tests/**" --test-coverage-include-all live/tests/*.test.mjs
~~~

This includes modules that the unit tests never load. It excludes execution in the browser and separate worker processes. With the optional coverage.py tool, run `python -m coverage run --source=engine,cantus,check_project -m unittest discover -s tests` followed by `python -m coverage report`. Python coverage excludes Blender and the desktop window.

## Reproduce graphics and audio tests

See [native compatibility](validation/Compatibility.md) for the Firefox and Safari tests, the two launch routes, independent Blender and CAD checks and limits of each result.

The [direct import checks](validation/Direct-import.md) compare Chromium, Firefox and WebKit. After `node live/build.mjs --qa` run `node live/scan-parity.mjs --firefox` with the Playwright browsers installed. Append local scans as additional arguments. The report contains names, hashes and counts. Keep personal filenames and reports private. For the release use `node live/native-flow.mjs webkit --drop` and `node live/native-flow.mjs webkit --file-list`. The `gecko` target uses Playwright Firefox. The `firefox` target uses the installed Firefox and geckodriver.

Use `npx playwright install chromium` on supported hosts or point `CANTUS_CHROME` to an existing Chrome or Chromium executable. Playwright 1.56.1 rejected Ubuntu 26.04. Playwright 1.66.0 lists it as a supported host, but its browser install there has not been tried. The native CI jobs use the runner's browser. These shell examples select the browser for the current terminal session.

~~~sh
# Linux
export CANTUS_CHROME="$(command -v google-chrome || command -v chromium)"
# macOS
export CANTUS_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
~~~

Set `CANTUS_SPECTRUM` to a classic project’s spectrum.csv to include that end-to-end check. See [platform verification](validation/Platforms.md) for the runs and their limits.

~~~sh
npm run verify
npm run verify:audio
node live/soak.mjs
npm run film
~~~

Verify builds both versions and exercises the QA document plus the release UI. The QA version exposes an inspection object to the tests. It is excluded from the release. The audio verifier starts a transient loopback-only server with two source modules and a generated microphone fixture. It accepts `--record reports/score-return.webm` when invoked directly. It requires a Chromium build that supports the fake capture test device. Soak uses the QA document and runs for three real minutes. Film also needs FFmpeg with libx264 and AAC encoders. It samples the simulated camera once per tick, renders 1,080 frames, then captures a second playback of the same score and route using Web Audio. Only the last 1.9 seconds of the audio fade. These development tools replace generated files of the same names in reports/. Copy results you need to keep before repeating a run.

For the classic worker, run `python tests/smoke_blender.py` with Blender 5.3 installed. For an editable snapshot of a Live hall, export the OBJ, then use Blender in background mode from the repository root. Use an unused output directory.

~~~sh
blender --background --factory-startup --disable-autoexec --offline-mode --python-exit-code 1 --python live/blender_session.py -- Cantus-hall.obj ImportedHall
~~~

On Windows, replace blender with `& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe"` in PowerShell if it is absent from PATH. The importer accepts only the bounded Live triangle subset. It reads the triangle groups back through Blender's OBJ importer, supplies an independent floor, materials, area lights and camera, saves a compressed native scene, reopens it and renders Interior.png. It rejects a pre-existing output directory. Do not use it for arbitrary third-party meshes. Open the resulting blend to edit surfaces. Reproduction of the procedural rules requires the separate session.

## Code map

| Module | Responsibility |
|---|---|
| live/atlas/studio.mjs and interface.mjs | Architecture workspace, room state, local file commands, panel selection and room controls |
| live/atlas/panel-controls.mjs | Shared form and display markup |
| live/atlas/panel-evidence.mjs and panel-physics.mjs | Survey comparisons, listening positions, acoustic controls and metrics |
| live/atlas/study-actions.mjs | Room, evidence and ranked seat selection without renderer effects |
| live/atlas/catalog.mjs, buildings.mjs, east.mjs and fabric.mjs | Configuration, room prototypes and surfaces in metres |
| live/atlas/paths.mjs, decay.mjs, outdoor.mjs and jobs.mjs | Acoustic paths, response estimates and background studies |
| live/maker/designer.mjs, input.mjs, score-pages.mjs and canvas-encode.mjs | Create workspace, recording/notation/document boundaries and pure-JS `fflate` PNG fallback for `canvas.toBlob` |
| live/maker/analysis.mjs, spiral-array.mjs, midi.mjs, abc.mjs and schema.mjs | High-resolution onset/recurrence analysis (`cantus-analysis-1`), Chew's Spiral Array tension, HPSS multi-F0, native MIDI/ABC parsers, `cantus/architecture/2` schema, unified opener router and immutable revisions |
| live/maker/proposals.mjs, proposals/adaptive-grammar.mjs, proposals/precedent-bridge.mjs, craft.mjs and walker.mjs | Returning Court, Branching Hall, Excavated Terrace, Adaptive Grammar, unified walkable Cymatic Hall & 12 historical precedents, beveled 3-scale tectonic detailing (`J-01..J-08`) and swept-collision walking |
| live/maker/materials.mjs, material-palettes.mjs, procedural-materials.mjs, environments.mjs, daylight.mjs, csm-shadows.mjs, studio-light.mjs, hybrid-light.mjs, path-tracer.mjs, foliage-instanced.mjs and world-view.mjs | 7 real-time TSL architectural representations, 6 render-only procedural environments, Nishita cloud sky / Chiaroscuro / Nocturne starfield / Solar Clock / DF% audit, 3-cascade CSM, MRT WebGPU pipeline (SSGI/SSR/Bloom/Contact Shadows/FXAA), spatial sub-patch radiosity, WGSL BVH path tracer + 3-pass À-Trous denoiser, instanced foliage and WebGPU/WebGL 2 viewport |
| live/maker/cymatics-engine.mjs, cymatic-sand.mjs, surface-fields.mjs and water-surface.mjs | Rectangular Chladni & polar Bessel dome/rose eigenmodes, 7 ancient-site presets, architectural nodal alignment, render-only GPU cymatic sand migration, world-space TSL stone relief and Faraday standing-wave water caustics |
| live/maker/acoustics.mjs, art-solver.mjs, inverse-acoustics.mjs and experience.mjs | Coupled multi-cell acoustics (UTD/Maekawa diffraction, FOA binaural Ambisonics, ART surface radiance/clarity, inverse T30 tuning) and accessible HUD drawers (Inspect, Score, Light, Sound, Cymatics Lab, 3D Print Studio) |
| live/maker/exchange.mjs, exchange/study-model.mjs, exchange/ifc.mjs, live/reproduce-study.mjs, live/dxf_verify.py and live/blender_compare.py | `cantus/architecture/2` GLB, OpenBIM IFC 4.3, carved 3D-print study models & standalone cymatic plaques (`.3mf`/`.stl`/`.obj`/`.svg`), mm DXFs (+ Developed Walk Section), clipped Blueprint/Share Plate, CAD verifier and Blender Cycles parity check |
| live/maker/reader.mjs, staff.mjs, heads.mjs and score-events.mjs | Page recognition, review and conversion to the shared frequency representation |
| live/maker/plate.mjs, building.mjs and drawings.mjs | Plate response, geometric mapping and plan and section cuts for export |
| live/concert.mjs | One simulation tick, input normalization, score transport, controlled coupling, timeline validation, measurements and OBJ serialization |
| live/dsp.mjs and live/audio.mjs | Spectral and pitch measurement, score performance, input lifecycle and stereo return |
| live/fields.mjs | Box modes, numerical grids, boundary updates and chain response |
| live/form.mjs and live/mesh.mjs | Stateful bay growth, connectivity and swept surfaces |
| live/worker.mjs | Mesh calculation on a worker, transferable coordinate arrays |
| live/render.mjs and live/shaders.mjs | Three.js, mirror and depth targets, display shader, camera poses |
| live/layout.html, style.css, panels.mjs and main.mjs | Interface, controls, playback, walk constraints and export |
| live/tests, bench.mjs, browser.mjs, verify-audio.mjs and soak.mjs | Unit, property, integration, endurance and browser evidence |
| cantus.py, Cantus.pyw and engine/ | Classic recording, drawings, checked background export and desktop entry |

## Session contract

A cantus/1 record includes the demonstration index, effective initial controls, cursor in 30 Hz ticks, sorted distinct control changes, measured frames if applicable and inspection snapshots. Changes at tick t take effect before advancing to t+1. Only known keys and domains are accepted. Source, seed and profile are fixed for a reconstruction. Retrospective changes can replace later edits. UI preferences, output volume, the instantaneous lighting state, device state, motion path and camera orientation are outside the reconstruction contract.

A measured row has 18 integers from 0 to 65,535. The order is RMS, centroid, fundamental, confidence, flux, entropy, coherence, sustain, consonance, onset and eight bands. Centroid expands against 48,000 Hz and fundamental against 24,000 Hz. Other channels have unit scale. Quantization occurs before simulation for live sources. BPM, partial arrays and other diagnostic-only details are omitted. The score uses the embedded historical sequence and synthesis parameters. A session with a new algorithm or historical-note interpretation needs a format migration before claiming compatible reproduction.

Compare the same engine and runtime for exact state hashes. Across browser and Node builds use field tolerances and mesh comparisons. The browser-to-Node snapshot check returned byte-identical OBJ text while a few floating-point accumulators differed at the scale of machine precision. The architecture and examples do not guarantee sample-identical real-time playback.
