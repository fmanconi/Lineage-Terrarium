# Needs: hunger, thirst and the places they pull creatures to

> **Status: in progress** (ADR 0026). Built: water on the map (§12 step 2) and thirst, the
> brain's water senses and the satiated rest (step 3, §13); the four genes and their costs
> (step 4, §14); memory of places and travel, drought, groups and fights (step 5, §15). It
> ships **off by default** (`[needs] enabled = false`): with it off every existing save and
> every M2–M11 result stays as it is (N0, checked by hash). The renderer draws what the sim
> says (§16): lakes and springs, hunger, thirst and drinking, the sim's groups and fights,
> the satiated at rest. The launcher switches them on per game, on for new games (§18). Not
> built yet: climate. N4 and N7 are not met (§14, §15).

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
  in the fauna message; step 5 adds `groups` to the creatures message, a `fight` event and
the `fought` cause of death (§15). Step 5's state (memory, census, flight, fight
cooldowns, the drought count, the next group id, a staged drought) is optional keys too,
written only with the needs on: still no schema bump.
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

N6–N8 were first measured in step 5 (§15). If a band moves after a run, the report says why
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

## 15. Step 5 as built (2026-11-12): memory and travel, drought, groups, fights

Every key is in `default.toml` (`[needs]`, sections "Drought", "Memory", "Groups",
"Fights"); with the needs off none of it runs, nothing new is saved and no draw is added.

**Drought.** The weather tells the terrain each hour whether rain falls
(`Terrain.note_weather`). Each dry hour adds to a count, each hour of rain takes
`lake_refill_per_rain_hour` (240) away, so a spell of rain all but resets it. Past
`lake_dry_after_days` (7) of dry days lakes lose `lake_dry_rate` (0.002) of depth a day,
at most `lake_dry_max` (0.03), read once a day on the terrain tick: a lake shallower than
`lake_min_depth` + the loss dries, a deeper one shrinks from its shore. Springs never dry.
Lakes stand 0.02–0.06 deep (median 0.03–0.04, three islands at year 2), so a full drought
leaves the deepest tenth to quarter of the lake cells. A first version (one dry day back
per hour of rain, at most 0.05) let the count drift up under the island's own rain (22 dry
days on one island at year 2) and emptied every lake in a dry summer. A `Drought(days)`
input event stages one (no spell of rain begins); the island's weather never sends it.

**Memory and travel (§6).** Each creature keeps up to `memory_slots_min` …
`memory_slots_max` (1 … 5, the RANGE gene) places of fresh water it has seen, forgotten
beyond `memory_cells` × (1 + `range_reach` × d) cells (60 at RANGE 0.5, 30–90 at the ends)
or when it stands at one and finds no water to drink. Water seen within
`memory_merge_cells` of a place is that place seen again; a new one takes an empty slot
or the oldest. Thirsty with no water in sense, it travels to the nearest place it
remembers: its WATER_X/Y sense points there and its heading is set to it, at
`search_share` of full speed; with none it searches as in step 3. Newborns copy their
mother's places. The sim has no travel order of its own: it moves the creature, and the
renderer's `travel` mode (`motion.ts`) plays a sim position that runs ahead of the
drawing, as before, so the wire carries nothing new for it.

**Groups (§7).** After each daily species census, creatures of one species linked by
steps of at most `group_link_cells` (4) form a group of at least `group_min_members` (2)
(`species.find_groups`). A group keeps the id most of its members had, the largest groups
first; newborns are in their mother's group until the next census. What groups give and
cost: a threat sensed by a member is sensed by every member within `vigilance_cells` (6);
a hunter's kill chance is × (1 + `pack_bonus` 0.25 × helpers), the helpers being its group's
hunters within `pack_reach_cells` (3) of the prey, at most `pack_most` (3); beyond
`drinkers_per_source` (3) on one water cell each drinks its share. GREGARIOUS steers a
creature by `cohesion` (0.3) × d toward the nearest of its kind (the NEIGHBOUR sense) when
it is further than `group_space_cells` (2), away from it below 0.5. On the wire: `groups`
in the creatures message.

