# Design

These pages are the spec (CLAUDE.md §1). Keep them in sync with behaviour: any change to
how the world behaves updates the relevant page in the same commit.

| Page | Covers | Milestones |
|---|---|---|
| [concept.md](concept.md) | What Lineage is, time model, outputs, world lifecycle | M1, M10 |
| [terrain.md](terrain.md) | Island generation, sea level, drift, erosion, volcanoes | M2 |
| [plants.md](plants.md) | Vegetation grid, plant genome, succession, fire, grazing | M3, M7 |
| [creatures.md](creatures.md) | Genome, body, brain, learning, reproduction, species | M4–M7 |
| [needs.md](needs.md) | Proposal: hunger, thirst, water on the map, groups and fights, migration | ADR 0026 |
| [flight.md](flight.md) | Proposal: flying animals, the trade-off and four looks to choose from (`flight-sheet.html`) | after ADR 0026 |
| [niches-literature.md](niches-literature.md) | What ecology theory says about where creatures stay, and the one mechanism proposed (risk by ground and company) | after needs.md §17 |
| [presence.md](presence.md) | Owner presence as the sun, calendar, god powers | M8 |
| [chronicle.md](chronicle.md) | Event detection, importance, chronicle text, bestiary | M9 |
| [renderer.md](renderer.md) | Pixel-art scene, layers, the device spike and what it measures | R0–R4 |
| [server.md](server.md) | The island in real time: catch-up, saves, the stream, the device | S1 |

The M0 versions were written from the summary in CLAUDE.md §1 and §8. Items marked
**Open** are not yet decided; resolve them (and record bigger choices in
`docs/decisions/`) when the owning milestone starts.
