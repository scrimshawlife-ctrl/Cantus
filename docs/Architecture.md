# Cantus Live · Architecture

Open **Cantus Live.html** in a WebGL 2 browser. The document contains its own renderer, calculations and example performance. Internet access is unnecessary unless you follow a research link. Audio starts on request.

## Walkable music-driven architecture (`cantus/architecture/2`)

Select **Create**, choose **Returning Court**, **Branching Hall**, or **Excavated Terrace**, and select **Walk** (or open `/live/#example`). The same immutable content-addressed revision drives the real-time PBR world (`live/maker/world-view.mjs`, `live/maker/materials.mjs`), swept-collision human walking (`live/maker/walker.mjs`), coupled multi-cell room acoustics (`live/maker/acoustics.mjs`), inspection UI (`live/maker/experience.mjs`), and CAD/GLB/Blender exports (`live/maker/exchange.mjs`).

- **High-resolution local analysis (`live/maker/analysis.mjs`)** retains fine onset timing, hierarchical phrase/group segmentation, self-similarity, recurrence breaks, energy peaks, voice splits, and sustained codas with zero piece hardcoding. Every architectural decision carries a plain-language reason, confidence score, and independent off-switch in the editable `Recipe`, with `sourceInfluence = 0` producing a deterministic source-independent baseline.
- **Three contrasting spatial proposals (`live/maker/proposals.mjs`, `live/maker/craft.mjs`)** share the same site, exposure, and camera conventions while generating distinct spatial graphs, structural load paths, tectonic joints (`J-01..J-08`), and circulation experiences.
- **Exports & verification:** `Download project` and `npm run reproduce:study` emit `Design.json` (`cantus/architecture/2`), `Building.glb` (metres, Y-up), clipped A2 `Blueprint.svg`, four layered millimetre DXFs (`Plan`, `Section-A`, `Section-B`, and `Developed-Section` along the walk), `Columns.csv`, `Share-Plate.svg`, and `Provenance.json`. Use `python3 live/dxf_verify.py` and `live/blender_compare.py` for independent CAD and Blender 5.x Cycles verification. See the [evolution spec](architecture/cantus-evolution-spec.md), [capability matrix](validation/Capability-Matrix.md), and [RC 11 release handoff](handoff/RC11-RELEASE-HANDOFF.md).

## Create a building from sound

Select **Create** in the top bar. A self-contained design workspace opens. Try **Plate** to see the displacement field, **3D model** to orbit or cut the building, then **Blueprint** to inspect the horizontal cut and two sections. Select **Download project** for a model, A2 sheet, three full-scale CAD cuts, support schedule, plate image, response grid and a design file you can reopen. The process is local and silent.

![Cymatic hall and controls](validation/creator.jpg)

1. Start with the built-in example or choose **Open score or recording**. Select a PDF or images of printed sheet music. Cantus reads the pages locally and immediately builds a first design. You can also use partwise MusicXML (.musicxml or .xml), compressed MusicXML (.mxl), a browser-decodable recording such as PCM WAV, or this workspace’s Design.json. MIDI files need conversion outside Cantus. Imported scores drive the design without playback.
2. Choose aluminium or stainless steel, set the plate size and thickness, then set the loss factor and force point. **Plate** shows relative vibration. Click it to move the force, or use the two sliders under **Size, loss and drive point**. All four edges have simple supports. Gold marks little motion. The white ring locates the drive. The two lines in the new hall trace the support choices. For a clear single-frequency experiment choose **Use a test frequency** and move the frequency near a resonance.
3. Choose **Cymatic hall** to create a new bay layout. Change the bay count, width, preference for low or high motion and strength of the influence. Set it to zero for the geometry without field modulation. Try switching back to the same score and comparing the same plan scale.
4. The twelve other choices start from the existing architectural families. Their room arrangement, detailing and support count come from each prototype. The calculated field changes spacing, proportions and the heights of the existing surfaces. These are new designs. Measurements in the Library apply only to the surveyed configurations.
5. To repeat a build, load the exported **Design.json** through the same file selector. It contains the numerical input features, timing summaries and settings. Keep it private if those measurements are sensitive. The file excludes the source audio and original notation.

### Working with printed music

Use an upright, evenly lit photo with all five lines clear. PNG, JPEG and WebP work well. The file picker also accepts BMP and AVIF when the browser decodes them. Select one or more images or PDFs, up to 48 pages and 120 MiB in total. For loose images, check the order in which the file picker supplied them. A locked PDF needs an unlocked copy.

Choose **Review detected notes** before exporting. Green markers show detections, orange asks for a closer look and blue marks your selection. Errors can also occur in green. Use **Next flag** or select any marker, then step the pitch up or down and adjust the accidental or length. Choose a staff to set the clef and key signature. **Align with staff above** groups notes in matching columns. Turn off **Include page** or **Include this staff** to omit a catalogue, cue line or separate part. Blank pages are skipped.

Use **Add note** to click a missed notehead. For a missing staff, choose **Add staff**, click the top and bottom lines near the same horizontal position, then place notes. When no notes are detected on any page, the previous design remains available. Try a clearer page or select **Mark the new score manually**. **Rebuild design** applies edits. **Cancel** discards edits. Reopening Design.json restores the corrected frequency data. Reopen the source pages for a fresh optical reading.

The reader is intended for conventional printed five-line notation. It estimates written pitch and timing at 120 quarter notes per minute. Check chords, key changes, ledger lines, beam counts, repeats, ties, rests, lyrics and independent voices. The reader can miss a complete staff or treat unrelated printed music as part of the same work. Handwriting and tablature are outside its tested scope. The source package describes the measured results and limitations in docs/validation/Printed.md.

### How vibration becomes architecture

The plate calculation uses ideal linear bending modes. The user chooses the hypothetical plate and how it is excited. The input supplies a distribution of forcing frequencies and relative powers. A microphone recording cannot identify the forces or the material of an unknown plate on its own.

For each longitudinal position the new hall samples the plate and a twelve-window timeline. Each section has two supports. The layout searches 33 possible positions per side, balancing the chosen motion preference against alignment with neighbouring supports and a nominal centreline. Sections closer to one another share regularity penalties. The field controls the side walls, openings between side spaces, ceiling spring, crown and bay spacing. Short transverse walls leave a passage beside each support. The roof, side glazing and partitions use the same section coordinates.

In the other twelve designs the two spatial profiles produce positive spacing weights. Their cumulative sums move the original grid lines while preserving their order. Time affects longitudinal spacing. Overall scale fixes the requested width and mean displacement modulates height. The design can stretch round columns and arches. In an open theatre the profile moves the seating rows. This mechanism preserves the inherited topology.

This translation from vibration to form is an explicit design rule. Many buildings can represent the same piece. The plate calculation has a physical basis, while the geometry has no unique physical solution. A score emphasizes pitch and written duration. A recording also carries overtones, noise and performance dynamics. Their buildings can differ.

