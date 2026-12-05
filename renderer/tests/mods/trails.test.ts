import { describe, expect, it, beforeEach } from "vitest";
import {
  FootprintsTrailsMod,
  trailSystem,
  isTrailsActive,
  setTrailsActive,
  TRAIL_GRID_SIZE,
} from "../../src/mods/builtin/trails";

/** A land of `width` × `height` cells, all above the sea but for column 0. */
const landOf = (width: number, height: number) => {
  const heights = new Float32Array(width * height).fill(0.6);
  for (let y = 0; y < height; y++) heights[y * width] = 0.1;
  return { width, height, heights, seaLevel: 0.3 };
};

describe("Footprints and Trails Mod", () => {
  beforeEach(() => {
    trailSystem.reset();
    setTrailsActive(false);
  });

  it("registers metadata correctly", () => {
    const mod = new FootprintsTrailsMod();
    expect(mod.meta.id).toBe("footprints-trails");
    expect(mod.meta.name).toBe("Footprints and Trails");
    expect(mod.meta.defaultEnabled).toBe(true);
  });

  it("enables and disables cleanly", () => {
    const mod = new FootprintsTrailsMod();
    expect(mod.isEnabled()).toBe(false);

    mod.enable();
    expect(mod.isEnabled()).toBe(true);
    expect(isTrailsActive()).toBe(true);

    mod.disable();
    expect(mod.isEnabled()).toBe(false);
    expect(isTrailsActive()).toBe(false);
  });

  it("spawns footprints when animals move beyond threshold", () => {
    const mod = new FootprintsTrailsMod();
    mod.enable();

    // First frame: animal registers initial position
    trailSystem.observe([{ id: 10, x: 20.0, y: 20.0, heading: 0 }]);
    expect(trailSystem.getFootprints().length).toBe(0);

    // Second frame: animal moves forward by 0.5 cells
    trailSystem.observe([{ id: 10, x: 20.5, y: 20.0, heading: 0 }]);
    const footprints = trailSystem.getFootprints();
    expect(footprints.length).toBe(1);
    expect(footprints[0]?.x).toBeCloseTo(20.5, 0);
    expect(footprints[0]?.ageS).toBe(0);
  });

  it("leaves no print for a jump (another view) or in the sea", () => {
    setTrailsActive(true);
    trailSystem.observe([{ id: 1, x: 20, y: 20 }]);
    // Placed anew far away: no print, the new place remembered
    trailSystem.observe([{ id: 1, x: 60, y: 40 }]);
    expect(trailSystem.getFootprints().length).toBe(0);
    trailSystem.observe([{ id: 1, x: 60.5, y: 40 }]);
    expect(trailSystem.getFootprints().length).toBe(1);

    const land = landOf(64, 64);
    const onLand = (x: number, y: number): boolean =>
      (land.heights[Math.floor(y) * land.width + Math.floor(x)] ?? 0) > land.seaLevel;
    trailSystem.observe([{ id: 2, x: 0.1, y: 5 }], onLand);
    trailSystem.observe([{ id: 2, x: 0.7, y: 5 }], onLand);
    expect(trailSystem.getFootprints().length).toBe(1);
    expect(trailSystem.getWear(0, 5)).toBe(0);
  });

  // The scene's animals (`Subject`) carry no `grazing` yet, so in the real scene none is made;
  // the mark is there for the day the herd says who is grazing (see DECISIONI.md).
  it("spawns a grazing mark for an animal that is told to graze", () => {
    setTrailsActive(true);
    trailSystem.observe([{ id: 1, x: 15, y: 15, grazing: true }]);
    expect(trailSystem.getGrazingMarks().length).toBe(1);
    expect(trailSystem.getGrazingMarks()[0]?.x).toBe(15);
  });

  it("fits the wear grid to the world's size", () => {
    expect(trailSystem.width).toBe(TRAIL_GRID_SIZE);
    trailSystem.resize(256, 150);
    trailSystem.addWear(200, 140, 5);
    expect(trailSystem.getWear(200, 140)).toBe(5);
    expect(trailSystem.getWear(256, 0)).toBe(0);
    trailSystem.resize(TRAIL_GRID_SIZE, TRAIL_GRID_SIZE);
    expect(trailSystem.getWear(20, 20)).toBe(0);
  });

  it("draws paths and prints on its ground layer from the frame's animals and land", () => {
    const mod = new FootprintsTrailsMod();
    const ground = mod.layers.ground;
    expect(ground).toBeDefined();
    mod.enable();
    const land = landOf(TRAIL_GRID_SIZE, TRAIL_GRID_SIZE);
    for (let k = 0; k < 12; k++) {
      mod.update(1 / 30, {
        land,
        tile: 32,
        view: "local",
        animals: [{ id: 7, x: 10 + (k % 2) * 0.5, y: 10 }],
      });
    }
    expect(trailSystem.getFootprints().length).toBeGreaterThan(0);
    expect(trailSystem.getWear(10, 10)).toBeGreaterThan(0);
    expect(ground?.visible).toBe(true);
    expect(ground?.getLocalBounds().width).toBeGreaterThan(0);

    mod.disable();
    expect(ground?.visible).toBe(false);
    expect(trailSystem.getFootprints().length).toBe(0);
  });

  it("leaves no print for a place off the map, and does not read the next row's cell", () => {
    const mod = new FootprintsTrailsMod();
    mod.enable();
    // Land everywhere: column 0 of the next row (what x = 64 used to read) is land too.
    const size = 64;
    const land = {
      width: size,
      height: size,
      heights: new Float32Array(size * size).fill(0.6),
      seaLevel: 0.3,
    };
    mod.update(0.1, { land, tile: 32, view: "local", animals: [{ id: 3, x: 64.2, y: 5 }] });
    mod.update(0.1, { land, tile: 32, view: "local", animals: [{ id: 3, x: 64.7, y: 5 }] });
    expect(trailSystem.getFootprints().length).toBe(0);
    // The same walk inside the map leaves a print.
    mod.update(0.1, { land, tile: 32, view: "local", animals: [{ id: 4, x: 30.2, y: 5 }] });
    mod.update(0.1, { land, tile: 32, view: "local", animals: [{ id: 4, x: 30.7, y: 5 }] });
    expect(trailSystem.getFootprints().length).toBe(1);
  });

  it("starts a new continent unworn even at the same size, but not a day's change of land", () => {
    const mod = new FootprintsTrailsMod();
    mod.enable();
    const size = 64;
    const make = (island: (x: number, y: number) => boolean): ReturnType<typeof landOf> => {
      const heights = new Float32Array(size * size);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) heights[y * size + x] = island(x, y) ? 0.7 : 0.1;
      return { width: size, height: size, heights, seaLevel: 0.3 };
    };
    const west = make((x) => x < 40);
    mod.update(0.1, { land: west, tile: 32, view: "local", animals: [] });
    trailSystem.addWear(10, 10, 12);
    // A day later: a coast moved by a few cells, the same land message otherwise.
    mod.update(0.1, { land: make((x) => x < 41), tile: 32, view: "local", animals: [] });
    expect(trailSystem.getWear(10, 10)).toBeGreaterThan(11);
    // An apocalypse: another continent, the same 64 × 64.
    mod.update(0.1, { land: make((x) => x >= 24), tile: 32, view: "local", animals: [] });
    expect(trailSystem.getWear(10, 10)).toBe(0);
  });

  it("heals a fully worn cell in about 50 minutes, whatever the frame length", () => {
    for (const dt of [1 / 30, 1 / 60]) {
      trailSystem.reset();
      trailSystem.addWear(15, 15, 30);
      // 49 minutes: still worn; at 51: healed
      const run = (seconds: number): void => {
        for (let t = 0; t < seconds; t += dt) trailSystem.update(dt, 0);
      };
      run(49 * 60);
      expect(trailSystem.getWear(15, 15)).toBeGreaterThan(0.5);
      run(2 * 60);
      expect(trailSystem.getWear(15, 15)).toBe(0);
    }
  });

  it("does not pass over the grid, nor call for a redraw, while nothing is worn", () => {
    trailSystem.reset();
    const before = trailSystem.wearVersion;
    for (let k = 0; k < 100; k++) trailSystem.update(0.1, 0);
    expect(trailSystem.wearVersion).toBe(before);
    trailSystem.addWear(3, 3, 1);
    expect(trailSystem.wearVersion).toBeGreaterThan(before);
  });

  it("accumulates wear on repeated traffic to form beaten paths", () => {
    const mod = new FootprintsTrailsMod();
    mod.enable();

    // Simulate an animal pacing over the same path 10 times
    for (let step = 0; step < 10; step++) {
      trailSystem.addWear(15, 15, 1.0);
    }

    expect(trailSystem.getWear(15, 15)).toBe(10.0);
    expect(trailSystem.isBeatenPath(15, 15)).toBe(true);
    expect(trailSystem.isBeatenPath(16, 15)).toBe(false);
  });

  it("decays footprints over time and washes trails with rain", () => {
    const mod = new FootprintsTrailsMod();
    mod.enable();

    trailSystem.addFootprint(10, 10);
    expect(trailSystem.getFootprints().length).toBe(1);

    // After 5 seconds, the footprint exceeds TTL and is purged
    trailSystem.update(5.0, 0);
    expect(trailSystem.getFootprints().length).toBe(0);

    // Test rain wash on trail wear
    trailSystem.addWear(25, 25, 10.0);
    expect(trailSystem.getWear(25, 25)).toBe(10.0);

    // Heavy rain (rain = 1.0) over 20 seconds
    trailSystem.update(20.0, 1.0);
    expect(trailSystem.getWear(25, 25)).toBeLessThan(10.0);
  });
});
