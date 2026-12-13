"""Hygiene of what ships beside the code: deploy scripts and units, the kiosk config,
the licence notice. Cheap checks that keep the files honest (no wall clock, no network)."""

import ast
import os
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path
from typing import Any

import pytest

from tools.runs import REPO_ROOT

DEPLOY = REPO_ROOT / "deploy"
CONFIG = REPO_ROOT / "sim" / "config"


_BASH = shutil.which("bash")


def _bash_works() -> bool:
    """Whether ``bash`` runs here (on Windows it may be the WSL stub with no distribution)."""
    bash = shutil.which("bash")
    if bash is None:
        return False
    try:
        done = subprocess.run(
            [bash, "-c", "echo ok"], capture_output=True, text=True, timeout=20, check=False
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return done.returncode == 0 and done.stdout.strip() == "ok"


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


@pytest.mark.skipif(not _bash_works(), reason="needs a working bash")
def test_deploy_shell_scripts_parse() -> None:
    for script in _shell_scripts():
        done = subprocess.run(
            [_BASH or "bash", "-n", str(script)], capture_output=True, text=True, check=False
        )
        assert done.returncode == 0, f"{script.name}: {done.stderr}"


@pytest.mark.skipif(not _bash_works(), reason="needs a working bash")
def test_install_shortcuts_writes_the_desktop_file(tmp_path: Path) -> None:
    """Run for real in a scratch HOME: the .desktop file exists and its Exec is quoted."""
    env = {"HOME": str(tmp_path), "PATH": "/usr/bin:/bin"}
    done = subprocess.run(
        [_BASH or "bash", str(DEPLOY / "install-shortcuts.sh")],
        env=env,
        capture_output=True,
        text=True,
        check=False,
        cwd=tmp_path,
    )
    assert done.returncode == 0, done.stderr
    desktop = tmp_path / ".local" / "share" / "applications" / "lineage-terrarium.desktop"
    text = desktop.read_text(encoding="utf-8")
    # The path is the script's own (POSIX, even under Git Bash on Windows): check its tail.
    exec_line = next(line for line in text.splitlines() if line.startswith("Exec="))
    assert exec_line.startswith('Exec="')
    assert exec_line.endswith('/deploy/terrarium-launcher.sh"')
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


def test_notice_credits_the_upstream_and_the_readme_says_it_is_modified() -> None:
    """Apache 2.0 section 4(b): a NOTICE with the attribution, and a modification notice."""
    notice = (REPO_ROOT / "NOTICE").read_text(encoding="utf-8")
    assert "github.com/mlisi1/Lineage" in notice
    assert "Michele Lisi" in notice
    assert "modified" in notice
    readme = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
    assert "[NOTICE](NOTICE)" in readme
    assert "modified version of Lineage" in readme


def test_docs_carry_no_personal_paths_hosts_or_private_quotes() -> None:
    """Nothing of one person's machines, nor a private message quoted word for word."""
    forbidden = ("/home/elechim", "192.168.1.50", "legion", "fai un fork della repo")
    roots = [REPO_ROOT / "docs", REPO_ROOT / "deploy", REPO_ROOT / "README.md"]
    paths: list[Path] = []
    for root in roots:
        paths += [root] if root.is_file() else sorted(root.rglob("*.md"))
    hits = [
        f"{path.relative_to(REPO_ROOT)}: {word}"
        for path in paths
        for word in forbidden
        if word in path.read_text(encoding="utf-8")
    ]
    assert hits == []


def test_readme_quick_start_names_the_window_packages() -> None:
    """`uv sync` does not install pywebview or pystray; the README must say how to."""
    readme = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
    assert "uv pip install pywebview pystray" in readme
    assert "pythonw.exe" in readme


def test_autoupdate_guide_warns_that_it_runs_pushed_code() -> None:
    guide = (REPO_ROOT / "docs" / "terrarium-kiosk.md").read_text(encoding="utf-8")
    assert "This is optional, and it has a price" in guide
    script = (DEPLOY / "terrarium-update.sh").read_text(encoding="utf-8")
    assert "WARNING: this runs the code of every new commit" in script


def test_server_declares_the_third_party_packages_it_imports_at_load() -> None:
    """tray.py imports Pillow when the module loads; it must not rest on `tools` bringing it.
    pywebview and pystray are imported inside functions, only for the desktop window."""
    pyproject = tomllib.loads((REPO_ROOT / "server" / "pyproject.toml").read_text("utf-8"))
    declared = {
        re.split(r"[<>=!~\[ ;]", dep, maxsplit=1)[0].lower().replace("_", "-")
        for dep in pyproject["project"]["dependencies"]
    }
    # Import name -> distribution name; numpy comes through lineage-sim, the workspace
    # packages through the workspace.
    distribution = {"PIL": "pillow", "numpy": "numpy", "websockets": "websockets"}
    workspace = {"lineage_server", "lineage_sim", "lineage_device"}
    transitive = {"numpy"}
    needed: dict[str, str] = {}
    for path in sorted((REPO_ROOT / "server" / "lineage_server").rglob("*.py")):
        for node in ast.parse(path.read_text(encoding="utf-8")).body:
            if isinstance(node, ast.Import):
                names = [alias.name.split(".")[0] for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                names = [node.module.split(".")[0]]
            else:
                continue
            for name in names:
                if name not in sys.stdlib_module_names and name not in workspace:
                    needed[name] = path.name
    assert set(needed) <= set(distribution), f"unmapped imports: {needed}"
    missing = {
        needed[name]: distribution[name]
        for name in needed
        if distribution[name] not in declared and name not in transitive
    }
    assert missing == {}

    lock = tomllib.loads((REPO_ROOT / "uv.lock").read_text(encoding="utf-8"))
    entry = next(pkg for pkg in lock["package"] if pkg["name"] == "lineage-server")
    assert {dep["name"] for dep in entry["dependencies"]} >= declared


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
