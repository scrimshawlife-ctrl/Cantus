# AGENTS.md

Operational guide for agents working in **Cantus** (`cantus/architecture/2`, offline single-file HTML + classic Python/Tk/Blender app).

## Key Commands

Run from the repository root (Node `>= 22.13.0`, `/usr/bin/python3`):

```sh
npm ci --ignore-scripts --offline   # Install from npm cache (omit --offline only on cache miss)
npm run typecheck                   # tsc --noEmit
npm test                            # Node test runner: node --test live/tests/*.test.mjs
npm run build                       # Builds Cantus Live.html (fails if > 6,000,000 bytes)
npm run package:mac                 # Builds Cantus Live.html + dist/Cantus-macOS.zip
npm run package:web                 # Builds Cantus Live.html + hosted static site under dist/
npm run verify:imports              # QA build + maker/scan/recording browser checks
npm run verify:architecture         # Build + QA build + atlas-browser.mjs + fragment-browser.mjs
npm run verify:world                # Build + QA build + world-verify.mjs (17 designs, drawers, moods, envs, palettes, print)
npm run verify                      # Build + QA build + live/browser.mjs (eight studies)
npm run verify:audio                # live/verify-audio.mjs
npm run test:rust                   # Checked-in Rust/Wasm ZIP parity + JS fallback
npm run bench:rust-zip              # Alternating Node ZIP/export measurements -> reports/rust-pilot/
npm run build:wasm                  # Pinned offline Cargo rebuild of rust/artifacts/cantus_zip.wasm
node live/tests/controls-2030.mjs  # Responsive & axe-core check (28 surfaces)
node live/tests/ux-responsive.mjs  # Breakpoints, 200% zoom, keyboard/touch, autosave
/tmp/cantus-ifc-venv/bin/python tests/verify_ifc.py <files.ifc>  # Official IFC4X3_ADD2 validator
/tmp/cantus-trimesh-venv/bin/python tests/verify_print_trimesh.py <manifest.json>  # Independent trimesh print-solid audit
node live/reproduce-study.mjs       # Deterministic flagship export check (rev-e58ab19be234faad, 15,896 tris at 4128653)
/usr/bin/python3 -m unittest discover -s tests   # Classic desktop, launcher & DXF tests (23 tests)
```

## Browser & Host Environment

Working Playwright Chromium environment on this Linux host (Wave 0 baseline at `4128653`):

```sh
CANTUS_CHROME=/home/myslef/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome \
CANTUS_TEST_GL=software \
npm run verify:architecture
```

- `/usr/bin/chromium-browser` is a non-functional snap stub; leaving `CANTUS_CHROME` unset looks for a missing `chromium_headless_shell-1259`.
- Use `/usr/bin/python3` (`Python 3.14.4`, `numpy 2.5.5`). `trimesh`, `ifcopenshell`, `ruff`, `scipy`, and `pymeshlab` are not preinstalled on the baseline host.
- Firefox / `geckodriver` are not installed on the baseline host. Do not invent Firefox or hardware-device test results.

## Repository & Ownership Boundaries

- `live/main.mjs`, `live/build.mjs`, `live/layout.html`, `live/web-page.mjs`, `live/web-kit.mjs`: Offline document build, routing, and hosted landing page.
- `live/maker/`: Create workspace, `cantus/architecture/2` schema (`schema.mjs`), proposals (`proposals/`), cymatics, rendering (`studio-light.mjs`, `world-view.mjs`, `csm-shadows.mjs`, `hybrid-light.mjs`, `daylight.mjs`, `environments.mjs`, `material-palettes.mjs`), walking (`walker.mjs`), acoustics, and exports (`exchange.mjs`, `exchange/study-model.mjs`, `exchange/ifc.mjs`).
- `live/atlas/`: Legacy `cantus/architecture/1` twelve-monument library and survey comparisons.
- `live/tests/`: Node unit tests (`*.test.mjs`) and browser/helper scripts (`*.mjs`).
- `tests/` & `engine/`: Classic Python/Tk/Blender desktop application and unit tests.
- `docs/validation/*.json` & `docs/benchmarks/*.json`: Golden reference and survey data — **never edit** to make a test pass.
- Work only in your assigned worktree and owned files. Never modify `main` or historical branches directly during parallel wave work.

## Nine Project Rules

1. **Reproduce first:** Reproduce every finding at the baseline commit and write a failing test before fixing it.
2. **Never loosen thresholds or edit golden values:** Do not skip tests, relax assertions, or alter `docs/validation/*.json` or `docs/benchmarks/*.json` to get green. See [do not loosen timing checks](.trail/learnings/2026-12-16-do-not-loosen-the-architecture-suite-daniel.md).
3. **Preserve the offline contract:** Single HTML document, zero network requests, `connect-src 'none'`, no CDNs or external fonts. Keep hosted downloads non-HTML with `application/octet-stream` per [hosted downloads learning](.trail/learnings/2026-12-17-serve-hosted-downloads-as-non-html-daniel.md).
4. **Stay under 6,000,000 bytes:** Enforced in `live/build.mjs` and `live/web-kit.mjs` (`Cantus Live.html` is `4,621,686` bytes in `2.0.0-rc.15`; baseline RC 14 was `5,926,404` bytes; Wave 1 was `5,937,462` bytes).
5. **Preserve saved-project compatibility & canonical revision:** `cantus/architecture/2` designs must reopen with identical geometry. Preserve the RC 14 baseline flagship `rev-e58ab19be234faad` (`15,896` triangles at `4128653`; RC 11's `rev-6bf21455c605083a` / `11,796` triangles had already changed prior to `4128653`). Gate new generation behavior behind explicit `recipe.generatorVersion`.
6. **No unapproved runtime dependencies:** Runtime npm `dependencies` are strictly `pdfjs-dist` and `three`. Adding one requires license, byte-cost, and CSP review. Pin any dev/test dependencies. The Rust ZIP kernel's vendored crates under `rust/vendor/` are pinned by `rust/Cargo.lock` and covered by embedded notices; normal builds use the checked-in Wasm artifact without invoking Cargo. See `rust/README.md` and `docs/validation/Rust-ZIP.md`.
7. **Honest claims only:** Never call generated designs "certified" — state plainly that they are conceptual studies. Say "Verified" only with exact command, commit SHA, and observed result. Link every claim in [Capability-Matrix.md](docs/validation/Capability-Matrix.md) to an actual test or script.
8. **Never invent measurements:** Never fabricate slicer checks, browser results, human feedback, or device performance numbers.
9. **Use `/usr/bin/python3` and stay in scope:** Keep fixes minimal and separate from refactors, never leak local paths/recordings into Git, and do not pipe test output through `tail` (keep full logs and exit codes).
