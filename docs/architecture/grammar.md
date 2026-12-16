# The resonant hall

A visitor enters at eye height on the central axis of a 48 m hall. The paired roots in the first bay frame the rose at the sanctuary. Each of the nine bays has two aisles and two chapel openings. A walk down one aisle, across the nave and back along the other remains possible at every growth stage.

## Form and circulation

The parameterized plan reserves 24 m across the hall and 22 m vertically. Chamber centres sit 48/9 m apart. World +Y is up. The procession moves toward −Z. The field receives `u=(x+12)/24`, `v=−z/48`, `w=y/22`. Each bay starts with two low compound pier bases, chapel foundations and a seed for the sanctuary wheel. The seed sets a gentle axial rhythm in the support spacing and spring-to-crown heights.

The compound pier has six attached shafts. Its broad, lobed footing contracts through a twisted section before separating into several slimmer branches. The transverse arch shares its springing with the adjoining longitudinal arcade. A second pair of supports carries the chapel roof. Neighboring vaults use the same pier position and crown height on their common edge. The crown membranes run from this perimeter to an elliptical glazed oculus. Fine intermediate ribs and short linking ribs give the web depth without filling its windows.

Chapel glazing occupies pointed masonry openings. Three lower lancets and two clerestory lights give each wall a second, smaller scale. The sanctuary wheel has two staggered rings of twelve leaves over faceted glass. A recessed pointed doorway, a glazed upper panel and four flanking pinnacles establish a human scale beneath it. The plan, door, placemaking elements and bounded candidate connections are authored. The acoustic history determines how much material reaches those candidates, whether branches appear, their relative bend and whether adjoining crowns fuse.

| Grammar | Visible change |
| --- | --- |
| Vault | Layered pointed transverse arches, four intermediate rib paths per side and a star of linking ribs |
| Groin | Alternating asymmetric V-shaped blades carry a ruled saddle roof. Opposite corners connect with diagonal tension lines. Raking side lights terminate in a triangulated luminous prism. |
| Fan | Twelve scalloped flutes (eighteen at higher tessellation) rise from a common springing and flare into a fan canopy. Five smaller ribs spread across each aisle and a radial organ-screen fills the sanctuary. |
| Forest | Five attached roots twist around a curving trunk. Six asymmetrically placed boughs fork into a veined leaf canopy. Smaller luminous buds hang on the inside face of each trunk. A layered leaf window occupies the sanctuary. |
| Shell | Lower envelope, wider roof apertures and a smooth quarter-ellipse in section |
| Catenary | Scaled inverted hyperbolic-cosine half arches with a slightly taller ridge |

The catenary profile uses `[cosh(1.6)−cosh(1.6(1−t))]/[cosh(1.6)−1]` as its normalized vertical rise. The other sections use cubic or trigonometric curves. Every profile is an artistic envelope. Connections represent a structural grammar and the separate reduced-order model provides a stress proxy. A detailed structural analysis would require joint geometry, loads, material properties, dimensional calibration and an engineering solver.

## Field-driven development

`Hall.step(features, field, states)` advances one 1/30 s tick. A bay samples its left shoulder, central crown and right shoulder. Energy-gradient direction steers the crown through the X component of the field gradient. Phase steers the shoulder attachment points through a slow moving average of its sine. The flanking sites favor antinode strength, while the crown site favors node strength. This pairing is an explicit deposition rule for the work.

Let `h=.38 coherence + .32 consonance + .30 sustain` and `d=min(1,2.7√rms)`. At each site the normalized potential is

```text
p = .28 √energy + .23 persistence + .22 siteStrength + .17 fieldCoherence + .10 h
```

Each bay stores a local activator A, a delayed inhibitor I and a retained harmonic memory M. Using the neighbor activators from the previous step gives simultaneous diffusion. End bays repeat their own value at the free boundary. All three states stay within [0,1].

```text
A' = .95 d (.30 + .70 max(p)) − .52 A + .42 (Aleft + Aright − 2A) − .13 I
I' = .13 (A − I)
M' = d (.013 + .038 h) (1 − M) − .002 decay (1 − d) M
```

