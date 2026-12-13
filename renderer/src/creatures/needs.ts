/**
 * Hunger and thirst, seen (needs step 6, ADR 0026). The stream says how full each animal is
 * of energy and of water, in sixteenths (`energy`, `water` on the creatures message), and
 * who drank in the sim's last tick (`drinking`). No icon over the head: the need is in the
 * body, as the rest of the cosy look draws life.
 *
 *   hungry   below `STRAIN_FROM` sixteenths of energy it grows thin (its body drawn
 *            narrower, down to `THIN` less) and goes slower
 *   thirsty  below `STRAIN_FROM` sixteenths of water it pants (its chest breathes up to
 *            `PANT` times as fast), holds itself low (as hunched in a storm, `weather.ts`)
 *            and goes slower
 *   drinking it walks to the nearest shore (`shoreSpot`), faces the water, and laps at it
 *            with its head down (`eating.ts`, food "water"), a pale drop now and then
 *
 * The slowing is the larger of the two, down to `SLOWS` less at the end of either reserve.
 * Pure: the layer applies it (`layer.ts`).
 */

/** How strongly an animal feels each need: 0 none, 1 at the end of its reserve. */
export interface Strain {
  hunger: number;
  thirst: number;
}

export const NO_STRAIN: Strain = Object.freeze({ hunger: 0, thirst: 0 });

/** Below this many sixteenths of a reserve the need begins to show. */
export const STRAIN_FROM = 5;
/** At the end of a reserve: this share slower, this share narrower (hunger). */
export const SLOWS = 0.4;
export const THIN = 0.3;
/** At the end of its water an animal breathes this many times as fast (thirst). */
export const PANT = 2.5;

function strainIn(sixteenths: number | undefined): number {
  if (sixteenths === undefined) return 0;
  return Math.min(Math.max((STRAIN_FROM - sixteenths) / STRAIN_FROM, 0), 1);
}

/** The strain of an animal with `energy` and `water` sixteenths (either unknown: none). */
export function strainOf(energy: number | undefined, water: number | undefined): Strain {
  const hunger = strainIn(energy);
  const thirst = strainIn(water);
  return hunger === 0 && thirst === 0 ? NO_STRAIN : { hunger, thirst };
}

/** How fast a strained animal goes, as a share of its pace. */
export function paceUnder(strain: Strain): number {
  return 1 - SLOWS * Math.max(strain.hunger, strain.thirst);
}

/** How wide its body is drawn: narrower the hungrier. */
export function leanUnder(strain: Strain): number {
  return 1 - THIN * strain.hunger;
}

/** How fast it breathes, as a share of its rest: faster the thirstier. */
export function pantUnder(strain: Strain): number {
  return 1 + (PANT - 1) * strain.thirst;
}

/** Directions searched for water round a drinker, and how finely along each (cells). */
const SHORE_DIRECTIONS = 16;
const SHORE_STEP = 0.25;
/** A drinker stands this far back from the water's edge, in cells. */
const SHORE_BACK = 0.15;

/**
 * Where an animal at (x, y) drinks: on the shore of the nearest water within `reach` cells,
 * facing it; null if there is none, or no ground to stand on before it. `wet` says whether
 * a place is water, `stand` whether the animal can stand there. Already at the shore (water
 * a step ahead), it stays where it is.
 */
export function shoreSpot(
  x: number,
  y: number,
  wet: (x: number, y: number) => boolean,
  stand: (x: number, y: number) => boolean,
  reach = 3,
): { x: number; y: number; heading: number } | null {
  let best: { x: number; y: number; heading: number; far: number } | null = null;
  for (let k = 0; k < SHORE_DIRECTIONS; k++) {
    const heading = (2 * Math.PI * k) / SHORE_DIRECTIONS;
    const dx = Math.cos(heading);
    const dy = Math.sin(heading);
    for (let far = SHORE_STEP; far <= reach + 1e-9; far += SHORE_STEP) {
      if (!wet(x + dx * far, y + dy * far)) continue;
      if (best === null || far < best.far) {
        // Back from the water to ground it can stand on.
        let back = Math.max(far - SHORE_STEP, 0);
        while (back > 0 && !stand(x + dx * back, y + dy * back)) back -= SHORE_STEP;
        if (back <= 0 && !stand(x, y)) break;
        const at = Math.max(back - SHORE_BACK, 0);
        best = { x: x + dx * at, y: y + dy * at, heading, far };
      }
      break;
    }
  }
  return best === null ? null : { x: best.x, y: best.y, heading: best.heading };
}
