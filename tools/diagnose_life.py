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
  grown; and the causes of death, in the window and since the world began (N3 of
  ``docs/design/needs.md``: thirst and starvation over all deaths).
* **rest of the satiated** (N2): of the ticks in which a creature was satiated, the share
  it stood still. With the needs on, satiated is the sim's own flag (energy and water above
  ``[needs] rest_*_share``); with them off, energy above ``rest_energy_share`` alone, so a
  world without needs gives the baseline.
* with the needs on, **the needs' genes** (step 4): their mean among the living, the mean
  WATER_ECONOMY and RESERVE of each species of at least 5, **N4** (how many species are
  pairwise at least 0.3 apart in mean WATER_ECONOMY), and each gene's mean over the run
  from ``runs/<id>/seeds/<seed>.npz`` (written by ``tools.fastforward``).
* with the needs on, **groups and fights** (step 5): N7, the share of creatures in a group
  of at least 3, over all and among gregarious species (mean GREGARIOUS above 0.5), at
  each tick of the window; N8, the fights of the window: every one has a winner, and no
  pair of sides fights again within the cooldown; travel to remembered water.

Read-only: nothing is written but the printed report.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from lineage_sim.config import parse_config
from lineage_sim.events import CreaturesDied, CreaturesFought
from lineage_sim.fauna.genome import NeedsGene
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
    causes: dict[str, int] = {}
    fights: list[CreaturesFought] = []
    grouped: list[tuple[float, float]] = []  # N7 per tick: all, gregarious species
    travel: list[float] = []
    sated_ticks = sated_still = all_ticks = 0
    before = fauna.positions.copy(), fauna.ids.copy()
    for _ in range(ticks):
        for output in world.step(TICK_S):
            if isinstance(output, CreaturesDied):
                for cause in output.causes:
                    causes[cause] = causes.get(cause, 0) + 1
            elif isinstance(output, CreaturesFought):
                fights.append(output)
        if fauna.needs is not None and fauna.count:
            grouped.append(group_shares(world))
            travel.append(float(fauna.travelling.mean()))
        # Satiated in the tick just stepped, and whether it moved in it.
        if fauna.needs is not None:
            sated = fauna.resting
        else:
            share = config.needs.rest_energy_share
            sated = fauna.energy >= np.float32(share) * fauna.body.capacity
        was = dict(zip(before[1].tolist(), before[0], strict=True))
        moved = np.array(
            [
                float(np.hypot(*(fauna.positions[k] - was[i]))) if i in was else np.nan
                for k, i in enumerate(fauna.ids.tolist())
            ]
        )
        known = ~np.isnan(moved)
        all_ticks += int(known.sum())
        sated_ticks += int((sated & known).sum())
        sated_still += int((sated & known & (np.nan_to_num(moved, nan=1.0) < 0.02)).sum())
        before = fauna.positions.copy(), fauna.ids.copy()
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
    if causes:
        total = sum(causes.values())
        shares = ", ".join(f"{k} {v} ({v / total:.0%})" for k, v in sorted(causes.items()))
        need = causes.get("starved", 0) + causes.get("thirst", 0)
        print(f"causes in the window: {shares}; thirst + starved {need / total:.0%} (N3)")
    tally = fauna.tally
    if tally.deaths:
        need = (tally.starved + tally.thirst) / tally.deaths
        print(
            f"since the world began: {tally.deaths} deaths, starved {tally.starved}, "
            f"thirst {tally.thirst}, old age {tally.old_age}, killed {tally.killed}, "
            f"drowned {tally.drowned}, burnt {tally.burnt}; thirst + starved {need:.0%} (N3)"
        )
    if sated_ticks:
        print(
            f"satiated: {sated_ticks / max(all_ticks, 1):.0%} of creature-ticks; "
            f"standing still in {sated_still / sated_ticks:.0%} of them (N2)"
        )
    if fauna.needs is not None and fauna.count:
        water = fauna.water / fauna.water_capacity
        print(f"water share of the living now: median {np.median(water):.2f}")
    energy_now = fauna.energy / fauna.body.capacity
    print(
        f"energy share of the living now: median {np.median(energy_now):.2f}, "
        f"p10 {np.percentile(energy_now, 10):.2f}, under 10%: {(energy_now < 0.1).mean():.0%}"
    )
    terrain_niches(world, trail)
    if fauna.needs is not None:
        needs_genes(world, args.run / "seeds" / f"{args.seed}.npz")
        places_groups_fights(world, grouped, travel, fights)


