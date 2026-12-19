# Nido Plugins

Die Plugins, die der [Nido Server](https://github.com/nidohome/nido-server) mitbringt. Jeder Ordner ist ein Plugin.

| Plugin | Wofür |
| --- | --- |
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
- `index.mjs`: der Code. Er läuft in einem eigenen Prozess, darf ins Netzwerk und nur seinen eigenen Ordner lesen.

Zum Entwickeln muss dieser Ordner neben `nido-server` liegen, dann findet ihn der Server von selbst.
