import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Scene, Subject } from "../../src/director";
import {
  DramaticDirectorEngine,
  DramaticDirectorMod,
  dramaticDirector,
  isDramaticDirectorActive,
  setDramaticDirectorActive,
} from "../../src/mods/builtin/dramatic-director";
import { MODS_STORAGE_KEY, ModRegistry, memoryStorage } from "../../src/mods/registry";
import type { ModContext } from "../../src/mods/types";
import { fakeCanvas } from "../support/canvas";

const mockSubject = (id: number, x = 10, y = 10, torpid = false, species = 1): Subject => ({
  id,
  x,
  y,
  torpid,
  species,
});

const mockScene = (subjects: Subject[]): Scene => ({
  width: 100,
  height: 100,
  isLand: () => true,
  subjects,
  ready: true,
});

describe("DramaticDirectorMod", () => {
  let frame: HTMLElement;
  let children: { dataset?: { testid?: string } }[];
  let ctx: ModContext;

  beforeEach(() => {
    fakeCanvas();
    children = [];
    frame = {
      appendChild: (el: { dataset?: { testid?: string } }) => children.push(el),
      querySelector: (selector: string) =>
        children.find((c) => selector.includes(c.dataset?.testid ?? "")) ?? null,
    } as unknown as HTMLElement;
    ctx = {
      frame,
      width: 512,
      height: 300,
      storage: memoryStorage(),
    };
  });

  afterEach(() => {
    setDramaticDirectorActive(false);
  });

  it("declares metadata correctly with defaultEnabled=true", () => {
    const mod = new DramaticDirectorMod();
    expect(mod.meta.id).toBe("dramatic-director");
    expect(mod.meta.name).toBe("Event Camera");
    expect(mod.meta.version).toBe("1.0.0");
    expect(mod.meta.defaultEnabled).toBe(true);
  });

  it("switches active state via enable/disable", () => {
    const mod = new DramaticDirectorMod();
    expect(isDramaticDirectorActive()).toBe(false);
    mod.enable();
    expect(isDramaticDirectorActive()).toBe(true);
    expect(mod.isEnabled()).toBe(true);
    mod.disable();
    expect(isDramaticDirectorActive()).toBe(false);
    expect(mod.isEnabled()).toBe(false);
  });

  it("persists toggle state in ModRegistry", () => {
    const storage = memoryStorage();
    const registry = new ModRegistry(storage);
    const mod = new DramaticDirectorMod();
    registry.register(mod);
    registry.initAll(ctx);

    expect(isDramaticDirectorActive()).toBe(true);
    expect(registry.isModEnabled("dramatic-director")).toBe(true);

    expect(registry.toggleMod("dramatic-director")).toBe(false);
    expect(isDramaticDirectorActive()).toBe(false);
    expect(JSON.parse(storage.getItem(MODS_STORAGE_KEY) ?? "{}")).toEqual({
      "dramatic-director": false,
    });
  });

  it("appends badge to frame during init and updates it", () => {
    const mod = new DramaticDirectorMod();
    mod.init(ctx);
    const badge = frame.querySelector('[data-testid="dramatic-badge"]');
    expect(badge).not.toBeNull();

    mod.enable();
    dramaticDirector.recordBirth(42, undefined, 0, 1);
    const scene = mockScene([mockSubject(42)]);
    dramaticDirector.chooseNext(scene, null, () => 0.5);

    expect(dramaticDirector.currentLabel()).toBe("New Creature");
    mod.update(0.1);
    expect((badge as HTMLElement).style.display).toBe("block");
  });
});

