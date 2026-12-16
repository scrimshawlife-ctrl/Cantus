# Epidaurus without field calibration

RC8 · 15 December 2026

The earlier adaptive solver tended to produce too short a decay near the centre of the theatre. On the right wing the offset-source decay could already be too long. Adjusting the overall gain would conceal the spatial disagreement. This release compares three ways to propagate the reflected energy on a revised seating plan. They are available under **Acoustics → Survey comparison → Explore uncalibrated decay**. The combined calculation is the starting point for that comparison. The earlier adaptive and calibrated modes retain their original geometry for reproducibility.

## Geometry

The [Foundation of the Hellenic World's description](https://www.ime.gr/choros/epidaurus/en/exhibit/theater/desc.html) attributes the middle eight wedges to the orchestra centre, with a separate centre for each outer pair. The upper wedges follow the same construction. The [Sheffield study, section 8.2.2](https://etheses.whiterose.ac.uk/id/eprint/14905/2/443879_vol2.pdf#page=41) describes a central sweep of five sixths of a semicircle, a side radius increase of 3.50 m and total sweeps of 205° and 210°. These sources motivate a tangent reconstruction. They do not locate every surviving block.

Let r be the design radius of a row in its middle section, e = 3.5 m, and δ the angle beyond 75° on either side. The side centre is displaced a distance e from the origin opposite the unit vector at the join. The outer radius is r + e. The plan radius along a given bearing becomes

`R = sqrt((r+e)² − (e sin δ)²) − e cos δ`.

The inverse equation is `r = sqrt(R² + e² + 2 e R cos δ) − e`. Both position and tangent match at the join. [Geometry functions](../../live/atlas/epidaurus.mjs) drive the seating mesh, collision tests and local ground height. The orchestra apron matches the lower riser at the facet vertices. The seat locations retain their measured plan coordinates with ears above the revised treads. There are still 48 facets per seating row, 34 lower and 21 upper rows and the earlier height and material assumptions. Aisles, honorary seats, damaged blocks and surviving stage foundations remain approximate.

## Transport

[Rees and James](https://www.adrianjamesacoustics.com/wp-content/uploads/2023/10/Rees-James-Auditorium-Acoustics-2023-How-did-Epidaurus-sound-when-it-was-full.pdf) describe lateral returns between risers and weaker specular behavior at longer wavelengths. [One-dimensional diffuser modelling](https://www.catt.se/Lambert-1D-CATT.pdf) provides precedent for treating roughness along and across a surface differently. The following fan is a Cantus approximation. No azimuthal scattering distribution has been measured on these specific seat joints. We retain the existing frequency-dependent absorption, scattering, air attenuation, direct field, image paths and open escape boundary.

**Lateral only.** On vertical limestone faces, split the intrinsic scattering into a horizontal cosine distribution while preserving the incident vertical direction cosine. Sample sin φ uniformly on [−1, 1] about the inward surface normal. This gives azimuthal density cos φ / 2. The remaining diffuse energy redirected by a finite strip uses the ordinary three-dimensional cosine distribution. A frequency-dependent importance weight preserves the expected energy in every octave including bass-only edge events. A reflected Gaussian kernel in the vertical direction cosine regularizes the fan at the receiver. Its standard deviation is 1/√κ, using the existing directional concentration and finite-area broadening. The angular density is normalized over the inward hemisphere.

**Edge scattering.** Repeated encounters with finite risers can leave an unrealistically persistent horizontal return. Let s be the existing material scattering fraction and F the finite-width power factor from the [strip model](../../live/atlas/paths.mjs). For a secondary interaction the assumed additional broad component is `s(1−s)(1−F)`. The fan retains s. The mirror retains the balance. The components are nonnegative and sum to unity before absorption and air loss. A ray leaving the mesh escapes. The secondary split is a modelling hypothesis for unresolved edge interactions. The earlier half-escape approximation is retained on the explicitly resolved strips. See [transport](../../live/atlas/outdoor.mjs) and [angular sampling](../../live/atlas/lateral.mjs).

**Combined.** Calculate both reflected energy histories on the same three-centre mesh with four launches apiece. Give the two treatments equal weight in each time bin. Add the direct and image energies once, filter, then compute the decay and clarity. The two runs share seeds and may be correlated. This is an equal-weight model comparison in energy space. There is no selection by seat, source, measured error or decay time. No sound is added to an empty interval. The energy histograms also drive the stereo impulse generator.

The adaptive patch follows the [earlier disk derivation](Receivers.md), using 32 nominal launch cells on the new geometry instead of four. The expanded region is a numerical estimator of angular energy. It has radius `sqrt(128/N) L` at cumulative range L for N rays, which can cover multiple rows on long paths. It reduces extreme connections at the expense of spatial smoothing. Doubling the launch count shrinks this radius by √2. This tradeoff is a reason to examine the sensitivity scores before interpreting a particular seat.

## Development and independence

The [protocol](Directional-protocol.md) records the sequence. Commit `a1bbd45` froze the first solver after development using part of S1. Its [pilot scores](directional.json) were archived in `d662f68`. S2 and the earlier independent comparisons were then examined. Additional experiments included alternate surface normals and scattering fractions, ray branching, reflection-direction spread, differing strip losses, and reversing the path. The [edge experiment](risers.json) uses both maps for model development. Its independent-source predictions were saved at `8d42a6e` before extracting T30 from the six previously held Patras recordings. The combined solver was evaluated after those outcomes were known.

No measured T20, T30, C80, correction gain, impulse response or residual enters the new predictions. Automated tests block access to both maps and reproduce a live seat, including the late impulse. Model design was informed by the observations. **Uncalibrated means that the solver takes no fit or field target. It does not mean that the model choices were blind.** The Eindhoven colour samples are correlated estimates from smoothed plots in [Van Loenen et al., Fig. 8](https://pure.tue.nl/ws/files/51052426/2016_Project_Ancient_Acoustics_part_3_of_4_Influence_of_geomet_rical_and_material_assumptions_on_ray_based_acoustic_simulations_of_two_ancient_theatres_Van_Loenen_et_al2.pdf) and [Hoekstra et al., Fig. 3](https://pure.tue.nl/ws/files/51052274/2016_Project_Ancient_Acoustics_part_2_of_4_Large_scale_acoustical_measurements_in_the_Odeon_of_Herodes_Atticus_and_the_theatres_of_Epidaurus_and_Argos_Hoekstra_et_al.pdf). An improvement on these plots gives limited evidence for a new microphone or event.

## Results at the two Eindhoven sources

All decay values below are in seconds. T20 uses the −5 to −25 dB interval and T30 uses −5 to −35 dB. Both extrapolate to 60 dB. Only resolved pairs of octave estimates at 500 Hz and 1 kHz contribute. Bias means predicted minus observed. S1 has 226 readable T20 values and S2 has 228. Three S1 C80 readings are unavailable. All methods use the same available locations for each quantity.

| Source · solver | T20 MAE | Bias | Largest error | C80 MAE, dB |
|---|---:|---:|---:|---:|
| S1 adaptive | 0.214 | −0.188 | 0.634 | 2.039 |
| S1 lateral | 0.107 | +0.009 | 0.475 | 1.888 |
| S1 edge | 0.171 | −0.161 | 0.655 | 1.819 |
| S1 combined | 0.113 | −0.080 | 0.572 | 1.852 |
| S2 adaptive | 0.225 | −0.101 | 0.568 | 1.982 |
| S2 lateral | 0.151 | +0.094 | 0.853 | 1.750 |
| S2 edge | 0.129 | −0.072 | 0.378 | 1.729 |
| S2 combined | 0.117 | +0.0002 | 0.584 | 1.732 |

The [combined model](ensemble.json) improved 173 S1 and 174 S2 positions, with 107 worse across the two maps. The 90th percentile absolute errors fell from 0.378 to 0.253 s and from 0.445 to 0.247 s. The apparent near-zero S2 bias is smaller than the precision of reading the plot. It masks opposite signed errors in different areas.

| Area | S1 adaptive → combined MAE | S2 adaptive → combined MAE |
|---|---:|---:|
| Central, under 45° | 0.255 → 0.064 | 0.312 → 0.095 |
| Outer, at least 75° | 0.220 → 0.182 | 0.183 → 0.186 |

The original largest errors at S1 point 38 and S2 point 95 fell from 0.634 to 0.438 s and from 0.568 to 0.319 s. The new extremes are S1 point 11 and S2 point 204. The largest S2 error increased by about 0.016 s. The S1 wing bias remains −0.157 s. The S2 central bias of −0.089 s contrasts with a +0.118 s wing bias. A uniform correction across the seating area would obscure this.

The straightness diagnostic checks the T20 regression and T30/T20 ratio. Both bands pass at only 27 S1 and 1 S2 points of 228 for the combined model, previously 19 and 12. A cliff or plateau in the energy decay can move a fitted time considerably. The simulator does not replace an irregular trace with a straight one. The apparent precision of the tables is for comparing calculations.

| Fixed historical outlier | Plot | Combined response | Left rendered | Right rendered |
|---|---:|---:|---:|---:|
| S1 · 38 | 1.72 | 1.282 | 1.312 | 1.240 |
| S1 · 208 | 1.73 | 1.674 | 1.709 | 1.586 |
| S2 · 95 | 1.07 | 1.389 | 1.356 | 1.431 |
| S2 · 209 | 1.29 | 1.556 | 1.677 | 1.466 |

The last two columns remeasure the simulated impulse at 48 kHz and full return. Filtering and stereo phase produce different fitted times at each ear. No music was used as a measurement signal.

## Numerical stability and external checks

| Source | Seed 846 · 16,384 rays | Seed 43751 | 32,768 rays per launch | Mean absolute change for new seed / double rays |
|---|---:|---:|---:|---:|
| S1 | 0.113 | 0.120 | 0.114 | 0.046 / 0.043 |
| S2 | 0.117 | 0.113 | 0.126 | 0.047 / 0.033 |

The first three columns are T20 MAE against the readable map. The changes include all 228 positions per source. Doubling rays does not guarantee lower error against the observations.

The [reciprocity diagnostic](../../live/reciprocity-check.mjs) interchanges the two omnidirectional endpoints for the scattered field, keeping the same deterministic paths. We selected twelve positions per source, including extremes. On S1 the mean absolute T20 discrepancy went from 0.134 to 0.098 s. On S2 it went from 0.249 to 0.123 s. The corresponding C80 differences changed from 0.847 to 0.677 dB and 0.957 to 0.577 dB. Perfect reciprocity would give zero. The estimator remains direction dependent, partly because the receiver averaging, order of finite apertures and random sampling differ on reversal. The reverse calculation never modifies the forward result.

| Independent layout or metric | Comparable groups | Adaptive MAE | Combined MAE |
|---|---:|---:|---:|
| Angelakis centre T30 | 5 | 0.179 | 0.243 |
| Angelakis raised T30 | 5 | 0.220 | 0.168 |
| June T30 | 3 | 0.097 | 0.060 |
| Patras T20 | 4 | 0.306 | 0.330 |
| Patras T30 | 6 | 0.270 | 0.340 |
| Rees and James T30 at 5 m | 3 | 0.061 | 0.489 |

The [Angelakis et al.](https://odeon.dk/pdf/AA2011_51_Angelakis_Rindel_Gade.pdf) comparisons reuse the [distance groups](Arc-protocol.md). All five central groups have adaptive and combined predictions. RC6 used four because it also required a single-launch estimate. The [June comparison](https://www.eaa-saat.eu/SAAT2011/atti/AA2011-53_Psarras-Kountouras.pdf#page=7) is a separate layout. The [balloon comparison](Balloon-protocol.md) retains the documented 5 m displacement and all alternative positions. The revised models transfer poorly to that measurement. The earlier adaptive option remains available. The measurements differ in source, air conditions, registration quality and decay interval. Possible overlap across older publications precludes a pooled count.

For the [archived Patras measurements](https://ancientacoustics2011.upatras.gr/extra.html) the six newly extracted [T30 observations](patras-long.json) are 1.147, 0.820, 0.838, 0.980, 1.185 and 0.976 s for receivers 3, 5, 7, 8, 9 and 10 respectively. All supported the regression interval, but no observed pair had R² above 0.99 in both bands. Noise subtraction changed the mean of each band pair by less than 0.00005 s. The one-second files and irregular decay remain important limitations. The pre-extraction edge predictions gave 0.276 s MAE, slightly worse than the earlier 0.270 s. Do not interpret this as successful general validation.

## Measurement search for Rome and Kanheri

The inclusion rule remains a distinct in-situ acquisition in the correct room with an identifiable reverberation measure, frequency or recoverable isolated decay. Multiple copies, a new calculation on the same data or a change of receiver in simulation cannot provide independent confirmation.

**Rome.** Searches in English and Italian included the names Pantheon, Rotonda, Santa Maria ad Martyres, Agrippa, the church names in the comparison graph, Shankland, response libraries, location recordings, installed sound and heritage repositories. Searches in Spanish also checked the Panteón de Agripa. The accepted curve remains [Berardi et al., Figure 3 B](https://awc.caa-aca.ca/index.php/AWC/AWC20/paper/downloadSuppFile/693/75). Following the references back did not identify a separate series. The [López-Martín et al. paper](https://www.sea-acustica.es/archivo/publicaciones/60.pdf) explicitly models the building computationally. [Rob Godman, Figure 6](https://econtact.ca/7_2/godman_acousticspace.pdf#page=7) illustrates acoustic capture with a Pantheon photograph. The text does not document a measured Rome decay. [REVERBDATA](https://reverbdata.ipl.pt/) describes Portuguese spaces. Similarly named equipment, the Paris Panthéon and other rotundas were excluded. The [earlier undocumented modern figures](Bias.md#pantheon-and-kanheri-evidence-audit) and the [ambient-recording diagnostics](Receivers.md#pantheon-independent-recordings) remain outside all fits and tests.

**Kanheri Cave 3.** We screened literature on Buddhist prayer halls, location-recording and data repositories, archaeological records, and searches by each author, site name variants, Borivali, Mumbai and local-language terms. We found the [Umbarkar, Nandanwar and Chimankar study](https://www.techscience.com/sv/v56n2/47134/html) in multiple catalogues. Its four channels represent the same A-format recording setup. Other cave numbers, Karla, Ajanta, Elephanta and the Hulimavu cave temple are different spaces. The authors’ broader methodology work and the thesis lead did not establish another set of usable Cave 3 observations. The [ten-band consistency check](Bias.md#pantheon-and-kanheri-evidence-audit) remains internal to that recording.

**Neither indoor site gained a verified independent reverberation series in this review.** These searches cannot rule out private, unpublished or unindexed data. Both indoor models and their measurement status are unchanged.

## Reproduction

After installing the pinned dependencies, run `npm run verify:risers:summary` for the three comparisons on the saved predictions or `npm run verify:risers` for the full offline replay. The full run traces both surveys at three settings for each model, the separate layouts and the reverse paths. It can take considerable time. For the optional Patras extraction use the [protocol](Directional-protocol.md) and the original university archive. Run `npm run report:survey` to regenerate the report and full CSV. The HTML report includes a downloadable JSON file. The repository holds the per-seat predictions at both launch counts and seeds.

`npm test` checks geometry, normalization, branch expectation, independence from map values, playback input energy, regressions and archived measurements. These numerical checks provide no new site measurements.
