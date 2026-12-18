// Shelly: Gen 2 bis 4 über /rpc, Gen 1 über die alten Adressen. Ohne Cloud.
import { createSocket } from 'node:dgram';

async function get(ip, path) {
  const r = await fetch(`http://${ip}${path}`, { signal: AbortSignal.timeout(4000) }).catch(() => { throw new Error('Shelly antwortet nicht'); });
  if (r.status === 401) throw new Error('Dieser Shelly hat ein Passwort, das kann Nido noch nicht');
  if (!r.ok) throw new Error(`Shelly: Fehler ${r.status}`);
  return r.json();
}
function listen(services, ms = 3000) {
  return new Promise((ok) => {
    const s = createSocket({ type: 'udp4', reuseAddr: true }), ips = new Set(), label = (x) => Buffer.concat([Buffer.from([x.length]), Buffer.from(x)]);
    const ask = () => services.forEach((n) => s.send(Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), label(n), label('_tcp'), label('local'), Buffer.from([0, 0, 12, 0x80, 1])]), 5353, '224.0.0.251', () => {}));
    s.on('error', () => ok([]));
    s.on('message', (m, from) => { if (/shelly/i.test(m.toString('latin1'))) ips.add(from.address); });
    s.bind(0, () => { ask(); setTimeout(ask, 1000); setTimeout(() => { s.close(); ok([...ips]); }, ms); });
  });
}
async function describe(ip) {
  const i = await get(ip, '/shelly'), gen = i.gen || 1, base = { brand: 'Shelly', model: i.app || i.model || i.type }, mac = i.mac;
  const mk = (kind, ch, type, caps, name) => ({ ...base, key: `${mac}-${kind}${ch}`, name: name || `${i.name || `Shelly ${base.model || ''}`}${ch ? ` ${ch + 1}` : ''}`.trim(), type, capabilities: caps, address: { ip, gen, kind, ch, mac } });
  const out = [];
  if (gen >= 2) {
    const c = await get(ip, '/rpc/Shelly.GetConfig');
    for (const [k, v] of Object.entries(c)) {
      const m = /^(switch|light|rgb|rgbw|cct|cover):(\d+)$/.exec(k); if (!m) continue;
      const ch = Number(m[2]), type = m[1] === 'cover' ? 'cover' : m[1] === 'switch' ? (/plug/i.test(base.model || '') ? 'plug' : 'switch') : 'light';
      out.push(mk(m[1], ch, type, m[1] === 'cover' ? ['position'] : m[1] === 'switch' ? ['on'] : ['on', 'brightness', ...(m[1].startsWith('rgb') ? ['color'] : []), ...(m[1] === 'cct' ? ['kelvin'] : [])], v?.name));
    }
  } else {
    const s = await get(ip, '/status');
    if (s.rollers?.length) s.rollers.forEach((_, ch) => out.push(mk('roller', ch, 'cover', ['position'])));
    else if (s.lights?.length) s.lights.forEach((l, ch) => out.push(mk('light', ch, 'light', ['on', 'brightness', ...(l.red !== undefined ? ['color'] : [])])));
    else (s.relays || []).forEach((_, ch) => out.push(mk('relay', ch, /plug/i.test(base.model || '') ? 'plug' : 'switch', ['on'])));
  }
  return out;
}
const hex = (a) => '#' + a.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
async function read({ ip, gen, kind, ch }) {
  if (gen >= 2) {
    const s = (await get(ip, '/rpc/Shelly.GetStatus'))[`${kind}:${ch}`] || {};
    if (kind === 'cover') return { position: s.current_pos ?? (s.state === 'open' ? 100 : s.state === 'closed' ? 0 : undefined), powerW: s.apower };
    return { on: Boolean(s.output), ...(s.brightness !== undefined ? { brightness: Math.max(1, s.brightness) } : {}), ...(s.rgb ? { color: hex(s.rgb), colorMode: 'color' } : {}), ...(s.ct ? { kelvin: s.ct, colorMode: 'temp' } : {}), ...(s.apower !== undefined ? { powerW: s.apower } : {}), ...(s.aenergy ? { energyKwh: Math.round(s.aenergy.total) / 1000 } : {}) };
  }
  const s = await get(ip, '/status'), m = s.meters?.[ch];
  if (kind === 'roller') return { position: s.rollers[ch].current_pos };
  const l = kind === 'light' ? s.lights[ch] : s.relays[ch];
  return { on: Boolean(l.ison), ...(l.brightness ? { brightness: l.brightness } : l.gain ? { brightness: l.gain } : {}), ...(l.red !== undefined && l.mode !== 'white' ? { color: hex([l.red, l.green, l.blue]), colorMode: 'color' } : {}), ...(m ? { powerW: m.power, energyKwh: Math.round(m.total / 60) / 1000 } : {}) };
}

export default {
  pollSec: 6,
  async discover() { return (await Promise.allSettled((await listen(['_shelly', '_http'])).map(describe))).flatMap((r) => (r.status === 'fulfilled' ? r.value : [])); },
  async poll(ctx, d) { const s = await read(d.address); return Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)); },
  async command(ctx, d, c) {
    const { ip, gen, kind, ch } = d.address, q = new URLSearchParams();
    if (c.position !== undefined) { await get(ip, gen >= 2 ? `/rpc/Cover.GoToPosition?id=${ch}&pos=${c.position}` : `/roller/${ch}?go=to_pos&roller_pos=${c.position}`); return; }
    if (gen >= 2) {
      q.set('id', ch); if (c.on !== undefined) q.set('on', c.on);
      if (c.brightness !== undefined) q.set('brightness', c.brightness);
      if (c.color) q.set('rgb', JSON.stringify(rgb(c.color)));
      if (c.kelvin) q.set('ct', Math.max(2700, Math.min(6500, c.kelvin)));
      await get(ip, `/rpc/${{ switch: 'Switch', light: 'Light', rgb: 'RGB', rgbw: 'RGBW', cct: 'CCT' }[kind]}.Set?${q}`);
      return;
    }
    if (c.on !== undefined) q.set('turn', c.on ? 'on' : 'off');
    if (c.brightness !== undefined) { q.set('brightness', c.brightness); q.set('gain', c.brightness); }
    if (c.color) { const [r, g, b] = rgb(c.color); q.set('mode', 'color'); q.set('red', r); q.set('green', g); q.set('blue', b); }
    await get(ip, `/${kind}/${ch}?${q}`);
  },
  actions: { probe: (ctx, { ip }) => describe(String(ip).replace(/[^\w.:-]/g, '')) }
};
