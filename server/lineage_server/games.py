"""Games: a world's folder under ``data/`` plus what the launcher keeps about how to play it.

A *game* is one folder of ``data/`` (its saves, ``saves/``, are the world; the folder's name
is the game's name) with two small files beside them, both optional:

* ``profile.json``: how it is played (live or simulated, the speed and the length of a day,
  full screen), whether its creatures have needs (``needs``: hunger and thirst, groups,
  fights; ``terrain_cost``, the cost of the ground, set in the file only), which of the
  scene's built-in mods are on, with when it was last played;
* ``prefs.json``: the desktop app's own preferences for this game (sound, settings, the mods'
  switches), passed to it as ``--prefs`` so two games never share them.

The launcher writes the profile; before a launch it copies the profile's mods into the
prefs, so the game starts the way its profile says. The first time an old world is launched
its prefs are a copy (never a move) of the shared ones. Deleting a game moves its folder to
``data/_trash/`` and never removes anything.

A game with ``needs`` on is played with a ``config.toml`` of its own, written in its folder
at every launch (`write_needs_config`): the mode's config with default.toml's ``[needs]``
section switched on (docs/design/needs.md §18).
"""

from __future__ import annotations

import datetime as dt
import json
import re
import shutil
import sys
import tomllib
from pathlib import Path
from typing import IO, Any

from lineage_sim.config import parse_config

from lineage_server.store import save_instant, write_atomic

PROFILE_FILE = "profile.json"
PREFS_FILE = "prefs.json"
LOCK_FILE = "running.lock"
TRASH = "_trash"
# The two ways time runs (the launcher's MODES, kept equal to them by its tests).
MODE_IDS = ("fast", "realtime")
NEEDS_CONFIG_FILE = "config.toml"
DEFAULT_CONFIG = Path(__file__).resolve().parents[2] / "sim" / "config" / "default.toml"
MODS_PREF_KEY = "lineage_mods_state_v1"
MANIFEST = (
    Path(__file__).resolve().parents[2] / "renderer" / "src" / "mods" / "builtin-manifest.json"
)

DEFAULT_PROFILE: dict[str, Any] = {
    "mode": "fast",
    "speed": None,
    "day_minutes": None,
    "fullscreen": False,
    # The needs (ADR 0026): off for every game made before them, on for new ones in the
    # launcher's form. terrain_cost (needs.md §17) is not offered in the launcher.
    "needs": False,
    "terrain_cost": False,
    "mods": {},
    "created": None,
    "last_played": None,
}
# The profile's switches: anything but true or false reads as off.
BOOL_SWITCHES = ("needs", "terrain_cost")


def now() -> str:
    return dt.datetime.now(dt.UTC).isoformat(timespec="microseconds")


def builtin_mods() -> list[dict[str, Any]]:
    """The scene's built-in mods (id, name, description, default), as the renderer's
    manifest lists them; empty if it is missing."""
    try:
        data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [m for m in data if isinstance(m, dict) and isinstance(m.get("id"), str)]


