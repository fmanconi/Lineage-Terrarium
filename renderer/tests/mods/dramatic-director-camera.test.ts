/**
 * The Event Camera as the scene uses it: the director's look-ahead must not spend what it
 * only looks at, and the badge must go with the mod.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DIP_IN_S,
  DIP_OUT_S,
  Director,
  WAIT_MAX_S,
  type Scene,
  type Subject,
} from "../../src/director";
import {
  DramaticDirectorMod,
  dramaticDirector,
  setDramaticDirectorActive,
} from "../../src/mods/builtin/dramatic-director";
import { memoryStorage } from "../../src/mods/registry";
import type { ModContext } from "../../src/mods/types";
import { mulberry32 } from "../../src/rng";
import { fakeCanvas } from "../support/canvas";

const SIZES = {
  map: { width: 256, height: 150 },
  middle: { width: 64, height: 37.5 },
  local: { width: 16, height: 9.375 },
};
const FRAME_S = 1 / 30;

const subject = (id: number, x: number, y: number): Subject => ({
  id,
  x,
  y,
  torpid: false,
  species: 1,
});

const sceneOf = (subjects: Subject[]): Scene => ({
  width: 256,
  height: 150,
  isLand: () => true,
  subjects,
  ready: true,
});

const herd = (): Subject[] =>
  Array.from({ length: 12 }, (_, i) => subject(100 + i, 20 + i * 10, 20 + (i % 4) * 20));

function run(director: Director, scene: Scene, seconds: number): void {
  for (let t = 0; t < seconds; t += FRAME_S) director.update(FRAME_S, scene);
}

/** Long enough for two presses of the view button: map to middle to local, painted. */
const TO_LOCAL_S = DIP_OUT_S * 2 + WAIT_MAX_S + DIP_IN_S + 0.5;

describe("the Event Camera and the director's look-ahead", () => {
  beforeEach(() => {
    setDramaticDirectorActive(true);
  });

  afterEach(() => {
    setDramaticDirectorActive(false);
  });

  it("looking ahead every frame does not spend the events nor light the badge", () => {
    const scene = sceneOf(herd());
    dramaticDirector.recordBirth(105, 1, 0, 1);
    const director = new Director(SIZES, mulberry32(3));
    director.looksAhead = true;
    // Seconds of looking ahead on the map (it used to choose, and spend, at every frame).
    run(director, scene, 5);
    expect(dramaticDirector.pending().map((e) => e.subjectId)).toEqual([105]);
    expect(dramaticDirector.currentLabel()).toBeNull();

    // The camera goes to the local view: now the event is spent and the badge names it.
    director.press();
    director.press();
    run(director, scene, TO_LOCAL_S);
    expect(director.update(0, scene)).toMatchObject({ view: "local", subject: 105 });
    expect(dramaticDirector.pending()).toHaveLength(0);
    expect(dramaticDirector.currentLabel()).toBe("New Birth");
  });

  it("uses the animal chosen ahead when no event is waiting, and names it", () => {
    const scene = sceneOf(herd());
    const director = new Director(SIZES, mulberry32(7));
    director.looksAhead = true;
    run(director, scene, 0.1);
    const upcoming = director.upcoming;
    expect(upcoming).not.toBeNull();
    const chosen = scene.subjects.find((s) => s.x === upcoming?.x && s.y === upcoming.y);
    director.press();
    director.press();
    run(director, scene, TO_LOCAL_S);
    expect(director.update(0, scene).subject).toBe(chosen?.id);
    expect(dramaticDirector.currentLabel()).toBe("Wildlife Watch #1");
  });
});

describe("the Event Camera's badge", () => {
  afterEach(() => {
    setDramaticDirectorActive(false);
    vi.unstubAllGlobals();
  });

  const setup = (): { children: unknown[]; ctx: ModContext } => {
    fakeCanvas();
    const children: unknown[] = [];
    const frame = { appendChild: (el: unknown) => children.push(el) } as unknown as HTMLElement;
    return { children, ctx: { frame, width: 512, height: 300, storage: memoryStorage() } };
  };

  it("goes at once when the mod is switched off, with nothing to fade it", () => {
    const { children, ctx } = setup();
    const mod = new DramaticDirectorMod();
    mod.init(ctx);
    mod.enable();
    dramaticDirector.recordBirth(42, undefined, 0, 1);
    dramaticDirector.chooseNext(sceneOf([subject(42, 10, 10)]), null, () => 0.5);
    mod.update(0.6);
    const badge = children[0] as HTMLElement;
    expect(badge.style.display).toBe("block");

    mod.disable();
    expect(badge.style.display).toBe("none");
  });

  it("is not in the desktop miniature, which shows the scene alone", () => {
    vi.stubGlobal("location", { search: "?pip" });
    const { children, ctx } = setup();
    new DramaticDirectorMod().init(ctx);
    expect(children).toHaveLength(0);
  });
});
