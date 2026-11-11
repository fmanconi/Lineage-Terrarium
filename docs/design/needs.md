# Needs: hunger, thirst and the places they pull creatures to

> **Status: proposal** (ADR 0026), not yet built. Nothing here changes the simulation until
> the owner approves it; when built it ships as an extension that is **off by default**
> (`[needs] enabled = false`), so every existing save and every M2–M11 result stays as it is.

## 1. Why

A creature today has one need (energy) met from one kind of source (plants or meat) that
lies almost everywhere. Evolution needs several pressures that point to **different places**;
without them nothing makes a creature be anywhere in particular, and the symptoms the owner
saw follow:

| Seen on screen | Measured (`tools/diagnose_life.py`, 3 seeds × 2 years, default config, office schedule) |
|---|---|
| Creatures go round in circles | Over 3 days, an adult walks a path of which only **6–7%** is net displacement (median straightness 0.06–0.07; 85–90% of adults are below 0.2); it ends a median 4–8 cells from where it began. None stands still (0–2% of ticks). It is the sim, not the renderer. |
| They do not die of hunger | Starvation is already the **main** cause of death in 2 seeds of 3 (76%, 58%, 21% of deaths). Among the 56 creatures that left seed 0 in 3 days, 28 adults were under 10% energy at the last sight. So the simulation does starve them; the game does not show it (no hunger in the body or the behaviour, deaths not narrated). The claim "they do not starve" stands only for what the owner sees. |
| Packs do not look like packs; fights do not look like fights | Packs, nests and duels exist only in the renderer (`creatures/pack.ts`, "no change to `sim/`"). The simulation has no group and no fight. |
| Nothing makes them migrate | No resource can run out in one place and stay in another. |

## 2. What evolution needs here

| Ingredient | In the game | Today |
|---|---|---|
| Variation, heredity | mutation, crossover | built |
| Several distinct selective pressures | hunger, thirst; later cold and heat, predation, rivals | hunger only |
| Resources in different places | food and water are not in the same cells | food everywhere, no fresh water |
| Trade-offs | every gain costs (§4 of CLAUDE.md, phenotype) | built for the body |
| A changing environment | drought, cold, flood; seasons | rain for show, fire |
| Isolation | straits, lakes, mountains | partly (straits) |
| Cooperation and competition | groups and territories that pay for themselves | drawn only |

## 3. A need, always built the same way

Hunger and thirst are two instances of one mechanism, so a third (cold) is a table row,
not a rewrite. A need has:

1. a **reserve** (0 … capacity), carried per creature;
2. a **drain** per hour, from body, genes and weather;
3. a **source**: where and how it refills;
4. a **sense**: the direction of the nearest source, within the sense range, and a
   **memory** of sources seen (§6);
5. an **urgency** rising with the deficit, which weighs the drive toward the source against
   the other drives (the brain already takes `ENERGY` as an input; thirst adds `WATER` and
   `WATER_X/Y`);

and a **lethal** floor: reserve 0 kills (as `energy <= 0` does now). A creature with no
deficit rests or grazes where it is instead of roaming (§5).

## 4. Thirst

**Reserve** `water`, capacity proportional to mass. **Drain** `water_rate × mass^0.75 ×
(1 + heat and exertion terms)`; moving costs more.

**Sources** (the owner, 2026-11-11: springs and lakes now, rivers later):
- **Lakes**: closed basins of the height map above sea level, filled where rain and
  catchment allow; a cell is lake if its basin fills to that level. Lakes rise and shrink
  with rain, and dry in drought.
- **Springs**: points where the water table meets the surface (on slopes below peaks),
  each giving a small fixed flow and a wet cell around it.
- **Rain**: wet ground holds drinkable water for a few hours after a spell (weather.py).
- **Food**: plants hold a little water; **meat holds a lot**. A creature absorbs water from
  its meals in proportion to the diet gene: carnivores drink little, with no extra gene.
- The sea is salt: it is not a source.

**Genes** (new, each in [0, 1], each with a cost; the genome goes from 14 to about 19):

| Gene | Meaning | Cost |
|---|---|---|
| `WATER_ECONOMY` | 0 drinks a lot … 1 frugal: lower drain | lower speed and slower breeding |
| `RESERVE` | a larger store of water and fat | weight, slower, higher basal burn |
| `RANGE` | home range and memory of places | more brain upkeep |
| `GREGARIOUS` | how strongly it seeks its own kind | crowding; more disease/competition at sources |

