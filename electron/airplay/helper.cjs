'use strict';
// Bridge to native/jplay-helper.exe (Windows mDNS registration + FairPlay key decryption).
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');

function helperPath() {
  const candidates = [];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'jplay-helper.exe'));
  candidates.push(path.join(__dirname, '..', '..', 'native', 'bin', 'jplay-helper.exe'));
  return candidates.find((p) => fs.existsSync(p)) || null;
}

class NativeHelper extends EventEmitter {
  constructor(log) {
    super();
    this.log = log || (() => {});
    this.proc = null;
    this.buffer = '';
    this.waiters = [];
  }

  start() {
    const exe = helperPath();
    if (!exe) throw new Error('jplay-helper.exe not found (run npm run build:native)');
    this.proc = spawn(exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (line) this.onLine(line);
      }
    });
    this.proc.on('exit', (code) => {
      this.log('helper exited', code);
      this.proc = null;
      for (const w of this.waiters.splice(0)) w.reject(new Error('helper exited'));
      this.emit('exit', code);
    });
    this.proc.stdin.on('error', () => {});
  }

  onLine(line) {
    const i = this.waiters.findIndex((w) => w.match(line));
    if (i >= 0) {
      const [w] = this.waiters.splice(i, 1);
      clearTimeout(w.timer);
      w.resolve(line);
    } else {
      this.emit('line', line);
    }
  }

  request(cmd, match, timeout = 5000) {
    return new Promise((resolve, reject) => {
      if (!this.proc) { reject(new Error('helper not running')); return; }
      const w = { match, resolve, reject };
      w.timer = setTimeout(() => {
        const i = this.waiters.indexOf(w);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(new Error('helper timeout: ' + cmd.split('\t')[0]));
      }, timeout);
      this.waiters.push(w);
      this.proc.stdin.write(cmd + '\n');
    });
  }

  async fairplayDecrypt(keyMessage, ekey) {
    const line = await this.request(`FP\t${keyMessage.toString('hex')}\t${ekey.toString('hex')}`,
      (l) => l.startsWith('FP ') || l.startsWith('ERR FP'));
    if (!line.startsWith('FP ')) throw new Error('FairPlay decrypt failed');
    return Buffer.from(line.slice(3), 'hex');
  }

  async registerService({ instance, type, host, ipv4, port, txt }) {
    const clean = (s) => String(s).replace(/[\t\r\n]/g, ' ');
    const props = Object.entries(txt).map(([k, v]) => `${clean(k)}=${clean(v)}`);
    const cmd = ['SVC', clean(instance), type, clean(host), ipv4 || '', String(port), ...props].join('\t');
    const line = await this.request(cmd, (l) => l === `OK SVC ${type}` || l.startsWith(`ERR SVC ${type}`), 8000);
    if (!line.startsWith('OK')) throw new Error(line);
  }

  async unregisterAll() {
    if (!this.proc) return;
    await this.request('UNREG', (l) => l === 'OK UNREG', 4000).catch(() => {});
  }

  stop() {
    if (this.proc) {
      try { this.proc.stdin.end(); } catch { /* ignore */ }
      const p = this.proc;
      setTimeout(() => { try { p.kill(); } catch { /* ignore */ } }, 3000);
    }
  }
}

module.exports = { NativeHelper };
