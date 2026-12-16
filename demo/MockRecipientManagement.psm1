<#
    MockRecipientManagement - Attrappe des Exchange Recipient-Management-Snap-ins.

    Wird nur im Demo-Modus (Start-ExchangeRecipientAdminCenter.ps1 -DemoMode) geladen.
    Bildet die dokumentierten Cmdlets mit einem praxisnahen Teil ihrer Parameter nach
    und haelt alle Daten im Speicher. Es wird nichts im Active Directory veraendert.
    Laeuft unter Windows PowerShell 5.1 und PowerShell 7 (auch unter Linux/macOS).
#>

$script:Org = 'contoso.de'
$script:Routing = 'contoso.mail.onmicrosoft.com'
$script:BaseDN = 'DC=contoso,DC=local'
$script:Store = @{
    User   = New-Object System.Collections.ArrayList
    Group  = New-Object System.Collections.ArrayList
    Policy = New-Object System.Collections.ArrayList
    Domain = New-Object System.Collections.ArrayList
}

function New-MockObject {
    param([hashtable]$Properties)
    $now = Get-Date
    $base = [ordered]@{
        Guid                       = [guid]::NewGuid()
        Identity                   = $null
        Name                       = $null
        DisplayName                = $null
        Alias                      = $null
        RecipientType              = 'User'
        RecipientTypeDetails       = 'User'
        PrimarySmtpAddress         = $null
        EmailAddresses             = @()
        ExternalEmailAddress       = $null
        RemoteRoutingAddress       = $null
        UserPrincipalName          = $null
        FirstName                  = $null
        LastName                   = $null
        Initials                   = $null
        Title                      = $null
        Department                 = $null
        Company                    = $null
        Office                     = $null
        Phone                      = $null
        MobilePhone                = $null
        City                       = $null
        StreetAddress              = $null
        PostalCode                 = $null
        CountryOrRegion            = $null
        Manager                    = $null
        Notes                      = $null
        OrganizationalUnit         = "contoso.local/Benutzer"
        DistinguishedName          = $null
        HiddenFromAddressListsEnabled = $false
        EmailAddressPolicyEnabled  = $true
        ModerationEnabled          = $false
        RequireSenderAuthenticationEnabled = $false
        ArchiveStatus              = 'None'
        ArchiveName                = @()
        CustomAttribute1           = $null
        CustomAttribute2           = $null
        CustomAttribute3           = $null
        CustomAttribute4           = $null
        CustomAttribute5           = $null
        GrantSendOnBehalfTo        = @()
        AcceptMessagesOnlyFrom     = @()
        RejectMessagesFrom         = @()
        MaxSendSize                = 'Unlimited'
        MaxReceiveSize             = 'Unlimited'
        ExchangeGuid               = [guid]::Empty
        WhenCreated                = $now.AddDays(-1 * (Get-Random -Minimum 30 -Maximum 900))
        WhenChanged                = $now.AddDays(-1 * (Get-Random -Minimum 0 -Maximum 30))
        # Gruppen
        GroupType                  = $null
        ManagedBy                  = @()
        Members                    = @()
        MemberJoinRestriction      = $null
        MemberDepartRestriction    = $null
        SamAccountName             = $null
    }
    foreach ($k in $Properties.Keys) { $base[$k] = $Properties[$k] }
    if (-not $base.DisplayName) { $base.DisplayName = $base.Name }
    if (-not $base.Identity) { $base.Identity = "contoso.local/Benutzer/$($base.Name)" }
    if (-not $base.DistinguishedName) { $base.DistinguishedName = "CN=$($base.Name),OU=Benutzer,$script:BaseDN" }
    return [pscustomobject]$base
}

function Set-MockAddresses {
    param($Obj, [string]$Primary)
    if (-not $Primary) { return }
    $others = @($Obj.EmailAddresses | Where-Object { $_ -notlike 'SMTP:*' -and $_ -ne "smtp:$Primary" })
    $oldPrimary = @($Obj.EmailAddresses | Where-Object { $_ -clike 'SMTP:*' }) | ForEach-Object { 'smtp:' + $_.Substring(5) }
    $Obj.PrimarySmtpAddress = $Primary
    $Obj.EmailAddresses = @("SMTP:$Primary") + @($oldPrimary | Where-Object { $_ -ne "smtp:$Primary" }) + $others
}

