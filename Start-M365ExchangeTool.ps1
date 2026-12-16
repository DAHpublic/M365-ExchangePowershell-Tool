<#
.SYNOPSIS
    Startet das M365 Exchange Tool (lokale Oberflaeche fuer Exchange Online und Exchange-Hybrid).

.DESCRIPTION
    Startet einen lokalen Webserver (nur localhost) unter dem aktuellen Benutzer und oeffnet
    die Oberflaeche in einem eigenen Fenster (Edge-App-Modus) oder im Standardbrowser.

    Zwei Betriebsarten, oben rechts in der Oberflaeche umschaltbar:
      - Cloud-Betrieb (Standard): Exchange Online ueber das Modul ExchangeOnlineManagement
        (Connect-ExchangeOnline). Alle Cmdlets der Sitzung stehen zur Verfuegung.
      - Hybrid-Betrieb: Exchange-Empfaengerverwaltung ohne Exchange-Server ueber das Snap-in
        "*RecipientManagement" der Exchange Management Tools (Exchange Server SE /
        Exchange 2019 CU12+).

    Jede Betriebsart laeuft in einem eigenen PowerShell-Runspace. So kommen sich die
    gleichnamigen Cmdlets (Get-User, Get-DistributionGroup ...) von Exchange Online und
    Snap-in nie in die Quere.

    Voraussetzungen (Produktivbetrieb):
      - Windows PowerShell 5.1 (fuer den Hybrid-Betrieb zwingend)
      - Cloud: Modul ExchangeOnlineManagement 3.x
            Install-Module ExchangeOnlineManagement -Scope CurrentUser
      - Hybrid: Management Tools von Exchange Server SE (oder 2019 CU12+), Mitglied der
        Gruppe "Recipient Management EMT" oder Domain Admin

.PARAMETER Port
    TCP-Port fuer den lokalen Webserver. Standard: zufaelliger Port zwischen 4000 und 9999.

.PARAMETER NoBrowser
    Kein Fenster/Browser oeffnen, der Link wird angezeigt.

.PARAMETER AppWindow
    Oberflaeche in einem eigenen Fenster (Microsoft Edge im App-Modus) oeffnen. Wird das
    Fenster geschlossen, beendet sich das Tool. Standard in der EXE.

.PARAMETER DemoMode
    Laedt fuer beide Betriebsarten Attrappen mit Beispieldaten. Es wird nichts in Exchange
    Online oder im Active Directory veraendert. Laeuft auch unter PowerShell 7.

.PARAMETER AuditLogPath
    Ordner fuer das Audit-Protokoll (eine JSON-Zeile je aendernder Aktion, Kennwoerter
    maskiert). Standard: .\logs neben dem Skript bzw. %LOCALAPPDATA%\M365ExchangeTool\logs.

.PARAMETER NoAuditLog
    Kein Audit-Protokoll auf die Festplatte schreiben.

.EXAMPLE
    .\Start-M365ExchangeTool.ps1

.EXAMPLE
    .\Start-M365ExchangeTool.ps1 -DemoMode -AppWindow

.NOTES
    Basierend auf "Exchange Recipient Admin Center" von Steve Goodman (MIT-Lizenz)
    https://github.com/spgoodman/ExchangeRecipientAdmin
#>
[CmdletBinding()]
param(
    [ValidateRange(1024, 65535)][int]$Port = (Get-Random -Minimum 4000 -Maximum 10000),
    [switch]$NoBrowser,
    [switch]$AppWindow,
    [switch]$DemoMode,
    [string]$AuditLogPath,
    [switch]$NoAuditLog,
    # Wird von der EXE gesetzt: keine Konsolenausgabe, eigenes Fenster
    [switch]$ExeMode
)

$ErrorActionPreference = 'Stop'
$AppName = 'M365 Exchange Tool'
$AppVersion = '3.0.0'
$WebRoot = Join-Path $PSScriptRoot 'web'
$CorePath = Join-Path $PSScriptRoot 'lib/ERA.Core.psm1'
$MaxRequestBytes = 1MB
$IsWindowsOS = [Environment]::OSVersion.Platform -eq 'Win32NT'
$DataRoot = if ($IsWindowsOS -and $env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'M365ExchangeTool' } else { Join-Path $HOME '.m365exchangetool' }
if (-not (Test-Path $DataRoot)) { New-Item -ItemType Directory -Path $DataRoot -Force | Out-Null }
if ($ExeMode) { $AppWindow = $true }
if (-not $AuditLogPath) { $AuditLogPath = if ($ExeMode) { Join-Path $DataRoot 'logs' } else { Join-Path $PSScriptRoot 'logs' } }

