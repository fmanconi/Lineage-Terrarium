# 0026 — Needs: thirst beside hunger, as an extension that is off by default

- **Status**: accepted in part: steps 2 and 3 built (2026-11-11), step 4 (the genes) built
  (2026-11-12), step 5 (memory, drought, groups, fights) built (2026-11-12), the renderer
  drawing water, needs, groups and fights built (2026-11-12); climate still to come
- **Date**: 2026-11-11

## Context

The island has one need (energy) met from sources that lie almost everywhere. Measured on
3 seeds × 2 sim-years (`tools/diagnose_life.py`): adults go round in circles (6–7% of the
path they walk is net displacement), packs and duels exist only in the renderer, nothing
makes a species move. The owner (2026-11-11): hunger and thirst should be parameters that
shape species — hunger draws them to some resources, thirst to others, and species adapt
to drink much or little. The evolutionary parameters come first; the game's logic is built
around them.

## Decision

1. Needs are one mechanism (`docs/design/needs.md` §3): reserve, drain, source, sense,
   urgency. Hunger is the existing one; thirst is the first new one. Cold comes later.
2. Fresh water is lakes and springs (rivers later). The sea is not drinkable. Meat
   carries water, so predators drink less.
3. Four new genes with costs: `WATER_ECONOMY`, `RESERVE`, `RANGE`, `GREGARIOUS`.
4. Groups and fights move into the simulation (found by clustering, resolved with a cost
   and a tie-break); the renderer draws what the sim says.
5. It ships under `[needs] enabled = false`. With it off, saves and M2–M11 results do not
   change. Turning it on for a world is a choice; new rules apply to new worlds.
6. Acceptance bands are in the design page §11 and are set by the owner before a run.
   N3 (deaths by thirst and starvation, share of all deaths) is `[25–50%]`, set by the
   owner on 2026-11-11; the others are still proposals.

## Consequences

- A schema bump and a migration with a frozen fixture; the wire format grows.
- M11's tuning does not hold with needs on: a new tuning round and a report are needed.
- Climate events and the seasons mod come after, using the same mechanism.
- Not decided: whether and when to turn it on for the running worlds.

## Step 3 (thirst, the water senses, rest), 2026-11-11

Decided while building it (numbers in `docs/design/needs.md` §13):

1. **Saves without a schema bump.** The water reserve (`fauna.water`) and the thirst count
   (`tally.thirst`) are written only with the needs on; `set_state` reads a save without
   them as every reserve full. With the needs off nothing new is saved and no new draw is
   made: the state hash is the one the code gave before (checked on the v13 fixture). The
   genes of step 4 change the genome and will bump the schema.
2. **The brain grows only with the needs on**: 22 senses off, 25 on; the layout of the
   weights is read from their width. Brains of a save written off get the new senses with
   zero weights when loaded on (`brain.widen`), as the phase asked; such a world's creatures
   do not yet know to drink, and many will die of thirst before evolution teaches them.
   Loaded off again, brains lose the senses (`brain.narrow`). Thirst is not a learned gain.
3. **Water is sensed further than the sense range** (`water_sense_cells` 24) and the
   thirsty that sense none search: without memory of places (§6) the first runs lost two
   worlds of three to thirst far from water. A stand-in for memory, to shrink when it comes.
4. **Meals carry water** in amounts that make thirst a pressure, not the main killer:
   fresh plants about half a grazer's resting need, meat more than a hunter's.
5. **Rest is broken by a sensed mate or threat**; otherwise the satiated stand still. The
   first version stopped two ready mates six cells apart, against the phase's rule.
6. The defaults (rest at energy 0.55, water 0.5, still below 0.5) are the point, of those
   tried, that met N2 and N5 in every seed and N3 in most. N1 is not met (0.14, 0.16, 0.26
   against 0.25). The bands were not moved.

## Step 4 (the four genes and their costs), 2026-11-11

Decided while building it (numbers in `docs/design/needs.md` §14):

