# Needs: hunger, thirst and the places they pull creatures to

> **Status: in progress** (ADR 0026). Built: water on the map (§12 step 2) and thirst, the
> brain's water senses and the satiated rest (step 3, §13); the four genes and their costs
> (step 4, §14). It ships **off by default** (`[needs] enabled = false`): with it off every
> existing save and every M2–M11 result stays as it is (N0, checked by hash). Not built
> yet: memory, groups, fights, climate. N4 is not met and cannot be met as the island is
> (§14).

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

**Genes** (new, each in [0, 1], each with a cost; the genome goes from 14 to 18 with the
needs on, §14):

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
- The water reserve is persisted as an **optional** key (fauna `water`, tally `thirst`),
  written only with the needs on and read as full when absent: no schema bump for step 3,
  so a world with the needs off is saved bit for bit as before (§13). The four genes of
  step 4 did not need the bump either: the genome is as wide as the world's needs say,
  and a save's width is read from it (§14). The wire format (`protocol/schema.json`) has
  `thirst` as a cause of death and, with the needs on, the four genes and `needs_config`
  in the fauna message; `water`, groups and fights come later.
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

## 13. Step 3 as built (2026-11-11): thirst, the water senses, the satiated rest

**What a creature does** with `[needs] enabled = true` (every key in `default.toml`):

- **Reserve**: `water_per_mass × mass`, full at birth and on landing. **Drain** per hour
  `water_rate × mass^0.75` plus `water_move_cost × mass^0.75` per cell walked; the torpid
  lose `hibernation_burn_share` of it. No weather term yet.
- **Sources**: within `drink_cells` of a lake cell or a spring it drinks `drink_rate` of its
  capacity per hour. Meals carry water: meat `meat_water` per unit of energy × the diet
  gene, plants `plant_water`. Fresh plants give a grazer about half of what it burns at
  rest, meat gives a hunter more than it burns.
- **Death**: water 0 kills (`Death.THIRST`, cause `thirst` on the wire); energy 0 still
  counts first.
- **Senses**: `WATER` (reserve share) and `WATER_X/Y`, the unit direction to the nearest
  fresh water within `water_sense_cells` (24) × urgency, `1 − reserve / thirst_share`
  (0 above it). The map of the nearest water is computed once per terrain tick
  (`water.nearest_source`, about 20 ms; lakes and springs about 80 ms), not per creature.
- **Search**: a thirsty creature that senses no water follows its roaming heading at
  `search_share` of full speed. Newcomers land within `landing_water_cells` of water.
- **Rest**: a creature with energy ≥ `rest_energy_share` and water ≥ `rest_water_share` of
  capacity is satiated: it does not roam, does not smell for food (it grazes where it
  stands), and a steering weaker than `rest_still_below` leaves it standing, unless it
  senses a mate or a threat (rest never stops a search for a mate nor a flight).

**The brain**: the weights' layout follows the number of senses (22 off, 25 on;
`brain.weight_count`, `senses_of`). Founders get `instinct_water` on `WATER_X/Y`. A save
written with the needs off and loaded with them on gets the new senses with **zero
weights** (`brain.widen`): its creatures go to water only as far as evolution teaches them
(the fixture v13 loaded this way: `test_needs.py`). Thirst is not a learned gain.

**Choices made while tuning, with their evidence** (2 years × 3 seeds, office schedule):

| Version | What changed | Outcome |
|---|---|---|
| v1 | water sensed in the sense range only (3–12 cells), plants 0.0005, meat 0.004 | 2 worlds of 3 ended; thirst 75% of deaths where life lasted; 65% of those dying of thirst had no water within 13 cells, 75% of thirsty ticks sensed none |
| v2 | water sensed to 24 cells, search, landing by water, plants 0.007, meat 0.02 | no world ended; thirst 9–25% of deaths |
| B (default) | rest at energy 0.55 and water 0.5, still below 0.5 | the table below |

Water is sensed further than prey is seen because the creatures have no memory of places
yet (§6): at the sense range alone, the thirsty that strayed from water never found it. When
memory comes, `water_sense_cells` should shrink back toward the sense range.

**Acceptance, measured** (`tools.fastforward --years 2 --seeds 3 --schedule office --set
needs.enabled=true`, then `tools.diagnose_life <run> --seed N --days 3` on the final save;
baseline: the same with the needs off):

