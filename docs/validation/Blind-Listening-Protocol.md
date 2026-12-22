# Blind Listening Test Protocol (3-AFC Audio-to-Architecture Match)

> **Status: Prepared — NOT RUN.** No participants have been recruited, no trials have been executed, and **no results are claimed**. This document defines a reproducible, pre-registered protocol for the owner to run externally if desired.

## 1. Objective & Hypothesis

Test whether human listeners can match a musical excerpt to the Cantus building generated from that excerpt (`recipe.generatorVersion: 2`) at a rate significantly above chance (**3-alternative forced choice, 3-AFC**) when shown three unlabelled architectural views (1 matching building + 2 foils from contrasting pieces).

- **Null hypothesis ($H_0$):** Correct-match accuracy $p = 1/3$ ($33.33\%$).
- **Alternative hypothesis ($H_1$):** Correct-match accuracy $p > 1/3$ (one-sided exact binomial test).

## 2. Experimental Design

- **Format:** Within-participant, randomized, double-blind 3-AFC.
- **Per trial:** Participant hears **one** audio excerpt (15–30 s, loudness-normalized to `-16 LUFS`, fade-in/out 250 ms) and inspects **three** unlabelled, uniform-material (`plain-plaster` or neutral `plaster-clay`, Morning Sun or Overcast Sky — zero color/palette cues) architectural views (`A`, `B`, `C`):
  - **One matched target** generated from the heard excerpt with the same native proposal family (`returning-court`, `branching-hall`, `excavated-terrace`, or `adaptive-grammar`, `generatorVersion: 2`).
  - **Two foils** generated from contrasting excerpts using the **same** proposal family, identical camera angle/projection, and identical lighting so material or family differences cannot leak the answer.
- **Blinding:**
  - Filenames, titles, revision IDs, room names, and provenance labels are **stripped** from all views and audio files before display (`T01_audio.wav`, `T01_A.png`, `T01_B.png`, `T01_C.png`).
  - The session administrator does **not** see the answer key (`answer_key.private.json`) until all participant sessions are locked.
- **Randomization & Counterbalancing:**
  - Trial order is shuffled per participant via a logged seed.
  - Correct answer position (`A`, `B`, `C`) is counterbalanced so each letter is correct exactly `N / 3` times per session.
  - Each stimulus excerpt appears as target once per session (no immediate repeat as foil on consecutive trials).

## 3. Stimuli Set (12 Contrasting Pairs -> 12 or 24 Trials)

Generated deterministically with `generatorVersion: 2` using the existing stimulus classes in [music-responsiveness.test.mjs](../../live/tests/music-responsiveness.test.mjs):

| Stimulus ID | Musical Character | Contrasting Foils (same proposal family) | Target Proposal (recommended split) |
|---|---|---|---|
| `S01` | Sustained monotone drone | `S02` (fugue), `S08` (percussive) | `returning-court` |
| `S02` | Contrapuntal fugue | `S01` (drone), `S05` (sparse) | `branching-hall` |
| `S03` | Clear `A-B-A` returning form | `S04` (through-composed), `S01` (drone) | `returning-court` |
| `S04` | Through-composed progression | `S03` (`A-B-A`), `S06` (dense) | `adaptive-grammar` |
| `S05` | Sparse widely spaced events | `S06` (dense), `S08` (percussive) | `excavated-terrace` |
| `S06` | Dense rapid texture | `S05` (sparse), `S01` (drone) | `branching-hall` |
| `S07` | Expressive rubato timing | `S08` (percussive), `S01` (drone) | `excavated-terrace` |
| `S08` | Percussive / unpitched impulse | `S01` (drone), `S03` (`A-B-A`) | `adaptive-grammar` |
| `S09` | Wide pitch register | `S10` (narrow register), `S01` (drone) | `branching-hall` |
| `S10` | Narrow pitch register | `S09` (wide register), `S04` (through-composed) | `returning-court` |
| `S11` | Very short excerpt | `S12` (long excerpt), `S02` (fugue) | `excavated-terrace` |
| `S12` | Long multi-section excerpt | `S11` (very short), `S05` (sparse) | `adaptive-grammar` |

- Render **plan + eye-level exterior/entry section** as one consistent neutral `plain-plaster` plate per candidate (`1280×720`), identical camera elevation and field of view.
- Recommended session length: **12 trials** (1 per stimulus, ~15 min) or **24 trials** (2 per stimulus across different proposals, ~25 min).

