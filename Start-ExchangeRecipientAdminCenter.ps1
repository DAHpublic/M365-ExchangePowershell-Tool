<#
.SYNOPSIS
    Startet das Exchange Recipient Admin Center (lokale Weboberflaeche).

.DESCRIPTION
    Startet einen lokalen Webserver (nur localhost) unter dem aktuellen Benutzer und oeffnet
    die Oberflaeche im Standardbrowser. Ueber die Oberflaeche lassen sich alle Cmdlets des
    Snap-ins "Microsoft.Exchange.Management.PowerShell.RecipientManagement" (Exchange Server
    2019 CU12 und neuer, Management Tools) ausfuehren.

    Voraussetzungen (Produktivbetrieb):
      - Windows PowerShell 5.1
      - Exchange Server 2019 CU12+ Management Tools
      - Domain Admin oder Mitglied der Gruppe "Recipient Management EMT"
        (siehe Add-PermissionForEMT.ps1)

.PARAMETER Port
    TCP-Port fuer den lokalen Webserver. Standard: zufaelliger Port zwischen 4000 und 9999.

.PARAMETER NoBrowser
    Browser nicht automatisch oeffnen.

.PARAMETER DemoMode
    Laedt statt des Exchange-Snap-ins eine Attrappe mit Beispieldaten. Es wird nichts im
    Active Directory veraendert. Laeuft auch ohne Exchange und unter PowerShell 7.

.PARAMETER AuditLogPath
    Ordner fuer das Audit-Protokoll (eine JSON-Zeile je aendernder Aktion, Kennwoerter
    maskiert). Standard: .\logs neben dem Skript. Mit -NoAuditLog abschaltbar.

.PARAMETER NoAuditLog
    Kein Audit-Protokoll auf die Festplatte schreiben.

.EXAMPLE
    .\Start-ExchangeRecipientAdminCenter.ps1

.EXAMPLE
    .\Start-ExchangeRecipientAdminCenter.ps1 -DemoMode -Port 8080

.NOTES
    Basierend auf "Exchange Recipient Admin Center" von Steve Goodman (MIT-Lizenz)
    https://github.com/spgoodman/ExchangeRecipientAdmin
    Webserver-Grundgeruest urspruenglich nach https://github.com/MScholtes/WebServer
#>
[CmdletBinding()]
param(
    [ValidateRange(1024, 65535)][int]$Port = (Get-Random -Minimum 4000 -Maximum 10000),
    [switch]$NoBrowser,
    [switch]$DemoMode,
    [string]$AuditLogPath = (Join-Path $PSScriptRoot 'logs'),
    [switch]$NoAuditLog
)

$ErrorActionPreference = 'Stop'
$AppVersion = '2.0.0'
$WebRoot = Join-Path $PSScriptRoot 'web'
$MaxRequestBytes = 1MB

Import-Module (Join-Path $PSScriptRoot 'lib/ERA.Core.psm1') -Force

# Windows PowerShell 5.1 serialisiert Arrays sonst teilweise als {"value":[...],"Count":n}
if ($PSVersionTable.PSEdition -ne 'Core') {
    Remove-TypeData System.Array -ErrorAction SilentlyContinue
}

# --- Cmdlet-Quelle laden ----------------------------------------------------
if ($DemoMode) {
    Import-Module (Join-Path $PSScriptRoot 'demo/MockRecipientManagement.psm1') -Force -Global
    $count = Initialize-EraCatalog -Module 'MockRecipientManagement'
    $Mode = 'demo'
}
else {
    if ($PSVersionTable.PSEdition -eq 'Core') {
        throw 'Das Exchange-Snap-in laeuft nur unter Windows PowerShell 5.1 (powershell.exe), nicht unter PowerShell 7. Fuer einen Test ohne Exchange: -DemoMode verwenden.'
    }
    # Name laut Microsoft-Doku: *RecipientManagement (Exchange 2019 CU12+ und Exchange Server SE)
    $snapin = Get-PSSnapin -Registered -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*RecipientManagement' } | Select-Object -First 1
    if (-not $snapin) {
        throw 'Bitte die Management Tools von Exchange Server SE (oder Exchange 2019 CU12+) installieren. Siehe: https://learn.microsoft.com/exchange/manage-hybrid-exchange-recipients-with-management-tools'
    }
    $SnapinName = $snapin.Name
    if (-not (Get-PSSnapin $SnapinName -ErrorAction SilentlyContinue)) {
        Add-PSSnapin $SnapinName
    }
    $count = Initialize-EraCatalog -PSSnapin $SnapinName
    $Mode = 'live'
}