# N9 (phase 9, needs.md §16): a species counts with at least this many living members; its
# profile is how far the slope and the forest density under it, over the window, are from the
# island's land average (both in [0, 1]); N9 counts the species at least N9_APART away on either.
N9_MIN_MEMBERS = 5
N9_APART = 0.3
N9_LOOSE = 0.15  # reported beside it, with no verdict


def terrain_niches(world: World, trail: dict[int, list[tuple[float, float]]]) -> None:
    """Where each species spends its time on the slopes and in the forest (N9)."""
    needs = world.config.needs
    terrain, flora = world.terrain, world.flora
    land = terrain.land
    slope = np.minimum(terrain.slope / np.float32(needs.slope_scale), 1.0)
    density = np.minimum(flora.biomass / np.float32(flora.config.closed_canopy_biomass), 1.0)
    mean_slope, mean_density = float(slope[land].mean()), float(density[land].mean())
    labels = dict(zip(world.fauna.ids.tolist(), world.species.labels_now().tolist(), strict=True))
    per_species: dict[int, list[tuple[float, float]]] = {}
    for creature_id, points in trail.items():
        kind = labels.get(creature_id, 0)
        if kind <= 0:
            continue
        rows = np.clip(np.rint([y for _, y in points]).astype(int), 0, slope.shape[0] - 1)
        columns = np.clip(np.rint([x for x, _ in points]).astype(int), 0, slope.shape[1] - 1)
        per_species.setdefault(kind, []).append(
            (float(slope[rows, columns].mean()), float(density[rows, columns].mean()))
        )
    print(f"terrain niches (N9): island land slope {mean_slope:.2f}, forest {mean_density:.2f}")
    far = loose = counted = 0
    for kind, rows_ in sorted(per_species.items()):
        if len(rows_) < N9_MIN_MEMBERS:
            continue
        counted += 1
        d_slope = float(np.mean([r[0] for r in rows_])) - mean_slope
        d_density = float(np.mean([r[1] for r in rows_])) - mean_density
        reach = max(abs(d_slope), abs(d_density))
        far += reach >= N9_APART
        loose += reach >= N9_LOOSE
        name = world.species.record(int(kind)).name
        print(
            f"  species {name}: {len(rows_)} alive, slope {d_slope:+.2f}, forest {d_density:+.2f}"
        )
    print(
        f"N9: {far} species >= {N9_APART} from the island on slope or forest "
        f"({loose} at >= {N9_LOOSE}; of {counted} with >= {N9_MIN_MEMBERS} alive)"
    )


# A species counts for N4 with at least this many living members (a stray is no strategy).
N4_MIN_MEMBERS = 5
# N4's step: species at least this far apart in mean WATER_ECONOMY.
N4_APART = 0.3


def spaced(means: list[float], apart: float) -> list[float]:
    """The most values of ``means`` that are pairwise at least ``apart`` (greedy on the
    sorted values, which is the largest such set on a line)."""
    chosen: list[float] = []
    for value in sorted(means):
        if not chosen or value - chosen[-1] >= apart:
            chosen.append(value)
    return chosen


