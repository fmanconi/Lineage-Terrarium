/**
 * Event Camera (ADR 0024): an intelligent documentary camera director.
 *
 * Rather than wandering blindly or lingering for 5 minutes on an idle sleeping creature,
 * this camera actively scans the emergent simulation events and dynamically frames:
 *   - Rare mutations & new species discoveries (Score 100)
 *   - Cataclysms & environmental hazards (Score 95)
 *   - New births emerging beside mothers / egg broods (Score 85)
 *   - Territorial clashes and pack skirmishes (Score 80)
 *   - Predation and hunting pursuits (Score 82)
 *   - Courtship & mating pairs (Score 70)
 *   - Notable deaths & remains formation (Score 60)
 *
 * Displays a subtle, elegant pixel-art documentary badge describing what caught
 * the camera's attention, and dynamically modulates shot durations.
 *
 * Choosing is split in two (the director looks ahead every frame, and must not use up
 * what it only looks at): `peekEvent`/`peekNext` choose and change nothing; `commit` is
 * called when the camera really cuts to the choice, and only then the event is spent and
 * the badge lit.
 */
import { draw, measure } from "../../pixelfont";
import type { Scene, Subject } from "../../director";
import type { Mod, ModContext, ModMetadata } from "../types";

export type DramaticEventType =
  "mutation" | "disaster" | "birth" | "hunt" | "clash" | "courtship" | "death";

export interface DramaticEvent {
  id: string;
  type: DramaticEventType;
  /** The animal it is about (> 0), or <= 0 for an event known only by its place (x, y). */
  subjectId: number;
  x: number;
  y: number;
  score: number;
  label: string;
  /** Scene seconds (the mod's own clock, `update`'s) when it was recorded. */
  timestamp: number;
  durationS: number;
}

/** What the camera would go to: the animal, the event behind it (null: none, a fallback). */
export interface DramaticChoice {
  subject: Subject;
  event: DramaticEvent | null;
}

const EVENT_TTL_S = 35;
/** Two events of one kind about one animal (or one place) within this are one. */
const DEDUP_S = 5;
/** Events without an animal (clashes, courtships: their place only) closer than this are one. */
const DEDUP_CELLS = 4;
const BADGE_DISPLAY_S = 6;
const FADE_S = 0.5;
/** The most events the radar keeps; the oldest go first. */
const RADAR_MAX = 25;

// Frame and card colors matching Lineage UI
const FRAME_EDGE = 0x3e2418;
const FRAME_LIT = 0xc48c52;
const CARD = 0x241432;
const CARD_EDGE = 0x4a2a62;
const TEXT_COLOUR = 0xfaf3e1;
const SHADOW_COLOUR = 0x000000;
const SHADOW_ALPHA = 120;

export class DramaticDirectorEngine {
  private active = false;
  private readonly events: DramaticEvent[] = [];
  private activeEvent: DramaticEvent | null = null;
  private activeLabel: string | null = null;
  private labelTimer = 0;
  /** Scene seconds: what `update` was given, summed (never the wall clock). */
  private clock = 0;
  /** Makes each event's id its own. */
  private serial = 0;

