"""The needs switched on per game from the launcher (docs/design/needs.md §18)."""

from __future__ import annotations

import dataclasses
import json
import threading
import time
import tomllib
from pathlib import Path
from typing import Any

import pytest
from lineage_server import games
from lineage_server.launcher import MODES, NEEDS_TITLE, LauncherApi
from lineage_sim.config import parse_config

SAVE = "2026-11-01T00-00-00.000Z.lzma"


def _launcher(tmp_path: Path, data: Path, **options: Any) -> LauncherApi:
    """A launcher over ``data`` with a built scene, a 400-year island to inherit and shared
    preferences in ``data``: nothing of the repository's own ``data/`` or ``renderer/``."""
    dist = tmp_path / "dist"
    dist.mkdir(exist_ok=True)
    (dist / "index.html").write_text("<p>the scene</p>")
    seed = tmp_path / "seed" / "saves"
    seed.mkdir(parents=True, exist_ok=True)
    (seed / SAVE).write_bytes(b"x")
    options.setdefault("on_launched", lambda: None)
    return LauncherApi(
        data,
        tmp_path / "mods",
        dist=dist,
        seed_island=seed.parent,
        shared_prefs=data / "desktop-prefs.json",
        **options,
    )


def _settle(api: LauncherApi) -> None:
    """Wait until the launcher is done watching the island of the game it just started."""
    for _ in range(500):
        if api.build_status()["state"] != "building":
            return
        time.sleep(0.01)
    raise AssertionError("the launcher still waits for the island")