function Initialize-MockData {
    $s = $script:Store
    $s.User.Clear(); $s.Group.Clear(); $s.Policy.Clear(); $s.Domain.Clear()

    [void]$s.Domain.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = 'contoso.de'; Name = 'contoso.de'; DomainName = 'contoso.de'; DomainType = 'Authoritative'; Default = $true })
    [void]$s.Domain.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = 'contoso.com'; Name = 'contoso.com'; DomainName = 'contoso.com'; DomainType = 'Authoritative'; Default = $false })
    [void]$s.Domain.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = $script:Routing; Name = $script:Routing; DomainName = $script:Routing; DomainType = 'Authoritative'; Default = $false })

    $people = @(
        @('Anna', 'Schmidt', 'Vertrieb', 'Vertriebsleitung', 'RemoteUserMailbox'),
        @('Ben', 'Mueller', 'IT', 'Systemadministrator', 'RemoteUserMailbox'),
        @('Clara', 'Weber', 'Personal', 'Personalreferentin', 'RemoteUserMailbox'),
        @('David', 'Fischer', 'Einkauf', 'Einkaeufer', 'RemoteUserMailbox'),
        @('Eva', 'Becker', 'Marketing', 'Marketing Managerin', 'RemoteUserMailbox'),
        @('Felix', 'Wagner', 'IT', 'Entwickler', 'User'),
        @('Greta', 'Hoffmann', 'Buchhaltung', 'Buchhalterin', 'User'),
        @('Hannes', 'Koch', 'Vertrieb', 'Aussendienst', 'MailUser'),
        @('Ida', 'Richter', 'Extern', 'Beraterin', 'MailUser')
    )
    foreach ($p in $people) {
        $alias = ($p[0] + '.' + $p[1]).ToLower()
        $upn = "$alias@$script:Org"
        $props = @{
            Name = "$($p[0]) $($p[1])"; FirstName = $p[0]; LastName = $p[1]; Department = $p[2]; Title = $p[3]
            Company = 'Contoso GmbH'; City = 'Berlin'; Office = 'Berlin HQ'; UserPrincipalName = $upn; SamAccountName = $alias
            RecipientTypeDetails = $p[4]; Alias = $alias
        }
        switch ($p[4]) {
            'RemoteUserMailbox' {
                $props.RecipientType = 'MailUser'
                $props.RemoteRoutingAddress = "$alias@$script:Routing"
                $props.ExchangeGuid = [guid]::NewGuid()
            }
            'MailUser' {
                $props.RecipientType = 'MailUser'
                $props.ExternalEmailAddress = "SMTP:$alias@fabrikam.example"
            }
            default { $props.RecipientType = 'User'; $props.Alias = $null }
        }
        $o = New-MockObject $props
        if ($p[4] -ne 'User') { Set-MockAddresses $o $upn; $o.EmailAddresses += "smtp:$alias@$script:Routing" }
        [void]$s.User.Add($o)
    }
    foreach ($shared in @(@('Empfang', 'empfang', 'RemoteSharedMailbox'), @('Buchhaltung Postfach', 'buchhaltung', 'RemoteSharedMailbox'), @('Besprechungsraum Berlin', 'raum.berlin', 'RemoteRoomMailbox'), @('Beamer 1', 'beamer1', 'RemoteEquipmentMailbox'))) {
        $o = New-MockObject @{ Name = $shared[0]; Alias = $shared[1]; RecipientType = 'MailUser'; RecipientTypeDetails = $shared[2]; UserPrincipalName = "$($shared[1])@$script:Org"; RemoteRoutingAddress = "$($shared[1])@$script:Routing"; ExchangeGuid = [guid]::NewGuid() }
        Set-MockAddresses $o "$($shared[1])@$script:Org"
        [void]$s.User.Add($o)
    }
    foreach ($c in @(@('Lieferant Fabrikam', 'info@fabrikam.example'), @('Steuerkanzlei Muster', 'kanzlei@example.org'), @('Agentur Northwind', 'hallo@northwind.example'))) {
        $alias = ($c[0] -replace '[^A-Za-z]', '').ToLower()
        $o = New-MockObject @{ Name = $c[0]; Alias = $alias; RecipientType = 'MailContact'; RecipientTypeDetails = 'MailContact'; ExternalEmailAddress = "SMTP:$($c[1])"; PrimarySmtpAddress = $c[1]; EmailAddresses = @("SMTP:$($c[1])"); OrganizationalUnit = 'contoso.local/Kontakte' }
        [void]$s.User.Add($o)
    }
    $groups = @(
        @('Alle Mitarbeiter', 'alle', 'MailUniversalDistributionGroup', @('anna.schmidt', 'ben.mueller', 'clara.weber', 'david.fischer', 'eva.becker')),
        @('Vertrieb', 'vertrieb', 'MailUniversalDistributionGroup', @('anna.schmidt', 'hannes.koch')),
        @('IT-Admins', 'it-admins', 'MailUniversalSecurityGroup', @('ben.mueller')),
        @('Marketing Team', 'marketing', 'MailUniversalDistributionGroup', @('eva.becker', 'lieferantfabrikam'))
    )
    foreach ($g in $groups) {
        $o = New-MockObject @{ Name = $g[0]; Alias = $g[1]; RecipientType = $g[2]; RecipientTypeDetails = $g[2]; GroupType = $(if ($g[2] -like '*Security*') { 'Universal, SecurityEnabled' } else { 'Universal' }); OrganizationalUnit = 'contoso.local/Gruppen'; ManagedBy = @('contoso.local/Benutzer/Ben Mueller'); MemberJoinRestriction = 'Closed'; MemberDepartRestriction = 'Closed' }
        Set-MockAddresses $o "$($g[1])@$script:Org"
        $o.Members = @($g[3] | ForEach-Object { $a = $_; ($s.User | Where-Object { $_.Alias -eq $a }).Guid })
        [void]$s.Group.Add($o)
    }
    [void]$s.Policy.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = 'Default Policy'; Name = 'Default Policy'; Priority = 'Lowest'; IncludedRecipients = 'AllRecipients'; RecipientFilter = $null; LdapRecipientFilter = '(mailNickname=*)'; EnabledPrimarySMTPAddressTemplate = "@$script:Org"; EnabledEmailAddressTemplates = @("SMTP:@$script:Org", "smtp:@$script:Routing"); RecipientFilterApplied = $true; WhenChanged = (Get-Date).AddDays(-120) })
    [void]$s.Policy.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = 'Vorname.Nachname'; Name = 'Vorname.Nachname'; Priority = '1'; IncludedRecipients = 'MailboxUsers'; RecipientFilter = $null; LdapRecipientFilter = $null; EnabledPrimarySMTPAddressTemplate = "%g.%s@$script:Org"; EnabledEmailAddressTemplates = @("SMTP:%g.%s@$script:Org", "smtp:%m@$script:Routing"); RecipientFilterApplied = $true; WhenChanged = (Get-Date).AddDays(-40) })
}

function Find-Mock {
    param([string]$Collection, $Identity, [string[]]$Types, [switch]$Single, [switch]$Strict)
    $items = @($script:Store[$Collection] | Where-Object { -not $Types -or $Types -contains $_.RecipientTypeDetails })
    if ($null -eq $Identity -or "$Identity" -eq '') { return $items }
    $id = "$Identity"
    $found = @($items | Where-Object {
            $o = $_
            ($o.Guid.ToString() -eq $id) -or ($o.Name -eq $id) -or ($o.Identity -eq $id) -or ($o.DisplayName -eq $id) -or
            ($o.PSObject.Properties['Alias'] -and $o.Alias -eq $id) -or
            ($o.PSObject.Properties['PrimarySmtpAddress'] -and "$($o.PrimarySmtpAddress)" -eq $id) -or
            ($o.PSObject.Properties['UserPrincipalName'] -and $o.UserPrincipalName -eq $id) -or
            ($o.PSObject.Properties['SamAccountName'] -and $o.SamAccountName -eq $id) -or
            ($o.PSObject.Properties['DistinguishedName'] -and $o.DistinguishedName -eq $id) -or
            ($o.PSObject.Properties['DomainName'] -and $o.DomainName -eq $id)
        })
    if ($Single -or $Strict) {
        if ($found.Count -eq 0) { throw "Das Objekt '$id' wurde nicht gefunden. Stellen Sie sicher, dass die Identitaet richtig eingegeben wurde." }
        if ($found.Count -gt 1 -and $Single) { throw "Die Identitaet '$id' ist nicht eindeutig." }
        if ($Single) { return $found[0] }
    }
    return $found
}

