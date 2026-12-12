param([string]$Dir = "E:\AI\DSH\codexwp\data\nav\sc", [int]$X = 120, [int]$Y = 200, [int]$W = 180, [int]$H = 200)
Add-Type -AssemblyName System.Drawing
$files = Get-ChildItem -Path $Dir -Filter *.jpg | Sort-Object Name
foreach ($f in $files) {
  $img = [System.Drawing.Image]::FromFile($f.FullName)
  $bmp = New-Object System.Drawing.Bitmap $img
  $sum = 0.0; $n = 0
  for ($y = $Y; $y -lt ($Y + $H); $y += 8) {
    for ($x = $X; $x -lt ($X + $W); $x += 8) {
      $c = $bmp.GetPixel($x, $y)
      $sum += ($c.R + $c.G + $c.B) / 3.0
      $n++
    }
  }
  "{0} {1:N1}" -f $f.Name, ($sum / $n)
  $bmp.Dispose(); $img.Dispose()
}