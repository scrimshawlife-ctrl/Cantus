---
title: "Do not loosen the architecture suite's timing checks for the one Mac failure"
author: Daniel
date: 2026-12-16
branch: test/architecture-load
cost: { minutes: 41, tokens: 347411 }
id: l-50f44823
scope: repo
status: active
src: agent
touches:
  - HANDOFF.md
  - docs/handoff/NEXT.md
  - docs/validation/Mac-native.md
  - live/tests/file-events.mjs
  - requirements-dev.txt
  - ".github/workflows/ci.yml"
  - docs/Developer.md
  - docs/validation/Platforms.md
  - live/build.mjs
  - docs/validation/Direct-import.md
---

## Decided
- One `npm run verify:architecture` failure on the M4 Mac (16 Dec 2026) stays unattributed. Thresholds were left unchanged, as docs/Quality.md requires a reproducible failure first.
- The York growth assertion in live/atlas-browser.mjs now reports its four-step series, and every run prints it.

## Tried and ruled out
- CPU load: 3 runs with all ten cores busy passed (about 93 s each).
- The original concurrency: 2 rounds of the Node CI steps alongside the Python stage and the Tk check passed.
- 17 quiet runs passed. In all 22 passing runs the York peak stayed at 0.084 to 0.114 (limits 1e-6 and 0.65) and growth rose 0.040 to 0.044 over four steps.
- The 2D fallback preview pixel checks cannot race: Maker.show and Preview.cut paint synchronously. usedWave at line 416 cannot race on York's first playback, because graph.branch and usedWave are set together.

## Watch out
- Piping a check through `tail` hides both its exit code and the assertion message. Keep full logs. reports/atlas/browser.json is overwritten by every run.
