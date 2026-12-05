import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DashboardButtonsMod, type KeyBarLike } from "../../src/mods/builtin/dashboard-buttons";
import { MENU_HEIGHT, MENU_WIDTH, fit, paintModMenu, scrollOffset } from "../../src/mods/menu";
import { measure } from "../../src/pixelfont";
import { MODS_STORAGE_KEY, ModRegistry, memoryStorage } from "../../src/mods/registry";
import type { Mod, ModContext, ModMetadata } from "../../src/mods/types";
import type { StorageLike } from "../../src/settings";

/** A mod that writes down every call it gets. */
class SpyMod implements Mod {
  readonly meta: ModMetadata;
  readonly calls: string[] = [];
  private on = false;

  constructor(
    id: string,
    defaultEnabled: boolean,
    private readonly consumes = false,
  ) {
    this.meta = { id, name: id, version: "1.0.0", description: `The ${id} mod.`, defaultEnabled };
  }

  init(): void {
    this.calls.push("init");
  }
  enable(): void {
    this.on = true;
    this.calls.push("enable");
  }
  disable(): void {
    this.on = false;
    this.calls.push("disable");
  }
  isEnabled(): boolean {
    return this.on;
  }
  update(dtS: number): void {
    this.calls.push(`update ${dtS}`);
  }
  onKey(e: KeyboardEvent): boolean {
    this.calls.push(`key ${e.key}`);
    return this.consumes;
  }
  onPointer(artX: number, artY: number): boolean {
    this.calls.push(`pointer ${artX},${artY}`);
    return this.consumes;
  }
}

const CTX = {
  frame: {} as HTMLElement,
  width: 512,
  height: 300,
  storage: memoryStorage(),
} satisfies ModContext;

const key = (k: string): KeyboardEvent => ({ key: k }) as KeyboardEvent;
const click = {} as PointerEvent;

