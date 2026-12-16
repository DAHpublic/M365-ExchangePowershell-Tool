<#
    MockExchangeOnline - Attrappe des Moduls ExchangeOnlineManagement (Exchange Online).

    Wird nur im Demo-Modus geladen. Bildet Connect-ExchangeOnline und die wichtigsten
    Exchange-Online-Cmdlets mit einem praxisnahen Teil ihrer Parameter nach. Alle Daten
    liegen im Speicher, es wird keine Verbindung zu Microsoft 365 aufgebaut.
    Laeuft unter Windows PowerShell 5.1 und PowerShell 7.
#>

$script:Tenant = 'contoso.com'
$script:Initial = 'contoso.onmicrosoft.com'
$script:Connected = $null
$script:Store = @{}

function ConvertTo-MockSize {
    param([double]$Bytes)
    $units = @(@('TB', 1TB), @('GB', 1GB), @('MB', 1MB), @('KB', 1KB))
    foreach ($u in $units) {
        if ($Bytes -ge $u[1]) { return ('{0} {1} ({2} bytes)' -f [math]::Round($Bytes / $u[1], 2).ToString([Globalization.CultureInfo]::InvariantCulture), $u[0], ([long]$Bytes).ToString('N0', [Globalization.CultureInfo]::InvariantCulture)) }
    }
    return ('{0} B ({0} bytes)' -f [long]$Bytes)
}

function New-MockRecipient {
    param([hashtable]$Properties)
    $now = Get-Date
    $base = [ordered]@{
        Guid                          = [guid]::NewGuid()
        ExternalDirectoryObjectId     = [guid]::NewGuid().ToString()
        Identity                      = $null
        Name                          = $null
        DisplayName                   = $null
        Alias                         = $null
        RecipientType                 = 'UserMailbox'
        RecipientTypeDetails          = 'UserMailbox'
        PrimarySmtpAddress            = $null
        UserPrincipalName             = $null
        EmailAddresses                = @()
        HiddenFromAddressListsEnabled = $false
        IsDirSynced                   = $false
        WhenCreated                   = $now.AddDays(-1 * (Get-Random -Minimum 60 -Maximum 1400))
        WhenChanged                   = $now.AddDays(-1 * (Get-Random -Minimum 0 -Maximum 40))
        CustomAttribute1              = $null
        CustomAttribute2              = $null
        CustomAttribute3              = $null
        CustomAttribute4              = $null
        CustomAttribute5              = $null
    }
    foreach ($k in $Properties.Keys) { $base[$k] = $Properties[$k] }
    if (-not $base.DisplayName) { $base.DisplayName = $base.Name }
    if (-not $base.Identity) { $base.Identity = $base.Name }
    if (-not $base.EmailAddresses -or @($base.EmailAddresses).Count -eq 0) {
        if ($base.PrimarySmtpAddress) {
            $base.EmailAddresses = @("SMTP:$($base.PrimarySmtpAddress)")
            if ($base.Alias) { $base.EmailAddresses += "smtp:$($base.Alias)@$script:Initial" }
        }
    }
    return [pscustomobject]$base
}

function New-MockMailbox {
    param([string]$Name, [string]$Alias, [string]$Type = 'UserMailbox', [hashtable]$Extra = @{})
    $smtp = "$Alias@$script:Tenant"
    $p = @{
        Name = $Name; Alias = $Alias; RecipientTypeDetails = $Type; PrimarySmtpAddress = $smtp; UserPrincipalName = $smtp
        ArchiveStatus = 'None'; ArchiveGuid = [guid]::Empty; ArchiveName = @(); AutoExpandingArchiveEnabled = $false
        LitigationHoldEnabled = $false; LitigationHoldDuration = 'Unlimited'; InPlaceHolds = @(); RetentionHoldEnabled = $false
        RetentionPolicy = 'Default MRM Policy'; SingleItemRecoveryEnabled = $true; RetainDeletedItemsFor = '14.00:00:00'
        ProhibitSendQuota = '99 GB (106,300,440,576 bytes)'; ProhibitSendReceiveQuota = '100 GB (107,374,182,400 bytes)'; IssueWarningQuota = '98 GB (105,226,698,752 bytes)'
        ArchiveQuota = '100 GB (107,374,182,400 bytes)'; RecoverableItemsQuota = '30 GB (32,212,254,720 bytes)'
        MaxSendSize = '35 MB (36,700,160 bytes)'; MaxReceiveSize = '36 MB (37,748,736 bytes)'; RecipientLimits = 500
        ForwardingAddress = $null; ForwardingSmtpAddress = $null; DeliverToMailboxAndForward = $false
        GrantSendOnBehalfTo = @(); AcceptMessagesOnlyFrom = @(); RejectMessagesFrom = @(); RequireSenderAuthenticationEnabled = $false
        MessageCopyForSentAsEnabled = $false; MessageCopyForSendOnBehalfEnabled = $false
        AuditEnabled = $true; AuditLogAgeLimit = '90.00:00:00'; ModerationEnabled = $false
        AccountDisabled = $false; IsMailboxEnabled = $true; IsShared = ($Type -eq 'SharedMailbox'); IsResource = ($Type -in 'RoomMailbox', 'EquipmentMailbox')
        ResourceCapacity = $null; Office = $null; UsageLocation = 'DE'; Languages = @('de-DE'); MailboxPlan = 'ExchangeOnlineEnterprise'
        ExchangeGuid = [guid]::NewGuid(); Database = 'EURPR01DG123-db042'; ServerName = 'fr2p281mb0123'
        LitigationHoldDate = $null; LitigationHoldOwner = $null; ComplianceTagHoldApplied = $false; DelayHoldApplied = $false
        EmailAddressPolicyEnabled = $false; SamAccountName = ($Alias -replace '\.', '').Substring(0, [math]::Min(15, ($Alias -replace '\.', '').Length))
    }
    foreach ($k in $Extra.Keys) { $p[$k] = $Extra[$k] }
    $o = New-MockRecipient $p
    $usedGb = switch ($Type) { 'SharedMailbox' { Get-Random -Minimum 2 -Maximum 40 } 'RoomMailbox' { 0.05 } 'EquipmentMailbox' { 0.02 } default { Get-Random -Minimum 1 -Maximum 85 } }
    $usedBytes = [double]$usedGb * 1GB + (Get-Random -Minimum 0 -Maximum 900MB)
    $script:Store.Stats[$o.Guid] = [ordered]@{
        DisplayName = $o.DisplayName; MailboxGuid = $o.ExchangeGuid; ItemCount = [int]($usedBytes / 95KB); DeletedItemCount = Get-Random -Minimum 10 -Maximum 4000
        TotalItemSize = ConvertTo-MockSize $usedBytes; TotalDeletedItemSize = ConvertTo-MockSize ($usedBytes * 0.04)
        LastLogonTime = (Get-Date).AddMinutes(-1 * (Get-Random -Minimum 5 -Maximum 9000)); LastUserActionTime = (Get-Date).AddMinutes(-1 * (Get-Random -Minimum 5 -Maximum 9000))
        MailboxTypeDetail = $Type; SystemMessageCount = Get-Random -Minimum 50 -Maximum 300
    }
    $script:Store.Cas[$o.Guid] = [ordered]@{
        Identity = $o.Name; DisplayName = $o.DisplayName; PrimarySmtpAddress = $o.PrimarySmtpAddress
        OWAEnabled = $true; ActiveSyncEnabled = $true; PopEnabled = $false; ImapEnabled = $false; MAPIEnabled = $true; EwsEnabled = $true
        OutlookMobileEnabled = $true; UniversalOutlookEnabled = $true; SmtpClientAuthenticationDisabled = $null
        OWAforDevicesEnabled = $true; ActiveSyncAllowedDeviceIDs = @(); ActiveSyncBlockedDeviceIDs = @()
    }
    $script:Store.AutoReply[$o.Guid] = [ordered]@{
        Identity = $o.Name; MailboxOwnerId = $o.Name; AutoReplyState = 'Disabled'; ExternalAudience = 'All'
        InternalMessage = ''; ExternalMessage = ''; StartTime = (Get-Date).Date.AddDays(1).AddHours(8); EndTime = (Get-Date).Date.AddDays(8).AddHours(18)
        DeclineAllEventsForScheduledOOF = $false; CreateOOFEvent = $false
    }
    $script:Store.FullAccess[$o.Guid] = New-Object System.Collections.ArrayList
    [void]$script:Store.FullAccess[$o.Guid].Add([ordered]@{ Identity = $o.Name; User = 'NT AUTHORITY\SELF'; AccessRights = @('FullAccess', 'ReadPermission'); IsInherited = $false; Deny = $false; InheritanceType = 'All' })
    $script:Store.SendAs[$o.Guid] = New-Object System.Collections.ArrayList
    [void]$script:Store.SendAs[$o.Guid].Add([ordered]@{ Identity = $o.Name; Trustee = 'NT AUTHORITY\SELF'; AccessControlType = 'Allow'; AccessRights = @('SendAs'); IsInherited = $false; InheritanceType = 'None' })
    $script:Store.Devices[$o.Guid] = New-Object System.Collections.ArrayList
    $script:Store.InboxRules[$o.Guid] = New-Object System.Collections.ArrayList
    $script:Store.FolderPerm[$o.Guid] = New-Object System.Collections.ArrayList
    [void]$script:Store.FolderPerm[$o.Guid].Add([ordered]@{ Identity = "$($o.Name):\Kalender"; FolderName = 'Kalender'; User = 'Standard'; AccessRights = @('AvailabilityOnly'); SharingPermissionFlags = $null })
    [void]$script:Store.FolderPerm[$o.Guid].Add([ordered]@{ Identity = "$($o.Name):\Kalender"; FolderName = 'Kalender'; User = 'Anonym'; AccessRights = @('None'); SharingPermissionFlags = $null })
    if ($Type -in 'RoomMailbox', 'EquipmentMailbox') {
        $script:Store.Calendar[$o.Guid] = [ordered]@{
            Identity = $o.Name; AutomateProcessing = 'AutoAccept'; AllowConflicts = $false; AllowRecurringMeetings = $true; BookingWindowInDays = 180
            MaximumDurationInMinutes = 1440; AddOrganizerToSubject = $true; DeleteComments = $true; DeleteSubject = $true; RemovePrivateProperty = $true
            ProcessExternalMeetingMessages = $false; ResourceDelegates = @(); AllBookInPolicy = $true; AllRequestInPolicy = $false; BookInPolicy = @()
            EnforceSchedulingHorizon = $true; ScheduleOnlyDuringWorkHours = $false; AddAdditionalResponse = $false; AdditionalResponse = $null
        }
    }
    [void]$script:Store.Mailbox.Add($o)
    return $o
}

