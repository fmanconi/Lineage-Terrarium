# Creatures

Creatures are individuals: a position, an energy reserve, an age, a genome, a brain with
what it has learned, and rare-gene slots. Implemented in `lineage_sim/fauna/` (M4, M5);
every number below is a
`[fauna]` key in `sim/config/default.toml`. Fauna ticks every 10 sim-minutes; smooth
movement between ticks is the renderer's job.

## Genome

Fourteen genes in `[0, 1]`: eleven body genes, then three for lifetime learning (M5). All
count toward mate compatibility and genetic distance.

| Gene | Gives | Costs |
|---|---|---|
| `SIZE` | mass: more attack, defence, reserve, lifespan, bite | more food; slower to mature |
| `DIET` | 0 digests plants … 1 digests meat (and hunts from 0.15) | the other diet |
| `LIMBS` | 0–4 leg pairs: two walk best, more carry armour better | energy; drag in water |
| `SPEED` | top speed on land and in water | energy |
| `ARMOUR` | defence against attacks | energy, speed |
| `SENSE` | perception range | energy |
| `AQUATIC` | swims fast and does not drown | slow on land, energy |
| `JAW` | attack power and grazing rate | energy |
| `BROOD` | many young per brood | each young starts with less |
| `HUE`, `PATTERN` | looks (body colour; one of twelve markings); count toward mate compatibility | — |
| `LEARNING` | learning rate during life | basal burn (`cost_learning`) |
| `EXPLORATION` | steering noise to learn from, fading with age | noisier steering |
| `SOCIAL` | share of its mother's plant preferences a newborn takes on | — (free) |

With `learning = false` the three learning genes do nothing and cost nothing.

**With `[needs] enabled`** (ADR 0026, `needs.md` §14) the genome has four more genes after
these, 18 in all: `WATER_ECONOMY`, `RESERVE`, `RANGE` and `GREGARIOUS` (`NeedsGene`). Each
acts as its distance from 0.5, where it changes nothing; `RANGE` and `GREGARIOUS` count
neither toward mate compatibility nor toward the genetic distance, and no gene of the four
gives a syllable of a name. With the needs off the genome stays the fourteen above.

Sixteen-bit **rare-gene slots** are inherited bit by bit (each from one parent) and
occasionally gained or lost at birth; eight of them carry the rare genes below (M7).

## Phenotype

`fauna/phenotype.py` is the single definition of what the genes mean: mass, leg pairs,
land and swim speed, sense range, resting burn, cost per cell travelled, energy capacity,
grazing rate, plant and meat efficiency, attack, defence, lifespan, maturity, brood size,
learning rate, exploration, and social copying.
Bigger and better-equipped always burns more. How each gene shows on the body (a plan
per kind of animal, picked by leg pairs, water, armour and speed) is in `renderer.md`.
The renderer draws bodies from the same
values: `renderer/src/creatures/phenotype.ts` is a port, held to the sim by the 15
specimen genomes of `sim/tests/fixtures/phenotypes.json` with their expected values and
the config they were computed with (R2). The keys the function reads are `CONFIG_KEYS`;
a test fails if it reads any other, since the renderer would not have it. With the needs
on it reads `NEEDS_CONFIG_KEYS` of `[needs]` too, sent as the fauna message's
`needs_config`, and the fixture's `needs` block holds 13 specimens of 18 genes.

## Brain

A small neural net per creature, inherited and mutated. It only steers:

- **Senses** (22): energy, plant food underfoot, direction of better food within sense
  range, direction of the nearest prey (when hungry), threat, mate (when ready to breed)
  and creature of its own kind, direction of land, being in water, crowding, and (M5)
  where there is more low growth (lichen, grass), more woody growth (shrub, trees) and
  more carrion (smelled through its scent). A creature sees plant form, never plant
  defence.
- **Output**: a steering vector. Speed follows from the body and the ground.
- **Instincts**: founders arrive with direct sense-to-steering weights (go to food, chase
  prey in proportion to their diet, flee threats, go to a mate, stay on land or in water,
  keep some distance from their own kind); none for the plant-form senses, whose innate
  weights evolution sets. Evolution changes them; a hidden layer lets
  behaviour come to depend on state.
