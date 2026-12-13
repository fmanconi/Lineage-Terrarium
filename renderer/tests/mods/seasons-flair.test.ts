import { describe, expect, it, beforeEach } from "vitest";
import {
  SeasonalFlairMod,
  seasonalFlairSystem,
  isSeasonalFlairActive,
  setSeasonalFlairActive,
} from "../../src/mods/builtin/seasons-flair";
import { memoryStorage } from "../../src/mods/registry";
import type { ModContext } from "../../src/mods/types";

const ctx: ModContext = {
  frame: {} as HTMLElement,
  width: 512,
  height: 300,
  storage: memoryStorage(),
};

describe("Seasonal Details Mod", () => {
  beforeEach(() => {
    seasonalFlairSystem.reset();
    setSeasonalFlairActive(false);
  });

  it("registers metadata correctly", () => {
    const mod = new SeasonalFlairMod();
    expect(mod.meta.id).toBe("seasons-flair");
    expect(mod.meta.name).toBe("Seasonal Details");
    expect(mod.meta.defaultEnabled).toBe(true);
  });

  it("enables and disables cleanly", () => {
    const mod = new SeasonalFlairMod();
    expect(mod.isEnabled()).toBe(false);

    mod.enable();
    expect(mod.isEnabled()).toBe(true);
    expect(isSeasonalFlairActive()).toBe(true);

    mod.disable();
    expect(mod.isEnabled()).toBe(false);
    expect(isSeasonalFlairActive()).toBe(false);
  });

  it("updates season from clock and adjusts spawn rates", () => {
    seasonalFlairSystem.setClock("spring");
    expect(seasonalFlairSystem.getActiveSeason()).toBe("spring");
    expect(seasonalFlairSystem.spawnRate()).toBe(12);

    seasonalFlairSystem.setClock("autumn");
    expect(seasonalFlairSystem.getActiveSeason()).toBe("autumn");
    expect(seasonalFlairSystem.spawnRate()).toBe(20);
  });

  it("spawns seasonal particles during update when active", () => {
    const mod = new SeasonalFlairMod();
    mod.enable();
    seasonalFlairSystem.setClock("autumn");

    expect(seasonalFlairSystem.getParticles().length).toBe(0);

    // Update 1.0 second: should spawn several autumn leaves
    mod.update(1.0, { season: "autumn" });
    const particles = seasonalFlairSystem.getParticles();
    expect(particles.length).toBeGreaterThan(0);
    expect(particles[0]?.kind).toBe("leaf");
    expect(particles[0]?.alpha).toBeGreaterThan(0);
  });

  it("simulates particle movement and aging", () => {
    const mod = new SeasonalFlairMod();
    mod.enable();
    seasonalFlairSystem.setClock("spring");

    seasonalFlairSystem.spawnParticle(512, 300, 1.0, 0.2);
    const initial = seasonalFlairSystem.getParticles()[0];
    expect(initial).toBeDefined();
    if (initial === undefined) return;
    const initialY = initial.y;

    // Advance 0.5s
    seasonalFlairSystem.update(0.5, 512, 300, 1.0, 0.2);
    expect(initial.y).toBeGreaterThan(initialY);
    expect(initial.ageS).toBeCloseTo(0.5, 1);
  });

  it("blows some particles in from the left in a strong wind, as the scene's wind does", () => {
    // `main.ts` gives the wind's strength as `windX`: always positive, so always from the left.
    setSeasonalFlairActive(true);
    seasonalFlairSystem.setClock("autumn");
    for (let k = 0; k < 100; k++) seasonalFlairSystem.spawnParticle(512, 300, 2, 0.2);
    const fromLeft = seasonalFlairSystem.getParticles().filter((p) => p.x < 0);
    expect(fromLeft.length).toBeGreaterThan(0);
    // From the side, they enter in the upper part of the screen
    for (const p of fromLeft) expect(p.y).toBeLessThanOrEqual(300 * 0.6);
    // And none comes in from the right (a top spawn has y = -10; a side one is lower).
    expect(seasonalFlairSystem.getParticles().filter((p) => p.x > 512 && p.y >= 0).length).toBe(0);
  });

  it("(the API also takes a negative wind, which would come in from the right)", () => {
    setSeasonalFlairActive(true);
    seasonalFlairSystem.setClock("autumn");
    for (let k = 0; k < 100; k++) seasonalFlairSystem.spawnParticle(512, 300, -2, 0.2);
    expect(
      seasonalFlairSystem.getParticles().filter((p) => p.x > 512 && p.y >= 0).length,
    ).toBeGreaterThan(0);
  });

  it("says in its description what it draws, and no warmer light", () => {
    const mod = new SeasonalFlairMod();
    expect(mod.meta.description).not.toContain("light");
    expect(mod.meta.description).toContain("frost");
  });

  it("keeps its particles without making an array each frame, and ends with an empty sky", () => {
    const mod = new SeasonalFlairMod();
    mod.init(ctx);
    mod.enable();
    for (let k = 0; k < 300; k++) mod.update(0.1, { season: "autumn", light: 1 });
    const list = seasonalFlairSystem.particles;
    expect(list.length).toBeGreaterThan(0);
    expect(list.length).toBeLessThanOrEqual(120);
    mod.update(0.1, { season: "autumn", light: 1 });
    expect(seasonalFlairSystem.particles).toBe(list); // the same array, compacted in place
    for (const p of list) expect(p.ageS).toBeLessThan(p.lifeS);
  });

  it("draws its particles on its screen layer while on, and nothing once off", () => {
    const mod = new SeasonalFlairMod();
    const layer = mod.layers.screen;
    expect(layer).toBeDefined();
    mod.init(ctx);
    expect(layer?.visible).toBe(false);

    mod.enable();
    mod.update(1.0, { season: "winter", light: 0.1 });
    expect(seasonalFlairSystem.getParticles().length).toBeGreaterThan(0);
    expect(layer?.visible).toBe(true);
    expect(layer?.getLocalBounds().width).toBeGreaterThan(0);

    mod.disable();
    expect(layer?.visible).toBe(false);
    expect(seasonalFlairSystem.getParticles().length).toBe(0);
  });
});