function Initialize-MockData {
    $s = $script:Store
    foreach ($k in 'Mailbox', 'MailUser', 'Contact', 'Group', 'Dynamic', 'Unified', 'Domain', 'Rule', 'Retention', 'RetentionTag', 'Trace', 'Quarantine') { $s[$k] = New-Object System.Collections.ArrayList }
    foreach ($k in 'Stats', 'Cas', 'AutoReply', 'FullAccess', 'SendAs', 'Devices', 'Calendar', 'InboxRules', 'FolderPerm', 'User') { $s[$k] = @{} }

    [void]$s.Domain.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = $script:Tenant; Name = $script:Tenant; DomainName = $script:Tenant; DomainType = 'Authoritative'; Default = $true; InitialDomain = $false; MatchSubDomains = $false; SendingFromDomainDisabled = $false; WhenCreated = (Get-Date).AddYears(-4) })
    [void]$s.Domain.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = 'contoso.de'; Name = 'contoso.de'; DomainName = 'contoso.de'; DomainType = 'Authoritative'; Default = $false; InitialDomain = $false; MatchSubDomains = $false; SendingFromDomainDisabled = $false; WhenCreated = (Get-Date).AddYears(-3) })
    [void]$s.Domain.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = $script:Initial; Name = $script:Initial; DomainName = $script:Initial; DomainType = 'Authoritative'; Default = $false; InitialDomain = $true; MatchSubDomains = $false; SendingFromDomainDisabled = $false; WhenCreated = (Get-Date).AddYears(-4) })

    $people = @(
        @('Anna', 'Schmidt', 'Vertrieb', 'Vertriebsleitung', 'Berlin'),
        @('Ben', 'Mueller', 'IT', 'Systemadministrator', 'Berlin'),
        @('Clara', 'Weber', 'Personal', 'Personalreferentin', 'Hamburg'),
        @('David', 'Fischer', 'Einkauf', 'Einkaeufer', 'Muenchen'),
        @('Eva', 'Becker', 'Marketing', 'Marketing Managerin', 'Berlin'),
        @('Felix', 'Wagner', 'IT', 'Entwickler', 'Hamburg'),
        @('Greta', 'Hoffmann', 'Buchhaltung', 'Buchhalterin', 'Muenchen'),
        @('Jonas', 'Klein', 'Vertrieb', 'Key Account Manager', 'Berlin'),
        @('Lena', 'Wolf', 'Geschaeftsfuehrung', 'Geschaeftsfuehrerin', 'Berlin'),
        @('Max', 'Neumann', 'Support', 'Service Desk', 'Hamburg')
    )
    foreach ($p in $people) {
        $alias = ($p[0] + '.' + $p[1]).ToLower()
        $o = New-MockMailbox -Name "$($p[0]) $($p[1])" -Alias $alias -Extra @{ Office = $p[4] }
        $s.User[$o.Guid] = [ordered]@{ FirstName = $p[0]; LastName = $p[1]; Department = $p[2]; Title = $p[3]; Company = 'Contoso GmbH'; City = $p[4]; Office = $p[4]; Phone = '+49 30 1234-' + (Get-Random -Minimum 100 -Maximum 999); MobilePhone = $null; Manager = $null; StreetAddress = $null; PostalCode = $null; CountryOrRegion = 'Germany'; Notes = $null }
    }
    $lena = Find-Mock Mailbox 'lena.wolf' -Single
    $lena.ArchiveStatus = 'Active'; $lena.ArchiveGuid = [guid]::NewGuid(); $lena.ArchiveName = @('Onlinearchiv - Lena Wolf'); $lena.LitigationHoldEnabled = $true; $lena.LitigationHoldDate = (Get-Date).AddDays(-200); $lena.LitigationHoldOwner = 'ben.mueller@contoso.com'
    $lena.GrantSendOnBehalfTo = @('Anna Schmidt')
    $script:Store.AutoReply[$lena.Guid].AutoReplyState = 'Scheduled'
    $script:Store.AutoReply[$lena.Guid].InternalMessage = '<p>Ich bin bis zum Monatsende im Urlaub. In dringenden Faellen wenden Sie sich bitte an Anna Schmidt.</p>'
    $script:Store.AutoReply[$lena.Guid].ExternalMessage = '<p>Vielen Dank fuer Ihre Nachricht. Ich bin derzeit nicht im Buero.</p>'
    $max = Find-Mock Mailbox 'max.neumann' -Single
    $max.ForwardingSmtpAddress = 'smtp:max.neumann@fabrikam.example'; $max.DeliverToMailboxAndForward = $true
    $script:Store.Cas[$max.Guid].ImapEnabled = $true; $script:Store.Cas[$max.Guid].PopEnabled = $true
    [void]$s.InboxRules[$max.Guid].Add([ordered]@{ Identity = "max.neumann\1"; Name = 'Alles an privat'; Enabled = $true; Priority = 1; Description = 'Wenn die Nachricht ankommt: an max.neumann@fabrikam.example weiterleiten'; ForwardTo = @('max.neumann@fabrikam.example'); RedirectTo = @(); MoveToFolder = $null; DeleteMessage = $false; StopProcessingRules = $false })
    $anna = Find-Mock Mailbox 'anna.schmidt' -Single
    [void]$s.InboxRules[$anna.Guid].Add([ordered]@{ Identity = "anna.schmidt\1"; Name = 'Newsletter'; Enabled = $true; Priority = 1; Description = 'Wenn der Betreff "Newsletter" enthaelt: in Ordner "Newsletter" verschieben'; ForwardTo = @(); RedirectTo = @(); MoveToFolder = 'Newsletter'; DeleteMessage = $false; StopProcessingRules = $true })
    $devices = @(@('iPhone 16', 'Outlook for iOS and Android', 'iOS 26.1'), @('Galaxy S25', 'Outlook for iOS and Android', 'Android 16'), @('iPad Air', 'iOS Mail', 'iPadOS 26.1'))
    $i = 0
    foreach ($a in 'anna.schmidt', 'ben.mueller', 'lena.wolf', 'jonas.klein') {
        $m = Find-Mock Mailbox $a -Single
        $d = $devices[$i % 3]; $i++
        [void]$s.Devices[$m.Guid].Add([ordered]@{ Identity = "$($m.Name)\ExchangeActiveSyncDevices\$($d[0] -replace ' ', '')"; Guid = [guid]::NewGuid(); DeviceId = ('{0:X16}' -f (Get-Random -Minimum 100000000 -Maximum 999999999)); DeviceModel = $d[0]; DeviceFriendlyName = $d[0]; DeviceUserAgent = $d[1]; ClientType = $(if ($d[1] -like 'Outlook*') { 'Outlook' } else { 'EAS' }); DeviceOS = $d[2]; DeviceAccessState = 'Allowed'; FirstSyncTime = (Get-Date).AddDays(-1 * (Get-Random -Minimum 30 -Maximum 400)); LastSuccessSync = (Get-Date).AddMinutes(-1 * (Get-Random -Minimum 1 -Maximum 600)); Status = 'DeviceOk'; IsRemoteWipeSupported = $true })
    }

    $shared = @(@('Info', 'info', 'SharedMailbox'), @('Buchhaltung', 'buchhaltung', 'SharedMailbox'), @('Bewerbungen', 'bewerbungen', 'SharedMailbox'), @('Raum Berlin 1.01', 'raum.berlin101', 'RoomMailbox'), @('Raum Hamburg Elbe', 'raum.hamburg.elbe', 'RoomMailbox'), @('Poolfahrzeug B-CX 123', 'auto.berlin', 'EquipmentMailbox'))
    foreach ($x in $shared) {
        $extra = @{ AccountDisabled = $true }
        if ($x[2] -eq 'RoomMailbox') { $extra.ResourceCapacity = Get-Random -Minimum 4 -Maximum 16 }
        $o = New-MockMailbox -Name $x[0] -Alias $x[1] -Type $x[2] -Extra $extra
        $s.User[$o.Guid] = [ordered]@{ FirstName = $null; LastName = $null; Department = $null; Title = $null; Company = 'Contoso GmbH'; City = $null; Office = $null; Phone = $null; MobilePhone = $null; Manager = $null; StreetAddress = $null; PostalCode = $null; CountryOrRegion = 'Germany'; Notes = $null }
    }
    $info = Find-Mock Mailbox 'info' -Single
    [void]$s.FullAccess[$info.Guid].Add([ordered]@{ Identity = 'Info'; User = 'anna.schmidt@contoso.com'; AccessRights = @('FullAccess'); IsInherited = $false; Deny = $false; InheritanceType = 'All' })
    [void]$s.FullAccess[$info.Guid].Add([ordered]@{ Identity = 'Info'; User = 'max.neumann@contoso.com'; AccessRights = @('FullAccess'); IsInherited = $false; Deny = $false; InheritanceType = 'All' })
    [void]$s.SendAs[$info.Guid].Add([ordered]@{ Identity = 'Info'; Trustee = 'max.neumann@contoso.com'; AccessControlType = 'Allow'; AccessRights = @('SendAs'); IsInherited = $false; InheritanceType = 'None' })
    $info.MessageCopyForSentAsEnabled = $true
    $bh = Find-Mock Mailbox 'buchhaltung' -Single
    [void]$s.FullAccess[$bh.Guid].Add([ordered]@{ Identity = 'Buchhaltung'; User = 'greta.hoffmann@contoso.com'; AccessRights = @('FullAccess'); IsInherited = $false; Deny = $false; InheritanceType = 'All' })
    $bh.GrantSendOnBehalfTo = @('Greta Hoffmann')
    $room = Find-Mock Mailbox 'raum.berlin101' -Single
    [void]$s.FolderPerm[$room.Guid].Add([ordered]@{ Identity = 'Raum Berlin 1.01:\Kalender'; FolderName = 'Kalender'; User = 'Lena Wolf'; AccessRights = @('Editor'); SharingPermissionFlags = $null })
    $s.FolderPerm[$room.Guid][0].AccessRights = @('LimitedDetails')

    foreach ($mu in @(@('Ida Richter (extern)', 'ida.richter', 'ida.richter@beratung.example'), @('Hannes Koch (Partner)', 'hannes.koch', 'hannes@koch-partner.example'))) {
        [void]$s.MailUser.Add((New-MockRecipient @{ Name = $mu[0]; Alias = $mu[1]; RecipientType = 'MailUser'; RecipientTypeDetails = 'MailUser'; PrimarySmtpAddress = "$($mu[1])@$script:Tenant"; UserPrincipalName = "$($mu[1])@$script:Tenant"; ExternalEmailAddress = "SMTP:$($mu[2])"; MicrosoftOnlineServicesID = "$($mu[1])@$script:Tenant"; GrantSendOnBehalfTo = @(); AcceptMessagesOnlyFrom = @(); RequireSenderAuthenticationEnabled = $false; UsageLocation = 'DE' }))
    }
    foreach ($c in @(@('Lieferant Fabrikam', 'info@fabrikam.example'), @('Steuerkanzlei Muster', 'kanzlei@example.org'), @('Agentur Northwind', 'hallo@northwind.example'), @('Wartung Tailspin', 'service@tailspin.example'))) {
        $alias = ($c[0] -replace '[^A-Za-z]', '').ToLower()
        [void]$s.Contact.Add((New-MockRecipient @{ Name = $c[0]; Alias = $alias; RecipientType = 'MailContact'; RecipientTypeDetails = 'MailContact'; ExternalEmailAddress = "SMTP:$($c[1])"; PrimarySmtpAddress = $c[1]; EmailAddresses = @("SMTP:$($c[1])"); UsePreferMessageFormat = $false; MessageBodyFormat = 'TextAndHtml' }))
    }
    $groups = @(
        @('Alle Mitarbeiter', 'alle', 'MailUniversalDistributionGroup', @('anna.schmidt', 'ben.mueller', 'clara.weber', 'david.fischer', 'eva.becker', 'felix.wagner', 'greta.hoffmann', 'jonas.klein', 'lena.wolf', 'max.neumann')),
        @('Vertrieb', 'vertrieb', 'MailUniversalDistributionGroup', @('anna.schmidt', 'jonas.klein', 'hannes.koch')),
        @('IT-Admins', 'it-admins', 'MailUniversalSecurityGroup', @('ben.mueller', 'felix.wagner')),
        @('Raeume', 'raeume', 'RoomList', @('raum.berlin101', 'raum.hamburg.elbe'))
    )
    foreach ($g in $groups) {
        $o = New-MockRecipient @{ Name = $g[0]; Alias = $g[1]; RecipientType = $(if ($g[2] -eq 'RoomList') { 'MailUniversalDistributionGroup' } else { $g[2] }); RecipientTypeDetails = $g[2]; PrimarySmtpAddress = "$($g[1])@$script:Tenant"; GroupType = $(if ($g[2] -like '*Security*') { 'Universal, SecurityEnabled' } else { 'Universal' }); ManagedBy = @('Ben Mueller'); MemberJoinRestriction = 'Closed'; MemberDepartRestriction = 'Closed'; RequireSenderAuthenticationEnabled = $true; HiddenGroupMembershipEnabled = $false; AcceptMessagesOnlyFromSendersOrMembers = @(); ModerationEnabled = $false; Notes = $null; Members = @() }
        $o.Members = @($g[3] | ForEach-Object { $a = $_; $r = @(Find-AnyRecipient $a); if ($r) { $r[0].Guid } })
        [void]$s.Group.Add($o)
    }
    [void]$s.Dynamic.Add((New-MockRecipient @{ Name = 'Standort Berlin'; Alias = 'berlin'; RecipientType = 'DynamicDistributionGroup'; RecipientTypeDetails = 'DynamicDistributionGroup'; PrimarySmtpAddress = "berlin@$script:Tenant"; RecipientFilter = "((RecipientType -eq 'UserMailbox') -and (Office -eq 'Berlin'))"; IncludedRecipients = $null; ManagedBy = @('Ben Mueller'); Notes = $null; RequireSenderAuthenticationEnabled = $true }))
    [void]$s.Dynamic.Add((New-MockRecipient @{ Name = 'Alle Postfaecher (dynamisch)'; Alias = 'alle-dyn'; RecipientType = 'DynamicDistributionGroup'; RecipientTypeDetails = 'DynamicDistributionGroup'; PrimarySmtpAddress = "alle-dyn@$script:Tenant"; RecipientFilter = "((RecipientTypeDetails -eq 'UserMailbox'))"; IncludedRecipients = 'MailboxUsers'; ManagedBy = @(); Notes = $null; RequireSenderAuthenticationEnabled = $true }))
    foreach ($u in @(@('Projekt Phoenix', 'phoenix', 'Private', @('ben.mueller'), @('ben.mueller', 'felix.wagner', 'jonas.klein')), @('Marketing Team', 'marketing-team', 'Public', @('eva.becker'), @('eva.becker', 'anna.schmidt', 'lena.wolf')), @('Betriebsrat', 'betriebsrat', 'Private', @('clara.weber'), @('clara.weber', 'max.neumann')))) {
        $o = New-MockRecipient @{ Name = $u[0]; Alias = $u[1]; RecipientType = 'MailUniversalDistributionGroup'; RecipientTypeDetails = 'GroupMailbox'; PrimarySmtpAddress = "$($u[1])@$script:Tenant"; AccessType = $u[2]; HiddenFromExchangeClientsEnabled = $false; AutoSubscribeNewMembers = $false; AlwaysSubscribeMembersToCalendarEvents = $false; RequireSenderAuthenticationEnabled = $true; Language = 'de-DE'; Notes = $null; SharePointSiteUrl = "https://contoso.sharepoint.com/sites/$($u[1])"; GroupMemberCount = $u[4].Count; GroupExternalMemberCount = 0; ManagedBy = @($u[3] | ForEach-Object { (Find-Mock Mailbox $_ -Single).Name }); Owners = @(); Members = @(); Subscribers = @() }
        $o.Owners = @($u[3] | ForEach-Object { (Find-Mock Mailbox $_ -Single).Guid })
        $o.Members = @($u[4] | ForEach-Object { (Find-Mock Mailbox $_ -Single).Guid })
        [void]$s.Unified.Add($o)
    }
    [void]$s.Rule.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = 'Externe Absender kennzeichnen'; Name = 'Externe Absender kennzeichnen'; State = 'Enabled'; Mode = 'Enforce'; Priority = 0; Comments = 'Warnhinweis fuer Mails von ausserhalb'; Description = "Wenn die Nachricht von 'NotInOrganization' empfangen wird`r`nDann den Haftungsausschluss '<p>EXTERN: Vorsicht bei Links und Anhaengen.</p>' oben voranstellen"; FromScope = 'NotInOrganization'; SentToScope = $null; SubjectContainsWords = @(); PrependSubject = $null; ApplyHtmlDisclaimerText = '<p>EXTERN: Vorsicht bei Links und Anhaengen.</p>'; ApplyHtmlDisclaimerLocation = 'Prepend'; SetSCL = $null; WhenChanged = (Get-Date).AddDays(-60) })
    [void]$s.Rule.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = 'Signatur Disclaimer'; Name = 'Signatur Disclaimer'; State = 'Enabled'; Mode = 'Enforce'; Priority = 1; Comments = $null; Description = "Wenn die Nachricht an 'NotInOrganization' gesendet wird`r`nDann den Haftungsausschluss anhaengen"; FromScope = 'InOrganization'; SentToScope = 'NotInOrganization'; SubjectContainsWords = @(); PrependSubject = $null; ApplyHtmlDisclaimerText = '<p>Contoso GmbH - Sitz Berlin - HRB 12345</p>'; ApplyHtmlDisclaimerLocation = 'Append'; SetSCL = $null; WhenChanged = (Get-Date).AddDays(-200) })
    [void]$s.Rule.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = 'Test: Betreff markieren'; Name = 'Test: Betreff markieren'; State = 'Disabled'; Mode = 'Audit'; Priority = 2; Comments = $null; Description = "Wenn der Betreff 'Rechnung' enthaelt`r`nDann dem Betreff '[Pruefen]' voranstellen"; FromScope = $null; SentToScope = $null; SubjectContainsWords = @('Rechnung'); PrependSubject = '[Pruefen] '; ApplyHtmlDisclaimerText = $null; ApplyHtmlDisclaimerLocation = $null; SetSCL = $null; WhenChanged = (Get-Date).AddDays(-5) })
    [void]$s.Retention.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = 'Default MRM Policy'; Name = 'Default MRM Policy'; IsDefault = $true; RetentionPolicyTagLinks = @('1 Month Delete', '1 Week Delete', 'Default 2 year move to archive', 'Never Delete', 'Personal 1 year move to archive', 'Recoverable Items 14 days move to archive'); WhenChanged = (Get-Date).AddYears(-2) })
    [void]$s.Retention.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = 'Geschaeftsfuehrung 10 Jahre'; Name = 'Geschaeftsfuehrung 10 Jahre'; IsDefault = $false; RetentionPolicyTagLinks = @('Default 2 year move to archive', '10 Jahre loeschen'); WhenChanged = (Get-Date).AddDays(-300) })
    foreach ($t in @(@('1 Month Delete', 'Personal', 30, 'DeleteAndAllowRecovery'), @('Default 2 year move to archive', 'All', 730, 'MoveToArchive'), @('Never Delete', 'Personal', $null, 'DeleteAndAllowRecovery'), @('10 Jahre loeschen', 'All', 3650, 'DeleteAndAllowRecovery'))) {
        [void]$s.RetentionTag.Add([pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = $t[0]; Name = $t[0]; Type = $t[1]; AgeLimitForRetention = $(if ($t[2]) { "$($t[2]).00:00:00" }); RetentionAction = $t[3]; RetentionEnabled = [bool]$t[2] })
    }
    $senders = @('anna.schmidt@contoso.com', 'info@fabrikam.example', 'newsletter@northwind.example', 'jonas.klein@contoso.com', 'noreply@tailspin.example', 'lena.wolf@contoso.com', 'spam@phish.example')
    $recips = @('ben.mueller@contoso.com', 'info@contoso.com', 'anna.schmidt@contoso.com', 'kanzlei@example.org', 'buchhaltung@contoso.com', 'max.neumann@contoso.com')
    $subjects = @('Angebot 2027-0412', 'Rechnung Dezember', 'Ihr Newsletter im Dezember', 'Re: Projekt Phoenix Kickoff', 'Wartungsfenster Samstag', 'Jahresabschluss Unterlagen', 'Ihr Konto wurde gesperrt!!')
    for ($n = 0; $n -lt 40; $n++) {
        $si = $n % $senders.Count
        $status = if ($senders[$si] -eq 'spam@phish.example') { 'Quarantined' } elseif ($n % 11 -eq 5) { 'Failed' } elseif ($n % 13 -eq 7) { 'Pending' } else { 'Delivered' }
        [void]$s.Trace.Add([pscustomobject]@{ MessageTraceId = [guid]::NewGuid(); MessageId = "<$([guid]::NewGuid().ToString('N').Substring(0,16))@mail.example>"; Received = (Get-Date).AddMinutes(-1 * ($n * 47 + (Get-Random -Minimum 0 -Maximum 40))); SenderAddress = $senders[$si]; RecipientAddress = $recips[$n % $recips.Count]; Subject = $subjects[$si]; Status = $status; ToIP = $null; FromIP = "203.0.113.$((Get-Random -Minimum 2 -Maximum 250))"; Size = Get-Random -Minimum 4000 -Maximum 2500000 })
    }
    foreach ($q in 0..4) {
        [void]$s.Quarantine.Add([pscustomobject]@{ Identity = "$([guid]::NewGuid())\$([guid]::NewGuid())"; ReceivedTime = (Get-Date).AddHours(-1 * ($q * 9 + 2)); SenderAddress = @('spam@phish.example', 'promo@deals.example', 'it-support@micros0ft.example')[$q % 3]; RecipientAddress = @(@('anna.schmidt@contoso.com', 'max.neumann@contoso.com', 'info@contoso.com')[$q % 3]); Subject = @('Ihr Konto wurde gesperrt!!', '90% Rabatt nur heute', 'Passwort laeuft ab')[$q % 3]; QuarantineTypes = @('HighConfPhish', 'Spam', 'Phish')[$q % 3]; Type = @('High Confidence Phish', 'Spam', 'Phish')[$q % 3]; Expires = (Get-Date).AddDays(30 - $q); ReleaseStatus = 'NotReleased'; PolicyName = 'Default'; Direction = 'Inbound'; Size = Get-Random -Minimum 3000 -Maximum 90000 })
    }
}

