# M365 Exchange Tool

Übersichtliche Desktop-Oberfläche zum Verwalten von **Exchange Online** (Microsoft 365) und, optional, von **Exchange-Hybrid-Empfängern** im lokalen Active Directory. Läuft als einzelne **EXE** ohne Installation oder als PowerShell-Skript.

![Postfach-Details im Cloud-Betrieb](docs/mailbox.png)

- **Cloud-Betrieb (Standard):** Verbindung per `Connect-ExchangeOnline` (Modul *ExchangeOnlineManagement*). Für reine Microsoft 365-Umgebungen und alle cloudverwalteten Postfächer.
- **Hybrid-Betrieb:** Empfänger im lokalen AD über die *Recipient Management Tools* der Exchange Management Tools (ohne laufenden Exchange Server).

Umgeschaltet wird oben rechts: Wolke = Cloud-Betrieb, Server mit Wolke = Hybrid-Betrieb (Tooltip erklärt beides). Die Oberfläche ist standardmäßig **englisch** und lässt sich auf **Deutsch** umschalten, hell oder dunkel.

## Cloud-Betrieb (Exchange Online)

| Bereich | Was die Oberfläche bietet |
| --- | --- |
| Anmeldung | Interaktiv mit MFA (optional im Systembrowser, `-DisableWAM`), Gerätecode, Zertifikat (App-only), Partner-Mandanten (`-DelegatedOrganization`), Sovereign Clouds |
| Übersicht | Anzahl Benutzer-/freigegebene Postfächer, Räume, Gruppen, Kontakte; Warnung bei **externen Weiterleitungen**; Schnellaktionen |
| Postfächer | Liste mit Typfiltern; Details mit Speicherbelegung (Postfach und Archiv), Identität, Zustellung, Compliance, Kontaktdaten |
| Berechtigungen | Vollzugriff (mit AutoMapping), Senden als, Senden im Auftrag, **Kalenderberechtigungen** (lokalisierter Kalenderordner wird automatisch ermittelt, Stellvertretung) |
| Abwesenheit | An/Aus/zeitgesteuert, interne und externe Antwort, Besprechungen ablehnen |
| Weiterleitung & Regeln | Postfachweiterleitung setzen/entfernen, Posteingangsregeln mit Hinweis auf Weiterleitungen, aktivieren/deaktivieren/entfernen |
| Protokolle & Geräte | OWA, MAPI, Outlook mobil, ActiveSync, EWS, POP, IMAP, SMTP AUTH; mobile Geräte inklusive Konto- oder Gerätelöschung |
| Räume & Geräte | Buchungsrichtlinie (`Get/Set-CalendarProcessing`) |
| Ordner | Ordner nach Größe |
| Gruppen | Verteilergruppen, dynamische Gruppen (berechnete Mitglieder), Microsoft 365-Gruppen (Besitzer und Mitglieder) |
| Nachrichtenfluss | **Nachrichtenablaufverfolgung** (`Get-MessageTraceV2` mit Verlauf), Transportregeln, Quarantäne (freigeben/löschen) |
| Weitere | E-Mail-Benutzer, Kontakte, akzeptierte Domänen, Aufbewahrungsrichtlinien |
| Alle Cmdlets | **Jedes** Cmdlet der Exchange-Online-Sitzung mit allen Parametersätzen, inklusive Befehlsvorschau |

Welche Cmdlets angeboten werden, ergibt sich aus Ihrer Sitzung (RBAC): Fehlen Rechte, blendet das Tool die betroffenen Seiten und Aktionen aus.

## Hybrid-Betrieb

Bildet alle Cmdlets des Snap-ins `Microsoft.Exchange.Management.PowerShell.RecipientManagement` ab: Remote-Postfächer, E-Mail-Benutzer, E-Mail-Kontakte, Verteilergruppen mit Mitgliedern, E-Mail-Adressrichtlinien, AD-Benutzer und akzeptierte Domänen.

## PowerShell-Konsole

Die Oberfläche steuert ausschließlich PowerShell: Jede Aktion ist ein Cmdlet-Aufruf in der PowerShell-Sitzung des Tools (Exchange Online bzw. Snap-in). Über das Terminal-Symbol oben rechts (oder `Strg+Ö`) öffnet sich unten die **PowerShell-Konsole**:

- **Live-Ansicht:** jeder ausgeführte Befehl in echter PowerShell-Syntax, mit Ausgabe, Warnungen, Fehlern, Dauer und Herkunft (Oberfläche, eigene Eingabe, System, z. B. `Connect-ExchangeOnline`). Filter, Kopieren als Skript.
- **Eigene Befehle:** beliebige PowerShell-Befehle inklusive Pipelines und Variablen in derselben Sitzung wie die Oberfläche (gleiche Exchange-Verbindung). Enter führt aus, Umschalt+Enter fügt eine Zeile ein, ↑/↓ blättert im Verlauf. Befehle, die etwas verändern können, fragen vorher nach und landen im Audit-Protokoll.
- **Echtes PowerShell-Fenster (Windows):** „PowerShell-Fenster öffnen“ startet ein `powershell.exe`-Fenster, das alle Befehle live mitschreibt und ebenfalls eigene Eingaben annimmt (einfach lostippen).
- Mit dem Startparameter `-DisableConsoleInput` bleibt nur die Live-Ansicht, eigene Eingaben sind gesperrt.

