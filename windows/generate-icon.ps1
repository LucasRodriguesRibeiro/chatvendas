param(
  [string]$OutPath = (Join-Path $PSScriptRoot "zapcrm.ico")
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

function New-ZapIconBitmap([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.Clear([System.Drawing.Color]::Transparent)

  # Rounded emerald badge background
  $pad = [int]([Math]::Max(1, [Math]::Round($size * 0.06)))
  $w = $size - ($pad * 2)
  $r = [int]([Math]::Round($w * 0.24))

  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc($pad, $pad, $r * 2, $r * 2, 180, 90)
  $path.AddArc($pad + $w - ($r * 2), $pad, $r * 2, $r * 2, 270, 90)
  $path.AddArc($pad + $w - ($r * 2), $pad + $w - ($r * 2), $r * 2, $r * 2, 0, 90)
  $path.AddArc($pad, $pad + $w - ($r * 2), $r * 2, $r * 2, 90, 90)
  $path.CloseFigure()

  $rect = New-Object System.Drawing.Rectangle($pad, $pad, $w, $w)
  $c1 = [System.Drawing.Color]::FromArgb(255, 16, 185, 129)
  $c2 = [System.Drawing.Color]::FromArgb(255, 5, 150, 105)
  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $c1, $c2, [float]45.0)
  $g.FillPath($bgBrush, $path)

  # White chat bubble inside
  $bx = [float]($size * 0.21)
  $by = [float]($size * 0.22)
  $bw = [float]($size * 0.58)
  $bh = [float]($size * 0.46)
  $whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $g.FillEllipse($whiteBrush, $bx, $by, $bw, $bh)

  # Chat bubble tail
  [System.Drawing.PointF[]]$tail = @(
    (New-Object System.Drawing.PointF([float]($size * 0.30), [float]($size * 0.60))),
    (New-Object System.Drawing.PointF([float]($size * 0.23), [float]($size * 0.78))),
    (New-Object System.Drawing.PointF([float]($size * 0.44), [float]($size * 0.66)))
  )
  $g.FillPolygon($whiteBrush, $tail)

  # 3 dark emerald AI dots inside bubble
  $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 6, 95, 70))
  $dotR = [float]([Math]::Max(1.2, $size * 0.055))
  $cy = [float]($size * 0.45)
  foreach ($cxRatio in @(0.38, 0.50, 0.62)) {
    $cx = [float]($size * $cxRatio)
    $g.FillEllipse($dotBrush, [float]($cx - $dotR), [float]($cy - $dotR), [float]($dotR * 2), [float]($dotR * 2))
  }

  $dotBrush.Dispose()
  $whiteBrush.Dispose()
  $bgBrush.Dispose()
  $path.Dispose()
  $g.Dispose()
  return $bmp
}

# Build multi-size PNG-compressed ICO (16, 32, 48, 256)
$sizes = @(16, 32, 48, 256)
$pngBuffers = @()
foreach ($s in $sizes) {
  $bmp = New-ZapIconBitmap $s
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $pngBuffers += ,@($s, $ms.ToArray())
  $ms.Dispose()
  $bmp.Dispose()
}

$fs = [System.IO.File]::Open($OutPath, [System.IO.FileMode]::Create)
$bw = New-Object System.IO.BinaryWriter($fs)

# ICONDIR header
$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]$pngBuffers.Count)

$offset = 6 + (16 * $pngBuffers.Count)
foreach ($entry in $pngBuffers) {
  $s = [int]$entry[0]
  $bytes = [byte[]]$entry[1]
  $dim = if ($s -ge 256) { [byte]0 } else { [byte]$s }
  $bw.Write($dim)
  $bw.Write($dim)
  $bw.Write([byte]0)
  $bw.Write([byte]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]32)
  $bw.Write([UInt32]$bytes.Length)
  $bw.Write([UInt32]$offset)
  $offset += $bytes.Length
}

foreach ($entry in $pngBuffers) {
  $bytes = [byte[]]$entry[1]
  $bw.Write($bytes)
}

$bw.Flush()
$bw.Dispose()
$fs.Dispose()
Write-Host "Icon generated cleanly: $OutPath"