Import-Module $CorePath -Force

# Windows PowerShell 5.1 serialisiert Arrays sonst teilweise als {"value":[...],"Count":n}
if ($PSVersionTable.PSEdition -ne 'Core') {
    Remove-TypeData System.Array -ErrorAction SilentlyContinue
}

# --- Ausgabe ---------------------------------------------------------------
# In der EXE (PS2EXE -noConsole) wuerde jedes Write-Host ein Meldungsfenster oeffnen.
# Deshalb geht dort alles in eine Textdatei.
$HostLog = Join-Path $DataRoot 'app.log'
function Write-EraHost {
    param([string]$Message, [string]$Color = 'Gray')
    if ($ExeMode) {
        try { [IO.File]::AppendAllText($HostLog, "$(Get-Date -Format s) $Message$([Environment]::NewLine)") } catch { }
    }
    else { Write-Host $Message -ForegroundColor $Color }
}

# --- Worker (ein Runspace je Betriebsart) ------------------------------------
$Workers = @{}

function Invoke-EraWorker {
    param($Worker, [string]$Script, [object[]]$Arguments = @())
    if ($Worker.Pending) { throw 'Die Anmeldung laeuft noch. Bitte warten oder abbrechen.' }
    $ps = [powershell]::Create()
    $ps.Runspace = $Worker.Runspace
    [void]$ps.AddScript($Script)
    foreach ($a in $Arguments) { [void]$ps.AddArgument($a) }
    try {
        $out = $ps.Invoke()
    }
    catch {
        $e = $_.Exception
        while ($e.InnerException -and $e -is [System.Management.Automation.MethodInvocationException]) { $e = $e.InnerException }
        throw $e.Message
    }
    finally { $ps.Dispose() }
    # Nicht ueber die Pipeline entpacken, sonst werden zurueckgegebene Arrays aufgeloest
    $list = New-Object System.Collections.ArrayList
    foreach ($o in $out) { [void]$list.Add($o) }
    return , $list.ToArray()
}

function Get-EraWorker {
    param([ValidateSet('cloud', 'hybrid')][string]$Name)
    if ($Workers.ContainsKey($Name)) { return $Workers[$Name] }
    $rs = [runspacefactory]::CreateRunspace()
    if ($IsWindowsOS) { $rs.ApartmentState = 'STA' }   # fuer Anmeldefenster (WAM/Browser)
    $rs.ThreadOptions = 'ReuseThread'
    $rs.Open()
    $w = @{ Name = $Name; Runspace = $rs; Pending = $null; Ready = $false }
    [void](Invoke-EraWorker $w 'param($p) Import-Module $p -Force; if ($PSVersionTable.PSEdition -ne "Core") { Remove-TypeData System.Array -ErrorAction SilentlyContinue }' @($CorePath))
    $Workers[$Name] = $w
    return $w
}

function Get-EraReadyWorker {
    param([string]$Mode)
    if ($Mode -notin @('cloud', 'hybrid')) { throw "Unbekannte Betriebsart '$Mode'." }
    if (-not $Workers.ContainsKey($Mode) -or -not $Workers[$Mode].Ready) {
        if ($Mode -eq 'cloud') { throw 'Nicht mit Exchange Online verbunden.' }
        throw 'Der Hybrid-Betrieb ist noch nicht gestartet.'
    }
    $w = $Workers[$Mode]
    if ($w.Pending) { throw 'Die Anmeldung laeuft noch.' }
    return $w
}

# --- Verfuegbarkeit pruefen --------------------------------------------------
$Cloud = @{ available = $false; moduleVersion = $null; hint = $null; state = 'disconnected'; account = $null; organization = $null; tenantId = $null; method = $null; deviceCode = $null; verificationUrl = $null; error = $null; cmdletCount = 0; connectedAt = $null }
$Hybrid = @{ available = $false; reason = $null; ready = $false; snapin = $null; cmdletCount = 0 }

