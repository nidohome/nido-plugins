// Govee LAN-API: suchen an 239.255.255.250:4001, Antworten an 4002, Befehle an 4003
import { createSocket } from 'node:dgram';

let sock = null;
const seen = new Map(), waiting = new Map();
const send = (ip, port, cmd, data) => new Promise((ok, fail) => sock ? sock.send(JSON.stringify({ msg: { cmd, data } }), port, ip, (e) => (e ? fail(e) : ok())) : fail(new Error('Port 4002 ist belegt (läuft noch ein anderes Govee-Programm?)')));
const n2 = (v) => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0');
const state = (d) => ({ on: d.onOff === 1, ...(d.brightness ? { brightness: d.brightness } : {}), ...(d.colorTemInKelvin ? { kelvin: d.colorTemInKelvin, colorMode: 'temp' } : d.color ? { color: `#${n2(d.color.r)}${n2(d.color.g)}${n2(d.color.b)}`, colorMode: 'color' } : {}) });
async function status(ip) {
  for (let i = 0; i < 3; i++) {
    const p = new Promise((ok) => { const t = setTimeout(() => ok(null), 900); waiting.set(ip, (d) => { clearTimeout(t); ok(d); }); });
    await send(ip, 4003, 'devStatus', {});
    const d = await p; waiting.delete(ip);
    if (d) return d;
  }
  throw new Error('Die Govee-Lampe antwortet nicht. Ist in der Govee-App „LAN-Steuerung“ an?');
}
const scan = () => send('239.255.255.250', 4001, 'scan', { account_topic: 'reserve' });
let lastScan = 0;

export default {
  pollSec: 10,
  start(ctx) {
    return new Promise((ok) => {
      const s = createSocket({ type: 'udp4', reuseAddr: true });
      s.on('error', (e) => { ctx.log('Govee:', e.message); sock = null; ok(); });
      s.on('message', (m, from) => {
        let j; try { j = JSON.parse(m.toString()).msg; } catch { return; }
        if (j?.cmd === 'scan' && j.data?.device) {
          seen.set(j.data.device, { ip: from.address, sku: j.data.sku });
          for (const d of ctx.devices) if (d.address.device === j.data.device && d.address.ip !== from.address) ctx.setAddress(d.id, { ip: from.address });
        } else if (j?.cmd === 'devStatus' && j.data) waiting.get(from.address)?.(j.data);
      });
      s.bind(4002, () => { try { s.addMembership('239.255.255.250'); } catch {} sock = s; ok(); });
    });
  },
  stop() { sock?.close(); },
  async discover() {
    await scan(); await new Promise((r) => setTimeout(r, 1000)); await scan(); await new Promise((r) => setTimeout(r, 1500));
    return Promise.all([...seen].map(async ([device, x]) => ({ key: device.replace(/[^\w]/g, ''), name: `Govee ${x.sku || 'Lampe'}`, type: 'light', brand: 'Govee', model: x.sku, capabilities: ['on', 'brightness', 'color', 'kelvin'], address: { ip: x.ip, device }, state: await status(x.ip).then(state, () => ({})) })));
  },
  async poll(ctx, d) {
    try { return state(await status(d.address.ip)); }
    catch (e) { if (Date.now() - lastScan > 60000) { lastScan = Date.now(); await scan().catch(() => {}); } throw e; }
  },
  async command(ctx, d, c) {
    const ip = d.address.ip;
    if (c.on !== undefined) await send(ip, 4003, 'turn', { value: c.on ? 1 : 0 });
    if (c.brightness !== undefined) await send(ip, 4003, 'brightness', { value: c.brightness });
    if (c.color) await send(ip, 4003, 'colorwc', { color: { r: parseInt(c.color.slice(1, 3), 16), g: parseInt(c.color.slice(3, 5), 16), b: parseInt(c.color.slice(5, 7), 16) }, colorTemInKelvin: 0 });
    else if (c.kelvin) await send(ip, 4003, 'colorwc', { color: { r: 0, g: 0, b: 0 }, colorTemInKelvin: Math.max(2000, Math.min(9000, c.kelvin)) });
    // Govee bestätigt Befehle nicht. Eine Statusabfrage zeigt, ob die Lampe überhaupt da ist.
    await status(ip);
  }
};