A site's accumulated acoustic dose advances with drive, field strength and the two neighboring activators. Each bay has a seeded threshold so one exposure can bring the strongest sites into the nave while intervening bays remain low. The slowest sites initially accrue 17% of the base accretion rate. A site's filtered signal follows its potential. Branch deposit depends on this signal relative to the strongest current site, its remaining local capacity, harmonic memory and the normalized growth control. The centre branch gains a harmonic term. The side branches gain a stress term. A persistent high-energy field on one side can therefore form a branch that the same sound recorded at an opposite field distribution leaves dormant. A bounded response of `1 − exp(−35 × meanStress)` makes stress on the observed .005–.03 scale perceptible. It expands the material capacity of flanking branches and, with sufficient sustained loading, builds an additional buttress or crossing brace. The stress signal also increases the thickness of the supporting fork. A slow voicing state combines confident pitch register, spectral centroid and the octave-folded interval between the source and index-matched structural mode frequency. Even after a bay reaches its stock limit, this state changes its crown height by up to 1.25 m and reshapes the glazed oculus. Silence holds the last tuning.

Total bay stock is limited by `clamp(.18 + 7.2(max(p) − .10h) + .16h)`. Each lane's local capacity uses its own filtered signal and the competition penalty. Existing material can outlast a newly weakened site. Drive has to stay below .04 for two seconds before silence erodes any stock. Setting decay to zero preserves the form. Retained memory slows erosion, and renewed drive can restart accretion.

| Event | Condition and effect |
| --- | --- |
| seed, accrete, bifurcate, knit, stabilize | Total stock crosses .045, .24, .48, .76 or .97. Geometric components extend progressively between these milestones. |
| branch, prune | A lane crosses .19 upward or .09 downward. The separated thresholds give the attachment hysteresis. |
| fuse, unfuse | Two neighboring central branches and the two bays exceed .31, or a previously fused pair falls below .12. Both sides of the link update together. |
| erosion | Bay stock crosses a formation milestone downward. |

The most recent 256 events retain the rule, bay ID, simulation tick, time and grammar. Formation events carry the measured harmonic coherence, field potential, input fundamental frequency (`frequency`), index-matched structural mode frequency (`modeFrequency`), both in Hz, and stress. Mature crowns record a retune event when the integrated voicing state differs by more than .26 from its last logged value. Fusion events identify the adjoining bay and common strength. The record gives local provenance. Replaying the source sequence is needed to recover events evicted by the history bound.

Every six ticks the hall publishes normalized boundary spheres (two to four per bay) and an effective enclosure. Width and length stay fixed. Effective height rises from a low initial enclosure toward the realized vault height. Density increases with mean bay and branch mass, while openness falls. Open forest and fan canopies have .19 and .09 less effective coverage respectively at maturity. The folded groin roof adds .08. These parameters feed the field and room-acoustic systems. The spheres approximate masonry occupancy and the room dimensions summarize an open developing building.

## Mesh, reproducibility and bounds

`meshHall({bays}, config)` accepts a structured clone of the public bay records. Its five Float32Array streams (`stone`, `trim`, `glass`, `glow`, `dark`) contain XYZ coordinates for independent triangles. The renderer supplies material appearance, normals and two-sided lighting. Material choices can change without regenerating geometry. A worker can transfer the mesh buffers directly. It retains private per-bay chunks and reconstructs a transferred result upon the next call.

Caches quantize growth to .01, branch stock to 1/60, signed bend and voicing to 1/30, branch phase to 1/20 and stress to 1/12. The simulation retains full numeric precision. Per-bay chunks also depend on the next bay's support dimensions so their shared roof edge stays closed. Branch and stage changes can add or remove faces. Interpolate poses only when topology and vertex correspondence are known. The meshes include overlapping architectural pieces and double-sided membranes. Fabrication requires a separate solid-modeling stage.

### Qualification

Run `node --test live/tests/form.test.mjs` from the project root. The nine tests cover formation history, left/right field relocation at equal input RMS, reinforcement by stress, decay, regeneration, deterministic replay, connected routes, finite nondegenerate triangles, transferable arrays, retuning a mature vault at constant stock, and the triangle budget of every grammar at every profile. The silence test advances past several minutes and repeats growth and erosion until the history cap is exercised.

In the fixed rich-field fixture, central bay stock progressed from 0 to .194 at 5 s, .530 at 10 s, .867 at 15 s and 1 at 20 s. Central branch stock reached .137 at 5 s, .670 at 20 s and 1 at 30 s. A field-free stimulus of equal RMS stayed below .45 bay stock and formed no fused crown links. With the bundled source, field and structural modules, Genesis at 9 s spanned .298–.902 stock across its nine bays. At the same time the Cathedral spanned .057–.242. Both reached full bay stock by 40 s. Running the 40 s Cathedral with the structural stress channel zeroed reduced the left branch stock of individual bays by .06–.18 and changed the triangle count from 93,082 to 91,522. The fixture defines a deliberately strong reference signal. Significantly weaker or spatially irregular music can leave open vaults.

