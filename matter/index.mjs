// Matter über den python-matter-server (JSON über WebSocket, Standard ws://127.0.0.1:5580/ws)
const C = { basic: 40, onoff: 6, level: 8, power: 47, lock: 257, cover: 258, thermo: 513, color: 768, temp: 1026, hum: 1029, occ: 1030, bool: 69 };
const nodes = new Map(), waiting = new Map();
let ws = null, ready = false, info = null, seq = 0, retry = 2000, timer = null, stopped = false, why = 'Keine Verbindung zum Matter-Server';

const eps = (a, cl) => [...new Set(Object.keys(a).filter((k) => k.split('/')[1] === String(cl)).map((k) => Number(k.split('/')[0])))].sort((x, y) => (x || 999) - (y || 999));
const at = (a, ep, cl, id) => a[`${ep}/${cl}/${id}`];
const hsToHex = (hue, sat) => { const h = (hue / 254) * 6, s = sat / 254, f = (n) => { const k = (n + h) % 6; return Math.round((1 - s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0'); }; return `#${f(5)}${f(3)}${f(1)}`; };
const hexToHs = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: Math.round((h / 6) * 254), saturation: max ? Math.round((d / max) * 254) : 0 };
};
function call(command, args = {}, ms = 13000) {
  return new Promise((ok, fail) => {
    if (!ws || ws.readyState !== 1) return fail(new Error(why));
    const id = String(++seq), t = setTimeout(() => { waiting.delete(id); fail(new Error('Der Matter-Server antwortet nicht')); }, ms);
    waiting.set(id, { ok, fail, t });
    ws.send(JSON.stringify({ message_id: id, command, args }));
  });
}
function state(a, ep) {
  const s = {}, v = (cl, id) => at(a, ep, cl, id);
  if (typeof v(C.onoff, 0) === 'boolean') s.on = v(C.onoff, 0);
  if (typeof v(C.level, 0) === 'number') s.brightness = Math.max(1, Math.round((v(C.level, 0) / 254) * 100));
  const mode = v(C.color, 8);
  if (mode === 0 && typeof v(C.color, 0) === 'number') Object.assign(s, { color: hsToHex(v(C.color, 0), v(C.color, 1)), colorMode: 'color' });
  if (mode === 2 && v(C.color, 7) > 0) Object.assign(s, { kelvin: Math.round(1e6 / v(C.color, 7)), colorMode: 'temp' });
  if (typeof v(C.cover, 14) === 'number') s.position = Math.round(100 - v(C.cover, 14) / 100);
  if (typeof v(C.thermo, 0) === 'number') s.temperature = v(C.thermo, 0) / 100;
  if (typeof v(C.thermo, 18) === 'number') s.targetTemp = v(C.thermo, 18) / 100;
  if (typeof v(C.temp, 0) === 'number') s.temperature = v(C.temp, 0) / 100;
  if (typeof v(C.hum, 0) === 'number') s.humidity = v(C.hum, 0) / 100;
  if (typeof v(C.occ, 0) === 'number') s.motion = (v(C.occ, 0) & 1) === 1;
  if (typeof v(C.bool, 0) === 'boolean') s.open = !v(C.bool, 0); // Kontakt geschlossen = Fenster zu
  if ([1, 2, 3].includes(v(C.lock, 0))) s.locked = v(C.lock, 0) === 1;
  if ([0, 1].includes(v(C.lock, 3))) s.open = v(C.lock, 3) === 0;
  for (const p of eps(a, C.power)) if (typeof at(a, p, C.power, 12) === 'number') { s.battery = Math.round(at(a, p, C.power, 12) / 2); break; }
  return s;
}
function describe(n) {
  const a = n.attributes || {}, main = [C.lock, C.cover, C.thermo, C.onoff, C.temp, C.hum, C.occ, C.bool], used = new Set(), out = [];
  for (const cl of main) for (const ep of eps(a, cl)) {
    if (used.has(ep)) continue; used.add(ep);
    const has = (x) => eps(a, x).includes(ep), type = cl === C.lock ? 'lock' : cl === C.cover ? 'cover' : cl === C.thermo ? 'climate' : cl === C.onoff ? (has(C.level) ? 'light' : 'plug') : 'sensor';
    const color = at(a, ep, C.color, 65532) ?? 0, caps = type === 'lock' ? ['lock', ...((at(a, ep, C.lock, 65532) ?? 0) & (1 << 12) ? ['latch'] : [])] : type === 'cover' ? ['position'] : type === 'climate' ? ['targetTemp'] : type === 'sensor' ? []
      : ['on', ...(has(C.level) ? ['brightness'] : []), ...(color & 1 ? ['color'] : []), ...(color & 16 ? ['kelvin'] : [])];
    const label = at(a, 0, C.basic, 5) || at(a, 0, C.basic, 3) || 'Matter-Gerät';
    out.push({ key: `${n.node_id}-${ep}`, name: out.length ? `${label} ${out.length + 1}` : label, type, brand: at(a, 0, C.basic, 1) || 'Matter', model: at(a, 0, C.basic, 3), capabilities: caps, address: { node: n.node_id, ep }, state: state(a, ep) });
  }
  return out;
}
function push(ctx, n) { for (const d of ctx.devices) if (d.address.node === n.node_id) ctx.report(d.id, state(n.attributes || {}, d.address.ep), n.available, n.available ? undefined : 'Gerät ist laut Matter-Server offline'); }
function connect(ctx) {
  clearTimeout(timer); if (stopped) return;
  try { ws = new WebSocket(ctx.config.url); } catch { why = 'Die Adresse des Matter-Servers ist ungültig'; return; }
  const mine = ws;
  ws.onmessage = async (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.message_id === undefined && m.schema_version) {
      info = m;
      try { for (const n of await call('start_listening', {}, 30000)) { nodes.set(n.node_id, n); push(ctx, n); } ready = true; retry = 2000; } catch (err) { why = err.message; mine.close(); }
      return;
    }
    if (m.event) {
      if (m.event === 'node_added' || m.event === 'node_updated') { nodes.set(m.data.node_id, m.data); push(ctx, m.data); }
      else if (m.event === 'node_removed') { const n = nodes.get(m.data); nodes.delete(m.data); if (n) push(ctx, { ...n, available: false }); }
      else if (m.event === 'attribute_updated') { const [id, path, value] = m.data, n = nodes.get(id); if (n) { n.attributes = { ...n.attributes, [path]: value }; push(ctx, n); } }
      return;
    }
    const w = waiting.get(m.message_id); if (!w) return;
    waiting.delete(m.message_id); clearTimeout(w.t);
    if ('error_code' in m) w.fail(new Error(m.details || `Matter-Fehler ${m.error_code}`)); else w.ok(m.result);
  };
  ws.onerror = () => { why = 'Der Matter-Server ist nicht erreichbar'; };
  ws.onclose = () => {
    if (ws !== mine) return;
    ws = null; ready = false;
    for (const w of waiting.values()) { clearTimeout(w.t); w.fail(new Error(why)); } waiting.clear();
    for (const d of ctx.devices) ctx.report(d.id, {}, false, why);
    timer = setTimeout(() => connect(ctx), retry); retry = Math.min(60000, retry * 2);
  };
}
const invoke = (d, cluster, name, payload = {}, timed = false) => call('device_command', { node_id: d.address.node, endpoint_id: d.address.ep, cluster_id: cluster, command_name: name, payload, ...(timed ? { timed_request_timeout_ms: 10000 } : {}) });
const NOW = { transitionTime: 0, optionsMask: 0, optionsOverride: 0 };

export default {
  start(ctx) { connect(ctx); },
  stop() { stopped = true; clearTimeout(timer); ws?.close(); },
  devicesChanged(ctx) { for (const n of nodes.values()) push(ctx, n); },
  discover() { return [...nodes.values()].flatMap(describe); },
  async command(ctx, d, c) {
    if (!ready) throw new Error(why);
    const n = nodes.get(d.address.node);
    if (!n?.available) throw new Error('Gerät ist laut Matter-Server offline');
    const a = n.attributes || {}, f = at(a, d.address.ep, C.lock, 65532) ?? 0;
    // Schlösser mit „Unbolting“: UnboltDoor öffnet nur den Riegel, UnlockDoor zieht auch die Falle
    if (c.lock) return void (await invoke(d, C.lock, c.lock === 'lock' ? 'LockDoor' : c.lock === 'latch' ? 'UnlockDoor' : f & (1 << 12) ? 'UnboltDoor' : 'UnlockDoor', {}, true));
    if (c.position !== undefined) return void (await invoke(d, C.cover, 'GoToLiftPercentage', { liftPercent100thsValue: Math.round((100 - c.position) * 100) }));
    if (c.targetTemp !== undefined) return void (await call('write_attribute', { node_id: d.address.node, attribute_path: `${d.address.ep}/${C.thermo}/18`, value: Math.round(c.targetTemp * 100) }));
    if (c.on === false) return void (await invoke(d, C.onoff, 'Off'));
    if (c.brightness !== undefined) await invoke(d, C.level, 'MoveToLevelWithOnOff', { level: Math.max(1, Math.round((c.brightness / 100) * 254)), ...NOW });
    else await invoke(d, C.onoff, 'On');
    if (c.color) await invoke(d, C.color, 'MoveToHueAndSaturation', { ...hexToHs(c.color), ...NOW });
    else if (c.kelvin) await invoke(d, C.color, 'MoveToColorTemperature', { colorTemperatureMireds: Math.round(1e6 / c.kelvin), ...NOW });
  },
  actions: {
    status: () => ({ connected: ready, sdk: info?.sdk_version, bluetooth: info?.bluetooth_enabled, error: ready ? undefined : why }),
    /** Koppeln dauert bei echten Geräten oft 30 bis 90 Sekunden */
    async commission(ctx, { code }) {
      const ble = info?.bluetooth_enabled && (info.wifi_credentials_set || info.thread_credentials_set), raw = String(code || '').trim();
      const clean = raw.toUpperCase().startsWith('MT:') ? raw : raw.replace(/\D/g, '');
      if (!clean) throw new Error('Gib den Matter-Code vom Gerät ein');
      const n = await call('commission_with_code', { code: clean, network_only: !ble }, 180000).catch((e) => { throw new Error(`${e.message}${ble ? '' : '. Der Matter-Server hat kein Bluetooth, er kann nur Geräte koppeln, die schon im WLAN sind.'}`); });
      nodes.set(n.node_id, n);
      return describe(n);
    }
  }
};
