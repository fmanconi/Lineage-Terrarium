/**
 * The third mod (ADR 0024): Winter Holidays. On, snow falls on the whole
 * island whatever the season or the weather (`atmosphere/atmosphere.ts`), every animal
 * wears a small Santa hat (`creatures/layer.ts`), lights twinkle on the trees and bushes
 * and a winter star shines in the sky at dusk and at night. Drawing only: the sim, its
 * weather and its seasons are untouched.
 *
 * Until someone has switched it by hand (nothing saved under its id in the mods' state), it
 * follows the calendar: on from 1 December to 10 January, off the rest of the year. The
 * desk runs for months without a reload, so the date is looked at again every hour, not
 * once when the page loads. Where the date is read from is given to the mod: the pages that
 * must not change with the day they are opened (`?still`, `?film`, `?bench`) give it a fixed
 * day out of the season, so that their pictures are the same in December as in June.
 */
import type { StorageLike } from "../../settings";
import { MODS_STORAGE_KEY } from "../registry";
import type { Mod, ModContext, ModMetadata } from "../types";

let christmasActive = false;

/** How often the calendar is looked at again, milliseconds. */
export const SEASON_CHECK_MS = 60 * 60 * 1000;

/** The holidays, for a mod that has never been switched by hand: 1 December to 10 January. */
export function isHolidaySeason(date: Date): boolean {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 10);
}

/** Switch the festive drawing on or off (the mod does; tests may). */
export function setChristmasActive(active: boolean): void {
  christmasActive = active;
}

/** Whether the island is drawn for the holidays. */
export function isChristmasActive(): boolean {
  return christmasActive;
}

const MOD_ID = "christmas-yule";

/** Today, for the calendar: the wall clock unless the page fixes the day. */
export type Today = () => Date;

/** A day out of the holidays, for the pages whose pictures must not follow the date. */
export const OFF_SEASON_DAY = new Date(2026, 5, 15);

export class ChristmasMod implements Mod {
  readonly meta: ModMetadata;

  constructor(private readonly today: Today = () => new Date()) {
    const now = this.today;
    this.meta = {
      id: MOD_ID,
      name: "Winter Holidays",
      version: "1.1.0",
      description:
        "Snowfall, lights on the trees, a star, and hats on the animals. Off unless switched on; with no choice saved it comes on by itself from 1 December to 10 January.",
      // Off the rest of the year: snow and hats in August look like a mistake. Read each
      // time it is asked for (the registry asks again), so that it follows the date.
      get defaultEnabled(): boolean {
        return isHolidaySeason(now());
      },
    };
  }

  private storage: StorageLike | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  init(ctx: ModContext): void {
    this.storage = ctx.storage;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = setInterval(() => this.followCalendar(), SEASON_CHECK_MS);
    // A timer must not keep a test process (or Node) alive; a browser's has no such thing.
    (this.timer as { unref?: () => void }).unref?.();
  }

  enable(): void {
    setChristmasActive(true);
  }

  disable(): void {
    setChristmasActive(false);
  }

  isEnabled(): boolean {
    return isChristmasActive();
  }

  /** Whether the mods' saved state holds a choice for this mod (a toggle in the menu). */
  private hasChoice(): boolean {
    try {
      const raw = this.storage?.getItem(MODS_STORAGE_KEY);
      if (raw === null || raw === undefined) return false;
      const state: unknown = JSON.parse(raw);
      return (
        typeof state === "object" &&
        state !== null &&
        typeof (state as Record<string, unknown>)[MOD_ID] === "boolean"
      );
    } catch {
      return false;
    }
  }

  /**
   * Put the drawing where the calendar says, unless a choice was made by hand. The registry
   * answers the menu from `defaultEnabled`, which is the same question, so both agree.
   */
  followCalendar(now: Date = this.today()): void {
    if (this.hasChoice()) return;
    const wanted = isHolidaySeason(now);
    if (wanted !== isChristmasActive()) setChristmasActive(wanted);
  }
}
