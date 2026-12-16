# Next work order

Updated 16 December 2026 on `mac/native-verification`. Evidence: [native Mac run](../validation/Mac-native.md).

## Needs the owner

1. Hosted CI is not starting. Every job since pull request 2 was refused for an account payment or spending limit. Fix it under GitHub **Settings → Billing and plans**, then rerun CI on the open pull request.

## Next for an agent once hosted CI runs

1. Confirm the Safari 27.2 native jobs pass `node live/native-flow.mjs safari --file-list` and `--drop` with the Safari-only one-level PNG allowance in `live/tests/file-events.mjs`. Record the changed-value count each job prints. If the step exceeds one gray level, the check fails and prints the step. Investigate before widening it.
2. If the `f65ad620…` PNG variant seen once on macOS 26 recurs, capture its step size with the method in the Mac report.

## Next for a person at the Mac

From the extracted `dist/Cantus-macOS.zip`, run `sh "./Start Cantus Live.command"`. Choose `Try/Scan.pdf` with the Safari picker, then drag `Try/Score #1.png` from Finder onto the designer. Record the displayed name, whether **Review detected notes** shows one A4, and whether the ZIP downloads. If either step fails, repeat it with `sh "./Open File in Safari.command"`.

## Waiting

Dependabot pull requests 1, 3, 4 and 5 have no CI result until hosted runners start again.
