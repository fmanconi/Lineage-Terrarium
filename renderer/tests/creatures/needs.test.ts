import { describe, expect, it } from "vitest";
import { bite, flecks } from "../../src/creatures/eating";
import {
  NO_STRAIN,
  PANT,
  SLOWS,
  STRAIN_FROM,
  THIN,
  leanUnder,
  paceUnder,
  pantUnder,
  shoreSpot,
  strainOf,
} from "../../src/creatures/needs";

describe("strain from the stream's sixteenths", () => {
  it("is nothing for the well fed and watered, and for streams without the needs", () => {
    expect(strainOf(15, 15)).toBe(NO_STRAIN);
    expect(strainOf(STRAIN_FROM, STRAIN_FROM)).toBe(NO_STRAIN);
    expect(strainOf(undefined, undefined)).toBe(NO_STRAIN);
    expect(strainOf(3, undefined).thirst).toBe(0);
  });

  it("rises as a reserve runs out, to 1 at its end", () => {
    const some = strainOf(STRAIN_FROM - 1, 15);
    expect(some.hunger).toBeGreaterThan(0);
    expect(some.hunger).toBeLessThan(1);
    expect(strainOf(0, 0)).toEqual({ hunger: 1, thirst: 1 });
    expect(strainOf(2, 15).hunger).toBeGreaterThan(strainOf(4, 15).hunger);
  });

  it("slows by the larger need, thins by hunger, pants by thirst", () => {
    expect(paceUnder(NO_STRAIN)).toBe(1);
    expect(leanUnder(NO_STRAIN)).toBe(1);
    expect(pantUnder(NO_STRAIN)).toBe(1);
    expect(paceUnder({ hunger: 0.2, thirst: 1 })).toBeCloseTo(1 - SLOWS);
    expect(paceUnder({ hunger: 1, thirst: 0 })).toBeCloseTo(1 - SLOWS);
    expect(leanUnder({ hunger: 1, thirst: 0 })).toBeCloseTo(1 - THIN);
    expect(leanUnder({ hunger: 0, thirst: 1 })).toBe(1);
    expect(pantUnder({ hunger: 0, thirst: 1 })).toBeCloseTo(PANT);
    expect(pantUnder({ hunger: 1, thirst: 0 })).toBe(1);
  });
});

describe("where a drinker stands", () => {
  // Water east of x = 10; everything else is ground.
  const wet = (x: number): boolean => x >= 10;
  const stand = (x: number): boolean => x < 10;

  it("is on the shore of the nearest water, facing it", () => {
    const spot = shoreSpot(
      8,
      5,
      (x) => wet(x),
      (x) => stand(x),
    );
    expect(spot).not.toBeNull();
    expect(spot?.x).toBeGreaterThan(9.3);
    expect(spot?.x).toBeLessThan(10);
    expect(spot?.y).toBeCloseTo(5, 5);
    expect(Math.cos(spot?.heading ?? Math.PI)).toBeCloseTo(1, 5);
  });

  it("stays put when already at the water's edge", () => {
    const spot = shoreSpot(
      9.85,
      5,
      (x) => wet(x),
      (x) => stand(x),
    );
    expect(spot?.x).toBeCloseTo(9.85, 1);
  });

  it("is nowhere with no water within reach", () => {
    expect(
      shoreSpot(
        2,
        5,
        (x) => wet(x),
        (x) => stand(x),
        3,
      ),
    ).toBeNull();
  });

  it("keeps off ground it cannot stand on before the water", () => {
    // A bush from 9.4 to the water: the drinker stands before it.
    const spot = shoreSpot(
      8,
      5,
      (x) => wet(x),
      (x) => stand(x) && !(x > 9.4 && x < 10),
    );
    expect(spot?.x).toBeLessThanOrEqual(9.4);
    expect(spot?.x).toBeGreaterThan(9);
  });
});

describe("drinking is drawn as lapping", () => {
  it("keeps the head forward and low, dipping quickly, with a pale drop now and then", () => {
    let reaches = 0;
    let drops = 0;
    let phase = 0;
    for (let t = 0; t < 2; t += 1 / 30) {
      const lap = bite("water", t, 0, 1);
      expect(lap.aside).toBe(0);
      expect(lap.forward).toBeGreaterThan(0);
      if (lap.forward > 0.5) reaches += 1;
      if (flecks("water", phase, lap.phase, lap.count)) drops += 1;
      phase = lap.phase;
    }
    expect(reaches).toBeGreaterThan(5);
    expect(drops).toBeGreaterThan(0);
  });
});
