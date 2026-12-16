# Next work order

Updated 16 December 2026 on `mac/native-verification`. Evidence: [native Mac run](../validation/Mac-native.md).

## Needs the owner

1. Hosted CI is not starting. Every job since pull request 2 was refused for an account payment or spending limit. Fix it under GitHub **Settings → Billing and plans**, then rerun CI on the open pull request.
2. Safari automation is off on the M4 Mac. To allow it, run `sudo safaridriver --enable` or tick **Allow remote automation** under Safari **Settings → Developer**.

## Next for an agent once Safari automation is on

On the M4 Mac from this branch, after `npm ci --ignore-scripts` and `npm run build`, run each command separately and add the results to `docs/validation/Mac-native.md`.

~~~sh
node live/safari-access.mjs
node live/native-flow.mjs safari --selected
node live/native-flow.mjs safari --file-list
node live/native-flow.mjs safari --drop
~~~

## Next for a person at the Mac

From the extracted `dist/Cantus-macOS.zip`, run `sh "./Start Cantus Live.command"`. Choose `Try/Scan.pdf` with the Safari picker, then drag `Try/Score #1.png` from Finder onto the designer. Record the displayed name, whether **Review detected notes** shows one A4, and whether the ZIP downloads. If either step fails, repeat it with `sh "./Open File in Safari.command"`.

## Waiting

Dependabot pull requests 1, 3, 4 and 5 have no CI result until hosted runners start again.
