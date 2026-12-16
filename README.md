# Exchange Recipient Admin Center

Lokale Weboberfläche zum Verwalten von Exchange-Empfängern in **Exchange-Hybrid-Umgebungen ohne laufenden Exchange Server**.
Grundlage sind die *Recipient Management Tools* aus Exchange Server 2019 CU12 (und neuer), die die Exchange-Attribute direkt im lokalen Active Directory pflegen.

Die Oberfläche bildet **alle Cmdlets des Snap-ins** `Microsoft.Exchange.Management.PowerShell.RecipientManagement` ab:

| Bereich | Cmdlets |
| --- | --- |
| Remote-Postfächer | `Get/New/Enable/Set/Disable/Remove-RemoteMailbox` (inkl. freigegebene, Raum- und Gerätepostfächer, Onlinearchiv) |
| E-Mail-Benutzer | `Get/New/Enable/Set/Disable/Remove-MailUser` |
| E-Mail-Kontakte | `Get/New/Enable/Set/Disable/Remove-MailContact` |
| Verteilergruppen | `Get/New/Enable/Set/Disable/Remove-DistributionGroup` |
| Gruppenmitglieder | `Get/Add/Remove/Update-DistributionGroupMember` |
| E-Mail-Adressrichtlinien | `Get/New/Set/Remove/Update-EmailAddressPolicy` |
| AD-Benutzer | `Get-User`, `Set-User` |
| Akzeptierte Domänen | `Get-AcceptedDomain` |

Die Fachseiten zeigen die wichtigsten Felder übersichtlich gruppiert. **Jeder weitere Parameter** eines Cmdlets ist im jeweiligen Formular unter „Weitere Parameter“ erreichbar, und unter **Werkzeuge → Alle Cmdlets** lässt sich jedes Cmdlet des Snap-ins mit allen Parametersätzen direkt ausführen. Welche Cmdlets und Parameter angeboten werden, liest das Tool beim Start aus dem installierten Snap-in aus. Neue Cmdlets oder Parameter in künftigen CUs erscheinen also automatisch.

## Funktionen

- Übersicht mit Anzahl je Empfängertyp und Schnellaktionen
- Listen mit Suche (lokal und per `-Anr` im AD), Typfiltern, Sortierung und wählbarer `-ResultSize`
- Detailansicht je Objekt: Übersicht, alle Eigenschaften, E-Mail-Adressen (hinzufügen, entfernen, primär festlegen), Gruppenmitglieder
- AD-Benutzer ohne E-Mail direkt als Remote-Postfach oder E-Mail-Benutzer aktivieren
- Live-Vorschau des PowerShell-Befehls in jedem Formular (zum Lernen und Kopieren)
- Sicherheitsabfrage mit Befehlsanzeige vor jedem Deaktivieren oder Entfernen
- Sitzungsprotokoll aller ändernden Befehle, exportierbar als Skript
- Hell/Dunkel-Modus

## Voraussetzungen

- Windows mit **Windows PowerShell 5.1** (Snap-ins laufen nicht unter PowerShell 7)
- **Exchange Server 2019 CU12 oder neuer – Management Tools**
- Domain Admin oder Mitglied der Gruppe **Recipient Management EMT** (wird mit `Add-PermissionForEMT.ps1` aus `$env:ExchangeInstallPath\Scripts` angelegt)

Hintergrund: [Manage recipients in Exchange Hybrid environments using Management tools](https://learn.microsoft.com/exchange/manage-hybrid-exchange-recipients-with-management-tools)

## Start

```powershell
.\Start-ExchangeRecipientAdminCenter.ps1             # zufälliger Port, Browser öffnet sich
.\Start-ExchangeRecipientAdminCenter.ps1 -Port 8080  # fester Port
.\Start-ExchangeRecipientAdminCenter.ps1 -NoBrowser  # Browser nicht automatisch öffnen
```

Beendet wird über **Beenden** oben rechts oder mit `Strg+C` im PowerShell-Fenster.

### Demo-Modus (ohne Exchange)

```powershell
.\Start-ExchangeRecipientAdminCenter.ps1 -DemoMode
```

Lädt statt des Snap-ins eine Attrappe (`demo/MockRecipientManagement.psm1`) mit Beispieldaten der fiktiven Firma Contoso. Es wird nichts im Active Directory verändert. Der Demo-Modus läuft auch unter PowerShell 7 auf Linux und macOS. Die Attrappe kennt nur einen Teil der Parameter der echten Cmdlets.

## Sicherheit

- Der Webserver lauscht nur auf `localhost` und läuft mit den Rechten des angemeldeten Benutzers.
- Jede API-Anfrage braucht ein zufälliges Sitzungstoken (Header `X-ERA-Token`). Fremde Webseiten können so keine Befehle an den lokalen Server schicken (CSRF), und der `Host`-Header wird gegen DNS-Rebinding geprüft.
- Es werden ausschließlich Cmdlets aus dem Recipient-Management-Snap-in ausgeführt (Whitelist). Parameter werden gegen die Cmdlet-Metadaten geprüft und per Splatting übergeben, nie als zusammengesetzter Befehlstext.
- Kennwörter werden als `SecureString` übergeben und weder angezeigt noch protokolliert.

## Aufbau

```
Start-ExchangeRecipientAdminCenter.ps1   Einstieg: lädt Snap-in, startet Webserver, API-Routen
lib/ERA.Core.psm1                        Cmdlet-Katalog, Parameterprüfung, Ausführung, Serialisierung
demo/MockRecipientManagement.psm1        Attrappe für den Demo-Modus
tests/Invoke-SmokeTest.ps1               Schnelltest von ERA.Core gegen die Attrappe
web/index.html, web/css, web/js          Oberfläche (Bootstrap 5, ohne Build-Schritt)
web/js/config.js                         Beschreibung der Empfängertypen, Felder und Aktionen
web/vendor/                              Bootstrap 5.3 und Feather Icons (MIT)
```

API (nur localhost, mit Token): `GET /api/info`, `GET /api/commands`, `GET /api/command?name=…`, `POST /api/invoke`, `GET /api/log`, `POST /api/exit`.

## Tests

```powershell
.\tests\Invoke-SmokeTest.ps1
```

## Herkunft und Lizenz

Dieses Projekt ist eine Weiterentwicklung von [ExchangeRecipientAdmin](https://github.com/spgoodman/ExchangeRecipientAdmin) von Steve Goodman (siehe auch den [Artikel auf Practical 365](https://practical365.com/a-new-tool-to-manage-exchange-related-attributes-without-exchange-server/)). Es steht wie das Original unter der [MIT-Lizenz](LICENSE). Bootstrap und Feather Icons stehen ebenfalls unter MIT (siehe `web/vendor/*/LICENSE`).
