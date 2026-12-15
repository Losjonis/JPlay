'use strict';
// Simulated AirPlay screen-mirroring sender used to test JPlay end to end without an iPhone:
// mDNS discovery, /info, pair-setup, pair-verify, fp-setup, SETUP (keys, video, audio), RECORD,
// AES-CTR encrypted H.264 mirror stream and AES-CBC encrypted AAC audio over RTP.
// FairPlay cannot be reproduced, so the receiver must run with JPLAY_TEST_FAIRPLAY_KEY.
//
// usage: node tests/fake-sender.cjs <video.h264> <audio.aac> [seconds] [fairplayKeyHex]
const net = require('node:net');
const dgram = require('node:dgram');
const crypto = require('node:crypto');
const fs = require('node:fs');
const bplist = require('../electron/airplay/bplist.cjs');

const sha512 = (...p) => { const h = crypto.createHash('sha512'); p.forEach((x) => h.update(x)); return h.digest(); };
const raw = (k) => Buffer.from(k.export({ format: 'jwk' }).x, 'base64url');
const b64u = (b) => Buffer.from(b).toString('base64url');

function browse(iface, match = 'JPlay', timeoutMs = 6000) {
  // Multicast DNS query for _airplay._tcp.local; returns { name, port, txt }
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const q = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]),
      ...'_airplay._tcp.local'.split('.').map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])),
      Buffer.from([0, 0, 12, 0, 1])]);
    let done = false;
    const finish = (fn) => { if (done) return; done = true; clearTimeout(timer); clearInterval(again); sock.close(); fn(); };
    const timer = setTimeout(() => finish(() => reject(new Error('mDNS: no answer from ' + match))), timeoutMs);
    let again = null;
    sock.on('message', (msg) => {
      const s = msg.toString('latin1');
      if (!(msg.readUInt16BE(2) & 0x8000) || !s.includes('_airplay')) return;
      const result = parseResponse(msg);
      if (result && result.port && result.name && result.name.includes(match)) finish(() => resolve(result));
    });
    sock.bind(5353, () => {
      if (iface) { sock.addMembership('224.0.0.251', iface); sock.setMulticastInterface(iface); }
      sock.send(q, 5353, '224.0.0.251');
      again = setInterval(() => { if (!done) sock.send(q, 5353, '224.0.0.251'); }, 1000);
    });
  });
}

function readName(buf, off) {
  const labels = []; let pos = off; let end = -1;
  for (let i = 0; i < 64; i++) {
    const len = buf[pos];
    if (len === 0) { if (end < 0) end = pos + 1; break; }
    if ((len & 0xc0) === 0xc0) { if (end < 0) end = pos + 2; pos = ((len & 0x3f) << 8) | buf[pos + 1]; continue; }
    labels.push(buf.toString('utf8', pos + 1, pos + 1 + len)); pos += len + 1;
  }
  return { name: labels.join('.'), end };
}

function parseResponse(msg) {
  const counts = [4, 6, 8, 10].map((o) => msg.readUInt16BE(o));
  let pos = 12;
  for (let i = 0; i < counts[0]; i++) pos = readName(msg, pos).end + 4;
  const out = { txt: {} };
  const total = counts[1] + counts[2] + counts[3];
  for (let i = 0; i < total; i++) {
    const { name, end } = readName(msg, pos);
    const type = msg.readUInt16BE(end);
    const len = msg.readUInt16BE(end + 8);
    const data = end + 10;
    if (type === 33 && name.includes('_airplay')) { out.port = msg.readUInt16BE(data + 4); out.name = name.split('._airplay')[0]; }
    if (type === 16 && name.includes('_airplay')) {
      let p = data;
      while (p < data + len) { const l = msg[p]; const kv = msg.toString('utf8', p + 1, p + 1 + l).split('='); out.txt[kv[0]] = kv.slice(1).join('='); p += l + 1; }
    }
    pos = data + len;
  }
  return out;
}