# --- Sicherheit ------------------------------------------------------------
# Jede API-Anfrage muss dieses Token im Header X-ERA-Token mitsenden.
# - Das Token wird nur im URL-Fragment (#token=...) an den Browser uebergeben. Fragmente
#   werden nie an einen Server geschickt, landen also nicht in Logs oder Referern, und
#   andere Benutzer auf demselben Rechner (z. B. RDS/Jump-Host) koennen es nicht vom
#   Server abholen.
# - Ein eigener Header erzwingt einen CORS-Preflight, den dieser Server nie beantwortet.
#   Fremde Webseiten koennen deshalb keine Befehle schicken (CSRF-Schutz).
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$tokenBytes = New-Object byte[] 32
$rng.GetBytes($tokenBytes)
$SessionToken = -join ($tokenBytes | ForEach-Object { $_.ToString('x2') })
$AllowedHosts = @("localhost:$Port", "127.0.0.1:$Port")

function Test-EraToken {
    param([string]$Provided)
    # Vergleich in konstanter Zeit
    if (-not $Provided -or $Provided.Length -ne $SessionToken.Length) { return $false }
    $diff = 0
    for ($i = 0; $i -lt $SessionToken.Length; $i++) { $diff = $diff -bor ([int][char]$Provided[$i] -bxor [int][char]$SessionToken[$i]) }
    return $diff -eq 0
}

# --- Audit-Protokoll -------------------------------------------------------
# Die Recipient Management Tools selbst protokollieren nichts (laut Microsoft keine
# Admin-Audit-Logs ohne Exchange Server). Darum schreibt das Tool jede aendernde Aktion
# als JSON-Zeile in eine Monatsdatei. Kennwoerter sind bereits maskiert.
$AuditFile = $null
if (-not $NoAuditLog) {
    if (-not (Test-Path $AuditLogPath)) { New-Item -ItemType Directory -Path $AuditLogPath -Force | Out-Null }
    $AuditFile = Join-Path $AuditLogPath ("audit-{0}.jsonl" -f (Get-Date -Format 'yyyy-MM'))
}

function Write-EraAudit {
    param($Result, [string]$Cmdlet)
    if (-not $AuditFile) { return }
    if ($Cmdlet -like 'Get-*' -and $Result.ok) { return }
    $line = ConvertTo-Json -Compress -InputObject ([ordered]@{
            time     = (Get-Date).ToString('o')
            user     = "$([Environment]::UserDomainName)\$([Environment]::UserName)"
            computer = [Environment]::MachineName
            mode     = $Mode
            ok       = [bool]$Result.ok
            command  = $Result.command
            error    = $Result.error
        })
    try { [IO.File]::AppendAllText($AuditFile, $line + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false))) }
    catch { Write-Warning "Audit-Protokoll konnte nicht geschrieben werden: $($_.Exception.Message)" }
}

$MimeTypes = @{
    '.html' = 'text/html; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.ico'  = 'image/x-icon'
    '.svg'  = 'image/svg+xml'
    '.png'  = 'image/png'
    '.json' = 'application/json; charset=utf-8'
}

