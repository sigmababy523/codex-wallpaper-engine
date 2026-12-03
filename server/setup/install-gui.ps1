param(
  [string]$Root = '',
  [string]$Target = '',
  [switch]$Silent,
  [switch]$UseSystemNode
)
# 安装窗口。双击 安装.cmd 会带着 -Root 进来；-Silent 供自动化测试用（不开窗，直接装）。
# 文件必须以 UTF-8 **带 BOM** 保存：PowerShell 5.1 读无 BOM 的 UTF-8 会按 ANSI 解码，中文全乱。

$ErrorActionPreference = 'Stop'
# node 的输出是 UTF-8，PowerShell 默认按 OEM 代码页解码会把中文显示成乱码
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, System.IO.Compression.FileSystem

# 从启动器传进来的路径可能带尾巴：`"C:\path\"` 里的反斜杠会逃逸收尾引号，
# 结果字符串末尾多一个 "，Resolve-Path 会直接报 Illegal characters in path。
$Root = ($Root -replace '"', '').TrimEnd('\')
$script:SourceRoot = if ($Root) { (Resolve-Path $Root).Path } else { (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) }

# 需要管理员（注册任务 / 回环豁免 / 删任务）。没有就带 UAC 重启自己一次；
# 重启时窗口仍隐藏，所以用户只看到 UAC 提示和窗口本身，不会出现黑框。
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Start-Process powershell -Verb RunAs -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
    '-File', ('"' + $PSCommandPath + '"'), '-Root', ('"' + $script:SourceRoot + '"')
  )
  exit 0
}
$script:Manifest = Get-Content (Join-Path $PSScriptRoot 'node-version.json') -Raw | ConvertFrom-Json
$script:Steps = @('准备安装目录', '运行环境（Node）', '注册开机任务与回环豁免', '启动后台服务', '启动 Codex 并自检')

function Log-Line([string]$text) {
  if ($script:LogBox) {
    $script:LogBox.AppendText(($text + "`r`n"))
    $script:LogBox.SelectionStart = $script:LogBox.Text.Length
    $script:LogBox.ScrollToCaret()
    [System.Windows.Forms.Application]::DoEvents()
  } else {
    Write-Output $text
    try { Add-Content -Path (Join-Path $env:TEMP 'cwpe-install.log') -Value $text -Encoding UTF8 } catch { }
  }
}

function Set-Step([int]$index, [string]$state, [string]$detail = '') {
  if ($script:StepLabels -and $script:StepLabels.Count -gt $index) {
    $mark = switch ($state) { 'ok' { '[ok]' } 'fail' { '[失败]' } 'run' { '[..]' } default { '[  ]' } }
    $script:StepLabels[$index].Text = "$mark " + $script:Steps[$index] + $(if ($detail) { " — $detail" } else { '' })
    $script:Bar.Value = [Math]::Min(100, [int](($index + 1) * 100 / $script:Steps.Count))
    [System.Windows.Forms.Application]::DoEvents()
  }
  Log-Line ("[{0}] {1} {2}" -f $state, $script:Steps[$index], $detail)
}

function Test-DownloadFolder([string]$path) {
  $p = $path.ToLower()
  return ($p -match '\\downloads\\' -or $p -match '\\desktop\\' -or $p -match '\\temp\\' -or $p -match 'xwechat_files' -or $p -match '\\wechat files\\')
}

function Get-DefaultTarget {
  if (Test-DownloadFolder $script:SourceRoot) { return 'C:\Program Files\CodexWallpaper' }
  return $script:SourceRoot
}

