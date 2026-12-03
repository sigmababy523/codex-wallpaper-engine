param([int]$ProcId = 0, [string]$Match = "")
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$root = [System.Windows.Automation.AutomationElement]::RootElement
if ($ProcId -le 0) {
  $ProcId = (Get-Process codex-plus-plus -ErrorAction SilentlyContinue | Select-Object -First 1).Id
}
if (-not $ProcId) { Write-Output "no codex-plus-plus process"; exit 1 }

$cond = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $ProcId)
$wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)
Write-Output ("windows: " + $wins.Count)

$btnCond = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
  [System.Windows.Automation.ControlType]::Button)

foreach ($w in $wins) {
  Write-Output ("WINDOW: " + $w.Current.Name)
  $btns = $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)
  foreach ($b in $btns) {
    $n = $b.Current.Name
    if ($Match -and ($n -notmatch $Match)) { continue }
    Write-Output ("  BTN: [" + $n + "] enabled=" + $b.Current.IsEnabled)
  }
}