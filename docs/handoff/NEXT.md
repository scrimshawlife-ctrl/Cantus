# Next work order

Updated 16 December 2026, when pull requests 1, 3, 4, 5 and 6 merged into `main`. Evidence: [native Mac run](../validation/Mac-native.md).

## Needs the owner

1. Decide whether to publish Cantus Live at `https://cantus.zer0state.com`. The repository is private, but the page carries the whole browser application. `npm run deploy:web` deploys it from the Mac. After a deploy, load the address in Safari and Chrome, check that `http://` redirects to `https://`, and record the result in [the Mac report](../validation/Mac-native.md#hosted-page).
2. Hosted CI is not starting. Every job since pull request 2 was refused for an account payment or spending limit. Fix it under GitHub **Settings → Billing and plans**, then rerun CI on `main`.

## Next for an agent once hosted CI runs

1. Check the first full run on `main`. The four dependency updates were checked only on the M4 Mac. Windows, Linux, the native Firefox jobs, the hosted Safari 27.2 jobs and the Blender job have not run with them.
2. Confirm the Safari 27.2 native jobs pass `node live/native-flow.mjs safari --file-list` and `--drop` with the Safari-only one-level PNG allowance in `live/tests/file-events.mjs`. Record the PNG hash prefix and changed-value count each job prints. If the step exceeds one gray level, the check fails and prints the step. Investigate before widening it.
3. On macOS 26, Safari's PNG page usually prints `205d9533` at 386,989 changed values. Two other variants appeared once each: `f65ad620…`, and an unprinted hash at 264,157 values. Both stayed within one level. Record the hash if either recurs.
4. `npm run verify:architecture` failed once on the Mac while other checks ran at the same time, and the assertion message was lost. It then passed 22 times, including under full CPU load and the same concurrent checks. If it fails again, keep the full log. The growth check now names its series. The [Mac report](../validation/Mac-native.md#architecture-suite-repeats) lists the margins of the two timing checks.

## Next for a person at the Mac

From the extracted `dist/Cantus-macOS.zip`, run `sh "./Start Cantus Live.command"`. Choose `Try/Scan.pdf` with the Safari picker, then drag `Try/Score #1.png` from Finder onto the designer. Record the displayed name, whether **Review detected notes** shows one A4, and whether the ZIP downloads. If either step fails, repeat it with `sh "./Open File in Safari.command"`.

## Dependency updates

Merged on 16 December 2026: NumPy 2.5.5 (pull request 1), Three.js 0.187.0 (4), Playwright 1.66.0 (3) and esbuild 0.28.2 (5). Pull request 5 conflicted with 3 on adjacent lines of `package.json` and `package-lock.json`. Commit `216d4f5` keeps both new versions. The combined tree passed the macOS CI steps and the Safari and Chromium file flows on the M4 Mac. Results are in [the Mac report](../validation/Mac-native.md#dependency-updates). The built page now takes its Three.js and fflate credits from the installed package.

axe-core 4.14.1 followed without waiting for Dependabot. Its label-in-name rule found two buttons whose labels omitted their visible text. Both were fixed, and `npm test`, `npm run verify`, `npm run verify:imports` and `npm run verify:architecture` passed on the Mac. All five direct npm dependencies were then current.
