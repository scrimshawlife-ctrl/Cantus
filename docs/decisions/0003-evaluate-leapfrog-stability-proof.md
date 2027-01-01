# ADR 3 · Evaluate a leapfrog stability proof for the wave reference

**Proposed, 1 January 2027.**

This is a research lead, not a decision. The paper arXiv:2612.47179 by Jan Wouter Smits, dated 29 December 2026, is about finite-difference simulation of sound in rooms. It claims a proof that a two-step leapfrog scheme that is stable in free space is also stable on any staircased domain, provided that its stencil coefficients are non-negative and its boundaries use one-sided closures. The result covers rigid walls and passive, frequency-dependent impedance walls integrated with the trapezoidal rule. Earlier proven limits for the face-centred cubic and common interpolated schemes were 18 to 24 percent lower. The paper also shows that stability can be lost with centred closures or negative coefficients. The proof and its numerical examples are the author's and have not been checked here.

The part of this repository it concerns is `live/atlas/wave.mjs`, a frozen low-frequency reference. It runs a pressure leapfrog on a cubic grid with the seven-point stencil, closes cut links on both sides, and applies wall absorption through a damping term centred in time. Its Courant number is 0.52. The paper lists 0.5773 as the free-space limit for this standard scheme. On a first reading the code seems to meet the conditions, but nobody has checked that line by line.

The paper also says that the standard scheme was already proven stable up to its free-space limit by earlier work. For the code as it stands, the new proof therefore adds confidence and a better citation, not a larger time step. It would matter more if the reference moved to an interpolated or face-centred cubic stencil.

`live/fields.mjs` is a different solver. It has a restoring term, link weights that vary with geometry and a mask that can move during a run. The paper's abstract does not cover those, and this record does not claim that it does. The bound in `docs/validation/fields.md` stays the basis for that solver.

The proposal is to evaluate the proof as the written stability argument for `live/atlas/wave.mjs`, and to note which of its conditions the code meets. The Courant number, the frozen reference and the golden files in `docs/validation` and `docs/benchmarks` stay unchanged. No code, pin or dependency changes with this record.

The expected benefit is a stability argument that holds for any room shape, in place of trust in a margin. The risk is citing a new preprint for a case it does not cover, for example if the wall term differs from the paper's impedance model or if a cut link is closed on one side only.

Before accepting this, check or measure the following: each condition of the theorem against the update and boundary code; the largest eigenvalue of the discrete operator for several awkward rooms, next to the free-space limit; the energy of long runs with rigid and absorbing walls at 0.52 and just below 0.5773, in a scratch copy; and whether the paper has been reviewed or corrected since.

Sources: [arXiv:2612.47179](https://arxiv.org/abs/2612.47179). One Mind id `m-d104074ea3589812`.
