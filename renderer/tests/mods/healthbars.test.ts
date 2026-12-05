import { describe, expect, it } from "vitest";
import {
  BAR_COLOURS,
  CRITICAL_AT,
  HealthBarsMod,
  LINGER_S,
  SHOW_BELOW,
  barOf,
} from "../../src/mods/builtin/healthbars";

describe("Health Bars mod", () => {
  it("registers its metadata", () => {
    const mod = new HealthBarsMod();
    expect(mod.meta.id).toBe("health-bars");
    expect(mod.meta.defaultEnabled).toBe(true);
    expect(mod.layers.over).toBeDefined();
  });

  it("shows a bar only below a third of a full reserve", () => {
    expect(SHOW_BELOW / 16).toBeLessThan(1 / 3 + 0.01);
    expect(barOf(undefined)).toBeNull();
    expect(barOf(15)).toBeNull();
    expect(barOf(SHOW_BELOW)).toBeNull();
    expect(barOf(SHOW_BELOW - 1)).not.toBeNull();
  });

  it("is amber while low and red when nearly starved, and never empty", () => {
    expect(barOf(SHOW_BELOW - 1)?.colour).toBe(BAR_COLOURS.low);
    expect(barOf(CRITICAL_AT)?.colour).toBe(BAR_COLOURS.critical);
    expect(barOf(0)?.colour).toBe(BAR_COLOURS.critical);
    expect(barOf(0)?.fill).toBeGreaterThan(0);
    expect(barOf(SHOW_BELOW - 1)?.fill).toBe(SHOW_BELOW / 16);
  });

  it("shows on a fighter whatever its energy, green when well", () => {
    expect(barOf(15, true)).toEqual({ fill: 1, colour: BAR_COLOURS.well });
    expect(barOf(8, true)?.colour).toBe(BAR_COLOURS.well);
    expect(barOf(1, true)?.colour).toBe(BAR_COLOURS.critical);
    expect(barOf(undefined, true)).toBeNull();
  });

  it("keeps a fighter's bar up a while after the fight", () => {
    const mod = new HealthBarsMod();
    mod.enable();
    const draws = (): number =>
      (mod.layers.over?.children[0] as { context?: { instructions?: unknown[] } }).context
        ?.instructions?.length ?? 0;
    mod.update(0.016, {
      view: "local",
      animals: [{ id: 7, x: 5, y: 5, energy: 14, fighting: true }],
    });
    expect(draws()).toBeGreaterThan(0);
    mod.update(1, { view: "local", animals: [{ id: 7, x: 5, y: 5, energy: 14 }] });
    expect(draws()).toBeGreaterThan(0);
    mod.update(LINGER_S, { view: "local", animals: [{ id: 7, x: 5, y: 5, energy: 14 }] });
    expect(draws()).toBe(0);
  });

  it("draws only in the middle and local views, and only while on", () => {
    const mod = new HealthBarsMod();
    const animals = [
      { x: 10, y: 10, energy: 1 },
      { x: 12, y: 10, energy: 12 },
    ];
    const over = mod.layers.over;
    mod.update(0.016, { view: "local", animals });
    expect(over?.visible).toBe(false); // off
    mod.enable();
    mod.update(0.016, { view: "local", animals });
    expect(over?.visible).toBe(true);
    mod.update(0.016, { view: "map", animals });
    expect(over?.visible).toBe(false);
    mod.update(0.016, { view: "middle", animals });
    expect(over?.visible).toBe(true);
    mod.disable();
    expect(over?.visible).toBe(false);
  });

  it("cycles display modes between smart, always, and focused with [H]", () => {
    const mod = new HealthBarsMod();
    mod.enable();
    expect(mod.getMode()).toBe("smart");
    expect(mod.onKey?.({ key: "h" } as unknown as KeyboardEvent)).toBe(true);
    expect(mod.getMode()).toBe("always");
    expect(mod.onKey?.({ key: "H" } as unknown as KeyboardEvent)).toBe(true);
    expect(mod.getMode()).toBe("focused");
    expect(mod.onKey?.({ key: "h" } as unknown as KeyboardEvent)).toBe(true);
    expect(mod.getMode()).toBe("smart");
  });

  it("in focused mode draws only the followed animal", () => {
    const mod = new HealthBarsMod();
    mod.enable();
    mod.setMode("focused");
    const animals = [
      { id: 1, x: 5, y: 5, energy: 2 },
      { id: 2, x: 20, y: 20, energy: 2 },
    ];
    mod.update(0.016, { view: "local", animals, focusedId: 1 });
    const bounds = mod.layers.over?.getLocalBounds();
    expect(bounds?.x).toBeGreaterThan(4);
    // Animal 2 stands at x = 20: a bar drawn for it would stretch the bounds out there.
    expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThan(7);

    mod.setMode("always");
    mod.update(0.016, { view: "local", animals, focusedId: 1 });
    expect((mod.layers.over?.getLocalBounds().width ?? 0) > 10).toBe(true);
  });

  const drawsFor = (mod: HealthBarsMod): number =>
    (mod.layers.over?.children[0] as { context?: { instructions?: unknown[] } }).context
      ?.instructions?.length ?? 0;

  it("smart mode stays quiet for a well-fed, resting animal, however long it is watched", () => {
    const mod = new HealthBarsMod();
    mod.enable();
    const animal = { id: 3, x: 10, y: 10, energy: 14 };
    // Thirst used to fall for good: after about a minute every animal showed its bars.
    for (let s = 0; s < 300; s++) mod.update(1, { view: "local", animals: [animal] });
    expect(drawsFor(mod)).toBe(0);
    // Hungry, it does show.
    mod.update(1, { view: "local", animals: [{ ...animal, energy: 1 }] });
    expect(drawsFor(mod)).toBeGreaterThan(0);
  });

  it("thirst falls with time and is refilled by rain", () => {
    const mod = new HealthBarsMod();
    mod.enable();
    const still = { id: 8, x: 2, y: 2, energy: 14 };
    for (let s = 0; s < 30; s++) mod.update(1, { view: "local", animals: [still], rain: 0 });
    const dry = mod.statsOf(8)?.thirst ?? 0;
    expect(dry).toBeLessThan(0.9);
    for (let s = 0; s < 30; s++) mod.update(1, { view: "local", animals: [still], rain: 1 });
    expect(mod.statsOf(8)?.thirst ?? 0).toBeGreaterThan(dry + 0.1);
  });

  it("who is running does not depend on the frame rate", () => {
    const staminaAfter = (fps: number, cellsPerS: number): number => {
      const mod = new HealthBarsMod();
      mod.enable();
      const dt = 1 / fps;
      for (let k = 0; k <= fps; k++) {
        mod.update(dt, {
          view: "local",
          animals: [{ id: 5, x: cellsPerS * dt * k, y: 4, energy: 14 }],
        });
      }
      return mod.statsOf(5)?.stamina ?? 1;
    };
    // 3 cells a second is 0.1 a frame at 30 fps and 0.05 at 60: a runner at both.
    expect(staminaAfter(30, 3)).toBeLessThan(0.9);
    expect(staminaAfter(60, 3)).toBeLessThan(0.9);
    // A stroll at 0.5 cells a second is no run at either (0.05 a frame at 10 fps would have been).
    expect(staminaAfter(10, 0.5)).toBe(1);
    expect(staminaAfter(60, 0.5)).toBe(1);
  });

  it("forgets the animals that have left the herd", () => {
    const mod = new HealthBarsMod();
    mod.enable();
    for (let id = 1; id <= 200; id++) {
      // One animal in the herd at a time: each birth is a new id, as on an island for months.
      mod.update(0.1, { view: "middle", animals: [{ id, x: 4, y: 4, energy: 14 }] });
    }
    expect(mod.trackedCount).toBeLessThanOrEqual(2);
  });

  it("copes with an empty herd and with thousands of animals", () => {
    const mod = new HealthBarsMod();
    mod.enable();
    mod.setMode("always");
    mod.update(0.1, { view: "local", animals: [] });
    expect(drawsFor(mod)).toBe(0);
    const herd = Array.from({ length: 3000 }, (_, id) => ({
      id,
      x: (id % 100) + 0.5,
      y: Math.floor(id / 100) + 0.5,
      energy: id % 16,
    }));
    mod.update(0.1, { view: "middle", animals: herd });
    expect(mod.trackedCount).toBe(3000);
    expect(drawsFor(mod)).toBeGreaterThan(0);
    // The herd shrinks to one: what is kept shrinks with it
    mod.update(0.1, { view: "middle", animals: herd.slice(0, 1) });
    expect(mod.trackedCount).toBe(1);
  });

  it("an empty frame leaves nothing drawn", () => {
    const mod = new HealthBarsMod();
    mod.enable();
    mod.setMode("always");
    mod.update(0.1, { view: "middle", animals: [{ id: 1, x: 4, y: 4, energy: 14 }] });
    expect(drawsFor(mod)).toBeGreaterThan(0);
    mod.update(0.1, { view: "middle", animals: [] });
    expect(drawsFor(mod)).toBe(0);
  });
});
