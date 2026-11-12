/**
 * The mod protocol (ADR 0024): what a renderer mod declares and what the registry drives.
 *
 * Mods live in the renderer only; none reaches `sim/` or `server/`. A mod is created once,
 * registered, initialised with the screen it may draw on, then switched on and off at will
 * from the mod menu (`M`). Its on/off state is the registry's, persisted locally.
 */
import type { Container } from "pixi.js";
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
}

/**
 * What a mod draws on the scene: `main.ts` mounts each container once, after `init`. The
 * mod keeps them hidden while it is off.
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
