# Cantus Evolution — Release Candidate Handoff (`rc11-returning-court`)

**Status:** Independent Critique Cycle 3 **PASS — 87.50 / 100** (Section 10 target >= 85, min row >= 3, four rows at 4/4)
**Baseline Anchor (`main`):** `4265f627b2ac432efbbc6d72511b993bc0949387` (`2.0.0-rc.10`)
**Candidate Branch:** `rc11-returning-court` (isolated local integration branch; NOT pushed, NOT merged to `main`, NOT deployed)
**Canonical Flagship Revision ID:** `rev-6bf21455c605083a` (`returning-court`, BWV 846 1866 Bach-Gesellschaft study, `11,796` triangles, `0.000000 m` GLB/Blender bounds parity)

---

## 1. How to Launch, Where to Walk & What to Notice

1. **Launch locally (100% offline, zero external requests):**
   - Open the built single-file `Cantus Live.html` in a desktop WebGL 2 browser (or run `npm run build` from this checkout to regenerate it).
   - Select **Create**, choose **Returning Court** (or **Branching Hall** / **Excavated Terrace**), and click **Walk** to enter the exact generated building at standing eye height (`1.60 m`).
   - Press **`H`** for zero-chrome **Quiet View** (`Esc` restores controls). Pause audio and explore freely in silence.
2. **Where to walk (Six Beats — Returning Court):**
   - **Approach & Entry (South):** Step up the broad honed-limestone plinth steps past the low mineral perimeter wall, one narrow vertical light slit, and an open doorway lined with patinated bronze. The court stays hidden until you turn inside under the `3.10 m` warm cedar-beamed timber soffit; notice the wall-mounted bronze handrail terminating cleanly at the limestone jamb.
   - **Learn the Pair (South -> East):** Walk along the `0.65 m` deep paired limestone reveals (`32` paired `3.0 m` intervals). Turn the East corner to see oblique parallax collapse and re-separate the pairs across the planted court and sculptural multi-stem trees.
   - **Choose a Side (North Crossing):** The gallery splits around a solid limestone room into a low shaded north passage (`2.55 m`) and a bright tall court-side gallery (`4.40 m`) linked by a `1.80 m` through-cut before rejoining.
   - **Borrow the Sky (West Lantern):** Pass beneath the low `2.65 m` drop beam and past the thick baffle pier into the `11.50 m` asymmetric lantern. Morning ESE sunlight (`102° / 32°`) illuminates the high West limestone wall before you see the bronze-mullioned East clerestory above.
   - **One Opening Is Missing (West Break):** As the roof settles, the expected second reveal is sealed with recessed limestone (`0.12 m` shadow ghost) beside a pause recess and an east acoustic screen.
   - **Find the Door Again (Return Room):** Finish six metres west of where you began. Look through the unobstructed low horizontal cut to recognize the reverse face of the bronze entry doorway and its handrail, then leave via the SW alternate exit or walk the building in reverse.
3. **Inspect & Compare:** Click any wall, pier, beam, opening, or joint in **Inspect** mode to ask *"Why here?"*, highlight earlier recurring occurrences, toggle any individual musical rule off with live measured deltas, or switch between **Morning Sun / Overcast Sky** and **Architectural Finish / Plain Plaster Clay**.

---

## 2. Musical-to-Architectural Decisions (Zero Hardcoding)

All architectural choices derive from the general `cantus-analysis-1` + `cantus/architecture/2` pipeline (`live/maker/analysis.mjs`, `live/maker/proposals.mjs`) with zero branching on composer, filename, timestamps, or fixture hash:

| Measured Musical Evidence (`analysis.mjs`) | Architectural Decision (`proposals.mjs`) | Independent Rule Toggle (`recipe.rules`) |
|---|---|---|
| High recurrence / A-B-A return (`returnStrength`) | Closed courtyard loop + unobstructed Return Room low cut framing entry origin | `topology` |
| Periodic paired motifs (`16`-onset groups, `32/34` `8/8` match) | `32` rhythmic `3.0 m` paired deep reveals (`0.65 m` stone depth) | `motifs` |
| Recurrence break (`halfMatch 1.0 -> 0.25` at `103.49 s`) | Expected second reveal sealed with `0.12 m` recessed limestone ghost + pause bench | `motifs` |
| Single global energy climax (Group 29, `90.43–93.58 s`) | Single allocated `11.50 m` asymmetric lantern chamber + concealing drop beam | `energy` |
| Voice/register split in middle section | North gallery divides around a solid core into low shaded vs. tall bright branches | `phrasing` / `register` |
| Sustained final coda (`111.06–115.80 s`) | Terminal resting chamber at fixed distance from origin | `phrasing` |
| Fine onset timing (`< 1 ms` event / `3.37 ms` median audio) | Within-bay clerestory & fin placement (`>= 0.25 m` shift on `1.024 s` vs `8.192 s` WAV) | `rhythm` |
| Kirchhoff–Love plate eigenmodes (`plate.mjs`) | Competing physical constraint modulating bay/aperture spacing (`0` at `plateInfluence = 0`) | `plateInfluence` |
| Master source influence (`0..1`) | At `0`, produces identical deterministic neutral building across all sources | `sourceInfluence` |

