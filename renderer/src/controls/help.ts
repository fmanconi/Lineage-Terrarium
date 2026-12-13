/**
 * The help screen (`?` or F1, docs/design/controls.md): every key the scene answers to
 * now, read from the one registry of commands (`registry.ts`), grouped, with the mods' keys
 * among them while those mods are on and, at the top, any key two of them claim at once.
 * A modal card in the wooden frame and cream paper of the mod menu, lit by `lantern`.
 */
import {
  DAYLIGHT,
  FADED_INK,
  INK,
  SHADOW_ALPHA,
  SHADOW_COLOUR,
  lampKey,
  lightPicture,
  type Picture,
} from "../captions";
import type { Rgb } from "../atmosphere/light";
import { paintKeycap } from "../keybar";
import { draw, measure } from "../pixelfont";
import {
  GROUP_NAMES,
  GROUP_ORDER,
  capOf,
  keyName,
  type Command,
  type CommandRegistry,
  type Conflict,
} from "./registry";

const FRAME_EDGE = 0x3e2418;
const FRAME_LIT = 0xc48c52;
const FRAME_SHADE = 0x6b3f22;
const CARD = 0xfaf3e1;
const CARD_SHADE = 0xe7dabd;
/** The colour of a conflict's line: the ember of the launcher's errors, darkened for ink. */
const WARN_INK = 0xa8401c;

export const HELP_WIDTH = 480;
export const HELP_HEIGHT = 280;
const SHADOW = 1;
const TITLE_TOP = 6;
const RULE_Y = 18;
const LIST_TOP = 22;
const ROW_HEIGHT = 12;
const LIST_LEFT = 10;
const CAP_COLUMN = 64;
const TEXT_X = LIST_LEFT + CAP_COLUMN + 6;
const TEXT_RIGHT = HELP_WIDTH - 12;
const FOOT_TOP = HELP_HEIGHT - 18;
/** Rows shown at once; the list scrolls past them. */
export const HELP_ROWS = Math.floor((FOOT_TOP - 4 - LIST_TOP) / ROW_HEIGHT);

/** One line of the help: a group's title, a command, or a warning. */
export type HelpRow =
  | { kind: "group"; text: string }
  | { kind: "command"; cap: string; text: string }
  | { kind: "warning"; text: string };

/** Contexts the help lists: what works on the island; the menus show their own keys. */
const LISTED = new Set(["always", "scene", "local-view", "pip"]);

function describe(command: Command): string {
  return command.context === "local-view" ? `${command.help} (local view)` : command.help;
}

/** A conflict in words: which key, who has it, who loses it. */
export function conflictText(conflict: Conflict, nameOf: (source: string) => string): string {
  const [winner, ...others] = conflict.commands;
  const who = (c: Command | undefined): string => (c === undefined ? "?" : nameOf(c.source));
  return `Key ${keyName(conflict.key)}: ${who(winner)} has it, ${others.map(who).join(", ")} never get it`;
}

/** The help's lines for the registry as it is now. */
export function helpRows(
  registry: CommandRegistry,
  nameOf: (source: string) => string = (source) => source,
): HelpRow[] {
  const rows: HelpRow[] = registry
    .conflicts()
    .map((conflict) => ({ kind: "warning", text: conflictText(conflict, nameOf) }));
  for (const group of GROUP_ORDER) {
    const commands = registry
      .all()
      .filter((c) => c.group === group && LISTED.has(c.context) && registry.isActive(c));
    if (commands.length === 0) continue;
    rows.push({ kind: "group", text: GROUP_NAMES[group] });
    for (const command of commands) {
      rows.push({ kind: "command", cap: capOf(command), text: describe(command) });
    }
  }
  rows.push({ kind: "group", text: GROUP_NAMES.guide });
  rows.push({
    kind: "command",
    cap: "Esc",
    text: "The field guide and the mod menu show their own keys at their foot",
  });
  return rows;
}

