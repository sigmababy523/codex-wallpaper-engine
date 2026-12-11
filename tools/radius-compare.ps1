Add-Type -AssemblyName System.Drawing

$dir = 'E:\AI\DSH\codexwp\data\radius'
function Load-Img($p) { return [System.Drawing.Image]::FromFile($p) }

$bs = Load-Img "$dir\before-star.png"
$as = Load-Img "$dir\after-star.png"
$bh = Load-Img "$dir\before-head.png"
$ah = Load-Img "$dir\after-head.png"

$pad = 24
$capH = 64
$colW = [Math]::Max($bs.Width + $as.Width + $pad, $bh.Width + $ah.Width + $pad) + $pad * 2
$rowH1 = [Math]::Max($bs.Height, $as.Height) + $capH
$rowH2 = [Math]::Max($bh.Height, $ah.Height) + $capH
$titleH = 56
$W = $colW
$H = $titleH + $rowH1 + $rowH2 + $pad

$bmp = New-Object System.Drawing.Bitmap($W, $H)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.TextRenderingHint = 'ClearTypeGridFit'
$g.Clear([System.Drawing.Color]::FromArgb(18, 18, 20))

$fTitle = New-Object System.Drawing.Font('Microsoft YaHei', 16, [System.Drawing.FontStyle]::Bold)
$fCap = New-Object System.Drawing.Font('Microsoft YaHei', 10.5)
$bTitle = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(240, 240, 245))
$bCap = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(178, 180, 190))
$bGood = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(120, 220, 150))

$g.DrawString('相邻嵌套圆角：本次只动内圆角（截图按 6x / 8x 放大）', $fTitle, $bTitle, $pad, 14)

# row 1: star
$y = $titleH
$g.DrawString('外层 div.cwpe-item  R=10  描边 1px  内间距 6px  d=7   →  r 应为 5', $fCap, $bCap, $pad, $y)
$g.DrawImage($bs, $pad, $y + 26, $bs.Width, $bs.Height)
$g.DrawString('改前  r=7', $fCap, $bCap, $pad, $y + 26 + $bs.Height + 4)
$g.DrawImage($as, $pad + $bs.Width + $pad, $y + 26, $as.Width, $as.Height)
$g.DrawString('改后  r=5   Δ −2', $fCap, $bGood, $pad + $bs.Width + $pad, $y + 26 + $as.Height + 4)

# row 2: header button
$y2 = $titleH + $rowH1
$g.DrawString('外层 div.cwpe-panel  R=14  描边 0  内间距 9.5px  d=9.5   →  r 应为 7', $fCap, $bCap, $pad, $y2)
$g.DrawImage($bh, $pad, $y2 + 26, $bh.Width, $bh.Height)
$g.DrawString('改前  r=8', $fCap, $bCap, $pad, $y2 + 26 + $bh.Height + 4)
$g.DrawImage($ah, $pad + $bh.Width + $pad, $y2 + 26, $ah.Width, $ah.Height)
$g.DrawString('改后  r=7   Δ −1', $fCap, $bGood, $pad + $bh.Width + $pad, $y2 + 26 + $ah.Height + 4)

$out = "$dir\compare.png"
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
$bs.Dispose(); $as.Dispose(); $bh.Dispose(); $ah.Dispose()
Write-Output "saved $out"