function Find-AnyRecipient {
    param([string]$Identity)
    foreach ($c in 'Mailbox', 'MailUser', 'Contact', 'Group', 'Dynamic', 'Unified') {
        $r = @(Find-Mock $c $Identity)
        if ($r.Count) { return $r }
    }
    return @()
}

function Find-Mock {
    param([string]$Collection, $Identity, [string[]]$Types, [switch]$Single, [switch]$Strict)
    $items = @($script:Store[$Collection] | Where-Object { -not $Types -or $Types -contains $_.RecipientTypeDetails })
    if ($null -eq $Identity -or "$Identity" -eq '') { return $items }
    $id = "$Identity"
    $found = @($items | Where-Object {
            $o = $_
            ($o.Guid.ToString() -eq $id) -or ($o.Name -eq $id) -or ($o.Identity -eq $id) -or ($o.PSObject.Properties['DisplayName'] -and $o.DisplayName -eq $id) -or
            ($o.PSObject.Properties['Alias'] -and $o.Alias -eq $id) -or
            ($o.PSObject.Properties['PrimarySmtpAddress'] -and "$($o.PrimarySmtpAddress)" -eq $id) -or
            ($o.PSObject.Properties['UserPrincipalName'] -and $o.UserPrincipalName -eq $id) -or
            ($o.PSObject.Properties['ExternalDirectoryObjectId'] -and $o.ExternalDirectoryObjectId -eq $id) -or
            ($o.PSObject.Properties['DomainName'] -and $o.DomainName -eq $id) -or
            ($o.PSObject.Properties['EmailAddresses'] -and (@($o.EmailAddresses) -contains "smtp:$id"))
        })
    if ($Single -or $Strict) {
        if ($found.Count -eq 0) { throw "Der Vorgang konnte nicht ausgefuehrt werden, weil das Objekt '$id' nicht gefunden wurde." }
        if ($found.Count -gt 1 -and $Single) { throw "Die Identitaet '$id' ist nicht eindeutig." }
        if ($Single) { return $found[0] }
    }
    return $found
}

function Select-MockResult {
    param($Items, [string]$Anr, $ResultSize, [string]$Filter)
    $r = @($Items)
    if ($Anr) {
        $r = @($r | Where-Object { $_.Name -like "*$Anr*" -or $_.DisplayName -like "*$Anr*" -or "$($_.PSObject.Properties['PrimarySmtpAddress'].Value)" -like "$Anr*" -or "$($_.PSObject.Properties['Alias'].Value)" -like "$Anr*" })
    }
    if ($Filter -and $Filter -match "^\s*\(?\s*(\w+)\s+-(eq|like)\s+'([^']*)'\s*\)?\s*$") {
        $prop = $Matches[1]; $op = $Matches[2]; $val = $Matches[3]
        $r = @($r | Where-Object { $v = "$($_.PSObject.Properties[$prop].Value)"; if ($op -eq 'eq') { $v -eq $val } else { $v -like $val } })
    }
    $r = @($r | Sort-Object DisplayName)
    if ($ResultSize -and "$ResultSize" -ne 'Unlimited') {
        $n = [int]"$ResultSize"
        if ($r.Count -gt $n) {
            Write-Warning "Es werden nur die ersten $n Elemente zurueckgegeben. Verwenden Sie den Parameter ResultSize, um mehr Ergebnisse zu erhalten."
            $r = @($r | Select-Object -First $n)
        }
    }
    return $r
}

function Set-MockAddresses {
    param($Obj, [string]$Primary)
    if (-not $Primary) { return }
    $others = @($Obj.EmailAddresses | Where-Object { $_ -notlike 'SMTP:*' -and $_ -ne "smtp:$Primary" })
    $oldPrimary = @($Obj.EmailAddresses | Where-Object { $_ -clike 'SMTP:*' }) | ForEach-Object { 'smtp:' + $_.Substring(5) }
    $Obj.PrimarySmtpAddress = $Primary
    $Obj.EmailAddresses = @("SMTP:$Primary") + @($oldPrimary | Where-Object { $_ -ne "smtp:$Primary" }) + $others
}

$script:SkipKeys = @('Identity', 'Confirm', 'Force', 'WhatIf', 'Verbose', 'Debug', 'ErrorAction', 'WarningAction', 'InformationAction', 'ErrorVariable', 'WarningVariable', 'InformationVariable', 'OutVariable', 'OutBuffer', 'PipelineVariable')

function Update-MockObject {
    param($Obj, [hashtable]$Bound, [string[]]$Skip = @())
    $Skip += $script:SkipKeys
    foreach ($k in $Bound.Keys) {
        if ($Skip -contains $k) { continue }
        $v = $Bound[$k]
        if ($v -is [System.Management.Automation.SwitchParameter]) { $v = $v.IsPresent }
        if ($k -eq 'PrimarySmtpAddress' -and $Obj.PSObject.Properties['EmailAddresses']) { Set-MockAddresses $Obj "$v"; continue }
        if ($k -eq 'WindowsEmailAddress') { Set-MockAddresses $Obj "$v"; continue }
        if ($v -is [array] -and $v.Count -eq 1 -and $v[0] -is [hashtable]) { $v = $v[0] }
        if ($v -is [hashtable]) {
            $list = [System.Collections.ArrayList]@(@($Obj.$k) | Where-Object { $null -ne $_ })
            foreach ($a in @($v['Add'])) { if ($a) { if ($k -eq 'EmailAddresses' -and $a -notmatch ':') { $a = "smtp:$a" }; if ($list -notcontains $a) { [void]$list.Add($a) } } }
            foreach ($a in @($v['Remove'])) { if ($a) { $hit = $list | Where-Object { $_ -eq $a -or $_ -eq "smtp:$a" } | Select-Object -First 1; if ($hit) { $list.Remove($hit) } } }
            $v = @($list)
        }
        if ($k -eq 'EmailAddresses') {
            $Obj.EmailAddresses = @($v)
            $prim = @($Obj.EmailAddresses | Where-Object { $_ -clike 'SMTP:*' }) | Select-Object -First 1
            if ($prim) { $Obj.PrimarySmtpAddress = $prim.Substring(5) }
            continue
        }
        if ($k -eq 'ExternalEmailAddress' -and "$v" -notmatch ':') { $v = "SMTP:$v" }
        if ($k -eq 'ForwardingSmtpAddress' -and $v -and "$v" -notmatch ':') { $v = "smtp:$v" }
        if ($Obj -is [System.Collections.IDictionary]) { $Obj[$k] = $v; continue }
        if ($Obj.PSObject.Properties[$k]) { $Obj.$k = $v }
        else { $Obj | Add-Member -NotePropertyName $k -NotePropertyValue $v -Force }
    }
    if ($Obj -isnot [System.Collections.IDictionary] -and $Obj.PSObject.Properties['WhenChanged']) { $Obj.WhenChanged = Get-Date }
}

function Assert-MockConnected {
    if (-not $script:Connected) { throw 'Es besteht keine Verbindung zu Exchange Online. Bitte zuerst Connect-ExchangeOnline ausfuehren.' }
}

function Get-MockMailboxView {
    param($Mailbox, [string[]]$Properties, [string[]]$PropertySets, [switch]$Minimal)
    if ($Minimal -and -not $Properties -and -not ($PropertySets -and $PropertySets -notcontains 'Minimum')) {
        $keep = @('ExternalDirectoryObjectId', 'UserPrincipalName', 'Alias', 'DisplayName', 'EmailAddresses', 'PrimarySmtpAddress', 'RecipientType', 'RecipientTypeDetails', 'Identity', 'Id', 'Name', 'Guid', 'ExchangeGuid', 'OrganizationalUnit', 'DistinguishedName')
        $o = [ordered]@{}
        foreach ($p in $Mailbox.PSObject.Properties) { if ($keep -contains $p.Name) { $o[$p.Name] = $p.Value } }
        foreach ($p in @($Properties)) { if ($p -and $Mailbox.PSObject.Properties[$p]) { $o[$p] = $Mailbox.$p } }
        return [pscustomobject]$o
    }
    return $Mailbox
}

