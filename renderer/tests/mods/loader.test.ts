import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { USER_MODS_PATH, loadUserMods } from "../../src/mods/loader";
import { ModRegistry, memoryStorage } from "../../src/mods/registry";
import { MOD_API_VERSION, type Mod, type ModMetadata } from "../../src/mods/types";

/** A user mod as `mods/client/<id>/index.js` would export it. */
function modClass(id: string): new () => Mod {
  return class implements Mod {
    readonly meta: ModMetadata = {
      id,
      name: id,
      version: "1.0.0",
      description: `The ${id} mod.`,
      defaultEnabled: false,
    };
    init(): void {}
    enable(): void {}
    disable(): void {}
    isEnabled(): boolean {
      return false;
    }
  };
}

/** The registry's one method the loader calls, refusing ids it has seen, as the real one. */
function mockRegistry(): { registry: ModRegistry; registered: Mod[] } {
  const registered: Mod[] = [];
  const registry = {
    register: vi.fn((mod: Mod) => {
      if (registered.some((seen) => seen.meta.id === mod.meta.id)) {
        throw new Error(`Mod "${mod.meta.id}" is already registered`);
      }
      registered.push(mod);
    }),
  } as unknown as ModRegistry;
  return { registry, registered };
}

function answering(body: unknown, ok = true): typeof globalThis.fetch {
  return vi.fn(() =>
    Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response),
  ) as unknown as typeof globalThis.fetch;
}

const client = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  name: id,
  kind: "client",
  entry: `/user-mods/${id}/index.js`,
  ...extra,
});

