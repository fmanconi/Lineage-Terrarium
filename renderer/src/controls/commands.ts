/**
 * The scene's own commands (docs/design/controls.md): what each key does, written once.
 * `main.ts` gives the ones that act their action (`bindCore`); the field guide's and the
 * mod menu's keys are described here and handled by those menus, which take every key
 * while open.
 */
import type { Command, CommandRegistry, CommandSpec } from "./registry";

/** The scene's commands that act, by id. Their keys are the ones the owner already uses. */
export const CORE_COMMANDS = [
  {
    id: "core.guide",
    keys: ["Tab"],
    label: "Guide",
    help: "Open the naturalist's field guide: species, lineage, island settings",
    group: "view",
    context: "scene",
  },
  {
    id: "core.view",
    keys: ["v", "Space", "Enter"],
    label: "View",
    help: "Next view: map, middle, local (also a click on the scene)",
    group: "view",
    context: "scene",
  },
  {
    id: "core.miracle",
    keys: ["g"],
    label: "Miracle",
    help: "Ask the island for a god power (once a week; the dot is green when ready)",
    group: "island",
    context: "scene",
  },
  {
    id: "core.night",
    keys: ["n"],
    label: "Night",
    help: "Night mode: the screen dims to a dark veil, for a bedroom",
    group: "time",
    context: "always",
  },
  {
    id: "core.mods",
    keys: ["m"],
    label: "Mods",
    help: "Open the mod menu: switch mods on and off, see their keys",
    group: "mods",
    context: "scene",
  },
  {
    id: "core.escape",
    keys: ["Escape"],
    label: "",
    help: "Close what is open; in full screen leave it; else open the mod menu",
    group: "window",
    context: "always",
  },
  {
    id: "core.fullscreen",
    keys: ["f", "F11"],
    label: "",
    help: "Full screen on or off",
    group: "window",
    context: "always",
  },
  {
    id: "core.pip",
    keys: ["p"],
    label: "",
    help: "Floating miniature on top of other windows (in the miniature: back)",
    group: "window",
    context: "always",
  },
  {
    id: "core.snapshot",
    keys: ["c"],
    label: "Photo",
    help: "Save a picture of the screen (PNG)",
    group: "window",
    context: "always",
  },
  {
    id: "core.help",
    keys: ["?", "F1"],
    label: "Help",
    help: "This list of every key; Esc closes it",
    group: "window",
    context: "always",
  },
] as const satisfies readonly CommandSpec[];

export type CoreCommandId = (typeof CORE_COMMANDS)[number]["id"];

/** Keys the menus handle themselves while open: described, not dispatched. */
export const MENU_KEYS: readonly CommandSpec[] = [
  {
    id: "guide.page",
    keys: ["1", "2", "3"],
    cap: "1-3",
    label: "Page",
    help: "Field guide: species, lineage or island page",
    group: "guide",
    context: "guide",
  },
  {
    id: "guide.turn",
    keys: ["[", "]"],
    cap: "[ ]",
    label: "Page",
    help: "Field guide: previous or next page",
    group: "guide",
    context: "guide",
  },
  {
    id: "guide.select",
    keys: ["ArrowUp", "ArrowDown", "j", "k"],
    cap: "Up Dn",
    label: "Species",
    help: "Field guide: move through the list (J and K too)",
    group: "guide",
    context: "guide",
  },
  {
    id: "guide.jump",
    keys: ["ArrowLeft", "ArrowRight", "PageUp", "PageDown"],
    cap: "PgUp PgDn",
    label: "Jump",
    help: "Field guide: a page of the list at a time; on the island page, change a setting",
    group: "guide",
    context: "guide",
  },
  {
    id: "guide.follow",
    keys: ["Enter", "Space"],
    label: "Follow",
    help: "Field guide: follow the species chosen in the local view",
    group: "guide",
    context: "guide",
  },
  {
    id: "guide.close",
    keys: ["Escape", "Tab", "m"],
    label: "Close",
    help: "Close the field guide (G still asks for a miracle)",
    group: "guide",
    context: "guide",
  },
  {
    id: "menu.move",
    keys: ["ArrowUp", "ArrowDown"],
    cap: "Up Dn",
    label: "Move",
    help: "Mod menu: choose a mod",
    group: "guide",
    context: "mod-menu",
  },
  {
    id: "menu.toggle",
    keys: ["Space", "Enter"],
    label: "Toggle",
    help: "Mod menu: switch the chosen mod on or off",
    group: "guide",
    context: "mod-menu",
  },
  {
    id: "menu.close",
    keys: ["Escape", "m"],
    label: "Close",
    help: "Close the mod menu",
    group: "guide",
    context: "mod-menu",
  },
];

/** Register the core commands with their actions, and the menus' keys as descriptions. */
export function bindCore(
  registry: CommandRegistry,
  actions: Readonly<Record<CoreCommandId, (e: KeyboardEvent) => unknown>>,
): void {
  for (const spec of CORE_COMMANDS) {
    const command: Command = { ...spec, source: "core", run: actions[spec.id] };
    registry.register(command);
  }
  for (const spec of MENU_KEYS) registry.register({ ...spec, source: "core" });
}

/** The core commands described only (no actions): for the key bar's and the docs' tests. */
export function describeCore(registry: CommandRegistry): void {
  for (const spec of [...CORE_COMMANDS, ...MENU_KEYS])
    registry.register({ ...spec, source: "core" });
}
