"""The cost of the ground (needs, phase 9): slope and forest make a step dearer, by body."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path
from typing import Any, cast

import numpy as np
import numpy.typing as npt
import pytest
from fauna_site import GRAZER, HUNTER, Site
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
    bads: list[dict[str, Any]] = [{"slope_scale": 0.0}, {"slope_cost": -1.0}, {"climb_limbs": 1.0}]
    for bad in bads:
        with pytest.raises(ConfigError):
            NeedsConfig(**bad)


def test_the_terrain_reports_its_slope(config: Config) -> None:
    world, _ = World.create(config, 5, 1_772_323_200_000)
    terrain = world.terrain
    assert np.allclose(terrain.slope, _slope_of(terrain.height))
    world.step(2 * DAY_S)  # the ground moved: the slope is read again from it
    assert np.allclose(terrain.slope, _slope_of(terrain.height))


def _slope_of(height: npt.NDArray[np.floating[Any]]) -> npt.NDArray[np.float32]:
    """The slope as the terrain computes it: the gradient's length, cell by cell."""
    # NumPy's stubs type a 2-D gradient's parts as scalars; they are arrays, one per axis.
    dy, dx = cast(
        "tuple[npt.NDArray[np.float32], npt.NDArray[np.float32]]",
        tuple(np.gradient(height.astype(np.float32))),
    )
    return np.hypot(dy, dx).astype(np.float32)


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


# -- the brain's terrain senses --


def test_the_brain_widens_to_the_ground_and_back_without_changing_its_steering() -> None:
    from lineage_sim.fauna import brain

    rng = np.random.default_rng(4)
    weights = rng.normal(0.0, 1.0, (12, brain.WEIGHT_COUNT)).astype(np.float32)
    senses = rng.normal(0.0, 1.0, (12, brain.SENSE_COUNT)).astype(np.float32)
    full = brain.fit_senses(weights, brain.TERRAIN_SENSE_COUNT)
    assert full.shape == (12, brain.TERRAIN_WEIGHT_COUNT)
    assert brain.senses_of(full) == brain.TERRAIN_SENSE_COUNT
    extra = np.zeros((12, brain.TERRAIN_SENSE_COUNT - brain.SENSE_COUNT), dtype=np.float32)
    wide_senses = np.concatenate([senses, extra], axis=1)
    expected = brain.think(weights, senses)
    np.testing.assert_allclose(brain.think(full, wide_senses), expected, rtol=1e-6, atol=1e-6)
    # Feeling the new senses moves it not at all, yet.
    wide_senses[:, brain.Sense.SLOPE_X :] = 2.0
    np.testing.assert_allclose(brain.think(full, wide_senses), expected, rtol=1e-6, atol=1e-6)
    assert (brain.narrow(full) == weights).all()
    assert brain.widen(full) is full  # already as wide as it gets
    needs_wide = brain.widen(weights)
    assert needs_wide.shape[1] == brain.NEEDS_WEIGHT_COUNT
    assert (brain.fit_senses(full, brain.NEEDS_SENSE_COUNT) == needs_wide).all()


def test_the_senses_point_to_where_the_slope_and_the_forest_rise() -> None:
    ramp = np.tile(np.linspace(0.0, 1.0, 40, dtype=np.float32), (40, 1))  # rises to the east
    flat = np.zeros((40, 40), dtype=np.float32)
    where = np.array([[20.0, 20.0]], dtype=np.float32)
    sx, sy, fx, fy = creature.terrain_senses(ramp, flat, where, 3.0)
    assert sx[0] > 0.2
    assert abs(sy[0]) < 1e-6
    assert fx[0] == 0
    assert fy[0] == 0
    sx, sy, fx, fy = creature.terrain_senses(flat, ramp.T, where, 3.0)  # a forest to the south
    assert sx[0] == 0
    assert fy[0] > 0.2
    assert abs(fx[0]) < 1e-6
    assert max(abs(float(v[0])) for v in creature.terrain_senses(ramp, ramp, where, 50.0)) < 1.0