#region Verbindung
function Connect-ExchangeOnline {
    [CmdletBinding(DefaultParameterSetName = 'Interactive')]
    param(
        [string]$UserPrincipalName,
        [switch]$Device,
        [switch]$DisableWAM,
        [string]$AppId,
        [string]$CertificateThumbprint,
        [string]$Organization,
        [string]$DelegatedOrganization,
        [string]$ExchangeEnvironmentName = 'O365Default',
        [string]$Prefix,
        [string[]]$CommandName,
        [bool]$ShowBanner = $true,
        [switch]$SkipLoadingFormatData
    )
    if ($Device) {
        $code = -join ((1..9) | ForEach-Object { [char[]]'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' | Get-Random })
        Write-Information "To sign in, use a web browser to open the page https://microsoft.com/devicelogin and enter the code $code to authenticate." -InformationAction Continue
        Start-Sleep -Seconds 6
        $upn = 'ben.mueller@contoso.com'
    }
    elseif ($CertificateThumbprint) {
        if (-not $AppId -or -not $Organization) { throw 'Fuer die Zertifikatsanmeldung sind AppId und Organization erforderlich.' }
        Start-Sleep -Milliseconds 800
        $upn = $null
    }
    else {
        Start-Sleep -Milliseconds 1500
        $upn = if ($UserPrincipalName) { $UserPrincipalName } else { 'ben.mueller@contoso.com' }
    }
    $script:Connected = [pscustomobject]@{
        ConnectionId = [guid]::NewGuid(); Id = 1; Name = 'ExchangeOnline_1'; State = 'Connected'; UserPrincipalName = $upn
        ConnectionUri = 'https://outlook.office365.com'; TokenExpiryTimeUTC = (Get-Date).ToUniversalTime().AddMinutes(60)
        CertificateAuthentication = [bool]$CertificateThumbprint; AppId = $AppId; ModuleName = 'MockExchangeOnline'; ModulePrefix = $Prefix
        Organization = $(if ($Organization) { $Organization } else { $script:Initial }); DelegatedOrganization = $DelegatedOrganization
        TenantID = '00000000-1111-2222-3333-444444444444'; TokenStatus = 'Active'; IsEopSession = $false; ConnectionUsedForInbuiltCmdlets = $true
        ExchangeEnvironmentName = $ExchangeEnvironmentName
    }
}

function Disconnect-ExchangeOnline {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param([string[]]$ConnectionId, [string[]]$ModulePrefix)
    $script:Connected = $null
}

function Get-ConnectionInformation {
    [CmdletBinding()]
    param([string[]]$ConnectionId)
    if ($script:Connected) { $script:Connected }
}
#endregion

#region Postfaecher
function Get-EXOMailbox {
    [CmdletBinding(DefaultParameterSetName = 'Identity')]
    param(
        [Parameter(ParameterSetName = 'Identity', Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(ParameterSetName = 'Anr')][string]$Anr,
        [string]$Filter,
        [ValidateSet('All', 'Minimum', 'AddressList', 'Archive', 'Audit', 'Custom', 'Delivery', 'Hold', 'Moderation', 'Move', 'Policy', 'PublicFolder', 'Quota', 'Resource', 'Retention', 'SCL', 'SoftDelete', 'StatisticsSeed')][string[]]$PropertySets,
        [string[]]$Properties,
        [ValidateSet('UserMailbox', 'SharedMailbox', 'RoomMailbox', 'EquipmentMailbox', 'SchedulingMailbox', 'DiscoveryMailbox', 'GroupMailbox')][string[]]$RecipientTypeDetails,
        [switch]$Archive,
        [switch]$SoftDeletedMailbox,
        [switch]$InactiveMailboxOnly,
        [switch]$IncludeInactiveMailbox,
        [string]$ResultSize = '1000'
    )
    Assert-MockConnected
    $items = Find-Mock Mailbox $Identity $RecipientTypeDetails -Strict
    if ($Archive) { $items = @($items | Where-Object { $_.ArchiveStatus -eq 'Active' }) }
    Select-MockResult $items $Anr $ResultSize $Filter | ForEach-Object { Get-MockMailboxView $_ $Properties $PropertySets -Minimal }
}

function Get-Mailbox {
    [CmdletBinding(DefaultParameterSetName = 'Identity')]
    param(
        [Parameter(ParameterSetName = 'Identity', Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(ParameterSetName = 'Anr')][string]$Anr,
        [string]$Filter,
        [ValidateSet('UserMailbox', 'SharedMailbox', 'RoomMailbox', 'EquipmentMailbox', 'SchedulingMailbox', 'DiscoveryMailbox', 'GroupMailbox')][string[]]$RecipientTypeDetails,
        [switch]$Archive,
        [switch]$SoftDeletedMailbox,
        [switch]$InactiveMailboxOnly,
        [string]$SortBy,
        [string]$ResultSize = '1000'
    )
    Assert-MockConnected
    $items = Find-Mock Mailbox $Identity $RecipientTypeDetails -Strict
    if ($Archive) { $items = @($items | Where-Object { $_.ArchiveStatus -eq 'Active' }) }
    Select-MockResult $items $Anr $ResultSize $Filter
}

function New-Mailbox {
    [CmdletBinding(DefaultParameterSetName = 'User', SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [string]$DisplayName,
        [string]$Alias,
        [string]$PrimarySmtpAddress,
        [Parameter(ParameterSetName = 'User', Mandatory = $true)][string]$MicrosoftOnlineServicesID,
        [Parameter(ParameterSetName = 'User', Mandatory = $true)][securestring]$Password,
        [Parameter(ParameterSetName = 'User')][bool]$ResetPasswordOnNextLogon,
        [Parameter(ParameterSetName = 'User')][string]$FirstName,
        [Parameter(ParameterSetName = 'User')][string]$LastName,
        [Parameter(ParameterSetName = 'Shared', Mandatory = $true)][switch]$Shared,
        [Parameter(ParameterSetName = 'Room', Mandatory = $true)][switch]$Room,
        [Parameter(ParameterSetName = 'Equipment', Mandatory = $true)][switch]$Equipment,
        [Parameter(ParameterSetName = 'Room')][Parameter(ParameterSetName = 'Equipment')][int]$ResourceCapacity,
        [switch]$Archive
    )
    Assert-MockConnected
    if (-not $Alias) { $Alias = (($Name -replace '[^A-Za-z0-9 .-]', '') -replace ' ', '.').ToLower() }
    if (@(Find-AnyRecipient $Alias).Count) { throw "Der Alias '$Alias' wird bereits verwendet." }
    $type = if ($Shared) { 'SharedMailbox' } elseif ($Room) { 'RoomMailbox' } elseif ($Equipment) { 'EquipmentMailbox' } else { 'UserMailbox' }
    $extra = @{ AccountDisabled = ($type -ne 'UserMailbox') }
    if ($DisplayName) { $extra.DisplayName = $DisplayName }
    if ($PSBoundParameters.ContainsKey('ResourceCapacity')) { $extra.ResourceCapacity = $ResourceCapacity }
    if ($Archive) { $extra.ArchiveStatus = 'Active'; $extra.ArchiveGuid = [guid]::NewGuid() }
    $o = New-MockMailbox -Name $Name -Alias $Alias -Type $type -Extra $extra
    if ($MicrosoftOnlineServicesID) { $o.UserPrincipalName = $MicrosoftOnlineServicesID }
    if ($PrimarySmtpAddress) { Set-MockAddresses $o $PrimarySmtpAddress }
    $script:Store.User[$o.Guid] = [ordered]@{ FirstName = $FirstName; LastName = $LastName; Department = $null; Title = $null; Company = $null; City = $null; Office = $null; Phone = $null; MobilePhone = $null; Manager = $null; StreetAddress = $null; PostalCode = $null; CountryOrRegion = $null; Notes = $null }
    $o.WhenCreated = Get-Date
    $o
}

function Set-Mailbox {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DisplayName,
        [string]$Name,
        [string]$Alias,
        [string]$PrimarySmtpAddress,
        [string]$WindowsEmailAddress,
        [object[]]$EmailAddresses,
        [string]$MicrosoftOnlineServicesID,
        [ValidateSet('Regular', 'Shared', 'Room', 'Equipment', 'Scheduling')][string]$Type,
        [bool]$HiddenFromAddressListsEnabled,
        [string]$ForwardingAddress,
        [string]$ForwardingSmtpAddress,
        [bool]$DeliverToMailboxAndForward,
        [object[]]$GrantSendOnBehalfTo,
        [object[]]$AcceptMessagesOnlyFrom,
        [object[]]$RejectMessagesFrom,
        [bool]$RequireSenderAuthenticationEnabled,
        [bool]$MessageCopyForSentAsEnabled,
        [bool]$MessageCopyForSendOnBehalfEnabled,
        [string]$ProhibitSendQuota,
        [string]$ProhibitSendReceiveQuota,
        [string]$IssueWarningQuota,
        [string]$MaxSendSize,
        [string]$MaxReceiveSize,
        [int]$RecipientLimits,
        [bool]$LitigationHoldEnabled,
        [string]$LitigationHoldDuration,
        [string]$RetentionPolicy,
        [bool]$RetentionHoldEnabled,
        [bool]$SingleItemRecoveryEnabled,
        [string]$RetainDeletedItemsFor,
        [bool]$AuditEnabled,
        [bool]$ModerationEnabled,
        [object[]]$ModeratedBy,
        [int]$ResourceCapacity,
        [string]$Office,
        [object[]]$Languages,
        [string]$CustomAttribute1,
        [string]$CustomAttribute2,
        [string]$CustomAttribute3,
        [string]$CustomAttribute4,
        [string]$CustomAttribute5,
        [switch]$AutoExpandingArchive
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    if ($PSBoundParameters.ContainsKey('Type')) {
        $o.RecipientTypeDetails = @{ Regular = 'UserMailbox'; Shared = 'SharedMailbox'; Room = 'RoomMailbox'; Equipment = 'EquipmentMailbox'; Scheduling = 'SchedulingMailbox' }[$Type]
        $o.IsShared = $Type -eq 'Shared'
    }
    if ($AutoExpandingArchive) {
        if ($o.ArchiveStatus -ne 'Active') { throw 'Das Archiv ist fuer dieses Postfach nicht aktiviert.' }
        $o.AutoExpandingArchiveEnabled = $true
    }
    if ($PSBoundParameters.ContainsKey('LitigationHoldEnabled') -and $LitigationHoldEnabled) { $o.LitigationHoldDate = Get-Date; $o.LitigationHoldOwner = $script:Connected.UserPrincipalName }
    Update-MockObject $o $PSBoundParameters @('Type', 'AutoExpandingArchive')
}

function Remove-Mailbox {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [bool]$Permanent
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    $script:Store.Mailbox.Remove($o)
}

function Enable-Mailbox {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(Mandatory = $true)][switch]$Archive,
        [switch]$AutoExpandingArchive
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    $o.ArchiveStatus = 'Active'; $o.ArchiveGuid = [guid]::NewGuid(); $o.ArchiveName = @("Onlinearchiv - $($o.DisplayName)")
    if ($AutoExpandingArchive) { $o.AutoExpandingArchiveEnabled = $true }
    $o
}

function Disable-Mailbox {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(Mandatory = $true)][switch]$Archive
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    $o.ArchiveStatus = 'None'; $o.ArchiveGuid = [guid]::Empty; $o.ArchiveName = @()
}

function Get-EXOMailboxStatistics {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$Archive,
        [ValidateSet('All', 'Minimum')][string[]]$PropertySets,
        [string[]]$Properties
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    $s = $script:Store.Stats[$o.Guid]
    if ($Archive) {
        if ($o.ArchiveStatus -ne 'Active') { throw "Das Postfach '$Identity' hat kein Archiv." }
        return [pscustomobject]@{ DisplayName = "Onlinearchiv - $($o.DisplayName)"; ItemCount = 18342; DeletedItemCount = 120; TotalItemSize = ConvertTo-MockSize 6.3GB; TotalDeletedItemSize = ConvertTo-MockSize 80MB; LastLogonTime = $null; MailboxTypeDetail = 'UserMailbox' }
    }
    [pscustomobject]$s
}

function Get-MailboxStatistics {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity, [switch]$Archive)
    Get-EXOMailboxStatistics @PSBoundParameters
}

function Get-EXOMailboxFolderStatistics {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [ValidateSet('All', 'Archive', 'Calendar', 'Contacts', 'ConversationHistory', 'DeletedItems', 'Drafts', 'Inbox', 'JunkEmail', 'Journal', 'Notes', 'Outbox', 'RecoverableItems', 'RssSubscriptions', 'SentItems', 'SyncIssues', 'Tasks')][string]$FolderScope,
        [switch]$Archive
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    $total = [double]([regex]::Match($script:Store.Stats[$o.Guid].TotalItemSize, '\(([\d,]+) bytes').Groups[1].Value -replace ',', '')
    $folders = @(@('Posteingang', '/Inbox', 'Inbox', 0.42), @('Gesendete Elemente', '/Gesendete Elemente', 'SentItems', 0.23), @('Archiv', '/Archiv', 'Archive', 0.14), @('Geloeschte Elemente', '/Geloeschte Elemente', 'DeletedItems', 0.08), @('Kalender', '/Kalender', 'Calendar', 0.05), @('Kontakte', '/Kontakte', 'Contacts', 0.01), @('Junk-E-Mail', '/Junk-E-Mail', 'JunkEmail', 0.02), @('Entwuerfe', '/Entwuerfe', 'Drafts', 0.01), @('Wiederherstellbare Elemente', '/Recoverable Items', 'RecoverableItems', 0.04))
    foreach ($f in $folders) {
        if ($FolderScope -and $FolderScope -ne 'All' -and $FolderScope -ne $f[2]) { continue }
        $b = $total * $f[3]
        [pscustomobject]@{ Name = $f[0]; FolderPath = $f[1]; FolderType = $f[2]; ItemsInFolder = [int]($b / 90KB); FolderSize = ConvertTo-MockSize $b; ItemsInFolderAndSubfolders = [int]($b / 90KB); FolderAndSubfolderSize = ConvertTo-MockSize $b }
    }
}

