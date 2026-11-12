"""The cost of the ground (needs, phase 9): slope and forest make a step dearer, by body."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest
from lineage_sim.config import Config, ConfigError, NeedsConfig, parse_config
from lineage_sim.fauna import creature
from lineage_sim.fauna.genome import GENE_COUNT, Gene
from lineage_sim.state import io
from lineage_sim.world import World

FIXTURES = Path(__file__).parent / "fixtures" / "saves"
DAY_S = 86_400


@pytest.fixture
def needs(config: Config) -> NeedsConfig:
    return replace(config.needs, enabled=True, terrain_cost=True)


def _body(**genes: float) -> np.ndarray:
    row = np.full((1, GENE_COUNT), 0.5, dtype=np.float32)
    for name, value in genes.items():
        row[0, Gene[name.upper()]] = value
    return row


def _effort(needs: NeedsConfig, genes: np.ndarray, slope: float, density: float) -> float:
    s = np.full(len(genes), slope, dtype=np.float32)
    d = np.full(len(genes), density, dtype=np.float32)
    return float(creature.terrain_effort(needs, genes, s, d)[0])


def test_flat_bare_ground_costs_nothing_extra(needs: NeedsConfig) -> None:
    for genes in (_body(), _body(size=1.0, armour=1.0, aquatic=1.0), _body(size=0, limbs=1)):
        assert _effort(needs, genes, 0.0, 0.0) == pytest.approx(1.0)


def test_a_slope_is_hard_for_the_big_armoured_and_easy_for_the_legged(needs: NeedsConfig) -> None:
    heavy = _body(size=1.0, armour=1.0, limbs=0.0)
    light = _body(size=0.1, armour=0.0, limbs=1.0)
    assert _effort(needs, heavy, 1.0, 0.0) > _effort(needs, light, 1.0, 0.0)
    assert _effort(needs, light, 1.0, 0.0) > 1.0  # still dearer than flat
    # Legs help, alone.
    assert _effort(needs, _body(limbs=1.0), 1.0, 0.0) < _effort(needs, _body(limbs=0.0), 1.0, 0.0)
    # A steeper slope costs more.
    assert _effort(needs, heavy, 1.0, 0.0) > _effort(needs, heavy, 0.4, 0.0)


def test_a_forest_hinders_the_big_and_lets_the_small_slip_through(needs: NeedsConfig) -> None:
    big, small = _body(size=1.0), _body(size=0.0)
    assert _effort(needs, big, 0.0, 1.0) > _effort(needs, small, 0.0, 1.0) > 1.0
    assert _effort(needs, big, 0.0, 1.0) > _effort(needs, big, 0.0, 0.5)


def test_bodies_differ_in_where_they_are_cheap(needs: NeedsConfig) -> None:
    """The niches the cost is for: a small legged body is the cheaper on a mountain, a
    small one in a forest, and no body is the cheapest everywhere."""
    climber = _body(size=0.2, armour=0.0, limbs=1.0)
    giant = _body(size=1.0, armour=0.5, limbs=0.5)
    assert _effort(needs, climber, 1.0, 0.0) < _effort(needs, giant, 1.0, 0.0)
    assert _effort(needs, climber, 0.0, 1.0) < _effort(needs, giant, 0.0, 1.0)


def test_the_cost_is_in_the_config_and_checked() -> None:
    assert not NeedsConfig().terrain_cost
    for bad in ({"slope_scale": 0.0}, {"slope_cost": -1.0}, {"climb_limbs": 1.0}):
        with pytest.raises(ConfigError):
            NeedsConfig(**bad)


def test_the_terrain_reports_its_slope(config: Config) -> None:
    world, _ = World.create(config, 5, 1_772_323_200_000)
    terrain = world.terrain
    expected = np.hypot(*np.gradient(terrain.height.astype(np.float32)))
    assert np.allclose(terrain.slope, expected)
    world.step(2 * DAY_S)  # the ground moved: the slope is read again from it
    assert np.allclose(terrain.slope, np.hypot(*np.gradient(terrain.height.astype(np.float32))))


def _step(config: Config, **changes: float | bool) -> World:
    cfg = replace(config, needs=replace(config.needs, enabled=True, **changes))
    state = io.loads((FIXTURES / "v13.lzma").read_bytes())
    world = World.restore(cfg, state)
    world.step(3 * DAY_S)
    return world


def test_with_the_cost_off_its_knobs_change_nothing(config: Config) -> None:
    plain = _step(config)
    extreme = _step(config, slope_cost=50.0, forest_cost=50.0, climb_size=5.0)
    assert plain.state_hash() == extreme.state_hash()


def test_with_the_cost_on_the_creatures_burn_more(config: Config) -> None:
    cheap = _step(config)
    dear = _step(config, terrain_cost=True)
    assert dear.state_hash() != cheap.state_hash()
    assert dear.fauna.count > 0
    # The same creatures, a heavier ground: less energy left among those alive in both.
    both = np.intersect1d(cheap.fauna.ids, dear.fauna.ids)
    assert both.size >= 5  # a world switched on mid-life loses many to thirst
    in_cheap = np.isin(cheap.fauna.ids, both)
    in_dear = np.isin(dear.fauna.ids, both)
    assert dear.fauna.energy[in_dear].sum() < cheap.fauna.energy[in_cheap].sum()


def test_off_the_default_world_is_unchanged(config: Config, default_config_text: str) -> None:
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
