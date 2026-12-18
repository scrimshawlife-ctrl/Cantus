# Cantus handoff

Use the [release notes](../../CHANGELOG.md) for version changes and the [production smoke workflow](../production-smoke.md) to check a deployment. [Build 1f9f922](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/50236392189) passed all nine production browser jobs. The hostname-specific analytics exclusion was already applied. The [native compatibility run](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/50217798324) also passed on both Apple silicon runners.

## Historical RC 11 work order

The following notes preserve the original release investigation. Check the current results above before acting on older failures.

Updated 17 December 2026, after **Architecture 2.0 RC 11** (`cantus/architecture/2`, PR #17 merged to `main` at `af40c6b`) and live site deployment to `cantus.zer0state.com`. Evidence: [RC 11 release handoff](RC11-RELEASE-HANDOFF.md), [capability matrix](../validation/Capability-Matrix.md), [native Mac run](../validation/Mac-native.md) and [hosted runs](../validation/Mac-native.md#hosted-ci-while-public).

## Completed in RC 11 (PR #17)

- Shipped `cantus/architecture/2` walkable music-driven architecture (**The Returning Court**, **The Branching Hall**, **The Excavated Terrace**), high-resolution local analysis (`1,200/1,200` event recovery `< 1 ms`, `108/108` audio burst detection `3.37 ms` median), PBR daylight/overcast/clay rendering, swept-collision Free/Follow/Reverse/Inspect walking, coupled multi-cell room acoustics, clipped A2 Blueprint + Developed Walk Section + 4 mm DXFs + Blender 5.0.1 Cycles verification (`0.000000 m` bounds diff), and 3-cycle independent critique (`38.75 → 67.50 → 87.50 / 100` PASS).
- Added defensive `encodeCanvasBlob` (`toBlob` → `toDataURL` → pure-JS `fflate` `zlibSync` PNG fallback + diagnostic logging in `live/maker/canvas-encode.mjs`) wired into `score-pages.mjs` and `designer.mjs` to mitigate the Arm Safari 27.2 `canvas.toBlob` null issue (item 5 below still awaits verification on a real Arm macOS runner).
- Verified locally: `npm test` (`230/230`), `python3 -m unittest` (`22/22`), `verify:audio`, `verify`, `verify:imports`, `verify:architecture`, `12/12` DXFs, `0` `axe-core` violations, `package:mac`, and `package:web`.

### Owner notes at RC 11

1. The site has been live at `https://cantus.zer0state.com` since 17 December 2026 ([checks](../validation/Mac-native.md#deployed)). The zone's Web Analytics automatic setup injects its beacon into every page. The pages' content policy blocks it before it loads, so no analytics run, but each page logs one console error. To remove it, open **Web Analytics → Manage site** for zer0state.com, then **Advanced options → Add rule**, and disable it for the hostname `cantus.zer0state.com`. Do not add `Cache-Control: no-transform` instead: it also turns off Cloudflare's compression, which takes `/live/` from 1.19 MB to 3.89 MB on the wire.
2. Secret scanning with push protection, private vulnerability reporting and Dependabot alerts were turned on for the public repository on 17 December 2026. Dependabot security updates, which open fix pull requests automatically, remain off; turn them on under **Settings → Code security** if wanted. Check the **Security** tab for alerts after the first full secret scan.
3. The repository has been public under the MIT License since 17 December 2026, and hosted CI runs on public repositories without the billing limit that refused every job from pull request 2 onward. If the repository is ever made private again, fix billing under GitHub **Settings → Billing and plans** first.

### Hosted CI investigation at RC 11

1. The first full CI run on `main` passed on Windows, Ubuntu and macOS 15, including the Linux room suite and Blender 5.3 on Ubuntu 24.04 and macOS 15. The native workflow's desktop jobs passed on Ubuntu 26.04 Arm and macOS 15 Intel. Its browser jobs all failed there. Pull request 10 fixed the test harness, and item 5 describes the failure that remains.
2. Safari 27.2 on macOS 15 Intel now passes `--file-list` and `--drop`. Confirm the Arm jobs pass `node live/native-flow.mjs safari --file-list` and `--drop` with the Safari-only one-level PNG allowance in `live/tests/file-events.mjs`. Record the PNG hash prefix and changed-value count each job prints. If the step exceeds one gray level, the check fails and prints the step. Investigate before widening it.
3. On macOS 26, Safari's PNG page usually prints `205d9533` at 386,989 changed values. One other variant recurs: `f65ad620` at 264,157 changed values. It appeared again on 17 December in `--drop`, which ties the earlier unprinted hash at 264,157 values to it. Both variants stay within one level. Record the hash if either recurs.
4. `npm run verify:architecture` failed once on the Mac while other checks ran at the same time, and the assertion message was lost. It then passed 22 times, including under full CPU load and the same concurrent checks. If it fails again, keep the full log. The growth check now names its series. The [Mac report](../validation/Mac-native.md#architecture-suite-repeats) lists the margins of the two timing checks.
5. Safari 27.2 on the Arm runners (macOS 15 and macOS 26) cannot encode a canvas in the application. Through the Finder launcher route every file was read, but `canvas.toBlob` returned null: PDF and PNG stopped with "Cannot preview the score" (`live/maker/score-pages.mjs`), and MusicXML with "Plate image could not be encoded" (`live/maker/designer.mjs`), which uses no scan at all. The same build passed every Safari step on macOS 15 Intel, and Safari 26.3.1 on the M4 Mac passes. The last green Arm run, at `780c534` on the same runner image and Safari 27.2, also passed, and every Arm run since `42a3a1a` has failed. Start by logging the canvas size and `toBlob` result for one file on an Arm runner, then compare `780c534` with `42a3a1a`. [Run 49962842864](https://github.com/scrimshawlife-ctrl/Cantus/actions/runs/49962842864) has the logs.
6. Fixed in pull request 10: Firefox 162 `--drop` failed because geckodriver runs scripts in an Xray sandbox, so the batch check's `Worker.prototype` patch never reached the page. It now patches the page's prototype through `wrappedJSObject` and passed on Ubuntu 26.04 Arm and macOS 15 Intel. The Safari job now opens the application through the launcher route on every branch, and `safari-access.mjs` records an empty input instead of throwing.

## Next for a person at the Mac

From the extracted `dist/Cantus-macOS.zip`, run `sh "./Start Cantus Live.command"`. Choose `Try/Scan.pdf` with the Safari picker, then drag `Try/Score #1.png` from Finder onto the designer. Record the displayed name, whether **Review detected notes** shows one A4, and whether the ZIP downloads. If either step fails, repeat it with `sh "./Open File in Safari.command"`.

## Dependency updates

Merged on 16 December 2026: NumPy 2.5.5 (pull request 1), Three.js 0.187.0 (4), Playwright 1.66.0 (3) and esbuild 0.28.2 (5). Pull request 5 conflicted with 3 on adjacent lines of `package.json` and `package-lock.json`. Commit `216d4f5` keeps both new versions. The combined tree passed the macOS CI steps and the Safari and Chromium file flows on the M4 Mac. Results are in [the Mac report](../validation/Mac-native.md#dependency-updates). The built page now takes its Three.js and fflate credits from the installed package.

axe-core 4.14.1 followed without waiting for Dependabot. Its label-in-name rule found two buttons whose labels omitted their visible text. Both were fixed, and `npm test`, `npm run verify`, `npm run verify:imports` and `npm run verify:architecture` passed on the Mac. All five direct npm dependencies were then current.
