"""The launcher: its worlds, mods, the game's command line and the browser's bridge."""

from __future__ import annotations

import datetime as dt
import json
import shutil
import sys
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest
from lineage_server import desktop, games, launcher
from lineage_server.launcher import (
    DAY_MINUTES,
    DEFAULT_DAY_MINUTES,
    LAUNCHER_PAGE,
    MODES,
    SPEEDS,
    TOKEN_HEADER,
    LauncherApi,
    bridge_server,
    creature_count,
)

REPO = Path(__file__).resolve().parents[2]
SAVE = REPO / "sim" / "tests" / "fixtures" / "saves" / "v9.lzma"
TODAY = dt.date(2026, 11, 8)


class Spawned:
    def __init__(self) -> None:
        self.commands: list[list[str]] = []
        self.launched = threading.Event()

    def __call__(self, command: Sequence[str]) -> int:
        self.commands.append(list(command))
        return 4242


def _api(tmp_path: Path, spawned: Spawned | None = None, **options: Any) -> LauncherApi:
    data = tmp_path / "data"
    (data / "island" / "saves").mkdir(parents=True)
    shutil.copy(SAVE, data / "island" / "saves" / "2426-11-17T00-00-06.529Z.lzma")
    (data / "island" / "archives").mkdir()
    (data / "island" / "archives" / "world-001-seed-7.lzma").write_bytes(b"")
    (data / "fresh" / "saves").mkdir(parents=True)  # a world with no save yet
    (data / "not-a-world").mkdir()  # no saves/
    (data / "desktop.log").write_text("")
    mods = tmp_path / "mods"
    shutil.copytree(REPO / "mods" / "client" / "sample-banner", mods / "client" / "sample-banner")
    (mods / "sim" / "rainmaker").mkdir(parents=True)
    (mods / "sim" / "rainmaker" / "mod.json").write_text(json.dumps({"id": "rainmaker"}))
    spawned = spawned if spawned is not None else Spawned()
    # A built scene and a 400-year island to inherit, as on a machine that has been set up;
    # nothing of the repository's own data/ or renderer/.
    dist = tmp_path / "dist"
    dist.mkdir(exist_ok=True)
    (dist / "index.html").write_text("<p>the scene</p>")
    (tmp_path / "seed" / "saves").mkdir(parents=True, exist_ok=True)
    shutil.copy(SAVE, tmp_path / "seed" / "saves" / "2426-11-17T00-00-06.529Z.lzma")
    settings: dict[str, Any] = {
        "spawn": spawned,
        "on_launched": spawned.launched.set,
        "today": lambda: TODAY,
        "dist": dist,
        "seed_island": tmp_path / "seed",
        "shared_prefs": data / "desktop-prefs.json",
    }
    return LauncherApi(data, mods, **{**settings, **options})


def test_worlds_are_the_data_folders_with_saves(tmp_path: Path) -> None:
    worlds = {w["name"]: w for w in _api(tmp_path).list_worlds()}
    assert sorted(worlds) == ["fresh", "island"]
    island = worlds["island"]
    assert island["creatures"] == creature_count(SAVE)
    assert island["creatures"] is not None
    assert island["creatures"] > 0
    assert island["island_time"].startswith("2426-11-17T00:00:06")
    assert island["saved_at"] is not None
    assert (island["saves"], island["ended_worlds"]) == (1, 1)
    assert worlds["fresh"]["creatures"] is None
    assert worlds["fresh"]["saved_at"] is None


def test_an_unreadable_save_has_no_creature_count(tmp_path: Path) -> None:
    broken = tmp_path / "2026-01-01T00-00-00.000Z.lzma"
    broken.write_bytes(b"not a save")
    assert creature_count(broken) is None


def test_mods_are_listed_and_client_mods_switched_in_their_mod_json(tmp_path: Path) -> None:
    api = _api(tmp_path)
    mods = {m["id"]: m for m in api.list_mods()}
    assert mods["sample-banner"]["enabled"] is True
    assert mods["sample-banner"]["kind"] == "client"
    assert mods["rainmaker"]["kind"] == "sim"

    assert api.set_mod_enabled("sample-banner", False) == {
        "ok": True,
        "id": "sample-banner",
        "enabled": False,
    }
    written = json.loads((tmp_path / "mods/client/sample-banner/mod.json").read_text("utf-8"))
    assert written["enabled"] is False
    assert written["name"] == "Sample Banner"
    assert {m["id"]: m for m in api.list_mods()}["sample-banner"]["enabled"] is False
    api.set_mod_enabled("sample-banner", True)
    assert {m["id"]: m for m in api.list_mods()}["sample-banner"]["enabled"] is True

    for bad in ("rainmaker", "missing", "../sim/rainmaker", "Sample-Banner"):
        assert api.set_mod_enabled(bad, True)["ok"] is False, bad


