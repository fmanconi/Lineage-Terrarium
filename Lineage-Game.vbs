' Windowless start of the desktop app on data\game-fast-life, with no launcher in between
' (Lineage-Game.cmd without its console window). It uses the shared preferences, not a game's own.
Option Explicit
Dim fso, rootDir, pyw, py, cmd, shell
Set fso = CreateObject("Scripting.FileSystemObject")
rootDir = fso.GetParentFolderName(WScript.ScriptFullName)
pyw = rootDir & "\.venv\Scripts\pythonw.exe"
py = rootDir & "\.venv\Scripts\python.exe"

Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = rootDir

If fso.FileExists(pyw) Then
    cmd = """" & pyw & """ -m lineage_server.desktop"
    shell.Run cmd, 0, False
ElseIf fso.FileExists(py) Then
    cmd = """" & py & """ -m lineage_server.desktop"
    shell.Run cmd, 0, False
Else
    MsgBox "Python environment (.venv) not found in: " & rootDir & vbCrLf & "Run ""uv sync"" in that folder first.", vbCritical, "Lineage"
End If