The following CPU timings came from Windows, Node 26.13.1, AMD Ryzen AI Max+ 395. After 1,200 rich-field ticks, 24 warmed calls alternated every bay's bend, then repeated the snapshot, then changed the centre bay alone. The table reports median / 95th-percentile milliseconds over the final 20 calls in each group. Measurements include geometry assembly and typed-array allocation. Browser rendering, driver upload and worker transfer are independent costs.

| Profile | All bays changed | Centre bay changed | Same snapshot | Vault / fan triangles |
| --- | --- | --- | --- | --- |
| Interactive | 6.01 / 14.45 | 1.52 / 2.77 | .032 / .048 | 93,298 / 62,052 |
| High | 10.98 / 17.21 | 3.05 / 10.26 | .037 / .054 | 203,062 / 160,018 |
| Cinematic | 14.52 / 21.78 | 4.36 / 8.61 | .045 / .071 | 301,882 / 235,870 |

A worker at up to 7.5 scheduled rebuilds per second accommodates the observed tails without coupling audio timing to mesh generation. Seed, controls, feature stream, field history and simulation tick order determine the result.

## Research and decisions

| Source | Principle and Cantus decision | Cost, verification and limit |
| --- | --- | --- |
| [Iannis Xenakis, *Ruled Surfaces*](https://www.iannis-xenakis.org/en/ruled-surfaces/) | Straight rulings traverse skew boundaries to create a continuous curved surface. The Xenakis chamber interpolates between opposing slanted beams, sampling the resulting saddle into a panel mesh. | Straight cables can be generated with two vertices per centerline. Toggling the style changes the roof silhouette, wall glazing, support network and terminal aperture. |
| [Gaudí, *Architecture of the Sagrada Família*, official booklet](https://sagradafamilia.org/documents/20142/1693659/SF_Booklet_04_20260227_digital_AF.pdf/6887364b-2f83-e9ae-006f-b3d08fba4428) | Compound supports, branching load paths and pierced vaults let solid and light share the same geometry. Cantus uses continuous swept frames and attached shafts to keep each fork readable from below. | A fixed number of radial profiles bounds tessellation. Eye-height and high-tilt review revealed early floating springings and mismatched neighboring profiles. Shared boundaries and growth-relative springings address both. |
| [Victoria and Albert Museum, *The Gothic style – an introduction*](https://www.vam.ac.uk/articles/the-gothic-style-an-introduction) | Ribs divide a vault into webs and transmit its load toward a supporting frame. Cantus connects longitudinal and transverse arches at one pier and derives the membrane edges from those same arches. | Generating each bay locally is inexpensive. Tests check traversability and triangle integrity. Rendering does not establish compressive equilibrium. |
| [A. M. Turing, *The chemical basis of morphogenesis*, 1952](https://doi.org/10.1098/rstb.1952.0012) | Interaction and spatial coupling can differentiate neighboring sites. A local activator diffuses along the nine-bay chain and a slower inhibitor moderates accretion. | Three field samples per bay drive a constant-size update. A fixed-input lateral-field reversal tests sensitivity. Only the activator diffuses, and no Turing instability or biochemical calibration is claimed. |
| [Runions, Lane and Prusinkiewicz, *Modeling trees with a space colonization algorithm*, 2007](https://www.algorithmicbotany.org/papers/colonization.egwnp2007.html) | Spatial competition can shape the direction and extent of branches. Three crown lanes compete for available local field potential. | A bounded number of candidates preserves the reserved walking space. Contrasting left/right inputs change the selected crown. The implementation does not perform particle-based space colonization. |
| [Prusinkiewicz and Lindenmayer, *The Algorithmic Beauty of Plants*, 1990](https://algorithmicbotany.org/papers/abop/abop-fm.pdf) | A developmental state can have a separate geometric interpretation. Persistent stocks and attachments are separate from transient mesh buffers. | The same state can be re-tessellated at any profile without restarting the composition. The implementation uses explicit numeric transition rules. |

The references informed the geometry and simulation design. The release contains original procedural geometry and implementation. No source images, architectural scans, meshes, reference software or paper text are redistributed here.