function Select-MockResult {
    param($Items, [string]$Anr, $ResultSize)
    $r = @($Items)
    if ($Anr) {
        $r = @($r | Where-Object { $_.Name -like "$Anr*" -or $_.DisplayName -like "*$Anr*" -or "$($_.PSObject.Properties['PrimarySmtpAddress'].Value)" -like "$Anr*" -or "$($_.PSObject.Properties['Alias'].Value)" -like "$Anr*" -or "$($_.PSObject.Properties['FirstName'].Value)" -like "$Anr*" -or "$($_.PSObject.Properties['LastName'].Value)" -like "$Anr*" })
    }
    $r = @($r | Sort-Object DisplayName)
    if ($ResultSize -and "$ResultSize" -ne 'Unlimited') {
        $n = [int]"$ResultSize"
        if ($r.Count -gt $n) {
            Write-Warning "Standardmaessig werden nur die ersten $n Elemente zurueckgegeben. Verwenden Sie den Parameter ResultSize, um mehr Ergebnisse zu erhalten."
            $r = @($r | Select-Object -First $n)
        }
    }
    return $r
}

function Update-MockObject {
    param($Obj, [hashtable]$Bound, [string[]]$Skip = @())
    $Skip += @('Identity', 'Confirm', 'Force', 'IgnoreDefaultScope', 'DomainController', 'WhatIf', 'Verbose', 'Debug', 'ErrorAction', 'WarningAction', 'ErrorVariable', 'WarningVariable', 'OutVariable', 'OutBuffer')
    foreach ($k in $Bound.Keys) {
        if ($Skip -contains $k) { continue }
        $v = $Bound[$k]
        if ($v -is [System.Management.Automation.SwitchParameter]) { $v = $v.IsPresent }
        if ($k -eq 'PrimarySmtpAddress') { Set-MockAddresses $Obj "$v"; $Obj.EmailAddressPolicyEnabled = $false; continue }
        if ($k -eq 'EmailAddresses') {
            if ($v -is [array] -and $v.Count -eq 1 -and $v[0] -is [hashtable]) { $v = $v[0] }
            if ($v -is [hashtable]) {
                $list = [System.Collections.ArrayList]@($Obj.EmailAddresses)
                foreach ($a in @($v['Add'])) { if ($a) { if ($a -notmatch ':') { $a = "smtp:$a" }; if ($list -notcontains $a) { [void]$list.Add($a) } } }
                foreach ($a in @($v['Remove'])) { if ($a) { $list.Remove(($list | Where-Object { $_ -eq $a -or $_ -eq "smtp:$a" } | Select-Object -First 1)) } }
                $Obj.EmailAddresses = @($list)
            }
            else { $Obj.EmailAddresses = @($v) }
            $prim = @($Obj.EmailAddresses | Where-Object { $_ -clike 'SMTP:*' }) | Select-Object -First 1
            if ($prim) { $Obj.PrimarySmtpAddress = $prim.Substring(5) }
            continue
        }
        if ($k -eq 'ExternalEmailAddress' -and "$v" -notmatch ':') { $v = "SMTP:$v" }
        if ($Obj.PSObject.Properties[$k]) { $Obj.$k = $v }
        else { $Obj | Add-Member -NotePropertyName $k -NotePropertyValue $v -Force }
    }
    $Obj.WhenChanged = Get-Date
}

$script:RemoteTypes = @('RemoteUserMailbox', 'RemoteSharedMailbox', 'RemoteRoomMailbox', 'RemoteEquipmentMailbox')
$script:GroupTypes = @('MailUniversalDistributionGroup', 'MailUniversalSecurityGroup', 'MailNonUniversalGroup')

function Get-RemoteTypeName {
    param([bool]$Shared, [bool]$Room, [bool]$Equipment)
    if ($Shared) { return 'RemoteSharedMailbox' }
    if ($Room) { return 'RemoteRoomMailbox' }
    if ($Equipment) { return 'RemoteEquipmentMailbox' }
    return 'RemoteUserMailbox'
}

