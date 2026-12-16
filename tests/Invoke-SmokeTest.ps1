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

if ($failed) { Write-Host "$failed Test(s) fehlgeschlagen." -ForegroundColor Red; exit 1 }
Write-Host 'Alle Tests bestanden.' -ForegroundColor Green
