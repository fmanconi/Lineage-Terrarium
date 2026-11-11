# 0026 — Needs: thirst beside hunger, as an extension that is off by default

- **Status**: proposed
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
