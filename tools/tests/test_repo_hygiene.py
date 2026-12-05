"""Hygiene of what ships beside the code: deploy scripts and units, the kiosk config,
the licence notice. Cheap checks that keep the files honest (no wall clock, no network)."""

import os
import re
import shutil
import subprocess
import tomllib
from pathlib import Path
from typing import Any

import pytest

from tools.runs import REPO_ROOT

DEPLOY = REPO_ROOT / "deploy"
CONFIG = REPO_ROOT / "sim" / "config"


def _tracked_modes() -> dict[str, str]:
    """Git mode of every tracked file under deploy/ (empty when git is not available)."""
    git = shutil.which("git")
    if git is None:
        return {}
    done = subprocess.run(
        [git, "ls-files", "-s", "--", "deploy"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    modes: dict[str, str] = {}
    for line in done.stdout.splitlines():
        meta, _, path = line.partition("\t")
        modes[path] = meta.split()[0]
    return modes


def _shell_scripts() -> list[Path]:
    return sorted(p for p in DEPLOY.rglob("*.sh") if p.is_file())


def _flatten(table: dict[str, Any], prefix: str = "") -> dict[str, Any]:
    flat: dict[str, Any] = {}
    for key, value in table.items():
        name = f"{prefix}{key}"
        if isinstance(value, dict):
            flat.update(_flatten(value, f"{name}."))
        else:
            flat[name] = value
    return flat


def test_deploy_shell_scripts_are_executable_in_git() -> None:
    """A unit that runs a script directly fails with 203/EXEC when it is mode 100644."""
    modes = _tracked_modes()
    if not modes:
        pytest.skip("not a git checkout")
    wrong = [
        rel
        for rel, mode in modes.items()
        if rel.endswith(".sh")
        and (REPO_ROOT / rel).read_text(encoding="utf-8").startswith("#!")
        and mode != "100755"
    ]
    assert wrong == []


def test_deploy_scripts_do_not_call_commands_in_capitals() -> None:
    """`CAT <<EOF` stopped install-shortcuts.sh before it wrote the .desktop file."""
    shouty = re.compile(r"^\s*(CAT|ECHO|MKDIR|CHMOD|EXPORT)\b", re.MULTILINE)
    bad = [p.name for p in _shell_scripts() if shouty.search(p.read_text(encoding="utf-8"))]
    assert bad == []


@pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")
def test_deploy_shell_scripts_parse() -> None:
    for script in _shell_scripts():
        done = subprocess.run(
            ["bash", "-n", str(script)], capture_output=True, text=True, check=False
        )
        assert done.returncode == 0, f"{script.name}: {done.stderr}"


@pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")
def test_install_shortcuts_writes_the_desktop_file(tmp_path: Path) -> None:
    """Run for real in a scratch HOME: the .desktop file exists and its Exec is quoted."""
    env = {"HOME": str(tmp_path), "PATH": "/usr/bin:/bin"}
    done = subprocess.run(
        ["bash", str(DEPLOY / "install-shortcuts.sh")],
        env=env,
        capture_output=True,
        text=True,
        check=False,
        cwd=tmp_path,
    )
    assert done.returncode == 0, done.stderr
    desktop = tmp_path / ".local" / "share" / "applications" / "lineage-terrarium.desktop"
    text = desktop.read_text(encoding="utf-8")
    assert f'Exec="{DEPLOY}/terrarium-launcher.sh"' in text
    assert os.access(desktop, os.X_OK)


def test_unit_files_point_at_files_that_exist() -> None:
    """Every repository path a unit names (`%h/Lineage-*/deploy/...`, `.../sim/config/...`)
    exists in this checkout, and a script run directly is executable in git."""
    modes = _tracked_modes()
    pattern = re.compile(r"%h/Lineage-[A-Za-z]+/((?:deploy|sim/config|server/config)/[\w./@-]+)")
    seen = 0
    for unit in sorted(DEPLOY.rglob("*.service")):
        for line in unit.read_text(encoding="utf-8").splitlines():
            if line.lstrip().startswith("#"):
                continue
            for rel in pattern.findall(line):
                seen += 1
                assert (REPO_ROOT / rel).is_file(), f"{unit.name}: {rel} does not exist"
                if line.startswith("ExecStart=%h/") and rel.endswith(".sh") and modes:
                    assert modes[rel] == "100755", f"{unit.name}: {rel} is not executable"
    assert seen > 0


def test_terrarium_config_differs_from_default_only_as_its_header_says() -> None:
    """terrarium.toml is a whole copy of default.toml; its header lists the differences."""
    default = _flatten(tomllib.loads((CONFIG / "default.toml").read_text(encoding="utf-8")))
    terrarium_text = (CONFIG / "terrarium.toml").read_text(encoding="utf-8")
    terrarium = _flatten(tomllib.loads(terrarium_text))
    differing = {
        key
        for key in default.keys() | terrarium.keys()
        if not key.startswith("needs.") and default.get(key) != terrarium.get(key)
    }
    assert differing == {
        "presence.solar_cycle",
        "fauna.population_cap",
        "fauna.mass_min",
        "fauna.mass_max",
    }
    header = terrarium_text.split("\n[", 1)[0]
    for key in differing:
        assert key.split(".")[1] in header
    assert not any(key.startswith("needs.") for key in terrarium)
