# Exchange Recipient Admin Center

Lokale Weboberfläche zum Verwalten von Exchange-Empfängern in **Exchange-Hybrid-Umgebungen ohne laufenden Exchange Server**.
Grundlage sind die *Recipient Management Tools* (Exchange Management Tools von Exchange Server SE bzw. Exchange 2019 ab CU12), die die Exchange-Attribute direkt im lokalen Active Directory pflegen.

Die Oberfläche ist standardmäßig **englisch** und lässt sich oben rechts auf **Deutsch** umschalten (die Wahl wird im Browser gespeichert).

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
- Audit-Protokoll auf der Festplatte (`logs/audit-JJJJ-MM.jsonl`), da die Recipient Management Tools selbst nichts protokollieren
- Englisch/Deutsch, Hell/Dunkel-Modus

## Voraussetzungen

- Windows mit **Windows PowerShell 5.1** (Snap-ins laufen nicht unter PowerShell 7)
- **Exchange Management Tools von Exchange Server SE** (empfohlen) oder Exchange Server 2019 ab CU12. Exchange 2019 wird seit dem 14.10.2025 nicht mehr von Microsoft unterstützt. Für neue Installationen daher die Management Tools von Exchange SE verwenden und aktuell halten.
- Domain Admin oder Mitglied der Gruppe **Recipient Management EMT** (wird mit `Add-PermissionForEMT.ps1` aus `$env:ExchangeInstallPath\Scripts` angelegt)

