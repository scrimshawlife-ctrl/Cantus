# Cantus · Polyphonic Strata

The opening plate shows how register can shape a building. A low voice anchors the plinth, a middle voice changes the arcade and a high voice changes the lantern. The diagram is conceptual. In Inspect, percentages appear only when the analysis identifies overlapping, labelled voices.

## Color and type

The declarations in [live/style.css](live/style.css) feed both the local app and the static page at package time. Atlas, Create, score review and the walkable experience inherit the same variables. Use surface borders to separate panels. Keep the model visible without applying blur to the scene.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0c1517` | Canvas surround and page |
| `--surface-raised` | `#121d20` | Drawer, transport and dialog |
| `--surface-elevated` | `#17262a` | Inputs and nested tools |
| `--paper` | `#faf7ec` | Reading text and limestone |
| `--muted` | `#c0cac8` | Instructions and secondary values |
| `--ink` | `#0e1719` | Type on pale accents |
| `--gold` | `#f3d39a` | Primary action, active mode and time |
| `--teal` | `#1d6b62` | Emphasized fill under pale type |
| `--teal-hi` | `#9bd7c7` | Focus, measurements and selection |
| `--line` | `#f0e8d433` | Dividers |

Use Georgia for architectural titles, system sans for controls and tabular numerals for time, measurements and checksums. Reserve monospace for scale annotations and machine-readable values. The hero has one filled action. The alternate example is a text link. Keep assets local and reserve their dimensions before paint.

## Opening a building

1. **Create a hall** opens the source chooser. The preview, plate settings and drawings remain available for review. **Walk** enters the proposal.
2. Drop a score, scan, recording or project on the live canvas to enter directly. Show feedback before parsing. A failed read retains the earlier design. Choose **Create** and **Review detected notes** to examine uncertain staves and notes. Marker shapes and labels distinguish an unchecked reading from a selection.
3. In the hall, drag to look, walk with WASD or the touch pad, and press **H** for quiet view. **Esc** restores controls. Use **Move** to return or undo. **Library** returns to the surveyed buildings.
4. Select a bay or drag the time slider to move the listener. **Sync here** finds the nearest point on the tour and seeks to its first arrival. **Follow the Piece** uses the playback clock. Moving manually interrupts the guide.
5. **Sound** chooses an audition. A local recording stays in memory and must be reopened after restoring a project. Score imports drive geometry and start with a test impulse selected. The optional reference is Bach's BWV 846 from the 1866 Kroll edition. Playback always requires a user action.
6. **Light** shows the graphics backend, overlays and still export. **Save ZIP** exports the model and drawings. Surface flux, relief and room figures are estimates. Do not use them for construction or structural decisions.

## Interaction checks

Keep controls reachable with a visible focus ring. Use 44 CSS pixel touch targets where space permits. Preserve slider focus, plan updates and drawer scroll position as the listener moves. Respect reduced motion and retain a touch route out of quiet view. Test at 320, 390, 768 and 1440 CSS pixels and at native 200% browser zoom.

Run `node live/check-design.mjs` for the thirteen source checks derived from the brief. Use `node live/verify-2030.mjs` after packaging and `node live/tests/controls-2030.mjs` after the QA build. Inspect the captures in [artifacts/cantus-2030](artifacts/cantus-2030). The automated checks cover named surfaces and states. Manual review is still appropriate for screen readers and physical devices.