- **Roaming**: each creature keeps a heading that drifts slowly, so one with nothing to
  steer by covers ground instead of jittering in place.

## Lifetime learning (M5)

Every creature also learns during its life. What it learns is a **gain on each
directional sense** (food, prey, threat, mate, land, its own kind, low growth, woody
growth, carrion): how strongly to follow it. The plant-form gains are where learning can beat
instinct: which form is safe to eat depends on the place (defence differs between
forms from region to region), so genes can only carry a general bias, held in the
inherited weights on those senses, and learning corrects it locally. Senses are directions on the map, so a gain is the only thing about them
worth learning on an island with no preferred compass direction (an earlier version
that let 50 weights learn fitted noise into fixed directions and drifted).

- **Rule**: node perturbation (REINFORCE). Slowly varying noise (`exploration_hours`)
  is added to the steering drive; an eligibility trace (`trace_hours`) accumulates
  noise · sensed direction per gain; each tick the gains move along their trace by
  learning rate × (reward − baseline). Reward is the tick's energy balance from eating
  and moving, as a share of capacity per hour; the baseline is its running average
  (`baseline_hours`). Gains fade with `forget_hours` and stay within `learned_max`.
- **Learning from meals** (associative, like taste aversion): after each bite of plants,
  the learned gain on that plant form's sense (low or woody growth) moves by how much
  better or worse the bite was than the creature's usual meal (`meal_learning_gain`,
  `meal_memory_hours`). One clear signal per bite: this, not the steering noise, is what
  lets a creature pick up which form is safe where it lives.
- **Diet traditions** (social learning): at birth a newborn takes on its `SOCIAL` gene's
  share of its mother's learned plant preferences (only those). Its own meals confirm or
  correct them; forgetting fades what is never confirmed. Copying is free; whether it
  pays is left to evolution (Rogers' paradox: it pays only alongside learning one's own).
- **Exploration fades with age** (`exploration_fade_hours`, `exploration_floor`): full
  at birth, like juvenile play, down to a floor in adults, so grown creatures stop paying
  for noise they no longer learn much from.
- **Genes**: `SOCIAL` (diet traditions, free); `LEARNING` (rate, costs basal burn) and `EXPLORATION` (noise; its cost is
  noisier steering). Both count toward compatibility and genetic distance.
- **Not inherited**: newborns start with no learned gains; evolution sees only innate
  weights (the setting for a Baldwin effect).
- **Off switch**: `learning = false` is the M4 brain: no noise, no learning, no cost.
- **Measures**: a creature is *competent* from the first time its day-averaged energy
  balance stops being negative. When its youth ends (maturity or death) a
  `JuvenileGrown` event reports what it ate and burnt while young, its competence age
  and its generation (0: arrived from elsewhere).

Background and references (Baldwin effect, when learning evolves, evolved plastic
networks, predator–prey coexistence): ADR 0009, "References".

## Life