![PowerShell-Konsole](docs/console.png)

## Vorsichtsmodus, Änderungsprüfung und Änderungsprotokoll

Oben rechts sitzen zwei Schalter, die standardmäßig **an** sind (die Einstellung merkt sich das Tool):

- **Vorsicht** (Vorsichtsmodus): Vor jeder Änderung erscheint ein Dialog mit dem Hinweis, dass die produktive Umgebung (Mandant bzw. lokales AD) sofort geändert wird, einer Beschreibung in Klartext und dem PowerShell-Befehl. *Bestätigen* oder *Abbrechen*. Das gilt für Formulare, Schalter, Schaltflächen und für ändernde Befehle in der PowerShell-Konsole.
- **Prüfen** (Änderungen prüfen): Nach jeder Änderung ruft das Tool den Wert mit dem passenden `Get-`-Cmdlet neu ab und vergleicht ihn. An der Stelle der Änderung erscheint ein Ladekreis, danach ein Haken (bestätigt) oder ein Kreuz (Abweichung, mit Details). Berechtigungen, Gruppenmitglieder, Regeln, neue und entfernte Objekte werden gezielt geprüft. Weicht der Wert ab, wird nach kurzer Wartezeit noch einmal gelesen (Exchange Online übernimmt manche Änderungen verzögert).
- **Änderungsprotokoll** (Uhr-Symbol oder Seite *Änderungsprotokoll*): kompakte Liste aller Änderungen der Sitzung mit Prüfergebnis, umschaltbar zwischen **Klartext** und **PowerShell**-Befehlen, kopierbar.

![Vorsichtsmodus](docs/careful.png)

## Voraussetzungen

- Windows 10/11 oder Windows Server mit **Windows PowerShell 5.1** (in Windows enthalten). Für das App-Fenster wird **Microsoft Edge** verwendet; fehlt Edge, öffnet sich der Standardbrowser.
- **Cloud-Betrieb:** Modul ExchangeOnlineManagement (aktuelle 3.x-Version), einmalig:
  ```powershell
  Install-Module ExchangeOnlineManagement -Scope CurrentUser
  ```
  Ein Konto mit passender Exchange-Rolle (z. B. Exchange-Administrator, für Teilaufgaben auch Empfängerverwaltung).