if ($DemoMode) {
    $Cloud.available = $true; $Cloud.moduleVersion = 'Demo'
    $Hybrid.available = $true; $Hybrid.snapin = 'MockRecipientManagement'
}
else {
    $exo = Get-Module -ListAvailable -Name ExchangeOnlineManagement -ErrorAction SilentlyContinue | Sort-Object Version -Descending | Select-Object -First 1
    if ($exo) {
        $Cloud.available = $true
        $Cloud.moduleVersion = $exo.Version.ToString()
        if ($exo.Version -lt [version]'3.7.2') { $Cloud.hint = 'Veraltete Version des Moduls ExchangeOnlineManagement. Bitte aktualisieren: Update-Module ExchangeOnlineManagement' }
        if ($PSVersionTable.PSEdition -eq 'Core' -and $PSVersionTable.PSVersion -lt [version]'7.4') { $Cloud.hint = 'ExchangeOnlineManagement 3.x benoetigt PowerShell 7.4 oder neuer (oder Windows PowerShell 5.1).' }
    }
    else {
        $Cloud.hint = 'Das Modul ExchangeOnlineManagement ist nicht installiert: Install-Module ExchangeOnlineManagement -Scope CurrentUser'
    }
    if ($PSVersionTable.PSEdition -eq 'Core') {
        $Hybrid.reason = 'Der Hybrid-Betrieb braucht Windows PowerShell 5.1 (Snap-ins gibt es unter PowerShell 7 nicht).'
    }
    else {
        $snapin = Get-PSSnapin -Registered -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*RecipientManagement' } | Select-Object -First 1
        if ($snapin) { $Hybrid.available = $true; $Hybrid.snapin = $snapin.Name }
        else { $Hybrid.reason = 'Die Management Tools von Exchange Server SE (oder Exchange 2019 CU12+) sind nicht installiert.' }
    }
}

# --- Exchange Online: Anmeldung (asynchron, damit der Geraetecode angezeigt werden kann)
$ConnectScript = @'
param($o)
$ErrorActionPreference = 'Stop'
if ($o.demo) {
    Import-Module $o.mockPath -Force -Global -DisableNameChecking
    $moduleName = 'MockExchangeOnline'
}
else {
    $m = Get-Module -ListAvailable -Name ExchangeOnlineManagement | Sort-Object Version -Descending | Select-Object -First 1
    if (-not $m) { throw 'Das Modul ExchangeOnlineManagement ist nicht installiert (Install-Module ExchangeOnlineManagement -Scope CurrentUser).' }
    Import-Module $m.Path -Force -Global -DisableNameChecking
    $moduleName = 'ExchangeOnlineManagement'
}
$connect = Get-Command Connect-ExchangeOnline
$p = @{ ShowBanner = $false }
switch ($o.method) {
    'device' { $p.Device = $true }
    'certificate' {
        $p.AppId = $o.appId
        $p.CertificateThumbprint = $o.thumbprint
        $p.Organization = $o.organization
    }
    default {
        if ($o.upn) { $p.UserPrincipalName = $o.upn }
        if ($o.disableWam -and $connect.Parameters.ContainsKey('DisableWAM')) { $p.DisableWAM = $true }
    }
}
if ($o.delegatedOrganization) { $p.DelegatedOrganization = $o.delegatedOrganization }
if ($o.environment -and $o.environment -ne 'O365Default') { $p.ExchangeEnvironmentName = $o.environment }
Connect-ExchangeOnline @p
$ci = @(Get-ConnectionInformation | Where-Object { $_.State -eq 'Connected' }) | Select-Object -Last 1
if (-not $ci) { throw 'Die Verbindung zu Exchange Online wurde nicht hergestellt.' }
$cmds = @(Get-Command -Module $moduleName -CommandType Cmdlet, Function)
if ($ci.ModuleName -and $ci.ModuleName -ne $moduleName) { $cmds += @(Get-Command -Module $ci.ModuleName -CommandType Cmdlet, Function) }
$count = Initialize-EraCatalog -Commands $cmds -Exclude @('Connect-ExchangeOnline', 'Connect-IPPSSession', 'Disconnect-ExchangeOnline', 'Get-ConnectionInformation')
[ordered]@{
    account      = $ci.UserPrincipalName
    organization = $ci.Organization
    tenantId     = "$($ci.TenantID)"
    appAuth      = [bool]$ci.CertificateAuthentication
    count        = $count
}
'@

