param(
  [string]$PathA, [string]$PathB, [string]$Out,
  [int]$X = 240, [int]$Y = 32, [int]$W = 92, [int]$H = 56,
  [double]$Scale = 8, [int]$Gap = 12
)
# 把两张截图的同一区域放大后左右拼接，用来肉眼比对两处细节。
Add-Type -AssemblyName System.Drawing
$bmpA = [System.Drawing.Bitmap]::FromFile((Resolve-Path $PathA))
$bmpB = [System.Drawing.Bitmap]::FromFile((Resolve-Path $PathB))
$dw = [int]($W * $Scale); $dh = [int]($H * $Scale)
$dst = New-Object System.Drawing.Bitmap(($dw * 2 + $Gap), $dh)
$g = [System.Drawing.Graphics]::FromImage($dst)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
$src = New-Object System.Drawing.Rectangle($X, $Y, $W, $H)
$g.DrawImage($bmpA, (New-Object System.Drawing.Rectangle(0, 0, $dw, $dh)), $src, [System.Drawing.GraphicsUnit]::Pixel)
$g.DrawImage($bmpB, (New-Object System.Drawing.Rectangle(($dw + $Gap), 0, $dw, $dh)), $src, [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose()
$dst.Save((Join-Path (Get-Location) $Out), [System.Drawing.Imaging.ImageFormat]::Png)
$dst.Dispose(); $bmpA.Dispose(); $bmpB.Dispose()
"wrote $Out"