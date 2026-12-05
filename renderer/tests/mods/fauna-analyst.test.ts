import type { Graphics } from "pixi.js";
import { describe, expect, it } from "vitest";
import { FaunaAnalystMod } from "../../src/mods/builtin/fauna-analyst";

/** What the mod has drawn: its fills (a block, a ring), and the circles' radii. */
function drawn(mod: FaunaAnalystMod): { fills: number; radii: number[] } {
  const graphics = mod.layers.over?.children[0] as Graphics;
  const fills = graphics.context.instructions.filter((i) => i.action === "fill");
  const radii: number[] = [];
  for (const instruction of fills) {
    const shape = (instruction.data as { path?: { shapePath?: { shapePrimitives?: unknown[] } } })
      .path?.shapePath?.shapePrimitives?.[0] as { shape?: { radius?: number } } | undefined;
    if (shape?.shape?.radius !== undefined) radii.push(shape.shape.radius);
  }
  return { fills: fills.length, radii };
}

const key = (k: string): KeyboardEvent => ({ key: k }) as unknown as KeyboardEvent;

describe("FaunaAnalystMod", () => {
  it("registers metadata, off by default: a clean island is the default", () => {
    const mod = new FaunaAnalystMod();
    expect(mod.meta.id).toBe("fauna-analyst");
    expect(mod.meta.name).toBe("Fauna Analyst");
    expect(mod.meta.defaultEnabled).toBe(false);
    expect(mod.layers.over).toBeDefined();
  });

  it("offers only the layers it has data for, and a way to switch them off", () => {
    const mod = new FaunaAnalystMod();
    // Its help names the layers it cycles, and the key it is on; the cycle is those.
    expect(mod.commands[0]?.help).toContain("density, ranges, off");
    expect(mod.commands[0]?.keys).toEqual(["x"]);
    mod.enable();
    expect(mod.getMode()).toBe("density");

    expect(mod.onKey(key("x"))).toBe(true);
    expect(mod.getMode()).toBe("ranges");
    expect(mod.onKey(key("X"))).toBe(true);
    expect(mod.getMode()).toBe("off");
    expect(mod.onKey(key("x"))).toBe(true);
    expect(mod.getMode()).toBe("density");
    // The key it left to the eco heatmap is not taken.
    expect(mod.onKey(key("e"))).toBe(false);
  });

  it("draws nothing it does not know: no animals, no overlay", () => {
    const mod = new FaunaAnalystMod();
    mod.enable();
    mod.update(0.1, { view: "middle", animals: [] });
    expect(mod.layers.over?.visible).toBe(false);
    mod.update(0.1, { view: "middle" });
    expect(mod.layers.over?.visible).toBe(false);
  });

  it("draws the density of the animals in blocks, hotter where they crowd", () => {
    const mod = new FaunaAnalystMod();
    mod.enable();
    const animals = [
      { id: 1, x: 10, y: 10, species: 1 },
      { id: 2, x: 11, y: 10, species: 1 },
      { id: 3, x: 10, y: 11, species: 1 },
      { id: 4, x: 40, y: 40, species: 2 },
    ];
    mod.update(0.1, { view: "middle", animals });
    expect(mod.layers.over?.visible).toBe(true);
    // Two blocks: the three together, and the one alone.
    expect(drawn(mod).fills).toBe(2);
  });

  it("draws a species' range as a ring as wide as the species is spread", () => {
    const mod = new FaunaAnalystMod();
    mod.enable();
    mod.setMode("ranges");
    const near = [0, 1, 2, 3].map((i) => ({ id: i, x: 10 + i * 0.2, y: 10, species: 1 }));
    mod.update(0.1, { view: "middle", animals: near });
    const tight = drawn(mod).radii;
    expect(tight).toHaveLength(1);
    // A tight group has the smallest ring there is.
    expect(tight[0]).toBeCloseTo(1.5, 5);

    const far = [0, 1, 2, 3].map((i) => ({ id: i, x: 10 + i * 10, y: 10, species: 1 }));
    mod.update(0.1, { view: "middle", animals: far });
    const wide = drawn(mod).radii;
    expect(wide[0]).toBeGreaterThan(8);

    // A species of two has no range; the one of three does.
    const few = [
      { id: 1, x: 5, y: 5, species: 7 },
      { id: 2, x: 6, y: 5, species: 7 },
    ];
    mod.update(0.1, { view: "middle", animals: few });
    expect(drawn(mod).fills).toBe(0);
  });

  it("draws nothing when set to off, and nothing in a view it does not know", () => {
    const mod = new FaunaAnalystMod();
    mod.enable();
    const animals = [{ id: 1, x: 10, y: 10, species: 1 }];
    mod.setMode("off");
    mod.update(0.1, { view: "map", animals });
    expect(mod.layers.over?.visible).toBe(false);
    mod.setMode("density");
    mod.update(0.1, { view: "film", animals });
    expect(mod.layers.over?.visible).toBe(false);
  });
});
