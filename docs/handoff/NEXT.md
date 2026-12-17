# Next work order

Updated 17 December 2026, after the first hosted CI run since pull request 2. Evidence: [native Mac run](../validation/Mac-native.md) and [hosted runs](../validation/Mac-native.md#hosted-ci-while-public).

## Needs the owner

1. Decide whether to publish the site at `https://cantus.zer0state.com`. It holds a landing page, Cantus Live at `/live/`, and the Mac kit and offline page as downloads. The repository is private, but the site carries the whole browser application and the Mac kit's desktop scripts. `npm run deploy:web` deploys it from the Mac. After a deploy, load `/`, `/live/` and both downloads in Safari and Chrome, check that `http://` redirects to `https://`, compare each download with `/download/SHA256SUMS.txt`, and record the result in [the Mac report](../validation/Mac-native.md#hosted-page).
2. Hosted CI does not start while the repository is private. Every job since pull request 2 was refused for an account payment or spending limit. On 17 December 2026 the repository was made public for about an hour so CI could run, then made private again. Fix billing under GitHub **Settings → Billing and plans** before relying on CI again.

## Next for an agent once hosted CI runs

1. The first full CI run on `main` passed on Windows, Ubuntu and macOS 15, including the Linux room suite and Blender 5.3 on Ubuntu 24.04 and macOS 15. The native workflow's desktop jobs passed on Ubuntu 26.04 Arm and macOS 15 Intel. Its browser jobs all failed, as items 2, 5 and 6 describe.
2. Confirm the Safari 27.2 native jobs pass `node live/native-flow.mjs safari --file-list` and `--drop` with the Safari-only one-level PNG allowance in `live/tests/file-events.mjs`. Record the PNG hash prefix and changed-value count each job prints. If the step exceeds one gray level, the check fails and prints the step. Investigate before widening it.
3. On macOS 26, Safari's PNG page usually prints `205d9533` at 386,989 changed values. Two other variants appeared once each: `f65ad620…`, and an unprinted hash at 264,157 values. Both stayed within one level. Record the hash if either recurs.
4. `npm run verify:architecture` failed once on the Mac while other checks ran at the same time, and the assertion message was lost. It then passed 22 times, including under full CPU load and the same concurrent checks. If it fails again, keep the full log. The growth check now names its series. The [Mac report](../validation/Mac-native.md#architecture-suite-repeats) lists the margins of the two timing checks.
5. The Safari 27.2 jobs never reached `--file-list` and `--drop` (item 2). The step before them runs `node live/native-flow.mjs safari`, which sets files by SafariDriver's disk path, and those files are unreadable, as documented. On macOS 15 (Arm and Intel) every disk file failed with `NotReadableError`, and the PNG with "Cannot decode this picture". Let the FileList and drop step run after that step fails, for example with `if: matrix.browser == 'safari' && !cancelled()`, so each job records both. On macOS 26, `live/safari-access.mjs` stopped at its first disk file with a synchronous `TypeError`. The input probably held no file. Make the probe record an empty FileList instead of throwing.
6. Firefox 162 failed `node live/native-flow.mjs firefox --drop` on Ubuntu 26.04 Arm and macOS 15 Intel. The batch import itself succeeded, with the expected name and "2 notes · 2 staves · 2 pages", but the hook on `Worker.prototype.postMessage` in `live/tests/file-events.mjs` saw no pixel data, so `hashes` was empty. Find where Firefox's import sends the page pixels, for example a fallback off the worker for `file:` pages, before changing the check. The plain Firefox flow passed with all five formats and ten exports.

## Next for a person at the Mac

From the extracted `dist/Cantus-macOS.zip`, run `sh "./Start Cantus Live.command"`. Choose `Try/Scan.pdf` with the Safari picker, then drag `Try/Score #1.png` from Finder onto the designer. Record the displayed name, whether **Review detected notes** shows one A4, and whether the ZIP downloads. If either step fails, repeat it with `sh "./Open File in Safari.command"`.

## Dependency updates

Merged on 16 December 2026: NumPy 2.5.5 (pull request 1), Three.js 0.187.0 (4), Playwright 1.66.0 (3) and esbuild 0.28.2 (5). Pull request 5 conflicted with 3 on adjacent lines of `package.json` and `package-lock.json`. Commit `216d4f5` keeps both new versions. The combined tree passed the macOS CI steps and the Safari and Chromium file flows on the M4 Mac. Results are in [the Mac report](../validation/Mac-native.md#dependency-updates). The built page now takes its Three.js and fflate credits from the installed package.

axe-core 4.14.1 followed without waiting for Dependabot. Its label-in-name rule found two buttons whose labels omitted their visible text. Both were fixed, and `npm test`, `npm run verify`, `npm run verify:imports` and `npm run verify:architecture` passed on the Mac. All five direct npm dependencies were then current.
