// Bluetooth über BlueZ, den Bluetooth-Dienst von Linux. Als Erstes: Philips-Hue-Lampen direkt, ohne Bridge.
// Braucht einen Linux-Rechner mit Bluetooth, zum Beispiel einen Homeserver, Mini-PC oder Raspberry Pi.
import { Bus } from './dbus.mjs';

const BLUEZ = 'org.bluez', PROPS = 'org.freedesktop.DBus.Properties';
// Die Lampen-Schnittstelle von Hue. Lampen mit Bluetooth melden außerdem den Dienst FE0F von Signify.
const HUE = '932c32bd-0000-47a2-835a-a8d455b859dd', SIGNIFY = '0000fe0f-0000-1000-8000-00805f9b34fb';
const CH = { on: '932c32bd-0002-47a2-835a-a8d455b859dd', brightness: '932c32bd-0003-47a2-835a-a8d455b859dd', mired: '932c32bd-0004-47a2-835a-a8d455b859dd', xy: '932c32bd-0005-47a2-835a-a8d455b859dd' };
const MODEL = '00002a24-0000-1000-8000-00805f9b34fb';
const HOW = 'Mach die Lampe in der Hue-App sichtbar (Einstellungen, Sprachassistenten, Amazon Alexa oder Google Home, „Sichtbar machen“) oder schalte sie aus und wieder ein. Danach hat Nido ein paar Minuten Zeit zum Koppeln.';

let bus = null, connecting = null;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function connect(ctx) {
  if (bus) return bus;
  connecting ??= Bus.connect(process.env.NIDO_DBUS || '').then((b) => { bus = b; b.onclose = () => { bus = null; }; return b; }).finally(() => { connecting = null; });
  try { return await connecting; } catch (e) { throw new Error(`${e.message}. Bluetooth geht nur auf einem Linux-Rechner mit Bluetooth. Im Docker-Container braucht es dafür /run/dbus (siehe Anleitung).`); }
}
const call = (ctx, path, iface, member, signature = '', body = [], ms) => connect(ctx).then((b) => b.call({ destination: BLUEZ, path, interface: iface, member, signature, body }, ms));
async function objects(ctx) { const [o] = await call(ctx, '/', 'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects'); return o; }
const setProp = (ctx, path, iface, name, v) => call(ctx, path, PROPS, 'Set', 'ssv', [iface, name, v]);

async function adapter(ctx) {
  const all = await objects(ctx), path = Object.keys(all).find((p) => all[p]['org.bluez.Adapter1']);
  if (!path) throw new Error('Dieser Rechner hat kein Bluetooth. Ein USB-Stick mit Bluetooth reicht.');
  if (!all[path]['org.bluez.Adapter1'].Powered) await setProp(ctx, path, 'org.bluez.Adapter1', 'Powered', ['b', true]);
  return path;
}
const isHue = (d) => (d.UUIDs || []).some((u) => u === HUE || u === SIGNIFY) || /^hue /i.test(d.Name || '');
/** Sucht ein paar Sekunden nach Lampen in Reichweite */
async function scan(ctx, ms) {
  const a = await adapter(ctx);
  await call(ctx, a, 'org.bluez.Adapter1', 'SetDiscoveryFilter', 'a{sv}', [{ Transport: ['s', 'le'] }]).catch(() => {});
  await call(ctx, a, 'org.bluez.Adapter1', 'StartDiscovery').catch((e) => { if (!/InProgress/.test(e.name)) throw e; });
  await wait(ms);
  await call(ctx, a, 'org.bluez.Adapter1', 'StopDiscovery').catch(() => {});
  const all = await objects(ctx);
  return Object.entries(all).filter(([p, o]) => p.startsWith(`${a}/`) && o['org.bluez.Device1'] && isHue(o['org.bluez.Device1'])).map(([path, o]) => ({ path, ...o['org.bluez.Device1'] }));
}
const found = (d, model = '') => ({ key: d.Address.toLowerCase(), name: d.Alias || d.Name || 'Hue-Lampe', type: 'light', brand: 'Philips Hue', model: model || 'Bluetooth', address: { mac: d.Address, path: d.path, via: 'bluetooth' }, capabilities: ['on', 'brightness', 'kelvin', 'color'], state: {} });

