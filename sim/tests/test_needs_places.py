"""Memory of places and travel, drought, groups and fights (needs step 5, ADR 0026): hand-built
scenarios on the fauna site, the group finder, and that a world with the needs off is
unchanged (N0)."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest
from fauna_site import GRAZER, HUNTER, Site, with_gene
from lineage_sim.config import Config, NeedsConfig
from lineage_sim.events import ChronicleEntry, CreaturesFought, Drought
from lineage_sim.fauna.genome import Gene, NeedsGene
from lineage_sim.fauna.population import Death
from lineage_sim.species import find_groups
from lineage_sim.state import io
from lineage_sim.weather import Rain
from lineage_sim.world import World
from numpy.typing import NDArray

FIXTURES = Path(__file__).parent / "fixtures" / "saves"
DAY_S = 86_400
# A pond of 6 × 6 cells at rows 17…22, columns 10…15 of the 40 × 60 site.
POND = (slice(17, 23), slice(10, 16))


@pytest.fixture
def needs(config: Config) -> NeedsConfig:
    return replace(config.needs, enabled=True)


def _on(config: Config) -> Config:
    return replace(config, needs=replace(config.needs, enabled=True))


def _wide(genome: tuple[float, ...]) -> tuple[float, ...]:
    """A body genome with the four needs genes at their neutral value."""
    return genome + (0.5,) * len(NeedsGene)


def _row(site: Site, ident: int) -> int:
    return int(np.flatnonzero(site.fauna.ids == ident)[0])


def _no_one_dead(site: Site) -> NDArray[np.int8]:
    return np.full(site.fauna.count, -1, dtype=np.int8)


# -- memory of places and travel --


def test_a_creature_remembers_the_water_it_sees(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    site.add(GRAZER, [(20.0, 19.5)])  # 5 cells east of the pond
    site.run(1.0 / 6.0)
    places = site.fauna.memory[0]
    known = places[~np.isnan(places[:, 0])]
    assert known.shape[0] == 1  # one place, however many of the pond's cells it saw
    x, y = known[0]
    assert 10.0 <= x <= 15.0
    assert 17.0 <= y <= 22.0


def test_a_thirsty_creature_travels_to_water_it_remembers(
    config: Config, needs: NeedsConfig
) -> None:
    # Two thirsty grazers 38 cells east of the pond, beyond the water they can sense; one
    # remembers the pond (it drank there), the other knows nowhere. Both face east.
    site = Site(config, needs=needs, pond=POND)
    knows, lost = site.add(GRAZER, [(53.0, 15.0), (53.0, 25.0)], water_share=0.45)
    fauna = site.fauna
    fauna.memory[_row(site, int(knows)), 0] = (12.0, 19.0)
    site.run(1.0 / 6.0)
    assert fauna.travelling[_row(site, int(knows))]
    assert not fauna.travelling[_row(site, int(lost))]
    site.run(30.0)
    assert site.alive(np.array([knows])) == 1
    k = _row(site, int(knows))
    assert float(fauna.positions[k, 0]) < 20.0  # it went west, to the pond
    assert fauna.water[k] / fauna.water_capacity[k] > 0.8  # and drank there
    if site.alive(np.array([lost])):
        lone = _row(site, int(lost))
        assert float(fauna.positions[lone, 0]) > float(fauna.positions[k, 0])


def test_a_place_found_dry_is_forgotten(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    site.add(GRAZER, [(40.0, 10.0)])
    fauna = site.fauna
    fauna.memory[0, 0] = (40.5, 10.0)  # it remembers water where it stands: there is none
    fauna.memory[0, 1] = (12.0, 19.0)  # and the pond
    site.run(1.0 / 6.0)
    places = fauna.memory[0]
    known = places[~np.isnan(places[:, 0])]
    assert known.shape[0] == 1
    np.testing.assert_allclose(known[0], (12.0, 19.0))


def test_range_sets_how_many_places_and_how_far(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    site.add(with_gene(_wide(GRAZER), NeedsGene.RANGE, 0.0), [(40.0, 10.0)])
    site.add(with_gene(_wide(GRAZER), NeedsGene.RANGE, 1.0), [(40.0, 30.0)])
    fauna = site.fauna
    slots = fauna._memory_slots()  # pyright: ignore[reportPrivateUsage]
    reach = fauna._memory_reach()  # pyright: ignore[reportPrivateUsage]
    assert slots.tolist() == [needs.memory_slots_min, needs.memory_slots_max]
    assert reach[0] < needs.memory_cells < reach[1]


def test_newborns_take_their_mothers_memory(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    site.add(GRAZER, [(12.0, 19.0), (12.5, 19.0)], energy_share=0.95, idle_days=10.0)
    fauna = site.fauna
    fauna.memory[:, 1] = (30.0, 30.0)
    site.run(2.0)
    assert fauna.tally.births > 0
    young = np.flatnonzero(fauna.age_hours < 2.0)
    assert young.size
    remembered = fauna.memory[young]
    assert (np.abs(remembered[..., 0] - 30.0) < 1e-3).any(axis=1).all()


# -- drought --


def test_a_long_drought_dries_a_shallow_lake_and_rain_fills_it(
    config: Config, needs: NeedsConfig
) -> None:
    needs = replace(needs, lake_dry_max=0.04, lake_refill_per_rain_hour=24.0)
    site = Site(config, needs=needs, pond=POND)  # a pond 0.05 deep
    terrain = site.terrain
    assert terrain.lakes[POND].all()
    terrain.note_weather(False, 24.0 * needs.lake_dry_after_days)
    terrain._read_drought()  # pyright: ignore[reportPrivateUsage]
    assert terrain.dry_depth == 0.0  # not yet: the first days take nothing
    terrain.note_weather(False, 24.0 * 40)
    terrain._read_drought()  # pyright: ignore[reportPrivateUsage]
    terrain._water = None  # pyright: ignore[reportPrivateUsage]
    assert terrain.dry_depth == pytest.approx(needs.lake_dry_max)
    assert not terrain.lakes.any()  # 0.05 deep, needing 0.06: dry
    terrain.note_weather(True, 48.0)  # two days of rain give back 48 days of dryness
    terrain._read_drought()  # pyright: ignore[reportPrivateUsage]
    terrain._water = None  # pyright: ignore[reportPrivateUsage]
    assert terrain.dry_depth == 0.0
    assert terrain.lakes[POND].all()


def test_a_staged_drought_stops_the_rain_and_the_lakes_feel_it(config: Config) -> None:
    world = World.restore(_on(config), io.loads((FIXTURES / "v13.lzma").read_bytes()))
    world.apply(Drought(20.0))
    for _ in range(20 * 24):
        world.step(3600)
        assert world.weather.rain not in (Rain.RAIN, Rain.THUNDER, Rain.STORM)
    assert world.terrain.dry_days >= 20.0
    assert world.terrain.dry_depth > 0.0
    saved = world.snapshot()
    assert "drought_until_ms" in saved.subsystems["weather"]
    assert "dry_h" in saved.subsystems["terrain"]


# -- groups --


def test_groups_are_found_by_distance_within_a_species() -> None:
    positions = np.array(
        [[0, 0], [3, 0], [6, 0], [40, 40], [42, 40], [1, 1], [80, 0]], dtype=np.float32
    )
    species = np.array([1, 1, 1, 1, 1, 2, 1], dtype=np.int64)
    none = np.zeros(7, dtype=np.int64)
    groups, after = find_groups(positions, species, none, 4.0, 2, 1)
    # A chain of three, a pair, and two alone (one of another species beside the chain).
    assert groups.tolist() == [1, 1, 1, 2, 2, 0, 0]
    assert after == 3


def test_a_group_keeps_its_id_as_it_moves_and_splits() -> None:
    positions = np.array([[0, 0], [3, 0], [6, 0], [9, 0], [50, 50], [52, 50]], dtype=np.float32)
    species = np.ones(6, dtype=np.int64)
    previous = np.array([5, 5, 5, 5, 9, 9], dtype=np.int64)
    groups, after = find_groups(positions + 10.0, species, previous, 4.0, 2, 10)
    assert groups.tolist() == [5, 5, 5, 5, 9, 9]  # moved together: the same ids
    assert after == 10
    split = positions.copy()
    split[3] = (30, 0)
    split[2] = (27, 0)  # the chain breaks in two pairs
    groups, after = find_groups(split, species, previous, 4.0, 2, 10)
    assert groups[:2].tolist() == [5, 5]  # the first (equal size, first member) keeps it
    assert groups[2:4].tolist() == [10, 10]  # the other is a new group
    assert after == 11


def test_the_census_hands_groups_to_the_herd_and_they_persist(config: Config) -> None:
    world = World.restore(_on(config), io.loads((FIXTURES / "v13.lzma").read_bytes()))
    world.step(DAY_S)
    fauna = world.fauna
    first = dict(zip(fauna.ids.tolist(), fauna.groups.tolist(), strict=True))
    assert (fauna.kinds > 0).all()
    world.step(DAY_S)
    then = dict(zip(fauna.ids.tolist(), fauna.groups.tolist(), strict=True))
    both = [i for i in first if i in then and first[i] > 0]
    kept = sum(then[i] == first[i] for i in both)
    assert not both or kept / len(both) >= 0.5
    saved = world.snapshot()
    assert "next_group" in saved.subsystems["species"]
    assert "group" in saved.subsystems["fauna"]


def test_a_threat_seen_by_one_is_felt_by_its_group(config: Config, needs: NeedsConfig) -> None:
    from lineage_sim.fauna import brain

    site = Site(config, needs=needs)
    site.add(GRAZER, [(20.0, 20.0), (23.0, 20.0), (20.0, 23.0)])
    fauna = site.fauna
    fauna.set_census(np.array([1, 1, 1]), np.array([4, 4, 0]))
    senses = np.zeros((3, brain.NEEDS_SENSE_COUNT), dtype=np.float32)
    senses[0, brain.Sense.THREAT_X] = 0.7
    _, distance = fauna._separations()  # pyright: ignore[reportPrivateUsage]
    fauna._share_vigilance(senses, distance)  # pyright: ignore[reportPrivateUsage]
    assert senses[1, brain.Sense.THREAT_X] == pytest.approx(0.7)  # its group mate
    assert senses[2, brain.Sense.THREAT_X] == 0.0  # alone: nobody warned it


def test_hunters_of_one_group_kill_more_together(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs)
    site.add(GRAZER, [(30.0, 20.0)])
    site.add(HUNTER, [(31.0, 20.0), (30.0, 22.0), (28.5, 20.0), (40.0, 20.0)])
    fauna = site.fauna
    fauna.set_census(np.array([1, 2, 2, 2, 2]), np.array([0, 8, 8, 8, 8]))
    _, distance = fauna._separations()  # pyright: ignore[reportPrivateUsage]
    hunters = np.array([1, 4], dtype=np.intp)
    victims = np.array([0, 0], dtype=np.intp)
    factor = fauna._pack_factor(hunters, victims, distance)  # pyright: ignore[reportPrivateUsage]
    # Hunter 1 has two pack mates by the prey; the far one is helped by three (itself not).
    assert factor[0] == pytest.approx(1.0 + 2 * needs.pack_bonus)
    assert factor[1] == pytest.approx(1.0 + needs.pack_most * needs.pack_bonus)


def test_gregarious_creatures_draw_together_and_solitary_ones_apart(
    config: Config, needs: NeedsConfig
) -> None:
    def spread(gregarious: float) -> float:
        site = Site(config, needs=needs, seed=3)
        genome = with_gene(_wide(GRAZER), NeedsGene.GREGARIOUS, gregarious)
        site.add(genome, [(20.0, 20.0), (25.0, 20.0), (20.0, 25.0)], energy_share=0.45)
        site.run(6.0)
        p = site.fauna.positions
        return float(np.mean([np.hypot(*(p[a] - p[b])) for a, b in ((0, 1), (0, 2), (1, 2))]))

    assert spread(1.0) < spread(0.0)


def test_drinkers_crowding_a_source_share_it(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    crowd = [(15.6, 19.0 + 0.01 * k) for k in range(6)]  # six at one shore cell
    site.add(GRAZER, crowd, water_share=0.1)
    site.add(GRAZER, [(15.6, 21.0)], water_share=0.1)  # one alone at another
    fauna = site.fauna
    before = fauna.water.copy()
    fauna._thirst_and_drink(np.zeros(7, np.float32), 1.0 / 60.0)  # pyright: ignore[reportPrivateUsage]
    drunk = (fauna.water - before) / fauna.water_capacity
    assert drunk[6] > drunk[0] * 1.5  # the lone drinker drinks faster


# -- fights --


def _rivals(site: Site, a: tuple[float, ...], b: tuple[float, ...], **kw: float) -> tuple[int, int]:
    """Two hungry grazers of different species side by side on food."""
    first = site.add(a, [(30.0, 20.0)], energy_share=kw.get("energy_a", 0.4),
                     age_days=kw.get("age_a", 20.0))  # fmt: skip
    second = site.add(b, [(31.0, 20.0)], energy_share=kw.get("energy_b", 0.4),
                      age_days=kw.get("age_b", 20.0))  # fmt: skip
    site.fauna.set_census(np.array([1, 2]), np.array([0, 0]))
    return int(first[0]), int(second[0])


def _fight(site: Site, t_ms: int = 3_600_000) -> list[CreaturesFought]:
    fauna = site.fauna
    fauna._fight(_no_one_dead(site), t_ms)  # pyright: ignore[reportPrivateUsage]
    fought = [o for o in fauna._grown if isinstance(o, CreaturesFought)]  # pyright: ignore[reportPrivateUsage]
    fauna._grown = []  # pyright: ignore[reportPrivateUsage]
    return fought


def test_the_stronger_side_wins_and_both_pay(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs)
    strong, weak = _rivals(site, with_gene(GRAZER, Gene.ARMOUR, 0.9), GRAZER)
    fauna = site.fauna
    before = fauna.energy.copy()
    fights = _fight(site)
    assert len(fights) == 1
    assert fights[0].winners == (strong,)
    assert fights[0].losers == (weak,)
    assert fights[0].winner_strength > fights[0].loser_strength
    lost = before - fauna.energy
    capacity = fauna.body.capacity
    assert lost[0] == pytest.approx(needs.fight_cost * capacity[0], rel=1e-4)
    assert lost[1] == pytest.approx((needs.fight_cost + needs.fight_wound) * capacity[1], rel=1e-4)
    assert fauna._flee_h[1] == needs.flee_hours  # pyright: ignore[reportPrivateUsage]
    assert fauna._flee_h[0] == 0.0  # pyright: ignore[reportPrivateUsage]


@pytest.mark.parametrize(
    ("ages", "energies", "winner"),
    [((30.0, 20.0), (0.4, 0.4), 0), ((20.0, 20.0), (0.3, 0.45), 1), ((20.0, 20.0), (0.4, 0.4), 0)],
)
def test_a_tie_is_broken_by_age_then_energy_then_id(
    config: Config,
    needs: NeedsConfig,
    ages: tuple[float, float],
    energies: tuple[float, float],
    winner: int,
) -> None:
    site = Site(config, needs=needs)
    ids = _rivals(site, GRAZER, GRAZER, age_a=ages[0], age_b=ages[1],
                  energy_a=energies[0], energy_b=energies[1])  # fmt: skip
    fights = _fight(site)
    assert len(fights) == 1
    assert fights[0].winner_strength == fights[0].loser_strength
    assert fights[0].winners == (ids[winner],)


def test_the_same_pair_does_not_fight_again_within_the_cooldown(
    config: Config, needs: NeedsConfig
) -> None:
    site = Site(config, needs=needs)
    _rivals(site, GRAZER, GRAZER)
    fauna = site.fauna
    hour = 3_600_000
    assert len(_fight(site, hour)) == 1
    cooldown_h = needs.fight_cooldown_days * 24
    for later in (1, round(cooldown_h) - 1):
        fauna._flee_h[:] = 0.0  # pyright: ignore[reportPrivateUsage]
        assert _fight(site, hour + later * hour) == []  # N8: no fight without its result
    fauna._flee_h[:] = 0.0  # pyright: ignore[reportPrivateUsage]
    assert len(_fight(site, hour + round(cooldown_h + 1) * hour)) == 1


def test_no_fight_between_kin_or_between_hunter_and_prey(
    config: Config, needs: NeedsConfig
) -> None:
    site = Site(config, needs=needs)
    site.add(GRAZER, [(30.0, 20.0), (31.0, 20.0)], energy_share=0.4)
    site.fauna.set_census(np.array([1, 1]), np.array([0, 0]))  # one species
    assert _fight(site) == []
    site = Site(config, needs=needs)
    site.add(GRAZER, [(30.0, 20.0)], energy_share=0.4)
    site.add(HUNTER, [(31.0, 20.0)], energy_share=0.4)
    site.fauna.set_census(np.array([1, 2]), np.array([0, 0]))
    assert _fight(site) == []  # that is a hunt, not a fight


def test_no_fight_where_neither_needs_anything(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs)
    _rivals(site, GRAZER, GRAZER, energy_a=0.9, energy_b=0.9)
    assert _fight(site) == []


def test_a_group_fights_as_one_side(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs)
    site.add(GRAZER, [(30.0, 20.0), (29.0, 21.0), (28.0, 20.0)], energy_share=0.4)
    site.add(with_gene(GRAZER, Gene.ARMOUR, 0.9), [(31.0, 20.0)], energy_share=0.4)
    site.fauna.set_census(np.array([1, 1, 1, 2]), np.array([3, 3, 3, 0]))
    fights = _fight(site)
    assert len(fights) == 1
    assert len(fights[0].winners) == 3  # three ordinary grazers beat one armoured
    assert fights[0].losers == (int(site.fauna.ids[3]),)


def test_a_loser_left_with_nothing_dies_of_the_fight(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs)
    _, weak = _rivals(site, with_gene(GRAZER, Gene.ARMOUR, 0.9), GRAZER, energy_b=0.1)
    fights = _fight(site)
    assert fights[0].fallen == (weak,)
    fauna = site.fauna
    dead = fauna._expire(_no_one_dead(site))  # pyright: ignore[reportPrivateUsage]
    assert dead[_row(site, weak)] == Death.FOUGHT
    assert Death.FOUGHT.name.lower() == "fought"


def test_the_chronicle_tells_a_fight(config: Config) -> None:
    world = World.restore(_on(config), io.loads((FIXTURES / "v13.lzma").read_bytes()))
    world.step(DAY_S)
    alive = [r.id for r in world.species.records() if r.alive]
    first = alive[0]
    other = alive[1] if len(alive) > 1 else first
    fight = CreaturesFought(world.t_ms, 30.0, 30.0, (1, 2, 3), (4, 5, 6), first, other, 3.0, 2.0)
    told = world.witness([fight])
    entries = [e for e in told if isinstance(e, ChronicleEntry) and e.kind == "fight"]
    assert len(entries) == 1
    assert entries[0].importance == world.config.needs.fight_notable_importance
    # The same two species again within the gap: not told twice.
    again = world.witness([fight])
    assert not [e for e in again if isinstance(e, ChronicleEntry) and e.kind == "fight"]


# -- saves and N0 --


def test_off_nothing_of_step_5_is_saved(config: Config) -> None:
    world = World.restore(config, io.loads((FIXTURES / "v13.lzma").read_bytes()))
    world.step(2 * DAY_S)
    saved = world.snapshot().subsystems
    assert not {"dry_h", "dry_depth"} & set(saved["terrain"])
    assert "drought_until_ms" not in saved["weather"]
    assert "next_group" not in saved["species"]
    assert not {"memory", "group", "species", "flee_h", "fight_pairs"} & set(saved["fauna"])
    assert "fought" not in saved["fauna"]["tally"]
    assert (world.fauna.groups == 0).all()


def test_a_step_4_save_loads_with_nothing_remembered(config: Config) -> None:
    world = World.restore(_on(config), io.loads((FIXTURES / "v13.lzma").read_bytes()))
    world.step(DAY_S)
    state = world.snapshot()
    fauna = dict(state.subsystems["fauna"])
    for key in ("memory", "memory_age", "species", "group", "flee_h", "fight_pairs",
                "fight_until_h"):  # fmt: skip
        del fauna[key]
    state.subsystems["fauna"] = fauna
    again = World.restore(_on(config), state)
    assert np.isnan(again.fauna.memory).all()
    assert (again.fauna.groups == 0).all()
    again.step(DAY_S)  # and it lives on
    assert again.fauna.count > 0


def test_save_load_continue_with_places_groups_and_fights(config: Config) -> None:
    state = io.loads((FIXTURES / "v13.lzma").read_bytes())
    straight = World.restore(_on(config), state)
    straight.step(3 * DAY_S)
    halves = World.restore(_on(config), state)
    halves.step(1.5 * DAY_S)
    resumed = World.restore(_on(config), io.loads(io.dumps(halves.snapshot())))
    resumed.step(1.5 * DAY_S)
    assert resumed.state_hash() == straight.state_hash()
