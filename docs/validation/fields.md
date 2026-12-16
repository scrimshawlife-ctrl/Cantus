# Wave and structure validation

Run from the repository root with Node.js.

```sh
node --test live/tests/fields.test.mjs
CANTUS_FIELD_BENCH=1 node --test live/tests/fields.test.mjs
```

On PowerShell set `$env:CANTUS_FIELD_BENCH = '1'` before the benchmark run. The numerical suite includes 13 tests and the benchmark adds one timing probe. Benchmark timings are reported rather than used as portable pass thresholds.

## Numerical evidence

| Experiment | Acceptance and observed result |
| --- | --- |
| Reference room modes | The rectangular Helmholtz residual is below `2e-7` using a centered spatial difference of `0.0005` normalized units. Pressure vanishes at the Dirichlet faces and the normal derivative vanishes in the rigid-wall reference. Level 1 agrees with its independently reconstructed fixed-wall mode sum within `1e-7` at the sampled grid coordinate. |
| Signed spatial gradient | Central differences of interpolated energy agree with the signed, axis-scaled gradient at an interior point within `1e-8`. |
| Interference | All four levels reproduce reflection symmetry for in-phase sources and antisymmetry for opposite-phase sources within `3e-7` in normalized pressure. Opposite-phase squared pressure at the bisector is below `1e-12`. |
| Solver eigenmodes | A single actual wave substep on a manufactured eigenmode matches the discrete stencil eigenvalue within `1.1e-7` maximum pressure residual. Under refinement the measured eigenvalue approaches the continuum value. See the grid table below. |
| Boundaries and volume | The 2D field returns identical samples at different heights. The 3D comparison has slice-to-slice RMS pressure difference over `0.015`. In the same controlled run, fixed-wall energy is zero and the absorbing wall has below 60% of the reflective wall's cumulative sampled energy. |
| Geometry | A solid obstacle suppresses pressure and node score at its center. The RMS difference in raw wave pressure at cells beyond its mask exceeds `0.005`, confirming a change in propagation. With the obstacle removed the former center agrees with the empty-field run to `2e-5` within seven simulated seconds. |
| Silence and persistence | Sustained drive develops stronger persistence than a five-tick excitation. Ten seconds after the drive ends, mean squared pressure is below `1e-11`, peak slice persistence is below `0.12`, and the tested node score falls below `1e-4`. |
| Replay and malformed input | Identical ordered input and configuration inputs produce equal slice data and diagnostics. A different seed changes the result under the same tone. Abrupt pitch/phase changes, invalid numeric values, unsupported settings and malformed obstacle records preserve finite bounded output in every quality profile. |
| Extended sequence | 18,000 fixed ticks represent ten simulated minutes of pitch sweeps, changing confidence and entropy, stochastic load, periodic impulses and silence, and moving scatterers. The unclipped wave stays finite at all 100 checkpoints. After 15 additional simulated seconds of silence, mean squared field pressure is below `1e-13` and every structural displacement and stress value is below `1e-8` in magnitude. |
| Structural solution | Uniform load displacements match the exact underdamped step response across all nine stations to `3e-14`. A localized load propagates to its neighboring station. A bronze-mode sweep places the response peak within 0.15 Hz of the 2.6 Hz uniform-mode natural frequency, with more than three times the response measured at 0.65 Hz. |

The convergence values are relative spatial eigenvalue errors for the selected smooth reference modes. The method is second order in space for these cases. The tests compare eigenvalues because comparing complete display fields also tests an independent musical transfer function.

| Profile | L2 fixed `(2,3)` | L3 reflect `(2,3,1)` |
| --- | ---: | ---: |
| Interactive | 3.262% | 2.945% |
| High | 1.462% | 1.319% |
| Cinematic | 0.703% | 0.631% |

## Timestep and stability

The wave term uses `Wᵢ = (c Δt / Δxᵢ)²` with `c = 24 m/s` and `Δt = 1/60 s`. Two substeps advance each composition tick. A positive centered damping coefficient `γ` represents the uniform, boundary, and obstacle losses. A weak restoring term `k₀ = (2π × 0.45 × Δt)²` removes the undamped constant-pressure solution of a reflective box. The driven update, with `L` the sum of positive-weight pressure differences, is

```text
pnext = p + ((1 - γ)(p - pprev) + L(p) + force - k₀ p) / (1 + γ)
```

In the lossless update the standard squared Courant condition is `Σ Wᵢ + k₀/4 ≤ 1`. The measured maximum in the supported profiles is 0.3424. Geometry changes the coefficients through symmetric link transmission in `[0,1]`. The positive stiffness bound `k₀ + 4Σ Wᵢ` also bounds the geometry-modified stencil since decreasing link weights reduces the stiffness of this difference operator. Mirrored edge stencils use the usual half-cell endpoint weights in this argument. The centred damping terms dissipate wave motion with fixed geometry. Changing the mask changes the propagation operator, with the ten-minute moving-obstacle sequence exercising that time dependence directly.

The structure uses exact normal-mode propagation with a held force on each tick. All configured modal damping ratios are positive and below one. Output clipping bounds the displacement and stress values that downstream rules receive. These tests qualify the reduced model's numerical behavior, without deriving engineering loads or sound-pressure levels from the scores.

## Timing evidence

Measured with Node.js v26.13.1 on Windows x64 and an AMD Ryzen AI Max+ 395. Each row has 450 warm-up ticks and 900 timed steps with the reproducible input in the test. Level 4 includes 64 obstacles and a cache refresh every six ticks. Slice time is measured separately over 90 calls. Values are in milliseconds.

| Profile | Level | Grid | Squared Courant bound | Step mean | Step median | Step p95 | Slice mean |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Interactive | 1 | 13×13×9 | 0.0717 | 0.0244 | 0.0245 | 0.0263 | 0.0249 |
| Interactive | 2 | 13×13×1 | 0.0506 | 0.0077 | 0.0076 | 0.0083 | 0.0224 |
| Interactive | 3 | 13×13×9 | 0.0717 | 0.0648 | 0.0648 | 0.0721 | 0.0252 |
| Interactive | 4 | 13×13×9 | 0.0717 | 0.0773 | 0.0829 | 0.0954 | 0.0327 |
| High | 1 | 19×19×13 | 0.1607 | 0.0727 | 0.0760 | 0.0793 | 0.0515 |
| High | 2 | 19×19×1 | 0.1131 | 0.0160 | 0.0158 | 0.0165 | 0.0471 |
| High | 3 | 19×19×13 | 0.1607 | 0.1910 | 0.1970 | 0.2047 | 0.0499 |
| High | 4 | 19×19×13 | 0.1607 | 0.2559 | 0.2624 | 0.2805 | 0.0579 |
| Cinematic | 1 | 27×27×19 | 0.3424 | 0.2091 | 0.2213 | 0.2291 | 0.0848 |
| Cinematic | 2 | 27×27×1 | 0.2353 | 0.0311 | 0.0307 | 0.0321 | 0.0973 |
| Cinematic | 3 | 27×27×19 | 0.3424 | 0.5423 | 0.5668 | 0.5960 | 0.0821 |
| Cinematic | 4 | 27×27×19 | 0.3424 | 0.7163 | 0.7545 | 0.8000 | 0.1453 |

The measured structure mean for 8,000 steps was 0.0013 ms. Per-cell typed-array storage is 77 bytes, or about 117 kB, 361 kB, and 1.07 MB for the interactive, high, and cinematic volumetric grids respectively. Heap headers, diagnostics, and slice allocations are additional. The table measures CPU simulation in isolation. Browser rendering, input latency, spatial audio processing, and field perception require integrated tests.
