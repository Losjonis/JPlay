// Low-latency PCM playback: a small jitter buffer that drops old audio when it falls behind.
class JPlayPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.offset = 0;
    this.buffered = 0; // stereo frames
    this.playing = false;
    this.target = Math.round(sampleRate * 0.06);
    this.max = Math.round(sampleRate * 0.25);
    this.port.onmessage = (e) => {
      if (e.data === 'reset') { this.queue = []; this.offset = 0; this.buffered = 0; this.playing = false; return; }
      const chunk = new Float32Array(e.data);
      this.queue.push(chunk);
      this.buffered += chunk.length / 2;
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const left = out[0];
    const right = out[1] || out[0];
    const n = left.length;
    if (!this.playing) {
      if (this.buffered < this.target) return true;
      this.playing = true;
    }
    // too far behind (network burst or clock drift): skip ahead to the target latency
    while (this.buffered > this.max && this.queue.length > 1) {
      const c = this.queue.shift();
      this.buffered -= (c.length - this.offset) / 2;
      this.offset = 0;
    }
    for (let i = 0; i < n; i++) {
      const c = this.queue[0];
      if (!c) {
        left[i] = 0; right[i] = 0;
        this.playing = false; // underrun: rebuffer before playing again
        continue;
      }
      left[i] = c[this.offset];
      right[i] = c[this.offset + 1];
      this.offset += 2;
      this.buffered -= 1;
      if (this.offset >= c.length) { this.queue.shift(); this.offset = 0; }
    }
    return true;
  }
}
registerProcessor('jplay-pcm', JPlayPcm);
