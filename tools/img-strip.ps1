param(
  [string]$Dir = "E:\AI\DSH\codexwp\data\nav\sc",
  [string]$Out = "E:\AI\DSH\codexwp\data\nav\sc-strip.png",
  [int]$X = 0, [int]$Y = 20, [int]$W = 130, [int]$H = 80,
  [int]$Scale = 3, [int]$Max = 12
)
Add-Type -AssemblyName System.Drawing
$files = Get-ChildItem -Path $Dir -Filter *.jpg | Sort-Object Name | Select-Object -First $Max
$cw = $W * $Scale; $chh = $H * $Scale
$sheet = New-Object System.Drawing.Bitmap ($cw * $files.Count), ($chh + 14)
$g = [System.Drawing.Graphics]::FromImage($sheet)
$g.Clear([System.Drawing.Color]::FromArgb(255, 20, 20, 20))
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$i = 0
foreach ($f in $files) {
  $img = [System.Drawing.Image]::FromFile($f.FullName)
  $src = New-Object System.Drawing.Rectangle $X, $Y, ([Math]::Min($W, $img.Width - $X)), ([Math]::Min($H, $img.Height - $Y))
  $dst = New-Object System.Drawing.Rectangle ($i * $cw), 14, $cw, $chh
  $g.DrawImage($img, $dst, $src, [System.Drawing.GraphicsUnit]::Pixel)
  $g.DrawString($f.BaseName, (New-Object System.Drawing.Font 'Consolas', 8), [System.Drawing.Brushes]::White, ($i * $cw + 2), 1)
  $img.Dispose()
  $i++
}
$g.Dispose()
$sheet.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$sheet.Dispose()
"saved $Out ($($files.Count) frames, src $($src.Width)x$($src.Height))"