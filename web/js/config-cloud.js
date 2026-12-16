/*
 * Cloud-Betrieb: Exchange Online (ExchangeOnlineManagement, Connect-ExchangeOnline).
 *
 * Gleiche Struktur wie config.js. Zusaetzliche Schluessel:
 *   listParams    - Parameter fuer die Listenabfrage (z. B. zusaetzliche Properties)
 *   detailParams  - Parameter fuer die Detailabfrage (z. B. PropertySets All)
 *   detail        - eigene Detailansicht ('mailbox')
 *   members       - Art der Mitgliederverwaltung ('dg', 'dynamic', 'unified')
 *   filterProp    - Eigenschaft, nach der die Filter-Schaltflaechen filtern
 *   idProp        - Eigenschaft, die als Identity verwendet wird
 */
(function () {
  'use strict'

  const CFG = window.ERA_CONFIG
  const f = CFG.f

  Object.assign(CFG.recipientTypeLabels, {
    UserMailbox: 'Benutzerpostfach',
    SharedMailbox: 'Freigegebenes Postfach',
    RoomMailbox: 'Raumpostfach',
    EquipmentMailbox: 'Gerätepostfach',
    SchedulingMailbox: 'Planungspostfach',
    DiscoveryMailbox: 'Discovery-Postfach',
    GroupMailbox: 'Microsoft 365-Gruppe',
    DynamicDistributionGroup: 'Dynamische Verteilergruppe',
    GuestMailUser: 'Gast',
    MailUser: 'E-Mail-Benutzer'
  })

  Object.assign(CFG.propertyLabels, {
    ExternalDirectoryObjectId: 'Entra-Objekt-ID',
    IsDirSynced: 'Aus AD synchronisiert',
    ForwardingSmtpAddress: 'Weiterleitung an (extern)',
    ForwardingAddress: 'Weiterleitung an (Empfänger)',
    DeliverToMailboxAndForward: 'Kopie im Postfach behalten',
    LitigationHoldEnabled: 'Beweissicherung (Litigation Hold)',
    RetentionPolicy: 'Aufbewahrungsrichtlinie',
    ProhibitSendQuota: 'Senden verhindern ab',
    ProhibitSendReceiveQuota: 'Senden/Empfangen verhindern ab',
    IssueWarningQuota: 'Warnung ab',
    AccessType: 'Datenschutz',
    SharePointSiteUrl: 'SharePoint-Website',
    GroupMemberCount: 'Mitglieder',
    State: 'Status',
    Mode: 'Modus',
    Comments: 'Kommentar',
    Description: 'Beschreibung',
    InitialDomain: 'Anfangsdomäne',
    MatchSubDomains: 'Unterdomänen einschließen',
    IsDefault: 'Standard',
    RetentionPolicyTagLinks: 'Aufbewahrungstags',
    UsageLocation: 'Nutzungsstandort',
    MicrosoftOnlineServicesID: 'Anmeldename (UPN)',
    AccountDisabled: 'Anmeldung deaktiviert',
    Notes: 'Notizen',
    AutoExpandingArchiveEnabled: 'Automatisch erweiterndes Archiv',
    RetentionHoldEnabled: 'Aufbewahrungssperre',
    SingleItemRecoveryEnabled: 'Wiederherstellung einzelner Elemente',
    RetainDeletedItemsFor: 'Gelöschte Elemente aufbewahren',
    ArchiveStatus: 'Onlinearchiv',
    MailboxPlan: 'Postfachplan',
    GrantSendOnBehalfTo: 'Senden im Auftrag',
    RequireSenderAuthenticationEnabled: 'Nur interne Absender',
    MessageCopyForSentAsEnabled: 'Kopie bei „Senden als“',
    MessageCopyForSendOnBehalfEnabled: 'Kopie bei „Senden im Auftrag“',
    FirstName: 'Vorname',
    LastName: 'Nachname',
    Title: 'Position',
    Company: 'Firma',
    Manager: 'Vorgesetzte(r)',
    StreetAddress: 'Straße',
    PostalCode: 'Postleitzahl',
    CountryOrRegion: 'Land/Region'
  })

  const mailboxTypeChoice = f('__mailboxType', 'Postfachtyp', {
    kind: 'switchChoice',
    choices: [
      { value: '', label: 'Benutzerpostfach' },
      { value: 'Shared', label: 'Freigegebenes Postfach' },
      { value: 'Room', label: 'Raumpostfach' },
      { value: 'Equipment', label: 'Gerätepostfach' }
    ]
  })
  const customAttrFields = [1, 2, 3, 4, 5].map(n => f('CustomAttribute' + n, 'Benutzerdefiniertes Attribut ' + n))

  const types = [
    {
      id: 'mailboxes',
      title: 'Postfächer',
      noun: 'Postfach',
      icon: 'inbox',
      section: 'Empfänger',
      description: 'Benutzer-, freigegebene, Raum- und Gerätepostfächer in Exchange Online.',
      cmdlets: { get: 'Get-EXOMailbox', new: 'New-Mailbox', set: 'Set-Mailbox', remove: 'Remove-Mailbox' },
      listParams: { Properties: ['WhenCreated', 'ArchiveStatus', 'ForwardingSmtpAddress', 'HiddenFromAddressListsEnabled'] },
      detailParams: { PropertySets: ['All'] },
      detail: 'mailbox',
      hasAddresses: true,
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename', avatar: true },
        { prop: 'PrimarySmtpAddress', label: 'E-Mail-Adresse' },
        { prop: 'RecipientTypeDetails', label: 'Typ', format: 'recipientType' },
        { prop: 'ArchiveStatus', label: 'Archiv', format: 'archive' },
        { prop: 'WhenCreated', label: 'Erstellt', format: 'date' }
      ],
      filters: [
        { value: '', label: 'Alle' },
        { value: 'UserMailbox', label: 'Benutzer' },
        { value: 'SharedMailbox', label: 'Freigegeben' },
        { value: 'RoomMailbox', label: 'Räume' },
        { value: 'EquipmentMailbox', label: 'Geräte' }
      ],
      forms: {
        new: {
          title: 'Neues Postfach',
          intro: 'Freigegebene, Raum- und Gerätepostfächer brauchen keine Lizenz. Benutzerpostfächer legen auch das Microsoft 365-Konto an; die Lizenz vergeben Sie anschließend im Microsoft 365 Admin Center.',
          sections: [
            { title: 'Postfach', fields: [mailboxTypeChoice, f('Name', 'Name', { required: true }), f('DisplayName', 'Anzeigename'), f('Alias', 'Alias'), f('PrimarySmtpAddress', 'Primäre E-Mail-Adresse', { kind: 'smtp' })] },
            { title: 'Anmeldung (nur Benutzerpostfach)', fields: [f('MicrosoftOnlineServicesID', 'Anmeldename (UPN)', { kind: 'smtp' }), f('Password', 'Kennwort'), f('ResetPasswordOnNextLogon', 'Kennwort bei nächster Anmeldung ändern'), f('FirstName', 'Vorname'), f('LastName', 'Nachname')] },
            { title: 'Ressource (Raum/Gerät)', fields: [f('ResourceCapacity', 'Kapazität (Personen)')] }
          ]
        },
        set: {
          title: 'Postfach bearbeiten',
          sections: [
            { title: 'Allgemein', fields: [f('DisplayName', 'Anzeigename'), f('Alias', 'Alias'), f('Office', 'Büro'), f('HiddenFromAddressListsEnabled', 'In Adresslisten ausblenden')] },
            { title: 'Zustellung', fields: [f('ForwardingSmtpAddress', 'Weiterleitung an (externe Adresse)', { placeholder: 'smtp:name@domain.de' }), f('ForwardingAddress', 'Weiterleitung an (Empfänger)'), f('DeliverToMailboxAndForward', 'Kopie im Postfach behalten'), f('RequireSenderAuthenticationEnabled', 'Nur authentifizierte Absender'), f('AcceptMessagesOnlyFrom', 'Nachrichten nur annehmen von'), f('RejectMessagesFrom', 'Nachrichten ablehnen von'), f('MaxSendSize', 'Max. Sendegröße', { placeholder: 'z. B. 35MB' }), f('MaxReceiveSize', 'Max. Empfangsgröße', { placeholder: 'z. B. 36MB' }), f('RecipientLimits', 'Max. Empfänger pro Nachricht')] },
            { title: 'Gesendete Elemente (freigegebene Postfächer)', fields: [f('MessageCopyForSentAsEnabled', 'Kopie bei „Senden als“ im Postfach speichern'), f('MessageCopyForSendOnBehalfEnabled', 'Kopie bei „Senden im Auftrag“ im Postfach speichern')] },
            { title: 'Speicherkontingente', collapsed: true, fields: [f('IssueWarningQuota', 'Warnung ab', { placeholder: 'z. B. 98GB' }), f('ProhibitSendQuota', 'Senden verhindern ab', { placeholder: 'z. B. 99GB' }), f('ProhibitSendReceiveQuota', 'Senden/Empfangen verhindern ab', { placeholder: 'z. B. 100GB' })] },
            { title: 'Compliance', collapsed: true, fields: [f('LitigationHoldEnabled', 'Beweissicherung (Litigation Hold)'), f('LitigationHoldDuration', 'Dauer der Beweissicherung (Tage)', { placeholder: 'Unlimited' }), f('RetentionPolicy', 'Aufbewahrungsrichtlinie'), f('SingleItemRecoveryEnabled', 'Wiederherstellung einzelner Elemente'), f('RetainDeletedItemsFor', 'Gelöschte Elemente aufbewahren', { placeholder: '14.00:00:00 bis 30.00:00:00' }), f('AuditEnabled', 'Postfachüberwachung')] },
            { title: 'Benutzerdefinierte Attribute', collapsed: true, fields: customAttrFields }
          ]
        }
      },
      actions: [
        { id: 'convert', label: 'Postfachtyp ändern', icon: 'repeat', cmdlet: 'Set-Mailbox', when: o => ['UserMailbox', 'SharedMailbox', 'RoomMailbox', 'EquipmentMailbox'].includes(o.RecipientTypeDetails), form: { title: 'Postfachtyp ändern', intro: 'Ein Benutzerpostfach, das in ein freigegebenes Postfach umgewandelt wird, braucht danach keine Lizenz mehr (bis 50 GB, ohne Archiv/Hold). Die Anmeldung des Kontos sollte anschließend gesperrt werden.', fields: [f('Type', 'Neuer Typ')] } },
        { id: 'enableArchive', label: 'Onlinearchiv aktivieren', icon: 'archive', cmdlet: 'Enable-Mailbox', fixed: { Archive: true }, when: o => o.ArchiveStatus !== 'Active', confirm: 'Für dieses Postfach wird ein Onlinearchiv angelegt.' },
        { id: 'autoExpand', label: 'Automatisch erweiterndes Archiv', icon: 'maximize-2', cmdlet: 'Set-Mailbox', fixed: { AutoExpandingArchive: true }, when: o => o.ArchiveStatus === 'Active' && !o.AutoExpandingArchiveEnabled, confirm: 'Aktiviert das automatisch erweiternde Archiv (bis 1,5 TB). Das lässt sich nicht rückgängig machen.' },
        { id: 'disableArchive', label: 'Onlinearchiv deaktivieren', icon: 'archive', cmdlet: 'Disable-Mailbox', fixed: { Archive: true }, when: o => o.ArchiveStatus === 'Active', danger: true, confirm: 'Das Onlinearchiv wird getrennt. Nach 30 Tagen wird es endgültig gelöscht.' }
      ],
      removeText: 'Das Postfach und das zugehörige Microsoft 365-Konto werden gelöscht. Innerhalb von 30 Tagen kann es im Microsoft 365 Admin Center wiederhergestellt werden.'
    },
    {
      id: 'users',
      title: 'Benutzerkonten',
      noun: 'Benutzer',
      icon: 'user',
      section: 'Empfänger',
      description: 'Kontakt- und Organisationsdaten der Benutzerkonten (Get-User / Set-User). Bei aus dem lokalen AD synchronisierten Konten werden diese Werte dort gepflegt.',
      cmdlets: { get: 'Get-User', set: 'Set-User' },
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename', avatar: true },
        { prop: 'UserPrincipalName', label: 'UPN' },
        { prop: 'Department', label: 'Abteilung' },
        { prop: 'Title', label: 'Position' },
        { prop: 'Office', label: 'Büro' }
      ],
      forms: {
        set: {
          title: 'Benutzer bearbeiten',
          sections: [
            { title: 'Name', fields: [f('DisplayName', 'Anzeigename'), f('FirstName', 'Vorname'), f('LastName', 'Nachname')] },
            { title: 'Organisation', fields: [f('Title', 'Position'), f('Department', 'Abteilung'), f('Company', 'Firma'), f('Office', 'Büro'), f('Manager', 'Vorgesetzte(r)')] },
            { title: 'Kontakt', fields: [f('Phone', 'Telefon'), f('MobilePhone', 'Mobiltelefon'), f('StreetAddress', 'Straße'), f('PostalCode', 'PLZ'), f('City', 'Ort'), f('CountryOrRegion', 'Land')] },
            { title: 'Notizen', collapsed: true, fields: [f('Notes', 'Notizen', { kind: 'textarea' })] }
          ]
        }
      },
      overview: ['DisplayName', 'FirstName', 'LastName', 'UserPrincipalName', 'RecipientTypeDetails', 'Title', 'Department', 'Company', 'Office', 'Phone', 'MobilePhone', 'City', 'CountryOrRegion', 'Manager', 'AccountDisabled', 'IsDirSynced', 'WhenCreated'],
      actions: [
        { id: 'openMailbox', label: 'Postfach öffnen', icon: 'inbox', primary: true, when: o => /Mailbox$/.test(o.RecipientTypeDetails || ''), link: o => '#/mailboxes/' + encodeURIComponent(o.UserPrincipalName || o.Guid) }
      ]
    },
    {
      id: 'mail-users',
      title: 'E-Mail-Benutzer',
      noun: 'E-Mail-Benutzer',
      icon: 'user-check',
      section: 'Empfänger',
      description: 'Konten in Ihrem Mandanten, deren Postfach extern liegt, sowie Gäste.',
      cmdlets: { get: 'Get-MailUser', new: 'New-MailUser', set: 'Set-MailUser', remove: 'Remove-MailUser' },
      hasAddresses: true,
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename', avatar: true },
        { prop: 'PrimarySmtpAddress', label: 'E-Mail-Adresse' },
        { prop: 'ExternalEmailAddress', label: 'Externe Adresse', format: 'proxy' },
        { prop: 'RecipientTypeDetails', label: 'Typ', format: 'recipientType' }
      ],
      forms: {
        new: {
          title: 'Neuer E-Mail-Benutzer',
          sections: [
            { title: 'Identität', fields: [f('Name', 'Name', { required: true }), f('DisplayName', 'Anzeigename'), f('FirstName', 'Vorname'), f('LastName', 'Nachname'), f('Alias', 'Alias')] },
            { title: 'Anmeldung und E-Mail', fields: [f('MicrosoftOnlineServicesID', 'Anmeldename (UPN)', { kind: 'smtp' }), f('Password', 'Kennwort'), f('ExternalEmailAddress', 'Externe E-Mail-Adresse', { placeholder: 'name@extern.de' })] }
          ]
        },
        set: {
          title: 'E-Mail-Benutzer bearbeiten',
          sections: [
            { title: 'Allgemein', fields: [f('DisplayName', 'Anzeigename'), f('Alias', 'Alias'), f('ExternalEmailAddress', 'Externe E-Mail-Adresse'), f('HiddenFromAddressListsEnabled', 'In Adresslisten ausblenden')] },
            { title: 'Zustellung', fields: [f('RequireSenderAuthenticationEnabled', 'Nur authentifizierte Absender'), f('AcceptMessagesOnlyFrom', 'Nachrichten nur annehmen von'), f('GrantSendOnBehalfTo', 'Senden im Auftrag von')] }
          ]
        }
      },
      overview: ['DisplayName', 'Alias', 'PrimarySmtpAddress', 'ExternalEmailAddress', 'UserPrincipalName', 'RecipientTypeDetails', 'HiddenFromAddressListsEnabled', 'IsDirSynced', 'WhenCreated']
    },
    {
      id: 'contacts',
      title: 'Kontakte',
      noun: 'Kontakt',
      icon: 'book',
      section: 'Empfänger',
      description: 'Externe E-Mail-Adressen, die im Adressbuch erscheinen und in Gruppen aufgenommen werden können.',
      cmdlets: { get: 'Get-MailContact', new: 'New-MailContact', set: 'Set-MailContact', remove: 'Remove-MailContact' },
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename', avatar: true },
        { prop: 'ExternalEmailAddress', label: 'Externe Adresse', format: 'proxy' },
        { prop: 'HiddenFromAddressListsEnabled', label: 'Ausgeblendet', format: 'bool' }
      ],
      forms: {
        new: { title: 'Neuer Kontakt', sections: [{ title: 'Kontakt', fields: [f('Name', 'Name', { required: true }), f('DisplayName', 'Anzeigename'), f('FirstName', 'Vorname'), f('LastName', 'Nachname'), f('ExternalEmailAddress', 'Externe E-Mail-Adresse', { placeholder: 'name@extern.de' }), f('Alias', 'Alias')] }] },
        set: { title: 'Kontakt bearbeiten', sections: [{ title: 'Allgemein', fields: [f('DisplayName', 'Anzeigename'), f('Alias', 'Alias'), f('ExternalEmailAddress', 'Externe E-Mail-Adresse'), f('HiddenFromAddressListsEnabled', 'In Adresslisten ausblenden'), f('MessageBodyFormat', 'Nachrichtenformat')] }] }
      },
      overview: ['DisplayName', 'Alias', 'ExternalEmailAddress', 'PrimarySmtpAddress', 'HiddenFromAddressListsEnabled', 'IsDirSynced', 'WhenCreated']
    },
    {
      id: 'groups',
      title: 'Verteilergruppen',
      noun: 'Gruppe',
      icon: 'users',
      section: 'Gruppen',
      description: 'Verteilergruppen, E-Mail-aktivierte Sicherheitsgruppen und Raumlisten.',
      cmdlets: { get: 'Get-DistributionGroup', new: 'New-DistributionGroup', set: 'Set-DistributionGroup', remove: 'Remove-DistributionGroup' },
      members: 'dg',
      hasAddresses: true,
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename', avatar: true },
        { prop: 'PrimarySmtpAddress', label: 'E-Mail-Adresse' },
        { prop: 'RecipientTypeDetails', label: 'Typ', format: 'recipientType' },
        { prop: 'ManagedBy', label: 'Besitzer' }
      ],
      filters: [
        { value: '', label: 'Alle' },
        { value: 'MailUniversalDistributionGroup', label: 'Verteiler' },
        { value: 'MailUniversalSecurityGroup', label: 'Sicherheit' },
        { value: 'RoomList', label: 'Raumlisten' }
      ],
      forms: {
        new: {
          title: 'Neue Verteilergruppe',
          sections: [
            { title: 'Gruppe', fields: [f('Name', 'Name', { required: true }), f('DisplayName', 'Anzeigename'), f('Alias', 'Alias'), f('PrimarySmtpAddress', 'E-Mail-Adresse', { kind: 'smtp' }), f('Type', 'Gruppentyp'), f('RoomList', 'Als Raumliste anlegen')] },
            { title: 'Besitzer und Mitglieder', fields: [f('ManagedBy', 'Besitzer'), f('Members', 'Mitglieder')] },
            { title: 'Einstellungen', fields: [f('MemberJoinRestriction', 'Beitreten'), f('MemberDepartRestriction', 'Verlassen'), f('RequireSenderAuthenticationEnabled', 'Nur interne Absender'), f('Notes', 'Notizen')] }
          ]
        },
        set: {
          title: 'Gruppe bearbeiten',
          sections: [
            { title: 'Allgemein', fields: [f('DisplayName', 'Anzeigename'), f('Alias', 'Alias'), f('ManagedBy', 'Besitzer'), f('Notes', 'Notizen'), f('HiddenFromAddressListsEnabled', 'In Adresslisten ausblenden')] },
            { title: 'Mitgliedschaft', fields: [f('MemberJoinRestriction', 'Beitreten'), f('MemberDepartRestriction', 'Verlassen')] },
            { title: 'Zustellung', fields: [f('RequireSenderAuthenticationEnabled', 'Nur interne Absender'), f('AcceptMessagesOnlyFromSendersOrMembers', 'Nachrichten nur annehmen von'), f('GrantSendOnBehalfTo', 'Senden im Auftrag von')] },
            { title: 'Moderation', collapsed: true, fields: [f('ModerationEnabled', 'Moderation aktiv'), f('ModeratedBy', 'Moderatoren')] }
          ]
        }
      },
      overview: ['DisplayName', 'Alias', 'PrimarySmtpAddress', 'RecipientTypeDetails', 'ManagedBy', 'MemberJoinRestriction', 'MemberDepartRestriction', 'RequireSenderAuthenticationEnabled', 'HiddenFromAddressListsEnabled', 'IsDirSynced', 'Notes', 'WhenCreated']
    },
    {
      id: 'dynamic-groups',
      title: 'Dynamische Gruppen',
      noun: 'Dynamische Gruppe',
      icon: 'filter',
      section: 'Gruppen',
      description: 'Verteilergruppen, deren Mitglieder sich aus einem Filter ergeben.',
      cmdlets: { get: 'Get-DynamicDistributionGroup', new: 'New-DynamicDistributionGroup', set: 'Set-DynamicDistributionGroup', remove: 'Remove-DynamicDistributionGroup' },
      members: 'dynamic',
      hasAddresses: false,
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename', avatar: true },
        { prop: 'PrimarySmtpAddress', label: 'E-Mail-Adresse' },
        { prop: 'RecipientFilter', label: 'Filter', format: 'code' }
      ],
      forms: {
        new: {
          title: 'Neue dynamische Gruppe',
          intro: 'Entweder einen vordefinierten Empfängerkreis (Gilt für) wählen oder einen eigenen OPATH-Filter angeben, z. B. (RecipientTypeDetails -eq \'UserMailbox\') -and (Department -eq \'Vertrieb\').',
          sections: [{ title: 'Gruppe', fields: [f('Name', 'Name', { required: true }), f('DisplayName', 'Anzeigename'), f('Alias', 'Alias'), f('PrimarySmtpAddress', 'E-Mail-Adresse', { kind: 'smtp' }), f('IncludedRecipients', 'Gilt für'), f('ConditionalDepartment', 'Nur Abteilung(en)'), f('RecipientFilter', 'Eigener OPATH-Filter')] }]
        },
        set: { title: 'Dynamische Gruppe bearbeiten', sections: [{ title: 'Allgemein', fields: [f('DisplayName', 'Anzeigename'), f('Alias', 'Alias'), f('RecipientFilter', 'OPATH-Filter'), f('ManagedBy', 'Besitzer'), f('RequireSenderAuthenticationEnabled', 'Nur interne Absender'), f('HiddenFromAddressListsEnabled', 'In Adresslisten ausblenden'), f('Notes', 'Notizen')] }] }
      },
      overview: ['DisplayName', 'Alias', 'PrimarySmtpAddress', 'RecipientFilter', 'IncludedRecipients', 'ManagedBy', 'RequireSenderAuthenticationEnabled', 'Notes', 'WhenCreated']
    },
    {
      id: 'm365-groups',
      title: 'Microsoft 365-Gruppen',
      noun: 'Microsoft 365-Gruppe',
      icon: 'grid',
      section: 'Gruppen',
      description: 'Gruppen mit gemeinsamem Postfach, Kalender, SharePoint-Website und ggf. Team.',
      cmdlets: { get: 'Get-UnifiedGroup', new: 'New-UnifiedGroup', set: 'Set-UnifiedGroup', remove: 'Remove-UnifiedGroup' },
      members: 'unified',
      hasAddresses: true,
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename', avatar: true },
        { prop: 'PrimarySmtpAddress', label: 'E-Mail-Adresse' },
        { prop: 'AccessType', label: 'Datenschutz', format: 'access' },
        { prop: 'GroupMemberCount', label: 'Mitglieder' }
      ],
      forms: {
        new: {
          title: 'Neue Microsoft 365-Gruppe',
          sections: [
            { title: 'Gruppe', fields: [f('DisplayName', 'Anzeigename', { required: true }), f('Alias', 'Alias'), f('PrimarySmtpAddress', 'E-Mail-Adresse', { kind: 'smtp' }), f('AccessType', 'Datenschutz'), f('Notes', 'Beschreibung')] },
            { title: 'Personen', fields: [f('Owner', 'Besitzer'), f('Members', 'Mitglieder')] },
            { title: 'Optionen', collapsed: true, fields: [f('AutoSubscribeNewMembers', 'Neue Mitglieder abonnieren Unterhaltungen'), f('HiddenGroupMembershipEnabled', 'Mitgliedschaft verbergen'), f('RequireSenderAuthenticationEnabled', 'Nur interne Absender'), f('Language', 'Sprache')] }
          ]
        },
        set: {
          title: 'Microsoft 365-Gruppe bearbeiten',
          sections: [
            { title: 'Allgemein', fields: [f('DisplayName', 'Anzeigename'), f('AccessType', 'Datenschutz'), f('Notes', 'Beschreibung'), f('Language', 'Sprache')] },
            { title: 'Sichtbarkeit und Zustellung', fields: [f('HiddenFromAddressListsEnabled', 'In Adresslisten ausblenden'), f('HiddenFromExchangeClientsEnabled', 'In Outlook ausblenden'), f('RequireSenderAuthenticationEnabled', 'Nur interne Absender'), f('AlwaysSubscribeMembersToCalendarEvents', 'Mitglieder erhalten Kalendereinladungen'), f('AcceptMessagesOnlyFromSendersOrMembers', 'Nachrichten nur annehmen von'), f('GrantSendOnBehalfTo', 'Senden im Auftrag von')] }
          ]
        }
      },
      overview: ['DisplayName', 'Alias', 'PrimarySmtpAddress', 'AccessType', 'GroupMemberCount', 'ManagedBy', 'SharePointSiteUrl', 'HiddenFromAddressListsEnabled', 'HiddenFromExchangeClientsEnabled', 'RequireSenderAuthenticationEnabled', 'Language', 'Notes', 'WhenCreated']
    },
    {
      id: 'transport-rules',
      title: 'Transportregeln',
      noun: 'Transportregel',
      icon: 'git-branch',
      section: 'Nachrichtenfluss',
      description: 'Regeln für den Nachrichtenfluss (Disclaimer, Kennzeichnung, Weiterleitung, Blockieren).',
      cmdlets: { get: 'Get-TransportRule', new: 'New-TransportRule', set: 'Set-TransportRule', remove: 'Remove-TransportRule' },
      noAnr: true,
      sortBy: 'Priority',
      idProp: 'Guid',
      filterProp: 'State',
      columns: [
        { prop: 'Priority', label: 'Priorität' },
        { prop: 'Name', label: 'Name' },
        { prop: 'State', label: 'Status', format: 'state' },
        { prop: 'Mode', label: 'Modus' },
        { prop: 'Comments', label: 'Kommentar' }
      ],
      filters: [
        { value: '', label: 'Alle' },
        { value: 'Enabled', label: 'Aktiv' },
        { value: 'Disabled', label: 'Deaktiviert' }
      ],
      forms: {
        new: {
          title: 'Neue Transportregel',
          intro: 'Häufige Bedingungen und Aktionen. Alle weiteren Bedingungen, Ausnahmen und Aktionen finden Sie unter „Weitere Parameter“.',
          sections: [
            { title: 'Regel', fields: [f('Name', 'Name', { required: true }), f('Comments', 'Kommentar'), f('Mode', 'Modus'), f('Enabled', 'Aktiv'), f('Priority', 'Priorität')] },
            { title: 'Bedingungen', fields: [f('FromScope', 'Absender ist'), f('SentToScope', 'Empfänger ist'), f('SubjectContainsWords', 'Betreff enthält'), f('From', 'Absender'), f('SentTo', 'Empfänger')] },
            { title: 'Aktionen', fields: [f('PrependSubject', 'Betreff voranstellen'), f('ApplyHtmlDisclaimerText', 'Haftungsausschluss (HTML)', { kind: 'textarea' }), f('ApplyHtmlDisclaimerLocation', 'Position'), f('ApplyHtmlDisclaimerFallbackAction', 'Wenn nicht möglich'), f('SetSCL', 'SCL setzen'), f('RejectMessageReasonText', 'Ablehnen mit Begründung'), f('DeleteMessage', 'Nachricht löschen'), f('StopRuleProcessing', 'Weitere Regeln nicht anwenden')] }
          ]
        },
        set: {
          title: 'Transportregel bearbeiten',
          sections: [
            { title: 'Regel', fields: [f('Name', 'Name'), f('Comments', 'Kommentar'), f('Mode', 'Modus'), f('Priority', 'Priorität')] },
            { title: 'Bedingungen', fields: [f('FromScope', 'Absender ist'), f('SentToScope', 'Empfänger ist'), f('SubjectContainsWords', 'Betreff enthält')] },
            { title: 'Aktionen', fields: [f('PrependSubject', 'Betreff voranstellen'), f('ApplyHtmlDisclaimerText', 'Haftungsausschluss (HTML)', { kind: 'textarea' }), f('ApplyHtmlDisclaimerLocation', 'Position')] }
          ]
        }
      },
      overview: ['Name', 'State', 'Mode', 'Priority', 'Description', 'Comments', 'WhenChanged'],
      actions: [
        { id: 'enable', label: 'Aktivieren', icon: 'play', cmdlet: 'Enable-TransportRule', primary: true, when: o => o.State !== 'Enabled', confirm: 'Die Regel wird sofort angewendet.' },
        { id: 'disable', label: 'Deaktivieren', icon: 'pause', cmdlet: 'Disable-TransportRule', primary: true, when: o => o.State === 'Enabled', confirm: 'Die Regel wird nicht mehr angewendet.' }
      ],
      removeText: 'Die Transportregel wird endgültig gelöscht.'
    },
    {
      id: 'quarantine',
      title: 'Quarantäne',
      noun: 'Nachricht',
      icon: 'shield',
      section: 'Nachrichtenfluss',
      description: 'Von Exchange Online Protection zurückgehaltene Nachrichten (Spam, Phishing, Malware).',
      cmdlets: { get: 'Get-QuarantineMessage' },
      noAnr: true,
      noResultSize: true,
      listParams: { PageSize: 250 },
      sortBy: 'ReceivedTime',
      sortDir: -1,
      idProp: 'Identity',
      filterProp: 'QuarantineTypes',
      columns: [
        { prop: 'ReceivedTime', label: 'Empfangen', format: 'date' },
        { prop: 'SenderAddress', label: 'Absender' },
        { prop: 'Subject', label: 'Betreff' },
        { prop: 'QuarantineTypes', label: 'Grund' },
        { prop: 'ReleaseStatus', label: 'Freigabe' }
      ],
      filters: [
        { value: '', label: 'Alle' },
        { value: 'Spam', label: 'Spam' },
        { value: 'Phish', label: 'Phishing' },
        { value: 'HighConfPhish', label: 'Phishing (hoch)' },
        { value: 'Malware', label: 'Malware' }
      ],
      overview: ['ReceivedTime', 'SenderAddress', 'RecipientAddress', 'Subject', 'QuarantineTypes', 'Type', 'PolicyName', 'Direction', 'ReleaseStatus', 'Expires', 'Size'],
      actions: [
        { id: 'release', label: 'An alle Empfänger freigeben', icon: 'send', cmdlet: 'Release-QuarantineMessage', primary: true, fixed: { ReleaseToAll: true }, when: o => o.ReleaseStatus !== 'Released', confirm: 'Die Nachricht wird an alle ursprünglichen Empfänger zugestellt. Nur freigeben, wenn sie sicher ist.' },
        { id: 'delete', label: 'Löschen', icon: 'trash-2', cmdlet: 'Delete-QuarantineMessage', danger: true, confirm: 'Die Nachricht wird aus der Quarantäne gelöscht.' }
      ]
    },
    {
      id: 'accepted-domains',
      title: 'Akzeptierte Domänen',
      noun: 'Domäne',
      icon: 'globe',
      section: 'Nachrichtenfluss',
      description: 'Domänen, für die Exchange Online E-Mails annimmt. Neue Domänen fügen Sie im Microsoft 365 Admin Center hinzu.',
      cmdlets: { get: 'Get-AcceptedDomain', set: 'Set-AcceptedDomain' },
      noAnr: true,
      noResultSize: true,
      idProp: 'DomainName',
      columns: [
        { prop: 'DomainName', label: 'Domäne' },
        { prop: 'DomainType', label: 'Typ' },
        { prop: 'Default', label: 'Standard', format: 'bool' },
        { prop: 'InitialDomain', label: 'Anfangsdomäne', format: 'bool' }
      ],
      forms: { set: { title: 'Domäne bearbeiten', sections: [{ title: 'Domäne', fields: [f('DomainType', 'Typ'), f('MatchSubDomains', 'Unterdomänen einschließen'), f('SendingFromDomainDisabled', 'Senden von dieser Domäne sperren')] }] } },
      overview: ['DomainName', 'DomainType', 'Default', 'InitialDomain', 'MatchSubDomains', 'SendingFromDomainDisabled', 'WhenCreated']
    },
    {
      id: 'retention',
      title: 'Aufbewahrung',
      noun: 'Aufbewahrungsrichtlinie',
      icon: 'clock',
      section: 'Compliance',
      description: 'Aufbewahrungsrichtlinien für Postfächer (Messaging Records Management).',
      cmdlets: { get: 'Get-RetentionPolicy' },
      noAnr: true,
      noResultSize: true,
      columns: [
        { prop: 'Name', label: 'Name' },
        { prop: 'IsDefault', label: 'Standard', format: 'bool' },
        { prop: 'RetentionPolicyTagLinks', label: 'Aufbewahrungstags', format: 'list' }
      ],
      overview: ['Name', 'IsDefault', 'RetentionPolicyTagLinks', 'WhenChanged']
    }
  ]

  CFG.modes.cloud = {
    types,
    pages: [
      { id: 'trace', title: 'Nachrichtenablaufverfolgung', icon: 'navigation', section: 'Nachrichtenfluss', cmdlet: ['Get-MessageTraceV2', 'Get-MessageTrace'], after: 'transport-rules', first: true }
    ],
    logHeader: 'Connect-ExchangeOnline'
  }
})()
