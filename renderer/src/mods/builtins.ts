/**
 * The built-in mods, in the order they are registered (and listed in the menu): the one
 * place that says which they are. `main.ts` registers this list and the test of
 * `builtin-manifest.json` (what the launcher shows) reads the same one, so a mod added
 * here cannot be missing from the manifest unnoticed.
 */
import { BiophonyMod } from "./builtin/biophony";
import { ChristmasMod, type Today } from "./builtin/christmas";
import { DashboardButtonsMod, type KeyBarLike } from "./builtin/dashboard-buttons";
import { DramaticDirectorMod } from "./builtin/dramatic-director";
import { EcoHeatmapMod } from "./builtin/eco-heatmap";
import { ExplorerCctvMod } from "./builtin/explorer-cctv";
import { FaunaAnalystMod } from "./builtin/fauna-analyst";
import { FormicariumMod } from "./builtin/formicarium";
import { HealthBarsMod } from "./builtin/healthbars";
import { PackWarfareMod } from "./builtin/pack-warfare";
import { SeasonalFlairMod } from "./builtin/seasons-flair";
import { FootprintsTrailsMod } from "./builtin/trails";
import { PurposefulWandererMod } from "./builtin/wanderer";
import { XlScaleMod } from "./builtin/xl-scale";
import type { Mod } from "./types";

export interface BuiltinMods {
  /** Every built-in mod, in registration order. */
  all: readonly Mod[];
  /** The ones the scene talks to besides the registry. */
  dashboard: DashboardButtonsMod;
  biophony: BiophonyMod;
  xlScale: XlScaleMod;
  faunaAnalyst: FaunaAnalystMod;
  explorerCctv: ExplorerCctvMod;
}

/**
 * Make the built-in mods; `keyBar` is the bar the first one shows, `today` the day the
 * calendar-bound ones read (the wall clock unless the page fixes it).
 */
export function createBuiltinMods(keyBar: KeyBarLike, today?: Today): BuiltinMods {
  const dashboard = new DashboardButtonsMod(keyBar);
  const biophony = new BiophonyMod();
  const xlScale = new XlScaleMod();
  const faunaAnalyst = new FaunaAnalystMod();
  const explorerCctv = new ExplorerCctvMod();
  return {
    all: [
      dashboard,
      new PurposefulWandererMod(),
      new ChristmasMod(today),
      new PackWarfareMod(),
      new DramaticDirectorMod(),
      new FootprintsTrailsMod(),
      new HealthBarsMod(),
      new SeasonalFlairMod(),
      new EcoHeatmapMod(),
      biophony,
      xlScale,
      new FormicariumMod(),
      faunaAnalyst,
      explorerCctv,
    ],
    dashboard,
    biophony,
    xlScale,
    faunaAnalyst,
    explorerCctv,
  };
}
