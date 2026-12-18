# Generates pixel-perfect 1:1 dark mode map images (408x536) and turn arrow icons (48x48)
# Exact 408px width matches Huawei Watch Fit 3 physical display; extra 56px height enables
# zero-scale, zero-canvas smooth vertical panning on LiteOS UIImage.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$repoRoot = Split-Path -Parent $PSScriptRoot
$baseJs   = Join-Path $repoRoot "entry\src\main\js\MainAbility"
$mapsDir  = Join-Path $baseJs "common\maps"
$iconDir  = Join-Path $baseJs "common\icons"
New-Item -ItemType Directory -Path $mapsDir -Force | Out-Null
New-Item -ItemType Directory -Path $iconDir -Force | Out-Null

function New-Color([int]$a, [int]$r, [int]$g, [int]$b) {
  return [System.Drawing.Color]::FromArgb($a, $r, $g, $b)
}

function Draw-StreetWithDots($g, [System.Drawing.PointF[]]$pts, [float]$width, [bool]$withDots) {
  $casingPen = New-Object System.Drawing.Pen (New-Color 255 56 60 66), ($width + 5)
  $casingPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $casingPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $casingPen.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLines($casingPen, $pts)
  $casingPen.Dispose()

  $fillPen = New-Object System.Drawing.Pen (New-Color 255 86 91 98), $width
  $fillPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $fillPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $fillPen.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLines($fillPen, $pts)
  $fillPen.Dispose()

  if ($withDots) {
    $dotPen = New-Object System.Drawing.Pen (New-Color 155 160 168 176), 2.0
    $dotPen.DashPattern = [float[]]@(2.0, 4.0)
    $g.DrawLines($dotPen, $pts)
    $dotPen.Dispose()
  }
}

function Draw-Arterial($g, [System.Drawing.PointF[]]$pts, [float]$width) {
  $cPen = New-Object System.Drawing.Pen (New-Color 255 64 60 46), ($width + 4)
  $cPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $cPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $cPen.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLines($cPen, $pts)
  $cPen.Dispose()

  $fPen = New-Object System.Drawing.Pen (New-Color 255 168 159 122), $width
  $fPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $fPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $fPen.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLines($fPen, $pts)
  $fPen.Dispose()
}

function Draw-Alley($g, [System.Drawing.PointF[]]$pts, [float]$width) {
  $pen = New-Object System.Drawing.Pen (New-Color 255 15 17 19), $width
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $g.DrawLines($pen, $pts)
  $pen.Dispose()
}

function Draw-PassedRoute($g, [System.Drawing.PointF[]]$pts) {
  $glow = New-Object System.Drawing.Pen (New-Color 95 160 175 192), 18
  $glow.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $glow.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $glow.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLines($glow, $pts)
  $glow.Dispose()

  $core = New-Object System.Drawing.Pen (New-Color 235 128 140 156), 11
  $core.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $core.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $core.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLines($core, $pts)
  $core.Dispose()
}

function Draw-ActiveRoute($g, [System.Drawing.PointF[]]$pts) {
  $glow = New-Object System.Drawing.Pen (New-Color 75 59 130 246), 24
  $glow.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $glow.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $glow.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLines($glow, $pts)
  $glow.Dispose()

  $edge = New-Object System.Drawing.Pen (New-Color 235 96 165 250), 16
  $edge.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $edge.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $edge.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLines($edge, $pts)
  $edge.Dispose()

  $core = New-Object System.Drawing.Pen (New-Color 255 29 111 242), 10.5
  $core.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $core.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $core.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLines($core, $pts)
  $core.Dispose()
}

function Pts([object[]]$pairs) {
  $arr = New-Object System.Drawing.PointF[] $pairs.Length
  for ($i = 0; $i -lt $pairs.Length; $i++) {
    $arr[$i] = New-Object System.Drawing.PointF ([float]$pairs[$i][0]), ([float]$pairs[$i][1])
  }
  return $arr
}