- **Hybrid-Betrieb (optional):** Exchange Management Tools von Exchange Server SE (oder Exchange 2019 ab CU12) und Mitgliedschaft in *Recipient Management EMT* bzw. Domain Admin. Hintergrund: [Manage recipients with Management tools](https://learn.microsoft.com/exchange/manage-hybrid-exchange-recipients-with-management-tools).

## Start

### Als EXE

`M365ExchangeTool.exe` starten. Die EXE entpackt die App beim ersten Start nach `%LOCALAPPDATA%\M365ExchangeTool\app\<Version>` (bei jedem Start per SHA-256 geprüft) und öffnet ein eigenes Fenster ohne Konsole. Wird das Fenster geschlossen, beendet sich das Tool.

```text
M365ExchangeTool.exe              normaler Start
M365ExchangeTool.exe -DemoMode    Beispieldaten, nichts wird geändert
M365ExchangeTool.exe -Port 8080   fester Port
```

Protokolle: `%LOCALAPPDATA%\M365ExchangeTool\app.log` (Start/Fehler) und `…\logs\audit-JJJJ-MM.jsonl` (alle Änderungen).

Hinweis: Mit PS2EXE erzeugte EXE-Dateien sind nicht signiert. SmartScreen und manche Virenscanner warnen deshalb. Im Unternehmen die EXE mit dem eigenen Codesignaturzertifikat signieren (`Set-AuthenticodeSignature`).

### Als Skript

```powershell
.\Start-M365ExchangeTool.ps1                # Standardbrowser
.\Start-M365ExchangeTool.ps1 -AppWindow     # eigenes Fenster (Edge-App-Modus)
.\Start-M365ExchangeTool.ps1 -DemoMode      # Beispieldaten (läuft auch mit PowerShell 7 unter Linux/macOS)
.\Start-M365ExchangeTool.ps1 -Port 8080 -NoBrowser   # Link wird im Fenster angezeigt
.\Start-M365ExchangeTool.ps1 -AuditLogPath D:\Logs\M365Tool   # oder -NoAuditLog
```

## EXE bauen

Automatisch: Jeder Push baut die EXE per GitHub Actions (`.github/workflows/build.yml`, Download unter *Actions → Artifacts*). Ein Tag `v*` erstellt zusätzlich ein Release. Vorher laufen alle Tests unter Windows PowerShell 5.1 und PowerShell 7.

Lokal:

```powershell
Install-Module ps2exe -Scope CurrentUser     # einmalig
.\build\Build-Exe.ps1                        # -> dist\M365ExchangeTool.exe (+ .sha256)
```

## Sicherheit

- Der Webserver lauscht nur auf `localhost` und läuft mit den Rechten des angemeldeten Benutzers. Anmeldedaten für Exchange Online verarbeitet ausschließlich das Microsoft-Modul (MSAL); das Tool sieht weder Kennwort noch Token.
- **Sitzungsschlüssel:** 256 Bit aus dem kryptografischen Zufallsgenerator, nur über das URL-Fragment übergeben, im Browser nur im `sessionStorage` gehalten, in konstanter Zeit geprüft.
- **CSRF und DNS-Rebinding:** Jede API-Anfrage braucht den Header `X-ERA-Token` und `Content-Type: application/json`; der `Host`-Header muss `localhost`/`127.0.0.1` sein.
- **Keine Code-Ausführung aus Formulareingaben:** Die Oberfläche ruft nur Cmdlets der jeweiligen Quelle auf (Whitelist: Exchange-Online-Sitzung bzw. Snap-in), Anmelde-Cmdlets sind ausgenommen. Parameter werden gegen die Metadaten geprüft und per Splatting übergeben, nie als Befehlstext. Freien PowerShell-Code gibt es nur bewusst über die Konsole (abschaltbar mit `-DisableConsoleInput`); er ist wie alle Endpunkte an den Sitzungsschlüssel gebunden.
- **Getrennte Betriebsarten:** Cloud und Hybrid laufen in eigenen Runspaces. Gleichnamige Cmdlets (`Get-User` usw.) können sich nicht überschneiden.
- **Browser-Härtung:** strenge Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, Permissions-Policy. Alle Ausgaben werden HTML-escaped.
- **Nachvollziehbarkeit:** Jede Änderung wird mit Betriebsart, Mandant, Konto, Rechner und Befehl ins Audit-Protokoll geschrieben.

## Hinweise zu Änderungen bei Microsoft

- **Nachrichtenablaufverfolgung:** `Get-MessageTrace` wird durch `Get-MessageTraceV2` ersetzt (max. 10 Tage pro Abfrage, 90 Tage rückwirkend). Das Tool nutzt V2 und fällt nur bei Bedarf auf die alte Version zurück.
- **EWS** wird in Exchange Online ab Oktober 2026 schrittweise abgeschaltet. Auf der Seite *Protokolle & Geräte* lässt sich EWS je Postfach prüfen und abschalten.
- **WAM-Anmeldung:** Neuere ExchangeOnlineManagement-Versionen melden sich über den Windows-Kontomanager an. Hängt das Anmeldefenster, die Option „Anmeldung im Systembrowser“ (`-DisableWAM`) verwenden.
- **Hybrid:** Exchange 2019 wird seit 14.10.2025 nicht mehr unterstützt (Nachfolger Exchange Server SE). Cloud-verwaltete Remote-Postfächer (`IsExchangeCloudManaged`) und per SOA-Transfer übernommene Objekte werden in Exchange Online gepflegt, nicht mehr lokal.

## Aufbau

```
Start-M365ExchangeTool.ps1        Einstieg: Webserver, API, je ein Worker-Runspace für Cloud und Hybrid
lib/ERA.Core.psm1                 Cmdlet-Katalog, Parameterprüfung, Ausführung, Serialisierung
lib/ConsoleViewer.ps1             Echtes PowerShell-Fenster (Live-Mitschrift und Eingabe)
demo/MockExchangeOnline.psm1      Attrappe für Exchange Online (Demo-Modus)
demo/MockRecipientManagement.psm1 Attrappe für das Hybrid-Snap-in (Demo-Modus)
web/                              Oberfläche (Bootstrap 5.3 im Fluent-Stil, Fluent UI System Icons, ohne Build-Schritt)
web/js/config.js, config-cloud.js Empfängertypen, Felder und Aktionen je Betriebsart
web/js/app.js, cloud.js           App-Kern bzw. Seiten des Cloud-Betriebs
web/js/psconsole.js               PowerShell-Konsole (Dock unten)
web/js/guard.js                   Vorsichtsmodus, Änderungsprüfung, Änderungsprotokoll
web/js/i18n.js                    Übersetzungen (Englisch Standard, Deutsch als Quelle)
build/                            EXE-Build (PS2EXE) und App-Symbol
tests/                            Smoke-Test (Kern) und API-Test (Server, beide Betriebsarten)
```

## Tests

```powershell
.\tests\Invoke-SmokeTest.ps1
.\tests\Invoke-ApiTest.ps1
```

## Herkunft und Lizenz

Weiterentwicklung von [ExchangeRecipientAdmin](https://github.com/spgoodman/ExchangeRecipientAdmin) von Steve Goodman, wie das Original unter der [MIT-Lizenz](LICENSE). Bootstrap und die Fluent UI System Icons von Microsoft stehen ebenfalls unter MIT (siehe `web/vendor/*/LICENSE`).
