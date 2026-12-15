'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const os = require('node:os');

const bplist = require('../electron/airplay/bplist.cjs');
const { FEATURES_STR, AirPlayReceiver, createIdentity } = require('../electron/airplay/receiver.cjs');
const { AudioDecoder } = require('../electron/airplay/audio-decoder.cjs');
const { FairPlaySession } = require('../electron/airplay/fairplay.cjs');

test('binary plist round trip', () => {
  const value = {
    int: 7, big: 0x3fffffc, neg: -3, str: 'hola', utf: 'ñandú', data: Buffer.from([1, 2, 3]),
    list: [true, false, new bplist.Real(0.25)], nested: { a: [1, { b: 'c' }] }, id: -1234567890123456789n,
  };
  const back = bplist.parse(bplist.build(value));
  assert.strictEqual(back.int, 7);
  assert.strictEqual(back.big, 0x3fffffc);
  assert.strictEqual(back.neg, -3);
  assert.strictEqual(back.utf, 'ñandú');
  assert.deepStrictEqual([...back.data], [1, 2, 3]);
  assert.deepStrictEqual(back.list, [true, false, 0.25]);
  assert.strictEqual(back.nested.a[1].b, 'c');
  assert.strictEqual(BigInt.asUintN(64, back.id), BigInt.asUintN(64, -1234567890123456789n));
});

test('announced AirPlay features match the reference receiver', () => {
  assert.strictEqual(FEATURES_STR, '0x5A7FFEE6,0x0');
});

test('receiver TXT records and identity', () => {
  const identity = createIdentity();
  const r = new AirPlayReceiver({ identity, helper: null, ffmpegPath: null });
  const txt = r.airplayTxt();
  assert.match(txt.deviceid, /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/);
  assert.strictEqual(txt.pk.length, 64);
  assert.match(r.raopInstance(), /^[0-9A-F]{12}@/);
});

test('FairPlay setup replies', () => {
  const fp = new FairPlaySession();
  const reply = fp.setup(Buffer.from('46504c590301010000000004020001bb', 'hex'));
  assert.strictEqual(reply.length, 142);
  assert.strictEqual(reply.toString('latin1', 0, 4), 'FPLY');
  const hs = Buffer.alloc(164); Buffer.from('46504c5903010300', 'hex').copy(hs);
  assert.strictEqual(fp.handshake(hs).length, 32);
  assert.ok(fp.keyMessage);
});

test('translations cover every language', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'i18n.js'), 'utf8');
  // eslint-disable-next-line no-eval
  const keys = eval(`[${src.match(/const K = \[([\s\S]*?)\];/)[1]}]`);
  // eslint-disable-next-line no-eval
  const langs = eval(`({${src.match(/const T = \{([\s\S]*?)\n {2}\};/)[1]}})`);
  for (const [lang, list] of Object.entries(langs)) assert.strictEqual(list.length, keys.length, lang);
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  for (const m of html.matchAll(/data-i18n(?:-title)?="([^"]+)"/g)) assert.ok(keys.includes(m[1]), m[1]);
});

test('AAC audio is decoded through the Matroska pipe', async () => {
  const ffmpeg = require('ffmpeg-static');
  const file = path.join(os.tmpdir(), `jplay-test-${process.pid}.aac`);
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
    '-ac', '2', '-ar', '44100', '-c:a', 'aac', '-f', 'adts', file]);
  assert.strictEqual(r.status, 0);
  const buf = fs.readFileSync(file);
  fs.unlinkSync(file);
  const frames = [];
  for (let p = 0; p + 7 <= buf.length;) {
    const len = ((buf[p + 3] & 3) << 11) | (buf[p + 4] << 3) | (buf[p + 5] >> 5);
    frames.push(buf.subarray(p + ((buf[p + 1] & 1) ? 7 : 9), p + len));
    p += len;
  }
  const dec = new AudioDecoder(ffmpeg, 4);
  let bytes = 0;
  dec.on('pcm', (b) => { bytes += b.length; });
  frames.forEach((f) => dec.push(f));
  await new Promise((res) => setTimeout(res, 1500));
  dec.stop();
  assert.ok(bytes > (frames.length - 3) * 1024 * 4, `decoded ${bytes} bytes`);
});
