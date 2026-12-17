# Cantus Evolution — Buildable Architectural Design Specification (`cantus/architecture/2`)

**Status:** Wave 0 Canonical Contract (`rc11-returning-court`)  
**Owner:** `@studio` (Principal Architectural Designer & Precedent Researcher)  
**Aligned With:** `@listen` (`cantus-analysis-1` in `live/maker/analysis.mjs`), `@integrate` (`cantus/architecture/2` in `live/maker/schema.mjs`)  
**Consumers:** `@form`, `@craft`, `@walk`, `@light`, `@room`, `@exchange`, `@integrate`, `@verify`

---

## 0. Top Board Questions & Architectural Mandate

Every architectural, geometric, lighting, acoustic, and export decision in this specification must pass five non-negotiable tests:

1. **Plain-Plaster Test:** *Would we keep this plan and section if every material were plain plaster?*  
   Yes. Massing, wall thickness (`≥ 0.45 m` bearing masonry, `≥ 0.30 m` partitions), reveal depth (`0.65 m` court apertures, `0.90 m` return screen), section compression-and-release (`2.65 m` beam into `11.50 m` asymmetric lantern), split circulation around a solid core, and carved terrace earth cuts carry the architecture before any surface material is applied. A diagnostic `plain_plaster` override renders the exact same geometry in uniform matte plaster (`#E6E0D5`, roughness `0.88`) to audit pure spatial form.
2. **Musical Causality & Generalization Test:** *Which spatial decision came from this recording, and what would differ with another performance or a reordered passage?*  
   Zero composer- or piece-specific hardcoding is permitted. Every Returning Court, Branching Hall, and Excavated Terrace dimension is driven by general rules reading `MusicalAnalysis` (`cantus-analysis-1`) and parameterized by an editable `Recipe`, with explicit per-rule off-switches, `sourceInfluence` (`0..1`), `plateInfluence` (`0..1`), confidence scores, and element-level `provenance[]`. Reordering `A-B-A` to `A-A-B` opens the terminal loop; removing an energy peak removes the lantern; shifting an onset timing within a bay moves its clerestory/aperture datum by `≥ 0.25 m`; setting `sourceInfluence = 0` yields an identical neutral baseline across any inputs.
3. **Bodily Response Test:** *Where does a visitor slow down, look up, choose a direction, hear around a corner, or turn back? What physical condition invites each response?*  
   Every beat uses concrete physical geometry at `1.60 m` eye height: bronze-to-stone threshold seams and narrow light cuts slow arrival; `0.65 m` deep paired reveals create oblique corner parallax; a solid room splits circulation into low shaded vs. tall bright branches with a transverse through-cut; a `2.65 m` drop beam and `1.20 m` baffle pier show sunlit stone before revealing the `11.50 m` sky source; a sealed reveal paired with a `0.95 m` stone bench recess invites pause; a `0.90 m` screen with a low horizontal cut (`Y = 0.65..1.85 m`) frames the reverse face of the entry bronze threshold `6.0 m` away.
4. **Ordinary Corner & Reverse-Walk Test:** *Can I leave the guided route, stand in an ordinary corner, look behind me and still believe in this place?*  
   All four exterior elevations, perimeter plinths, roof copings, rainwater scuppers, drainage trenches, back/service doors, and distant horizon berms are fully modeled. No open paper-thin walls, no back-face voids, no teleport-only dead ends. Every proposal includes a real alternate exit and continuous return loop so walking the entire building in reverse works cleanly.
5. **Single-Source-of-Truth Test:** *Is this the exact building I can edit, hear, download, reopen and inspect in Blender or CAD?*  
   One immutable `BuildingModel` (`cantus/architecture/2`) in a single coordinate frame supplies WebGL render meshes, walkable floor/obstacle collision, multi-cell/polygon acoustics, camera poses, schedules, SVG/DXF drawings, GLB export, and Blender inspection. Creator and Walkable World operate on the exact same generated revision.

---

## 1. Canonical Semantic Building Model (`BuildingModel` / `cantus/architecture/2`)

### 1.1 Coordinate System & Single Shared Transform

- **Length unit:** Metres (`m`). CAD/DXF exports convert coordinates by `× 1000` (`$INSUNITS = 4`, `$MEASUREMENT = 1`).
- **Handedness & axes:** Right-handed Cartesian:
  - `+X` = **East**
  - `+Y` = **Up** (`Y = 0.000 m` = primary interior finished floor datum, FFL)
  - `-Z` = **North** (`+Z` = **South**)
- **Camera convention (matching `live/atlas/view.mjs`):**
  - Rotation order `'YXZ'`, `yaw = 0` faces `-Z` (North), `yaw = -π/2` faces `+X` (East), `yaw = +π/2` faces `-X` (West), `yaw = π` faces `+Z` (South); positive `pitch` tilts upward (`+Y`).
  - Default human eye height: `1.60 m` above local walkable floor `ground(x, z)`.
- **Zero-divergence rule:** Render meshes (`buffers`), collision floors/obstacles (`circulation`), acoustic cells/portals/polygons (`acoustics`), camera poses (`cameras[]`), schedules (`members[]`, `elements[]`, `openings[]`, `joints[]`), SVG/DXF cuts, and GLB binary exports MUST all read directly from the exact world-space coordinates in `BuildingModel`.

### 1.2 Project Envelope (`cantus/architecture/2`, aligned with `@integrate`)

```json
{
  "schema": "cantus/architecture/2",
  "revisionId": "sha256-hex-over-recipe-analysis-plate-model",
  "parentRevisionId": null,
  "requestId": "optional-async-correlation-token",
  "units": {
    "length": "m",
    "axes": { "east": "+X", "up": "+Y", "north": "-Z" },
    "handedness": "right"
  },
  "recipe": {
    "proposalId": "returning-court",
    "rules": {
      "topology": true,
      "phrasing": true,
      "motifs": true,
      "register": true,
      "rhythm": true,
      "tonal": true,
      "energy": true,
      "timbre": true,
      "plateInfluence": 0.0,
      "sourceInfluence": 1.0
    },
    "parameters": {
      "span": 36.0,
      "bays": 32,
      "target": "quiet",
      "eyeHeight": 1.6,
      "sunAzimuthDeg": 102,
      "sunAltitudeDeg": 32,
      "materialMode": "architectural"
    },
    "curatorOverrides": [],
    "sectionEdits": []
  },
  "analysis": { "schema": "cantus-analysis-1" },
  "plate": null,
  "model": { "...BuildingModel..." },
  "pose": { "x": -9.0, "y": 1.6, "z": 16.8, "yaw": 0.0, "pitch": -0.05, "lens": "walk" },
  "provenance": {
    "restoredFrom": null,
    "partial": false,
    "missing": [],
    "notes": []
  }
}
```