---

## 3. Swarm Owners & Delivered Files

| Owner | Delivered Files | Scope |
|---|---|---|
| `@studio` | `docs/architecture/cantus-evolution-spec.md` | Canonical `BuildingModel` spec, 3 contrasting proposals, 9-material + `J-01..J-08` joint kit, 12 locked cameras |
| `@listen` | `live/maker/analysis.mjs`, `live/tests/analysis.test.mjs` | High-res onset/frame analysis, self-similarity, recurrence, 1,200-step timing, held-out audio burst benchmark |
| `@integrate` | `live/maker/schema.mjs`, `live/tests/schema.test.mjs`, `live/maker/canvas-encode.mjs`, `live/reproduce-study.mjs`, `live/main.mjs`, `live/maker/designer.mjs`, `live/maker/score-pages.mjs`, `live/layout.html`, `live/style.css`, `live/build.mjs`, `package.json` | `cantus/architecture/2` schema, unified opener router, revision IDs, Safari `canvas.toBlob` fallback, offline bundle, one-command reproducible export |
| `@form` | `live/maker/proposals.mjs`, `live/tests/proposals.test.mjs` | General spatial generators for Returning Court, Branching Hall, Excavated Terrace + musical interventions |
| `@craft` | `live/maker/craft.mjs`, `live/tests/craft.test.mjs` | 3-scale tectonic tessellation, `J-01..J-08` 3D joints, `CoplanarGuard`, sculptural trees, clay & quality modes |
| `@walk` | `live/maker/walker.mjs`, `live/tests/walker.test.mjs` | Swept circle collision (`0.28 m`), ramps/stairs, Free/Follow/Inspect modes, zero-jump interrupt, ray sightlines, `findActiveRoom` |
| `@light` | `live/maker/materials.mjs`, `live/maker/world-view.mjs`, `live/tests/light.test.mjs` | Procedural offline PBR textures, linear ACES daylight (`morning`/`overcast`), `2048` shadows, zero camera light, clay mode |
| `@room` | `live/maker/acoustics.mjs`, `live/tests/room-acoustics.test.mjs` | 6-band ISO 9613-1 air + coupled multi-cell late field, occlusion/aperture detour, 360° smooth panning, stale-revision guard |
| `@exchange` | `live/maker/exchange.mjs`, `live/dxf_verify.py`, `live/blender_compare.py`, `live/tests/exchange.test.mjs` | Binary GLB, mm DXFs (`Plan`, `Section-A`, `Section-B`, `Developed-Section`), clipped A2 `Blueprint.svg`, privacy-safe `Share-Plate.svg`, Blender 5.0+ Cycles verification |
| `@experience` | `live/maker/experience.mjs`, `live/maker/experience.css`, `live/tests/experience.test.mjs` | Minimal HUD, Quiet View, linked time ruler & section editor, live mini-plan, Inspect & Acoustics drawers, WCAG AA / `0` axe violations |
| `@verify` & `@critic` | `reports/baseline/*`, `reports/cycle1/*`, `reports/cycle2/*`, `reports/cycle3/*` (gitignored local evidence) | RC10 baseline, 3 visual/CAD/Blender capture cycles, independent blind-to-final critiques (`38.75 -> 67.50 -> 87.50 / 100`) |

---

## 4. Verification, Benchmarks & Pass/Fail/Untested Matrix

Reference environment: Linux WSL2, AMD Ryzen AI MAX+ 395 (32 CPUs, 31 GiB RAM), Node `v22.22.1`, Python `3.14.4`, Blender `5.0.1`, Chromium `159.0.8154.6` (`ANGLE Mesa llvmpipe` software WebGL 2).