@pytest.mark.parametrize("mode", list(MODES))
def test_launch_starts_the_desktop_app_on_the_world(tmp_path: Path, mode: str) -> None:
    spawned = Spawned()
    api = _api(tmp_path, spawned)
    result = api.launch("island", mode, True)
    assert result == {
        "ok": True,
        "pid": 4242,
        "world": "island",
        "mode": mode,
        "needs": False,
        "building": False,
    }
    (command,) = spawned.commands
    assert command[:3] == [sys.executable, "-m", "lineage_server.desktop"]

    def option(name: str) -> str:
        return command[command.index(name) + 1]

    assert Path(option("--data")) == tmp_path / "data" / "island"
    assert Path(option("--config")) == MODES[mode].config
    assert MODES[mode].config.is_file()
    assert float(option("--time-scale")) == MODES[mode].time_scale
    assert option("--years-ahead") == "400"  # the save is in 2426, today in 2026
    assert Path(option("--mods")) == tmp_path / "mods"
    assert command[-1] == "--fullscreen"
    assert spawned.launched.wait(5)  # the launcher closes


def test_launch_windowed_and_on_a_new_world(tmp_path: Path) -> None:
    spawned = Spawned()
    api = _api(tmp_path, spawned)
    assert api.launch("fresh", "fast", False)["ok"] is True
    (command,) = spawned.commands
    assert "--fullscreen" not in command
    assert command[command.index("--years-ahead") + 1] == "400"


def test_simulated_time_takes_the_chosen_speed_and_day_length(tmp_path: Path) -> None:
    spawned = Spawned()
    api = _api(tmp_path, spawned)
    assert api.launch("island", "fast", False, 360, 20)["ok"] is True
    (command,) = spawned.commands
    assert float(command[command.index("--time-scale") + 1]) == 360.0
    assert float(command[command.index("--day-minutes") + 1]) == 20.0


def test_simulated_time_defaults_and_live_time_ignores_the_pace(tmp_path: Path) -> None:
    spawned = Spawned()
    api = _api(tmp_path, spawned)
    api.launch("island", "fast", False)
    api.launch("island", "realtime", False, 360, 20)
    simulated, live = spawned.commands
    assert float(simulated[simulated.index("--time-scale") + 1]) == MODES["fast"].time_scale
    assert float(simulated[simulated.index("--day-minutes") + 1]) == DEFAULT_DAY_MINUTES
    assert float(live[live.index("--time-scale") + 1]) == 1.0
    assert "--day-minutes" not in live


def test_the_modes_offer_speeds_and_day_lengths_to_the_simulated_one(tmp_path: Path) -> None:
    modes = {m["id"]: m for m in _api(tmp_path).modes()}
    assert modes["fast"]["speeds"] == list(SPEEDS)
    assert modes["fast"]["day_minutes"] == list(DAY_MINUTES)
    assert MODES["fast"].time_scale in SPEEDS
    assert DEFAULT_DAY_MINUTES in DAY_MINUTES
    assert modes["realtime"]["speeds"] == []


def test_launch_refuses_speeds_and_day_lengths_not_offered(tmp_path: Path) -> None:
    spawned = Spawned()
    api = _api(tmp_path, spawned)
    # What a page could send: none of these is offered.
    bad: list[tuple[Any, Any]] = [(7, 60), (0, 60), (-90, 60), (True, 60), ("90", 60), (90, 45)]
    for speed, minutes in bad:
        assert api.launch("island", "fast", False, speed, minutes)["ok"] is False, speed
    assert spawned.commands == []


def test_launch_refuses_bad_worlds_and_modes(tmp_path: Path) -> None:
    spawned = Spawned()
    api = _api(tmp_path, spawned)
    for world in ("..", "../outside", "a/b", "a\\b", ".hidden", "", "x" * 80):
        assert api.launch(world, "fast", False)["ok"] is False, world
    assert api.launch("island", "warp", False)["ok"] is False
    assert spawned.commands == []
    assert not spawned.launched.is_set()


def test_a_launch_without_the_scene_built_says_so_and_starts_nothing(tmp_path: Path) -> None:
    spawned = Spawned()
    api = _api(tmp_path, spawned, dist=tmp_path / "no-dist")
    result = api.launch("island", "fast", False)
    assert result["ok"] is False
    assert "build:kiosk" in result["error"]
    assert spawned.commands == []
    assert not spawned.launched.wait(0.7)  # the launcher stays open, saying why