describe("ModRegistry", () => {
  it("registers mods in order and refuses a duplicate id", () => {
    const registry = new ModRegistry(memoryStorage());
    const a = new SpyMod("a", true);
    const b = new SpyMod("b", false);
    registry.register(a);
    registry.register(b);
    expect(registry.getMods().map((m) => m.meta.id)).toEqual(["a", "b"]);
    expect(registry.getMod("b")).toBe(b);
    expect(registry.getMod("missing")).toBeUndefined();
    expect(() => registry.register(new SpyMod("a", false))).toThrow(/already registered/);
  });

  it("takes each mod's default until it is toggled", () => {
    const registry = new ModRegistry(memoryStorage());
    registry.register(new SpyMod("on", true));
    registry.register(new SpyMod("off", false));
    expect(registry.isModEnabled("on")).toBe(true);
    expect(registry.isModEnabled("off")).toBe(false);
    expect(registry.isModEnabled("missing")).toBe(false);
  });

  it("initialises every mod once, then enables or disables it by its state", () => {
    const registry = new ModRegistry(memoryStorage());
    const a = new SpyMod("a", true);
    const b = new SpyMod("b", false);
    registry.register(a);
    registry.register(b);
    expect(a.calls).toEqual([]);
    registry.initAll(CTX);
    expect(a.calls).toEqual(["init", "enable"]);
    expect(b.calls).toEqual(["init", "disable"]);
    // A mod registered after `initAll` starts at once.
    const c = new SpyMod("c", true);
    registry.register(c);
    expect(c.calls).toEqual(["init", "enable"]);
  });

  it("toggles a mod, calling enable and disable only on a change", () => {
    const registry = new ModRegistry(memoryStorage());
    const a = new SpyMod("a", true);
    registry.register(a);
    registry.initAll(CTX);
    a.calls.length = 0;
    expect(registry.toggleMod("a")).toBe(false);
    expect(a.isEnabled()).toBe(false);
    expect(registry.toggleMod("a")).toBe(true);
    expect(a.isEnabled()).toBe(true);
    registry.setModEnabled("a", true);
    expect(a.calls).toEqual(["disable", "enable"]);
    expect(registry.toggleMod("missing")).toBe(false);
  });

  it("does not switch a mod before initAll, but remembers the state", () => {
    const registry = new ModRegistry(memoryStorage());
    const a = new SpyMod("a", true);
    registry.register(a);
    registry.setModEnabled("a", false);
    expect(a.calls).toEqual([]);
    registry.initAll(CTX);
    expect(a.calls).toEqual(["init", "disable"]);
  });

  it("saves the state and loads it back in a new registry", () => {
    const storage = memoryStorage();
    const first = new ModRegistry(storage);
    first.register(new SpyMod("a", true));
    first.register(new SpyMod("b", false));
    first.toggleMod("a");
    first.toggleMod("b");
    expect(JSON.parse(storage.getItem(MODS_STORAGE_KEY) ?? "null")).toEqual({ a: false, b: true });

    const second = new ModRegistry(storage);
    const a = new SpyMod("a", true);
    const b = new SpyMod("b", false);
    second.register(a);
    second.register(b);
    second.initAll(CTX);
    expect(second.isModEnabled("a")).toBe(false);
    expect(second.isModEnabled("b")).toBe(true);
    expect(a.calls).toEqual(["init", "disable"]);
    expect(b.calls).toEqual(["init", "enable"]);
  });

  it("falls back to defaults on a corrupt or foreign stored state", () => {
    for (const raw of ["not json", "[true]", "null", '{"a": "yes"}']) {
      const storage = memoryStorage();
      storage.setItem(MODS_STORAGE_KEY, raw);
      const registry = new ModRegistry(storage);
      registry.register(new SpyMod("a", true));
      expect(registry.isModEnabled("a")).toBe(true);
    }
  });

  it("works without storage, and ignores a storage that refuses to write", () => {
    const none = new ModRegistry(null);
    none.register(new SpyMod("a", true));
    expect(none.toggleMod("a")).toBe(false);

    const refusing: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    const registry = new ModRegistry(refusing);
    registry.register(new SpyMod("a", true));
    expect(registry.toggleMod("a")).toBe(false);
    expect(registry.isModEnabled("a")).toBe(false);
  });

  it("dispatches updates, keys and clicks to enabled mods only, in order", () => {
    const registry = new ModRegistry(memoryStorage());
    const a = new SpyMod("a", true);
    const off = new SpyMod("off", false);
    const b = new SpyMod("b", true, true);
    const c = new SpyMod("c", true);
    for (const mod of [a, off, b, c]) registry.register(mod);
    // Nothing is dispatched before the mods are started.
    registry.dispatchUpdate(0.5, {});
    expect(registry.dispatchKey(key("x"))).toBe(false);
    registry.initAll(CTX);
    for (const mod of [a, off, b, c]) mod.calls.length = 0;

    registry.dispatchUpdate(0.25, {});
    expect(registry.dispatchKey(key("x"))).toBe(true);
    expect(registry.dispatchPointer(3, 4, click)).toBe(true);
    expect(a.calls).toEqual(["update 0.25", "key x", "pointer 3,4"]);
    expect(b.calls).toEqual(["update 0.25", "key x", "pointer 3,4"]);
    // `b` used the key and the click, so `c` sees neither.
    expect(c.calls).toEqual(["update 0.25"]);
    expect(off.calls).toEqual([]);
  });
});