def test_founders_keep_off_the_ground_that_costs_their_body_most(needs: NeedsConfig) -> None:
    from lineage_sim.config import parse_config
    from lineage_sim.fauna import brain

    cfg = parse_config(Path(__file__).parents[1].joinpath("config/default.toml").read_text("utf-8"))
    rng = np.random.default_rng(5)
    heavy = np.repeat(_body(size=1.0, armour=1.0, limbs=0.0), 40, axis=0)
    light = np.repeat(_body(size=0.1, armour=0.0, limbs=1.0), 40, axis=0)
    w_heavy = brain.founder_weights(rng, cfg.fauna, heavy, needs)
    w_light = brain.founder_weights(rng, cfg.fauna, light, needs)
    s = brain.TERRAIN_SENSE_COUNT
    assert w_heavy.shape[1] == brain.TERRAIN_WEIGHT_COUNT
    x = brain.direct_index(s, 0, brain.Sense.SLOPE_X)
    assert w_heavy[:, x].mean() < w_light[:, x].mean() < 0.0
    forest = brain.direct_index(s, 0, brain.Sense.FOREST_X)
    assert w_heavy[:, forest].mean() < w_light[:, forest].mean() < 0.0
    # With the cost off the brain is the needs' own, with no ground senses.
    plain = brain.founder_weights(rng, cfg.fauna, heavy, replace(needs, terrain_cost=False))
    assert plain.shape[1] == brain.NEEDS_WEIGHT_COUNT


def test_a_world_with_the_cost_on_has_wide_brains_and_saves_and_loads(config: Config) -> None:
    from lineage_sim.fauna import brain

    on = replace(config, needs=replace(config.needs, enabled=True, terrain_cost=True))
    state = io.loads((FIXTURES / "v13.lzma").read_bytes())
    world = World.restore(on, state)
    assert world.fauna.weights.shape[1] == brain.TERRAIN_WEIGHT_COUNT
    world.step(2 * DAY_S)
    saved = world.snapshot()
    again = World.restore(on, io.loads(io.dumps(saved)))
    assert again.fauna.weights.shape == world.fauna.weights.shape
    assert again.state_hash() == world.state_hash()
    # The same save read with the cost off has the needs' brains; with the needs off, the old.
    off = replace(on, needs=replace(on.needs, terrain_cost=False))
    assert World.restore(off, io.loads(io.dumps(saved))).fauna.weights.shape[1] == (
        brain.NEEDS_WEIGHT_COUNT
    )
    none = replace(on, needs=replace(on.needs, enabled=False))
    assert World.restore(none, io.loads(io.dumps(saved))).fauna.weights.shape[1] == (
        brain.WEIGHT_COUNT
    )


def test_with_the_cost_off_the_senses_knobs_change_nothing(config: Config) -> None:
    plain = _step(config)
    extreme = _step(config, instinct_terrain=50.0, terrain_sense_gain=50.0)
    assert plain.state_hash() == extreme.state_hash()


def test_a_world_with_no_creatures_saves_and_loads_with_the_needs_on(config: Config) -> None:
    """A world that has just ended is saved with nobody in it; it must open again."""
    on = replace(config, needs=replace(config.needs, enabled=True, terrain_cost=True))
    world, _ = World.create(on, 3, 1_772_323_200_000)
    assert world.fauna.count == 0
    world.step(DAY_S)
    again = World.restore(on, io.loads(io.dumps(world.snapshot())))
    assert again.fauna.count == 0
    assert again.state_hash() == world.state_hash()


# -- risk by ground and company (the refuge) --


def _refuge(needs: NeedsConfig, hunter: np.ndarray, prey: np.ndarray, slope: float, density: float):
    s = np.full(len(hunter), slope, dtype=np.float32)
    d = np.full(len(hunter), density, dtype=np.float32)
    return float(creature.refuge_factor(needs, hunter, prey, s, d)[0])


def test_a_slope_shields_a_light_climber_from_a_heavy_hunter(needs: NeedsConfig) -> None:
    heavy = _body(size=1.0, armour=1.0, limbs=0.0)
    climber = _body(size=0.1, armour=0.0, limbs=1.0)
    assert _refuge(needs, heavy, climber, 0.0, 0.0) == pytest.approx(1.0)  # flat: no shield
    on_slope = _refuge(needs, heavy, climber, 1.0, 0.0)
    assert on_slope < 1.0
    assert on_slope >= 1.0 - needs.refuge_strength  # bounded, as the refuge theory asks
    assert _refuge(needs, heavy, climber, 1.0, 0.0) < _refuge(needs, heavy, climber, 0.4, 0.0)
    # The other way round: a heavy prey on a slope is no easier than its hunter, so no shield.
    assert _refuge(needs, climber, heavy, 1.0, 0.0) == pytest.approx(1.0)