function Get-EXOMailboxPermission {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$User,
        [switch]$SoftDeletedMailbox
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    $script:Store.FullAccess[$o.Guid] | Where-Object { -not $User -or $_.User -eq $User } | ForEach-Object { [pscustomobject]$_ }
}

function Get-MailboxPermission {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$User)
    Get-EXOMailboxPermission @PSBoundParameters
}

function Resolve-MockPrincipal {
    param([string]$User)
    $r = @(Find-AnyRecipient $User)
    if (-not $r.Count) { throw "Der Benutzer oder die Gruppe '$User' wurde nicht gefunden." }
    return $r[0]
}

function Add-MailboxPermission {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$User,
        [Parameter(Mandatory = $true)][ValidateSet('FullAccess', 'ReadPermission', 'ChangePermission', 'ChangeOwner', 'DeleteItem', 'ExternalAccount', 'SendAs')][string[]]$AccessRights,
        [bool]$AutoMapping = $true,
        [ValidateSet('All', 'Children', 'Descendents', 'None', 'SelfAndChildren')][string]$InheritanceType = 'All',
        [switch]$Deny
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    $p = Resolve-MockPrincipal $User
    $key = "$($p.PrimarySmtpAddress)"
    $existing = $script:Store.FullAccess[$o.Guid] | Where-Object { $_.User -eq $key }
    if ($existing) { $existing.AccessRights = @(@($existing.AccessRights) + $AccessRights | Select-Object -Unique); return [pscustomobject]$existing }
    $e = [ordered]@{ Identity = $o.Name; User = $key; AccessRights = $AccessRights; IsInherited = $false; Deny = [bool]$Deny; InheritanceType = $InheritanceType }
    [void]$script:Store.FullAccess[$o.Guid].Add($e)
    [pscustomobject]$e
}

function Remove-MailboxPermission {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$User,
        [Parameter(Mandatory = $true)][ValidateSet('FullAccess', 'ReadPermission', 'ChangePermission', 'ChangeOwner', 'DeleteItem', 'ExternalAccount', 'SendAs')][string[]]$AccessRights,
        [ValidateSet('All', 'Children', 'Descendents', 'None', 'SelfAndChildren')][string]$InheritanceType,
        [switch]$Deny
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    $list = $script:Store.FullAccess[$o.Guid]
    $hit = $list | Where-Object { $_.User -eq $User } | Select-Object -First 1
    if (-not $hit) { $p = Resolve-MockPrincipal $User; $hit = $list | Where-Object { $_.User -eq "$($p.PrimarySmtpAddress)" } | Select-Object -First 1 }
    if (-not $hit) { throw "Fuer '$User' ist keine Berechtigung auf '$Identity' vorhanden." }
    $hit.AccessRights = @($hit.AccessRights | Where-Object { $AccessRights -notcontains $_ })
    if (-not $hit.AccessRights.Count) { $list.Remove($hit) }
}

function Get-EXORecipientPermission {
    [CmdletBinding()]
    param(
        [Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$Trustee,
        [ValidateSet('SendAs')][string[]]$AccessRights,
        [string]$ResultSize = '1000'
    )
    Assert-MockConnected
    if ($Identity) { $boxes = @(Find-Mock Mailbox $Identity -Single) } else { $boxes = @($script:Store.Mailbox) }
    foreach ($b in $boxes) { $script:Store.SendAs[$b.Guid] | Where-Object { -not $Trustee -or $_.Trustee -eq $Trustee } | ForEach-Object { [pscustomobject]$_ } }
}

function Get-RecipientPermission {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$Trustee)
    Get-EXORecipientPermission @PSBoundParameters
}

function Add-RecipientPermission {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$Trustee,
        [Parameter(Mandatory = $true)][ValidateSet('SendAs')][string[]]$AccessRights
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    $p = Resolve-MockPrincipal $Trustee
    $e = [ordered]@{ Identity = $o.Name; Trustee = "$($p.PrimarySmtpAddress)"; AccessControlType = 'Allow'; AccessRights = @('SendAs'); IsInherited = $false; InheritanceType = 'None' }
    [void]$script:Store.SendAs[$o.Guid].Add($e)
    [pscustomobject]$e
}

function Remove-RecipientPermission {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$Trustee,
        [Parameter(Mandatory = $true)][ValidateSet('SendAs')][string[]]$AccessRights
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    $hit = $script:Store.SendAs[$o.Guid] | Where-Object { $_.Trustee -eq $Trustee } | Select-Object -First 1
    if (-not $hit) { throw "Fuer '$Trustee' ist keine SendAs-Berechtigung auf '$Identity' vorhanden." }
    $script:Store.SendAs[$o.Guid].Remove($hit)
}

function Get-MailboxAutoReplyConfiguration {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity)
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    [pscustomobject]$script:Store.AutoReply[$o.Guid]
}

function Set-MailboxAutoReplyConfiguration {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [ValidateSet('Disabled', 'Enabled', 'Scheduled')][string]$AutoReplyState,
        [string]$InternalMessage,
        [string]$ExternalMessage,
        [ValidateSet('None', 'Known', 'All')][string]$ExternalAudience,
        [datetime]$StartTime,
        [datetime]$EndTime,
        [bool]$DeclineAllEventsForScheduledOOF,
        [bool]$CreateOOFEvent
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    Update-MockObject $script:Store.AutoReply[$o.Guid] $PSBoundParameters
}

function Get-EXOCasMailbox {
    [CmdletBinding()]
    param(
        [Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [ValidateSet('All', 'Minimum', 'ActiveSync', 'Ews', 'Imap', 'Mapi', 'Pop', 'ProtocolSettings')][string[]]$PropertySets,
        [string[]]$Properties,
        [string]$ResultSize = '1000'
    )
    Assert-MockConnected
    foreach ($b in @(Find-Mock Mailbox $Identity -Strict)) { [pscustomobject]$script:Store.Cas[$b.Guid] }
}

function Get-CASMailbox {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$ResultSize = '1000')
    Get-EXOCasMailbox @PSBoundParameters
}

function Set-CASMailbox {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [bool]$OWAEnabled,
        [bool]$ActiveSyncEnabled,
        [bool]$PopEnabled,
        [bool]$ImapEnabled,
        [bool]$MAPIEnabled,
        [bool]$EwsEnabled,
        [bool]$OutlookMobileEnabled,
        [bool]$UniversalOutlookEnabled,
        [bool]$OWAforDevicesEnabled,
        [Nullable[bool]]$SmtpClientAuthenticationDisabled,
        [object[]]$ActiveSyncAllowedDeviceIDs,
        [object[]]$ActiveSyncBlockedDeviceIDs
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    Update-MockObject $script:Store.Cas[$o.Guid] $PSBoundParameters
}

function Get-EXOMobileDeviceStatistics {
    [CmdletBinding()]
    param(
        [Parameter(ParameterSetName = 'Mailbox', Mandatory = $true)][string]$Mailbox,
        [Parameter(ParameterSetName = 'Identity', Position = 0)][string]$Identity,
        [switch]$ActiveSync,
        [switch]$OWAforDevices,
        [switch]$RestApi,
        [switch]$UniversalOutlook
    )
    Assert-MockConnected
    $o = Find-Mock Mailbox $Mailbox -Single
    $script:Store.Devices[$o.Guid] | ForEach-Object { [pscustomobject]$_ }
}

function Get-MobileDevice {
    [CmdletBinding()]
    param([string]$Mailbox, [Parameter(Position = 0)][string]$Identity, [string]$ResultSize = '1000')
    Assert-MockConnected
    if ($Mailbox) { $boxes = @(Find-Mock Mailbox $Mailbox -Single) } else { $boxes = @($script:Store.Mailbox) }
    foreach ($b in $boxes) { $script:Store.Devices[$b.Guid] | Where-Object { -not $Identity -or $_.Identity -eq $Identity -or "$($_.Guid)" -eq $Identity } | ForEach-Object { [pscustomobject]$_ } }
}

function Find-MockDevice {
    param([string]$Identity)
    foreach ($b in $script:Store.Mailbox) {
        $d = $script:Store.Devices[$b.Guid] | Where-Object { $_.Identity -eq $Identity -or "$($_.Guid)" -eq $Identity -or $_.DeviceId -eq $Identity } | Select-Object -First 1
        if ($d) { return @{ Device = $d; Box = $b } }
    }
    throw "Das Geraet '$Identity' wurde nicht gefunden."
}

function Remove-MobileDevice {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity)
    Assert-MockConnected
    $r = Find-MockDevice $Identity
    $script:Store.Devices[$r.Box.Guid].Remove($r.Device)
}

function Clear-MobileDevice {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [switch]$AccountOnly,
        [string[]]$NotificationEmailAddresses,
        [switch]$Cancel
    )
    Assert-MockConnected
    $r = Find-MockDevice $Identity
    $r.Device.Status = $(if ($Cancel) { 'DeviceOk' } elseif ($AccountOnly) { 'AccountOnlyDeviceWipePending' } else { 'DeviceWipePending' })
}

function Get-CalendarProcessing {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity)
    Assert-MockConnected
    $o = Find-Mock Mailbox $Identity -Single
    if (-not $script:Store.Calendar.ContainsKey($o.Guid)) {
        $script:Store.Calendar[$o.Guid] = [ordered]@{ Identity = $o.Name; AutomateProcessing = 'AutoUpdate'; AllowConflicts = $false; AllowRecurringMeetings = $true; BookingWindowInDays = 180; MaximumDurationInMinutes = 1440; AddOrganizerToSubject = $true; DeleteComments = $true; DeleteSubject = $true; RemovePrivateProperty = $true; ProcessExternalMeetingMessages = $false; ResourceDelegates = @(); AllBookInPolicy = $true; AllRequestInPolicy = $false; BookInPolicy = @(); EnforceSchedulingHorizon = $true; ScheduleOnlyDuringWorkHours = $false; AddAdditionalResponse = $false; AdditionalResponse = $null }
    }
    [pscustomobject]$script:Store.Calendar[$o.Guid]
}

function Set-CalendarProcessing {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [ValidateSet('None', 'AutoUpdate', 'AutoAccept')][string]$AutomateProcessing,
        [bool]$AllowConflicts,
        [bool]$AllowRecurringMeetings,
        [int]$BookingWindowInDays,
        [int]$MaximumDurationInMinutes,
        [bool]$AddOrganizerToSubject,
        [bool]$DeleteComments,
        [bool]$DeleteSubject,
        [bool]$RemovePrivateProperty,
        [bool]$ProcessExternalMeetingMessages,
        [object[]]$ResourceDelegates,
        [bool]$AllBookInPolicy,
        [bool]$AllRequestInPolicy,
        [object[]]$BookInPolicy,
        [bool]$EnforceSchedulingHorizon,
        [bool]$ScheduleOnlyDuringWorkHours,
        [bool]$AddAdditionalResponse,
        [string]$AdditionalResponse
    )
    Assert-MockConnected
    $null = Get-CalendarProcessing -Identity $Identity
    $o = Find-Mock Mailbox $Identity -Single
    Update-MockObject $script:Store.Calendar[$o.Guid] $PSBoundParameters
}

function Get-MailboxFolderPermission {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$User)
    Assert-MockConnected
    $box = ($Identity -split ':')[0]
    $o = Find-Mock Mailbox $box -Single
    $script:Store.FolderPerm[$o.Guid] | Where-Object { -not $User -or $_.User -eq $User } | ForEach-Object { [pscustomobject]$_ }
}

$script:FolderRights = @('None', 'Owner', 'PublishingEditor', 'Editor', 'PublishingAuthor', 'Author', 'NonEditingAuthor', 'Reviewer', 'Contributor', 'AvailabilityOnly', 'LimitedDetails')

function Add-MailboxFolderPermission {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$User,
        [Parameter(Mandatory = $true)][ValidateSet('None', 'Owner', 'PublishingEditor', 'Editor', 'PublishingAuthor', 'Author', 'NonEditingAuthor', 'Reviewer', 'Contributor', 'AvailabilityOnly', 'LimitedDetails')][string[]]$AccessRights,
        [ValidateSet('None', 'Delegate', 'CanViewPrivateItems')][string]$SharingPermissionFlags,
        [bool]$SendNotificationToUser
    )
    Assert-MockConnected
    $box = ($Identity -split ':')[0]
    $o = Find-Mock Mailbox $box -Single
    $p = Resolve-MockPrincipal $User
    if ($script:Store.FolderPerm[$o.Guid] | Where-Object { $_.User -eq $p.DisplayName }) { throw "Fuer '$User' ist bereits ein Eintrag vorhanden. Verwenden Sie Set-MailboxFolderPermission." }
    $e = [ordered]@{ Identity = $Identity; FolderName = (($Identity -split '\\')[-1]); User = $p.DisplayName; AccessRights = $AccessRights; SharingPermissionFlags = $SharingPermissionFlags }
    [void]$script:Store.FolderPerm[$o.Guid].Add($e)
    [pscustomobject]$e
}

