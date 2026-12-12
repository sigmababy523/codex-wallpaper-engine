param([string]$In, [string]$Out, [int]$W = 420, [int]$H = 420, [int]$X = 0, [int]$Y = 0)
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile($In)
$bmp = New-Object System.Drawing.Bitmap $src.Width, $src.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.DrawImage($src, 0, 0, $src.Width, $src.Height)
$g.Dispose()
$rect = New-Object System.Drawing.Rectangle $X, $Y, $W, $H
$crop = $bmp.Clone($rect, $bmp.PixelFormat)
$crop.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$crop.Dispose(); $bmp.Dispose(); $src.Dispose()
"cropped $Out"