class Rtsp {
  constructor(host, port) { this.host = host; this.port = port; this.cseq = 0; this.buf = Buffer.alloc(0); this.waiting = null; }
  connect() {
    return new Promise((resolve, reject) => {
      this.sock = net.connect(this.port, this.host, resolve);
      this.sock.on('error', reject);
      this.sock.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this.drain(); });
    });
  }
  drain() {
    const end = this.buf.indexOf('\r\n\r\n');
    if (end < 0 || !this.waiting) return;
    const head = this.buf.toString('latin1', 0, end);
    const len = parseInt((head.match(/content-length:\s*(\d+)/i) || [0, 0])[1], 10);
    if (this.buf.length < end + 4 + len) return;
    const body = this.buf.subarray(end + 4, end + 4 + len);
    this.buf = this.buf.subarray(end + 4 + len);
    const status = parseInt(head.split(' ')[1], 10);
    const w = this.waiting; this.waiting = null;
    w({ status, head, body });
  }
  request(method, url, body = Buffer.alloc(0), type = 'application/octet-stream') {
    return new Promise((resolve) => {
      this.waiting = resolve;
      const headers = [`${method} ${url} RTSP/1.0`, `CSeq: ${this.cseq++}`, 'User-Agent: AirPlay/690.7.1', `Content-Length: ${body.length}`];
      if (body.length) headers.push(`Content-Type: ${type}`);
      this.sock.write(Buffer.concat([Buffer.from(headers.join('\r\n') + '\r\n\r\n'), body]));
    });
  }
}

function annexbUnits(file) {
  // Split an Annex B H.264 stream (encoded with AUDs) into access units of NAL units
  const data = fs.readFileSync(file);
  const nals = [];
  let i = 0, start = -1;
  while (i + 3 < data.length) {
    const sc3 = data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1;
    const sc4 = data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0 && data[i + 3] === 1;
    if (sc3 || sc4) {
      if (start >= 0) nals.push(data.subarray(start, i));
      i += sc4 ? 4 : 3; start = i;
    } else i++;
  }
  if (start >= 0) nals.push(data.subarray(start));
  const units = []; let sps = null, pps = null, cur = null;
  for (let nal of nals) {
    while (nal.length && nal[nal.length - 1] === 0) nal = nal.subarray(0, nal.length - 1);
    const type = nal[0] & 0x1f;
    if (type === 9) { cur = []; units.push(cur); continue; }
    if (type === 7) { sps = nal; continue; }
    if (type === 8) { pps = nal; continue; }
    if (type === 6) continue;
    if (cur) cur.push(nal);
  }
  return { sps, pps, units: units.filter((u) => u.length) };
}

function adtsFrames(file) {
  const buf = fs.readFileSync(file); let p = 0; const frames = [];
  while (p + 7 <= buf.length) {
    const len = ((buf[p + 3] & 3) << 11) | (buf[p + 4] << 3) | (buf[p + 5] >> 5);
    frames.push(buf.subarray(p + ((buf[p + 1] & 1) ? 7 : 9), p + len)); p += len;
  }
  return frames;
}