function Create-MapTile([string]$fileName, [scriptblock]$drawer) {
  $w = 408
  $h = 536
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $g.Clear((New-Color 255 32 34 36))

  # Subtle urban block grid texture
  $blockBrush = New-Object System.Drawing.SolidBrush (New-Color 255 39 41 44)
  $g.FillRectangle($blockBrush, 20, 26, 152, 120)
  $g.FillRectangle($blockBrush, 234, 30, 146, 118)
  $g.FillRectangle($blockBrush, 22, 192, 150, 142)
  $g.FillRectangle($blockBrush, 232, 196, 144, 138)
  $g.FillRectangle($blockBrush, 24, 370, 148, 132)
  $g.FillRectangle($blockBrush, 232, 368, 142, 134)
  $blockBrush.Dispose()

  & $drawer $g $w $h

  $outPath = Join-Path $mapsDir $fileName
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}

# Center vertical street is at x = 204 (matches blue location dot at x = 204!)
# Turn intersection sits at y = 172; start dot sits at y = 322 (so at top = -56 -> 322 - 56 = 266!)

# 1. map_right.png — Approaching Pho Trang Tien (turn right)
Create-MapTile "map_right.png" {
  param($g, $w, $h)

  Draw-Alley $g (Pts @(@(176, 60), @(176, 154), @(142, 154))) 4.5
  Draw-Alley $g (Pts @(@(252, 218), @(302, 218), @(302, 294))) 4.5
  Draw-Alley $g (Pts @(@(276, 250), @(348, 250))) 4.0
  Draw-Alley $g (Pts @(@(92, 226), @(92, 326), @(144, 326))) 4.5
  Draw-Alley $g (Pts @(@(260, 384), @(314, 384), @(314, 462))) 4.5

  Draw-StreetWithDots $g (Pts @(@(0, 278), @(408, 278))) 10 $false
  Draw-StreetWithDots $g (Pts @(@(64, 0), @(64, 536))) 11 $false

  Draw-StreetWithDots $g (Pts @(@(204, 0), @(204, 536))) 17 $true
  Draw-StreetWithDots $g (Pts @(@(0, 172), @(408, 172))) 17 $true
  Draw-StreetWithDots $g (Pts @(@(0, 396), @(408, 396))) 16 $true
  Draw-StreetWithDots $g (Pts @(@(364, 0), @(364, 536))) 15 $true

  Draw-Arterial $g (Pts @(@(232, 0), @(408, 98))) 12

  $font = New-Object System.Drawing.Font "Segoe UI", 16, ([System.Drawing.FontStyle]::Regular)
  $lblBrush = New-Object System.Drawing.SolidBrush (New-Color 195 144 150 158)
  $g.DrawString("Đồng Khởi", $font, $lblBrush, 20, 366)
  $g.DrawString("Tràng Tiền", $font, $lblBrush, 232, 142)
  $lblBrush.Dispose()
  $font.Dispose()

  Draw-PassedRoute $g (Pts @(@(364, 238), @(364, 396), @(204, 396), @(204, 322)))
  Draw-ActiveRoute $g (Pts @(@(204, 322), @(204, 172), @(408, 172)))
}

# 2. map_left.png — On Pho Trang Tien approaching Ly Thai To (turn left)
Create-MapTile "map_left.png" {
  param($g, $w, $h)

  $parkBrush = New-Object System.Drawing.SolidBrush (New-Color 255 29 46 35)
  $g.FillRectangle($parkBrush, 260, 196, 128, 160)
  $parkBrush.Dispose()

  Draw-Alley $g (Pts @(@(124, 72), @(124, 158), @(76, 158))) 4.5
  Draw-Alley $g (Pts @(@(252, 58), @(322, 58), @(322, 128))) 4.5
  Draw-Alley $g (Pts @(@(80, 264), @(154, 264), @(154, 344))) 4.5

  Draw-StreetWithDots $g (Pts @(@(54, 0), @(54, 536))) 11 $false
  Draw-StreetWithDots $g (Pts @(@(204, 0), @(204, 536))) 17 $true
  Draw-StreetWithDots $g (Pts @(@(0, 170), @(408, 170))) 17 $true
  Draw-StreetWithDots $g (Pts @(@(0, 386), @(408, 386))) 15 $true
  Draw-Arterial $g (Pts @(@(0, 74), @(202, 0))) 12

  $font = New-Object System.Drawing.Font "Segoe UI", 16, ([System.Drawing.FontStyle]::Regular)
  $lblBrush = New-Object System.Drawing.SolidBrush (New-Color 195 144 150 158)
  $g.DrawString("Lý Thái Tổ", $font, $lblBrush, 20, 140)
  $g.DrawString("Tràng Tiền", $font, $lblBrush, 224, 342)
  $lblBrush.Dispose()
  $font.Dispose()

  Draw-PassedRoute $g (Pts @(@(204, 536), @(204, 322)))
  Draw-ActiveRoute $g (Pts @(@(204, 322), @(204, 170), @(0, 170)))
}

