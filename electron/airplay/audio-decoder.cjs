'use strict';
// Decodes AirPlay audio (AAC-ELD for screen mirroring, ALAC / AAC-LC for music)
// into 16-bit stereo PCM at 44.1 kHz. Frames are wrapped in a live Matroska
// stream and decoded by FFmpeg, which supports AAC-ELD natively.
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');

const FORMATS = {
  8: { codecId: 'A_AAC', privateData: 'f8e85000', spf: 480 },   // AAC-ELD 44100/2
  4: { codecId: 'A_AAC', privateData: '1210', spf: 1024 },      // AAC-LC 44100/2
  2: { codecId: 'A_ALAC', privateData: '000001600010280a0e0200ff00000000000000000000ac44', spf: 352 }, // ALAC 44100/16/2
};

function vint(n) {
  // EBML variable-size integer (data size)
  for (let len = 1; len <= 8; len++) {
    if (n < 2 ** (7 * len) - 1) {
      const b = Buffer.alloc(len);
      let v = n;
      for (let i = len - 1; i >= 0; i--) { b[i] = v & 0xff; v = Math.floor(v / 256); }
      b[0] |= 1 << (8 - len);
      return b;
    }
  }
  throw new Error('vint too large');
}
function uint(n) {
  const bytes = [];
  do { bytes.unshift(n & 0xff); n = Math.floor(n / 256); } while (n > 0);
  return Buffer.from(bytes);
}
function el(idHex, payload) {
  const id = Buffer.from(idHex, 'hex');
  return Buffer.concat([id, vint(payload.length), payload]);
}
function f64(v) { const b = Buffer.alloc(8); b.writeDoubleBE(v); return b; }

function matroskaHeader(format) {
  const ebml = el('1a45dfa3', Buffer.concat([
    el('4286', uint(1)), el('42f7', uint(1)), el('42f2', uint(4)), el('42f3', uint(8)),
    el('4282', Buffer.from('matroska')), el('4287', uint(4)), el('4285', uint(2)),
  ]));
  const segmentHead = Buffer.concat([Buffer.from('18538067', 'hex'), Buffer.from('01ffffffffffffff', 'hex')]);
  const info = el('1549a966', Buffer.concat([
    el('2ad7b1', uint(1000000)), el('4d80', Buffer.from('JPlay')), el('5741', Buffer.from('JPlay')),
  ]));
  const track = el('ae', Buffer.concat([
    el('d7', uint(1)), el('73c5', uint(1)), el('83', uint(2)), el('9c', uint(0)),
    el('86', Buffer.from(format.codecId)),
    el('63a2', Buffer.from(format.privateData, 'hex')),
    el('e1', Buffer.concat([el('b5', f64(44100)), el('9f', uint(2))])),
  ]));
  return Buffer.concat([ebml, segmentHead, info, el('1654ae6b', track)]);
}

function matroskaFrame(timecodeMs, data) {
  const block = Buffer.concat([Buffer.from([0x81, 0x00, 0x00, 0x80]), data]);
  return el('1f43b675', Buffer.concat([el('e7', uint(timecodeMs)), el('a3', block)]));
}

class AudioDecoder extends EventEmitter {
  constructor(ffmpegPath, ct, log) {
    super();
    this.format = FORMATS[ct];
    this.ffmpegPath = ffmpegPath;
    this.log = log || (() => {});
    this.proc = null;
    this.samples = 0;
    this.closed = false;
  }

  get supported() { return Boolean(this.format && this.ffmpegPath); }

  start() {
    if (!this.supported || this.proc) return;
    const args = ['-hide_banner', '-loglevel', 'error', '-fflags', 'nobuffer', '-flags', 'low_delay',
      '-probesize', '32', '-analyzeduration', '0', '-f', 'matroska', '-i', 'pipe:0',
      '-f', 's16le', '-ar', '44100', '-ac', '2', '-flush_packets', '1', 'pipe:1'];
    this.proc = spawn(this.ffmpegPath, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.proc.stdout.on('data', (pcm) => this.emit('pcm', pcm));
    this.proc.stderr.on('data', (d) => this.log('ffmpeg:', d.toString().trim()));
    this.proc.stdin.on('error', () => {});
    this.proc.on('exit', () => { this.proc = null; });
    this.proc.stdin.write(matroskaHeader(this.format));
  }

  push(frame) {
    if (this.closed) return;
    if (!this.proc) this.start();
    if (!this.proc) return;
    const tc = Math.round((this.samples * 1000) / 44100);
    this.samples += this.format.spf;
    this.proc.stdin.write(matroskaFrame(tc, frame));
  }

  stop() {
    this.closed = true;
    if (this.proc) {
      try { this.proc.stdin.end(); } catch { /* ignore */ }
      const p = this.proc;
      setTimeout(() => { try { p.kill(); } catch { /* ignore */ } }, 500);
      this.proc = null;
    }
  }
}

module.exports = { AudioDecoder, FORMATS, matroskaHeader, matroskaFrame };
