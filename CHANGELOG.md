# Cantus release notes

## 2.0.0-rc.13 · 21 December 2026

### Living Cymatics Lab (Ancient Sites, Cathedrals & Generated Halls)
- **Cymatics Engine (`live/maker/cymatics-engine.mjs`):** Added pure-JS **Rectangular Chladni** eigenmodes ($W_{\text{rect}}$ with analytical gradients and anti-degeneracy) and **Polar Bessel** radial dome/rose eigenmodes ($J_m(\alpha_{m,k} r)\cos(m\theta)$ via Miller backward recurrence and Hankel asymptotics; max boundary zero error $2.31 \times 10^{-6}$ across 45 tabulated zeros).
- **7 Ancient Site & Cathedral Presets:** One-click demonstrations for *Pantheon Oculus Radial* (`rome`, Polar `m=0, k=3`, `110 Hz`), *Gothic Rose & Crossing* (`paris`, Polar `m=6, k=2`, `220 Hz`), *Hagia Sophia Dome* (`istanbul`), *Córdoba Hypostyle Grid* (`cordoba`), *Epidaurus Acoustic Filter* (`epidaurus`), *Karnak Hypostyle Hall* (`karnak`), and *Cymatic Hall Study* (`cymatic-hall`), with optional jump-to-site switching.
- **GPU Cymatic Sand, Stone Relief & Faraday Water (`live/maker/cymatic-sand.mjs`, `surface-fields.mjs`, `water-surface.mjs`):** Added render-only single-draw-call instanced floor sand (`6,000` / `14,000` / `22,000` grains migrating toward standing-wave nodes while respecting water basins, walls, and `reducedMotion`), world-mapped TSL stone nodal relief & gilded nodal ridges, architectural pier/wall **Nodal Alignment Overlay** with live `%` alignment telemetry, and **Faraday standing-wave caustics** in reflecting pools.
- **Interactive Cymatics Lab Drawer:** Added dedicated **Cymatics** HUD drawer with `60–880 Hz` frequency sweep, `(m, n)` mode steppers, music-sync lock, manual click-free Web Audio pure-tone audition synth, and live `plateInfluence` architectural carving.

### First-Class 3D Print Studio
- **Carved Watertight Openings & Wall Enforcement (`live/maker/exchange/study-model.mjs`):** Replaced raw uncarved wall boxes with axis-aligned watertight opening subtraction for doorways, colonnade bays, windows, and clerestories while clamping piers, sills, and lintels to printer minimum wall thickness (`>= 1.2 mm` FDM / `>= 0.8 mm` SLA).
- **Snap-Fit Roof Pins & Tactile Cymatic Relief:** Added watertight 8-sided tapered registration pins on the body and `0.35 mm`-clearance locating collars on the lift-off roof underside, optional embossed `0.75 mm` watertight Chladni/Bessel floor relief, and standalone `120 mm` museum-grade **Cymatic Resonance Plaques** (`buildCymaticPlateModel`, circular polar & rectangular Chladni).
- **Printer Build-Plate Presets & Direct Multi-Format Downloads:** Added **3D Print Studio** HUD drawer with Bambu Lab X1/P1/A1 (`256×256`), Prusa MK4 (`250×210`), Bambu A1 Mini (`180×180`), and Resin SLA (`192×120`) **Auto-Fit** preflight (`W×D×H mm`, carved openings, manifold `cm³`, estimated filament grams) and one-click downloads for `.3MF`, Binary `.STL` (Body, Lift-Off Roof, or Single-Piece Unified), Wavefront `.OBJ` (mm), Laser-Cut `.SVG` (600×300 mm), and Cymatic Plaque `.STL`/`.3MF`.

