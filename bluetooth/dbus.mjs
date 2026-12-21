// Kleiner D-Bus-Client, gerade genug für BlueZ, den Bluetooth-Dienst von Linux.
// Ohne fremde Pakete: Plugins dürfen nur ihren eigenen Ordner lesen und nichts nachinstallieren.
// Werte: Variant = [Signatur, Wert], a{sv} = Objekt aus Varianten, ay = Buffer.
import net from 'node:net';

const ALIGN = { y: 1, b: 4, n: 2, q: 2, i: 4, u: 4, x: 8, t: 8, d: 8, s: 4, o: 4, g: 1, a: 4, '(': 8, '{': 8, v: 1, h: 4 };
/** Ende des vollständigen Typs, der bei i beginnt */
function end(sig, i) {
  const c = sig[i];
  if (c === 'a') return end(sig, i + 1);
  if (c === '(' || c === '{') { let j = i + 1; while (sig[j] !== (c === '(' ? ')' : '}')) j = end(sig, j); return j + 1; }
  return i + 1;
}
export function split(sig) { const out = []; for (let i = 0; i < sig.length;) { const j = end(sig, i); out.push(sig.slice(i, j)); i = j; } return out; }

class Writer {
  constructor() { this.buf = Buffer.alloc(256); this.len = 0; }
  grow(n) { if (this.len + n > this.buf.length) { const b = Buffer.alloc(Math.max(this.buf.length * 2, this.len + n)); this.buf.copy(b); this.buf = b; } }
  align(n) { const p = (n - (this.len % n)) % n; this.grow(p); this.buf.fill(0, this.len, this.len + p); this.len += p; }
  raw(b) { this.grow(b.length); b.copy(this.buf, this.len); this.len += b.length; }
  num(kind, size, v) { this.align(size); this.grow(size); this.buf[`write${kind}`](v, this.len); this.len += size; }
  done() { return this.buf.subarray(0, this.len); }
}
export function write(w, sig, v) {
  const c = sig[0];
  switch (c) {
    case 'y': w.num('UInt8', 1, v); break;
    case 'b': w.num('UInt32LE', 4, v ? 1 : 0); break;
    case 'n': w.num('Int16LE', 2, v); break;
    case 'q': w.num('UInt16LE', 2, v); break;
    case 'i': w.num('Int32LE', 4, v); break;
    case 'u': case 'h': w.num('UInt32LE', 4, v); break;
    case 'x': w.num('BigInt64LE', 8, BigInt(v)); break;
    case 't': w.num('BigUInt64LE', 8, BigInt(v)); break;
    case 'd': w.num('DoubleLE', 8, v); break;
    case 's': case 'o': { const b = Buffer.from(String(v)); w.num('UInt32LE', 4, b.length); w.raw(b); w.raw(Buffer.from([0])); break; }
    case 'g': { const b = Buffer.from(String(v)); w.num('UInt8', 1, b.length); w.raw(b); w.raw(Buffer.from([0])); break; }
    case 'v': { write(w, 'g', v[0]); write(w, v[0], v[1]); break; }
    case '(': { w.align(8); split(sig.slice(1, -1)).forEach((t, i) => write(w, t, v[i])); break; }
    case 'a': {
      const inner = sig.slice(1);
      w.num('UInt32LE', 4, 0); const at = w.len - 4;
      w.align(ALIGN[inner[0]]); const start = w.len;
      if (inner === 'y') w.raw(Buffer.from(v));
      else if (inner[0] === '{') { const [k, t] = split(inner.slice(1, -1)); for (const [key, val] of Object.entries(v)) { w.align(8); write(w, k, key); write(w, t, val); } }
      else for (const x of v) write(w, inner, x);
      w.buf.writeUInt32LE(w.len - start, at); break;
    }
    default: throw new Error(`D-Bus-Typ ${c} fehlt`);
  }
}

