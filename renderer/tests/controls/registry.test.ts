import { describe, expect, it } from "vitest";

import { CORE_COMMANDS, bindCore, describeCore } from "../../src/controls/commands";
import { HELP_ROWS, HelpScreen, helpRows, paintHelp } from "../../src/controls/help";
import {
  CommandRegistry,
  capOf,
  contextsOverlap,
  matchesKey,
  type CommandContext,
} from "../../src/controls/registry";
import { hintsForState } from "../../src/keybar";
import { BiophonyMod } from "../../src/mods/builtin/biophony";
import { EcoHeatmapMod } from "../../src/mods/builtin/eco-heatmap";
import { ExplorerCctvMod } from "../../src/mods/builtin/explorer-cctv";
import { FaunaAnalystMod } from "../../src/mods/builtin/fauna-analyst";
import { FormicariumMod } from "../../src/mods/builtin/formicarium";
import { HealthBarsMod } from "../../src/mods/builtin/healthbars";
import { XlScaleMod } from "../../src/mods/builtin/xl-scale";
import { ModRegistry, memoryStorage } from "../../src/mods/registry";
import type { Mod, ModCommand, ModMetadata } from "../../src/mods/types";
import { fakeCanvas } from "../support/canvas";

fakeCanvas();

const ev = (key: string, more: Partial<KeyboardEvent> = {}): KeyboardEvent =>
  ({ key, preventDefault: () => undefined, ...more }) as KeyboardEvent;
const SCENE: ReadonlySet<CommandContext> = new Set(["scene", "local-view"]);
const CTX = { frame: {} as HTMLElement, width: 512, height: 300, storage: memoryStorage() };

/** A mod declaring keys, with or without its own action. */
class KeyedMod implements Mod {
  readonly meta: ModMetadata;
  readonly seen: string[] = [];
  private on = false;
  constructor(
    id: string,
    readonly commands: readonly ModCommand[],
    defaultEnabled = true,
  ) {
    this.meta = { id, name: `Mod ${id}`, version: "1", description: "", defaultEnabled };
  }
  init(): void {}
  enable(): void {
    this.on = true;
  }
  disable(): void {
    this.on = false;
  }
  isEnabled(): boolean {
    return this.on;
  }
  onKey(e: KeyboardEvent): boolean {
    this.seen.push(e.key);
    return true;
  }
}

describe("keys", () => {
  it("match letters in either case, Space, and Shift+digit by the key's place", () => {
    expect(matchesKey("v", ev("V"))).toBe(true);
    expect(matchesKey("Space", ev(" "))).toBe(true);
    expect(matchesKey("Shift+1", ev("!", { shiftKey: true, code: "Digit1" }))).toBe(true);
    expect(matchesKey("1", ev("!", { shiftKey: true, code: "Digit1" }))).toBe(false);
    expect(matchesKey("Escape", ev("Esc"))).toBe(false);
  });

  it("read on the keycap as the owner knows them", () => {
    expect(capOf({ keys: ["Escape"] })).toBe("Esc");
    expect(capOf({ keys: ["v", "Space"] })).toBe("V");
    expect(capOf({ keys: ["1", "2"], cap: "1-3" })).toBe("1-3");
  });

  it("overlap where both can be in force", () => {
    expect(contextsOverlap("always", "guide")).toBe(true);
    expect(contextsOverlap("scene", "local-view")).toBe(true);
    expect(contextsOverlap("scene", "guide")).toBe(false);
  });
});

