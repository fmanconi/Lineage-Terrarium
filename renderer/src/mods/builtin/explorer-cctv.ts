/**
 * Explorer & Wildlife CCTV Mod (ADR 0024):
 *
 * Provides free manual exploration and static camera bookmarks:
 *   1. Free Roam: WASD / Arrow keys move the camera view freely, releasing it from the
 *      automatic director. The director gets it back with [R], after a few idle minutes,
 *      and at once on the map (which always shows the whole world).
 *   2. CCTV Bookmarks (4 slots):
 *      - Shift + [1..4]: Save the current world coordinates into a CCTV preset (Cam 1..4).
 *      - [1..4]: Jump to that CCTV preset position (the camera cuts there, it does not glide).
 *   3. Patrol: [T] cycles periodically between all saved CCTV bookmark positions.
 *
 * There is no dragging with the pointer: the camera is moved by keys only.
 * The camera is kept where the view stays inside the world (`within`).
 *
 * Renderer-only: zero sim/ impact.
 */
import { within } from "../../camera";
import type { StorageLike } from "../../settings";
import type { Mod, ModCommand, ModContext, ModMetadata } from "../types";

export interface CameraBookmark {
  x: number;
  y: number;
}

export const CCTV_STORAGE_KEY = "lineage_cctv_bookmarks_v1";
/** Seconds a hand-held camera may stay without a key before the director has it back. */
export const FREE_ROAM_IDLE_S = 300;
/** Seconds the patrol stays at each bookmark. */
export const PATROL_STEP_S = 18;
/** Cells a key press moves the camera. */
const PAN_STEP_CELLS = 2;

