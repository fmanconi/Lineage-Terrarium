/**
 * The mod protocol (ADR 0024): what a renderer mod declares and what the registry drives.
 *
 * Mods run in the renderer only and none reaches the simulation: the built-in ones are
 * compiled in, the user's (`mods/client/`, `mods/README.md`) are ES modules the server
 * hands out and the loader imports; neither can touch `sim/`. A mod is created once,
 * registered, initialised with the screen it may draw on, then switched on and off at will
 * from the mod menu (`M`). Its on/off state is the registry's, persisted locally.
 *
 * A mod that throws is switched off, not allowed to stop the scene (`registry.ts`).
 */
import type { Container, Graphics, Sprite, Texture } from "pixi.js";
import type { CommandSpec } from "../controls/registry";
import type { StorageLike } from "../settings";

/**
 * A key a mod answers to, declared in the scene's one registry of commands
 * (`controls/registry.ts`): the help screen and the mod menu list it, and a key two mods
 * claim is shown as a conflict. Its id is `<mod id>.<name>`. With `run` the command acts
 * by itself; without, the key is handed to the mod's `onKey` (built-in mods that had one).
 * New keys go here: `onKey` alone still works, but nobody can see what it listens to.
 */
export interface ModCommand extends Omit<CommandSpec, "id" | "group"> {
  name: string;
  /** The help screen's group; `mods` when left out. */
  group?: CommandSpec["group"];
  /** Its action; returning `false` says it did not use the key. */
  run?: (e: KeyboardEvent) => unknown;
}

/** The version of this protocol; a user mod's `mod.json` may name it as `api`. */
export const MOD_API_VERSION = 1;

export interface ModMetadata {
  /** Stable key in the persisted state: never rename a released mod's id. */
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  /** Whether the mod is on for someone who has never toggled it. */
  defaultEnabled: boolean;
}

export interface ModContext {
  /** The screen's box, which holds the scene's canvas and the overlays. */
  frame: HTMLElement;
  /** The scene's size in art pixels (512×300). */
  width: number;
  height: number;
  /** Where a mod may keep its own preferences (under its own keys). */
  storage: StorageLike;
  /**
   * The scene's own Pixi classes, for the `layers` a mod builds. A user mod is a plain ES
   * module with no way to import `pixi.js`, and a second copy of it would not mix with the
   * scene's: use these. Always there in the scene; left out only by the unit tests' stand-in
   * contexts (it is optional so that those need not build one).
   */
  pixi?: {
    Container: typeof Container;
    Graphics: typeof Graphics;
    Sprite: typeof Sprite;
    Texture: typeof Texture;
  };
}

/**
 * What a mod draws on the scene: `main.ts` mounts each container once, after `init` (a user
 * mod's, as soon as it is registered). The mod keeps them hidden while it is off. Layers
 * of one kind stack in the order the mods were registered, except `ground`, where each
 * new layer goes under the earlier ones.
 */
export interface ModLayers {
  /** In cells, on the ground: under the plants and the animals of the view shown. */
  ground?: Container;
  /** In cells, over the whole scene and its light. */
  over?: Container;
  /** In art pixels of the screen (`width` × `height`), over the scene. */
  screen?: Container;
}

export interface Mod {
  readonly meta: ModMetadata;
  /** The mod's drawing on the scene, if it has any. */
  readonly layers?: ModLayers;
  /** The keys it answers to (see `ModCommand`). */
  readonly commands?: readonly ModCommand[];
  /** Called once, before the first `enable` or `disable`. */
  init(ctx: ModContext): void;
  enable(): void;
  disable(): void;
  isEnabled(): boolean;
  /**
   * The final teardown (the page closes, or the mod is taken out of the registry): remove
   * listeners, close audio, stop timers. Not called when the mod is merely switched off,
   * and the mod is not used again after it.
   */
  dispose?(): void;
  /** Each frame while enabled; `options` is the frame's state, as `main.ts` hands it out. */
  update?(dtS: number, options: Record<string, unknown>): void;
  /**
   * A key press while enabled; `true` if the mod used it (nothing else then sees it). A mod
   * that declares `commands` gets here only the keys they name.
   */
  onKey?(e: KeyboardEvent): boolean;
  /** A click at art pixel (artX, artY) while enabled; `true` if the mod used it. */
  onPointer?(artX: number, artY: number, e: PointerEvent): boolean;
}
