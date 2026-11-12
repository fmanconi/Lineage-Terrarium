"""Lineage's launcher: the desktop app's front door.

A small pixel-art window (``assets/launcher.html``) to pick a world under ``data/``, how its
time runs (live: x1 under the real sun; simulated: a speed from x10 to x360 and a day and
night of 20 minutes to 2 hours of wall clock), which user mods are on (``mods/``,
``mods/README.md``), whether the creatures have needs (hunger and thirst, groups, fights:
``profile.json`` ``needs``, docs/design/needs.md §18) and whether to open full screen; its
Launch button starts the game
(``lineage_server.desktop``) as a process of its own and closes the launcher.

The window is a ``pywebview`` one, the page calling Python through ``window.pywebview.api``
(`LauncherApi`). Without pywebview the same page opens in the default browser, served on a
loopback port, and calls the same methods over HTTP (``POST /api/<method>``, with the
launch's token in a header so no other site can call them).

Usage::

    uv run python -m lineage_server.launcher [--data data] [--mods mods] [--browser]
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import logging
import lzma
import re
import secrets
import subprocess
import sys
import threading
import time
import webbrowser
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from lineage_sim.state import io

from lineage_server import games
from lineage_server.main import DEFAULT_MODS, FAST_LIFE_CONFIG, FAST_LIFE_TIME_SCALE
from lineage_server.server import MOD_ID, find_mods
from lineage_server.store import save_instant, write_atomic

log = logging.getLogger("lineage_launcher")

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATA = REPO_ROOT / "data"
TERRARIUM_CONFIG = REPO_ROOT / "sim" / "config" / "terrarium.toml"
LAUNCHER_PAGE = Path(__file__).with_name("assets") / "launcher.html"
WINDOW_TITLE = "Lineage — Launcher"
# A world is a folder of data/: no separators, no leading dot.
WORLD_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}")
# A world with no save yet is bootstrapped by the desktop app from the 400-year island.
NEW_WORLD_YEARS_AHEAD = 400
# Added to the game window's title when its creatures have needs.
NEEDS_TITLE = " · needs on"


@dataclass(frozen=True)
class Mode:
    label: str
    config: Path
    time_scale: float


MODES: dict[str, Mode] = {
    "fast": Mode("⚡ Simulated", FAST_LIFE_CONFIG, FAST_LIFE_TIME_SCALE),
    "realtime": Mode("🌿 Live", TERRARIUM_CONFIG, 1.0),
}
# The simulated island's choices: how fast it runs (sim seconds per real second) and how
# long one day and night last on the wall clock. Live is x1 under the real sun of Pisa.
SPEEDS: tuple[float, ...] = (10.0, 30.0, 90.0, 180.0, 360.0)
DAY_MINUTES: tuple[float, ...] = (20.0, 60.0, 120.0)
DEFAULT_DAY_MINUTES = 60.0

Spawn = Callable[[Sequence[str]], int]


def spawn_detached(command: Sequence[str]) -> int:
    """Start ``command`` in the repository, detached from the launcher; returns its pid."""
    options: dict[str, Any] = {
        "cwd": REPO_ROOT,
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "close_fds": True,
    }
    if sys.platform == "win32":
        options["creationflags"] = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        options["start_new_session"] = True
    return subprocess.Popen(list(command), **options).pid


def creature_count(save: Path) -> int | None:
    """How many creatures a save holds, read from its state tree without building a world;
    None for a save that cannot be read."""
    try:
        tree = io.decode(lzma.decompress(save.read_bytes(), format=lzma.FORMAT_XZ))
        return len(tree["subsystems"]["fauna"]["ids"])
    except Exception:
        log.warning("could not count the creatures of %s", save, exc_info=True)
        return None


class LauncherApi:
    """What the launcher's page calls. pywebview exposes every public method; state is kept
    in private attributes so it does not walk into them."""

    def __init__(
        self,
        data: Path = DEFAULT_DATA,
        mods: Path = DEFAULT_MODS,
        *,
        spawn: Spawn = spawn_detached,
        on_launched: Callable[[], None] = lambda: None,
        today: Callable[[], dt.date] = dt.date.today,
    ) -> None:
        self._data = data
        self._mods = mods
        self._spawn = spawn
        self._on_launched = on_launched
        self._today = today
        self._counts: dict[tuple[Path, float], int | None] = {}

    # --- Worlds ---------------------------------------------------------------------------

    def list_worlds(self) -> list[dict[str, Any]]:
        """Every folder of ``data/`` holding saves: its name, the creatures of its newest
        save, the island's date in that save and when it was written. Newest played first."""
        worlds: list[dict[str, Any]] = []
        if not self._data.is_dir():
            return worlds
        for folder in sorted(self._data.iterdir(), key=lambda p: p.name):
            saves_dir = folder / "saves"
            if not WORLD_NAME.fullmatch(folder.name):
                continue
            # A game is a folder with saves, or one made here and not yet played.
            if not saves_dir.is_dir() and not (folder / games.PROFILE_FILE).is_file():
                continue
            saves = (
                sorted(p for p in saves_dir.iterdir() if save_instant(p.name) is not None)
                if saves_dir.is_dir()
                else []
            )
            archives = folder / "archives"
            ended = len(list(archives.glob("*.lzma"))) if archives.is_dir() else 0
            world: dict[str, Any] = {
                "name": folder.name,
                "saves": len(saves),
                "ended_worlds": ended,
                "creatures": None,
                "island_time": None,
                "saved_at": None,
                "profile": games.read_profile(folder),
                "mods": games.mods_state(folder, self._data / "desktop-prefs.json"),
            }
            if saves:
                newest = saves[-1]
                mtime = newest.stat().st_mtime
                key = (newest, mtime)
                if key not in self._counts:
                    self._counts[key] = creature_count(newest)
                instant = save_instant(newest.name)
                world["creatures"] = self._counts[key]
                world["island_time"] = instant.isoformat() if instant is not None else None
                world["saved_at"] = dt.datetime.fromtimestamp(mtime, tz=dt.UTC).isoformat()
            worlds.append(world)
        worlds.sort(key=lambda w: w["profile"]["last_played"] or w["saved_at"] or "", reverse=True)
        return worlds

    def last_game(self) -> str | None:
        """The game played last (by its profile, else by its newest save), or None."""
        worlds = self.list_worlds()
        return str(worlds[0]["name"]) if worlds else None

    # --- Games: a world with how it is played ----------------------------------------------

    def builtin_mods(self) -> list[dict[str, Any]]:
        """The scene's built-in mods the launcher can switch for a game."""
        return games.builtin_mods()

    def save_profile(
        self,
        name: str,
        mode: str,
        speed: float | None,
        day_minutes: float | None,
        fullscreen: bool,
        mods: dict[str, bool],
        needs: bool | None = None,
    ) -> dict[str, Any]:
        """Keep how a game is played: pace, window, which built-in mods are on and whether
        its creatures have needs (None: as the profile has it)."""
        problem = self._check_game(name, mode, speed, day_minutes, mods, needs)
        if problem is not None:
            return {"ok": False, "error": problem}
        folder = self._data / name
        profile = games.read_profile(folder)
        profile.update(
            mode=mode,
            speed=speed if mode == "fast" else None,
            day_minutes=day_minutes if mode == "fast" else None,
            fullscreen=bool(fullscreen),
            mods=mods,
        )
        if needs is not None:
            profile["needs"] = needs
        profile["created"] = profile["created"] or games.now()
        games.write_profile(folder, profile)
        return {"ok": True, "name": name}

    def new_game(
        self,
        name: str,
        mode: str = "fast",
        speed: float | None = None,
        day_minutes: float | None = None,
        fullscreen: bool = False,
        mods: dict[str, bool] | None = None,
        needs: bool = False,
    ) -> dict[str, Any]:
        """Make a new game. Without the needs it starts on the 400-year island the first time
        it is played; with them an island is evolved for it under the needs (desktop.py,
        ``bootstrap_fast_world``)."""
        if not isinstance(name, str) or not WORLD_NAME.fullmatch(name):
            return {"ok": False, "error": "a name needs letters, digits, - _ . (no spaces)"}
        if (self._data / name).exists():
            return {"ok": False, "error": f"there is already a game called {name!r}"}
        return self.save_profile(name, mode, speed, day_minutes, fullscreen, mods or {}, needs)

    def duplicate_game(self, source: str, name: str) -> dict[str, Any]:
        """Copy a game under another name: its newest save, profile and preferences."""
        for value in (source, name):
            if not isinstance(value, str) or not WORLD_NAME.fullmatch(value):
                return {"ok": False, "error": f"not a game name: {value!r}"}
        if not (self._data / source).is_dir():
            return {"ok": False, "error": f"no game called {source!r}"}
        if (self._data / name).exists():
            return {"ok": False, "error": f"there is already a game called {name!r}"}
        games.duplicate(self._data, source, name)
        return {"ok": True, "name": name}

    def delete_game(self, name: str) -> dict[str, Any]:
        """Put a game in ``data/_trash/``; nothing is removed for good."""
        if not isinstance(name, str) or not WORLD_NAME.fullmatch(name):
            return {"ok": False, "error": f"not a game name: {name!r}"}
        if not (self._data / name).is_dir():
            return {"ok": False, "error": f"no game called {name!r}"}
        moved = games.trash(self._data, name)
        return {"ok": True, "moved_to": str(moved)}

    def _check_game(
        self,
        name: str,
        mode: str,
        speed: float | None,
        day_minutes: float | None,
        mods: dict[str, bool],
        needs: bool | None = None,
    ) -> str | None:
        if not isinstance(name, str) or not WORLD_NAME.fullmatch(name):
            return f"not a game name: {name!r}"
        if needs is not None and not isinstance(needs, bool):
            return f"needs must be true or false, not {needs!r}"
        if mode not in MODES:
            return f"not a mode: {mode!r}"
        if mode == "fast":
            if speed is not None and float(speed) not in SPEEDS:
                return f"not a speed: {speed!r}"
            if day_minutes is not None and float(day_minutes) not in DAY_MINUTES:
                return f"not a day length: {day_minutes!r}"
        known = {m["id"] for m in games.builtin_mods()}
        if not isinstance(mods, dict) or any(
            k not in known or not isinstance(v, bool) for k, v in mods.items()
        ):
            return "mods must be a map of known built-in mod ids to true or false"
        return None

    # --- Mods -----------------------------------------------------------------------------

    def list_mods(self) -> list[dict[str, Any]]:
        """Every user mod, as ``/api/mods`` lists it, with ``enabled`` always given."""
        return [
            {**mod, "enabled": mod.get("enabled", True) is not False} for mod in self._mods_found()
        ]

    def set_mod_enabled(self, mod_id: str, enabled: bool) -> dict[str, Any]:
        """Keep a client mod in the scene or out of it (``enabled`` in its ``mod.json``)."""
        if not isinstance(mod_id, str) or not MOD_ID.fullmatch(mod_id):
            return {"ok": False, "error": "not a mod id"}
        if not any(m["id"] == mod_id and m["kind"] == "client" for m in self._mods_found()):
            return {"ok": False, "error": f"no client mod {mod_id!r}"}
        path = self._mods / "client" / mod_id / "mod.json"
        meta = json.loads(path.read_text(encoding="utf-8"))
        meta["enabled"] = bool(enabled)
        write_atomic(path, (json.dumps(meta, indent=2, ensure_ascii=False) + "\n").encode())
        return {"ok": True, "id": mod_id, "enabled": bool(enabled)}

    def _mods_found(self) -> list[dict[str, Any]]:
        return find_mods(self._mods) if self._mods.is_dir() else []

    # --- Launching ------------------------------------------------------------------------

    def modes(self) -> list[dict[str, Any]]:
        """The two ways time runs; the simulated one lists its speeds and day lengths."""
        return [
            {
                "id": key,
                "label": mode.label,
                "time_scale": mode.time_scale,
                "speeds": list(SPEEDS) if key == "fast" else [],
                "day_minutes": list(DAY_MINUTES) if key == "fast" else [],
                "default_day_minutes": DEFAULT_DAY_MINUTES if key == "fast" else None,
            }
            for key, mode in MODES.items()
        ]

    def command(
        self,
        world_name: str,
        mode: str,
        fullscreen: bool,
        speed: float | None = None,
        day_minutes: float | None = None,
        prefs: Path | None = None,
        config: Path | None = None,
        needs: bool = False,
    ) -> list[str]:
        """The desktop app's command line for a world, a pace and a window. ``speed`` and
        ``day_minutes`` apply to the simulated mode only (None: its defaults). ``prefs`` is
        the game's own preferences file; ``config`` replaces the mode's config (the game's
        own, written with the needs on); ``needs`` says so in the window's title."""
        if not isinstance(world_name, str) or not WORLD_NAME.fullmatch(world_name):
            raise ValueError(f"not a world name: {world_name!r}")
        if mode not in MODES:
            raise ValueError(f"not a mode: {mode!r}")
        chosen = MODES[mode]
        time_scale = chosen.time_scale
        pace: list[str] = []
        if mode == "fast":
            if speed is not None:
                if not isinstance(speed, int | float) or float(speed) not in SPEEDS:
                    raise ValueError(f"not a speed: {speed!r}")
                time_scale = float(speed)
            minutes = DEFAULT_DAY_MINUTES if day_minutes is None else day_minutes
            if not isinstance(minutes, int | float) or float(minutes) not in DAY_MINUTES:
                raise ValueError(f"not a day length: {day_minutes!r}")
            pace = ["--day-minutes", repr(float(minutes))]
        folder = self._data / world_name
        command = [
            sys.executable,
            "-m",
            "lineage_server.desktop",
            "--data",
            str(folder),
            "--config",
            str(chosen.config if config is None else config),
            "--time-scale",
            repr(time_scale),
            *pace,
            "--years-ahead",
            str(self._years_ahead(folder)),
            "--mods",
            str(self._mods),
            "--title",
            f"Lineage: {world_name}" + (NEEDS_TITLE if needs else ""),
        ]
        if prefs is not None:
            command += ["--prefs", str(prefs)]
        if fullscreen:
            command.append("--fullscreen")
        return command

    def launch(
        self,
        world_name: str,
        mode: str | None = None,
        fullscreen: bool | None = None,
        speed: float | None = None,
        day_minutes: float | None = None,
    ) -> dict[str, Any]:
        """Start the game on ``world_name`` and close the launcher. What is not given comes
        from the game's profile (its pace and window), else the defaults."""
        valid = isinstance(world_name, str) and WORLD_NAME.fullmatch(world_name) is not None
        folder = self._data / world_name if valid else None
        profile = games.read_profile(folder) if folder is not None else dict(games.DEFAULT_PROFILE)
        chosen: str = str(profile["mode"]) if mode is None else mode
        if fullscreen is None:
            fullscreen = bool(profile["fullscreen"])
        if chosen == "fast":
            speed = profile["speed"] if speed is None else speed
            day_minutes = profile["day_minutes"] if day_minutes is None else day_minutes
        try:
            # Checked first, so a bad request writes nothing.
            self.command(world_name, chosen, bool(fullscreen), speed, day_minutes)
            assert folder is not None
            prefs = games.prepare_prefs(folder, self._data / "desktop-prefs.json", profile["mods"])
            needs = bool(profile["needs"])
            config: Path | None = None
            if needs:
                # Written anew at each launch, so it follows default.toml as the code changes.
                config = games.write_needs_config(
                    folder, MODES[chosen].config, bool(profile["terrain_cost"])
                )
            else:
                # A config left from a time the needs were on is not this game's any more.
                (folder / games.NEEDS_CONFIG_FILE).unlink(missing_ok=True)
            command = self.command(
                world_name,
                chosen,
                bool(fullscreen),
                speed,
                day_minutes,
                prefs=prefs,
                config=config,
                needs=needs,
            )
            # The launcher's mod choices are in the prefs now; in play, M is the one to change them.
            profile["mods"] = {}
            profile["last_played"] = games.now()
            profile["created"] = profile["created"] or games.now()
            games.write_profile(folder, profile)
        except ValueError as error:
            return {"ok": False, "error": str(error)}
        log.info("launching %s", command)
        try:
            pid = self._spawn(command)
        except OSError as error:
            log.exception("could not start the game")
            return {"ok": False, "error": str(error)}
        # A game with the needs and no world yet evolves its island first (a few minutes):
        # the launcher stays open, saying so, until the island's first save is written.
        building = needs and not self._saves(folder)
        if building:
            threading.Thread(
                target=self._close_when_saved, args=(folder,), name="launcher-wait", daemon=True
            ).start()
        else:
            # Close after the page has had its answer.
            threading.Timer(0.5, self._on_launched).start()
        return {
            "ok": True,
            "pid": pid,
            "world": world_name,
            "mode": chosen,
            "needs": needs,
            "building": building,
        }

    # How often, and how long at most, the launcher looks for a new island's first save.
    BUILD_POLL_SECONDS = 2.0
    BUILD_WAIT_SECONDS = 20 * 60.0

    def _close_when_saved(self, folder: Path) -> None:
        waited = 0.0
        while waited < self.BUILD_WAIT_SECONDS and not self._saves(folder):
            time.sleep(self.BUILD_POLL_SECONDS)
            waited += self.BUILD_POLL_SECONDS
        self._on_launched()

    @staticmethod
    def _saves(folder: Path) -> list[dt.datetime]:
        saves_dir = folder / "saves"
        if not saves_dir.is_dir():
            return []
        return [i for p in saves_dir.iterdir() if (i := save_instant(p.name)) is not None]

    def _years_ahead(self, folder: Path) -> int:
        """How far ahead of today the island's calendar runs: the wall clock is shifted so
        that the newest save is not in its future (the 400-year island lives in 2426)."""
        instants = self._saves(folder)
        if not instants:
            return NEW_WORLD_YEARS_AHEAD
        return max(0, max(instants).year - self._today().year)


