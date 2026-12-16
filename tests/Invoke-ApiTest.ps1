<#
    End-to-End-Test der Web-API im Demo-Modus (Cloud- und Hybrid-Betrieb).
    Startet den Server in einem eigenen Prozess mit derselben PowerShell (5.1 oder 7),
    meldet sich an der Exchange-Online-Attrappe an und ruft typische Endpunkte auf.
    Aufruf: powershell.exe -File tests/Invoke-ApiTest.ps1   (oder pwsh)
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$exe = [Diagnostics.Process]::GetCurrentProcess().MainModule.FileName
$port = Get-Random -Minimum 20000 -Maximum 30000
$out = Join-Path ([IO.Path]::GetTempPath()) "m365tool-apitest-$port.log"

$proc = Start-Process -FilePath $exe -PassThru -RedirectStandardOutput $out -RedirectStandardError "$out.err" -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $root 'Start-M365ExchangeTool.ps1'), '-DemoMode', '-NoBrowser', '-NoAuditLog', '-Port', $port)

$failed = 0
function Assert($name, [scriptblock]$test) {
    try {
        if (& $test) { Write-Host "  [OK]   $name" -ForegroundColor Green }
        else { Write-Host "  [FAIL] $name" -ForegroundColor Red; $script:failed++ }
    }
    catch { Write-Host "  [FAIL] $name - $($_.Exception.Message)" -ForegroundColor Red; $script:failed++ }
}

