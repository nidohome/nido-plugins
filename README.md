# Nido Plugins

Die Plugins, die der [Nido Server](https://github.com/nidohome/nido-server) mitbringt. Jeder Ordner ist ein Plugin.

| Plugin | Wofür |
| --- | --- |
| [`bluetooth`](bluetooth/) Bluetooth | Philips-Hue-Lampen direkt per Bluetooth, ohne Bridge. Braucht einen Linux-Rechner mit Bluetooth. |
| [`demo`](demo/) Simulator | Ausgedachte Geräte zum Ausprobieren, ganz ohne Hardware. |
| [`govee`](govee/) Govee | Govee-Lampen mit eingeschalteter LAN-Steuerung (Govee Home App, Geräte-Einstellungen). |
| [`hue`](hue/) Philips Hue | Lampen an deiner Hue Bridge, lokal im Heimnetz. |
| [`matter`](matter/) Matter | Matter-Geräte aller Marken über den Open Home Foundation Matter Server. |
| [`nas`](nas/) NAS | Zeigt, ob das NAS an ist und wie voll es ist, und weckt es auf (Wake-on-LAN). |
| [`nuki`](nuki/) Nuki | Nuki-Schlösser über die Nuki Bridge (lokale HTTP-API). |
| [`shelly`](shelly/) Shelly | Schalter, Steckdosen, Dimmer und Rollos der Generationen 1 bis 4. |
| [`webhook`](webhook/) Webhook | Eigene Geräte mit zwei Web-Adressen: eine für an, eine für aus. |
| [`wiz`](wiz/) WiZ | WiZ-Lampen und Steckdosen direkt im WLAN, ohne Cloud. |

## Aufbau

- `manifest.json`: Kennung, Version, Rechte und Einstellungen. Der Ordner heißt wie die Kennung.
- `lang/en.json` (und weitere Sprachen): Übersetzungen. Geschrieben wird auf Deutsch, der deutsche Text ist der Schlüssel: `{ "Die Lampe antwortet nicht": "The lamp isn't responding" }`. Das gilt für Name, Beschreibung und Felder im Manifest und für Fehlermeldungen. Platzhalter heißen `{0}`, `{1}`: `"Shelly: Fehler {0}": "Shelly: error {0}"`. Fehlt ein Eintrag, bleibt der deutsche Text stehen.
- `index.mjs`: der Code. Er läuft in einem eigenen Prozess, darf ins Netzwerk und nur seinen eigenen Ordner lesen.

Zum Entwickeln muss dieser Ordner neben `nido-server` liegen, dann findet ihn der Server von selbst.

## Bluetooth

Das Plugin `bluetooth` spricht mit BlueZ, dem Bluetooth-Dienst von Linux, über den Systembus (D-Bus). Der kleine Client dafür steckt in `bluetooth/dbus.mjs`, ohne fremde Pakete.

- Läuft auf Linux mit Bluetooth: Homeserver, Mini-PC, Raspberry Pi, Nido OS. Auf macOS, Windows und den meisten NAS gibt es kein BlueZ.
- Im Docker-Container braucht es `/run/dbus:/run/dbus:ro` (steht auskommentiert in `nido-server/deploy/docker-compose.yml`).
- Hue-Lampen lassen sich nur koppeln, solange sie sichtbar sind: in der Hue-App unter Einstellungen, Sprachassistenten (Amazon Alexa oder Google Home), oder kurz nach dem Einschalten.
- Reichweite etwa ein Raum. Jede Lampe hält genau eine Verbindung, Szenen über viele Lampen laufen über die Bridge stabiler.
- Getestet gegen ein nachgebautes BlueZ (`nido-server/server/test/bluetooth.test.ts`), noch nicht mit echten Lampen.

## Lizenz

[MIT](LICENSE). Kopieren, ändern und weitergeben ist erlaubt, auch als Grundlage für eigene Plugins.
