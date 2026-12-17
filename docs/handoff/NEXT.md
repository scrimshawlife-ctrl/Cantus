# Next work order

Updated 17 December 2026, after the first hosted CI run since pull request 2. Evidence: [native Mac run](../validation/Mac-native.md) and [hosted runs](../validation/Mac-native.md#hosted-ci-while-public).

## Needs the owner

1. Decide whether to publish the site at `https://cantus.zer0state.com`. It holds a landing page, Cantus Live at `/live/`, and the Mac kit and offline page as downloads. The repository is private, but the site carries the whole browser application and the Mac kit's desktop scripts. `npm run deploy:web` deploys it from the Mac. After a deploy, load `/`, `/live/` and both downloads in Safari and Chrome, check that `http://` redirects to `https://`, compare each download with `/download/SHA256SUMS.txt`, and record the result in [the Mac report](../validation/Mac-native.md#hosted-page).
2. Hosted CI does not start while the repository is private. Every job since pull request 2 was refused for an account payment or spending limit. On 17 December 2026 the repository was made public for about an hour so CI could run, then made private again. Fix billing under GitHub **Settings → Billing and plans** before relying on CI again.

## Next for an agent once hosted CI runs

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