#region Remote Mailbox
function Get-RemoteMailbox {
    [CmdletBinding(DefaultParameterSetName = 'Identity')]
    param(
        [Parameter(ParameterSetName = 'Identity', Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(ParameterSetName = 'AnrSet')][string]$Anr,
        [string]$Filter,
        [string]$OnPremisesOrganizationalUnit,
        [switch]$Archive,
        [string]$SortBy,
        [string]$ResultSize = '1000',
        [string]$DomainController
    )
    $items = Find-Mock User $Identity $script:RemoteTypes -Strict
    if ($Archive) { $items = @($items | Where-Object { $_.ArchiveStatus -ne 'None' }) }
    Select-MockResult $items $Anr $ResultSize
}

function New-RemoteMailbox {
    [CmdletBinding(DefaultParameterSetName = 'User', SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [Parameter(Mandatory = $true, ParameterSetName = 'User')][Parameter(ParameterSetName = 'Shared')][Parameter(ParameterSetName = 'Room')][Parameter(ParameterSetName = 'Equipment')][securestring]$Password,
        [Parameter(Mandatory = $true, ParameterSetName = 'User')][Parameter(ParameterSetName = 'Shared')][Parameter(ParameterSetName = 'Room')][Parameter(ParameterSetName = 'Equipment')][string]$UserPrincipalName,
        [Parameter(Mandatory = $true, ParameterSetName = 'Shared')][switch]$Shared,
        [Parameter(Mandatory = $true, ParameterSetName = 'Room')][switch]$Room,
        [Parameter(Mandatory = $true, ParameterSetName = 'Equipment')][switch]$Equipment,
        [string]$Alias,
        [string]$DisplayName,
        [string]$FirstName,
        [string]$Initials,
        [string]$LastName,
        [string]$PrimarySmtpAddress,
        [string]$RemoteRoutingAddress,
        [string]$OnPremisesOrganizationalUnit,
        [string]$SamAccountName,
        [bool]$ResetPasswordOnNextLogon,
        [switch]$Archive,
        [string]$ArchiveName,
        [switch]$ACLableSyncedObjectEnabled,
        [string]$ModeratedBy,
        [bool]$ModerationEnabled,
        [string]$DomainController
    )
    if (Find-Mock User $Name) { throw "Ein Objekt mit dem Namen '$Name' ist bereits vorhanden." }
    $type = Get-RemoteTypeName $Shared.IsPresent $Room.IsPresent $Equipment.IsPresent
    if (-not $Alias) { $Alias = ($Name -replace '[^A-Za-z0-9.]', '').ToLower() }
    if (-not $UserPrincipalName) { $UserPrincipalName = "$Alias@$script:Org" }
    if (-not $RemoteRoutingAddress) { $RemoteRoutingAddress = "$Alias@$script:Routing" }
    if (-not $PrimarySmtpAddress) { $PrimarySmtpAddress = "$Alias@$script:Org" }
    $o = New-MockObject @{ Name = $Name; DisplayName = $(if ($DisplayName) { $DisplayName } else { $Name }); Alias = $Alias; FirstName = $FirstName; LastName = $LastName; Initials = $Initials; UserPrincipalName = $UserPrincipalName; SamAccountName = $(if ($SamAccountName) { $SamAccountName } else { $Alias }); RecipientType = 'MailUser'; RecipientTypeDetails = $type; RemoteRoutingAddress = $RemoteRoutingAddress; ExchangeGuid = [guid]::NewGuid(); WhenCreated = (Get-Date); WhenChanged = (Get-Date); ArchiveStatus = $(if ($Archive) { 'Active' } else { 'None' }); OrganizationalUnit = $(if ($OnPremisesOrganizationalUnit) { $OnPremisesOrganizationalUnit } else { 'contoso.local/Benutzer' }) }
    Set-MockAddresses $o $PrimarySmtpAddress
    $o.EmailAddresses += "smtp:$RemoteRoutingAddress"
    [void]$script:Store.User.Add($o)
    $o
}

function Enable-RemoteMailbox {
    [CmdletBinding(DefaultParameterSetName = 'User', SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(ParameterSetName = 'User')][Parameter(ParameterSetName = 'Shared')][Parameter(ParameterSetName = 'Room')][Parameter(ParameterSetName = 'Equipment')][string]$RemoteRoutingAddress,
        [Parameter(Mandatory = $true, ParameterSetName = 'Shared')][switch]$Shared,
        [Parameter(Mandatory = $true, ParameterSetName = 'Room')][switch]$Room,
        [Parameter(Mandatory = $true, ParameterSetName = 'Equipment')][switch]$Equipment,
        [Parameter(Mandatory = $true, ParameterSetName = 'Archive')][switch]$Archive,
        [string]$Alias,
        [string]$DisplayName,
        [string]$PrimarySmtpAddress,
        [string]$ArchiveName,
        [switch]$ACLableSyncedObjectEnabled,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity -Single
    if ($Archive) {
        if ($script:RemoteTypes -notcontains $o.RecipientTypeDetails) { throw "'$Identity' ist kein Remote-Postfach." }
        $o.ArchiveStatus = 'Active'; $o.ArchiveName = @($(if ($ArchiveName) { $ArchiveName } else { "Onlinearchiv - $($o.DisplayName)" })); $o.WhenChanged = Get-Date
        return $o
    }
    if ($o.RecipientTypeDetails -ne 'User') { throw "'$Identity' ist bereits ein E-Mail-aktivierter Empfaenger ($($o.RecipientTypeDetails))." }
    if (-not $Alias) { $Alias = $o.SamAccountName }
    $o.Alias = $Alias
    if ($DisplayName) { $o.DisplayName = $DisplayName }
    $o.RecipientType = 'MailUser'
    $o.RecipientTypeDetails = Get-RemoteTypeName $Shared.IsPresent $Room.IsPresent $Equipment.IsPresent
    $o.RemoteRoutingAddress = $(if ($RemoteRoutingAddress) { $RemoteRoutingAddress } else { "$Alias@$script:Routing" })
    $o.ExchangeGuid = [guid]::NewGuid()
    Set-MockAddresses $o $(if ($PrimarySmtpAddress) { $PrimarySmtpAddress } else { "$Alias@$script:Org" })
    $o.EmailAddresses += "smtp:$($o.RemoteRoutingAddress)"
    $o.WhenChanged = Get-Date
    $o
}

function Set-RemoteMailbox {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DisplayName,
        [string]$Name,
        [string]$Alias,
        [string]$PrimarySmtpAddress,
        [object[]]$EmailAddresses,
        [bool]$EmailAddressPolicyEnabled,
        [string]$RemoteRoutingAddress,
        [string]$UserPrincipalName,
        [ValidateSet('Regular', 'Room', 'Equipment', 'Shared')][string]$Type,
        [bool]$HiddenFromAddressListsEnabled,
        [bool]$ModerationEnabled,
        [string[]]$ModeratedBy,
        [bool]$RequireSenderAuthenticationEnabled,
        [string[]]$AcceptMessagesOnlyFrom,
        [string[]]$RejectMessagesFrom,
        [string[]]$GrantSendOnBehalfTo,
        [string]$MaxSendSize,
        [string]$MaxReceiveSize,
        [string]$ArchiveName,
        [guid]$ExchangeGuid,
        [string]$CustomAttribute1,
        [string]$CustomAttribute2,
        [string]$CustomAttribute3,
        [string]$CustomAttribute4,
        [string]$CustomAttribute5,
        [string]$SimpleDisplayName,
        [switch]$ACLableSyncedObjectEnabled,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity $script:RemoteTypes -Single
    $b = @{} + $PSBoundParameters
    if ($b.ContainsKey('Type')) {
        $o.RecipientTypeDetails = @{ Regular = 'RemoteUserMailbox'; Room = 'RemoteRoomMailbox'; Equipment = 'RemoteEquipmentMailbox'; Shared = 'RemoteSharedMailbox' }[$Type]
        $b.Remove('Type')
    }
    Update-MockObject $o $b
}

function Disable-RemoteMailbox {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$Archive,
        [switch]$IgnoreLegalHold,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity $script:RemoteTypes -Single
    if ($Archive) { $o.ArchiveStatus = 'None'; $o.ArchiveName = @(); $o.WhenChanged = Get-Date; return }
    $o.RecipientType = 'User'; $o.RecipientTypeDetails = 'User'; $o.EmailAddresses = @(); $o.PrimarySmtpAddress = $null; $o.RemoteRoutingAddress = $null; $o.Alias = $null; $o.WhenChanged = Get-Date
}

function Remove-RemoteMailbox {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$IgnoreLegalHold,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity $script:RemoteTypes -Single
    $script:Store.User.Remove($o)
}
#endregion

#region Mail User
function Get-MailUser {
    [CmdletBinding(DefaultParameterSetName = 'Identity')]
    param(
        [Parameter(ParameterSetName = 'Identity', Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(ParameterSetName = 'AnrSet')][string]$Anr,
        [string]$Filter,
        [string]$OrganizationalUnit,
        [string]$SortBy,
        [string]$ResultSize = '1000',
        [string]$DomainController
    )
    # Wie im Original liefert Get-MailUser auch Remote-Postfaecher (RecipientType MailUser)
    Select-MockResult (Find-Mock User $Identity (@('MailUser') + $script:RemoteTypes) -Strict) $Anr $ResultSize
}

function New-MailUser {
    [CmdletBinding(DefaultParameterSetName = 'EnabledUser', SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [Parameter(Mandatory = $true)][string]$ExternalEmailAddress,
        [Parameter(Mandatory = $true, ParameterSetName = 'EnabledUser')][securestring]$Password,
        [Parameter(Mandatory = $true, ParameterSetName = 'EnabledUser')][string]$MicrosoftOnlineServicesID,
        [Parameter(Mandatory = $true, ParameterSetName = 'DisabledUser')][string]$UserPrincipalName,
        [string]$Alias,
        [string]$DisplayName,
        [string]$FirstName,
        [string]$Initials,
        [string]$LastName,
        [string]$PrimarySmtpAddress,
        [string]$OrganizationalUnit,
        [string]$SamAccountName,
        [bool]$ResetPasswordOnNextLogon,
        [bool]$UsePreferMessageFormat,
        [ValidateSet('Text', 'Html', 'TextAndHtml')][string]$MessageBodyFormat,
        [ValidateSet('Mime', 'Text')][string]$MessageFormat,
        [bool]$ModerationEnabled,
        [string[]]$ModeratedBy,
        [string]$DomainController
    )
    if (Find-Mock User $Name) { throw "Ein Objekt mit dem Namen '$Name' ist bereits vorhanden." }
    if (-not $Alias) { $Alias = ($Name -replace '[^A-Za-z0-9.]', '').ToLower() }
    if (-not $UserPrincipalName) { $UserPrincipalName = $MicrosoftOnlineServicesID }
    $o = New-MockObject @{ Name = $Name; DisplayName = $(if ($DisplayName) { $DisplayName } else { $Name }); Alias = $Alias; FirstName = $FirstName; LastName = $LastName; Initials = $Initials; UserPrincipalName = $UserPrincipalName; RecipientType = 'MailUser'; RecipientTypeDetails = 'MailUser'; ExternalEmailAddress = "SMTP:$($ExternalEmailAddress -replace '^smtp:', '')"; WhenCreated = (Get-Date); WhenChanged = (Get-Date); OrganizationalUnit = $(if ($OrganizationalUnit) { $OrganizationalUnit } else { 'contoso.local/Benutzer' }) }
    Set-MockAddresses $o $(if ($PrimarySmtpAddress) { $PrimarySmtpAddress } else { "$Alias@$script:Org" })
    [void]$script:Store.User.Add($o)
    $o
}

function Enable-MailUser {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$ExternalEmailAddress,
        [string]$Alias,
        [string]$DisplayName,
        [string]$PrimarySmtpAddress,
        [bool]$UsePreferMessageFormat,
        [ValidateSet('Text', 'Html', 'TextAndHtml')][string]$MessageBodyFormat,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity -Single
    if ($o.RecipientTypeDetails -ne 'User') { throw "'$Identity' ist bereits ein E-Mail-aktivierter Empfaenger ($($o.RecipientTypeDetails))." }
    if (-not $Alias) { $Alias = $o.SamAccountName }
    $o.Alias = $Alias
    if ($DisplayName) { $o.DisplayName = $DisplayName }
    $o.RecipientType = 'MailUser'; $o.RecipientTypeDetails = 'MailUser'
    $o.ExternalEmailAddress = "SMTP:$($ExternalEmailAddress -replace '^smtp:', '')"
    Set-MockAddresses $o $(if ($PrimarySmtpAddress) { $PrimarySmtpAddress } else { "$Alias@$script:Org" })
    $o.WhenChanged = Get-Date
    $o
}

function Set-MailUser {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DisplayName,
        [string]$Name,
        [string]$Alias,
        [string]$ExternalEmailAddress,
        [string]$PrimarySmtpAddress,
        [object[]]$EmailAddresses,
        [bool]$EmailAddressPolicyEnabled,
        [string]$UserPrincipalName,
        [string]$MicrosoftOnlineServicesID,
        [bool]$HiddenFromAddressListsEnabled,
        [bool]$ModerationEnabled,
        [string[]]$ModeratedBy,
        [bool]$RequireSenderAuthenticationEnabled,
        [string[]]$AcceptMessagesOnlyFrom,
        [string[]]$RejectMessagesFrom,
        [string[]]$GrantSendOnBehalfTo,
        [string]$MaxSendSize,
        [string]$MaxReceiveSize,
        [bool]$UsePreferMessageFormat,
        [ValidateSet('Text', 'Html', 'TextAndHtml')][string]$MessageBodyFormat,
        [string]$CustomAttribute1,
        [string]$CustomAttribute2,
        [string]$CustomAttribute3,
        [string]$CustomAttribute4,
        [string]$CustomAttribute5,
        [string]$SimpleDisplayName,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity (@('MailUser') + $script:RemoteTypes) -Single
    Update-MockObject $o $PSBoundParameters
}

function Disable-MailUser {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$IgnoreDefaultScope,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity @('MailUser') -Single
    $o.RecipientType = 'User'; $o.RecipientTypeDetails = 'User'; $o.EmailAddresses = @(); $o.PrimarySmtpAddress = $null; $o.ExternalEmailAddress = $null; $o.Alias = $null; $o.WhenChanged = Get-Date
}

function Remove-MailUser {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$IgnoreLegalHold,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity @('MailUser') -Single
    $script:Store.User.Remove($o)
}
#endregion

#region Mail Contact
function Get-MailContact {
    [CmdletBinding(DefaultParameterSetName = 'Identity')]
    param(
        [Parameter(ParameterSetName = 'Identity', Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(ParameterSetName = 'AnrSet')][string]$Anr,
        [string]$Filter,
        [string]$OrganizationalUnit,
        [ValidateSet('MailContact', 'MailForestContact')][string[]]$RecipientTypeDetails,
        [string]$SortBy,
        [string]$ResultSize = '1000',
        [string]$DomainController
    )
    Select-MockResult (Find-Mock User $Identity @('MailContact', 'MailForestContact') -Strict) $Anr $ResultSize
}

function New-MailContact {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [Parameter(Mandatory = $true)][string]$ExternalEmailAddress,
        [string]$Alias,
        [string]$DisplayName,
        [string]$FirstName,
        [string]$Initials,
        [string]$LastName,
        [string]$PrimarySmtpAddress,
        [string]$OrganizationalUnit,
        [bool]$UsePreferMessageFormat,
        [ValidateSet('Text', 'Html', 'TextAndHtml')][string]$MessageBodyFormat,
        [ValidateSet('Mime', 'Text')][string]$MessageFormat,
        [bool]$ModerationEnabled,
        [string[]]$ModeratedBy,
        [string]$DomainController
    )
    if (Find-Mock User $Name) { throw "Ein Objekt mit dem Namen '$Name' ist bereits vorhanden." }
    $ext = $ExternalEmailAddress -replace '^smtp:', ''
    if (-not $Alias) { $Alias = ($Name -replace '[^A-Za-z0-9.]', '').ToLower() }
    $o = New-MockObject @{ Name = $Name; DisplayName = $(if ($DisplayName) { $DisplayName } else { $Name }); Alias = $Alias; FirstName = $FirstName; LastName = $LastName; Initials = $Initials; RecipientType = 'MailContact'; RecipientTypeDetails = 'MailContact'; ExternalEmailAddress = "SMTP:$ext"; PrimarySmtpAddress = $(if ($PrimarySmtpAddress) { $PrimarySmtpAddress } else { $ext }); EmailAddresses = @("SMTP:$(if ($PrimarySmtpAddress) { $PrimarySmtpAddress } else { $ext })"); WhenCreated = (Get-Date); WhenChanged = (Get-Date); OrganizationalUnit = $(if ($OrganizationalUnit) { $OrganizationalUnit } else { 'contoso.local/Kontakte' }) }
    [void]$script:Store.User.Add($o)
    $o
}

function Enable-MailContact {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$ExternalEmailAddress,
        [string]$Alias,
        [string]$DisplayName,
        [string]$PrimarySmtpAddress,
        [bool]$UsePreferMessageFormat,
        [ValidateSet('Text', 'Html', 'TextAndHtml')][string]$MessageBodyFormat,
        [string]$DomainController
    )
    throw "Im Demo-Modus gibt es keine Kontakte ohne E-Mail-Aktivierung. Verwenden Sie 'Neuer Kontakt'."
}

function Set-MailContact {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DisplayName,
        [string]$Name,
        [string]$Alias,
        [string]$ExternalEmailAddress,
        [string]$PrimarySmtpAddress,
        [object[]]$EmailAddresses,
        [bool]$EmailAddressPolicyEnabled,
        [bool]$HiddenFromAddressListsEnabled,
        [bool]$ModerationEnabled,
        [string[]]$ModeratedBy,
        [bool]$RequireSenderAuthenticationEnabled,
        [string[]]$AcceptMessagesOnlyFrom,
        [string[]]$RejectMessagesFrom,
        [string[]]$GrantSendOnBehalfTo,
        [string]$MaxSendSize,
        [string]$MaxReceiveSize,
        [bool]$UsePreferMessageFormat,
        [ValidateSet('Text', 'Html', 'TextAndHtml')][string]$MessageBodyFormat,
        [ValidateSet('Mime', 'Text')][string]$MessageFormat,
        [string]$CustomAttribute1,
        [string]$CustomAttribute2,
        [string]$CustomAttribute3,
        [string]$CustomAttribute4,
        [string]$CustomAttribute5,
        [string]$SimpleDisplayName,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity @('MailContact', 'MailForestContact') -Single
    Update-MockObject $o $PSBoundParameters
}

function Disable-MailContact {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$IgnoreDefaultScope,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity @('MailContact') -Single
    $script:Store.User.Remove($o)
}

function Remove-MailContact {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$IgnoreDefaultScope,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity @('MailContact', 'MailForestContact') -Single
    $script:Store.User.Remove($o)
}
#endregion

#region Distribution Group
function Get-DistributionGroup {
    [CmdletBinding(DefaultParameterSetName = 'Identity')]
    param(
        [Parameter(ParameterSetName = 'Identity', Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(ParameterSetName = 'AnrSet')][string]$Anr,
        [Parameter(ParameterSetName = 'ManagedBy')][string]$ManagedBy,
        [string]$Filter,
        [string]$OrganizationalUnit,
        [ValidateSet('MailUniversalDistributionGroup', 'MailUniversalSecurityGroup', 'MailNonUniversalGroup', 'RoomList')][string[]]$RecipientTypeDetails,
        [string]$SortBy,
        [string]$ResultSize = '1000',
        [string]$DomainController
    )
    $items = Find-Mock Group $Identity $script:GroupTypes -Strict
    if ($RecipientTypeDetails) { $items = @($items | Where-Object { $RecipientTypeDetails -contains $_.RecipientTypeDetails }) }
    Select-MockResult $items $Anr $ResultSize
}

function New-DistributionGroup {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [string]$Alias,
        [string]$DisplayName,
        [string]$PrimarySmtpAddress,
        [ValidateSet('Distribution', 'Security')][string]$Type = 'Distribution',
        [string[]]$Members,
        [string[]]$ManagedBy,
        [string]$Notes,
        [string]$OrganizationalUnit,
        [string]$SamAccountName,
        [ValidateSet('Open', 'Closed', 'ApprovalRequired')][string]$MemberJoinRestriction = 'Closed',
        [ValidateSet('Open', 'Closed')][string]$MemberDepartRestriction = 'Closed',
        [bool]$RequireSenderAuthenticationEnabled = $true,
        [bool]$ModerationEnabled,
        [string[]]$ModeratedBy,
        [switch]$BypassNestedModerationEnabled,
        [switch]$CopyOwnerToMember,
        [switch]$IgnoreNamingPolicy,
        [string]$DomainController
    )
    if (Find-Mock Group $Name) { throw "Eine Gruppe mit dem Namen '$Name' ist bereits vorhanden." }
    if (-not $Alias) { $Alias = ($Name -replace '[^A-Za-z0-9.-]', '').ToLower() }
    $rtd = $(if ($Type -eq 'Security') { 'MailUniversalSecurityGroup' } else { 'MailUniversalDistributionGroup' })
    $memberIds = @($Members | Where-Object { $_ } | ForEach-Object { (Find-Mock User $_ -Single).Guid })
    $o = New-MockObject @{ Name = $Name; DisplayName = $(if ($DisplayName) { $DisplayName } else { $Name }); Alias = $Alias; RecipientType = $rtd; RecipientTypeDetails = $rtd; GroupType = $(if ($Type -eq 'Security') { 'Universal, SecurityEnabled' } else { 'Universal' }); Notes = $Notes; ManagedBy = @($ManagedBy); MemberJoinRestriction = $MemberJoinRestriction; MemberDepartRestriction = $MemberDepartRestriction; RequireSenderAuthenticationEnabled = $RequireSenderAuthenticationEnabled; Members = $memberIds; WhenCreated = (Get-Date); WhenChanged = (Get-Date); OrganizationalUnit = $(if ($OrganizationalUnit) { $OrganizationalUnit } else { 'contoso.local/Gruppen' }) }
    Set-MockAddresses $o $(if ($PrimarySmtpAddress) { $PrimarySmtpAddress } else { "$Alias@$script:Org" })
    [void]$script:Store.Group.Add($o)
    $o
}

function Enable-DistributionGroup {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [string]$Alias,
        [string]$DisplayName,
        [string]$PrimarySmtpAddress,
        [string]$DomainController
    )
    throw "Im Demo-Modus gibt es keine Gruppen ohne E-Mail-Aktivierung. Verwenden Sie 'Neue Gruppe'."
}

function Set-DistributionGroup {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DisplayName,
        [string]$Name,
        [string]$Alias,
        [string]$PrimarySmtpAddress,
        [object[]]$EmailAddresses,
        [bool]$EmailAddressPolicyEnabled,
        [string[]]$ManagedBy,
        [ValidateSet('Open', 'Closed', 'ApprovalRequired')][string]$MemberJoinRestriction,
        [ValidateSet('Open', 'Closed')][string]$MemberDepartRestriction,
        [bool]$HiddenFromAddressListsEnabled,
        [bool]$RequireSenderAuthenticationEnabled,
        [bool]$ModerationEnabled,
        [string[]]$ModeratedBy,
        [string[]]$AcceptMessagesOnlyFrom,
        [string[]]$RejectMessagesFrom,
        [string[]]$GrantSendOnBehalfTo,
        [bool]$ReportToManagerEnabled,
        [bool]$ReportToOriginatorEnabled,
        [bool]$SendOofMessageToOriginatorEnabled,
        [string]$MaxSendSize,
        [string]$MaxReceiveSize,
        [string]$CustomAttribute1,
        [string]$CustomAttribute2,
        [string]$CustomAttribute3,
        [string]$CustomAttribute4,
        [string]$CustomAttribute5,
        [string]$SimpleDisplayName,
        [switch]$BypassSecurityGroupManagerCheck,
        [switch]$IgnoreNamingPolicy,
        [string]$DomainController
    )
    $o = Find-Mock Group $Identity $script:GroupTypes -Single
    Update-MockObject $o $PSBoundParameters -Skip @('BypassSecurityGroupManagerCheck', 'IgnoreNamingPolicy')
}

function Disable-DistributionGroup {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$IgnoreDefaultScope,
        [string]$DomainController
    )
    $o = Find-Mock Group $Identity $script:GroupTypes -Single
    $script:Store.Group.Remove($o)
}

function Remove-DistributionGroup {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$BypassSecurityGroupManagerCheck,
        [string]$DomainController
    )
    $o = Find-Mock Group $Identity $script:GroupTypes -Single
    $script:Store.Group.Remove($o)
}