**Fights (§7).** Adults of different species (by the census), neither the other's prey,
within `fight_cells` (1.5) of each other, fight where both need the same thing: water
both are below `rest_water_share` of, within `contest_cells` (3) of it, or food both are
below `rest_energy_share` for, where they stand. ("Clearings" are read as food that both
need: grazing ground with two hungry rivals; a clearing as such is not defined.) A side is
the creature and its group's members within `side_cells` (4); strength the sum of attack
and defence. The stronger side wins; a tie goes to the older leader, then to the one with
more energy, then to the lower id: no fight ends without a winner. Every member pays
`fight_cost` (0.03) of its energy capacity, the losers `fight_wound` (0.2) more and flee at
full speed for `flee_hours` (2); a loser (or winner) left with no energy dies, cause
`fought`. The same two sides (groups, or lone creatures) do not fight again within
`fight_cooldown_days` (1). A fight is `CreaturesFought`; the chronicle tells it (kind
`fight`, importance 2, 3 with 6 fighters or a death, once per pair of species a week); the
wire carries a `fight` event with winners, losers and fallen. No draw is made.

**Acceptance, measured** (2 years × 3 seeds, office schedule, `--set needs.enabled=true`;
N1–N3, N7, N8 from `tools.diagnose_life <run> --seed N --days 3` on the final save, run
`needs5-b`; N6 from `tools.fastforward --drought-day 600 --drought-days 30`, with and
without `--drought-control`; seeds 0, 1, 2):

| ID | Band | Step 3 (year 2) | Step 5 (default) | Verdict |
|---|---|---|---|---|
| N0 | unchanged | — | HEAD's state hash: v13 + 3 days, a new world after 400 days | PASS |
| N1 | ≥ 0.25 | 0.14, 0.16, 0.26 | 0.14, 0.12, 0.23 | FAIL (0 of 3) |
| N2 | ≥ 30% | 70%, 74%, 68% | 76%, 67%, 64% | PASS |
| N3 | 25–50% | 53%, 49%, 38% | 59%, 49%, 39% | 2 of 3 |
| N5 | < 20% | 0 of 3 | 0 of 3 worlds ended | PASS (3 seeds only) |
| N6 | ≥ 10 cells in ≥ 60% | — | drought 22.9, 8.1, 11.2 (2 of 3, 67%); control 5.3, 3.7, 5.7 | PASS (3 seeds only) |
| N7 | ≥ 40% (gregarious) | — | 0%, 15%, 10% (all creatures 10%, 8%, 21%) | FAIL |
| N8 | 100% | — | 16 fights in the windows, all with a winner, none repeated within the cooldown | PASS |

N6 is the shift of the largest species' centre (mean position) from the drought's first to
its last day; the drought takes the lakes from 599, 598, 147 cells to 318, 75, 20, while
in the control they grow to 879, 858, 238. **The control matters**: with the first drought
version (which dried everything) the largest species moved 21, 23, 17 cells in the drought
and 20, 21, 10 in the control: species' centres wander that far in a month anyway, and N6
as written does not tell the drought apart. With the defaults above it does (2 of 3 against
0 of 3); proposed for the owner: judge N6 against the same window without a drought, on
20 seeds.

N7: "gregarious species" are those whose members' mean GREGARIOUS is above 0.5; the share
is the median over the 432 ticks of the window. Groups stay small: of all creatures 8–21%
are in a group of 3 or more. GREGARIOUS drifts down (0.42–0.48 at year 2): what groups
give does not pay for their costs on this island. Tried, every other key at its default:
`cohesion` 1.5 → 5%, 6%, 12% of all creatures; 3.0 → 1%, 5%, 14% (a stronger cohesion
pushes the many below 0.5 apart as hard as it draws the few above together);
`cohesion` 1.5 with `group_link_cells` 6 → 12%, 13%, 28%. None reaches 40%; the defaults
stay at the milder point and the band was not moved. What should move it: a benefit of the
group large enough to be selected (vigilance today only copies a threat sense; nothing
protects a prey in a group), or founders landing gregarious. That is a choice of design for
the owner, not a tuning.

