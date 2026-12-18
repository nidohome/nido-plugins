// NAS: ist es an, wie voll ist es, aufwecken. Den Platz liest der Server über die verbundene Speicherquelle.
import { createSocket } from 'node:dgram';
import { connect } from 'node:net';

const PORTS = [445, 5000, 5001, 80, 443, 22, 2049];
const open = (host, port) => new Promise((ok, fail) => { const s = connect({ host, port, timeout: 2500 }); s.once('connect', () => { s.destroy(); ok(port); }); s.once('timeout', () => { s.destroy(); fail(); }); s.once('error', (e) => (e.code === 'ECONNREFUSED' ? ok(port) : fail(e))); });
const alive = (ip) => Promise.any(PORTS.map((p) => open(ip, p))).then(() => true, () => false);

export default {
  pollSec: 20,
  async poll(ctx, d) { if (!(await alive(d.address.ip))) throw new Error('Das NAS ist aus oder nicht im Netz'); return { on: true }; },
  async command(ctx, d) {
    const mac = String(d.address.mac || '').replace(/[^0-9a-f]/gi, '');
    if (mac.length !== 12) throw new Error('Zum Aufwecken fehlt die MAC-Adresse');
    const packet = Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(Buffer.from(mac, 'hex'))]);
    await new Promise((ok, fail) => {
      const s = createSocket('udp4'); s.on('error', fail);
      s.bind(0, () => { s.setBroadcast(true); let n = 0; const go = () => s.send(packet, 9, d.address.broadcast || '255.255.255.255', (e) => { if (e) { s.close(); fail(e); } else if (++n < 3) setTimeout(go, 100); else { s.close(); ok(); } }); go(); });
    });
  },
  actions: {
    async create(ctx, { ip, mac, name, sourceId }) {
      const host = String(ip || '').trim();
      if (!/^[\w.:-]+$/.test(host)) throw new Error('Gib die IP-Adresse des NAS ein');
      if (mac && String(mac).replace(/[^0-9a-f]/gi, '').length !== 12) throw new Error('Die MAC-Adresse hat 12 Zeichen, z. B. 00:11:32:AB:CD:EF');
      return { key: host, name: name || 'NAS', type: 'nas', brand: 'NAS', capabilities: mac ? ['wake'] : [], address: { ip: host, mac, sourceId }, state: { on: await alive(host) } };
    }
  }
};
