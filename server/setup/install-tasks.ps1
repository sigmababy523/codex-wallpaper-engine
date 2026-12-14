param([string]$Root = '', [switch]$Uninstall)
# Register the background supervisor as a Scheduled Task.
#   CodexPP-Supervisor : keeps wallpaper host + injector alive while Codex runs
# ASCII only on purpose: PowerShell 5.1 reads BOM-less .ps1 as ANSI, and a single
# non-ASCII byte here silently eats quotes and breaks the whole script.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Root) { $Root = Split-Path -Parent (Split-Path -Parent $here) }
$Root = (Resolve-Path $Root).Path
$serverDir = Join-Path $Root 'server'

$supTask = 'CodexPP-Supervisor'
$legacyHost = 'CodexPP-WallpaperEngine'
$legacyInj = 'CodexPP-Injector'
$oldTask  = 'CodexPP-CspGuard'

if ($Uninstall) {
  foreach ($n in @($supTask, ($supTask + '-Guard'), $legacyHost, $legacyInj, $oldTask)) {
    Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue
  }
  Write-Output 'tasks removed'
  exit 0
}

Unregister-ScheduledTask -TaskName $oldTask -Confirm:$false -ErrorAction SilentlyContinue

# node resolution order: bundled runtime\node.exe -> C:\Program Files\nodejs -> PATH.
$node = Join-Path $Root 'runtime\node.exe'
if (-not (Test-Path $node)) { $node = 'C:\Program Files\nodejs\node.exe' }
if (-not (Test-Path $node)) {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { $node = $cmd.Source }
}
if (-not (Test-Path $node)) {
  throw 'node.exe not found: run the installer once and let it download the runtime, or install Node.js 22+.'
}
Write-Output ("root: " + $Root)
Write-Output ("node: " + $node)

# Start node through wscript + VBS so no console window is attached to the task.
# The VBS takes the install root as its first argument.
function Register-HiddenTask {
  param([string]$Name, [string]$VbsFile)
  $vbs = Join-Path $Root ('server\setup\' + $VbsFile)
  if (-not (Test-Path $vbs)) { throw ("missing " + $vbs) }
  $wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
  $action = New-ScheduledTaskAction -Execute $wscript -Argument ('"' + $vbs + '" "' + $Root + '"') -WorkingDirectory $Root
  $trigger = New-ScheduledTaskTrigger -AtLogOn
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -Hidden `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $Name -Action $action -Trigger $trigger -Settings $settings `
    -RunLevel Highest -Force | Out-Null
  Write-Output ("registered: " + $Name)
  Start-ScheduledTask -TaskName $Name
  Start-Sleep -Seconds 2
}

foreach ($n in @($legacyHost, $legacyInj)) {
  Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue
}
Register-HiddenTask -Name $supTask -VbsFile 'launch-supervisor.vbs'

# Every-5-minute guard. The logon task above dies with its session in some setups
# (task ends, no restart because exit code was 0), and then nothing notices that
# the supervisor is gone. watch-supervisor.vbs only checks for a supervisor.mjs
# process and starts one when missing, so running it on a timer is cheap and safe.
function Register-GuardTask {
  param([string]$Name, [string]$VbsFile)
  $vbs = Join-Path $Root ('server\setup\' + $VbsFile)
  if (-not (Test-Path $vbs)) { throw ("missing " + $vbs) }
  $wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
  $action = New-ScheduledTaskAction -Execute $wscript -Argument ('"' + $vbs + '"') -WorkingDirectory $Root
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes 5)
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -Hidden `
    -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $Name -Action $action -Trigger $trigger -Settings $settings `
    -RunLevel Highest -Force | Out-Null
  Write-Output ("registered: " + $Name)
}
Register-GuardTask -Name ($supTask + '-Guard') -VbsFile 'watch-supervisor.vbs'

# Belt and braces. The task alone was not enough: it got deleted once (another
# app's uninstaller removed it), and after the next reboot nothing started the
# engine, so the wallpaper stayed off for a day. A Startup-folder shortcut covers
# that. Deliberately NO desktop shortcut: the user opens the stock Codex app and
# the supervisor notices a flagless instance, then relaunches it with the debug
# port. The 9324 lock keeps the two autostart paths from fighting.
function New-HiddenShortcut {
  param([string]$Path, [string]$VbsFile, [string]$Description, [string]$Icon)
  $sh = New-Object -ComObject WScript.Shell
  $lnk = $sh.CreateShortcut($Path)
  $lnk.TargetPath = (Join-Path $env:SystemRoot 'System32\wscript.exe')
  $lnk.Arguments = '"' + (Join-Path $Root ('server\setup\' + $VbsFile)) + '" "' + $Root + '"'
  $lnk.WorkingDirectory = $Root
  if ($Icon -and (Test-Path $Icon)) { $lnk.IconLocation = $Icon + ',0' }
  $lnk.Description = $Description
  $lnk.Save()
  Write-Output ('shortcut: ' + $Path)
}
$startupDir = [Environment]::GetFolderPath('Startup')
$codexIcon = Get-ChildItem 'C:\Program Files\WindowsApps' -Directory -Filter 'OpenAI.Codex_*' -ErrorAction SilentlyContinue |
  Sort-Object Name -Descending | Select-Object -First 1
if ($codexIcon) { $codexIcon = Join-Path $codexIcon.FullName 'app\ChatGPT.exe' }
New-HiddenShortcut -Path (Join-Path $startupDir 'CodexPP-Supervisor.lnk') -VbsFile 'launch-supervisor.vbs' `
  -Description 'Codex wallpaper supervisor (logon fallback)' -Icon $codexIcon
# No desktop shortcut on purpose: the stock Codex icon must be enough.

# Codex is an MSIX package: it cannot reach loopback until exempted.
$pkg = 'OpenAI.Codex_2p2nqsd0c76g0'
$exemptions = CheckNetIsolation.exe LoopbackExempt -s 2>&1 | Out-String
# CheckNetIsolation prints the package name in lower case.
if ($exemptions.ToLower() -notmatch [regex]::Escape($pkg.ToLower())) {
  & CheckNetIsolation.exe LoopbackExempt -a "-n=$pkg" | Out-Null
  Write-Output ("loopback exempt added: " + $pkg)
} else {
  Write-Output 'loopback exempt already present'
}

Start-Sleep -Seconds 8
$conn = Get-NetTCPConnection -LocalPort 9327 -State Listen -ErrorAction SilentlyContinue
Write-Output ("host listening: " + [bool]$conn)
Write-Output '--- tasks ---'
Get-ScheduledTask | Where-Object { $_.TaskName -like 'CodexPP*' } | ForEach-Object {
  Write-Output ("  " + $_.TaskName + " = " + $_.State)
}