1. **Still no schema bump.** The step-3 note expected one for the genome; it is not needed
   and would change every save of a world with the needs off. The genome is 14 genes wide
   with the needs off and 18 with them on (`genome.gene_count`); the fauna state carries
   `gene_count` only with the needs on, and a save without it is read as 14 genes. Genomes
   are then fitted to the world's width (`genome.fit_width`): the four genes are added at
   0.5 or dropped. Species rows take the width of the population's genomes, read from
   their size. With the needs off nothing new is saved and no draw is added: the state hash
   is HEAD's (v13 fixture + 3 days; a new world after 400 and after 520 days).
2. **Every needs gene acts as d = 2 × (gene − 0.5)**: at 0.5 the body is exactly step 3's,
   so "neutral" is the founders' centre and what an old save reads. Each end gains one way
   and pays another (WATER_ECONOMY: drain against speed and breeding pace; RESERVE: water
   and energy store against speed and resting burn).
3. **RANGE and GREGARIOUS are cost alone** until step 5 gives them memory and groups: a
   small brain upkeep (`cost_range`, `cost_gregarious`, 0.03, centred like the others so a
   gene below 0.5 burns a little less). Selection is expected to push them down slowly;
   step 5 is where they earn their keep. The crowding cost of the spec (§4) is left to
   step 5: without a drive to seek its kind a gregarious creature is no more crowded.
4. **The genetic distance** (mating and species) counts WATER_ECONOMY and RESERVE, the
   signs of a water strategy, and not RANGE nor GREGARIOUS, which do nothing yet. It is
   the mean over the 16 genes counted, so a body gene's difference weighs 14/16 of what it
   did and species are a little coarser in a world with the needs on. Names come from the
   14 body genes only.
5. **Founders** draw the four genes per species as 0.5 + N(0, `founder_gene_spread`), from
   the fauna stream (the stream the genes already use; no new stream), then spread round
   it as every gene does.
6. **The wire** names the four genes after the body genes and carries `needs_config` only
   with the needs on; the renderer's port computes the same bodies (13 needs-on specimens
   in `phenotypes.json`, the 15 old ones unchanged) and draws looks from the body genes.
7. **Measured, 3 years × 3 seeds** (needs §14): no gene goes to 0 or 1 (the costs are not
   lopsided); N2 and N5 pass, N3 1 of 3, N1 0 of 3, N4 0 of 3 (1 species pairwise ≥ 0.3
   apart in every seed). A control with the genes inert spreads species further apart by
   drift alone, and stronger costs widen the spread only a little: on an island whose
   water is the same everywhere and never fails, the costs select toward one middle value.
   The defaults are the milder point; the bands were not moved. N4 is to be judged after
   memory (step 5) and droughts (step 6), on 20 seeds and against the inert control: a
   proposal for the owner.

## Step 5 (memory, drought, groups, fights), 2026-11-12

Decided while building it (numbers in `docs/design/needs.md` §15):

1. **Still no schema bump.** Memory, census labels, flight, fight cooldowns (fauna), the
   dry count and the depth lost (terrain), the next group id (species) and a staged
   drought (weather) are optional keys written only with the needs on (the drought only
   once one is staged); a save without them reads as nothing remembered, no group, no
   drought. With the needs off the state hash is HEAD's (v13 + 3 days; a new world after
   400 days), checked by hand against hashes recorded before the code.
2. **Groups are found by the species census** (daily, `species.find_groups`), which hands
   species and groups to the fauna (`Herd.set_census`); the fauna keeps them per creature
   so that a save resumes bit for bit, and newborns take their mother's.
3. **Fights need no draw**: who fights, who wins and the tie-break (age, energy, id) are
   deterministic; a pair of sides waits a day before it can fight again, so every fight
   has its outcome at once (N8). Fights are between species only, at water or food both
   need; a clearing is read as food two hungry rivals share, not a place of its own.
4. **Travel reuses the water sense and the heading**: the sim sends no travel order; the
   renderer's travel mode already follows a sim position that runs ahead.
5. **Drought is weather felt by the lakes**, and a `Drought` input event stages one for the
   tools; the island's own weather is unchanged. A spell of rain all but resets the dry
   count (the first version, one day back per hour of rain, drifted into lasting drought).