def needs_genes(world: World, series_path: Path) -> None:
    """The needs' genes (ADR 0026, step 4): the living now, by species (N4), and their
    trajectory over the run when its series are at ``series_path``."""
    fauna = world.fauna
    if fauna.count:
        parts = []
        for gene in NeedsGene:
            values = fauna.genes[:, gene]
            parts.append(
                f"{gene.name} {values.mean():.2f} "
                f"(p10 {np.percentile(values, 10):.2f}, p90 {np.percentile(values, 90):.2f})"
            )
        print("needs genes of the living now: " + "; ".join(parts))
        labels = world.species.labels_now()
        rows = []
        for species in np.unique(labels[labels > 0]).tolist():
            members = labels == species
            if int(members.sum()) < N4_MIN_MEMBERS:
                continue
            genes = fauna.genes[members]
            rows.append(
                (
                    world.species.record(int(species)).name,
                    int(members.sum()),
                    float(genes[:, NeedsGene.WATER_ECONOMY].mean()),
                    float(genes[:, NeedsGene.RESERVE].mean()),
                )
            )
        for name, members, economy, reserve in rows:
            print(f"  species {name}: {members} alive, WATER_ECONOMY {economy:.2f}, "
                  f"RESERVE {reserve:.2f}")  # fmt: skip
        economies = [row[2] for row in rows]
        chosen = spaced(economies, N4_APART)
        span = max(economies) - min(economies) if economies else 0.0
        print(
            f"N4: {len(chosen)} species pairwise >= {N4_APART} apart in mean WATER_ECONOMY "
            f"(of {len(rows)} with >= {N4_MIN_MEMBERS} alive; span {span:.2f})"
        )
    if not series_path.exists():
        return
    with np.load(series_path) as data:
        years = data["t_years"]
        names = [f"gene_{gene.name.lower()}" for gene in NeedsGene]
        if not all(name in data.files for name in names):
            return
        print("needs genes over the run (mean of the living, at each year mark):")
        marks = [float(y) for y in np.arange(0.0, float(years[-1]) + 1e-9, 0.5)]
        for mark in marks:
            at = int(np.argmin(np.abs(years - mark)))
            values = ", ".join(f"{gene.name} {float(data[n][at]):.2f}"
                               for gene, n in zip(NeedsGene, names, strict=True))  # fmt: skip
            print(f"  year {years[at]:.1f}: {values}")


# N7: a group of at least this many members counts; gregarious species are above GREGARIOUS.
N7_LEAST = 3
GREGARIOUS = 0.5


def group_shares(world: World) -> tuple[float, float]:
    """Share of creatures in a group of at least N7_LEAST: of all, and of the members of
    gregarious species (NaN when there are none)."""
    fauna = world.fauna
    groups = fauna.groups
    labels, sizes = np.unique(groups[groups > 0], return_counts=True)
    big = np.isin(groups, labels[sizes >= N7_LEAST])
    species = world.species.labels_now()
    gregarious = np.zeros(fauna.count, dtype=bool)
    for kind in np.unique(species[species > 0]).tolist():
        members = species == kind
        if float(fauna.genes[members, NeedsGene.GREGARIOUS].mean()) > GREGARIOUS:
            gregarious |= members
    among = float(big[gregarious].mean()) if gregarious.any() else float("nan")
    return float(big.mean()), among


def places_groups_fights(
    world: World,
    grouped: list[tuple[float, float]],
    travel: list[float],
    fights: list[CreaturesFought],
) -> None:
    """Needs step 5: N7 over the window, travel, and N8 from the window's fights."""
    fauna = world.fauna
    if grouped:
        shares = np.array(grouped, dtype=np.float64)
        among = shares[:, 1][~np.isnan(shares[:, 1])]
        told = f"{np.median(among):.0%}" if among.size else "none gregarious"
        print(
            f"N7: in a group of >= {N7_LEAST}, median over the window: all "
            f"{np.median(shares[:, 0]):.0%}, gregarious species {told} "
            f"(in {among.size} of {len(grouped)} ticks)"
        )
    if fauna.count:
        known = (~np.isnan(fauna.memory[..., 0])).sum(axis=1)
        print(
            f"memory: places remembered now, mean {known.mean():.2f}; travelling to one, "
            f"mean share of ticks {np.mean(travel) if travel else 0.0:.1%}"
        )
    needs = fauna.needs
    assert needs is not None
    cooldown_ms = needs.fight_cooldown_days * 86_400_000
    last: dict[tuple[tuple[int, ...], tuple[int, ...]], int] = {}
    repeats = 0
    for fight in fights:
        sides = tuple(sorted((tuple(sorted(fight.winners)), tuple(sorted(fight.losers)))))
        key = (sides[0], sides[1])
        if key in last and fight.t_ms - last[key] < cooldown_ms:
            repeats += 1
        last[key] = fight.t_ms
    decided = sum(1 for f in fights if f.winners and f.losers)
    fallen = sum(len(f.fallen) for f in fights)
    size = np.mean([len(f.winners) + len(f.losers) for f in fights]) if fights else 0.0
    share = decided / len(fights) if fights else 1.0
    print(
        f"N8: {len(fights)} fights in the window, {share:.0%} with a winner, {repeats} "
        f"repeated within the cooldown; {fallen} fell; mean {size:.1f} fighters a fight"
    )


if __name__ == "__main__":
    main()
