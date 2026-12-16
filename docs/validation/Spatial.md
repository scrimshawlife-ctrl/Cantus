# Cantus spatial study · RC3 archive

**Historical report.** This file describes revision `6d2e66b`. For the corresponding versions of evolving files such as surveys.json and residence.json, read that commit in the included Git bundle. [RC4 methods and scores](Field.md) cover the revised model and offset-source test.

The research question is whether a prediction survives a change of location. The cleanest available new test is at Epidaurus. For the other five sites, Cantus separates airborne data, material measurements, structural vibration and numerical checks. No new field measurements were made.

## Status by site

| Site | Evidence used here | What remains unknown |
|---|---|---|
| Epidaurus | Ten archived S1 responses, a four plus six receiver split, a separate map and two later centre times | Absolute level, exact coordinates, source directivity, edge diffraction and occupied response |
| Pantheon | Measured opening dimensions, a secondary decay plot, two air states in addition to the reference and six numerical source locations | Microphone geometry, decay interval, atmospheric state, furnishings and attendance |
| Kanheri 3 | A four-channel single-location observation, three section conventions and 16 candidate positions | Microphone coordinates, section datums, opening geometry and differences between positions |
| Karnak | Direct ultrasonic paths grouped by stone block and three numerical locations | Transfer from loose weathered blocks to the standing stone, roof leakage and ancient room response |
| Parthenon | Vibration transfer between surviving colonnades and three numerical locations | Joint and corner stiffness, missing fabric and enclosed historical sound |
| Hōryū-ji | Equivalent floor weights, five-level vibration shapes and three numerical locations | Post connection, timber joints, detailed hall and courtyard surfaces and airborne responses |

Use [the source register](../../live/atlas/surveys.mjs) for the architectural plans and table locations. The browser report contains [the site calculations](surveys.json), with additional numerical data available below. Knobs and survey poses use metres, with Y vertical. The fixed survey results never follow a free walk.

## Epidaurus

### Within one campaign

The [protocol](Spatial-protocol.md) predates extraction of the receiver metrics. The researcher had seen the publications and receiver drawing. This is a retrospective split. The first commit recording the protocol is `0a164af` and the first commit with the [predictions](patras-predictions.json) is `491b56f`. The SHA-256 of that file with LF endings is `8841a53c7624144b1c35b01a5f66f4a951e92d250478f14a7c7759fc81fbdbe0`. Compare [the extracted test results](patras.json). No geometry, material, height or gain selection used those six test errors.

