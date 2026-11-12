import { describe, expect, it } from "vitest";
import { heightAt, passableIn } from "../../src/creatures/habitat";
import { landOf } from "../../src/stream";
import { RIM_CELLS, SHORE_MARGIN, SPRING_DEPTH, letInFreshWater } from "../../src/terrain/lakes";
import type { LandMessage } from "../../src/protocol";

const W = 12;
const H = 10;
const SEA = 0.3;
const WATER = 0;
const GRASS = 1;

/** A plateau at 0.6 with a basin of 3 × 2 cells at 0.55, its water 0.04 deep. */
function basin(): { heights: Float32Array; depth: Float32Array; cover: Uint8Array } {
  const heights = new Float32Array(W * H).fill(0.6);
  const depth = new Float32Array(W * H);
  for (let y = 4; y < 6; y++) {
    for (let x = 4; x < 7; x++) {
      heights[y * W + x] = 0.55;
      depth[y * W + x] = 0.04;
    }
  }
  return { heights, depth, cover: new Uint8Array(W * H).fill(GRASS) };
}

describe("fresh water let in", () => {
  it("lowers a lake below the sea by its depth and covers it in water", () => {
    const { heights, depth, cover } = basin();
    const water = letInFreshWater(W, H, heights, SEA, cover, WATER, depth, []);
    const lake = 4 * W + 5;
    expect(water.heights[lake]).toBeCloseTo(SEA - 0.04, 6);
    expect(water.cover[lake]).toBe(WATER);
    expect(water.wet[lake]).toBe(1);
    // The inputs are as they were.
    expect(heights[lake]).toBeCloseTo(0.55, 6);
    expect(cover[lake]).toBe(GRASS);
  });

  it("lets the ground round it down in a hollow, never under the water, and leaves the rest", () => {
    const { heights, depth, cover } = basin();
    const water = letInFreshWater(W, H, heights, SEA, cover, WATER, depth, []);
    // Next to the lake: as high over the water as it is over the lake's surface (0.59),
    // so 0.01 over the sea, and higher with each ring out.
    const rim = [1, 2, 3].map((out) => water.heights[4 * W + 6 + out] ?? 0);
    expect(rim[0]).toBeCloseTo(SEA + 0.01, 5);
    expect(rim[1]).toBeGreaterThan(rim[0] ?? 0);
    expect(rim[2]).toBeGreaterThan(rim[1] ?? 0);
    for (let cell = 0; cell < W * H; cell++) {
      if (water.wet[cell] === 1) continue;
      expect(water.heights[cell]).toBeGreaterThanOrEqual(SEA + SHORE_MARGIN - 1e-6);
      expect(water.heights[cell]).toBeLessThanOrEqual((heights[cell] ?? 0) + 1e-6);
    }
    // Beyond the rim, the ground is as sent.
    expect(water.heights[4 * W + 6 + RIM_CELLS + 1]).toBeCloseTo(0.6, 6);
    expect(water.heights[0]).toBeCloseTo(0.6, 6);
  });

  it("draws a walker's shore at the lake, and swimmers' water in it", () => {
    const { heights, depth, cover } = basin();
    const water = letInFreshWater(W, H, heights, SEA, cover, WATER, depth, []);
    const relief = { width: W, height: H, heights: water.heights, seaLevel: SEA };
    const passable = passableIn(relief);
    // The middle of the lake is water; two cells off its shore a walker stands.
    expect(heightAt(relief, 5.5, 5)).toBeLessThan(SEA);
    expect(passable(5.5, 5, false)).toBe(false);
    expect(passable(9.5, 5, false)).toBe(true);
  });

  it("makes a pool of a spring", () => {
    const heights = new Float32Array(W * H).fill(0.7);
    const cover = new Uint8Array(W * H).fill(GRASS);
    const water = letInFreshWater(W, H, heights, SEA, cover, WATER, null, [[3, 2]]);
    const spring = 2 * W + 3;
    expect(water.heights[spring]).toBeCloseTo(SEA - SPRING_DEPTH, 6);
    expect(water.cover[spring]).toBe(WATER);
    expect(Array.from(water.wet).filter((wet) => wet === 1)).toHaveLength(1);
    // Its neighbours sit at the waterline, so the pool shows up to half-way to them.
    expect(water.heights[spring + 1]).toBeCloseTo(SEA + SHORE_MARGIN, 5);
  });

  it("leaves the sea and a world without fresh water alone", () => {
    const heights = new Float32Array(W * H).fill(0.6);
    heights[0] = 0.1; // sea
    const cover = new Uint8Array(W * H).fill(GRASS);
    const none = letInFreshWater(W, H, heights, SEA, cover, WATER, null, []);
    expect(Array.from(none.heights)).toEqual(Array.from(heights));
    // A spring "at sea" is no spring.
    const atSea = letInFreshWater(W, H, heights, SEA, cover, WATER, null, [[0, 0]]);
    expect(atSea.wet[0]).toBe(0);
  });
});

describe("the land message's fresh water", () => {
  const grid = (bytes: Uint8Array | Uint16Array, encoding: "u8" | "u16le", scale: number) => {
    const raw =
      encoding === "u8"
        ? (bytes as Uint8Array)
        : new Uint8Array((bytes as Uint16Array).buffer.slice(0));
    let text = "";
    for (const byte of raw) text += String.fromCharCode(byte);
    return { encoding, scale, data: btoa(text) } as const;
  };

  function message(withWater: boolean): LandMessage {
    const { heights, depth } = basin();
    const zero = new Uint8Array(W * H);
    return {
      type: "land",
      protocol: 1,
      t_ms: 0,
      world: { seed: 1 },
      width: W,
      height: H,
      sea_level: SEA,
      cover_classes: ["WATER", "GRASS"],
      heights: grid(
        Uint16Array.from(heights, (h) => Math.round(h * 65535)),
        "u16le",
        65535,
      ),
      cover: grid(new Uint8Array(W * H).fill(GRASS), "u8", 1),
      biomass: grid(zero, "u8", 255),
      snow: grid(zero, "u8", 255),
      plant_height: grid(zero, "u8", 255),
      plant_evergreen: grid(zero, "u8", 255),
      plant_rare: grid(zero, "u8", 1),
      rare_genes: [],
      ...(withWater
        ? {
            lakes: grid(
              Uint8Array.from(depth, (d) => Math.round(d * 2550)),
              "u8",
              2550,
            ),
            springs: [[1, 1]] as [number, number][],
          }
        : {}),
    } as LandMessage;
  }

  it("is let in when the stream carries it", () => {
    const land = landOf(message(true), null);
    expect(land.freshWater?.[4 * W + 5]).toBe(1);
    expect(land.freshWater?.[1 * W + 1]).toBe(1);
    expect(land.heights[4 * W + 5]).toBeLessThan(SEA);
    expect(land.cover[4 * W + 5]).toBe(WATER);
  });

  it("is not there, and the land is as sent, without it", () => {
    const land = landOf(message(false), null);
    expect(land.freshWater).toBeUndefined();
    expect(land.heights[4 * W + 5]).toBeCloseTo(0.55, 4);
  });
});