- **Energy**: resting burn, a cost per cell travelled, and a heavy cost for land animals
  in water, except in the shallows, where anyone can wade (M11, `wading_depth` 0.03, the
  algae's shelf). A creature with no energy left dies (starved, or drowned if in water).
  Hunters (diet at or above `predator_min_diet`) rest at a fifth of the resting burn
  (`hunter_rest_share` 0.2, M11): they wait between kills, as real predators do, so a
  pack outlasts the lean spells when the herd dips; moving costs them the same.
- **Fire** (R4): a creature on land in a burning cell loses `fire_damage_per_hour` (1.0)
  of its capacity an hour, so an hour in a fire kills it (burnt; no carrion). Swimmers
  are safe.
- **New rock** (R4, round 6): a volcano's cone rising or a crater forming (natural or the
  meteor's) kills every creature within `[fauna] blast_kill_reach` (1.0) × its radius
  (`Fauna.observe`; nothing to scavenge). The meteor's own blast reaches further
  (`[presence] meteor_blast_factor`).
- **Grazing**: through `Flora.graze`. Roots and stubble are out of reach, so pasture
  regrows; defended plants refuse part of each bite, and what is eaten is worth less:
  energy × (1 − `defence_toxicity` × defence gene). Grazers cannot sense defence.
- **Seeds in guts** (M11, schema v13): a grazer eating a fruiting plant swallows one of
  its seeds at `gut_seeds_per_hour` (0.5 an hour of full bites; one at a time) and drops
  it where it is `gut_passage_hours` later (12 h, 0.5–1.5× at random). The seed takes as
  any plant's does (`Flora.drop_seeds`): it must suit the site and win against what grows
  there. Herds carry fruiting plants along their routes; a seed dies with its carrier.
- **Hunting**: a creature with diet ≥ 0.15 attacks the nearest creature of another kind
  in reach that it is strong enough for, but only while hungry. Its own kind (those it
  could mate with) it spares, unless they eat far more plants: a diet gene at least
  `prey_diet_gap` (0.3) below its own (M11, the owner, 2026-10-23; cannibal morphs, as in
  spadefoot and salamander larvae). So a lineage of the herd that drifts toward meat finds
  prey in the herd itself, and hunters can arise again after the last pack dies. What it
  digests: plants `(1 − diet)^diet_exponent`, meat `diet^meat_diet_exponent` (both 1.0;
  below 1, generalists absorb more, ADR 0019 "Two islands, and why"). A hit kills with a
  probability that grows with attack over defence and with the hunter's speed over the
  prey's.
- **Cover** (M11): prey standing among plants taller than it reaches (see "Reach") is
  hidden by the share of the plants' height above its reach, times their density
  (biomass over `[flora] closed_canopy_biomass`). A kill's chance is × (1 −
  `cover_protection` (0.6) × hidden). Small bodies hide in shrubs and forest, large ones
  cannot: size trades browsing the trees against hiding in them. A refuge steadies
  predator and prey (Křivan 2013, ADR 0009). `cover_protection` 0 turns it off.
- **Reach** (M11): a creature reaches plants up to `reach_at_unit_mass` (0.5) ×
  mass^(1/3) in the plants' height units (`Flora.stature`: grass about 0.2, shrubs to
  0.6, trees to 1, emergent crowns 1.5), so about 0.3 at the smallest size, 1.0 at mass
  8, and more for giants. Of a taller plant it bites `browse_floor` (0.3) of a full bite
  (low leaves, seedlings) plus the rest in proportion to the share of the plant's height
  it reaches, and it smells that plant's food the same way, so a small grazer heads for
  the grass it can eat rather than a forest it cannot. Large bodies get food small ones
  cannot reach; forests are browsed less. `browse_floor` 1 turns it off. No saved state.
- **Food at sea** (M11): algae grow on the shallow sea (`plants.md`). A creature eats
  them wherever it swims and no plant stands, like a plant meal worth
  `[flora] algae_meal_share` of one. It smells them in proportion to its ease in water:
  its `AQUATIC` gene, or fully if it carries `AMPHIBIOUS`. The food it senses is land
  plants + ease × algae, so a land animal is not lured out to sea. Algae are no plant
  form: meals of them teach nothing about low or woody growth.
- **Carrion**: the dead leave remains on land, in units of meat mass: what a hunter could
  not eat of its kill, and `carcass_share` of the body of those that starved or died of
  age (the drowned are lost). Remains rot (`carrion_decay_hours`). Creatures that digest
  meat (diet gene ≥ 0.15) eat carrion where they stand (`scavenge_rate`), and smell it
  through a scent spread over `carrion_scent_cells`. It feeds young and unlucky hunters
  between kills, and gives half-meat diets a niche. Founders arrive with an instinct for
  carrion in proportion to their diet.
- **Nutrients** (M11): what creatures eat returns to the soil. A land cell gains
  `dung_fertility` (0.05) fertility per unit of plant biomass eaten there, and
  `carrion_fertility` (0.2) per unit of carrion mass that rots there (not what is
  scavenged). Herds keep their pastures fertile; a kill leaves a rich patch where
  taller plants can take hold. Saved state is the terrain's fertility, as before.
- **Breeding**: two adults whose genomes differ by at most `compat_distance`, close
  together, both well fed and past their cooldown, have a brood. Each parent invests
  energy; the young share it. Genes cross over and mutate. An adult that finds no mate
  for six days clones itself at a higher cost.
