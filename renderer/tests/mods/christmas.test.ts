import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ChristmasMod,
  OFF_SEASON_DAY,
  SEASON_CHECK_MS,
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
    expect(mod.meta.version).toBe("1.1.0");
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

  it("reads the day it is given, not the wall clock: a still page in December has no snow", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 5));
    const registry = new ModRegistry(memoryStorage());
    const mod = new ChristmasMod(() => OFF_SEASON_DAY);
    registry.register(mod);
    registry.initAll(CTX);
    expect(mod.meta.defaultEnabled).toBe(false);
    expect(isChristmasActive()).toBe(false);
    vi.advanceTimersByTime(SEASON_CHECK_MS);
    expect(isChristmasActive()).toBe(false);
    expect(isHolidaySeason(OFF_SEASON_DAY)).toBe(false);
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

  it("follows the calendar of a kiosk that is never reloaded, until someone chooses", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 15)); // the page loads in mid-November
    const storage = memoryStorage();
    const registry = new ModRegistry(storage);
    const mod = new ChristmasMod();
    registry.register(mod);
    registry.initAll({ ...CTX, storage });
    expect(isChristmasActive()).toBe(false);

    // Weeks later, still the same page: December comes, the menu and the scene agree.
    vi.setSystemTime(new Date(2026, 11, 2, 0, 5));
    vi.advanceTimersByTime(SEASON_CHECK_MS);
    expect(isChristmasActive()).toBe(true);
    expect(registry.isModEnabled("christmas-yule")).toBe(true);

    // And it goes off after 10 January by itself.
    vi.setSystemTime(new Date(2027, 0, 11, 0, 5));
    vi.advanceTimersByTime(SEASON_CHECK_MS);
    expect(isChristmasActive()).toBe(false);
    expect(registry.isModEnabled("christmas-yule")).toBe(false);
  });

  it("leaves it alone once someone has switched it, in or out of season", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20));
    const storage = memoryStorage();
    const registry = new ModRegistry(storage);
    registry.register(new ChristmasMod());
    registry.initAll({ ...CTX, storage });
    expect(isChristmasActive()).toBe(true);
    registry.toggleMod("christmas-yule"); // off, by hand, in the middle of the season
    vi.advanceTimersByTime(3 * SEASON_CHECK_MS);
    expect(isChristmasActive()).toBe(false);

    // The other way round: switched on by hand in March, it stays on in March.
    setChristmasActive(false);
    vi.setSystemTime(new Date(2027, 2, 10));
    const second = memoryStorage();
    const again = new ModRegistry(second);
    again.register(new ChristmasMod());
    again.initAll({ ...CTX, storage: second });
    expect(again.toggleMod("christmas-yule")).toBe(true);
    vi.advanceTimersByTime(5 * SEASON_CHECK_MS);
    expect(isChristmasActive()).toBe(true);
  });

  it("reads its default from the date when asked, not when it was built", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 1));
    const mod = new ChristmasMod();
    expect(mod.meta.defaultEnabled).toBe(false);
    vi.setSystemTime(new Date(2026, 11, 24));
    expect(mod.meta.defaultEnabled).toBe(true);
  });

  it("tells the truth in its description, which the launcher's manifest copies", () => {
    expect(new ChristmasMod().meta.description).toContain("1 December to 10 January");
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
