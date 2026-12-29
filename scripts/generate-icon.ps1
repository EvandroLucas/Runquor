Add-Type -AssemblyName System.Drawing
$outputDirectory = Join-Path $PSScriptRoot '..\src-tauri\icons'
New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
$bitmap = New-Object System.Drawing.Bitmap 256, 256
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.Clear([System.Drawing.Color]::Transparent)
$shape = New-Object System.Drawing.Drawing2D.GraphicsPath
$shape.AddArc(8, 8, 80, 80, 180, 90)
$shape.AddArc(168, 8, 80, 80, 270, 90)
$shape.AddArc(168, 168, 80, 80, 0, 90)
$shape.AddArc(8, 168, 80, 80, 90, 90)
$shape.CloseFigure()
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.Point]::new(0, 0)), ([System.Drawing.Point]::new(256, 256)), ([System.Drawing.ColorTranslator]::FromHtml('#b6a1ff')), ([System.Drawing.ColorTranslator]::FromHtml('#7352db'))
$graphics.FillPath($brush, $shape)
$triangle = [System.Drawing.PointF[]]@([System.Drawing.PointF]::new(101, 70), [System.Drawing.PointF]::new(101, 186), [System.Drawing.PointF]::new(186, 128))
$graphics.FillPolygon([System.Drawing.Brushes]::White, $triangle)
$bitmap.Save((Join-Path $outputDirectory 'source.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$brush.Dispose()
$shape.Dispose()
$graphics.Dispose()
$bitmap.Dispose()
