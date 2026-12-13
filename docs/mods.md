# Mods

A mod changes how the island is *drawn or played*, never how the world is simulated: the
simulation (`sim/`) stays pure and the same with every mod on or off. There are two kinds.

| Kind | Where | Who writes it |
|---|---|---|
| **Built-in** | `renderer/src/mods/builtin/` | this repository; listed in `renderer/src/mods/builtin-manifest.json` |
| **User** | `mods/client/<id>/` | you; found by the server at run time, no rebuild ([mods/README.md](../mods/README.md)) |

The protocol, the registry and the menu are described in
[ADR 0024](decisions/0024-renderer-mod-framework.md).

## Turning mods on and off

- **In the game:** press `M` for the pixel-art mod menu. Each switch is kept in the page's
  local storage.
- **From the launcher (desktop edition):** each game has its own list of mods, kept in its
  `profile.json`; the launcher copies it into the game's preferences before every start, so
  a game always starts the way its profile says ([desktop.md](desktop.md)).
- **On the hardware:** the same menu and the same defaults, with the keys the device has.

## Built-in mods

The table is generated from `builtin-manifest.json`, which a test keeps equal to the
registered mods.

| Mod | Id | Default | What it does |
|---|---|---|---|
| Key Bar | `dashboard-buttons` | on | The bar of keys at the bottom right, with buttons that can be clicked. |
| Steady Walking | `purposeful-wanderer` | on | Animals walk on ahead instead of turning on the spot. |
| Winter Holidays | `christmas-yule` | off | Snowfall, lights on the trees, a star, and hats on the animals. Off unless switched on; with no choice saved it comes on by itself from 1 December to 10 January. |
| Packs and Rivals | `pack-warfare` | on | Animals of a species move together, larger groups keep a nest, and rival species face off. |
| Event Camera | `dramatic-director` | on | The camera goes to births, hunts, face-offs, deaths and rare genes as they happen. |
| Footprints and Trails | `footprints-trails` | on | Animals leave footprints, and the routes they take wear into game trails. |
| Health & Stats Bars | `health-bars` | on | Bars over the animals (hunger, health, stamina, thirst) in smart, always or focused mode, with [H]. Hunger is the simulation's energy; the others are drawn from what the animal does, not simulated. |
| Seasonal Details | `seasons-flair` | on | Falling leaves in autumn, blossom and pollen in spring, frost flecks in winter, a few motes in summer. |
| Data Overlays | `eco-heatmap` | off | Maps over the scene of plant cover, animal numbers and where animals have been. |
| Ambient Sound | `biophony-soundscape` | on | Sound from the scene: wind, surf, rain and the animals. U mutes, - and + set the volume, 0 resets it. |
| Close Zoom and Body Sizes | `xl-scale` | on | A closer zoom in the local view (Z or the mouse wheel), and a wider range of body sizes. |
| Ant Colonies | `formicarium` | on | Ant nests, scent trails, and ants that carry crumbs and leaves home and rush out when a large animal comes near. |
| Fauna Analyst | `fauna-analyst` | off | Ecosystem diagnostics from where the animals are: a population heatmap and each species' range. Cycle the layer with [X]. |
| Explorer & Wildlife CCTV | `explorer-cctv` | on | Manual camera controls (WASD or arrows; R gives the camera back), 4 CCTV bookmarks (Shift+1..4 to save, 1..4 to visit), and a patrol through them (T). |

*Default* is what a mod does when nobody has switched it. The Winter Holidays follow the
calendar (1 December to 10 January) until someone switches them by hand.

## Where they sit in the code

- `renderer/src/mods/types.ts`: the `Mod` contract (metadata, keys, hooks, `dispose`).
- `renderer/src/mods/registry.ts`: registration, state, isolation of a mod that throws.
- `renderer/src/mods/menu.ts`: the menu (`M`).
- `renderer/src/mods/loader.ts`: the user mods of `mods/client/`.
- `renderer/src/mods/builtins.ts`: the order in which the built-in mods register.

Adding a built-in mod means adding its file, registering it in `builtins.ts` and adding its
row to `builtin-manifest.json`; `renderer/tests/mods/manifest.test.ts` fails if the three
disagree.
