# Linux, macOS and Windows checks

Use the [desktop setup](../../README.md#classic-desktop-setup) to launch a release. The [native workflow runs](https://github.com/scrimshawlife-ctrl/Cantus/actions/workflows/ci.yml?query=branch%3Atest%2Fplatforms-641b110) include separate browser and Blender jobs. A successful render by itself does not exercise PDF import.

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
