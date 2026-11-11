"""Water (needs, ADR 0026): lakes and springs read from the terrain, and off by default."""

from __future__ import annotations

from dataclasses import replace

import numpy as np
import pytest
from lineage_sim import water
from lineage_sim.config import Config, ConfigError, NeedsConfig, parse_config
from lineage_sim.world import World
from numpy.typing import NDArray

EPOCH_UNIX_MS = 1_772_323_200_000
DAY_S = 86_400
SEA = 0.4

Grid = NDArray[np.float32]


def _island() -> Grid:
    """A 40×40 map: sea round the edge, a plateau of 0.6, and a bowl in it at rows/columns
    15…24 whose floor is 0.5, with a rim of 0.6."""
    height = np.full((40, 40), 0.1, dtype=np.float32)
    height[5:35, 5:35] = 0.6
    height[15:25, 15:25] = 0.5
    return height


def test_a_basin_holds_a_lake_and_a_slope_to_the_sea_holds_none() -> None:
    height = _island()
    lake = water.lakes(height, SEA, min_depth=0.05, min_cells=6)
    assert lake[15:25, 15:25].all()
    assert lake.sum() == 100  # the bowl, nothing else
    # Tilt the plateau so the bowl drains out over the low side: no lake.
    tilted = height.copy()
    tilted[15:25, 10:15] = 0.45
    tilted[15:25, 5:10] = 0.41
    assert not water.lakes(tilted, SEA, min_depth=0.05, min_cells=6)[15:25, 15:25].any()


def test_a_lake_is_deep_enough_and_wide_enough() -> None:
    height = _island()
    assert not water.lakes(height, SEA, min_depth=0.2, min_cells=6).any()  # only 0.1 deep
    assert not water.lakes(height, SEA, min_depth=0.05, min_cells=101).any()  # only 100 cells


def test_the_sea_is_not_fresh_water() -> None:
    assert not water.lakes(_island(), SEA, min_depth=0.05, min_cells=1)[0:5, :].any()


def _hill() -> Grid:
    """A cone 40×40 rising from the sea at 17 cells out to a peak at the middle."""
    rows, columns = np.mgrid[0:40, 0:40]
    far = np.hypot(rows - 20, columns - 20)
    return np.clip(0.75 - far * 0.02, 0.1, 1.0).astype(np.float32)


def test_springs_keep_apart_stay_on_slopes_and_off_the_lakes() -> None:
    height = _hill()
    lake = np.zeros(height.shape, dtype=bool)
    lake[18:22, 18:22] = True  # a pond on the summit
    noise = np.random.default_rng(3).random(height.shape).astype(np.float32)
    spring = water.springs(height, SEA, noise, lake, 0.15, 0.8, spacing=4)
    assert len(spring) > 1
    assert not lake[spring[:, 0], spring[:, 1]].any()
    on_land = height[spring[:, 0], spring[:, 1]] - SEA
    assert (on_land >= 0.15 * (height.max() - SEA)).all()
    assert (on_land <= 0.8 * (height.max() - SEA)).all()
    for i in range(len(spring)):
        for j in range(i):
            assert np.abs(spring[i] - spring[j]).max() > 4  # past the spacing


def test_the_same_ground_gives_the_same_water() -> None:
    height = _hill()
    lake = np.zeros(height.shape, dtype=bool)
    noise = np.random.default_rng(3).random(height.shape).astype(np.float32)
    first = water.springs(height, SEA, noise, lake, 0.15, 0.8, 4)
    again = water.springs(height, SEA, noise, lake, 0.15, 0.8, 4)
    assert (first == again).all()


def test_the_section_is_optional_and_off_when_absent(default_config_text: str) -> None:
    without = (
        default_config_text.split("[needs]")[0]
        + "[schedule]"
        + default_config_text.split("[schedule]")[1]
    )
    assert parse_config(without).needs == NeedsConfig()
    assert not parse_config(without).needs.enabled
    assert not parse_config(default_config_text).needs.enabled


@pytest.mark.parametrize("bad", ["lake_min_depth = 0.0", "lake_min_cells = 0", "spring_low = 0.9"])
def test_bad_needs_values_are_refused(default_config_text: str, bad: str) -> None:
    key = bad.split("=")[0].strip()
    lines = [
        bad if line.startswith(key + " ") else line for line in default_config_text.split("\n")
    ]
    with pytest.raises(ConfigError):
        parse_config("\n".join(lines))


def _world(config: Config, enabled: bool) -> World:
    config = replace(config, needs=replace(config.needs, enabled=enabled))
    world, _ = World.create(config, 5, EPOCH_UNIX_MS)
    return world


def test_off_there_is_no_water_and_the_world_is_unchanged(
    config: Config, default_config_text: str
) -> None:
    without = (
        default_config_text.split("[needs]")[0]
        + "[schedule]"
        + default_config_text.split("[schedule]")[1]
    )
    off, absent = _world(config, False), _world(parse_config(without), False)
    assert not off.terrain.lakes.any()
    assert len(off.terrain.springs) == 0
    for world in (off, absent):
        world.step(5 * DAY_S)
    # With the needs off, the section changes nothing about the world. (With them on, the
    # fauna saves its water from the start: test_needs.py.)
    assert absent.state_hash() == off.state_hash()


def test_on_the_island_has_lakes_and_springs_that_follow_the_ground(config: Config) -> None:
    world = _world(config, True)
    world.step(2 * DAY_S)
    terrain = world.terrain
    assert terrain.lakes.any()
    assert len(terrain.springs) > 0
    assert (terrain.height[terrain.lakes] > terrain.sea_level).all()
    before = terrain.lakes.copy()
    world.step(DAY_S)  # a day later the water is read again from the new ground
    assert terrain.lakes.shape == before.shape
