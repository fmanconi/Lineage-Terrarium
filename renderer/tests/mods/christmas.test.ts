import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ChristmasMod,
  isChristmasActive,
  isHolidaySeason,
  setChristmasActive,
} from "../../src/mods/builtin/christmas";
import { MODS_STORAGE_KEY, ModRegistry, memoryStorage } from "../../src/mods/registry";
import type { ModContext } from "../../src/mods/types";

const CTX = {
  frame: {} as HTMLElement,
  width: 512,
  height: 300,
  storage: memoryStorage(),
} satisfies ModContext;

afterEach(() => {
  setChristmasActive(false);
  vi.useRealTimers();
});

describe("ChristmasMod", () => {
  it("is on by default only in the holiday season", () => {
    const mod = new ChristmasMod();
    expect(mod.meta.id).toBe("christmas-yule");
    expect(mod.meta.name).toBe("Winter Holidays");
    expect(mod.meta.version).toBe("1.0.0");
    expect(mod.meta.description).toContain("hats on the animals");
    expect(mod.meta.defaultEnabled).toBe(isHolidaySeason(new Date()));
  });

  it("stays off when the registry starts it in August", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 7, 15));
    const registry = new ModRegistry(memoryStorage());
    registry.register(new ChristmasMod());
    registry.initAll(CTX);
    expect(isChristmasActive()).toBe(false);
    expect(registry.isModEnabled("christmas-yule")).toBe(false);
  });

  it("keeps the holidays from 1 December to 10 January", () => {
    expect(isHolidaySeason(new Date(2026, 11, 1))).toBe(true);
    expect(isHolidaySeason(new Date(2027, 0, 10))).toBe(true);
    expect(isHolidaySeason(new Date(2027, 0, 11))).toBe(false);
    expect(isHolidaySeason(new Date(2026, 10, 30))).toBe(false);
    expect(isHolidaySeason(new Date(2026, 7, 15))).toBe(false);
  });

  it("switches the festive flag on and off", () => {
    const mod = new ChristmasMod();
    expect(isChristmasActive()).toBe(false);
    mod.enable();
    expect(isChristmasActive()).toBe(true);
    expect(mod.isEnabled()).toBe(true);
    mod.disable();
    expect(isChristmasActive()).toBe(false);
    expect(mod.isEnabled()).toBe(false);
  });

  it("is on when the registry starts it in December, and its toggle is kept", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20));
    const storage = memoryStorage();
    const registry = new ModRegistry(storage);
    registry.register(new ChristmasMod());
    registry.initAll(CTX);
    expect(isChristmasActive()).toBe(true);
    expect(registry.isModEnabled("christmas-yule")).toBe(true);
    expect(registry.toggleMod("christmas-yule")).toBe(false);
    expect(isChristmasActive()).toBe(false);
    expect(JSON.parse(storage.getItem(MODS_STORAGE_KEY) ?? "{}")).toEqual({
      "christmas-yule": false,
    });

    // A reload with the stored state: it starts off.
    setChristmasActive(true);
    const again = new ModRegistry(storage);
    again.register(new ChristmasMod());
    again.initAll(CTX);
    expect(isChristmasActive()).toBe(false);
    expect(again.toggleMod("christmas-yule")).toBe(true);
    expect(isChristmasActive()).toBe(true);
  });
});