function Start-EraCloudConnect {
    param([hashtable]$Options)
    $w = Get-EraWorker 'cloud'
    if ($w.Pending) { throw 'Die Anmeldung laeuft bereits.' }
    if ($w.Ready) { [void](Stop-EraCloud) }
    $method = [string]$Options.method
    if ($method -notin @('interactive', 'device', 'certificate')) { $method = 'interactive' }
    if ($method -eq 'certificate' -and (-not $Options.appId -or -not $Options.thumbprint -or -not $Options.organization)) {
        throw 'Fuer die Zertifikatsanmeldung werden App-ID, Zertifikat-Fingerabdruck und Organisation (z. B. contoso.onmicrosoft.com) benoetigt.'
    }
    $o = @{
        demo                  = [bool]$DemoMode
        mockPath              = (Join-Path $PSScriptRoot 'demo/MockExchangeOnline.psm1')
        method                = $method
        upn                   = [string]$Options.upn
        disableWam            = [bool]$Options.disableWam
        appId                 = [string]$Options.appId
        thumbprint            = [string]$Options.thumbprint
        organization          = [string]$Options.organization
        delegatedOrganization = [string]$Options.delegatedOrganization
        environment           = [string]$Options.environment
    }
    $ps = [powershell]::Create()
    $ps.Runspace = $w.Runspace
    [void]$ps.AddScript($ConnectScript).AddArgument($o)
    # Manche MSAL-Meldungen (Geraetecode) gehen direkt auf die Konsole: mitschneiden
    $writer = New-Object IO.StringWriter
    $sync = [IO.TextWriter]::Synchronized($writer)
    $orig = [Console]::Out
    [Console]::SetOut($sync)
    $w.Pending = @{ PS = $ps; Handle = $ps.BeginInvoke(); Writer = $writer; OrigOut = $orig; Started = Get-Date }
    $Cloud.state = 'connecting'; $Cloud.method = $method; $Cloud.error = $null; $Cloud.deviceCode = $null; $Cloud.verificationUrl = $null
    Write-EraHost "$(Get-Date -Format s) Anmeldung an Exchange Online gestartet ($method)"
}

function Update-EraCloudState {
    if (-not $Workers.ContainsKey('cloud')) { return }
    $w = $Workers['cloud']
    $p = $w.Pending
    if (-not $p) { return }
    if (-not $Cloud.deviceCode) {
        $texts = @()
        $texts += @($p.PS.Streams.Information | ForEach-Object { "$($_.MessageData)" })
        $texts += @($p.PS.Streams.Warning | ForEach-Object { "$($_.Message)" })
        $texts += $p.Writer.ToString()
        foreach ($t in $texts) {
            if ($t -match '(?i)code\s+([A-Z0-9]{8,12})\b') { $Cloud.deviceCode = $Matches[1] }
            if ($t -match '(https://[^\s]*devicelogin[^\s]*)') { $Cloud.verificationUrl = $Matches[1].TrimEnd('.', ',') }
        }
        if ($Cloud.deviceCode -and -not $Cloud.verificationUrl) { $Cloud.verificationUrl = 'https://microsoft.com/devicelogin' }
    }
    if (-not $p.Handle.IsCompleted) { return }
    try {
        $out = $p.PS.EndInvoke($p.Handle)
        $res = $null
        foreach ($o in $out) { if ($o -is [System.Collections.IDictionary]) { $res = $o } }
        if (-not $res) {
            $err = if ($p.PS.Streams.Error.Count) { $p.PS.Streams.Error[0].Exception.Message } else { 'Die Anmeldung wurde abgebrochen.' }
            throw $err
        }
        $Cloud.state = 'connected'; $Cloud.account = $res.account; $Cloud.organization = $res.organization; $Cloud.tenantId = $res.tenantId
        $Cloud.cmdletCount = $res.count; $Cloud.connectedAt = (Get-Date).ToString('o'); $Cloud.deviceCode = $null; $Cloud.verificationUrl = $null
        $w.Ready = $true
        Write-EraHost "$(Get-Date -Format s) Mit Exchange Online verbunden: $($res.account) / $($res.organization) ($($res.count) Cmdlets)"
    }
    catch {
        $e = $_.Exception
        while ($e.InnerException) { $e = $e.InnerException }
        $Cloud.state = 'error'; $Cloud.error = $e.Message; $Cloud.deviceCode = $null
        $w.Ready = $false
        Write-EraHost "$(Get-Date -Format s) Anmeldung fehlgeschlagen: $($e.Message)" 'Yellow'
    }
    finally {
        [Console]::SetOut($p.OrigOut)
        $p.PS.Dispose()
        $w.Pending = $null
    }
}

