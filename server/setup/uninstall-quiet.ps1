param(
  [Parameter(Mandatory = $true)][string]$Root,
  [switch]$KeepData
)
# 卸载器在删文件之前调用这里（隐藏窗口）：停任务、杀我们的 node 进程、撤开机自启。
# 文件删除交给 Inno 自己处理。

$ErrorActionPreference = 'Continue'
$Root = ($Root -replace '"', '').TrimEnd('\')

schtasks /end /tn CodexPP-Supervisor 2>$null | Out-Null

$mine = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine -like ("*" + $Root + "*") -and $_.CommandLine -match '(supervisor|injector|standalone|catalog-guard)\.mjs' }
foreach ($p in $mine) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }

foreach ($n in @('CodexPP-Supervisor', 'CodexPP-WallpaperEngine', 'CodexPP-Injector', 'CodexPP-CspGuard')) {
  Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue
}

if (-not $KeepData) {
  Remove-Item (Join-Path $Root 'data') -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item (Join-Path $Root 'cache') -Recurse -Force -ErrorAction SilentlyContinue
}
Remove-Item (Join-Path $Root 'install.log') -Force -ErrorAction SilentlyContinue

exit 0