/** Damit BlueZ beim Koppeln nicht nach einer Bestätigung fragt, die niemand geben kann */
let agent = false;
async function ensureAgent(ctx) {
  if (agent) return;
  const b = await connect(ctx);
  b.serve('/org/nidohome/agent', () => ({ body: [] }));
  await call(ctx, '/org/bluez', 'org.bluez.AgentManager1', 'RegisterAgent', 'os', ['/org/nidohome/agent', 'NoInputNoOutput']).catch((e) => { if (!/AlreadyExists/.test(e.name)) throw e; });
  agent = true;
}
/** Koppelt eine Lampe. Das klappt nur, solange sie sichtbar ist. */
async function pair(ctx, path) {
  await ensureAgent(ctx);
  await call(ctx, path, 'org.bluez.Device1', 'Pair', '', [], 30000).catch((e) => {
    if (/AlreadyExists/.test(e.name)) return;
    throw new Error(/AuthenticationFailed|AuthenticationRejected|ConnectionAttemptFailed|Failed/.test(e.name || '') ? `Die Lampe will sich nicht koppeln lassen. ${HOW}` : e.message);
  });
  await setProp(ctx, path, 'org.bluez.Device1', 'Trusted', ['b', true]).catch(() => {});
}
/** Verbindet eine gekoppelte Lampe und findet ihre Schalter */
const chars = new Map();
async function ready(ctx, d) {
  const path = d.address.path;
  let all = await objects(ctx), dev = all[path]?.['org.bluez.Device1'];
  if (!dev) throw new Error('Die Lampe ist außer Reichweite');
  if (!dev.Paired) throw new Error(`Die Lampe ist nicht gekoppelt. ${HOW}`);
  if (!dev.Connected || !dev.ServicesResolved) {
    await call(ctx, path, 'org.bluez.Device1', 'Connect', '', [], 20000).catch((e) => { throw new Error(/Failed|NotAvailable/.test(e.name || '') ? 'Die Lampe ist außer Reichweite oder ohne Strom' : e.message); });
    for (let i = 0; i < 40 && !dev?.ServicesResolved; i++) { await wait(250); all = await objects(ctx); dev = all[path]?.['org.bluez.Device1']; }
    chars.delete(path);
  }
  if (!chars.has(path)) {
    const m = {};
    for (const [p, o] of Object.entries(all)) { const c = o['org.bluez.GattCharacteristic1']; if (!c || !p.startsWith(`${path}/`)) continue; for (const [k, u] of Object.entries(CH)) if (c.UUID === u) m[k] = p; if (c.UUID === MODEL) m.model = p; }
    if (!m.on) throw new Error('Das ist keine Hue-Lampe mit Bluetooth-Steuerung');
    chars.set(path, m);
  }
  return chars.get(path);
}
const readChar = async (ctx, p) => (await call(ctx, p, 'org.bluez.GattCharacteristic1', 'ReadValue', 'a{sv}', [{}]))[0];
const writeChar = (ctx, p, bytes) => call(ctx, p, 'org.bluez.GattCharacteristic1', 'WriteValue', 'aya{sv}', [Buffer.from(bytes), {}]);

// ---- Farben: Hue rechnet in xy, Nido in #rrggbb ----
const lin = (c) => (c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92), gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export function toXy(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const X = r * 0.664511 + g * 0.154324 + b * 0.162028, Y = r * 0.283881 + g * 0.668433 + b * 0.047685, Z = r * 0.000088 + g * 0.07231 + b * 0.986039, s = X + Y + Z;
  return s ? [X / s, Y / s] : [0.3127, 0.329];
}
export function fromXy(x, y) {
  const Y = 1, X = (Y / y) * x, Z = (Y / y) * (1 - x - y);
  let rgb = [X * 1.656492 - Y * 0.354851 - Z * 0.255038, -X * 0.707196 + Y * 1.655397 + Z * 0.036152, X * 0.051713 - Y * 0.121364 + Z * 1.01153].map((c) => Math.max(0, c));
  const m = Math.max(...rgb, 1e-9); rgb = rgb.map((c) => gam(c / m));
  return `#${rgb.map((c) => Math.round(Math.min(1, c) * 255).toString(16).padStart(2, '0')).join('')}`;
}

