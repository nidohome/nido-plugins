# Nido Plugins

The plugins that ship with the [Nido Server](https://github.com/nidohome/nido-server). Each folder is one plugin.

| Plugin | What it does |
| --- | --- |
| [`bluetooth`](bluetooth/) Bluetooth | Philips Hue lamps directly over Bluetooth, without a bridge. Needs a Linux machine with Bluetooth. |
| [`demo`](demo/) Simulator | Made-up devices to try things out, with no hardware at all. |
| [`govee`](govee/) Govee | Govee lamps with LAN control turned on (Govee Home app, device settings). |
| [`hue`](hue/) Philips Hue | Lamps on your Hue Bridge, locally on your home network. |
| [`matter`](matter/) Matter | Matter devices of all brands through the Open Home Foundation Matter Server. |
| [`nas`](nas/) NAS | Shows whether the NAS is on and how full it is, and wakes it up (Wake-on-LAN). |
| [`nuki`](nuki/) Nuki | Nuki locks through the Nuki Bridge (local HTTP API). |
| [`shelly`](shelly/) Shelly | Switches, plugs, dimmers and blinds of generations 1 to 4. |
| [`webhook`](webhook/) Webhook | Your own devices with two web addresses: one for on, one for off. |
| [`wiz`](wiz/) WiZ | WiZ lamps and plugs directly on your Wi-Fi, without a cloud. |

To build your own, start with [nido-plugin-template](https://github.com/nidohome/nido-plugin-template).

## Structure

- `manifest.json`: id, version, permissions and settings. The folder has the same name as the id.
- `lang/en.json` (and other languages): translations. Texts in this repo are written in German, and the German text is the key: `{ "Die Lampe antwortet nicht": "The lamp isn't responding" }`. This covers the name, description and fields in the manifest as well as error messages. Placeholders are `{0}`, `{1}`: `"Shelly: Fehler {0}": "Shelly: error {0}"`. If an entry is missing, the German text stays.
- `index.mjs`: the code. It runs in its own process, may use the network and can only read its own folder.

For development, keep this folder next to `nido-server` and the server finds it on its own.

## Bluetooth

The `bluetooth` plugin talks to BlueZ, the Linux Bluetooth service, over the system bus (D-Bus). The small client for this is in `bluetooth/dbus.mjs` and uses no third-party packages.

- Runs on Linux with Bluetooth: home server, mini PC, Raspberry Pi, Nido OS. macOS, Windows and most NAS devices have no BlueZ.
- In a Docker container it needs `/run/dbus:/run/dbus:ro` (commented out in `nido-server/deploy/docker-compose.yml`).
- Hue lamps can only be paired while they are visible: in the Hue app under Settings, Voice assistants (Amazon Alexa or Google Home), or shortly after switching them on.
- The range is about one room. Each lamp holds exactly one connection, so scenes with many lamps are more reliable through the bridge.
- Tested against a simulated BlueZ (`nido-server/server/test/bluetooth.test.ts`), not yet with real lamps.

## Contributing

Bug reports, plugins, themes, code and test reports are welcome. The [contributing guide](https://github.com/nidohome/.github/blob/main/CONTRIBUTING.md) shows how to start, and you can reach us on [Discord](https://discord.gg/mFAbaxENmp).

## License

[MIT](LICENSE). You may copy, change and share this, also as a base for your own plugins.