| ID | Band | Baseline (off), seeds 0, 1, 2 | Needs on (default) | Verdict |
|---|---|---|---|---|
| N0 | unchanged | — | v13 fixture + 3 days: the same state hash as before this code | PASS |
| N1 | median straightness ≥ 0.25 | 0.07, 0.06, 0.06 | 0.14, 0.16, 0.26 | FAIL (1 of 3) |
| N2 | satiated ticks at rest ≥ 30% | 1%, 1%, 2% | 70%, 74%, 68% | PASS |
| N3 | thirst + starvation 25–50% of deaths | 76%, 58%, 21% | 53%, 49%, 38% | 2 of 3 |
| N5 | total extinction < 20% of seeds | 0 of 3 | 0 of 3 | PASS (3 seeds only) |

N3 by cause with the needs on (seeds 0, 1, 2, since the world began): starved 1072, 1782,
434; thirst 282, 684, 838; killed 838, 1393, 653; old age 329, 1081, 1360. Seed 0 stays
above the band because of **starvation**, as it did without the needs (76%): it is the
island's own crowding (M11), which the needs lower (76 → 53%) but do not remove. N1
doubles but stays short of 0.25 in two seeds: rest takes away the jitter of the satiated,
but the hungry still follow the food smell round the patches they graze (the M5 brain's
food gradients), and over three days a commute between food and water nets little. Points
tried: resting at energy 0.7/0.55/0.5 and water 0.6/0.5, still below 0.3/0.5/0.7, thirst
urgent below 0.4/0.5, search at 0.6/1. N1 stayed within 0.09–0.26 and no point passed N1
and N3 in all three seeds; the bands were not moved. What should move N1 next is memory
and routines (§6), not more rest. Three seeds are few: a 20-seed check belongs to step 4.

**Cost**: about 700 ms per sim-day on the PC against 590 with the needs off on the same
world (10% more creatures alive), above M4.4's 600 ms budget for the whole world; the daily
water maps are 0.1 s of it, the rest is the per-tick senses and drinking. A two-year run of
three seeds took 407 s against 243.

## 14. Step 4 as built (2026-11-12): the four genes and their costs

**The genome** has 18 genes with `[needs] enabled = true`, 14 without (`genome.gene_count`;
`NeedsGene` 14–17, after the body genes). Each needs gene acts as d = 2 × (gene − 0.5), in
[−1, 1], so at 0.5 the body is the one of step 3 (every key in `default.toml`):

| Gene | Gains (d > 0) | Pays | Default |
|---|---|---|---|
| `WATER_ECONOMY` | water drain × (1 − 0.5 d) | speed × (1 − 0.15 d); wait between broods × (1 + 0.3 d) | `economy_saving`, `economy_slowdown`, `economy_breed_delay` |
| `RESERVE` | water and energy store × (1 + 0.4 d) | speed × (1 − 0.1 d); resting burn × (1 + 0.15 d) | `reserve_gain`, `reserve_slowdown`, `reserve_burn` |
| `RANGE` | nothing yet (memory, step 5) | upkeep + 0.03 d | `cost_range` |
| `GREGARIOUS` | nothing yet (groups, step 5) | upkeep + 0.03 d | `cost_gregarious` |

Below 0.5 the trade is reversed (a thirsty, fast breeder; a lean, light runner). The crowding
cost of §4 for `GREGARIOUS` waits for step 5: without a drive toward its kind a gregarious
creature is no more crowded than another.

