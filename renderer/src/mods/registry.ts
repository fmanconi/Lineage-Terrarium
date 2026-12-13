/**
 * The mod registry (ADR 0024): the mods in the order they were registered, which of them
 * are on, and that state kept in local storage (`lineage_mods_state_v1`) as `{ id: on }`.
 * A mod the stored state does not know yet takes its `defaultEnabled`.
 *
 * A mod is code someone else wrote, and the scene must not stop for it: whatever a mod
 * throws in `update`, a key, a click, `enable` or `disable` is caught and logged, and a
 * mod that threw while running is switched off for the session (not saved: it may be a
 * bad moment, not a bad mod; the menu can switch it on again). A mod that cannot be
 * registered or started is taken out again whole, its keys included.
 */
import { CommandRegistry, GROUP_ORDER, type CommandContext } from "../controls/registry";
import { browserStorage, type StorageLike } from "../settings";
import type { Mod, ModContext } from "./types";

/** Where a key is offered to the mods when no context is named: the scene. */
const SCENE: ReadonlySet<CommandContext> = new Set(["scene", "local-view"]);

export const MODS_STORAGE_KEY = "lineage_mods_state_v1";

/** The owner of the scene's own keys: no mod may be called that. */
export const CORE_SOURCE = "core";

const CONTEXTS: ReadonlySet<string> = new Set([
  "always",
  "scene",
  "local-view",
  "guide",
  "mod-menu",
  "help",
  "pip",
]);

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** Why a mod's id cannot be registered, or `null`. */
export function idProblem(id: unknown): string | null {
  if (typeof id !== "string" || id === "") return "its meta.id is not a text";
  if (id === CORE_SOURCE) return `"${CORE_SOURCE}" is the scene's own id`;
  if (id.includes(".")) return `its id "${id}" has a dot (command ids are <id>.<name>)`;
  return null;
}

/** Why a declared command cannot be registered (what the registry and menu read), or `null`. */
export function commandProblem(command: unknown): string | null {
  if (typeof command !== "object" || command === null) return "it is not an object";
  const c = command as Record<string, unknown>;
  if (typeof c.name !== "string" || c.name === "") return "it has no name";
  if (!isStrings(c.keys)) return "its keys are not a list of texts";
  if (typeof c.label !== "string") return "its label is not a text";
  if (typeof c.help !== "string") return "its help is not a text";
  if (typeof c.context !== "string" || !CONTEXTS.has(c.context)) return "its context is unknown";
  if (c.cap !== undefined && typeof c.cap !== "string") return "its cap is not a text";
  if (c.group !== undefined && !GROUP_ORDER.includes(c.group as never)) {
    return "its group is unknown";
  }
  if (c.run !== undefined && typeof c.run !== "function") return "its run is not a function";
  return null;
}

/** A storage that forgets on reload, where the browser's is missing or refused. */
export function memoryStorage(): StorageLike {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

function loadState(storage: StorageLike | null): Map<string, boolean> {
  const state = new Map<string, boolean>();
  if (storage === null) return state;
  try {
    const raw = storage.getItem(MODS_STORAGE_KEY);
    if (raw === null) return state;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return state;
    for (const [id, on] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof on === "boolean") state.set(id, on);
    }
  } catch {
    // A corrupt entry: every mod falls back to its default.
  }
  return state;
}

export class ModRegistry {
  private readonly mods: Mod[] = [];
  private readonly state: Map<string, boolean>;
  /** Mods that threw while on: off for this session, whatever the saved state says. */
  private readonly faulted = new Set<string>();
  private ctx: ModContext | null = null;

  constructor(
    private readonly storage: StorageLike | null = browserStorage(),
    /** The scene's one registry of keys: each mod's `commands` are declared in it. */
    readonly commands: CommandRegistry = new CommandRegistry(),
  ) {
    this.state = loadState(storage);
  }

  /**
   * Add a mod; after `initAll`, it is initialised and switched at once. All or nothing: a
   * mod whose id or commands are refused, or that fails to start, is left out and the
   * error thrown.
   */
  register(mod: Mod): void {
    const id = mod.meta.id;
    const problem = idProblem(id);
    if (problem !== null) throw new Error(`Mod refused: ${problem}`);
    if (this.getMod(id) !== undefined) {
      throw new Error(`Mod "${id}" is already registered`);
    }
    const declared: unknown = mod.commands ?? [];
    if (!Array.isArray(declared)) throw new Error(`Mod "${id}": its commands are not a list`);
    for (const command of declared) {
      const bad = commandProblem(command);
      if (bad !== null) throw new Error(`Mod "${id}": a command is refused, ${bad}`);
    }
    this.mods.push(mod);
    try {
      for (const { name, group, run, ...spec } of mod.commands ?? []) {
        const act = run ?? ((e: KeyboardEvent) => mod.onKey?.(e) === true);
        this.commands.register({
          ...spec,
          id: `${id}.${name}`,
          group: group ?? "mods",
          source: id,
          run: (e) => {
            try {
              return act(e);
            } catch (error) {
              this.fault(mod, `its key "${name}"`, error);
              return false;
            }
          },
          active: () => this.ctx !== null && this.isModEnabled(id),
        });
      }
      if (this.ctx !== null) this.start(mod, this.ctx);
    } catch (error) {
      this.remove(mod);
      throw error;
    }
  }

  /** Take a mod out whole: switched off, disposed, its keys and layers removed. */
  unregister(id: string): void {
    const mod = this.getMod(id);
    if (mod === undefined) return;
    if (this.ctx !== null && this.isModEnabled(id)) {
      try {
        mod.disable();
      } catch (error) {
        console.warn(`Mod "${id}" threw in disable:`, error);
      }
    }
    this.remove(mod);
  }

