# Linux, macOS and Windows checks

This record describes an earlier build. The [subsequent compatibility review](Compatibility.md) covers Intel Macs, Linux ARM64, Safari and Firefox.

Use the [desktop setup](../../README.md#classic-desktop-setup) to launch a release. The [native workflow runs](https://github.com/scrimshawlife-ctrl/Cantus/actions/workflows/ci.yml?query=branch%3Atest%2Fplatforms-641b110) include separate browser and Blender jobs. A successful render by itself does not exercise PDF import.

## Native results

All six jobs passed in [run 49701042154](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49701042154). These results cover the versions below. They do not establish support for every browser, Linux distribution or processor.

| Host | Observed results |
| --- | --- |
| [Ubuntu 26.04.1 x64](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49701042154/job/153098180106) | 140 Node and 19 Python tests passed. Tk 8.6 and Chrome 158.0.8127.88 passed startup and import tests. The [room job](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49701042154/job/153098180077) used SwiftShader. At York the moving preview dropped to 683 × 410 and returned to 1366 × 820 at pause. |
| [macOS 15.8.3 arm64](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49701042154/job/153098179638) | 140 Node and 19 Python tests passed. Tk 8.6 and Chrome 158.0.8127.108 passed. The Metal renderer held 1366 × 820 during growth and after pausing. |
| [Ubuntu 24.04.5](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49701042154/job/153098180083) and [macOS 15.8.3](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49701042154/job/153098180028) | Blender 5.3.0 rendered both styles. The vaulted drawing had 296 plan entities and 2,802 sheet entities. The terraced drawing had 216 and 1,805. Both hosts checked 40 pier locations for each style. |
| [Windows x64](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49701042154/job/153098179987) | The build and all 159 tests passed. Separate Windows desktop, browser and Blender results are in the verification archive. |

On Linux and macOS both browser suites verified PDF, PNG, JPEG, WebP, MusicXML, MXL and WAV input, edits, recovery, reload, 13 same-mesh export packages and all twelve reference rooms. Both reported `{"errors":[],"layout":[],"axes":[]}`. These are automated checks. The [platform lock](../../requirements-dev.txt) also passed cross-download checks on Intel macOS and ARM64 Linux, which were not run natively.

## Local comparison

The working branch `maintenance/cantus-platforms` starts at `641b110`. Local `a94324a` and [private test commit d20f1ea](https://github.com/scrimshawlife-ctrl/Cantus/commit/d20f1eadb297c1c56b0a88a59a43658f17b3caf5) share Git tree `4b543085378db24a9982578e8e9e0459b6de7877`. The private branch starts with one snapshot of earlier local work. The local branch retains those commits individually. Main was left untouched. This record and the final maintenance notes are separate from the tested source.

| Windows measure | Initial | Platform build |
| --- | ---: | ---: |
| Build / Node / Python wall time in ms | 1,312 / 6,050 / 4,234 | 1,376 / 6,023 / 4,238 |
| Node / Python tests passed | 137 / 13 | 140 / 19 |
| Failures / skipped | 0 / 0 | 0 / 0 |
| Node line / branch / function coverage, % | 52.94 / 92.76 / 86.37 | 53.45 / 92.54 / 86.64 |
| Python statement coverage | 44% | 45% |
| Ruff findings / format mismatches | 0 / 0 | 0 / 0 |
| Existing one-off JS lint findings / import cycles | 2 / 0 | 2 / 0 |
| Offline HTML bytes | 3,829,101 | 3,829,637 |
| Code files / non-comment lines | 139 / 32,970 | 143 / 33,260 |

Times are single samples with the timing probe enabled. The [earlier method](Quality.md#hotspots-and-deletion-review) counts code and tests, excluding the new ten-line shell launcher. The three longest files remain mesh.mjs, survey-report.mjs and audio.mjs. Initial unit coverage comes from the [same starting tree](Panels.md). Browser and Blender checks run separately. There is no configured type checker. The five direct npm dependencies, 45 locked entries and two direct Python test packages retain their versions. The extra wheel hashes authorize additional builds of those same releases. Advisory and outdated counts in the prior record remain historical. No tracked files were removed.

## Failures and corrections

The first desktop run returned `FAILED (failures=3, errors=2)`. The explicit application path raised `FileNotFoundError: Select the Blender executable.` The file chooser now accepts a macOS bundle. The Linux path check keeps the alias passed to a command dispatcher, rejects a non-executable before writing a project, and tries GIO if xdg-open is unavailable. The virtual picker and opener tests exercise paths with spaces and non-ASCII characters.

The first Apple silicon wheel download returned `THESE PACKAGES DO NOT MATCH THE HASHES FROM THE REQUIREMENTS FILE`. PyPI verified the extra hashes. Binary-only downloads with hash verification succeeded for macOS ARM64 and x64, Linux ARM64 and x64 and Windows x64.

The browser showed `Preparing the hall…` with JavaScript disabled and suggested a Windows command file without WebGL. Both cases now have visible platform-independent guidance and production checks in `live/atlas-browser.mjs`.

The [first hosted run](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49695847035) reported `Playwright does not support chromium-headless-shell on ubuntu26.04-x64`. The replacement run superseded the macOS download. The [second run](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49696647519) used Chrome already installed on the runners. macOS passed. Linux returned `locator.click: Timeout 12000ms exceeded` while waiting for Create. That log did not identify the underlying graphics error. The Linux job now selects the CPU graphics driver explicitly, and the browser checks surface the startup message before looking for a button.

In the [third run](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49697807096/job/153087329021) Linux verified 13 model packages and the printed-page checks. Opening another workspace to exercise older browser APIs returned `page.goto: Timeout 30000ms exceeded`. The compatibility test now closes the completed editor and asserts that its browser context has been released before opening the next one. The timeouts and assertions remain in force. Linux room tests have a separate runner so a problem in one suite cannot prevent the other from running.

## Living preview

On the [fourth run](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49699415476) the complete import suite passed on both platforms. The independent Linux room test found the Close button after four York growth updates but timed out waiting for it to become stable. The default 12-second interaction limit remains in force. The [final room check](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49701042154/job/153098180077) exercised the same button and checked the resolution after pause.

The instrument now allows input to run before another redraw if consecutive growth frames take more than 250 ms. On that slow path, only the moving preview uses half the width and height until pause or a switch to a static room. A controlled 400 ms delay produced a 683 × 410 preview at 1366 × 820, then restored 1366 × 820 at pause. The acoustic response, structural data, listener pose and mesh objects matched throughout this controlled test with the simulation clock held constant. Still capture and geometry exports retain their separate settings.

On Windows with software WebGL, four consecutive York updates each reused eight of eight materials after the fix. The original renderer reused zero. Obsolete geometry and unused finishes are still disposed. Local Close latencies were 75 ms before and 57 ms after, each from one run. Those times do not reproduce the hosted timeout or predict performance on a user's GPU.

## Distribution

The release HTML has SHA-256 `00e156c4ad7a66462008e8abec57e734131549d784bf9aa76ee1f0e3989d4181`. The staged checkout, local build and both archives contain identical bytes. The two archives have the same 16 files with Unix mode 0755 on the launcher. They include only the runtime, guide, example assets and launchers. After extraction on Windows to a path with spaces, a hash sign and non-ASCII characters, the package checks opened the Tk previews, opened the guide, followed its local link and read a one-note PDF in the production build. Both copies exported ten files including a GLB, an SVG sheet and three DXFs. No requests left the browser, and the production build lacked the test bridge.

The first packaging check launched the Blender Python interpreter, which produced `ModuleNotFoundError: No module named 'tkinter'`. Selecting the installed desktop interpreter explicitly resolved that test harness problem. On Windows, the Linux archive also produced a vaulted Blender project and the macOS archive produced a terraced project. The same drawing counts and 40 pier locations were verified in both workflows. Native jobs run from source and the extracted archive checks run separately. OS quarantine prompts, double-click file associations and physical GPU performance were outside these checks.

## What the jobs cover

| Host | Checks |
| --- | --- |
| macOS 15, Apple silicon | Python 3.13 and Node 26 suites, Tk startup, both previews, picker, local Chrome, PDF and image recognition, audio and score import, exports, accessibility and navigation. A separate job mounts the official Blender 5.3.0 disk image and passes Blender.app to the real worker. |
| Ubuntu, x64 | Current runner for the suites and Chrome. Xvfb hosts Tk. Chromium's [SwiftShader OpenGL ES driver](https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md) provides WebGL on the headless test host. A separate Ubuntu 24.04 job runs the Blender 5.3.0 binary from the Linux tarball. |
| Windows, x64 | Python and Node suites and the offline build. Local checks also exercise Tk, Chromium and both Blender renders. |

The smoke app opens both previews with Tk. It substitutes a path for the interactive file dialog and intercepts the preview link so an external application cannot steal focus. Linux also exercises a real symlink. The browser jobs use the [runner's Chrome](https://github.com/actions/runner-images) with the pinned Playwright API. Driver switches apply only to the tests. The release HTML does not set browser flags.

On both rendering hosts CI checks the downloaded [Blender archive](https://download.blender.org/release/Blender5.3/) against a pinned SHA-256 before using it. The worker renders both hall styles, exports an editable scene, mesh and drawings, then reads the drawing entities and project data back. Blender jobs run on platform test branches and manual workflow dispatch. Regular pull requests still run the unit and browser matrix.

## Reproduction

Follow [Contributing](../../CONTRIBUTING.md) to install the pinned test tools. Their macOS and Linux hashes come from [NumPy 2.3.4](https://pypi.org/project/numpy/2.3.4/#files) and [Ruff 0.17.7](https://pypi.org/project/ruff/0.17.7/#files). In the source folder use the following commands after setting [the browser path](../Developer.md#reproduce-graphics-and-audio-tests).

~~~sh
npm ci --ignore-scripts
npm run build
CANTUS_FIELD_BENCH=1 npm test
python3 -m unittest discover -s tests -v
python3 tests/smoke_desktop.py
npm run verify:imports
npm run verify:architecture
python3 tests/smoke_blender.py
~~~

On a headless Linux test machine prefix the Tk check with `xvfb-run -a`. To reproduce the Linux CI graphics path set `CANTUS_TEST_GL=software` only for the two automated browser checks with the bundled test fixtures. Real hardware, other browser engines, interactive OS dialogs and file associations require separate checks. Downloading a wheel for an architecture verifies its hash only.