describe("CommandRegistry", () => {
  it("runs the first live command of the context for the key, and refuses a second id", () => {
    const registry = new CommandRegistry();
    const ran: string[] = [];
    registry.register({
      id: "a",
      keys: ["x"],
      label: "",
      help: "",
      group: "view",
      context: "scene",
      source: "core",
      run: () => void ran.push("a"),
    });
    expect(registry.dispatch(ev("x"), new Set(["guide"]))).toBe(false);
    expect(registry.dispatch(ev("X"), SCENE)).toBe(true);
    expect(ran).toEqual(["a"]);
    const [first] = registry.all();
    expect(first).toBeDefined();
    if (first !== undefined) {
      expect(() => registry.register({ ...first, source: "other" })).toThrow();
    }
  });

  it("the scene's own keys are the ones the owner uses, and none of them clash", () => {
    const registry = new CommandRegistry();
    describeCore(registry);
    const keysOf = (id: string): readonly string[] => registry.get(id)?.keys ?? [];
    expect(keysOf("core.guide")).toEqual(["Tab"]);
    expect(keysOf("core.view")).toEqual(["v", "Space", "Enter"]);
    expect(keysOf("core.miracle")).toEqual(["g"]);
    expect(keysOf("core.night")).toEqual(["n"]);
    expect(keysOf("core.mods")).toEqual(["m"]);
    expect(keysOf("core.fullscreen")).toEqual(["f", "F11"]);
    expect(keysOf("core.pip")).toEqual(["p"]);
    expect(keysOf("core.snapshot")).toEqual(["c"]);
    expect(keysOf("core.help")).toEqual(["?", "F1"]);
    expect(registry.conflicts(false)).toEqual([]);
  });

  it("binds every core command to an action", () => {
    const registry = new CommandRegistry();
    const ran: string[] = [];
    const actions: Record<string, () => unknown> = Object.fromEntries(
      CORE_COMMANDS.map((c) => [c.id, () => ran.push(c.id)]),
    );
    bindCore(registry, actions as unknown as Parameters<typeof bindCore>[1]);
    expect(registry.dispatch(ev("?"), new Set(["always"]))).toBe(true);
    expect(registry.dispatch(ev("Tab"), SCENE)).toBe(true);
    expect(ran).toEqual(["core.help", "core.guide"]);
  });
});

describe("mods in the registry", () => {
  it("declare their keys; an undeclared action goes to onKey, and only while the mod is on", () => {
    const mods = new ModRegistry(memoryStorage());
    const mod = new KeyedMod("zoomer", [
      { name: "zoom", keys: ["z"], label: "Zoom", help: "Zoom in", context: "scene" },
    ]);
    mods.register(mod);
    expect(mods.commands.get("zoomer.zoom")?.source).toBe("zoomer");
    expect(mods.dispatchKey(ev("z"))).toBe(false); // not initialised yet
    mods.initAll(CTX);
    expect(mods.dispatchKey(ev("z"))).toBe(true);
    expect(mods.dispatchKey(ev("q"))).toBe(false); // a key it did not declare
    mods.setModEnabled("zoomer", false);
    expect(mods.dispatchKey(ev("z"))).toBe(false);
    expect(mod.seen).toEqual(["z"]);
  });

  it("a command with its own action runs it, onKey is not called", () => {
    const mods = new ModRegistry(memoryStorage());
    let ran = 0;
    const mod = new KeyedMod("new", [
      { name: "go", keys: ["k"], label: "", help: "", context: "scene", run: () => void ran++ },
    ]);
    mods.register(mod);
    mods.initAll(CTX);
    expect(mods.dispatchKey(ev("k"))).toBe(true);
    expect(ran).toBe(1);
    expect(mod.seen).toEqual([]);
  });

  it("a key two mods claim is a conflict while both are on; the first registered keeps it", () => {
    const mods = new ModRegistry(memoryStorage());
    const first = new KeyedMod("one", [
      { name: "a", keys: ["e"], label: "", help: "", context: "scene" },
    ]);
    const second = new KeyedMod(
      "two",
      [{ name: "b", keys: ["E"], label: "", help: "", context: "local-view" }],
      false,
    );
    mods.register(first);
    mods.register(second);
    mods.initAll(CTX);
    expect(mods.commands.conflicts()).toEqual([]);
    expect(mods.commands.conflicts(false).map((c) => c.key)).toEqual(["e"]);
    mods.setModEnabled("two", true);
    const [conflict] = mods.commands.conflicts();
    expect(conflict?.commands.map((c) => c.source)).toEqual(["one", "two"]);
    mods.dispatchKey(ev("e"));
    expect(first.seen).toEqual(["e"]);
    expect(second.seen).toEqual([]);
  });

  it("the built-in mods declare the keys they answer to; E is the one they share", () => {
    const mods = new ModRegistry(memoryStorage());
    describeCore(mods.commands);
    for (const mod of [
      new HealthBarsMod(),
      new EcoHeatmapMod(),
      new BiophonyMod(),
      new XlScaleMod(),
      new FormicariumMod(),
      new FaunaAnalystMod(),
      new ExplorerCctvMod(),
    ]) {
      mods.register(mod);
    }
    const declared = mods.commands
      .all()
      .filter((c) => c.source !== "core")
      .map((c) => `${c.source}:${c.keys.join(",")}`);
    expect(declared).toEqual([
      "health-bars:h",
      "eco-heatmap:e",
      "biophony-soundscape:u",
      "biophony-soundscape:+,=,]",
      "biophony-soundscape:-,_,[",
      "biophony-soundscape:0",
      "xl-scale:z",
      "formicarium:i",
      "fauna-analyst:x",
      "explorer-cctv:w,a,s,d,ArrowUp,ArrowDown,ArrowLeft,ArrowRight",
      "explorer-cctv:1,2,3,4",
      "explorer-cctv:Shift+1,Shift+2,Shift+3,Shift+4",
      "explorer-cctv:r",
      "explorer-cctv:t",
    ]);
    // Every conflict there could be among the scene and the built-in mods.
    const clashes = mods.commands.conflicts(false).map((c) => ({
      key: c.key,
      owners: c.commands.map((command) => command.source),
    }));
    expect(clashes).toEqual([]);
  });

  it("CCTV saves a place with Shift and a digit, whatever symbol the layout gives", () => {
    const mod = new ExplorerCctvMod();
    mod.enable();
    expect(mod.onKey(ev("!", { shiftKey: true, code: "Digit1" }))).toBe(true);
    expect(mod.onKey(ev("1"))).toBe(true); // the place saved is there to visit
  });
});