N1 does not move: travel to remembered water happens in 0.2–1% of the ticks (water is
mostly within the 24 cells it senses), so memory changes little where it was meant to.
With memory in, `water_sense_cells` could shrink toward the sense range (§13) so that
memory carries the commute; not tried here, it would change step 3's measured balance.

Fights: about 250–1400 over the inhabited part of the run, 2–4% of all deaths `fought`
(seeds 0, 1, 2: 15, 107, 73 of 2654, 4948, 3422). A pair fighting again only after a day
also means no fight can go on past it (N8 holds by construction; tested in
`test_needs_places.py`).

**Cost**: about 530 ms per sim-day on the PC with the run alone (needs5-a, step 3 was
about 700 on another load), 590–680 ms with three runs side by side; within M4.4's 600 ms
alone. A two-year run of three seeds took 265 s alone.

## 16. The renderer draws it (2026-11-12)

What the owner saw (§1) and what the scene does now, with the needs on (details in
`docs/design/renderer.md`, "The needs drawn"; decisions in ADR 0026):

| Seen | Now |
|---|---|
| No water | Lakes and springs from the `land` message, drawn by the sea's painter in the three views; they shrink in a drought and fill after rain with each day's land |
| No hunger or thirst | The hungry drawn thin, the thirsty panting, low, head hung; both slower. Drinkers walk to the shore and lap. Deaths of thirst go pale; the chronicle tells a species dying of thirst or hunger (`hardship`), the field guide counts them |
| Packs not packs | The Packs and Rivals mod draws the sim's groups (a group turns and strolls as one round its middle, a settled group of four or more keeps a nest); nothing made up when the stream has groups |
| Fights not fights | A sim fight: two ranks face to face, a stare, blows with sparks, the losers back off and limp while fleeing, the fallen fall |
| Going round | Measured on simulated paths: straight sim walks are drawn straight; the strolls round a still anchor (8–9 a minute) are cut to about one for a resting animal (`resting` on the wire) |

On the wire, all only with the needs on: `lakes`, `springs` (land); `water`, `drinking`,
`fleeing`, `resting` (creatures). In the sim: a `drinking` flag not saved, and the
chronicle's hardship count, saved only with the needs on (N0 unchanged; tested in
`sim/tests/test_needs_drawn.py`).

Limits seen in the frames: the sim's groups are small (2–3 members, up to 4 cells apart,
N7), so most of the island has no group to draw and a group is drawn as spread as the sim
has it; thirst is clearer moving (panting, slowness) than in a still.

## 17. The cost of the ground (2026-11-12, phase 9): built, and it does not make niches by itself

The owner's idea: walking costs by terrain, and each body pays differently, so some species
take the mountains (poor, with little competition), others the water's edge, and predators wait
at the pools. Built under its own switch, `[needs] terrain_cost = false` by default.

**As built.** `Terrain.slope` (height change per cell, derived on request like the water) and the
forest density (biomass over the closed canopy). The step's energy cost is multiplied by
`1 + slope_cost × slope × climb + forest_cost × density × bulk`, where `climb` and `bulk` come
from the body with no gene of its own (`creature.terrain_effort`): size, armour and swimming make
a slope hard, legs make it easier, a big body is hindered by a forest and a small one slips
through. Nothing changes with it off (N0 holds: the knobs at extreme values leave the state hash
alone). 9 tests in `sim/tests/test_needs_terrain.py`.

