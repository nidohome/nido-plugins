// Philips Hue über die lokale Bridge-API (v1)
import { createSocket } from 'node:dgram';

const clean = (ip) => String(ip || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
async function req(ip, path, method = 'GET', body) {
  const r = await fetch(`http://${ip}/api${path}`, { method, body: body && JSON.stringify(body), headers: body && { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000) }).catch(() => { throw new Error('Die Hue Bridge antwortet nicht'); });
  const j = await r.json(), err = Array.isArray(j) && j.find((x) => x.error)?.error;
  if (err) throw Object.assign(new Error(err.type === 101 ? 'Drück erst den runden Knopf auf der Bridge, dann noch einmal koppeln' : err.type === 1 ? 'Die Bridge kennt Nido nicht mehr, bitte neu koppeln' : `Hue: ${err.description}`), { type: err.type });
  return j;
}
/** Fragt per mDNS im eigenen Netz, ganz ohne den Hue-Suchdienst im Internet */
function findBridges(ms = 2500) {
  return new Promise((ok) => {
    const s = createSocket({ type: 'udp4', reuseAddr: true }), ips = new Set(), label = (x) => Buffer.concat([Buffer.from([x.length]), Buffer.from(x)]);
    const q = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), label('_hue'), label('_tcp'), label('local'), Buffer.from([0, 0, 12, 0x80, 1])]);
    s.on('error', () => ok([]));
    s.on('message', (m, from) => { if (m.includes('_hue')) ips.add(from.address); });
    s.bind(0, () => { s.send(q, 5353, '224.0.0.251', () => {}); setTimeout(() => s.send(q, 5353, '224.0.0.251', () => {}), 800); setTimeout(() => { s.close(); ok([...ips]); }, ms); });
  });
}
const toHs = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: Math.round((h / 6) * 65535), sat: max ? Math.round((d / max) * 254) : 0 };
};
const fromHs = (hue, sat) => { const h = (hue / 65535) * 6, s = sat / 254, f = (n) => { const k = (n + h) % 6; return Math.round((1 - s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0'); }; return `#${f(5)}${f(3)}${f(1)}`; };
const state = (s) => ({
  on: Boolean(s.on), ...(s.bri ? { brightness: Math.max(1, Math.round((s.bri / 254) * 100)) } : {}),
  ...(s.colormode === 'ct' && s.ct ? { kelvin: Math.round(1e6 / s.ct), colorMode: 'temp' } : {}),
  ...((s.colormode === 'hs' || s.colormode === 'xy') && s.hue !== undefined ? { color: fromHs(s.hue, s.sat), colorMode: 'color' } : {})
});
let cache = null;
function lights(ctx) {
  const { ip, username } = ctx.config;
  if (!ip || !username) throw new Error('Die Hue Bridge ist noch nicht gekoppelt');
  // Eine Anfrage für alle Lampen statt einer je Lampe, die Bridge verträgt nicht viele
  if (!cache || Date.now() - cache.at > 2000) cache = { at: Date.now(), data: req(clean(ip), `/${username}/lights`) };
  return cache.data;
}

export default {
  pollSec: 5,
  async discover(ctx) {
    if (!ctx.config.ip || !ctx.config.username) return [];
    return Object.entries(await lights(ctx)).map(([id, l]) => {
      const plug = /plug/i.test(l.type), color = l.state.hue !== undefined, ct = l.state.ct !== undefined;
      return { key: l.uniqueid || id, name: l.name, type: plug ? 'plug' : 'light', brand: 'Philips Hue', model: l.productname || l.modelid, address: { light: id },
        capabilities: ['on', ...(l.state.bri !== undefined ? ['brightness'] : []), ...(ct ? ['kelvin'] : []), ...(color ? ['color'] : [])], state: state(l.state) };
    });
  },
  async poll(ctx, d) {
    const l = (await lights(ctx))[d.address.light];
    if (!l) throw new Error('Die Bridge kennt diese Lampe nicht mehr');
    if (l.state.reachable === false) throw new Error('Die Lampe hat keinen Strom');
    return state(l.state);
  },
  async command(ctx, d, c) {
    const p = {};
    if (c.on !== undefined) p.on = c.on;
    if (c.brightness !== undefined) p.bri = Math.max(1, Math.round((c.brightness / 100) * 254));
    if (c.color) Object.assign(p, toHs(c.color)); else if (c.kelvin) p.ct = Math.max(153, Math.min(500, Math.round(1e6 / c.kelvin)));
    if (!ctx.config.username) throw new Error('Die Hue Bridge ist noch nicht gekoppelt');
    await req(clean(ctx.config.ip), `/${ctx.config.username}/lights/${d.address.light}/state`, 'PUT', p);
    cache = null;
  },
  actions: {
    async pair(ctx, { ip }) {
      const ips = [clean(ip || ctx.config.ip)].filter(Boolean), list = ips.length ? ips : await findBridges();
      if (!list.length) throw new Error('Keine Hue Bridge gefunden. Trag die IP-Adresse von Hand ein.');
      let last;
      for (const a of list) try {
        const r = await req(a, '', 'POST', { devicetype: 'nido#server' });
        ctx.setConfig({ ip: a, username: r[0].success.username });
        return { ok: true, ip: a };
      } catch (e) { last = e; }
      throw last;
    }
  }
};
