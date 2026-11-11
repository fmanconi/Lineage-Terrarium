"""Measure how the creatures of a saved world move and die (a diagnosis, not a milestone).

Usage::

    uv run python -m tools.diagnose_life runs/<id> --seed 1 --days 4

Loads ``runs/<id>/saves/<seed>.lzma`` with the run's own ``config.toml``, steps it one
fauna tick (10 sim-minutes) at a time, and prints:

* **straightness** of each adult that lived through the whole window: net displacement
  divided by the path it walked. 1.0 is a straight line, near 0 is going round in circles.
  Also how far it ended from where it began, in cells, and the share of ticks it stood
  still.
* **who dies**: the age (as a share of lifespan) and the energy (as a share of capacity)
  of every creature that left the world, so "starved" can be split into the young and the
  grown.

Read-only: nothing is written but the printed report.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from lineage_sim.config import parse_config
from lineage_sim.state import io
from lineage_sim.world import World

TICK_S = 600.0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--days", type=float, default=4.0)
    args = parser.parse_args()

    config = parse_config((args.run / "config.toml").read_text(encoding="utf-8"))
    save = args.run / "saves" / f"{args.seed}.lzma"
    world = World.restore(config, io.loads(save.read_bytes()))
    fauna = world.fauna

    ticks = int(args.days * 86400 / TICK_S)
    trail: dict[int, list[tuple[float, float]]] = {}
    last_seen: dict[int, tuple[float, float, float]] = {}  # id -> life share, energy share, adult
    for _ in range(ticks):
        world.step(TICK_S)
        ids = fauna.ids.tolist()
        pos = fauna.positions
        life = fauna.age_hours / fauna.body.lifespan_h
        energy = fauna.energy / fauna.body.capacity
        adult = fauna.adult
        for k, creature_id in enumerate(ids):
            trail.setdefault(creature_id, []).append((float(pos[k, 0]), float(pos[k, 1])))
            last_seen[creature_id] = (float(life[k]), float(energy[k]), float(adult[k]))

    survivors = set(fauna.ids.tolist())
    gone = [i for i in last_seen if i not in survivors]

    straight, net, still = [], [], []
    for creature_id, points in trail.items():
        if len(points) < ticks or creature_id not in survivors:
            continue
        path = np.array(points, dtype=np.float64)
        steps = np.hypot(*np.diff(path, axis=0).T)
        walked = float(steps.sum())
        if walked < 1e-6:
            continue
        displacement = float(np.hypot(*(path[-1] - path[0])))
        straight.append(displacement / walked)
        net.append(displacement)
        still.append(float((steps < 0.02).mean()))

    print(f"{args.run} seed {args.seed}: {args.days:g} days, {len(survivors)} alive at the end")
    if straight:
        s = np.array(straight)
        print(
            f"straightness (net/path) over {len(s)} creatures that lived all {args.days:g} days: "
            f"median {np.median(s):.2f}, p10 {np.percentile(s, 10):.2f}, "
            f"p90 {np.percentile(s, 90):.2f}; share below 0.2: {(s < 0.2).mean():.0%}"
        )
        print(
            f"ended from start (cells): median {np.median(net):.1f}, "
            f"p90 {np.percentile(net, 90):.1f}; "
            f"ticks standing still: median {np.median(still):.0%}"
        )
    if gone:
        life = np.array([last_seen[i][0] for i in gone])
        energy = np.array([last_seen[i][1] for i in gone])
        adult = np.array([last_seen[i][2] for i in gone]) > 0.5
        young = ~adult
        print(f"{len(gone)} left the world in {args.days:g} days:")
        young_life = np.median(life[young]) if young.any() else float("nan")
        adult_life = np.median(life[adult]) if adult.any() else float("nan")
        print(f"  young (not adult): {young.sum()}, median life share {young_life:.2f}")
        print(
            f"  adults: {adult.sum()}, median life share {adult_life:.2f}; "
            f"with energy under 10% at the last sight: {(energy[adult] < 0.1).sum()}"
        )
        print(f"  last energy share, all: median {np.median(energy):.2f}")
    energy_now = fauna.energy / fauna.body.capacity
    print(
        f"energy share of the living now: median {np.median(energy_now):.2f}, "
        f"p10 {np.percentile(energy_now, 10):.2f}, under 10%: {(energy_now < 0.1).mean():.0%}"
    )


if __name__ == "__main__":
    main()
