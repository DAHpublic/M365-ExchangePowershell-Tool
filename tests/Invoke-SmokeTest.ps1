<#
    Schnelltest fuer lib/ERA.Core.psm1 gegen die Demo-Attrappe.
    Aufruf: powershell.exe -File tests/Invoke-SmokeTest.ps1   (oder pwsh)
    Benoetigt weder Exchange noch Pester.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Import-Module (Join-Path $root 'lib/ERA.Core.psm1') -Force
Import-Module (Join-Path $root 'demo/MockRecipientManagement.psm1') -Force -Global

$failed = 0
function Assert($name, [scriptblock]$test) {
    try {
        if (& $test) { Write-Host "  [OK]   $name" -ForegroundColor Green }
        else { Write-Host "  [FAIL] $name" -ForegroundColor Red; $script:failed++ }
    }
    catch { Write-Host "  [FAIL] $name - $($_.Exception.Message)" -ForegroundColor Red; $script:failed++ }
}

Write-Host 'ERA.Core Smoke-Test'
$n = Initialize-EraCatalog -Module 'MockRecipientManagement'
Assert 'Katalog enthaelt alle 36 Cmdlets' { $n -eq 36 }
Assert 'Metadaten: Set-RemoteMailbox -Type ist Auswahlfeld' {
    $m = Get-EraCommandInfo -Name 'Set-RemoteMailbox'
    $p = $m.parameterSets[0].parameters | Where-Object { $_.name -eq 'Type' }
    $p.kind -eq 'enum' -and $p.enumValues -contains 'Shared'
}
Assert 'Metadaten: Common Parameters werden ausgeblendet' {
    $m = Get-EraCommandInfo -Name 'Get-User'
    -not ($m.parameterSets.parameters | Where-Object { $_.name -in 'Verbose', 'ErrorAction', 'Confirm', 'WhatIf' })
}
Assert 'Get liefert flache Objekte' {
    $r = Invoke-EraCmdlet -Name 'Get-RemoteMailbox' -Parameters @{ ResultSize = 'Unlimited' } -Select 'DisplayName', 'EmailAddresses'
    $r.ok -and $r.items.Count -gt 0 -and $r.items[0].EmailAddresses -is [array]
}
Assert 'Nicht freigegebenes Cmdlet wird abgelehnt' {
    try { Invoke-EraCmdlet -Name 'Get-Process' | Out-Null; $false } catch { $_.Exception.Message -like '*nicht freigegeben*' }
}
Assert 'Unbekannter Parameter wird abgelehnt' {
    try { Invoke-EraCmdlet -Name 'Get-User' -Parameters @{ Foo = 1 } | Out-Null; $false } catch { $_.Exception.Message -like '*Unbekannter Parameter*' }
}
Assert 'Set mit Add/Remove-Hashtable fuer EmailAddresses' {
    $r = Invoke-EraCmdlet -Name 'Set-RemoteMailbox' -Parameters @{ Identity = 'anna.schmidt'; EmailAddresses = @{ add = @('smtp:test@contoso.de') } }
    $g = Invoke-EraCmdlet -Name 'Get-RemoteMailbox' -Parameters @{ Identity = 'anna.schmidt' }
    $r.ok -and ($g.items[0].EmailAddresses -contains 'smtp:test@contoso.de')
}
Assert 'Kennwort wird als SecureString uebergeben und nicht protokolliert' {
    $r = Invoke-EraCmdlet -Name 'New-RemoteMailbox' -Parameters @{ Name = 'Test Person'; UserPrincipalName = 'test.person@contoso.de'; Password = 'Sehr-Geheim-123' }
    $r.ok -and $r.command -notlike '*Sehr-Geheim*' -and ((Get-EraCommandLog) | Where-Object { $_.command -like '*Sehr-Geheim*' }).Count -eq 0
}
Assert 'Switch-Parameter und Confirm:$false im Befehl' {
    $r = Invoke-EraCmdlet -Name 'Enable-RemoteMailbox' -Parameters @{ Identity = 'felix.wagner'; Shared = $true }
    $r.ok -and $r.command -match '^Enable-RemoteMailbox -Identity ''felix.wagner'' .*-Shared.* -Confirm:\$false$'
}
Assert 'Fehler des Cmdlets werden als ok=false zurueckgegeben' {
    $r = Invoke-EraCmdlet -Name 'Get-RemoteMailbox' -Parameters @{ Identity = 'gibt-es-nicht' }
    -not $r.ok -and $r.error
}
Assert 'Gruppenmitglieder hinzufuegen und entfernen' {
    $a = Invoke-EraCmdlet -Name 'Add-DistributionGroupMember' -Parameters @{ Identity = 'vertrieb'; Member = 'clara.weber' }
    $m = Invoke-EraCmdlet -Name 'Get-DistributionGroupMember' -Parameters @{ Identity = 'vertrieb' }
    $d = Invoke-EraCmdlet -Name 'Remove-DistributionGroupMember' -Parameters @{ Identity = 'vertrieb'; Member = 'clara.weber' }
    $a.ok -and $d.ok -and (@($m.items | Where-Object { $_.Alias -eq 'clara.weber' }).Count -eq 1)
}
Assert 'Protokoll enthaelt nur aendernde/fehlgeschlagene Befehle' {
    $log = Get-EraCommandLog
    $log.Count -gt 0 -and -not ($log | Where-Object { $_.isRead -and $_.ok })
}