# 3. map_straight.png — Along Ho Hoan Kiem (Dinh Tien Hoang straight ahead)
Create-MapTile "map_straight.png" {
  param($g, $w, $h)

  $waterBrush = New-Object System.Drawing.SolidBrush (New-Color 255 24 44 64)
  $g.FillRectangle($waterBrush, 0, 42, 152, 410)
  $waterBrush.Dispose()

  Draw-Alley $g (Pts @(@(270, 84), @(342, 84), @(342, 160))) 4.5
  Draw-Alley $g (Pts @(@(262, 246), @(334, 246), @(334, 326))) 4.5
  Draw-Alley $g (Pts @(@(272, 396), @(352, 396))) 4.5

  Draw-StreetWithDots $g (Pts @(@(204, 0), @(204, 536))) 18 $true
  Draw-StreetWithDots $g (Pts @(@(202, 172), @(408, 172))) 15 $true
  Draw-StreetWithDots $g (Pts @(@(202, 356), @(408, 356))) 15 $true
  Draw-Arterial $g (Pts @(@(374, 0), @(374, 536))) 12

  $font = New-Object System.Drawing.Font "Segoe UI", 15, ([System.Drawing.FontStyle]::Regular)
  $lblBrush = New-Object System.Drawing.SolidBrush (New-Color 200 130 165 198)
  $g.DrawString("Hồ Hoàn Kiếm", $font, $lblBrush, 10, 214)
  $lblBrush.Dispose()
  $lbl2 = New-Object System.Drawing.SolidBrush (New-Color 195 144 150 158)
  $g.DrawString("Đinh Tiên Hoàng", $font, $lbl2, 222, 142)
  $lbl2.Dispose()
  $font.Dispose()

  Draw-PassedRoute $g (Pts @(@(204, 536), @(204, 322)))
  Draw-ActiveRoute $g (Pts @(@(204, 322), @(204, 0)))
}

# 4. map_roundabout.png — Approaching Opera House roundabout (exit right)
Create-MapTile "map_roundabout.png" {
  param($g, $w, $h)

  Draw-Alley $g (Pts @(@(52, 274), @(120, 274), @(120, 352))) 4.5
  Draw-Alley $g (Pts @(@(286, 278), @(356, 278), @(356, 360))) 4.5

  Draw-StreetWithDots $g (Pts @(@(204, 216), @(204, 536))) 17 $true
  Draw-StreetWithDots $g (Pts @(@(204, 0), @(204, 124))) 16 $true
  Draw-StreetWithDots $g (Pts @(@(0, 170), @(158, 170))) 16 $true
  Draw-StreetWithDots $g (Pts @(@(250, 170), @(408, 170))) 17 $true
  Draw-Arterial $g (Pts @(@(270, 206), @(408, 344))) 12

  $rCasing = New-Object System.Drawing.Pen (New-Color 255 56 60 66), 22
  $g.DrawEllipse($rCasing, 158, 124, 92, 92)
  $rCasing.Dispose()
  $rFill = New-Object System.Drawing.Pen (New-Color 255 86 91 98), 16
  $g.DrawEllipse($rFill, 158, 124, 92, 92)
  $rFill.Dispose()

  $islBrush = New-Object System.Drawing.SolidBrush (New-Color 255 34 54 42)
  $g.FillEllipse($islBrush, 174, 140, 60, 60)
  $islBrush.Dispose()

  $font = New-Object System.Drawing.Font "Segoe UI", 15, ([System.Drawing.FontStyle]::Regular)
  $lblBrush = New-Object System.Drawing.SolidBrush (New-Color 195 144 150 158)
  $g.DrawString("Nhà Hát Lớn", $font, $lblBrush, 20, 130)
  $lblBrush.Dispose()
  $font.Dispose()

  Draw-PassedRoute $g (Pts @(@(204, 536), @(204, 322)))
  Draw-ActiveRoute $g (Pts @(@(204, 322), @(204, 218), @(236, 204), @(250, 170), @(408, 170)))
}