### Reading the exports

| File | Purpose |
|---|---|
| Building.glb | Full, material-labelled triangle mesh in metres with Y up. Cutaway affects the viewer only. |
| Blueprint.svg | A2 landscape sheet with overall dimensions in millimetres. Print at actual size and check the scale bar. |
| Plan.dxf | Millimetres, model space, X and −Z. The cut is the lower of 1.2 m or 26% of maximum height. Floor panels provide context on a separate layer. |
| Section-A.dxf and Section-B.dxf | True transverse and longitudinal centre cuts with X or −Z horizontal and Y vertical. An open court can have a sparse section. |
| Columns.csv | Support reference positions, nominal shaft heights, materials and profiles. The theatre has no columns. |
| Plate.png and Plate.csv | Relative displacement and the 97 × 97 samples. Rows run from negative Z to positive Z. |
| Design.json | Settings, excitation summary, material parameters, dominant modes, design rules, mesh extents and cut levels. |

The cuts are computed from the exact vertex buffers used for the GLB. Pale context lines are projections. Dimensions describe the overall envelope, which may extend beyond a particular cut. The models use surface meshes, some with zero thickness or overlapping details. This is conceptual architectural documentation. It does not specify fabrication, foundations, load paths, services, accessibility or code compliance. Check the human scale, especially after adapting a large monument to a small width. The Library's acoustic simulations and field comparisons remain a separate study. No generated building inherits a verified reverberation time.

The [export checks](validation/creator-checks.json), [Blender imports](validation/creator-blender.json) and [independent CAD read-back](validation/creator-cad.json) cover all thirteen choices. See docs/validation/Cymatics.md in the source for the equations, support rules, benchmark and validation limits. The bundled example uses the existing Cantus adaptation of J. S. Bach’s Prelude in C major, BWV 846, from Franz Kroll's 1866 Bach-Gesellschaft edition.

## First walk

1. Choose **Library** and select a building. The diagrams come from the actual floor surfaces and obstacles. Use the arrows next to Play to change buildings while the source continues.
2. **Walk** uses a first-person camera. Drag to look, scroll or use W A S D to move and use arrow keys to turn. **Orbit** and **Cutaway** change the camera while keeping the listener in place. Drag to rotate and use the wheel to zoom. Press H to clear the interface and Escape to restore it.
3. Choose the room name on the small plan. Set the emitter and listener independently, select a clear spot on the large plan or use the movement buttons. Gold marks the source. The arrow shows the listener. Enable sound paths for reflected and direct arrivals. The lines are a selection of the early paths.
4. Select the source name next to Play. Use the built-in public-domain Bach study, an isolated test tone, silence, or a local recording you can use. Microphone input drives the analysis without a speaker return. Source controls include room return, an omnidirectional or cardioid pattern and cardioid azimuth. The reference recording is Cantus’s local rendering of the 1866 Bach-Gesellschaft edition of BWV 846 edited by Franz Kroll.
5. **Building** opens the evidence, model type and material controls. **Acoustics** shows the predicted response at your position. **Design** searches for alternatives. **Save** includes project snapshots, A/B comparison, an acoustic report, GLB and PNG.
6. **Eight studies** reopens the original instrument, including its source recorder, timeline, laboratory and archive. Return through **Buildings**. The original desktop drawing pipeline retains its vaulted and terraced designs.

![The library of twelve plans](validation/architecture-library.jpg)

## Model settings

**Reference plan** locks the nominal geometry. Every reference is an architectural interpretation. A documented dimension, a historic phase and a measured response carry different kinds of evidence. Cantus does not include a complete surveyed digital twin of any monument.

**Survey interior** opens a second, locked geometry in Hampi and Córdoba. Switch to Custom to vary its dimensions or use Design to search its footprint. Choose Reference plan to return to the open pavilion or early mosque. Profiles stay with their survey conditions.

**Historical hypothesis** applies a specific alternative. Some are sensitivity experiments such as sealing the Pantheon’s oculus. The name of the setting does not date the intervention or establish that it existed.

**Custom building** exposes family-specific proportions. Sliders with × are multiples of the reference value. The available finishes depend on the family. The door fraction controls modeled doors together. Some open buildings have permanent open sides. The material multiplier is a sensitivity control for the acoustic response.

**Living architecture** changes shape every half-second of simulation time when the signal is active. Branches, ribs, braces or steps extend from existing features. Under silence, stored growth gradually relaxes. Try **Building → Grow with sound**, then compare coupled, frozen and disabled return. The feedback is a creative mapping of reflected energy, recurrence and reduced vibration. Moving the listener moves the virtual pickup and can alter growth. This is an experimental instrument, with no claim that stone grows physically in response to sound.

## Building library and dimensional basis

All geometry is in metres, Y up. Source and receiver positions are design probes unless explicitly mapped to a study. Reference entries carry links in the app. Dimensions and treatments without survey support are design assumptions. Use the released models’ catalog for dimensions of the complete exported surfaces, including roofs, platforms and surroundings.