function Set-MailboxFolderPermission {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$User,
        [Parameter(Mandatory = $true)][ValidateSet('None', 'Owner', 'PublishingEditor', 'Editor', 'PublishingAuthor', 'Author', 'NonEditingAuthor', 'Reviewer', 'Contributor', 'AvailabilityOnly', 'LimitedDetails')][string[]]$AccessRights,
        [ValidateSet('None', 'Delegate', 'CanViewPrivateItems')][string]$SharingPermissionFlags
    )
    Assert-MockConnected
    $box = ($Identity -split ':')[0]
    $o = Find-Mock Mailbox $box -Single
    $hit = $script:Store.FolderPerm[$o.Guid] | Where-Object { $_.User -eq $User } | Select-Object -First 1
    if (-not $hit) { $p = Resolve-MockPrincipal $User; $hit = $script:Store.FolderPerm[$o.Guid] | Where-Object { $_.User -eq $p.DisplayName } | Select-Object -First 1 }
    if (-not $hit) { throw "Fuer '$User' ist kein Eintrag vorhanden." }
    $hit.AccessRights = $AccessRights
    if ($PSBoundParameters.ContainsKey('SharingPermissionFlags')) { $hit.SharingPermissionFlags = $SharingPermissionFlags }
}

function Remove-MailboxFolderPermission {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(Mandatory = $true)][string]$User
    )
    Assert-MockConnected
    $box = ($Identity -split ':')[0]
    $o = Find-Mock Mailbox $box -Single
    $hit = $script:Store.FolderPerm[$o.Guid] | Where-Object { $_.User -eq $User } | Select-Object -First 1
    if (-not $hit -or $User -in 'Standard', 'Default', 'Anonym', 'Anonymous') { throw "Der Eintrag '$User' kann nicht entfernt werden." }
    $script:Store.FolderPerm[$o.Guid].Remove($hit)
}

function Get-InboxRule {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true)][string]$Mailbox, [Parameter(Position = 0)][string]$Identity, [switch]$IncludeHidden)
    Assert-MockConnected
    $o = Find-Mock Mailbox $Mailbox -Single
    $script:Store.InboxRules[$o.Guid] | Where-Object { -not $Identity -or $_.Identity -eq $Identity -or $_.Name -eq $Identity } | ForEach-Object { [pscustomobject]$_ }
}

function Find-MockInboxRule {
    param([string]$Mailbox, [string]$Identity)
    if (-not $Mailbox) { $Mailbox = ($Identity -split '\\')[0] }
    $o = Find-Mock Mailbox $Mailbox -Single
    $hit = $script:Store.InboxRules[$o.Guid] | Where-Object { $_.Identity -eq $Identity -or $_.Name -eq $Identity } | Select-Object -First 1
    if (-not $hit) { throw "Die Posteingangsregel '$Identity' wurde nicht gefunden." }
    return @{ Rule = $hit; Box = $o }
}

function Enable-InboxRule {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity, [string]$Mailbox)
    Assert-MockConnected
    (Find-MockInboxRule $Mailbox $Identity).Rule.Enabled = $true
}

function Disable-InboxRule {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity, [string]$Mailbox)
    Assert-MockConnected
    (Find-MockInboxRule $Mailbox $Identity).Rule.Enabled = $false
}

function Remove-InboxRule {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity, [string]$Mailbox)
    Assert-MockConnected
    $r = Find-MockInboxRule $Mailbox $Identity
    $script:Store.InboxRules[$r.Box.Guid].Remove($r.Rule)
}
#endregion

#region Empfaenger und Benutzer
function Get-EXORecipient {
    [CmdletBinding(DefaultParameterSetName = 'Identity')]
    param(
        [Parameter(ParameterSetName = 'Identity', Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [Parameter(ParameterSetName = 'Anr')][string]$Anr,
        [string]$Filter,
        [string[]]$RecipientTypeDetails,
        [string[]]$Properties,
        [string]$ResultSize = '1000'
    )
    Assert-MockConnected
    $all = foreach ($c in 'Mailbox', 'MailUser', 'Contact', 'Group', 'Dynamic', 'Unified') { Find-Mock $c $Identity $RecipientTypeDetails }
    if ($Identity -and -not @($all).Count) { throw "Der Empfaenger '$Identity' wurde nicht gefunden." }
    Select-MockResult @($all) $Anr $ResultSize $Filter
}

function Get-Recipient {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$Anr, [string]$Filter, [string[]]$RecipientTypeDetails, [string]$ResultSize = '1000')
    Get-EXORecipient @PSBoundParameters
}

function Get-User {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$Anr, [string]$Filter, [string]$ResultSize = '1000')
    Assert-MockConnected
    $boxes = @(Find-Mock Mailbox $Identity -Strict)
    $out = foreach ($b in $boxes) {
        $u = $script:Store.User[$b.Guid]
        $o = [ordered]@{ Identity = $b.Name; Name = $b.Name; DisplayName = $b.DisplayName; UserPrincipalName = $b.UserPrincipalName; RecipientType = 'UserMailbox'; RecipientTypeDetails = $b.RecipientTypeDetails; Guid = $b.Guid; ExternalDirectoryObjectId = $b.ExternalDirectoryObjectId; WindowsEmailAddress = $b.PrimarySmtpAddress; AccountDisabled = $b.AccountDisabled; IsDirSynced = $b.IsDirSynced; WhenCreated = $b.WhenCreated }
        foreach ($k in $u.Keys) { $o[$k] = $u[$k] }
        [pscustomobject]$o
    }
    Select-MockResult @($out) $Anr $ResultSize $Filter
}

function Set-User {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DisplayName,
        [string]$FirstName,
        [string]$LastName,
        [string]$Title,
        [string]$Department,
        [string]$Company,
        [string]$Office,
        [string]$Phone,
        [string]$MobilePhone,
        [string]$StreetAddress,
        [string]$PostalCode,
        [string]$City,
        [string]$CountryOrRegion,
        [string]$Manager,
        [string]$Notes
    )
    Assert-MockConnected
    $b = Find-Mock Mailbox $Identity -Single
    if ($b.IsDirSynced) { throw 'Das Objekt wird aus dem lokalen Active Directory synchronisiert und kann hier nicht geaendert werden.' }
    if ($PSBoundParameters.ContainsKey('DisplayName')) { $b.DisplayName = $DisplayName }
    if ($PSBoundParameters.ContainsKey('Office')) { $b.Office = $Office }
    Update-MockObject $script:Store.User[$b.Guid] $PSBoundParameters @('DisplayName')
}
#endregion

#region E-Mail-Benutzer und Kontakte
function Get-MailUser {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$Anr, [string]$Filter, [string]$ResultSize = '1000')
    Assert-MockConnected
    Select-MockResult (Find-Mock MailUser $Identity -Strict) $Anr $ResultSize $Filter
}

function New-MailUser {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [Parameter(Mandatory = $true)][string]$ExternalEmailAddress,
        [Parameter(Mandatory = $true)][string]$MicrosoftOnlineServicesID,
        [Parameter(Mandatory = $true)][securestring]$Password,
        [string]$DisplayName,
        [string]$Alias,
        [string]$FirstName,
        [string]$LastName,
        [string]$PrimarySmtpAddress
    )
    Assert-MockConnected
    if (-not $Alias) { $Alias = ($MicrosoftOnlineServicesID -split '@')[0] }
    $o = New-MockRecipient @{ Name = $Name; DisplayName = $DisplayName; Alias = $Alias; RecipientType = 'MailUser'; RecipientTypeDetails = 'MailUser'; PrimarySmtpAddress = $(if ($PrimarySmtpAddress) { $PrimarySmtpAddress } else { $MicrosoftOnlineServicesID }); UserPrincipalName = $MicrosoftOnlineServicesID; MicrosoftOnlineServicesID = $MicrosoftOnlineServicesID; ExternalEmailAddress = "SMTP:$($ExternalEmailAddress -replace '^smtp:', '')"; GrantSendOnBehalfTo = @(); AcceptMessagesOnlyFrom = @(); RequireSenderAuthenticationEnabled = $false; UsageLocation = $null; WhenCreated = Get-Date }
    [void]$script:Store.MailUser.Add($o)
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
        [string]$MicrosoftOnlineServicesID,
        [bool]$HiddenFromAddressListsEnabled,
        [bool]$RequireSenderAuthenticationEnabled,
        [object[]]$AcceptMessagesOnlyFrom,
        [object[]]$GrantSendOnBehalfTo,
        [string]$CustomAttribute1,
        [string]$CustomAttribute2,
        [string]$CustomAttribute3
    )
    Assert-MockConnected
    Update-MockObject (Find-Mock MailUser $Identity -Single) $PSBoundParameters
}

function Remove-MailUser {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity)
    Assert-MockConnected
    $script:Store.MailUser.Remove((Find-Mock MailUser $Identity -Single))
}

function Get-MailContact {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$Anr, [string]$Filter, [string]$ResultSize = '1000')
    Assert-MockConnected
    Select-MockResult (Find-Mock Contact $Identity -Strict) $Anr $ResultSize $Filter
}

function New-MailContact {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [Parameter(Mandatory = $true)][string]$ExternalEmailAddress,
        [string]$DisplayName,
        [string]$Alias,
        [string]$FirstName,
        [string]$LastName
    )
    Assert-MockConnected
    if (-not $Alias) { $Alias = ($Name -replace '[^A-Za-z0-9]', '').ToLower() }
    $addr = $ExternalEmailAddress -replace '^smtp:', ''
    $o = New-MockRecipient @{ Name = $Name; DisplayName = $DisplayName; Alias = $Alias; RecipientType = 'MailContact'; RecipientTypeDetails = 'MailContact'; ExternalEmailAddress = "SMTP:$addr"; PrimarySmtpAddress = $addr; EmailAddresses = @("SMTP:$addr"); UsePreferMessageFormat = $false; MessageBodyFormat = 'TextAndHtml'; WhenCreated = Get-Date }
    [void]$script:Store.Contact.Add($o)
    $o
}

function Set-MailContact {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DisplayName,
        [string]$Name,
        [string]$Alias,
        [string]$ExternalEmailAddress,
        [bool]$HiddenFromAddressListsEnabled,
        [bool]$UsePreferMessageFormat,
        [ValidateSet('Text', 'Html', 'TextAndHtml')][string]$MessageBodyFormat,
        [string]$CustomAttribute1,
        [string]$CustomAttribute2
    )
    Assert-MockConnected
    $o = Find-Mock Contact $Identity -Single
    Update-MockObject $o $PSBoundParameters
    if ($PSBoundParameters.ContainsKey('ExternalEmailAddress')) { $a = $ExternalEmailAddress -replace '^smtp:', ''; $o.PrimarySmtpAddress = $a; $o.EmailAddresses = @("SMTP:$a") }
}

function Remove-MailContact {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity)
    Assert-MockConnected
    $script:Store.Contact.Remove((Find-Mock Contact $Identity -Single))
}
#endregion

#region Verteilergruppen
function Get-DistributionGroup {
    [CmdletBinding()]
    param(
        [Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$Anr,
        [string]$Filter,
        [ValidateSet('MailUniversalDistributionGroup', 'MailUniversalSecurityGroup', 'MailNonUniversalGroup', 'RoomList')][string[]]$RecipientTypeDetails,
        [string]$ResultSize = '1000'
    )
    Assert-MockConnected
    Select-MockResult (Find-Mock Group $Identity $RecipientTypeDetails -Strict) $Anr $ResultSize $Filter
}

function New-DistributionGroup {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [string]$DisplayName,
        [string]$Alias,
        [string]$PrimarySmtpAddress,
        [ValidateSet('Distribution', 'Security')][string]$Type = 'Distribution',
        [switch]$RoomList,
        [object[]]$ManagedBy,
        [object[]]$Members,
        [ValidateSet('Open', 'Closed', 'ApprovalRequired')][string]$MemberJoinRestriction = 'Closed',
        [ValidateSet('Open', 'Closed')][string]$MemberDepartRestriction = 'Closed',
        [bool]$RequireSenderAuthenticationEnabled = $true,
        [string]$Notes
    )
    Assert-MockConnected
    if (-not $Alias) { $Alias = ($Name -replace '[^A-Za-z0-9-]', '').ToLower() }
    $rtd = if ($RoomList) { 'RoomList' } elseif ($Type -eq 'Security') { 'MailUniversalSecurityGroup' } else { 'MailUniversalDistributionGroup' }
    $o = New-MockRecipient @{ Name = $Name; DisplayName = $DisplayName; Alias = $Alias; RecipientType = $rtd; RecipientTypeDetails = $rtd; PrimarySmtpAddress = $(if ($PrimarySmtpAddress) { $PrimarySmtpAddress } else { "$Alias@$script:Tenant" }); GroupType = $(if ($Type -eq 'Security') { 'Universal, SecurityEnabled' } else { 'Universal' }); ManagedBy = @($(if ($ManagedBy) { $ManagedBy } else { $script:Connected.UserPrincipalName })); MemberJoinRestriction = $MemberJoinRestriction; MemberDepartRestriction = $MemberDepartRestriction; RequireSenderAuthenticationEnabled = $RequireSenderAuthenticationEnabled; HiddenGroupMembershipEnabled = $false; AcceptMessagesOnlyFromSendersOrMembers = @(); ModerationEnabled = $false; Notes = $Notes; Members = @(); WhenCreated = Get-Date }
    $o.Members = @($Members | Where-Object { $_ } | ForEach-Object { (Resolve-MockPrincipal $_).Guid })
    [void]$script:Store.Group.Add($o)
    $o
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
        [object[]]$ManagedBy,
        [ValidateSet('Open', 'Closed', 'ApprovalRequired')][string]$MemberJoinRestriction,
        [ValidateSet('Open', 'Closed')][string]$MemberDepartRestriction,
        [bool]$RequireSenderAuthenticationEnabled,
        [bool]$HiddenFromAddressListsEnabled,
        [object[]]$AcceptMessagesOnlyFromSendersOrMembers,
        [object[]]$GrantSendOnBehalfTo,
        [bool]$ModerationEnabled,
        [object[]]$ModeratedBy,
        [string]$Notes,
        [string]$CustomAttribute1,
        [switch]$BypassSecurityGroupManagerCheck
    )
    Assert-MockConnected
    Update-MockObject (Find-Mock Group $Identity -Single) $PSBoundParameters @('BypassSecurityGroupManagerCheck')
}

