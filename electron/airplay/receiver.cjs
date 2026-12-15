'use strict';
// AirPlay screen-mirroring receiver (AirPlay "legacy" mirroring protocol, as used by
// iOS/iPadOS Screen Mirroring). Protocol details follow the open-source
// RPiPlay / UxPlay projects (GPL-3.0).
const net = require('node:net');
const dgram = require('node:dgram');
const crypto = require('node:crypto');
const os = require('node:os');
const { EventEmitter } = require('node:events');

const bplist = require('./bplist.cjs');
const { FairPlaySession } = require('./fairplay.cjs');
const { AudioDecoder } = require('./audio-decoder.cjs');

const SERVER_VERSION = '220.68';
const MODEL = 'AppleTV3,2';
const AIRPLAY_PI = '2e388006-13ba-4041-9a67-25dd4a43d536';
const DISPLAY_UUID = 'e0ff8a27-6738-3d56-8a16-cc53aacee925';

// Feature bits announced to senders (screen mirroring + audio, legacy pairing, FairPlay)
const FEATURE_BITS = [1, 2, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 25, 27, 28, 30];
const FEATURES = FEATURE_BITS.reduce((acc, b) => acc | (1 << b), 0) >>> 0;
const FEATURES_STR = `0x${FEATURES.toString(16).toUpperCase()},0x0`;

const sha512 = (...parts) => {
  const h = crypto.createHash('sha512');
  for (const p of parts) h.update(p);
  return h.digest();
};

// ---- key helpers (raw 32-byte keys <-> Node KeyObjects) ----
const b64u = (b) => Buffer.from(b).toString('base64url');
function edPrivateFromSeed(seed, publicRaw) {
  return crypto.createPrivateKey({ key: { kty: 'OKP', crv: 'Ed25519', d: b64u(seed), x: b64u(publicRaw) }, format: 'jwk' });
}
function edPublicFromRaw(raw) {
  return crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: b64u(raw) }, format: 'jwk' });
}
function xPublicFromRaw(raw) {
  return crypto.createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x: b64u(raw) }, format: 'jwk' });
}
function rawPublic(keyObject) {
  return Buffer.from(keyObject.export({ format: 'jwk' }).x, 'base64url');
}

function createIdentity() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const jwk = privateKey.export({ format: 'jwk' });
  const mac = crypto.randomBytes(6);
  mac[0] = (mac[0] & 0xfe) | 0x02; // locally administered, unicast
  return { seed: jwk.d, publicKey: rawPublic(publicKey).toString('hex'), mac: mac.toString('hex') };
}

