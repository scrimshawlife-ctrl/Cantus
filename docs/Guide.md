# A first walk through Cantus

This chapter describes **Eight studies**. Choose that button first in Cantus Live. The [Architecture guide](Architecture.md) covers the new default workspace.

In Eight studies, the initial scene is 40 seconds into *Cathedral of Harmonics*. The hall has grown from the first 1,200 ticks of its score. Start with the device volume low.

## A two-minute tour

1. Press **From seed**. The openings of Bach’s Prelude in C major accumulate at nine sites. Look for low pedestals, forks and connecting ribs. The nine small bars below the title report the amount of material in successive bays. The bay number identifies the most recent recorded event.
2. Select the growth readout to open **Laboratory**. In the pressure view, copper and blue indicate opposite signs. Read from the entrance on the left to the apse on the right. Change the boundary, then choose **Compare boundaries** for a controlled comparison from the first tick. The result reports both mean fields and a difference in lateral bend.
3. Close the panel and walk forward with **W**. The direct source is at the crossing, halfway down the nave. Pass it, turn around with the arrow keys and listen again. **Threshold** opens five viewpoints and step controls. Use **H** to hide the interface and **H** again to restore it.
4. In **Composer**, change the vault form or material. Ceramic, bronze and slate also change mechanical and acoustic coefficients. **Undo** restores the previous control history at the current time. A different seed or fidelity rebuilds the selected history. **From seed** begins a new timeline with the current settings.
5. In **Archive**, choose **Hold snapshot** before switching studies. **Restore** returns to that instant. **Replay** starts at zero and stops at the saved instant. **Session JSON** makes a durable copy. A held snapshot vanishes when you close the tab.

![The field inspector beside the hall](validation/laboratory.jpg)

## Listen and perform

The source button in the upper right opens **Performance**. The internal score is a synthesized adaptation of J. S. Bach’s [Prelude in C major, BWV 846](https://imslp.org/wiki/Prelude_and_Fugue_in_C_major%2C_BWV_846_%28Bach%2C_Johann_Sebastian%29), following the public-domain Bach-Gesellschaft edition edited by Franz Kroll in 1866. Only the historical note sequence is played. The instrument changes tempo, acoustic response and visual expression. The sine source is an isolated test tone.

Choose recordings you own or have permission to use. Confirm permission in Performance, then select a local audio file or **Enable microphone**. The browser may ask separately for microphone access. The mic drives the field silently. Pause stops capture. Files play through the room and are limited to 48 MiB, five minutes and eight channels. Try a short PCM WAV if decoding fails. On a browser that restricts file URLs, use the developer guide’s loopback option. New sources start a new formation.

**Let the hall decay** stops the source and keeps the clock running. Erosion begins after a quiet interval. Set erosion to zero for a persistent sculpture. **Autonomous return** strengthens the spatial coupling and changes the wet return with density. The built-in score can loop until the session limit of 30 minutes. Export before the limit if you want to keep the timeline.

**Connect MIDI controller** requests input access where supported. CC 1 sets reflections, CC 10 adjusts relative phase, CC 11 sets growth and CC 74 sets damping. Changes enter the timeline at most eight times per second. This is a controller interface. It ignores note messages. Disconnect after use. The browser may restrict access to both MIDI and microphone devices.

## The eight studies

Use **Study** or the left and right chevrons. The times below are the initial playheads. Every study can be regenerated from zero. [Exact input parameters and measured comparisons](benchmarks/simulation.json) accompany the release.

| Study | Start | What to try |
|---|---:|---|
| 01 · Chladni Genesis | 0 s | A 247 Hz sine excites one source in the analytic fixed-boundary field. Watch the fan ribs emerge at different times. |
| 02 · Cathedral of Harmonics | 40 s | Reset and compare the first supports with the bay connections after the prelude has developed. |
| 03 · The Resonant Forest | 38 s | Set the viewpoint to Canopy. Look for branching stems and separate veined leaf surfaces. |
| 04 · Xenakis Chamber | 36 s | Alternating supports and ruled surfaces respond to a faster reading of the same Bach score. The title names a geometric precedent. |
| 05 · Silent Architecture | 36 s | Press Play. The score has ended for this study. Inspect the slower loss of stored material after pressure decays. |
| 06 · Living Cathedral | 28 s | Listen over a loop. The room modifies the strength of the next excitation and of the spatial return. |
| 07 · The Instrument You Can Enter | 42 s | Move between Threshold, Crossing and Side chapel. Compare pan and modeled room decay in Laboratory. |
| 08 · Comparative Laboratory | 30 s | Compare reflections and absorption on identical score frames. Change the slice height for a second comparison. |

## Reading the instrument

The controls in **Laboratory** select an analytic reference, a 2D wave, a 3D wave or a wave with approximate support boundaries. The slice normalizes brightness locally. Compare numerical energy values across states. In 2D every slice has the same value. **Structure** displays force, displacement and a strain proxy at the nine positions. Select a mode to see its mathematical shape. Each mode extends across all stations. **Formation history** links a bay to its neighboring connections and recent events. A strong pressure node or antinode can favor different branch types through an artistic rule.

**Guide and settings** offers quality profiles, reduced motion, steady lighting and listening level. Reduced motion also respects the operating system preference. Pause for a still image. Sound levels also depend on the amplifier and headphones. Space toggles playback when focus is on the scene. Tab moves through controls. Enter or Space activates a focused button. Arrows turn while the scene has focus. Escape closes a panel. Home returns to the entrance. Drag to look and scroll to step. No pointer lock is required.

## Save, compare and continue

- **Session JSON** keeps the version, study, original seed and controls, ordered edits, timeline, recent growth events, measured input descriptors and exported structural state. Import rebuilds the hall from the start. No camera path, private file name, microphone samples or decoded recording is embedded. Microphone, spectrum and file sessions therefore replay visually in silence. Measurements may still reveal information about a recording.
- **Pin this hall** holds growth, field energy and room decay in memory while you change the geometry or select another study. **Compare boundaries** instead performs a paired simulation with the same input and a different boundary.
- **Mesh OBJ** exports all generated surface triangles in metres, Y up, divided by material role. It omits the staging floor, light, display-only vibration and simulation logic. This is a concept surface model with intersections and open edges. Avoid using it as a fabrication or load-bearing model.
- **Still PNG** renders the current camera without controls. Output depends on the viewport, with an upper bound of 4,096 × 3,072 and ten million pixels.
- **Classic** users can create a vault or terrace with **Start Cantus.command** on Linux and macOS or **Start Cantus.cmd** on Windows. See [desktop setup](../README.md#classic-desktop-setup). Open that project's **spectrum.csv** in Live’s archive to reinterpret its 120 measured slices. For the original plan, section, CAD drawing and Blender project, keep the classic project together.

A thin system may benefit from Interactive quality and a smaller browser window. With WebGL disabled the application explains the requirement. The classic path can run independently. If a browser loses graphics context, preserve the session from Archive and reload if the driver fails to restore it.
