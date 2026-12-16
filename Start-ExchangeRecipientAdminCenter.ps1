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
    [switch]$DemoMode
)

$ErrorActionPreference = 'Stop'
$AppVersion = '2.0.0'
$SnapinName = 'Microsoft.Exchange.Management.PowerShell.RecipientManagement'
$WebRoot = Join-Path $PSScriptRoot 'web'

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
    if (-not (Get-PSSnapin $SnapinName -Registered -ErrorAction SilentlyContinue)) {
        throw 'Bitte die Exchange Server 2019 CU12 (oder neuer) Management Tools installieren. Siehe: https://learn.microsoft.com/exchange/manage-hybrid-exchange-recipients-with-management-tools'
    }
    if (-not (Get-PSSnapin $SnapinName -ErrorAction SilentlyContinue)) {
        Add-PSSnapin $SnapinName
    }
    $count = Initialize-EraCatalog -PSSnapin $SnapinName
    $Mode = 'live'
}

# --- Sicherheit ------------------------------------------------------------
# Jede API-Anfrage muss dieses Token im Header X-ERA-Token mitsenden. Da ein eigener
# Header einen CORS-Preflight erzwingt (den wir nie beantworten), koennen fremde
# Webseiten im Browser keine Befehle an diesen Server schicken (CSRF-Schutz).
$SessionToken = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$AllowedHosts = @("localhost:$Port", "127.0.0.1:$Port")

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
    $reader = New-Object System.IO.StreamReader($Request.InputStream, [Text.Encoding]::UTF8)
    $text = $reader.ReadToEnd()
    $reader.Close()
    if ([string]::IsNullOrWhiteSpace($text)) { return @{} }
    return ConvertTo-EraHashtable (ConvertFrom-Json $text)
}

function Send-StaticFile {
    param($Response, [string]$RelativePath)

    if ($RelativePath -eq '/' -or $RelativePath -eq '') { $RelativePath = '/index.html' }
    $root = [IO.Path]::GetFullPath($WebRoot)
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
    if ($ext -eq '.html') {
        $html = [IO.File]::ReadAllText($full, [Text.Encoding]::UTF8).Replace('{{ERA_TOKEN}}', $SessionToken)
        $bytes = [Text.Encoding]::UTF8.GetBytes($html)
    }
    else {
        $bytes = [IO.File]::ReadAllBytes($full)
    }
    Send-Response -Response $Response -ContentType $MimeTypes[$ext] -Body $bytes
}

# --- Webserver -------------------------------------------------------------
$Binding = "http://localhost:$Port/"
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Binding)
$Listener.Start()

Write-Host ''
Write-Host "  Exchange Recipient Admin Center $AppVersion" -ForegroundColor Cyan
Write-Host "  Modus:   $(if ($Mode -eq 'demo') { 'DEMO (Beispieldaten, keine Aenderungen im AD)' } else { 'LIVE' })"
Write-Host "  Cmdlets: $count freigegeben"
Write-Host "  Adresse: $Binding"
Write-Host '  Beenden: In der Oberflaeche auf "Beenden" klicken oder Strg+C.'
Write-Host ''

if (-not $NoBrowser) {
    try { Start-Process $Binding } catch { Write-Warning "Browser konnte nicht geoeffnet werden: $_" }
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
                if ($request.Headers['X-ERA-Token'] -ne $SessionToken) {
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
