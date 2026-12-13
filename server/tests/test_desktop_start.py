"""How the desktop app refuses to start: no scene built, the game already being played."""

from __future__ import annotations

import argparse
import logging
from pathlib import Path

import pytest
from lineage_server import desktop, games


def _args(tmp_path: Path, built: bool) -> argparse.Namespace:
    dist = tmp_path / "dist"
    dist.mkdir(exist_ok=True)
    if built:
        (dist / "index.html").write_text("<p>the scene</p>")
    return argparse.Namespace(dist=dist, data=tmp_path / "game")


def test_a_second_copy_of_a_running_game_stops_before_it_touches_the_saves(
    tmp_path: Path,
) -> None:
    args = _args(tmp_path, built=True)
    held = games.GameLock(args.data)  # the first copy, sitting in the tray
    assert held.acquire()
    try:
        with pytest.raises(SystemExit) as stop:
            desktop._run_desktop(args)  # pyright: ignore[reportPrivateUsage]
    finally:
        held.release()
    assert "already being played" in str(stop.value.code)
    assert not (args.data / "saves").exists()


def test_the_lock_is_let_go_when_the_game_ends(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    args = _args(tmp_path, built=True)
    monkeypatch.setattr(desktop, "_play", lambda a: None)
    desktop._run_desktop(args)  # pyright: ignore[reportPrivateUsage]
    assert not games.is_running(args.data)


def test_a_refusal_is_in_the_log_not_only_on_a_screen_nobody_sees(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(desktop, "REPO_ROOT", tmp_path)  # its data/desktop.log
    args = _args(tmp_path, built=False)
    opened: list[logging.Handler] = []

    def config(**kwargs: object) -> None:
        # pytest has handlers on the root logger, so the real basicConfig would do nothing and
        # leave the log file open: keep the handlers main() builds and close them after.
        opened.extend(kwargs["handlers"])  # type: ignore[arg-type]

    monkeypatch.setattr(logging, "basicConfig", config)
    try:
        with caplog.at_level(logging.ERROR, logger="lineage_desktop"), pytest.raises(SystemExit):
            desktop.main(["--data", str(args.data), "--dist", str(args.dist)])
    finally:
        for handler in opened:
            handler.close()
    assert any("Missing renderer build" in r.getMessage() for r in caplog.records)
