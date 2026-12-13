import { describe, expect, it } from "vitest";
import {
  BLOW_S,
  FALL_AFTER_S,
  LIMP,
  RANK,
  STARE_S,
  blowAt,
  fightLasts,
  limpPace,
  lineUp,
} from "../../src/creatures/fight";

const toward = (from: { x: number; y: number }, to: { x: number; y: number }): number =>
  Math.atan2(to.y - from.y, to.x - from.x);
const off = (a: number, b: number): number =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

describe("the two sides line up face to face", () => {
  // Winners came from the west, losers from the east, the fight at (10, 10).
  const winners = [
    { x: 6, y: 9 },
    { x: 6, y: 11 },
    { x: 7, y: 10 },
  ];
  const losers = [
    { x: 14, y: 9 },
    { x: 13, y: 11 },
  ];
  const { winners: won, losers: lost } = lineUp(winners, losers, { x: 10, y: 10 });

  it("puts each side on its own side of the place, the winners where they came from", () => {
    expect(won).toHaveLength(3);
    expect(lost).toHaveLength(2);
    for (const stand of won) expect(stand.x).toBeLessThan(10);
    for (const stand of lost) expect(stand.x).toBeGreaterThan(10);
  });

  it("faces each fighter the other side", () => {
    for (const stand of won) expect(Math.cos(stand.facing)).toBeGreaterThan(0.99);
    for (const stand of lost) expect(Math.cos(stand.facing)).toBeLessThan(-0.99);
    for (const stand of won) {
      expect(off(stand.facing, toward(stand, { x: 10, y: stand.y }))).toBeLessThan(1e-6);
    }
  });

  it("ranks a side across the line between them, one fighter to a place", () => {
    const xs = new Set(won.map((s) => s.x.toFixed(6)));
    expect(xs.size).toBe(1);
    const [a = 0, b = 0, c = 0] = won.map((s) => s.y).sort((p, q) => p - q);
    expect(b - a).toBeCloseTo(1, 6);
    expect(c - b).toBeCloseTo(1, 6);
    // Each goes to the place on its own side of the line: north to north.
    expect(won[0]?.y).toBeLessThan(won[1]?.y ?? -Infinity);
  });

  it(`puts more than ${RANK} into a second rank behind`, () => {
    const many = Array.from({ length: RANK + 2 }, (_, k) => ({ x: 5, y: 8 + k }));
    const { winners: ranks } = lineUp(many, [{ x: 15, y: 10.5 }], { x: 10, y: 10.5 });
    const fronts = new Set(ranks.map((s) => s.x.toFixed(6)));
    expect(fronts.size).toBe(2);
  });

  it("lines up along the place even when the sides stood as one", () => {
    const at = { x: 3, y: 3 };
    const {
      winners: [w],
      losers: [l],
    } = lineUp([at], [at], at);
    expect(Math.hypot((w?.x ?? 0) - (l?.x ?? 0), (w?.y ?? 0) - (l?.y ?? 0))).toBeGreaterThan(1);
  });
});

describe("the fight's course", () => {
  it("lasts longer the more fight, within bounds", () => {
    expect(fightLasts(2)).toBeLessThan(fightLasts(8));
    expect(fightLasts(100)).toBeLessThanOrEqual(7);
    expect(fightLasts(2)).toBeGreaterThan(FALL_AFTER_S);
  });

  it("stares first, then trades blows, the losers fewer", () => {
    const dt = 1 / 30;
    const count = (loser: boolean): number => {
      let lands = 0;
      for (let t = 0; t < STARE_S; t += dt) {
        expect(blowAt(t, dt, 0, loser).stretch).toBe(0);
      }
      for (let t = STARE_S; t < STARE_S + 6 * BLOW_S; t += dt) {
        if (blowAt(t, dt, 0.1, loser).lands) lands += 1;
      }
      return lands;
    };
    const won = count(false);
    const lost = count(true);
    expect(won).toBeGreaterThanOrEqual(5);
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThan(won);
  });

  it("limps: the pace drops at each step, never to a stop", () => {
    const paces = Array.from({ length: 64 }, (_, k) => limpPace((2 * Math.PI * k) / 64));
    expect(Math.min(...paces)).toBeCloseTo(1 - LIMP, 6);
    expect(Math.max(...paces)).toBeCloseTo(1, 2);
  });
});
