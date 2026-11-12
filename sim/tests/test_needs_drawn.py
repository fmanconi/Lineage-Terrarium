"""What the renderer draws of the needs (step 6, ADR 0026): who drinks and who flees, read
from the sim, and the chronicle telling a species that dies of thirst or hunger; with the
needs off nothing of it is saved (N0)."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import numpy as np
from fauna_site import GRAZER, Site
from lineage_sim.config import Config
from lineage_sim.events import ChronicleEntry, CreaturesDied
from lineage_sim.state import io
from lineage_sim.world import World

FIXTURES = Path(__file__).parent / "fixtures" / "saves"
DAY_S = 86_400
POND = (slice(17, 23), slice(10, 16))


def _on(config: Config) -> Config:
    return replace(config, needs=replace(config.needs, enabled=True))


def test_a_thirsty_creature_by_the_water_drinks_and_a_full_one_does_not(config: Config) -> None:
    site = Site(config, needs=_on(config).needs, pond=POND)
    thirsty, full = site.add(GRAZER, [(16.5, 19.5), (16.5, 21.5)], water_share=1.0)
    fauna = site.fauna
    rows = {int(ident): int(np.flatnonzero(fauna.ids == ident)[0]) for ident in (thirsty, full)}
    fauna.water[rows[int(thirsty)]] = 0.3 * fauna.water_capacity[rows[int(thirsty)]]
    site.run(1.0 / 6.0)
    drinking = fauna.drinking
    assert drinking.shape == (fauna.count,)
    ids = fauna.ids.tolist()
    assert drinking[ids.index(int(thirsty))]
    assert not drinking[ids.index(int(full))]


def test_off_no_one_drinks_or_flees(config: Config) -> None:
    world = World.restore(config, io.loads((FIXTURES / "v13.lzma").read_bytes()))
    world.step(DAY_S)
    assert not world.fauna.drinking.any()
    assert not world.fauna.fleeing.any()
    assert world.fauna.drinking.shape == (world.fauna.count,)


def _dying(world: World, cause: str, count: int) -> tuple[int, CreaturesDied]:
    """A species and ``count`` of its members said to die of ``cause``."""
    labels = world.species.species_of(world.fauna.ids)
    kinds, sizes = np.unique(labels[labels > 0], return_counts=True)
    kind = int(kinds[np.argmax(sizes)])
    ids = tuple(int(i) for i in world.fauna.ids[labels == kind][:count])
    return kind, CreaturesDied(world.t_ms, ids, (cause,) * len(ids))


def test_the_chronicle_tells_a_species_dying_of_thirst(config: Config) -> None:
    world = World.restore(_on(config), io.loads((FIXTURES / "v13.lzma").read_bytes()))
    world.step(DAY_S)
    kind, died = _dying(world, "thirst", 4)
    world.witness([died])
    told = [e for e in world.step(DAY_S) if isinstance(e, ChronicleEntry)]
    hardship = [e for e in told if e.kind == "hardship" and e.species == kind]
    assert len(hardship) == 1
    assert "thirst" in hardship[0].text.lower()
    name = world.species.record(kind).name
    assert name in hardship[0].text
    # Counted afresh each day: no deaths since, nothing more told.
    later = [e for e in world.step(DAY_S) if isinstance(e, ChronicleEntry)]
    assert not [e for e in later if e.kind == "hardship" and e.species == kind]


def test_other_causes_are_not_hardship(config: Config) -> None:
    """Six said killed by hunters change nothing told: the same as a world not told so."""
    state = io.loads((FIXTURES / "v13.lzma").read_bytes())
    told: list[list[str]] = []
    for witnessed in (False, True):
        world = World.restore(_on(config), state)
        world.step(DAY_S)
        _, killed = _dying(world, "killed", 6)
        if witnessed:
            world.witness([killed])
        entries = [e for e in world.step(DAY_S) if isinstance(e, ChronicleEntry)]
        told.append([e.text for e in entries if e.kind == "hardship"])
    assert told[0] == told[1]


def test_hunger_is_told_as_hunger(config: Config) -> None:
    world = World.restore(_on(config), io.loads((FIXTURES / "v13.lzma").read_bytes()))
    world.step(DAY_S)
    kind, died = _dying(world, "starved", 5)
    world.witness([died])
    told = [e for e in world.step(DAY_S) if isinstance(e, ChronicleEntry)]
    hardship = [e for e in told if e.kind == "hardship" and e.species == kind]
    assert len(hardship) == 1
    text = hardship[0].text.lower()
    assert "hunger" in text or "starving" in text


def test_off_the_chronicle_saves_nothing_of_hardship(config: Config) -> None:
    world = World.restore(config, io.loads((FIXTURES / "v13.lzma").read_bytes()))
    world.step(DAY_S)
    assert "hardship" not in world.snapshot().subsystems["chronicle"]
    on = World.restore(_on(config), io.loads((FIXTURES / "v13.lzma").read_bytes()))
    on.step(DAY_S)
    assert "hardship" in on.snapshot().subsystems["chronicle"]


def test_save_load_continue_with_hardship_counted(config: Config) -> None:
    state = io.loads((FIXTURES / "v13.lzma").read_bytes())
    straight = World.restore(_on(config), state)
    straight.step(DAY_S + 3600)
    _, died = _dying(straight, "thirst", 4)
    straight.witness([died])
    halves = World.restore(_on(config), io.loads(io.dumps(straight.snapshot())))
    straight.step(DAY_S)
    halves.step(DAY_S)
    assert halves.state_hash() == straight.state_hash()
