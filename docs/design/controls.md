# Controls

Every key the scene answers to is a **command** in one registry
(`renderer/src/controls/registry.ts`). The key bar (`keybar.ts`), the help screen (`?` or
F1, `controls/help.ts`) and the mod menu's list of a mod's keys all read from it, so a
key is described once. Core commands are in `controls/commands.ts`; a mod declares its
own as `commands` in its metadata (`mods/types.ts`, `ModCommand`) with id
`<mod id>.<name>`. A key two enabled mods claim is shown as a conflict in the mod menu.

`main.ts` has one `keydown` handler. It tries, in this order: the help screen (modal),
the keys that work whatever is open (full screen, miniature, photo, night, Esc, help),
the mod menu and the field guide (modal, they take every key while open), the mods' keys,
then the scene's own (Tab, G, V). No key changed its meaning when the registry was
introduced.

**Contexts:** `always` (whatever is on screen), `scene` (the island, no menu open),
`local-view` (the scene in the local view only), `guide`, `mod-menu`, `help` (while that
menu is open), `pip` (the desktop app's floating miniature).

## Core

| Keys | Command | Context |
|---|---|---|
| Tab | Open the naturalist's field guide | scene |
| V, Space, Enter | Next view: map, middle, local (also a click) | scene |
| G | Ask the island for a god power (once a week) | scene |
| M | Open the mod menu | scene |
| N | Night mode | always |
| F, F11 | Full screen | always |
| P | Floating miniature (in it: back) | always |
| C | Save a picture of the screen | always |
| ? , F1 | The list of every key | always |
| Esc | Close what is open; leave full screen; else open the mod menu | always |

## Field guide and mod menu (while open)

| Keys | Command |
|---|---|
| 1 2 3 | Species, lineage or island page |
| [ ] | Previous or next page |
| ↑ ↓ J K | Move through the list |
| ← → PgUp PgDn | A page of the list; on the island page, change a setting |
| Enter, Space | Follow the species chosen (local view) |
| Esc, Tab, M | Close the guide |
| ↑ ↓ | Mod menu: choose a mod |
| Space, Enter | Mod menu: switch the chosen mod |
| Esc, M | Close the mod menu |

## Mods

| Mod | Keys | Command | Context |
|---|---|---|---|
| Soundscape | U | Sound on or off | scene |
| | + = ] | Louder | scene |
| | - _ [ | Softer | scene |
| | 0 | Back to the usual volume | scene |
| CCTV | W A S D, arrows | Move the camera by hand | scene |
| | 1–4 | Go to a saved place | scene |
| | Shift+1–4 | Save this place | scene |
| | R | Give the camera back to the director | scene |
| | T | Patrol the saved places, or stop | scene |
| Close Zoom | Z | 1x to 4x on the animal followed | local view |
| Health bars | H | Smart, always or focused | scene |
| Ant Colonies | I | Show or hide the scent trails | scene |
| Data Overlays | O | Next map (cover, animals, where they have been, off) | scene |
| Fauna Analyst (off by default) | X | Next layer (density, ranges, off) | scene |

## Known conflicts

- None among the built-in mods and the core keys: a test (`tests/controls/registry.test.ts`)
  fails if two of them claim the same key (Data Overlays moved from **E** to **O**, Fauna
  Analyst from **E** to **X**). A user mod's keys can still clash: the mod menu shows it,
  and the first registered answers.
- **1–3** and **[ ]** mean something in the field guide and something else in the scene
  (CCTV, Soundscape); the contexts keep them apart, because the guide takes every key
  while open.
