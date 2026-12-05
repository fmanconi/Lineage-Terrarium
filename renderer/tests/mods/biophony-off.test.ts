/**
 * Ambient Sound, the parts a listener notices: what the mute keeps, what "off" really
 * switches off, and that the noise it loops has no click at the seam.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BIOPHONY_STORAGE_KEY,
  BiophonyEngine,
  BiophonyMod,
  biophonyEngine,
  loopedNoise,
  setBiophonyActive,
  type AudioContextLike,
} from "../../src/mods/builtin/biophony";
import { MODS_STORAGE_KEY, ModRegistry, memoryStorage } from "../../src/mods/registry";
import type { ModContext } from "../../src/mods/types";

/** An audio context that logs what is asked of it; `state` is what the test sets. */
function audioContext(state = "running"): AudioContextLike & { logs: string[] } {
  const logs: string[] = [];
  const gain = (): ReturnType<AudioContextLike["createGain"]> => ({
    gain: {
      value: 1,
      setValueAtTime: () => undefined,
      linearRampToValueAtTime: () => undefined,
      exponentialRampToValueAtTime: () => undefined,
    },
    connect: () => undefined,
  });
  return {
    logs,
    state,
    sampleRate: 44100,
    currentTime: 0,
    destination: {},
    resume: async () => {
      logs.push("resume");
    },
    suspend: async () => {
      logs.push("suspend");
    },
    close: async () => {
      logs.push("close");
    },
    createGain: gain,
    createBiquadFilter: () => ({
      type: "lowpass",
      frequency: {
        value: 0,
        setValueAtTime: () => undefined,
        linearRampToValueAtTime: () => undefined,
      },
      Q: { value: 1 },
      connect: () => undefined,
    }),
    createBuffer: (_channels, length) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    },
    createBufferSource: () => ({
      buffer: null,
      loop: false,
      connect: () => undefined,
      start: () => {
        logs.push("bufferSource.start");
      },
      stop: () => undefined,
    }),
    createOscillator: () => ({
      type: "sine",
      frequency: {
        value: 0,
        setValueAtTime: () => undefined,
        exponentialRampToValueAtTime: () => undefined,
      },
      connect: () => undefined,
      start: () => undefined,
      stop: () => undefined,
    }),
  };
}

/** A deterministic stand-in for `Math.random` (a small linear congruential generator). */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** The jump over a buffer's loop seam, and the mean step between two frames inside it. */
function seam(data: Float32Array): { jump: number; typical: number } {
  let total = 0;
  for (let i = 1; i < data.length; i++) {
    total += Math.abs((data[i] ?? 0) - (data[i - 1] ?? 0));
  }
  return {
    jump: Math.abs((data[0] ?? 0) - (data[data.length - 1] ?? 0)),
    typical: total / (data.length - 1),
  };
}

const context = (storage = memoryStorage()): ModContext => ({
  frame: {} as HTMLElement,
  width: 512,
  height: 300,
  storage,
});

describe("Ambient Sound: the loops", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("the wind's and the rain's noise loop with no step to speak of at the seam", () => {
    // Without the fold the jump is the distance between two unrelated points of the noise:
    // a few times a step, in one seed in four or so; across these seeds, always somewhere.
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      vi.spyOn(Math, "random").mockImplementation(seededRandom(seed));
      const audio = audioContext();
      const sources: { buffer: { getChannelData(channel: number): Float32Array } | null }[] = [];
      const makeSource = audio.createBufferSource.bind(audio);
      audio.createBufferSource = () => {
        const source = makeSource();
        sources.push(source);
        return source;
      };
      new BiophonyEngine(audio).init();
      // The drone, then the wind (brown noise), then the rain (pink noise).
      expect(sources).toHaveLength(3);
      const [wind, rain] = sources.slice(1).map((source) => source.buffer?.getChannelData(0));
      const brown = seam(wind ?? new Float32Array());
      const pink = seam(rain ?? new Float32Array());
      expect(brown.typical).toBeGreaterThan(0);
      expect(brown.jump).toBeLessThanOrEqual(3 * brown.typical);
      expect(pink.jump).toBeLessThanOrEqual(4 * pink.typical);
      vi.restoreAllMocks();
    }
  });

  it("folds the tail onto the head so that the first frame follows the last", () => {
    // A ramp that runs on past the buffer's end: the first frame is the one after the last.
    const buffer = loopedNoise(audioContext(), 0.001, (stretch) => {
      for (let i = 0; i < stretch.length; i++) stretch[i] = i;
    });
    const out = buffer.getChannelData(0);
    expect(out).toHaveLength(44);
    expect(out[0]).toBeCloseTo((out[out.length - 1] ?? 0) + 1, 5);
  });
});

