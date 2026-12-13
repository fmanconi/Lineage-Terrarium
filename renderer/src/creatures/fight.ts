/**
 * A fight of the sim, drawn (needs step 6, ADR 0026). The sim's fights are events: two
 * sides (the creatures that won and that lost, each a group or one alone) met over water or
 * food at a place, the stronger side won, every fighter paid, the losers were wounded and
 * flee for `[needs] flee_hours`, some may have fallen (`fight` on the events message).
 *
 * What an onlooker is to read is who fights whom. So the two sides line up face to face
 * across the place of the fight, each in a rank across the line between them (a second
 * rank behind past `RANK`), and stare a moment; then they trade blows: each lunges its
 * head at the other side, out of step with its neighbours, a spark where blows meet; the
 * losers less often. After it the losers back off, away from the winners, and while the
 * sim has them fleeing they limp (an uneven, hitching pace) and hurry. Those who fell die
 * there as the sim says (cause `fought`, drawn as the killed).
 *
 * The sim resolves a fight in one tick: how long the drawing lasts is the renderer's,
 * longer the more fought (`fightLasts`). Pure: the creature layer stages it (`layer.ts`).
 */
import type { Point } from "./chain";
import { STRIKE_AT, lunge } from "./hunting";

/** Seconds both sides stare before the first blow. */
export const STARE_S = 1;
/** Seconds of one blow (a lunge and back), and how much of its body length a head reaches. */
export const BLOW_S = 0.7;
/** The losers strike this share as often (their blows are skipped in between). */
const LOSER_BLOWS = 0.5;
/** How long a fight is drawn: this, and this more per fighter, at most `LONGEST_S`. */
const BASE_S = 2.5;
const PER_FIGHTER_S = 0.5;
const LONGEST_S = 7;
/**
 * The lines: each side's front this far (cells) from the place of the fight, its members
 * this far apart across it, at most `RANK` to a rank, each further rank this far back.
 */
const FRONT_CELLS = 0.55;
const ACROSS_CELLS = 1;
export const RANK = 4;
const RANK_BACK_CELLS = 1;
/** One that fell stands through the stare and two blows before it falls (seconds). */
export const FALL_AFTER_S = STARE_S + 2 * BLOW_S;
/** After the fight the losers back off this far (cells) from the winners. */
export const RETREAT_CELLS = 2.5;
/** A limp: at the worst of each step the pace drops by this share. */
export const LIMP = 0.55;
/** Fleeing, an animal goes this many times its pace. */
export const FLEE_HURRY = 1.5;

/** Where a fighter stands and which way it faces (radians). */
export interface Stand {
  x: number;
  y: number;
  facing: number;
}

/** Seconds a fight of `fighters` (both sides) is drawn for. */
export function fightLasts(fighters: number): number {
  return Math.min(BASE_S + PER_FIGHTER_S * fighters, LONGEST_S);
}

function middle(points: readonly Point[]): Point | null {
  if (points.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

/** A side's stands: ranks across `axis` (the way toward the enemy), the front at `front`. */
function rankUp(count: number, at: Point, axis: number, front: number): Stand[] {
  const stands: Stand[] = [];
  const toward = { x: Math.cos(axis), y: Math.sin(axis) };
  const across = { x: -toward.y, y: toward.x };
  for (let k = 0; k < count; k++) {
    const rank = Math.floor(k / RANK);
    const inRank = Math.min(RANK, count - rank * RANK);
    const place = (k % RANK) - (inRank - 1) / 2;
    const back = front + rank * RANK_BACK_CELLS;
    stands.push({
      x: at.x - toward.x * back + across.x * place * ACROSS_CELLS,
      y: at.y - toward.y * back + across.y * place * ACROSS_CELLS,
      facing: axis,
    });
  }
  return stands;
}

/**
 * The two sides lined up face to face across `at`: the winners where they came from
 * (`winners`, their heads), the losers on the other side. Each list comes back in the
 * order given, the stands of a side ranked from the one nearest its middle outward.
 */
export function lineUp(
  winners: readonly Point[],
  losers: readonly Point[],
  at: Point,
): { winners: Stand[]; losers: Stand[] } {
  const ours = middle(winners);
  const theirs = middle(losers);
  // The line between them: from the winners toward the losers; along x if they stand as one.
  let axis = 0;
  if (ours !== null && theirs !== null) {
    const dx = theirs.x - ours.x;
    const dy = theirs.y - ours.y;
    if (Math.hypot(dx, dy) > 1e-6) axis = Math.atan2(dy, dx);
  } else if (ours !== null && Math.hypot(at.x - ours.x, at.y - ours.y) > 1e-6) {
    axis = Math.atan2(at.y - ours.y, at.x - ours.x);
  }
  const won = rankUp(winners.length, at, axis, FRONT_CELLS);
  const lost = rankUp(losers.length, at, axis + Math.PI, FRONT_CELLS);
  return {
    winners: matched(winners, won),
    losers: matched(losers, lost),
  };
}

/** Stands given to `from` (in order) so that each goes to one near it: by angle across. */
function matched(from: readonly Point[], stands: Stand[]): Stand[] {
  if (from.length <= 1) return stands;
  const facing = stands[0]?.facing ?? 0;
  const across = (p: Point): number => -Math.sin(facing) * p.x + Math.cos(facing) * p.y;
  const order = from.map((p, k) => ({ k, s: across(p) })).sort((a, b) => a.s - b.s);
  const places = stands.map((s, k) => ({ k, s: across(s) })).sort((a, b) => a.s - b.s);
  const out = new Array<Stand>(from.length);
  order.forEach(({ k }, i) => {
    out[k] = stands[places[i]?.k ?? i] ?? (stands[i] as Stand);
  });
  return out;
}

/**
 * How far a fighter's head is out at `age` seconds into the fight (0 back, 1 at full
 * reach), and whether a blow lands in this frame of `dtS`; `offset` (0–1) keeps
 * neighbours out of step. None while they stare, nor for a loser's skipped blows.
 */
export function blowAt(
  age: number,
  dtS: number,
  offset: number,
  loser: boolean,
): { stretch: number; lands: boolean } {
  if (age < STARE_S) return { stretch: 0, lands: false };
  const turns = (age - STARE_S) / BLOW_S + offset;
  const count = Math.floor(turns);
  if (loser && count % Math.round(1 / LOSER_BLOWS) !== 0) return { stretch: 0, lands: false };
  const share = turns - count;
  const { stretch } = lunge(share);
  // The blow lands where its reach is fullest (`STRIKE_AT` into a lunge).
  const before = share - dtS / BLOW_S;
  const lands = before < STRIKE_AT && share >= STRIKE_AT;
  return { stretch, lands };
}

/** A limping animal's pace at `stroke` (radians of its gait), as a share of its own. */
export function limpPace(stroke: number): number {
  const hitch = 0.5 + 0.5 * Math.cos(stroke);
  return 1 - LIMP * hitch * hitch;
}
