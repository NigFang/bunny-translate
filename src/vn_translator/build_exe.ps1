# Builds BunnyVNTranslator.exe using Windows built-in .NET Framework C# compiler (csc.exe)
# Also generates a sharp multi-resolution Windows .ico icon from src/ui_sample/assets/app_logo.jpg.

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Resolve-Path (Join-Path $ScriptDir "..\..")
$LogoJpg = Join-Path $RepoRoot "src\ui_sample\assets\app_logo.jpg"
$IcoOut = Join-Path $ScriptDir "launcher\bunny.ico"
$CsFile = Join-Path $ScriptDir "launcher\BunnyVNTranslator.cs"
$OutExeRoot = Join-Path $RepoRoot "BunnyVNTranslator.exe"

Add-Type -AssemblyName System.Drawing

# Convert app_logo.jpg into a crisp 256x256 PNG-backed ICO
function New-PngIcon {
    param([string]$SourceImagePath, [string]$OutIcoPath)

    $srcImg = [System.Drawing.Image]::FromFile($SourceImagePath)
    $sizes = @(256, 64, 32)
    $pngBlobs = @()

    foreach ($sz in $sizes) {
        $bmp = New-Object System.Drawing.Bitmap($sz, $sz)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.DrawImage($srcImg, 0, 0, $sz, $sz)
        $g.Dispose()

        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $pngBlobs += ,($ms.ToArray())
        $ms.Dispose()
        $bmp.Dispose()
    }
    $srcImg.Dispose()

    $fs = [System.IO.File]::Create($OutIcoPath)
    $bw = New-Object System.IO.BinaryWriter($fs)

    # ICONDIR header: reserved=0, type=1 (icon), count=3
    $bw.Write([UInt16]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]$sizes.Count)

    $offset = 6 + (16 * $sizes.Count)
    for ($i = 0; $i -lt $sizes.Count; $i++) {
        $sz = $sizes[$i]
        $blob = $pngBlobs[$i]
        $wByte = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
        $bw.Write($wByte)            # width
        $bw.Write($wByte)            # height
        $bw.Write([byte]0)           # color count
        $bw.Write([byte]0)           # reserved
        $bw.Write([UInt16]1)         # planes
        $bw.Write([UInt16]32)        # bit count
        $bw.Write([UInt32]$blob.Length)
        $bw.Write([UInt32]$offset)
        $offset += $blob.Length
    }

    foreach ($blob in $pngBlobs) {
        $bw.Write($blob)
    }

    $bw.Dispose()
    $fs.Dispose()
}

if (Test-Path $LogoJpg) {
    New-PngIcon -SourceImagePath $LogoJpg -OutIcoPath $IcoOut
    Write-Host "Generated icon: $IcoOut"
}

$Csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $Csc)) {
    throw "csc.exe not found at $Csc"
}

$cscArgs = @(
    "/nologo",
    "/target:winexe",
    "/optimize+",
    "/out:$OutExeRoot",
    "/r:System.Windows.Forms.dll",
    "/r:System.Drawing.dll"
)
if (Test-Path $IcoOut) {
    $cscArgs += "/win32icon:$IcoOut"
}
$cscArgs += $CsFile

& $Csc @cscArgs
if ($LASTEXITCODE -ne 0) {
    throw "csc compilation failed with exit code $LASTEXITCODE"
}

Write-Host "Successfully built: $OutExeRoot"
