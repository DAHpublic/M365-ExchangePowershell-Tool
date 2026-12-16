/*
 * Deklarative Beschreibung aller Empfängertypen und ihrer Cmdlets.
 *
 * Felder ("fields") nennen nur Parametername und Beschriftung. Typ (Text, Ja/Nein,
 * Auswahl, Liste, Passwort ...) wird zur Laufzeit aus den Parameter-Metadaten des
 * echten Cmdlets abgeleitet. Parameter, die das installierte Snap-in nicht kennt,
 * werden automatisch ausgeblendet. Alle uebrigen Parameter eines Cmdlets sind im
 * Formular unter "Weitere Parameter" erreichbar.
 *
 * Sonderformen (kind):
 *   smtp        - Adresse mit Domänenauswahl aus Get-AcceptedDomain
 *   switchChoice - Auswahl, die genau einen Switch-Parameter setzt (z. B. -Shared)
 *   proxy       - wird im Tab "E-Mail-Adressen" bearbeitet
 */
(function () {
  'use strict'

  const f = (param, label, opts) => Object.assign({ param, label }, opts || {})

  const mailboxTypeChoice = f('__mailboxType', 'Postfachtyp', {
    kind: 'switchChoice',
    choices: [
      { value: '', label: 'Benutzerpostfach' },
      { value: 'Shared', label: 'Freigegebenes Postfach' },
      { value: 'Room', label: 'Raumpostfach' },
      { value: 'Equipment', label: 'Gerätepostfach' }
    ]
  })

  const deliveryFields = [
    f('HiddenFromAddressListsEnabled', 'In Adresslisten ausblenden'),
    f('RequireSenderAuthenticationEnabled', 'Nur authentifizierte Absender'),
    f('AcceptMessagesOnlyFrom', 'Nachrichten nur annehmen von'),
    f('RejectMessagesFrom', 'Nachrichten ablehnen von'),
    f('GrantSendOnBehalfTo', 'Senden im Auftrag von'),
    f('MaxSendSize', 'Max. Sendegröße', { placeholder: 'z. B. 35MB oder Unlimited' }),
    f('MaxReceiveSize', 'Max. Empfangsgröße', { placeholder: 'z. B. 36MB oder Unlimited' })
  ]

  const moderationFields = [
    f('ModerationEnabled', 'Moderation aktiv'),
    f('ModeratedBy', 'Moderatoren')
  ]

  const customAttrFields = [1, 2, 3, 4, 5].map(n => f('CustomAttribute' + n, 'Benutzerdefiniertes Attribut ' + n))

  const recipientTypeLabels = {
    User: 'Benutzer (ohne E-Mail)',
    DisabledUser: 'Deaktivierter Benutzer',
    MailUser: 'E-Mail-Benutzer',
    RemoteUserMailbox: 'Benutzerpostfach',
    RemoteSharedMailbox: 'Freigegebenes Postfach',
    RemoteRoomMailbox: 'Raumpostfach',
    RemoteEquipmentMailbox: 'Gerätepostfach',
    MailContact: 'E-Mail-Kontakt',
    MailForestContact: 'Gesamtstruktur-Kontakt',
    MailUniversalDistributionGroup: 'Verteilergruppe',
    MailUniversalSecurityGroup: 'E-Mail-aktivierte Sicherheitsgruppe',
    MailNonUniversalGroup: 'Nicht-universelle Gruppe',
    RoomList: 'Raumliste',
    LinkedUser: 'Verknüpfter Benutzer'
  }

  const types = [
    {
      id: 'remote-mailboxes',
      title: 'Remote-Postfächer',
      noun: 'Remote-Postfach',
      icon: 'inbox',
      section: 'Empfänger',
      description: 'Postfächer in Exchange Online, deren Attribute im lokalen Active Directory gepflegt werden. Postfächer, die auf Cloud-Verwaltung umgestellt wurden (IsExchangeCloudManaged), werden in Exchange Online bearbeitet.',
      cmdlets: { get: 'Get-RemoteMailbox', new: 'New-RemoteMailbox', enable: 'Enable-RemoteMailbox', set: 'Set-RemoteMailbox', disable: 'Disable-RemoteMailbox', remove: 'Remove-RemoteMailbox' },
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename' },
        { prop: 'PrimarySmtpAddress', label: 'E-Mail-Adresse' },
        { prop: 'RecipientTypeDetails', label: 'Typ', format: 'recipientType' },
        { prop: 'RemoteRoutingAddress', label: 'Remote-Routing-Adresse' },
        { prop: 'WhenChanged', label: 'Geändert', format: 'date' }
      ],
      filters: [
        { label: 'Alle', value: '' },
        { label: 'Benutzer', value: 'RemoteUserMailbox' },
        { label: 'Freigegeben', value: 'RemoteSharedMailbox' },
        { label: 'Raum', value: 'RemoteRoomMailbox' },
        { label: 'Gerät', value: 'RemoteEquipmentMailbox' }
      ],
      forms: {
        new: {
          title: 'Neues Remote-Postfach',
          intro: 'Legt einen neuen AD-Benutzer an und erstellt das zugehörige Postfach in Exchange Online.',
          sections: [
            { title: 'Allgemein', fields: [mailboxTypeChoice, f('FirstName', 'Vorname'), f('Initials', 'Initialen'), f('LastName', 'Nachname'), f('Name', 'Name (CN)', { required: true, help: 'Eindeutiger Objektname im AD' }), f('DisplayName', 'Anzeigename'), f('Alias', 'Alias')] },
            { title: 'Anmeldung', fields: [f('UserPrincipalName', 'Benutzerprinzipalname (UPN)', { kind: 'smtp' }), f('SamAccountName', 'Anmeldename (pre-Windows 2000)'), f('Password', 'Kennwort'), f('ResetPasswordOnNextLogon', 'Kennwort bei nächster Anmeldung ändern'), f('OnPremisesOrganizationalUnit', 'Organisationseinheit (OU)')] },
            { title: 'E-Mail', fields: [f('PrimarySmtpAddress', 'Primäre SMTP-Adresse', { kind: 'smtp' }), f('RemoteRoutingAddress', 'Remote-Routing-Adresse', { kind: 'smtp', routing: true }), f('Archive', 'Onlinearchiv erstellen')] }
          ]
        },
        enable: {
          title: 'Remote-Postfach für vorhandenen Benutzer aktivieren',
          intro: 'Wählen Sie einen vorhandenen AD-Benutzer ohne E-Mail, für den ein Postfach in Exchange Online erstellt werden soll.',
          identityPicker: { cmdlet: 'Get-User', parameters: { RecipientTypeDetails: ['User'] }, label: 'AD-Benutzer', valueProp: 'UserPrincipalName', textProp: 'DisplayName' },
          sections: [
            { title: 'Postfach', fields: [mailboxTypeChoice, f('Alias', 'Alias'), f('DisplayName', 'Anzeigename')] },
            { title: 'Adressen', fields: [f('PrimarySmtpAddress', 'Primäre SMTP-Adresse', { kind: 'smtp' }), f('RemoteRoutingAddress', 'Remote-Routing-Adresse', { kind: 'smtp', routing: true })] }
          ]
        },
        set: {
          title: 'Remote-Postfach bearbeiten',
          sections: [
            { title: 'Allgemein', fields: [f('DisplayName', 'Anzeigename'), f('Name', 'Name (CN)'), f('Alias', 'Alias'), f('SimpleDisplayName', 'Einfacher Anzeigename'), f('Type', 'Postfachtyp ändern'), f('UserPrincipalName', 'Benutzerprinzipalname (UPN)')] },
            { title: 'E-Mail-Routing', fields: [f('RemoteRoutingAddress', 'Remote-Routing-Adresse'), f('EmailAddressPolicyEnabled', 'E-Mail-Adressrichtlinie anwenden'), f('ArchiveName', 'Name des Archivs'), f('ExchangeGuid', 'Exchange-GUID')] },
            { title: 'Zustellung', fields: deliveryFields },
            { title: 'Moderation', fields: moderationFields },
            { title: 'Benutzerdefinierte Attribute', fields: customAttrFields, collapsed: true }
          ]
        }
      },
      actions: [
        { id: 'enableArchive', label: 'Onlinearchiv aktivieren', icon: 'archive', cmdlet: 'Enable-RemoteMailbox', fixed: { Archive: true }, when: o => o.ArchiveStatus === 'None' || !o.ArchiveStatus, form: { title: 'Onlinearchiv aktivieren', fields: [f('ArchiveName', 'Name des Archivs')] } },
        { id: 'disableArchive', label: 'Onlinearchiv deaktivieren', icon: 'archive', cmdlet: 'Disable-RemoteMailbox', fixed: { Archive: true }, when: o => o.ArchiveStatus && o.ArchiveStatus !== 'None', danger: true, confirm: 'Das Onlinearchiv wird vom Postfach getrennt.' }
      ],
      disableText: 'Entfernt die Exchange-Attribute vom AD-Benutzer. Das Postfach in Exchange Online wird dadurch ebenfalls entfernt (Aufbewahrungsfrist beachten). Der AD-Benutzer bleibt erhalten.',
      removeText: 'Löscht den AD-Benutzer UND das Postfach in Exchange Online.',
      overview: ['DisplayName', 'PrimarySmtpAddress', 'RecipientTypeDetails', 'UserPrincipalName', 'Alias', 'RemoteRoutingAddress', 'ArchiveStatus', 'HiddenFromAddressListsEnabled', 'EmailAddressPolicyEnabled', 'OrganizationalUnit', 'ExchangeGuid', 'WhenCreated', 'WhenChanged'],
      hasAddresses: true
    },
    {
      id: 'mail-users',
      title: 'E-Mail-Benutzer',
      noun: 'E-Mail-Benutzer',
      icon: 'user-check',
      section: 'Empfänger',
      description: 'AD-Benutzer mit externer E-Mail-Adresse (z. B. Gastzugänge oder Konten, deren Postfach außerhalb der Organisation liegt).',
      cmdlets: { get: 'Get-MailUser', new: 'New-MailUser', enable: 'Enable-MailUser', set: 'Set-MailUser', disable: 'Disable-MailUser', remove: 'Remove-MailUser' },
      listFilter: o => o.RecipientTypeDetails === 'MailUser',
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename' },
        { prop: 'PrimarySmtpAddress', label: 'E-Mail-Adresse' },
        { prop: 'ExternalEmailAddress', label: 'Externe Adresse', format: 'proxy' },
        { prop: 'WhenChanged', label: 'Geändert', format: 'date' }
      ],
      forms: {
        new: {
          title: 'Neuer E-Mail-Benutzer',
          sections: [
            { title: 'Allgemein', fields: [f('FirstName', 'Vorname'), f('Initials', 'Initialen'), f('LastName', 'Nachname'), f('Name', 'Name (CN)', { required: true }), f('DisplayName', 'Anzeigename'), f('Alias', 'Alias')] },
            { title: 'Anmeldung', fields: [f('MicrosoftOnlineServicesID', 'Anmeldename (UPN)', { kind: 'smtp' }), f('UserPrincipalName', 'UPN (ohne Kennwort)', { kind: 'smtp' }), f('SamAccountName', 'Anmeldename (pre-Windows 2000)'), f('Password', 'Kennwort'), f('ResetPasswordOnNextLogon', 'Kennwort bei nächster Anmeldung ändern'), f('OrganizationalUnit', 'Organisationseinheit (OU)')] },
            { title: 'E-Mail', fields: [f('ExternalEmailAddress', 'Externe E-Mail-Adresse', { required: true }), f('PrimarySmtpAddress', 'Primäre SMTP-Adresse', { kind: 'smtp' })] }
          ]
        },
        enable: {
          title: 'E-Mail-Benutzer aktivieren',
          intro: 'Macht einen vorhandenen AD-Benutzer zu einem E-Mail-Benutzer mit externer Adresse.',
          identityPicker: { cmdlet: 'Get-User', parameters: { RecipientTypeDetails: ['User'] }, label: 'AD-Benutzer', valueProp: 'UserPrincipalName', textProp: 'DisplayName' },
          sections: [
            { title: 'E-Mail', fields: [f('ExternalEmailAddress', 'Externe E-Mail-Adresse', { required: true }), f('Alias', 'Alias'), f('DisplayName', 'Anzeigename'), f('PrimarySmtpAddress', 'Primäre SMTP-Adresse', { kind: 'smtp' })] }
          ]
        },
        set: {
          title: 'E-Mail-Benutzer bearbeiten',
          sections: [
            { title: 'Allgemein', fields: [f('DisplayName', 'Anzeigename'), f('Name', 'Name (CN)'), f('Alias', 'Alias'), f('SimpleDisplayName', 'Einfacher Anzeigename'), f('ExternalEmailAddress', 'Externe E-Mail-Adresse'), f('EmailAddressPolicyEnabled', 'E-Mail-Adressrichtlinie anwenden'), f('UserPrincipalName', 'UPN')] },
            { title: 'Zustellung', fields: deliveryFields.concat([f('MessageBodyFormat', 'Nachrichtenformat'), f('UsePreferMessageFormat', 'Bevorzugtes Format verwenden')]) },
            { title: 'Moderation', fields: moderationFields },
            { title: 'Benutzerdefinierte Attribute', fields: customAttrFields, collapsed: true }
          ]
        }
      },
      disableText: 'Entfernt die Exchange-Attribute. Der AD-Benutzer bleibt erhalten.',
      removeText: 'Löscht den AD-Benutzer vollständig.',
      overview: ['DisplayName', 'PrimarySmtpAddress', 'ExternalEmailAddress', 'UserPrincipalName', 'Alias', 'HiddenFromAddressListsEnabled', 'EmailAddressPolicyEnabled', 'OrganizationalUnit', 'WhenCreated', 'WhenChanged'],
      hasAddresses: true
    },
    {
      id: 'mail-contacts',
      title: 'E-Mail-Kontakte',
      noun: 'E-Mail-Kontakt',
      icon: 'book',
      section: 'Empfänger',
      description: 'Externe Personen mit E-Mail-Adresse, die im Adressbuch erscheinen sollen.',
      cmdlets: { get: 'Get-MailContact', new: 'New-MailContact', enable: 'Enable-MailContact', set: 'Set-MailContact', disable: 'Disable-MailContact', remove: 'Remove-MailContact' },
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename' },
        { prop: 'PrimarySmtpAddress', label: 'E-Mail-Adresse' },
        { prop: 'ExternalEmailAddress', label: 'Externe Adresse', format: 'proxy' },
        { prop: 'WhenChanged', label: 'Geändert', format: 'date' }
      ],
      forms: {
        new: {
          title: 'Neuer E-Mail-Kontakt',
          sections: [
            { title: 'Allgemein', fields: [f('FirstName', 'Vorname'), f('Initials', 'Initialen'), f('LastName', 'Nachname'), f('Name', 'Name (CN)', { required: true }), f('DisplayName', 'Anzeigename'), f('Alias', 'Alias'), f('OrganizationalUnit', 'Organisationseinheit (OU)')] },
            { title: 'E-Mail', fields: [f('ExternalEmailAddress', 'Externe E-Mail-Adresse', { required: true }), f('PrimarySmtpAddress', 'Primäre SMTP-Adresse')] }
          ]
        },
        enable: {
          title: 'Vorhandenen AD-Kontakt E-Mail-aktivieren',
          sections: [
            { title: 'Kontakt', fields: [f('Identity', 'AD-Kontakt (Name, DN oder GUID)', { required: true }), f('ExternalEmailAddress', 'Externe E-Mail-Adresse', { required: true }), f('Alias', 'Alias'), f('DisplayName', 'Anzeigename')] }
          ]
        },
        set: {
          title: 'E-Mail-Kontakt bearbeiten',
          sections: [
            { title: 'Allgemein', fields: [f('DisplayName', 'Anzeigename'), f('Name', 'Name (CN)'), f('Alias', 'Alias'), f('SimpleDisplayName', 'Einfacher Anzeigename'), f('ExternalEmailAddress', 'Externe E-Mail-Adresse'), f('EmailAddressPolicyEnabled', 'E-Mail-Adressrichtlinie anwenden')] },
            { title: 'Zustellung', fields: deliveryFields.concat([f('MessageFormat', 'Nachrichtenformat (MIME/Text)'), f('MessageBodyFormat', 'Textformat'), f('UsePreferMessageFormat', 'Bevorzugtes Format verwenden')]) },
            { title: 'Moderation', fields: moderationFields },
            { title: 'Benutzerdefinierte Attribute', fields: customAttrFields, collapsed: true }
          ]
        }
      },
      disableText: 'Entfernt die Exchange-Attribute vom Kontakt. Das AD-Objekt bleibt erhalten.',
      removeText: 'Löscht den Kontakt aus dem Active Directory.',
      overview: ['DisplayName', 'PrimarySmtpAddress', 'ExternalEmailAddress', 'Alias', 'HiddenFromAddressListsEnabled', 'OrganizationalUnit', 'WhenCreated', 'WhenChanged'],
      hasAddresses: true
    },
    {
      id: 'groups',
      title: 'Verteilergruppen',
      noun: 'Gruppe',
      icon: 'users',
      section: 'Empfänger',
      description: 'Verteilergruppen und E-Mail-aktivierte Sicherheitsgruppen inklusive Mitgliederverwaltung.',
      cmdlets: { get: 'Get-DistributionGroup', new: 'New-DistributionGroup', enable: 'Enable-DistributionGroup', set: 'Set-DistributionGroup', disable: 'Disable-DistributionGroup', remove: 'Remove-DistributionGroup' },
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename' },
        { prop: 'PrimarySmtpAddress', label: 'E-Mail-Adresse' },
        { prop: 'RecipientTypeDetails', label: 'Typ', format: 'recipientType' },
        { prop: 'ManagedBy', label: 'Besitzer', format: 'list' },
        { prop: 'WhenChanged', label: 'Geändert', format: 'date' }
      ],
      filters: [
        { label: 'Alle', value: '' },
        { label: 'Verteilergruppen', value: 'MailUniversalDistributionGroup' },
        { label: 'Sicherheitsgruppen', value: 'MailUniversalSecurityGroup' }
      ],
      forms: {
        new: {
          title: 'Neue Gruppe',
          sections: [
            { title: 'Allgemein', fields: [f('Type', 'Gruppentyp'), f('Name', 'Name', { required: true }), f('DisplayName', 'Anzeigename'), f('Alias', 'Alias'), f('PrimarySmtpAddress', 'E-Mail-Adresse', { kind: 'smtp' }), f('Notes', 'Beschreibung'), f('OrganizationalUnit', 'Organisationseinheit (OU)')] },
            { title: 'Besitzer und Mitglieder', fields: [f('ManagedBy', 'Besitzer'), f('Members', 'Mitglieder'), f('CopyOwnerToMember', 'Besitzer auch als Mitglied hinzufügen')] },
            { title: 'Beitritt und Zustellung', fields: [f('MemberJoinRestriction', 'Beitreten'), f('MemberDepartRestriction', 'Verlassen'), f('RequireSenderAuthenticationEnabled', 'Nur authentifizierte Absender')] }
          ]
        },
        enable: {
          title: 'Vorhandene AD-Gruppe E-Mail-aktivieren',
          sections: [
            { title: 'Gruppe', fields: [f('Identity', 'AD-Gruppe (Name, DN oder GUID)', { required: true }), f('Alias', 'Alias'), f('DisplayName', 'Anzeigename'), f('PrimarySmtpAddress', 'E-Mail-Adresse', { kind: 'smtp' })] }
          ]
        },
        set: {
          title: 'Gruppe bearbeiten',
          sections: [
            { title: 'Allgemein', fields: [f('DisplayName', 'Anzeigename'), f('Name', 'Name'), f('Alias', 'Alias'), f('SimpleDisplayName', 'Einfacher Anzeigename'), f('ManagedBy', 'Besitzer'), f('EmailAddressPolicyEnabled', 'E-Mail-Adressrichtlinie anwenden')] },
            { title: 'Beitritt', fields: [f('MemberJoinRestriction', 'Beitreten'), f('MemberDepartRestriction', 'Verlassen')] },
            { title: 'Zustellung', fields: deliveryFields.concat([f('ReportToManagerEnabled', 'Zustellberichte an Besitzer'), f('ReportToOriginatorEnabled', 'Zustellberichte an Absender'), f('SendOofMessageToOriginatorEnabled', 'Abwesenheitsnotizen an Absender')]) },
            { title: 'Moderation', fields: moderationFields },
            { title: 'Benutzerdefinierte Attribute', fields: customAttrFields, collapsed: true }
          ]
        }
      },
      disableText: 'Entfernt die Exchange-Attribute. Die AD-Gruppe bleibt erhalten, ist aber nicht mehr per E-Mail erreichbar.',
      removeText: 'Löscht die Gruppe aus dem Active Directory.',
      overview: ['DisplayName', 'PrimarySmtpAddress', 'RecipientTypeDetails', 'GroupType', 'Alias', 'ManagedBy', 'MemberJoinRestriction', 'MemberDepartRestriction', 'RequireSenderAuthenticationEnabled', 'HiddenFromAddressListsEnabled', 'OrganizationalUnit', 'WhenCreated', 'WhenChanged'],
      hasAddresses: true,
      hasMembers: true
    },
    {
      id: 'users',
      title: 'AD-Benutzer',
      noun: 'Benutzer',
      icon: 'user',
      section: 'Empfänger',
      description: 'Alle Benutzer im Active Directory. Von hier aus lassen sich Benutzer ohne E-Mail als Remote-Postfach oder E-Mail-Benutzer aktivieren.',
      cmdlets: { get: 'Get-User', set: 'Set-User' },
      columns: [
        { prop: 'DisplayName', label: 'Anzeigename' },
        { prop: 'UserPrincipalName', label: 'UPN' },
        { prop: 'RecipientTypeDetails', label: 'Typ', format: 'recipientType' },
        { prop: 'Department', label: 'Abteilung' },
        { prop: 'Title', label: 'Position' }
      ],
      filters: [
        { label: 'Alle', value: '' },
        { label: 'Ohne E-Mail', value: 'User' },
        { label: 'Mit Remote-Postfach', value: 'RemoteUserMailbox' },
        { label: 'E-Mail-Benutzer', value: 'MailUser' }
      ],
      forms: {
        set: {
          title: 'Benutzer bearbeiten',
          sections: [
            { title: 'Name', fields: [f('FirstName', 'Vorname'), f('Initials', 'Initialen'), f('LastName', 'Nachname'), f('DisplayName', 'Anzeigename'), f('Name', 'Name (CN)'), f('SimpleDisplayName', 'Einfacher Anzeigename'), f('UserPrincipalName', 'UPN')] },
            { title: 'Organisation', fields: [f('Title', 'Position'), f('Department', 'Abteilung'), f('Company', 'Firma'), f('Office', 'Büro'), f('Manager', 'Vorgesetzte(r)')] },
            { title: 'Kontakt', fields: [f('Phone', 'Telefon'), f('MobilePhone', 'Mobiltelefon'), f('HomePhone', 'Telefon privat'), f('Fax', 'Fax'), f('WebPage', 'Webseite')] },
            { title: 'Adresse', fields: [f('StreetAddress', 'Straße'), f('PostalCode', 'PLZ'), f('City', 'Ort'), f('StateOrProvince', 'Bundesland'), f('CountryOrRegion', 'Land/Region')] },
            { title: 'Sonstiges', fields: [f('Notes', 'Notizen'), f('ResetPasswordOnNextLogon', 'Kennwort bei nächster Anmeldung ändern')] }
          ]
        }
      },
      actions: [
        { id: 'enableRemote', label: 'Remote-Postfach aktivieren', icon: 'inbox', when: o => o.RecipientTypeDetails === 'User', openForm: { type: 'remote-mailboxes', form: 'enable' } },
        { id: 'enableMailUser', label: 'Als E-Mail-Benutzer aktivieren', icon: 'user-check', when: o => o.RecipientTypeDetails === 'User', openForm: { type: 'mail-users', form: 'enable' } },
        { id: 'openRecipient', label: 'Empfänger öffnen', icon: 'external-link', when: o => o.RecipientTypeDetails && o.RecipientTypeDetails.indexOf('Remote') === 0, link: o => '#/remote-mailboxes/' + encodeURIComponent(o.Guid) }
      ],
      overview: ['DisplayName', 'UserPrincipalName', 'SamAccountName', 'RecipientTypeDetails', 'FirstName', 'LastName', 'Title', 'Department', 'Company', 'Office', 'Phone', 'MobilePhone', 'City', 'Manager', 'OrganizationalUnit', 'WhenCreated', 'WhenChanged']
    },
    {
      id: 'email-address-policies',
      title: 'E-Mail-Adressrichtlinien',
      noun: 'Richtlinie',
      icon: 'list',
      section: 'Organisation',
      description: 'Regeln, nach denen Exchange E-Mail-Adressen für Empfänger erzeugt. Änderungen werden erst mit "Anwenden" auf vorhandene Empfänger übertragen.',
      cmdlets: { get: 'Get-EmailAddressPolicy', new: 'New-EmailAddressPolicy', set: 'Set-EmailAddressPolicy', remove: 'Remove-EmailAddressPolicy' },
      noResultSize: true,
      noAnr: true,
      sortable: false,
      columns: [
        { prop: 'Name', label: 'Name' },
        { prop: 'Priority', label: 'Priorität' },
        { prop: 'IncludedRecipients', label: 'Empfänger' },
        { prop: 'EnabledPrimarySMTPAddressTemplate', label: 'Primäre Adresse' },
        { prop: 'RecipientFilterApplied', label: 'Angewendet', format: 'bool' }
      ],
      forms: {
        new: {
          title: 'Neue E-Mail-Adressrichtlinie',
          intro: 'Platzhalter: %g = Vorname, %s = Nachname, %i = Initialen, %m = Alias, %1g = erster Buchstabe des Vornamens.',
          sections: [
            { title: 'Allgemein', fields: [f('Name', 'Name', { required: true }), f('Priority', 'Priorität'), f('IncludedRecipients', 'Gilt für'), f('RecipientFilter', 'Eigener OPATH-Filter (statt "Gilt für")'), f('RecipientContainer', 'Nur Empfänger in OU')] },
            { title: 'Adressen', fields: [f('EnabledPrimarySMTPAddressTemplate', 'Vorlage primäre Adresse', { placeholder: '%g.%s@contoso.de' }), f('EnabledEmailAddressTemplates', 'Alle Adressvorlagen', { placeholder: 'SMTP:%g.%s@contoso.de\nsmtp:%m@contoso.mail.onmicrosoft.com' })] },
            { title: 'Bedingungen', fields: [f('ConditionalCompany', 'Firma'), f('ConditionalDepartment', 'Abteilung'), f('ConditionalStateOrProvince', 'Bundesland'), f('ConditionalCustomAttribute1', 'Benutzerdefiniertes Attribut 1')], collapsed: true }
          ]
        },
        set: {
          title: 'E-Mail-Adressrichtlinie bearbeiten',
          sections: [
            { title: 'Allgemein', fields: [f('Name', 'Name'), f('Priority', 'Priorität'), f('IncludedRecipients', 'Gilt für'), f('RecipientFilter', 'Eigener OPATH-Filter'), f('RecipientContainer', 'Nur Empfänger in OU')] },
            { title: 'Adressen', fields: [f('EnabledPrimarySMTPAddressTemplate', 'Vorlage primäre Adresse'), f('EnabledEmailAddressTemplates', 'Alle Adressvorlagen')] },
            { title: 'Bedingungen', fields: [f('ConditionalCompany', 'Firma'), f('ConditionalDepartment', 'Abteilung')], collapsed: true }
          ]
        }
      },
      actions: [
        { id: 'apply', label: 'Richtlinie anwenden', icon: 'play', cmdlet: 'Update-EmailAddressPolicy', primary: true, form: { title: 'Richtlinie auf Empfänger anwenden', intro: 'Aktualisiert die E-Mail-Adressen aller Empfänger, auf die diese Richtlinie zutrifft. Das kann je nach Größe dauern.', fields: [f('UpdateSecondaryAddressesOnly', 'Nur sekundäre Adressen aktualisieren'), f('FixMissingAlias', 'Fehlende Aliase ergänzen')] } }
      ],
      removeText: 'Entfernt die Richtlinie. Bereits vergebene Adressen bleiben erhalten.',
      overview: ['Name', 'Priority', 'IncludedRecipients', 'RecipientFilter', 'LdapRecipientFilter', 'EnabledPrimarySMTPAddressTemplate', 'EnabledEmailAddressTemplates', 'RecipientFilterApplied', 'WhenChanged']
    },
    {
      id: 'accepted-domains',
      title: 'Akzeptierte Domänen',
      noun: 'Domäne',
      icon: 'globe',
      section: 'Organisation',
      description: 'SMTP-Namensräume der Organisation. Sie sollten mit den benutzerdefinierten Domänen in Microsoft 365 übereinstimmen.',
      cmdlets: { get: 'Get-AcceptedDomain', new: 'New-AcceptedDomain', set: 'Set-AcceptedDomain', remove: 'Remove-AcceptedDomain' },
      noResultSize: true,
      noAnr: true,
      columns: [
        { prop: 'Name', label: 'Name' },
        { prop: 'DomainName', label: 'Domäne' },
        { prop: 'DomainType', label: 'Typ' },
        { prop: 'Default', label: 'Standard', format: 'bool' }
      ],
      forms: {
        new: { title: 'Neue akzeptierte Domäne', sections: [{ title: 'Domäne', fields: [f('Name', 'Name', { required: true }), f('DomainName', 'Domäne', { required: true }), f('DomainType', 'Typ')] }] },
        set: { title: 'Akzeptierte Domäne bearbeiten', sections: [{ title: 'Domäne', fields: [f('Name', 'Name'), f('DomainType', 'Typ'), f('MakeDefault', 'Als Standard festlegen')] }] }
      },
      overview: ['Name', 'DomainName', 'DomainType', 'Default', 'WhenChanged']
    }
  ]

  // Anzeigenamen für haeufige Eigenschaften (Detailansicht)
  const propertyLabels = {
    DisplayName: 'Anzeigename',
    Name: 'Name',
    Alias: 'Alias',
    PrimarySmtpAddress: 'Primäre SMTP-Adresse',
    RecipientTypeDetails: 'Empfängertyp',
    UserPrincipalName: 'UPN',
    SamAccountName: 'Anmeldename',
    RemoteRoutingAddress: 'Remote-Routing-Adresse',
    ExternalEmailAddress: 'Externe Adresse',
    ArchiveStatus: 'Archivstatus',
    HiddenFromAddressListsEnabled: 'In Adresslisten ausgeblendet',
    EmailAddressPolicyEnabled: 'Adressrichtlinie aktiv',
    RequireSenderAuthenticationEnabled: 'Nur authentifizierte Absender',
    OrganizationalUnit: 'Organisationseinheit',
    ExchangeGuid: 'Exchange-GUID',
    WhenCreated: 'Erstellt',
    WhenChanged: 'Geändert',
    GroupType: 'Gruppentyp',
    ManagedBy: 'Besitzer',
    MemberJoinRestriction: 'Beitreten',
    MemberDepartRestriction: 'Verlassen',
    FirstName: 'Vorname',
    LastName: 'Nachname',
    Title: 'Position',
    Department: 'Abteilung',
    Company: 'Firma',
    Office: 'Büro',
    Phone: 'Telefon',
    MobilePhone: 'Mobiltelefon',
    City: 'Ort',
    Manager: 'Vorgesetzte(r)',
    Priority: 'Priorität',
    IncludedRecipients: 'Gilt für',
    RecipientFilter: 'OPATH-Filter',
    LdapRecipientFilter: 'LDAP-Filter',
    EnabledPrimarySMTPAddressTemplate: 'Vorlage primäre Adresse',
    EnabledEmailAddressTemplates: 'Adressvorlagen',
    RecipientFilterApplied: 'Angewendet',
    DomainName: 'Domäne',
    DomainType: 'Typ',
    Default: 'Standard'
  }

  window.ERA_CONFIG = {
    f,
    recipientTypeLabels,
    propertyLabels,
    modes: {
      hybrid: {
        types,
        sections: ['Empfänger', 'Gruppen', 'Organisation'],
        logHeader: 'Add-PSSnapin Microsoft.Exchange.Management.PowerShell.RecipientManagement'
      }
    }
  }
})()