| Reference | Distinguishing geometry | Evidence and scope |
|---|---|---|
| Virupaksha, Pattadakal | Three porches, hall, vestibule, passage around the shrine and separate pavilion | [Archaeological Survey of India](https://www.asidharwadcircle.in/the-virupaksha-temple-the-great-virupaksha-temple-in-use-pattadakal-district-bagalkote/). Inferred spans and heights. The literature average is a comparison target for the measured interior. |
| Vijaya Vittala, Hampi | Open canopy and groups of stone supports | [Pavilion context](https://smarthistory.org/art-and-architecture-of-vijayanagara-empire/). The [ASI description](https://artsandculture.google.com/story/hampi-poetry-in-stone-archaeological-survey-of-india/YAVBpOAahkw2LQ?hl=en) gives 56 principal piers and a maximum span of 30.5 m in the open maha-mandapa. The interior comparison uses a separate, inferred volume. |
| York Minster Chapter House | Eight sides, a clear centre, timber-supported vault and turning entry | [Geometry and materials, Tables 1–3](https://www.mdpi.com/2624-599X/2/1/3). Regularized 6.95 m sides and 20.3 m crown. Recesses and stalls are simplified. The main modeled air volume is about 4,070 m³ versus the published approximate 5,280 m³. A decay fit cannot correct this geometric discrepancy. |
| Karnak | 134 columns with 12 taller central members and a high clerestory | [University of Memphis](https://www.memphis.edu/hypostyle/about-architecture/). Reconstructed roof and approximate column locations. |
| Rome | 43.3 m drum diameter, hemispherical dome, open crown and portico | [Italian Ministry of Culture](https://direzionemuseiroma.cultura.gov.it/en/pantheon/). Meridional panels approximate curvature. Seven recesses and 140 stepped coffers enter the acoustic mesh. Depths are estimates. |
| Parthenon, Athens | 8 by 17 outer supports, separate inner rooms and porches | [Acropolis Restoration Service](https://www.ysma.gr/en/monuments/parthenon/). The roof is a hypothesis. The geometry omits the exact stylobate curvature. |
| Kanheri Cave 3 | Rock-cut apse, stupa and side paths | [Mumbai heritage inventory](https://www.mmrhcs.org.in/images/Location_PDFS/233_Kanheri_Caves_Borivali.pdf) and [field study](https://www.techscience.com/sv/v56n2/47134/html). The nominal cavity is 25.60 × 12.15 m with a 10.56 m crown. One documented receiver cannot establish the full spatial response. |
| Hōryū-ji, Ikaruga | Five-tier pagoda, hall, court and covered perimeter | [Temple records](https://www.horyuji.or.jp/en/garan/gojyunoto/). 32.55 m tower, simplified post and roof assemblies. |
| Córdoba | Two-tier repeating arcades and courtyard interface | [Monument history](https://mezquita-catedraldecordoba.es/en/descubre-el-monumento/la-historia/). The base plan studies the early mosque. A second state includes a reduced later crossing, an off-axis [octagonal mihrab](https://mezquita-catedraldecordoba.es/en/descubre-el-monumento/el-edificio/mihrab/) and bays derived from a [laser survey](https://doi.org/10.1007/s00004-022-00622-y). |
| Hagia Sophia | Dome, flanking half-domes, pendentives, galleries and side aisles | [Architecture](https://smarthistory.org/hagia-sophia-istanbul/) and [research on coupling](https://pubmed.ncbi.nlm.nih.gov/33514180/). Simplified piers, interior screens and floor states. |
| Notre-Dame de Paris | 60 m nave, crossing, double aisles, choir and apse | [Cathedral dimensions](https://www.notredamedeparis.fr/en/understand/architecture/plans/). The 13 m central nave and 33 m crown guide this section. Exterior envelope, transept ends and rib layout are idealized. |
| Epidaurus | 34 lower and 21 upper rows, raked seating and open sky | [Seat-row diffraction](https://pubmed.ncbi.nlm.nih.gov/17471718/) and [field study](https://www.ancientacoustics2011.upatras.gr/Files/Vassilantonopoulos%20et%20al._Epidauros%20Measurements.pdf). Use distance, early energy and direction outdoors. A global room decay estimate has limited meaning here. |

## Listening and calibration

**T30** extrapolates a 60 dB decay using the slope from −5 to −35 dB. **EDT** uses the first 10 dB. **C80** is the early-to-late energy ratio in dB split 80 ms after onset. A dash indicates an unavailable estimate. These are research estimates informed by [ISO 3382-1](https://www.iso.org/standard/40979.html). No standards certification is implied.

The displayed estimates use full room return. The volume, artistic wet mix, stereo rendering, tail window, headphones and listening environment can change what you hear. In particular, moving the wet control changes playback while leaving the predicted room metrics fixed. Source and listener in the same position produce a near-source approximation with distance gain capped inside 1 m.

- **York example.** Choose York, open Acoustics and choose **Use York 2019 research profile**. This resets the reference conditions, selects the east-side source, places the listener at R01 and sets full room return. Select R09, R10 or switch to the central source. Eleven microphone positions were estimated from the paper's Figure 1. A conventional 1.2 m microphone height is assumed. The survey used a subset of the full combinations.
- **Published comparisons.** The table shows differences from a published spatial average when available. Applying the average fits the current pose in sample. The York training profile is a separate fit using eight individual pairs. [Aswathanarayana and Boren](https://doi.org/10.1121/10.0036033) provide the two South Indian temple references. The app keeps their measurement volumes separate from unverified locations.
- **Local measurements.** Import a mono PCM or float WAV impulse, 16–192 kHz, 0.22–20 s, at most 20 MiB. Use the actual measurement geometry and a dry test source. Fit or switch between measured and simulated returns. Moving invalidates the position-specific impulse. A fitted loss profile can carry over to another receiver for comparison. Changing the building clears the fit. The app does not recover source directivity, calibration or survey coordinates from the file.
- **Wave check.** Stop walking and run the calculation. Expand to Fine grid for larger rooms. The two grids have distinct bandwidths. A blend is enabled only when the common band reaches 24 Hz, the two positions remain distinct, energy is present and the magnitude-spectrum comparison passes. The comparison describes numerical agreement alone. Movement or a geometry change invalidates the wave result.
- **Design.** Choose different stations, set a T30 and C80 target and use **Find designs**. The search evaluates bounded changes to dimensions and floor finish. Lower objective error is better. It reports variation under a ±10% absorption change, a third listening position and the three best distinct finishes. An outdoor search uses C80 only. Pin the original, apply a custom result, and compare both. A very long room may not reach a short target.

## What the seven systems calculate

1. **Building geometry.** Shared primitives produce render meshes, finite acoustic polygons, supports, openings, navigation obstacles and floor heights. The movement check sweeps a circular footprint in short steps. Relief details can be absent from the acoustic mesh. The scene uses intersecting or open surfaces and simplified roof joints. It is unsuitable for fabrication, construction or route certification.
2. **Measurement fitting.** The response reader uses a fourth-order Butterworth prototype mapped to octave passbands, estimates end noise, integrates the residual energy backwards and fits decay slopes. It requires 45 dB estimated range for T30. A bounded wall-loss factor in each band adjusts diffuse decay. If C80 is available a separate diffuse energy multiplier is fitted from early and late components. Fitted losses are effective parameters. Many combinations of geometry and finish can produce similar averages.
3. **Hybrid propagation.** A polygon hierarchy checks visibility, all first-order image paths and second-order paths among up to 52 large faces. Diffraction is an approximate single-edge detour. The diagnostic ray sampler traces scattering, absorption and escape. Air attenuation uses a standard-atmosphere calculation following [ISO 9613-1](https://www.iso.org/obp/ui/en/#iso:std:iso:9613:-1:ed-1:v1:en). The pressure solver uses a cubic seven-point leapfrog stencil at a Courant number of 0.52. Material admittance uses the low-band absorption prior with stair-stepped boundaries. The outer volume has first-order absorbing faces. The two grids are compared over their common ten-points-per-wavelength range. The 0.75 s pressure window is an early low-frequency check. Qualified pressure is energy matched and replaces part of the low band with a tapered crossover. This is a reduced hybrid approximation. It lacks a full-band wave solution, measured head filters and a near-field source model.
4. **Connected rooms.** Each cell has an air volume, boundary losses and an exterior escape area. Apertures exchange band energy according to area and the difference in energy densities. For Rome, Kanheri, Karnak, Athens and Nara the full generator is exponentiated by a nonnegative Poisson series with scaling and squaring. Other interiors retain their established bounded substeps. The exchange law preserves uniform energy density in a sealed lossless system. The model assumes approximate mixing within each cell. A modeled sealed door has zero transmission and passive cells cannot create energy. The late renderer uses deterministic band-filtered noise shaped by this energy solution. Indoor prediction has a 60 s integration budget and the playback window can grow to 16 s with an end taper. York retains its 30 s and 6.4 s windows. Filter delay is about 6 ms. Long reverberation can therefore be truncated.
5. **Structure and material.** The model separates representative flexural members with roof mass, compliant timber connections, a quarter-wave rock path and an axial seat-block estimate. A one-pascal harmonic load gives a reference displacement. The gravity and thrust fields in the report are simplified design diagnostics. Material density, modulus, damping and most scattering values are priors. York's paper gives effective absorption values for selected surfaces. Consult the [USDA Wood Handbook](https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/fpl_gtr282.pdf), [material database](https://pyroomacoustics.readthedocs.io/en/pypi-release/pyroomacoustics.materials.database.html) and the model table in live/atlas/catalog.mjs. No material specimens were tested. Real joints, cracks, compressive stability and failure loads require independent analysis.
6. **Inverse design.** The score combines absolute C80 error divided by 3 dB with three times absolute log T30 ratio, averaged across the middle three bands before scoring. It samples the bounded family, refines around a promising point and checks another station. It searches unfitted models. The search provides candidates without guaranteeing a global optimum.
7. **Reciprocal growth.** The listener acts as a pickup. At a stable geometry snapshot, the algorithm removes direct energy, weights the reflected bands by the input and compares them with the first active state. A smoothed bounded return, a normalized member response and recurrence affect the next growth decision. Geometry is rebuilt with the changed proportions and supported segments. Sound is never fed electrically back into its input.

## Field comparisons

Select **Building → Survey comparison** or **Acoustics → Survey comparison**. York has its own measurement panel. In the survey panel, **Data · JSON** saves observations, links, dimensions, probe coordinates, local results and available calibration factors. The table is a fixed computation. The Acoustics panel follows your live position.

Choose **Load fitted profile** to reset to the comparison state. **Study pair** moves the source and listener to an actual simulation pair. Walking retains that source. Selecting a named station returns to the ordinary controls. Many coordinates were inferred. The marker shows a model probe and does not establish where a historical microphone stood. **Clear fit** restores the raw loss model. The separate button **Fit absorption to decay** is an in-sample fit, available for a supported T30 reference or an imported response.

The [eleven-site calculations](validation/surveys.json) include 71 dimensional and scope checks and 212 study pairs. In addition, the theatre offers 228 seats with two separate emitters. A separate 48-position grid checks numerical sampling. The **Cantus Field Comparisons.html** report in the distribution contains all source links, curves, secondary measurements, material priors, rendering checks and limitations. The source register is in live/atlas/surveys.mjs. See the spatial study below for additional numerical extracts. These studies use plans, sections, tabulated numbers and selected graph readings. No third-party scan geometry or raw field recording is included.

### Decay profiles

For the five sites in the next table, two effective multipliers alter diffuse boundary loss at 250 Hz and 2 kHz. The search minimizes absolute error against the published mean at each anchor, between 0.35 and 4. Intermediate factors interpolate on log frequency and log multiplier. The end bands retain the nearest factor. Direct sound, reflection coefficients, air attenuation, portal sizes and volume remain fixed during fitting. Excess loss can represent omitted details, imperfect mixing or an incorrect enclosure. It cannot identify the composition of a wall. A fitted factor near the upper bound in Hampi indicates the model cannot fully reproduce the 250 Hz observation.

| Space and measured state | Metric | Pairs in model | Other bands | Mean absolute error in seconds, raw → profile |
|---|---|---:|---:|---:|
| [Pattadakal](https://doi.org/10.1121/10.0036033) · empty interior | T30 | 36 | 4 | 0.421 → 0.221 |
| [Hampi](https://doi.org/10.1121/10.0036033) · volume proxy | T30 | 29 | 4 | 3.260 → 0.245 |
| [Córdoba](https://idus.us.es/server/api/core/bitstreams/c52c2f66-d642-45bc-bac2-48fd8b3f5bb1/content) · later mihrab campaign | T30 | 8 | 4 | 2.826 → 0.273 |
| [Hagia Sophia](https://doi.org/10.3390/acoustics1030028) · 2014 museum | T30 | 12 | 4 | 4.056 → 0.698 |
| [Notre-Dame](https://doi.org/10.3390/acoustics2040044) · 2015 | T20 | 56 | 3 | 3.158 → 0.164 |

These errors compare other frequencies from the same campaign. Room dimensions constrain the model, some published material coefficients were previously fitted, and measured positions have been approximated. The comparison cannot establish independent spatial accuracy. Figure readings for Paris and Córdoba are approximate to about 0.1 s. Paris excludes 125 Hz. The decimal places in the table describe reproducibility of the arithmetic. The other campaigns do not provide precision at the millisecond scale either.

- The Indian models use the reported interior volumes as inputs. Pattadakal’s hall clearance is solved from air volume after deducting main pillars and the sanctuary block. Hampi’s missing panel and internal proportions are assumptions. A 4-by-4 diagram supports Pattadakal’s regularized grid. The 125 Hz SNR reported for Pattadakal is below the usual 45 dB T30 screening criterion. It remains visible as published.
- The [Hagia Sophia study](https://publications.bilkent.edu.tr/pdf/files/15199.pdf) gives 31.2 and 32.8 m dome axes and a 55 m crown. The six-zone model includes both narthexes. Its 163,551 m³ air volume remains above the approximate 150,000 m³ reference. The upper surfaces use the diffusion study's effective 0.075 and 0.094 at 250 Hz and 1 kHz, interpolated or estimated elsewhere. The model compares nine Table II single-slope readings to T30 as a proxy. Several of those positions share the 2014 campaign.
- In Córdoba the early 74 × 37 m study and the hypothesized enlargement stay separate from Fig. 3. The later 128 m width and 34 regular 3.15 m bays approximate that drawing. The reported 79 m dimension for the historical expansion applies only to the historical study. The [earlier volume survey](https://idus.us.es/server/api/core/bitstreams/a47916db-f2f0-4252-a37a-5a37c775cdf6/content) uses different boundaries and source sets. Its figures are contextual scope checks. Stone, wood and vault coefficients from the later study have different levels of uncertainty.
- At Notre-Dame, the modeled choir has a 12 m clear width. Nave, choir, transept and double aisles meet in separate zones. The tapered apse closes the 127 m plan. The exact chapels, furnishings, gallery volumes and recording positions are unresolved.

### Finite returns at Epidaurus in RC9

Select **Acoustics → Survey comparison → Explore finite returns**. The calculation keeps the earlier three-centre seating geometry. It omits unconfirmed early mirror arrivals and reduces the contribution from long repeated seat-face encounters. No measured decay enters the calculation. The hypothesis was developed with access to prior measurements. The earlier models remain selectable under **Ray sampling**. The finite calculation is separate from the calibrated map fit.

Compared with the combined model, the largest T20 errors fell from 0.572 to 0.397 s for S1 and from 0.584 to 0.288 s for S2. S1 mean bias fell in magnitude from −0.080 to −0.038 s, while S1 mean absolute error rose from 0.113 to 0.123 s. S2 mean absolute error fell from 0.117 to 0.083 s. The independent balloon T30 error fell from 0.489 to 0.213 s. The earlier adaptive calculation remains better there. All four previously reserved Patras T30 values were overpredicted. The new calculation is an experimental option.

See [scores](validation/finite.json), [S1](validation/finite-s1.json), [S2](validation/finite-s2.json), [separate layouts](validation/finite-other.json) and [reserved Patras T30](validation/patras-remaining.json). Run `npm run verify:finite:summary` to check the archive. Use `npm run verify:finite` for a full recomputation. The method, negative results and indoor search are in docs/validation/Finite.md. No independent numerical reverberation series was verified for the Pantheon in Rome or Kanheri Cave 3.

### Uncalibrated Epidaurus study in RC8

Select **Acoustics → Survey comparison → Explore uncalibrated decay**. Change **Study source** between S1 and S2. **Next raw outlier** visits the ten largest remaining errors of the selected three-centre solver. **Ray sampling** offers lateral scattering, secondary edge scattering and the combined calculation. The adaptive option restores the older geometry. The separate map calibration uses the RC7 method below.

The [historical theatre description](https://www.ime.gr/choros/epidaurus/en/exhibit/theater/desc.html) describes two side centres and a central arc. The revised geometry extends the wing radii by 3.5 m. The combined method averages two uncalibrated simulations on this geometry before the decay fit. It traces four launches per treatment, so it takes longer than a single launch. Acoustic measurements informed development. The solver runs with the measured tables disabled.

| Source | Readable positions | T20 mean absolute error | Bias | 90th percentile error |
|---|---:|---:|---:|---:|
| S1 | 226 | 0.214 → 0.113 s | −0.188 → −0.080 s | 0.378 → 0.253 s |
| S2 | 228 | 0.225 → 0.117 s | −0.101 → +0.0002 s | 0.445 → 0.247 s |

The comparison uses all readable map values. Absolute error decreased at 347 positions and increased at 107. S1 still runs short near the wings. The largest S2 error rose to 0.584 s at point 204. Mean S2 bias masks opposite errors in different parts of the theatre. Both octaves pass the slope screen at only 27 S1 positions and one S2 position.

When we reversed the source and receiver on twelve paths per source, the combined solver came closer to its original predictions than the earlier solver did. The three June positions and the raised source in the Angelakis study also improved. T30 errors increased for the Angelakis central source, the balloon survey and the Patras recordings. The Pantheon and Kanheri searches produced no additional verified reverberation series. Their existing models remain unchanged.

See the [combined results](validation/ensemble.json), [S1 seats](validation/ensemble-s1.json), [S2 seats](validation/ensemble-s2.json), [lateral scattering study](validation/directional.json), [edge scattering study](validation/risers.json) and [Patras decay extraction](validation/patras-long.json). Full methods, sources and limits are in docs/validation/Directional.md in the package. The Models folder includes both the original Epidaurus and the revised epidaurus-three-centres.glb.

### Epidaurus calibration in RC7

Open **Acoustics → Survey comparison → Compare calibrated decay**. Switch between S1 and S2 with **Study source**. Use **Next calibrated outlier** to inspect the ten largest remaining errors. **Ray sampling → Adaptive footprint** restores the uncalibrated prediction. Switching back to map calibration restores the study setup. It applies at the registered pair and switches off when you walk away.

The new mode estimates decay from more distant seating rings on the same bearing. It excludes the entire target ring and the adjacent ring on each side. After 80 ms it redistributes scattered energy at 500 Hz and 1 kHz, preserving early arrivals and the energy in each band. The response feeds both the display and stereo playback. The reported errors compare the energy model with a published contour map. Individual rendered channels can differ.

| Source | Readable seats | Mean absolute T20 error | Bias | Worst error |
|---|---:|---:|---:|---:|
| S1 centre | 226 | 0.214 → 0.048 s | −0.188 → +0.004 s | 0.634 → 0.200 s |
| S2 offset | 228 | 0.225 → 0.047 s | −0.101 → +0.005 s | 0.568 → 0.200 s |

On these maps 390 estimates improved and 64 got worse. The published contours share information between seats. The field observations supply almost all of the improvement. Only 18 S1 and 8 S2 calibrated estimates pass the straightness checks in both bands. For the largest remaining errors try S1 point 20 and S2 point 204.

**Independent check.** We saved the [balloon predictions](validation/balloon-predictions.json) before reading Figure 5 of [Rees and James](https://www.adrianjamesacoustics.com/wp-content/uploads/2023/10/Rees-James-Auditorium-Acoustics-2023-How-did-Epidaurus-sound-when-it-was-full.pdf). The experiment used a different source position. Across three receivers the original plan estimate of 6.7 m gave a T30 error of 0.106 s with adaptive sampling, rising to 0.441 s with a transferred fit. At 5 m, the position documented by the authors and included in the saved predictions, those errors were 0.061 and 0.542 s. Calibration remains off for other source positions.

**Independent measurements in Rome and Kanheri.** No further verifiable reverberation series was located. A second account for Rome lists times for the empty and occupied rotunda without an identifiable data series. It was excluded. In Cave 3, averaging all ten bands with incomplete channels omitted reproduces the published 4.538 s T10 from the original recorder. The reported times at 31.5 Hz and 16 kHz are 17.313 and 0.221 s. Extrapolation from the six principal bands gives 15.978 and 0.295 s.

Download [comparisons](validation/calibration.json), [S1 estimates](validation/s1-calibration.json), [S2 estimates](validation/s2-calibration.json) and [source details](validation/decay-sources.json). See docs/validation/Bias.md in the source for methods and limitations.

### Receiver and measurement checks in RC6

At **Epidaurus**, open **Explore the S2 map** to start adaptive sampling. **Next RC5 outlier** and **Next adaptive outlier** cycle through the ten largest T20 errors in that source map and restore the study setup. Under **Ray sampling**, choose one launch, four launches, adaptive footprint or the slower dense check. Both new modes spread high-order receiver connections over a finite area. This reduces the disproportionate influence of rays whose last reflection falls very close to a listener. Free exploration starts with one launch for responsiveness.

| Map | Same seats in both methods | Mean absolute T20 error · pooled → adaptive | Worst error · pooled → adaptive |
|---|---:|---:|---:|
| S1 centre | 225 | 0.319 → 0.215 s | 8.67 → 0.63 s |
| S2 offset | 227 | 0.284 → 0.224 s | 2.75 → 0.57 s |

At S1 point 208, the contour reads about 1.73 s. The old four-launch calculation predicted 10.40 s. The new estimate is 1.64 s. The [paired comparisons](validation/local.json) retain all usable results. Bias is more negative on both maps. Most decay curves remain irregular. The [slope warning](https://odeon.dk/pdf/A30-ActaAcustica_2023_Rindel.pdf) checks whether T20 follows a straight decay and whether T30 agrees within 10%. Treat irregular values as a description of that interval. Inspect clarity and early arrivals as well.

The [stability check](validation/seat-stability.json) changes the receiver, launch seed and ray count. Across both maps, doubling the ray count reduces S2 error but raises mean S1 error. The [additional receiver predictions](validation/arcs-predictions.json) were saved before measuring the marks in [Angelakis et al., Fig. 3c](https://odeon.dk/pdf/AA2011_51_Angelakis_Rindel_Gade.pdf). The new method wins on some receiver sets and loses on others. The graph and model distances differ by 6–7 m on average, limiting this study to group comparisons. The field report includes the comparisons, a CSV download and the complete maps.

**Pantheon.** Two independent interior [ambient recordings](validation/pantheon-ambient.json) support relative sound-level checks. Neither contains a verified isolated impulse. The historical graph retains the uncertainty below. **Kanheri.** The additional test withholds both an entire capsule and a frequency. Mean T10 error is 0.287 s. The four capsules belong to the same recorder. A second measurement position remains unavailable.

At both sites choose **Air & materials → Air loss within each octave** to compare the reference with 48 samples weighted for pink, white or falling spectra. This changes atmospheric attenuation along the paths and in the late field. A change clears the fitted profile. These options explore source uncertainty. No historical spectrum has been inferred.

### RC5 decay tests

Use **Acoustics → Survey comparison**. In Rome or Kanheri select **Apply decay profile**. The change affects late energy. **Materials only** reloads the reference geometry and weather. **Clear fit** drops the profile at the current position. Use **Data · JSON** to export the comparison. The [decay results](validation/decay.json) include per-seat values, sector tests and the frequency folds. The [stereo checks](validation/decay-render.json) measure playback against the numerical response.

| Site | Result | Interpretation |
|---|---|---|
| Pantheon | 6.81 s predicted at 4 kHz, previously 5.47 s | Graph reads about 6.8 s. A ±0.3 s reading perturbation gives 5.91–8.10 s. |
| Epidaurus S2 | T20 error 0.343 → 0.275 s on 219 common seats | Four launches improve S2 decay while increasing clarity error. |
| Kanheri | T10 error 0.361 → 0.293 s across six withheld octaves | Including two adjacent octaves from the same recorder brings the error to 0.229 s. |

**Rome.** The optional profile estimates total decay rate as a constant plus a term proportional to frequency squared. Sum energies within the octave before estimating the slope. Only graph readings from 250 Hz to 2 kHz constrain the two coefficients. The estimate extends down to 125 Hz for continuity and up to 4 kHz. The effective 4 kHz wall-loss multiplier of 0.19 absorbs unresolved effects. The [octave summation principle](https://pubmed.ncbi.nlm.nih.gov/25480055/) explains why the late decay of a broad band can exceed the centre-tone time. A separate numerical calculation agreed within 0.1 ms, while measured stereo output differed from the prediction by 0.235 s on average at 4 kHz. The graph supplies no independent recording.

**Epidaurus.** Under **Ray sampling**, four launches average scattered energy before slope calculation. The live response uses these energies. The RC6 map opens with the adaptive option. Two additional estimates remain fixed at the marked receiver. A line through simulated decay against radius gives 0.102 s error on the 228 S2 points, smoothing away the variation along a ring. Using the nearest remaining map readings after excluding matching angular sectors on both sides gives 0.074 s. The latter is interpolation within an already smoothed map. These estimates do not change the sound. In the report select the source, prediction method and point to compare the [S1 simulations](validation/s1-pooled.json) with [S2](validation/s2-pooled.json).

At three receivers from [Psarras and Kountouras, Figs. 1 and 11](https://www.eaa-saat.eu/SAAT2011/atti/AA2011-53_Psarras-Kountouras.pdf#page=7), T30 errors were 0.114 s for a single launch, 0.162 s for four and 0.199 s for the radius trend. This independent experiment measures a different decay interval. The published Eindhoven maps were known before these methods were compared.

**Kanheri.** Fit a [repeated-median regression](https://search.r-project.org/CRAN/refmans/robslopes/html/RepeatedMedian.html) on log frequency and log T10. Leave out every channel at the test frequency. The extended profile also uses the 63 Hz and 8 kHz measurements. Sixteen candidate poses share one effective late-loss profile. New measurements at a second location would be needed to test transfer. See docs/validation/Decay.md in the source archive for full assumptions, sensitivities and results.

### Spatial tests in six buildings

**Epidaurus.** Choose **Acoustics → Survey comparison → Explore the S2 map**. Under **Study source** select the central S1 or offset S2. **Study pair** selects the same numbered seat used in the report. The study specifies 14 °C, 86% humidity, a source at 1.5 m and ears 0.8 m above the tread. Changing a setting or walking away moves the calculation outside that comparison.

The [Eindhoven campaign](https://pure.tue.nl/ws/files/51052274/2016_Project_Ancient_Acoustics_part_2_of_4_Large_scale_acoustical_measurements_in_the_Odeon_of_Herodes_Atticus_and_the_theatres_of_Epidaurus_and_Argos_Hoekstra_et_al.pdf) published contours for measured sound. The following table compares RC3 and RC4. The RC4 model was developed using S1 and previous results. For S2, both older sets of predictions were saved before extracting the individual plot values. The table reports mean absolute errors on matching positions. C80 averages the 500 Hz and 1 kHz clarity readings in decibels. T20 averages the two extrapolated decay times in seconds.

| Source and quantity | Pairs | Earlier model | Revised model | Constant S1 mean |
|---|---:|---:|---:|---:|
| S1 clarity, dB | 225 | 4.12 | 2.24 | 2.21 |
| S2 clarity, dB | 228 | 5.08 | 2.23 | 2.24 |
| S1 decay, s | 222 | 0.66 | 0.34 | 0.14 |
| S2 decay, s | 220 | 0.51 | 0.34 | 0.16 |

**Earlier comparison.** A constant predicted decay better than either single launch. S2 clarity differs from the constant by less than the precision of the graph. The biggest improvement occurred near the sides. Colour sampling and interpolation introduce correlated uncertainty. See [the S2 predictions](validation/s2-predictions.json), [the map readings](validation/offset.json) and [paired scores](validation/transfer.json).

**Visit the Patras receivers** uses a different source. The [archive](https://ancientacoustics2011.upatras.gr/extra.html) used a studio monitor. We aimed an assumed directional source toward each nominal listener. It gives 2.16 dB clarity error on the earlier six test positions against 7.59 dB for an omnidirectional emitter. All observations were already known. The [published table](https://doi.org/10.3813/AAA.918585) places R10 at 45°. The [previous predictions](validation/patras-predictions.json), [withheld results](validation/patras.json) and [earlier transfer attempt](validation/external.json) retain the original 38° estimate. Neither the old nor the revised residual gain is active.

**Pantheon.** In **Acoustics** the occupancy slider covers an assumed fraction of floor area. Under **Survey comparison**, choose **Earlier two-band estimate** for the RC4 loss profile or **Materials only** to reset. The profile uses the approximate 250 Hz and 2 kHz readings from a secondary plot. Its error on the three other frequencies averages 0.50 s. The original twelve pairs give an average absolute error of 2.05 s across five bands using the revised materials alone, versus 7.88 s before. F2 adds 15 approximate positions from [the 2012 CATT study](https://www.sea-acustica.es/archivo/publicaciones/60.pdf). Those simulated receivers carry no independent microphone information.

**Other cases.** Choose **Explore simulated pairs** for the numerical studies. The updated [residence calculation](validation/residence.json) compares two methods at 45 distinct locations over five sites. It integrates the energy remaining in a building after a unit impulse. At the Pantheon, individual rays follow the simplified painted niches while the coupled-room calculation makes a separate allowance for their surface detail. The estimates differ by roughly 0.27 s there. This is an internal numerical comparison. A room decay measurement is still needed.

### Geometry, materials and field limits

- [Kanheri Cave 3](https://www.techscience.com/sv/v56n2/47134/html) has four channels at one receiver. Sixteen candidate poses cover the axis, aisles and apse at two heights. In RC4, leaving out one octave at a time gave 0.36 s mean absolute error on T10 against 0.83 s raw. This tests frequency dependence at a single unknown location. Section tests compare the [inventory](https://www.mmrhcs.org.in/images/Location_PDFS/233_Kanheri_Caves_Borivali.pdf), the [Greater Bombay Gazetteer](https://www.gazetteers.maharashtra.gov.in/cultural.maharashtra.gov.in/english/gazetteer/greater_bombay/places.html) and the acoustic study. The [archaeological survey](https://ignca.gov.in/Asi_data/50352.pdf#page=176) gives three doorways and four front supports. The 4.9 m stupa follows the [account attributed to Kail](https://puratattva.in/kanheri-cave-complex/). A selectable 6.7 m state retains a conflicting published dimension. Opening sizes remain approximate.
- [Rome](https://awc.caa-aca.ca/index.php/AWC/AWC20/paper/downloadSuppFile/693/75) uses curve B in Fig. 3 as secondary evidence. The [door drawing](https://www.rct.uk/collection/910414/bronze-doors-of-the-pantheon-rome) constrains the opening to 4.45 × 7.53 m. The [Bern shaft analysis](https://www.topoi.org/wp-content/uploads/2014/07/Decoding-the-Pantheon-Columns.pdf) supplies upper and lower radii for 13 of 16 portico shafts. A1, B1 and C1 use the published mean. The model uses a circular construction with heights compressed by a factor of 16 for the slight shaft curvature. It simplifies the base, capital and survey-specific deviations. The [Seville model](https://www.sea-acustica.es/archivo/publicaciones/60.pdf) supplies separate concrete, marble, painted recess, door and tourist coefficients. The dome is divided into two aggregate regions. The 2,778.9 m² diffuse recess allowance differs from the roughly 1,059 m² mesh. Twelve samples per octave propagate atmospheric loss on an equal-energy-per-log-frequency assumption. The earlier two-band estimate gave 5.47 s at 4 kHz versus about 6.8 s on the graph. The original climate, source spectrum and decay interval remain unknown.
- [Epidaurus](https://www.ancientacoustics2011.upatras.gr/Files/Vassilantonopoulos%20et%20al._Epidauros%20Measurements.pdf) uses a 20.3 m earth orchestra, a stone surround and 34 + 21 rows. The 205° and 210° circular sectors approximate the three-centre plan. The 0.816 m common pitch follows from the adopted radius and gangway, and differs from the published periodic diffraction model. Two rises of 0.342 and 0.442 m are assumed. The outdoor solver traces up to 32 reflections, splits the first diffuse and mirror returns and uses a folded spherical distribution for unresolved specular directions. A [finite-strip approximation](https://strutt.arup.com/help/Auditorium_Acoustics/Reflector.htm) attenuates narrow specular surfaces on resolved paths. Half the unresolved energy returns as diffuse scattering and half escapes. This split is approximate. Subsequent incoherent transport uses the octave scattering table without charging that loss again. Phase interference and seat-edge diffraction remain approximate. Ordinary navigation uses 2,048 rays and study receivers use 16,384. The separate 48-point grid resolved both T20 bands at 48 positions with 8,192 rays and 46 with 16,384. Those subset means cannot represent the entire theatre.
- [Karnak photogrammetry](https://www.isprs.org/proceedings/XXXV/congress/comm5/papers/582.pdf) supplies the 102 × 52 m plan and two heights. [Ultrasonic measurements](https://www.mdpi.com/2571-9408/8/8/320) compare four scattered blocks. The transit time fitted on 16 direct paths in M1-3615 misses the mean times on three other blocks by +58, −220 and −30 µs respectively per 10 cm. The P-wave calculation assumes isotropy and Poisson ratio 0.23. No room attenuation is inferred from the stone velocity. The [Memphis survey](https://www.memphis.edu/hypostyle/about_hall/) supports 5.4 m open capitals. The [Digital Karnak reconstruction](https://digitalkarnak.ucsc.edu/Hypostyle-Hall/) motivates a 24 m roof. [Sandstone density and porosity](https://mkaq.journals.ekb.eg/article_162914_39663f316209267a580b35297db34405.pdf#page=13) are from the Ramesses III temple within the complex.
- [Parthenon dimensions](https://www.degruyterbrill.com/document/doi/10.1515/9781438468433-012/html) support a reconstructed naos. [Measured vibrations](https://www.witpress.com/Secure/elibrary/papers/SU12/SU12030FU1.pdf) test directional factors transferred from the west colonnade to the east and north. Tapered shafts, measured pitch with inferred end contraction and half end bays carry a rectangular entablature. East in-plane and transverse predictions are low by 0.40 and 0.30 Hz. The north in-plane prediction is low by 0.54 Hz. The transverse north peak was unclear. The roofed room no longer survives. The [2025 ultrasonic study](https://ege2025lesvos.gr/wp-content/uploads/2025/08/07_ABSTRACTS_151-200_NEW_18_08_2025_1.pdf#page=48) supplies directional modulus ranges for individual ancient marble samples. The open perimeter subtracts the projected shafts and capitals from the area beneath the architrave.
- [Hōryū-ji](https://www.iitk.ac.in/nicee/wcee/article/1229.pdf) follows the dimensions in Fig. 2 where the prose gives conflicting widths. [Equivalent floor weights](https://www.jtccm.or.jp/sites/default/files/books_pdf/2005/Vol41%2CNo12%2C2005.pdf) and a shear and bending model fit periods of 1.11 and 0.42 s. The third period is 0.226 s against 0.24 s. For [surveyed floor shapes](https://repository.nabunken.go.jp/dspace/bitstream/11177/2773/1/AN00181387_1999_%E2%85%A0_34_35.pdf), the modal assurance criterion is 0.996, 0.902 and 0.169. The third shape is poorly captured. These measurements concern the pagoda. The airborne study concerns the court and main hall. A [metrology table](https://dl.ndl.go.jp/view/prepareDownload?contentNo=1&itemId=info%3Andljp%2Fpid%2F10632053#page=2) and the [cultural register](https://api.online.bunka.go.jp/heritages/detail/146378) support the 14.024 × 10.792 m main hall column centre spans and the five tier widths.

No matched airborne room campaign was identified for the reconstructed Karnak hall, the enclosed Parthenon or Hōryū-ji. The next useful evidence would be raw impulse responses with source and microphone coordinates, boundary-state photographs, temperature and humidity logs and registered interior sections. Measurements of present ruins would test only their surviving state.

## York and numerical verification

The [York record](validation/york.json) uses the first omnidirectional channel of 18 measured B-format responses. It fits S1/R01–R08 and reserves S1/R09–R10 plus the eight S2 pairs for evaluation. The table covers 30 individual band comparisons at 500 Hz, 1 kHz and 2 kHz. It compares the left channel of the generated room impulse at full return and 48 kHz before the playback limiter. The optional wave blend is off. The published averages and results of earlier iterations were visible during development. This is a development check. Independent blind confirmation is outstanding.

| Absolute error | Median | 90th percentile | Worst |
|---|---:|---:|---:|
| T30 | 1.42% | 4.40% | 5.29% |
| EDT | 3.48% | 7.99% | 18.08% |
| C80 | 0.61 dB | 2.25 dB | 3.73 dB |

At 4 kHz the median T30 error rises to 11.13% and EDT to 19.54%. At 250 Hz median C80 error reaches 2.26 dB. The fitted model improves decay results, while unfitted early clarity can be closer. York and Epidaurus have checks against archived responses. Other site observations come from publications. No human listening trial or new fieldwork was conducted.

[All twelve experiments](benchmarks/architecture.json) have distinct quarter-metre occupancy maps. All twelve first probe pairs met the numerical blend criterion. Five spaces were tested at the finer setting. Agreement between pressure grids does not constrain the Pantheon’s long decay. The common ten-point bandwidths span roughly 26–65 Hz. This is much narrower than the audible spectrum. All twelve inverse searches improved the benchmark objective, with substantial residual error in several large spaces. Under the fixed eight-second input, closing the Pattadakal passage reduced growth from about 0.385 to 0.271. Disabling return gave about 0.271 in both cases. In several families the difference between a changing return and a frozen return was small. See the full logs for those negative controls.

[Browser checks](validation/architecture-browser.json) exercised the workspace in Chromium on an RTX 5060 Ti, including four viewport sizes, automated accessibility checks, source and receiver changes, native impulse import, the wave path through the convolver, search, project round-trip and exports. [Blender 5.3 checks](validation/architecture-blender.json) reimported each GLB and checked dimensions, triangle counts, material nodes and areas. A mobile viewport cannot establish phone GPU or assistive-device compatibility.

## Projects, privacy and export

Use **Save project** for a reproducible snapshot of the design, pose, camera mode and calibration factors. This snapshot omits the raw recording, microphone input, impulse samples, full growth history and transport state. **Acoustic report** writes the numerical scene, assumptions, response, latest growth decisions and any available solver results. Treat measurements as potentially private. **GLB** contains architectural geometry and portable materials. Procedural surface grain, viewer lighting, the acoustic model and camera are separate. **PNG** captures the 3D view. The original eight studies use their existing cantus/1 sessions. Architecture projects use cantus/architecture/1.

## Evidence and reuse

The York numerical research profile uses [Álvarez-Morales, Lopez and Álvarez-Corbacho, The Acoustic Environment of York Minster’s Chapter House](https://www.mdpi.com/2624-599X/2/1/3) and their [2019 measurements released on Zenodo](https://zenodo.org/records/4040994). The archive license file and description state [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) although the landing-page metadata differs. The included numerical research profile and error summaries are derived calculations with attribution under those terms. No raw impulse responses, third-party 3D scans or historical drawings are included. Keep this research restriction in view before commercial reuse.

## Reproduce the work

Run the following in a source checkout with Node 22.13 or later. The app itself needs no Node installation. Use CANTUS_CHROME to select an installed Chromium executable for automated tests.

```text
npm ci --ignore-scripts
npm run build
npm test
npm run verify:scans
npm run verify:creator
npm run verify:spatial
npm run verify:transfer
npm run verify:decay
npm run verify:local
npm run verify:dense
npm run verify:calibration
npm run verify:risers:summary
npm run verify:risers
npm run verify:architecture
npm run report:survey
npm run bench:architecture
npm run export:architecture
npm run verify
npm run verify:audio
```

The spatial verification recomputes the residence, figure comparison and summary using saved numeric data. To reproduce the initial extraction, download the [original archive](https://ancientacoustics2011.upatras.gr/Files/epidaurus-measurements.zip) outside the checkout and run **node live/patras-check.mjs path-to-zip --check** followed by **node live/patras-check.mjs path-to-zip --test --check**. See docs/validation/Finite.md for RC9, docs/validation/Directional.md for RC8, docs/validation/Bias.md for RC7, docs/validation/Receivers.md for RC6, docs/validation/Decay.md for RC5, docs/validation/Field.md and docs/validation/Transfer-protocol.md for RC4 and docs/validation/Spatial.md for the previous study in the source archive.

Run npm run survey to regenerate docs/validation/surveys.json, then rebuild the app. The report uses the screenshots from verify:architecture when available. Enable CANTUS_FIELD_BENCH=1 for the optional timing test. Use the Blender CLI in background factory mode with the script live/atlas_import.py and pass reports/atlas/models after the double dash. Run node live/york-check.mjs followed by the path to the published archive to reproduce the measurement comparison. It checks the individual measured file CRCs. The reference archive MD5 is ade45f29924c5adc936b5a2773c1c063. Results go to reports. Keep the downloaded archive outside source control and releases.