- **Ageing**: lifespan grows with mass (about 45 days for mass 1).
- **Caps**: 200 creatures, plus 32 predators counted apart so a full herd cannot crowd
  them out. They are soft (M11): a pair that may breed first waits, longer the closer
  its kind is to its cap (about 8 hours at half the cap, 3.5 days at 80 %, none at all
  on a sparse island), so births answer to deaths rather than stopping dead at the cap.
  The caps stay as ceilings.

## Arrivals

- **Founders**: 40 small-to-medium land-walking plant eaters of one species land once
  half the land carries well-grown plants, in spring or summer. They come again only if
  the landing dies out within 30 days; once life is established, a total extinction ends
  the world (M10, ADR 0018) and the founders land on the next continent.
- **Hunters**, the second wave of founders (M11, ADR 0019): once the herd (every
  creature that is not a predator) reaches 120, a pack of 8 of a hunter species (land
  walkers with jaw, legs and senses to match) lands in spring or summer, once per world,
  by a member of the herd drawn at random (`hunter_landing_cells`), its size gene the
  herd's mean plus `hunter_size_margin` (0.1): hunters that follow a herd, built for it.
  The ark's hunters land and are built the same way. After that predators live, evolve again from the herd, or
  come by the ark.
- **No strangers** since M11 (the owner, ADR 0019): the island is closed, and every
  species descends from its founders or the ark. Strangers (`immigrant_groups_per_year`,
  six groups of eight a year until M11, half of them hunters) remain as a switch for
  comparison runs.

Every creature remembers the genome its lineage arrived with; its distance from it is
the measure of evolutionary drift.

## Species (M6)

A species is a cluster of similar genomes: creatures linked, directly or through others,
by genetic steps of at most `link_distance` (0.035, mean gene difference over all 14
genes, learning genes included). That is finer than who can mate (`compat_distance`
0.10): a whole herd can interbreed through intermediates and still hold several species.
Decisions, alternatives and the sweep behind the numbers: ADR 0012.

- **Daily census** (`species.py`, after fauna at midnight; no randomness). Every living
  creature keeps the species it was given. A newcomer joins the species of its nearest
  relative: the genetically closest labelled creature of its lineage (the arrival it
  descends from through its mother). A lineage the island has not seen (the founders,
  the hunters, each group the ark brings) founds a new **root** species.
- **Splits.** When a species' members fall into separate clusters of at least
  `min_members` (8; 5 for predator species, whose numbers have their own cap) and stay apart for `split_days` (3 days), the largest group keeps the
  species and every other one becomes a **daughter** species. Smaller strays stay; a
  separation that heals within the week does not count.
- **Extinction**: the last member died.
- **Names** are read off the genome: a syllable is an onset chosen by one gene and a vowel
  by another. A root species has three syllables, from (size, diet), (limbs, speed) and
  (hue, pattern). A daughter keeps its parent's first two syllables and adds one for the
  gene it diverged on most (the gene picks the onset, its value the vowel), so a lineage
  shares a stem: a daughter of *Malesha* that diverged most on its senses, to keen ones,
  is *Maleku*. Names are unique within a world.
- **Phylogeny**: one record per species that ever lived (parent, lineage, born,
  extinct, members, peak, founding and current mean genome, name); ids are never reused
  and parents are always older, so it is a forest with one root per arrival.
- **Outputs**: `SpeciesBorn` and `SpeciesExtinct`, for the chronicle (M9);
  `Species.labels_now()` gives every creature's species at any tick (for the renderer).

Measured (M6 report): about 7 species alive once the herd has spread, a split a month;
herbivores split most; predator lines branch too (51 splits in 20 seeds × 3 years, from
groups of 5), though predators still starve often and depend partly on new arrivals;
omnivores are rare strangers (ADR 0012, "By diet class").

## Rare genes (M7)

Each rare gene is one bit of the creature's slots (`lineage_sim/rare.py`,
`CreatureRare`): an extreme bonus at a real cost, and a visual signature for the
renderer. A newborn gains each with probability `rare_gain_probability` (0.0005) and
loses one it inherited with `rare_loss_probability` (0.02); arrivals carry none. Every
rare gene also costs resting burn, like a body gene (`*_burn_cost` × basal_rate ×
mass^0.75). Numbers are `[fauna]` keys.