function Get-DistributionGroupMember {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$ResultSize = '1000',
        [string]$DomainController
    )
    $g = Find-Mock Group $Identity $script:GroupTypes -Single
    foreach ($id in @($g.Members)) {
        $m = @($script:Store.User | Where-Object { $_.Guid -eq $id }) + @($script:Store.Group | Where-Object { $_.Guid -eq $id })
        if ($m.Count -gt 0) { $m[0] }
    }
}

function Add-DistributionGroupMember {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$Member,
        [switch]$BypassSecurityGroupManagerCheck,
        [string]$DomainController
    )
    $g = Find-Mock Group $Identity $script:GroupTypes -Single
    $m = @(Find-Mock User $Member) + @(Find-Mock Group $Member)
    if ($m.Count -eq 0) { throw "Der Empfaenger '$Member' wurde nicht gefunden." }
    if (@($g.Members) -contains $m[0].Guid) { throw "Der Empfaenger '$Member' ist bereits Mitglied der Gruppe '$($g.Name)'." }
    $g.Members = @($g.Members) + $m[0].Guid
    $g.WhenChanged = Get-Date
}

function Remove-DistributionGroupMember {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$Member,
        [switch]$BypassSecurityGroupManagerCheck,
        [string]$DomainController
    )
    $g = Find-Mock Group $Identity $script:GroupTypes -Single
    $m = @(Find-Mock User $Member) + @(Find-Mock Group $Member)
    if ($m.Count -eq 0 -or @($g.Members) -notcontains $m[0].Guid) { throw "Der Empfaenger '$Member' ist kein Mitglied der Gruppe '$($g.Name)'." }
    $g.Members = @($g.Members | Where-Object { $_ -ne $m[0].Guid })
    $g.WhenChanged = Get-Date
}