describe("loadUserMods", () => {
  const realFetch = globalThis.fetch;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    warn.mockRestore();
  });

  it("imports each client mod's entry and registers its default export", async () => {
    globalThis.fetch = answering([
      client("sample-banner"),
      { id: "rainmaker", kind: "sim" },
      client("second"),
    ]);
    const modules: Record<string, unknown> = {
      "/user-mods/sample-banner/index.js": { default: modClass("sample-banner") },
      "/user-mods/second/index.js": { Mod: modClass("second") },
    };
    const importModule = vi.fn((url: string) => Promise.resolve(modules[url]));
    const { registry, registered } = mockRegistry();

    expect(await loadUserMods(registry, { importModule })).toBe(2);
    expect(globalThis.fetch).toHaveBeenCalledWith(USER_MODS_PATH, expect.anything());
    expect(importModule.mock.calls.map(([url]) => url)).toEqual([
      "/user-mods/sample-banner/index.js",
      "/user-mods/second/index.js",
    ]);
    expect(registered.map((mod) => mod.meta.id)).toEqual(["sample-banner", "second"]);
  });

  it("takes a factory function as well as a class", async () => {
    globalThis.fetch = answering([client("factory")]);
    const made = new (modClass("factory"))();
    const importModule = () => Promise.resolve({ default: () => made });
    const { registry, registered } = mockRegistry();

    expect(await loadUserMods(registry, { importModule })).toBe(1);
    expect(registered).toEqual([made]);
  });

  it("skips mods switched off in mod.json, and those with no entry", async () => {
    globalThis.fetch = answering([
      client("off", { enabled: false }),
      client("bare", { entry: undefined }),
    ]);
    const importModule = vi.fn(() => Promise.resolve({ default: modClass("off") }));
    const { registry, registered } = mockRegistry();

    expect(await loadUserMods(registry, { importModule })).toBe(0);
    expect(importModule).not.toHaveBeenCalled();
    expect(registered).toEqual([]);
  });

  it("goes on past a mod that fails, a wrong export or a mismatched id", async () => {
    globalThis.fetch = answering([
      client("broken"),
      client("not-a-mod"),
      client("liar"),
      client("taken"),
      client("good"),
    ]);
    const modules: Record<string, unknown> = {
      "/user-mods/not-a-mod/index.js": { default: { hello: "world" } },
      "/user-mods/liar/index.js": { default: modClass("someone-else") },
      "/user-mods/taken/index.js": { default: modClass("taken") },
      "/user-mods/good/index.js": { default: modClass("good") },
    };
    const importModule = (url: string): Promise<unknown> =>
      url in modules ? Promise.resolve(modules[url]) : Promise.reject(new Error("404"));
    const { registry, registered } = mockRegistry();
    registry.register(new (modClass("taken"))());

    expect(await loadUserMods(registry, { importModule })).toBe(1);
    expect(registered.map((mod) => mod.meta.id)).toEqual(["taken", "good"]);
    expect(warn).toHaveBeenCalledTimes(4);
  });

  it("loads nothing, quietly, when there is no server to ask", async () => {
    const importModule = vi.fn();
    const { registry, registered } = mockRegistry();

    globalThis.fetch = vi.fn(() => Promise.reject(new TypeError("offline")));
    expect(await loadUserMods(registry, { importModule })).toBe(0);
    globalThis.fetch = answering(null, false);
    expect(await loadUserMods(registry, { importModule })).toBe(0);
    // `vite dev` answers every path with the page: not JSON.
    globalThis.fetch = vi.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError("<")) } as Response),
    ) as unknown as typeof globalThis.fetch;
    expect(await loadUserMods(registry, { importModule })).toBe(0);
    globalThis.fetch = answering({ mods: [] });
    expect(await loadUserMods(registry, { importModule })).toBe(0);

    expect(importModule).not.toHaveBeenCalled();
    expect(registered).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("refuses a module whose metadata, commands or layers the scene could not use", async () => {
    const make = (change: (mod: Record<string, unknown>) => void): unknown => {
      const mod = new (modClass("x"))() as unknown as Record<string, unknown>;
      change(mod);
      return mod;
    };
    const meta = (field: string, value: unknown) => (mod: Record<string, unknown>) => {
      mod.meta = { ...(mod.meta as object), [field]: value };
    };
    const bad: [string, unknown][] = [
      ["no name", make(meta("name", undefined))],
      ["numeric version", make(meta("version", 1))],
      ["no description", make(meta("description", undefined))],
      ["no defaultEnabled", make(meta("defaultEnabled", "yes"))],
      ["core id", make(meta("id", "core"))],
      ["dotted id", make(meta("id", "a.b"))],
      ["commands object", make((m) => (m.commands = {}))],
      ["command without keys", make((m) => (m.commands = [{ name: "a", label: "A" }]))],
      ["screen not a container", make((m) => (m.layers = { screen: { x: 1 } }))],
      ["update not a function", make((m) => (m.update = 3))],
    ];
    for (const [label, mod] of bad) {
      globalThis.fetch = answering([client("x")]);
      const { registry, registered } = mockRegistry();
      const importModule = () => Promise.resolve({ default: () => mod });
      expect(await loadUserMods(registry, { importModule }), label).toBe(0);
      expect(registered, label).toEqual([]);
    }
    expect(warn).toHaveBeenCalledTimes(bad.length);
  });

  it("accepts commands and layers that are well formed", async () => {
    globalThis.fetch = answering([client("x")]);
    const layer = { addChild: () => {}, removeFromParent: () => {} };
    const mod = new (modClass("x"))() as unknown as Record<string, unknown>;
    mod.commands = [{ name: "go", keys: ["g"], label: "Go", help: "Goes.", context: "scene" }];
    mod.layers = { over: layer, screen: layer };
    const { registry, registered } = mockRegistry();

    expect(
      await loadUserMods(registry, { importModule: () => Promise.resolve({ default: () => mod }) }),
    ).toBe(1);
    expect(registered).toHaveLength(1);
  });

  it("gives up on a module that never loads, and goes on with the next mods", async () => {
    globalThis.fetch = answering([client("hangs"), client("good")]);
    const importModule = (url: string): Promise<unknown> =>
      url.includes("hangs")
        ? new Promise(() => {})
        : Promise.resolve({ default: modClass("good") });
    const { registry, registered } = mockRegistry();

    expect(await loadUserMods(registry, { importModule, timeoutMs: 20 })).toBe(1);
    expect(registered.map((mod) => mod.meta.id)).toEqual(["good"]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("gives up on a list that never comes, and aborts the request", async () => {
    let signal: AbortSignal | undefined;
    globalThis.fetch = vi.fn((_url: unknown, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }) as unknown as typeof globalThis.fetch;
    const { registry } = mockRegistry();

    expect(await loadUserMods(registry, { timeoutMs: 20 })).toBe(0);
    expect(signal?.aborted).toBe(true);
  });

  it("tells the scene after each mod it registers, not once at the end", async () => {
    globalThis.fetch = answering([client("one"), client("two")]);
    const modules: Record<string, unknown> = {
      "/user-mods/one/index.js": { default: modClass("one") },
      "/user-mods/two/index.js": { default: modClass("two") },
    };
    const { registry, registered } = mockRegistry();
    const seen: string[][] = [];
    const onRegistered = (): void => void seen.push(registered.map((m) => m.meta.id));
    // The second import hangs: the first mod has been announced by then.
    const importModule = (url: string): Promise<unknown> =>
      url.includes("two") ? new Promise(() => {}) : Promise.resolve(modules[url]);

    await loadUserMods(registry, { importModule, onRegistered, timeoutMs: 20 });
    expect(seen).toEqual([["one"]]);
  });

  it("refuses a mod written for another version of the mod API", async () => {
    globalThis.fetch = answering([
      client("old", { api: 0 }),
      client("new", { api: MOD_API_VERSION }),
    ]);
    const importModule = (url: string): Promise<unknown> =>
      Promise.resolve({ default: modClass(url.includes("old") ? "old" : "new") });
    const { registry, registered } = mockRegistry();

    expect(await loadUserMods(registry, { importModule })).toBe(1);
    expect(registered.map((mod) => mod.meta.id)).toEqual(["new"]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("warns when mod.json and the module's meta tell different stories", async () => {
    globalThis.fetch = answering([client("same", { version: "9.9.9" })]);
    const { registry } = mockRegistry();

    await loadUserMods(registry, {
      importModule: () => Promise.resolve({ default: modClass("same") }),
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("version"));
  });

  it("leaves no half-registered mod behind when its init or commands fail (real registry)", async () => {
    const twice = (name: string) => ({
      name,
      keys: ["z"],
      label: name,
      help: "x",
      context: "scene",
    });
    const initFails = new (modClass("init-fails"))() as unknown as Record<string, unknown>;
    initFails.init = () => {
      throw new Error("no #x in the page");
    };
    initFails.commands = [twice("a")];
    const clash = new (modClass("clash"))() as unknown as Record<string, unknown>;
    clash.commands = [twice("a"), twice("a")];
    globalThis.fetch = answering([client("init-fails"), client("clash"), client("good")]);
    const modules: Record<string, unknown> = {
      "/user-mods/init-fails/index.js": { default: () => initFails },
      "/user-mods/clash/index.js": { default: () => clash },
      "/user-mods/good/index.js": { default: modClass("good") },
    };
    const registry = new ModRegistry(memoryStorage());
    registry.initAll({
      frame: {} as HTMLElement,
      width: 512,
      height: 300,
      storage: memoryStorage(),
    });

    const importModule = (url: string): Promise<unknown> => Promise.resolve(modules[url]);
    expect(await loadUserMods(registry, { importModule })).toBe(1);
    expect(registry.getMods().map((mod) => mod.meta.id)).toEqual(["good"]);
    expect(registry.commands.all()).toEqual([]);
  });
});
