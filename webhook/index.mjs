// Eigene Geräte per Web-Adresse
const ok = (u) => /^https?:\/\//i.test(u || '');
export default {
  pollSec: 3600,
  async command(ctx, d, c) {
    const url = c.on ? d.address.onUrl : d.address.offUrl;
    if (!ok(url)) throw new Error('Für diese Aktion ist keine Adresse hinterlegt');
    const r = await fetch(url, { method: d.address.method === 'POST' ? 'POST' : 'GET', signal: AbortSignal.timeout(8000) }).catch(() => { throw new Error('Die Adresse antwortet nicht'); });
    if (!r.ok) throw new Error(`Die Adresse antwortet mit Fehler ${r.status}`);
  },
  actions: {
    create(ctx, { name, onUrl, offUrl, method }) {
      if (!name) throw new Error('Gib dem Gerät einen Namen');
      if (!ok(onUrl) || !ok(offUrl)) throw new Error('Beide Adressen müssen mit http:// oder https:// anfangen');
      return { key: crypto.randomUUID(), name, type: 'switch', brand: 'Webhook', capabilities: ['on'], address: { onUrl, offUrl, method } };
    }
  }
};