function Update-DistributionGroupMember {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [string[]]$Members,
        [switch]$BypassSecurityGroupManagerCheck,
        [string]$DomainController
    )
    $g = Find-Mock Group $Identity $script:GroupTypes -Single
    $g.Members = @($Members | Where-Object { $_ } | ForEach-Object { $m = @(Find-Mock User $_) + @(Find-Mock Group $_); if ($m.Count -eq 0) { throw "Der Empfaenger '$_' wurde nicht gefunden." }; $m[0].Guid })
    $g.WhenChanged = Get-Date
}
#endregion

#region E-Mail-Adressrichtlinien
function Get-EmailAddressPolicy {
    [CmdletBinding()]
    param(
        [Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$IncludeMailboxSettingOnlyPolicy,
        [string]$DomainController
    )
    $items = Find-Mock Policy $Identity -Strict
    @($items | Sort-Object @{ Expression = { if ($_.Priority -eq 'Lowest') { 9999 } else { [int]$_.Priority } } })
}

function New-EmailAddressPolicy {
    [CmdletBinding(DefaultParameterSetName = 'PrecannedFilter', SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [Parameter(Mandatory = $true, ParameterSetName = 'PrecannedFilter')][ValidateSet('None', 'MailboxUsers', 'Resources', 'MailContacts', 'MailGroups', 'MailUsers', 'AllRecipients')][string[]]$IncludedRecipients,
        [Parameter(Mandatory = $true, ParameterSetName = 'CustomFilter')][string]$RecipientFilter,
        [string]$EnabledPrimarySMTPAddressTemplate,
        [string[]]$EnabledEmailAddressTemplates,
        [string]$Priority,
        [string]$RecipientContainer,
        [Parameter(ParameterSetName = 'PrecannedFilter')][string[]]$ConditionalCompany,
        [Parameter(ParameterSetName = 'PrecannedFilter')][string[]]$ConditionalDepartment,
        [Parameter(ParameterSetName = 'PrecannedFilter')][string[]]$ConditionalStateOrProvince,
        [Parameter(ParameterSetName = 'PrecannedFilter')][string[]]$ConditionalCustomAttribute1,
        [string]$DomainController
    )
    if (Find-Mock Policy $Name) { throw "Eine Richtlinie mit dem Namen '$Name' ist bereits vorhanden." }
    if (-not $EnabledPrimarySMTPAddressTemplate -and -not $EnabledEmailAddressTemplates) { throw 'Es muss EnabledPrimarySMTPAddressTemplate oder EnabledEmailAddressTemplates angegeben werden.' }
    if (-not $Priority) { $Priority = [string](@($script:Store.Policy | Where-Object { $_.Priority -ne 'Lowest' }).Count + 1) }
    $tpl = $(if ($EnabledEmailAddressTemplates) { @($EnabledEmailAddressTemplates) } else { @("SMTP:$EnabledPrimarySMTPAddressTemplate") })
    $o = [pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = $Name; Name = $Name; Priority = $Priority; IncludedRecipients = ($IncludedRecipients -join ', '); RecipientFilter = $RecipientFilter; LdapRecipientFilter = $null; EnabledPrimarySMTPAddressTemplate = ((@($tpl | Where-Object { $_ -clike 'SMTP:*' }) | Select-Object -First 1) -replace '^SMTP:', ''); EnabledEmailAddressTemplates = $tpl; RecipientFilterApplied = $false; WhenChanged = (Get-Date) }
    [void]$script:Store.Policy.Add($o)
    $o
}

function Set-EmailAddressPolicy {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$Name,
        [ValidateSet('None', 'MailboxUsers', 'Resources', 'MailContacts', 'MailGroups', 'MailUsers', 'AllRecipients')][string[]]$IncludedRecipients,
        [string]$RecipientFilter,
        [string]$EnabledPrimarySMTPAddressTemplate,
        [string[]]$EnabledEmailAddressTemplates,
        [string]$Priority,
        [string]$RecipientContainer,
        [string[]]$ConditionalCompany,
        [string[]]$ConditionalDepartment,
        [switch]$ForceUpgrade,
        [string]$DomainController
    )
    $o = Find-Mock Policy $Identity -Single
    $b = @{} + $PSBoundParameters
    if ($b.ContainsKey('IncludedRecipients')) { $o.IncludedRecipients = ($IncludedRecipients -join ', '); $b.Remove('IncludedRecipients') }
    if ($b.ContainsKey('EnabledPrimarySMTPAddressTemplate')) { $o.EnabledEmailAddressTemplates = @("SMTP:$EnabledPrimarySMTPAddressTemplate") + @($o.EnabledEmailAddressTemplates | Where-Object { $_ -cnotlike 'SMTP:*' }) }
    if ($b.ContainsKey('EnabledEmailAddressTemplates')) { $b['EnabledPrimarySMTPAddressTemplate'] = ((@($EnabledEmailAddressTemplates | Where-Object { $_ -clike 'SMTP:*' }) | Select-Object -First 1) -replace '^SMTP:', '') }
    $b.Remove('ForceUpgrade')
    Update-MockObject $o $b
    $o.RecipientFilterApplied = $false
}

function Remove-EmailAddressPolicy {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DomainController
    )
    $o = Find-Mock Policy $Identity -Single
    if ($o.Priority -eq 'Lowest') { throw 'Die Standardrichtlinie kann nicht entfernt werden.' }
    $script:Store.Policy.Remove($o)
}