  getMods(): readonly Mod[] {
    return this.mods;
  }

  getMod(id: string): Mod | undefined {
    return this.mods.find((mod) => mod.meta.id === id);
  }

  isModEnabled(id: string): boolean {
    if (this.faulted.has(id)) return false;
    const stored = this.state.get(id);
    if (stored !== undefined) return stored;
    return this.getMod(id)?.meta.defaultEnabled ?? false;
  }

  /**
   * Switch a mod and keep the choice. The choice is saved only once `enable` has worked: if
   * it throws the mod stays off and nothing is saved. If `disable` throws the mod is off
   * all the same (what the owner asked for), and that is saved.
   */
  setModEnabled(id: string, enabled: boolean): void {
    const mod = this.getMod(id);
    if (mod === undefined) return;
    const was = this.isModEnabled(id);
    const wasFaulted = this.faulted.delete(id);
    if (this.ctx !== null && was !== enabled) {
      try {
        if (enabled) mod.enable();
        else mod.disable();
      } catch (error) {
        console.warn(`Mod "${id}" threw in ${enabled ? "enable" : "disable"}:`, error);
        if (enabled) {
          try {
            mod.disable();
          } catch {
            // It is off as far as we can make it.
          }
          if (wasFaulted) this.faulted.add(id);
          return;
        }
      }
    }
    this.state.set(id, enabled);
    this.save();
  }

  /** Flip a mod on or off; returns whether it is now on. */
  toggleMod(id: string): boolean {
    if (this.getMod(id) === undefined) return false;
    this.setModEnabled(id, !this.isModEnabled(id));
    return this.isModEnabled(id);
  }

  /**
   * Initialise every mod registered so far, then switch each to its state. A mod that
   * fails is taken out and logged; the others start.
   */
  initAll(ctx: ModContext): void {
    this.ctx = ctx;
    for (const mod of [...this.mods]) {
      try {
        this.start(mod, ctx);
      } catch (error) {
        console.warn(`Mod "${mod.meta.id}" failed to start and was left out:`, error);
        this.remove(mod);
      }
    }
  }

  /** The page is closing: let every mod clean up (listeners, audio, timers). */
  disposeAll(): void {
    for (const mod of [...this.mods]) {
      try {
        mod.dispose?.();
      } catch (error) {
        console.warn(`Mod "${mod.meta.id}" threw in dispose:`, error);
      }
    }
  }

  dispatchUpdate(dtS: number, options: Record<string, unknown>): void {
    for (const mod of this.enabledMods()) {
      try {
        mod.update?.(dtS, options);
      } catch (error) {
        this.fault(mod, "update", error);
      }
    }
  }

  /**
   * Offer a key to the enabled mods; `true` once one of them used it. First the commands
   * the mods declared, in the order registered (`contexts`: where the scene is now), then
   * the `onKey` of the mods that declare none.
   */
  dispatchKey(e: KeyboardEvent, contexts: ReadonlySet<CommandContext> = SCENE): boolean {
    if (this.commands.dispatch(e, contexts, (command) => command.source !== CORE_SOURCE)) {
      return true;
    }
    for (const mod of this.enabledMods()) {
      if ((mod.commands ?? []).length !== 0) continue;
      try {
        if (mod.onKey?.(e) === true) return true;
      } catch (error) {
        this.fault(mod, "onKey", error);
      }
    }
    return false;
  }

  /** The keys a mod declared, as the registry holds them. */
  commandsOf(id: string): ReturnType<CommandRegistry["all"]> {
    return this.commands.all().filter((command) => command.source === id);
  }

  /** Offer a click to the enabled mods in order; `true` once one of them used it. */
  dispatchPointer(artX: number, artY: number, e: PointerEvent): boolean {
    for (const mod of this.enabledMods()) {
      try {
        if (mod.onPointer?.(artX, artY, e) === true) return true;
      } catch (error) {
        this.fault(mod, "onPointer", error);
      }
    }
    return false;
  }

  private enabledMods(): Mod[] {
    if (this.ctx === null) return [];
    return this.mods.filter((mod) => this.isModEnabled(mod.meta.id));
  }

  private start(mod: Mod, ctx: ModContext): void {
    mod.init(ctx);
    if (this.isModEnabled(mod.meta.id)) mod.enable();
    else mod.disable();
  }

  /** A mod threw while running: log it and keep it off for this session (not saved). */
  private fault(mod: Mod, where: string, error: unknown): void {
    const id = mod.meta.id;
    console.warn(`Mod "${id}" threw in ${where} and was switched off:`, error);
    this.faulted.add(id);
    try {
      mod.disable();
    } catch {
      // Already broken; it is out of every dispatch now.
    }
  }

  /** Forget a mod: its keys, its layers, its place in the list; the mod disposes itself. */
  private remove(mod: Mod): void {
    const id = mod.meta.id;
    const at = this.mods.indexOf(mod);
    if (at >= 0) this.mods.splice(at, 1);
    this.commands.unregisterSource(id);
    this.faulted.delete(id);
    try {
      mod.dispose?.();
    } catch (error) {
      console.warn(`Mod "${id}" threw in dispose:`, error);
    }
    try {
      const { ground, over, screen } = mod.layers ?? {};
      for (const layer of [ground, over, screen]) layer?.removeFromParent();
    } catch (error) {
      console.warn(`Mod "${id}": its layers could not be removed:`, error);
    }
  }

  private save(): void {
    if (this.storage === null) return;
    try {
      this.storage.setItem(MODS_STORAGE_KEY, JSON.stringify(Object.fromEntries(this.state)));
    } catch {
      // Ignore private-mode or read-only kiosk profile errors.
    }
  }
}
