/**
 * `src/mods/builtin-manifest.json` lists the built-in mods for the launcher (a Python
 * program that cannot read the TypeScript): id, name, description and whether each starts
 * on. This test keeps it equal to what the mods declare. `UPDATE_MANIFEST=1 npx vitest run
 * tests/mods/manifest.test.ts` rewrites it.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { BiophonyMod } from "../../src/mods/builtin/biophony";
import { ChristmasMod } from "../../src/mods/builtin/christmas";
import { DashboardButtonsMod } from "../../src/mods/builtin/dashboard-buttons";
import { DramaticDirectorMod } from "../../src/mods/builtin/dramatic-director";
import { EcoHeatmapMod } from "../../src/mods/builtin/eco-heatmap";
import { ExplorerCctvMod } from "../../src/mods/builtin/explorer-cctv";
import { FaunaAnalystMod } from "../../src/mods/builtin/fauna-analyst";
import { FormicariumMod } from "../../src/mods/builtin/formicarium";
import { HealthBarsMod } from "../../src/mods/builtin/healthbars";
import { PackWarfareMod } from "../../src/mods/builtin/pack-warfare";
import { SeasonalFlairMod } from "../../src/mods/builtin/seasons-flair";
import { FootprintsTrailsMod } from "../../src/mods/builtin/trails";
import { PurposefulWandererMod } from "../../src/mods/builtin/wanderer";
import { XlScaleMod } from "../../src/mods/builtin/xl-scale";
import type { Mod } from "../../src/mods/types";

const FILE = resolve(__dirname, "../../src/mods/builtin-manifest.json");

/** The built-in mods, in the order the scene registers them (the test below says so). */
function builtinMods(): Mod[] {
  return [
    new DashboardButtonsMod({} as never),
    new PurposefulWandererMod(),
    new ChristmasMod(),
    new PackWarfareMod(),
    new DramaticDirectorMod(),
    new FootprintsTrailsMod(),
    new HealthBarsMod(),
    new SeasonalFlairMod(),
    new EcoHeatmapMod(),
    new BiophonyMod(),
    new XlScaleMod(),
    new FormicariumMod(),
    new FaunaAnalystMod(),
    new ExplorerCctvMod(),
  ];
}

function manifest(): { id: string; name: string; description: string; default: boolean }[] {
  const mods = builtinMods();
  return mods.map((mod) => ({
    id: mod.meta.id,
    name: mod.meta.name,
    description: mod.meta.description,
    // The Christmas mod's default follows the date; the launcher lists it as off.
    default: mod.meta.id === "christmas-yule" ? false : mod.meta.defaultEnabled,
  }));
}

describe("builtin-manifest.json", () => {
  it("lists the built-in mods as they declare themselves", () => {
    const wanted = manifest();
    if (process.env.UPDATE_MANIFEST === "1") {
      writeFileSync(FILE, JSON.stringify(wanted, null, 2) + "\n");
    }
    expect(JSON.parse(readFileSync(FILE, "utf-8"))).toEqual(wanted);
  });
});

describe("the list above and the scene", () => {
  it("is every built-in mod, and the ones main.ts registers, in its order", () => {
    // A mod added to the folder or to main.ts alone would leave the launcher without it.
    const files = readdirSync(resolve(__dirname, "../../src/mods/builtin")).filter((f) =>
      f.endsWith(".ts"),
    );
    expect(builtinMods()).toHaveLength(files.length);

    const main = readFileSync(resolve(__dirname, "../../src/main.ts"), "utf-8");
    const registered = [...main.matchAll(/new (\w+Mod)\(/g)].map((match) => match[1]);
    expect(registered).toEqual(builtinMods().map((mod) => mod.constructor.name));
  });
});
