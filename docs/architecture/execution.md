# Resonant Architecture · RC integration record

## A · Baseline

The owner inventory identified the private [scrimshawlife-ctrl/Cantus](https://github.com/scrimshawlife-ctrl/Cantus) repository. GitHub main and the prior clean local source agreed on [ad2ccec](https://github.com/scrimshawlife-ctrl/Cantus/commit/ad2ccecfe96646b64c5206592849a9f5ba845ba9). The second returned branch, dependabot/pip/numpy-2.5.5 at d8992be2fb9140da5731a22aa5acdd6901e09071, changes development hashes and NumPy version only. GitHub connector searches returned no open issues or pull requests at audit time. No linked repository appeared in the source or ownership inventory. Cantus searches of One Mind Memory and Decisions, Linear and the Zero State project catalog produced no matched project record. These are visibility-limited observations.

README, Guide, Share, SECURITY, CONTRIBUTING, CI, test, launcher and engine sources constitute the prior specification. No separate handoff was tracked. Starting from a local bundle of main preserves history and the prior workspace. The old pipeline analyzes recordings to 120×32 log-frequency cells and maps flux boundaries into 7–12 bays, then emits DXF, SVG, Blender, OBJ and stills. All nine tests passed in 2.408 s under Blender Python with NumPy 2.3.4. Tk initialized at 955×611 with 576 px preview and located Blender 5.3. The CLI draft vault took 9.784 s wall (one sample), with 296 plan entities, 2,802 sheet entities and 40 pier locations verified. See [measured baseline](../validation/baseline.png). There was no playback, navigable application, animated timeline, field solver, audio return, or musical recording to capture. An immutable still serves as the reference.

## B · Contracts and budgets, before integration

Windows, Ryzen AI MAX+ 395, 63.65 GiB visible RAM, GeForce RTX 5060 Ti (16,311 MiB, driver 621.24). Headless Chromium 151 validated ANGLE D3D11 on the NVIDIA GPU. WebGPU was unavailable on the initial blank context. Prefer offline WebGL2, locally bundled Three, typed arrays and an asynchronous mesh worker. Keep the deterministic field on CPU for replay. No package install for a listener. Keep classic geometry unchanged.

Target 60 Hz (16.7 ms) at 1280×720 Interactive. Target one simulation tick under 2 ms, responsive input under 100 ms, geometry display under 350 ms following an eligible growth change, fewer than 100k/230k/500k architectural triangles respectively, and no unbounded memory, event lists, or audio feedback. Render independently. Advance normalized fields and nine coupled stations at 30 Hz. Publish acoustic geometry at ~10 Hz and rebuild geometry on changes in a worker. Audio time is independent. Measurements, including misses, belong in benchmarks.

| Phase / responsibility | Inputs | Deliverable | Integration order |
|---|---|---|---|
| A, B · Astra | repository, examples, measurements | this design and test budget | first |
| C · Chladni, Gauss, Pythagoras, Euclid | normalized excitation | fields, nine mode responses, reference solutions | concurrent |
| C, E · Fourier, Iannis, Helmholtz | public-domain edition, permissioned input, hall | descriptors and bounded spatial graph | concurrent |
| D, F · Gaudí, Turing, Vitruvius | samples and modal state | persistent bays, room, mesh, clearance | concurrent |
| E–I · Astra as Lux, Ariadne, Daedalus | all three contracts | transport, worker, rendering, interaction, archive, exports | after module tests |
| J, K · Argus, Euclid, Astra | integrated artifact | independent critique, tests, release report, local package | last |

Specialist branches rc/fields, rc/audio and rc/form use isolated linked worktrees. Where a child process cannot write the linked directory it hands off an isolated staging tree to the owner for transfer. Only the integration owner changes shared contracts. Coordinates in metres use +Y up and a listener looking toward −Z. Normalize x in [−12,12], −z in [0,48] and y in [0,22]. Sample pressure and displacements are signed, phase uses radians, frequencies use Hz. Other intensities use the unit interval. Every tick consumes the previous hall's boundary mask, advances the field, samples nine forces, advances the structure, then commits the hall. Never feed microphone output back to the device.

Rollback by opening the original main checkout or checking out the recorded baseline in a clean clone. No branch protection changes, publication, deployment or remote merges are part of this run.