## 4. Participant Eligibility, Ethics & Trial Flow

- **Eligibility:** Adults with self-reported normal or corrected-to-normal vision and hearing; record musical training (`none` / `amateur` / `professional`) and architectural training (`none` / `student` / `practitioner`) as pre-specified covariates — do not exclude based on training.
- **Consent & privacy:** Obtain informed consent before starting. Collect anonymous participant IDs only (`P01`, `P02`, ...); do not record names, emails, or IP addresses. State plainly that participation is voluntary and may stop at any time.
- **Procedure:**
  1. Brief written instruction (neutral wording: *"Listen to each excerpt once or twice, then pick which of the three buildings was generated from it."* — zero hints about specific rules).
  2. One un-scored practice trial (excluded from analysis).
  3. Randomized scored trials: audio playback available up to 2 times; unlimited viewing time up to 90 s; mandatory choice (`A`, `B`, or `C`), confidence rating (`1` = pure guess to `5` = certain), optional short cue note (e.g., "density", "return", "silence").
  4. **No feedback** on correctness between trials.
  5. Optional post-session debrief asking what visual cues guided choices.
- **Exclusion criteria (pre-specified before data collection):**
  - Incomplete session (< 100% of scored trials answered).
  - Audio playback failure reported during the session.
  - Failed headphone/volume sanity check before trial 1.
  - **Do not** drop participants based on low accuracy.

## 5. Chance Level & Exact One-Sided Binomial Thresholds

For $N$ independent 3-AFC trials under $H_0: p = 1/3$ ($33.33\%$):

| Trials ($N$) | Expected by chance ($N/3$) | Min correct for $p < 0.05$ | Min correct for $p < 0.01$ | Exact $p$ at threshold |
|---:|---:|---:|---:|---:|
| **12** | 4.00 (33.3%) | **8 / 12** (66.7%) | **9 / 12** (75.0%) | $0.0188$ / $0.0039$ |
| **18** | 6.00 (33.3%) | **10 / 18** (55.6%) | **12 / 18** (66.7%) | $0.0433$ / $0.0039$ |
| **24** | 8.00 (33.3%) | **13 / 24** (54.2%) | **15 / 24** (62.5%) | $0.0284$ / $0.0032$ |

*(Verify thresholds in Python via `sum(math.comb(N, k) * (1/3)**k * (2/3)**(N-k) for k in range(K, N+1))` before reporting results.)*

## 6. Printable / Structured Scoring Sheet

Copy one sheet per participant. Keep the answer key separate until all sheets are collected.

```text
Participant ID: P____    Date: ____________    Random seed: __________
Musical background:      [ ] none  [ ] amateur  [ ] professional
Architectural background:[ ] none  [ ] student  [ ] practitioner
Audio playback check ok: [ ] yes   [ ] no (exclude if no)
Headphones used:         [ ] yes   [ ] no   Device: __________________
```

| Trial # | Stimulus File | Shown Order (e.g. `A/B/C` IDs) | Chosen (`A`/`B`/`C`) | Confidence (`1–5`) | Plays (`1`/`2`) | Brief cue noted (optional) | Correct? *(post-unblind)* |
|---:|---|---|---|---:|---:|---|---|
| P0 | *Practice* | — | — | — | — | — | *(excluded)* |
| 1 | `T01_audio.wav` | | | | | | |
| 2 | `T02_audio.wav` | | | | | | |
| 3 | `T03_audio.wav` | | | | | | |
| 4 | `T04_audio.wav` | | | | | | |
| 5 | `T05_audio.wav` | | | | | | |
| 6 | `T06_audio.wav` | | | | | | |
| 7 | `T07_audio.wav` | | | | | | |
| 8 | `T08_audio.wav` | | | | | | |
| 9 | `T09_audio.wav` | | | | | | |
| 10 | `T10_audio.wav` | | | | | | |
| 11 | `T11_audio.wav` | | | | | | |
| 12 | `T12_audio.wav` | | | | | | |

**Session summary (fill only after unblinding):**
- Total correct: `____ / 12` (`____ %`) · Chance level: `4 / 12` (`33.3%`)
- Deviations or playback issues: `_________________________________________`
- Debrief notes: `_________________________________________________________`
