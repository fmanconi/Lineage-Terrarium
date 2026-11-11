"""Fresh water on the island: lakes and springs, read from the terrain (needs, ADR 0026).

Pure functions of the height map: nothing here is persisted, so a save needs no new field and
the same terrain always gives the same water. Lakes are the basins of the land: where water
poured in would stand before it spilled over a rim to the sea. Springs are fixed points on
the slopes, chosen from the world's own stable noise so they stay put as the ground changes.
The sea is salt and is not a source.
"""

from __future__ import annotations

import heapq

import numpy as np
from numpy.typing import NDArray

Grid = NDArray[np.float32]
Mask = NDArray[np.bool_]

_NEIGHBOURS = ((-1, 0), (1, 0), (0, -1), (0, 1))


def fill_depressions(height: Grid, sea_level: float) -> Grid:
    """The height of the water surface where the land holds water: each basin filled to its
    lowest rim (the priority-flood fill). Sea and the map's border drain freely, so a cell
    whose way to the sea never rises over it is left as it is."""
    rows, columns = height.shape
    filled = np.full(height.shape, np.inf, dtype=np.float64)
    seen = np.zeros(height.shape, dtype=bool)
    queue: list[tuple[float, int, int]] = []

    def push(r: int, c: int) -> None:
        seen[r, c] = True
        # The sea drains at its own level, whatever the sea floor is.
        level = max(float(height[r, c]), sea_level)
        filled[r, c] = level
        heapq.heappush(queue, (level, r, c))

    for c in range(columns):
        push(0, c)
        push(rows - 1, c)
    for r in range(1, rows - 1):
        push(r, 0)
        push(r, columns - 1)
    while queue:
        level, r, c = heapq.heappop(queue)
        for dr, dc in _NEIGHBOURS:
            nr, nc = r + dr, c + dc
            if 0 <= nr < rows and 0 <= nc < columns and not seen[nr, nc]:
                seen[nr, nc] = True
                filled[nr, nc] = max(float(height[nr, nc]), level)
                heapq.heappush(queue, (filled[nr, nc], nr, nc))
    return filled.astype(np.float32)


def _components(mask: Mask) -> tuple[NDArray[np.int64], int]:
    """4-connected labels of ``mask`` (0 for outside) and how many there are."""
    labels = np.zeros(mask.shape, dtype=np.int64)
    count = 0
    rows, columns = mask.shape
    for r0, c0 in zip(*np.nonzero(mask), strict=True):
        if labels[r0, c0]:
            continue
        count += 1
        labels[r0, c0] = count
        stack = [(int(r0), int(c0))]
        while stack:
            r, c = stack.pop()
            for dr, dc in _NEIGHBOURS:
                nr, nc = r + dr, c + dc
                if 0 <= nr < rows and 0 <= nc < columns and mask[nr, nc] and not labels[nr, nc]:
                    labels[nr, nc] = count
                    stack.append((nr, nc))
    return labels, count


def lakes(height: Grid, sea_level: float, min_depth: float, min_cells: int) -> Mask:
    """Cells of land under a lake: the water would stand at least ``min_depth`` (height
    units) above the ground, in a basin of at least ``min_cells`` cells."""
    filled = fill_depressions(height, sea_level)
    wet: Mask = (filled - height >= min_depth) & (height > sea_level)
    if not wet.any():
        return wet
    labels, count = _components(wet)
    sizes = np.bincount(labels.ravel(), minlength=count + 1)
    keep = sizes >= min_cells
    keep[0] = False
    return keep[labels]


_RING = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))


def nearest_source(sources: Mask, max_cells: int) -> tuple[NDArray[np.int32], NDArray[np.int32]]:
    """For every cell, the (row, column) of the nearest ``sources`` cell within ``max_cells``
    (straight-line distance between cell centres), -1 where there is none so near.

    Each source's claim spreads one ring of cells per pass and a cell keeps the nearest
    claim it is offered (an approximate Euclidean feature transform: it can miss the true
    nearest by a fraction of a cell, never by more). Vectorised over the grid; a map of
    sources is read once per terrain tick, not once per creature."""
    rows, columns = sources.shape
    row_of, column_of = np.mgrid[0:rows, 0:columns].astype(np.int32)
    near_r = np.where(sources, row_of, -1).astype(np.int32)
    near_c = np.where(sources, column_of, -1).astype(np.int32)
    best = np.where(sources, 0, np.iinfo(np.int32).max).astype(np.int64)
    limit = max_cells * max_cells
    for _ in range(max_cells + 1):
        changed = False
        for dr, dc in _RING:
            # The claim of the neighbour at (r + dr, c + dc), offered to (r, c).
            src_r = np.full((rows, columns), -1, dtype=np.int32)
            src_c = np.full((rows, columns), -1, dtype=np.int32)
            to_r = slice(max(0, -dr), rows - max(0, dr))
            to_c = slice(max(0, -dc), columns - max(0, dc))
            from_r = slice(max(0, dr), rows - max(0, -dr))
            from_c = slice(max(0, dc), columns - max(0, -dc))
            src_r[to_r, to_c] = near_r[from_r, from_c]
            src_c[to_r, to_c] = near_c[from_r, from_c]
            offered = src_r >= 0
            d2 = (row_of - src_r).astype(np.int64) ** 2 + (column_of - src_c).astype(np.int64) ** 2
            better = offered & (d2 < best) & (d2 <= limit)
            if better.any():
                changed = True
                near_r = np.where(better, src_r, near_r)
                near_c = np.where(better, src_c, near_c)
                best = np.where(better, d2, best)
        if not changed:
            break
    return near_r, near_c


def springs(
    height: Grid, sea_level: float, noise: Grid, lake: Mask, low: float, high: float, spacing: int
) -> NDArray[np.int64]:
    """Spring cells as rows of (row, column). A spring rises on land between ``low`` and
    ``high`` of the height above the sea, away from lakes, at the highest value of ``noise``
    (the world's own stable field) within ``spacing`` cells: the same places as long as the
    ground in between does not change much."""
    rows, columns = height.shape
    above = height - sea_level
    top = float(above.max())
    allowed = (above >= low * top) & (above <= high * top) & ~lake
    score = np.where(allowed, noise, -np.inf)
    padded = np.pad(score, spacing, constant_values=-np.inf)
    best = np.full(score.shape, -np.inf)
    for dr in range(2 * spacing + 1):
        for dc in range(2 * spacing + 1):
            best = np.maximum(best, padded[dr : dr + rows, dc : dc + columns])
    chosen = allowed & (score >= best)
    return np.argwhere(chosen).astype(np.int64)