function Send-Response {
    param($Response, [int]$StatusCode = 200, [string]$ContentType = 'application/json; charset=utf-8', [byte[]]$Body)
    $Response.StatusCode = $StatusCode
    $Response.ContentType = $ContentType
    $Response.Headers.Add('X-Content-Type-Options', 'nosniff')
    $Response.Headers.Add('X-Frame-Options', 'DENY')
    $Response.Headers.Add('Cache-Control', 'no-store')
    $Response.Headers.Add('Referrer-Policy', 'no-referrer')
    $Response.Headers.Add('Cross-Origin-Opener-Policy', 'same-origin')
    $Response.Headers.Add('Cross-Origin-Resource-Policy', 'same-origin')
    $Response.Headers.Add('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'")
    if ($Body) {
        $Response.ContentLength64 = $Body.Length
        $Response.OutputStream.Write($Body, 0, $Body.Length)
    }
}

function Send-Json {
    param($Response, $Object, [int]$StatusCode = 200)
    $json = ConvertTo-Json -InputObject $Object -Depth 12 -Compress
    Send-Response -Response $Response -StatusCode $StatusCode -Body ([Text.Encoding]::UTF8.GetBytes($json))
}

function Read-JsonBody {
    param($Request)
    if ($Request.ContentType -notlike 'application/json*') { throw 'Content-Type muss application/json sein.' }
    if ($Request.ContentLength64 -gt $MaxRequestBytes) { throw 'Anfrage ist zu gross.' }
    $reader = New-Object System.IO.StreamReader($Request.InputStream, [Text.Encoding]::UTF8)
    $text = $reader.ReadToEnd()
    $reader.Close()
    if ([string]::IsNullOrWhiteSpace($text)) { return @{} }
    return ConvertTo-EraHashtable (ConvertFrom-Json $text)
}

function Send-StaticFile {
    param($Response, [string]$RelativePath)

    if ($RelativePath -eq '/' -or $RelativePath -eq '') { $RelativePath = '/index.html' }
    $root = [IO.Path]::GetFullPath($WebRoot).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    $full = [IO.Path]::GetFullPath((Join-Path $root ($RelativePath.TrimStart('/'))))
    # Path-Traversal verhindern
    if (-not $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
        Send-Response -Response $Response -StatusCode 404 -ContentType 'text/plain; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes('Nicht gefunden'))
        return
    }
    $ext = [IO.Path]::GetExtension($full).ToLower()
    if (-not $MimeTypes.ContainsKey($ext)) {
        Send-Response -Response $Response -StatusCode 404 -ContentType 'text/plain; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes('Nicht gefunden'))
        return
    }
    $bytes = [IO.File]::ReadAllBytes($full)
    Send-Response -Response $Response -ContentType $MimeTypes[$ext] -Body $bytes
}

# --- Webserver -------------------------------------------------------------
$Binding = "http://localhost:$Port/"
$LaunchUrl = "${Binding}#token=$SessionToken"
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Binding)
$Listener.Start()

Write-Host ''
Write-Host "  Exchange Recipient Admin Center $AppVersion" -ForegroundColor Cyan
Write-Host "  Modus:   $(if ($Mode -eq 'demo') { 'DEMO (Beispieldaten, keine Aenderungen im AD)' } else { 'LIVE' })"
Write-Host "  Cmdlets: $count freigegeben"
Write-Host "  Adresse: $Binding"
if ($AuditFile) { Write-Host "  Audit:   $AuditFile" } else { Write-Host '  Audit:   aus' -ForegroundColor Yellow }
if ($NoBrowser) {
    Write-Host ''
    Write-Host '  Diesen Link im Browser oeffnen (enthaelt den Sitzungsschluessel, nicht weitergeben):' -ForegroundColor Yellow
    Write-Host "  $LaunchUrl"
}
Write-Host '  Beenden: In der Oberflaeche auf "Beenden" klicken oder Strg+C.'
Write-Host ''

if (-not $NoBrowser) {
    try { Start-Process $LaunchUrl } catch { Write-Warning "Browser konnte nicht geoeffnet werden: $_" }
}

