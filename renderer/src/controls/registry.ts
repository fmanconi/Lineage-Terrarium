/**
 * The one registry of keyboard commands (docs/design/controls.md).
 *
 * Every key the scene answers to is a command here: an id, its keys, a short label for the
 * key bar, one readable line for the help screen, a group, the context it works in, who
 * owns it (`core` or a mod's id) and, for most, what it does. The key bar (`keybar.ts`),
 * the help screen (`help.ts`), the mod menu's list of a mod's keys and its conflicts all
 * read from here, so a key is described once.
 *
 * Commands without `run` only describe keys handled elsewhere: the field guide's and the
 * mod menu's own keys (modal, `fieldguide.ts`, `mods/menu.ts`), and a built-in mod's keys
 * whose action is still its `onKey` (`mods/registry.ts` calls it when the key matches).
 */

/** What a command is about, as the help screen groups them. */
export type CommandGroup = "view" | "island" | "time" | "audio" | "mods" | "window" | "guide";

/**
 * Where a command works.
 * - `always`: whatever is on screen, menus included (full screen, night, help…);
 * - `scene`: the island with no menu open;
 * - `local-view`: the scene, in the local view only;
 * - `guide`, `mod-menu`, `help`: while that menu is open (it takes every key);
 * - `pip`: in the desktop app's floating miniature.
 */
export type CommandContext =
  "always" | "scene" | "local-view" | "guide" | "mod-menu" | "help" | "pip";

export const GROUP_ORDER: readonly CommandGroup[] = [
  "view",
  "island",
  "time",
  "audio",
  "mods",
  "window",
  "guide",
];

export const GROUP_NAMES: Readonly<Record<CommandGroup, string>> = {
  view: "View",
  island: "Island",
  time: "Time",
  audio: "Sound",
  mods: "Mods",
  window: "Window",
  guide: "Menus",
};

export interface CommandSpec {
  /** Stable id: `core.view`, `<mod id>.<name>`. */
  id: string;
  /**
   * The keys, as `KeyboardEvent.key` gives them (letters in either case), `Space`, or
   * `Shift+<digit>` (matched by the key's place, so that it works on every layout).
   */
  keys: readonly string[];
  /** A word or two for the key bar ("" when its glyph says it). */
  label: string;
  /** What it does, in one line for the help screen. */
  help: string;
  group: CommandGroup;
  context: CommandContext;
  /** How its keycap reads when the keys' own names would not fit (`1-3`). */
  cap?: string;
}

export interface Command extends CommandSpec {
  /** `core` or the id of the mod that declared it. */
  source: string;
  /**
   * Does it; returning `false` says it did not use the key (it goes on to the next
   * command), anything else that it did.
   */
  run?: (e: KeyboardEvent) => unknown;
  /** Whether it is live now (its mod on); always when left out. */
  active?: () => boolean;
}

export interface KeyLike {
  key: string;
  code?: string;
  shiftKey?: boolean;
}

/** A key's name as the keycap shows it. */
export function keyName(spec: string): string {
  const names: Record<string, string> = {
    Escape: "Esc",
    " ": "Space",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    PageUp: "PgUp",
    PageDown: "PgDn",
  };
  const name = names[spec] ?? spec;
  return name.length === 1 ? name.toUpperCase() : name;
}

/** The keycap of a command: its `cap`, else its first key's name. */
export function capOf(spec: Pick<CommandSpec, "keys" | "cap">): string {
  return spec.cap ?? keyName(spec.keys[0] ?? "");
}

/** One key, the same whatever the case of a letter or how Space is written. */
export function normaliseKey(spec: string): string {
  if (spec === " " || spec === "Space") return "Space";
  if (spec.startsWith("Shift+")) return `Shift+${spec.slice(6).toLowerCase()}`;
  return spec.length === 1 ? spec.toLowerCase() : spec;
}

/** Whether the event is the key `spec`. */
export function matchesKey(spec: string, e: KeyLike): boolean {
  const want = normaliseKey(spec);
  if (want.startsWith("Shift+")) {
    const digit = want.slice(6);
    return e.shiftKey === true && (e.code === `Digit${digit}` || e.key === digit);
  }
  return normaliseKey(e.key) === want;
}

/** Whether two contexts can be in force at the same moment. */
export function contextsOverlap(a: CommandContext, b: CommandContext): boolean {
  if (a === b || a === "always" || b === "always") return true;
  const scene = (c: CommandContext): boolean => c === "scene" || c === "local-view";
  return scene(a) && scene(b);
}

export interface Conflict {
  key: string;
  commands: Command[];
}

export class CommandRegistry {
  private readonly list: Command[] = [];

  /** Add a command; an id already there is refused (two owners of one id is a bug). */
  register(command: Command): void {
    if (this.list.some((c) => c.id === command.id)) {
      throw new Error(`Command "${command.id}" is already registered`);
    }
    this.list.push(command);
  }

  /** Remove every command of `source` (a mod taken out). */
  unregisterSource(source: string): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.list[i]?.source === source) this.list.splice(i, 1);
    }
  }

  get(id: string): Command | undefined {
    return this.list.find((c) => c.id === id);
  }

  /** Every command, in the order registered. */
  all(): readonly Command[] {
    return this.list;
  }

  isActive(command: Command): boolean {
    return command.active === undefined || command.active();
  }

  /**
   * Offer a key to the live commands that work in one of `contexts` (and, if given, that
   * `which` accepts), in the order registered; `true` once one used it.
   */
  dispatch(
    e: KeyboardEvent,
    contexts: ReadonlySet<CommandContext>,
    which: (command: Command) => boolean = () => true,
  ): boolean {
    for (const command of this.list) {
      if (command.run === undefined || !contexts.has(command.context)) continue;
      if (!which(command) || !this.isActive(command)) continue;
      if (!command.keys.some((k) => matchesKey(k, e))) continue;
      if (command.run(e) !== false) return true;
    }
    return false;
  }

  /**
   * Keys that two live commands of different owners claim where both work: the first one
   * registered wins, the other never sees the key. With `activeOnly` false, the commands
   * of mods that are off count too (what would clash if they were switched on).
   */
  conflicts(activeOnly = true): Conflict[] {
    const live = this.list.filter((c) => !activeOnly || this.isActive(c));
    const found = new Map<string, Set<Command>>();
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i];
        const b = live[j];
        if (a === undefined || b === undefined || a.source === b.source) continue;
        if (!contextsOverlap(a.context, b.context)) continue;
        const shared = a.keys.map(normaliseKey).filter((k) => b.keys.map(normaliseKey).includes(k));
        for (const key of shared) {
          const set = found.get(key) ?? new Set<Command>();
          set.add(a).add(b);
          found.set(key, set);
        }
      }
    }
    return [...found.entries()].map(([key, set]) => ({ key, commands: [...set] }));
  }
}