Write-Host 'Cloud-Betrieb (Exchange-Online-Attrappe)'
Clear-EraCatalog
Import-Module (Join-Path $root 'demo/MockExchangeOnline.psm1') -Force -Global -DisableNameChecking
Connect-ExchangeOnline -ShowBanner:$false | Out-Null
$n = Initialize-EraCatalog -Commands (Get-Command -Module 'MockExchangeOnline') -Exclude @('Connect-ExchangeOnline', 'Disconnect-ExchangeOnline', 'Get-ConnectionInformation')
Assert 'Cloud-Katalog ohne Anmelde-Cmdlets' { $n -gt 50 -and -not ((Get-EraCatalog) | Where-Object { $_.name -eq 'Connect-ExchangeOnline' }) }
Assert 'Get-EXOMailbox liefert Postfaecher' {
    $r = Invoke-EraCmdlet -Name 'Get-EXOMailbox' -Parameters @{ ResultSize = 'Unlimited' }
    $r.ok -and $r.items.Count -ge 10
}
Assert 'Weiterleitung setzen und mit explizitem null wieder entfernen' {
    $a = Invoke-EraCmdlet -Name 'Set-Mailbox' -Parameters @{ Identity = 'anna.schmidt'; ForwardingSmtpAddress = 'smtp:extern@example.org' }
    $b = Invoke-EraCmdlet -Name 'Set-Mailbox' -Parameters @{ Identity = 'anna.schmidt'; ForwardingSmtpAddress = $null }
    $g = Invoke-EraCmdlet -Name 'Get-EXOMailbox' -Parameters @{ Identity = 'anna.schmidt'; Properties = @('ForwardingSmtpAddress') }
    $a.ok -and $b.ok -and $b.command -like '*-ForwardingSmtpAddress $null*' -and -not $g.items[0].ForwardingSmtpAddress
}
Assert 'Vollzugriff gewaehren' {
    $r = Invoke-EraCmdlet -Name 'Add-MailboxPermission' -Parameters @{ Identity = 'info'; User = 'anna.schmidt'; AccessRights = @('FullAccess'); AutoMapping = $true }
    $g = Invoke-EraCmdlet -Name 'Get-EXOMailboxPermission' -Parameters @{ Identity = 'info' }
    $r.ok -and @($g.items | Where-Object { $_.User -like 'anna.schmidt*' }).Count -eq 1
}
Assert 'Nachrichtenablaufverfolgung V2 mit Statusfilter' {
    $r = Invoke-EraCmdlet -Name 'Get-MessageTraceV2' -Parameters @{ Status = @('Failed') }
    $r.ok -and $r.items.Count -gt 0 -and -not ($r.items | Where-Object { $_.Status -ne 'Failed' })
}

if ($failed) { Write-Host "$failed Test(s) fehlgeschlagen." -ForegroundColor Red; exit 1 }
Write-Host 'Alle Tests bestanden.' -ForegroundColor Green