- `recipe.proposalId`: `'returning-court' | 'branching-hall' | 'excavated-terrace' | 'cymatic-hall'` (legacy `'hall'` migrates to `'cymatic-hall'`) or any of the 12 historical precedent IDs.
- `recipe.parameters.materialMode`: `'architectural'` (default limestone/timber/bronze/glazing palette) or `'plain-plaster'` (diagnostic clay/plaster override for Top Board Question #1; geometry unchanged).
- `recipe.curatorOverrides[]`: `{ id, targetId, property, value, reason, removable: true, enabled: true }` — always explicitly flagged and removable without mutating rule definitions.
- `recipe.sectionEdits[]`: `{ id, op: 'split'|'join'|'rename'|'lock'|'reject', sectionId, payload, enabled: true }` — forwarded to `applySectionEdits` in `live/maker/analysis.mjs`.

### 1.3 `BuildingModel` Semantic Schema (Pre-Tessellation)

Every structural and spatial entity receives a stable deterministic semantic ID **before** tessellation so drawings, schedules, Blender named meshes, acoustics, hover inspection, and provenance all address the same object:

```ts
interface BuildingModel {
  schema: 'cantus/architecture/2';
  revisionId: string;
  proposalId: string;
  title: string;
  units: { length: 'm'; axes: { east: '+X'; up: '+Y'; north: '-Z' }; handedness: 'right' };
  bounds: { low: [number, number, number]; high: [number, number, number]; size: [number, number, number] };
  site: {
    extent: [number, number, number, number]; // [xMin, xMax, zMin, zMax] in metres
    compassNorth: [0, 0, -1];
    sun: { azimuthDeg: number; altitudeDeg: number; direction: [number, number, number] };
    groundProfile: { kind: 'plinth-level' | 'sloped-terrace'; datumY: number; slopeAxis?: 'Z'|'X'; minY: number; maxY: number };
    perimeterDrainage: Array<{ id: string; box: Box3D; material: string }>;
    horizonFeatures: Array<{ id: string; kind: 'berm'|'garden-wall'|'tree'|'service-edge'; box: Box3D; material: string }>;
  };

  rooms: Array<{
    id: string;                 // e.g. "rm-entry-vestibule", "rm-lantern"
    name: string;
    beat?: string;              // e.g. "01-entry" .. "06-return"
    kind: 'interior' | 'covered-exterior' | 'open-court' | 'service' | 'terrace';
    polygonXZ: Array<[number, number]>;
    floorY: number;
    ceilingY: number;           // nominal clear height; null if open sky
    clearVolumeM3: number;
    sectionIds: string[];       // MusicalAnalysis section IDs mapped here
    groupRange?: [number, number];
  }>;

  elements: Array<{
    id: string;                 // e.g. "el-wall-s-outer-01", "el-pier-lantern-baffle"
    roomId: string;             // owning room or "site"
    kind: 'wall' | 'pier' | 'beam' | 'slab' | 'roof' | 'lantern' | 'screen' | 'stair' | 'ramp' | 'sill' | 'handrail' | 'gutter' | 'glazing' | 'bench' | 'truss' | 'retaining-wall' | 'earth-mass';
    material: MaterialId;
    solid: {                    // exact parametric solid before tessellation
      shape: 'box' | 'prism' | 'wedge' | 'cylinder' | 'extruded-poly';
      origin: [number, number, number]; // centre-bottom or local datum
      size?: [number, number, number];  // [dx, dy, dz] >= 1e-3 for solid elements
      rotationY?: number;
      points?: Array<[number, number, number]>;
      thickness?: number;
      slopeY?: [number, number];        // optional roof/ramp slope
    };
    structuralRole: 'primary-bearing' | 'secondary' | 'enclosure' | 'finish' | 'site';
    acousticRole: 'wall' | 'floor' | 'roof' | 'column' | 'door' | 'beam' | 'riser' | 'screen' | 'none';
    collision: boolean;         // true if blocks pedestrian cylinder (r = 0.24 m, y in [floor+0.12, floor+1.95])
    openFraction?: number;      // 0..1 for acoustic screens / louver walls
  }>;

  openings: Array<{
    id: string;                 // e.g. "op-bay-04-a", "op-bay-33-b-sealed", "op-return-cut"
    hostElementId: string;      // must reference an existing elements[].id
    kind: 'paired-aperture' | 'single-aperture' | 'doorway' | 'clerestory' | 'sealed-reveal' | 'sky-cut' | 'through-cut' | 'return-cut' | 'acoustic-screen';
    bayIndex?: number;
    pairSlot?: 'a' | 'b' | null;
    sealed: boolean;            // true for recurrence-break stone infill (recessed reveal preserved)
    center: [number, number, number];
    width: number;              // clear opening width (m)
    height: number;             // clear opening height (m)
    sillY: number;              // elevation of sill above datum (m)
    revealDepth: number;        // masonry jamb depth (m), >= 0.45 m for exterior stone openings
    normal: [number, number, number];
    glazed: boolean;
    glazingInset?: number;      // setback from outer face (m), >= 0.18 m
    connectsRooms: [string, string]; // [roomA, roomB | "exterior" | "court"]
  }>;

  joints: Array<{
    id: string;                 // e.g. "jt-entry-threshold", "jt-pier-seat-04"
    code: 'J-01' | 'J-02' | 'J-03' | 'J-04' | 'J-05' | 'J-06' | 'J-07' | 'J-08';
    name: string;
    elementIds: string[];       // >= 1 existing element IDs joined here
    position: [number, number, number];
    orientation: [number, number, number];
    materials: [MaterialId, MaterialId];
    dimensionsMm: Record<string, number>;
  }>;

  circulation: {
    eyeHeight: 1.60;
    capsuleRadius: 0.24;
    minClearWidth: 0.90;        // target >= 1.50 m primary, >= 0.90 m minimum
    minHeadroom: 2.10;          // target >= 2.55 m primary, >= 2.10 m minimum
    floors: Array<{
      id: string;
      roomId: string;
      polygonXZ: Array<[number, number]>;
      elevationFn: { kind: 'flat'; y: number } | { kind: 'ramp'; x0: number; z0: number; y0: number; x1: number; z1: number; y1: number } | { kind: 'stepped'; x0: number; z0: number; y0: number; x1: number; z1: number; y1: number; risers: number };
      walkable: boolean;
      exterior: boolean;
    }>;
    obstacles: Array<
      | { id: string; elementId: string; kind: 'box'; x: number; z: number; w: number; d: number; yMin: number; yMax: number }
      | { id: string; elementId: string; kind: 'circle'; x: number; z: number; r: number; yMin: number; yMax: number }
      | { id: string; elementId: string; kind: 'segment'; a: [number, number]; b: [number, number]; r: number; yMin: number; yMax: number }
    >;
    routes: Array<{
      id: string;               // "route-primary", "route-north-dark", "route-north-bright", "route-exit-return", "route-reverse"
      kind: 'primary' | 'branch' | 'alternate-exit' | 'reverse';
      name: string;
      totalLengthM: number;
      waypointIds: string[];
    }>;
    waypoints: Array<{
      id: string;
      routeId: string;
      name: string;
      beat?: string;
      sMetres: number;          // cumulative distance along route
      timeSec?: number;         // mapped musical timestamp (null if neutral)
      x: number;
      y: number;                // floorY + 1.60
      z: number;
      yaw: number;
      pitch: number;
      roomId: string;
    }>;
  };

  sightlines: Array<{
    id: string;                 // e.g. "SL-01-ENTRY-CUT", "SL-06-RETURN-BRONZE"
    name: string;
    from: [number, number, number];
    to: [number, number, number];
    fromRoomId: string;
    targetElementId: string;
    throughOpeningIds: string[]; // openings the ray must traverse unobstructed
    mustBeUnobstructed: boolean; // true -> validator ray-casts against all non-glazed solid elements
    mustBeOccludedBefore?: {    // e.g. lantern sky source hidden before passing baffle pier
      observer: [number, number, number];
      occluderElementId: string;
    };
  }>;

  cameras: Array<{
    id: string;                 // e.g. "CAM-01-EXTERIOR-APPROACH" .. "CAM-12-JOINT-DETAIL-REVERSE"
    label: string;
    beat?: string;
    position: [number, number, number];
    lookAt: [number, number, number];
    yaw: number;
    pitch: number;
    fov: number;
    lens: 'walk' | 'detail' | 'exterior' | 'section';
    purpose: string;
  }>;

  acoustics: {
    cells: Array<{
      id: string;
      roomId: string;
      name: string;
      volumeM3: number;
      openSkyAreaM2: number;    // escape area to exterior sky/court
      exterior: boolean;
      boundsXZ: [number, number, number, number];
      floorY: number;
      ceilingY: number;
    }>;
    portals: Array<{
      id: string;
      openingId: string;
      cellA: string;            // cells[].id
      cellB: string;            // cells[].id or "exterior"
      areaM2: number;
      transmission: number;     // 1.0 open doorway, openFraction for acoustic screen, 0.02 sealed glazing
    }>;
    faces: Array<{
      p: Array<[number, number, number]>;
      n: [number, number, number];
      area: number;
      m: MaterialId;
      role: string;
      center: [number, number, number];
      zone: number;
      elementId: string;
    }>;
    sourceDefault: [number, number, number];
    listenerDefault: [number, number, number];
  };

  provenance: Array<{
    id: string;
    rule: 'topology' | 'phrasing' | 'motifs' | 'register' | 'rhythm' | 'tonal' | 'energy' | 'timbre' | 'plate' | 'curator-override';
    offSwitch: string;          // exact key path in recipe.rules (e.g. "recipe.rules.energy")
    musicalFeature: string;     // exact field path in MusicalAnalysis (e.g. "cues.energyPeak")
    timeIntervalSec: [number, number] | null;
    groupRange: [number, number] | null;
    elementIds: string[];       // semantic IDs affected
    openingIds: string[];
    parameter: string;          // e.g. "ceilingY", "sealed", "clerestoryOffsetZ"
    baselineValue: number | string | boolean;
    computedValue: number | string | boolean;
    delta: number | string;
    confidence: number;         // [0..1], propagated from MusicalAnalysis
    reason: string;             // plain-language explanation shown in Inspector
  }>;

  // Tessellated buffers & support schedule derived directly from elements[] + openings[] + joints[]
  buffers: Record<MaterialId, Float32Array>;
  meshGroups: Array<{ name: string; elementId: string; material: MaterialId; triStart: number; triCount: number }>;
  members: Array<{ id: string; x: number; y: number; z: number; height: number; width: number; depth: number; style: string; material: MaterialId }>;
  rules: { family: string; kind: string; description: string; summary: Record<string, unknown> };
}
```

### 1.4 Validation Invariants (`validateBuildingModel(model)`, aligned with `@integrate`)

- **Hard Errors (`ok = false`):**
  1. Any non-finite (`NaN`, `±Infinity`) coordinate, dimension, volume, area, or camera value.
  2. Wrong `units` (`length !== 'm'`, axes not `+X/+Y/-Z`, `handedness !== 'right'`) or inverted `bounds` (`low[i] >= high[i]`).
  3. Empty or duplicate IDs across `rooms[]`, `elements[]`, `openings[]`, `joints[]`, `circulation.routes[]`, `circulation.waypoints[]`, `sightlines[]`, `cameras[]`.
  4. Dangling references: `openings[].hostElementId`, `joints[].elementIds[]`, `sightlines[].targetElementId`, `sightlines[].throughOpeningIds[]`, or `provenance[].elementIds[]` pointing to missing IDs.
  5. Invalid `provenance[]`: `confidence` outside `[0, 1]`, or missing `offSwitch`.
  6. Primary route waypoints outside walkable `circulation.floors[]`, colliding with `circulation.obstacles[]`, or wrong eye height (`|y - (floorY + eyeHeight)| > 0.05 m`).
  7. Any `sightlines[]` with `mustBeUnobstructed: true` intercepted by a solid non-glazed element, or `mustBeOccludedBefore` not occluded as specified.
- **Warnings (`ok = true`, surfaced in diagnostics):**
  1. Solid element with thickness `< 1e-4 m` or near-zero-area triangle (`< 1e-9 m²`).
  2. Disconnected walkable floor islands unreachable from the primary entry waypoint.
  3. Passage clearance `< 0.90 m` width or `< 2.10 m` headroom.
  4. Missing `acoustics.cells[]` or `acoustics.portals[]`, or interior room lacking an acoustic cell.

---

## 2. General Music-to-Architecture Rule Engine (No Hardcoding)

All three proposals consume `MusicalAnalysis` (`cantus-analysis-1`, produced by `live/maker/analysis.mjs`) and `Recipe` (`cantus/architecture/2`). No generator may branch on composition titles, filenames, or hardcoded measure indices.

### 2.1 Feature Binding Table

Let `α_s = clamp(recipe.rules.sourceInfluence, 0, 1)` and `α_p = clamp(recipe.rules.plateInfluence, 0, 1)`. Every music-driven quantity `Q` blends smoothly against its neutral architectural baseline `Q_0`:  
`Q_eff = mix(Q_0, Q_music, α_s * (ruleEnabled ? 1 : 0))`.

| Rule Channel | Off-Switch | `MusicalAnalysis` Inputs | Architectural Effect (General Formula) | Neutral (`α_s = 0` or Off) |
|---|---|---|---|---|
| **Topology** | `rules.topology` | `topology.form`, `cues.recurrence.returnStrength`, `cues.recurrence.confidence` | Proposal A: `returnStrength ≥ 0.45` closes the court loop with `6.0 m` terminal return room + low cut sightline to entry; `< 0.45` (`A-A-B` / through-composed) opens SW corner into an outward loggia facing South-West. Proposal B: scales divergence/reconvergence span. Proposal C: opens or closes lower overlook sightline back to entry datum. | Open-ended neutral cloister / parallel neutral hall / uniform stepped cut |
| **Motifs & Breaks** | `rules.motifs` | `groups[i].halfMatch`, `cues.pairedMotifs`, `cues.recurrenceBreak` | Maps musical groups `0..G-1` proportionally onto bay sequence `0..B-1`. When `cues.pairedMotifs.detected` (`meanMatch ≥ 0.55`): bays with `halfMatch ≥ 0.65` get paired deep reveals (`0.85 m` + `0.45 m` pier + `0.85 m`); a bay where `halfMatch < 0.45` following paired bays (`recurrenceBreak`) **seals slot `b`** with recessed limestone (`0.12 m` shadow reveal), carves opposite `0.95 m` pause recess, and shifts the companion aperture to the terminal room. When `pairedMotifs.detected === false`: single bay apertures scaled by `density`. | Single uniform `1.30 m` court opening per bay; no sealed reveal |
| **Energy Climax** | `rules.energy` | `cues.energyPeak` (`groupIndex`, `drive`, `prominence`, `confidence`), `groups[i].drive` | Allocates **at most ONE** climax volume at the bay mapped from `energyPeak.groupIndex` when `energyPeak.detected && prominence ≥ 0.15`. Height: `H_peak = clamp(5.5 + 6.0 * (0.55 * drive + 0.45 * min(1, prominence / 0.30)), 6.0, 12.5)` m. Preceded by a compression drop beam (`2.65 m` soffit) one bay upstream and an East high side aperture + baffle pier. If `classification === 'steady'` or `prominence < 0.15`, **no lantern is built**. | Flat uniform `3.40 m` soffit across all bays |
| **Phrasing & Voice Split** | `rules.phrasing` | `cues.voiceSplit` (`detected`, `start`, `end`, `strength`), `groups[i].voiceSplit`, `groups[i].registerSpread` | Where `voiceSplit.detected && strength ≥ 0.35` across `≥ 3` consecutive bays: Proposal A inserts a solid masonry core room (`2.60 m` deep) with central `1.80 m` through-cut, splitting the wing into a low shaded outer passage (`2.55 m` high) and tall bright court gallery (`clamp(3.8 + 1.0 * registerSpread, 3.8, 4.8)` m). Proposal B sets twin-frame divergence gap (`2.4 + 4.8 * strength` m) and eave height contrast. | Unified single gallery (`5.10 m` clear width, `3.40 m` soffit) |
| **Register & Contour** | `rules.register` | `groups[i].register`, `groups[i].registerSpread`, `trace.envelope` | Proposal A: modulates bay soffit datum smoothly by `±0.35 m` (`3.10..3.80 m`) and clerestory sill height. Proposal B: differentiates West (low-register) vs. East (high-register) timber frame eave heights (`3.60 m` vs. `5.60 m`). Proposal C: directly drives terrace floor steps (`Y_k ∈ [0.00, +3.60]` m) with accessible `1:16` ramp continuity. | Flat nominal soffit / equal twin eaves / uniform `1.20 m` steps |
| **Within-Bay Rhythm** | `rules.rhythm` | `groups[i].accentOffset`, `groups[i].density`, `trace.onsets` inside bay time span `[t0, t1]` | Computes bay onset energy centroid `u_i ∈ [0, 1]` from `trace.onsets` (falls back to `accentOffset`). Shifts upper clerestory grazing slit longitudinally within each `3.0 m` bay by `Δs_i = (u_i - 0.5) * 1.40 m` (range `±0.70 m`), guaranteeing **`≥ 0.25 m` physical displacement** when an impulse moves across a bay. Modulates timber soffit batten spacing (`0.22..0.48 m`) inversely with `density`. | Centred clerestory slit (`Δs_i = 0.00 m`), uniform `0.35 m` batten pitch |
| **Tonal & Coda** | `rules.tonal` | `groups[i].chroma`, `cues.sustainedCoda` (`detected`, `duration`), `similarity.novelty` | Section novelty spikes (`novelty > 0.55`) insert honed limestone floor threshold bands (`0.30 m` wide) with bronze inlay strips. `sustainedCoda.detected` extends the terminal resting chamber (`length = clamp(4.5 + 0.32 * duration, 4.5, 7.5)` m) and raises its calm soffit to `3.60 m` with perimeter shadow gap. | Standard `5.10 m` end bay, no novelty threshold bands |
| **Timbre & Silence** | `rules.timbre` | `groups[i].sharpness`, `groups[i].silenceRatio`, `cues.silenceCuts[]` | `sharpness` (`[0..1]`) sets interior timber acoustic slat open fraction (`0.18 + 0.24 * sharpness`) and stone reveal chamfer crispness (`0.01..0.04 m`), changing both near-field look and predicted `T30`/`C80`. Sustained silence (`silenceRatio ≥ 0.65` or `cues.silenceCuts[]`) opens an unroofed **sky cut** (Proposal C transverse court; Proposal A/B roof light slot) rather than fabricating fake volume. | Fixed `0.26` slat open fraction; no silence sky cuts |
| **Plate Modulation** | `rules.plateInfluence` | `plate.response` (`at(u, v)` normalized displacement field) | Optional secondary modulation (`default = 0.0` for Proposals A/B/C, `0.85` for legacy `cymatic-hall`): shifts non-bearing court stepping stones, pier lateral offsets (`±0.30 * α_p` m, respecting `≥ 1.50 m` clear corridor), and soffit camber (`±0.22 * α_p` m). Always logged with `rule: 'plate'`, distinct from `sourceInfluence`. | Zero plate displacement (`α_p = 0`) |

### 2.2 First-Class Edge-Case Behavior

- **Silent recording (`classification === 'silent'`):** No lantern, no voice split, no paired reveals; builds a calm low-walled open-sky courtyard frame (`height = 2.60 m`) with transparent provenance noting silence.
- **Steady texture (`classification === 'steady'`):** Uniform quiet roof plane (`3.40 m`), no climax lantern, regular bay rhythm — proving the architecture does not invent drama absent from the music.
- **Unpitched noise / percussion (`classification === 'unpitched'`):** `rules.tonal` confidence drops near `0` (gracefully suppressed); `rules.rhythm`, `rules.energy`, and `rules.timbre` drive strong clerestory offsets, single peak volume if prominent, and crisp acoustic slat modulation.
- **Single-event impulse (`classification === 'single-event'`):** Locates one single clerestory slit and threshold marker at the exact bay/position matching the impulse timestamp `t` (preserving blind recoverability within `±50 ms` via `trace.onsets` + exact geometric slot placement).
- **Reversed piece:** Reversing the timeline moves the energy peak lantern to the early (South/East) wing, shifts the recurrence break to the early bays, and relocates the split gallery accordingly — visibly reversing the architectural journey.

---

## 3. Proposal A — THE RETURNING COURT (Flagship Commission)

### 3.1 Master Coordinate Transform & Footprint

The Returning Court wraps a **`24.0 × 18.0 m` open planted courtyard** inside a **`36.0 × 30.0 m` nominal covered perimeter ambulatory** (`6.0 m` nominal wing depth, `5.10 m` clear interior width between `0.45 m` exterior bearing walls and `0.45 m` inner court masonry walls/piers), with two local architectural articulations: the North split core bulge (`+1.50 m` North to `Z = -16.50 m`) and the East quiet pocket alcove (`+2.20 m` East to `X = +20.20 m`).

**Exact mapping from East/North design coordinates `(E, N)` to World `(X, Y, Z)`:**
```text
X = E - 15.0          (+X East; court centre at X = 0.0)
Z = 12.0 - N          (-Z North; court centre at Z = 0.0)
Y = elevation         (+Y Up; interior ambulatory FFL at Y = 0.000 m)
```

| Feature | `(E, N)` Metres | World `(X, Z)` Metres | Dimensions |
|---|---|---|---|
| **Site boundary** | `E ∈ [-25, +55], N ∈ [-24, +48]` | `X ∈ [-40.0, +40.0], Z ∈ [-36.0, +36.0]` | `80.0 × 72.0 m` |
| **Nominal outer envelope** | `E ∈ [-3, +33], N ∈ [-3, +27]` | `X ∈ [-18.0, +18.0], Z ∈ [-15.0, +15.0]` | `36.0 × 30.0 m` |
| **Open planted court** | `E ∈ [+3, +27], N ∈ [+3, +21]` | `X ∈ [-12.0, +12.0], Z ∈ [-9.0, +9.0]` | `24.0 × 18.0 m` |
| **South wing centreline** (`s = 0..24 m`) | `(6, 0) → (30, 0)` | `(-9.0, +12.0) → (+15.0, +12.0)` | `24.0 m` (8 × 3.0 m bays) |
| **East wing centreline** (`s = 24..48 m`) | `(30, 0) → (30, 24)` | `(+15.0, +12.0) → (+15.0, -12.0)` | `24.0 m` (8 × 3.0 m bays) |
| **North wing centreline** (`s = 48..78 m`) | `(30, 24) → (0, 24)` | `(+15.0, -12.0) → (-15.0, -12.0)` | `30.0 m` (10 × 3.0 m bays) |
| **West wing centreline** (`s = 78..96 m`) | `(0, 24) → (0, 6)` | `(-15.0, -12.0) → (-15.0, +6.0)` | `18.0 m` (6 × 3.0 m bays) |
| **Return & Rest leg** (`s = 96..102 m`) | `(0, 6) → (0, 0)` | `(-15.0, +6.0) → (-15.0, +12.0)` | `6.0 m` (2 × 3.0 m bays) |
| **Total nominal travel** | `(6,0)→(30,0)→(30,24)→(0,24)→(0,6)→(0,0)` | `(-9,12)→(15,12)→(15,-12)→(-15,-12)→(-15,6)→(-15,12)` | **`102.0 m`** (32 paired bays over first `96.0 m` + 2 return bays) |

### 3.2 Site, Compass, Ground Profile, Exterior Perimeter & Horizon

- **Compass & Sun:** True North is `-Z`. Default morning study sun is **ESE (`azimuth = 102°`, `altitude = 32°`, unit vector `[+0.830, +0.530, +0.176]`)**, chosen specifically so morning light rakes obliquely across the South/East court reveals and drives the high East lantern shaft directly onto the far West limestone wall before the visitor sees the sky aperture.
- **Approach from South (`Z = +28.0 → +15.0 m`):**
  - Natural site ground sits at `Y = -0.60 m` (compacted earth and pale gravel).
  - The building rests on a crisp **`0.60 m` tall honed-limestone plinth** (`X ∈ [-19.4, +19.4], Z ∈ [-17.8, +16.4]`, top at `Y = -0.02 m` exterior apron, `Y = 0.00 m` interior FFL).
  - Approach path centred on `X = -9.0` rises gently via a **`1:20` accessible limestone ramp** (`width = 3.20 m`, `Z = +27.0 → +15.4`, `Y = -0.60 → -0.02 m`) flanked by four broad limestone steps (`0.15 m` riser × `0.40 m` tread) on the East side and low `0.90 m` mineral garden walls.
- **Exterior Perimeter, Drainage & Back/Service Edges:**
  - All four exterior elevations are full `0.45 m` thick coursed pale limestone walls rising to a `Y = 4.20 m` parapet (`coping Y = 4.20..4.32 m`, drip overhang `0.04 m`), punctuated only by intentional deep apertures, the `12.10 m` exterior lantern massing on the West wing, the `4.60 m` stepped parapet of the North bright wing, and the projecting East pocket mass.
  - **Perimeter drainage:** A `0.60 m` wide gravel splash trench (`Y = -0.38 m`, recessed curb) runs continuously around the plinth base. Projecting patinated bronze roof scuppers (`J-06`, `0.18 × 0.14 × 0.35 m`) discharge at bay intervals (`every 9.0 m`) and from the West lantern roof at `Y = 11.75 m`.
  - **Back / service edge (North-West exterior, `X ∈ [-17.5, -13.0], Z = -15.0..-16.2`):** Recessed limestone utility alcove housing a flush patinated bronze louvered mechanical/maintenance door (`1.20 × 2.20 m`) and subterranean rainwater cistern grating — ensuring the rear of the building reads as a real, serviced structure.
  - **Horizon & planted court:** Low sculpted earth berms (`Y = +1.40..+1.80 m`) along the North and West site boundaries (`Z = -34 m`, `X = -38 m`), dry-stone perimeter garden wall (`Y = 0.90 m`), and inside the `24 × 18 m` court: honed limestone stepping plinths, compacted gravel paths, moss/grass earth beds (`Y = -0.18 m`), shallow reflective rainwater runnel (`0.45 m` wide along `Z = +7.8 m`), and four sparse multi-stem courtyard trees (`height 4.2..5.4 m`, placed clear of key cross-court sightlines at `(-6, -3)`, `(+5, +2)`, `(+7, -4)`, `(-4, +4)`).

### 3.3 Six Spatial Beats (Detailed Geometry & Physical Conditions)

#### Beat 01 — Entry (`s = 0..12 m`, BWV 846 groups 1–4, `0.00–13.34 s`)
- **Physical sequence:** Visitor approaches along `X = -9.0` toward the low mineral South wall (`Y = 3.50 m` local entrance recess below `4.20 m` main parapet).
- **Bronze threshold (`J-01`):** At `X ∈ [-9.90, -8.10], Z = +14.78`, a `0.12 m` wide × `0.015 m` proud patinated bronze threshold bar divides exterior paving (`Y = -0.02 m`) from interior honed limestone (`Y = 0.00 m`).
- **Narrow light cut:** Immediately east of the entry jamb (`X = -7.85 .. -7.55, Z = +14.55 .. +15.00, Y = 0.25 .. 3.10 m`), a `0.30 m` wide × `0.45 m` deep vertical slot casts a razor-sharp grazing blade of South-East sun across the dark stone threshold paving.
- **Court concealed:** The inner court wall opposite the entry (`Z = +9.45, X ∈ [-12.0, -4.5]`) is **solid coursed limestone** for the first `6.0 m`, withholding any view of the planted court until the visitor turns 90° East into the gallery!
- **Turn into timber-soffit gallery:** Turning East (`+X`) at `(-9.0, +12.0)`, the ceiling settles to a warm dark timber soffit at **`Y = 3.10 m`** (`timber_soffit` with `0.06 × 0.14 m` acoustic battens seated on `J-02` limestone pier collars).
- **Two grazing daylight bands:** Two recessed roof clerestory slits (`0.28 m` wide, offset longitudinally by `rules.rhythm`) wash the South exterior limestone wall (`Z = +14.55`) at `X = -6.2` and `X = -3.1` with soft indirect daylight.
- **Handrail termination (`J-05`):** A continuous patinated bronze handrail (`Y = 0.92 m`, `Ø 42 mm`) along the South entry ramp turns 90° cleanly into a flush bronze escutcheon socket on the interior limestone jamb at `(-8.10, 0.92, +14.48)`.

#### Beat 02 — Learn the Pair (`s = 12..48 m`, BWV 846 groups 5–16, `13.34–51.31 s`)
- **Paired deep reveals:** Beginning at Bay 3 (`X = -3.0` along South gallery) and continuing along South and East galleries (32 structural `3.0 m` bays over the first `96.0 m` loop), each paired bay (`halfMatch ≥ 0.65`) features **two identical deep limestone reveals** opening onto the planted court:
  - Bay structural pier: `0.45 m` wide × `0.65 m` deep limestone pier (`X` or `Z` on `3.0 m` module).
  - Reveal `a`: width `0.85 m`, height `2.55 m` (`sillY = 0.35 m`, head `2.90 m`), jamb depth `0.65 m`, glazing inset `0.24 m` (or open cloister aperture in unglazed bays with recessed bronze frame).
  - Central mullion pier between pair: `0.40 m` wide × `0.65 m` deep limestone.
  - Reveal `b`: width `0.85 m`, height `2.55 m`, jamb depth `0.65 m`.
  - Check module sum: `0.45 (pier) + 0.85 (a) + 0.40 (mullion) + 0.85 (b) + 0.45 (half-pier share)` → let's make it exact to the millimetre!
    - Half-pier at bay start (`0.225 m`) + Reveal `a` (`0.850 m`) + Central pair mullion (`0.400 m`) + Reveal `b` (`0.850 m`) + Half-pier at bay end (`0.225 m`) + `0.450 m` pier = Wait: `0.225 + 0.850 + 0.400 + 0.850 + 0.225 = 2.550 m` (short by `0.450 m`!).
    - Exact `3.000 m` bay module: **`0.300 m` half-pier + `0.925 m` Reveal `a` + `0.550 m` central mullion + `0.925 m` Reveal `b` + `0.300 m` half-pier = `3.000 m`!**
    - Pier total width between adjacent bays = `0.600 m` (`0.60 × 0.65 m` solid masonry pier); central pair mullion = `0.55 × 0.65 m`; each reveal = **`0.925 m` wide × `2.55 m` tall × `0.65 m` deep**! That `0.65 m` depth-to-width ratio (`0.70`) gives rich oblique parallax and crisp daylight shadows in plain plaster!
- **East Corner Parallax (`(X = +15.0, Z = +12.0)`, `s = 24.0 m`, BWV 846 group 9 at `26.15 s`):**
  - Turning 90° North into the East gallery, the `0.65 m` jamb depth causes the second reveal (`b`) of each bay to slip completely behind the central mullion and first reveal (`a`) at oblique viewing angles (`< 35°`), creating rhythmic visual parallax as the visitor walks North.
  - Through the East corner diagonal aperture (`SL-02-EAST-COURT`), a sunlit fragment of the opposite West gallery and rising upper lantern silhouette appears across the `24 × 18 m` planted court.
- **Quiet side pocket (`X ∈ [+17.55, +19.75], Z ∈ [-1.50, +3.00]`):** Projecting cleanly off the outer East wall mid-run (outside Bays 12–13), a `2.20 m` deep × `4.50 m` wide quiet stone alcove with a `2.55 m` low timber ceiling, monolithic honed-limestone bench (`Y = 0.45 m`), and narrow horizontal view slot (`Y = 1.25..1.65 m`) overlooking the East garden berm gives the visitor a genuine off-route place to pause and listen.

#### Beat 03 — Choose a Side / Crossing (`s = 48..78 m`, BWV 846 groups 17–26, `51.31–84.13 s`)
- **Split gallery around a solid room (`X ∈ [-6.0, +6.0]`, length `12.0 m`, active when `cues.voiceSplit.detected`):**
  - North wing widens cleanly outward by `1.50 m` (`Z_outer = -16.50 m`) between `X = +9.0` and `X = -9.0`, enclosing a **solid coursed-limestone core room** (`X ∈ [-6.0, +6.0], Z ∈ [-14.20, -11.60]`, footprint `12.0 × 2.60 m`, wall thickness `0.45 m`, interior acoustic chamber `11.10 × 1.70 m` accessible via a quiet doorway from the through-cut).
  - **Court-side bright gallery (South branch):** `Z ∈ [-11.60, -9.45]` (clear width `2.15 m`), ceiling height **`4.40 m`** (modulates `3.80..4.80 m` with `registerSpread`), full paired `0.925 × 3.20 m` reveals facing South sun across the planted court, bright honed-limestone floor.
  - **North shaded passage (North branch):** `Z ∈ [-16.05, -14.20]` (clear width `1.85 m`), low dark-timber slatted soffit at **`2.55 m`**, oiled end-grain timber floor inlay, narrow `0.18 m` vertical north light slots casting cool shadow bars, damped acoustics (`T30` markedly shorter than court branch).
  - **Transverse through-cut (`X ∈ [-0.90, +0.90], Z ∈ [-14.20, -11.60]`):** A `1.80 m` wide × `2.55 m` tall cut cleanly piercing the solid core at midpoint (`X = 0.0`), delivering an unobstructed North–South sightline (`SL-03-NORTH-THROUGHCUT`) and direct acoustic coupling (`4.59 m²` portal) between dark passage and bright gallery so a visitor in either branch hears and glimpses the other path before both rejoin cleanly at `X = -6.0`.

#### Beat 04 — Release / Lantern (`s = 78..90 m`, BWV 846 groups 27–30, `84.13–96.80 s`, peak group 29 `90.43–93.58 s`)
- **Compression before release:** Turning South into the West wing at `(-15.0, -12.0)`, the ceiling holds at `3.10 m`. At `Z = -7.50` (`N = 19.5`), a deep structural limestone transfer beam (`X ∈ [-17.55, -12.45], Z ∈ [-7.80, -7.20], Y ∈ [2.65, 4.20]`) drops headroom to **`2.65 m`**, physically hiding the upper lantern shaft until the visitor's last two paces.
- **Thick East baffle pier:** At `X ∈ [-13.65, -12.45], Z ∈ [-7.50, -6.60], Y ∈ [0.00, 11.50]`, a `1.20 × 0.90 m` solid bearing pier shields the high East aperture from the north approach (`CAM-08`).
- **Asymmetric lantern volume (`X ∈ [-17.55, -12.45], Z ∈ [-7.50, +1.50]`, `5.10 × 9.00 m` clear):**
  - Clear interior height rises to **`11.50 m`** along the East shaft (`X = -12.45`), sloping crisply as a structural timber-coffered roof deck down to `10.10 m` at the West wall (`X = -17.55`).
  - **High East side aperture (`op-lantern-east`):** Located on the East face of the lantern tower (`X ∈ [-12.45, -11.80], Z ∈ [-6.00, 0.00], Y ∈ [7.40, 10.60]`, clear `6.00 × 3.20 m`, recessed `0.65 m` deep with vertical patinated bronze sun-baffle fins at `1.20 m` centres and recessed clear glazing).
  - **Verified indirect-before-source sun geometry:** With ESE morning sun (`azimuth 102°, altitude 32°, dir = [+0.830, +0.530, +0.176]`), sunlight entering `[Y = 7.40..10.60]` strikes the **far West limestone wall (`X = -17.55`) at `Y ∈ [4.14, 7.34] m, Z ∈ [-7.08, -1.08] m`**. From `CAM-08` (`[-15.0, 1.60, -9.8]`), the sightline beneath the `2.65 m` beam reaches `Y = 5.16 m` on the far West wall — revealing the warm glowing sunlight patch **before** the visitor passes the baffle pier (`Z = -6.60`) and looks up-East to see the sky aperture (`CAM-09`)!
  - **Exterior lantern massing:** Four full-height bearing piers carry the `6.00 × 9.90 m` exterior lantern tower cleanly from `Y = 0.00` to `Y = 12.10 m` parapet (`coping Y = 12.10..12.24 m`, projecting bronze rainwater scuppers at `Y = 11.75 m`), legible from the South approach (`CAM-01`), East court (`CAM-05`), and West elevation.

#### Beat 05 — Missing Pair (`s = 90..99 m`, BWV 846 groups 31–34, `96.80–111.06 s`, recurrence break at `103.49 s`)
- **Roof settles:** South of the lantern (`Z = +1.50 .. +6.00`), the soffit steps down in two calm timber ledges (`4.20 m → 3.10 m`), returning the visitor to human gallery scale.
- **Sealed second reveal (Bay 33, `Z ∈ [+6.00, +9.00]`):**
  - Reveal `a` (`Z ∈ [+6.30, +7.225]`) remains open to the court as expected.
  - **Reveal `b` (`Z ∈ [+7.775, +8.700]`) is sealed solid with coursed limestone** (`op-bay-33-b-sealed`, `sealed: true`), set back `0.12 m` from the interior face so the shadow outline of the missing aperture is unmistakable even in plain plaster!
- **Shallow pause recess:** Directly opposite on the West outer wall (`X ∈ [-18.50, -17.55], Z ∈ [+6.15, +8.85]`), a `0.95 m` deep × `2.70 m` wide recess houses a built-in honed limestone bench (`Y = 0.45 m`, timber seat inlay), giving a physical reason to slow down at the break.
- **Real acoustic screen toward East:** South of the sealed bay (`X ∈ [-12.45, -12.00], Z ∈ [+9.00, +10.20], Y ∈ [0.35, 2.90]`), vertical limestone-and-bronze acoustic fins (`openFraction = 0.34`, `1.04 m²` effective acoustic portal) let filtered sound and oblique light pass directly from the East gallery across the court.
- **Displaced companion motif:** The missing second light opening from Bay 33 reappears displaced into the ceiling/south-east corner of the terminal resting room (`op-terminal-companion`, `0.925 × 2.55 m` vertical light shaft at `X = -13.10, Z = +14.55`).

#### Beat 06 — Return / Recognition (`s = 99..102 m`, BWV 846 group 35, `111.06–115.80 s+`)
- **Terminal Resting Room (`X ∈ [-17.55, -12.45], Z ∈ [+9.45, +14.55]`, `5.10 × 5.10 m` clear):**
  - Calm timber-and-limestone chamber centred at `(-15.0, +12.0)` (`E = 0, N = 0`), ceiling at `Y = 3.60 m` with `0.08 m` perimeter shadow gap, stone bench along West wall (`X = -17.55`).
- **Thick return screen (`X ∈ [-12.45, -11.55], Z ∈ [+9.45, +14.55]`, `0.90 m` thick limestone):**
  - Separates the terminal resting room from the Entry vestibule (`X = -9.0, Z = +12.0`) by **exact `6.00 m` centre-to-centre**.
  - **Low horizontal return cut (`op-return-cut`, `SL-06-RETURN`):** Pierces the `0.90 m` screen at **`Z ∈ [+11.40, +13.80]` (`2.40 m` wide), `Y ∈ [0.65, 1.85]` (`1.20 m` tall)**, with a deep honed limestone viewing sill (`Y = 0.65 m`).
  - **Ray-verified sightline:** From `(-15.0, 1.60, +12.4)` looking East (`+X`) toward the reverse face of the Entry bronze threshold (`(-9.0, 0.02..2.45, +14.55)`), the sightline passes at `X = -12.45` (`Z = +13.31, Y = 0.93..1.49`) and `X = -11.55` (`Z = +13.64, Y = 0.69..1.46`) — cleanly framing both the floor bronze edge and reverse side of the entry cut!
- **Real alternate exit & full reverse walk:**
  - **South-West exit doorway (`op-sw-exit`):** `X ∈ [-16.10, -14.50], Z ∈ [+14.55, +15.00], Y ∈ [0.00, 2.65]`, recessed dark bronze frame opening onto the exterior South-West stone/gravel terrace (`Z = +15.0..+20.0`) with a `1:20` ramp connecting smoothly back to the South entry forecourt (`X = -9.0, Z = +20.0`).
  - **Reverse-walk continuity:** Every opening, branch, doorway, and exterior perimeter path is bidirectional (`width ≥ 1.60 m`, `headroom ≥ 2.55 m`, zero one-way drops). Additionally, an unlocked low-profile bronze passage gate in the North end of the return screen (`X ∈ [-12.45, -11.55], Z ∈ [+9.65, +10.85], Y ∈ [0.00, 2.55]`) allows walking directly between Terminal Room and Entry Vestibule if a visitor wishes to close the interior circuit continuously!

### 3.4 Returning Court Acoustic Cell & Portal Graph (`@room`)

| Cell ID | Room / Zone | Clear Volume (`m³`) | Open Sky / Escape (`m²`) | Dominant Surfaces |
|---|---|---:|---:|---|
| `cell-forecourt` | Exterior South Forecourt | `1440` | `360.0` (exterior) | `limestone_honed`, `court_gravel` |
| `cell-entry-south` | Entry Vestibule & South Gallery | `412` | `12.8` (court openings) | `limestone_ashlar`, `timber_soffit`, `limestone_honed` |
| `cell-east` | East Gallery & Quiet Pocket | `408` | `18.6` (court openings) | `limestone_ashlar`, `timber_soffit`, `timber_endgrain` |
| `cell-north-bright` | North Split — Court Bright Branch | `305` | `16.4` (court openings) | `limestone_ashlar`, `glazing_clear`, `limestone_honed` |
| `cell-north-dark` | North Split — Shaded North Passage | `118` | `0.8` (narrow north slits) | `timber_endgrain`, `timber_soffit`, `limestone_ashlar` |
| `cell-lantern` | West Lantern Chamber | `502` | `0.0` (glazed high aperture) | `limestone_ashlar`, `timber_soffit`, `glazing_clear` |
| `cell-west-break` | West Settling & Missing-Pair Bay | `176` | `3.6` (single reveal + screen) | `limestone_ashlar`, `timber_soffit`, `limestone_honed` |
| `cell-return` | Terminal Return & Resting Room | `96` | `0.0` (interior) | `limestone_ashlar`, `timber_soffit`, `timber_endgrain` |
| `cell-court` | Central Planted Courtyard (`24×18 m`) | `2592` | `432.0` (open sky) | `court_earth`, `court_gravel`, `limestone_ashlar` |

Key inter-cell portals (`acoustics.portals[]`):
- `cell-forecourt ↔ cell-entry-south`: entry doorway (`4.68 m²`, `t = 1.0`) + narrow light cut (`0.85 m²`, `t = 0.05` glazed).
- `cell-entry-south ↔ cell-east`: open East corner cross-section (`15.8 m²`, `t = 1.0`).
- `cell-east ↔ cell-north-bright` (`9.46 m²`, `t = 1.0`) & `cell-east ↔ cell-north-dark` (`4.72 m²`, `t = 1.0`).
- `cell-north-bright ↔ cell-north-dark`: central core through-cut (`4.59 m²`, `t = 1.0`) — produces authentic audible cross-coupling around the core!
- `cell-north-bright / cell-north-dark ↔ cell-lantern`: low-beam threshold portal (`13.5 m²`, `t = 1.0`).
- `cell-lantern ↔ cell-west-break`: south transition (`15.8 m²`, `t = 1.0`).
- `cell-west-break ↔ cell-court`: open reveal `a` (`2.36 m²`, `t = 1.0`) + acoustic screen (`3.06 m² × 0.34 = 1.04 m²`, `t = 0.34`) + sealed reveal `b` (`t = 0.0`).
- `cell-west-break ↔ cell-return`: open gallery mouth (`15.8 m²`, `t = 1.0`).
- `cell-return ↔ cell-entry-south`: low return sightline cut (`2.88 m²`, `t = 1.0`) + north bronze passage gate (`3.06 m²`, `t = 1.0` when open).
- `cell-return ↔ cell-forecourt`: alternate SW exit doorway (`4.24 m²`, `t = 1.0`).

### 3.5 BWV 846 Study Calibration Check (Derived Strictly from General Rules)

Verified directly against `demonstrationForces()` via `analyzeEvents` (`549` events, `545` distinct onsets, `115.804 s`, `35` groups, `pairedMotifs.meanMatch = 0.9559`, `32/34` matched):
- **Groups 1–4 (`0.00–13.34 s`):** Moderate opening drive (`0.58–0.72`), `halfMatch = 1.0` → Entry vestibule & South gallery start (`3.10 m` soffit, grazing bands).
- **Group 9 (`26.15 s`):** Arrival at East corner (`s = 24 m`) → oblique paired reveals + diagonal court view.
- **Groups 17–26 (`51.31–84.13 s`):** Sustained voice/register spread (`voiceSplit` detected) → North split around solid core (`4.40 m` bright vs. `2.55 m` dark).
- **Group 29 (`90.427–93.576 s`, `groupIndex = 28`):** Global energy peak (`drive = 1.00` normalized / `1.3824` raw, `prominence = 0.3047`, `confidence = 0.907`) → single allocated West lantern (`11.50 m` height, `2.65 m` preceding compression beam).
- **Groups 33–34 (`103.489–111.062 s`, `groupIndex = 32`):** Recurrence break (`halfMatch` drops `1.00 → 0.25`, `confidence = 0.8625`) → Bay 33 sealed second reveal, West pause recess, East acoustic screen.
- **Group 35 (`111.062–115.804 s`):** Sustained final chord (`4.742 s`, `confidence = 0.94`, strong recurrence return) → Terminal Return Room with low horizontal cut framing entry bronze threshold `6.0 m` East.

---

## 4. Proposal B — THE BRANCHING HALL (Counterpoint & Timber Frame)

### 4.1 Concept, Footprint & Non-Mirrored Adjacency Graph

Comparable footprint (`36.0 × 28.0 m` envelope on the same `80.0 × 72.0 m` site, `~640 m²` interior usable area), built as **two independent structural heavy-timber post-and-beam frames** emerging from a shared South limestone plinth, **diverging asymmetrically** around an inhabited open gravel/fern gap court, overlapping visually and acoustically via elevated bridges and staggered acoustic louver walls, and **converging into a single unified spanning hall** at the North end where twin structural ridge lines visibly transfer onto one long-span timber truss.

**Why it is genuinely distinct from Proposal A (NOT mirrored corridors):**
- Adjacency graph:
  - `rm-b-south-porch` (`Z ∈ [+11.0, +14.0]`, limestone plinth + bronze threshold)
  - `→ rm-b-divergence` (`Z ∈ [+7.0, +11.0]`, shared vestibule where twin timber frames physically separate at `10°` / `-6°` asymmetric splay)
  - `→` **Two structurally & acoustically distinct wings** spanning `Z ∈ [-5.0, +7.0]` (`12.0 m` run):
    - **West Low-Voice Timber Frame (`rm-b-west-wing`):** `X ∈ [-14.0, -4.5]` (clear `5.4 m` wide, tight `2.4 m` post rhythm, low `3.60 m` eave / `4.60 m` pitched ridge, dense `timber_endgrain` acoustic slat walls, warm damped acoustics).
    - **East High-Voice Clerestory Frame (`rm-b-east-wing`):** `X ∈ [+3.5, +13.5]` (clear `6.2 m` wide, wider `4.0 m` post rhythm, tall `5.60 m` eave / `7.10 m` pitched ridge, continuous high clerestory glazing facing West across the gap court, brighter reverberant acoustics).
    - **Inhabited Gap Court (`rm-b-gap-court`):** Open sky court between the two diverging wings (`width = 4.2..7.8 m` modulated by `voiceSplit.strength`, gravel + moss + low birch/fern planting at `Y = 0.00 m`), crossed by **two timber-and-bronze cross-bridges**:
      - `rm-b-bridge-low` at `Z = +3.0` (`Y = 0.00 m`, level open-louvered acoustic bridge, `2.20 m` wide).
      - `rm-b-bridge-high` at `Z = -2.0` (`Y = +0.90 m`, reached by `1:14` timber-and-bronze accessible ramps from both wings, letting visitors stand above the court and look back along both diverging timber colonnades!).
  - `→ rm-b-convergence-hall` (`X ∈ [-10.0, +10.0], Z ∈ [-14.0, -5.0]`, `14.4 m` clear unified span × `9.0 m` deep):
    - **Explicit load-path transfer:** At `Z = -5.0`, the two independent ridge girders land directly onto a heavy **boxed timber-and-bronze transfer header (`0.45 × 0.90 m`)** seated on twin `0.75 × 0.75 m` limestone piers (`J-08` bronze knife-plate pin joints), transitioning cleanly into **three unified long-span king-post/scissors timber roof trusses** (`ridge Y = 9.20 m`, modulated by `energyPeak` up to `11.0 m`) bearing on East and West limestone buttress walls.
  - `→ rm-b-north-loggia` (`Z ∈ [-16.2, -14.0]`) + **East exterior timber-veranda return path** looping smoothly back to the South plinth (`reverse walk` and alternate exit guaranteed).

### 4.2 Music-Driven Rules (Proposal B)
- `voiceSplit.strength` / `registerSpread` → divergence gap width (`2.4 + 4.8 * strength` m) and eave contrast (`West: 3.60 m`, `East: 4.40 + 1.80 * registerSpread` m).
- `similarity` / counterpoint convergence → longitudinal `Z` coordinates of the two bridges and convergence threshold (`Z_conv ∈ [-7.5, -3.0]`).
- `energyPeak` → unified hall ridge height (`7.2..11.0 m`) and truss chord depth.
- `rhythm` / `accentOffset` → staggered timber knee-brace and clerestory mullion bay offsets (`≥ 0.25 m`).
- `timbre` / `sharpness` → acoustic louver slat spacing on the gap-facing walls (`0.16..0.44` open fraction).

### 4.3 Locked Review Cameras (Proposal B — 6 Primary Poses)
- `CAM-B1-EXTERIOR`: South-East exterior showing twin asymmetric timber gables converging into the unified North truss hall.
- `CAM-B2-DIVERGENCE`: Inside South divergence vestibule looking North as the two timber frames split around the planted gap court.
- `CAM-B3-WEST-LOW`: West low-voice timber wing looking North toward the low bridge and bright East clerestory across the gap.
- `CAM-B4-BRIDGE-CROSS`: Standing on the elevated `+0.90 m` high bridge looking diagonally across both contrasting wings.
- `CAM-B5-TRANSFER-TRUSS`: Looking up inside the Convergence Hall at the `Z = -5.0` transfer header (`J-08`) where two ridge girders hand load to the unified king-post roof truss.
- `CAM-B6-REVERSE-EXIT`: Standing at the North loggia looking South back through the unified hall into the twin diverging frames.

---

## 5. Proposal C — THE EXCAVATED TERRACE (Geological Mass, Depth & Landscape)

### 5.1 Concept, Sloped Earth Site & Continuous Accessible Circulation

Comparable usable area (`~660 m²` sheltered chambers + transverse sky courts inside a `38.0 × 30.0 m` cut on an `80.0 × 72.0 m` sloped earth site), carved directly into a **natural hillside sloping down from South (`Y = +3.60 m`) to North (`Y = 0.00 m`)**:
- **Real geological earth mass:** Side and roof earth banks have real thickness (`≥ 1.20 m` soil/turf overburden above buried limestone roof slabs; `0.75 m` thick battered/coursed limestone retaining walls with visible horizontal bronze drainage weep pipes and perimeter French-drain gravel channels).
- **Walkable planted roof terrace edge:** The South-East and East buried roof deck (`Y = +4.20 m`, bordered by a `1.05 m` thick limestone parapet wall with sloped coping) is fully walkable, letting visitors look straight down into the open transverse sky courts and across the excavated section!
- **Dual continuous circulation (Accessible Ramp + Stepped Sequence):**
  - **West side (`X ∈ [-11.5, -9.7]`):** A continuous **`1:16` accessible honed-limestone ramp** (`1.80 m` clear width, bronze handrail `J-05` along outer retaining wall, `1.80 m` level landings at every `0.60 m` drop) descends smoothly from South Entry (`Y = +3.60 m, Z = +14.0`) to North Lower Chamber (`Y = 0.00 m, Z = -12.0`).
  - **Central axis (`X ∈ [-7.5, +7.5]`):** Broad monumental limestone steps (`0.15 m` riser × `0.38 m` tread, `J-07` bronze nosing & shadow riser) descend between alternating sheltered chambers and open sky courts.
  - **East return terrace path:** Ascends smoothly along the exterior stepped garden terrace back to the South Entry ridge (`Y = +3.60 m`) and roof terrace overlook (`reverse walk` and alternate North valley exit both complete).

### 5.2 Alternating Sheltered Chambers & Open Transverse Sky Courts

1. **Entry Ridge & Threshold (`Z ∈ [+12.0, +15.0], Y = +3.60 m`):** Low limestone cutting in the hillside, bronze threshold bar (`J-01`), long axial view north down the entire descending sequence.
2. **Upper Sheltered Chamber (`rm-c-chamber-1`, `Z ∈ [+6.0, +12.0], Y = +3.00 m`, soffit `+6.20 m`):** Deep ribbed limestone lintels, heavy `0.75 × 1.20 m` structural retaining buttresses, intimate warm stone acoustics.
3. **First Transverse Sky Court (`rm-c-skycut-1`, `Z ∈ [+2.5, +6.0], Y = +2.40 m`, OPEN SKY):** Full-width (`18.0 m`) slot carved cleanly through the earth embankment down to gravel drainage runnels; vertical limestone retaining cliffs frame raw sky and allow sound to escape sharply.
4. **Mid Excavated Chamber (`rm-c-chamber-2`, `Z ∈ [-3.5, +2.5], Y = +1.20 m`, soffit `+5.60 m`):** Deeper in the hillside (`2.40 m` below surrounding grade), lit by raking high wall slots on the East retaining edge and a side listening niche.
5. **Second Transverse Sky Court (`rm-c-skycut-2`, `Z ∈ [-7.0, -3.5], Y = +0.60 m`, OPEN SKY):** Stepped water/gravel runoff trough, direct sightline up to the walkable roof terrace parapet (`Y = +4.20 m`).
6. **Deep Terminal Chamber & Overlook (`rm-c-chamber-3`, `Z ∈ [-14.0, -7.0], Y = 0.00 m`, climax height `7.80 m`):** Tallest excavated volume (`energyPeak`-scaled `5.6..8.8 m`), pierced by a high diagonal South-East earth light shaft; its North wall opens to a sheltered valley loggia (`alternate exit`), while turning South frames a **long unobstructed axial sightline (`SL-C-DATUM-RETURN`) back up through both open sky courts to the South Entry bronze datum at `Y = +3.60 m`!**

### 5.3 Music-Driven Rules (Proposal C)
- `register` contour → relative floor terrace elevations (`Y_k ∈ [0.00, +3.60]` m, clamping adjacent step deltas so ramp slope never exceeds `1:12`).
- `silenceRatio` / `cues.silenceCuts[]` / low-drive troughs → widths (`2.2..5.4 m`) and placement of the open transverse sky courts (silence literally carves open sky).
- `rhythm` / `density` → retaining buttress cadence (`2.4..4.8 m`) and horizontal light-slot offsets (`≥ 0.25 m`).
- `energyPeak` → deepest chamber clear height (`5.6..8.8 m`) and earth light-shaft aperture width.
- `recurrence` / `sustainedCoda` → frames the upward return view to the South entry datum and adds a monolithic stone listening bench in the lower overlook.

### 5.4 Locked Review Cameras (Proposal C — 6 Primary Poses)
- `CAM-C1-EXTERIOR-RIDGE`: South-East ridge view showing earth embankment, walkable roof terrace parapet, and carved transverse sky slots.
- `CAM-C2-ENTRY-DESCENT`: Standing at South Entry datum (`Y = +3.60 m`) looking North down the stepped sequence and sky courts.
- `CAM-C3-RAMP-RETAINING`: Along the West `1:16` accessible ramp showing `J-05` bronze handrail, battered limestone retaining wall, and `J-07` step nosings.
- `CAM-C4-SKYCUT-OPEN`: Inside the mid transverse sky court looking up at the real `1.20 m` earth overburden and roof terrace edge.
- `CAM-C5-DEEP-CHAMBER`: Inside the lowest excavated chamber (`Y = 0.00 m`) under the diagonal light shaft.
- `CAM-C6-RETURN-UPWARD`: Looking South-Upward from the lower chamber back through the sky cuts to the South Entry datum (`Y = +3.60 m`).

---

## 6. Kit of Parts, Material Palette & Joint Schedule

### 6.1 Architectural Material Palette (`@craft`, `@light`, `@room`)

All materials extend `live/atlas/catalog.mjs` with physically plausible PBR values (linear roughness/metalness, NO emissive fake glazing, NO flat `0.84` uniform roughness) and octave-band acoustic absorption `[125, 250, 500, 1000, 2000, 4000 Hz]` + mid-band scattering:

| Material ID | Architectural Role | Base Hex | Roughness | Metalness | Acoustic `α` (125–4k Hz) | Scatter | Notes |
|---|---|---|---:|---:|---|---:|---|
| `limestone_ashlar` | Coursed bearing walls, piers, reveals, parapets | `#DDD3C2` | `0.78` | `0.00` | `[0.02, 0.02, 0.03, 0.04, 0.05, 0.05]` | `0.12` | `0.90 × 0.45 m` running bond courses, subtle tone variation |
| `limestone_honed` | Interior floors, plinths, sills, benches, treads | `#D3C7B4` | `0.56` | `0.00` | `[0.01, 0.01, 0.02, 0.02, 0.03, 0.03]` | `0.06` | `1.20 × 0.90 m` slabs, 6 mm recessed shadow joints |
| `timber_soffit` | Structural soffits, beams, roof decks, trusses | `#5B4330` | `0.62` | `0.00` | `[0.14, 0.10, 0.08, 0.09, 0.11, 0.14]` | `0.18` | Dark oiled structural cedar/oak, linear grain along span |
| `timber_endgrain` | End-grain floor inlays, acoustic wall slats | `#4A3728` | `0.68` | `0.00` | `[0.16, 0.14, 0.12, 0.14, 0.18, 0.22]` | `0.26` | Modulated open slat backing for damped passages |
| `bronze_patinated` | Thresholds, handrails, mullions, scuppers, plates | `#3E352B` | `0.38` | `0.82` | `[0.01, 0.01, 0.01, 0.02, 0.02, 0.02]` | `0.08` | Oil-rubbed architectural bronze, crisp specular edge catch |
| `glazing_clear` | Recessed clear architectural glazing | `#C9DCE2` | `0.08` | `0.05` | `[0.18, 0.08, 0.05, 0.04, 0.03, 0.03]` | `0.05` | Physically transparent (`opacity 0.24`, Fresnel reflection, `0` emissive), always recessed `≥ 0.18 m` |
| `court_gravel` | Perimeter drainage trenches, court walks | `#B8AFA0` | `0.92` | `0.00` | `[0.08, 0.14, 0.22, 0.30, 0.38, 0.45]` | `0.35` | Coarse pale mineral gravel |
| `court_earth` | Planted court beds, embankment turf, foliage | `#666E54` | `0.90` | `0.00` | `[0.12, 0.20, 0.32, 0.44, 0.56, 0.66]` | `0.42` | Earth/moss beds & muted olive-green architectural shrubs/trees |
| `plain_plaster` | Diagnostic plain-plaster override (`materialMode`) | `#E6E0D5` | `0.88` | `0.00` | `[0.04, 0.04, 0.05, 0.06, 0.07, 0.08]` | `0.15` | Uniform matte plaster to verify Top Board Question #1 |

### 6.2 Tectonic Joint Schedule (`joints[]` — Modeled 3D Geometry)

| Code | Joint Name | Connected Materials | Exact Modeled Dimensions | Architectural Verification Criterion |
|---|---|---|---|---|
| **J-01** | Bronze-to-stone threshold | `bronze_patinated` + `limestone_honed` | `120 mm` wide × `15 mm` proud chamfered bar, `10 mm` recessed shadow groove both sides | Tactile & specular threshold seam legible at `1.4 m` close-up (`CAM-12`) |
| **J-02** | Timber soffit-to-pier seat | `timber_soffit` + `limestone_ashlar` + `bronze_patinated` | `40 mm` recessed stone shadow collar + `20 mm` bronze bearing plate under beam end | Beam clearly bears on stone pier with crisp shadow line; zero raw Z-fighting |
| **J-03** | Corner masonry return / miter | `limestone_ashlar` + `limestone_ashlar` | Full `450 mm` wall thickness wrapping exterior corners with interlocking course returns | No paper-thin quad seams or light leaks at any exterior/interior corner |
| **J-04** | Sill drain & recessed glazing stop | `limestone_honed` + `bronze_patinated` + `glazing_clear` | `4°` outward sill slope, `30 mm` overhang + `12 mm` drip kerf, `50 × 70 mm` bronze frame set `220 mm` back from outer face | Glazing sits visibly inside deep masonry reveal, never flush on exterior skin |
| **J-05** | Handrail termination at stone jamb | `bronze_patinated` + `limestone_ashlar` | `Ø 42 mm` rail at `Y = 920 mm`, `70 mm` standoff brackets every `1.5 m`, 90° return into `Ø 75 × 12 mm` flush bronze escutcheon plate | Clean physical termination into stone jamb; never floats or clips |
| **J-06** | Roof parapet coping & bronze scupper | `limestone_honed` + `bronze_patinated` | `530 × 120 mm` sloped coping (`40 mm` overhang), `180 × 140 × 350 mm` projecting bronze scupper trough aligned over gravel trench | Roof drainage physically legible on exterior elevations |
| **J-07** | Step tread nosing & shadow riser | `limestone_honed` + `bronze_patinated` | `150 mm` riser with `30 mm` undercut shadow recess + `25 × 8 mm` inlaid bronze nosing strip | Every step reads sharply in raking light and oblique walking views |
| **J-08** | Timber truss-to-stone knife-plate | `timber_soffit` + `bronze_patinated` + `limestone_ashlar` | `350 mm` high raised stone pier shoe, `20 mm` slotted bronze knife-plate, `4 × Ø 28 mm` bolt bosses | Explicit load transfer legible in Proposal B Convergence Hall (`CAM-B5`) |

---

## 7. Locked Review Camera Set — Proposal A: The Returning Court

All 12 locked poses (`cameras[]`) use metres (`+X` East, `+Y` Up, `-Z` North), interior eye height `1.60 m`, and exact `(yaw, pitch)` matching Three.js `'YXZ'` convention (`yaw = atan2(-(tx - x), -(tz - z))`, `pitch = atan2(ty - y, hypot(tx - x, tz - z))`):

| Camera ID | Beat | Position `[x, y, z]` | LookAt `[tx, ty, tz]` | `yaw` (rad) | `pitch` (rad) | `fov` (°) | Acceptance Check |
|---|---|---|---|---:|---:|---:|---|
| `CAM-01-EXTERIOR-APPROACH` | Site / Ext | `[-23.5, 2.20, +27.5]` | `[-6.0, 4.50, +4.0]` | `-0.640` | `+0.078` | `50` | Plinth, South approach, horizon berm, `12.1 m` West lantern massing legible above `4.2 m` parapet |
| `CAM-02-ENTRY-THRESHOLD` | 01 Entry | `[-9.0, 1.60, +16.8]` | `[-9.0, 1.35, +11.5]` | `0.000` | `-0.047` | `56` | Low mineral wall, `J-01` bronze threshold, vertical light blade on paving, court concealed |
| `CAM-03-ENTRY-GALLERY` | 01 Entry | `[-9.2, 1.60, +12.0]` | `[+3.0, 1.75, +12.0]` | `-1.571` | `+0.012` | `58` | `3.10 m` timber soffit, two grazing daylight bands, `J-05` handrail jamb termination |
| `CAM-04-PAIRED-GALLERY` | 02 Pair | `[+3.0, 1.60, +12.2]` | `[+13.5, 1.65, +10.2]` | `-1.383` | `+0.005` | `56` | `3.0 m` bay rhythm, paired `0.65 m` deep court reveals, sharp raking floor shadows |
| `CAM-05-EAST-CORNER-OBLIQUE` | 02 Corner | `[+15.0, 1.60, +12.6]` | `[+12.0, 1.65, -2.0]` | `+0.203` | `+0.003` | `56` | Oblique parallax (second reveal slipping behind first), opposite West gallery & lantern glimpsed across planted court |
| `CAM-06-NORTH-SPLIT-BRIGHT` | 03 Split | `[+7.2, 1.60, -10.4]` | `[-6.0, 2.10, -10.3]` | `+1.578` | `+0.038` | `58` | Tall `4.40 m` bright court-side branch, solid stone core on right, sunlit court on left, through-cut visible |
| `CAM-07-NORTH-SPLIT-DARK` | 03 Split | `[+6.8, 1.60, -15.1]` | `[-6.0, 1.50, -15.1]` | `+1.571` | `-0.008` | `58` | Low `2.55 m` shaded North passage, timber slats, bright vertical slice of central through-cut (`X = 0`) |
| `CAM-08-LANTERN-APPROACH` | 04 Release | `[-15.0, 1.60, -9.8]` | `[-16.8, 2.80, -3.5]` | `+2.863` | `+0.181` | `56` | Low `2.65 m` compression beam hides sky source; morning East sun already glows on far West limestone wall (`Y = 4.1..5.2 m`) |
| `CAM-09-LANTERN-REVEAL` | 04 Release | `[-15.0, 1.60, -3.5]` | `[-13.2, 8.60, -2.5]` | `-2.078` | `+1.264` | `68` | Past baffle pier looking up-East into `11.50 m` asymmetric lantern and high East sky aperture |
| `CAM-10-MISSING-PAIR` | 05 Break | `[-15.2, 1.60, +4.2]` | `[-13.4, 1.55, +8.4]` | `-2.737` | `-0.011` | `56` | Roof settled to `3.10 m`; Bay 33 second reveal sealed in recessed limestone; West pause recess + bench; East acoustic screen |
| `CAM-11-RETURN-SIGHTLINE` | 06 Return | `[-15.0, 1.60, +12.4]` | `[-9.0, 1.15, +14.55]` | `-1.915` | `-0.070` | `52` | Unobstructed view through `0.90 m` screen low cut (`Y = 0.65..1.85 m`) framing reverse face of Entry bronze threshold `6.0 m` East |
| `CAM-12-JOINT-DETAIL-REVERSE` | Joint / Craft | `[-10.2, 1.25, +14.1]` | `[-8.9, 1.05, +14.6]` | `-1.938` | `-0.142` | `46` | Arm's-length (`1.4 m`) detail of `J-01` bronze threshold, `J-05` handrail escutcheon, `J-02` pier seat collar |
| `CAM-12B-REVERSE-WALK` | Reverse Walk | `[-14.8, 1.60, +11.6]` | `[-15.0, 1.75, +2.0]` | `+0.021` | `+0.016` | `58` | Standing in Terminal Room looking North back up West gallery to verify ordinary corners & reverse traversal |

---

## 8. Downstream Engineering Handoff Contract

- **`@form` (Procedural Semantic Geometry Generators):** Implement `live/maker/proposals/` (`returning-court.mjs`, `branching-hall.mjs`, `excavated-terrace.mjs`) plus shared solid-to-mesh tessellator emitting exact `BuildingModel` (`cantus/architecture/2`) with `rooms[]`, `elements[]`, `openings[]`, `joints[]`, `circulation`, `sightlines[]`, `cameras[]`, `acoustics`, `provenance[]`, `buffers`, `meshGroups`, and `members[]`. Must pass `validateBuildingModel(model)` with `0` errors and obey all general rules in Section 2 (zero Bach hardcoding!).
- **`@craft` (Materials, Joints & Detail Geometry):** Implement physically calibrated procedural PBR shaders/textures for the 9 Section 6.1 materials (including `plain_plaster` diagnostic toggle) and reusable 3D tectonic detail emitters for `J-01..J-08` so every joint is real geometry (surviving GLB/DXF/Blender export).
- **`@walk` (First-Person Navigation & Spatial Guidance):** Consume `model.circulation` directly (floors with `elevationFn`, obstacles, primary/branch/exit/reverse routes, `1.60 m` eye height, `0.24 m` capsule radius) and `model.cameras[]` (12 locked review poses + guided walk + free exploration + reverse walk).
- **`@light` (Daylight, Shadows, Sky & Tone Mapping):** Consume `model.site.sun` (ESE `102° / 32°` default for Returning Court), remove camera-attached point light, implement physical hemisphere/sky dome + directional sun with tight shadow frustum & PCF/contact shadows + ACES/AgX tone mapping so `CAM-08` shows the sunlit West wall patch before passing the pier and `plain_plaster` reads cleanly.
- **`@room` (Unified Acoustic Solver Integration):** Consume `model.acoustics` (`cells[]`, `portals[]`, `faces[]`) directly from `BuildingModel` so Creator-generated buildings are immediately audible in the Walkable World with real inter-room coupling (North split bright vs. dark, West lantern reverberation, East court screen, return cut) and zero geometry mismatch.
- **`@exchange` (GLB, DXF, SVG Blueprint, Schedule & Blender Parity):** Export `BuildingModel` directly to material- and element-grouped GLB (verifiable in Blender 5.0.1 with zero near-zero-area triangles), full-scale `mm` DXF (`Plan`, `Section-A`, `Section-B` plus optional room/cut labels), A2 `Blueprint.svg`, `Columns.csv` / element schedule, and `Design.json` (`cantus/architecture/2`).
- **`@integrate` (Unified Opener, Schema & Workspace Bridge):** Connect Creator (`Maker`) and Walkable World (`Studio`) through a single immutable `DesignRevision` (`revisionId`), eliminating the RC10 disconnect so the generated building is immediately walkable, editable, audible, exportable, and restorable.
