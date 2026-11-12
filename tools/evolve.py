"""Let a new world live for centuries or millennia and keep checkpoints, to see evolved species.

Usage::

    uv run python -m tools.evolve --years 3000 --seed 1 --out runs/evolve-a --needs
        [--terrain-cost] [--fauna-hours 1] [--checkpoint-years 50] [--set needs.slope_cost=0.6]

The world is stepped under an **aging schedule**: the creatures tick every ``--fauna-hours``
(default 1), the flora once a week, the terrain once a month, the weather and fire once a day.
That is what makes a thousand years take hours and not days (about 110 ms a sim-day against
1200 ms at the live schedule), and it is not the live behaviour: a step of an hour moves a
creature farther than 10 minutes do, so what evolves under it is evolved for that step. The
checkpoints are read back at the live schedule: ``runs/<out>/config.toml`` is the live config,
so ``uv run python -m tools.diagnose_life runs/<out> --seed N --days 3`` loads
``saves/<seed>.lzma`` (the newest checkpoint) and watches it live.

Every ``--checkpoint-years`` it writes ``checkpoints/<seed>/year-NNNN.lzma``, copies the newest
to ``saves/<seed>.lzma`` and appends one JSON line to ``series/<seed>.jsonl``: the year, the
population, hunters, species alive, the world number (a world that ends starts the next) and the
mean of each gene. Resumes from the newest checkpoint if the folder exists.
"""

from __future__ import annotations

import argparse
import dataclasses
import json
import re
import time
from pathlib import Path

import numpy as np
from lineage_sim.config import Config, parse_config
from lineage_sim.fauna.genome import Gene
from lineage_sim.state import io
from lineage_sim.world import World

EPOCH_UNIX_MS = 1_772_323_200_000  # 2026-03-01
DAY_S = 86_400.0
YEAR_DAYS = 365
REPO = Path(__file__).resolve().parents[1]


def apply_sets(text: str, sets: list[str]) -> str:
    """``section.key=value`` replaced in the config text (the key must exist in its section)."""
    for item in sets:
        path, value = item.split("=", 1)
        section, key = path.split(".", 1)
        pattern = re.compile(
            rf"(^\[{re.escape(section)}\]\n(?:(?!^\[).*\n)*?){re.escape(key)}\s*=.*$", re.M
        )
        if not pattern.search(text):
            raise SystemExit(f"--set {item}: no key {key} in [{section}]")
        replacement = rf"\g<1>{key} = {value}"
        text = pattern.sub(lambda m, r=replacement: m.expand(r), text, count=1)
    return text


def aging(config: Config, fauna_hours: float) -> Config:
    schedule = dict(config.schedule)
    schedule.update(
        fauna=fauna_hours * 3600.0, presence=fauna_hours * 3600.0, flora=7 * DAY_S,
        terrain=30 * DAY_S, fire=DAY_S, weather=DAY_S, species=DAY_S, chronicle=7 * DAY_S,
    )  # fmt: skip
    return dataclasses.replace(config, schedule=schedule)


def record(world: World, year: float, started: float) -> dict[str, float | int]:
    fauna = world.fauna
    row: dict[str, float | int] = {
        "year": round(year, 2),
        "world": world.number,
        "population": fauna.count,
        "hunters": int(fauna.diet_counts()[2]),
        "species": len(set(world.species.labels_now().tolist()) - {0}),
        "wall_hours": round((time.time() - started) / 3600.0, 2),
    }
    if fauna.count:
        means = fauna.genes.mean(axis=0)
        for gene in Gene:
            if gene.value < means.shape[0]:
                row[f"gene_{gene.name.lower()}"] = round(float(means[gene.value]), 3)
    return row


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--years", type=float, default=1000.0)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--needs", action="store_true", help="[needs] enabled = true")
    parser.add_argument("--terrain-cost", action="store_true")
    parser.add_argument("--fauna-hours", type=float, default=1.0)
    parser.add_argument("--checkpoint-years", type=float, default=50.0)
    parser.add_argument("--set", action="append", default=[], dest="sets")
    args = parser.parse_args()

    text = (REPO / "sim" / "config" / "default.toml").read_text(encoding="utf-8")
    sets = list(args.sets)
    if args.needs:
        sets.append("needs.enabled=true")
    if args.terrain_cost:
        sets.append("needs.terrain_cost=true")
    text = apply_sets(text, sets)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "config.toml").write_text(text, encoding="utf-8")
    live = parse_config(text)
    config = aging(live, args.fauna_hours)

    folder = args.out / "checkpoints" / str(args.seed)
    folder.mkdir(parents=True, exist_ok=True)
    series = args.out / "series"
    series.mkdir(exist_ok=True)
    newest = sorted(folder.glob("year-*.lzma"))
    if newest:
        world = World.restore(config, io.loads(newest[-1].read_bytes()))
        done_years = float(re.search(r"year-(\d+)", newest[-1].name).group(1))  # type: ignore[union-attr]
    else:
        world, _ = World.create(config, args.seed, EPOCH_UNIX_MS)
        done_years = 0.0
    started = time.time()
    chunk_days = max(1, round(args.checkpoint_years * YEAR_DAYS))
    while done_years < args.years:
        world.step(chunk_days * DAY_S)
        done_years += args.checkpoint_years
        blob = io.dumps(world.snapshot())
        (folder / f"year-{int(done_years):05d}.lzma").write_bytes(blob)
        (args.out / "saves").mkdir(exist_ok=True)
        (args.out / "saves" / f"{args.seed}.lzma").write_bytes(blob)
        with (series / f"{args.seed}.jsonl").open("a", encoding="utf-8") as out:
            out.write(json.dumps(record(world, done_years, started)) + "\n")
        print(json.dumps(record(world, done_years, started)), flush=True)
    np.save(args.out / f"done-{args.seed}.npy", np.array([done_years]))


if __name__ == "__main__":
    main()
