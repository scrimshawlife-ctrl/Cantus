# Next work order

Updated 16 December 2026 on `mac/native-verification`. Evidence: [native Mac run](../validation/Mac-native.md).

## Needs the owner

1. Hosted CI is not starting. Every job since pull request 2 was refused for an account payment or spending limit. Fix it under GitHub **Settings → Billing and plans**, then rerun CI on the open pull request.

## Next for an agent once hosted CI runs

1. Confirm the Safari 27.2 native jobs pass `node live/native-flow.mjs safari --file-list` and `--drop` with the Safari-only one-level PNG allowance in `live/tests/file-events.mjs`. Record the changed-value count each job prints. If the step exceeds one gray level, the check fails and prints the step. Investigate before widening it.
2. If the `f65ad620…` PNG variant seen once on macOS 26 recurs, capture its step size with the method in the Mac report.

## Next for a person at the Mac

From the extracted `dist/Cantus-macOS.zip`, run `sh "./Start Cantus Live.command"`. Choose `Try/Scan.pdf` with the Safari picker, then drag `Try/Score #1.png` from Finder onto the designer. Record the displayed name, whether **Review detected notes** shows one A4, and whether the ZIP downloads. If either step fails, repeat it with `sh "./Open File in Safari.command"`.

## Dependabot pull requests

Hosted CI has not run on them. Each was checked on the M4 Mac on 16 December 2026, in a detached worktree at its head. All four are one commit ahead of `main` at `f597f1f`. This repository has no standing grant, so merging is the owner's call.

| Pull request | Head | Checks on the Mac |
| --- | --- | --- |
| 1, numpy 2.3.4 → 2.5.5 | `7f5dfac` | Fresh Python 3.13 venv with `--require-hashes`. 22 unittest tests passed and `ruff check .` was clean. |
| 3, playwright 1.56.1 → 1.66.0 | `10ede69` | `npm ci --ignore-scripts`, `npm run build`, `npm test` (150 tests: 149 passed, the opt-in timing sample skipped) and `npm run verify:imports` with installed Chrome 159 all passed. |
| 4, three 0.180.0 → 0.187.0 | `9745938` | The same four steps passed, including 13 same-mesh export packages and GLB in `verify:imports`. |
| 5, esbuild 0.25.12 → 0.28.2 | `825b1f8` | The same four steps passed. |

These runs did not cover Windows, Linux, the native Firefox and Safari jobs or the Blender job.
