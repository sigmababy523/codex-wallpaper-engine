Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$p = (Get-Process codex-plus-plus -ErrorAction SilentlyContinue | Select-Object -First 1)
$root = [System.Windows.Automation.AutomationElement]::RootElement
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty, $p.Id)
$wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)
$btnCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
$hit = $null
foreach ($w in $wins) {
  foreach ($b in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)) {
    if ($b.Current.Name -eq '启动 Codex' -or $b.Current.Name -eq '启动') { if (-not $hit) { $hit = $b } }
  }
}
if (-not $hit) { "button not found"; exit 1 }
$pat = $hit.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
$pat.Invoke()
"invoked: " + $hit.Current.Name
