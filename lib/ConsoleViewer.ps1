<#
    PowerShell-Fenster des M365 Exchange Tools.
    Zeigt live jeden Befehl, den die Oberflaeche ausfuehrt (mit Ausgabe), und nimmt eigene
    Befehle entgegen. Die Befehle laufen in derselben PowerShell-Sitzung wie die Oberflaeche
    (also mit der bestehenden Exchange-Online-Verbindung) - dieses Fenster schickt sie nur hin.
    Wird vom Tool selbst gestartet (Schaltflaeche "PowerShell-Fenster oeffnen").
#>
param(
    [Parameter(Mandatory)][string]$Path,
    [Parameter(Mandatory)][int]$Port,
    [int]$ServerPid,
    [switch]$ReadOnly
)

$ErrorActionPreference = 'Stop'
$Token = $env:ERA_CONSOLE_TOKEN
Remove-Item Env:\ERA_CONSOLE_TOKEN -ErrorAction SilentlyContinue
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
try { $Host.UI.RawUI.WindowTitle = 'M365 Exchange Tool - PowerShell (live)' } catch { }
$Api = "http://localhost:$Port/api/console/run"

function Write-Line {
    param([string]$Line)
    if ($Line -eq '#ENDE') { return $false }
    if ($Line -match '^(PS \[[a-z]+\] [0-9:]+>)(.*)$') {
        Write-Host $Matches[1] -ForegroundColor Green -NoNewline
        Write-Host $Matches[2] -ForegroundColor Yellow
    }
    elseif ($Line.StartsWith('!FEHLER: ')) { Write-Host ('  ' + $Line.Substring(9)) -ForegroundColor Red }
    elseif ($Line.StartsWith('!WARNUNG: ')) { Write-Host ('  WARNUNG: ' + $Line.Substring(10)) -ForegroundColor Yellow }
    elseif ($Line.StartsWith('# OK')) { Write-Host $Line -ForegroundColor DarkGray }
    elseif ($Line.StartsWith('# ')) { Write-Host $Line -ForegroundColor DarkRed }
    else { Write-Host $Line }
    return $true
}

function Invoke-Remote {
    param([string]$Code, [bool]$Confirmed = $false)
    $body = ConvertTo-Json -Compress -InputObject @{ code = $Code; confirmed = $Confirmed }
    $bytes = [Text.Encoding]::UTF8.GetBytes($body)
    try {
        return Invoke-RestMethod -Uri $Api -Method Post -Headers @{ 'X-ERA-Token' = $Token } -ContentType 'application/json; charset=utf-8' -Body $bytes -UseBasicParsing
    }
    catch {
        $msg = $_.Exception.Message
        try { $msg = (ConvertFrom-Json $_.ErrorDetails.Message).error } catch { }
        return [pscustomobject]@{ ok = $false; error = $msg }
    }
}

Write-Host ''
Write-Host '  M365 Exchange Tool - PowerShell' -ForegroundColor Cyan
Write-Host '  Hier erscheint jeder Befehl, den die Oberflaeche ausfuehrt, mit seiner Ausgabe.' -ForegroundColor DarkGray
if ($ReadOnly -or -not $Token) {
    Write-Host '  Nur Anzeige: Die Eingabe eigener Befehle ist deaktiviert.' -ForegroundColor DarkGray
}
else {
    Write-Host '  Eigene Befehle: einfach lostippen und mit Enter ausfuehren. Sie laufen in derselben' -ForegroundColor DarkGray
    Write-Host '  Sitzung wie die Oberflaeche (bestehende Exchange-Verbindung). "cls" leert das Fenster.' -ForegroundColor DarkGray
}
Write-Host ''

$stream = $null
try {
    $stream = New-Object IO.FileStream($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
    $reader = New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8)
    $running = $true
    while ($running) {
        $line = $reader.ReadLine()
        if ($null -ne $line) {
            if (-not (Write-Line $line)) { $running = $false }
            continue
        }
        if ($ServerPid -and -not (Get-Process -Id $ServerPid -ErrorAction SilentlyContinue)) { $running = $false; break }
        $keyWaiting = $false
        try { $keyWaiting = [Console]::KeyAvailable } catch { }
        if ($keyWaiting -and -not $ReadOnly -and $Token) {
            Write-Host 'PS> ' -ForegroundColor Green -NoNewline
            $code = [Console]::ReadLine()
            if ([string]::IsNullOrWhiteSpace($code)) { continue }
            if ($code.Trim() -in @('cls', 'clear', 'Clear-Host')) { Clear-Host; continue }
            $r = Invoke-Remote $code
            if ($r.needsConfirm) {
                Write-Host "  Dieser Befehl kann etwas veraendern ($(@($r.risky) -join ', '))." -ForegroundColor Yellow
                $a = Read-Host '  Wirklich ausfuehren? [j/N]'
                if ($a -match '^(j|ja|y|yes)$') { $r = Invoke-Remote $code $true } else { Write-Host '  Abgebrochen.' -ForegroundColor DarkGray; continue }
            }
            if (-not $r.ok -and $r.error -and -not $r.output) { Write-Host "  $($r.error)" -ForegroundColor Red }
            # Die Ausgabe selbst kommt ueber das Protokoll (wie bei der Oberflaeche)
            continue
        }
        Start-Sleep -Milliseconds 250
    }
}
catch {
    Write-Host "  $($_.Exception.Message)" -ForegroundColor Red
}
finally {
    if ($stream) { $stream.Dispose() }
}
Write-Host ''
Write-Host '  Das M365 Exchange Tool wurde beendet. Dieses Fenster kann geschlossen werden.' -ForegroundColor Cyan
[void](Read-Host '  Enter zum Schliessen')
