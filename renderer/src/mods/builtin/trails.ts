/**
 * Footprints and Trails Mod (ADR 0024):
 *
 * Simulates transient creature footprints on soil and accumulates long-term "game trails"
 * (beaten paths) across heavily traveled migration corridors.
 *
 * 1. Footprints: Individual steps leave subtle paw/hoof marks that fade over 3-6 seconds.
 * 2. Beaten Paths: Repeated animal transit on grassland/soil wears down vegetation, creating
 *    visible dirt trails that connect common grazing and watering areas.
 * 3. Rain & Regrowth: Heavy rain accelerates trail erosion, while natural plant succession
 *    slowly reclaims abandoned trails (a fully worn cell heals in about 50 minutes dry).
 * 4. Grazing marks: drawn for an animal that comes with `grazing: true`; the scene's
 *    animals (`Subject`) do not carry it yet, so none shows in the real scene.
 *
 * Drawn on the ground of the view shown (`layers.ground`, in cells), under its plants and
 * animals: the paths as worn soil, the prints as single art pixels that fade.
 *
 * Renderer-only: zero impact on `sim/` determinism or server saves.
 */
import { Container, Graphics } from "pixi.js";
import type { Land } from "../../terrain/land";
import type { Mod, ModLayers, ModMetadata } from "../types";

export const TRAIL_GRID_SIZE = 128;
export const TRAIL_THRESHOLD = 8.0;
export const MAX_TRAIL_WEAR = 30.0;
export const FOOTPRINT_TTL_S = 4.5;
export const MAX_FOOTPRINTS = 256;
/** Squared cells an animal may move between two frames and still be walking. */
export const MAX_STRIDE_SQ = 4;
/** Wear (in steps) from which a cell starts to show as worn, and the path's darkest alpha. */
export const TRAIL_SHOWN_FROM = 3;
export const TRAIL_MAX_ALPHA = 0.45;
/** The footprints' darkest alpha, when just made. */
export const FOOTPRINT_ALPHA = 0.6;
/** How often the beaten paths are drawn again, seconds (they change slowly). */
export const TRAIL_REDRAW_S = 0.5;
/** Bare trodden soil, and the darker earth of a fresh print. */
export const TRAIL_COLOUR = 0x9a7a52;
export const FOOTPRINT_COLOUR = 0x5a4430;
/** Wear healed a second in dry weather, and the extra a second under full rain. */
export const WEAR_HEAL_PER_S = 0.01;
export const WEAR_RAIN_WASH_PER_S = 0.08;
/** The wear is healed in steps of this many seconds (a pass over the whole grid each). */
export const WEAR_DECAY_STEP_S = 0.5;
/**
 * A new land whose land and sea differ from the last one's at more than this share of the
 * sampled places is another world (a day's terrain drift moves a few percent).
 */
export const NEW_WORLD_SHARE = 0.25;
const WORLD_SAMPLES = 24;

export interface Footprint {
  id: number;
  x: number;
  y: number;
  ageS: number;
  maxAgeS: number;
}

export interface GrazingMark {
  x: number;
  y: number;
  ageS: number;
  maxAgeS: number;
}

let trailsActive = false;

export function isTrailsActive(): boolean {
  return trailsActive;
}

export function setTrailsActive(active: boolean): void {
  trailsActive = active;
}

export class TrailSystem {
  // Wear grid tracking cumulative steps per cell: 128×128 until it is told the world's size
  wear = new Float32Array(TRAIL_GRID_SIZE * TRAIL_GRID_SIZE);
  width = TRAIL_GRID_SIZE;
  height = TRAIL_GRID_SIZE;
  private readonly footprints: Footprint[] = [];
  private readonly grazingMarks: GrazingMark[] = [];
  private lastPositions = new Map<number, { x: number; y: number; stepCount: number }>();
  private nextFootprintId = 1;
  /** Counts every change of the wear, so that a drawing of it knows it is out of date. */
  wearVersion = 0;
  private anyWear = false;
  private decayAccS = 0;
  private pendingHeal = 0;
  /** Land (1) or sea (0) at a grid of places of the last land seen: a world's fingerprint. */
  private landPrint: Uint8Array | null = null;

  reset(): void {
    this.wear.fill(0);
    this.footprints.length = 0;
    this.grazingMarks.length = 0;
    this.lastPositions.clear();
    this.anyWear = false;
    this.decayAccS = 0;
    this.pendingHeal = 0;
    this.landPrint = null;
    this.wearVersion++;
  }