describe("what the registry draws", () => {
  it("the key bar takes its keycaps and words from the registry", () => {
    const registry = new CommandRegistry();
    describeCore(registry);
    const bar = hintsForState(false, "species", "ready", false, false, false, false, registry);
    expect(bar.map((h) => [h.id, h.key.kind === "text" ? h.key.text : "", h.label])).toEqual([
      ["guide", "Tab", "Guide"],
      ["view", "V", "View"],
      ["miracle", "G", "Miracle"],
      ["night", "N", "Night"],
      ["mods", "M", "Mods"],
      ["fullscreen", "F", ""],
      ["pip", "P", ""],
      ["audio", "U", ""],
    ]);
  });

  it("the help lists the live keys by group, conflicts first, and the mods' keys while on", () => {
    const mods = new ModRegistry(memoryStorage());
    describeCore(mods.commands);
    // A mod of the user's that took the key the Data Overlays have (no two built-in do).
    mods.register(
      new KeyedMod("rival", [
        { name: "next", keys: ["e"], label: "Rival", help: "Rival: next", context: "scene" },
      ]),
    );
    const eco = new EcoHeatmapMod();
    mods.register(eco);
    mods.initAll(CTX);
    const texts = (): string[] => helpRows(mods.commands).map((r) => r.text);
    expect(texts()).toContain("View");
    expect(texts().some((t) => t.startsWith("Rival"))).toBe(true);
    expect(texts().some((t) => t.startsWith("Data Overlays"))).toBe(false); // off by default
    mods.setModEnabled("eco-heatmap", true);
    const rows = helpRows(mods.commands, (s) => mods.getMod(s)?.meta.name ?? s);
    expect(rows[0]).toEqual({
      kind: "warning",
      text: "Key E: Mod rival has it, Data Overlays never get it",
    });
    const picture = paintHelp(rows, 0);
    expect(picture.width).toBeGreaterThan(400);
    expect(rows.length).toBeGreaterThan(HELP_ROWS - 10);
  });

  it("the help screen opens with ?, scrolls, and closes with Esc", () => {
    const registry = new CommandRegistry();
    describeCore(registry);
    const help = new HelpScreen(512, 300, registry);
    expect(help.handleKey(ev("?"))).toBe(false); // closed: the key is not its
    help.open();
    help.update();
    expect(help.element.style.display).toBe("block");
    expect(help.handleKey(ev("v"))).toBe(true); // modal
    expect(help.isOpen()).toBe(true);
    help.handleKey(ev("Escape"));
    expect(help.isOpen()).toBe(false);
  });
});
