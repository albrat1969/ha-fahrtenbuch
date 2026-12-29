# Fahrtenbuch für Home Assistant

Tank- und Fahrtenbuch als eigene Seite in der Seitenleiste von Home Assistant.

- Tanken, Wäsche, Werkstatt, sonstige Kosten und monatliche Fixkosten
- Rechnungen und Dokumente als Foto oder PDF anhängen
- Zweiter Tank, auch AdBlue mit eigenem Verbrauch in l/1.000 km
- Vorrat und Reichweite für Kraftstoff und AdBlue, gerechnet mit der Tankgröße
- Elektroautos mit Akkustand in Prozent und kWh sowie Reichweite
- Kilometerstand, Tank- oder Akkustand und Reichweite direkt aus dem Auto, zum Beispiel über die [Škoda-Integration](https://www.home-assistant.io/integrations/skoda/) von Home Assistant
- Fahrten von Hand oder automatisch über Bluetooth/Android Auto und den Standort des Handys
- Statistik wahlweise mit oder ohne Kaufpreis des Fahrzeugs
- Laden zu Hause automatisch eintragen, gemessen am Energiezähler der Wallbox und mit eigenem Strompreis
- Jahresbericht als PDF
- Karte mit der gefahrenen Strecke bei automatisch erkannten Fahrten
- Zugriff je Fahrzeug für ausgewählte Benutzer von Home Assistant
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

## Zugriff

Administratoren haben immer Zugriff auf alle Fahrzeuge. Andere Benutzer sehen und bearbeiten nur Fahrzeuge, die beim Fahrzeug für sie freigegeben sind. Die Sensoren eines Fahrzeugs sind in Home Assistant für alle Benutzer sichtbar, lassen sich aber je Fahrzeug abschalten.

Die Kartenbilder stammen von OpenStreetMap und werden über Home Assistant geladen.

## Hinweis

Automatisch erkannte Fahrten sind eine Näherung aus den Standorten des Handys und kein Fahrtenbuch im steuerrechtlichen Sinn.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Enthält [Leaflet](https://leafletjs.com) (BSD-2-Clause), [fflate](https://github.com/101arrowz/fflate) (MIT) und die Schrift Barlow (SIL Open Font License, siehe `frontend/fonts/OFL.txt`).
