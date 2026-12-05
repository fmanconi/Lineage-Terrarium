"""Games: a world plus how it is played; new, duplicated, trashed, launched with its own prefs."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from lineage_server import games
from lineage_server.launcher import LauncherApi

SAVE = (
    "2026-11-01T00-00-00.000Z.lzma"  # any name `save_instant` reads; the content is not read here
)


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


@pytest.fixture
def made(tmp_path: Path) -> tuple[LauncherApi, Path, list[list[str]]]:
    data = tmp_path / "data"
    data.mkdir()
    spawned: list[list[str]] = []

    def spawn(command: object) -> int:
        spawned.append(list(command))  # type: ignore[call-overload]
        return 1

    api = _launcher(tmp_path, data, spawn=spawn)
    return api, data, spawned


def _old_world(data: Path, name: str = "island") -> Path:
    folder = data / name
    (folder / "saves").mkdir(parents=True)
    (folder / "saves" / SAVE).write_bytes(b"x")
    return folder


def test_the_manifest_lists_the_builtin_mods() -> None:
    ids = {m["id"] for m in games.builtin_mods()}
    assert {"pack-warfare", "christmas-yule", "health-bars", "fauna-analyst"} <= ids


def test_a_new_game_has_a_profile_and_no_saves_and_is_listed(made) -> None:  # type: ignore[no-untyped-def]
    api, data, _ = made
    result = api.new_game("river", "fast", 90.0, 60.0, False, {"pack-warfare": False})
    assert result["ok"]
    assert (data / "river" / games.PROFILE_FILE).is_file()
    [world] = api.list_worlds()
    assert world["name"] == "river"
    assert world["saves"] == 0
    assert world["profile"]["speed"] == 90.0
    assert world["mods"]["pack-warfare"] is False  # the profile's choice
    assert world["mods"]["health-bars"] is True  # the manifest's default


def test_a_new_game_refuses_bad_names_taken_names_and_bad_values(made) -> None:  # type: ignore[no-untyped-def]
    api, data, _ = made
    _old_world(data)
    assert not api.new_game("two words")["ok"]
    assert not api.new_game("island")["ok"]
    assert not api.new_game("river", "fast", 7.0)["ok"]
    assert not api.new_game("river", "fast", 90.0, 33.0)["ok"]
    assert not api.new_game("river", "fast", None, None, False, {"no-such-mod": True})["ok"]
    assert not api.new_game("river", "warp")["ok"]
    assert not (data / "river").exists()


def test_launch_uses_the_profile_and_the_games_own_prefs(made) -> None:  # type: ignore[no-untyped-def]
    api, data, spawned = made
    (data / "desktop-prefs.json").write_text(
        json.dumps({"lineage_biophony_settings_v1": '{"volume":0.7}'}), encoding="utf-8"
    )
    api.new_game("river", "fast", 360.0, 20.0, True, {"pack-warfare": False})
    assert api.launch("river")["ok"]
    [command] = spawned
    assert float(command[command.index("--time-scale") + 1]) == 360.0
    assert float(command[command.index("--day-minutes") + 1]) == 20.0
    assert command[-1] == "--fullscreen"
    prefs = Path(command[command.index("--prefs") + 1])
    assert prefs == data / "river" / games.PREFS_FILE
    saved = json.loads(prefs.read_text(encoding="utf-8"))
    assert saved["lineage_biophony_settings_v1"] == '{"volume":0.7}'  # copied, not moved
    assert json.loads(saved[games.MODS_PREF_KEY]) == {"pack-warfare": False}
    assert (data / "desktop-prefs.json").is_file()
    assert api.last_game() == "river"
    assert games.read_profile(data / "river")["last_played"] is not None


def test_two_games_keep_their_mods_apart(made) -> None:  # type: ignore[no-untyped-def]
    api, _, spawned = made
    api.new_game("a", "fast", None, None, False, {"pack-warfare": False})
    api.new_game("b", "fast", None, None, False, {"pack-warfare": True})
    api.launch("a")
    api.launch("b")
    mods = [
        json.loads(
            json.loads(Path(c[c.index("--prefs") + 1]).read_text(encoding="utf-8"))[
                games.MODS_PREF_KEY
            ]
        )
        for c in spawned
    ]
    assert mods[0]["pack-warfare"] is False
    assert mods[1]["pack-warfare"] is True


def test_launching_an_old_world_writes_a_profile_and_leaves_its_saves(made) -> None:  # type: ignore[no-untyped-def]
    api, data, spawned = made
    folder = _old_world(data)
    assert api.launch("island", "realtime", False)["ok"]
    assert (folder / "saves" / SAVE).read_bytes() == b"x"
    assert games.read_profile(folder)["last_played"] is not None
    assert "--prefs" in spawned[0]


def test_a_bad_launch_writes_nothing(made) -> None:  # type: ignore[no-untyped-def]
    api, data, spawned = made
    assert not api.launch("river", "fast", False, 7.0)["ok"]
    assert not api.launch("../escape", "fast")["ok"]
    assert not spawned
    assert not (data / "river").exists()


def test_duplicate_copies_the_newest_save_and_the_profile(made) -> None:  # type: ignore[no-untyped-def]
    api, data, _ = made
    folder = _old_world(data)
    (folder / "saves" / "2026-10-01T00-00-00.000Z.lzma").write_bytes(b"old")
    (folder / "webview_profile").mkdir()
    (folder / "webview_profile" / "cache").write_bytes(b"c")
    api.save_profile("island", "fast", 30.0, 120.0, False, {"health-bars": False})
    assert api.duplicate_game("island", "copy")["ok"]
    saves = sorted(p.name for p in (data / "copy" / "saves").iterdir())
    assert saves == [SAVE]
    assert games.read_profile(data / "copy")["speed"] == 30.0
    assert games.read_profile(data / "copy")["last_played"] is None
    assert not (data / "copy" / "webview_profile").exists()
    assert (folder / "saves" / "2026-10-01T00-00-00.000Z.lzma").is_file()  # the original untouched
    assert not api.duplicate_game("island", "copy")["ok"]
    assert not api.duplicate_game("nothing", "other")["ok"]


def test_delete_moves_to_the_trash_and_removes_nothing(made) -> None:  # type: ignore[no-untyped-def]
    api, data, _ = made
    folder = _old_world(data)
    result = api.delete_game("island")
    assert result["ok"]
    assert not folder.exists()
    [moved] = (data / games.TRASH).iterdir()
    assert (moved / "saves" / SAVE).read_bytes() == b"x"
    assert api.list_worlds() == []  # the trash is not a game
    assert not api.delete_game("island")["ok"]
    assert not api.delete_game("../data")["ok"]


def test_the_last_game_is_the_one_played_last(made) -> None:  # type: ignore[no-untyped-def]
    api, _, _ = made
    assert api.last_game() is None
    api.new_game("a")
    api.new_game("b")
    api.launch("a")
    assert api.last_game() == "a"
    api.launch("b")
    assert api.last_game() == "b"


def test_a_game_not_yet_launched_shows_the_shared_prefs_mods(made) -> None:  # type: ignore[no-untyped-def]
    api, data, _ = made
    (data / "desktop-prefs.json").write_text(
        json.dumps({games.MODS_PREF_KEY: '{"health-bars":false}'}), encoding="utf-8"
    )
    _old_world(data)
    [world] = api.list_worlds()
    assert world["mods"]["health-bars"] is False