  /**
   * Tell it the land now drawn: its size, and whether it is the same world as the last one.
   * A new continent (after an apocalypse) starts unworn, even at the same size; the land that
   * comes each day, a little changed, does not.
   */
  noteLand(land: Pick<Land, "width" | "height" | "heights" | "seaLevel">): void {
    this.resize(land.width, land.height);
    const print = new Uint8Array(WORLD_SAMPLES * WORLD_SAMPLES);
    for (let j = 0; j < WORLD_SAMPLES; j++) {
      const y = Math.floor(((j + 0.5) * land.height) / WORLD_SAMPLES);
      for (let i = 0; i < WORLD_SAMPLES; i++) {
        const x = Math.floor(((i + 0.5) * land.width) / WORLD_SAMPLES);
        const high = (land.heights[y * land.width + x] ?? 0) > land.seaLevel;
        print[j * WORLD_SAMPLES + i] = high ? 1 : 0;
      }
    }
    const before = this.landPrint;
    if (before !== null) {
      let differing = 0;
      for (let k = 0; k < print.length; k++) if (print[k] !== before[k]) differing++;
      if (differing / print.length > NEW_WORLD_SHARE) this.reset();
    }
    this.landPrint = print;
  }

  addGrazingMark(x: number, y: number, maxAgeS = 180): void {
    if (!trailsActive) return;
    this.grazingMarks.push({ x, y, ageS: 0, maxAgeS });
    if (this.grazingMarks.length > 128) this.grazingMarks.shift();
  }

  getGrazingMarks(): readonly GrazingMark[] {
    return this.grazingMarks;
  }

  /** Fit the wear grid to a world of `width` × `height` cells (a new world starts unworn). */
  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.wear = new Float32Array(width * height);
    this.reset();
  }

  /**
   * Observe animal positions for the current frame, spawning footprints and recording wear.
   */
  observe(
    animals: readonly { id: number; x: number; y: number; heading?: number; grazing?: boolean }[],
    onLand?: (x: number, y: number) => boolean,
  ): void {
    if (!trailsActive) return;

    for (const animal of animals) {
      if (animal.grazing) {
        this.addGrazingMark(animal.x, animal.y);
      }
      const prev = this.lastPositions.get(animal.id);
      if (!prev) {
        this.lastPositions.set(animal.id, { x: animal.x, y: animal.y, stepCount: 0 });
        continue;
      }

      const dx = animal.x - prev.x;
      const dy = animal.y - prev.y;
      const distSq = dx * dx + dy * dy;

      // Farther than a stride: the animal was placed anew (another view), not walking
      if (distSq > MAX_STRIDE_SQ) {
        prev.x = animal.x;
        prev.y = animal.y;
        continue;
      }

      // Distance threshold: ~0.35 cells between steps
      if (distSq >= 0.12) {
        prev.x = animal.x;
        prev.y = animal.y;
        prev.stepCount++;
        // Wading or swimming leaves nothing behind
        if (onLand !== undefined && !onLand(animal.x, animal.y)) continue;

        const heading = animal.heading ?? Math.atan2(dy, dx);
        const side = prev.stepCount % 2 === 0 ? 1 : -1;

        // Offset footprint slightly perpendicular to heading for natural biped/quadruped look
        const perp = heading + Math.PI / 2;
        const offset = 0.08 * side;
        const fx = animal.x + Math.cos(perp) * offset;
        const fy = animal.y + Math.sin(perp) * offset;

        this.addFootprint(fx, fy);
        this.addWear(animal.x, animal.y, 1.0);
      }
    }

    // Garbage collect positions of animals that no longer exist
    if (this.lastPositions.size > animals.length * 2) {
      const currentIds = new Set(animals.map((a) => a.id));
      for (const id of this.lastPositions.keys()) {
        if (!currentIds.has(id)) {
          this.lastPositions.delete(id);
        }
      }
    }
  }

  addFootprint(x: number, y: number): void {
    if (this.footprints.length >= MAX_FOOTPRINTS) {
      this.footprints.shift();
    }
    this.footprints.push({
      id: this.nextFootprintId++,
      x,
      y,
      ageS: 0,
      maxAgeS: FOOTPRINT_TTL_S,
    });
  }

  addWear(x: number, y: number, amount: number): void {
    const gx = Math.floor(x);
    const gy = Math.floor(y);
    if (gx >= 0 && gx < this.width && gy >= 0 && gy < this.height) {
      const idx = gy * this.width + gx;
      const current = this.wear[idx] ?? 0;
      this.wear[idx] = Math.min(MAX_TRAIL_WEAR, current + amount);
      this.anyWear = true;
      this.wearVersion++;
    }
  }

  getWear(gx: number, gy: number): number {
    if (gx < 0 || gx >= this.width || gy < 0 || gy >= this.height) return 0;
    return this.wear[gy * this.width + gx] ?? 0;
  }

  isBeatenPath(gx: number, gy: number): boolean {
    return this.getWear(gx, gy) >= TRAIL_THRESHOLD;
  }

  getFootprints(): readonly Footprint[] {
    return this.footprints;
  }

  /**
   * Advance time: decay footprints and fade wear based on rain and natural vegetation regrowth.
   */
  update(dtS: number, rain = 0): void {
    if (dtS <= 0) return;

    // 1. Footprint aging
    const kept: Footprint[] = [];
    for (const fp of this.footprints) {
      fp.ageS += dtS;
      if (fp.ageS < fp.maxAgeS) {
        kept.push(fp);
      }
    }
    this.footprints.length = 0;
    this.footprints.push(...kept);

    // 2. Grazing mark aging
    const keptGrazing: GrazingMark[] = [];
    for (const gm of this.grazingMarks) {
      gm.ageS += dtS;
      if (gm.ageS < gm.maxAgeS) {
        keptGrazing.push(gm);
      }
    }
    this.grazingMarks.length = 0;
    this.grazingMarks.push(...keptGrazing);

    // 3. Wear decay, in steps: a pass over the whole grid every frame would cost most of
    // the mod's time to change a few hundredths. Nothing worn, nothing to pass over.
    // Base natural soil recovery: 0.01 per second (a full MAX_TRAIL_WEAR of 30 takes 50 min)
    // Rain wash: up to 0.08 additional per second during heavy storms
    if (!this.anyWear) return;
    this.pendingHeal += (WEAR_HEAL_PER_S + Math.max(0, rain) * WEAR_RAIN_WASH_PER_S) * dtS;
    this.decayAccS += dtS;
    if (this.decayAccS < WEAR_DECAY_STEP_S) return;
    const heal = this.pendingHeal;
    this.decayAccS = 0;
    this.pendingHeal = 0;
    let left = false;
    for (let i = 0; i < this.wear.length; i++) {
      const current = this.wear[i] ?? 0;
      if (current > 0) {
        const next = Math.max(0, current - heal);
        this.wear[i] = next;
        if (next > 0) left = true;
      }
    }
    this.anyWear = left;
    this.wearVersion++;
  }
}

