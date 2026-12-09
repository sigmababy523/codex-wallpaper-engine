' Launch Codex with --remote-debugging-port and make sure the supervisor is up.
' Argument 1 = install root (defaults to three levels up from this script).
' Window style 0 = hidden: no console flash. Wait = True so the launcher can report,
' but the desktop shortcut does not need the console output anyway.
Set fso = CreateObject("Scripting.FileSystemObject")
If WScript.Arguments.Count > 0 Then
  root = WScript.Arguments(0)
Else
  root = fso.GetParentFolderName(fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName)))
End If
serverDir = fso.BuildPath(root, "server")
nodeExe = fso.BuildPath(root, "runtime\node.exe")
If Not fso.FileExists(nodeExe) Then nodeExe = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(nodeExe) Then nodeExe = "node.exe"
target = fso.BuildPath(serverDir, "launch-codex.mjs")
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = serverDir
sh.Run """" & nodeExe & """ """ & target & """", 0, True