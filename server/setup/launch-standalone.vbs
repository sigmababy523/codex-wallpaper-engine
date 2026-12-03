' Launch standalone.mjs hidden (0 = no window).
' Argument 1 = install root (passed by the scheduled task). Falls back to the folder
' two levels up from this script, which is where the root sits in the package layout.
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
target = fso.BuildPath(serverDir, "standalone.mjs")
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = serverDir
sh.Run """" & nodeExe & """ """ & target & """", 0, False