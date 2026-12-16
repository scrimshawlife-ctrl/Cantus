# ADR 1 · Keep the desktop exporter and add an offline instrument

**Accepted for RC 1, 15 December 2026.**

The earlier application produces editable CAD, Blender and mesh files. Its full draft worker took nearly ten seconds for one example. Re-running that process on every frame would defeat smooth navigation. The new entry point uses WebGL2 and Web Audio in a locally bundled HTML document. The desktop shell launches the document and Live ingests the existing spectrum CSV. The existing design algorithm stays unchanged. Both pipelines support editable Blender output through distinct workflows.

Keep audio timing on Web Audio, formation on fixed ticks and display on the render loop. The model cannot resolve physical frequencies on this grid. The remapping and room surrogate are explicit. The structural response has an analytic reduced reference. See [comparison data](../benchmarks/simulation.json). A tightly bounded mesh worker avoids blocking the score scheduler with a rebuild.

The 1866 Kroll edition of Bach's BWV 846 supplies the score and continuity with the existing example. Autonomous operation feeds the room back into excitation and listening while preserving the score. There is no unrelated generated composition or remote model. No live raw microphone audio is monitored.

Richer volumetric computation, spatial reproduction experiments and unconstrained topology need separate validation. The local branch is reversible. Return to the verified baseline in a clean checkout for the original application. Existing projects and the remote repository were left alone.
