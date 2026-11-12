import { afterEach, describe, expect, it } from "vitest";
import {
  drive,
  leash,
  newMotion,
  reanchor,
  setPurposefulWanderer,
  type Walker,
} from "../../src/creatures/motion";

/**
 * Do the animals go round in circles (needs step 6, ADR 0026)? With the needs on the sim
 * has the satiated rest, so whatever going round is left on screen is the renderer's: the
 * walk to each new place the sim gives, and the strolls about it (`motion.ts`: `stroll`,
 * the leash). Measured here on simulated paths as `tools/diagnose_life.py` measures the
 * sim's: straightness = net displacement / path.
 *
 * Measured before the fix (seeds 1, 3, 11, 42; 10 minutes on one place): 8–9 strolls a
 * minute, 63–76 cells walked inside a leash of one cell, standing 77–81% of the time; the
 * heading's signed laps wander (−5.4 … +2.4) with no side kept: no circling as such, but
 * a pacing about that never stops. Resting as the sim says (`rests`), it strolls about
 * once a minute.
 */

const FPS = 30;

function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 9301 + 49297) % 233280;
    return state / 233280;
  };
}

interface Track {
  path: number;
  net: number;
  /** Signed turns of the heading over the walk, in laps (a circler piles them up). */
  laps: number;
  /** Share of frames standing still, and strolls begun a minute. */
  still: number;
  strollsPerMinute: number;
  /** Furthest the head got from where the sim had it (cells). */
  farthest: number;
}

/**
 * An animal one cell long at 1.2 cells a second, played for `seconds`: the sim moves it by
 * (dx, 0) every `every` seconds (never: it stays where it is), resting or not.
 */
function play(seconds: number, dx: number, every: number, seed: number, rests = false): Track {
  const walker: Walker = {
    head: { x: 50, y: 50 },
    heading: 0,
    pace: 1.2,
    length: 1,
    turning: 0.15,
  };
  const motion = newMotion({ x: 50, y: 50 }, 0);
  motion.rests = rests;
  const random = lcg(seed);
  const start = { ...walker.head };
  let path = 0;
  let laps = 0;
  let still = 0;
  let strolls = 0;
  let farthest = 0;
  let last = walker.heading;
  let mode = motion.mode;
  let next = every;
  const frames = Math.round(seconds * FPS);
  for (let k = 0; k < frames; k++) {
    if (k / FPS >= next) {
      next += every;
      reanchor(motion, walker, motion.anchor.x + dx, motion.anchor.y);
    }
    const walked = drive(motion, walker, 1 / FPS, random, () => true);
    path += walked;
    if (walked === 0) still += 1;
    if (motion.mode === "stroll" && mode !== "stroll") strolls += 1;
    mode = motion.mode;
    laps +=
      Math.atan2(Math.sin(walker.heading - last), Math.cos(walker.heading - last)) / (2 * Math.PI);
    last = walker.heading;
    farthest = Math.max(
      farthest,
      Math.hypot(walker.head.x - motion.anchor.x, walker.head.y - motion.anchor.y),
    );
  }
  const net = Math.hypot(walker.head.x - start.x, walker.head.y - start.y);
  return {
    path,
    net,
    laps,
    still: still / frames,
    strollsPerMinute: strolls / (seconds / 60),
    farthest,
  };
}

afterEach(() => {
  setPurposefulWanderer(false);
});

describe("an animal the sim walks in a straight line", () => {
  // A recording played at 1800×: the sim's ten-minute steps a third of a second apart, an
  // adult going 0.3 cells a step.
  for (const seed of [1, 7, 42]) {
    it(`is drawn walking straight (seed ${seed})`, () => {
      const track = play(30, 0.3, 1 / 3, seed);
      expect(track.net / track.path).toBeGreaterThanOrEqual(0.8);
      expect(Math.abs(track.laps)).toBeLessThan(0.5);
    });
  }
});

describe("an animal the sim has resting in one place", () => {
  for (const wanderer of [false, true]) {
    const mod = wanderer ? "on" : "off";
    it(`stands, and strolls about once a minute (Purposeful Wanderer ${mod})`, () => {
      setPurposefulWanderer(wanderer);
      for (const seed of [1, 3, 11, 42]) {
        const restless = play(600, 0, Number.POSITIVE_INFINITY, seed);
        const resting = play(600, 0, Number.POSITIVE_INFINITY, seed, true);
        // Without the sim's rest, as measured before (the pacing about).
        expect(restless.strollsPerMinute).toBeGreaterThan(7);
        // Resting: within its leash, standing nearly all the time, a stroll a minute or so.
        expect(resting.farthest).toBeLessThanOrEqual(leash(1) + 0.05);
        expect(resting.still).toBeGreaterThan(0.95);
        expect(resting.strollsPerMinute).toBeLessThan(2);
        expect(resting.path).toBeLessThan(restless.path / 4);
        // Its head looks about as it stands: the laps that adds up to stay few, of either sign.
        expect(Math.abs(resting.laps)).toBeLessThan(3);
      }
    });
  }
});