describe("DashboardButtonsMod", () => {
  const stubBar = (): KeyBarLike & { log: string[] } => {
    const log: string[] = [];
    return {
      log,
      element: { style: { display: "none" } } as HTMLCanvasElement,
      wake: () => log.push("wake"),
      hitAt: () => "guide",
      update: (dtS: number) => {
        log.push(`update ${dtS}`);
      },
    };
  };

  it("is on by default and shows the bar", () => {
    const bar = stubBar();
    const mod = new DashboardButtonsMod(bar);
    const registry = new ModRegistry(memoryStorage());
    registry.register(mod);
    registry.initAll(CTX);
    expect(mod.meta.id).toBe("dashboard-buttons");
    expect(mod.isEnabled()).toBe(true);
    expect(bar.element.style.display).toBe("");
    expect(bar.log).toEqual(["wake"]);
  });

  it("hides the bar, stops updating it and ignores its clicks when off", () => {
    const bar = stubBar();
    const mod = new DashboardButtonsMod(bar);
    const registry = new ModRegistry(memoryStorage());
    registry.register(mod);
    registry.initAll(CTX);
    registry.dispatchUpdate(0.1, {});
    expect(mod.hitAt(500, 290)).toBe("guide");

    registry.toggleMod("dashboard-buttons");
    expect(bar.element.style.display).toBe("none");
    expect(mod.hitAt(500, 290)).toBeNull();
    bar.log.length = 0;
    registry.dispatchUpdate(0.1, {});
    mod.update(0.1, {});
    expect(bar.log).toEqual([]);
  });
});

describe("Mod menu painter", () => {
  const entry = (name: string, enabled: boolean) => ({
    name,
    version: "1.0.0",
    description: "A mod that does one small thing, described at some length to wrap.",
    enabled,
  });

  it("paints a framed card with one row per mod shown", () => {
    const layout = paintModMenu([entry("One", true), entry("Two", false)], 1, 0);
    expect(layout.picture.width).toBe(MENU_WIDTH + 1);
    expect(layout.picture.height).toBe(MENU_HEIGHT + 1);
    expect(layout.rows.map((r) => r.index)).toEqual([0, 1]);
    expect(layout.close.x1).toBeGreaterThan(layout.close.x0);
    // Every pixel of the card is opaque; the corner is the dark frame edge.
    expect(Array.from(layout.picture.rgba.slice(0, 4))).toEqual([0x3e, 0x24, 0x18, 255]);
  });

  it("scrolls the list so the selected mod stays in view", () => {
    expect(scrollOffset(0, 0, 3)).toBe(0);
    expect(scrollOffset(7, 0, 10)).toBe(2);
    expect(scrollOffset(1, 4, 10)).toBe(1);
    expect(scrollOffset(9, 9, 10)).toBe(4);
    const many = Array.from({ length: 10 }, (_, i) => entry(`Mod ${i}`, i % 2 === 0));
    const layout = paintModMenu(many, 7, scrollOffset(7, 0, many.length));
    expect(layout.rows.map((r) => r.index)).toEqual([2, 3, 4, 5, 6, 7]);
  });

  it("paints an empty registry without rows", () => {
    expect(paintModMenu([], 0, 0).rows).toEqual([]);
  });

  it("cuts a long name with an ellipsis so that it stays off the arrows and the frame", () => {
    const long = "A name much too long to fit on one row of the little menu card";
    const cut = fit(long, 60);
    expect(cut.endsWith("…")).toBe(true);
    expect(measure(cut)).toBeLessThanOrEqual(60);
    expect(fit("Short", 60)).toBe("Short");

    // Beyond the name's room the row is the same as with a one-letter name.
    const row = (name: string): number[] => {
      const layout = paintModMenu([entry(name, true)], 0, 0);
      const { y0, y1 } = layout.rows[0] ?? { y0: 0, y1: 0 };
      const w = layout.picture.width;
      const out: number[] = [];
      for (let y = y0; y <= y1; y++) {
        // From where the scroll arrows would be (the name has to end before it).
        for (let x = 304; x < w; x++) {
          const at = 4 * (y * w + x);
          out.push(...layout.picture.rgba.slice(at, at + 4));
        }
      }
      return out;
    };
    expect(row(long)).toEqual(row("X"));
  });
});

/** A mod built from a few overrides: the calls it gets are written in `calls`. */
function mod(
  id: string,
  over: Partial<Mod> & { defaultEnabled?: boolean } = {},
): Mod & { calls: string[] } {
  const calls: string[] = [];
  const { defaultEnabled = true, ...rest } = over;
  return {
    meta: { id, name: id, version: "1.0.0", description: `The ${id} mod.`, defaultEnabled },
    calls,
    init: () => void calls.push("init"),
    enable: () => void calls.push("enable"),
    disable: () => void calls.push("disable"),
    isEnabled: () => true,
    update: () => void calls.push("update"),
    onKey: () => {
      calls.push("key");
      return false;
    },
    onPointer: () => {
      calls.push("pointer");
      return false;
    },
    ...rest,
  };
}