# --- Without pywebview: the page in the browser, the API over loopback HTTP ---------------

BRIDGE_METHODS = (
    "list_worlds",
    "last_game",
    "builtin_mods",
    "save_profile",
    "new_game",
    "duplicate_game",
    "delete_game",
    "list_mods",
    "set_mod_enabled",
    "modes",
    "launch",
)
TOKEN_HEADER = "X-Launcher-Token"


def bridge_server(api: LauncherApi, page: bytes, token: str) -> ThreadingHTTPServer:
    """An HTTP server on a free loopback port: ``GET /`` the page, ``POST /api/<method>``
    with ``{"args": [...]}`` and the token header calls ``api``'s method."""

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path.split("?", 1)[0] not in ("/", "/index.html"):
                self._send(HTTPStatus.NOT_FOUND, b"not found\n", "text/plain")
                return
            self._send(HTTPStatus.OK, page, "text/html; charset=utf-8")

        def do_POST(self) -> None:
            name = self.path.removeprefix("/api/")
            if self.headers.get(TOKEN_HEADER) != token:
                self._send(HTTPStatus.FORBIDDEN, b"{}", "application/json")
                return
            if not self.path.startswith("/api/") or name not in BRIDGE_METHODS:
                self._send(HTTPStatus.NOT_FOUND, b"{}", "application/json")
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                body = json.loads(self.rfile.read(length) or b"{}")
                args = body.get("args", [])
                if not isinstance(args, list):
                    raise ValueError("args is not a list")
                result = getattr(api, name)(*args)
            except (ValueError, TypeError) as error:
                self._send(
                    HTTPStatus.BAD_REQUEST,
                    json.dumps({"error": str(error)}).encode(),
                    "application/json",
                )
                return
            self._send(HTTPStatus.OK, json.dumps(result).encode(), "application/json")

        def _send(self, status: HTTPStatus, body: bytes, kind: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: Any) -> None:
            log.debug(format, *args)

    return ThreadingHTTPServer(("127.0.0.1", 0), Handler)