**N9, fixed before measuring:** among species with at least 5 living, those whose mean slope or
mean forest density over a 3-day window is at least 0.3 from the island's land average, both in
[0, 1]; `>= 3` species in `>= 80%` of seeds. `tools/diagnose_life.py` prints it, and also the count
at 0.15 with no verdict.

**Measured** (2 sim-years × 3 seeds, office schedule, needs on; seeds 0, 1, 2; same worlds with the
cost off and on):

| | cost off | cost on |
|---|---|---|
| N9 (species ≥ 0.3 from the island) | 0 · 0 · 1 | 0 · 0 · 0 |
| species at ≥ 0.15 (no verdict) | 11 · 4 · 12 | 6 · 1 · 8 |
| species with ≥ 5 alive | 11 · 13 · 12 | 6 · 9 · 11 |
| N3 over the world's life | 59 · 49 · 39 % | 67 · 57 · 32 % |
| N1 (straightness) | 0.14 · 0.12 · 0.23 | 0.15 · 0.14 · 0.25 |
| N4 (species apart in WATER_ECONOMY) | 1 · 1 · 2 | 1 · 2 · 1 |

**Reading.** N9 fails, and the cost makes the island *more* alike, not less: fewer species and
fewer with a distinct profile. The reason is in the design: a creature cannot see the cost.
Without a sense of the slope ahead it walks wherever it walks and the dear ground simply taxes
everyone; what sorts bodies is who dies, and that is too blunt. A niche needs a choice: the brain
has to be able to feel slope and forest and be rewarded for avoiding the dear ground, the way it
learned to go to water. Costs on by default `slope_cost 1.5`, `forest_cost 1.0` may also be too
heavy (starvation rises in two seeds of three); they were not retuned, because tuning a cost the
brain cannot respond to would only hide that.

**Step 2 (2026-11-12): the brain's terrain senses.** Built: four senses (the way the slope and the
forest density rise: `SLOPE_X/Y`, `FOREST_X/Y`), the brain 29 senses wide with the cost on (22
without the needs, 25 with them; `brain.fit_senses`, old saves read as zero weights), and a founder
instinct to keep off the ground that costs its body most (`instinct_terrain` × the body's climb
or bulk). 15 tests. It also found and fixed a bug of step 5: a save with nobody in it (a world
that has just ended) did not load with the needs on.

Measured the same way (2 sim-years × 3 seeds; (population, predators, species alive) at the end,
then N9 = species ≥ 0.3 from the island on slope or forest, N1 = median straightness):

| Run | Costs (slope/forest) | Instinct | End (pop, predators) per seed | N9 | N1 |
|---|---|---|---|---|---|
| no cost | – | – | (180, 29) (197, 32) (203, 30) | 0 · 0 · 1 | 0.14 · 0.12 · 0.23 |
| senses, strong | 1.5 / 1.0 | 2.0 | (0, 0) (174, 0) (179, 7); seed 0 **extinct** | – · 0 · 7 | – · 0.09 · 0.09 |
| senses, mild costs | 0.6 / 0.4 | 2.0 | (66, 0) (172, 0) (197, 28) | 2 · 0 · 5 | 0.08 · 0.09 · 0.07 |
| A: mild, weak instinct | 0.6 / 0.4 | 0.5 | (189, 27) (200, 31) (206, 31) | 0 · 0 · 1 | 0.14 · 0.11 · 0.17 |
| B: full, weak instinct | 1.5 / 1.0 | 0.5 | (191, 26) (189, 28) (208, 31) | 0 · 0 · 0 | 0.12 · 0.12 · 0.16 |

**Reading.** A strong instinct makes niches (7 species in one world at ≥ 0.3) but at the price of the
ecology: hunters, who have to go where the prey is, are shut out of the dear ground and die out, and
a world went extinct. A weak instinct keeps the ecology and makes no niches. N9 fails everywhere
(it needs `>= 3` species in `>= 80%` of seeds), N1 does not improve, and N5 is broken by the strong
setting. Avoiding dear ground is a knife-edge, and the cost alone is the wrong lever: it only
*punishes*. The owner's picture had a reason to go to the mountains (fewer rivals) and to the water
(prey), which the cost does not give.