  isActive(): boolean {
    return this.active;
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.events.length = 0;
      this.activeEvent = null;
      this.activeLabel = null;
      this.labelTimer = 0;
    }
  }

  /** Current active headline label to show on the documentary HUD badge, or null. */
  currentLabel(): string | null {
    return this.labelTimer > 0 ? this.activeLabel : null;
  }

  /** The events waiting on the radar (oldest first). */
  pending(): readonly DramaticEvent[] {
    return this.events;
  }

  /** Queue a dramatic event into the director's radar. */
  recordEvent(event: Omit<DramaticEvent, "timestamp">): void {
    if (!this.active) return;
    const now = this.clock;
    // Discard duplicates: the same kind about the same animal, or (events with no animal)
    // at the same place, within a few seconds.
    const dup = this.events.find(
      (e) =>
        e.type === event.type &&
        now - e.timestamp < DEDUP_S &&
        (event.subjectId > 0
          ? e.subjectId === event.subjectId
          : e.subjectId <= 0 && Math.hypot(e.x - event.x, e.y - event.y) < DEDUP_CELLS),
    );
    if (dup !== undefined) return;

    this.events.push({ ...event, timestamp: now });
    // Keep radar pruned to the newest events
    if (this.events.length > RADAR_MAX) {
      this.events.splice(0, this.events.length - RADAR_MAX);
    }
  }

  /** Register a newly born creature (and flag if it carries rare gene mutations). */
  recordBirth(
    id: number,
    parentId: number | undefined,
    slots = 0,
    species = 0,
    x = 0,
    y = 0,
  ): void {
    if (slots > 0) {
      this.recordEvent({
        id: `mut-${id}-${this.serial++}`,
        type: "mutation",
        subjectId: id,
        x,
        y,
        score: 100,
        label: species > 0 ? "New Inherited Mutation" : "New Rare Mutation",
        durationS: 45,
      });
    } else {
      this.recordEvent({
        id: `birth-${id}-${this.serial++}`,
        type: "birth",
        subjectId: id,
        x,
        y,
        score: 85,
        label: parentId !== undefined ? "New Birth" : "New Creature",
        durationS: 38,
      });
    }
  }

  /**
   * Register a territorial clash or pack skirmish. Ids of 0 (the layer does not name them)
   * leave it known by its place, (x, y): the camera goes to the animal nearest to it.
   */
  recordClash(idA: number, idB: number, x: number, y: number): void {
    this.recordEvent({
      id: `clash-${idA}-${idB}-${this.serial++}`,
      type: "clash",
      subjectId: idA,
      x,
      y,
      score: 80,
      label: "Pack Clash",
      durationS: 40,
    });
  }

  /** Register courtship / mating pair (ids of 0: known by their place, as `recordClash`). */
  recordCourtship(idA: number, idB: number, x: number, y: number): void {
    this.recordEvent({
      id: `court-${idA}-${idB}-${this.serial++}`,
      type: "courtship",
      subjectId: idA,
      x,
      y,
      score: 70,
      label: "Courtship",
      durationS: 35,
    });
  }

  /** Register a predation pursuit. */
  recordHunt(hunterId: number, preyId: number, x: number, y: number): void {
    this.recordEvent({
      id: `hunt-${hunterId}-${preyId}-${this.serial++}`,
      type: "hunt",
      subjectId: hunterId,
      x,
      y,
      score: 82,
      label: "Hunt and Predation",
      durationS: 38,
    });
  }

  /**
   * Register an animal death. A kill is the killer's (it is alive, the camera can go to
   * it). Any other death is known by its place: the one who died is gone from the scene,
   * so the camera goes to the animal nearest to where it fell; without a place, it is
   * not registered.
   */
  recordDeath(id: number, cause: string, killerId?: number, x?: number, y?: number): void {
    if (cause === "killed" && killerId !== undefined) {
      this.recordEvent({
        id: `kill-${id}-${this.serial++}`,
        type: "hunt",
        subjectId: killerId,
        x: x ?? 0,
        y: y ?? 0,
        score: 82,
        label: "Successful Kill",
        durationS: 35,
      });
    } else if (x !== undefined && y !== undefined) {
      this.recordEvent({
        id: `death-${id}-${this.serial++}`,
        type: "death",
        subjectId: -1,
        x,
        y,
        score: 60,
        label: cause === "starved" ? "End of Life: Starvation" : "End of Life: Natural Causes",
        durationS: 32,
      });
    }
  }

  /** Register a natural cataclysm (volcano, meteor, fire). */
  recordDisaster(kind: string, x: number, y: number): void {
    const label =
      kind === "volcano"
        ? "Volcanic Eruption"
        : kind === "crater"
          ? "Meteorite Impact"
          : kind === "earthquake"
            ? "Seismic Fault"
            : "Lightning and Fire";
    this.recordEvent({
      id: `disaster-${kind}-${this.serial++}`,
      type: "disaster",
      subjectId: -1,
      x,
      y,
      score: 95,
      label,
      durationS: 48,
    });
  }

  /**
   * The animal an event leads to now: its own, if it is in the scene; for an event known
   * by its place, the nearest one there (never `without`). Null if there is none.
   */
  private subjectOf(event: DramaticEvent, scene: Scene, without: number | null): Subject | null {
    if (event.subjectId > 0) {
      if (event.subjectId === without) return null;
      return scene.subjects.find((s) => s.id === event.subjectId) ?? null;
    }
    let subject: Subject | null = null;
    let bestDist = Infinity;
    for (const s of scene.subjects) {
      if (s.id === without) continue;
      const d = Math.hypot(s.x - event.x, s.y - event.y);
      if (d < bestDist) {
        bestDist = d;
        subject = s;
      }
    }
    return subject;
  }

  /**
   * The best event the camera can go to now, if any: the highest score (a little jitter
   * to vary among equals, drawn once for each event) among those whose animal is in the
   * scene or can be found by place. Changes nothing: `commit` it when the camera cuts.
   */
  peekEvent(scene: Scene, without: number | null, random: () => number): DramaticChoice | null {
    if (!this.active) return null;
    this.prune(this.clock);
    const ranked = this.events.map((event) => ({
      event,
      rank: event.score + (random() * 5 - 2.5),
    }));
    ranked.sort((a, b) => b.rank - a.rank);
    for (const { event } of ranked) {
      const subject = this.subjectOf(event, scene, without);
      if (subject !== null) return { subject, event };
    }
    return null;
  }

  /**
   * What the camera would go to: the best event, else (the fallback) a lively animal, with
   * narrative continuity (a neighbour or the same species as the one it leaves). Changes
   * nothing: `commit` it when the camera cuts.
   */
  peekNext(scene: Scene, without: number | null, random: () => number): DramaticChoice | null {
    const event = this.peekEvent(scene, without, random);
    if (event !== null) return event;
    if (!this.active) return null;

    const candidates = scene.subjects.filter((s) => s.id !== without);
    if (candidates.length === 0) return null;

    // Prefer active (non-torpid) creatures with narrative continuity (neighbors / same species)
    const activeCandidates = candidates.filter((s) => !s.torpid);
    let pool = activeCandidates.length > 0 ? activeCandidates : candidates;
    const prev = without !== null ? scene.subjects.find((s) => s.id === without) : null;
    if (prev && activeCandidates.length > 1) {
      const near = activeCandidates.filter(
        (s) => Math.hypot(s.x - prev.x, s.y - prev.y) <= 8 || s.species === prev.species,
      );
      if (near.length > 0) pool = near;
    }
    const subject = pool[Math.floor(random() * pool.length)];
    return subject === undefined ? null : { subject, event: null };
  }

  /**
   * The camera goes to `choice`: its event is spent (it is not offered again), the badge
   * names it, and `currentFollowTime` reads it. With no event, the badge shows the species
   * for a moment.
   */
  commit(choice: DramaticChoice): void {
    if (!this.active) return;
    const { subject, event } = choice;
    if (event !== null) {
      this.activeEvent = event;
      this.activeLabel = event.label;
      this.labelTimer = BADGE_DISPLAY_S;
      const idx = this.events.indexOf(event);
      if (idx >= 0) this.events.splice(idx, 1);
    } else {
      this.activeEvent = null;
      this.activeLabel = subject.species > 0 ? `Wildlife Watch #${subject.species}` : null;
      this.labelTimer = subject.species > 0 ? 3.5 : 0;
    }
  }

  /** Choose the next subject based on dramatic scoring, and go to it (`peekNext` + `commit`). */
  chooseNext(scene: Scene, without: number | null, random: () => number): Subject | null {
    const choice = this.peekNext(scene, without, random);
    if (choice === null) return null;
    this.commit(choice);
    return choice.subject;
  }

  /** Returns an urgent event (score >= 85) if one is waiting and differs from the current shot. */
  peekUrgent(scene: Scene, currentSubjectId: number | null): DramaticEvent | null {
    if (!this.active) return null;
    this.prune(this.clock);
    const urgent = this.events.find((e) => {
      if (e.score < 85) return false;
      if (e.subjectId === currentSubjectId) return false;
      if (e.subjectId > 0) return scene.subjects.some((s) => s.id === e.subjectId);
      return scene.subjects.length > 0;
    });
    return urgent ?? null;
  }

  /** Determine dynamic follow time for the chosen shot. */
  currentFollowTime(subject: Subject | null, random: () => number): number {
    if (!this.active) return 300;
    if (this.activeEvent !== null) {
      return this.activeEvent.durationS + (random() * 6 - 3);
    }
    if (subject?.torpid) {
      return 12 + random() * 4; // Short stay on sleeping animals (12-16s)
    }
    // Dynamic normal shot: 30 to 45 seconds (extended documentary pacing)
    return 30 + random() * 15;
  }

  update(dtS: number): void {
    this.clock += dtS;
    if (this.labelTimer > 0) {
      this.labelTimer = Math.max(0, this.labelTimer - dtS);
    }
  }

  private prune(now: number): void {
    for (let i = this.events.length - 1; i >= 0; i--) {
      const event = this.events[i];
      if (event !== undefined && now - event.timestamp > EVENT_TTL_S) {
        this.events.splice(i, 1);
      }
    }
  }
}

