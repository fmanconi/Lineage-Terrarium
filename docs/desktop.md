# Desktop edition

Lineage was made for a small machine of its own: a screen on a desk, running for years
([hardware edition](terrarium-kiosk.md)). The desktop edition runs the **same simulation and
the same renderer** on a Windows or Linux PC, in a window, with a launcher in front of it.
Nothing in the simulation depends on the edition: a world saved by one opens in the other.

| | Hardware (device / kiosk) | Desktop |
|---|---|---|
| Where | Orange Pi + 7" screen, or a Linux box with Chromium in kiosk mode | a PC, in its own window |
| Time | real: 1 sim-day = 1 real day, the real sun | live (x1) or simulated (x10 to x360) |
| Config | `sim/config/terrarium.toml` | the mode's config; `fast_life.toml` for simulated time |
| Starts from | `deploy/terrarium-kiosk.sh` | `Lineage-Launcher.cmd` / `deploy/terrarium-launcher.sh` |
| Updates | the timer pulls `main` (`deploy/terrarium-update.sh`) | you pull when you want |
| Mods | the menu `M`, built-ins | the menu `M`, built-ins and `mods/` |

## Setup

Needs [uv](https://docs.astral.sh/uv/) and Node 22.

```sh
uv sync
uv pip install pywebview pystray            # the window and the tray icon
cd renderer && npm ci && npm run build:kiosk
```

`uv sync` alone does not install `pywebview` and `pystray` (they are not declared in the
workspace); a later `uv sync` removes them, so use `uv sync --inexact` or run the
`uv pip install` line again. Without `pywebview` the launcher and the game open in the
default browser instead of a window.

## The launcher

Double-click **`Lineage-Launcher.cmd`** (Windows) or run `deploy/terrarium-launcher.sh`
(Linux); or, from a terminal, `uv run python -m lineage_server.launcher [--browser]`.
A small pixel-art window lists your **games**.

A *game* is one folder of `data/`: its saves are the world, and the folder's name is the
game's name. Beside the saves the launcher keeps two small files:

- `profile.json`: how it is played: live or simulated, the speed (x10 to x360) and the
  length of a day (20 minutes to 2 hours of wall clock), full screen or not, which
  built-in mods start on, whether the creatures have **needs**, and when it was last played.
- `prefs.json`: the app's own preferences for this game (sound, settings, the mods'
  switches), passed to the app as `--prefs`, so two games never share them.

From the window: **New**, **Copy**, **Delete** (the folder goes to `data/_trash/`, nothing is
erased), **Continue** (the last game played) and **Launch**. A game that is running holds a
lock, so a second launch of the same game is refused.

### Needs

Tick *needs* for a game and its creatures feel hunger and thirst, remember places, form
groups and fight ([design/needs.md](design/needs.md) §18). The game then runs with a
`config.toml` of its own, rewritten at every launch: the mode's config with the `[needs]`
section of `default.toml` switched on. A new game with needs first evolves an island of its
own, which takes 3 to 6 minutes while the launcher waits. `terrain_cost`, the cost of the
ground, is set in `profile.json` only. Needs are off in the hardware edition.

### Mods

The built-in mods are listed in [mods.md](mods.md); each game keeps its own list. The user
mods of `mods/client/` are found by the server and stay on or off for every game
([mods/README.md](../mods/README.md)).

## The app

`Lineage-Terrarium.cmd` opens one game directly (`lineage_server.desktop`): the island in a
window titled *Lineage: Terrarium*, with Picture-in-Picture (`P`), full screen (`F`) and
snapshots (`C`). Closing the window asks whether to keep the island alive in the background
(a tray icon) or to save and exit. Without `pywebview`, start it from a terminal so that
Ctrl+C saves the island:

```sh
.venv\Scripts\python.exe -m lineage_server.desktop --browser
```

## Where it lives in the code

| Part | Path |
|---|---|
| Launcher (window, API, the start of a game) | `server/lineage_server/launcher.py`, `server/lineage_server/assets/launcher.html` |
| Games: profiles, prefs, lock, trash | `server/lineage_server/games.py` |
| The app and its tray | `server/lineage_server/desktop.py`, `server/lineage_server/tray.py` |
| Start scripts | `Lineage-Launcher.cmd`, `Lineage-Terrarium.cmd`, `deploy/terrarium-launcher.sh`, `deploy/install-shortcuts.*` |
| Fast-life config | `sim/config/fast_life.toml` |
| The renderer and the mods | `renderer/` ([mods.md](mods.md)) |

The Python packages keep their upstream names (`lineage_sim`, `lineage_server`,
`lineage_device`), so saves and tests stay compatible
([ADR 0025](decisions/0025-fork-lineage-terrarium.md)).