function Update-EmailAddressPolicy {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$FixMissingAlias,
        [switch]$UpdateSecondaryAddressesOnly,
        [string]$DomainController
    )
    $o = Find-Mock Policy $Identity -Single
    $o.RecipientFilterApplied = $true
    $o.WhenChanged = Get-Date
}
#endregion

#region Benutzer
function Get-User {
    [CmdletBinding(DefaultParameterSetName = 'Identity')]
    param(
        [Parameter(ParameterSetName = 'Identity', Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(ParameterSetName = 'AnrSet')][string]$Anr,
        [string]$Filter,
        [string]$OrganizationalUnit,
        [ValidateSet('User', 'DisabledUser', 'MailUser', 'RemoteUserMailbox', 'RemoteSharedMailbox', 'RemoteRoomMailbox', 'RemoteEquipmentMailbox', 'LinkedUser')][string[]]$RecipientTypeDetails,
        [switch]$IsVIP,
        [string]$SortBy,
        [string]$ResultSize = '1000',
        [string]$DomainController
    )
    $items = Find-Mock User $Identity (@('User', 'DisabledUser', 'MailUser') + $script:RemoteTypes) -Strict
    if ($RecipientTypeDetails) { $items = @($items | Where-Object { $RecipientTypeDetails -contains $_.RecipientTypeDetails }) }
    if ($Filter -match "RecipientType -eq 'User'") { $items = @($items | Where-Object { $_.RecipientType -eq 'User' }) }
    Select-MockResult $items $Anr $ResultSize
}

function Set-User {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DisplayName,
        [string]$Name,
        [string]$FirstName,
        [string]$Initials,
        [string]$LastName,
        [string]$Title,
        [string]$Department,
        [string]$Company,
        [string]$Office,
        [string]$Phone,
        [string]$MobilePhone,
        [string]$Fax,
        [string]$HomePhone,
        [string]$StreetAddress,
        [string]$City,
        [string]$PostalCode,
        [string]$StateOrProvince,
        [string]$CountryOrRegion,
        [string]$Manager,
        [string]$Notes,
        [string]$WebPage,
        [string]$UserPrincipalName,
        [string]$SimpleDisplayName,
        [bool]$ResetPasswordOnNextLogon,
        [bool]$RemotePowerShellEnabled,
        [switch]$IgnoreDefaultScope,
        [string]$DomainController
    )
    $o = Find-Mock User $Identity -Single
    Update-MockObject $o $PSBoundParameters -Skip @('IgnoreDefaultScope', 'ResetPasswordOnNextLogon', 'RemotePowerShellEnabled')
}
#endregion