export class ExplorerCctvMod implements Mod {
  readonly meta: ModMetadata = {
    id: "explorer-cctv",
    name: "Explorer & Wildlife CCTV",
    version: "1.0.0",
    description:
      "Manual camera controls (WASD or arrows; R gives the camera back), 4 CCTV bookmarks (Shift+1..4 to save, 1..4 to visit), and a patrol through them (T).",
    defaultEnabled: true,
  };
  readonly commands: readonly ModCommand[] = [
    {
      name: "pan",
      keys: ["w", "a", "s", "d", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
      cap: "WASD",
      label: "Pan",
      help: "CCTV: move the camera by hand (arrows too)",
      group: "view",
      context: "scene",
    },
    {
      name: "visit",
      keys: ["1", "2", "3", "4"],
      cap: "1-4",
      label: "Visit",
      help: "CCTV: go to a saved place",
      group: "view",
      context: "scene",
    },
    {
      name: "save",
      keys: ["Shift+1", "Shift+2", "Shift+3", "Shift+4"],
      cap: "Sh+1-4",
      label: "Save",
      help: "CCTV: save this place under 1 to 4",
      group: "view",
      context: "scene",
    },
    {
      name: "release",
      keys: ["r"],
      label: "Release",
      help: "CCTV: give the camera back to the director",
      group: "view",
      context: "scene",
    },
    {
      name: "patrol",
      keys: ["t"],
      label: "Patrol",
      help: "CCTV: tour the saved places in turn, or stop touring",
      group: "view",
      context: "scene",
    },
  ];

  private enabled = false;
  private storage: StorageLike | null = null;
  private screenWidth = 512;
  private screenHeight = 300;
  private bookmarks = new Map<number, CameraBookmark>();
  private freeRoam = false;
  private patrolMode = false;
  private patrolTimer = 0;
  private currentPatrolIndex = 0;
  private targetPos: { x: number; y: number } | null = null;
  private currentPos: { x: number; y: number } = { x: 50, y: 50 };
  /** Seconds since the camera was last moved by hand or sent to a place. */
  private idleS = 0;
  /** The world and the view's size in cells, as the scene last said (null: not yet). */
  private world: { width: number; height: number } | null = null;
  private view: { width: number; height: number } | null = null;

  init(ctx: ModContext): void {
    this.screenWidth = ctx.width;
    this.screenHeight = ctx.height;
    this.storage = ctx.storage;
    this.loadBookmarks();
  }

  enable(): void {
    this.enabled = true;
  }

  disable(): void {
    this.enabled = false;
    this.freeRoam = false;
    this.patrolMode = false;
    this.targetPos = null;
    this.idleS = 0;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  isFreeRoam(): boolean {
    return this.freeRoam;
  }

  setFreeRoam(active: boolean): void {
    this.freeRoam = active;
    this.idleS = 0;
    if (!active) this.targetPos = null;
  }

  isPatrolMode(): boolean {
    return this.patrolMode;
  }

  setPatrolMode(active: boolean): void {
    this.patrolMode = active;
    this.patrolTimer = 0;
  }

  togglePatrolMode(): boolean {
    this.setPatrolMode(!this.patrolMode);
    return this.patrolMode;
  }

  saveBookmark(slot: number, x: number, y: number): void {
    if (slot < 1 || slot > 4) return;
    this.bookmarks.set(slot, { x, y });
    this.persistBookmarks();
  }

  getBookmark(slot: number): CameraBookmark | undefined {
    return this.bookmarks.get(slot);
  }

  getAllBookmarks(): ReadonlyMap<number, CameraBookmark> {
    return this.bookmarks;
  }

  recallBookmark(slot: number): CameraBookmark | undefined {
    const mark = this.bookmarks.get(slot);
    if (mark) {
      this.freeRoam = true;
      this.idleS = 0;
      this.targetPos = this.keep(mark.x, mark.y);
      return mark;
    }
    return undefined;
  }

  getTargetPosition(): { x: number; y: number } | null {
    return this.targetPos;
  }

  onKey(e: KeyboardEvent): boolean {
    if (!this.enabled) return false;

    // Shift + 1..4 -> save CCTV preset
    // With Shift held a digit's `key` is its symbol (`!` on most layouts): read its place.
    const shifted = /^Digit([1-4])$/.exec(e.code ?? "")?.[1] ?? e.key;
    if (e.shiftKey && ["1", "2", "3", "4"].includes(shifted)) {
      const slot = parseInt(shifted, 10);
      this.saveBookmark(slot, this.currentPos.x, this.currentPos.y);
      return true;
    }

    // 1..4 (without shift) -> recall CCTV preset
    if (!e.shiftKey && !e.ctrlKey && !e.altKey && ["1", "2", "3", "4"].includes(e.key)) {
      const slot = parseInt(e.key, 10);
      if (this.bookmarks.has(slot)) {
        this.recallBookmark(slot);
        return true;
      }
    }

    // R: the director has the camera back
    if (!e.shiftKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "r") {
      if (!this.freeRoam) return false;
      this.setFreeRoam(false);
      return true;
    }

    // T: patrol the bookmarks, or stop
    if (!e.shiftKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "t") {
      this.togglePatrolMode();
      return true;
    }

    // WASD or Arrow pan
    const step = PAN_STEP_CELLS;
    const k = e.key.toLowerCase();
    if (["w", "arrowup"].includes(k)) {
      this.moveManual(0, -step);
      return true;
    }
    if (["s", "arrowdown"].includes(k)) {
      this.moveManual(0, step);
      return true;
    }
    if (["a", "arrowleft"].includes(k)) {
      this.moveManual(-step, 0);
      return true;
    }
    if (["d", "arrowright"].includes(k)) {
      this.moveManual(step, 0);
      return true;
    }

    return false;
  }

  private moveManual(dx: number, dy: number): void {
    this.freeRoam = true;
    this.idleS = 0;
    const base = this.targetPos ?? this.currentPos;
    this.targetPos = this.keep(base.x + dx, base.y + dy);
  }

  /** A camera place, moved to the nearest from which the view stays within the world. */
  private keep(x: number, y: number): { x: number; y: number } {
    const world = this.world;
    const view = this.view;
    if (world === null || view === null) return { x, y };
    return within({ x, y }, view.width, view.height, world.width, world.height);
  }

  update(dtS: number, options: Record<string, unknown>): void {
    if (!this.enabled) return;

    if (typeof options.camX === "number" && typeof options.camY === "number") {
      this.currentPos = { x: options.camX, y: options.camY };
    }
    const { worldWidth, worldHeight, tile } = options;
    if (typeof worldWidth === "number" && typeof worldHeight === "number") {
      this.world = { width: worldWidth, height: worldHeight };
      // The view's size in cells: the screen's art pixels over the art pixels to the cell.
      if (typeof tile === "number" && tile > 0) {
        this.view = { width: this.screenWidth / tile, height: this.screenHeight / tile };
      }
    }

    if (this.freeRoam) {
      // The map shows the whole world whatever the camera is asked: nothing to hold.
      this.idleS += dtS;
      if (options.view === "map" || this.idleS >= FREE_ROAM_IDLE_S) this.setFreeRoam(false);
    }

    // Patrol logic: cycle through bookmarks every `PATROL_STEP_S` seconds
    if (this.patrolMode && this.bookmarks.size > 0) {
      this.patrolTimer += dtS;
      if (this.patrolTimer >= PATROL_STEP_S) {
        this.patrolTimer = 0;
        const slots = [...this.bookmarks.keys()].sort((a, b) => a - b);
        this.currentPatrolIndex = (this.currentPatrolIndex + 1) % slots.length;
        const nextSlot = slots[this.currentPatrolIndex];
        if (nextSlot !== undefined) {
          this.recallBookmark(nextSlot);
        }
      }
    }
  }

  private loadBookmarks(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(CCTV_STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null) {
        for (const [k, v] of Object.entries(parsed as Record<string, { x: number; y: number }>)) {
          const slot = parseInt(k, 10);
          if (slot >= 1 && slot <= 4 && typeof v?.x === "number" && typeof v?.y === "number") {
            this.bookmarks.set(slot, { x: v.x, y: v.y });
          }
        }
      }
    } catch {
      // ignore
    }
  }

  private persistBookmarks(): void {
    if (!this.storage) return;
    const obj: Record<number, CameraBookmark> = {};
    for (const [slot, bm] of this.bookmarks) {
      obj[slot] = bm;
    }
    try {
      this.storage.setItem(CCTV_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Storage full or read-only: the bookmarks last until the page is closed.
    }
  }
}
