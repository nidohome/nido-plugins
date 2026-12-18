// WiZ: JSON über UDP, Port 38899
import { createSocket } from 'node:dgram';

const num = (h, i) => parseInt(h.slice(i, i + 2), 16);
const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

function ask(ip, port, msg, timeout = 900, tries = 3) {
  return new Promise((ok, fail) => {
    const s = createSocket('udp4'), raw = Buffer.from(JSON.stringify(msg));
    let n = 0, timer;
    const end = (fn, v) => { clearTimeout(timer); try { s.close(); } catch {} fn(v); };
    const go = () => { if (n++ >= tries) return end(fail, new Error('Die Lampe antwortet nicht')); s.send(raw, port, ip, (e) => e && end(fail, e)); timer = setTimeout(go, timeout); };
    s.on('error', (e) => end(fail, e));
    s.on('message', (m) => {
      let j; try { j = JSON.parse(m.toString()); } catch { return; }
      if (j.method !== msg.method) return;
      if (j.error) return end(fail, new Error(`WiZ: ${j.error.message || 'Befehl abgelehnt'}`));
      end(ok, j.result || {});
    });
    go();
  });
}
function scan(cfg, ms = 2500) {
  return new Promise((ok) => {
    const s = createSocket('udp4'), found = new Map(), msg = Buffer.from('{"method":"getPilot","params":{}}');
    s.on('error', () => { try { s.close(); } catch {} ok(found); });
    s.on('message', (m, from) => { try { const r = JSON.parse(m.toString()).result; if (r?.mac) found.set(r.mac, { ip: from.address, port: from.port, pilot: r }); } catch {} });
    s.bind(0, () => {
      s.setBroadcast(true);
      const shout = () => s.send(msg, cfg.port, cfg.broadcast, () => {});
      shout(); const again = setInterval(shout, 700);
      setTimeout(() => { clearInterval(again); s.close(); ok(found); }, ms);
    });
  });
}
const state = (p) => ({
  on: Boolean(p.state),
  ...(p.dimming ? { brightness: p.dimming } : {}),
  ...(p.temp ? { kelvin: p.temp, colorMode: 'temp' } : {}),
  ...(p.r !== undefined && p.r + p.g + p.b > 0 ? { color: hex(p.r, p.g, p.b), colorMode: 'color' } : {}),
  ...(typeof p.pc === 'number' ? { powerW: p.pc / 1000 } : {})
});
async function describe(ip, port, pilot) {
  const c = await ask(ip, port, { method: 'getSystemConfig', params: {} }).catch(() => ({})), m = c.moduleName || '';
  const plug = /SOCKET/i.test(m), color = /RGB/i.test(m) || (!m && pilot.r !== undefined), white = color || /SHTW/i.test(m) || (!m && pilot.temp !== undefined);
  return {
    key: pilot.mac, name: `${plug ? 'WiZ Steckdose' : 'WiZ Lampe'} ${pilot.mac.slice(-4).toUpperCase()}`, type: plug ? 'plug' : 'light', brand: 'WiZ', model: m || undefined,
    capabilities: plug ? ['on'] : ['on', 'brightness', ...(white ? ['kelvin'] : []), ...(color ? ['color'] : [])], address: { ip, port, mac: pilot.mac }, state: state(pilot)
  };
}
let lastScan = 0;

export default {
  pollSec: 8,
  async discover(ctx) { return Promise.all([...(await scan(ctx.config)).values()].map((f) => describe(f.ip, f.port, f.pilot))); },
  async poll(ctx, d) {
    try { return state(await ask(d.address.ip, d.address.port, { method: 'getPilot', params: {} })); }
    catch (e) {
      // Der Router hat der Lampe vielleicht eine neue IP gegeben: an der MAC wiedererkennen
      if (Date.now() - lastScan > 60000) {
        lastScan = Date.now();
        const found = await scan(ctx.config, 1500);
        for (const x of ctx.devices) { const f = found.get(x.address.mac); if (f && f.ip !== x.address.ip) ctx.setAddress(x.id, { ip: f.ip, port: f.port }); }
      }
      throw e;
    }
  },
  async command(ctx, d, c) {
    const p = {};
    if (c.on !== undefined) p.state = c.on;
    if (c.brightness !== undefined) p.dimming = Math.max(10, c.brightness);
    if (c.color) Object.assign(p, { r: num(c.color, 1), g: num(c.color, 3), b: num(c.color, 5) });
    else if (c.kelvin) p.temp = Math.max(2200, Math.min(6500, c.kelvin));
    await ask(d.address.ip, d.address.port, { method: 'setPilot', params: p });
    return p.dimming ? { brightness: p.dimming } : undefined;
  },
  actions: {
    async probe(ctx, { ip }) { const port = ctx.config.port; return describe(String(ip), port, await ask(String(ip), port, { method: 'getPilot', params: {} })); }
  }
};
