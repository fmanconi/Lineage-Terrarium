"""Thirst and the satiated rest (needs, ADR 0026, phase 3): the water reserve, drinking, the
brain's water senses, rest, and that a world with the needs off is unchanged (N0)."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest
from fauna_site import GRAZER, HUNTER, Site, with_gene
from lineage_sim import water
from lineage_sim.config import Config, NeedsConfig, parse_config
from lineage_sim.events import CreaturesDied
from lineage_sim.fauna import brain
from lineage_sim.fauna.genome import Gene
from lineage_sim.fauna.population import Death
from lineage_sim.state import io
from lineage_sim.world import World

FIXTURES = Path(__file__).parent / "fixtures" / "saves"
EPOCH_UNIX_MS = 1_772_323_200_000
DAY_S = 86_400
# A pond of 6 × 6 cells at rows 17…22, columns 10…15 of the 40 × 60 site.
POND = (slice(17, 23), slice(10, 16))


@pytest.fixture
def needs(config: Config) -> NeedsConfig:
    return replace(config.needs, enabled=True)


def _on(config: Config) -> Config:
    return replace(config, needs=replace(config.needs, enabled=True))


# -- the brain --


def test_a_widened_brain_steers_as_before_while_it_feels_no_thirst() -> None:
    rng = np.random.default_rng(1)
    weights = rng.normal(0.0, 1.0, (20, brain.WEIGHT_COUNT)).astype(np.float32)
    senses = rng.normal(0.0, 1.0, (20, brain.SENSE_COUNT)).astype(np.float32)
    wide = brain.widen(weights)
    assert wide.shape == (20, brain.NEEDS_WEIGHT_COUNT)
    extra = np.zeros((20, brain.NEEDS_SENSE_COUNT - brain.SENSE_COUNT), dtype=np.float32)
    wide_senses = np.concatenate([senses, extra], axis=1)
    np.testing.assert_allclose(
        brain.think(wide, wide_senses), brain.think(weights, senses), rtol=1e-6, atol=1e-6
    )
    # Its weights from the new senses are zero: thirst moves it not at all, yet.
    wide_senses[:, brain.Sense.WATER :] = 3.0
    np.testing.assert_allclose(
        brain.think(wide, wide_senses), brain.think(weights, senses), rtol=1e-6, atol=1e-6
    )
    assert (brain.narrow(wide) == weights).all()
    assert brain.narrow(weights) is weights
    assert brain.widen(wide) is wide


def test_learned_gains_land_on_the_same_senses_in_both_brains() -> None:
    rng = np.random.default_rng(2)
    weights = rng.normal(0.0, 1.0, (5, brain.WEIGHT_COUNT)).astype(np.float32)
    learned = rng.normal(0.0, 1.0, (5, brain.LEARNED_COUNT)).astype(np.float32)
    narrow = brain.with_learned(weights, learned)
    wide = brain.with_learned(brain.widen(weights), learned)
    assert (brain.narrow(wide) == narrow).all()


def test_founders_go_to_water_only_with_the_needs_on(config: Config, needs: NeedsConfig) -> None:
    genes = np.repeat(np.array([GRAZER], dtype=np.float32), 4, axis=0)
    off = brain.founder_weights(np.random.default_rng(3), config.fauna, genes)
    assert off.shape == (4, brain.WEIGHT_COUNT)
    on = brain.founder_weights(np.random.default_rng(3), config.fauna, genes, needs)
    assert on.shape == (4, brain.NEEDS_WEIGHT_COUNT)
    s = brain.NEEDS_SENSE_COUNT
    for output, sense in ((0, brain.Sense.WATER_X), (1, brain.Sense.WATER_Y)):
        drive = on[:, brain.direct_index(s, output, sense)]
        assert (drive > needs.instinct_water - 1.0).all()


# -- the map of the nearest water --


def test_the_nearest_water_is_found_within_its_reach() -> None:
    rng = np.random.default_rng(4)
    sources = rng.random((30, 40)) < 0.01
    near_r, near_c = water.nearest_source(sources, max_cells=8)
    points = np.argwhere(sources)
    for r in range(30):
        for c in range(40):
            true = np.hypot(points[:, 0] - r, points[:, 1] - c).min()
            if near_r[r, c] < 0:
                assert true > 8 - 1.0  # none found: none was clearly in reach
                continue
            assert sources[near_r[r, c], near_c[r, c]]
            found = np.hypot(near_r[r, c] - r, near_c[r, c] - c)
            assert found <= 8.0
            assert found <= true + 1.0  # approximate, never by a whole cell


def test_the_map_of_the_water_is_read_once_per_water(needs: NeedsConfig, config: Config) -> None:
    site = Site(config, needs=needs, pond=POND)
    first = site.terrain.nearest_water(13)
    assert site.terrain.nearest_water(13)[0] is first[0]  # kept while the water stands
    assert site.terrain.fresh_water[POND].all()


# -- thirst and drinking --


def test_without_water_a_creature_dies_of_thirst(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, biomass=0.0)  # no water, no fresh plants to chew
    ids = site.add(GRAZER, [(30.0, 20.0)], water_share=0.05)
    outputs = site.run(12.0)
    assert site.alive(ids) == 0
    died = [o for o in outputs if isinstance(o, CreaturesDied)]
    assert died
    assert died[0].causes == ("thirst",)
    assert site.fauna.tally.thirst == 1
    assert site.fauna.tally.deaths == 1
    assert site.fauna.tally.starved == 0


def test_by_the_pond_a_creature_drinks_its_fill(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    ids = site.add(GRAZER, [(12.0, 19.0)], water_share=0.2)
    site.run(1.0)
    assert site.alive(ids) == 1
    share = site.fauna.water / site.fauna.water_capacity
    assert share[0] > 0.9


def test_a_thirsty_founder_walks_to_water_it_senses(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    ids = site.add(GRAZER, [(22.0, 19.5)], water_share=0.15)  # 7 cells east of the pond
    start = float(site.fauna.positions[0, 0])
    site.run(6.0)
    assert site.alive(ids) == 1
    assert float(site.fauna.positions[0, 0]) < start - 3.0  # it went west, to the water
    assert site.fauna.water[0] / site.fauna.water_capacity[0] > 0.5


def test_the_water_sense_is_felt_only_when_thirsty(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    site.add(GRAZER, [(22.0, 19.5)], water_share=0.9)
    site.add(GRAZER, [(22.0, 20.5)], water_share=0.1)
    fauna = site.fauna
    senses = np.zeros((2, brain.SENSE_COUNT), dtype=np.float32)
    wide = fauna._sense_needs(senses)  # pyright: ignore[reportPrivateUsage]
    assert wide.shape == (2, brain.NEEDS_SENSE_COUNT)
    np.testing.assert_allclose(wide[:, brain.Sense.WATER], [0.9, 0.1], atol=1e-6)
    assert wide[0, brain.Sense.WATER_X] == 0.0
    assert wide[0, brain.Sense.WATER_Y] == 0.0
    assert wide[1, brain.Sense.WATER_X] < -0.5  # the pond lies west
    urgency = 1.0 - 0.1 / needs.thirst_share
    pull = np.hypot(wide[1, brain.Sense.WATER_X], wide[1, brain.Sense.WATER_Y])
    assert pull == pytest.approx(urgency, abs=1e-5)


def test_meat_quenches_thirst_and_more_for_hunters(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, biomass=0.0)
    hunter = site.add(HUNTER, [(30.0, 20.0)], energy_share=0.3, water_share=0.3)
    nibbler = site.add(with_gene(HUNTER, Gene.DIET, 0.3), [(30.0, 25.0)], water_share=0.3)
    fauna = site.fauna
    fauna._meat = np.array([100.0, 100.0], dtype=np.float32)  # pyright: ignore[reportPrivateUsage]
    fauna._meal = fauna._meat.copy()  # pyright: ignore[reportPrivateUsage]
    before = fauna.water.copy()
    fauna._water_from_food()  # pyright: ignore[reportPrivateUsage]
    gained = fauna.water - before
    assert (gained > 0).all()
    order = {int(i): k for k, i in enumerate(fauna.ids)}
    assert gained[order[int(hunter[0])]] > 2.0 * gained[order[int(nibbler[0])]]


def test_newborns_are_born_with_water_full(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    site.add(GRAZER, [(12.0, 19.0), (12.5, 19.0)], energy_share=0.95, idle_days=10.0)
    site.run(2.0)
    fauna = site.fauna
    assert fauna.tally.births > 0
    young = fauna.age_hours < 2.0
    assert young.any()
    full = fauna.water_capacity[young]
    assert (fauna.water[young] >= 0.95 * full).all()


# -- the satiated rest --


def test_the_satiated_stand_still_and_the_needy_roam(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    sated = site.add(GRAZER, [(40.0, 10.0)], energy_share=0.95, water_share=1.0)
    needy = site.add(GRAZER, [(40.0, 30.0)], energy_share=0.4, water_share=1.0)
    fauna = site.fauna
    start = fauna.positions.copy()
    site.run(1.0)
    moved = np.hypot(*(fauna.positions - start).T)
    order = {int(i): k for k, i in enumerate(fauna.ids)}
    assert fauna.resting[order[int(sated[0])]]
    assert not fauna.resting[order[int(needy[0])]]
    assert moved[order[int(sated[0])]] < 0.02
    assert moved[order[int(needy[0])]] > 0.5


def test_a_resting_creature_still_goes_to_a_mate(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=POND)
    # Two satiated adults ready to breed, 6 cells apart: rest does not stop them meeting.
    # (Past the wait between broods, short of the days after which the lonely clone.)
    site.add(GRAZER, [(38.0, 10.0), (44.0, 10.0)], energy_share=0.95, idle_days=3.0)
    fauna = site.fauna
    site.run(1.0 / 6.0)  # one tick
    assert fauna.count == 2
    assert fauna.resting.all()
    site.run(1.0)
    if fauna.tally.births == 0:
        apart = float(np.hypot(*(fauna.positions[0] - fauna.positions[1])))
        assert apart < 4.0  # they walked toward each other
    site.run(3.0)
    assert fauna.tally.births > 0


# -- saves and N0 --


def test_off_the_world_is_saved_as_before(config: Config, default_config_text: str) -> None:
    without = (
        default_config_text.split("[needs]")[0]
        + "[schedule]"
        + default_config_text.split("[schedule]")[1]
    )
    absent = parse_config(without)
    state = io.loads((FIXTURES / "v13.lzma").read_bytes())
    worlds = [World.restore(c, state) for c in (config, absent)]
    for world in worlds:
        world.step(DAY_S)
    assert worlds[0].state_hash() == worlds[1].state_hash()
    fauna = worlds[0].fauna.get_state()
    assert "water" not in fauna
    assert "thirst" not in fauna["tally"]
    assert set(fauna) == set(state.subsystems["fauna"])
    assert fauna["weights"].shape[1] == brain.WEIGHT_COUNT


def test_an_old_save_loads_with_the_needs_on(config: Config) -> None:
    state = io.loads((FIXTURES / "v13.lzma").read_bytes())
    world = World.restore(_on(config), state)
    fauna = world.fauna
    assert fauna.count > 0
    np.testing.assert_array_equal(fauna.water, fauna.water_capacity)  # read as full
    assert fauna.weights.shape == (fauna.count, brain.NEEDS_WEIGHT_COUNT)
    s = brain.NEEDS_SENSE_COUNT
    new = [
        brain.direct_index(s, output, sense)
        for output in (0, 1)
        for sense in (brain.Sense.WATER, brain.Sense.WATER_X, brain.Sense.WATER_Y)
    ]
    assert (fauna.weights[:, new] == 0.0).all()  # new senses, zero weights
    world.step(DAY_S)
    saved = world.fauna.get_state()
    assert "water" in saved
    assert "thirst" in saved["tally"]
    again = World.restore(_on(config), world.snapshot())
    assert again.state_hash() == world.state_hash()


def test_two_runs_with_the_needs_on_are_the_same(config: Config) -> None:
    state = io.loads((FIXTURES / "v13.lzma").read_bytes())
    hashes: list[str] = []
    for _ in range(2):
        world = World.restore(_on(config), state)
        world.step(2 * DAY_S)
        hashes.append(world.state_hash())
    assert hashes[0] == hashes[1]


def test_save_load_continue_with_the_needs_on(config: Config) -> None:
    state = io.loads((FIXTURES / "v13.lzma").read_bytes())
    straight = World.restore(_on(config), state)
    straight.step(2 * DAY_S)
    halves = World.restore(_on(config), state)
    halves.step(DAY_S)
    resumed = World.restore(_on(config), io.loads(io.dumps(halves.snapshot())))
    resumed.step(DAY_S)
    assert resumed.state_hash() == straight.state_hash()


def test_thirst_is_a_cause_of_death_apart() -> None:
    assert Death.THIRST.name.lower() == "thirst"
    assert len({d.value for d in Death}) == len(Death)


@pytest.mark.parametrize("bad", ["water_rate = 0.0", "thirst_share = 1.5", "drink_cells = -1.0"])
def test_bad_thirst_values_are_refused(default_config_text: str, bad: str) -> None:
    from lineage_sim.config import ConfigError

    key = bad.split("=")[0].strip()
    lines = [
        bad if line.startswith(key + " ") else line for line in default_config_text.split("\n")
    ]
    with pytest.raises(ConfigError):
        parse_config("\n".join(lines))
