/**
 * `src/mods/builtin-manifest.json` lists the built-in mods for the launcher (a Python
 * program that cannot read the TypeScript): id, name, description and whether each starts
 * on. This test keeps it equal to what the mods declare. `UPDATE_MANIFEST=1 npx vitest run
 * tests/mods/manifest.test.ts` rewrites it.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { createBuiltinMods } from "../../src/mods/builtins";

const FILE = resolve(__dirname, "../../src/mods/builtin-manifest.json");

function manifest(): { id: string; name: string; description: string; default: boolean }[] {
  // The very list the scene registers (`main.ts`), not a copy kept by hand.
  const mods = createBuiltinMods({} as never).all;
  return mods.map((mod) => ({
    id: mod.meta.id,
    name: mod.meta.name,
    description: mod.meta.description,
    // The Christmas mod's default follows the date, which a file cannot: the launcher lists
    // it as off, and its description says it comes on by itself in the holidays.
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

  it("covers every file of builtin/ and no id twice", () => {
    const files = readdirSync(resolve(__dirname, "../../src/mods/builtin")).filter((name) =>
      name.endsWith(".ts"),
    );
    const ids = manifest().map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    // One mod per file: a file added to builtin/ and not to the list shows here.
    expect(ids.length).toBe(files.length);
  });
});