def read_profile(folder: Path) -> dict[str, Any]:
    """The game's profile, with the defaults for whatever is missing or unreadable."""
    profile = dict(DEFAULT_PROFILE)
    profile["mods"] = {}
    try:
        data = json.loads((folder / PROFILE_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return profile
    if isinstance(data, dict):
        for key in DEFAULT_PROFILE:
            if key in data:
                profile[key] = data[key]
    # A profile edited by hand may hold the wrong kind of value: back to the default, so the
    # launcher's list and its sort never meet a type they cannot handle.
    for key in ("created", "last_played"):
        if not isinstance(profile[key], str):
            profile[key] = None
    if profile["mode"] not in MODE_IDS:
        profile["mode"] = DEFAULT_PROFILE["mode"]
    for key in ("speed", "day_minutes"):
        value = profile[key]
        if isinstance(value, bool) or not isinstance(value, int | float):
            profile[key] = None
    if not isinstance(profile["fullscreen"], bool):
        profile["fullscreen"] = False
    mods = profile["mods"]
    profile["mods"] = (
        {str(k): v for k, v in mods.items() if isinstance(v, bool)}
        if isinstance(mods, dict)
        else {}
    )
    # A switch that is not true or false is read as off, as it was before it existed.
    for key in BOOL_SWITCHES:
        if not isinstance(profile[key], bool):
            profile[key] = False
    return profile


def needs_section(terrain_cost: bool = False, default: Path = DEFAULT_CONFIG) -> str:
    """default.toml's ``[needs]`` section, comments and all, with ``enabled`` on and
    ``terrain_cost`` as asked; every other key keeps default.toml's value."""
    text = default.read_text(encoding="utf-8")
    start = re.search(r"^\[needs\][ \t]*$", text, flags=re.MULTILINE)
    if start is None:
        raise ValueError(f"{default} has no [needs] section")
    following = re.search(r"^\[", text[start.end() :], flags=re.MULTILINE)
    section = text[start.start() : start.end() + following.start() if following else len(text)]
    section, enabled = re.subn(r"^enabled = false$", "enabled = true", section, flags=re.MULTILINE)
    if enabled != 1:
        raise ValueError(f"[needs] in {default} does not say enabled = false once")
    if terrain_cost:
        section, cost = re.subn(
            r"^terrain_cost = false$", "terrain_cost = true", section, flags=re.MULTILINE
        )
        if cost != 1:
            raise ValueError(f"[needs] in {default} does not say terrain_cost = false once")
    return section.rstrip() + "\n"


def needs_config_text(
    base: Path, terrain_cost: bool = False, default: Path = DEFAULT_CONFIG
) -> str:
    """The text of a game's config with the needs on: ``base`` (the mode's config, which must
    not have a ``[needs]`` section of its own) followed by `needs_section`. Checked by
    ``parse_config`` before it is returned."""
    text = base.read_text(encoding="utf-8")
    if "needs" in tomllib.loads(text):
        raise ValueError(f"{base} already has a [needs] section")
    derived = (
        f"# Written by the launcher at every launch of this game: {base.name} with default.toml's\n"
        "# [needs] section switched on (docs/design/needs.md §18). Edits here are overwritten.\n\n"
        + text.rstrip()
        + "\n\n"
        + needs_section(terrain_cost, default)
    )
    config = parse_config(derived)
    if not config.needs.enabled or config.needs.terrain_cost != terrain_cost:
        raise ValueError("the derived config does not switch the needs as asked")
    return derived


def write_needs_config(
    folder: Path, base: Path, terrain_cost: bool = False, default: Path = DEFAULT_CONFIG
) -> Path:
    """Write ``folder/config.toml`` (atomically, anew at each launch, so it never falls
    behind default.toml) and return it."""
    text = needs_config_text(base, terrain_cost, default)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / NEEDS_CONFIG_FILE
    write_atomic(path, text.encode("utf-8"))
    return path


def write_profile(folder: Path, profile: dict[str, Any]) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    clean = {key: profile.get(key, DEFAULT_PROFILE[key]) for key in DEFAULT_PROFILE}
    write_atomic(folder / PROFILE_FILE, (json.dumps(clean, indent=2) + "\n").encode())


def _read_prefs(path: Path) -> dict[str, str]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {str(k): v for k, v in data.items() if isinstance(v, str)}


def prepare_prefs(folder: Path, shared: Path, mods: dict[str, bool]) -> Path:
    """Make ``folder/prefs.json`` ready for a launch and return it. A game that has none
    starts from a copy of the ``shared`` prefs; the profile's ``mods`` are then written
    over the mods' switches (those it does not name keep whatever the game had)."""
    path = folder / PREFS_FILE
    prefs = _read_prefs(path) if path.is_file() else _read_prefs(shared)
    if mods:
        try:
            state = json.loads(prefs.get(MODS_PREF_KEY, "{}"))
        except ValueError:
            state = {}
        if not isinstance(state, dict):
            state = {}
        state.update(mods)
        prefs[MODS_PREF_KEY] = json.dumps(state, separators=(",", ":"))
    folder.mkdir(parents=True, exist_ok=True)
    write_atomic(path, (json.dumps(prefs, indent=1, sort_keys=True) + "\n").encode())
    return path


def mods_state(folder: Path, shared: Path | None = None) -> dict[str, bool]:
    """The built-in mods' switches the game will start with: the manifest's defaults, the
    game's own prefs (the shared ones if it has none yet) over them, then the profile's choices."""
    state = {m["id"]: bool(m.get("default", True)) for m in builtin_mods()}
    own = folder / PREFS_FILE
    # A game that has not been launched yet will start from the shared prefs.
    prefs = _read_prefs(own) if own.is_file() or shared is None else _read_prefs(shared)
    try:
        saved = json.loads(prefs.get(MODS_PREF_KEY, "{}"))
    except ValueError:
        saved = {}
    if isinstance(saved, dict):
        state.update({k: v for k, v in saved.items() if k in state and isinstance(v, bool)})
    state.update({k: v for k, v in read_profile(folder)["mods"].items() if k in state})
    return state


def trash(data: Path, name: str) -> Path:
    """Move a game's folder to ``data/_trash/<name>-<stamp>`` and return where it went (a
    ``-2``, ``-3``... is added when that name is taken, so a folder never lands inside one)."""
    source = data / name
    target_dir = data / TRASH
    target_dir.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now(dt.UTC).strftime("%Y%m%d-%H%M%S")
    target = target_dir / f"{name}-{stamp}"
    taken = 1
    while target.exists():
        taken += 1
        target = target_dir / f"{name}-{stamp}-{taken}"
    shutil.move(str(source), str(target))
    return target


def duplicate(data: Path, source: str, name: str) -> None:
    """Copy a game under a new name: its profile, its prefs and its newest save, with the
    archives of worlds that ended. Older saves are not copied (they can be large)."""
    src, dst = data / source, data / name
    shutil.copytree(src, dst, ignore=_skip(src), dirs_exist_ok=False)
    profile = read_profile(dst)
    profile["created"], profile["last_played"] = now(), None
    write_profile(dst, profile)


def _skip(src: Path) -> Any:
    """What ``copytree`` leaves behind: the window's profile, the running lock and every
    save but the newest."""

    def ignore(directory: str, names: list[str]) -> list[str]:
        here = Path(directory)
        if here == src:
            return [n for n in names if n in ("webview_profile", LOCK_FILE)]
        if here == src / "saves":
            dated = [(i, n) for n in names if (i := save_instant(n)) is not None]
            newest = max(dated)[1] if dated else None
            return [n for _, n in dated if n != newest]
        return []

    return ignore


class GameLock:
    """An exclusive lock on a game's folder, held for as long as the game runs: the desktop
    app takes it before it touches the saves, so a second copy of the same game (a launcher
    pressed again while the first sits in the tray) stops instead of two islands saving over
    each other. The operating system lets go of it when the process ends, however it ends."""

    def __init__(self, folder: Path) -> None:
        self._path = folder / LOCK_FILE
        self._file: IO[bytes] | None = None

    def acquire(self) -> bool:
        """Take the lock; False when another process holds it."""
        if self._file is not None:
            return True
        self._path.parent.mkdir(parents=True, exist_ok=True)
        file = open(self._path, "a+b")  # noqa: SIM115 - kept open for as long as the lock is held
        try:
            _lock(file)
        except OSError:
            file.close()
            return False
        self._file = file
        return True

    def release(self) -> None:
        if self._file is not None:
            try:
                _unlock(self._file)
            finally:
                self._file.close()
                self._file = None


def _lock(file: IO[bytes]) -> None:
    if sys.platform == "win32":
        import msvcrt

        file.seek(0)
        msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)  # pyright: ignore[reportAttributeAccessIssue]
    else:
        import fcntl

        fcntl.flock(file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)


def _unlock(file: IO[bytes]) -> None:
    if sys.platform == "win32":
        import msvcrt

        file.seek(0)
        msvcrt.locking(file.fileno(), msvcrt.LK_UNLCK, 1)  # pyright: ignore[reportAttributeAccessIssue]
    else:
        import fcntl

        fcntl.flock(file.fileno(), fcntl.LOCK_UN)


def is_running(folder: Path) -> bool:
    """Whether a game is being played from ``folder`` (its lock is held by a process)."""
    if not (folder / LOCK_FILE).is_file():
        return False
    probe = GameLock(folder)
    if not probe.acquire():
        return True
    probe.release()
    return False