Hintergrund: [Manage recipients in Exchange Hybrid environments using Management tools](https://learn.microsoft.com/exchange/manage-hybrid-exchange-recipients-with-management-tools)

## Start

```powershell
.\Start-ExchangeRecipientAdminCenter.ps1             # zufälliger Port, Browser öffnet sich
.\Start-ExchangeRecipientAdminCenter.ps1 -Port 8080  # fester Port
.\Start-ExchangeRecipientAdminCenter.ps1 -NoBrowser  # Browser nicht öffnen, Link wird im Fenster angezeigt
.\Start-ExchangeRecipientAdminCenter.ps1 -AuditLogPath D:\Logs\ERA   # Audit-Protokoll an anderen Ort
.\Start-ExchangeRecipientAdminCenter.ps1 -NoAuditLog  # kein Audit-Protokoll schreiben
```

Der Browser wird mit einem Link der Form `http://localhost:<Port>/#token=…` geöffnet. Der Sitzungsschlüssel im Link gilt nur für diesen Start und sollte nicht weitergegeben werden. Wird das Skript aus dem Internet geladen, vorher `Unblock-File` ausführen oder es (im Unternehmen empfohlen) mit dem eigenen Codesignaturzertifikat signieren.

Beendet wird über **Beenden** oben rechts oder mit `Strg+C` im PowerShell-Fenster.

### Demo-Modus (ohne Exchange)

```powershell
.\Start-ExchangeRecipientAdminCenter.ps1 -DemoMode
```

Lädt statt des Snap-ins eine Attrappe (`demo/MockRecipientManagement.psm1`) mit Beispieldaten der fiktiven Firma Contoso. Es wird nichts im Active Directory verändert. Der Demo-Modus läuft auch unter PowerShell 7 auf Linux und macOS. Die Attrappe kennt nur einen Teil der Parameter der echten Cmdlets.

## Sicherheit

- Der Webserver lauscht nur auf `localhost` und läuft mit den Rechten des angemeldeten Benutzers.
- **Sitzungsschlüssel:** 256 Bit aus dem kryptografischen Zufallsgenerator, nur über das URL-Fragment übergeben (wird nie an einen Server gesendet), im Browser nur im `sessionStorage` des Tabs gehalten und in konstanter Zeit geprüft. Andere Benutzer auf demselben Rechner (RDS/Jump-Host) können den Schlüssel nicht vom Server abholen.
- **CSRF und DNS-Rebinding:** Jede API-Anfrage braucht den Header `X-ERA-Token` und `Content-Type: application/json`. Fremde Webseiten können das ohne CORS-Freigabe (gibt es nicht) nicht senden. Der `Host`-Header muss `localhost`/`127.0.0.1` sein.
- **Keine Code-Ausführung aus Eingaben:** Nur Cmdlets aus dem Recipient-Management-Snap-in sind erlaubt (Whitelist). Parameter werden gegen die Cmdlet-Metadaten geprüft und per Splatting übergeben, nie als zusammengesetzter Befehlstext (`Invoke-Expression` wird nicht verwendet).
- **Kennwörter** werden als `SecureString` übergeben und weder angezeigt noch protokolliert.
- **Browser-Härtung:** strenge Content-Security-Policy (keine Inline-Skripte, keine externen Quellen), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener/Resource-Policy`. Alle Ausgaben werden HTML-escaped.
- **Weitere Grenzen:** Anfragen über 1 MB werden abgelehnt, statische Dateien nur aus `web/` mit Schutz gegen Path-Traversal, Schreibzugriffe nur per POST.
- **Nachvollziehbarkeit:** Jede ändernde Aktion und jeder Fehler wird mit Benutzer, Rechner und Befehl ins Audit-Protokoll geschrieben.

## Hinweise zu Änderungen bei Microsoft

- **Exchange Server SE:** Nachfolger von Exchange 2019 (Support-Ende 14.10.2025). Das Snap-in heißt weiterhin `*RecipientManagement`. Das Tool erkennt es automatisch.
- **Cloud-verwaltete Remote-Postfächer** (`IsExchangeCloudManaged`, allgemein verfügbar seit Oktober 2025): Für so umgestellte Postfächer liegt die Hoheit über die Exchange-Attribute in Exchange Online. Änderungen daran müssen dort (`Set-Mailbox`) erfolgen. Lokale Änderungen mit diesem Tool werden nicht mehr synchronisiert.
- **SOA-Transfer für Benutzer, Gruppen und Kontakte** (über Microsoft Graph, `IsDirSynced = False`): Solche Objekte werden in der Cloud verwaltet. Lokale Änderungen wirken sich dort nicht mehr aus.
- **Letzten Exchange Server entfernen:** Wer die Recipient Management Tools nutzt, darf den letzten Exchange Server nur herunterfahren, nicht deinstallieren (`Setup /m:Uninstall` entfernt, was die Tools brauchen). Nach `CleanupActiveDirectoryEMT.ps1` entfällt die ca. 40-sekündige Verzögerung bei `New-/Set-RemoteMailbox`.

Quellen: [Manage recipients with Management tools](https://learn.microsoft.com/exchange/manage-hybrid-exchange-recipients-with-management-tools), [Decommission the last Exchange server](https://learn.microsoft.com/exchange/hybrid-deployment/decommission-last-exchange-server), [Cloud-managed remote mailboxes](https://techcommunity.microsoft.com/t5/exchange-team-blog/introducing-cloud-managed-remote-mailboxes-a-step-to-last/ba-p/4446042)

## Aufbau

```
Start-ExchangeRecipientAdminCenter.ps1   Einstieg: lädt Snap-in, startet Webserver, API-Routen
lib/ERA.Core.psm1                        Cmdlet-Katalog, Parameterprüfung, Ausführung, Serialisierung
demo/MockRecipientManagement.psm1        Attrappe für den Demo-Modus
tests/Invoke-SmokeTest.ps1               Schnelltest von ERA.Core gegen die Attrappe
web/index.html, web/css, web/js          Oberfläche (Bootstrap 5, ohne Build-Schritt)
web/js/config.js                         Beschreibung der Empfängertypen, Felder und Aktionen
web/js/i18n.js                           Übersetzungen (Englisch Standard, Deutsch als Quelle)
web/vendor/                              Bootstrap 5.3 und Feather Icons (MIT)
```

API (nur localhost, mit Token): `GET /api/info`, `GET /api/commands`, `GET /api/command?name=…`, `POST /api/invoke`, `GET /api/log`, `POST /api/exit`.

## Tests

```powershell
.\tests\Invoke-SmokeTest.ps1
```

## Herkunft und Lizenz

Dieses Projekt ist eine Weiterentwicklung von [ExchangeRecipientAdmin](https://github.com/spgoodman/ExchangeRecipientAdmin) von Steve Goodman (siehe auch den [Artikel auf Practical 365](https://practical365.com/a-new-tool-to-manage-exchange-related-attributes-without-exchange-server/)). Es steht wie das Original unter der [MIT-Lizenz](LICENSE). Bootstrap und Feather Icons stehen ebenfalls unter MIT (siehe `web/vendor/*/LICENSE`).