export const trailSystem = new TrailSystem();

export class FootprintsTrailsMod implements Mod {
  readonly meta: ModMetadata = {
    id: "footprints-trails",
    name: "Footprints and Trails",
    version: "1.1.0",
    description: "Animals leave footprints, and the routes they take wear into game trails.",
    defaultEnabled: true,
  };

  /** On the ground, in cells: the beaten paths under the footprints. */
  private readonly ground = new Container();
  private readonly paths = new Graphics();
  private readonly grazings = new Graphics();
  private readonly prints = new Graphics();
  readonly layers: ModLayers = { ground: this.ground };
  private sincePathsS = Infinity;
  /** The wear the paths were last drawn from, and whether each layer holds a drawing. */
  private pathsVersion = -1;
  private grazingsDrawn = false;
  private printsDrawn = false;
  /** The land last told to the trails: a new object is a new land message. */
  private lastLand: object | null = null;

  constructor() {
    this.ground.addChild(this.paths, this.grazings, this.prints);
    this.ground.visible = false;
  }

  init(): void {
    // Nothing to set up: the layers are mounted by the scene.
  }

  enable(): void {
    setTrailsActive(true);
    this.sincePathsS = Infinity;
    this.lastLand = null;
  }

  disable(): void {
    setTrailsActive(false);
    trailSystem.reset();
    this.ground.visible = false;
    this.paths.clear();
    this.grazings.clear();
    this.prints.clear();
    this.pathsVersion = -1;
    this.grazingsDrawn = false;
    this.printsDrawn = false;
  }

  isEnabled(): boolean {
    return isTrailsActive();
  }

