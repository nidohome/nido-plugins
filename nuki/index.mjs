// Nuki Bridge HTTP-API
async function api(ctx, path, q = {}) {
  const { ip, token } = ctx.config;
  if (!ip || !token) throw new Error('Trag zuerst IP und API-Token der Nuki Bridge ein');
  const r = await fetch(`http://${String(ip).replace(/[^\w.:-]/g, '')}:8080${path}?${new URLSearchParams({ ...q, token })}`, { signal: AbortSignal.timeout(path === '/lockAction' ? 14000 : 6000) }).catch(() => { throw new Error('Die Nuki Bridge antwortet nicht'); });
  if (r.status === 401) throw new Error('Der Nuki API-Token stimmt nicht');
  if (!r.ok) throw new Error(`Nuki: Fehler ${r.status}`);
  return r.json();
}
const state = (s = {}) => ({ ...([1, 3, 5, 6].includes(s.state) ? { locked: s.state === 1 } : {}), ...(s.batteryChargeState !== undefined ? { battery: s.batteryChargeState } : {}), ...([2, 3].includes(s.doorsensorState) ? { open: s.doorsensorState === 3 } : {}) });
let cache = null;
const list = (ctx) => { if (!cache || Date.now() - cache.at > 3000) cache = { at: Date.now(), data: api(ctx, '/list') }; return cache.data; };

export default {
  pollSec: 15,
  async discover(ctx) {
    if (!ctx.config.ip || !ctx.config.token) return [];
    return (await list(ctx)).map((l) => ({ key: String(l.nukiId), name: l.name || 'Haustür', type: 'lock', brand: 'Nuki', model: l.firmwareVersion, capabilities: ['lock', 'latch'], address: { nukiId: l.nukiId, deviceType: l.deviceType }, state: state(l.lastKnownState) }));
  },
  async poll(ctx, d) { const l = (await list(ctx)).find((x) => x.nukiId === d.address.nukiId); if (!l) throw new Error('Die Bridge kennt dieses Schloss nicht mehr'); return state(l.lastKnownState); },
  async command(ctx, d, c) {
    const r = await api(ctx, '/lockAction', { nukiId: d.address.nukiId, deviceType: d.address.deviceType ?? 0, action: { unlock: 1, lock: 2, latch: 3 }[c.lock] });
    cache = null;
    if (!r.success) throw new Error('Das Schloss hat den Befehl nicht bestätigt');
    return r.batteryChargeState !== undefined ? { battery: r.batteryChargeState } : undefined;
  }
};
