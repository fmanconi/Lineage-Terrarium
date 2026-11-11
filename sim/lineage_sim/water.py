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