/** `text` cut to `width` art pixels, with an ellipsis when it had to be cut. */
function fit(text: string, width: number): string {
  if (measure(text) <= width) return text;
  let cut = text;
  while (cut.length > 0 && measure(`${cut}…`) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** Pure pixel painter for the help card. */
export function paintHelp(rows: readonly HelpRow[], offset: number): Picture {
  const width = HELP_WIDTH + SHADOW;
  const height = HELP_HEIGHT + SHADOW;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const put = (x: number, y: number, colour: number, alpha = 255): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const at = 4 * (y * width + x);
    rgba[at] = (colour >> 16) & 255;
    rgba[at + 1] = (colour >> 8) & 255;
    rgba[at + 2] = colour & 255;
    rgba[at + 3] = alpha;
  };
  const text = (words: string, x: number, y: number, colour: number): number =>
    draw(words, x, y, (px, py) => put(px, py, colour));
  for (let y = SHADOW; y < height; y++) {
    for (let x = SHADOW; x < width; x++) put(x, y, SHADOW_COLOUR, SHADOW_ALPHA);
  }
  for (let y = 0; y < HELP_HEIGHT; y++) {
    for (let x = 0; x < HELP_WIDTH; x++) {
      const ring = Math.min(x, y, HELP_WIDTH - 1 - x, HELP_HEIGHT - 1 - y);
      if (ring === 0) put(x, y, FRAME_EDGE);
      else if (ring === 1) put(x, y, Math.min(x, y) === 1 ? FRAME_LIT : FRAME_SHADE);
      else put(x, y, x === 2 || y === 2 ? CARD_SHADE : CARD);
    }
  }
  const title = "KEYS";
  text(title, Math.round((HELP_WIDTH - measure(title)) / 2), TITLE_TOP, INK);
  for (let x = LIST_LEFT; x < HELP_WIDTH - LIST_LEFT; x++) put(x, RULE_Y, CARD_SHADE);

  rows.slice(offset, offset + HELP_ROWS).forEach((row, i) => {
    const y = LIST_TOP + i * ROW_HEIGHT;
    if (row.kind === "group") {
      text(row.text.toUpperCase(), LIST_LEFT, y + 2, FADED_INK);
    } else if (row.kind === "warning") {
      text(fit(row.text, TEXT_RIGHT - LIST_LEFT), LIST_LEFT, y + 2, WARN_INK);
    } else {
      paintKeycap({ kind: "text", text: row.cap }, LIST_LEFT + 8, y, (px, py, c) => put(px, py, c));
      text(fit(row.text, TEXT_RIGHT - TEXT_X), TEXT_X, y + 2, INK);
    }
  });
  const more = rows.length > offset + HELP_ROWS;
  const foot = `${offset > 0 ? "Up " : ""}${more ? "Down: more   " : offset > 0 ? "   " : ""}Esc, ? or F1: close`;
  text(foot, Math.round((HELP_WIDTH - measure(foot)) / 2), FOOT_TOP, FADED_INK);
  return { width, height, rgba };
}

/** Canvas overlay controller for the help screen. */
export class HelpScreen {
  readonly element = document.createElement("canvas");
  private opened = false;
  private offset = 0;
  private rows: HelpRow[] = [];
  private paintedKey: string | null = null;

  constructor(
    screenWidth: number,
    screenHeight: number,
    private readonly registry: CommandRegistry,
    private readonly nameOf: (source: string) => string = (source) => source,
  ) {
    const left = Math.round((screenWidth - HELP_WIDTH) / 2);
    const top = Math.round((screenHeight - HELP_HEIGHT) / 2);
    const share = (v: number, total: number): string => `${(100 * v) / total}%`;
    const style = this.element.style;
    style.position = "absolute";
    style.imageRendering = "pixelated";
    style.pointerEvents = "none";
    style.display = "none";
    style.left = share(left, screenWidth);
    style.top = share(top, screenHeight);
    style.width = share(HELP_WIDTH + SHADOW, screenWidth);
    style.height = share(HELP_HEIGHT + SHADOW, screenHeight);
    this.element.width = HELP_WIDTH + SHADOW;
    this.element.height = HELP_HEIGHT + SHADOW;
    this.element.dataset.testid = "help";
  }

  isOpen(): boolean {
    return this.opened;
  }

  open(): void {
    this.opened = true;
    this.offset = 0;
    this.paintedKey = null;
  }

  close(): void {
    this.opened = false;
  }

  toggle(): void {
    if (this.opened) this.close();
    else this.open();
  }

  /** The lines shown now (tests). */
  lines(): readonly HelpRow[] {
    return helpRows(this.registry, this.nameOf);
  }

  /** A key while open: it takes every key; Esc, `?` and F1 close it, arrows scroll it. */
  handleKey(e: KeyboardEvent): boolean {
    if (!this.opened) return false;
    const last = Math.max(0, this.rows.length - HELP_ROWS);
    if (e.key === "Escape" || e.key === "?" || e.key === "F1") this.close();
    else if (e.key === "ArrowDown" || e.key === "PageDown")
      this.offset = Math.min(last, this.offset + (e.key === "PageDown" ? HELP_ROWS : 1));
    else if (e.key === "ArrowUp" || e.key === "PageUp")
      this.offset = Math.max(0, this.offset - (e.key === "PageUp" ? HELP_ROWS : 1));
    return true;
  }

  update(lamp: Rgb = DAYLIGHT): void {
    if (!this.opened) {
      this.element.style.display = "none";
      return;
    }
    this.rows = helpRows(this.registry, this.nameOf);
    this.offset = Math.min(this.offset, Math.max(0, this.rows.length - HELP_ROWS));
    const key = JSON.stringify([this.rows, this.offset, lampKey(lamp)]);
    if (this.paintedKey !== key) {
      this.paintedKey = key;
      const picture = paintHelp(this.rows, this.offset);
      lightPicture(picture, lamp);
      this.element
        .getContext("2d")
        ?.putImageData(new ImageData(picture.rgba, picture.width, picture.height), 0, 0);
    }
    this.element.style.display = "block";
  }
}