function parseRequests(conn, onRequest) {
  // RTSP/HTTP request framing on a persistent TCP connection
  while (true) {
    const headerEnd = conn.buffer.indexOf('\r\n\r\n');
    if (headerEnd < 0) {
      if (conn.buffer.length > 65536) throw new Error('header too large');
      return;
    }
    const head = conn.buffer.toString('latin1', 0, headerEnd);
    const lines = head.split('\r\n');
    const [method, url, protocol] = lines[0].split(' ');
    const headers = {};
    for (const line of lines.slice(1)) {
      const i = line.indexOf(':');
      if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
    const length = parseInt(headers['content-length'] || '0', 10) || 0;
    if (length > 4 * 1024 * 1024) throw new Error('body too large');
    if (conn.buffer.length < headerEnd + 4 + length) return;
    const body = conn.buffer.subarray(headerEnd + 4, headerEnd + 4 + length);
    conn.buffer = conn.buffer.subarray(headerEnd + 4 + length);
    onRequest({ method, url, protocol: protocol || 'RTSP/1.0', headers, body: Buffer.from(body) });
  }
}

class Session extends EventEmitter {
  // One AirPlay client connection (RTSP control channel plus its media streams)
  constructor(receiver, socket) {
    super();
    this.receiver = receiver;
    this.socket = socket;
    this.remoteAddress = socket.remoteAddress.replace(/^::ffff:/, '');
    this.buffer = Buffer.alloc(0);
    this.fairplay = new FairPlaySession();
    this.pairing = { secret: null, ourX: null, theirX: null, theirEd: null, verified: false };
    this.aesKey = null;
    this.aesIv = null;
    this.client = { name: '', model: '', deviceId: '' };
    this.timing = null;
    this.mirror = null;
    this.audio = null;
    this.active = false;
    this.closed = false;
  }

  log(...args) { this.receiver.log(`[${this.remoteAddress}]`, ...args); }

  async handle(req) {
    const res = { status: 200, reason: 'OK', headers: {}, body: null };
    const route = `${req.method} ${req.url}`;
    try {
      if (req.method === 'GET' && req.url === '/info') this.onInfo(req, res);
      else if (route === 'POST /pair-setup') this.onPairSetup(req, res);
      else if (route === 'POST /pair-verify') this.onPairVerify(req, res);
      else if (route === 'POST /fp-setup') this.onFpSetup(req, res);
      else if (req.method === 'OPTIONS') res.headers.Public = 'SETUP, RECORD, FLUSH, TEARDOWN, OPTIONS, GET_PARAMETER, SET_PARAMETER';
      else if (req.method === 'SETUP') await this.onSetup(req, res);
      else if (req.method === 'RECORD') { res.headers['Audio-Latency'] = '11025'; res.headers['Audio-Jack-Status'] = 'connected; type=analog'; }
      else if (req.method === 'GET_PARAMETER') this.onGetParameter(req, res);
      else if (req.method === 'SET_PARAMETER') this.onSetParameter(req, res);
      else if (req.method === 'FLUSH') { if (this.audio) this.audio.lastSeq = null; }
      else if (req.method === 'TEARDOWN') this.onTeardown(req, res);
      else if (route === 'POST /feedback' || route === 'POST /audioMode') { /* heartbeat / audio mode */ }
      else { res.status = 404; res.reason = 'Not Found'; }
    } catch (err) {
      this.log('error handling', route, err.message);
      res.status = 500; res.reason = 'Internal Server Error'; res.body = null;
    }
    const info = req.body.length ? ` body=${req.body.length}B[${req.body.subarray(0, 16).toString('hex')}]` : '';
    const ct = req.headers['content-type'] ? ` ct=${req.headers['content-type']}` : '';
    let extra = '';
    if (req.method === 'SETUP' && req.body.length) { try { extra = ' plist=' + JSON.stringify(bplist.parse(req.body), (k, v) => (Buffer.isBuffer(v) || (v && v.type === 'Buffer') ? `<${(v.data || v).length}B>` : typeof v === 'bigint' ? v.toString() : v)).slice(0, 600); } catch { /* ignore */ } }
    this.log(`${req.method} ${req.url} ${req.protocol}${ct}${info} ua=${req.headers['user-agent'] || ''} -> ${res.status} ${res.body ? res.body.length : 0}B${extra}`);
    this.reply(req, res);
    if (res.after) res.after();
  }

  reply(req, res) {
    if (this.socket.destroyed) return;
    const lines = [`${req.protocol.startsWith('HTTP') ? 'HTTP/1.1' : 'RTSP/1.0'} ${res.status} ${res.reason}`];
    const headers = { ...res.headers };
    if (req.headers.cseq) headers.CSeq = req.headers.cseq;
    headers.Server = `AirTunes/${SERVER_VERSION}`;
    if (req.headers.cseq && req.method !== 'RECORD' && !headers['Audio-Jack-Status']) headers['Audio-Jack-Status'] = 'connected; type=digital';
    headers['Content-Length'] = String(res.body ? res.body.length : 0);
    for (const [k, v] of Object.entries(headers)) lines.push(`${k}: ${v}`);
    const head = Buffer.from(lines.join('\r\n') + '\r\n\r\n', 'latin1');
    this.socket.write(res.body ? Buffer.concat([head, res.body]) : head);
  }

  // ---------------- discovery / pairing ----------------
  onInfo(req, res) {
    const r = this.receiver;
    const out = {};
    let qualifier = null;
    if ((req.headers['content-type'] || '').includes('application/x-apple-binary-plist') && req.body.length) {
      try { const q = bplist.parse(req.body).qualifier; if (Array.isArray(q)) qualifier = q[0]; } catch { /* ignore */ }
    }
    if (qualifier === 'txtAirPlay') out.txtAirPlay = r.txtBytes(r.airplayTxt());
    if (qualifier === 'txtRAOP') out.txtRAOP = r.txtBytes(r.raopTxt());
    if (!req.headers['content-type']) {
      const { width, height, fps } = r.options;
      Object.assign(out, {
        deviceID: r.deviceId, macAddress: r.deviceId,
        pk: Buffer.from(r.identity.publicKey, 'hex'),
        features: FEATURES, name: r.options.name, pi: AIRPLAY_PI, vv: 2, statusFlags: 68,
        keepAliveLowPower: true, sourceVersion: SERVER_VERSION, keepAliveSendStatsAsBody: true, model: MODEL,
        initialVolume: new bplist.Real(r.volumeDb),
        audioLatencies: [
          { type: 100, audioType: 'default', inputLatencyMicros: 0, outputLatencyMicros: false },
          { type: 101, audioType: 'default', inputLatencyMicros: 0, outputLatencyMicros: false },
        ],
        audioFormats: [
          { type: 100, audioInputFormats: 0x3fffffc, audioOutputFormats: 0x3fffffc },
          { type: 101, audioInputFormats: 0x3fffffc, audioOutputFormats: 0x3fffffc },
        ],
        displays: [{
          uuid: DISPLAY_UUID, widthPhysical: 0, heightPhysical: 0,
          width, height, widthPixels: width, heightPixels: height,
          rotation: false, refreshRate: new bplist.Real(1 / fps), maxFPS: fps, overscanned: false, features: 14,
        }],
      });
    }
    res.headers['Content-Type'] = 'application/x-apple-binary-plist';
    res.body = bplist.build(out);
  }

  onPairSetup(req, res) {
    if (req.body.length !== 32) { res.status = 400; res.reason = 'Bad Request'; return; }
    res.headers['Content-Type'] = 'application/octet-stream';
    res.body = Buffer.from(this.receiver.identity.publicKey, 'hex');
  }

  pairKeys() {
    return {
      key: sha512(Buffer.from('Pair-Verify-AES-Key'), this.pairing.secret).subarray(0, 16),
      iv: sha512(Buffer.from('Pair-Verify-AES-IV'), this.pairing.secret).subarray(0, 16),
    };
  }

  onPairVerify(req, res) {
    const d = req.body;
    if (d.length < 4) { res.status = 400; res.reason = 'Bad Request'; return; }
    res.headers['Content-Type'] = 'application/octet-stream';
    if (d[0] === 1 && d.length === 68) {
      const theirX = d.subarray(4, 36);
      const theirEd = d.subarray(36, 68);
      const ours = crypto.generateKeyPairSync('x25519');
      const ourX = rawPublic(ours.publicKey);
      this.pairing = {
        ourX, theirX: Buffer.from(theirX), theirEd: Buffer.from(theirEd), verified: false,
        secret: crypto.diffieHellman({ privateKey: ours.privateKey, publicKey: xPublicFromRaw(theirX) }),
      };
      const signature = crypto.sign(null, Buffer.concat([ourX, theirX]), this.receiver.edPrivate);
      const { key, iv } = this.pairKeys();
      const enc = crypto.createCipheriv('aes-128-ctr', key, iv).update(signature);
      res.body = Buffer.concat([ourX, enc]);
    } else if (d[0] === 0 && d.length === 68 && this.pairing.secret) {
      const { key, iv } = this.pairKeys();
      const dec = crypto.createDecipheriv('aes-128-ctr', key, iv);
      dec.update(Buffer.alloc(64)); // the first 64 keystream bytes encrypted our signature
      const signature = dec.update(d.subarray(4, 68));
      const ok = crypto.verify(null, Buffer.concat([this.pairing.theirX, this.pairing.ourX]),
        edPublicFromRaw(this.pairing.theirEd), signature);
      if (!ok) {
        this.log('pair-verify: bad signature');
        res.status = 470; res.reason = 'Connection Authorization Required';
        return;
      }
      this.pairing.verified = true;
    } else {
      res.status = 400; res.reason = 'Bad Request';
    }
  }

  onFpSetup(req, res) {
    const d = req.body;
    const reply = d.length === 16 ? this.fairplay.setup(d) : d.length === 164 ? this.fairplay.handshake(d) : null;
    if (!reply) {
      this.log('fp-setup unsupported', d.length, d[4]);
      res.status = d.length === 16 || d.length === 164 ? 501 : 400;
      res.reason = res.status === 501 ? 'Not Implemented' : 'Bad Request';
      return;
    }
    res.headers['Content-Type'] = 'application/octet-stream';
    res.body = reply;
  }

  // ---------------- stream setup ----------------
  async onSetup(req, res) {
    const plist = req.body.length ? bplist.parse(req.body) : {};
    const out = {};
    if (Buffer.isBuffer(plist.ekey) && Buffer.isBuffer(plist.eiv)) {
      if (plist.ekey.length !== 72 || plist.eiv.length !== 16 || !this.fairplay.keyMessage) {
        res.status = 400; res.reason = 'Bad Request'; return;
      }
      this.client = {
        name: String(plist.name || ''), model: String(plist.model || ''), deviceId: String(plist.deviceID || ''),
      };
      if (!this.receiver.claim(this)) { res.status = 453; res.reason = 'Not Enough Bandwidth'; return; }
      let aesKey = await this.receiver.helper.fairplayDecrypt(this.fairplay.keyMessage, plist.ekey);
      if (this.pairing.secret) aesKey = sha512(aesKey, this.pairing.secret).subarray(0, 16);
      this.aesKey = aesKey;
      this.aesIv = Buffer.from(plist.eiv);
      const timingPort = Number(plist.timingPort || 0);
      const localTiming = await this.startTiming(timingPort);
      out.timingPort = localTiming;
      out.eventPort = 0;
      this.active = true;
      this.receiver.emit('client', { name: this.client.name, model: this.client.model, address: this.remoteAddress });
    }
    if (Array.isArray(plist.streams)) {
      if (!this.aesKey) { res.status = 400; res.reason = 'Bad Request'; return; }
      out.streams = [];
      for (const stream of plist.streams) {
        const type = Number(stream.type);
        if (type === 110) {
          const id = BigInt.asUintN(64, BigInt(stream.streamConnectionID ?? 0)).toString();
          const dataPort = await this.startMirror(id);
          out.streams.push({ type: 110, dataPort });
        } else if (type === 96) {
          const ct = Number(stream.ct || 0);
          const { dataPort, controlPort } = await this.startAudio(ct, Number(stream.controlPort || 0));
          out.streams.push({ type: 96, dataPort, controlPort });
        } else {
          this.log('unknown stream type', type);
        }
      }
    }
    res.headers['Content-Type'] = 'application/x-apple-binary-plist';
    res.body = bplist.build(out);
  }

  startTiming(remotePort) {
    // Periodic NTP-style timing requests keep the sender's clock exchange alive.
    return new Promise((resolve) => {
      const sock = dgram.createSocket(this.socket.remoteFamily === 'IPv6' && !this.socket.remoteAddress.startsWith('::ffff:') ? 'udp6' : 'udp4');
      sock.on('error', () => {});
      sock.on('message', () => { /* replies are not needed: frames are shown on arrival */ });
      sock.bind(0, () => {
        const send = () => {
          if (!remotePort || this.closed) return;
          const pkt = Buffer.alloc(32);
          pkt[0] = 0x80; pkt[1] = 0xd2; pkt[3] = 0x07;
          const now = Date.now();
          const secs = Math.floor(now / 1000) + 2208988800;
          pkt.writeUInt32BE(secs >>> 0, 24);
          pkt.writeUInt32BE(Math.floor(((now % 1000) / 1000) * 0x100000000) >>> 0, 28);
          sock.send(pkt, remotePort, this.remoteAddress, () => {});
        };
        send();
        const timer = setInterval(send, 3000);
        this.timing = { sock, timer };
        resolve(sock.address().port);
      });
    });
  }

  startMirror(streamConnectionId) {
    this.stopMirror();
    const key = sha512(Buffer.from(`AirPlayStreamKey${streamConnectionId}`), this.aesKey).subarray(0, 16);
    const iv = sha512(Buffer.from(`AirPlayStreamIV${streamConnectionId}`), this.aesKey).subarray(0, 16);
    const decipher = crypto.createDecipheriv('aes-128-ctr', key, iv);
    return new Promise((resolve, reject) => {
      const server = net.createServer({ noDelay: true }, (sock) => {
        this.log('mirror stream connected');
        let packets = 0;
        sock.setNoDelay(true);
        sock.setKeepAlive(true, 10000);
        let buf = Buffer.alloc(0);
        sock.on('data', (chunk) => {
          buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
          while (buf.length >= 128) {
            const size = buf.readUInt32LE(0);
            if (size > 16 * 1024 * 1024) { sock.destroy(); return; }
            if (buf.length < 128 + size) break;
            const header = buf.subarray(0, 128);
            const payload = buf.subarray(128, 128 + size);
            buf = buf.subarray(128 + size);
            if (packets++ < 5) this.log('mirror packet type', header[4], 'size', size);
            this.onMirrorPacket(header, payload, decipher);
          }
        });
        sock.on('error', () => {});
        sock.on('close', () => { if (this.mirror && this.mirror.server === server) this.receiver.emit('video-stopped'); });
      });
      server.on('error', reject);
      server.listen(0, () => {
        this.mirror = { server, codec: null };
        resolve(server.address().port);
      });
    });
  }

  onMirrorPacket(header, payload, decipher) {
    const type = header[4];
    if (type === 0x00) {
      const data = decipher.update(payload);
      if (this.mirror && this.mirror.codec !== 'h264') return; // HEVC is not announced
      // AVCC: 4-byte big-endian length + NAL unit, repeated
      let pos = 0;
      let key = false;
      while (pos + 4 <= data.length) {
        const len = data.readUInt32BE(pos);
        if (len <= 0 || pos + 4 + len > data.length) { pos = -1; break; }
        const nalType = data[pos + 4] & 0x1f;
        if (nalType === 5) key = true;
        pos += 4 + len;
      }
      if (pos !== data.length) return; // malformed or partially decrypted frame
      const tsLow = header.readUInt32LE(8);
      const tsHigh = header.readUInt32LE(12);
      this.receiver.emit('video-frame', { data, key, timestamp: tsHigh * 4294967296 + tsLow });
    } else if (type === 0x01) {
      if (payload.length >= 8 && payload.toString('latin1', 4, 8) === 'hvc1') {
        this.mirror.codec = 'h265';
        this.log('HEVC stream not supported');
        return;
      }
      if (payload.length < 11 || payload[0] !== 1) return;
      this.mirror.codec = 'h264';
      const width = Math.round(header.readFloatLE(56)) || Math.round(header.readFloatLE(40));
      const height = Math.round(header.readFloatLE(60)) || Math.round(header.readFloatLE(44));
      const profile = payload.subarray(1, 4).toString('hex');
      const suspended = header[6] === 0x56;
      this.receiver.emit('video-config', {
        codec: `avc1.${profile}`, description: Buffer.from(payload), width, height, suspended,
      });
    }
  }

  stopMirror() {
    if (this.mirror) {
      try { this.mirror.server.close(); } catch { /* ignore */ }
      this.mirror = null;
    }
  }

  startAudio(ct, remoteControlPort) {
    this.stopAudio();
    const family = this.socket.remoteFamily === 'IPv6' && !this.socket.remoteAddress.startsWith('::ffff:') ? 'udp6' : 'udp4';
    const data = dgram.createSocket(family);
    const control = dgram.createSocket(family);
    const decoder = new AudioDecoder(this.receiver.ffmpegPath, ct, (...a) => this.log(...a));
    if (!decoder.supported) this.log('unsupported audio format ct=', ct);
    decoder.on('pcm', (pcm) => this.receiver.emit('audio-pcm', pcm));
    const state = { data, control, decoder, lastSeq: null, ct, remoteControlPort };
    this.audio = state;
    data.on('message', (pkt) => this.onAudioPacket(state, pkt));
    control.on('message', (pkt) => {
      // 0xd6: retransmitted packet with a 4-byte header
      if ((pkt[1] & 0x7f) === 0x56 && pkt.length > 16) this.onAudioPacket(state, pkt.subarray(4));
    });
    data.on('error', () => {});
    control.on('error', () => {});
    this.receiver.emit('audio-format', { ct });
    return new Promise((resolve) => {
      data.bind(0, () => control.bind(0, () => resolve({ dataPort: data.address().port, controlPort: control.address().port })));
    });
  }

  onAudioPacket(state, pkt) {
    if (pkt.length < 12 || !state.decoder.supported) return;
    const seq = pkt.readUInt16BE(2);
    if (state.lastSeq !== null) {
      const diff = (seq - state.lastSeq + 65536) % 65536;
      if (diff === 0 || diff > 32768) return; // duplicate (redundant copies) or late packet
    }
    state.lastSeq = seq;
    const payload = pkt.subarray(12);
    if (payload.length === 4 && payload.readUInt32BE(0) === 0x00683400) return; // "no data" marker
    if (!payload.length) return;
    const encLen = payload.length - (payload.length % 16);
    const out = Buffer.from(payload);
    if (encLen) {
      const d = crypto.createDecipheriv('aes-128-cbc', this.aesKey, this.aesIv);
      d.setAutoPadding(false);
      d.update(payload.subarray(0, encLen)).copy(out, 0);
    }
    state.decoder.push(out);
  }

  stopAudio() {
    if (this.audio) {
      const a = this.audio;
      this.audio = null;
      a.decoder.stop();
      try { a.data.close(); } catch { /* ignore */ }
      try { a.control.close(); } catch { /* ignore */ }
    }
  }

  onGetParameter(req, res) {
    const body = req.body.toString('latin1');
    if (body.startsWith('volume')) {
      res.headers['Content-Type'] = 'text/parameters';
      res.body = Buffer.from(`volume: ${this.receiver.volumeDb.toFixed(6)}\r\n`);
    }
  }

  onSetParameter(req, res) {
    const type = req.headers['content-type'] || '';
    if (type === 'text/parameters') {
      const body = req.body.toString('latin1');
      const m = body.match(/volume:\s*(-?[\d.]+)/);
      if (m) this.receiver.emit('volume', parseFloat(m[1]));
    }
  }

  onTeardown(req, res) {
    let types = [];
    try {
      const plist = req.body.length ? bplist.parse(req.body) : {};
      if (Array.isArray(plist.streams)) types = plist.streams.map((s) => Number(s.type));
    } catch { /* ignore */ }
    res.headers.Connection = 'close';
    if (types.includes(96)) this.stopAudio();
    if (types.includes(110)) { this.stopMirror(); this.receiver.emit('video-stopped'); }
    if (!types.length) {
      this.stopAudio();
      this.stopMirror();
      res.after = () => this.receiver.release(this, 'teardown');
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.stopAudio();
    this.stopMirror();
    if (this.timing) {
      clearInterval(this.timing.timer);
      try { this.timing.sock.close(); } catch { /* ignore */ }
      this.timing = null;
    }
    if (!this.socket.destroyed) this.socket.end(() => this.socket.destroy());
  }
}

class AirPlayReceiver extends EventEmitter {
  constructor({ identity, helper, ffmpegPath, log }) {
    super();
    this.identity = identity;
    this.helper = helper;
    this.ffmpegPath = ffmpegPath;
    this.log = log || (() => {});
    this.edPrivate = edPrivateFromSeed(Buffer.from(identity.seed, 'base64url'), Buffer.from(identity.publicKey, 'hex'));
    this.deviceId = identity.mac.match(/../g).join(':');
    this.options = { name: 'JPlay', width: 1920, height: 1080, fps: 60 };
    this.volumeDb = -12;
    this.server = null;
    this.port = 0;
    this.sessions = new Set();
    this.current = null;
  }

  airplayTxt() {
    return {
      deviceid: this.deviceId, features: FEATURES_STR, flags: '0x4', model: MODEL, pk: this.identity.publicKey,
      pi: AIRPLAY_PI, srcvers: SERVER_VERSION, vv: '2', pw: 'false',
    };
  }

  raopTxt() {
    return {
      ch: '2', cn: '0,1,2,3', da: 'true', et: '0,3,5', vv: '2', ft: FEATURES_STR, am: MODEL, md: '0,1,2',
      rhd: '5.6.0.0', pw: 'false', sf: '0x4', sr: '44100', ss: '16', sv: 'false', tp: 'UDP',
      txtvers: '1', vs: SERVER_VERSION, vn: '65537', pk: this.identity.publicKey,
    };
  }

  txtBytes(txt) {
    return Buffer.concat(Object.entries(txt).map(([k, v]) => {
      const b = Buffer.from(`${k}=${v}`, 'utf8');
      return Buffer.concat([Buffer.from([b.length]), b]);
    }));
  }

  raopInstance() { return `${this.identity.mac.toUpperCase()}@${this.options.name}`; }

  listen(preferredPort = 7000) {
    return new Promise((resolve, reject) => {
      const server = net.createServer((socket) => this.onConnection(socket));
      const tryPort = (port) => {
        server.once('error', (err) => {
          if (err.code === 'EADDRINUSE' && port !== 0) tryPort(port === preferredPort ? 7100 + Math.floor(Math.random() * 800) : 0);
          else reject(err);
        });
        server.listen(port, () => {
          server.removeAllListeners('error');
          server.on('error', (e) => this.log('server error', e.message));
          this.server = server;
          this.port = server.address().port;
          resolve(this.port);
        });
      };
      tryPort(preferredPort);
    });
  }

  onConnection(socket) {
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 15000);
    const session = new Session(this, socket);
    session.log('connection opened');
    this.sessions.add(session);
    socket.on('data', (chunk) => {
      session.buffer = session.buffer.length ? Buffer.concat([session.buffer, chunk]) : chunk;
      try {
        parseRequests(session, (req) => {
          session.queue = (session.queue || Promise.resolve()).then(() => session.handle(req));
        });
      } catch (err) {
        session.log('bad request', err.message);
        socket.destroy();
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      session.log('connection closed');
      this.sessions.delete(session);
      session.close();
      if (this.current === session) this.release(session, 'closed');
    });
  }

  claim(session) {
    // One mirroring client at a time: a new client replaces the previous one.
    if (this.current && this.current !== session) {
      const old = this.current;
      this.current = null;
      old.close();
    }
    this.current = session;
    return true;
  }

  release(session, reason) {
    if (this.current !== session) return;
    this.current = null;
    session.close();
    this.emit('disconnected', { reason });
  }

  disconnect() {
    if (this.current) this.release(this.current, 'user');
  }

  close() {
    for (const s of this.sessions) s.close();
    this.sessions.clear();
    this.current = null;
    if (this.server) this.server.close();
    this.server = null;
  }
}

function lanAddresses() {
  const virtual = /(vmware|virtualbox|vbox|hyper-v|vethernet|wsl|docker|loopback|tailscale|zerotier|hamachi|bluetooth|npcap|tap-|tun)/i;
  const list = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      list.push({ name, address: a.address, score: (virtual.test(name) ? 0 : 2) + (priv ? 1 : 0) + (/wi-?fi|wlan|ethernet/i.test(name) ? 1 : 0) });
    }
  }
  return list.sort((x, y) => y.score - x.score);
}

module.exports = { AirPlayReceiver, createIdentity, lanAddresses, FEATURES_STR };
