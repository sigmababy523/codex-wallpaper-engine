param([int]$ProcId = 0, [switch]$DryRun)
# Drive Codex++'s own "restart Codex" control.
# In virtual-account mode only Codex++'s own launch flow rebuilds the forged login state and
# passes its MITM certificate switch, so cwpe never assembles that command line itself.
# NOTE: keep this file pure ASCII. Windows PowerShell 5.1 reads BOM-less files as ANSI; a
# non-ASCII comment can swallow the following Add-Type lines and the whole script then dies
# with "Unable to find type [System.Windows.Automation.AutomationElement]".
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

# Labels are built from code points so the match survives any encoding.
#   U+91CD U+542F = "chong qi" (restart)  -- present while Codex is running
#   U+542F          = "qi dong"  (launch)  -- present while Codex is stopped
$restart = [string]::Concat([char]0x91CD, [char]0x542F)
$launch = [string]::Concat([char]0x542F)

$root = [System.Windows.Automation.AutomationElement]::RootElement

# Codex++ runs several codex-plus-plus.exe processes (main, WebView2 helpers, updaters) and only
# one of them owns the manager window, so scan every pid instead of trusting the first.
if ($ProcId -gt 0) {
  $pids = @($ProcId)
} else {
  $pids = @(Get-Process codex-plus-plus -ErrorAction SilentlyContinue |
    Sort-Object { if ($_.MainWindowHandle -ne 0) { 0 } else { 1 } } |
    ForEach-Object { $_.Id })
}
if (-not $pids.Count) { Write-Output "no codex-plus-plus process"; exit 1 }

$wins = @()
foreach ($procId in $pids) {
  $cond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $procId)
  foreach ($w in $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)) { $wins += $w }
}

# Codex++ is a Tauri app: its UI lives inside WebView2, so the control is exposed as a normal
# button but the label wording differs by state. Restart wins when both exist.
# 2.9.12 dropped the "Codex" suffix: the card button is a bare "restart". Exact matches win,
# so the page-level "restart everything" style labels never shadow the Codex control.
$hit = $null
$kind = ''
$exact = @()
$loose = @()
$launchHit = @()
foreach ($w in $wins) {
  $els = $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  foreach ($e in $els) {
    $n = $e.Current.Name
    if (-not $n) { continue }
    if ($n -eq $restart) { $exact += $e; continue }
    if ($n.StartsWith($restart + ' Codex')) { $loose += $e; continue }
    if ($n.StartsWith($launch) -and ($n.Contains('Codex') -or $n.Contains([string]::Concat([char]0x8865, [char]0x4E01)))) { $launchHit += $e }
  }
}
if ($exact.Count) { $hit = $exact[0]; $kind = 'restart' }
elseif ($loose.Count) { $hit = $loose[0]; $kind = 'restart' }
elseif ($launchHit.Count) { $hit = $launchHit[0]; $kind = 'launch' }
if (-not $hit) { Write-Output "codex control not found"; exit 2 }

if ($DryRun) { Write-Output ("found: " + $kind); exit 0 }

$invoked = $false
try {
  $p = $hit.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  $p.Invoke()
  $invoked = $true
} catch { }
if (-not $invoked) {
  try {
    $legacy = $hit.GetCurrentPattern([System.Windows.Automation.LegacyIAccessiblePattern]::Pattern)
    $legacy.DoDefaultAction()
    $invoked = $true
  } catch { }
}
if (-not $invoked) { Write-Output ("no invoke pattern on: " + $kind); exit 3 }

Write-Output ("invoked: " + $kind)