$StopRequested = $false
try {
    while ($Listener.IsListening -and -not $StopRequested) {
        # GetContextAsync + Wait erlaubt Strg+C zwischen den Anfragen
        $task = $Listener.GetContextAsync()
        while (-not $task.AsyncWaitHandle.WaitOne(500)) { }
        $context = $task.GetAwaiter().GetResult()
        $request = $context.Request
        $response = $context.Response
        $path = $request.Url.AbsolutePath
        $method = $request.HttpMethod

        try {
            # DNS-Rebinding verhindern: nur localhost als Host akzeptieren
            $hostHeader = $request.Headers['Host']
            if ($AllowedHosts -notcontains $hostHeader) {
                Send-Json $response @{ ok = $false; error = 'Ungueltiger Host.' } 403
                continue
            }

            if ($path.StartsWith('/api/')) {
                if (-not (Test-EraToken $request.Headers['X-ERA-Token'])) {
                    Send-Json $response @{ ok = $false; error = 'Sitzung ungueltig. Bitte Seite neu laden.' } 401
                    continue
                }

                switch ("$method $path") {
                    'GET /api/info' {
                        Send-Json $response @{
                            ok        = $true
                            version   = $AppVersion
                            mode      = $Mode
                            user      = [Environment]::UserName
                            computer  = [Environment]::MachineName
                            psVersion = $PSVersionTable.PSVersion.ToString()
                            cmdlets   = (Get-EraCatalog)
                        }
                    }
                    'GET /api/commands' {
                        Send-Json $response @{ ok = $true; commands = (Get-EraCatalog -WithParameters) }
                    }
                    'GET /api/command' {
                        $name = $request.QueryString['name']
                        try { Send-Json $response @{ ok = $true; command = (Get-EraCommandInfo -Name $name) } }
                        catch { Send-Json $response @{ ok = $false; error = $_.Exception.Message } 404 }
                    }
                    'POST /api/invoke' {
                        $body = Read-JsonBody $request
                        $params = @{}
                        if ($body.ContainsKey('parameters') -and $body.parameters) { $params = $body.parameters }
                        $select = $null
                        if ($body.ContainsKey('select') -and $body.select) { $select = [string[]]$body.select }
                        try {
                            $result = Invoke-EraCmdlet -Name ([string]$body.cmdlet) -Parameters $params -Select $select
                            Write-EraAudit -Result $result -Cmdlet ([string]$body.cmdlet)
                            Write-Host "$(Get-Date -Format s) $(if ($result.ok) { 'OK ' } else { 'ERR' }) $($result.command)" -ForegroundColor $(if ($result.ok) { 'Gray' } else { 'Yellow' })
                            Send-Json $response $result
                        }
                        catch {
                            Send-Json $response @{ ok = $false; error = $_.Exception.Message } 400
                        }
                    }
                    'GET /api/log' {
                        Send-Json $response @{ ok = $true; entries = (Get-EraCommandLog) }
                    }
                    'POST /api/exit' {
                        Send-Json $response @{ ok = $true }
                        $StopRequested = $true
                    }
                    default {
                        Send-Json $response @{ ok = $false; error = "Unbekannter Endpunkt $method $path" } 404
                    }
                }
            }
            elseif ($method -eq 'GET') {
                Send-StaticFile -Response $response -RelativePath $path
            }
            else {
                Send-Response -Response $response -StatusCode 405 -ContentType 'text/plain' -Body ([Text.Encoding]::UTF8.GetBytes('Methode nicht erlaubt'))
            }
        }
        catch {
            Write-Warning "Fehler bei $method ${path}: $($_.Exception.Message)"
            try { Send-Json $response @{ ok = $false; error = $_.Exception.Message } 500 } catch { }
        }
        finally {
            try { $response.Close() } catch { }
        }
    }
}
finally {
    $Listener.Stop()
    $Listener.Close()
    Write-Host "$(Get-Date -Format s) Webserver beendet."
}
