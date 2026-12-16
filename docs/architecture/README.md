# The reciprocal instrument

The classic path decodes audio inside a background Blender process and produces a static, editable concept. Live adds an offline, browser-based instrument and accepts the earlier measurement interchange. Both paths leave user files in place. The [baseline and task record](execution.md) documents how they fit together.

## Clock and data contracts

| Producer | Consumer | Representation and clock |
|---|---|---|
| AudioEngine or scoreFrame | Concert | A feature frame at 30 Hz, including RMS, fundamental and centroid in Hz, pitch confidence, flux, entropy, sustain, consonance, onset, coherence and eight bands. Source-domain score estimates and captured-signal measurements have distinct origins. |
| Concert | Field | One control snapshot plus excitation per tick. The previous room's bounded feedback scales RMS and redistributes band emphasis. Unexcited frames stay unexcited. |
| Field | Structure | Nine signed pressure samples from the current field plus a small alternating onset force. Two wave substeps per tick in numerical levels. |
| Field and Structure | Hall | Left, centre and right field samples per bay, nine structural displacements, modal frequencies and stress proxies. |
| Hall | Field and AudioEngine | Up to 36 normalized scatterer descriptors, effective height, enclosure, feedback, material and listener location. The mask refresh is staggered at five updates per second. |
| Hall | Mesh worker | Nine persistent bay objects plus geometry controls. Submit about every four ticks, coalescing pending jobs. A newer study invalidates results from old jobs. |
| Worker | WebGL | Transferable, nonindexed float triplets in metres. Each three vertices form a triangle. Cache unchanged bay geometry with its adjacent boundary. Replace changed buffers and release old GPU allocations. |
| Listener | Web Audio and WebGL | Metres and yaw in radians, +Y up, forward −Z. The camera also includes pitch. Audio parameters smooth toward targets about eleven times a second. |
| User | Concert and Archive | Timestamped control edits, initial parameters and source identity. The event ring keeps 256 formation transitions. Tick cap 54,000, control-edit cap 2,000. |

Web Audio schedules score voices ahead of the display. A file uses sample-indexed windows. Microphone capture reads the newest time-domain sample buffer when the display services a tick. During a stall, several microphone ticks can share that window. This makes a recorded descriptor stream reproducible while the live capture depends partly on browser cadence. Hidden tabs stop. A frame can catch up by at most 16 ticks. Changing a grid or boundary reinitializes the field while keeping architectural memory. Changing profile or seed reconstructs the experiment.

## Morphogenesis and return

The [formation specification](grammar.md) gives the construction details. At each tick, the previous room feedback is low-pass filtered with coefficient .035. The coupling knob times this value is multiplied by .16 in ordinary operation or .33 in autonomous operation. The result adds a bounded fraction of the current level to itself. Band i receives the factor 1 + amount × cos(1.37 i + 3.2 response). The absolute ceiling is one. The acoustic return never supplies microphone samples or an independently audible oscillator to the field.

Structural force at station i is the clipped sum of .84 times signed pressure and .16 times a polarity-alternating onset. The reduced structure supplies modal response and a dimensionless reinforcement cue. Flanks use an antinode score and the crown a node score. A slow inhibitor, dose threshold, support utility, phase, gradient and harmonic memory persist across ticks. The 40-second comparison isolates structural feedback by zeroing only the stress channel while preserving the mode frequencies.

Listener acoustics use six first-order images and four bounded late returns. The current global roof height blends 60:40 with the interpolated local crown height. Across the support line a three-metre lateral transition lowers the effective ceiling by up to 47%, raises the density term and reduces openness. Elevated branches have elevated obstruction boxes. This proxy makes side galleries audibly distinct without tracing a new impulse response for each triangle. Room dimensions, source coordinates, formulas and assumptions are in [audio research](../research/audio.md).

## Simulation fidelity

| Capability | Classification | Interpretation |
|---|---|---|
| Box modes, manufactured stencil modes, damped chain step | Physically validated within the mathematical reference only | Analytic residuals and convergence tests verify those equations. No physical building was measured. |
| Numerical field levels 2 and 3 | Physically approximated | Linear propagation, two substeps at 60 Hz and a reduced speed of 24 m/s. Analytic modes also contribute. Cannot propagate full-band audio at this grid spacing. |
| Level 4 scattering and occlusion | Experimental | Dilated support masks, reduced solid boundaries and boxes. No validated diffraction or acoustic impedance at individual surfaces. |
| Coupled modal response | Physically approximated | A grounded chain with material-dependent proportional damping. Its normal modes extend across all nine positions. Using the same index for a mode and a bay in growth is a design choice. |
| Reverberation, pan, path delays and tone | Physically approximated | Direct and first-order sound uses 343 m/s. A room-statistics target controls a separate artificial tail. No HRTF, measured IR or ambisonic decoder. |
| Descriptor transfer, stress proxy and branching | Physically inspired | Frequencies are remapped. Reinforcement and material scores have no engineering units. |
| Vault grammar, light, surface response, autonomous coupling | Artistic mapping | Authored route graph and bounded branching candidates accept persistent field-driven growth. The system makes no claim that particles or masonry universally gather at pressure nodes. |

## Image and sound design

The nave preserves the warm/cool contrast, rose and elongated procession of the original Cantus. A low viewing height lets the bases establish scale. The window or portal anchors orientation. Ceramic uses warm chalk and bronze trim, the forest uses patinated metal, and slate pulls the stone toward blue. Their structural and room coefficients change with the palette. The floor is a nonstructural mirror pass with anisotropic procedural roughness. Faceted normals, depth-based contact darkening, a directional wash, restrained light integration along camera rays and atmospheric depth are approximations. Flat panes emit apparent light. This is a custom display-referred shader, without a measured reflectance model or path-traced global illumination. The Blender sample uses a separate Cycles lighting setup.

The three field resolutions are 13×13×9, 19×19×13 and 27×27×19. The corresponding primary arch samples are 8, 13 and 18. At interactive quality a slow display can reduce internal resolution without changing the recorded simulation. GPU pixels, audio device timing and encoder output can differ between machines. The deterministic contract concerns the same build, numerical runtime, ordered control history, features and fixed ticks.