# =====================================================================
# Crisp anti-aliased 48x48 transparent white turn arrow icons (PNG)
# =====================================================================
function Create-ArrowIcon([string]$fileName, [scriptblock]$drawer) {
  $size = 48
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), 6.2
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)

  & $drawer $g $pen $brush

  $pen.Dispose()
  $brush.Dispose()
  $bmp.Save((Join-Path $iconDir $fileName), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}

Create-ArrowIcon "turn_right.png" {
  param($g, $pen, $brush)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddLine(14, 42, 14, 24)
  $path.AddArc(14, 13, 18, 18, 180, 90)
  $path.AddLine(23, 13, 31, 13)
  $g.DrawPath($pen, $path)
  $path.Dispose()
  $g.FillPolygon($brush, (Pts @(@(43, 13), @(28, 4), @(28, 22))))
}

Create-ArrowIcon "turn_left.png" {
  param($g, $pen, $brush)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddLine(34, 42, 34, 24)
  $path.AddArc(16, 13, 18, 18, 0, -90)
  $path.AddLine(25, 13, 17, 13)
  $g.DrawPath($pen, $path)
  $path.Dispose()
  $g.FillPolygon($brush, (Pts @(@(5, 13), @(20, 4), @(20, 22))))
}

Create-ArrowIcon "turn_straight.png" {
  param($g, $pen, $brush)
  $g.DrawLine($pen, 24, 42, 24, 17)
  $g.FillPolygon($brush, (Pts @(@(24, 4), @(14, 19), @(34, 19))))
}

Create-ArrowIcon "turn_slight_right.png" {
  param($g, $pen, $brush)
  $g.DrawLines($pen, (Pts @(@(16, 42), @(16, 26), @(32, 11))))
  $g.FillPolygon($brush, (Pts @(@(39, 5), @(23, 8), @(35, 20))))
}

Create-ArrowIcon "turn_slight_left.png" {
  param($g, $pen, $brush)
  $g.DrawLines($pen, (Pts @(@(32, 42), @(32, 26), @(16, 11))))
  $g.FillPolygon($brush, (Pts @(@(9, 5), @(25, 8), @(13, 20))))
}

Create-ArrowIcon "turn_uturn.png" {
  param($g, $pen, $brush)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddLine(33, 42, 33, 17)
  $path.AddArc(15, 7, 18, 18, 0, -180)
  $path.AddLine(15, 17, 15, 29)
  $g.DrawPath($pen, $path)
  $path.Dispose()
  $g.FillPolygon($brush, (Pts @(@(15, 41), @(7, 27), @(23, 27))))
}

Create-ArrowIcon "turn_roundabout.png" {
  param($g, $pen, $brush)
  $thinPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), 4.8
  $thinPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $thinPen.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawEllipse($thinPen, 13, 12, 20, 20)
  $g.DrawLine($thinPen, 23, 43, 23, 32)
  $g.DrawLine($thinPen, 31, 17, 37, 11)
  $thinPen.Dispose()
  $g.FillPolygon($brush, (Pts @(@(43, 6), @(30, 8), @(39, 17))))
}

Create-ArrowIcon "turn_arrive.png" {
  param($g, $pen, $brush)
  $g.FillEllipse($brush, 12, 6, 24, 24)
  $g.FillPolygon($brush, (Pts @(@(14, 23), @(34, 23), @(24, 42))))
  $holeBrush = New-Object System.Drawing.SolidBrush (New-Color 255 17 20 25)
  $g.FillEllipse($holeBrush, 19, 13, 10, 10)
  $holeBrush.Dispose()
}

Write-Host "Generated 408x536 pixel-perfect map tiles & 48x48 arrow icons!" -ForegroundColor Green
Get-ChildItem $mapsDir | Select-Object Name, Length