const boom = (): never => {
  throw new Error("boom");
};

const command = (name: string, keys: string[] = ["x"]) => ({
  name,
  keys,
  label: name,
  help: `Does ${name}.`,
  context: "scene" as const,
});

describe("ModRegistry: a mod that throws does not stop the scene", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  it("catches an update that throws, switches the mod off and keeps updating the others", () => {
    const storage = memoryStorage();
    const registry = new ModRegistry(storage);
    const bad = mod("bad", { update: boom });
    const good = mod("good");
    registry.register(bad);
    registry.register(good);
    registry.initAll(CTX);
    good.calls.length = 0;

    expect(() => registry.dispatchUpdate(0.1, {})).not.toThrow();
    expect(good.calls).toEqual(["update"]);
    expect(registry.isModEnabled("bad")).toBe(false);
    expect(bad.calls.at(-1)).toBe("disable");
    // Off for the session only: nothing was saved, and it is not offered the next frame.
    expect(storage.getItem(MODS_STORAGE_KEY)).toBeNull();
    bad.calls.length = 0;
    registry.dispatchUpdate(0.1, {});
    expect(bad.calls).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("catches keys and clicks that throw, and offers them on to the next mod", () => {
    const used = mod("used", { onKey: () => true, onPointer: () => true });
    const keys = new ModRegistry(memoryStorage());
    keys.register(mod("bad", { onKey: boom }));
    keys.register(used);
    keys.initAll(CTX);
    expect(keys.dispatchKey(key("x"))).toBe(true);
    expect(keys.isModEnabled("bad")).toBe(false);

    const clicks = new ModRegistry(memoryStorage());
    clicks.register(mod("bad", { onPointer: boom }));
    clicks.register(used);
    clicks.initAll(CTX);
    expect(clicks.dispatchPointer(1, 2, click)).toBe(true);
    expect(clicks.isModEnabled("bad")).toBe(false);
  });

  it("catches a declared command that throws", () => {
    const registry = new ModRegistry(memoryStorage());
    registry.register(mod("bad", { commands: [{ ...command("a"), run: boom }] }));
    registry.register(mod("good", { commands: [{ ...command("b"), run: () => true }] }));
    registry.initAll(CTX);
    expect(registry.dispatchKey(key("x"))).toBe(true);
    expect(registry.isModEnabled("bad")).toBe(false);
    expect(registry.isModEnabled("good")).toBe(true);
  });

  it("lets the owner switch a mod that threw back on from the menu", () => {
    const registry = new ModRegistry(memoryStorage());
    let fails = true;
    const flaky = mod("flaky");
    flaky.update = (): void => {
      if (fails) boom();
      flaky.calls.push("update");
    };
    registry.register(flaky);
    registry.initAll(CTX);
    registry.dispatchUpdate(0.1, {});
    expect(registry.isModEnabled("flaky")).toBe(false);
    fails = false;
    expect(registry.toggleMod("flaky")).toBe(true);
    flaky.calls.length = 0;
    registry.dispatchUpdate(0.1, {});
    expect(flaky.calls).toEqual(["update"]);
  });

  it("saves a switch only if enable worked, and restores the state if it threw", () => {
    const storage = memoryStorage();
    const registry = new ModRegistry(storage);
    let enable: () => void = () => {};
    const touchy = mod("touchy", { defaultEnabled: false, enable: () => enable() });
    registry.register(touchy);
    registry.initAll(CTX);
    enable = boom;
    expect(() => registry.setModEnabled("touchy", true)).not.toThrow();
    expect(registry.isModEnabled("touchy")).toBe(false);
    expect(storage.getItem(MODS_STORAGE_KEY)).toBeNull();
    expect(registry.toggleMod("touchy")).toBe(false);
    enable = () => {};
    expect(registry.toggleMod("touchy")).toBe(true);
    expect(JSON.parse(storage.getItem(MODS_STORAGE_KEY) ?? "null")).toEqual({ touchy: true });
  });

  it("switches a mod off even when its disable throws, and saves that", () => {
    const storage = memoryStorage();
    const registry = new ModRegistry(storage);
    let disable: () => void = () => {};
    registry.register(mod("stuck", { disable: () => disable() }));
    registry.initAll(CTX);
    disable = boom;
    expect(registry.toggleMod("stuck")).toBe(false);
    expect(JSON.parse(storage.getItem(MODS_STORAGE_KEY) ?? "null")).toEqual({ stuck: false });
  });

  it("leaves out a mod that fails to start, after initAll, and says why", () => {
    const registry = new ModRegistry(memoryStorage());
    registry.initAll(CTX);
    const bad = mod("bad", { init: boom, commands: [command("a")] });
    expect(() => registry.register(bad)).toThrow("boom");
    expect(registry.getMod("bad")).toBeUndefined();
    expect(registry.commands.all()).toEqual([]);
    // Its id is free again and nothing of it is left to be updated.
    registry.register(mod("bad"));
    expect(registry.getMod("bad")).toBeDefined();
  });

  it("leaves out a mod whose commands clash, with none of them kept", () => {
    const registry = new ModRegistry(memoryStorage());
    const twice = mod("twice", { commands: [command("a", ["a"]), command("a", ["b"])] });
    expect(() => registry.register(twice)).toThrow(/already registered/);
    expect(registry.getMods()).toEqual([]);
    expect(registry.commands.all()).toEqual([]);
  });

  it("starts the other mods when one fails in initAll, and drops the one that failed", () => {
    const registry = new ModRegistry(memoryStorage());
    const bad = mod("bad", { enable: boom });
    const good = mod("good");
    registry.register(bad);
    registry.register(good);
    expect(() => registry.initAll(CTX)).not.toThrow();
    expect(registry.getMods().map((m) => m.meta.id)).toEqual(["good"]);
    expect(good.calls).toEqual(["init", "enable"]);
  });

  it("refuses commands the registry and the menu could not read", () => {
    const registry = new ModRegistry(memoryStorage());
    const noKeys = { ...command("a"), keys: undefined } as unknown;
    const bad = [
      mod("nokeys", { commands: [noKeys] as never }),
      mod("notalist", { commands: {} as never }),
      mod("nolabel", { commands: [{ ...command("a"), label: undefined }] as never }),
      mod("context", { commands: [{ ...command("a"), context: "nowhere" }] as never }),
    ];
    for (const m of bad) expect(() => registry.register(m)).toThrow();
    expect(registry.getMods()).toEqual([]);
  });

  it("refuses the scene's own id and ids with a dot", () => {
    const registry = new ModRegistry(memoryStorage());
    expect(() => registry.register(mod("core"))).toThrow(/scene's own id/);
    expect(() => registry.register(mod("a.b"))).toThrow(/dot/);
    expect(registry.getMods()).toEqual([]);
  });

  it("calls dispose at the end, and takes a mod out whole with unregister", () => {
    const registry = new ModRegistry(memoryStorage());
    const parts: string[] = [];
    const layer = { removeFromParent: () => void parts.push("layer") };
    const a = mod("a", {
      commands: [command("k")],
      layers: { over: layer as never },
      dispose: () => void parts.push("dispose a"),
    });
    const b = mod("b", { dispose: boom });
    registry.register(a);
    registry.register(b);
    registry.initAll(CTX);

    expect(() => registry.disposeAll()).not.toThrow();
    expect(parts).toEqual(["dispose a"]);
    parts.length = 0;
    registry.unregister("a");
    expect(parts).toEqual(["dispose a", "layer"]);
    expect(a.calls.at(-1)).toBe("disable");
    expect(registry.getMod("a")).toBeUndefined();
    expect(registry.commands.all()).toEqual([]);
    registry.unregister("missing");
  });
});