The [Patras archive](https://ancientacoustics2011.upatras.gr/extra.html) includes a receiver plan. Use the ACO Pacific S1 traces r1w_a through r10w_a. The archive checksum and individual CRCs guard against file and header mix-ups. The loader accepts 44,100 samples and discards a three-number header only after checking its contents. The records span one second. Time zero follows the archived onset. No reliable absolute delay is inferred.

- Estimate octave energy in 0.5 ms bins after causal filtering. Subtract the mean bin energy of the final 80 ms with a floor at zero. The same octave filter design defines the energy response of the numerical detector. Direct and image paths carry deterministic arrival energy. The outdoor solver keeps the arrival times separate from the coarser 4 ms auralization tail.
- The primary C80 value is the arithmetic mean in dB across 500 Hz, 1 kHz and 2 kHz. The D50 and T20 summaries require both 500 Hz and 1 kHz. The T20 slope uses −5 to −25 dB, at least 10 dB estimated noise margin and a span greater than 87% of the interval. A slope can still describe a stepped decay badly. Per-band fit quality is preserved. Omitting noise subtraction changed the primary score by less than 0.001 dB at every withheld position.
- Distances follow [Psarras et al.](https://doi.org/10.3813/AAA.918585) and the diagram in the archive. They are treated as horizontal. Angles are nominal, especially the tenth. The sensitivity cases use 0.8 m, 1.2 m and 1.5 m ear heights and an alternative slant interpretation. Source height is 1.5 m. Default air is 20 °C and 50% RH. The source is omnidirectional.
- R1, R2, R4 and R6 supplied one multiplier on scattered and unresolved high-order energy. Solve for zero mean C80 bias within [1/64, 4]. This gave 0.2366617. R3, R5, R7, R8, R9 and R10 were reserved as complete receivers. The raw, fitted and constant-predictor errors averaged 3.37, 2.77 and 2.34 dB respectively. The largest fitted error was +5.47 dB at R9. Only three withheld T20 pairs were resolved. Six positions from one emitter do not establish performance for untested directions.
- Predictions use 16,384 rays per source and up to 16 reflections. In the adjusted test the 8,192- and 2,048-ray errors were 4.03 and 3.73 dB. The nominal adjusted result depends on sampling. The live study positions use the raw model at 16,384 rays. Ordinary walking outside study mode uses 2,048. The fitted correction is excluded from normal use.

### Other campaigns

[Van Loenen et al., Fig. 8](https://pure.tue.nl/ws/files/51052426/2016_Project_Ancient_Acoustics_part_3_of_4_Influence_of_geomet_rical_and_material_assumptions_on_ray_based_acoustic_simulations_of_two_ancient_theatres_Van_Loenen_et_al2.pdf) report spatial averages over 500 Hz and 1 kHz, with the measured panels averaging five source rotations. The [campaign description](https://pure.tue.nl/ws/files/51052274/2016_Project_Ancient_Acoustics_part_2_of_4_Large_scale_acoustical_measurements_in_the_Odeon_of_Herodes_Atticus_and_the_theatres_of_Epidaurus_and_Argos_Hoekstra_et_al.pdf) supplies context for weather and the larger sample. We used the upper measured panels of Fig. 8. No lower simulated panel supplied targets.

The [digitizer](../../live/digitize_epidaurus.py) verifies the source hash, locates 228 marks on 14 rings, checks light marker centres and reads a 13–18 pixel annulus against the colour bars. Fewer than 40 matching pixels leaves a missing value. The original plots interpolate between receivers. Small differences in rasterization and palette, adjacent colours and uncertain radii limit confidence. The local 90th–10th percentile range in [the estimates](eindhoven.json) describes colour variation. It does not measure experimental uncertainty. Eight C80 values hit the upper limit. The reported signs are model minus observation.

[The external scores](external.json) show a positive C80 bias of 3.94 dB and a T20 bias of −0.65 s for the raw model. The transferred gain raises C80 MAE from 4.12 to 9.35 dB on 225 readable points. Only 75 of 226 available T20 readings had a corresponding adjusted slope, versus 224 raw. The mean time across surviving samples has different support and must not rank the two approaches. Position correlation is descriptive, with no independence assumption about the 228 colours. The centre-to-flank change in raw clarity is about 2.75 dB against 5.23 dB on the map.

[Rees and James, Figs. 4 and 6](https://www.adrianjamesacoustics.com/wp-content/uploads/2023/10/Rees-James-Auditorium-Acoustics-2023-How-did-Epidaurus-sound-when-it-was-full.pdf) give approximate centre times of 14 and 16 ms. The two-band raw estimate is 9.64 and 10.04 ms. This comparison has uncertain coordinates and filtering. The 48-point synthetic theatre grid is independent of all receiver lists and carries no new measured values.

## Propagation and energy checks

The narrow dimension of a physical riser, tread or column is distinguished from its polygon subdivisions. The [finite-strip approximation](https://strutt.arup.com/help/Auditorium_Acoustics/Reflector.htm) scales specular energy by the smaller of 1 and `2 f w² cos²(θ) (1/d₁ + 1/d₂) / c`. Projection acts along the finite dimension. This reciprocal reduction approximates coherent return in the specular direction. Missing energy is not redistributed by a phase-resolved diffraction calculation. A 100-concentration von Mises–Fisher lobe, folded across the tangent plane, avoids losing specular probability at grazing angles. That concentration is a modelling choice.

For the five indoor or partly enclosed studies the state is total octave energy in each volume. Exchange from i to j is `K (Eᵢ/Vᵢ − Eⱼ/Vⱼ)` with `K = c A τ / 4`. The new [matrix propagator](../../live/atlas/exchange.mjs) uses a nonnegative series expansion of the coupled generator. The largest outgoing rate sets the expansion scale. The code halves the step until the Poisson parameter is at most 0.5 and squares the matrix back. Tests include the closed two-volume solution, unequal volumes, uniform absorption and numerical integration. Selected shared surfaces have explicit area allocations and both sides of partitions contribute. Other surfaces still use centroid assignment. The five previously profiled interiors and York retain their established integration.

[Residence times](residence.json) compare the integral of total surviving energy per unit impulse by two methods. Solve `−Aᵀ r = 1` for the diffuse energy generator A. Separately, emit omnidirectional rays from every distinct candidate receiver and integrate the path contributions with continuous air attenuation and discrete boundary reflection. The two runs have 1,024 rays each at 500 Hz. Each ray stops at escape, residual energy below 10⁻⁶ or 1,024 reflections. The recorded alternatives count the final free segment to the last hit or to the mesh box. Neither the resulting range nor the difference between random seeds is a confidence interval. The approaches share geometry and absorption priors. This comparison cannot replace a microphone measurement.

| Site | Locations | Coupled rooms, s | Rays, s | Mean change of seed, s |
|---|---:|---:|---:|---:|
| Pantheon | 6 | 1.469 | 1.445–1.463 | 0.033 |
| Kanheri | 16 | 0.233 | 0.216–0.223 | 0.003 |
| Karnak | 3 | 0.305 | 0.325–0.338 | 0.010 |
| Parthenon | 3 | 0.379 | 0.333–0.350 | 0.005 |
| Hōryū-ji | 3 | 0.081 | 0.087–0.121 | 0.003 |

## Frequency and material tests

**Rome and Kanheri.** For each reported band solve a bounded multiplier on diffuse surface loss. Exclude scales without a bracketed root or with unresolved pairs. For each withheld band, fit a straight line in log multiplier against log frequency on at least three other available bands. Clamp the resulting scale between 0.35 and 4. Compare with the raw prediction on exactly the same subset. No effective loss is installed in either site.

- [The Pantheon curve](https://awc.caa-aca.ca/index.php/AWC/AWC20/paper/downloadSuppFile/693/75) lacks an identified decay interval. Only 250 Hz and 4 kHz had three eligible other bands. On these two, errors averaged 10.95 s raw and 2.32 s after extrapolation. The inferred curve cannot identify unique materials. The [Bern scan analysis](https://www.topoi.org/wp-content/uploads/2014/07/Decoding-the-Pantheon-Columns.pdf) gives individual endpoint radii for 13 portico shafts in Table 1. A1, B1 and C1 use mean radii 0.733 m and 0.642 m. The profile uses eight intervals of a compressed circular arc with a tangent at the base. This treats varying designs as one family. Base and capital heights, spacing and ornament are approximate. The [door elevation](https://www.rct.uk/collection/910414/bronze-doors-of-the-pantheon-rome) and the two [oculus conventions](https://pantheon.museum/the-pantheon/dome-and-oculus/) motivate geometry alternatives. For 4 kHz, the air-only loss under the two alternative climates gives decay times from 2.87 to 7.77 s. Those climates are scenarios.
- [Kanheri, Table 3](https://www.techscience.com/sv/v56n2/47134/html) gives four channel values at one location. The six withheld T10 bands yield mean errors of 0.845 s raw and 0.310 s after interpolation or extrapolation. The [Greater Bombay Gazetteer](https://www.gazetteers.maharashtra.gov.in/cultural.maharashtra.gov.in/english/gazetteer/greater_bombay/places.html) supplies an 86 ft by 39 ft 10 in section with a 37 ft 7 in height. The other alternatives hold the [inventory](https://www.mmrhcs.org.in/images/Location_PDFS/233_Kanheri_Caves_Borivali.pdf) section or extend it to the field paper's 86½ ft depth. The hypothetical timber state changes both the reflective finish and rib geometry.

**Karnak.** [Table 3](https://www.mdpi.com/2571-9408/8/8/320) gives 10 cm direct ultrasound paths. Their transit time in µs is 100 divided by velocity in km/s. The training block gives 136.09 µs, with effective isotropic modulus 1.02 GPa at the assumed density and Poisson ratio. Other specimens span 78.42–355.80 µs in block means. The 31 test paths are clustered within three blocks. Semidirect paths and crack traversals are excluded. These are loose stones. Do not assign this modulus to standing members or turn it into airborne loss.

**Athens.** [Ohmura et al.](https://www.witpress.com/Secure/elibrary/papers/SU12/SU12030FU1.pdf) measured surviving colonnades. The simplified model integrates a linearly tapered shaft in 256 slices under unit lateral load, attaches its effective inertia to the tributary entablature and fits two west directional stiffness factors. The model omits drum slip and beam flexibility. West geometry alone cannot reproduce the east versus west asymmetry. A sensitivity case adds one shaft-equivalent spring at each end. The unresolved transverse north peak stays absent.

**Hōryū-ji.** Use the full-scale equivalent weights in the right-hand columns of [Table 3](https://www.jtccm.or.jp/sites/default/files/books_pdf/2005/Vol41%2CNo12%2C2005.pdf). Solve the symmetric mass-weighted flexibility matrix. Layer shear area scales as core width squared and bending inertia as width to the fourth power. The overall stiffness and bending fraction fit two [periods](https://www.iitk.ac.in/nicee/wcee/article/1229.pdf). The third period is 0.224 s versus 0.240 s. Group the lighter measured markers in [Nabunken, p. 35, Fig. 4](https://repository.nabunken.go.jp/dspace/bitstream/11177/2773/1/AN00181387_1999_%E2%85%A0_34_35.pdf) into five instrument levels on the lower set of plots. Their horizontal offsets supply shape vectors. With MAC defined as the squared normalized inner product, agreement falls from 0.994 and 0.899 to 0.187 in the third mode. Digitisation alone cannot explain that miss in the ±3 pixel experiment. The historical campaigns may overlap. No assumption of independent acquisition is made.

## Reproduction

Run in the repository root after `npm ci --ignore-scripts` with Node 22.13 or newer. The public archive and paper are optional for simulation verification. The release was tested with Node 26.13.1 and Poppler 26.11.0. The digitizer also requires Python, NumPy and Pillow.

```text
npm test
npm run verify:spatial
npm run verify:architecture
npm run report:survey
```

The [original Patras ZIP](https://ancientacoustics2011.upatras.gr/Files/epidaurus-measurements.zip) and the [Eindhoven paper](https://pure.tue.nl/ws/files/51052426/2016_Project_Ancient_Acoustics_part_3_of_4_Influence_of_geomet_rical_and_material_assumptions_on_ray_based_acoustic_simulations_of_two_ancient_theatres_Van_Loenen_et_al2.pdf) are external. Keep them outside the checkout. Supply local paths in place of the example names.

```text
node live/patras-check.mjs ../patras.zip --check
node live/patras-check.mjs ../patras.zip --test --check
python live/digitize_epidaurus.py ../loenen.pdf reports/eindhoven-replay.json
```

Compare the parsed JSON to [eindhoven.json](eindhoven.json). The extraction tools enforce SHA-256 on their inputs. The Patras ZIP digest starts with `415d10d48875` and the PDF digest with `d97985d24ec0`. Full digests are in the respective JSON files. The archive and original plots are not redistributed. The source includes the unadjusted predictions, uncertainty checks and signed errors so that failures remain inspectable.