describe("DramaticDirectorEngine", () => {
  let engine: DramaticDirectorEngine;

  beforeEach(() => {
    engine = new DramaticDirectorEngine();
    engine.setActive(true);
  });

  afterEach(() => {
    engine.setActive(false);
  });

  it("prioritizes rare mutations (score 100) over normal births (score 85)", () => {
    engine.recordBirth(10, 1, 0, 1); // standard birth (score 85)
    engine.recordBirth(20, 2, 2, 1); // mutation (score 100)

    const scene = mockScene([mockSubject(10), mockSubject(20)]);
    const chosen = engine.chooseNext(scene, null, () => 0.5);

    expect(chosen).not.toBeNull();
    expect(chosen?.id).toBe(20);
    expect(engine.currentLabel()).toContain("Mutation");
  });

  it("prioritizes disasters (score 95) over hunts (score 82)", () => {
    engine.recordHunt(5, 6, 20, 20); // score 82
    engine.recordDisaster("volcano", 100, 100); // score 95

    const scene = mockScene([mockSubject(5), mockSubject(50, 95, 95)]);
    const chosen = engine.chooseNext(scene, null, () => 0.5);

    expect(chosen).not.toBeNull();
    expect(chosen?.id).toBe(50); // nearest creature to the volcano (100, 100)
    expect(engine.currentLabel()).toBe("Volcanic Eruption");
  });

  it("records and chooses clashes and courtships by name", () => {
    engine.recordCourtship(7, 8, 30, 30);
    const scene = mockScene([mockSubject(7, 30, 30), mockSubject(8, 31, 30)]);
    const chosen = engine.chooseNext(scene, null, () => 0.5);

    expect(chosen?.id).toBe(7);
    expect(engine.currentLabel()).toBe("Courtship");
  });

  it("records the layer's clashes and courtships, which have no ids, by their place", () => {
    // `layer.ts` passes 0, 0 for the animals: the camera goes to the one nearest the place.
    engine.recordCourtship(0, 0, 30, 30);
    const scene = mockScene([mockSubject(7, 80, 80), mockSubject(8, 31, 30), mockSubject(9, 5, 5)]);
    expect(engine.chooseNext(scene, null, () => 0.5)?.id).toBe(8);
    expect(engine.currentLabel()).toBe("Courtship");

    // Two clashes at once in two places are two events; at one place, one.
    engine.recordClash(0, 0, 10, 10);
    engine.recordClash(0, 0, 11, 10);
    engine.recordClash(0, 0, 90, 90);
    expect(engine.pending().map((e) => [e.x, e.y])).toEqual([
      [10, 10],
      [90, 90],
    ]);
  });

  it("goes to where an animal died, as the dead are gone from the scene", () => {
    engine.recordDeath(3, "starved", undefined, 50, 50);
    const scene = mockScene([mockSubject(1, 10, 10), mockSubject(2, 52, 50)]);
    const chosen = engine.chooseNext(scene, null, () => 0.5);
    expect(chosen?.id).toBe(2);
    expect(engine.currentLabel()).toBe("End of Life: Starvation");
    // A death with no place cannot be shown: it is not registered.
    engine.recordDeath(4, "old_age");
    expect(engine.pending()).toHaveLength(0);
  });

  it("a kill is the killer's, wherever it fell", () => {
    engine.recordDeath(3, "killed", 2);
    const scene = mockScene([mockSubject(1), mockSubject(2, 80, 80)]);
    expect(engine.chooseNext(scene, null, () => 0.5)?.id).toBe(2);
    expect(engine.currentLabel()).toBe("Successful Kill");
  });

  it("peeks without spending: nothing is used up or lit until it commits", () => {
    engine.recordBirth(10, 1, 0, 1);
    const scene = mockScene([mockSubject(10), mockSubject(11)]);
    const choice = engine.peekNext(scene, null, () => 0.5);
    expect(choice?.subject.id).toBe(10);
    expect(choice?.event?.type).toBe("birth");
    expect(engine.peekNext(scene, null, () => 0.5)?.subject.id).toBe(10);
    expect(engine.pending()).toHaveLength(1);
    expect(engine.currentLabel()).toBeNull();

    if (choice !== null) engine.commit(choice);
    expect(engine.pending()).toHaveLength(0);
    expect(engine.currentLabel()).toBe("New Birth");
  });

  it("ranks by score with one draw of jitter for each event, however it sorts", () => {
    engine.recordBirth(10, 1, 0, 1);
    engine.recordBirth(20, 2, 2, 1);
    engine.recordHunt(30, 31, 5, 5);
    const scene = mockScene([mockSubject(10), mockSubject(20), mockSubject(30)]);
    // The jitter at its extremes, on each event in turn: a 100 still beats an 85 and an 82.
    const jitter = [0, 0.999, 0.5];
    for (let shift = 0; shift < jitter.length; shift++) {
      let draws = 0;
      const choice = engine.peekEvent(
        scene,
        null,
        () => jitter[(draws++ + shift) % jitter.length] ?? 0,
      );
      expect(choice?.subject.id).toBe(20);
      expect(draws).toBe(3);
    }
  });

  it("times events by the scene's seconds, not the wall clock", () => {
    engine.recordBirth(10, 1, 0, 1);
    const scene = mockScene([mockSubject(10)]);
    engine.update(34);
    expect(engine.peekEvent(scene, null, () => 0.5)).not.toBeNull();
    engine.update(2);
    expect(engine.peekEvent(scene, null, () => 0.5)).toBeNull();
    // The same kind about one animal within 5 s of scene time is one event.
    engine.recordBirth(11, 1, 0, 1);
    engine.recordBirth(11, 1, 0, 1);
    expect(engine.pending()).toHaveLength(1);
    engine.update(6);
    engine.recordBirth(11, 1, 0, 1);
    expect(engine.pending()).toHaveLength(2);
  });

  it("identifies urgent pending events with peekUrgent", () => {
    const scene = mockScene([mockSubject(1), mockSubject(2)]);
    expect(engine.peekUrgent(scene, 1)).toBeNull();

    // Normal death score 60 is not urgent (< 85)
    engine.recordDeath(2, "age");
    expect(engine.peekUrgent(scene, 1)).toBeNull();

    // Rare mutation score 100 is urgent
    engine.recordBirth(2, 1, 1, 1);
    const urgent = engine.peekUrgent(scene, 1);
    expect(urgent).not.toBeNull();
    expect(urgent?.type).toBe("mutation");
    expect(urgent?.subjectId).toBe(2);

    // If currently following subject 2, it is not urgent for switching
    expect(engine.peekUrgent(scene, 2)).toBeNull();
  });

  it("shortens follow time on torpid (sleeping) subjects", () => {
    const active = mockSubject(1, 0, 0, false);
    const torpid = mockSubject(2, 0, 0, true);

    const timeActive = engine.currentFollowTime(active, () => 0.5);
    const timeTorpid = engine.currentFollowTime(torpid, () => 0.5);

    expect(timeTorpid).toBeLessThan(timeActive);
    expect(timeTorpid).toBeLessThanOrEqual(16);
  });

  it("falls back to active lively creatures when no events are queued", () => {
    const sleeping = mockSubject(1, 0, 0, true);
    const active = mockSubject(2, 0, 0, false);
    const scene = mockScene([sleeping, active]);

    const chosen = engine.chooseNext(scene, null, () => 0);
    expect(chosen?.id).toBe(2);
  });
});