export default {
  pollSec: 20,
  async discover(ctx) {
    const have = new Set(ctx.devices.map((d) => d.address?.mac?.toLowerCase()));
    return (await scan(ctx, 6000)).filter((d) => !have.has(d.Address.toLowerCase())).map((d) => found(d));
  },
  async poll(ctx, d) {
    const c = await ready(ctx, d), s = {};
    s.on = (await readChar(ctx, c.on))[0] === 1;
    if (c.brightness) s.brightness = Math.max(1, Math.round(((await readChar(ctx, c.brightness))[0] / 254) * 100));
    if (c.mired) { const v = await readChar(ctx, c.mired); if (v.length >= 2 && v.readUInt16LE(0)) { s.kelvin = Math.round(1e6 / v.readUInt16LE(0)); s.colorMode = 'temp'; } }
    if (c.xy && s.colorMode !== 'temp') { const v = await readChar(ctx, c.xy); if (v.length >= 4) { s.color = fromXy(v.readUInt16LE(0) / 0xffff, v.readUInt16LE(2) / 0xffff); s.colorMode = 'color'; } }
    return s;
  },
  async command(ctx, d, cmd) {
    const c = await ready(ctx, d), out = {};
    if (cmd.on !== undefined) { await writeChar(ctx, c.on, [cmd.on ? 1 : 0]); out.on = cmd.on; }
    if (cmd.brightness !== undefined && c.brightness) { await writeChar(ctx, c.brightness, [Math.max(1, Math.min(254, Math.round((cmd.brightness / 100) * 254)))]); out.brightness = cmd.brightness; }
    if (cmd.color && c.xy) {
      const [x, y] = toXy(cmd.color), b = Buffer.alloc(4); b.writeUInt16LE(Math.round(x * 0xffff), 0); b.writeUInt16LE(Math.round(y * 0xffff), 2);
      await writeChar(ctx, c.xy, b); Object.assign(out, { color: cmd.color, colorMode: 'color' });
    } else if (cmd.kelvin && c.mired) {
      const b = Buffer.alloc(2); b.writeUInt16LE(Math.max(153, Math.min(500, Math.round(1e6 / cmd.kelvin))), 0);
      await writeChar(ctx, c.mired, b); Object.assign(out, { kelvin: cmd.kelvin, colorMode: 'temp' });
    }
    return out;
  },
  actions: {
    /** Sucht Lampen in Reichweite und koppelt alle, die es gerade zulassen */
    async pair(ctx) {
      const list = await scan(ctx, 8000), have = new Set(ctx.devices.map((d) => d.address?.mac?.toLowerCase())), out = [], fails = [];
      for (const d of list.filter((x) => !have.has(x.Address.toLowerCase()))) {
        try {
          if (!d.Paired) await pair(ctx, d.path);
          const c = await ready(ctx, { address: { path: d.path } }), model = c.model ? (await readChar(ctx, c.model).catch(() => Buffer.alloc(0))).toString('utf8').replace(/\0/g, '') : '';
          const caps = ['on', ...(c.brightness ? ['brightness'] : []), ...(c.mired ? ['kelvin'] : []), ...(c.xy ? ['color'] : [])];
          out.push({ ...found(d, model), capabilities: caps });
        } catch (e) { fails.push(`${d.Alias || d.Name || d.Address}: ${e.message}`); }
      }
      if (!out.length) throw new Error(fails.length ? fails[0] : list.length ? 'Alle Lampen in Reichweite sind schon in Nido.' : `Keine Hue-Lampe in Reichweite gefunden. Sie muss nah genug am Server sein, meist im selben Raum. ${HOW}`);
      return out;
    }
  },
  stop() { bus?.close(); }
};