def test_a_forest_shields_a_small_body_from_a_big_one(needs: NeedsConfig) -> None:
    big, small = _body(size=1.0), _body(size=0.0)
    assert _refuge(needs, big, small, 0.0, 1.0) < 1.0
    assert _refuge(needs, small, big, 0.0, 1.0) == pytest.approx(1.0)


def test_company_dilutes_the_risk(needs: NeedsConfig) -> None:
    kin = np.array([0, 1, 2, 4, 9], dtype=np.float32)
    factor = creature.dilution_factor(needs, kin)
    assert factor[0] == pytest.approx(1.0)
    assert (np.diff(factor) <= 0).all()
    assert factor[-1] == pytest.approx(
        1.0 - needs.dilution_strength
    )  # no more beyond the full share
    assert factor[3] == factor[4]


def test_the_refuge_config_is_checked() -> None:
    assert not NeedsConfig().refuge
    bads: list[dict[str, Any]] = [
        {"refuge_strength": 1.5},
        {"dilution_strength": -0.1},
        {"dilution_cells": 0.0},
        {"dilution_full": 0},
        {"pool_bonus": -1.0},
    ]
    for bad in bads:
        with pytest.raises(ConfigError):
            NeedsConfig(**bad)


def test_with_the_refuge_off_its_knobs_change_nothing(config: Config) -> None:
    plain = _step(config)
    extreme = _step(config, refuge_strength=1.0, dilution_strength=1.0, pool_bonus=50.0)
    assert plain.state_hash() == extreme.state_hash()


def test_with_the_refuge_on_a_world_is_deterministic(config: Config) -> None:
    first = _step(config, refuge=True, terrain_cost=True)
    assert first.state_hash() == _step(config, refuge=True, terrain_cost=True).state_hash()


def _prey_risk(site: Site, prey_row: int) -> float:
    fauna = site.fauna
    _, distance = fauna._separations()  # pyright: ignore[reportPrivateUsage]
    factor = fauna._risk_factor(  # pyright: ignore[reportPrivateUsage]
        np.array([0]), np.array([prey_row]), distance
    )
    return float(factor[0])


def test_a_hunt_is_harder_on_prey_among_its_kin(config: Config, needs: NeedsConfig) -> None:
    on = replace(needs, refuge=True)
    alone = Site(config, needs=on, biomass=0.0)
    alone.add(HUNTER, [(30.0, 20.0)], energy_share=0.4)
    alone.add(GRAZER, [(31.0, 20.0)], energy_share=0.8)
    assert _prey_risk(alone, 1) == pytest.approx(1.0)
    herd = Site(config, needs=on, biomass=0.0)
    herd.add(HUNTER, [(30.0, 20.0)], energy_share=0.4)
    herd.add(GRAZER, [(31.0, 20.0)] + [(31.0 + dx, 20.0 + dy) for dx, dy in
             ((1, 0), (0, 1), (1, 1), (-1, 1))], energy_share=0.8)  # fmt: skip
    assert _prey_risk(herd, 1) == pytest.approx(1.0 - on.dilution_strength)


def test_prey_at_the_pool_is_easier_to_take(config: Config, needs: NeedsConfig) -> None:
    on = replace(needs, refuge=True)
    site = Site(config, needs=on, biomass=0.0, pond=(slice(17, 23), slice(10, 16)))
    site.add(HUNTER, [(30.0, 20.0)], energy_share=0.4)
    site.add(GRAZER, [(12.0, 19.0)], energy_share=0.8, water_share=0.1)  # thirsty, at the pond
    site.add(GRAZER, [(12.0, 25.0)], energy_share=0.8, water_share=0.9)  # watered, nearby
    assert _prey_risk(site, 1) == pytest.approx(1.0 + on.pool_bonus)
    assert _prey_risk(site, 2) == pytest.approx(1.0)
