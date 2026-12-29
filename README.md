# Fahrtenbuch für Home Assistant

Tank- und Fahrtenbuch als eigene Seite in der Seitenleiste von Home Assistant.

- Tanken, Wäsche, Werkstatt, sonstige Kosten und monatliche Fixkosten
- Rechnungen und Dokumente als Foto oder PDF anhängen
- Zweiter Tank, auch AdBlue mit eigenem Verbrauch in l/1.000 km
- Vorrat und Reichweite für Kraftstoff und AdBlue, gerechnet mit der Tankgröße
- Kilometerstand und Tankfüllstand direkt aus dem Auto, zum Beispiel über die [Škoda-Integration](https://www.home-assistant.io/integrations/skoda/) von Home Assistant
- Fahrten von Hand oder automatisch über Bluetooth/Android Auto und den Standort des Handys
- Erinnerungen nach Datum oder Kilometerstand als Benachrichtigung am Handy
- Sensoren je Fahrzeug, zum Beispiel Kilometerstand, Verbrauch und Kosten
- Export und Import als ZIP und CSV, auch aus Fuelio
- Sicherung in Google Drive, wenn die Google-Drive-Integration eingerichtet ist

Benötigt Home Assistant 2026.12 oder neuer.

## Installation

1. In Home Assistant **Einstellungen → Marketplace** öffnen (früher HACS).
2. **Über Link hinzufügen** wählen und die Adresse dieses Repositorys einfügen.
3. **Installieren** wählen und Home Assistant neu starten, falls dazu aufgefordert wird.
4. Unter **Einstellungen → Geräte & Dienste → Integration hinzufügen** nach „Fahrtenbuch“ suchen, falls die Einrichtung nicht von selbst aufgeht.

## Wo liegen die Daten?

Alle Einträge und Belege liegen nur in deinem Home Assistant (`.storage/fahrtenbuch` und `fahrtenbuch/belege` im Konfigurationsordner) und sind Teil der normalen Sicherung. Dieses Repository enthält nur den Programmcode.

## Hinweis

Automatisch erkannte Fahrten sind eine Näherung aus den Standorten des Handys und kein Fahrtenbuch im steuerrechtlichen Sinn.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Enthält [fflate](https://github.com/101arrowz/fflate) (MIT) und die Schrift Barlow (SIL Open Font License, siehe `frontend/fonts/OFL.txt`).
