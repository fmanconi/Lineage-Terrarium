"""A game's folder: who holds it, what a copy takes, where a deletion goes, what a hand-edited
profile may hold."""

from __future__ import annotations

import datetime as dt
import json
from pathlib import Path

import pytest
from lineage_server import games

SAVE = "2026-11-01T00-00-00.000Z.lzma"


def test_a_game_folder_is_held_by_one_process_at_a_time(tmp_path: Path) -> None:
    folder = tmp_path / "river"
    assert not games.is_running(folder)  # no folder, no lock file
    first, second = games.GameLock(folder), games.GameLock(folder)
    assert first.acquire()
    assert first.acquire()  # holding it already is not a refusal
    assert not second.acquire()
    assert games.is_running(folder)
    first.release()
    assert not games.is_running(folder)  # a lock file left behind is not a running game
    assert second.acquire()
    assert games.is_running(folder)
    second.release()
    second.release()  # releasing twice is harmless


def test_duplicate_does_not_copy_the_older_saves_or_the_lock(tmp_path: Path) -> None:
    src = tmp_path / "island"
    (src / "saves").mkdir(parents=True)
    older = ("2026-09-01T00-00-00.000Z.lzma", "2026-10-01T00-00-00.000Z.lzma")
    for name in (*older, SAVE, "notes.txt"):
        (src / "saves" / name).write_bytes(b"x")
    (src / games.LOCK_FILE).write_bytes(b"")
    ignore = games._skip(src)  # pyright: ignore[reportPrivateUsage]
    names = sorted(p.name for p in (src / "saves").iterdir())
    assert sorted(ignore(str(src / "saves"), names)) == list(older)
    assert ignore(str(src), ["saves", games.LOCK_FILE, "webview_profile", "profile.json"]) == [
        games.LOCK_FILE,
        "webview_profile",
    ]
    games.duplicate(tmp_path, "island", "copy")
    assert sorted(p.name for p in (tmp_path / "copy" / "saves").iterdir()) == [SAVE, "notes.txt"]
    assert not (tmp_path / "copy" / games.LOCK_FILE).exists()


def test_two_deletions_in_the_same_second_do_not_nest(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    class Frozen:
        UTC = dt.UTC

        class datetime:  # noqa: N801 - stands in for the module's class
            @staticmethod
            def now(tz: dt.tzinfo) -> dt.datetime:
                return dt.datetime(2026, 11, 1, 12, 0, 0, tzinfo=tz)

    monkeypatch.setattr(games, "dt", Frozen)
    moved: list[Path] = []
    for _ in range(3):
        (tmp_path / "a").mkdir()
        (tmp_path / "a" / "mark").write_text("x")
        moved.append(games.trash(tmp_path, "a"))
    assert len(set(moved)) == 3
    assert all((m / "mark").is_file() for m in moved)  # each folder landed whole
    assert not any((m / "a").exists() for m in moved)  # and none inside another


@pytest.mark.parametrize(
    ("field", "value", "expected"),
    [
        ("last_played", 0, None),
        ("created", 12.5, None),
        ("mode", "warp", "fast"),
        ("speed", "90", None),
        ("speed", True, None),
        ("day_minutes", [60], None),
        ("fullscreen", "yes", False),
    ],
)
def test_a_profile_with_the_wrong_kind_of_value_falls_back_to_the_default(
    tmp_path: Path, field: str, value: object, expected: object
) -> None:
    (tmp_path / games.PROFILE_FILE).write_text(json.dumps({field: value}))
    assert games.read_profile(tmp_path)[field] == expected


def test_a_profile_with_the_right_values_is_read_as_it_is(tmp_path: Path) -> None:
    kept = {
        "mode": "realtime",
        "speed": 90.0,
        "day_minutes": 60,
        "fullscreen": True,
        "created": "2026-11-01T00:00:00+00:00",
        "last_played": "2026-11-02T00:00:00+00:00",
    }
    (tmp_path / games.PROFILE_FILE).write_text(json.dumps(kept))
    profile = games.read_profile(tmp_path)
    assert {key: profile[key] for key in kept} == kept