@pytest.fixture
def made(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> tuple[LauncherApi, Path, list[list[str]]]:
    data = tmp_path / "data"
    data.mkdir()
    spawned: list[list[str]] = []

    def spawn(command: object) -> int:
        spawned.append(list(command))  # type: ignore[call-overload]
        return 1

    # The stand-in game dies at once: a second launch is then not refused as 'still running'.
    monkeypatch.setattr(LauncherApi, "BUILD_POLL_SECONDS", 0.01)
    api = _launcher(tmp_path, data, spawn=spawn, alive=lambda _pid: False)
    return api, data, spawned


def _arg(command: list[str], flag: str) -> str:
    return command[command.index(flag) + 1]


def test_the_modes_configs_have_no_needs_of_their_own() -> None:
    # The derived config appends default.toml's [needs]; a mode's own section would clash.
    for mode in MODES.values():
        assert "needs" not in tomllib.loads(mode.config.read_text(encoding="utf-8"))


@pytest.mark.parametrize("mode", sorted(MODES))
@pytest.mark.parametrize("terrain_cost", [False, True])
def test_the_derived_config_is_the_mode_with_the_needs_on(mode: str, terrain_cost: bool) -> None:
    base = MODES[mode].config
    text = games.needs_config_text(base, terrain_cost)
    derived = parse_config(text)
    plain = parse_config(base.read_text(encoding="utf-8"))
    default = parse_config(games.DEFAULT_CONFIG.read_text(encoding="utf-8"))
    assert derived.needs.enabled
    assert derived.needs.terrain_cost is terrain_cost
    # Every other [needs] key is default.toml's ...
    expected = dataclasses.replace(default.needs, enabled=True, terrain_cost=terrain_cost)
    assert derived.needs == expected
    # ... and every other section the mode's.
    assert dataclasses.replace(derived, needs=plain.needs) == plain


def test_the_derived_config_refuses_a_mode_that_has_needs(tmp_path: Path) -> None:
    base = tmp_path / "mode.toml"
    base.write_text(
        MODES["fast"].config.read_text(encoding="utf-8") + "\n[needs]\nenabled = false\n",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="already has"):
        games.needs_config_text(base)


def test_old_profiles_read_the_needs_off_and_bad_values_as_off(tmp_path: Path) -> None:
    old = tmp_path / "old"
    old.mkdir()
    (old / games.PROFILE_FILE).write_text(json.dumps({"mode": "fast"}), encoding="utf-8")
    assert games.read_profile(old)["needs"] is False
    assert games.read_profile(old)["terrain_cost"] is False
    odd = tmp_path / "odd"
    odd.mkdir()
    (odd / games.PROFILE_FILE).write_text(
        json.dumps({"needs": "yes", "terrain_cost": 1}), encoding="utf-8"
    )
    assert games.read_profile(odd)["needs"] is False
    assert games.read_profile(odd)["terrain_cost"] is False
    games.write_profile(odd, {"needs": True, "terrain_cost": True})
    assert games.read_profile(odd)["needs"] is True
    assert games.read_profile(odd)["terrain_cost"] is True


def test_a_game_without_needs_launches_with_the_config_of_before(made) -> None:  # type: ignore[no-untyped-def]
    api, data, spawned = made
    for mode in MODES:
        name = f"plain-{mode}"
        assert api.new_game(name, mode)["ok"]
        assert games.read_profile(data / name)["needs"] is False
        assert api.launch(name)["ok"]
        command = spawned[-1]
        assert command == api.command(name, mode, False, prefs=data / name / games.PREFS_FILE)
        assert _arg(command, "--config") == str(MODES[mode].config)
        assert _arg(command, "--title") == f"Lineage: {name}"
        assert not (data / name / games.NEEDS_CONFIG_FILE).exists()


def test_a_game_with_needs_launches_with_its_own_config(made) -> None:  # type: ignore[no-untyped-def]
    api, data, spawned = made
    assert api.new_game("thirsty", "fast", 90.0, 60.0, False, {}, True)["ok"]
    assert games.read_profile(data / "thirsty")["needs"] is True
    result = api.launch("thirsty")
    assert result["ok"]
    assert result["needs"] is True
    command = spawned[-1]
    config = data / "thirsty" / games.NEEDS_CONFIG_FILE
    assert _arg(command, "--config") == str(config)
    assert _arg(command, "--title") == f"Lineage: thirsty{NEEDS_TITLE}"
    parsed = parse_config(config.read_text(encoding="utf-8"))
    assert parsed.needs.enabled
    assert not parsed.needs.terrain_cost
    assert not list(config.parent.glob("*.tmp"))  # written atomically


def test_the_derived_config_is_written_anew_at_every_launch(made) -> None:  # type: ignore[no-untyped-def]
    api, data, _ = made
    api.new_game("thirsty", "realtime", needs=True)
    config = data / "thirsty" / games.NEEDS_CONFIG_FILE
    config.write_text("stale", encoding="utf-8")
    api.launch("thirsty")
    _settle(api)
    assert config.read_text(encoding="utf-8") == games.needs_config_text(MODES["realtime"].config)
    # terrain_cost is set in the profile file only.
    profile = games.read_profile(data / "thirsty")
    profile["terrain_cost"] = True
    games.write_profile(data / "thirsty", profile)
    api.launch("thirsty")
    _settle(api)
    assert parse_config(config.read_text(encoding="utf-8")).needs.terrain_cost


def test_switching_the_needs_off_drops_the_games_config(made) -> None:  # type: ignore[no-untyped-def]
    api, data, spawned = made
    api.new_game("thirsty", needs=True)
    api.launch("thirsty")
    _settle(api)
    assert (data / "thirsty" / games.NEEDS_CONFIG_FILE).is_file()
    assert api.save_profile("thirsty", "fast", None, None, False, {}, False)["ok"]
    api.launch("thirsty")
    assert not (data / "thirsty" / games.NEEDS_CONFIG_FILE).exists()
    assert _arg(spawned[-1], "--config") == str(MODES["fast"].config)


def test_saving_a_profile_without_needs_keeps_them(made) -> None:  # type: ignore[no-untyped-def]
    api, data, _ = made
    api.new_game("thirsty", needs=True)
    # The page's older calls give no needs: the profile keeps what it had.
    assert api.save_profile("thirsty", "fast", 30.0, None, False, {})["ok"]
    assert games.read_profile(data / "thirsty")["needs"] is True


def test_the_needs_must_be_true_or_false(made) -> None:  # type: ignore[no-untyped-def]
    api, data, _ = made
    assert not api.new_game("bad", needs="yes")["ok"]  # type: ignore[arg-type]
    assert not (data / "bad").exists()
    api.new_game("good")
    assert not api.save_profile("good", "fast", None, None, False, {}, 1)["ok"]  # type: ignore[arg-type]
    assert games.read_profile(data / "good")["needs"] is False


def test_an_old_world_switched_on_keeps_its_saves(made) -> None:  # type: ignore[no-untyped-def]
    api, data, spawned = made
    folder = data / "island"
    (folder / "saves").mkdir(parents=True)
    (folder / "saves" / SAVE).write_bytes(b"x")
    assert api.save_profile("island", "fast", None, None, False, {}, True)["ok"]
    assert api.launch("island")["ok"]
    assert (folder / "saves" / SAVE).read_bytes() == b"x"
    assert _arg(spawned[-1], "--config") == str(folder / games.NEEDS_CONFIG_FILE)
    [world] = api.list_worlds()
    assert world["profile"]["needs"] is True


def test_a_new_island_with_needs_keeps_the_launcher_open_until_it_is_saved(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = tmp_path / "data"
    data.mkdir()
    closed = threading.Event()
    api = _launcher(tmp_path, data, spawn=lambda _c: 1, on_launched=closed.set)
    monkeypatch.setattr(LauncherApi, "BUILD_POLL_SECONDS", 0.05)
    api.new_game("thirsty", needs=True)
    result = api.launch("thirsty")
    assert result["building"] is True
    assert not closed.wait(0.6)  # still evolving: the launcher says so and stays
    (data / "thirsty" / "saves").mkdir()
    (data / "thirsty" / "saves" / SAVE).write_bytes(b"x")
    assert closed.wait(2.0)
    # Once it has a world, it opens as any other game.
    closed.clear()
    assert api.launch("thirsty")["building"] is False
    assert closed.wait(2.0)