export const dramaticDirector = new DramaticDirectorEngine();

export function isDramaticDirectorActive(): boolean {
  return dramaticDirector.isActive();
}

export function setDramaticDirectorActive(active: boolean): void {
  dramaticDirector.setActive(active);
}

/**
 * Pixel-art documentary HUD toast badge rendered when a dramatic event is followed.
 */
export class DramaticBadge {
  readonly element = document.createElement("canvas");
  private paintedText: string | null = null;
  private alpha = 0;

  constructor(
    private readonly screenWidth: number,
    private readonly screenHeight: number,
  ) {
    const style = this.element.style;
    style.position = "absolute";
    style.imageRendering = "pixelated";
    style.pointerEvents = "none";
    style.display = "none";
    style.zIndex = "15";
    this.element.dataset.testid = "dramatic-badge";
  }

  /** Gone at once (the mod is off: nothing would update it to fade away). */
  hide(): void {
    this.alpha = 0;
    this.paintedText = null;
    this.element.style.display = "none";
  }

  update(dtS: number): void {
    const label = dramaticDirector.currentLabel();
    const shouldShow = dramaticDirector.isActive() && label !== null;

    if (shouldShow) {
      this.alpha = Math.min(1, this.alpha + dtS / FADE_S);
    } else {
      this.alpha = Math.max(0, this.alpha - dtS / FADE_S);
    }

    if (this.alpha <= 0) {
      this.element.style.display = "none";
      return;
    }

    if (label !== null && label !== this.paintedText) {
      this.paint(label);
    }

    this.element.style.opacity = this.alpha.toFixed(2);
    this.element.style.display = "block";
  }

