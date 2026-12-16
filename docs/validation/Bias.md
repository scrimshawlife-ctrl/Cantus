# Epidaurus decay calibration and independent measurements

RC7 · 15 December 2026

The calibrated mode largely removes the average shortfall on the two surveyed maps. The uncalibrated solver still underpredicts decay on those maps. The evidence supports using calibration only at the original positions. A separate balloon experiment shows the risk of extending the correction to other sources.

## Which quantities changed?

The [S1 source map](https://pure.tue.nl/ws/files/51052426/2016_Project_Ancient_Acoustics_part_3_of_4_Influence_of_geomet_rical_and_material_assumptions_on_ray_based_acoustic_simulations_of_two_ancient_theatres_Van_Loenen_et_al2.pdf) and [S2 source map](https://pure.tue.nl/ws/files/51052274/2016_Project_Ancient_Acoustics_part_2_of_4_Large_scale_acoustical_measurements_in_the_Odeon_of_Herodes_Atticus_and_the_theatres_of_Epidaurus_and_Argos_Hoekstra_et_al.pdf) come from one Eindhoven campaign. Both plots show a smoothed field. We reuse the [documented registration](Field.md) including signed angles, 14 °C, 86% RH and 0.8 m receiver height above a tread. T20 is a 60 dB extrapolation from the −5 to −25 dB regression. We average the 500 Hz and 1 kHz times only if both are available. Two central-source map readings are missing. All available readings enter every comparison below. The [RC6 report](Receivers.md) used slightly different paired sets to compare with an older solver.

| Source | Readable | Mean absolute error | Bias | 90th percentile absolute error | Largest absolute error | Improved / worse |
|---|---:|---:|---:|---:|---:|---:|
| S1 centre | 226 | 0.214 → 0.048 | −0.188 → +0.004 | 0.378 → 0.100 | 0.634 → 0.200 | 197 / 29 |
| S2 offset | 228 | 0.225 → 0.047 | −0.101 → +0.005 | 0.445 → 0.110 | 0.568 → 0.200 | 193 / 35 |

All times are seconds. Bias is prediction minus plotted reading. Values are rounded for comparing calculations. Colour interpolation, clipping and unknown receiver offsets limit measurement precision. A few milliseconds of residual bias are below what these maps can establish. Positions share contours and training observations. Neither treating all 454 values as independent trials nor inferring a population confidence interval from them is warranted.

## Local errors

| Region | S1 raw → calibrated MAE | S2 raw → calibrated MAE |
|---|---:|---:|
| Less than 45° from centre | 0.255 → 0.036 | 0.312 → 0.045 |
| At least 75° from centre | 0.220 → 0.069 | 0.183 → 0.044 |

At S1 point 38 the raw prediction of 1.086 s rose to 1.560 s against 1.72 s. At S2 point 95 the prediction fell from 1.638 to 1.040 s against 1.07 s. The largest remaining errors are at S1 point 20 and S2 point 204. Their full histories and the other residuals are in the report and CSV. The tenth-of-a-second changes at individual seats matter more than the final few milliseconds of mean bias.

| Source and point | Plot | Adaptive | Calibrated energy model | Rendered left | Rendered right |
|---|---:|---:|---:|---:|---:|
| S1 · 38 | 1.72 | 1.086 | 1.560 | 1.510 | 1.428 |
| S1 · 208 | 1.73 | 1.638 | 1.580 | 1.673 | 1.500 |
| S2 · 95 | 1.07 | 1.638 | 1.040 | 1.077 | 1.094 |
| S2 · 209 | 1.29 | 1.552 | 1.310 | 1.459 | 1.185 |

These four points were fixed by the earlier two solvers' extremes. The last two columns remeasure the 48 kHz simulated impulse responses at full return and zero yaw. Stereo filtering and phase can change a fitted slope. S1 point 208 got worse. On the full simulated grid only 18 S1 and 8 S2 positions pass the [two-band straightness screen](Receivers.md), previously 19 and 12. A small time residual does not imply a straight decay, correct echo structure or accurate listening impression.

## How the response is adjusted

1. Trace the [adaptive footprint](../../live/atlas/outdoor.mjs) with the same four launches of 16,384 rays as RC6. Retain the original arrivals and band losses.
2. In each map, exclude **every angle** on the test ring and the immediately adjacent rings. Use the closest available rings bracketing the target on precisely the same signed bearing. Interpolate linearly in radius. Near a boundary or a change in the bearing grid, hold the nearest available value on that bearing. Never mirror a bearing. Fail back to the unaltered response if no usable estimate exists.
3. In the 500 Hz and 1 kHz scattered energy histograms only, let u be seconds after direct arrival plus 80 ms. For u ≥ 0, multiply the original bin energy by `exp(β min(u, 0.5))`. Normalize each band's late sum to its original value. This preserves early energy, late energy and empty bins. Direct and image paths remain unchanged. The adjustment is an empirical change to the distribution of surviving late energy in time. It cannot identify material absorption or scattering coefficients.
4. The [bounded search](../../live/atlas/late-field.mjs) uses the same [band detector and backward integration](../../live/atlas/decay.mjs) at each trial. One shared rate between −6 and +6 per second limits the change in relative energy across the window to a factor of exp(3). The bound and 0.5 s cap are engineering choices. Keep the best valid tested response, including zero change. Both bands must resolve. The maximum discrepancy from the estimated targets is less than 0.001 s on each map.
5. Both the acoustic display and playback use the resulting field. All 456 runs test the two-band C80 difference below 10⁻⁸ dB and per-band relative integrated energy difference below 10⁻¹⁰ in the energy model. This numerical invariant cannot establish the accuracy of the simulated C80. Walking, changing the campaign setup, or applying a separate fit bypasses the map correction.

## Check the value added by the field data

| Method | S1 MAE | S2 MAE |
|---|---:|---:|
| Uncalibrated adaptive | 0.214 | 0.225 |
| Add one mean residual from eligible rings | 0.133 | 0.205 |
| Predict the mean of eligible rings | 0.140 | 0.098 |
| Interpolate the plot along the bearing | 0.048 | 0.047 |
| Render target through the energy model | 0.048 | 0.047 |
| Withhold a bilateral angular sector instead | 0.096 | 0.074 |
| Transfer the other source map | 0.172 | 0.176 |

The map interpolation accounts for essentially all of the T20 improvement. The acoustic computation supplies a response consistent with that estimate. The first three empirical comparisons exclude the test ring and its neighbors. The sector challenge uses a different fit, removing every radius in the matching 18° absolute-angle interval on both sides. It interpolates from four nearest remaining positions by inverse squared distance. Opposite-source transfer uses the original ring exclusion on the other source map. Both sources were known during development. Adjacent contour pixels may share underlying microphone data despite these exclusions.

## Independent balloon experiment

[Rees and James (2023), Figures 4–5](https://www.adrianjamesacoustics.com/wp-content/uploads/2023/10/Rees-James-Auditorium-Acoustics-2023-How-did-Epidaurus-sound-when-it-was-full.pdf) recorded balloon bursts using an NT-SF1 and MixPre 6. This is a separate acquisition. The [protocol](Balloon-protocol.md) and [predictions](balloon-predictions.json) were committed at `0074b0c` before the Figure 5 values were extracted. The authors' conclusions, receiver plan and two centre times were already known. This is a retrospective external check. No T30 point entered a fit.

The initial protocol estimated a source displacement of 6.7 m from the drawn plan. The text below Figure 4 explicitly gives **5 m** to the actor’s right. Both positions were in the frozen set. The predeclared comparison and the documented coordinate are reported together. Receiver locations, heights, source pattern and weather remain approximate. The source called S1 in this experiment differs from Eindhoven S1.

| Receiver | Figure 5 T30 | Raw, 6.7 m | Transfer, 6.7 m | Raw, 5 m | Transfer, 5 m |
|---|---:|---:|---:|---:|---:|
| R1 | 1.102 | 0.959 | 1.183 | 1.021 | 1.763 |
| R2 | 1.053 | 1.174 | 1.126 | 1.041 | 1.561 |
| R3 | 1.148 | 1.200 | 2.316 | 1.238 | 1.604 |
| Mean absolute error | — | 0.106 | 0.441 | 0.061 | 0.542 |

Each plotted T30 observation averages two markers per band in the 500 and 1000 Hz octaves. The markers in the PDF vector chart include a coincident pair at 500 Hz. Recover the y coordinates and transform with `1.8 (y − 45.42) / (294.78 − 45.42)` seconds. The two band averages agree with the drawn mean line within 0.002 s. This checks digitization only. Marker coordinates, axes and the PDF hash are in [the source register](decay-sources.json). Precision in the table is computational. The article reports poor signal-to-noise ratios at lower frequencies.

For the transfer challenge only, the original four-neighbor Eindhoven S1 map estimated a T20 target at each new coordinate. T30 was then computed independently over the −5 to −35 dB interval. The bounded T20 adjustment cannot constrain late echoes below −25 dB. Even the two height variants at x = 6.7 m favor the raw model. At 0.8 m the two errors are 0.117 and 0.551 s. At 1.5 m they are 0.118 and 0.346 s. Three receivers cannot validate the rest of the theatre. **No map correction is applied to these positions in the app.**

## Pantheon and Kanheri evidence audit

An independent reverberation check needs a separate acquisition at the same site, an identifiable decay metric and enough information to compare frequencies or recover the decay. A new copy of the same graph, an additional microphone capsule, a room simulation or a recording of continual activity does not supply a second acquisition.

**Rome.** [Berardi et al., Figure 3, curve B](https://awc.caa-aca.ca/index.php/AWC/AWC20/paper/downloadSuppFile/693/75) remains the historical comparison. The figure reads about 9.2 and 9.0 s at 500 Hz and 1 kHz. The original decay interval, occupancy and source coordinates remain unknown. The [Shankland paper](https://doi.org/10.1121/1.1912648) concerns Roman basilicas. Its publicly accessible bibliographic record does not establish a separate Pantheon series. The [López-Martín study](https://www.sea-acustica.es/archivo/publicaciones/60.pdf) supplies simulation assumptions. The [previous ambient screening](Receivers.md) provides noisy field recordings without identifiable isolated decay measurements.

A [secondary account attributed to Silvano Salvador](https://it.scribd.com/document/982733956/Pietre-parlanti-acustica-architettonica-sacra) reports the following RT60 values, in seconds. It refers broadly to campaigns between 2000 and 2015.

| Reported state | 500 Hz | 1 kHz |
|---|---:|---:|
| Empty | 5.8 | 5.2 |
| With visitors | 4.2 | 3.8 |

Searches using the values and site name in multiple languages did not establish an identifiable acquisition, a data file, the decay estimator or a matching primary report. The source lacks enough provenance to assign the contrast with the historical curve to visitors, building changes or a measurement method. These numbers are quarantined in the register. They play no part in the parameters, errors or simulation. The 4 kHz prediction remains a frequency holdout within the historical curve.

**Kanheri.** The [2022 study, Tables 3 and 5](https://www.techscience.com/sv/v56n2/47134/html) gives four channels from a single Cave 3 receiver. The two available 31.5 Hz measurements average 17.313 s. The four at 16 kHz average 0.22125 s. Averaging available channels within each band and then all ten octave means reproduces the summary T10 of 4.538 s (4.538125 before rounding). Entering zero for the missing channels would corrupt that comparison. The summary T20 and T30 have different fit intervals. They cannot substitute for a second measurement or octave-specific T10.

Using only the six 125–4000 Hz octave means in the existing repeated-median trend gives 15.978 s at 31.5 Hz and 0.295 s at 16 kHz. The respective signed errors are −1.335 and +0.074 s. These endpoints are diagnostic extrapolations. Neither is a new simulation band or an independent microphone. No frequency was added to the live fit.

**Search scope.** The follow-up covered the paper titles, authors, reported values, nearby cave names, alternate spellings and local-language terms. The [OpenAlex title and abstract search](https://api.openalex.org/works?filter=title_and_abstract.search:kanheri&per_page=100) returned 66 records at review. Only the existing paper matched the acoustic screening terms. The [Zenodo catalogue](https://zenodo.org/search?q=Kanheri) returned 26 items. A [DataCite lookup](https://api.datacite.org/dois?query=kanheri%20AND%20%28acoustics%20OR%20reverberation%29) returned no matches. A university thesis lead could not be verified through the repository. The earlier [citation and archive checks](Receivers.md) remain applicable. These are limits of the public material examined. No new recording or site visit was made.

A useful additional measurement would identify the source and receiver coordinates and heights, orientation, date, occupancy, openings and approximate weather. It would include either a calibrated decay table with the fit interval and bandwidth, or the deconvolved impulse with noise and clipping information. For Rome the door state and crowd are particularly important. For Kanheri the cave number and the microphone location relative to the stupa and columns are essential.

## Reproduce

Run `npm run verify:calibration` from the source checkout after installing the pinned dependencies. It first regenerates predictions for the separate source, then both map fits and finally the comparisons. `npm run verify:local` reconstructs the earlier adaptive baseline. The [per-position S1](s1-calibration.json) and [S2](s2-calibration.json) files contain the donor radii, target time, fitted rate, actual model output, clarity, slope flags and challenge predictions. [Summary](calibration.json) includes group statistics and errors. `npm run report:survey` regenerates the interactive comparisons and CSV. No publication download is required to repeat the numerical calculations.