function Stop-EraCloud {
    if (-not $Workers.ContainsKey('cloud')) { return }
    $w = $Workers['cloud']
    if ($w.Pending) {
        # Eine laufende Anmeldung (Browser/Geraetecode) laesst sich nicht immer sauber
        # stoppen. Darum den Runspace verwerfen; beim naechsten Versuch entsteht ein neuer.
        $p = $w.Pending
        try { [void]$p.PS.BeginStop($null, $null) } catch { }
        [Console]::SetOut($p.OrigOut)
        try { $w.Runspace.CloseAsync() } catch { }
        [void]$Workers.Remove('cloud')
        $Cloud.state = 'disconnected'; $Cloud.account = $null; $Cloud.organization = $null; $Cloud.tenantId = $null; $Cloud.cmdletCount = 0; $Cloud.error = $null; $Cloud.deviceCode = $null
        return
    }
    if ($w.Ready) {
        try { [void](Invoke-EraWorker $w 'Disconnect-ExchangeOnline -Confirm:$false -ErrorAction SilentlyContinue; Clear-EraCatalog') } catch { }
    }
    $w.Ready = $false
    $Cloud.state = 'disconnected'; $Cloud.account = $null; $Cloud.organization = $null; $Cloud.tenantId = $null; $Cloud.cmdletCount = 0; $Cloud.error = $null; $Cloud.deviceCode = $null
}

function Start-EraHybrid {
    if ($Hybrid.ready) { return }
    if (-not $Hybrid.available) { throw $Hybrid.reason }
    $w = Get-EraWorker 'hybrid'
    $script = @'
param($demo, $mock, $snapin)
if ($demo) { Import-Module $mock -Force -Global; Initialize-EraCatalog -Module 'MockRecipientManagement' }
else {
    if (-not (Get-PSSnapin $snapin -ErrorAction SilentlyContinue)) { Add-PSSnapin $snapin }
    Initialize-EraCatalog -PSSnapin $snapin
}
'@
    $count = (Invoke-EraWorker $w $script @([bool]$DemoMode, (Join-Path $PSScriptRoot 'demo/MockRecipientManagement.psm1'), $Hybrid.snapin))[0]
    $w.Ready = $true
    $Hybrid.ready = $true
    $Hybrid.cmdletCount = $count
    Write-EraHost "$(Get-Date -Format s) Hybrid-Betrieb gestartet ($count Cmdlets)"
}

# --- Sicherheit ------------------------------------------------------------
# Jede API-Anfrage muss dieses Token im Header X-ERA-Token mitsenden.
# - Das Token wird nur im URL-Fragment (#token=...) an das Fenster uebergeben. Fragmente
#   werden nie an einen Server geschickt, landen also nicht in Logs oder Referern.
# - Ein eigener Header erzwingt einen CORS-Preflight, den dieser Server nie beantwortet.
#   Fremde Webseiten koennen deshalb keine Befehle schicken (CSRF-Schutz).
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$tokenBytes = New-Object byte[] 32
$rng.GetBytes($tokenBytes)
$SessionToken = -join ($tokenBytes | ForEach-Object { $_.ToString('x2') })
$AllowedHosts = @("localhost:$Port", "127.0.0.1:$Port")

function Test-EraToken {
    param([string]$Provided)
    if (-not $Provided -or $Provided.Length -ne $SessionToken.Length) { return $false }
    $diff = 0
    for ($i = 0; $i -lt $SessionToken.Length; $i++) { $diff = $diff -bor ([int][char]$Provided[$i] -bxor [int][char]$SessionToken[$i]) }
    return $diff -eq 0
}

# --- Audit-Protokoll -------------------------------------------------------
# Jede aendernde Aktion als JSON-Zeile in eine Monatsdatei. Kennwoerter sind maskiert.
# (Die Recipient Management Tools protokollieren selbst nichts; Exchange Online hat
# zusaetzlich das Unified Audit Log.)
$AuditFile = $null
if (-not $NoAuditLog) {
    if (-not (Test-Path $AuditLogPath)) { New-Item -ItemType Directory -Path $AuditLogPath -Force | Out-Null }
    $AuditFile = Join-Path $AuditLogPath ("audit-{0}.jsonl" -f (Get-Date -Format 'yyyy-MM'))
}