  private paint(text: string): void {
    this.paintedText = text;
    const textW = measure(text);
    const padX = 7;
    const padY = 4;
    const width = textW + padX * 2 + 2; // +2 for shadow
    const height = 15;

    this.element.width = width;
    this.element.height = height;

    const share = (v: number, total: number): string => `${(100 * v) / total}%`;
    this.element.style.width = share(width, this.screenWidth);
    this.element.style.height = share(height, this.screenHeight);

    // Center horizontally near top of screen
    const left = Math.round((this.screenWidth - width) / 2);
    const top = 6;
    this.element.style.left = share(left, this.screenWidth);
    this.element.style.top = share(top, this.screenHeight);

    const rgba = new Uint8ClampedArray(width * height * 4);
    const put = (x: number, y: number, colour: number, a = 255): void => {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const at = 4 * (y * width + x);
      rgba[at] = (colour >> 16) & 255;
      rgba[at + 1] = (colour >> 8) & 255;
      rgba[at + 2] = colour & 255;
      rgba[at + 3] = a;
    };

    const cardW = width - 1;
    const cardH = height - 1;

    // Soft drop shadow
    for (let y = 1; y < height; y++) {
      for (let x = 1; x < width; x++) {
        put(x, y, SHADOW_COLOUR, SHADOW_ALPHA);
      }
    }

    // Outer frame & card background
    for (let y = 0; y < cardH; y++) {
      for (let x = 0; x < cardW; x++) {
        const ring = Math.min(x, y, cardW - 1 - x, cardH - 1 - y);
        if (ring === 0) put(x, y, FRAME_EDGE);
        else if (ring === 1) put(x, y, y === 1 ? FRAME_LIT : CARD_EDGE);
        else put(x, y, CARD);
      }
    }

    // Pixel art text
    draw(text, padX, padY, (px, py) => put(px, py, TEXT_COLOUR));

    const ctx = this.element.getContext("2d");
    if (ctx) {
      ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
    }
  }
}

export class DramaticDirectorMod implements Mod {
  readonly meta: ModMetadata = {
    id: "dramatic-director",
    name: "Event Camera",
    version: "1.0.0",
    description:
      "The camera goes to births, hunts, face-offs, deaths and rare genes as they happen.",
    defaultEnabled: true,
  };

  private badge: DramaticBadge | null = null;

  init(ctx: ModContext): void {
    // The desktop miniature (`?pip`) shows the scene alone: no badge there.
    const miniature =
      typeof location !== "undefined" && new URLSearchParams(location.search).has("pip");
    if (typeof document !== "undefined" && !miniature) {
      this.badge = new DramaticBadge(ctx.width, ctx.height);
      ctx.frame?.appendChild?.(this.badge.element);
    }
  }

  enable(): void {
    setDramaticDirectorActive(true);
  }

  disable(): void {
    setDramaticDirectorActive(false);
    // Nothing updates the badge once the mod is off: it would stay where it was.
    this.badge?.hide();
  }

  isEnabled(): boolean {
    return isDramaticDirectorActive();
  }

  update(dtS: number): void {
    dramaticDirector.update(dtS);
    this.badge?.update(dtS);
  }
}