function Remove-DistributionGroup {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity, [switch]$BypassSecurityGroupManagerCheck)
    Assert-MockConnected
    $script:Store.Group.Remove((Find-Mock Group $Identity -Single))
}

function Get-MockMembers {
    param($Guids)
    foreach ($id in @($Guids)) {
        foreach ($c in 'Mailbox', 'MailUser', 'Contact', 'Group', 'Dynamic', 'Unified') {
            $m = $script:Store[$c] | Where-Object { $_.Guid -eq $id } | Select-Object -First 1
            if ($m) { [pscustomobject]@{ Name = $m.Name; DisplayName = $m.DisplayName; Alias = $m.Alias; PrimarySmtpAddress = $m.PrimarySmtpAddress; RecipientType = $m.RecipientType; RecipientTypeDetails = $m.RecipientTypeDetails; Guid = $m.Guid; ExternalDirectoryObjectId = $m.ExternalDirectoryObjectId }; break }
        }
    }
}

function Get-DistributionGroupMember {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$ResultSize = '1000')
    Assert-MockConnected
    Get-MockMembers (Find-Mock Group $Identity -Single).Members
}

function Add-DistributionGroupMember {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity, [Parameter(Mandatory = $true)][string]$Member, [switch]$BypassSecurityGroupManagerCheck)
    Assert-MockConnected
    $g = Find-Mock Group $Identity -Single
    $m = Resolve-MockPrincipal $Member
    if ($g.Members -contains $m.Guid) { throw "Der Empfaenger '$Member' ist bereits Mitglied der Gruppe." }
    $g.Members = @($g.Members) + $m.Guid
}

function Remove-DistributionGroupMember {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity, [Parameter(Mandatory = $true)][string]$Member, [switch]$BypassSecurityGroupManagerCheck)
    Assert-MockConnected
    $g = Find-Mock Group $Identity -Single
    $m = Resolve-MockPrincipal $Member
    if ($g.Members -notcontains $m.Guid) { throw "Der Empfaenger '$Member' ist kein Mitglied der Gruppe." }
    $g.Members = @($g.Members | Where-Object { $_ -ne $m.Guid })
}

function Update-DistributionGroupMember {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity, [object[]]$Members, [switch]$BypassSecurityGroupManagerCheck)
    Assert-MockConnected
    $g = Find-Mock Group $Identity -Single
    $g.Members = @($Members | Where-Object { $_ } | ForEach-Object { (Resolve-MockPrincipal $_).Guid })
}

function Get-DynamicDistributionGroup {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$Anr, [string]$Filter, [string]$ResultSize = '1000')
    Assert-MockConnected
    Select-MockResult (Find-Mock Dynamic $Identity -Strict) $Anr $ResultSize $Filter
}

function New-DynamicDistributionGroup {
    [CmdletBinding(DefaultParameterSetName = 'PrecannedFilter', SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [string]$DisplayName,
        [string]$Alias,
        [string]$PrimarySmtpAddress,
        [Parameter(ParameterSetName = 'CustomFilter', Mandatory = $true)][string]$RecipientFilter,
        [Parameter(ParameterSetName = 'PrecannedFilter', Mandatory = $true)][ValidateSet('None', 'MailboxUsers', 'Resources', 'MailContacts', 'MailGroups', 'MailUsers', 'AllRecipients')][string[]]$IncludedRecipients,
        [Parameter(ParameterSetName = 'PrecannedFilter')][string[]]$ConditionalDepartment,
        [Parameter(ParameterSetName = 'PrecannedFilter')][string[]]$ConditionalCompany,
        [Parameter(ParameterSetName = 'PrecannedFilter')][string[]]$ConditionalStateOrProvince
    )
    Assert-MockConnected
    if (-not $Alias) { $Alias = ($Name -replace '[^A-Za-z0-9-]', '').ToLower() }
    $filter = if ($RecipientFilter) { $RecipientFilter } else { "((RecipientType -eq '$($IncludedRecipients -join ',')')" + $(if ($ConditionalDepartment) { " -and (Department -eq '$($ConditionalDepartment -join ',')')" }) + ')' }
    $o = New-MockRecipient @{ Name = $Name; DisplayName = $DisplayName; Alias = $Alias; RecipientType = 'DynamicDistributionGroup'; RecipientTypeDetails = 'DynamicDistributionGroup'; PrimarySmtpAddress = $(if ($PrimarySmtpAddress) { $PrimarySmtpAddress } else { "$Alias@$script:Tenant" }); RecipientFilter = $filter; IncludedRecipients = ($IncludedRecipients -join ', '); ManagedBy = @(); Notes = $null; RequireSenderAuthenticationEnabled = $true; WhenCreated = Get-Date }
    [void]$script:Store.Dynamic.Add($o)
    $o
}

function Set-DynamicDistributionGroup {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DisplayName,
        [string]$Name,
        [string]$Alias,
        [string]$PrimarySmtpAddress,
        [string]$RecipientFilter,
        [string]$ManagedBy,
        [bool]$RequireSenderAuthenticationEnabled,
        [bool]$HiddenFromAddressListsEnabled,
        [string]$Notes
    )
    Assert-MockConnected
    Update-MockObject (Find-Mock Dynamic $Identity -Single) $PSBoundParameters
}

function Remove-DynamicDistributionGroup {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity)
    Assert-MockConnected
    $script:Store.Dynamic.Remove((Find-Mock Dynamic $Identity -Single))
}

function Get-DynamicDistributionGroupMember {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$ResultSize = '1000')
    Assert-MockConnected
    $g = Find-Mock Dynamic $Identity -Single
    $boxes = @($script:Store.Mailbox | Where-Object { $_.RecipientTypeDetails -eq 'UserMailbox' })
    if ($g.RecipientFilter -match "Office -eq '([^']+)'") { $office = $Matches[1]; $boxes = @($boxes | Where-Object { $_.Office -eq $office }) }
    Get-MockMembers ($boxes | ForEach-Object { $_.Guid })
}
#endregion

#region Microsoft 365-Gruppen
function Get-UnifiedGroup {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity, [string]$Anr, [string]$Filter, [switch]$IncludeAllProperties, [string]$ResultSize = '1000')
    Assert-MockConnected
    Select-MockResult (Find-Mock Unified $Identity -Strict) $Anr $ResultSize $Filter | ForEach-Object {
        $_.GroupMemberCount = @($_.Members).Count
        $_ | Select-Object -Property * -ExcludeProperty Members, Owners, Subscribers
    }
}

function New-UnifiedGroup {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true)][string]$DisplayName,
        [string]$Alias,
        [string]$PrimarySmtpAddress,
        [ValidateSet('Public', 'Private')][string]$AccessType = 'Public',
        [string]$Owner,
        [string[]]$Members,
        [string]$Notes,
        [string]$Language,
        [switch]$AutoSubscribeNewMembers,
        [bool]$HiddenGroupMembershipEnabled,
        [bool]$RequireSenderAuthenticationEnabled = $true
    )
    Assert-MockConnected
    if (-not $Alias) { $Alias = ($DisplayName -replace '[^A-Za-z0-9-]', '').ToLower() }
    $o = New-MockRecipient @{ Name = "$Alias`_$([guid]::NewGuid().ToString('N').Substring(0,8))"; DisplayName = $DisplayName; Alias = $Alias; RecipientType = 'MailUniversalDistributionGroup'; RecipientTypeDetails = 'GroupMailbox'; PrimarySmtpAddress = $(if ($PrimarySmtpAddress) { $PrimarySmtpAddress } else { "$Alias@$script:Tenant" }); AccessType = $AccessType; HiddenFromExchangeClientsEnabled = $false; AutoSubscribeNewMembers = [bool]$AutoSubscribeNewMembers; AlwaysSubscribeMembersToCalendarEvents = $false; RequireSenderAuthenticationEnabled = $RequireSenderAuthenticationEnabled; Language = $(if ($Language) { $Language } else { 'de-DE' }); Notes = $Notes; SharePointSiteUrl = $null; GroupMemberCount = 0; GroupExternalMemberCount = 0; ManagedBy = @(); Owners = @(); Members = @(); Subscribers = @(); WhenCreated = Get-Date }
    $ownerObj = Resolve-MockPrincipal $(if ($Owner) { $Owner } else { $script:Connected.UserPrincipalName })
    $o.Owners = @($ownerObj.Guid); $o.ManagedBy = @($ownerObj.Name)
    $o.Members = @(@($ownerObj.Guid) + @($Members | Where-Object { $_ } | ForEach-Object { (Resolve-MockPrincipal $_).Guid }) | Select-Object -Unique)
    [void]$script:Store.Unified.Add($o)
    $o | Select-Object -Property * -ExcludeProperty Members, Owners, Subscribers
}

function Set-UnifiedGroup {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity,
        [string]$DisplayName,
        [string]$Alias,
        [string]$PrimarySmtpAddress,
        [object[]]$EmailAddresses,
        [ValidateSet('Public', 'Private')][string]$AccessType,
        [bool]$HiddenFromAddressListsEnabled,
        [bool]$HiddenFromExchangeClientsEnabled,
        [bool]$RequireSenderAuthenticationEnabled,
        [switch]$AutoSubscribeNewMembers,
        [bool]$AlwaysSubscribeMembersToCalendarEvents,
        [object[]]$AcceptMessagesOnlyFromSendersOrMembers,
        [object[]]$GrantSendOnBehalfTo,
        [string]$Language,
        [string]$Notes,
        [string]$CustomAttribute1
    )
    Assert-MockConnected
    Update-MockObject (Find-Mock Unified $Identity -Single) $PSBoundParameters
}

function Remove-UnifiedGroup {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0, ValueFromPipeline = $true)][string]$Identity)
    Assert-MockConnected
    $script:Store.Unified.Remove((Find-Mock Unified $Identity -Single))
}

function Get-UnifiedGroupLinks {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(Mandatory = $true)][ValidateSet('Members', 'Owners', 'Subscribers', 'Aggregators', 'EventSubscribers')][string]$LinkType,
        [string]$ResultSize = '1000'
    )
    Assert-MockConnected
    $g = Find-Mock Unified $Identity -Single
    $ids = switch ($LinkType) { 'Members' { $g.Members } 'Owners' { $g.Owners } 'Subscribers' { $g.Subscribers } default { @() } }
    Get-MockMembers $ids
}

function Add-UnifiedGroupLinks {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(Mandatory = $true)][ValidateSet('Members', 'Owners', 'Subscribers')][string]$LinkType,
        [Parameter(Mandatory = $true)][string[]]$Links
    )
    Assert-MockConnected
    $g = Find-Mock Unified $Identity -Single
    foreach ($l in $Links) {
        $m = Resolve-MockPrincipal $l
        if ($LinkType -eq 'Owners' -and $g.Members -notcontains $m.Guid) { throw "'$l' muss zuerst Mitglied der Gruppe sein, bevor er als Besitzer hinzugefuegt werden kann." }
        $g.$LinkType = @(@($g.$LinkType) + $m.Guid | Select-Object -Unique)
    }
}

function Remove-UnifiedGroupLinks {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [Parameter(Mandatory = $true)][ValidateSet('Members', 'Owners', 'Subscribers')][string]$LinkType,
        [Parameter(Mandatory = $true)][string[]]$Links
    )
    Assert-MockConnected
    $g = Find-Mock Unified $Identity -Single
    foreach ($l in $Links) {
        $m = Resolve-MockPrincipal $l
        if ($LinkType -eq 'Members' -and $g.Owners -contains $m.Guid) { throw "'$l' ist Besitzer der Gruppe. Entfernen Sie zuerst den Besitzer-Link." }
        if ($LinkType -eq 'Owners' -and @($g.Owners).Count -le 1) { throw 'Eine Gruppe muss mindestens einen Besitzer haben.' }
        $g.$LinkType = @($g.$LinkType | Where-Object { $_ -ne $m.Guid })
    }
}
#endregion

#region Organisation und Nachrichtenfluss
function Get-AcceptedDomain {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity)
    Assert-MockConnected
    Find-Mock Domain $Identity -Strict
}

function Set-AcceptedDomain {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [ValidateSet('Authoritative', 'InternalRelay', 'ExternalRelay')][string]$DomainType,
        [bool]$MatchSubDomains,
        [bool]$SendingFromDomainDisabled
    )
    Assert-MockConnected
    Update-MockObject (Find-Mock Domain $Identity -Single) $PSBoundParameters
}

