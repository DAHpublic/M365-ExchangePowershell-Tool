<#
.SYNOPSIS
    Baut dist\M365ExchangeTool.exe (PS2EXE, ohne Konsolenfenster).

.DESCRIPTION
    Packt die App (Startskript, lib, web, demo, LICENSE) in ein ZIP, bettet es in den Starter
    build\Bootstrap.template.ps1 ein und kompiliert diesen mit PS2EXE zu einer EXE.
    Laeuft unter Windows PowerShell 5.1 oder PowerShell 7 auf Windows.

    Voraussetzung (einmalig):  Install-Module ps2exe -Scope CurrentUser

.PARAMETER OutputPath
    Zielordner der EXE. Standard: dist

.PARAMETER SkipCompile
    Erzeugt nur das Starter-Skript (dist\M365ExchangeTool.ps1), ohne PS2EXE. Zum Testen.

.EXAMPLE
    .\build\Build-Exe.ps1
#>
[CmdletBinding()]
param(
    [string]$OutputPath,
    [switch]$SkipCompile
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if (-not $OutputPath) { $OutputPath = Join-Path $root 'dist' }
New-Item -ItemType Directory -Path $OutputPath -Force | Out-Null

# Version aus dem Startskript
$startScript = Join-Path $root 'Start-M365ExchangeTool.ps1'
$m = Select-String -Path $startScript -Pattern "^\`$AppVersion = '([0-9.]+)'" | Select-Object -First 1
if (-not $m) { throw 'AppVersion nicht im Startskript gefunden.' }
$version = $m.Matches[0].Groups[1].Value
Write-Host "M365 Exchange Tool $version"

# 1. App-Dateien sammeln
$stage = Join-Path ([IO.Path]::GetTempPath()) ("m365tool-build-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage -Force | Out-Null
try {
    Copy-Item $startScript, (Join-Path $root 'LICENSE') -Destination $stage
    foreach ($dir in 'lib', 'web', 'demo') { Copy-Item (Join-Path $root $dir) -Destination $stage -Recurse }

    # 2. Pruefsummen (der Starter erkennt damit veraenderte oder beschaedigte Dateien)
    $manifest = [ordered]@{}
    Get-ChildItem $stage -Recurse -File | Sort-Object FullName | ForEach-Object {
        $rel = $_.FullName.Substring($stage.Length).TrimStart('\', '/') -replace '/', '\'
        $manifest[$rel] = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
    Write-Host "  $($manifest.Count) Dateien"

    # 3. ZIP (Eintraege mit '/' als Trennzeichen)
    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    $zipPath = Join-Path ([IO.Path]::GetTempPath()) ("m365tool-" + [guid]::NewGuid().ToString('N') + '.zip')
    $fs = [IO.File]::Open($zipPath, 'CreateNew')
    $zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($rel in $manifest.Keys) {
            $entry = $zip.CreateEntry(($rel -replace '\\', '/'), [System.IO.Compression.CompressionLevel]::Optimal)
            $es = $entry.Open()
            try { $bytes = [IO.File]::ReadAllBytes((Join-Path $stage $rel)); $es.Write($bytes, 0, $bytes.Length) } finally { $es.Dispose() }
        }
    }
    finally { $zip.Dispose(); $fs.Dispose() }
    $payload = [Convert]::ToBase64String([IO.File]::ReadAllBytes($zipPath))
    Remove-Item $zipPath -Force
    Write-Host ("  ZIP: {0:N0} KB" -f ($payload.Length * 3 / 4 / 1KB))

    # 4. Starter befuellen
    $template = Get-Content (Join-Path $PSScriptRoot 'Bootstrap.template.ps1') -Raw
    $manifestJson = ($manifest | ConvertTo-Json -Compress) -replace "'", "''"
    $bootstrap = $template.Replace('__VERSION__', $version).Replace('__MANIFEST__', $manifestJson).Replace('__PAYLOAD__', $payload)
    $bootstrapPath = Join-Path $OutputPath 'M365ExchangeTool.ps1'
    [IO.File]::WriteAllText($bootstrapPath, $bootstrap, (New-Object System.Text.UTF8Encoding($true)))

    if ($SkipCompile) { Write-Host "  Starter: $bootstrapPath"; return }

    # 5. Kompilieren
    if (-not (Get-Command Invoke-ps2exe -ErrorAction SilentlyContinue)) {
        if (-not (Get-Module -ListAvailable ps2exe)) { throw 'PS2EXE fehlt. Einmalig installieren: Install-Module ps2exe -Scope CurrentUser' }
        Import-Module ps2exe
    }
    $exe = Join-Path $OutputPath 'M365ExchangeTool.exe'
    $ps2exeArgs = @{
        inputFile   = $bootstrapPath
        outputFile  = $exe
        x64         = $true
        STA         = $true
        noConsole   = $true
        noOutput    = $true
        DPIAware    = $true
        iconFile    = (Join-Path $PSScriptRoot 'app.ico')
        title       = 'M365 Exchange Tool'
        description = 'M365 Exchange Tool - Exchange Online und Hybrid-Empfaenger verwalten'
        product     = 'M365 Exchange Tool'
        company     = 'M365 Exchange Tool'
        copyright   = 'MIT License'
        version     = "$version.0"
    }
    Invoke-ps2exe @ps2exeArgs
    if (-not (Test-Path $exe)) { throw 'PS2EXE hat keine EXE erzeugt.' }
    Remove-Item $bootstrapPath -Force
    $hash = (Get-FileHash $exe -Algorithm SHA256).Hash
    Set-Content -Path "$exe.sha256" -Value "$hash  M365ExchangeTool.exe" -Encoding ascii
    Write-Host "  EXE: $exe"
    Write-Host "  SHA256: $hash"
}
finally {
    Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
}