#region Akzeptierte Domaenen
function Get-AcceptedDomain {
    [CmdletBinding()]
    param(
        [Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DomainController
    )
    Find-Mock Domain $Identity -Strict
}
#endregion

Initialize-MockData

Export-ModuleMember -Function @(
    'Get-RemoteMailbox', 'New-RemoteMailbox', 'Enable-RemoteMailbox', 'Set-RemoteMailbox', 'Disable-RemoteMailbox', 'Remove-RemoteMailbox',
    'Get-MailUser', 'New-MailUser', 'Enable-MailUser', 'Set-MailUser', 'Disable-MailUser', 'Remove-MailUser',
    'Get-MailContact', 'New-MailContact', 'Enable-MailContact', 'Set-MailContact', 'Disable-MailContact', 'Remove-MailContact',
    'Get-DistributionGroup', 'New-DistributionGroup', 'Enable-DistributionGroup', 'Set-DistributionGroup', 'Disable-DistributionGroup', 'Remove-DistributionGroup',
    'Get-DistributionGroupMember', 'Add-DistributionGroupMember', 'Remove-DistributionGroupMember', 'Update-DistributionGroupMember',
    'Get-EmailAddressPolicy', 'New-EmailAddressPolicy', 'Set-EmailAddressPolicy', 'Remove-EmailAddressPolicy', 'Update-EmailAddressPolicy',
    'Get-User', 'Set-User',
    'Get-AcceptedDomain'
)