try {
    $token = $null
    for ($i = 0; $i -lt 60 -and -not $token; $i++) {
        Start-Sleep -Milliseconds 500
        if (Test-Path $out) { $m = Select-String -Path $out -Pattern 'token=([0-9a-f]{64})' | Select-Object -First 1; if ($m) { $token = $m.Matches[0].Groups[1].Value } }
        if ($proc.HasExited) { break }
    }
    if (-not $token) { throw "Server nicht gestartet:`n$(Get-Content $out -Raw -ErrorAction SilentlyContinue)`n$(Get-Content "$out.err" -Raw -ErrorAction SilentlyContinue)" }
    $base = "http://localhost:$port"
    $h = @{ 'X-ERA-Token' = $token }
    function Api($method, $path, $body) {
        $p = @{ Uri = "$base$path"; Method = $method; Headers = $h; UseBasicParsing = $true }
        if ($method -eq 'POST') { $p.ContentType = 'application/json'; $p.Body = $(if ($body) { $body | ConvertTo-Json -Depth 6 -Compress } else { '{}' }) }
        Invoke-RestMethod @p
    }

    Write-Host "API-Test ($($PSVersionTable.PSEdition) $($PSVersionTable.PSVersion))"
    Assert 'Ohne Token: 401' {
        try { Invoke-WebRequest -Uri "$base/api/info" -UseBasicParsing | Out-Null; $false } catch { [int]$_.Exception.Response.StatusCode -eq 401 }
    }
    Assert 'Statische Seite mit CSP' {
        $r = Invoke-WebRequest -Uri "$base/" -UseBasicParsing
        $r.StatusCode -eq 200 -and $r.Headers['Content-Security-Policy'] -like "*default-src 'self'*"
    }
    Assert 'Pfad-Traversal wird abgewiesen' {
        try { $r = Invoke-WebRequest -Uri "$base/..%2f..%2fStart-M365ExchangeTool.ps1" -UseBasicParsing; $r.Content -notlike '*SessionToken*' } catch { $true }
    }
    $info = Api GET '/api/info'
    Assert 'Info: Demo, Cloud verfuegbar, nicht verbunden' { $info.ok -and $info.demo -and $info.cloud.available -and $info.cloud.state -eq 'disconnected' }

    $c = Api POST '/api/cloud/connect' @{ method = 'interactive'; upn = 'ben.mueller@contoso.com' }
    $state = $c.cloud.state
    for ($i = 0; $i -lt 40 -and $state -eq 'connecting'; $i++) { Start-Sleep -Milliseconds 500; $state = (Api GET '/api/cloud/status').cloud.state }
    Assert 'Cloud-Anmeldung (interaktiv, Attrappe)' { $state -eq 'connected' }

    Assert 'Cloud-Katalog' { $r = Api GET '/api/catalog?mode=cloud'; $r.ok -and $r.cmdlets.Count -gt 50 }
    Assert 'Get-EXOMailbox' { $r = Api POST '/api/invoke' @{ mode = 'cloud'; cmdlet = 'Get-EXOMailbox'; parameters = @{ ResultSize = 'Unlimited' } }; $r.ok -and $r.items.Count -ge 10 }
    Assert 'Postfachstatistik' { $r = Api POST '/api/invoke' @{ mode = 'cloud'; cmdlet = 'Get-EXOMailboxStatistics'; parameters = @{ Identity = 'anna.schmidt' } }; $r.ok -and $r.items[0].TotalItemSize -like '*bytes*' }
    Assert 'Set-Mailbox mit Hashtable (GrantSendOnBehalfTo)' { $r = Api POST '/api/invoke' @{ mode = 'cloud'; cmdlet = 'Set-Mailbox'; parameters = @{ Identity = 'info'; GrantSendOnBehalfTo = @{ Add = @('anna.schmidt') } } }; $r.ok }
    function Rejected($body) { try { $r = Api POST '/api/invoke' $body; -not $r.ok } catch { [int]$_.Exception.Response.StatusCode -eq 400 } }
    Assert 'Nicht freigegebenes Cmdlet wird abgelehnt' { Rejected @{ mode = 'cloud'; cmdlet = 'Invoke-Expression'; parameters = @{ Command = 'whoami' } } }
    Assert 'Connect-ExchangeOnline ist nicht ueber /api/invoke aufrufbar' { Rejected @{ mode = 'cloud'; cmdlet = 'Connect-ExchangeOnline'; parameters = @{} } }
    Assert 'Nachrichtenablaufverfolgung V2' { $r = Api POST '/api/invoke' @{ mode = 'cloud'; cmdlet = 'Get-MessageTraceV2'; parameters = @{ Status = @('Delivered') } }; $r.ok -and $r.items.Count -gt 0 }

    $hy = Api POST '/api/hybrid/start'
    Assert 'Hybrid-Betrieb startet' { $hy.ok -and $hy.hybrid.ready }
    Assert 'Hybrid: Get-RemoteMailbox' { $r = Api POST '/api/invoke' @{ mode = 'hybrid'; cmdlet = 'Get-RemoteMailbox'; parameters = @{ ResultSize = 'Unlimited' } }; $r.ok -and $r.items.Count -gt 0 }
    Assert 'Namen getrennt: Get-User je Betriebsart' {
        $a = Api POST '/api/invoke' @{ mode = 'cloud'; cmdlet = 'Get-User'; parameters = @{ Identity = 'info' } }
        $b = Api POST '/api/invoke' @{ mode = 'hybrid'; cmdlet = 'Get-User'; parameters = @{ ResultSize = '5' } }
        $a.ok -and $b.ok
    }
    Assert 'Protokoll enthaelt Aenderung mit Betriebsart' { $r = Api GET '/api/log'; @($r.entries | Where-Object { $_.mode -eq 'cloud' -and $_.command -like 'Set-Mailbox*' }).Count -ge 1 }
    Assert 'Abmelden' { $r = Api POST '/api/cloud/disconnect'; $r.ok -and $r.cloud.state -eq 'disconnected' }
    Assert 'Beenden' { $r = Api POST '/api/exit'; $r.ok }
    Start-Sleep -Seconds 2
    Assert 'Serverprozess beendet' { $proc.HasExited }
}
finally {
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
    Remove-Item $out, "$out.err" -ErrorAction SilentlyContinue
}

if ($failed) { Write-Host "$failed Test(s) fehlgeschlagen." -ForegroundColor Red; exit 1 }
Write-Host 'Alle API-Tests bestanden.' -ForegroundColor Green