class Reader {
  constructor(buf, le = true, pos = 0) { this.buf = buf; this.le = le; this.pos = pos; }
  align(n) { this.pos += (n - (this.pos % n)) % n; }
  num(kind, size) { this.align(size); const v = this.buf[`read${kind}${size > 1 ? (this.le ? 'LE' : 'BE') : ''}`](this.pos); this.pos += size; return v; }
}
export function read(r, sig) {
  const c = sig[0];
  switch (c) {
    case 'y': return r.num('UInt8', 1);
    case 'b': return r.num('UInt32', 4) === 1;
    case 'n': return r.num('Int16', 2);
    case 'q': return r.num('UInt16', 2);
    case 'i': return r.num('Int32', 4);
    case 'u': case 'h': return r.num('UInt32', 4);
    case 'x': return Number(r.num('BigInt64', 8));
    case 't': return Number(r.num('BigUInt64', 8));
    case 'd': return r.num('Double', 8);
    case 's': case 'o': { const n = r.num('UInt32', 4), s = r.buf.toString('utf8', r.pos, r.pos + n); r.pos += n + 1; return s; }
    case 'g': { const n = r.num('UInt8', 1), s = r.buf.toString('utf8', r.pos, r.pos + n); r.pos += n + 1; return s; }
    case 'v': { const t = read(r, 'g'); return read(r, t); }
    case '(': { r.align(8); return split(sig.slice(1, -1)).map((t) => read(r, t)); }
    case 'a': {
      const inner = sig.slice(1), n = r.num('UInt32', 4); r.align(ALIGN[inner[0]]); const stop = r.pos + n;
      if (inner === 'y') { const b = Buffer.from(r.buf.subarray(r.pos, stop)); r.pos = stop; return b; }
      if (inner[0] === '{') { const [k, t] = split(inner.slice(1, -1)), o = {}; while (r.pos < stop) { r.align(8); const key = read(r, k); o[key] = read(r, t); } return o; }
      const out = []; while (r.pos < stop) out.push(read(r, inner)); return out;
    }
    default: throw new Error(`D-Bus-Typ ${c} fehlt`);
  }
}

const FIELD = { path: [1, 'o'], interface: [2, 's'], member: [3, 's'], error: [4, 's'], replySerial: [5, 'u'], destination: [6, 's'], sender: [7, 's'], signature: [8, 'g'] };
const NAMES = Object.fromEntries(Object.entries(FIELD).map(([k, [n]]) => [n, k]));
/** Eine Nachricht als Bytes. type: 1 Aufruf, 2 Antwort, 3 Fehler, 4 Signal */
export function encode(m) {
  const body = new Writer(), sig = m.signature || '';
  split(sig).forEach((t, i) => write(body, t, m.body[i]));
  const b = body.done(), h = new Writer();
  h.raw(Buffer.from([0x6c, m.type, m.flags || 0, 1])); h.num('UInt32LE', 4, b.length); h.num('UInt32LE', 4, m.serial);
  const fields = Object.entries(FIELD).filter(([k]) => m[k] !== undefined && (k !== 'signature' || sig)).map(([k, [n, t]]) => [n, [t, m[k]]]);
  write(h, 'a(yv)', fields); h.align(8);
  return Buffer.concat([h.done(), b]);
}
/** Länge der ersten vollständigen Nachricht im Puffer, oder 0 */
export function size(buf) {
  if (buf.length < 16) return 0;
  const le = buf[0] === 0x6c, u = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o)), head = 16 + u(12);
  return head + ((8 - (head % 8)) % 8) + u(4);
}
export function decode(buf) {
  const le = buf[0] === 0x6c, r = new Reader(buf, le, 12), m = { type: buf[1], flags: buf[2], serial: le ? buf.readUInt32LE(8) : buf.readUInt32BE(8) };
  for (const [code, val] of read(r, 'a(yv)')) if (NAMES[code]) m[NAMES[code]] = val;
  r.align(8);
  const body = new Reader(buf.subarray(r.pos), le);
  m.body = split(m.signature || '').map((t) => read(body, t));
  return m;
}

