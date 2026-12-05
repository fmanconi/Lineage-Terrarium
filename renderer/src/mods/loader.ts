/**
 * The user's mods (`mods/README.md`): after the built-in mods, the scene asks the server
 * which mods sit in `mods/` (`GET /api/mods`), imports each client mod's entry module at
 * run time and registers what it exports. From then on it is a mod like the others.
 *
 * Nothing here may stop the scene: with no server (the demo's pages, `vite dev`, offline),
 * a list that is not JSON, a mod that fails to load or one that never loads (each step has
 * a time limit), the scene goes on without it.
 */
import { commandProblem, idProblem, type ModRegistry } from "./registry";
import { MOD_API_VERSION, type Mod } from "./types";

export const USER_MODS_PATH = "/api/mods";

/** How long the list or one module may take before the loader gives up on it. */
export const LOAD_TIMEOUT_MS = 10_000;

/** One entry of `/api/mods`: a mod's `mod.json`, its kind, and a client mod's entry URL. */
export interface UserModInfo {
  id: string;
  kind: "client" | "sim";
  /** The URL of a client mod's ES module (`/user-mods/<id>/<entry>`). */
  entry?: string;
  /** `false` keeps the mod out of the scene entirely. */
  enabled?: boolean;
  /** The protocol version the mod was written for (`MOD_API_VERSION`); left out: this one. */
  api?: number;
  /** What `mod.json` says of the mod; the module's `meta` is what the scene uses. */
  name?: string;
  version?: string;
  defaultEnabled?: boolean;
}

export interface LoaderOptions {
  fetch?: typeof globalThis.fetch;
  /** Imports a module by URL; tests hand in their own. */
  importModule?: (url: string) => Promise<unknown>;
  /** Called after each mod is registered (the scene mounts its layers then). */
  onRegistered?: (mod: Mod) => void;
  /** The time limit of the list and of each import, in milliseconds. */
  timeoutMs?: number;
}

const importByUrl = (url: string): Promise<unknown> => import(/* @vite-ignore */ url);

function isUserModInfo(value: unknown): value is UserModInfo {
  if (typeof value !== "object" || value === null) return false;
  const info = value as Record<string, unknown>;
  return typeof info.id === "string" && (info.kind === "client" || info.kind === "sim");
}

const isText = (value: unknown): value is string => typeof value === "string";

/** A Pixi container as far as the scene uses it: it holds children and can be taken off. */
function isLayer(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const layer = value as Record<string, unknown>;
  return typeof layer.addChild === "function" && typeof layer.removeFromParent === "function";
}

/**
 * Why `value` is not a mod the scene can run, or `null`. Everything the menu, the keys, the
 * registry and the layers read is checked here, so that none of them meets a surprise.
 */
export function modProblem(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return "its entry does not export a mod";
  const mod = value as Record<string, unknown>;
  const meta = mod.meta as Record<string, unknown> | undefined;
  if (typeof meta !== "object" || meta === null) return "it has no meta";
  const bad = idProblem(meta.id);
  if (bad !== null) return bad;
  for (const field of ["name", "version", "description"]) {
    if (!isText(meta[field])) return `its meta.${field} is not a text`;
  }
  if (meta.author !== undefined && !isText(meta.author)) return "its meta.author is not a text";
  if (typeof meta.defaultEnabled !== "boolean") return "its meta.defaultEnabled is not a boolean";
  for (const name of ["init", "enable", "disable", "isEnabled"]) {
    if (typeof mod[name] !== "function") return `it has no ${name}()`;
  }
  for (const name of ["update", "onKey", "onPointer", "dispose"]) {
    if (mod[name] !== undefined && typeof mod[name] !== "function") {
      return `its ${name} is not a function`;
    }
  }
  if (mod.commands !== undefined) {
    if (!Array.isArray(mod.commands)) return "its commands are not a list";
    for (const command of mod.commands) {
      const why = commandProblem(command);
      if (why !== null) return `a command is refused, ${why}`;
    }
  }
  if (mod.layers !== undefined) {
    if (typeof mod.layers !== "object" || mod.layers === null)
      return "its layers are not an object";
    const layers = mod.layers as Record<string, unknown>;
    for (const name of ["ground", "over", "screen"]) {
      if (layers[name] !== undefined && !isLayer(layers[name])) {
        return `its layers.${name} is not a Pixi container (take the classes from ctx.pixi)`;
      }
    }
  }
  return null;
}

/** The mod a module exports: its default (or `Mod`) export, a class or a factory. */
function instantiate(module: unknown): unknown {
  if (typeof module !== "object" || module === null) return null;
  const exports = module as Record<string, unknown>;
  const made = exports.default ?? exports.Mod;
  if (typeof made !== "function") return made;
  // Classes and plain functions have a prototype and are constructed; arrow factories are
  // called.
  const maker = made as (new () => unknown) & (() => unknown);
  return typeof maker.prototype === "object" ? new maker() : maker();
}

/** `promise`, or a rejection once `ms` have passed (the promise is then left to itself). */
function within<T>(promise: Promise<T>, ms: number, what: string, abort?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      abort?.();
      reject(new Error(`${what} took more than ${ms} ms`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** Where `mod.json` and the module's `meta` disagree (the module's is what the scene uses). */
function divergences(info: UserModInfo, mod: Mod): string[] {
  const found: string[] = [];
  for (const field of ["name", "version", "defaultEnabled"] as const) {
    if (info[field] !== undefined && info[field] !== mod.meta[field]) found.push(field);
  }
  return found;
}

/** Load and register the client mods the server lists; returns how many were registered. */
export async function loadUserMods(
  registry: ModRegistry,
  options: LoaderOptions = {},
): Promise<number> {
  const fetchList = options.fetch ?? globalThis.fetch;
  const importModule = options.importModule ?? importByUrl;
  const timeoutMs = options.timeoutMs ?? LOAD_TIMEOUT_MS;
  let listed: unknown;
  try {
    const controller = new AbortController();
    listed = await within(
      (async () => {
        const response = await fetchList(USER_MODS_PATH, { signal: controller.signal });
        return response.ok ? ((await response.json()) as unknown) : null;
      })(),
      timeoutMs,
      "the list of mods",
      () => controller.abort(),
    );
  } catch {
    // No server behind the page, or it does not answer: there are no user mods to load.
    return 0;
  }
  if (!Array.isArray(listed)) return 0;
  let registered = 0;
  for (const info of listed) {
    if (!isUserModInfo(info) || info.kind !== "client" || info.enabled === false) continue;
    if (typeof info.entry !== "string") continue;
    try {
      if (info.api !== undefined && info.api !== MOD_API_VERSION) {
        throw new Error(
          `it is for mod API ${String(info.api)}, this scene speaks ${MOD_API_VERSION}`,
        );
      }
      const mod = instantiate(await within(importModule(info.entry), timeoutMs, "its import"));
      const problem = modProblem(mod);
      if (problem !== null) throw new Error(problem);
      const checked = mod as Mod;
      if (checked.meta.id !== info.id) {
        throw new Error(`its meta.id "${checked.meta.id}" is not its mod.json's id`);
      }
      const apart = divergences(info, checked);
      if (apart.length > 0) {
        console.warn(
          `User mod "${info.id}": mod.json and the module differ in ${apart.join(", ")}`,
        );
      }
      registry.register(checked);
      registered += 1;
      try {
        options.onRegistered?.(checked);
      } catch (error) {
        console.warn(`User mod "${info.id}": mounting its layers failed:`, error);
      }
    } catch (error) {
      console.warn(`User mod "${info.id}" was not loaded:`, error);
    }
  }
  return registered;
}
