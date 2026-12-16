# Cantus RC4 · Evidence and residual errors

The [source register](../../live/atlas/surveys.mjs) contains the complete links used by the application. The [previous study](Spatial.md) belongs to RC3. RC4 preserves both earlier theatre benchmarks. References below distinguish site measurements, approximate figure readings, numerical studies and assumed physical parameters.

## Epidaurus

### Test design

The [transfer protocol](Transfer-protocol.md) is recorded in `f059f40`. Commit `1486d8a` contains the solver and [second-source predictions](s2-predictions.json) before extraction of the individual S2 values. The LF-normalized prediction digest is `95252e0c72d5fa0466c1ed03737e996f2d5405d2387987e7bae887791c6a2920`. This is a retrospective test at a new source within the same survey. The published article, aggregate findings and S1 measurements were already known. No adjustment was made using the S2 scores.

- Positions are registered by ring and bearing at the original [S1 coordinates](eindhoven.json). The [S1 source map](https://pure.tue.nl/ws/files/51052426/2016_Project_Ancient_Acoustics_part_3_of_4_Influence_of_geomet_rical_and_material_assumptions_on_ray_based_acoustic_simulations_of_two_ancient_theatres_Van_Loenen_et_al2.pdf) and [S2 article](https://pure.tue.nl/ws/files/51052274/2016_Project_Ancient_Acoustics_part_2_of_4_Large_scale_acoustical_measurements_in_the_Odeon_of_Herodes_Atticus_and_the_theatres_of_Epidaurus_and_Argos_Hoekstra_et_al.pdf) show the same broad arrangement, with differences in plot geometry. The physical locations are approximate. Eight rows of twelve and six rows of twenty-two give 228 seating points. No orchestra or head recordings are counted.
- The second source is about 5.75 m to the left and 3.55 m behind the centre on the plan in Fig. 1. The study uses an isotropic approximation to a rotated dodecahedron at 1.5 m, a receiver 0.8 m above each tread and air at 14 °C and 86% relative humidity. There is no audience.
- The [digitizer](../../live/digitize_offset.py) registers white disc centres against their dark borders in the two right panels of Fig. 3. It samples an 18–22 pixel annulus and matches local colours to the printed scales. The [extraction](offset.json) records pixel centres and local 90th–10th percentile colour spreads. This local range is a colour diagnostic. It cannot establish an experimental confidence interval.
- Average the 500 Hz and 1 kHz readings within each position, then compute absolute and signed errors. Positive bias denotes overprediction. Compare both methods on the intersection of resolvable positions. The [scores](transfer.json) include flanks, centre, colour-limit and repeat checks. The two figures have different colour scales. Eight first-source readings saturate at the published 15 dB maximum. Removing the outer 4% of the S2 colour scales did not change the paired samples.

| S2 test | Pairs | RC3 MAE | Revised MAE | Revised bias | S1 constant MAE |
|---|---:|---:|---:|---:|---:|
| C80, dB | 228 | 5.084 | 2.226 | −0.559 | 2.236 |
| T20, s | 220 | 0.511 | 0.343 | +0.041 | 0.159 |

A constant value remains highly competitive for clarity and better for decay. At the sides, the RC3 clarity error averaged 7.18 dB and the revised estimate 1.82 dB on 68 points. S2 decay support was 223 positions for RC3 and 225 for RC4. A second seed changes C80 by 1.70 dB on average and T20 by 0.31 s on the 215 pairs that also have a repeat slope. The repeat is a diagnostic. The supplied results retain seed 846.

### What changed

The model treats resolved specular reflections differently from later ray energy. For a coherent interaction with surface scattering fraction s and finite-strip power factor F, the mirror carries `(1 − s) F`. The diffuse branch gets `s + 0.5 (1 − s)(1 − F)`. The remaining half of the finite-size deficit is treated as escape over the edge. This is a bilateral approximation. The fractions sum to one before separate material and atmospheric losses. The next specular collision determines the range on sampled paths. The listener range is used on receiver connections.

For later paths outside the image calculation, applying a further coherent aperture loss at every bounce had attenuated the repeated reflections as if energy had left the theatre. RC4 retains those returns using the finite geometry and frequency-dependent scattering, tracing up to 32 interactions. It does not solve complex pressure diffraction around a wedge. See [Rees and James](https://www.adrianjamesacoustics.com/wp-content/uploads/2023/10/Rees-James-Auditorium-Acoustics-2023-How-did-Epidaurus-sound-when-it-was-full.pdf) for the physical motivation. The assumed half split and truncation count are modelling choices. S1 informed the choice of approach. Both versions use 16,384 rays per study source. The casual walk uses a lower 2,048-ray budget.

### Earlier Patras data

[Psarras et al., Table I](https://doi.org/10.3813/AAA.918585) specify R10 at 45°, correcting an earlier graphical estimate of 38°. The [2004 archive](https://ancientacoustics2011.upatras.gr/extra.html) used a studio monitor. The published on-axis deconvolution cannot recover its full off-axis radiation pattern. We tested pressure proportional to `[(1 + cos θ) / 2]ⁿ` for n = 0, 1, 2 and 4. The axis is directed along the horizontal bearing to each nominal probe and stays fixed during walking. The n = 2 example is an assumed source. No anechoic polar measurement was found for this setup.

The [sensitivity table](monitor.json) keeps the original split for comparability. The previous six test positions were known in RC4 development. On these positions the four source assumptions give C80 errors of 7.59, 2.23, 2.16 and 2.60 dB. Fitting a separate late gain on the four original training positions worsens the n = 2 error to 3.56 dB. No gain was loaded for either campaign. The original [RC3 prediction file](patras-predictions.json) and old coordinates remain reproducible. Do not combine the three-band Patras error and two-band Eindhoven error.

## Pantheon

[The CATT simulation by López-Martín and colleagues](https://www.sea-acustica.es/archivo/publicaciones/60.pdf) describes a 49,172 m³ room. Cantus uses its own approximately 54,497 m³ geometry. The [material module](../../live/atlas/pantheon.mjs) transcribes the distinct octave assumptions for lower and upper concrete, painted bays and walls, marble paving and columns, bronze entry and visitor zone. These are published simulation parameters. They were not measured on site in this work.

The reference model accounts for painted recesses with the study's 2,778.9 m² equivalent area in the diffuse calculation. The explicit finite mesh has about 1,059 m². Selecting mesh area alone raises the predicted 500 Hz T20 from 10.70 to 14.17 s. The independent residence diagnostic integrates the simplified individual facets and therefore exceeds the coupled estimate by about 0.27 s. Visitor coverage interpolates area-weighted absorption and scattering between empty and occupied floor surfaces. The reference assumes zero coverage. It represents no specific historical crowd.

The new octave calculation samples twelve log-spaced midpoint frequencies across each octave. Each carries equal initial energy for an assumed pink spectrum. Along an early path of length L the air multiplier in energy is the mean of `10^(−α(f)L/10)` using the ISO 9613-1 attenuation expression. In the diffuse system, spatially uniform air loss commutes with room exchange. Propagate the minimum attenuation through the matrix and multiply by the mean of the remaining attenuation factors. This agrees with independently advancing twelve energy systems. The earlier 5.89 s result at 4 kHz applies to a single tone. An octave can have a longer tail than its centre frequency.

[Berardi et al., Fig. 3, B](https://awc.caa-aca.ca/index.php/AWC/AWC20/paper/downloadSuppFile/693/75) supplies approximate readings across five frequencies. The source, receiver, decay interval, door state and occupancy are unspecified. Allow at least 0.3 s for reading the secondary graph. The same twelve Cantus probe pairs give the following T30 proxies in seconds.

| Hz | Approximate graph | RC3 | RC4 materials | Optional graph estimate |
|---:|---:|---:|---:|---:|
| 250 | 9.0 | 28.58 | 13.38 | 9.00 |
| 500 | 9.2 | 20.21 | 10.71 | 9.12 |
| 1,000 | 9.0 | 14.44 | 8.54 | 8.93 |
| 2,000 | 8.3 | 9.32 | 6.84 | 8.29 |
| 4,000 | 6.8 | 4.48 | 4.36 | 5.47 |

The five-band MAE fell from 7.88 to 2.05 s without a fit to the graph. The optional profile estimates two diffuse loss multipliers at 250 Hz and 2 kHz using all 27 simulated pairs. Interpolate on log-frequency and log-loss, holding the lower end constant and extrapolating to 4 kHz within [0.35, 4]. At 500 Hz, 1 kHz and 4 kHz the mean error falls from 1.47 to 0.50 s on the original twelve pairs. The high-frequency shortfall of about 1.33 s remains. A separate leave-one-band-out routine refits its trend on the remaining solvable bands. Neither calculation tests unseen microphone positions.

The comparison against Fig. 6 uses the fifteen positions inferred from Fig. 3 with the southern source F2, 1.5 m emitter and 1.2 m ears, closed doors and the different room volume. The two numerical models differ by 1.03 s on average in the empty state and 0.88 s in the full-floor scenario. No visitor fraction or climate has been inferred from the graph.

## Additional site evidence

| Site | Additional source | Application and limit |
|---|---|---|
| Kanheri | [Buddhist Monuments, p. 167](https://ignca.gov.in/Asi_data/50352.pdf#page=176) and [Kail measurements as reported by Puratattva](https://puratattva.in/kanheri-cave-complex/) | Three portals and four of the 34 supports in front. The default 4.9 m stupa and the 6.7 m alternative differ by 0.07 s at 500 Hz in this model. The actual profile, door dimensions and conflicting stupa datums are unresolved. These accounts may share earlier survey material. |
| Karnak | [Memphis project](https://www.memphis.edu/hypostyle/about_hall/), [Digital Karnak](https://digitalkarnak.ucsc.edu/Hypostyle-Hall/) and [Ramesses III sandstone](https://mkaq.journals.ekb.eg/article_162914_39663f316209267a580b35297db34405.pdf#page=13) | The 5.4 m capitals and 24 m roof inform the geometry. Density and porosity from a different structure at Karnak enter a sensitivity check only. |
| Parthenon | [Geological Society of Greece, 2025, Table 2](https://ege2025lesvos.gr/wp-content/uploads/2025/08/07_ABSTRACTS_151-200_NEW_18_08_2025_1.pdf#page=48) | Ancient Pentelic specimens give different ultrasonic stiffness estimates by orientation. The two envelope ranges test idealized frame sensitivity. No ultrasonic stiffness is substituted for a joint or air absorption. |
| Hōryū-ji | [Japanese metrology table](https://dl.ndl.go.jp/view/prepareDownload?contentNo=1&itemId=info%3Andljp%2Fpid%2F10632053#page=2) and [national inventory](https://api.online.bunka.go.jp/heritages/detail/146378) | Summed bay lengths constrain five pagoda cores and the main hall. The third floor-motion pattern remains poorly reproduced, with a modal assurance criterion of 0.169. |

No additional independent airborne receiver campaign was located for these four cases. The [Kanheri field study](https://www.techscience.com/sv/v56n2/47134/html) remains a single-location observation with four channels. Its revised multi-position prediction gives a T10 error of 0.83 s across six bands, or 0.36 s holding out one frequency at a time. This is slightly worse than the previous fitted 0.31 s. Geometry was retained on documentary grounds. Structural and material measurements at the three other sites cannot validate a lost room response.

## Reproduction

Run in a checkout after `npm ci --ignore-scripts`. The solver and bundled numerical inputs run offline. To reproduce the optional digitization, download the linked Eindhoven Part 2 PDF separately. SHA-256 is checked before processing. Use Python, NumPy, Pillow and Poppler 26.11.0 for the reference raster. No original images or measured sound files are in the release.

```text
npm test
npm run verify:spatial
npm run verify:transfer
npm run verify:architecture
npm run report:survey
python live/digitize_offset.py ../theatre.pdf reports/offset-replay.json
```

Compare the parsed JSON with [offset.json](offset.json). The [earlier protocol](Spatial-protocol.md) and [second-source protocol](Transfer-protocol.md) preserve the chronology. Reproducing the ten raw responses uses the separate Patras archive as described in [the earlier report](Spatial.md).