  update(dtS: number, options: Record<string, unknown>): void {
    if (!trailsActive) return;

    const land = landOf(options.land);
    // Each land message is a new object, but only a new continent wipes the trails.
    if (land !== null && options.land !== this.lastLand) {
      this.lastLand = options.land as object;
      trailSystem.noteLand(land);
    }
    const rain = typeof options.rain === "number" ? options.rain : 0;
    trailSystem.update(dtS, rain);

    if (Array.isArray(options.animals)) {
      const onLand =
        land === null
          ? undefined
          : (x: number, y: number): boolean => {
              const cx = Math.floor(x);
              const cy = Math.floor(y);
              // Off the map is no ground (and an x past the edge is not the next row's cell)
              if (cx < 0 || cx >= land.width || cy < 0 || cy >= land.height) return false;
              return (land.heights[cy * land.width + cx] ?? 0) > land.seaLevel;
            };
      trailSystem.observe(
        options.animals as {
          id: number;
          x: number;
          y: number;
          heading?: number;
          grazing?: boolean;
        }[],
        onLand,
      );
    }

    const tile = typeof options.tile === "number" && options.tile > 0 ? options.tile : 1;
    this.ground.visible = true;
    this.sincePathsS += dtS;
    // The paths change slowly: drawn again only when the wear has changed.
    if (this.sincePathsS >= TRAIL_REDRAW_S && trailSystem.wearVersion !== this.pathsVersion) {
      this.sincePathsS = 0;
      this.pathsVersion = trailSystem.wearVersion;
      this.drawPaths();
    }
    this.drawGrazings(options.view === "map" ? 0 : tile);
    // The prints are too small to see on the map
    this.drawPrints(options.view === "map" ? 0 : tile);
  }

  private drawGrazings(tile: number): void {
    const g = this.grazings;
    const marks = trailSystem.getGrazingMarks();
    if (!this.grazingsDrawn && marks.length === 0) return;
    g.clear();
    this.grazingsDrawn = false;
    if (tile <= 0) return;
    for (const gm of marks) {
      const fade = 1 - gm.ageS / gm.maxAgeS;
      if (fade <= 0) continue;
      const x = Math.floor(gm.x);
      const y = Math.floor(gm.y);
      g.rect(x + 0.15, y + 0.15, 0.7, 0.7).fill({ color: 0x8da846, alpha: 0.35 * fade });
      this.grazingsDrawn = true;
    }
  }

  /** The worn cells, in three steps of bare soil as the wear deepens. */
  private drawPaths(): void {
    const g = this.paths;
    g.clear();
    const { width, height } = trailSystem;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const wear = trailSystem.wear[y * width + x] ?? 0;
        if (wear < TRAIL_SHOWN_FROM) continue;
        const step = wear >= MAX_TRAIL_WEAR / 2 ? 3 : wear >= TRAIL_THRESHOLD ? 2 : 1;
        g.rect(x, y, 1, 1).fill({ color: TRAIL_COLOUR, alpha: (TRAIL_MAX_ALPHA * step) / 3 });
      }
    }
  }

  /** Each print as a whole art pixel or two (`tile` art pixels to the cell; 0 for none). */
  private drawPrints(tile: number): void {
    const g = this.prints;
    const prints = trailSystem.getFootprints();
    if (!this.printsDrawn && prints.length === 0) return;
    g.clear();
    this.printsDrawn = false;
    if (tile <= 0) return;
    // One art pixel in the middle view, a 2×2 hoof in the local view
    const size = (tile >= 16 ? 2 : 1) / tile;
    for (const fp of prints) {
      const fade = 1 - fp.ageS / fp.maxAgeS;
      if (fade <= 0) continue;
      const x = Math.floor(fp.x * tile) / tile;
      const y = Math.floor(fp.y * tile) / tile;
      g.rect(x, y, size, size).fill({ color: FOOTPRINT_COLOUR, alpha: FOOTPRINT_ALPHA * fade });
      this.printsDrawn = true;
    }
  }
}

/** The land of `options.land`, if it is one (its size, heights and sea level). */
function landOf(value: unknown): Pick<Land, "width" | "height" | "heights" | "seaLevel"> | null {
  if (typeof value !== "object" || value === null) return null;
  const land = value as Partial<Land>;
  if (
    typeof land.width !== "number" ||
    typeof land.height !== "number" ||
    typeof land.seaLevel !== "number" ||
    !(land.heights instanceof Float32Array)
  ) {
    return null;
  }
  return { width: land.width, height: land.height, heights: land.heights, seaLevel: land.seaLevel };
}