| Gene | Bonus | Cost | Signature |
|---|---|---|---|
| `VENOM` | attack × 3: a hunter kills prey far larger than itself | burn | `venom`: bright fangs |
| `TOXIC` | warning colours: a hunter's kill chance × 0.2 | burn | `warning`: bold bands |
| `GIANT` | mass × 2, with everything that scales with mass (reserve, attack, defence, speed, lifespan) | burn (mass and extra), matures 1.5× later | `giant`: drawn larger |
| `LONGEVITY` | lifespan × 2, maturity unchanged | broods halved (at least one young), twice the wait between broods, burn | `elder`: grizzled |
| `AMPHIBIOUS` | walks as a land animal and swims as a swimmer; no struggle in water | burn | `gills` |
| `HIBERNATION` | torpid in winter (and in darkness, M8) while its reserve is above 30 %: burns 20 %, ages at 25 % | torpid: does not move, eat or breed, cannot flee; burn | `coat`; curled while torpid |
| `PHOTOSYNTHESIS` | energy from sunlight on land (less under a canopy) | land speed × 0.7; burn, so it starves faster in the dark | `leaves`: green tint |
| `GLOW` | in darkness sees others at full range | in darkness everyone sees it at full range (hunters too); burn | `glow` |

The rare genes act **beside the phenotype**: `phenotype()` is a function of the genes
only (the renderer ports it), and `rare.adjust` changes the carriers' body values
afterwards (`rare.body_of`); `Fauna.body` holds the result. What is not a body value is
read by the fauna tick: torpor (`Fauna.torpid`), sunlight, sight in the dark, the kill
odds of toxic prey, and amphibians' ease in water.

**Darkness** comes from the owner's presence (M8, `docs/design/presence.md`): every ten
sim-minutes the presence model hands the creatures the light of the moment
(`Fauna.set_daylight`). In the dark every creature sees others out to `night_sight` (0.3)
of its sense range, scaling up to the full range in daylight; smell is unaffected. Glow
sees and is seen at full range, photosynthesis lacks light at night and over weekends,
and hibernators go torpid whenever the light is below `hibernation_daylight` (0.2): every
night, while fed. A world that never hears of its owner stays lit, as before M8.

The renderer draws each gene by its signature key (`rare.CREATURE_SIGNATURES`,
`rare.signature_table()` for the wire protocol); only `GIANT` changes the body's size.
Decisions: ADR 0015.

## Measured behaviour (M4 report, 20 seeds × 3 sim-years)

See `reports/M4-fauna-evolution/`. Targets from CLAUDE.md §8, and how they are read:

- Total extinction in `[< 20%]` of seed-years: the last creature died at some point in
  that year.
- Mean genetic distance from the ancestors rising: higher at the end than at two thirds
  of the run, in ≥ 80% of seeds.
- Herbivores and predators present at year 3 in `[≥ 60%]` of seeds: at least 3 of each.

## Open

- M5 (done, ADR 0009): learning tracks the local plants (diet fit +0.29, positive in 20
  of 20 seeds), but the feeding gain it buys is small (about +5 %); evolution keeps the
  learning rate low; learning shields the genes (the inherited diet bias stays lower
  than without learning), so there is no Baldwin trend.
- Predator lineages are cyclic: they persist on the island for up to about 16
  generations, and are fewer late in learning worlds than in non-learning ones. Hunters
  died mostly of starvation (half before maturity); with scavenging they are present
  about as often as in M4 (≥ 3 predators in 60 % of years 1–3).

- The mean diet gene of the founders' descendants stays near 0.1 or below: herbivores
  never evolve into predators (no omnivores in any run); hunters only come from arrivals.
- Until M11 creatures grazed every plant form alike; since M11 tall plants are partly out
  of reach of small bodies ("Reach"), and small prey hides in them ("Cover").
- Food at sea came with M11 (algae, above); before it, swimmers had to feed on land and
  the `AQUATIC` gene never found a niche. Algae alone did not change that (D1 for
  swimming at 1 seed in 20 with or without them), hence wading on the shelf (ADR 0019).
- Seeds carried by the grazers that eat fruit came with M11 (schema v13), after R4.
- M11 open: whether the founders' descendants ever become omnivores or hunters now that
  cover, reach and carrion shape the niches and no strangers bring hunters (D1 for diet
  rose to 0.45–0.60 of seeds with them, strangers still landing).
