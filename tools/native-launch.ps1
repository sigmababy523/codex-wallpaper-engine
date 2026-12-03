# native-launch.ps1 —— 不经过 Codex++，用原生 Codex 打开 9229 调试口再让壁纸注入。
#
# 关键事实：注入器只认 CDP 端口（默认 9229），而 Codex 自己启动时不会开这个口。
# Codex++ 做的事就是「带 --remote-debugging-port=9229 启动 Codex」。这一条我们现在自己做：
# 包里的 AppExecutionAlias `chatgpt-desktop.exe` 会把参数原样转给应用（实测生效），
# 所以原生启动 + 调试口 + 壁纸注入，三者不需要 Codex++。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File tools\native-launch.ps1
#   powershell -ExecutionPolicy Bypass -File tools\native-launch.ps1 -Port 9229 -Verify
#   powershell -ExecutionPolicy Bypass -File tools\native-launch.ps1 -NoClose   # 只诊断，不动正在跑的 Codex

param(
  [int]$Port = 9229,
  [switch]$NoClose,
  [switch]$Verify
)

$ErrorActionPreference = 'Continue'
$here = Split-Path -Parent $PSCommandPath
$alias = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\chatgpt-desktop.exe'

function Port-Open([int]$p) {
  try { return (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:$p/json/version").StatusCode -eq 200 }
  catch { return $false }
}

if (-not (Test-Path $alias)) {
  Write-Host "[x] 找不到 AppExecutionAlias：$alias"
  Write-Host "    先确认 Codex 桌面版已安装：Get-AppxPackage OpenAI.Codex"
  exit 1
}

# 1) 已经有 Codex 在跑？同 profile 的单实例锁会把新参数吞掉（新进程直接退出，端口不会开），
#    所以必须先把现有实例关干净。
$running = @(Get-Process -Name ChatGPT -ErrorAction SilentlyContinue)
$portUp = Port-Open $Port

if ($running.Count -gt 0) {
  Write-Host "[i] 检测到 $($running.Count) 个 Codex 进程，$Port 端口$(if ($portUp) { '已开' } else { '未开' })"
  if ($portUp) { Write-Host "[i] 端口已经在了：壁纸注入不需要再做任何事（当前实例本来就从带调试口的启动器起来的）" }
  if ($NoClose) {
    Write-Host "[!] -NoClose：不关现有实例。要真正用原生启动，去掉这个开关再来一次。"
    exit 0
  }
  Write-Host "[i] 关闭现有 Codex ..."
  $running | ForEach-Object { try { $_.CloseMainWindow() | Out-Null } catch {} }
  for ($i = 0; $i -lt 10; $i++) {
    Start-Sleep -Milliseconds 800
    if (-not (Get-Process -Name ChatGPT -ErrorAction SilentlyContinue)) { break }
  }
  Get-Process -Name ChatGPT -ErrorAction SilentlyContinue | ForEach-Object {
    try { taskkill /PID $_.Id /T /F 2>$null | Out-Null } catch {}
  }
  Start-Sleep -Seconds 1
}

# 2) 用别名带调试口启动。别名保持 MSIX 包身份，回环豁免（CheckNetIsolation）照样生效。
$argList = @(
  "--remote-debugging-port=$Port",
  "--remote-allow-origins=http://127.0.0.1:$Port",
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling'
)
Write-Host "[i] 启动：chatgpt-desktop.exe $($argList -join ' ')"
Start-Process -FilePath $alias -ArgumentList $argList

# 3) 等端口和目标就位（Chromium 先起 endpoint，app:// 页面晚几百毫秒）。
$deadline = (Get-Date).AddSeconds(40)
$ok = $false
while ((Get-Date) -lt $deadline) {
  if (Port-Open $Port) { $ok = $true; break }
  Start-Sleep -Milliseconds 500
}
if (-not $ok) {
  Write-Host "[x] $Port 在 40 秒内没起来。常见原因："
  Write-Host "    1) Codex 没退干净（托盘图标右键退出）-> 再跑一次本脚本"
  Write-Host "    2) 端口被占：-Port 9333 换一个，同时把注入器的端口对齐"
  exit 2
}
Write-Host "[ok] CDP 已就绪：http://127.0.0.1:$Port/json/version"

# 4) 可选：确认注入器把客户端打进去了（需要壁纸宿主 9327 在跑）。
if ($Verify) {
  Start-Sleep -Seconds 6
  $probe = Join-Path $here 'cdp-port-probe.mjs'
  if (Test-Path $probe) { & node $probe $Port } else { Write-Host "[!] 缺少 tools\cdp-port-probe.mjs，跳过验证" }
}

Write-Host "[i] 壁纸注入器/宿主由 CodexPP-Supervisor 常驻，看到 ChatGPT.exe 就会自己挂上来。"