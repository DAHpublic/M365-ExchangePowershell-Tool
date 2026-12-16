<#
    M365 Exchange Tool - Starter der EXE (wird von build/Build-Exe.ps1 befuellt und mit PS2EXE kompiliert)

    Ablauf:
      1. Die eingebettete App (ZIP) wird nach %LOCALAPPDATA%\M365ExchangeTool\app\<Version> entpackt,
         falls sie dort noch nicht liegt oder eine Datei nicht mehr zur Pruefsumme passt.
      2. Start-M365ExchangeTool.ps1 wird mit -ExeMode gestartet (eigenes App-Fenster, kein Konsolenfenster).
#>
param(
    [switch]$DemoMode,      # M365ExchangeTool.exe -DemoMode  : Beispieldaten
    [int]$Port,             # M365ExchangeTool.exe -Port 8080 : fester Port
    [switch]$NoAuditLog
)

$ErrorActionPreference = 'Stop'
$AppVersion = '__VERSION__'
$Manifest = '__MANIFEST__' | ConvertFrom-Json
$Payload = '__PAYLOAD__'

function Show-EraError([string]$Text) {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show($Text, 'M365 Exchange Tool', 'OK', 'Error')
}

try {
    # Skripte der App kommen aus der EXE selbst; nur fuer diesen Prozess erlauben.
    # Eine per Gruppenrichtlinie erzwungene Richtlinie hat weiterhin Vorrang.
    try { Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force } catch { }

    $root = Join-Path $env:LOCALAPPDATA 'M365ExchangeTool'
    $appDir = Join-Path $root "app\$AppVersion"

    $valid = Test-Path (Join-Path $appDir 'Start-M365ExchangeTool.ps1')
    if ($valid) {
        foreach ($p in $Manifest.PSObject.Properties) {
            $f = Join-Path $appDir $p.Name
            if (-not (Test-Path -LiteralPath $f) -or (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash -ne $p.Value) { $valid = $false; break }
        }
    }

    if (-not $valid) {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $tmp = Join-Path $root "app\.tmp-$PID"
        if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
        New-Item -ItemType Directory -Path $tmp -Force | Out-Null
        $zip = Join-Path $tmp 'app.zip'
        [IO.File]::WriteAllBytes($zip, [Convert]::FromBase64String($Payload))
        $out = Join-Path $tmp 'app'
        [IO.Compression.ZipFile]::ExtractToDirectory($zip, $out)
        if (Test-Path $appDir) { Remove-Item $appDir -Recurse -Force }
        Move-Item -Path $out -Destination $appDir
        Remove-Item $tmp -Recurse -Force
        # Aeltere Versionen aufraeumen
        Get-ChildItem (Join-Path $root 'app') -Directory | Where-Object { $_.Name -ne $AppVersion } | ForEach-Object {
            try { Remove-Item $_.FullName -Recurse -Force } catch { }
        }
    }
    $Payload = $null

    $toolArgs = @{ ExeMode = $true }
    foreach ($k in $PSBoundParameters.Keys) { $toolArgs[$k] = $PSBoundParameters[$k] }
    & (Join-Path $appDir 'Start-M365ExchangeTool.ps1') @toolArgs
}
catch {
    Show-EraError ("Das Tool konnte nicht gestartet werden / The tool could not be started:`n`n$($_.Exception.Message)`n`nProtokoll / Log: $env:LOCALAPPDATA\M365ExchangeTool\app.log")
    exit 1
}