def _run_in_browser(api: LauncherApi, page: bytes, closed: threading.Event) -> None:
    token = secrets.token_urlsafe(16)
    server = bridge_server(api, page, token)
    url = f"http://127.0.0.1:{server.server_address[1]}/?token={token}"
    thread = threading.Thread(target=server.serve_forever, name="launcher-bridge", daemon=True)
    thread.start()
    log.info("launcher at %s", url)
    webbrowser.open(url)
    try:
        closed.wait()
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()
        server.server_close()


APP_USER_MODEL_ID = "Federico.Lineage.Terrarium.1"


def _set_app_user_model_id() -> None:
    try:
        import sys

        if sys.platform == "win32":
            import ctypes

            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_USER_MODEL_ID)
    except Exception:
        pass


def main(argv: list[str] | None = None) -> None:
    _set_app_user_model_id()
    parser = argparse.ArgumentParser(description="Pick a world, a pace and mods; launch Lineage.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="the worlds' folders")
    parser.add_argument("--mods", type=Path, default=DEFAULT_MODS, help="mods/README.md")
    parser.add_argument("--browser", action="store_true", help="open in the browser, not a window")
    args = parser.parse_args(argv)
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )

    page = LAUNCHER_PAGE.read_bytes()
    closed = threading.Event()
    window: Any = None

    def on_launched() -> None:
        closed.set()
        if window is not None:
            window.destroy()

    api = LauncherApi(args.data.resolve(), args.mods.resolve(), on_launched=on_launched)

    webview: Any = None
    if not args.browser:
        try:
            import webview  # pyright: ignore[reportMissingImports] - Optional: without it the page opens in the browser.
        except ImportError:
            log.info("pywebview is not installed: opening the launcher in the browser")
    if webview is None:
        _run_in_browser(api, page, closed)
        return

    window = webview.create_window(
        WINDOW_TITLE,
        html=page.decode("utf-8"),
        js_api=api,
        width=900,
        height=760,
        min_size=(720, 600),
        background_color="#10081c",
    )
    webview.start(debug=False)


if __name__ == "__main__":
    main()
