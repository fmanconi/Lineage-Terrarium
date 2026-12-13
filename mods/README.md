# User mods

Mods dropped here are found by the server at run time, with no rebuild of the renderer.
The built-in mods live in `renderer/src/mods/builtin/` (ADR 0024); these are the user's.

```
mods/
├── client/<id>/      # renderer mods: mod.json + an ES module, loaded by the scene
└── sim/<id>/         # simulation mods: listed only, never run (see below)
```

## How they reach the scene

- `GET /api/mods` lists every folder under `client/` and `sim/` that holds a valid
  `mod.json`, with its metadata, its `kind` (`client` or `sim`) and, for client mods, the
  URL of its entry (`/user-mods/<id>/<entry>`).
- `/user-mods/<id>/<file>` serves the files of `client/<id>/` only. The id starts with a
  lower case letter or a digit, then lower case letters, digits, `-` and `_` (no dot, and
  not `core`, which is the scene's own); a path that leaves the mod's folder is a 404.
  Keep the entry's file name to letters, digits, `.`, `_`, `-` and `/`: the server does
  not decode `%20` or `#`, so a name with a space is a 404.
- After the built-in mods, the renderer (`renderer/src/mods/loader.ts`) imports each
  client mod's entry and registers it, in the order of the folders' names (alphabetical).
  From then on it is a mod like the others: on and off from the mod menu (`M`), its state
  kept in local storage. The list and each import have a time limit (10 s): a mod whose
  module never loads is left out and the rest still load.
- A mod is code the page runs, so it is trusted: it has the page's full powers (the
  stream, the server's endpoints, local storage). Put in `mods/` only what you wrote or
  read. Mods have no dependencies: an ES module that imports nothing from the scene.
- The scene is guarded against a broken mod, not against a hostile one: a mod that throws
  in `update`, a key, a click, `enable` or `disable` is logged to the console and switched
  off for the session (not saved; the menu switches it on again); one whose `init` or
  keys fail, or whose metadata is wrong (no `name`, `commands` without `keys`, a layer that
  is not a Pixi container, an `id` of `core` or with a dot), is not loaded at all.

The server finds this folder at the repository's root; `--mods DIR` points it elsewhere.

## `mod.json`

```json
{
  "id": "sample-banner",
  "name": "Sample Banner",
  "version": "1.0.0",
  "description": "What it does, in a line or two (the menu shows four).",
  "author": "optional",
  "defaultEnabled": false,
  "api": 1,
  "entry": "index.js",
  "enabled": true
}
```

- `id` must equal the folder's name and never change once released (it keys the saved
  on/off state).
- `api` is the version of the mod protocol the mod was written for (`MOD_API_VERSION` in
  `renderer/src/mods/types.ts`, now 1). A mod that names another one is refused with a
  message, instead of breaking later; left out, it is taken as the current one.
- The menu shows the module's `meta` (name, version, description), the launcher this
  file's: keep them equal (the console warns where `name`, `version` or `defaultEnabled`
  differ).
- `entry` is the ES module the renderer imports (default `index.js`).
- `enabled: false` keeps the mod out of the scene entirely (not even in the menu).
  The launcher (`python -m lineage_server.launcher`) writes it when a mod is switched
  there.

## The entry module

Its default export is a class (or a function returning an object) conforming to `Mod` in
`renderer/src/mods/types.ts`: `meta` (all of `id`, `name`, `version`, `description`,
`defaultEnabled`), `init(ctx)`, `enable()`, `disable()`, `isEnabled()`, and optionally
`update`, `onKey`, `onPointer`, `commands` (the keys it answers to, each with `name`,
`keys`, `label`, `help` and `context`), `layers` and `dispose()`. `meta.id` must match
`mod.json`. `client/sample-banner/` is a working example.

- **Drawing on the scene**: `layers.ground`, `.over` and `.screen` are Pixi containers the
  scene mounts. A user mod has no `import "pixi.js"`, and a copy of its own would not mix
  with the scene's, so build them from `ctx.pixi` (`Container`, `Graphics`, `Sprite`,
  `Texture`), given to `init(ctx)`. Or use the DOM: `ctx.frame.append(...)`.
- **Cleaning up**: `disable()` runs whenever the mod is switched off and `enable()` when it
  is switched on again, so keep what `init` made and hide or pause it. `dispose()`, if
  there, runs once when the page closes (or the mod is taken out): remove listeners, close
  audio, stop timers.

## Simulation mods

`sim/` is listed by `/api/mods` but nothing in it is ever run. The simulation is pure and
deterministic (CLAUDE.md §4.1–4.2): code loaded at run time would change saves that must
outlive it. How sim mods could work is an open question for an ADR.
