# Spatial test plan · 15 December 2026

This split was set after examining the Patras archive index, the first few values of one trace, the receiver map and the publications. No receiver metrics had been computed from these ten files. The previous release already used two published approximate orchestra-reflection times and a different survey's global averages. The test is a retrospective spatial split, without independent preregistration.

## Epidaurus

Use the [University of Patras S1 data](https://ancientacoustics2011.upatras.gr/extra.html) from April 2004. Keep all bands and repeats of each microphone together.

- R1, R2, R4 and R6 are the development set. Fit at most one shared late scattered-energy factor against these positions. Do not fit per-position gains, receiver coordinates or frequency-specific corrections.
- R3, R5, R7, R8, R9 and R10 are the spatial test set. It includes two lower or middle positions at familiar distances and the whole upper group. Seal the model and predictions before extracting test metrics. Record raw and fitted results, even if a fit degrades predictions. Do not use test errors to choose the simulator, gain or geometry.
- The primary result is mean absolute error in C80 in dB across receivers, averaging 500, 1000 and 2000 Hz in dB within each receiver first. Also report signed bias, a constant predictor from the training mean and individual residuals. Secondary D50 uses 500 and 1000 Hz. Screen T20 separately for sufficient range and decay support. A missing slope remains missing.
- Use the archived S1 distances as nominal horizontal radii. Map the three bearings to 5°, 45° and 85°. Infer R10 at approximately 38° from the drawing. Use 1.5 m source height and a nominal 1.2 m receiver above its tread. Bracket height with 0.8 m and 1.5 m. Treat radii as potential slant ranges in a separate sensitivity case. Use 20 °C, 50% relative humidity and an omnidirectional approximation for the source. Neither the absolute clock origin nor the source response is known sufficiently to claim absolute SPL or flight-time validation.
- Treat the later 264-position Eindhoven campaign as independent external context. Keep the 48-position numerical grid distinct from real receivers. Evaluate numerical stability at multiple ray counts. Do not report a venue mean T20 from a biased resolved subset.

## Other five sites

No new airborne claim may be based on a numerical reference or structural data. At the Pantheon distinguish interpolation of a secondary graph from a measured receiver. At Kanheri keep the four channels of the single published microphone together. Separate material transfer between Karnak stone specimens, transfer between Parthenon colonnades, and Hōryū-ji mode shapes from airborne results. All non-Patras metrics seen before this protocol are retrospective checks. Report these limitations explicitly.
