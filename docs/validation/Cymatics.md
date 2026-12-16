# A building from a score or recording

Select **Create** in Cantus Live. The controls, model and file exporter run locally. The example uses the existing Cantus adaptation of Bach’s Prelude in C major BWV 846, edited by Franz Kroll in the Bach-Gesellschaft edition of 1866. The designer reads numeric pitch, onset, duration and level data already used by Cantus. It does not play the score. The audio renderer in the Library remains separate.

![Plate response and support paths for the example](cymatic-plate.jpg)

## From input to force

[Input processing](../../live/maker/input.mjs) builds one relative power record per frequency with twelve equal time windows. Each record accumulates energy by window. The spectrum retains the strongest 512 frequencies by power. Power is normalized before this selection, so the user can see if excluded frequencies represent appreciable energy.

- A [partwise MusicXML file](https://www.w3.org/2021/06/musicxml40/tutorial/structure-of-musicxml-files/) provides written pitches, octaves, alterations and durations. The reader respects divisions, forward, backup, simultaneous notes, chromatic part transposition, simple tempo and sound dynamics instructions. When absent, the timing assumption is 120 quarter notes per minute. Uncompressed XML and MXL with a container manifest are supported. The working pitch convention is equal temperament at A4 = 440 Hz. Relative power scales as the square of the indicated level times sounding duration. This is an estimate based on fundamentals. Timbre, damper behavior and ornaments require a recorded performance. Grace notes without durations and unpitched events are skipped. Repeats are taken once, ties accumulate adjacent written durations, and the reader does not resolve complex playback navigation or arbitrary staff-specific transpositions.
- [Printed pages](Printed.md) use optical recognition. Review the estimated pitch and length, then rebuild. The same time-window calculation uses equal note power and a fixed 120 quarter notes per minute.
- Recorded audio is decoded locally at 24 kHz. At this rate an 8,192-sample Hann window gives 2.93 Hz bin spacing. The analysis uses approximately 75% overlap up to 2,400 windows, then spreads the windows uniformly over the full duration. It adds channel powers so opposite polarities do not cancel, keeps up to 20 local peaks per frame and interpolates the logarithm of power around each peak. Three-bin power estimates are grouped to 0.5 Hz. That grid is a storage choice, not spectral resolution. Weak noise and short transients can be poorly represented. Close peaks may share power. The displayed bandwidth share refers to the extracted spectrum.
- A laboratory frequency permits a stationary one-component test. All four paths feed the same solver. No microphone amplitude is interpreted as a calibrated mechanical load. Broadband forcing and written notes can produce very different designs.

## Plate physics

[The solver](../../live/maker/plate.mjs) uses a homogeneous, isotropic Kirchhoff–Love plate of thickness h on four simply supported edges. Transverse displacement and the normal bending moment vanish on those edges. A force acts at fractional coordinates u₀,v₀. The [material table](https://academic.oup.com/view-large/431905449) gives the aluminium 5052-H34 and stainless steel 304 values.

| Material | E, GPa | Density, kg/m³ | Poisson ratio |
|---|---:|---:|---:|
| Aluminium | 70.3 | 2700 | 0.33 |
| Steel | 193 | 8000 | 0.29 |

Using metres and seconds, D = E h³ / [12(1−ν²)]. For side lengths a,b, the modal mass is M = ρhab/4 and φₘₙ(u,v) = sin(mπu) sin(nπv). The natural frequencies are

`fₘₙ = π/2 √(D/(ρh)) [(m/a)² + (n/b)²]`.

At angular frequency ω, sum the complex displacements over the modes before squaring. For one unit of harmonic force the displacement transfer is

`H(u,v,ω) = Σ φₘₙ(u,v) φₘₙ(u₀,v₀) / { M [(2πfₘₙ)² (1+iη) − ω²] }`.

η is an adjustable structural loss factor, assumed to be 0.02 initially. The response image uses the square root of Σ P(f)|H|² normalized by its maximum. Different frequencies are treated as mutually incoherent. Integrated modal power determines the strongest drive frequencies for spatial evaluation. The calculation uses 24 × 24 modes, 97 × 97 sample points and up to 64 drive frequencies below 80% of the first omitted eigenfrequency. The response retention percentage is conditional on that frequency set before spatial truncation. This finite basis is most reliable well below the cutoff. Point response at short wavelengths, especially near the forcing point, requires convergence checks.

Real [Chladni experiments](https://physicslabs.colorado.edu/demos/oscillations-and-waves/instruments/resonance-in-plates-bars-solids/chladni-figures/) depend on excitation, mode shapes and supports. Gold shows low calculated displacement. Multiple simultaneous tones generally have no common interior node. A quiet region in the aggregate response need not be a nodal line. The calculation omits particle transport, nonlinearities, transient buildup, the transducer, support compliance and fluid loading. It does not simulate a sand experiment or the structural modes of a full-scale building.

## The design choices

The [geometry code](../../live/maker/building.mjs) treats the plate as a parameter domain. X crosses the hall. Time runs from negative Z to positive Z. An explicit architectural mapping is necessary. Cymatics alone does not prescribe a scale, room function, roof structure or unique floor plan.

In the free hall each support searches offsets from 4.25 to 7.75 design units on its side. For influence s, quiet preference and response R, the local cost is `sR + (0.12 + 0.9(1−s)) ((x−6)/1.75)²`. For high motion use 1−R. Add `0.24(xᵢ−xᵢ₋₁)²` for successive sections and minimize the total by dynamic programming. Blend the result with the regular grid by s. The end sections sample 3.5% inward to avoid a forced zero at the simply supported edge. The displayed dots mark the samples. Width, rise, bay depth and side partition decisions use local, average and time-varying response. The two passageways alongside the inner columns have a nominal 1.35 design-unit offset before scaling. Scale applies uniformly after generation. These numbers are design choices.

For the twelve precedent-based options, averaging along the two axes gives two profiles. The longitudinal profile combines 75% spatial average with 25% time-window response. Weight each interval by 0.5 plus its relative motion for low-motion supports, reverse the preference for high-motion supports, normalize and blend with the regular grid. Positive increments preserve the ordering of grid lines. The mappings act on vertices and support reference points. This retains the room connections and may introduce noncircular details. These outputs are adaptations of a plan, without a claim to reconstruct a monument from music.

## Independent checks and limits

The [SOFiSTiK BE39 benchmark, tables 2 and 3](https://docs.sofistik.com/2026/en/verification/_static/verification/pdf/be39.pdf) uses sides 4.5 m and 3.0 m, h = 20 mm, E = 30 GPa, ν = 0.3 and unit weight 80 kN/m³. We infer 8,000 kg/m³ from the tabulated reference values, equivalent to using 10 m/s². With 9.81 m/s² the first prediction is 2.926 Hz. This test calls the general formula beyond the small plate dimensions in the user interface.

| Mode | Published analytical Hz | Cantus Hz | Published finite element Hz |
|---|---:|---:|---:|
| 1,1 | 2.955 | 2.95469 | 2.949 |
| 2,1 | 5.682 | 5.68210 | 5.666 |
| 1,2 | 9.091 | 9.09137 | 9.084 |
| 3,1 | 10.228 | 10.22779 | 10.204 |

This checks the formula and units against an external numerical benchmark. A physical plate with calibrated forces has yet to be tested. On the bundled example, increasing the modal basis from 24 × 24 to 36 × 36 changes the maximum normalized displacement difference on the 97 × 97 grid by 0.000264. Its mean absolute change is 0.0000031. These are default-input values only.

The [browser check](creator-checks.json) opens the designer, reads a transposing MusicXML example and a compressed copy, handles a malformed file, reads a 347 Hz calibration signal and reloads a saved design. For each of 13 building choices, it decodes the downloaded GLB positions and compares every coordinate byte with independently regenerated model buffers. Each of three CAD views must match its computed mesh cut. The [Blender check](creator-blender.json) verifies extents, triangle counts and finite surface areas. The [CAD check](creator-cad.json) independently reads all 39 files using ezdxf 1.4.3, checking millimetres, counts, finite coordinates, nonzero lengths and absence of repairs. These file checks establish consistency. They do not qualify construction details, collision clearance, acoustic performance, loads or life safety.

Run `npm test`, `npm run verify:scans` and `npm run verify:creator`. For the optional imports run `blender --background --factory-startup --offline-mode --disable-autoexec --python-exit-code 8 --python live/atlas_import.py -- reports/creator --creator` and `python live/maker_cad.py` with ezdxf installed. The viewer uses Three.js and its bundled fflate library. The standalone HTML includes both MIT notices.
