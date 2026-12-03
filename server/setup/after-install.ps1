param(
  [Parameter(Mandatory = $true)][string]$Root,
  [switch]$NoAutoStart,
  [switch]$NoStartCodex
)
# 安装器复制完文件后调用这里（隐藏窗口，无控制台）。
# 做四件事：准备 Node 运行环境 → 注册任务与回环豁免 → 起服务 → 带端口启动 Codex 并自检。
# 输出同时落到 %TEMP%\cwpe-install.log 和 <安装目录>\install.log，安装器失败时提示用户看它。

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$Root = ($Root -replace '"', '').TrimEnd('\')
$logFile = Join-Path $env:TEMP 'cwpe-install.log'
$rootLog = Join-Path $Root 'install.log'
function Log([string]$t) {
  $line = (Get-Date).ToString('HH:mm:ss') + ' ' + $t
  Write-Host $line
  try { Add-Content -Path $logFile -Value $line -Encoding UTF8 } catch { }
  try { Add-Content -Path $rootLog -Value $line -Encoding UTF8 } catch { }
}

$manifest = Get-Content (Join-Path $Root 'server\setup\node-version.json') -Raw | ConvertFrom-Json

function Resolve-Node {
  $dst = Join-Path $Root 'runtime\node.exe'
  if (Test-Path $dst) { Log '[ok] 使用已随包的运行环境'; return $dst }

  $sys = 'C:\Program Files\nodejs\node.exe'
  if (-not (Test-Path $sys)) {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -match '\.exe$') { $sys = $cmd.Source } else { $sys = '' }
  }
  if ($sys) {
    $ver = (& $sys -v) -replace '^v', ''
    if ([int]($ver.Split('.')[0]) -ge 22) { Log "[ok] 使用系统 Node $ver"; return $sys }
    Log "[..] 系统 Node $ver 太旧，改为下载"
  }

  $tmpZip = Join-Path $env:TEMP ('cwpe-node-' + $manifest.version + '.zip')
  $tmpDir = Join-Path $env:TEMP ('cwpe-node-' + $manifest.version)
  try {
    Log ('[..] 下载运行环境 Node ' + $manifest.version + '（约 ' + $manifest.sizeMb + 'MB）')
    $client = New-Object System.Net.WebClient
    $client.Headers.Add('User-Agent', 'cwpe-installer')
    $client.DownloadFile($manifest.url, $tmpZip)
    $hash = (Get-FileHash $tmpZip -Algorithm SHA256).Hash.ToLower()
    if ($hash -ne $manifest.sha256) { throw '下载文件校验失败' }
    if (Test-Path $tmpDir) { Remove-Item $tmpDir -Recurse -Force }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($tmpZip, $tmpDir)
    $src = Join-Path $tmpDir ($manifest.entry -replace '/', '\')
    New-Item -ItemType Directory -Force -Path (Join-Path $Root 'runtime') | Out-Null
    Copy-Item $src $dst -Force
    Log ('[ok] 已下载 Node ' + $manifest.version)
    return $dst
  } finally {
    Remove-Item $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue
  }
}

try {
  $node = Resolve-Node

  Log '[..] 注册开机任务与本地回环豁免'
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root 'server\setup\install-tasks.ps1') -Root $Root | Out-Null
  if ($NoAutoStart) {
    schtasks /change /tn CodexPP-Supervisor /disable 2>$null | Out-Null
    Log '[ok] 已按要求关闭开机自启'
  } else {
    Log '[ok] 开机自启已启用'
  }

  Log '[..] 启动后台服务并自检注入'
  $setup = Join-Path $Root 'server\setup.mjs'
  $args = @($setup)
  if ($NoStartCodex) { $args += '--no-start' }
  & $node @args | ForEach-Object { Log ([string]$_) }
  $code = $LASTEXITCODE

  $info = [ordered]@{ root = $Root; version = '1.0.0'; installedAt = (Get-Date).ToString('s'); node = $node }
  New-Item -ItemType Directory -Force -Path (Join-Path $Root 'data') | Out-Null
  ($info | ConvertTo-Json) | Set-Content (Join-Path $Root 'data\install.json') -Encoding UTF8

  if ($code -ne 0) { Log '[失败] 自检没通过，见上面的输出'; exit 2 }
  Log '[ok] 安装完成'
  exit 0
} catch {
  Log ('[失败] ' + $_.Exception.Message)
  exit 1
}