def test_a_game_already_running_is_not_launched_again(tmp_path: Path) -> None:
    spawned = Spawned()
    api = _api(tmp_path, spawned)
    held = games.GameLock(tmp_path / "data" / "island")  # what the running game holds
    assert held.acquire()
    try:
        result = api.launch("island", "fast", False)
        assert result["ok"] is False
        assert "already" in result["error"]
        assert spawned.commands == []
        assert api.launch("fresh", "fast", False)["ok"] is True  # another game is not held
    finally:
        held.release()
    assert api.launch("island", "fast", False)["ok"] is True


def test_a_running_game_is_not_deleted(tmp_path: Path) -> None:
    api = _api(tmp_path)
    folder = tmp_path / "data" / "island"
    held = games.GameLock(folder)
    assert held.acquire()
    try:
        result = api.delete_game("island")
        assert result["ok"] is False
        assert folder.is_dir()
    finally:
        held.release()
    assert api.delete_game("island")["ok"] is True
    assert not folder.exists()


def test_a_failed_delete_is_an_answer_not_an_exception(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(data: Path, name: str) -> Path:
        raise PermissionError("in use")

    monkeypatch.setattr(games, "trash", refuse)
    result = _api(tmp_path).delete_game("island")
    assert result["ok"] is False
    assert "in use" in result["error"]


def test_a_new_game_with_no_island_to_inherit_builds_one_and_the_launcher_waits(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(LauncherApi, "BUILD_POLL_SECONDS", 0.05)
    spawned = Spawned()
    api = _api(tmp_path, spawned, seed_island=tmp_path / "no-400-year-island")
    assert api.seed_island_ready() is False
    result = api.launch("fresh", "fast", False)  # no needs, no save, nothing to inherit
    assert result["ok"] is True
    assert result["needs"] is False
    assert result["building"] is True
    assert api.build_status()["state"] == "building"
    assert not spawned.launched.wait(0.5)
    shutil.copy(SAVE, tmp_path / "data" / "fresh" / "saves" / "2426-11-17T00-00-06.529Z.lzma")
    assert spawned.launched.wait(5)
    assert api.build_status()["state"] == "ready"


def test_a_new_game_with_an_island_to_inherit_opens_at_once(tmp_path: Path) -> None:
    spawned = Spawned()
    api = _api(tmp_path, spawned)
    assert api.seed_island_ready() is True
    result = api.launch("fresh", "fast", False)
    assert result["building"] is False
    assert spawned.launched.wait(5)


def test_a_game_that_dies_while_its_island_is_built_is_reported(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(LauncherApi, "BUILD_POLL_SECONDS", 0.05)
    spawned = Spawned()
    api = _api(
        tmp_path, spawned, seed_island=tmp_path / "no-400-year-island", alive=lambda pid: False
    )
    assert api.launch("fresh", "fast", False)["building"] is True
    deadline = time.monotonic() + 5
    while api.build_status()["state"] == "building" and time.monotonic() < deadline:
        time.sleep(0.02)
    status = api.build_status()
    assert status["state"] == "failed"
    assert "desktop.log" in status["error"]
    assert not spawned.launched.is_set()  # the window stays, with the reason
    # And the game can be tried again: a dead game holds nothing.
    assert api.launch("fresh", "fast", False)["ok"] is True


def test_a_game_building_its_island_is_not_launched_twice(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(LauncherApi, "BUILD_POLL_SECONDS", 0.05)
    spawned = Spawned()
    api = _api(tmp_path, spawned, seed_island=tmp_path / "no-400-year-island")
    assert api.launch("fresh", "fast", False)["ok"] is True
    again = api.launch("fresh", "fast", False)
    assert again["ok"] is False
    assert len(spawned.commands) == 1
    assert api.delete_game("fresh")["ok"] is False
    shutil.copy(SAVE, tmp_path / "data" / "fresh" / "saves" / "2426-11-17T00-00-06.529Z.lzma")
    assert spawned.launched.wait(5)


def test_a_speed_that_launch_would_refuse_is_not_saved(tmp_path: Path) -> None:
    api = _api(tmp_path)
    for speed in ("90", True, 7, [90]):
        result = api.save_profile("island", "fast", speed, 60, False, {})  # type: ignore[arg-type]
        assert result["ok"] is False, speed
    for minutes in ("60", True, 45):
        result = api.save_profile("island", "fast", 90, minutes, False, {})  # type: ignore[arg-type]
        assert result["ok"] is False, minutes
    assert api.save_profile("island", "fast", 90, 60, False, {})["ok"] is True
    profile = games.read_profile(tmp_path / "data" / "island")
    assert profile["speed"] == 90.0
    assert isinstance(profile["speed"], float)
    assert api.launch("island")["ok"] is True  # what was saved can be launched


def test_a_profile_edited_by_hand_with_the_wrong_types_does_not_break_the_list(
    tmp_path: Path,
) -> None:
    api = _api(tmp_path)
    folder = tmp_path / "data" / "island"
    (folder / games.PROFILE_FILE).write_text(
        json.dumps({"last_played": 0, "created": 5, "mode": "warp", "speed": "fast"})
    )
    worlds = api.list_worlds()  # sorts on last_played: it must not meet an int and a str
    assert {w["name"] for w in worlds} == {"fresh", "island"}
    profile = games.read_profile(folder)
    assert (profile["last_played"], profile["created"]) == (None, None)
    assert (profile["mode"], profile["speed"]) == ("fast", None)


def test_the_profile_modes_are_the_launchers(tmp_path: Path) -> None:
    assert games.MODE_IDS == tuple(MODES)


def test_the_app_id_names_no_one() -> None:
    assert launcher.APP_USER_MODEL_ID == desktop.APP_USER_MODEL_ID == "Lineage.Terrarium.1"


def test_a_page_that_goes_quiet_stops_the_browser_launcher(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(launcher, "BROWSER_IDLE_SECONDS", 0.2)
    monkeypatch.setattr(launcher, "BROWSER_POLL_SECONDS", 0.05)
    monkeypatch.setattr(launcher.webbrowser, "open", lambda url: True)
    api = _api(tmp_path)
    finished = threading.Event()

    def run() -> None:
        launcher._run_in_browser(api, b"<p>page</p>", threading.Event())
        finished.set()

    threading.Thread(target=run, daemon=True).start()
    assert finished.wait(5)  # nobody pinged: it ended on its own
    assert api.seconds_since_ping() > 0.2


def test_a_ping_keeps_the_launcher_alive(tmp_path: Path) -> None:
    api = _api(tmp_path)
    time.sleep(0.05)
    before = api.seconds_since_ping()
    assert api.ping() == {"ok": True}
    assert api.seconds_since_ping() < before


def test_the_browser_bridge_answers_what_it_cannot_do(tmp_path: Path) -> None:
    class Broken(LauncherApi):
        def list_worlds(self) -> list[dict[str, Any]]:
            raise OSError("the disk is gone")

    api = _api(tmp_path)
    broken = Broken(
        tmp_path / "data",
        tmp_path / "mods",
        dist=tmp_path / "dist",
        shared_prefs=tmp_path / "data" / "desktop-prefs.json",
    )
    server = bridge_server(broken, b"<p>page</p>", "s3cret")
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_address[1]}"

    def post(path: str, body: bytes, length: str | None = None) -> tuple[int, bytes]:
        req = urllib.request.Request(base + path, data=body)
        req.add_header(TOKEN_HEADER, "s3cret")
        if length is not None:
            req.add_unredirected_header("Content-Length", length)
        try:
            with urllib.request.urlopen(req, timeout=10) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    try:
        code, body = post("/api/list_worlds", b'{"args": []}')
        assert code == 500
        assert "the disk is gone" in json.loads(body)["error"]
        assert post("/api/modes", b"[1]")[0] == 400  # a body that is not an object
        assert post("/api/modes", b"{}", length="-5")[0] == 400
        assert post("/api/modes", b"{}")[0] == 200  # and the server still answers
    finally:
        server.shutdown()
        server.server_close()


def test_the_browser_bridge_serves_the_page_and_calls_the_api(tmp_path: Path) -> None:
    api = _api(tmp_path)
    server = bridge_server(api, LAUNCHER_PAGE.read_bytes(), "s3cret")
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_address[1]}"

    def request(path: str, args: Any = None, token: str | None = "s3cret") -> tuple[int, bytes]:
        data = None if args is None else json.dumps({"args": args}).encode()
        req = urllib.request.Request(base + path, data=data)
        if token is not None:
            req.add_header(TOKEN_HEADER, token)
        try:
            with urllib.request.urlopen(req, timeout=10) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    try:
        code, page = request("/?token=s3cret")
        assert code == 200
        assert b"LAUNCH" in page
        assert b"pywebview" in page
        code, body = request("/api/list_worlds", [])
        assert code == 200
        assert {w["name"] for w in json.loads(body)} == {"fresh", "island"}
        code, body = request("/api/set_mod_enabled", ["sample-banner", False])
        assert (code, json.loads(body)["enabled"]) == (200, False)
        assert request("/api/list_worlds", [], token=None)[0] == 403
        assert request("/api/list_worlds", [], token="guess")[0] == 403
        assert request("/api/_years_ahead", [], token="s3cret")[0] == 404
        assert request("/api/launch", "island", token="s3cret")[0] == 400
        assert request("/secret.txt")[0] == 404
    finally:
        server.shutdown()
        server.server_close()