function Write-EraAudit {
    param($Result, [string]$Cmdlet, [string]$Mode, [string]$Event)
    if (-not $AuditFile) { return }
    if (-not $Event -and $Cmdlet -like 'Get-*' -and $Result.ok) { return }
    $line = ConvertTo-Json -Compress -InputObject ([ordered]@{
            time     = (Get-Date).ToString('o')
            user     = "$([Environment]::UserDomainName)\$([Environment]::UserName)"
            computer = [Environment]::MachineName
            mode     = $(if ($DemoMode) { "demo-$Mode" } else { $Mode })
            tenant   = $(if ($Mode -eq 'cloud') { $Cloud.organization } else { $null })
            account  = $(if ($Mode -eq 'cloud') { $Cloud.account } else { $null })
            event    = $Event
            ok       = [bool]$Result.ok
            command  = $Result.command
            error    = $Result.error
        })
    try { [IO.File]::AppendAllText($AuditFile, $line + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false))) }
    catch { Write-EraHost "Audit-Protokoll konnte nicht geschrieben werden: $($_.Exception.Message)" 'Yellow' }
}

$MimeTypes = @{
    '.html'  = 'text/html; charset=utf-8'
    '.js'    = 'application/javascript; charset=utf-8'
    '.css'   = 'text/css; charset=utf-8'
    '.ico'   = 'image/x-icon'
    '.svg'   = 'image/svg+xml'
    '.png'   = 'image/png'
    '.woff2' = 'font/woff2'
    '.json'  = 'application/json; charset=utf-8'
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
    $Response.Headers.Add('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), usb=()')
    $Response.Headers.Add('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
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
    $h = ConvertTo-EraHashtable (ConvertFrom-Json $text)
    if ($h -isnot [hashtable]) { throw 'Ungueltiger Anfrageinhalt.' }
    return $h
}

function Send-StaticFile {
    param($Response, [string]$RelativePath)
    if ($RelativePath -eq '/' -or $RelativePath -eq '') { $RelativePath = '/index.html' }
    $root = [IO.Path]::GetFullPath($WebRoot).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    $full = [IO.Path]::GetFullPath((Join-Path $root ($RelativePath.TrimStart('/'))))
    $ext = [IO.Path]::GetExtension($full).ToLower()
    # Path-Traversal verhindern, nur bekannte Dateitypen ausliefern
    if (-not $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not $MimeTypes.ContainsKey($ext) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
        Send-Response -Response $Response -StatusCode 404 -ContentType 'text/plain; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes('Nicht gefunden'))
        return
    }
    Send-Response -Response $Response -ContentType $MimeTypes[$ext] -Body ([IO.File]::ReadAllBytes($full))
}

function Get-EraInfo {
    Update-EraCloudState
    return [ordered]@{
        ok          = $true
        app         = $AppName
        version     = $AppVersion
        demo        = [bool]$DemoMode
        exe         = [bool]$ExeMode
        user        = [Environment]::UserName
        computer    = [Environment]::MachineName
        psVersion   = $PSVersionTable.PSVersion.ToString()
        psEdition   = "$($PSVersionTable.PSEdition)"
        auditLog    = $AuditFile
        cloud       = $Cloud
        hybrid      = $Hybrid
    }
}

function Start-EraAppWindow {
    param([string]$Url)
    if (-not $IsWindowsOS) { Start-Process $Url; return $null }
    $edge = @(
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\Application\msedge.exe')
    ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $edge) { Start-Process $Url; return $null }
    # Eigenes Profil: das Fenster ist ein eigener Prozess, dessen Ende wir erkennen koennen
    $profileDir = Join-Path $DataRoot 'WindowProfile'
    $edgeArgs = @("--app=$Url", "--user-data-dir=`"$profileDir`"", '--no-first-run', '--no-default-browser-check', '--disable-sync', '--window-size=1480,940')
    return Start-Process -FilePath $edge -ArgumentList $edgeArgs -PassThru
}

# --- Webserver -------------------------------------------------------------
$Binding = "http://localhost:$Port/"
$LaunchUrl = "${Binding}#token=$SessionToken"
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Binding)
$Listener.Start()

Write-EraHost ''
Write-EraHost "  $AppName $AppVersion" 'Cyan'
Write-EraHost "  Modus:   $(if ($DemoMode) { 'DEMO (Beispieldaten, keine Aenderungen)' } else { 'LIVE' })"
Write-EraHost "  Cloud:   $(if ($Cloud.available) { "ExchangeOnlineManagement $($Cloud.moduleVersion)" } else { $Cloud.hint })"
Write-EraHost "  Hybrid:  $(if ($Hybrid.available) { $Hybrid.snapin } else { $Hybrid.reason })"
Write-EraHost "  Adresse: $Binding"
if ($AuditFile) { Write-EraHost "  Audit:   $AuditFile" } else { Write-EraHost '  Audit:   aus' 'Yellow' }
if ($NoBrowser) {
    Write-EraHost ''
    Write-EraHost '  Diesen Link im Browser oeffnen (enthaelt den Sitzungsschluessel, nicht weitergeben):' 'Yellow'
    Write-EraHost "  $LaunchUrl"
}
Write-EraHost '  Beenden: In der Oberflaeche auf "Beenden" klicken, Fenster schliessen oder Strg+C.'
Write-EraHost ''

$AppProcess = $null
if (-not $NoBrowser) {
    try {
        if ($AppWindow) { $AppProcess = Start-EraAppWindow $LaunchUrl }
        else { Start-Process $LaunchUrl }
    }
    catch { Write-EraHost "Fenster konnte nicht geoeffnet werden: $_" 'Yellow' }
    # Uebergibt Edge an eine bereits laufende Instanz, endet der gestartete Prozess sofort.
    # Dann nicht auf das Prozessende achten, sondern auf das Lebenszeichen der Oberflaeche.
}
$AppStarted = Get-Date
# Ohne Konsole (EXE) muss sich das Tool selbst beenden, wenn die Oberflaeche nicht mehr da ist
$LastSeen = Get-Date
$IdleLimitSeconds = 180

$StopRequested = $false
try {
    while ($Listener.IsListening -and -not $StopRequested) {
        # GetContextAsync + Wait erlaubt Strg+C und das Erkennen des geschlossenen Fensters
        $task = $Listener.GetContextAsync()
        while (-not $task.AsyncWaitHandle.WaitOne(500)) {
            Update-EraCloudState
            if ($AppProcess -and $AppProcess.HasExited) {
                if (((Get-Date) - $AppStarted).TotalSeconds -lt 8) {
                    Write-EraHost 'App-Fenster wurde an eine laufende Edge-Instanz uebergeben.' 'Yellow'
                    $AppProcess = $null
                }
                else { $StopRequested = $true; break }
            }
            if ($ExeMode -and -not $AppProcess -and ((Get-Date) - $LastSeen).TotalSeconds -gt $IdleLimitSeconds) {
                Write-EraHost 'Keine Verbindung zur Oberflaeche mehr - Tool wird beendet.'
                $StopRequested = $true; break
            }
        }
        if ($StopRequested) { break }
        $context = $task.GetAwaiter().GetResult()
        $request = $context.Request
        $response = $context.Response
        $path = $request.Url.AbsolutePath
        $method = $request.HttpMethod

        try {
            # DNS-Rebinding verhindern: nur localhost als Host akzeptieren
            if ($AllowedHosts -notcontains $request.Headers['Host']) {
                Send-Json $response @{ ok = $false; error = 'Ungueltiger Host.' } 403
                continue
            }

            if ($path.StartsWith('/api/')) {
                if (-not (Test-EraToken $request.Headers['X-ERA-Token'])) {
                    Send-Json $response @{ ok = $false; error = 'Sitzung ungueltig. Bitte das Tool neu starten.' } 401
                    continue
                }
                $LastSeen = Get-Date
                $mode = [string]$request.QueryString['mode']

                switch ("$method $path") {
                    'GET /api/ping' {
                        Send-Json $response @{ ok = $true }
                    }
                    'GET /api/info' {
                        Send-Json $response (Get-EraInfo)
                    }
                    'GET /api/catalog' {
                        try {
                            $w = Get-EraReadyWorker $mode
                            $list = (Invoke-EraWorker $w ', (Get-EraCatalog)')[0]
                            Send-Json $response @{ ok = $true; mode = $mode; cmdlets = $list }
                        }
                        catch { Send-Json $response @{ ok = $false; error = "$_" } 409 }
                    }
                    'GET /api/commands' {
                        try {
                            $w = Get-EraReadyWorker $mode
                            $list = (Invoke-EraWorker $w ', (Get-EraCatalog -WithParameters)')[0]
                            Send-Json $response @{ ok = $true; commands = $list }
                        }
                        catch { Send-Json $response @{ ok = $false; error = "$_" } 409 }
                    }
                    'GET /api/command' {
                        try {
                            $w = Get-EraReadyWorker $mode
                            $info = (Invoke-EraWorker $w 'param($n) Get-EraCommandInfo -Name $n' @([string]$request.QueryString['name']))[0]
                            Send-Json $response @{ ok = $true; command = $info }
                        }
                        catch { Send-Json $response @{ ok = $false; error = "$_" } 404 }
                    }
                    'POST /api/invoke' {
                        $body = Read-JsonBody $request
                        $mode = [string]$body.mode
                        $cmdlet = [string]$body.cmdlet
                        $params = @{}
                        if ($body.ContainsKey('parameters') -and $body.parameters -is [hashtable]) { $params = $body.parameters }
                        $select = $null
                        if ($body.ContainsKey('select') -and $body.select) { $select = [string[]]$body.select }
                        try {
                            $w = Get-EraReadyWorker $mode
                            $result = (Invoke-EraWorker $w 'param($n, $p, $s) Invoke-EraCmdlet -Name $n -Parameters $p -Select $s' @($cmdlet, $params, $select))[0]
                            Write-EraAudit -Result $result -Cmdlet $cmdlet -Mode $mode
                            Write-EraHost "$(Get-Date -Format s) [$mode] $(if ($result.ok) { 'OK ' } else { 'ERR' }) $($result.command)" $(if ($result.ok) { 'Gray' } else { 'Yellow' })
                            Send-Json $response $result
                        }
                        catch { Send-Json $response @{ ok = $false; error = "$_" } 400 }
                    }
                    'GET /api/log' {
                        $entries = @()
                        foreach ($name in @($Workers.Keys)) {
                            $w = $Workers[$name]
                            if ($w.Pending) { continue }
                            foreach ($e in (Invoke-EraWorker $w ', (Get-EraCommandLog)')[0]) {
                                $copy = [ordered]@{ mode = $name }
                                foreach ($k in $e.Keys) { $copy[$k] = $e[$k] }
                                $entries += , $copy
                            }
                        }
                        $entries = @($entries | Sort-Object { $_.time })
                        Send-Json $response @{ ok = $true; entries = $entries }
                    }
                    'POST /api/cloud/connect' {
                        $body = Read-JsonBody $request
                        try {
                            if (-not $Cloud.available) { throw $Cloud.hint }
                            Start-EraCloudConnect -Options $body
                            Send-Json $response (Get-EraInfo)
                        }
                        catch { Send-Json $response @{ ok = $false; error = "$_" } 400 }
                    }
                    'GET /api/cloud/status' {
                        Update-EraCloudState
                        Send-Json $response @{ ok = $true; cloud = $Cloud }
                    }
                    'POST /api/cloud/cancel' {
                        Stop-EraCloud
                        Send-Json $response @{ ok = $true; cloud = $Cloud }
                    }
                    'POST /api/cloud/disconnect' {
                        $acct = $Cloud.account
                        Stop-EraCloud
                        Write-EraAudit -Result @{ ok = $true; command = 'Disconnect-ExchangeOnline' } -Cmdlet 'Disconnect-ExchangeOnline' -Mode 'cloud' -Event "disconnect $acct"
                        Send-Json $response @{ ok = $true; cloud = $Cloud }
                    }
                    'POST /api/hybrid/start' {
                        try {
                            Start-EraHybrid
                            Send-Json $response (Get-EraInfo)
                        }
                        catch { Send-Json $response @{ ok = $false; error = "$_" } 400 }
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
            Write-EraHost "Fehler bei $method ${path}: $($_.Exception.Message)" 'Yellow'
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
    # Exchange-Online-Sitzung sauber abmelden (entfernt das Token aus dem Speicher)
    try { Stop-EraCloud } catch { }
    foreach ($w in $Workers.Values) { try { $w.Runspace.Dispose() } catch { } }
    if ($AppProcess -and -not $AppProcess.HasExited) { try { $AppProcess.CloseMainWindow() | Out-Null } catch { } }
    Write-EraHost "$(Get-Date -Format s) $AppName beendet."
}
