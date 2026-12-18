# Walker clearance and floor support

Run from the repository root with Node 26.13.1.

```sh
node --test live/tests/walker-2030.test.mjs live/tests/walker.test.mjs live/tests/proposals.test.mjs live/tests/room-acoustics.test.mjs
```

Exit 0, 38 passed, 0 skipped. Nine checks are new. The replay uses seed
`0x2030cafe`, the bundled BWV 846 demonstration and four seconds of silence.
The three generated proposals supplied 17 route instances and 5,208 guide
segments. The replay paired 2,193 seeks with matching clock updates and took
2,176 free steps at 1/60, 0.25 and 1 second. Measured minimum obstacle
clearances were 0.650 m for these seeks and 0.280001 m for these free poses.
The replay also checks 512 rotated chords against an independent circle
distance calculation.

## Counterexamples before the fix

* A 50 mm sweep from x = −0.025 to +0.025 crossed a 20 mm void at x = 0.
  Both endpoints were on floors. A circle of radius 0.10 m at the origin
  also admitted that chord at z = 0.3795 despite 0.5 mm of penetration.
* A 2 m override for substep length let a centre travel from x = −1 to +1
  through a segment wall at x = 0. Nonfinite travel could prevent termination.
* The Branching Hall guide crossed open space near its western post and low
  bridge. The new route has four turning points in both directions.
* The second sky court ended 0.60 m above the last Terrace chamber, exceeding
  the 0.55 m step bound. Four 0.15 m risers now reach the original floor.
  The test walks the full 24 m descent and returns to the 3.60 m ridge.

## Scope of the argument

Start on a valid floor with finite, metre-scale geometry, immutable during
each move. For an active convex box, disk or capsule, let d be the signed
distance to its surface at the start and n its outward unit normal. A
supporting line gives a lower bound on distance along displacement v of
`d + t(n · v)` for 0 ≤ t ≤ 1. Its minimum is `d + min(0, n · v)`.
Every committed substep, including a slide, must pass this check against
the swept height range at radius 0.28 m with 0.00001 m tolerance. Rejection
retains the preceding pose, so induction covers the accepted polyline.
Commands requiring over 8,192 substeps are rejected. A conservative normal
can stop a legal move near a corner.

A rectangle contains the chord joining two points inside it. Elsewhere,
polygon edge intersections divide the chord into intervals of fixed interior
membership for simple polygons. Each interval requires a supported centre,
sufficient headroom and compatible elevation. Flat and clamped linear heights
attain extrema at interval endpoints. The floor sampler treats 1 mm seams as
joined and smooths stairs for eye height. The guide checks its segments
before travel and stops at the first unsafe one. Both playback clocks also
check the selected floor at the requested pose.

This argument concerns the circulation model and centre support. It excludes
full foot contact at ledges, malformed geometry, intentional camera jumps,
instant reduced-motion destinations and scenes without any valid floor.
Raw itinerary data remains available for inspection. Only the walker
controller enforces the blocked distance. The 0.55 m guide target is tested
on sampled poses. The hard obstacle bound is the pedestrian radius.
