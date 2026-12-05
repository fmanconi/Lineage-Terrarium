@echo off
rem Lineage: the desktop app straight on data\game-fast-life, with no launcher in between.
rem It uses the shared preferences (data\desktop-prefs.json); a game opened from the launcher
rem has its own (data\<game>\prefs.json), so its settings may differ from this one's.
rem Extra arguments go to lineage_server.desktop (e.g. --fullscreen, --browser).
setlocal
cd /d "%~dp0"
if exist "%~dp0.venv\Scripts\pythonw.exe" (
    start "" "%~dp0.venv\Scripts\pythonw.exe" -m lineage_server.desktop %*
) else if exist "%~dp0.venv\Scripts\python.exe" (
    start "" "%~dp0.venv\Scripts\python.exe" -m lineage_server.desktop %*
) else (
    echo Python virtual environment not found in %~dp0.venv
    pause
)
