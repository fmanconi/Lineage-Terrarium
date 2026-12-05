import { describe, expect, it } from "vitest";
import {
  CCTV_STORAGE_KEY,
  ExplorerCctvMod,
  FREE_ROAM_IDLE_S,
} from "../../src/mods/builtin/explorer-cctv";
import { memoryStorage } from "../../src/mods/registry";
import type { ModContext } from "../../src/mods/types";

/** A key event as a browser gives it: `key` is what the layout makes of the press. */
const press = (key: string, extra: Partial<KeyboardEvent> = {}): KeyboardEvent =>
  ({ key, shiftKey: false, ctrlKey: false, altKey: false, ...extra }) as KeyboardEvent;

/** What the scene tells the mods each frame, as far as the CCTV reads it. */
const frame = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  camX: 128,
  camY: 75,
  view: "middle",
  tile: 8,
  worldWidth: 256,
  worldHeight: 150,
  ...extra,
});

describe("ExplorerCctvMod", () => {
  const ctx: ModContext = {
    frame: {} as HTMLElement,
    width: 512,
    height: 300,
    storage: memoryStorage(),
  };

  const started = (): ExplorerCctvMod => {
    const mod = new ExplorerCctvMod();
    mod.init({ ...ctx, storage: memoryStorage() });
    mod.enable();
    return mod;
  };

  it("registers metadata with defaultEnabled=true", () => {
    const mod = new ExplorerCctvMod();
    expect(mod.meta.id).toBe("explorer-cctv");
    expect(mod.meta.name).toBe("Explorer & Wildlife CCTV");
    expect(mod.meta.defaultEnabled).toBe(true);
  });

  it("promises only what it does: no dragging, no gliding", () => {
    const { description } = new ExplorerCctvMod().meta;
    expect(description).not.toMatch(/drag|glide/i);
    // And the patrol it names has a key.
    expect(description).toMatch(/patrol/i);
    const keys = new ExplorerCctvMod().commands.flatMap((c) => c.keys);
    expect(keys).toContain("t");
  });

  it("saves and recalls CCTV bookmarks via keyboard", () => {
    const mod = new ExplorerCctvMod();
    mod.init(ctx);
    mod.enable();

    mod.update(0.1, { camX: 120, camY: 80 });

    // Shift + 1 saves current position
    expect(mod.onKey({ key: "1", shiftKey: true } as unknown as KeyboardEvent)).toBe(true);
    expect(mod.getBookmark(1)).toEqual({ x: 120, y: 80 });

    // Pan away with W/A/S/D
    expect(mod.onKey({ key: "w", shiftKey: false } as unknown as KeyboardEvent)).toBe(true);
    expect(mod.isFreeRoam()).toBe(true);
    expect(mod.getTargetPosition()?.y).toBe(78);

    // Pressing '1' without Shift recalls the CCTV bookmark
    expect(mod.onKey({ key: "1", shiftKey: false } as unknown as KeyboardEvent)).toBe(true);
    expect(mod.getTargetPosition()).toEqual({ x: 120, y: 80 });
  });

  it("saves with Shift and a digit as a real keyboard sends it: the symbol, and the place", () => {
    const mod = started();
    mod.update(0.1, frame({ camX: 90, camY: 60 }));
    // Shift+2 on most layouts: `key` is `@` (or `"`), `code` still says the digit.
    expect(mod.onKey(press("@", { shiftKey: true, code: "Digit2" }))).toBe(true);
    expect(mod.getBookmark(2)).toEqual({ x: 90, y: 60 });
    // A symbol with no digit behind it is not a save.
    expect(mod.onKey(press("!", { shiftKey: true, code: "KeyQ" }))).toBe(false);
  });

  it("cycles bookmarks in patrol mode, which the T key starts and stops", () => {
    const mod = new ExplorerCctvMod();
    mod.init(ctx);
    mod.enable();

    mod.saveBookmark(1, 10, 10);
    mod.saveBookmark(2, 20, 20);

    expect(mod.onKey(press("t"))).toBe(true);
    expect(mod.isPatrolMode()).toBe(true);

    // Update with 19 seconds to trigger next patrol step
    mod.update(19, { camX: 10, camY: 10 });
    expect(mod.getTargetPosition()).toEqual({ x: 20, y: 20 });

    expect(mod.onKey(press("T"))).toBe(true);
    expect(mod.isPatrolMode()).toBe(false);
  });

  it("gives the camera back: R, the map, and a few idle minutes", () => {
    const mod = started();
    mod.update(0.1, frame());
    expect(mod.onKey(press("r"))).toBe(false); // nothing to give back
    mod.onKey(press("w"));
    expect(mod.isFreeRoam()).toBe(true);
    expect(mod.onKey(press("r"))).toBe(true);
    expect(mod.isFreeRoam()).toBe(false);
    expect(mod.getTargetPosition()).toBeNull();

    // On the map the camera is not held: the map shows the whole world.
    mod.onKey(press("d"));
    mod.update(0.1, frame({ view: "map" }));
    expect(mod.isFreeRoam()).toBe(false);

    // Idle for good: the director has it back. A key resets the wait.
    mod.onKey(press("a"));
    mod.update(FREE_ROAM_IDLE_S - 1, frame());
    expect(mod.isFreeRoam()).toBe(true);
    mod.onKey(press("a"));
    mod.update(FREE_ROAM_IDLE_S - 1, frame());
    expect(mod.isFreeRoam()).toBe(true);
    mod.update(2, frame());
    expect(mod.isFreeRoam()).toBe(false);
  });

  it("keeps the view inside the world, whatever the world's size", () => {
    const mod = started();
    // 8 art pixels to the cell: the 512 × 300 screen sees 64 × 37.5 cells.
    mod.update(0.1, frame({ camX: 40, camY: 30 }));
    for (let i = 0; i < 40; i++) mod.onKey(press("a"));
    for (let i = 0; i < 40; i++) mod.onKey(press("w"));
    expect(mod.getTargetPosition()).toEqual({ x: 32, y: 18.75 });
    for (let i = 0; i < 200; i++) mod.onKey(press("ArrowRight"));
    for (let i = 0; i < 200; i++) mod.onKey(press("ArrowDown"));
    // Not the 250 and 145 the keys used to stop at.
    expect(mod.getTargetPosition()).toEqual({ x: 224, y: 131.25 });

    // A smaller world: the same keys stop sooner.
    const small = started();
    small.update(0.1, frame({ camX: 40, camY: 30, worldWidth: 100, worldHeight: 60 }));
    for (let i = 0; i < 100; i++) small.onKey(press("d"));
    expect(small.getTargetPosition()?.x).toBe(68);
  });

  it("goes to a bookmark that lies outside a world now smaller, to the nearest place inside", () => {
    const mod = started();
    mod.update(0.1, frame({ worldWidth: 100, worldHeight: 60 }));
    mod.saveBookmark(3, 240, 140);
    mod.onKey(press("3"));
    expect(mod.getTargetPosition()).toEqual({ x: 68, y: 41.25 });
  });

  it("keeps working when the storage refuses to save", () => {
    const refusing = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => undefined,
    };
    const mod = new ExplorerCctvMod();
    mod.init({ ...ctx, storage: refusing });
    mod.enable();
    mod.update(0.1, frame({ camX: 70, camY: 50 }));
    expect(mod.onKey(press("!", { shiftKey: true, code: "Digit1" }))).toBe(true);
    expect(mod.getBookmark(1)).toEqual({ x: 70, y: 50 });
  });

  it("loads the bookmarks it saved", () => {
    const storage = memoryStorage();
    const mod = new ExplorerCctvMod();
    mod.init({ ...ctx, storage });
    mod.enable();
    mod.saveBookmark(4, 12, 34);
    expect(JSON.parse(storage.getItem(CCTV_STORAGE_KEY) ?? "{}")).toEqual({ 4: { x: 12, y: 34 } });
    const again = new ExplorerCctvMod();
    again.init({ ...ctx, storage });
    expect(again.getBookmark(4)).toEqual({ x: 12, y: 34 });
  });
});