function Get-OrganizationConfig {
    [CmdletBinding()]
    param()
    Assert-MockConnected
    [pscustomobject]@{ Name = $script:Initial; DisplayName = 'Contoso GmbH'; Identity = $script:Initial; IsDehydrated = $false; AuditDisabled = $false; OAuth2ClientProfileEnabled = $true; SmtpActiveSyncEnabled = $false; DefaultPublicFolderMailbox = $null; MailTipsAllTipsEnabled = $true; FocusedInboxOn = $true; AutoExpandingArchiveEnabled = $false; DistributionGroupNamingPolicy = $null; ConnectorsEnabled = $true; CustomerLockboxEnabled = $false; EwsEnabled = $null; DirectReportsGroupAutoCreationEnabled = $false; WhenCreated = (Get-Date).AddYears(-4) }
}

function Get-TransportRule {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity, [ValidateSet('Enabled', 'Disabled')][string]$State, [string]$ResultSize = '1000')
    Assert-MockConnected
    Find-Mock Rule $Identity -Strict | Where-Object { -not $State -or $_.State -eq $State } | Sort-Object Priority
}

function New-TransportRule {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Name,
        [string]$Comments,
        [int]$Priority,
        [ValidateSet('Audit', 'AuditAndNotify', 'Enforce')][string]$Mode = 'Enforce',
        [bool]$Enabled = $true,
        [ValidateSet('InOrganization', 'NotInOrganization')][string]$FromScope,
        [ValidateSet('InOrganization', 'NotInOrganization', 'ExternalPartner', 'InOrganizationOrExternalPartner')][string]$SentToScope,
        [string[]]$SubjectContainsWords,
        [string[]]$From,
        [string[]]$SentTo,
        [string]$PrependSubject,
        [string]$SetSCL,
        [string]$ApplyHtmlDisclaimerText,
        [ValidateSet('Append', 'Prepend')][string]$ApplyHtmlDisclaimerLocation,
        [ValidateSet('Wrap', 'Ignore', 'Reject')][string]$ApplyHtmlDisclaimerFallbackAction,
        [string]$RejectMessageReasonText,
        [switch]$DeleteMessage,
        [switch]$StopRuleProcessing
    )
    Assert-MockConnected
    $prio = if ($PSBoundParameters.ContainsKey('Priority')) { $Priority } else { $script:Store.Rule.Count }
    $o = [pscustomobject]@{ Guid = [guid]::NewGuid(); Identity = $Name; Name = $Name; State = $(if ($Enabled) { 'Enabled' } else { 'Disabled' }); Mode = $Mode; Priority = $prio; Comments = $Comments; Description = 'Neue Regel'; FromScope = $FromScope; SentToScope = $SentToScope; SubjectContainsWords = @($SubjectContainsWords); PrependSubject = $PrependSubject; ApplyHtmlDisclaimerText = $ApplyHtmlDisclaimerText; ApplyHtmlDisclaimerLocation = $ApplyHtmlDisclaimerLocation; SetSCL = $SetSCL; WhenChanged = Get-Date }
    [void]$script:Store.Rule.Add($o)
    $o
}

function Set-TransportRule {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true, Position = 0)][string]$Identity,
        [string]$Name,
        [string]$Comments,
        [int]$Priority,
        [ValidateSet('Audit', 'AuditAndNotify', 'Enforce')][string]$Mode,
        [ValidateSet('InOrganization', 'NotInOrganization')][string]$FromScope,
        [ValidateSet('InOrganization', 'NotInOrganization', 'ExternalPartner', 'InOrganizationOrExternalPartner')][string]$SentToScope,
        [string[]]$SubjectContainsWords,
        [string]$PrependSubject,
        [string]$ApplyHtmlDisclaimerText,
        [ValidateSet('Append', 'Prepend')][string]$ApplyHtmlDisclaimerLocation
    )
    Assert-MockConnected
    Update-MockObject (Find-Mock Rule $Identity -Single) $PSBoundParameters
}

function Enable-TransportRule {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity, [ValidateSet('Audit', 'AuditAndNotify', 'Enforce')][string]$Mode)
    Assert-MockConnected
    $r = Find-Mock Rule $Identity -Single; $r.State = 'Enabled'; if ($Mode) { $r.Mode = $Mode }
}

function Disable-TransportRule {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity)
    Assert-MockConnected
    (Find-Mock Rule $Identity -Single).State = 'Disabled'
}

function Remove-TransportRule {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity)
    Assert-MockConnected
    $script:Store.Rule.Remove((Find-Mock Rule $Identity -Single))
}

function Get-RetentionPolicy {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity)
    Assert-MockConnected
    Find-Mock Retention $Identity -Strict
}

function Get-RetentionPolicyTag {
    [CmdletBinding()]
    param([Parameter(Position = 0, ValueFromPipeline = $true)][string]$Identity)
    Assert-MockConnected
    Find-Mock RetentionTag $Identity -Strict
}

function Get-MessageTraceV2 {
    [CmdletBinding()]
    param(
        [string[]]$SenderAddress,
        [string[]]$RecipientAddress,
        [datetime]$StartDate,
        [datetime]$EndDate,
        [ValidateSet('None', 'GettingStatus', 'Failed', 'Pending', 'Delivered', 'Expanded', 'Quarantined', 'FilteredAsSpam')][string[]]$Status,
        [string]$Subject,
        [ValidateSet('Contains', 'StartsWith', 'EndsWith')][string]$SubjectFilterType,
        [string]$MessageId,
        [string]$FromIP,
        [int]$ResultSize = 1000
    )
    Assert-MockConnected
    $r = @($script:Store.Trace)
    if ($SenderAddress) { $r = @($r | Where-Object { $s = $_.SenderAddress; @($SenderAddress | Where-Object { $s -like $_ }).Count }) }
    if ($RecipientAddress) { $r = @($r | Where-Object { $s = $_.RecipientAddress; @($RecipientAddress | Where-Object { $s -like $_ }).Count }) }
    if ($PSBoundParameters.ContainsKey('StartDate')) { $r = @($r | Where-Object { $_.Received -ge $StartDate }) }
    if ($PSBoundParameters.ContainsKey('EndDate')) { $r = @($r | Where-Object { $_.Received -le $EndDate }) }
    if ($Status) { $r = @($r | Where-Object { $Status -contains $_.Status }) }
    if ($Subject) { $r = @($r | Where-Object { $_.Subject -like "*$Subject*" }) }
    if ($MessageId) { $r = @($r | Where-Object { $_.MessageId -eq $MessageId }) }
    $r | Sort-Object Received -Descending | Select-Object -First $ResultSize
}

function Get-MessageTraceDetailV2 {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true)][string]$MessageTraceId, [Parameter(Mandatory = $true)][string]$RecipientAddress)
    Assert-MockConnected
    $m = $script:Store.Trace | Where-Object { "$($_.MessageTraceId)" -eq $MessageTraceId } | Select-Object -First 1
    if (-not $m) { throw 'Die Nachricht wurde nicht gefunden.' }
    $t = $m.Received
    [pscustomobject]@{ Date = $t; Event = 'Receive'; Action = $null; Detail = "Die Nachricht wurde von $($m.FromIP) empfangen."; MessageTraceId = $m.MessageTraceId }
    [pscustomobject]@{ Date = $t.AddSeconds(2); Event = 'Spam Diagnostics'; Action = $null; Detail = 'SCL: 1'; MessageTraceId = $m.MessageTraceId }
    switch ($m.Status) {
        'Delivered' { [pscustomobject]@{ Date = $t.AddSeconds(4); Event = 'Deliver'; Action = $null; Detail = 'Die Nachricht wurde erfolgreich an das Postfach zugestellt.'; MessageTraceId = $m.MessageTraceId } }
        'Failed' { [pscustomobject]@{ Date = $t.AddSeconds(5); Event = 'Fail'; Action = $null; Detail = '550 5.1.10 RESOLVER.ADR.RecipientNotFound; Recipient not found by SMTP address lookup'; MessageTraceId = $m.MessageTraceId } }
        'Quarantined' { [pscustomobject]@{ Date = $t.AddSeconds(3); Event = 'Quarantine'; Action = 'MoveToQuarantine'; Detail = 'Die Nachricht wurde als Phishing erkannt und in Quarantaene verschoben.'; MessageTraceId = $m.MessageTraceId } }
        default { [pscustomobject]@{ Date = $t.AddSeconds(5); Event = 'Defer'; Action = $null; Detail = '451 4.4.0 Temporary server error. Please try again later.'; MessageTraceId = $m.MessageTraceId } }
    }
}

function Get-QuarantineMessage {
    [CmdletBinding()]
    param(
        [Parameter(Position = 0)][string]$Identity,
        [string[]]$RecipientAddress,
        [string[]]$SenderAddress,
        [ValidateSet('Spam', 'HighConfSpam', 'Phish', 'HighConfPhish', 'Malware', 'TransportRule', 'Bulk')][string[]]$QuarantineTypes,
        [ValidateSet('NotReleased', 'Released', 'Denied', 'Requested')][string[]]$ReleaseStatus,
        [int]$PageSize = 100
    )
    Assert-MockConnected
    $r = @($script:Store.Quarantine)
    if ($Identity) { $r = @($r | Where-Object { $_.Identity -eq $Identity }) }
    if ($QuarantineTypes) { $r = @($r | Where-Object { $QuarantineTypes -contains $_.QuarantineTypes }) }
    if ($ReleaseStatus) { $r = @($r | Where-Object { $ReleaseStatus -contains $_.ReleaseStatus }) }
    if ($RecipientAddress) { $r = @($r | Where-Object { @($_.RecipientAddress | Where-Object { $RecipientAddress -contains $_ }).Count }) }
    if ($SenderAddress) { $r = @($r | Where-Object { $SenderAddress -contains $_.SenderAddress }) }
    $r | Sort-Object ReceivedTime -Descending | Select-Object -First $PageSize
}

function Release-QuarantineMessage {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity, [switch]$ReleaseToAll, [string[]]$User, [switch]$AllowSender, [switch]$ReportFalsePositive)
    Assert-MockConnected
    $q = $script:Store.Quarantine | Where-Object { $_.Identity -eq $Identity } | Select-Object -First 1
    if (-not $q) { throw 'Die Nachricht wurde in der Quarantaene nicht gefunden.' }
    $q.ReleaseStatus = 'Released'
}

function Delete-QuarantineMessage {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory = $true, Position = 0)][string]$Identity)
    Assert-MockConnected
    $q = $script:Store.Quarantine | Where-Object { $_.Identity -eq $Identity } | Select-Object -First 1
    if (-not $q) { throw 'Die Nachricht wurde in der Quarantaene nicht gefunden.' }
    $script:Store.Quarantine.Remove($q)
}
#endregion

Initialize-MockData

Export-ModuleMember -Function @(
    'Connect-ExchangeOnline', 'Disconnect-ExchangeOnline', 'Get-ConnectionInformation',
    'Get-EXOMailbox', 'Get-Mailbox', 'New-Mailbox', 'Set-Mailbox', 'Remove-Mailbox', 'Enable-Mailbox', 'Disable-Mailbox',
    'Get-EXOMailboxStatistics', 'Get-MailboxStatistics', 'Get-EXOMailboxFolderStatistics',
    'Get-EXOMailboxPermission', 'Get-MailboxPermission', 'Add-MailboxPermission', 'Remove-MailboxPermission',
    'Get-EXORecipientPermission', 'Get-RecipientPermission', 'Add-RecipientPermission', 'Remove-RecipientPermission',
    'Get-MailboxAutoReplyConfiguration', 'Set-MailboxAutoReplyConfiguration',
    'Get-EXOCasMailbox', 'Get-CASMailbox', 'Set-CASMailbox',
    'Get-EXOMobileDeviceStatistics', 'Get-MobileDevice', 'Remove-MobileDevice', 'Clear-MobileDevice',
    'Get-CalendarProcessing', 'Set-CalendarProcessing',
    'Get-MailboxFolderPermission', 'Add-MailboxFolderPermission', 'Set-MailboxFolderPermission', 'Remove-MailboxFolderPermission',
    'Get-InboxRule', 'Enable-InboxRule', 'Disable-InboxRule', 'Remove-InboxRule',
    'Get-EXORecipient', 'Get-Recipient', 'Get-User', 'Set-User',
    'Get-MailUser', 'New-MailUser', 'Set-MailUser', 'Remove-MailUser',
    'Get-MailContact', 'New-MailContact', 'Set-MailContact', 'Remove-MailContact',
    'Get-DistributionGroup', 'New-DistributionGroup', 'Set-DistributionGroup', 'Remove-DistributionGroup',
    'Get-DistributionGroupMember', 'Add-DistributionGroupMember', 'Remove-DistributionGroupMember', 'Update-DistributionGroupMember',
    'Get-DynamicDistributionGroup', 'New-DynamicDistributionGroup', 'Set-DynamicDistributionGroup', 'Remove-DynamicDistributionGroup', 'Get-DynamicDistributionGroupMember',
    'Get-UnifiedGroup', 'New-UnifiedGroup', 'Set-UnifiedGroup', 'Remove-UnifiedGroup', 'Get-UnifiedGroupLinks', 'Add-UnifiedGroupLinks', 'Remove-UnifiedGroupLinks',
    'Get-AcceptedDomain', 'Set-AcceptedDomain', 'Get-OrganizationConfig',
    'Get-TransportRule', 'New-TransportRule', 'Set-TransportRule', 'Enable-TransportRule', 'Disable-TransportRule', 'Remove-TransportRule',
    'Get-RetentionPolicy', 'Get-RetentionPolicyTag',
    'Get-MessageTraceV2', 'Get-MessageTraceDetailV2',
    'Get-QuarantineMessage', 'Release-QuarantineMessage', 'Delete-QuarantineMessage'
)
