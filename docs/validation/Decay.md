# Three decay tests in Cantus Live

This edition revisits the [RC4 comparisons](Field.md). The previous experiments and prediction files remain unchanged. The newer methods were chosen after those outcomes were known. All tests are retrospective. [Numerical results](decay.json) and [rendered impulse measurements](decay-render.json) are included. No new field recordings were made.

## Reading the results

All values here are seconds unless marked otherwise. MAE is the arithmetic mean of absolute prediction errors. People at a single event, channels on one recorder and adjacent pixels in a contour plot do not supply independent replications. The tests below keep these distinctions explicit.

| Site | Question | Earlier | Revised | Evidence limit |
|---|---|---:|---:|---|
| Pantheon | T30 proxy at 4 kHz, graph near 6.8 | 5.466 | 6.812 | Secondary graph, unknown climate, source spectrum, receiver set and decay interval |
| Epidaurus | S2 T20 MAE on 219 common locations | 0.343 | 0.275 | Single versus pooled launch, same published survey |
| Epidaurus | S2 radius trend MAE on 228 locations | 0.157 S1 constant | 0.102 | Averages bearings at each radius |
| Epidaurus | S2 sector interpolation MAE on 228 locations | 0.090 training mean | 0.074 | Uses measured values from the same interpolated map |
| Kanheri | Leave one T10 octave out, all six folds | 0.361 | 0.293 | Same information and folds |
| Kanheri | Include two additional octaves from Table 3 | 0.361 | 0.229 | Same recording, more frequency coverage |

## Pantheon

