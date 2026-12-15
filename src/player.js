// Video (WebCodecs, hardware accelerated) and audio (AudioWorklet) playback of the mirrored screen.
(function () {
  class VideoPlayer {
    constructor(canvas, { onSize, onError } = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
      this.onSize = onSize || (() => {});
      this.onError = onError || (() => {});
      this.decoder = null;
      this.config = null;
      this.needKey = true;
      this.width = 0;
      this.height = 0;
      this.frames = 0;
      this.ts = 0;
    }

    async configure(cfg) {
      const config = {
        codec: cfg.codec, description: cfg.description, optimizeForLatency: true, hardwareAcceleration: 'no-preference',
      };
      const same = this.config && this.decoder && this.decoder.state === 'configured' && this.config.codec === config.codec
        && equalBytes(this.config.description, config.description);
      if (same) return true;
      let support;
      try { support = await VideoDecoder.isConfigSupported(config); } catch { support = { supported: false }; }
      if (!support.supported) {
        config.codec = 'avc1.640033'; // generic High profile string, the description carries the real one
        try { support = await VideoDecoder.isConfigSupported(config); } catch { support = { supported: false }; }
        if (!support.supported) { this.onError('unsupported'); return false; }
      }
      this.reset();
      this.decoder = new VideoDecoder({
        output: (frame) => this.draw(frame),
        error: (e) => { console.warn('decoder error', e); this.needKey = true; this.recreate(); },
      });
      this.decoder.configure(config);
      this.config = config;
      this.needKey = true;
      return true;
    }

    recreate() {
      const cfg = this.config;
      this.config = null;
      if (cfg) this.configure(cfg);
    }

    push({ data, key }) {
      if (!this.decoder || this.decoder.state !== 'configured') return;
      if (this.needKey) {
        if (!key) return;
        this.needKey = false;
      }
      this.ts += 16667;
      try {
        this.decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: this.ts, data }));
      } catch (e) {
        console.warn('decode failed', e);
        this.needKey = true;
      }
    }

    draw(frame) {
      const w = frame.displayWidth, h = frame.displayHeight;
      if (w !== this.width || h !== this.height) {
        this.width = w; this.height = h;
        this.canvas.width = w; this.canvas.height = h;
        this.onSize(w, h);
      }
      this.ctx.drawImage(frame, 0, 0, w, h);
      frame.close();
      this.frames++;
    }

    reset() {
      if (this.decoder) { try { this.decoder.close(); } catch { /* closed */ } }
      this.decoder = null;
      this.config = null;
      this.needKey = true;
    }

    clear() {
      this.reset();
      this.width = 0; this.height = 0;
      this.ctx.fillStyle = '#000';
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  function equalBytes(a, b) {
    if (!a || !b || a.byteLength !== b.byteLength) return false;
    const x = new Uint8Array(a.buffer || a, a.byteOffset || 0, a.byteLength);
    const y = new Uint8Array(b.buffer || b, b.byteOffset || 0, b.byteLength);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }

  class AudioPlayer {
    constructor() {
      this.ctx = null;
      this.node = null;
      this.gain = null;
      this.dest = null;
      this.ready = null;
      this.localVolume = 0.8;
      this.muted = false;
      this.remoteDb = 0;
    }

    start() {
      if (this.ready) return this.ready;
      this.ctx = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' });
      this.ready = this.ctx.audioWorklet.addModule('audio-worklet.js').then(() => {
        this.node = new AudioWorkletNode(this.ctx, 'jplay-pcm', { numberOfInputs: 0, outputChannelCount: [2] });
        this.gain = this.ctx.createGain();
        this.dest = this.ctx.createMediaStreamDestination();
        this.node.connect(this.gain);
        this.gain.connect(this.ctx.destination);
        this.gain.connect(this.dest);
        this.applyGain();
      });
      return this.ready;
    }

    push(bytes) {
      if (!this.node) { this.start(); return; }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
      const f = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i++) f[i] = samples[i] / 32768;
      this.node.port.postMessage(f.buffer, [f.buffer]);
    }

    reset() { if (this.node) this.node.port.postMessage('reset'); }

    setLocal(volume, muted) { this.localVolume = volume; this.muted = muted; this.applyGain(); }
    setRemoteDb(db) { this.remoteDb = db; this.applyGain(); }

    applyGain() {
      if (!this.gain) return;
      const remote = this.remoteDb <= -144 ? 0 : Math.pow(10, Math.max(-30, Math.min(0, this.remoteDb)) / 20);
      const local = this.muted ? 0 : this.localVolume * this.localVolume; // perceptual curve
      this.gain.gain.setTargetAtTime(local * remote, this.ctx.currentTime, 0.02);
    }

    get stream() { return this.dest ? this.dest.stream : null; }
  }

  window.JPlayPlayer = { VideoPlayer, AudioPlayer };
})();