### 3-Phase WebGPU Visual & Rendering Fidelity Overhaul
- **Procedural TSL PBR & Post-Processing (`live/maker/materials.mjs`, `studio-light.mjs`):** Added triplanar limestone veining, Sobel micro-normal maps, mortar cavity roughness, timber grain & bronze sheen, MRT WebGPU pass with albedo-corrected SSGI, screen-space reflections (SSR), contact shadows, half-res architectural bloom, and strict-CSP FXAA.
- **Physical Daylight, CSM & Spatial Radiosity (`live/maker/daylight.mjs`, `csm-shadows.mjs`, `hybrid-light.mjs`):** Upgraded default Morning Sun to Nishita physical sky (`AgXToneMapping`), added **Golden Hour** and **Twilight** (with warm architectural wash lights), 3-cascade CSM shadows, and 3×3 spatial sub-patch GI/radiosity with soft water/stone color bleed.
- **Procedural WGSL Path Tracer & Denoiser (`live/maker/path-tracer.mjs`):** Added 8-storage-buffer-compliant compute BVH path tracer with 32-portal skylight MIS, procedural limestone/timber/bronze shading, 3-pass edge-stopping À-Trous denoiser, and **Refine on Idle** progressive viewport convergence.
- **Beveled Craft & Instanced Foliage (`live/maker/craft.mjs`, `foliage-instanced.mjs`):** Added chamfered ashlar reveals, recessed bronze glazing mullions, sealed shadow-gap plinth corners, and 1-draw-call botanical courtyard foliage (`InstancedMesh`) with gentle wind sway.

### Post-RC12 Architectural, Acoustic & OpenBIM Foundations (PRs #23–#35)
- Added **Adaptive Grammar** topology-first spatial compiler ([PR #31](https://github.com/scrimshawlife-ctrl/Cantus/pull/31)), unified walkable **Cymatic Hall & 12 Adapted Precedents** ([PR #29](https://github.com/scrimshawlife-ctrl/Cantus/pull/29)), Chew's **Spiral Array** & audio **HPSS** ([PR #28](https://github.com/scrimshawlife-ctrl/Cantus/pull/28)), native **MIDI & ABC** parsers, **Clap Here** / **Audition This Bay**, and single-viewport **Ghost Trace** comparison ([PR #26](https://github.com/scrimshawlife-ctrl/Cantus/pull/26)), targeted OMR upgrades ([PR #25](https://github.com/scrimshawlife-ctrl/Cantus/pull/25)), **UTD/Maekawa** diffraction, **FOA binaural Ambisonics**, **ART** surface solver & inverse acoustic tuning ([PR #30](https://github.com/scrimshawlife-ctrl/Cantus/pull/30)), WebGPU patch radiosity & shoreline caustics ([PR #32](https://github.com/scrimshawlife-ctrl/Cantus/pull/32)), **OpenBIM IFC 4.3**, physical study models & ARIA narration ([PR #33](https://github.com/scrimshawlife-ctrl/Cantus/pull/33)), **Nishita Solar Clock** & **DF% Daylight Audit** ([PR #34](https://github.com/scrimshawlife-ctrl/Cantus/pull/34)), and the **Hallmark** monograph landing redesign ([PR #35](https://github.com/scrimshawlife-ctrl/Cantus/pull/35)).
- Verification: `369 / 369` Node tests passing (`1` platform skip), `tsc --noEmit` 0 errors, `check-design.mjs` `0` critical/major/minor, Chromium Dawn WebGPU `0` uncaptured errors, single-file offline `Cantus Live.html` at `5.87 MB` (within the `6.00 MB` CI budget).

## 2.0.0-rc.12 · 18 December 2026

- Added ZERØ STATE branding, portfolio and contact links to the homepage and error page ([PR #22](https://github.com/scrimshawlife-ctrl/Cantus/pull/22)).
- Included the same-tab navigation and editor preservation fixes from [PR #19](https://github.com/scrimshawlife-ctrl/Cantus/pull/19) and [production browser checks](docs/production-smoke.md) from [PR #20](https://github.com/scrimshawlife-ctrl/Cantus/pull/20).
- Reduced lighting and shadow costs for walkthroughs on Apple Software Renderer and added checks for rendered camera views in [PR #21](https://github.com/scrimshawlife-ctrl/Cantus/pull/21).
- The renderer update changes the offline HTML and Mac ZIP checksums. The project format remains compatible with build `1f9f922`.

## 2.0.0-rc.11

See the [architecture release handoff](docs/handoff/RC11-RELEASE-HANDOFF.md) for the walkable architecture release and its validation results.