**What the curve says.** Read the black B trace of [Berardi and colleagues, Fig. 3](https://awc.caa-aca.ca/index.php/AWC/AWC20/paper/downloadSuppFile/693/75) using the black logarithmic axis. The red series refers to a different building. For a reproducible visual check, render page 2 at 3,160 pixels on its long edge, crop 790 × 670 from (286, 803) and register the black 100 Hz and 10 kHz ticks at approximately x = 117 and 691. Then x = 117 + 287 log₁₀(f / 100). At 4 kHz x is about 577, close to the red 4 kHz tick. The black B curve there lies a little below 7 s. The last open circle is near x = 640, or approximately 6.6 kHz, at about 4.95 s. Neither reading is a known individual microphone measurement. Carry at least 0.3 s reading uncertainty. Published values along a smooth curve are correlated.

**Predict before inverting.** The two-anchor RC4 profile extrapolated a wall-loss multiplier independently of the frequency shape of atmospheric losses. The new optional profile estimates a smooth total energy-decay rate. A constant plus a quadratic term approximates a slowly varying loss and the low-frequency side of a relaxation process. These terms do not uniquely identify the walls and air. The general solver retains frequency-dependent air attenuation, boundary absorption and intercell exchange. Its uncalibrated 4 kHz prediction remains 4.36 s.

Use 48 logarithmic midpoint samples in each octave with equal initial energy. For frequency f in kHz, set λ = a + b f² in reciprocal seconds. The reverse integrated energy of each exponentially decaying sample is exp(−λt) / λ. Sum before conversion to dB. Regress 129 evenly spaced time samples between −5 and −35 dB. This treatment follows the principle of [summing attenuated spectral components](https://pubmed.ncbi.nlm.nih.gov/25480055/). The quadratic model is a Cantus approximation.

Estimate a and b by least squares in 6 ln(10) / T using **only 250, 500, 1,000 and 2,000 Hz**, with T = 9.0, 9.2, 9.0 and 8.3. The [implementation](../../live/spectral-methods.mjs) obtains a = 1.50759 and b = 0.03836. Using only the centre tone would give 6.51 s. The octave yields 6.812 s. At the further graph endpoint the same fit gives 5.06 s. A separate integration with 192 frequencies, 4 ms bins and the production slope detector agrees within 0.1 ms at 4 kHz. This precision describes numerical agreement only. Applying all 16 combinations of ±0.3 s to the four inputs spans **5.91 to 8.10 s** at 4 kHz. This range is a sensitivity exercise, not a probability interval.

**Playback.** The [indoor solver](../../live/indoor-check.mjs) inverts each predicted decay for a positive effective multiplier on diffuse losses. It uses the twelve original pairs and a 0.16 to 6 search bracket. It rejects missing slopes and unreachable targets. Between 250 Hz and 4 kHz the new five-band MAE is 0.071 s, including the training bands. The 4 kHz multiplier is about 0.19. That large adjustment is a reason to retain the material settings by default. The fitted trend extends to 125 Hz to avoid an abrupt spectral change. Retaining the original 15 s low-band response produced a 1.77 s average discrepancy in the rendered 250 Hz band. With extrapolation the discrepancy is 0.04 s. No 125 Hz observation is scored.

**Different conditions.** [López-Martín et al., 2012, Fig. 6](https://www.sea-acustica.es/archivo/publicaciones/60.pdf) modelled a different enclosure and two occupancy states. Fitting the same rate law independently to each simulated curve at 250 Hz through 2 kHz gives 3.25 and 1.43 s at 4 kHz, against roughly 4.0 and 2.5 s. The unadjusted material cases at 4.46 and 2.29 s transfer better. Independent numerical evidence does not establish the historical atmosphere or a unique absorption law.

## Epidaurus

**Energy calculation.** [Four launches](../../live/atlas/outdoor.mjs) use seeds 846, 9107, 31153 and 66383 at 16,384 rays each. They share a mesh and a source but have separate, repeatable ray rotations and scattering choices. For each receiver, average the scattered energies in 0.5 ms bins before adding deterministic direct and image paths once. Apply the detector and estimate decay from the resulting energy. This preserves the incoming energy normalization and the high-order reflection model. It does not create four field measurements. Compare the [S1 calculations](s1-pooled.json) with [S2](s2-pooled.json).

The [Eindhoven offset-source paper, Fig. 3](https://pure.tue.nl/ws/files/51052274/2016_Project_Ancient_Acoustics_part_2_of_4_Large_scale_acoustical_measurements_in_the_Odeon_of_Herodes_Atticus_and_the_theatres_of_Epidaurus_and_Argos_Hoekstra_et_al.pdf) reports longer decays where seating banks face one another. Position, source offset and localized echoes matter. Retain the [earlier S1 registration](Field.md) and average 500 Hz and 1 kHz after measuring the bands separately. Fig. 3 and the [central source figure](https://pure.tue.nl/ws/files/51052426/2016_Project_Ancient_Acoustics_part_3_of_4_Influence_of_geomet_rical_and_material_assumptions_on_ray_based_acoustic_simulations_of_two_ancient_theatres_Van_Loenen_et_al2.pdf) are interpolated. Map comparisons can favour smooth predictions.

| Direct T20 comparison | S1 | S2 |
|---|---:|---:|
| Common measured, RC3, RC4 and pooled pairs | 221 | 219 |
| Single launch MAE | 0.319 | 0.343 |
| Pooled MAE | 0.324 | 0.275 |
| All readable positions | 226 | 228 |
| Single launch MAE on available slopes | 0.335 (224) | 0.340 (225) |
| Pooled MAE on available slopes | 0.319 (225) | 0.284 (227) |
| Single to pooled C80 error, dB | 2.24 → 2.66 | 2.23 → 2.37 |

One earlier S2 pair has no usable pooled slope. The paired comparison therefore has one fewer seat than the 220 in RC4. A missing estimate is never converted to zero.

**Spatial estimates.** The solver and map show separate outputs. A straight line fitted to simulated midband T20 against radius uses no measured T20. Over all readable locations the S1 and S2 errors are 0.137 and 0.102 s. The S1 flank error is 0.317 s for bearings at least 75° from the centre. Allowing sine and cosine of bearing in the regression reduces it to 0.203 s but raises the overall errors to 0.204 and 0.179 s. Fitting the bearing model to measured S1 and transferring to S2 gives 0.162 s, slightly worse than the S1 mean at 0.157 s.

For **interpolation**, exclude all receivers at one of fourteen radii, or exclude both sides of one of six absolute-bearing sectors with edges at 0°, 18°, 36°, 54°, 72°, 90° and the outside edge. Each position is predicted using only the four nearest remaining readings by planar distance with inverse squared distance weights. Compare with the mean of those folds’ respective training sets. The tests verify that changing any excluded reading cannot affect its estimate.

| Fold, all readable | S1 mean | S1 interpolation | S2 mean | S2 interpolation |
|---|---:|---:|---:|---:|
| Radius | 0.139 | 0.027 | 0.091 | 0.029 |
| Sector | 0.163 | 0.096 | 0.090 | 0.074 |

The 0.029 s result reflects adjacent information in the figure. It is not a demonstrated error for a new seat recording. Sector validation also benefits from correlations introduced by the authors’ interpolation. Neither the map estimates nor the radius trend changes the time history of individual echoes.

**Independent receiver comparison.** [Psarras and Kountouras, Figs. 1–5 and 11](https://www.eaa-saat.eu/SAAT2011/atti/AA2011-53_Psarras-Kountouras.pdf#page=7) provide unoccupied June 2011 dodecahedron results for the R1–R3 single-channel positions. These have a different source, setup and decay interval from Eindhoven. Figure 11 is on PDF page 7. With the long edge at 3,030 pixels, a crop starting at (430, 959) has 0 and 1 s ticks at y ≈ 357 and 143, and 500 Hz and 1 kHz symbols near x = 511 and 657. The middle and upper series nearly coincide. Allow several hundredths of a second for reading them. Standard deviations in the figure and uncertain coordinates are additional uncertainties.

| Nominal distance | Figure 500 Hz | Figure 1 kHz | Figure mean | Single | Pooled | Radius trend |
|---|---:|---:|---:|---:|---:|---:|
| 15.63 m | 0.81 | 0.96 | 0.885 | 0.783 | 0.729 | 1.112 |
| 31.75 m | 1.07 | 1.21 | 1.140 | 0.907 | 0.820 | 1.232 |
| 57.60 m | 1.07 | 1.22 | 1.145 | 1.152 | 1.134 | 1.423 |
| **T30 MAE** | | | | **0.114** | **0.162** | **0.199** |

The source is at the centre at 1.7 m. Assume an omnidirectional radiation pattern, figure angle 21°, horizontal radii, 1.2 m ear height, 25 °C and 50% RH. Temperature varied during measurement and the July humidity record is not substituted for June observations. At 18° and 24° pooled MAE is 0.177 and 0.146 s. At heights 0.8 and 1.5 m it is 0.124 and 0.121 s. The T30 radius trend is computed from 83 valid simulated points on 14 rings at ±5°, ±45° and ±85°. The last position is slightly beyond the simulation grid. No June measurements enter the trend fit. These results argue against universally replacing single-launch predictions with averages. A separate repeat with the [archived Patras monitor](Spatial.md) gives direct T20 error of 0.321 s single and 0.328 s pooled. Only four of the earlier six test positions support this comparison. The 2011 sources and archived data may overlap in origin. Do not pool them as independent trials.

## Kanheri Cave 3

[Table 3 of the Kanheri study](https://www.techscience.com/sv/v56n2/47134/html) gives A-format values for four capsules at one recorder. Average the capsules within frequency. The newly used T10 readings are 10.68, 9.76, 10.46 and 10.17 s at 63 Hz, and 0.367, 0.510, 0.405 and 0.413 s at 8 kHz. No nearby receiver was added. The table has missing low-frequency entries at 31.5 Hz. The two guard frequencies immediately adjacent to the six modelled octaves are the only additions.

The earlier fit extrapolated a correction to a basalt absorption prior. With the old geometry it scored 0.310 s, rising to 0.361 s with three entry apertures and revised geometry. Keep the three openings, two stupa height options and the reference geometry. Fit **log T10 directly against log frequency** with [Siegel’s repeated median](https://search.r-project.org/CRAN/refmans/robslopes/html/RepeatedMedian.html). Each slope is the median of the pairwise slopes through one point, and the estimator takes their median. Set the intercept to the median residual before adding an intercept. A single high-leverage low-frequency reading can then have less influence on the other bands. This is an empirical model for this dataset. The earlier results were known when choosing it.

Exclude the entire target band each time, including every capsule. The first new comparison uses five other bands. The second uses seven, including 63 Hz and 8 kHz. For the playable profile, invert the latter trend for a diffuse-loss factor for each band across the sixteen hypothetical positions. The source, doors and explicit reflection paths stay fixed. The six predictions form a cross-fitted profile. Its individual bands use different training subsets. The whole profile is not a single blind prediction.

| Hz | Table mean | RC4 | Six-band trend | Extended, live model |
|---:|---:|---:|---:|---:|
| 125 | 7.256 | 6.160 | 6.333 | 6.614 |
| 250 | 3.592 | 4.401 | 4.328 | 4.282 |
| 500 | 2.725 | 2.589 | 2.696 | 2.722 |
| 1,000 | 1.732 | 1.801 | 1.759 | 1.734 |
| 2,000 | 1.136 | 1.132 | 1.113 | 1.105 |
| 4,000 | 0.715 | 0.662 | 0.733 | 0.706 |

Without either new endpoint in training, the six central bands give 10.248 s at 63 Hz and 0.460 s at 8 kHz. The respective capsule averages are 10.268 and 0.424 s. These are reciprocal frequency checks within the same experiment. Early decay and D50 were excluded from estimation. Their mean absolute errors fall from 0.881 to 0.531 s and from 29.9 to 21.3 percentage points. The two lowest central octaves still disagree by about 0.64 and 0.69 s. Aperture dimensions, receiver coordinates and directional capsule response remain uncertain.

## Reproduce and audit

Run `npm run verify:decay` from the checkout after installing the pinned dependencies. [Prediction](../../live/pooled-predict.mjs) reconstructs both 228-point simulated maps. [Scoring](../../live/decay-check.mjs) recalculates the separate receiver tests and all room profiles. [Rendering](../../live/decay-render.mjs) generates stereo impulse responses at 48 kHz, full return and zero yaw, then measures the two ears separately at three positions per site. These tests use generated broadband impulses, with no music or recordings required. Files use LF-normalized comparison. `npm test` includes exclusion, duplicate-band, independent integration, energy, raw-path and saved-result tests. `npm run verify:transfer` reproduces the original sealed experiment.

The [render data](decay-render.json) cover Rome positions 1, 7 and 12, Kanheri 1, 9 and 16, and Epidaurus S2 points 1, 115 and 228. At 4 kHz Roman T30 averages 0.235 s absolute difference between six ears and the energy model. At 250 Hz that difference is 0.040 s. At Epidaurus 500 Hz and 1 kHz the differences are 0.119 s on six slopes and 0.044 s on five. The unresolved 1 kHz ear is retained. These tests check the rendered sound against a prediction. They do not validate the venue.

To regenerate after a method change, run `node live/pooled-predict.mjs --development`, `node live/pooled-predict.mjs`, `node live/decay-check.mjs` and `node live/decay-render.mjs` in order. Then rebuild the app and field report. Preserve the archived RC4 files when comparing versions.
