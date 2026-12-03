param(
  [string]$Root = '',
  [string]$Target = '',
  [switch]$Silent,
  [switch]$KeepData
)
# 卸载窗口。双击 卸载.cmd 会带着 -Root 进来；-Silent 供自动化测试。
# 必须以 UTF-8 **带 BOM** 保存（PowerShell 5.1 读无 BOM 的 UTF-8 会把中文解成乱码）。

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

# 同 install-gui：吃掉启动器传来的末尾引号/反斜杠（`"C:\path\"` 会带出一个 "）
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
$script:Steps = @('停止后台服务', '移除开机自启任务', '删除程序文件')

function Log-Line([string]$text) {
  if ($script:LogBox) {
    $script:LogBox.AppendText(($text + "`r`n"))
    $script:LogBox.SelectionStart = $script:LogBox.Text.Length
    $script:LogBox.ScrollToCaret()
    [System.Windows.Forms.Application]::DoEvents()
  } else {
    Write-Output $text
    try { Add-Content -Path (Join-Path $env:TEMP 'cwpe-uninstall.log') -Value $text -Encoding UTF8 } catch { }
  }
}

function Resolve-InstallRoot {
  $Target = ($Target -replace '"', '').TrimEnd('\')
  if ($Target) { return (Resolve-Path $Target).Path }
  $info = Join-Path $script:SourceRoot 'data\install.json'
  if (Test-Path $info) {
    try {
      $j = Get-Content $info -Raw | ConvertFrom-Json
      if ($j.root -and (Test-Path $j.root)) { return $j.root }
    } catch { /* ignore */ }
  }
  return $script:SourceRoot
}

function Invoke-Uninstall([string]$target, [bool]$keepData) {
  Log-Line ("安装位置：" + $target)

  # 1. 停任务 + 结束我们的 node 进程（不碰 Codex 本身）
  Log-Line '[..] 停止后台服务'
  schtasks /end /tn CodexPP-Supervisor 2>$null | Out-Null
  $mine = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -like ("*" + $target + "*") -and $_.CommandLine -match '(supervisor|injector|standalone|catalog-guard)\.mjs' }
  foreach ($p in $mine) {
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    Log-Line ("  killed node " + $p.ProcessId)
  }
  Log-Line '[ok] 后台服务已停止'

  # 2. 移除任务
  Log-Line '[..] 移除开机自启任务'
  foreach ($n in @('CodexPP-Supervisor', 'CodexPP-WallpaperEngine', 'CodexPP-Injector', 'CodexPP-CspGuard')) {
    Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue
  }
  Log-Line '[ok] 任务已移除'

  # 3. 删文件（保留 data / cache 时只删程序）
  Log-Line '[..] 删除程序文件'
  # 只删我们自己的东西：程序目录 + 入口 + 日志。用户在这个目录里放的其他文件不动。
  $own = @('server', 'runtime', '安装.vbs', '卸载.vbs', '安装.cmd', '卸载.cmd', '开始使用.cmd', 'LICENSE', 'README.md', '使用说明.txt')
  if ($keepData) { $own += @() } else { $own += @('data', 'cache') }
  foreach ($item in $own) {
    $p = Join-Path $target $item
    if (Test-Path $p) { Remove-Item $p -Recurse -Force -ErrorAction SilentlyContinue }
  }
  Get-ChildItem $target -Filter '*.log' -File -Force -ErrorAction SilentlyContinue |
    ForEach-Object { Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue }

  # 目录空了就一起删掉（不留空壳）
  $left = Get-ChildItem $target -Force -ErrorAction SilentlyContinue
  if (-not $left) { Remove-Item $target -Force -ErrorAction SilentlyContinue }
  if ($keepData) { Log-Line '[ok] 程序已删除，保留 data\ 与 cache\' } else { Log-Line '[ok] 已删除' }
  return $true
}

if ($Silent) {
  $t = Resolve-InstallRoot
  Invoke-Uninstall $t ([bool]$KeepData) | Out-Null
  exit 0
}

[System.Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Codex 壁纸引擎 · 卸载'
$form.Size = New-Object System.Drawing.Size(600, 460)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 9)

$target = Resolve-InstallRoot

$lbl = New-Object System.Windows.Forms.Label
$lbl.Text = '将从这里卸载：'
$lbl.Location = New-Object System.Drawing.Point(16, 16)
$lbl.AutoSize = $true
$form.Controls.Add($lbl)

$txtTarget = New-Object System.Windows.Forms.TextBox
$txtTarget.Location = New-Object System.Drawing.Point(16, 36)
$txtTarget.Size = New-Object System.Drawing.Size(556, 26)
$txtTarget.ReadOnly = $true
$txtTarget.Text = $target
$form.Controls.Add($txtTarget)

$grp = New-Object System.Windows.Forms.GroupBox
$grp.Text = '选项'
$grp.Location = New-Object System.Drawing.Point(16, 74)
$grp.Size = New-Object System.Drawing.Size(556, 64)
$form.Controls.Add($grp)

$cbKeep = New-Object System.Windows.Forms.CheckBox
$cbKeep.Text = '保留我的设置与缓存（data\ 和 cache\）'
$cbKeep.Location = New-Object System.Drawing.Point(12, 16)
$cbKeep.AutoSize = $true
$grp.Controls.Add($cbKeep)

$cbKill = New-Object System.Windows.Forms.CheckBox
$cbKill.Text = '同时结束 Codex（一般不用勾）'
$cbKill.Location = New-Object System.Drawing.Point(12, 38)
$cbKill.AutoSize = $true
$grp.Controls.Add($cbKill)

$txtAbout = New-Object System.Windows.Forms.TextBox
$txtAbout.Multiline = $true
$txtAbout.ReadOnly = $true
$txtAbout.Location = New-Object System.Drawing.Point(16, 148)
$txtAbout.Size = New-Object System.Drawing.Size(556, 62)
$txtAbout.Text = (@(
  '卸载会做三件事：停止后台服务 → 移除开机自启任务 → 删除程序文件。',
  '卸载后如果 Codex 还开着，壁纸层会残留到下次启动；重启 Codex 即消失。',
  '设置和缓存默认一起删掉；想留着下次复用就勾上面的选项。'
) -join "`r`n")
$form.Controls.Add($txtAbout)

$script:LogBox = New-Object System.Windows.Forms.TextBox
$script:LogBox.Multiline = $true
$script:LogBox.ReadOnly = $true
$script:LogBox.ScrollBars = 'Vertical'
$script:LogBox.Location = New-Object System.Drawing.Point(16, 218)
$script:LogBox.Size = New-Object System.Drawing.Size(556, 110)
$form.Controls.Add($script:LogBox)

$btnGo = New-Object System.Windows.Forms.Button
$btnGo.Text = '开始卸载'
$btnGo.Location = New-Object System.Drawing.Point(376, 340)
$btnGo.Size = New-Object System.Drawing.Size(100, 32)
$form.Controls.Add($btnGo)

$btnCancel = New-Object System.Windows.Forms.Button
$btnCancel.Text = '取消'
$btnCancel.Location = New-Object System.Drawing.Point(482, 340)
$btnCancel.Size = New-Object System.Drawing.Size(90, 32)
$form.Controls.Add($btnCancel)

$btnCancel.Add_Click({ $form.Close() })

$btnGo.Add_Click({
  $go = [System.Windows.Forms.MessageBox]::Show("确认卸载？`r`n`r`n$target", '卸载', 'YesNo', 'Question')
  if ($go -ne 'Yes') { return }
  $btnGo.Enabled = $false
  $btnCancel.Text = '关闭'
  if ($cbKill.Checked) { Stop-Process -Name ChatGPT -Force -ErrorAction SilentlyContinue }
  Invoke-Uninstall $target ([bool]$cbKeep.Checked) | Out-Null
  [System.Windows.Forms.MessageBox]::Show('卸载完成。重启 Codex 后壁纸层就没了。', '卸载')
  $form.Close()
})

[void]$form.ShowDialog()