# Five studies for Cantus

[Baseline landing](before/home-1440.jpg) · [Baseline on a phone](before/home-390.jpg) · [Baseline library](before/live-1440.jpg) · [Library on a phone](before/live-390.jpg)

Each candidate used Chromium at 1440 × 900 and 390 × 844. The capture script counted frames containing draw calls during a short forward walk. Each folder includes the raw frame intervals summary and source checklist. The library and generated court have different geometry, so their frame costs describe different workloads.

| Study and local commit | Desktop and phone | Live views | Bytes | FPS, desktop / phone | Draws, desktop |
|---|---|---|---:|---:|---:|
| Monolith Dossier · 23e518b | [Large](cook-1/home-1440.jpg) · [Small](cook-1/home-390.jpg) | [Large](cook-1/live-1440.jpg) · [Small](cook-1/live-390.jpg) | 4,312,942 | 165.00 / 165.01 | 8 |
| Immediate Threshold · f4087b7 | [Large](cook-2/home-1440.jpg) · [Small](cook-2/home-390.jpg) | [Large](cook-2/live-1440.jpg) · [Small](cook-2/live-390.jpg) | 4,318,154 | 159.15 / 157.49 | 20 |
| Acoustic Instrument · 46e4c0d | [Large](cook-3/home-1440.jpg) · [Small](cook-3/home-390.jpg) | [Large](cook-3/live-1440.jpg) · [Small](cook-3/live-390.jpg) | 4,316,911 | 165.00 / 165.00 | 8 |
| Clerestory Light Study · 4d0e338 | [Large](cook-4/home-1440.jpg) · [Small](cook-4/home-390.jpg) | [Large](cook-4/live-1440.jpg) · [Small](cook-4/live-390.jpg) | 4,316,664 | 165.00 / 164.99 | 8 |
| **Polyphonic Strata · b4f8641** | [Large](cook-5/home-1440.jpg) · [Small](cook-5/home-390.jpg) | [Large](cook-5/live-1440.jpg) · [Small](cook-5/live-390.jpg) | 4,315,435 | 164.99 / 164.99 | 8 |

## Selection

1. The dossier's score and plan clarify the relationship at desktop size. On a phone the explanation begins below the photograph.
2. Direct entry opens a generated court, but the camera faces a wall and several mobile controls extend outside their rows.
3. The console frames the image well. Its drawing switch is small and the plate shows a broken character.
4. The daylight study offers the strongest photographic opening. The image takes up much of the first screen before the visitor learns how the score shapes the building.
5. **Selected** the section drawing because it explains three architectural effects without requiring a click. It keeps all three labels and the primary action visible on a phone. The same drawing connects the public page to Inspect.

The candidates inherited a light creator and other shared styling issues. The source checks found one critical and five major issues in every candidate at selection time. The selected branch received the cross-surface fixes. Compare [the final source audit](after/design.json) with [the selected prototype](cook-5/design.json). The rubric implements the supplied brief locally. Its counts are separate from the browser accessibility checks.
