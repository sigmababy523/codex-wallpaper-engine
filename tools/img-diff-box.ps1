param(
  [string]$PathA,
  [string]$PathB,
  [int]$X = 200, [int]$Y = 20, [int]$W = 160, [int]$H = 90,
  [int]$Tol = 6
)
# 比较两张同尺寸截图的指定区域，输出差异像素数与边界框；用来判断某个圆盘是不是真实 UI 元素。
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$bmpA = [System.Drawing.Bitmap]::FromFile($PathA)
$bmpB = [System.Drawing.Bitmap]::FromFile($PathB)
$minX = 99999; $minY = 99999; $maxX = -1; $maxY = -1; $n = 0; $sum = 0
$endX = [Math]::Min($X + $W, $bmpA.Width); $endY = [Math]::Min($Y + $H, $bmpA.Height)
for ($yy = $Y; $yy -lt $endY; $yy++) {
  for ($xx = $X; $xx -lt $endX; $xx++) {
    $ca = $bmpA.GetPixel($xx, $yy); $cb = $bmpB.GetPixel($xx, $yy)
    $d = [Math]::Abs($ca.R - $cb.R) + [Math]::Abs($ca.G - $cb.G) + [Math]::Abs($ca.B - $cb.B)
    if ($d -ge $Tol) {
      $n++; $sum += $d
      if ($xx -lt $minX) { $minX = $xx }; if ($xx -gt $maxX) { $maxX = $xx }
      if ($yy -lt $minY) { $minY = $yy }; if ($yy -gt $maxY) { $maxY = $yy }
    }
  }
}
$bmpA.Dispose(); $bmpB.Dispose()
if ($n -gt 0) { $box = "[$minX,$minY]-[$maxX,$maxY] $($maxX-$minX+1)x$($maxY-$minY+1)" } else { $box = 'none' }
$avg = if ($n) { [Math]::Round($sum / $n, 1) } else { 0 }
"diffPixels=$n box=$box avgDelta=$avg"