| Gate / Command | Result | Key Evidence |
|---|---|---|
| `npm test` | **PASS** | `230 pass / 0 fail` (1 pre-existing opt-in bench skipped), `9.68 s` |
| `python3 -m unittest discover -s tests -v` | **PASS** | `22 / 22 OK`, `1.69 s` |
| `npm run build` | **PASS** | `Cantus Live.html` (`4,312,024` B), `checkRelease` PASS, zero `__cantusQA`, `connect-src 'none'` |
| `npm run verify:audio` | **PASS** | `4.12 s`, score/mic/file OK |
| `npm run verify` | **PASS** | `48.63 s`, `Errors []` |
| `npm run verify:imports` | **PASS** | `1m 00.38 s`, `0` errors, `0` external requests (all 13 legacy choices + Scan.pdf preserved) |
| `npm run verify:architecture` | **PASS** | `1m 33.62 s`, `{"errors":[],"layout":[],"axes":[]}` (all 12 Library monuments preserved) |
| `npm run package:mac` | **PASS** | `dist/Cantus-macOS.zip` (`sha256: ddb16904e53b0c85c61a84a7094198938d489a437279964730a9a1b198bc4509`) |
| `npm run package:web` | **PASS** | `dist/web/` staged cleanly (8 files, `deploy:web` NOT run) |
| Section 11 Event Timing (1,200 placements / 120 s) | **PASS** | **1,200 / 1,200** blind recoveries within `±50 ms` (**max `< 1 ms`**) vs RC10 `12` |
| Section 11 Held-Out Audio Bursts (108 off-grid / 120 s) | **PASS** | **108 / 108 (100.0% recall)**, `0` spurious, median `3.37 ms`, p95 `5.16 ms` |
| Section 11 `1.024 s` vs `8.192 s` PCM WAV Physical Shift | **PASS** | `>= 0.25 m` (`>= 250 mm`) shift on `el-clerestory-fin-primary` in GLB, `Developed-Section.dxf`, `Blueprint.svg` |
| `node live/reproduce-study.mjs` | **PASS** | Deterministic 13-file export, canonical `rev-6bf21455c605083a`, ZIP round-trip verified |
| `python3 live/dxf_verify.py` (all 3 proposals) | **PASS** | **12 / 12 DXFs PASS** (`$INSUNITS=4` mm, finite coords, non-zero lengths) |
| `blender --background --python live/blender_compare.py` | **PASS** | Blender `5.0.1`, `11,796` tris, `0` near-zero faces, **`maxBoundsDiff = 0.000000 m`**, 5 `960×540` Cycles renders |
| Accessibility (`axe-core`) & Responsive (`320..1440`) | **PASS** | **`0` `axe-core` violations**, 5/5 viewports zero overflow, corrupt JSON preserves state, 50/50 edit cycles pass |
| Pure 60-Frame Render Perf (`llvmpipe` software WebGL) | **MEASURED** | **`28.90 fps`** (`p50 33.7 ms`, `p95 47.2 ms`, `20` draw calls, `11,796` tris, `0` collisions) — hardware GPU 60 fps gate remains open |
| Independent Critique Cycles 1 -> 2 -> 3 (`@critic`) | **PASS** | `38.75 -> 67.50 -> 87.50 / 100` (Rows: `4, 3, 3, 4, 4, 3, 4`) |
| Real Apple Silicon macOS Safari 27.2 Arm / Finder check | **UNTESTED** | Defensive `encodeCanvasBlob` (`toDataURL` + `fflate` PNG) implemented; real Mac hardware check remains open |
| Real GPU Desktop & Mobile Hardware FPS | **UNTESTED** | Container runs CPU `llvmpipe`; hardware 60 fps / 30 fps verification remains open |
| Continuous Silent Walkthrough Videos (`.webm`) | **PASS** | `reports/cycle4/returning-court-walk.webm` (`2.07 MB`, 121 frames, 6 beats) & `returning-court-reverse-walk.webm` (`4.43 MB`, 81 frames, 4 reverse rooms) captured uncut at `1280×720` in Quiet View |
| Reordered BWV 846 & A-A-B Visual Interventions | **PASS** | Reversing BWV 846 (`rev-2dd3e7e106bac15e`) collapses West Lantern (`12.1 m -> 3.1 m`), relocates `11.34 m` Lantern to East wing, and opens sealed reveal; A-A-B control (`rev-8a6e7378b3187d5a`) caps height at `4.2 m` |
| Live-RAF Reverse Walk (`walker.jumpToCamera`) | **PASS** | `reverse-01..04.png` traverse `West Settling -> North Bright -> East Gallery -> South Entry` with `0` snap-back |
| Truthful Capability Matrix | **PASS** | Shipped in `docs/validation/Capability-Matrix.md` |
| Non-Muted Human Perceptual Audio & 10-Person Pilot | **OPEN (HUMAN)** | Protocol documented in Section 6 below; no human subjects recruited or simulated |

---

## 5. Independent Critique & Revision Audit

