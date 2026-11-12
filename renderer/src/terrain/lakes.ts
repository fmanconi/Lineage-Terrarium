/**
 * Fresh water on the land (needs, ADR 0026): the sim's lakes and springs, drawn as water.
 *
 * The painters know one kind of water, the sea: whatever lies below `seaLevel` (and, cell
 * by cell, whatever is covered in `WATER`). So a lake is drawn by lowering its cells to as
 * far below the sea as its water is deep, and the ground round it with them, as if the sea
 * were let in at the lake's own level: the same colours by depth, the same shore, sand,
 * foam and waves, in the map, the middle and the local view alike, and the walkers keep to
 * its shore as they keep to the sea's. A spring is a pool of one cell.
 *
 * Only what is drawn changes: the cells' heights are what the stream sent everywhere else.
 * Round a lake the ground is lowered by the lake's height over the sea, in full next to it
 * and less with each cell out, over `RIM_CELLS`, so the lake sits in a hollow rather than at
 * the foot of a cliff; ground that is not a lake is never lowered under the waterline.
 */

/** How far out from a lake the ground is let down with it, in cells. */
export const RIM_CELLS = 3;
/** A spring's pool: as deep as the sea's shallowest band. */
export const SPRING_DEPTH = 0.012;
/**
 * Ground by a lake stays at least this far above its water, so that a walker can stand on
 * the shore to drink (above `habitat.ts`'s clearance) and no shallow is drawn as a lake the
 * sim does not have.
 */
export const SHORE_MARGIN = 0.005;

export interface FreshWater {
  /** The heights as drawn: lakes and the ground round them lowered. */
  heights: Float32Array;
  /** The cover as drawn: lake and spring cells covered in water. */
  cover: Uint8Array;
  /** 1 on a lake or spring cell, 0 elsewhere. */
  wet: Uint8Array;
}

/**
 * The land with its fresh water let in. `depth` is each lake cell's depth of water (height
 * units, 0 off a lake), `springs` the cells [x, y] of the springs; `waterClass` the cover
 * index of water. Pure: the inputs are not changed.
 */
export function letInFreshWater(
  width: number,
  height: number,
  heights: Float32Array,
  seaLevel: number,
  cover: Uint8Array,
  waterClass: number,
  depth: Float32Array | null,
  springs: readonly (readonly [number, number])[],
): FreshWater {
  const count = width * height;
  const drawn = Float32Array.from(heights);
  const covered = Uint8Array.from(cover);
  const wet = new Uint8Array(count);
  // The water's surface over each wet cell, and how deep it is there.
  const surface = new Float32Array(count);
  const deep = new Float32Array(count);
  const wetCells: number[] = [];
  const wetten = (cell: number, water: number): void => {
    const ground = heights[cell] ?? 0;
    if (ground <= seaLevel || water <= 0) return;
    if (wet[cell] === 1) return;
    wet[cell] = 1;
    surface[cell] = ground + water;
    deep[cell] = water;
    wetCells.push(cell);
  };
  if (depth !== null) for (let cell = 0; cell < count; cell++) wetten(cell, depth[cell] ?? 0);
  for (const [x, y] of springs) {
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    wetten(y * width + x, SPRING_DEPTH);
  }
  if (wetCells.length === 0) return { heights: drawn, cover: covered, wet };

  // Out from the water ring by ring: each dry cell takes the surface of the water nearest
  // it (the highest, where two are as near), and how many rings out it is.
  const ring = new Uint8Array(count);
  const level = new Float32Array(count);
  let front = wetCells;
  for (const cell of front) level[cell] = surface[cell] ?? 0;
  for (let step = 1; step <= RIM_CELLS && front.length > 0; step++) {
    const next: number[] = [];
    for (const cell of front) {
      const x = cell % width;
      const y = (cell - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const near = ny * width + nx;
          if (wet[near] === 1 || (heights[near] ?? 0) <= seaLevel) continue;
          if (ring[near] === 0) {
            ring[near] = step;
            level[near] = level[cell] ?? 0;
            next.push(near);
          } else if (ring[near] === step) {
            level[near] = Math.max(level[near] ?? 0, level[cell] ?? 0);
          }
        }
      }
    }
    front = next;
  }

  for (const cell of wetCells) {
    drawn[cell] = seaLevel - (deep[cell] ?? 0);
    covered[cell] = waterClass;
  }
  for (let cell = 0; cell < count; cell++) {
    const out = ring[cell] ?? 0;
    if (out === 0) continue;
    const lift = (level[cell] ?? 0) - seaLevel;
    const share = 1 - (out - 1) / RIM_CELLS;
    const ground = heights[cell] ?? 0;
    drawn[cell] = Math.min(ground, Math.max(ground - share * lift, seaLevel + SHORE_MARGIN));
  }
  return { heights: drawn, cover: covered, wet };
}
