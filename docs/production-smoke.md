# Production smoke tests

## Checking 3D coverage

Scheduled runs and PRs use macOS 15 for Intel machines. For a manual comparison, choose macOS 26 under `intel_image`. Check the driver startup logs before interpreting a failed run as a rendering issue.

On Intel Macs the standard run keeps the installed browsers' normal graphics selection. A separate Firefox software profile checks real library camera changes even when automatic graphics selection uses the creator fallback. This library check does not certify the more demanding generated walkthrough. Select `strict_intel` in a manual dispatch to require that walkthrough on both Intel browsers. The strict run allows Firefox software rendering, and fails on fallback, timeout, or missing frames.

The test opens the example, returns to the library, and reads a row of rendered pixels from the WebGL 2 canvas. Look for `Verified rendered WebGL 2 library pixels`, the renderer and shader precision under `Graphics`, and a final `Production PASS` ending in `3D`. A creator fallback pass covers navigation and file handling only. Set `CANTUS_REQUIRE_3D=true` for a strict local run.

Windows Firefox uses a temporary profile that permits software rendering. Intel Mac jobs report the Metal devices available to the VM and use an 800 × 640 window. If the browser falls back, compare the fresh canvas probes on the static homepage. A working probe reads back an opaque red pixel and reports a nonzero shader precision. These probes never substitute for the application rendering test.

## Running the suite

[Production smoke](https://github.com/scrimshawlife-ctrl/Cantus/actions/workflows/production-smoke.yml) checks https://cantus.zer0state.com/ daily at 15:23 UTC, on pull requests changing the test harness or dependencies, and on manual dispatch. It has read-only access and no deployment step. A green result describes the deployed site. The ordinary CI workflow tests the proposed application code.

After a release, choose **Run workflow** and enter the revision shown in the production footer to catch a stale deployment. Without a revision the test reads the first footer and requires the same revision throughout. It checks the published SHA256SUMS.txt against both homepage cards and browser downloads, then verifies the archive manifest and identical offline HTML.

Chrome and Firefox open saved HTML directly. Safari uses the Mac launcher's single-use loopback server, which exits before the test imports the included WAV. Safari saves files to Downloads. Use a disposable host for local runs. With Node 26, Python 3, the browser and its driver installed, run `npm ci --ignore-scripts` followed by `node live/tests/run-production.mjs chrome`, substituting `firefox` or `safari` as needed. Set `CANTUS_EXPECT_REVISION` to pin the revision.

The history test clicks temporary links inside the test tab before using native Back and Forward. [WebKit can skip script-created history entries without user activation](https://bugs.webkit.org/show_bug.cgi?id=248303#c6). The test also changes fragments directly and checks that manual edits survive navigation. Hosts without WebGL 2 exercise the creator fallback. Inspect the Production PASS line for the revision, browser and rendering mode.
