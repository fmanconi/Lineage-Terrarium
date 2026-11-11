# 0026 — Needs: thirst beside hunger, as an extension that is off by default

- **Status**: accepted in part: steps 2 and 3 built (2026-11-11); the genes, memory, groups
  and fights are still proposals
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