(The `SOCIAL` gene now means copying the mother's learned plant preferences; it keeps that
meaning.) A fifth, `INSULATION`, comes with cold, later.

## 5. Behaviour that follows

- **Routines**: with food and water apart, a creature crosses between them. Its home range
  is the stretch between its sources.
- **Satiated creatures settle**: when no need presses, steering follows a rest drive, not
  the random heading (`wander_noise`, `wander_turn` stay for the needy and the exploring).
- **Sources are contested**: a lake shore or spring is where many arrive at once.

## 6. Memory and migration

A creature remembers the sources it has seen (a short list of positions, a few per
creature; `RANGE` gene sets how many and how far). When the nearest known source is dry or
absent, it travels to another it knows (the sim already issues "travel" orders the renderer
plays). A species migrates when most of its members run out of nearby sources: nothing
scripts it. Later, climate events (§8) are what make sources fail.

## 7. Groups and fights (second step)

- A **group** is found by the simulation as species are: daily clustering of positions of
  creatures of one species within a distance, with an id that persists. The renderer draws
  the sim's groups instead of inventing boids.
- Group benefits that make it worth the cost: shared vigilance (a threat seen by one is
  sensed by all within a short range) and, for hunters, a higher kill chance with more
  members within reach.
- A **fight** is a sim event at a contested place: strength = sum of members' `attack`
  and `defence`, with a cost in energy to both, a loser that flees and may die, and an
  outcome the chronicle can tell. A tie is broken (age, then energy, then id); no fight
  can repeat inside a cooldown. (This replaces the renderer's ritual duel, whose tie
  result `"even"` had no loser and restarted every 60 s: the perpetual standoffs.)

## 8. Climate (later; may arrive with the seasons mod)

Droughts, cold snaps and floods lower or raise sources and food in regions. Cold adds a
third need (warmth) built as in §3. Not in the first version.

## 9. Flight (design only)

A locomotion mode: more range and escape, a ceiling on mass, a higher energy cost per
cell and wings as a body part. The first step is a renderer look sheet of three or four
shapes for the owner to choose from; the simulation of flight follows the choice.

## 10. How it is built

- `[needs]` section in `default.toml` with `enabled = false`; every rate there with its unit
  and intent (CLAUDE.md §4.5). With it off the state hash is unchanged.
- Schema bump with a migration and a frozen fixture; the new genes and the water reserve are
  persisted. The wire format (`protocol/schema.json`) gains `water`, groups and fights.
- `phenotype.py` and the renderer's port stay in step (the cross-language fixture).
- New random draws only from new streams in `rng.py`.
- Lakes and springs are part of terrain generation and update on terrain ticks.

## 11. Acceptance (proposed bands; the owner sets them before any run)

Baseline today: straightness 0.06–0.07; starvation 21–76% of deaths.

| ID | Criterion | Band |
|---|---|---|
| N0 | With `enabled = false`, the M2–M11 criteria and state hashes | unchanged |
| N1 | Median straightness (net/path over 3 days) of adults | `[≥ 0.25]` |
| N2 | Share of satiated creatures at rest | `[≥ 30%]` of ticks |
| N3 | Deaths by thirst + starvation, share of all deaths | `[25–50%]` (the owner, 2026-11-11) |
| N4 | Species differing by ≥ 0.3 in mean `WATER_ECONOMY` at year 3 | `[≥ 3]` in `[≥ 80%]` of seeds |
| N5 | Total extinction in 3-year seeds | `[< 20%]` (as M4) |
| N6 | After a 30-day drought, the species' centre moves by | `[≥ 10 cells]` in `[≥ 60%]` of seeds |
| N7 | Groups found by the sim: share of creatures in a group of ≥ 3 | `[≥ 40%]` for gregarious species |
| N8 | No fight lasts longer than the cooldown without a result | `[100%]` |

N6 and N7 wait for §6–§8. If a band moves after a run, the report says why
(`docs/decisions/`).

## 12. Order

1. Spec and ADR approved (this page).
2. Water on the map (lakes, springs) and the thirst reserve, genes off.
3. The brain's thirst inputs and the satiated rest drive; N1–N3.
4. The four genes and their costs; N4, N5.
5. Memory and travel; groups and fights; N6–N8.
6. Climate and the seasons mod. Flight.

Independent of all this and done first: the tie in the renderer's duel, the missing
cursor, the launcher and the key map.