**Next (not done), a reason to be somewhere:** make the ground matter to the hunt. The kill chance
(`creature.kill_chance`) would fall for prey standing where the hunter's terrain effort is higher
than its own (a small climber on a slope, a small body in a forest is hard to catch), and rise for
prey at a pool. Then a mountain is a refuge from hunters, a forest from big ones, and a pool a
hunting ground; each is a niche with a benefit, not only a tax. The `terrain_cost` code stays (off
by default); the strong instinct should not become a default.

## 18. Switching the needs on (2026-11-12, phase 10)

The owner decided (2026-11-12) that the needs are for **new games**, so the worlds already
played run on as they are. The switch is in the launcher, per game (ADR 0026, "Switching the
needs on from the launcher").

**As built.**

- `profile.json` has `needs` (false for every game made before) and `terrain_cost` (false; set
  in the file only, not offered in the launcher, since alone it makes no niches, §17). Anything
  but true or false reads as false.
- A game with `needs` is launched with `config.toml` in its folder, written anew (atomically) at
  every launch: the mode's config (`fast_life.toml` or `terrarium.toml`, neither has `[needs]`)
  followed by `default.toml`'s `[needs]` section with `enabled = true`, every other key at
  `default.toml`'s value; `parse_config` checks it first. With `needs` off the mode's config is
  passed exactly as before, and a `config.toml` left from a time it was on is removed.
- **A new island.** The 400-year island (`data/local-400y`) evolved with the needs off: its
  creatures have no instinct for water. With the needs on, `desktop.bootstrap_fast_world` does not
  inherit it and builds one with `deploy/bootstrap_400y.py` under the game's `[needs]`: 400 years
  of land and plants, then 570 days of creatures, as the 400-year island was made, from a seed
  drawn from the game's name (two games, two islands). If no attempt of the four reaches 25
  creatures of two species, the best is kept, not the last.
- The launcher's **Life** panel switches it for the chosen game, says what changes and that it is
  meant for new games; a game that already has saves warns, plainly, that its animals evolved
  without thirst and many would die of it. The **New game** form has the box ticked. While a new
  island is evolved the launcher stays open and says so, closing on the first save. The game
  window's title ends in "· needs on".

**Measured on the owner's PC (legion).** Building a needs island, 570 days: 212 s, 219 s, 243 s
and 182 s on four seeds (215, 192, 195 and 147 creatures; 11 to 16 species alive), 30–60 s of it
land and plants; through the desktop app's own code, alone on the machine, 357 s (174 creatures,
14 species): the creatures' part runs from 124 s to 299 s by island. Hence "3 to 6 minutes" in
the launcher. A shorter build was tried and refused: with 120 days the island starts in July, it
is never green enough for founders, and no creature lands. One build (seed of a test game) left
15 creatures after its four attempts and saved the last of them; the same seed built again had
147: the build follows the wall clock, so it differs each time. The best attempt is kept since.

**Live check** (`runs/fase10/live_needs.py`: a game made and launched through the launcher's
API, its island built by `bootstrap_fast_world`, the embedded server at x360, `/stream` recorded
for 12 real minutes, 72 sim-hours, island date 12-15 November 2426): every creatures message
carried `water` and `groups` (1442 of 1442); the land message carried lakes (354 lake cells of
38400) and 115 springs; 145 creatures drank, 18 groups were seen; 174 creatures at the start, 132
at the end; deaths 28 starved, 18 killed, 3 drowned, 1 of thirst (none fought). The scene draws
the lakes inland in all three views. The fall in numbers is the November cold (starvation leads),
and only one death of thirst in three days says these founders' young have learnt water. The
earlier run on the 15-creature island: 8 left after 48 sim-hours, 6 starved, none of thirst,
no group (too few to make one).
