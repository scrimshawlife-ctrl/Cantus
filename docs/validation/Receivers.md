# Receiver study · Cantus Live RC6

The [RC5 decay study](Decay.md) preserved a major sampling problem. At S1 point 208 the contour indicated 1.73 s. One numerical launch returned 11.43 s. Averaging four launches still returned 10.40 s. This release changes how the late ray field reaches a listener, checks the new result on different layouts and publishes the remaining misses. No on-site measurements were conducted for this release.

## Receiver physics

The direct sound and finite image reflections remain explicit. In the old high-order estimator an unresolved specular ray could carry a narrow angular distribution over hundreds of metres. Its last vertex might be less than a metre from a listener. Weighting that sample by a narrow lobe and inverse squared range could place an excessive amount of energy in a single late time bin. At point 208 a path of about 325.65 m ended 0.806 m from the listener. Reverse integration produced a long plateau followed by a sharp fall. An ordinary decay regression over that plateau gave the extreme result.

[Size-adaptive receivers](https://dael.euracoustics.org/confs/acoustics2008/data/articles/000488.pdf) provide precedent for making the receiver scale depend on ray density and distance. Cantus uses a related approximation for receiver connections. The reference does not prescribe the following disk or its size.

- For N ray directions, the nominal surface area per ray after travelling length L is 4πL²/N. A disk covering four such areas has radius R = 4L/√N. Four is a numerical smoothing choice. Simulations with other widths were explored on the already known Eindhoven data. This comparison is retrospective.
- Let d be the receiver distance from the last reflection and h = √(d² + R²). The solid angle subtended by an on-axis disk divided by its area is 2/[h(h + d)]. This remains finite as d approaches zero and converges to 1/d² for a vanishing disk.
- Broadening the angular distribution avoids assigning a near-field listener the narrow specular peak of an entire bundle. For the incident von Mises–Fisher lobe with concentration 100, the mean resultant length is approximately 0.99. For the uniform cone it is (1 + d/h)/2. Match their product by solving coth(κ) − 1/κ for the new concentration. Fold into the reflecting hemisphere, preserving the integral of the angular lobe.
- The approximation applies only to previously unresolved specular connections and associated scattering. It changes neither path delay nor the deterministic direct and image contributions. Each connection retains its centre visibility test. This is a variance and bias trade-off. The disk is not an actual microphone diaphragm, and the method does not model phase or exact diffraction.
- Each of four launches uses 16,384 rays, seeds 846, 9107, 31153 and 66383. Add the direct and image terms once after energy averaging. The receiver implementation and frequency-band detector are in [outdoor.mjs](../../live/atlas/outdoor.mjs) and [decay.mjs](../../live/atlas/decay.mjs). No measured seat values enter the ray solver.

## Published contour comparisons

The [S1 source map](https://pure.tue.nl/ws/files/51052426/2016_Project_Ancient_Acoustics_part_3_of_4_Influence_of_geomet_rical_and_material_assumptions_on_ray_based_acoustic_simulations_of_two_ancient_theatres_Van_Loenen_et_al2.pdf) and [S2 source map](https://pure.tue.nl/ws/files/51052274/2016_Project_Ancient_Acoustics_part_2_of_4_Large_scale_acoustical_measurements_in_the_Odeon_of_Herodes_Atticus_and_the_theatres_of_Epidaurus_and_Argos_Hoekstra_et_al.pdf) share a measurement campaign. They are digitized estimates from smoothed plots. The [previous registration](Field.md) keeps receiver coordinates and weather fixed. The comparison uses the intersection of readable map values and resolved predictions. Average 500 Hz and 1 kHz at each seat before calculating differences. Bias is simulated minus observed.

| T20 in seconds | Positions | MAE RC5 → RC6 | 90th percentile absolute error | Largest error | Bias RC5 → RC6 |
|---|---:|---:|---:|---:|---:|
| Central source | 225 | 0.319 → 0.215 | 0.488 → 0.378 | 8.670 → 0.634 | −0.097 → −0.188 |
| Offset source | 227 | 0.284 → 0.224 | 0.489 → 0.445 | 2.752 → 0.568 | −0.072 → −0.103 |

Underprediction increased. Improvements are uneven. The three-method intersection including single launches retains 223 and 224 seats. There, 129 and 136 respectively improved relative to the four-launch estimate. On 66 flank positions per source, that comparison shows 0.504 → 0.220 s at S1 and 0.212 → 0.180 s at S2. C80 errors on 225 and 228 pairs changed from 2.66 to 2.04 dB at S1 and 2.37 to 1.98 dB at S2. The simulated radial trend can have lower mean T20 error, but removes all bearing information. Interpolated observations do not control the sound.

**Interpretation.** Following the cautions in [Rindel, 2023, `2.2](https://odeon.dk/pdf/A30-ActaAcustica_2023_Rindel.pdf), inspect the slope as well as its time. A prediction is flagged irregular at R² below 0.990 or absolute T30/T20 deviation above 10%. A missing T30 makes the check partial when the T20 fit otherwise passes. This is a warning, not a filter on the scores. Only 19 of 228 S1 and 12 of 228 S2 model positions pass both checks at both frequencies. The field figures cannot provide equivalent quality flags. A single reverberation time is an incomplete description of an open theatre.

### Stability

The [stability results](seat-stability.json) vary the launch seed, ray count, height and azimuth. At the four selected extremes, 48 kHz stereo ears are also reanalysed at full return. Microphone sensitivity is a discrete test at ±0.5° along a ring or ±0.10 m above and below the original position. A second series starts with seed 43751. The dense series doubles all four ray counts and shrinks the footprint automatically.

| Source and point | Map T20 | RC6 | Other seed | Double rays | Range under shifts | Stereo ears |
|---|---:|---:|---:|---:|---:|---:|
| S1 208 | 1.73 | 1.638 | 1.716 | 1.738 | 1.636–1.655 | 1.718 / 1.553 |
| S1 38 | 1.72 | 1.086 | 1.089 | 1.167 | 1.083–1.100 | 1.077 / 1.083 |
| S2 209 | 1.29 | 1.552 | 1.477 | 1.548 | 1.544–1.563 | 1.666 / 1.405 |
| S2 95 | 1.07 | 1.638 | 1.337 | 1.309 | 1.623–1.651 | 1.581 / 1.650 |

Across the [S1](s1-dense.json) and [S2](s2-dense.json) maps the absolute change from doubling the rays averaged 0.096 and 0.091 s. The largest changes were 0.348 and 0.473 s. On 226 readable S1 positions, MAE **rose** from 0.214 to 0.224 s. At 228 S2 positions it fell from 0.225 to 0.190 s. This comparison has a different denominator from the paired RC5 scores. Point 95 in particular moves considerably under resampling. Neither density is demonstrably converged at every position.

## Independent receiver layouts

Commit `054f74e` preserves the [comparison plan](Arc-protocol.md), 30 [numerical predictions](arcs-predictions.json), and the two [central](s1-footprint.json) and [offset](s2-footprint.json) adaptive maps before extracting the high-resolution symbols. The article and a low-resolution figure were known. No observations from the additional plot were used to select the footprint. The three prediction files are also checked together by a normalized SHA-256 digest in [local-check.mjs](../../live/local-check.mjs).

[Angelakis, Rindel and Gade, Figs. 1–3](https://odeon.dk/pdf/AA2011_51_Angelakis_Rindel_Gade.pdf) compare two theatres with similar names. Only the large Sanctuary theatre is relevant. Read red squares and blue diamonds from Fig. 3c. Render page 3 with long edge 6,600 pixels. For a crop beginning at (916, 2880) the horizontal 0–80 m range spans pixels 150–995 and the ordinate 0–2 s spans y = 636–43. The marker centres in [local-study.mjs](../../live/local-study.mjs) are approximate. A shift of three pixels changes T30 by 0.010 s. The red cluster near 31.6 m has two distinguishable symbols. Retain them as two, without inventing a third reading. The red and blue totals are 14 and 15 respectively.

Match five groups by distance order per source, with the three simulated bearings in each group averaged. A1 has five clear clusters. A2 uses consecutive triples. Sorting uses distance only. Exclude a comparison group if any method lacks an individual simulated slope. The plotted ranges exceed the average simulated ranges by 6.80 and 6.05 m for A1 and A2. This unexplained discrepancy and the lack of bearing labels prevent a seat-by-seat claim. Treat the result as a coarse check of an independent layout.

| Comparison | Count | Single launch | RC5 pooled | RC6 adaptive |
|---|---:|---:|---:|---:|
| A1 central T30 | 4 groups | 0.198 | 0.108 | 0.213 |
| A2 elevated T30 | 5 groups | 0.160 | 0.270 | 0.220 |
| June T30 | 3 receivers | 0.114 | 0.162 | 0.097 |
| Patras directional monitor T20 | 4 receivers | 0.321 | 0.328 | 0.306 |

Values are mean absolute errors, in seconds. A1 at nominal row 25 lacks one single-launch T30. The [June measurements](https://www.eaa-saat.eu/SAAT2011/atti/AA2011-53_Psarras-Kountouras.pdf#page=7) and [Patras monitor](Spatial.md) are earlier checks repeated under RC6. The measurements involve different emitters and regression intervals. Do not combine them into a single venue score.

## Pantheon independent recordings

Two independent CC0 field recordings are available for a busy building. [Bashrambali, 2016](https://freesound.org/people/bashrambali/sounds/350250/) describes a tourist afternoon. [Sambrewster, 2026](https://freesound.org/people/sambrewster/sounds/846900/) describes daytime crowd chatter inside the rotunda recorded with iPhone Voice Memos. We analysed only the public compressed previews. The [numerical record](pantheon-ambient.json) lists URLs, hashes, durations and decoded format. The original uploaded files can differ from these previews. No audio is distributed.

[Screening procedure](../../live/pantheon-ambient.py) uses FFmpeg to decode at the preview rate, omits 2 s at each end and uses consecutive 125 ms Hann windows. Average spectral power across channels before summing bins inside each nominal octave. Report the 90th minus 10th percentile of relative band levels. For each candidate frame subtract the higher of the median level over the preceding second and the median over the second starting 3 s later. The largest such difference is the maximum contrast. The screen was designed to identify candidates worth inspecting. It is not an ISO impulse measurement, an absolute SPL measurement or a statistical estimator of reverberation.

| Preview | Duration | 4 kHz spread | 4 kHz maximum contrast |
|---|---:|---:|---:|
| 2016 stereo | 112.000 s | 7.06 dB | 13.38 dB |
| 2026 mono | 133.717 s | 7.25 dB | 17.45 dB |

Across twelve octave checks no candidate exceeded 35 dB. [Decay-range research](https://research.tue.nl/files/150351940/Houterman_0815795.pdf) discusses 35 and 45 dB for T20 and T30. An uncontrolled transient passing a contrast screen would still require source and noise checks. Neither recording has a documented impulse at known coordinates. T20 and T30 remain null. No value from these files was fitted. The [2002 after-hours experiment](https://ftp.gwdg.de/pub/misc/EMIS/journals/NNJ/conf_reps_v6n1-Sperling.html) describes a strong return at the centre but gives no instrumented decay time. The historical [curve B](https://awc.caa-aca.ca/index.php/AWC/AWC20/paper/downloadSuppFile/693/75) remains the only frequency-dependent observation used here.

## Kanheri

The [2022 Cave 3 study](https://www.techscience.com/sv/v56n2/47134/html) reports four A-format capsule channels at one location. Searches included alternate spellings, field recording catalogues, heritage reports, archives and the [six citing works returned by OpenAlex](https://api.openalex.org/works?filter=cites:W4220940856). The [television archive](https://archive.org/details/dni.ncaa.CVI-BH_R_222-BC) describes a feature about settlements, without documented acoustic measurements or microphone coordinates in Cave 3. No additional verifiable Cave 3 impulse or decay campaign was found. This is an evidence gap.

For each Table 3 central band and capsule, remove the entire target band from every channel. Also remove the target capsule from every remaining band. Form the mean of the remaining three capsules by frequency and apply the same repeated-median predictor as RC5. At 63 Hz and 8 kHz exclude the same capsule. This produces 24 held-out estimates. The two variants give 0.341 and 0.287 s T10 MAE. Worst error **increases** from 1.197 to 1.252 s. Extended MAE is 0.681 s at 125 Hz and 0.704 s at 250 Hz. This tests transfer across frequency and orientation under the same excitation. It cannot establish spatial transfer.

### Air loss inside each octave

The two indoor models offer an additional numerical sensitivity control. Sample 48 equal-energy quantiles across an octave, using power density proportional to 1, 1/f or 1/f². The choice changes within-band weighting of direct, reflected and late energy in air. It does not equalize the recording, infer its spectrum or change the total energy assigned initially to each band. Each path uses mean energy survival, with the uniform decay operator separated from inter-room transfer. The [octave summation literature](https://pubmed.ncbi.nlm.nih.gov/25480055/) motivates this distinction. A second calculation with 8,192 linear frequency steps checks numerical integration at three ranges.

At 4 kHz under the reference atmosphere, the white, pink and falling cases give 4.255, 4.365 and 4.458 s for the Pantheon T30 and 1.497, 1.523 and 1.547 s for Kanheri T10. All are unfitted. The spectra change predicted decay but do not explain the full historical discrepancy. Changing this control clears any fitted profile.

## Reproduction

Run `npm test`, `npm run verify:local` and `npm run verify:dense` in a checkout with pinned dependencies. `npm run report:survey` produces the interactive report and the seat CSV. The [comparisons](local.json) use null for unresolved values. The denser maps are supplementary and do not change fitted parameters.

For a separate check of the ambient observations, obtain the two exact CC0 previews identified by URL and SHA-256 in [the data](pantheon-ambient.json). With NumPy and FFmpeg installed, run `python live/pantheon-ambient.py path-to-2016.mp3 path-to-2026.mp3 --check`. Differences up to 0.05 dB are allowed for decoder versions. The app and default verification work offline without these audio files.
