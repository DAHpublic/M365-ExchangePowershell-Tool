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

    # PowerShell-Konsole: Live-Protokoll und eigene Befehle
    Assert 'Konsole: Anmeldung und UI-Befehle im Live-Protokoll' {
        $r = Api GET '/api/console?since=0'
        $r.ok -and @($r.entries | Where-Object { $_.source -eq 'system' -and $_.command -like 'Connect-ExchangeOnline*' }).Count -eq 1 -and
            @($r.entries | Where-Object { $_.source -eq 'ui' -and $_.command -like 'Get-EXOMailbox*' -and $_.output }).Count -ge 1
    }
    Assert 'Konsole: since liefert nur neue Eintraege' { $a = Api GET '/api/console?since=0'; $b = Api GET "/api/console?since=$($a.lastSeq)"; @($b.entries).Count -eq 0 }
    Assert 'Konsole: /api/invoke liefert keine Textausgabe mit' { $r = Api POST '/api/invoke' @{ mode = 'cloud'; cmdlet = 'Get-EXOMailbox'; parameters = @{ ResultSize = '3' } }; $r.ok -and -not $r.output }
    Assert 'Konsole: lesender Befehl mit Pipeline' {
        $r = Api POST '/api/console/run' @{ mode = 'cloud'; code = 'Get-EXOMailbox -ResultSize Unlimited | Where-Object { $_.Alias -like "a*" } | Select-Object -First 2 Alias' }
        $r.ok -and $r.output -like '*Alias*' -and $r.count -ge 1
    }
    Assert 'Konsole: Variablen bleiben erhalten' {
        [void](Api POST '/api/console/run' @{ mode = 'cloud'; code = '$x = 41' })
        $r = Api POST '/api/console/run' @{ mode = 'cloud'; code = '$x + 1' }
        $r.ok -and $r.output.Trim() -eq '42'
    }
    Assert 'Konsole: aendernder Befehl braucht Bestaetigung' {
        $r = Api POST '/api/console/run' @{ mode = 'cloud'; code = 'Set-Mailbox -Identity info -HiddenFromAddressListsEnabled $true' }
        -not $r.ok -and $r.needsConfirm -and @($r.risky) -contains 'Set-Mailbox'
    }
    Assert 'Konsole: bestaetigt wird ausgefuehrt und protokolliert' {
        $r = Api POST '/api/console/run' @{ mode = 'cloud'; confirmed = $true; code = 'Set-Mailbox -Identity info -HiddenFromAddressListsEnabled $true' }
        $l = Api GET '/api/console?since=0'
        $r.ok -and @($l.entries | Where-Object { $_.source -eq 'console' -and $_.command -like 'Set-Mailbox*' }).Count -eq 1
    }
    Assert 'Konsole: Fehler werden gemeldet' { $r = Api POST '/api/console/run' @{ mode = 'cloud'; code = 'Get-Item -LiteralPath /gibt/es/nicht' }; -not $r.ok -and $r.output -like '*gibt*es*nicht*' }
    Assert 'Konsole: Syntaxfehler' { try { $r = Api POST '/api/console/run' @{ mode = 'cloud'; code = 'Get-Mailbox -Identity (' }; -not $r.ok } catch { [int]$_.Exception.Response.StatusCode -eq 400 } }

    # Aenderungsprotokoll
    Assert 'Aenderungsprotokoll: UI-Aenderung mit Parametern und ID' {
        $r = Api POST '/api/invoke' @{ mode = 'cloud'; cmdlet = 'Set-Mailbox'; parameters = @{ Identity = 'info'; CustomAttribute3 = 'x' } }
        $l = Api GET '/api/changes'
        $e = @($l.entries | Where-Object { $_.id -eq $r.changeId })
        $r.ok -and $r.changeId -and $e.Count -eq 1 -and $e[0].cmdlet -eq 'Set-Mailbox' -and $e[0].parameters.CustomAttribute3 -eq 'x' -and $e[0].source -eq 'ui'
    }
    Assert 'Aenderungsprotokoll: lesende Befehle erscheinen nicht' { $l = Api GET '/api/changes'; @($l.entries | Where-Object { $_.cmdlet -like 'Get-*' }).Count -eq 0 }
    Assert 'Aenderungsprotokoll: Kennwoerter maskiert' {
        $r = Api POST '/api/invoke' @{ mode = 'cloud'; cmdlet = 'New-Mailbox'; parameters = @{ Name = 'Test Maske'; Alias = 'testmaske'; MicrosoftOnlineServicesID = 'testmaske@contoso.com'; Password = 'Geheim123!' } }
        $l = Api GET '/api/changes'
        $r.ok -and @($l.entries | Where-Object { $_.cmdlet -eq 'New-Mailbox' -and $_.parameters.Password -eq '***' }).Count -eq 1 -and -not ((ConvertTo-Json $l -Depth 6) -like '*Geheim123*')
    }
    Assert 'Aenderungsprotokoll: Pruefergebnis speichern' {
        $r = Api POST '/api/invoke' @{ mode = 'cloud'; cmdlet = 'Set-Mailbox'; parameters = @{ Identity = 'info'; CustomAttribute4 = 'y' } }
        [void](Api POST '/api/changes/verify' @{ id = $r.changeId; state = 'ok'; text = 'CustomAttribute4'; label = 'Postfach info: CustomAttribute4 -> y' })
        $e = @((Api GET '/api/changes').entries | Where-Object { $_.id -eq $r.changeId })[0]
        $e.verify.state -eq 'ok' -and $e.label -like 'Postfach info*'
    }
    Assert 'Aenderungsprotokoll: Konsole erscheint' { $l = Api GET '/api/changes'; @($l.entries | Where-Object { $_.source -eq 'console' -and $_.command -like 'Set-Mailbox*' }).Count -ge 1 }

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