async function main() {
  const [videoFile, audioFile, secondsArg, keyArg] = process.argv.slice(2);
  const seconds = Number(secondsArg || 6);
  const fpKey = Buffer.from(keyArg || '00112233445566778899aabbccddeeff', 'hex');
  const host = process.env.JPLAY_TEST_IP || '127.0.0.1';

  const found = await browse(process.env.JPLAY_TEST_IP);
  console.log('mDNS found:', found.name, 'port', found.port, 'features', found.txt.features);
  const rtsp = new Rtsp(host, found.port);
  await rtsp.connect();

  const info = await rtsp.request('GET', '/info');
  const infoPlist = bplist.parse(info.body);
  console.log('/info', info.status, infoPlist.name, infoPlist.model, `${infoPlist.displays[0].width}x${infoPlist.displays[0].height}@${infoPlist.displays[0].maxFPS}`);

  // pairing
  const ed = crypto.generateKeyPairSync('ed25519');
  const x = crypto.generateKeyPairSync('x25519');
  const ps = await rtsp.request('POST', '/pair-setup', raw(ed.publicKey));
  if (ps.status !== 200 || ps.body.length !== 32) throw new Error('pair-setup failed');
  const serverEd = ps.body;
  const pv1 = await rtsp.request('POST', '/pair-verify', Buffer.concat([Buffer.from([1, 0, 0, 0]), raw(x.publicKey), raw(ed.publicKey)]));
  const serverX = pv1.body.subarray(0, 32);
  const secret = crypto.diffieHellman({ privateKey: x.privateKey, publicKey: crypto.createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x: b64u(serverX) }, format: 'jwk' }) });
  const key = sha512(Buffer.from('Pair-Verify-AES-Key'), secret).subarray(0, 16);
  const iv = sha512(Buffer.from('Pair-Verify-AES-IV'), secret).subarray(0, 16);
  const ctr = crypto.createCipheriv('aes-128-ctr', key, iv);
  const serverSig = ctr.update(pv1.body.subarray(32, 96));
  const okServer = crypto.verify(null, Buffer.concat([serverX, raw(x.publicKey)]),
    crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: b64u(serverEd) }, format: 'jwk' }), serverSig);
  if (!okServer) throw new Error('server pair-verify signature invalid');
  const ourSig = crypto.sign(null, Buffer.concat([raw(x.publicKey), serverX]), ed.privateKey);
  const pv2 = await rtsp.request('POST', '/pair-verify', Buffer.concat([Buffer.from([0, 0, 0, 0]), ctr.update(ourSig)]));
  console.log('pair-verify', pv2.status, 'server signature valid');
  if (pv2.status !== 200) throw new Error('pair-verify step 2 rejected');

  // FairPlay handshake
  const fp1 = await rtsp.request('POST', '/fp-setup', Buffer.from('46504c590301010000000004020000bb', 'hex'));
  const fp2req = Buffer.alloc(164); Buffer.from('46504c59030103000000009802', 'hex').copy(fp2req); crypto.randomBytes(140).copy(fp2req, 24); fp2req[12] = 0;
  const fp2 = await rtsp.request('POST', '/fp-setup', fp2req);
  console.log('fp-setup', fp1.status, fp1.body.length, fp2.status, fp2.body.length);

  // SETUP: keys + timing
  const timing = dgram.createSocket('udp4');
  let ntpRequests = 0;
  timing.on('message', () => { ntpRequests++; });
  await new Promise((r) => timing.bind(0, r));
  const eiv = crypto.randomBytes(16);
  const setup1 = await rtsp.request('SETUP', '/stream', bplist.build({
    ekey: crypto.randomBytes(72), eiv, deviceID: 'AA:BB:CC:DD:EE:FF', name: 'iPhone de prueba', model: 'iPhone16,1',
    timingProtocol: 'NTP', timingPort: timing.address().port, isScreenMirroringSession: true,
  }), 'application/x-apple-binary-plist');
  console.log('SETUP keys', setup1.status, bplist.parse(setup1.body));
  const aesKey = sha512(fpKey, secret).subarray(0, 16);

  // SETUP: mirroring stream
  const streamId = 0xF00DCAFE12345678n;
  const setup2 = await rtsp.request('SETUP', '/stream', bplist.build({ streams: [{ type: 110, streamConnectionID: BigInt.asIntN(64, streamId) }] }), 'application/x-apple-binary-plist');
  const videoPort = bplist.parse(setup2.body).streams[0].dataPort;
  const audioControl = dgram.createSocket('udp4');
  await new Promise((r) => audioControl.bind(0, r));
  const setup3 = await rtsp.request('SETUP', '/stream', bplist.build({ streams: [{ type: 96, ct: 4, spf: 1024, controlPort: audioControl.address().port, audioFormat: 0x400000 }] }), 'application/x-apple-binary-plist');
  const audioPorts = bplist.parse(setup3.body).streams[0];
  console.log('SETUP video port', videoPort, 'audio', audioPorts);
  await rtsp.request('RECORD', '/stream');

  // mirror stream
  const { sps, pps, units } = annexbUnits(videoFile);
  const id = BigInt.asUintN(64, streamId).toString();
  const vkey = sha512(Buffer.from(`AirPlayStreamKey${id}`), aesKey).subarray(0, 16);
  const viv = sha512(Buffer.from(`AirPlayStreamIV${id}`), aesKey).subarray(0, 16);
  const vctr = crypto.createCipheriv('aes-128-ctr', vkey, viv);
  const vsock = await new Promise((resolve) => { const s = net.connect(videoPort, host, () => resolve(s)); });
  const header = (type, size, w = 0, h = 0) => {
    const b = Buffer.alloc(128); b.writeUInt32LE(size, 0); b[4] = type; b[6] = type === 1 ? 0x16 : 0; b[7] = type === 1 ? 1 : 0;
    b.writeBigUInt64LE(BigInt(Date.now()) * 1000000n, 8);
    if (w) { b.writeFloatLE(w, 16); b.writeFloatLE(h, 20); b.writeFloatLE(w, 40); b.writeFloatLE(h, 44); b.writeFloatLE(w, 56); b.writeFloatLE(h, 60); }
    return b;
  };
  const avcc = Buffer.concat([Buffer.from([1, sps[1], sps[2], sps[3], 0xff, 0xe1]), Buffer.from([sps.length >> 8, sps.length & 0xff]), sps,
    Buffer.from([1, pps.length >> 8, pps.length & 0xff]), pps]);
  vsock.write(Buffer.concat([header(1, avcc.length, 590, 1280), avcc]));

  // audio
  const aframes = adtsFrames(audioFile);
  const asock = dgram.createSocket('udp4');
  let seq = 1000, rtpTs = 0, aIndex = 0;
  const sendAudio = () => {
    const frame = aframes[aIndex++ % aframes.length];
    const enc = Buffer.from(frame);
    const encLen = frame.length - (frame.length % 16);
    if (encLen) {
      const c = crypto.createCipheriv('aes-128-cbc', aesKey, eiv); c.setAutoPadding(false);
      c.update(frame.subarray(0, encLen)).copy(enc, 0);
    }
    const rtp = Buffer.alloc(12); rtp[0] = 0x80; rtp[1] = 0x60; rtp.writeUInt16BE(seq & 0xffff, 2); rtp.writeUInt32BE(rtpTs >>> 0, 4);
    seq++; rtpTs += 1024;
    const pkt = Buffer.concat([rtp, enc]);
    asock.send(pkt, audioPorts.dataPort, host);
    asock.send(pkt, audioPorts.dataPort, host); // redundant copy, must be ignored
  };

  const started = Date.now();
  let frameIndex = 0, audioSent = 0;
  await new Promise((resolve) => {
    const timer = setInterval(() => {
      const elapsed = (Date.now() - started) / 1000;
      while (frameIndex < Math.floor(elapsed * 30)) {
        const unit = units[frameIndex % units.length];
        const avccFrame = Buffer.concat(unit.flatMap((nal) => { const l = Buffer.alloc(4); l.writeUInt32BE(nal.length); return [l, nal]; }));
        vsock.write(Buffer.concat([header(0, avccFrame.length), vctr.update(avccFrame)]));
        frameIndex++;
      }
      while (audioSent < Math.floor(elapsed * 44100 / 1024)) { sendAudio(); audioSent++; }
      if (elapsed >= seconds) { clearInterval(timer); resolve(); }
    }, 5);
  });
  console.log('sent video frames', frameIndex, 'audio packets', audioSent, 'ntp requests received', ntpRequests);
  const td = await rtsp.request('TEARDOWN', '/stream', bplist.build({}), 'application/x-apple-binary-plist');
  console.log('TEARDOWN', td.status);
  vsock.destroy(); asock.close(); timing.close(); audioControl.close(); rtsp.sock.destroy();
}

main().then(() => process.exit(0), (e) => { console.error('FAILED:', e.message); process.exit(1); });