6. **Measured, 2 years × 3 seeds**: N0, N2, N5, N8 pass; N6 passes (2 of 3) while its
   control without a drought does not (0 of 3), so N6 should be judged against that control
   (a proposal for the owner, as for N4); N1 0 of 3, N3 2 of 3; N7 fails (gregarious species
   0–15% in groups of 3, against 40%): groups do not pay for themselves and GREGARIOUS
   drifts down. Stronger cohesion and a wider link were tried and did not reach the band;
   the bands were not moved. Making groups pay is a design choice left to the owner.

## The renderer draws what the sim says, 2026-11-12

Decided while building it (`docs/design/renderer.md`, "The needs drawn"):

1. **The wire grows only with the needs on**: the land message's `lakes` (depth) and
   `springs`; the creatures message's `water` (sixteenths), `drinking`, `fleeing` and
   `resting`. The sim's fauna gains a `drinking` flag that is not saved (who drank in the
   last tick), and `fleeing` reads the saved flight time: no state is added, no draw, and
   with the needs off every message and save is as before.
2. **Lakes are drawn as the sea's water** by lowering them in the heights the painters
   read (`terrain/lakes.ts`), so one painter (CPU or GPU, cached as before) draws sea and
   lakes alike in the three views, and walkers keep to lake shores as to the coast. The
   cost: a lake sits in a hollow three cells wide, its rim sand and grass even among rock.
3. **A need is shown in the body, not by an icon** (the owner left the choice): thin when
   hungry, panting, low and head hung when thirsty, slower either way; drinking is drawn
   as eating, at the shore. The chronicle tells a species dying of thirst or hunger (kind
   `hardship`, counted per species only with the needs on, the count saved only then: N0
   holds), the field guide counts them; the name card does not change with needs.
4. **Groups and fights come from the sim** when the stream has them: the Packs and Rivals
   mod makes no pack, nest, face-off or duel up then; a nest marks a settled group of four
   or more. A fight is staged as two ranks face to face that trade blows; how long it is
   drawn is the renderer's (the sim settles it in one tick).
5. **Resting is drawn as standing**: measured, the renderer's strolls round a still anchor
   (8–9 a minute) were the going round left once the sim rested its satiated; a resting
   animal strolls about once a minute.

## Switching the needs on from the launcher, 2026-11-12

The owner decided (2026-11-12) that the needs apply to **new games**, with no risk to the
worlds already played. Decided while building it (`docs/design/needs.md` §18):

1. **Per game, in its profile**: `profile.json` gains `needs` and `terrain_cost`, both false
   for every game made before (and for anything that is not true or false). The launcher's
   form ticks `needs` for a new game; `terrain_cost` is set in the file only, since alone it
   makes no niches (§17).
2. **A config of the game's own**: with `needs` on, the launcher writes `config.toml` in the
   game's folder at every launch (atomically, so it never falls behind `default.toml`): the
   mode's config (`fast_life.toml` or `terrarium.toml`, which have no `[needs]` of their
   own) followed by `default.toml`'s `[needs]` section, comments and all, with `enabled`
   on. It is parsed before it is written. With `needs` off the launcher passes the mode's
   config exactly as before and drops a `config.toml` left from a time it was on.
3. **A new island, not the 400-year one**: that island's creatures evolved without thirst
   (zero weights on the water senses). With the needs on, `bootstrap_fast_world` builds the
   game's own island with `deploy/bootstrap_400y.py` under the game's `[needs]`: the same
   400 years of land and plants, then the same 570 days of creatures, from a seed drawn from
   the folder's name, so two games are two islands. A shorter run was tried and refused:
   120 days start in July, the island is not green enough for founders and none land.
   If none of the build's four attempts reaches 25 creatures of two species, the best is
   kept, not the last (one test island had been left with 15).
4. **An old world may be switched on**, with a plain warning: its animals have no instinct
   for water and many die of thirst before their young learn it. Nothing stops it; the
   owner decides per game.
5. **The launcher waits for a new island**: while it is evolved (a few minutes, the game
   window not yet open) the launcher stays open and says so, and closes on the island's
   first save (at most 20 minutes). The game window's title ends in "· needs on".
