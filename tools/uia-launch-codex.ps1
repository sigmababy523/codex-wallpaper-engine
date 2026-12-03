param([int]$ProcId = 0)
# Invoke the "launch Codex" button in the Codex++ manager window.
# Chinese labels are built from code points so this file stays ASCII-safe.
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$qidong = [string]::Concat([char]0x542F, [char]0x52A8)   # "launch"

$root = [System.Windows.Automation.AutomationElement]::RootElement
if ($ProcId -le 0) {
  $ProcId = (Get-Process codex-plus-plus -ErrorAction SilentlyContinue | Select-Object -First 1).Id
}
if (-not $ProcId) { Write-Output "no codex-plus-plus process"; exit 1 }

$cond = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $ProcId)
$wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)

$btnCond = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
  [System.Windows.Automation.ControlType]::Button)

$hit = $null
foreach ($w in $wins) {
  $btns = $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)
  foreach ($b in $btns) {
    $n = $b.Current.Name
    if ($n -and $n.StartsWith($qidong) -and $n.Contains("Codex")) { $hit = $b; break }
  }
  if ($hit) { break }
}
if (-not $hit) { Write-Output "launch button not found"; exit 2 }

$p = $hit.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
$p.Invoke()
Write-Output ("invoked: " + $hit.Current.Name)