- **Cycle 1 (`38.75 / 100`, FAIL):** Blind clay + full-color + Cycles critique exposed 8 real defects (`T-01..T-08`): cross-mullions barring `op-entry-door`, 10.2 m protruding handrail, frozen `stepFollowWalk`, `levelVerticals` zeroing `CAM-09` upward pitch, floating slabs/bridges in Proposals B & C, coplanar Cycles z-fighting & baseboard shadow leaks, crushed `#050302` timber soffits, blocky cube trees, unclipped `Blueprint.svg` lines, and empty Inspect drawer.
- **Cycle 2 (`67.50 / 100`, HOLD):** Major leap (+28.75); full 6-beat walk, warm timber/limestone, zero light leaks, grounded Proposals B & C, clipped `Blueprint.svg` x3, sculptural trees, and 5-view Cycles confirmed. Remaining 6 surgical tickets (`F-01..F-06`) identified: interior waist-height entry handrail bar, critic camera overwrite by `syncTick`, Lantern clerestory corner slivers & settling transom gap, grazing shadow-acne moiré, `SET_DRAWER` double-toggle on Inspect drawer + 1 moderate `axe-core` landmark issue, and `Share-Plate.svg` clipping + live/CLI `revisionId` mismatch.
- **Cycle 3 (`87.50 / 100`, PASS):** All `F-01..F-06` resolved and visually verified across WebGL, clay/overcast, 3 critic off-route cameras, 5 Blender Cycles renders, and CAD/SVG exports. Minor non-blocking caveats transparently retained: `walk/reverse-01..04.png` framing snap in script (while `rc-cam12b` & Cycles `CAM-12B` confirm reverse view) and `reordered-bwv846` visual delta at fixed `CAM-09` (distinct `rev-5916c8cfb2eb0074`, subtle from that single angle compared to `contrasting-aab-piece`).

---

## 6. Open Human Evaluation Protocol (Section 10)

Keep this gate explicitly open until authorized human testing is run:
1. **Unaided Pilot (`N = 10` newcomers):** Give only the offline `Cantus Live.html` with no coaching. Measure: (a) time from source choice to entering the interior (target >= 8/10 within `90 s`), (b) ability to identify and explain one source-dependent architectural change without prompts, (c) wayfinding friction, discomfort, and unprompted remembered place sketch.
2. **Counterbalanced Listening & Matching Trial:** Present two unlabeled walks generated from two contrasting authorized sources using identical grammar (`returning-court`), materials, and camera speed (zero logos/waveforms). Record individual match choices, cues relied upon, false matches, uncertainty, and non-muted perceptual room transitions (Entry vs. Lantern vs. Return Cut open/sealed).

---

## 7. Review-Ready Local PR Draft & Rollback

### Proposed PR Title
`feat: cantus/architecture/2 — Returning Court, 3 spatial proposals, high-res musical analysis, PBR daylight, coupled acoustics & verified exports`

### Proposed PR Summary
- Adds high-resolution local musical analysis & hierarchical self-similarity (`live/maker/analysis.mjs`) recovering `1,200/1,200` timed events (`< 1 ms` error) and `108/108` held-out audio bursts (`3.37 ms` median) with zero piece hardcoding.
- Introduces `cantus/architecture/2` versioned schema, unified opener router, immutable content-addressed revisions (`live/maker/schema.mjs`), and Safari `canvas.toBlob` pure-JS `fflate` PNG fallback (`live/maker/canvas-encode.mjs`).
- Implements three genuinely distinct, walkable architectural proposals (`returning-court`, `branching-hall`, `excavated-terrace` in `live/maker/proposals.mjs`), tectonic 3-scale detailing & joints (`live/maker/craft.mjs`), grounded swept-collision human walking (`live/maker/walker.mjs`), linear-light procedural PBR & daylight rendering (`live/maker/materials.mjs`, `live/maker/world-view.mjs`), geometry-driven coupled-cell room acoustics (`live/maker/acoustics.mjs`), minimal accessible HUD & explanation inspector (`live/maker/experience.mjs`), and exact-parity GLB / mm DXF / clipped A2 Blueprint / Developed Walk Section / privacy-safe Share Plate / Blender 5.0+ Cycles comparison (`live/maker/exchange.mjs`, `live/dxf_verify.py`, `live/blender_compare.py`, `live/reproduce-study.mjs`).
- Preserves 100% of RC10 legacy Creator, Library, Eight Studies, classic Python/Tk/Blender workflows, offline single-file HTML (`connect-src 'none'`), and all existing verification suites.

### Rollback Instructions
All changes are isolated on local branch `rc11-returning-court` branched from `main` (`4265f627b2ac432efbbc6d72511b993bc0949387`). To roll back completely:
```sh
git checkout main
git branch -D rc11-returning-court
npm run build
```
