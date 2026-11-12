# ruff: noqa: E501  (the report lines are a table)
"""Judge a fast-forward run on the needs' criteria over all its seeds (a Monte Carlo summary).

Usage::

    uv run python -m tools.montecarlo runs/<id> [--days 3] [--jobs 8]

For every seed of ``runs/<id>`` (written by `tools.fastforward`) it runs
`tools.diagnose_life` in its own process, reads what it prints and the run's series, and prints,
per criterion, the median and the spread across seeds and the share of seeds that pass. A
criterion that needs a drought (N6) or the groups (N7) is read only if the diagnosis printed it.

The bands are those of docs/design/needs.md §11 (N3 is the owner's, 25-50%). Nothing is tuned
here: a criterion that fails is reported as it is.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[1]


def _first(pattern: str, text: str) -> float | None:
    match = re.search(pattern, text)
    return float(match.group(1)) if match else None


def diagnose(run: Path, seed: int, days: float) -> dict[str, float | None]:
    """The numbers one seed's diagnosis prints, and its run's last series values."""
    done = subprocess.run(
        [sys.executable, "-m", "tools.diagnose_life", str(run), "--seed", str(seed),
         "--days", str(days)],
        cwd=REPO, capture_output=True, text=True, check=False,
    )  # fmt: skip
    text = done.stdout
    out: dict[str, float | None] = {
        "ok": 1.0 if done.returncode == 0 else 0.0,
        "n1": _first(r"straightness[^\n]*?median ([0-9.]+)", text),
        "n2": _first(r"standing still in ([0-9.]+)% of them", text),
        "n3": _first(r"since the world began:[^\n]*?thirst \+ starved ([0-9.]+)%", text),
        "n4": _first(r"N4: (\d+) species", text),
        "n7": _first(r"gregarious species (\d+)%", text),
        "n9": _first(r"N9: (\d+) species", text),
    }
    series = np.load(run / "seeds" / f"{seed}.npz")
    for key in ("population", "predators", "species_alive", "worlds_ended"):
        out[key] = float(series[key][-1]) if key in series.files else None
    return out


def _spread(values: list[float]) -> str:
    if not values:
        return "n/a"
    a = np.array(values)
    return f"median {np.median(a):.2f} (p10 {np.percentile(a, 10):.2f}, p90 {np.percentile(a, 90):.2f})"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("--days", type=float, default=3.0)
    parser.add_argument("--jobs", type=int, default=8)
    args = parser.parse_args()

    manifest = json.loads((args.run / "manifest.json").read_text(encoding="utf-8"))
    seeds = [int(s) for s in manifest["seeds"]]
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        rows = list(pool.map(diagnose, [args.run] * len(seeds), seeds, [args.days] * len(seeds)))

    def column(key: str) -> list[float]:
        return [r[key] for r in rows if r.get(key) is not None]  # type: ignore[misc]

    def share(key: str, ok) -> str:  # type: ignore[no-untyped-def]
        values = column(key)
        if not values:
            return "n/a"
        return f"{sum(1 for v in values if ok(v))}/{len(values)} seeds pass"

    extinct = sum(1 for r in rows if (r.get("worlds_ended") or 0) > 0)
    print(f"{args.run}: {len(seeds)} seeds, {manifest['sim_years']:g} sim-years")
    print(f"  diagnosis failed in {sum(1 for r in rows if not r['ok'])} seeds (empty worlds)")
    print(
        f"  N1 straightness   >= 0.25      {_spread(column('n1'))}; {share('n1', lambda v: v >= 0.25)}"
    )
    print(
        f"  N2 satiated still >= 30%       {_spread(column('n2'))}; {share('n2', lambda v: v >= 30)}"
    )
    print(
        f"  N3 thirst+hunger  25-50%       {_spread(column('n3'))}; {share('n3', lambda v: 25 <= v <= 50)}"
    )
    print(
        f"  N4 water species  >= 3         {_spread(column('n4'))}; {share('n4', lambda v: v >= 3)}"
    )
    print(f"  N5 total extinction < 20%      {extinct}/{len(seeds)} seeds ended a world; "
          f"{'passes' if extinct / len(seeds) < 0.2 else 'FAILS'}")  # fmt: skip
    print(
        f"  N7 gregarious in groups >= 40% {_spread(column('n7'))}; {share('n7', lambda v: v >= 40)}"
    )
    print(
        f"  N9 terrain niches >= 3         {_spread(column('n9'))}; {share('n9', lambda v: v >= 3)}"
    )
    print(f"  at the end: population {_spread(column('population'))}")
    print(f"              predators  {_spread(column('predators'))}")
    print(f"              species    {_spread(column('species_alive'))}")


if __name__ == "__main__":
    main()
