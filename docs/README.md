# Documentation

| I want to… | Read |
|---|---|
| run Lineage on a machine of its own (screen on a desk, 24/7) | [terrarium-kiosk.md](terrarium-kiosk.md), [../deploy/README.md](../deploy/README.md), [../deploy/board-setup.md](../deploy/board-setup.md) |
| play it on my PC, in a window, with a launcher | [desktop.md](desktop.md) |
| switch mods on and off, or write one | [mods.md](mods.md), [../mods/README.md](../mods/README.md) |
| know how the world behaves | [design/](design/README.md) (the spec) |
| know why it is the way it is | [decisions/](decisions/) (ADRs, numbered) |
| see where the project stands | [milestones.md](milestones.md) |
| work on the code | [../CLAUDE.md](../CLAUDE.md) (architecture, commands, rules) |

Plans and reviews that guided one piece of work: [m11-plan.md](m11-plan.md) (tuning the
island), [renderer-optimization-plan.md](renderer-optimization-plan.md),
[renderer-performance-review.md](renderer-performance-review.md).

## One simulation, two editions

The simulation (`sim/`) and the renderer (`renderer/`) are the same in both editions; only
how they are started, how fast time runs and what is shown around the island differ.

```
sim/        the world: pure, deterministic Python, no I/O
server/     the island in real time: saves, the WebSocket stream, the pages
renderer/   the scene (PixiJS) and the mods
device/     the hardware side: PIR, buttons, LED, backlight
deploy/     systemd units and scripts for a machine of its own
mods/       user mods
tools/      developer tools: fast-forward, tuning, reports
```

The desktop launcher is part of `server/` (`launcher.py`, `games.py`, `desktop.py`); see
[desktop.md](desktop.md). The package names are the upstream ones on purpose, so that saves
and tests stay compatible ([ADR 0025](decisions/0025-fork-lineage-terrarium.md)).

## Branches

- `main` is what the hardware runs: the machines with the update timer pull it within two
  minutes of a push and restart the server (`deploy/terrarium-update.sh`). Nothing goes
  there that the continuous integration has not passed.
- Work happens on branches and comes in by pull request.
