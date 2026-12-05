/**
 * Fauna Analyst Mod (ADR 0024):
 *
 * Provides analytical diagnostic overlays over the living ecosystem, from what the scene
 * really knows of each animal (its species and where it is):
 *   1. Population Density: Heatmap gradient (purple -> red -> yellow) highlighting congregation clusters.
 *   2. Species Ranges: for each species with a few animals, the centre of where they are and
 *      a ring as wide as they are spread out.
 *
 * Switch the layer by pressing [X] (density, ranges, off) or via the Mod Menu.
 * Pure renderer overlay: zero simulation state alteration.
 *
 * Not here, for want of data: movement vectors (the scene's animals carry no heading),
 * kill zones (no hunt or kill is passed to the mods) and nest territories (no nests are
 * passed). They were drawn from made-up values (every arrow pointing east, kills at
 * random during a hunt) and have been taken out rather than show them.
 */
import { Container, Graphics } from "pixi.js";
import type { Mod, ModCommand, ModLayers, ModMetadata } from "../types";

export type AnalystMode = "density" | "ranges" | "off";

export const ANALYST_MODES: AnalystMode[] = ["density", "ranges", "off"];

/** Cells on a side of a density block. */
const DENSITY_BLOCK = 4;
/** Animals in a block that make it the hottest. */
const DENSITY_FULL = 8;
/** Fewest animals of a species that have a range worth drawing. */
const RANGE_LEAST = 3;
/** The smallest ring drawn round a range's centre, in cells. */
const RANGE_MIN_RADIUS = 1.5;

export class FaunaAnalystMod implements Mod {
  readonly meta: ModMetadata = {
    id: "fauna-analyst",
    name: "Fauna Analyst",
    version: "1.1.0",
    description:
      "Ecosystem diagnostics from where the animals are: a population heatmap and each species' range. Cycle the layer with [X].",
    defaultEnabled: false,
  };
  readonly commands: readonly ModCommand[] = [
    {
      name: "mode",
      keys: ["x"],
      label: "Analyst",
      help: "Fauna Analyst: next layer (density, ranges, off)",
      context: "scene",
    },
  ];

  private readonly over = new Container();
  private readonly graphics = new Graphics();
  readonly layers: ModLayers = { over: this.over };

  private enabled = false;
  private currentMode: AnalystMode = "density";

  constructor() {
    this.over.addChild(this.graphics);
    this.over.visible = false;
  }

  init(): void {
    // mounted by scene
  }

  enable(): void {
    this.enabled = true;
  }

  disable(): void {
    this.enabled = false;
    this.over.visible = false;
    this.graphics.clear();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getMode(): AnalystMode {
    return this.currentMode;
  }

  setMode(mode: AnalystMode): void {
    this.currentMode = mode;
  }

  cycleMode(): AnalystMode {
    const idx = ANALYST_MODES.indexOf(this.currentMode);
    this.currentMode = ANALYST_MODES[(idx + 1) % ANALYST_MODES.length] as AnalystMode;
    return this.currentMode;
  }

  onKey(e: KeyboardEvent): boolean {
    if (!this.enabled) return false;
    if (e.key === "x" || e.key === "X") {
      this.cycleMode();
      return true;
    }
    return false;
  }

  update(_dtS: number, options: Record<string, unknown>): void {
    if (!this.enabled) return;

    const g = this.graphics;
    g.clear();

    const view = options.view;
    if (view !== "map" && view !== "middle" && view !== "local") {
      this.over.visible = false;
      return;
    }

    type Animal = { x: number; y: number; species?: number };
    const animals = (Array.isArray(options.animals) ? options.animals : []) as Animal[];
    if (animals.length === 0 || this.currentMode === "off") {
      this.over.visible = false;
      return;
    }
    this.over.visible = true;

    if (this.currentMode === "density") this.drawDensity(g, animals);
    else this.drawRanges(g, animals);
  }

  private drawDensity(g: Graphics, animals: readonly { x: number; y: number }[]): void {
    // Cluster into blocks of cells
    const counts = new Map<string, { gx: number; gy: number; count: number }>();
    for (const a of animals) {
      const bx = Math.floor(a.x / DENSITY_BLOCK);
      const by = Math.floor(a.y / DENSITY_BLOCK);
      const key = `${bx},${by}`;
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { gx: bx * DENSITY_BLOCK, gy: by * DENSITY_BLOCK, count: 1 });
    }

    for (const { gx, gy, count } of counts.values()) {
      const intensity = Math.min(1.0, count / DENSITY_FULL);
      // Gradient: purple (0x662288) -> red (0xcc2233) -> yellow (0xffcc00)
      const color = intensity < 0.5 ? 0x7a288a : intensity < 0.8 ? 0xd03030 : 0xf0c020;
      g.rect(gx, gy, DENSITY_BLOCK, DENSITY_BLOCK).fill({
        color,
        alpha: 0.25 + 0.3 * intensity,
      });
    }
  }

  /** Each species with enough animals: a ring round their centre as wide as their spread. */
  private drawRanges(
    g: Graphics,
    animals: readonly { x: number; y: number; species?: number }[],
  ): void {
    const bySpecies = new Map<number, { x: number; y: number }[]>();
    for (const a of animals) {
      const sp = a.species ?? 0;
      const list = bySpecies.get(sp) ?? [];
      list.push({ x: a.x, y: a.y });
      bySpecies.set(sp, list);
    }
    for (const [, pts] of bySpecies) {
      if (pts.length < RANGE_LEAST) continue;
      let cx = 0;
      let cy = 0;
      for (const p of pts) {
        cx += p.x;
        cy += p.y;
      }
      cx /= pts.length;
      cy /= pts.length;
      // The mean distance from the centre: the ring takes in a typical animal of the species.
      let spread = 0;
      for (const p of pts) spread += Math.hypot(p.x - cx, p.y - cy);
      const radius = Math.max(RANGE_MIN_RADIUS, spread / pts.length);
      g.circle(cx, cy, radius).fill({ color: 0x3388cc, alpha: 0.15 });
      g.circle(cx, cy, radius).stroke({ width: 0.25, color: 0x55aaff, alpha: 0.6 });
    }
  }
}
