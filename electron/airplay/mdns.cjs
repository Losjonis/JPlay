'use strict';
// Small multicast DNS responder (RFC 6762/6763), used when the Windows mDNS
// service cannot register JPlay through the native helper.
const dgram = require('node:dgram');

const MDNS_ADDR = '224.0.0.251';
const MDNS_PORT = 5353;
const TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33, ANY: 255 };

function encodeName(name) {
  const parts = name.replace(/\.$/, '').split('.');
  const bufs = [];
  for (const p of parts) {
    const b = Buffer.from(p, 'utf8');
    bufs.push(Buffer.from([Math.min(b.length, 63)]), b.subarray(0, 63));
  }
  bufs.push(Buffer.from([0]));
  return Buffer.concat(bufs);
}

function decodeName(buf, offset) {
  const labels = [];
  let pos = offset;
  let jumped = false;
  let end = offset;
  for (let guard = 0; guard < 128; guard++) {
    const len = buf[pos];
    if (len === undefined) throw new Error('bad name');
    if (len === 0) { if (!jumped) end = pos + 1; break; }
    if ((len & 0xc0) === 0xc0) {
      if (!jumped) end = pos + 2;
      pos = ((len & 0x3f) << 8) | buf[pos + 1];
      jumped = true;
      continue;
    }
    labels.push(buf.toString('utf8', pos + 1, pos + 1 + len));
    pos += 1 + len;
  }
  return { name: labels.join('.'), end };
}

function record(name, type, ttl, rdata, flush = true) {
  const n = encodeName(name);
  const head = Buffer.alloc(10);
  head.writeUInt16BE(type, 0);
  head.writeUInt16BE(flush ? 0x8001 : 0x0001, 2);
  head.writeUInt32BE(ttl, 4);
  head.writeUInt16BE(rdata.length, 8);
  return Buffer.concat([n, head, rdata]);
}

function txtData(txt) {
  const parts = Object.entries(txt).map(([k, v]) => {
    const b = Buffer.from(`${k}=${v}`, 'utf8');
    return Buffer.concat([Buffer.from([Math.min(b.length, 255)]), b.subarray(0, 255)]);
  });
  return parts.length ? Buffer.concat(parts) : Buffer.from([0]);
}

class MdnsResponder {
  constructor(log) {
    this.log = log || (() => {});
    this.services = [];
    this.socket = null;
    this.host = null;
    this.ipv4 = null;
    this.timers = [];
  }

  start({ host, ipv4 }) {
    this.host = host;
    this.ipv4 = ipv4;
    return new Promise((resolve, reject) => {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('error', (err) => { this.log('mdns error', err.message); reject(err); });
      sock.on('message', (msg, rinfo) => { try { this.onQuery(msg, rinfo); } catch { /* ignore malformed */ } });
      sock.bind(MDNS_PORT, () => {
        try {
          sock.addMembership(MDNS_ADDR, ipv4 || undefined);
          sock.setMulticastTTL(255);
          if (ipv4) sock.setMulticastInterface(ipv4);
          sock.setMulticastLoopback(true);
        } catch (e) { this.log('mdns membership', e.message); }
        this.socket = sock;
        resolve();
      });
    });
  }

  addService(svc) {
    this.services.push(svc);
    // announce twice, one second apart (RFC 6762 section 8.3)
    this.announce(svc, 4500);
    this.timers.push(setTimeout(() => this.announce(svc, 4500), 1000));
  }

  fullName(svc) { return `${svc.instance}.${svc.type}.local`; }

  recordsFor(svc, ttl) {
    const full = this.fullName(svc);
    const srv = Buffer.alloc(6);
    srv.writeUInt16BE(0, 0); srv.writeUInt16BE(0, 2); srv.writeUInt16BE(svc.port, 4);
    return {
      ptr: record(`${svc.type}.local`, TYPE.PTR, ttl, encodeName(full), false),
      srv: record(full, TYPE.SRV, ttl, Buffer.concat([srv, encodeName(this.host)])),
      txt: record(full, TYPE.TXT, ttl, txtData(svc.txt)),
      a: this.ipv4 ? record(this.host, TYPE.A, ttl, Buffer.from(this.ipv4.split('.').map(Number))) : null,
      enumPtr: record('_services._dns-sd._udp.local', TYPE.PTR, ttl, encodeName(`${svc.type}.local`), false),
    };
  }

  send(answers, additionals, target, id = 0) {
    if (!this.socket || !answers.length) return;
    const header = Buffer.alloc(12);
    header.writeUInt16BE(id, 0);
    header.writeUInt16BE(0x8400, 2);
    header.writeUInt16BE(answers.length, 6);
    header.writeUInt16BE(additionals.length, 10);
    const packet = Buffer.concat([header, ...answers, ...additionals]);
    const addr = target || { address: MDNS_ADDR, port: MDNS_PORT };
    this.socket.send(packet, addr.port, addr.address, () => {});
  }

  announce(svc, ttl) {
    const r = this.recordsFor(svc, ttl);
    this.send([r.ptr, r.srv, r.txt, ...(r.a ? [r.a] : [])], []);
  }

  onQuery(msg, rinfo) {
    if (msg.length < 12) return;
    const flags = msg.readUInt16BE(2);
    if (flags & 0x8000) return; // a response, not a query
    const qd = msg.readUInt16BE(4);
    let pos = 12;
    const answers = [];
    const additionals = [];
    let unicast = rinfo.port !== MDNS_PORT;
    const add = (list, rec) => { if (rec && !list.some((x) => x.equals(rec))) list.push(rec); };
    for (let i = 0; i < qd; i++) {
      const { name, end } = decodeName(msg, pos);
      const qtype = msg.readUInt16BE(end);
      const qclass = msg.readUInt16BE(end + 2);
      if (qclass & 0x8000) unicast = true;
      pos = end + 4;
      const lname = name.toLowerCase();
      for (const svc of this.services) {
        const r = this.recordsFor(svc, 4500);
        const full = this.fullName(svc).toLowerCase();
        const any = qtype === TYPE.ANY;
        if (lname === `${svc.type}.local`.toLowerCase() && (qtype === TYPE.PTR || any)) {
          add(answers, r.ptr); add(additionals, r.srv); add(additionals, r.txt); add(additionals, r.a);
        } else if (lname === full) {
          if (qtype === TYPE.SRV || any) { add(answers, r.srv); add(additionals, r.a); }
          if (qtype === TYPE.TXT || any) add(answers, r.txt);
        } else if (lname === this.host.toLowerCase() && (qtype === TYPE.A || any)) {
          add(answers, r.a);
        } else if (lname === '_services._dns-sd._udp.local' && (qtype === TYPE.PTR || any)) {
          add(answers, r.enumPtr);
        }
      }
    }
    if (!answers.length) return;
    if (unicast) this.send(answers, additionals, { address: rinfo.address, port: rinfo.port }, msg.readUInt16BE(0));
    if (!unicast || rinfo.port === MDNS_PORT) this.send(answers, additionals);
  }

  stop() {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    if (!this.socket) return;
    for (const svc of this.services) {
      const r = this.recordsFor(svc, 0); // goodbye packets
      this.send([r.ptr, r.srv, r.txt], []);
    }
    const sock = this.socket;
    this.socket = null;
    this.services = [];
    setTimeout(() => { try { sock.close(); } catch { /* ignore */ } }, 200);
  }
}

module.exports = { MdnsResponder };