/** Verbindung zum Systembus. Antwortet auf Aufrufe an eigene Objekte (zum Beispiel den Kopplungs-Agenten). */
export class Bus {
  constructor(sock) { this.sock = sock; this.serial = 0; this.wait = new Map(); this.objects = new Map(); this.buf = Buffer.alloc(0); }
  static connect(address = '') {
    const path = /path=([^,;]+)/.exec(address)?.[1] || address || '/run/dbus/system_bus_socket';
    return new Promise((ok, fail) => {
      const sock = net.connect(path), bus = new Bus(sock);
      let hello = '';
      const timer = setTimeout(() => { sock.destroy(); fail(new Error('Der Bluetooth-Dienst antwortet nicht')); }, 5000);
      sock.once('error', (e) => { clearTimeout(timer); fail(new Error(e.code === 'ENOENT' || e.code === 'ECONNREFUSED' ? 'Kein Bluetooth-Dienst gefunden' : e.code === 'EACCES' ? 'Kein Zugriff auf den Bluetooth-Dienst' : e.message)); });
      sock.on('connect', () => sock.write(`\0AUTH EXTERNAL ${Buffer.from(String(process.getuid?.() ?? 0)).toString('hex')}\r\n`));
      const auth = (d) => {
        hello += d.toString('latin1');
        if (!hello.includes('\r\n')) return;
        sock.off('data', auth);
        if (!hello.startsWith('OK')) { clearTimeout(timer); sock.destroy(); fail(new Error('Der Bluetooth-Dienst lässt Nido nicht hinein')); return; }
        sock.write('BEGIN\r\n'); sock.on('data', (c) => bus.feed(c)); sock.on('error', () => {}); sock.on('close', () => bus.closed());
        bus.call({ destination: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', interface: 'org.freedesktop.DBus', member: 'Hello' })
          .then(([name]) => { clearTimeout(timer); bus.name = name; ok(bus); }, (e) => { clearTimeout(timer); fail(e); });
      };
      sock.on('data', auth);
    });
  }
  call(m, ms = 25000) {
    return new Promise((ok, fail) => {
      const serial = ++this.serial, t = setTimeout(() => { this.wait.delete(serial); fail(new Error('Zeit abgelaufen')); }, ms);
      this.wait.set(serial, { ok: (v) => { clearTimeout(t); ok(v); }, fail: (e) => { clearTimeout(t); fail(e); } });
      this.sock.write(encode({ type: 1, serial, body: [], ...m }));
    });
  }
  /** Eigenes Objekt unter einem Pfad: Aufrufe daran bekommen eine leere Antwort, außer der Handler liefert etwas */
  serve(path, handler) { this.objects.set(path, handler); }
  feed(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (let n = size(this.buf); n && this.buf.length >= n; n = size(this.buf)) {
      const m = decode(this.buf.subarray(0, n)); this.buf = this.buf.subarray(n);
      if (m.type === 2 || m.type === 3) {
        const w = this.wait.get(m.replySerial); if (!w) continue; this.wait.delete(m.replySerial);
        if (m.type === 2) w.ok(m.body); else w.fail(Object.assign(new Error(m.body[0] || m.error), { name: m.error }));
      } else if (m.type === 1) {
        const h = this.objects.get(m.path), reply = { serial: ++this.serial, replySerial: m.serial, destination: m.sender };
        Promise.resolve(h ? h(m) : Promise.reject(new Error('Unbekanntes Objekt'))).then(
          (r) => this.sock.write(encode({ type: 2, ...reply, ...(r || { body: [] }) })),
          (e) => this.sock.write(encode({ type: 3, ...reply, error: 'org.bluez.Error.Rejected', signature: 's', body: [e.message] })));
      }
    }
  }
  closed() { for (const w of this.wait.values()) w.fail(new Error('Der Bluetooth-Dienst ist weg')); this.wait.clear(); this.onclose?.(); }
  close() { this.sock.destroy(); }
}
