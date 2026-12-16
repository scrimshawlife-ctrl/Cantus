# Epidaurus · finite return experiment

RC9 adds an **optional uncalibrated** method to the earlier three-centre seating model. In Cantus Live choose **Epidaurus → Acoustics → Survey comparison → Explore finite returns**. Toggle **Ray sampling** to compare treatments. The previous combined calculation is still available. These studies concern the reference theatre. They supply no accuracy estimate for the new generated buildings.

## Physics and numerical assumptions

Inspection of the energy histories showed a disproportionate influence of repeated nearly horizontal encounters with vertical seat faces on the last decade of the T30 regression. Cutting off high orders indiscriminately also reduced T20 in areas where it was already too short. [Rees and James](https://www.adrianjamesacoustics.com/wp-content/uploads/2023/10/Rees-James-Auditorium-Acoustics-2023-How-did-Epidaurus-sound-when-it-was-full.pdf) discuss lateral riser reflections. [Rindel's hybrid-method paper](https://www.odeon.dk/pdf/AustralAc_1995_Rindel.pdf) motivates distinguishing confirmed early images from statistical later energy. Neither paper supplies the attenuation function below. It is a Cantus sensitivity hypothesis.

The [solver](../../live/atlas/outdoor.mjs) retains the [RC8](Directional.md) seating, materials, weather, source and receiver locations, four rotations in each of two scattering banks, direct sound, confirmed images and detector. For each reflected receiver contribution it makes two changes.

1. Through order three it omits the unconfirmed approximate mirror lobe. Resolved first-order and budgeted second-order image events still enter once. Diffuse and lateral connections remain active. This is conservative. There is no third-order image enumeration, so some genuine early energy can be absent.
2. After three limestone riser interactions accumulate the squared free flights, including the final segment to the listener. Normalize by 2R², the squared right-angle chord at the outer radius R. Call this quantity X. Let u be the incident direction cosine along the tangent at the first riser. Weight that receiver contribution by `exp(−0.5 X² (2 − exp(−50 u²)))`. This bounded approximation represents uncertainty in maintaining a narrow path across successive strips. It uses the 0.1 direction-cosine scale of the previous fan. It never amplifies energy. Lost receiver power is treated as unresolved escape. Walkers still follow the same random sequence and the approximation does not redistribute the missing power into other directions. It is neither a full wave solution nor an energy closure proof.

The two banks are averaged in energy before the deterministic paths enter. The same history is used for playback. No observation, estimate of target decay, campaign label, per-seat gain or time cutoff participates. The thresholds, exponent and scale are modelling decisions informed by prior outcomes. [Protocol and development scope](Finite-protocol.md). Commit `0b56430` saved the model and all monitor predictions before the last four T30 measurements were extracted. Those locations had already been seen for other metrics. The remaining results are retrospective.

## Map results

Values are RC8 combined → finite. T20 extrapolates the −5 to −25 dB decay. T30 uses −5 to −35 dB. Means require estimates at both 500 Hz and 1 kHz. The Eindhoven observations are colour readings from smoothed contours, with spatial correlation and limited precision. Sources are [Van Loenen et al., Fig. 8](https://pure.tue.nl/ws/files/51052426/2016_Project_Ancient_Acoustics_part_3_of_4_Influence_of_geomet_rical_and_material_assumptions_on_ray_based_acoustic_simulations_of_two_ancient_theatres_Van_Loenen_et_al2.pdf) and [Hoekstra et al., Fig. 3](https://pure.tue.nl/ws/files/51052274/2016_Project_Ancient_Acoustics_part_2_of_4_Large_scale_acoustical_measurements_in_the_Odeon_of_Herodes_Atticus_and_the_theatres_of_Epidaurus_and_Argos_Hoekstra_et_al.pdf).

| Metric | S1 central | S2 offset |
|---|---:|---:|
| T20 mean absolute error, s | 0.113 → 0.123 | 0.117 → 0.083 |
| Bias, predicted minus measured, s | −0.080 → −0.038 | +0.0002 → +0.023 |
| 90th percentile, s | 0.253 → 0.253 | 0.247 → 0.173 |
| Largest error, s | 0.572 → 0.397 | 0.584 → 0.288 |
| Central region, below 45°, MAE in s | 0.064 → 0.095 | 0.095 → 0.070 |
| Lower wings, 75° or greater, MAE in s | 0.269 → 0.156 | 0.113 → 0.096 |
| Upper wings, 75° or greater, MAE in s | 0.100 → 0.192 | 0.250 → 0.086 |
| C80 mean absolute error, dB | 1.852 → 1.457 | 1.732 → 2.041 |
| Both octaves straight, out of 228 | 27 → 122 | 1 → 45 |

The new method helped 103 of 226 S1 readings and 142 of 228 S2 readings. It reduced the former S1 point 11 error to 0.373 s and the former S2 point 204 error to 0.132 s. The new largest errors occur at S1 point 182 and S2 point 166. S1 upper wings worsened. The [straightness diagnostic](https://acta-acustica.edpsciences.org/articles/aacus/full_html/2023/01/aacus230007/aacus230007.html) checks R² ≥ 0.99 and at most 10% T30/T20 deviation. Even the better scores leave many irregular decays.

A second seed gave S1 and S2 MAEs of 0.099 and 0.075 s. Doubling each launch gave 0.116 and 0.094 s. Mean absolute changes of the predictions were 0.037 and 0.031 s with the new seed, 0.033 and 0.032 s with more rays. On reversing twelve paths per source, T20 disagreements grew from 0.098 to 0.187 s and from 0.123 to 0.146 s. This method depends on launch direction. See [S1](reverse-finite-s1.json) and [S2](reverse-finite-s2.json). Stereo checks at six locations are included in the [scores](finite.json). At S1 point 11, the right-channel remeasurement did not support both octave slopes. It remains missing.

## External T30

| Group | Pairs | RC6 adaptive MAE, s | RC8 combined | Finite |
|---|---:|---:|---:|---:|
| [Angelakis et al.](https://odeon.dk/pdf/AA2011_51_Angelakis_Rindel_Gade.pdf) centre | 5 | 0.179 | 0.243 | 0.100 |
| Angelakis elevated | 5 | 0.220 | 0.168 | 0.156 |
| [June](https://www.eaa-saat.eu/SAAT2011/atti/AA2011-53_Psarras-Kountouras.pdf) | 3 | 0.097 | 0.060 | 0.037 |
| Patras, previously scored | 6 | 0.270 | 0.340 | 0.232 |
| Patras, reserved T30 | 4 | 0.273 | 0.270 | 0.276 |
| Rees and James, documented 5 m | 3 | 0.061 | 0.489 | 0.213 |

The earlier regression against RC6 remains at the balloon receivers. The assumed 6.7 m offset gives a smaller 0.123 s error, but the source text specifies 5 m. Alternative offsets and listener heights are sensitivity cases. Avoid pooling different publications and layouts.

At the four [reserved recordings](patras-remaining.json) the predictions were 0.986, 1.026, 1.078 and 1.389 s versus 0.656, 0.720, 0.850 and 1.149 s for R1, R2, R4 and R6, respectively. All four were too long. Omitting the final 80 ms noise estimate changes their measured midband means by less than 0.000012 s. These one-second responses come from the [same Patras archive](https://ancientacoustics2011.upatras.gr/extra.html). Their extraction adds no new site visit. The model has **not** eliminated systematic error. A fresh set of registered pressure responses is still required.

## Independent reverberation search

We screened literature, survey archives and sound libraries under local names, alternative spellings and authors. The acceptance criterion was a distinct on-site recording in the correct space with an identifiable decay estimate or recoverable isolated impulse. Earlier findings and rejected alternatives are in [Directional](Directional.md) and [Bias](Bias.md).

**Rome.** [Gert Sperling](https://ftp.gwdg.de/pub/misc/EMIS/journals/NNJ/conf_reps_v6n1-Sperling.html) documents an after-hours experiment on 21 March 2002 at the centre of the rotunda. It is a separate listening observation. The author explicitly leaves instrumental verification open, with no timed decay supplied. The [López-Martín study](https://www.sea-acustica.es/archivo/publicaciones/60.pdf) is a virtual reconstruction. [Berardi et al., Figure 3 B](https://awc.caa-aca.ca/index.php/AWC/AWC20/paper/downloadSuppFile/693/75) remains the existing curve. The other secondary claims could not be linked to a second acquisition.

**Kanheri Cave 3.** Searches included Kanhery, Borivali, chaitya, local-language terms, institutional archives and measurement repositories. [Umbarkar et al.](https://www.techscience.com/sv/v56n2/47134/html) document a single four-channel setup. The [alternate catalogue entry](https://www.sciopen.com/article/10.32604/sv.2022.015322) has the same DOI. Other caves and additional processing of this acquisition cannot serve as independent replication.

No new verified numerical reverberation series entered either indoor model. This negative search does not exclude unpublished or inaccessible data.
