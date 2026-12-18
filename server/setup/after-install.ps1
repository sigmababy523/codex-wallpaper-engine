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
  $serverDir = Join-Path $Root 'server'
  $version = (Get-Content -LiteralPath (Join-Path $serverDir 'version.json') -Raw | ConvertFrom-Json).version
  $prefix = [regex]::Escape($serverDir + '\')
  $pattern = '^\s*(?:"[^"]+"|\S+)\s+"?' + $prefix + '(supervisor|injector|standalone|catalog-guard)\.mjs"?(?:\s|$)'
  function Get-Stack {
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
      Where-Object { $_.CommandLine -match $pattern }
  }
  # 先停看护，避免子进程被抢先拉回。只匹配本目录下作为 Node 入口的四个脚本。
  $old = @(Get-Stack)
  if ($old.Count) {
    Log "[..] 停止本目录旧服务（$($old.Count) 个进程）"
    foreach ($role in 'supervisor','injector','standalone','catalog-guard') {
      foreach ($p in (Get-Stack)) {
        if ($p.CommandLine -match $pattern -and $Matches[1] -eq $role) {
          Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
        }
      }
    }
    for ($i = 0; $i -lt 10 -and @(Get-Stack).Count; $i++) { Start-Sleep -Milliseconds 200 }
    if (@(Get-Stack).Count) { throw '旧服务尚未退出，无法完成原位升级' }
  }

  Log '[..] 注册开机任务与本地回环豁免'
  $shell = (Get-Process -Id $PID).Path
  & $shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root 'server\setup\install-tasks.ps1') -Root $Root | Out-Null
  if ($LASTEXITCODE -ne 0) { throw '注册壁纸服务失败' }
  if ($NoAutoStart) {
    schtasks /change /tn CodexPP-Supervisor /disable 2>$null | Out-Null
    Log '[ok] 已按要求关闭开机自启'
  } else {
    Log '[ok] 开机自启已启用'
  }

  Log '[..] 启动后台服务并自检注入'
  $setup = Join-Path $Root 'server\setup.mjs'
  $setupArgs = @($setup, '--verify')
  if ($NoStartCodex) { $setupArgs += '--no-start' }
  & $node @setupArgs | ForEach-Object { Log ([string]$_) }
  $code = $LASTEXITCODE

  if ($code -ne 0) { Log '[失败] 自检没通过，见上面的输出'; exit 2 }
  $listener = Get-NetTCPConnection -LocalPort 9327 -State Listen -LocalAddress '127.0.0.1'
  $active = @(Get-Stack)
  $hostProcess = @($active | Where-Object { $_.ProcessId -eq $listener.OwningProcess -and $_.CommandLine -match 'standalone\.mjs"?(?:\s|$)' })
  if ($hostProcess.Count -ne 1 -or $hostProcess[0].ProcessId -in $old.ProcessId) { throw '监听端口不是本次安装启动的新服务' }
  $status = Invoke-RestMethod -Uri 'http://127.0.0.1:9327/cwpe/update/status' -TimeoutSec 5
  if ($status.current -ne $version) { throw '服务版本与安装包不一致' }
  Log "[ok] 壁纸引擎 $version 运行中，宿主 PID=$($listener.OwningProcess)"

  $info = [ordered]@{ root = $Root; version = $version; hostPid = $listener.OwningProcess; installedAt = (Get-Date).ToString('s'); node = $node }
  New-Item -ItemType Directory -Force -Path (Join-Path $Root 'data') | Out-Null
  ($info | ConvertTo-Json) | Set-Content (Join-Path $Root 'data\install.json') -Encoding UTF8

  $legacy = Join-Path $serverDir 'wallpaper-page.js'
  if ((Test-Path -LiteralPath "$legacy.br" -PathType Leaf) -and (Test-Path -LiteralPath $legacy -PathType Leaf)) {
    $reparse = [IO.FileAttributes]::ReparsePoint
    $links = @($Root, $serverDir, $legacy | ForEach-Object { Get-Item -LiteralPath $_ } | Where-Object { $_.Attributes -band $reparse })
    if (!$links.Count -and (Get-FileHash -LiteralPath $legacy -Algorithm SHA256).Hash -eq '32CE78E77DDBA4ABE9D50D3AB358E4B1AC16C27AEB40C99D8B3F572E3695D2B8') {
      Remove-Item -LiteralPath $legacy -Force
      Log '[ok] 已清理 1.0.44 旧版 wallpaper-page.js'
    }
  }
  Log '[ok] 安装完成'
  exit 0
} catch {
  Log ('[失败] ' + $_.Exception.Message)
  exit 1
}