function Ensure-Runtime([string]$target, [bool]$useSystem) {
  $dst = Join-Path $target 'runtime\node.exe'
  if (Test-Path $dst) { return @{ ok = $true; node = $dst; detail = '使用已安装的运行环境' } }

  if ($useSystem) {
    # 只认真正的 node.exe：Get-Command 常返回 node.cmd/node.ps1 这类转发壳，
    # 拿去写进计划任务或交给 VBS 会失败。
    $sys = 'C:\Program Files\nodejs\node.exe'
    if (-not (Test-Path $sys)) {
      $cmd = Get-Command node -ErrorAction SilentlyContinue
      if ($cmd -and $cmd.Source -match '\.exe$') { $sys = $cmd.Source }
      else {
        $guess = Join-Path (Split-Path -Parent ($cmd.Source)) 'node.exe'
        if ($cmd -and (Test-Path $guess)) { $sys = $guess } else { $sys = '' }
      }
    }
    if (-not $sys) { return @{ ok = $false; node = ''; detail = '系统里没有独立的 node.exe，请改选“自动下载”' } }
    $ver = (& $sys -v) -replace '^v', ''
    $major = [int]($ver.Split('.')[0])
    if ($major -lt 22) { return @{ ok = $false; node = ''; detail = "系统 Node 版本 $ver 太旧（需要 22+）" } }
    return @{ ok = $true; node = $sys; detail = "使用系统 Node $ver" }
  }

  # 自动下载：nodejs.org 的 win-x64 zip，校验 sha256 后只取 node.exe
  $tmpZip = Join-Path $env:TEMP ('cwpe-node-' + $script:Manifest.version + '.zip')
  $tmpDir = Join-Path $env:TEMP ('cwpe-node-' + $script:Manifest.version)
  try {
    if (-not (Test-Path $tmpZip)) {
      Log-Line ("下载运行环境：" + $script:Manifest.url)
      $client = New-Object System.Net.WebClient
      $client.Headers.Add('User-Agent', 'cwpe-installer')
      $client.DownloadFile($script:Manifest.url, $tmpZip)
    }
    $hash = (Get-FileHash $tmpZip -Algorithm SHA256).Hash.ToLower()
    if ($hash -ne $script:Manifest.sha256) {
      Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue
      return @{ ok = $false; node = ''; detail = '下载文件校验失败，已删除，请重试' }
    }
    if (Test-Path $tmpDir) { Remove-Item $tmpDir -Recurse -Force }
    [System.IO.Compression.ZipFile]::ExtractToDirectory($tmpZip, $tmpDir)
    $src = Join-Path $tmpDir ($script:Manifest.entry -replace '/', '\')
    if (-not (Test-Path $src)) { return @{ ok = $false; node = ''; detail = '解压后没找到 node.exe' } }
    New-Item -ItemType Directory -Force -Path (Join-Path $target 'runtime') | Out-Null
    Copy-Item $src $dst -Force
    return @{ ok = $true; node = $dst; detail = "已下载 Node " + $script:Manifest.version }
  } catch {
    return @{ ok = $false; node = ''; detail = ('下载失败：' + $_.Exception.Message) }
  } finally {
    Remove-Item $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue
  }
}

function Invoke-Install([string]$target, [bool]$useSystem, [bool]$autoStart) {
  $result = @{ ok = $false; node = ''; target = $target }

  # 1. 目录
  Set-Step 0 'run'
  if ($target -ne $script:SourceRoot) {
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    $rc = Start-Process robocopy -ArgumentList @("`"$script:SourceRoot`"", "`"$target`"", '/E', '/XF', 'config.json', '/XD', 'cache', '/NFL', '/NDL', '/NJH', '/NJS', '/R:1', '/W:1') -Wait -PassThru -WindowStyle Hidden
    if ($rc.ExitCode -ge 8) { Set-Step 0 'fail' "复制文件失败（robocopy $($rc.ExitCode)）"; return $result }
    foreach ($legacy in @('安装.cmd', '卸载.cmd', '开始使用.cmd', '使用说明.txt', 'README.md')) {
      $p2 = Join-Path $target $legacy
      if (Test-Path $p2) { Remove-Item $p2 -Force -ErrorAction SilentlyContinue }
    }
    Set-Step 0 'ok' $target
  } else {
    Set-Step 0 'ok' '就地安装'
  }

  # 2. 运行环境
  Set-Step 1 'run'
  $rt = Ensure-Runtime $target $useSystem
  if (-not $rt.ok) { Set-Step 1 'fail' $rt.detail; return $result }
  Set-Step 1 'ok' $rt.detail
  $node = $rt.node
  $result.node = $node

  # 3~5. 交给 setup.mjs（注册任务 / 起服务 / 启动 Codex / 自检），逐行回显
  $setup = Join-Path $target 'server\setup.mjs'
  $old = $env:PATH
  try {
    $env:PATH = (Split-Path -Parent $node) + ';' + $old
    $setupArgs = @($setup)
    if (-not $autoStart) { $setupArgs += '--no-start' }
    & $node @setupArgs 2>&1 | ForEach-Object {
      $line = [string]$_
      Log-Line $line
      if ($line -match '^1/4') { Set-Step 2 'run' }
      elseif ($line -match '^2/4') { Set-Step 3 'run' }
      elseif ($line -match '^3/4') { Set-Step 4 'run' }
      elseif ($line -match '\[失败\]') { Set-Step ([Math]::Max(2, 2)) 'fail' $line.Trim() }
    }
    $code = $LASTEXITCODE
  } finally {
    $env:PATH = $old
  }

  # 4. 记录安装位置，卸载靠它定位
  $dataDir = Join-Path $target 'data'
  New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
  $info = [ordered]@{ root = $target; version = '1.0.0'; installedAt = (Get-Date).ToString('s'); node = $node }
  ($info | ConvertTo-Json) | Set-Content (Join-Path $dataDir 'install.json') -Encoding UTF8

  if ($code -eq 0) {
    Set-Step 2 'ok'; Set-Step 3 'ok'; Set-Step 4 'ok'
    $result.ok = $true
  } else {
    Set-Step 4 'fail' "退出码 $code，详见上面的日志"
  }
  return $result
}

# ── 静默模式（自动化测试）───────────────────────────────────────────────────
if ($Silent) {
  if (-not $Target) { $Target = $script:SourceRoot }
  $r = Invoke-Install $Target ([bool]$UseSystemNode) $true
  if ($r.ok) { exit 0 } else { exit 1 }
}

# ── 窗口 ────────────────────────────────────────────────────────────────────
[System.Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Codex 壁纸引擎 · 安装'
$form.Size = New-Object System.Drawing.Size(640, 560)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 9)

$y = 14
$lblPath = New-Object System.Windows.Forms.Label
$lblPath.Text = '安装位置'
$lblPath.Location = New-Object System.Drawing.Point(16, $y)
$lblPath.AutoSize = $true
$form.Controls.Add($lblPath)

$txtPath = New-Object System.Windows.Forms.TextBox
$txtPath.Location = New-Object System.Drawing.Point(16, ($y + 20))
$txtPath.Size = New-Object System.Drawing.Size(490, 26)
$txtPath.Text = Get-DefaultTarget
$form.Controls.Add($txtPath)

$btnBrowse = New-Object System.Windows.Forms.Button
$btnBrowse.Text = '浏览…'
$btnBrowse.Location = New-Object System.Drawing.Point(516, ($y + 19))
$btnBrowse.Size = New-Object System.Drawing.Size(96, 28)
$form.Controls.Add($btnBrowse)

$grpRuntime = New-Object System.Windows.Forms.GroupBox
$grpRuntime.Text = '运行环境'
$grpRuntime.Location = New-Object System.Drawing.Point(16, ($y + 56))
$grpRuntime.Size = New-Object System.Drawing.Size(596, 62)
$form.Controls.Add($grpRuntime)

$rbDownload = New-Object System.Windows.Forms.RadioButton
$rbDownload.Text = ('自动下载 Node ' + $script:Manifest.version + '（约 ' + $script:Manifest.sizeMb + 'MB，推荐）')
$rbDownload.Location = New-Object System.Drawing.Point(12, 16)
$rbDownload.AutoSize = $true
$rbDownload.Checked = $true
$grpRuntime.Controls.Add($rbDownload)

$rbSystem = New-Object System.Windows.Forms.RadioButton
$rbSystem.Text = '使用系统已安装的 Node 22+'
$rbSystem.Location = New-Object System.Drawing.Point(12, 36)
$rbSystem.AutoSize = $true
$grpRuntime.Controls.Add($rbSystem)

$grpOpt = New-Object System.Windows.Forms.GroupBox
$grpOpt.Text = '选项'
$grpOpt.Location = New-Object System.Drawing.Point(16, ($y + 124))
$grpOpt.Size = New-Object System.Drawing.Size(596, 42)
$form.Controls.Add($grpOpt)

$cbAuto = New-Object System.Windows.Forms.CheckBox
$cbAuto.Text = '开机自启（推荐）'
$cbAuto.Location = New-Object System.Drawing.Point(12, 16)
$cbAuto.AutoSize = $true
$cbAuto.Checked = $true
$grpOpt.Controls.Add($cbAuto)

$cbStart = New-Object System.Windows.Forms.CheckBox
$cbStart.Text = '安装完成后启动 Codex'
$cbStart.Location = New-Object System.Drawing.Point(180, 16)
$cbStart.AutoSize = $true
$cbStart.Checked = $true
$grpOpt.Controls.Add($cbStart)

$txtAbout = New-Object System.Windows.Forms.TextBox
$txtAbout.Multiline = $true
$txtAbout.ReadOnly = $true
$txtAbout.ScrollBars = 'Vertical'
$txtAbout.Location = New-Object System.Drawing.Point(16, ($y + 174))
$txtAbout.Size = New-Object System.Drawing.Size(596, 74)
$txtAbout.Text = (@(
  '这个安装程序会做四件事：',
  '1. 注册一个开机自启任务（关掉后每次开机要手动点一次）；',
  '2. 给 Codex 开本地回环豁免（不开的话页面拿不到壁纸数据）；',
  '3. 启动后台服务并用调试端口启动 Codex；',
  '4. 自检：确认 Codex 左下角真的出现了壁纸按钮。',
  '卸载：双击同目录的「卸载.vbs」。需要先装好 Codex 桌面版。'
) -join "`r`n")
$form.Controls.Add($txtAbout)

$stepTop = $y + 256
$script:StepLabels = @()
for ($i = 0; $i -lt $script:Steps.Count; $i++) {
  $lbl = New-Object System.Windows.Forms.Label
  $lbl.Text = '[  ] ' + $script:Steps[$i]
  $lbl.Location = New-Object System.Drawing.Point(16, ($stepTop + $i * 20))
  $lbl.Size = New-Object System.Drawing.Size(596, 18)
  $form.Controls.Add($lbl)
  $script:StepLabels += $lbl
}

$script:Bar = New-Object System.Windows.Forms.ProgressBar
$script:Bar.Location = New-Object System.Drawing.Point(16, ($stepTop + 108))
$script:Bar.Size = New-Object System.Drawing.Size(596, 16)
$form.Controls.Add($script:Bar)

$script:LogBox = New-Object System.Windows.Forms.TextBox
$script:LogBox.Multiline = $true
$script:LogBox.ReadOnly = $true
$script:LogBox.ScrollBars = 'Vertical'
$script:LogBox.Location = New-Object System.Drawing.Point(16, ($stepTop + 130))
$script:LogBox.Size = New-Object System.Drawing.Size(596, 90)
$form.Controls.Add($script:LogBox)

$btnInstall = New-Object System.Windows.Forms.Button
$btnInstall.Text = '开始安装'
$btnInstall.Location = New-Object System.Drawing.Point(410, ($stepTop + 230))
$btnInstall.Size = New-Object System.Drawing.Size(100, 32)
$form.Controls.Add($btnInstall)

$btnClose = New-Object System.Windows.Forms.Button
$btnClose.Text = '取消'
$btnClose.Location = New-Object System.Drawing.Point(516, ($stepTop + 230))
$btnClose.Size = New-Object System.Drawing.Size(96, 32)
$form.Controls.Add($btnClose)
$form.AcceptButton = $btnInstall
$form.CancelButton = $btnClose

$btnBrowse.Add_Click({
  $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
  $dlg.Description = '选择安装位置（会装到这个文件夹里）'
  if (Test-Path $txtPath.Text) { $dlg.SelectedPath = $txtPath.Text }
  if ($dlg.ShowDialog() -eq 'OK') { $txtPath.Text = $dlg.SelectedPath }
})

$btnClose.Add_Click({ $form.Close() })

$btnInstall.Add_Click({
  $target = $txtPath.Text.Trim()
  if (-not $target) { [System.Windows.Forms.MessageBox]::Show('请填一个安装位置。', '安装'); return }
  $btnInstall.Enabled = $false
  $btnBrowse.Enabled = $false
  $rbDownload.Enabled = $false
  $rbSystem.Enabled = $false
  $btnClose.Text = '关闭'
  $script:Bar.Value = 0
  $script:LogBox.Clear()

  # 开机自启：不勾就把 supervisor 任务停掉（装完仍可用，只是不开机自启）
  $r = Invoke-Install $target (-not $rbDownload.Checked) $cbStart.Checked
  if (-not $cbAuto.Checked) {
    schtasks /change /tn CodexPP-Supervisor /disable 2>$null | Out-Null
    Log-Line '[ok] 已按要求关闭开机自启'
  }
  if ($r.ok) {
    $script:Bar.Value = 100
    $btnInstall.Text = '打开安装目录'
    $btnInstall.Enabled = $true
    $btnInstall.Tag = $target
    [System.Windows.Forms.MessageBox]::Show("装好了。`r`n`r`n打开 Codex，左下角会看到壁纸按钮；第一次点会弹教程，选「选择 Steam 目录」把自己的壁纸库接上。", '安装完成')
  } else {
    [System.Windows.Forms.MessageBox]::Show("安装没有走完，看窗口里的日志。`r`n失败步骤上方会标 [失败]。", '安装失败')
    $btnInstall.Enabled = $true
  }
})

$form.Add_Shown({
  if (-not (Test-Path (Join-Path $script:SourceRoot 'server\setup.mjs'))) {
    [System.Windows.Forms.MessageBox]::Show('这个文件夹不完整（缺 server\setup.mjs）。请重新解压压缩包再运行。', '安装')
  }
})

[void]$form.ShowDialog()