- **Founders**: each new species draws the four as 0.5 + N(0, `founder_gene_spread` 0.05)
  from the fauna stream (the genes' own), then its members spread round them by `[fauna]
  founder_spread`. Mutation and crossover are the existing ones, over all 18 genes.
- **Genetic distance** (mating and species): the body genes, `WATER_ECONOMY` and
  `RESERVE` (`genome.DISTANCE_GENE_COUNT` 16); `RANGE` and `GREGARIOUS` do not count until
  they act. It is the mean over the 16, so a body gene weighs 14/16 of what it did with
  the needs off. Names come from the 14 body genes.
- **Saves**: no schema bump. `gene_count` is saved only with the needs on; a save without it
  has 14-gene genomes, which are read with the four at 0.5 (and a world loaded with the
  needs off drops them). Species rows are read at their saved width and fitted the same
  way. With the needs off nothing is saved or drawn that was not before.
- **Renderer**: `phenotype.ts` computes the same values with the `[needs]` keys
  (`NEEDS_CONFIG_KEYS`, sent as the fauna message's `needs_config` only with the needs on);
  `phenotypes.json` keeps its 15 specimens and adds a `needs` block of 13 of 18 genes.

**Acceptance, measured** (3 years × 3 seeds, office schedule, `--set needs.enabled=true`;
then `tools.diagnose_life <run> --seed N --days 3` on the final save). Three runs:
**A** the defaults; **B** stronger trade-offs (`economy_saving` 0.7, `economy_slowdown`
0.25, `economy_breed_delay` 0.45, `reserve_gain` 0.6, `reserve_slowdown` 0.2,
`reserve_burn` 0.25); **C** a control with every gene coefficient at 0: the genes are
inherited and mutate but do nothing (step 3's physics over 3 years, pure drift). Founders
land at year 1.23, 0.67 and 0.71 in all three, as in step 3; seeds 0, 1, 2:

| ID | Band | A (default) | B (stronger) | C (genes inert) | Verdict (A) |
|---|---|---|---|---|---|
| N0 | unchanged | HEAD's hash: v13 + 3 days; new world, 400 and 520 days | — | — | PASS |
| N1 | ≥ 0.25 | 0.17, 0.10, 0.15 | 0.17, 0.13, 0.26 | 0.16, 0.11, 0.25 | FAIL (0 of 3) |
| N2 | ≥ 30% | 91%, 71%, 60% | 76%, 68%, 74% | 72%, 80%, 70% | PASS |
| N3 | 25–50% | 59%, 58%, 43% | 57%, 60%, 36% | 52%, 53%, 43% | 1 of 3 |
| N4 | ≥ 3 in ≥ 80% | 1, 1, 1 (span 0.24, 0.25, 0.30) | 2, 2, 1 (span 0.43, 0.48, 0.24) | 3, 1, 2 (span 0.69, 0.27, 0.58) | 0/3: FAIL; 3 seeds give no verdict |
| N5 | < 20% | 0 of 3 | 0 of 3 | 0 of 3 | PASS (3 seeds only) |

N4 here is the largest number of species (of those with at least 5 alive at the end of
year 3) whose mean `WATER_ECONOMY` values are pairwise at least 0.3 apart; the span is the
largest difference between two of them. N1 and N2 are read on the final save, a year
later than §13's (which read 0.14, 0.16, 0.26 and 70–74% at year 2).

**The genes' mean among the living** (A, at year 1.5 / 2 / 2.5 / 3; nothing lives before
the founders):

| Seed | `WATER_ECONOMY` | `RESERVE` | `RANGE` | `GREGARIOUS` |
|---|---|---|---|---|
| 0 | 0.53, 0.50, 0.54, 0.51 | 0.56, 0.53, 0.47, 0.48 | 0.46, 0.42, 0.41, 0.37 | 0.48, 0.44, 0.48, 0.56 |
| 1 | 0.52, 0.54, 0.57, 0.66 | 0.48, 0.42, 0.36, 0.30 | 0.47, 0.41, 0.33, 0.39 | 0.52, 0.57, 0.58, 0.58 |
| 2 | 0.57, 0.57, 0.53, 0.50 | 0.55, 0.51, 0.55, 0.45 | 0.46, 0.49, 0.51, 0.55 | 0.55, 0.54, 0.49, 0.40 |

No gene runs to 0 or 1 in any seed of A or B: the costs are not lopsided. `RANGE` drifts
down in two seeds (0.37, 0.39 at year 3), as a cost without a gain should, slowly enough
that step 5 finds it alive. In seed 1 the island turns frugal and lean (`WATER_ECONOMY`
0.66, `RESERVE` 0.30; a species at 0.09); in seeds 0 and 2 it stays near the centre.

**What the control shows.** With the genes inert (C) the species spread *further* apart in
`WATER_ECONOMY` than with the costs (A): drift alone gives spans of 0.27–0.69 and N4 = 3
in one seed, while the costs, centred at 0.5, act as stabilising selection and pull every
species toward one intermediate value. Stronger costs (B) widen the spread a little but do
not reach 3 strategies. So N4 is not a sign of water strategies on this island, and
raising the costs is not the lever: every place here has the same water (lakes and
springs that never dry), so no species gains by being frugal where another gains by
drinking freely. What should split strategies is water that differs from place to place
and time to time: memory and travel (step 5) and droughts (step 6). Proposed for the owner,
not applied: judge N4 against the inert control (species strategies beyond what drift
gives), on 20 seeds, after step 6. The defaults stay A, the milder point; B is recorded.

**Cost**: the genes add only phenotype arithmetic. Runs B and C, side by side, took 545 s
and 540 s for 3 years × 3 seeds (A, beside the test suite, 622 s); no difference beyond
the machine's load.
