# Cantus

Cantus turns a musical score, MIDI, ABC, or audio recording into a **conceptual walkable 3D hall** you can hear, inspect, and export — running completely offline inside a single HTML document with zero network requests, uploads, or CDNs (`connect-src 'none'`).

> **Conceptual studies only:** Generated buildings, acoustics, drawings, and print models are conceptual design experiments. They are **not** certified, engineered, or code-compliant construction documents. See the [Capability Matrix](docs/validation/Capability-Matrix.md) for what existing tests actually verify.

## Try it in 30 seconds

- **In the browser:** Open [The Returning Court (BWV 846 example)](https://cantus.zer0state.com/live/#example) or [Create from your own score or recording](https://cantus.zer0state.com/live/#create).
- **Offline download:** Grab `Cantus Live.html` (`~4.71 MB`, `4,714,254` bytes for the RC 16 build with the Rust ZIP backend) or the Mac kit with SHA-256 checksums at [cantus.zer0state.com](https://cantus.zer0state.com/#download).
- **From source (Node 22.13+):**
  ```sh
  npm ci --ignore-scripts
  npm run build
  ```
  Then open `Cantus Live.html` in a desktop browser (Firefox opens it directly offline; Safari uses the loopback launcher below).

[ZERØ STATE](https://zer0state.com/) · [Portfolio](https://zer0state.com/work.html) · [Contact](https://zer0state.com/#contact) · [Release notes](CHANGELOG.md) · [Capability matrix](docs/validation/Capability-Matrix.md) · [Architectural spec](docs/architecture/cantus-evolution-spec.md) · [Agent guide](AGENTS.md)

---

## What is inside (`cantus/architecture/2`, `2.0.0-rc.15`)

Choose **Create**, pick **Returning Court**, **Branching Hall**, **Excavated Terrace**, **Adaptive Grammar**, **Cymatic Hall**, or any of the **12 unified historical precedents** (Pantheon, Hagia Sophia, Notre-Dame, York Minster, Córdoba, Epidaurus, Karnak, Parthenon, Pattadakal, Hampi, Kanheri, Nara), and select **Walk** to enter the building at `1.60 m` standing eye height. One immutable revision feeds the WebGPU / WebGL 2 viewport, swept-collision walkthrough (**Free Walk**, **Follow the Piece**, **Inspect & Understand**), **Living Cymatics Lab**, coupled multi-cell acoustics (with FOA binaural Ambisonics, UTD/Maekawa diffraction & inverse T30 tuning), **3D Print Studio**, OpenBIM IFC 4.3, CAD drawings, and Blender export.

- **Living Cymatics Lab** — Open **Cymatics** in the walkthrough HUD to visualize real-time **Rectangular Chladni** and **Polar Bessel** dome/rose standing-wave eigenmodes across floors, piers, vaults, and water basins. Try 7 ancient-site resonance presets (*Pantheon Oculus Radial*, *Gothic Rose & Crossing*, *Hagia Sophia Dome*, *Córdoba Hypostyle Grid*, *Epidaurus Acoustic Filter*, *Karnak Hypostyle Hall*, *Cymatic Hall Study*), sweep `60–880 Hz` with optional manual pure-tone audition, render instanced sand-grain migration (`6,000–22,000` grains), measure structural pier-to-node alignment (`%`), project Faraday standing-wave caustics from reflecting pools, and adjust `plateInfluence`.
- **3D Print Studio** — Open **3D Print** in the walkthrough HUD to export conceptual study models sized to printer build-plate presets (**Bambu Lab X1/P1/A1 256×256**, **Prusa MK4 250×210**, **Bambu A1 Mini 180×180**, or **Resin SLA 192×120**). Includes voxel-union solid export, carved openings, printable wall measurement (`>= 1.2 mm` FDM / `>= 0.8 mm` SLA), snap-fit lift-off roof registration pins, optional embossed cymatic nodal floor relief, standalone `120 mm` **Cymatic Resonance Plaques**, live preflight (`W×D×H mm`, volume `cm³`, estimated filament grams), and downloads for `.3MF`, Binary `.STL` (Body, Roof Lid, or Single-Piece), Wavefront `.OBJ` (mm), and laser-cut `.SVG` (600×300 mm). *Closed-manifold geometry across all 17 designs passes `live/tests/print-solids.test.mjs` and independent `trimesh==4.6.4` checks; external slicer import and physical prints are **not verified** — see the [Capability Matrix](docs/validation/Capability-Matrix.md).*
- **WebGPU PBR, 7 Material Palettes & 6 Environments** — Open **Light** in the walkthrough HUD to switch architectural representations (*Roman Travertine & Bronze*, *Obsidian Basalt & Molten Gold*, *Translucent Alabaster & Stained Glass*, *Board-Formed Concrete & Corten Steel*, *Carrara Marble & Lapis Lazuli*, *Museum Basswood Maquette*, or *Chiaroscuro Plaster Clay*), render-only procedural environments (*Mediterranean Acropolis*, *Sacred Alpine Lake*, *Desert Monolith & Oasis*, *Misty Cathedral Grove*, *Obsidian Mirror Void*, or *Studio Exhibition Plinth* — excluded from 3D print & CAD exports), and 6 lighting moods (**Morning Sun**, **Golden Hour**, **Cathedral Chiaroscuro**, **Twilight**, **Celestial Nocturne**, **Overcast Sky**, plus **Solar Clock** & **DF% Daylight Audit**).
- **The Returning Court (Flagship study, BWV 846)** — A `36 × 30 m` pale-limestone and cedar-soffit courtyard ambulatory around a `24 × 18 m` planted court: open bronze-edged south entry, `32` paired deep reveals, a split north gallery, an `11.5 m` asymmetric west lantern lit by east morning sun, a sealed missing-pair stone reveal at the musical recurrence break, and a return room whose low cut frames the reverse face of the entrance doorway six metres east.
- **Branching Hall, Excavated Terrace & Adaptive Grammar** — Diverging heavy-timber frames around an inhabited gap court (`1:14` ramped bridges), stepped subterranean limestone chambers (`1:16` ramp + transverse sky courts), and a topology-first spatial grammar compiled from Chew's Spiral Array harmonic tension and HPSS musical form.
- **Local analysis & inspection** — Supports local recordings, MIDI, ABC, MusicXML, MXL, and printed PDF/image scores. Press **`H`** for **Quiet View** (`Esc` restores), use **Clap Here (`C`)** or **Audition This Bay (`B`)**, inspect any element (*"Why here?"*), compare revisions with **Ghost Trace**, and export ZIP packages containing `Design.json`, `Building.glb`, OpenBIM `Building.ifc` (IFC 4.3), clipped A2 `Blueprint.svg`, four millimetre DXFs (including a **Developed Walk Section**), and privacy-safe `Share-Plate.svg`.
- **Rust/Wasm project ZIP** — Project-package deflate runs in a small embedded WebAssembly kernel compiled from Rust, with the original fflate encoder retained as the automatic fallback. On the reference Returning Court export, the full Node export improved from 240.44 ms to 194.49 ms at p50 (19.1%) and the ZIP stage became 2.16× faster; offline Chromium measured a 14.3% p50 / 10.7% p95 end-to-end improvement. The Rust archive is about 2.6% larger, and all 11 uncompressed entries were verified identical. See [the Rust build guide](rust/README.md) and [validation record](docs/validation/Rust-ZIP.md). The offline document remains `connect-src 'none'` and adds only `'wasm-unsafe-eval'` for the embedded module.

[RC 11 release handoff & 3-cycle critique](docs/handoff/RC11-RELEASE-HANDOFF.md)

**Mac handoff** · Extract `Cantus-macOS.zip`, open `Cantus Live.html` in Firefox or Chrome and choose **Create**. Start with **Returning Court** or `Try/Scan.pdf`. The [Mac instructions](docs/Mac.txt) cover Safari, the sample inputs and opening a saved design. For a Git checkout, run `npm ci --ignore-scripts` and `npm run package:mac` with Node 22.13 or later. The archive appears in `dist/`. See the [handoff](HANDOFF.md) and [RC 11 handoff](docs/handoff/RC11-RELEASE-HANDOFF.md) for verification and open hardware/human gates. `npm run package:web` prepares the hosted site: a landing page, Cantus Live at `/live/`, and the Mac kit and offline page as downloads with checksums. See [Host Cantus Live](docs/Developer.md#host-cantus-live).

**Linux, macOS and Windows** · Open **Cantus Live.html** from the extracted release in a current desktop browser with JavaScript. Firefox opens this file directly, even offline. If you cloned the source, [build the HTML first](docs/Developer.md#build-the-local-document). For an editable Blender scene from a recording, see the [classic desktop setup](#classic-desktop-setup).

**Safari on Mac** · With Python 3 installed, run `sh "./Start Cantus Live.command"` in the extracted folder. Choose **Create** and **Open score or recording**, or drop local files from Finder onto the designer. Drop several images or PDFs together to assemble a score. Check the page order before exporting.

If Safari reports that it cannot read the file, download it locally or run `sh "./Open File in Safari.command"` and choose one file in Finder. The launcher passes the document and app once over your computer’s loopback connection, then closes. Firefox also supports multiple pages. See the [Safari test results and limits](docs/validation/Direct-import.md) for the distinction between file selection and browser automation.

**Without WebGL 2** · Select **Create a building**. The CPU preview supports orbit, zoom, cutaway and the full project download. The library walk-throughs require WebGL 2.

**Recording size** · For compressed audio in Create, use up to five minutes. Integer PCM WAV uses a size check based on frames and channels. Analysis supports up to eight channels and 48 million decoded samples in total. The [classic desktop workflow](#classic-desktop-setup) reads longer recordings in sections.

Open **[Cantus Live](Cantus%20Live.html)** and select **Create**. Choose **Open score or recording** and select a printed PDF, a photo, several page images, a partwise MusicXML or MXL score, or a local recording. With printed music, choose **Review detected notes**. Check the markers on the original pages, correct mistakes, then choose **Rebuild design**. Files are read locally. Choose a plate and point of excitation. Compare the displacement map and building, then choose **Download project**. The same geometry supplies the GLB, dimensioned SVG plan and sections, and three layered DXF drawings. The example uses the existing Cantus adaptation of Bach’s BWV 846, Bach-Gesellschaft edition of 1866.

![A hall from the Bach study](docs/validation/creator.jpg)

**Cymatic hall** generates supports, bays, side partitions and a vaulted roof. Twelve other designs follow the room layout of the selected precedent. The displacement comes from a simply supported rectangular plate model. Architecture follows explicit design choices. The drawings are concept studies and need engineering review. The [optical reader](docs/validation/Printed.md) estimates pitch and rhythm from printed five-line staves. Results need checking, especially on dense and handwritten pages. See the [guide](docs/Architecture.md#create-a-building-from-sound), [plate physics and verification](docs/validation/Cymatics.md) and [export checks](docs/validation/creator-checks.json).

**Epidaurus** has a separate [finite return experiment](docs/validation/Finite.md). The largest T20 errors and central-source bias fell. S1 absolute error increased slightly and the four reserved T30 readings were overpredicted. Earlier solvers and their full comparisons remain available.

## Architecture library and earlier releases

Open **[Cantus Live](Cantus%20Live.html)** in a recent desktop browser with WebGL 2. Choose **Library** for twelve walkable buildings. Try **Building → Grow with sound**, **Acoustics → Run wave check** or **Design → Find designs**. The **Eight studies** button opens the original instrument. Return through **Buildings**. Both workspaces share the transport and local audio engine. Sound starts on request.

![The arcaded hall in the architecture workspace](docs/validation/architecture-entry.jpg)

[Architecture guide, methods and limits](docs/Architecture.md) · [York calibration](docs/validation/york.json) · [Twelve-building experiments](docs/benchmarks/architecture.json)

Choose **Acoustics → Survey comparison** on any of the eleven non-York sites. See the [field methods](docs/Architecture.md#field-comparisons), [measurements and source register](live/atlas/surveys.mjs) and [reproducible numerical comparisons](docs/validation/surveys.json). Five sites use two-anchor profiles. The Pantheon and Kanheri have separate spectral profiles. Hampi and Córdoba have distinct **Survey interior** states.

At Epidaurus choose **Acoustics → Survey comparison → Explore uncalibrated decay**. The three-centre geometry and two scattering treatments cut mean absolute T20 error from 0.214 to 0.113 s for S1 and 0.225 to 0.117 s for S2. Some seats and independent T30 comparisons worsened. See the [methods and limitations](docs/validation/Directional.md), [combined results](docs/validation/ensemble.json) and [new Patras T30 extraction](docs/validation/patras-long.json). Run `npm run verify:risers:summary` or `npm run verify:risers` for a full ray replay. The search found no second verified indoor reverberation series in Rome or Kanheri.

For the separate RC7 method choose **Acoustics → Survey comparison → Compare calibrated decay**. Calibration redistributes the late response using more distant rings of the same published map. It reduced mean absolute T20 error from 0.214 to 0.048 s for S1 and 0.225 to 0.047 s for S2. 64 of 454 readable positions got worse. **Next calibrated outlier** shows the largest residuals. Walking away restores the uncalibrated prediction. The correction performed poorly when transferred to [three independent receiver measurements](docs/validation/Bias.md#independent-balloon-experiment). No additional verified Pantheon or Kanheri reverberation acquisition was found. See the [evidence review](docs/validation/Bias.md) and [numerical results](docs/validation/calibration.json). Run `npm run verify:calibration` to reproduce the study.

The [receiver study](docs/validation/Receivers.md) explains the revised high-order ray estimator, [paired results](docs/validation/local.json), [additional receiver comparison](docs/validation/Arc-protocol.md) and [independent ambient recordings](docs/validation/pantheon-ambient.json). At Epidaurus choose **Acoustics → Survey comparison → Explore the S2 map**. Compare **Adaptive footprint** with **Dense check** or use the outlier buttons. Under **Air & materials** the Pantheon and Kanheri now offer three within-octave spectral assumptions. These changes require no network access. Run `npm run verify:local` and `npm run verify:dense` to reproduce the ray comparisons.

The earlier [three decay tests](docs/validation/Decay.md) include [frequency and seat predictions](docs/validation/decay.json), a comparison with separate June 2011 receiver measurements, and [stereo playback checks](docs/validation/decay-render.json). In Rome or Kanheri choose **Apply decay profile**. At Epidaurus choose **Explore the S2 map** and try **Ray sampling**. The field comparison report shows the two source maps, simulation methods and withheld regions. Rebuild it with `npm run report:survey`. Reproduce the new scores with `npm run verify:decay`.

[RC4](docs/validation/Field.md) and [RC3](docs/validation/Spatial.md) remain available, including the earlier prediction errors. The current results are retrospective. Spatial interpolation of a published map does not establish the accuracy at a new microphone.

![Epidaurus and the offset-source comparison](docs/validation/architecture-spatial.jpg)

![Survey comparison and pre-fire T20 in Notre-Dame](docs/validation/architecture-survey.jpg)

These are idealized studies. York retains a separate research profile. See the [evidence and reuse notes](docs/Architecture.md#evidence-and-reuse) before reusing that profile. The classic desktop drawing workflow still exports its two concept styles. The new family selector and GLB exports live in the browser instrument.

## Original eight studies

Select **Eight studies**, then **From seed** to hear Bach’s Prelude in C major and watch a hall grow. Drag to look around, walk with WASD, or choose a viewpoint. Use H to clear the screen.

![A long aisle of branching supports, lit side windows and a rose at the end of the nave](docs/validation/entry.jpg)

From a source checkout use Node 22.13 or newer and run `npm ci --ignore-scripts`, then `npm run build`. The generated document includes the renderer and a geometry worker, with no CDN or local server. The existing desktop application also has a **Cantus Live** button. Its original drawing and scene workflow remains available independently.

The live instrument models normalized waves, a coupled nine-station structure and field-guided growth. The acoustic return uses a room approximation. It cannot predict structural safety or the measured response of a real hall. The score is a local rendering of a public-domain edition, and the autonomous mode varies the spatial response of that score.

- [User guide and eight studies](docs/Guide.md)
- [Developer guide and reproduction steps](docs/Developer.md)
- [Research dossier and alternatives](docs/research/README.md)
- [Architecture and fidelity](docs/architecture/README.md)
- [Measurements](docs/benchmarks/README.md) and [validation](docs/validation/README.md)
- [Release assessment](docs/Release.md) and [handoff](HANDOFF.md)

## Classic desktop workflow

Cantus turns a local recording into an editable architectural concept. Choose a vaulted or terraced hall and export layered DXF drawings, a Blender scene, an OBJ mesh and shareable JPEGs. Audio processing and rendering run on your computer.

![Two halls generated from the same Bach performance, with a frequency map showing their shared tower position](Comparison.jpg)

The recording drives bay spacing, aisle width, roof height, window divisions and tower placement. The example contains only spectral measurements. Open [the illustrated guide](Guide.html) locally for the architectural precedents and design rules.

## Classic desktop setup

Extract the complete folder somewhere you can write, such as your home directory. Install [Python 3 with Tk](https://www.python.org/downloads/). On Apple Silicon, Windows x64 and Linux x64 use [Blender 5.3](https://www.blender.org/download/). On Intel Macs use the [4.5 LTS x64 build](https://download.blender.org/release/Blender4.5/) tested at 4.5.18. On Ubuntu 26.04 ARM64 run `sudo apt install blender python3-numpy python3-tk xdg-utils`. This version of Blender uses Ubuntu's own Python, even when Cantus runs in a virtual environment. It renders with CPU Cycles and may produce noisier images if the optional denoiser is missing. Run terminal commands from the extracted folder.

| System | Start the classic app | Blender location |
| --- | --- | --- |
| Linux desktop | `sh "./Start Cantus.command"`. On Ubuntu install `python3-tk` and `xdg-utils` if missing. | Put `blender` on PATH or choose the executable in the extracted Blender folder. |
| macOS | Open **Start Cantus.command** in Terminal or run `python3 Cantus.pyw`. | Install **Blender.app** in Applications or your user Applications folder. You can select the app bundle directly. |
| Windows | Double-click **Start Cantus.cmd**. | Use the standard installer or choose `blender.exe`. |

On Linux and macOS, `python3 -m tkinter` should open a small test window. On any platform **Blender settings** selects a custom installation. The CLI also accepts `--blender` and the environment variable `CANTUS_BLENDER`. See the [platform verification record](docs/validation/Platforms.md) for the machines and browsers exercised.

1. Choose a WAV, FLAC or MP3, or leave the built-in example selected. Choose a style and click **Build project**. A dated folder is created under `Projects/` unless you choose another destination. If the app folder is read-only, select a writable destination with **Choose folder**.
2. Open **Blueprint** to view the concept sheet, **3D scene** to work in Blender or **Open image** to view the JPEG. On Linux the app uses `xdg-open` or `gio open`. The project folder also contains all the files.

To regenerate both sample projects, run `python cantus.py --style vault --quality fine --views 3` and `python cantus.py --style terrace --quality fine --views 2`. See [Share.txt](Share.txt) for the comparison caption and alt text. Each new project includes vector drawings in DXF and SVG.

## CLI

```sh
python cantus.py
python cantus.py "C:/Music/recording.wav" --style terrace --bays 9 --scale 1.0 --quality share --views 2 --output "C:/Projects"
python check_project.py "C:/Projects/your-generated-folder"
```

- Styles are vault and terrace. Choose 7 to 12 bays, a uniform scale from 0.5 to 2 and one to three views.
- Draft, share and fine quality produce 1280, 1920 and 2560 pixel wide JPEGs. The viewpoints in order are Exterior, Aerial and Entrance.
- Plan.dxf is a floor plan in millimetres with the entrance at the origin. Blueprint.dxf places several orthographic drawings, a bay schedule and frequency traces in model space. Select millimetres if prompted. Check the 36,000 mm hall length at scale 1.
- Open Cantus.blend in Blender or import Building.obj with its adjacent Building.mtl. The building group names begin with 0. The staged landscape groups begin with 9. The OBJ uses metres and a Y-up exchange convention.
- check_project.py is a local read-back check for this app's DXF subset and project data. It is not a general-purpose CAD checker.
- engine/design.py contains the audio analysis and design rules. engine/geometry.py generates the building. engine/drawings.py lays out the vector drawings. engine/scene.py sets up materials, environment, cameras and renders. engine/build.py orchestrates the exports. cantus.py manages the background worker.

The geometry is for concept studies. Wall and glazing assemblies, joints, clearances, foundations, egress, loads and buildability require separate professional design and review. The scene uses intersecting architectural meshes and display surfaces. It is not a watertight fabrication solid, a BIM model or a construction set.

## Privacy and attribution

Files stay on this computer. The worker reads the selected recording in sections, measures its spectrum and produces silent outputs. A project includes numerical summaries of the recording. The app does not distribute any music. Failed builds may leave diagnostic logs with file paths. Share the rendered JPEGs directly to avoid including project metadata.

The bundled data came from a synthesized piano adaptation of J. S. Bach's Prelude in C major, BWV 846, based on the 1866 Bach-Gesellschaft edition edited by Franz Kroll. The visuals are modern design experiments. See Guide.html for the historical discussion and links.

Python and Tk provide the desktop interface. Blender runs the script in its bundled Python and supplies NumPy, Audaspace, Cycles and Open Image Denoise. The live document bundles the MIT-licensed Three.js renderer and retains its license notice. No hosted models, sample libraries or external fonts are required.

## License

Cantus is released under the [MIT License](LICENSE). Cantus Live and the Mac kit each carry a copy. The components bundled in Cantus Live keep their own licenses, and their notices are inside the document: Three.js, fflate, miniz_oxide and adler2 under the MIT License, and PDF.js under the Apache License 2.0. The Rust ZIP kernel itself is MIT-licensed in [rust/](rust/README.md).

## Development

See [Contributing](CONTRIBUTING.md) for the pinned development environment, automated tests and local Blender checks. Use [Security and privacy](SECURITY.md) for reporting guidance. For publishing a merged release to `cantus.zer0state.com`, follow the [deployment handoff](DEPLOYMENT.md): it lists the exact production command, credential names, read-only live verifier and report-back checklist.
