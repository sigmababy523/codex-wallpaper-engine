param([string[]]$Files)
# 采样若干截图在固定坐标的颜色，判断圆盘明暗。
Add-Type -AssemblyName System.Drawing
foreach ($f in $Files) {
  $b = [System.Drawing.Bitmap]::FromFile((Resolve-Path $f))
  $pts = @(@(259, 50), @(268, 48), @(240, 59), @(270, 59))
  $parts = foreach ($p in $pts) {
    $c = $b.GetPixel($p[0], $p[1])
    "($($p[0]),$($p[1]))=$($c.R),$($c.G),$($c.B)"
  }
  "$f : " + ($parts -join '  ')
  $b.Dispose()
}