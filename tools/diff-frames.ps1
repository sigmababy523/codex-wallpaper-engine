param(
  [string]$A = "C:\Users\1\Desktop\cwpe-portable-20261130\frames\f006.png",
  [string]$B = "C:\Users\1\Desktop\cwpe-portable-20261130\frames\f030.png",
  [int]$Threshold = 10
)
# 比较两帧，输出差异的包围�?+ 粗粒度热力图，用来定位「黑边」到底在哪块区域�?$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$bmpA = [System.Drawing.Bitmap]::FromFile($A)
$bmpB = [System.Drawing.Bitmap]::FromFile($B)
if ($bmpA.Width -ne $bmpB.Width -or $bmpA.Height -ne $bmpB.Height) { "size mismatch"; exit 1 }
$w = $bmpA.Width; $h = $bmpA.Height

$minX = $w; $minY = $h; $maxX = -1; $maxY = -1; $count = 0
$cols = 76; $rows = 40
$grid = New-Object 'int[,]' $rows, $cols

for ($y = 0; $y -lt $h; $y += 2) {
  for ($x = 0; $x -lt $w; $x += 2) {
    $pa = $bmpA.GetPixel($x, $y); $pb = $bmpB.GetPixel($x, $y)
    $d = [Math]::Abs($pa.R - $pb.R) + [Math]::Abs($pa.G - $pb.G) + [Math]::Abs($pa.B - $pb.B)
    if ($d -gt $Threshold) {
      $count++
      if ($x -lt $minX) { $minX = $x }; if ($y -lt $minY) { $minY = $y }
      if ($x -gt $maxX) { $maxX = $x }; if ($y -gt $maxY) { $maxY = $y }
      $gx = [Math]::Min($cols - 1, [int]($x * $cols / $w))
      $gy = [Math]::Min($rows - 1, [int]($y * $rows / $h))
      $grid[$gy, $gx]++
    }
  }
}
$bmpA.Dispose(); $bmpB.Dispose()

"diff pixels: $count"
"bbox: x $minX..$maxX  y $minY..$maxY"
"--- heatmap (col=x, row=y, . = none, digits = intensity) ---"
for ($gy = 0; $gy -lt $rows; $gy++) {
  $line = ''
  for ($gx = 0; $gx -lt $cols; $gx++) {
    $v = $grid[$gy, $gx]
    if ($v -eq 0) { $line += '.' }
    elseif ($v -lt 3) { $line += '1' }
    elseif ($v -lt 10) { $line += '3' }
    elseif ($v -lt 30) { $line += '5' }
    elseif ($v -lt 80) { $line += '7' }
    else { $line += '9' }
  }
  "{0,2} {1}" -f ($gy * $h / $rows), $line
}
