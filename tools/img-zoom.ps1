param([string]$In,[string]$Out,[int]$X=0,[int]$Y=0,[int]$W=105,[int]$H=105,[int]$S=4)
Add-Type -AssemblyName System.Drawing
$img=[System.Drawing.Image]::FromFile($In)
$bmp=New-Object System.Drawing.Bitmap ($W*$S),($H*$S)
$g=[System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$src=New-Object System.Drawing.Rectangle $X,$Y,$W,$H
$dst=New-Object System.Drawing.Rectangle 0,0,($W*$S),($H*$S)
$g.DrawImage($img,$dst,$src,[System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose(); $bmp.Save($Out,[System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose(); $img.Dispose()
"saved $Out"