describe("Ambient Sound: off means off", () => {
  beforeEach(() => {
    setBiophonyActive(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    biophonyEngine.setMuted(false);
    biophonyEngine.setPowered(true);
  });

  it("the listener's mute survives a restart and switching the mod off and on", () => {
    const storage = memoryStorage();
    storage.setItem(BIOPHONY_STORAGE_KEY, JSON.stringify({ volume: 0.5, muted: true }));
    const mod = new BiophonyMod();
    mod.init(context(storage));
    mod.enable();
    expect(biophonyEngine.getSettings().muted).toBe(true);
    expect(JSON.parse(storage.getItem(BIOPHONY_STORAGE_KEY) ?? "{}").muted).toBe(true);

    mod.disable();
    mod.enable();
    expect(biophonyEngine.getSettings().muted).toBe(true);
    expect(JSON.parse(storage.getItem(BIOPHONY_STORAGE_KEY) ?? "{}").muted).toBe(true);
    mod.disable();
  });

  it("does not write the mods' state: an explicit off stays off", () => {
    const storage = memoryStorage();
    storage.setItem(MODS_STORAGE_KEY, JSON.stringify({ "biophony-soundscape": false }));
    const registry = new ModRegistry(storage);
    const mod = new BiophonyMod();
    registry.register(mod);
    registry.initAll(context(storage));
    expect(mod.isEnabled()).toBe(false);
    expect(JSON.parse(storage.getItem(MODS_STORAGE_KEY) ?? "{}")).toEqual({
      "biophony-soundscape": false,
    });
    // It left no other mark in the storage but its own settings.
    expect(storage.getItem("lineage_biophony_enabled_v2")).toBeNull();
  });

  it("makes no audio context until the mod is switched on, and suspends it when off", () => {
    const made: string[] = [];
    const audio = audioContext();
    // Called with `new`: a function that returns an object makes that object.
    const FakeAudioContext = function (): AudioContextLike {
      made.push("context");
      return audio;
    };
    vi.stubGlobal("window", {
      AudioContext: FakeAudioContext,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
    const engine = new BiophonyEngine();
    engine.init(memoryStorage(), true);
    expect(made).toEqual([]);

    engine.setPowered(true);
    expect(made).toEqual(["context"]);
    expect(audio.logs).toContain("bufferSource.start");

    engine.setPowered(false);
    expect(audio.logs).toContain("suspend");
    // Switched on again, the same context is used: nothing is built twice.
    engine.setPowered(true);
    expect(made).toEqual(["context"]);
    expect(audio.logs.filter((line) => line === "bufferSource.start")).toHaveLength(3);
  });

  it("does not resume a suspended context while off, and leaves no listener on the window", async () => {
    const listening = new Set<string>();
    vi.stubGlobal("window", {
      addEventListener: (type: string) => listening.add(type),
      removeEventListener: (type: string) => listening.delete(type),
    });
    const audio = audioContext("suspended");
    const engine = new BiophonyEngine(audio);
    engine.init(memoryStorage());
    expect([...listening].sort()).toEqual(["click", "keydown", "pointerdown", "touchstart"]);

    engine.setPowered(false);
    expect(listening.size).toBe(0);
    audio.logs.length = 0;
    await engine.resume();
    expect(audio.logs).not.toContain("resume");

    engine.setPowered(true);
    expect(listening.size).toBe(4);
    expect(audio.logs).toContain("resume");
    engine.setPowered(false);
  });

  it("a young animal in the scene can peep, a grown one cannot", () => {
    const peep = vi.spyOn(biophonyEngine, "triggerNestPeep").mockImplementation(() => undefined);
    vi.spyOn(Math, "random").mockReturnValue(0);
    const mod = new BiophonyMod();
    mod.enable();
    mod.update(0.1, { animals: [{ id: 1, species: 1, x: 1, y: 1, torpid: false, young: true }] });
    expect(peep).toHaveBeenCalledTimes(1);
    mod.update(0.1, { animals: [{ id: 2, species: 1, x: 1, y: 1, torpid: false }] });
    expect(peep).toHaveBeenCalledTimes(1);
    mod.disable();
  });
});
