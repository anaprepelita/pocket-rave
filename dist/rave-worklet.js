class RaveAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sensitivity = 1;
    this.hpAlpha = Math.exp((-2 * Math.PI * 35) / sampleRate);
    this.lpAlpha = 1 - Math.exp((-2 * Math.PI * 190) / sampleRate);
    this.hp = 0;
    this.lp = 0;
    this.previous = 0;
    this.samples = 0;
    this.totalSamples = 0;
    this.fullSum = 0;
    this.bassSum = 0;
    this.fullRef = 0.06;
    this.bassRef = 0.02;
    this.spectrumRef = 0.015;
    this.bassMean = 0;
    this.lastBass = 0;
    this.lastKick = -1;
    this.counter = 0;
    const frequencies = [
      45, 62, 86, 120, 165, 230, 320, 445, 620, 860, 1200, 1670, 2320, 3220, 4470, 6200,
    ];
    this.filters = frequencies.map((frequency) => {
      const omega = (2 * Math.PI * frequency) / sampleRate;
      const alpha = Math.sin(omega) / (2 * 0.9);
      const denominator = 1 + alpha;
      return {
        b0: alpha / denominator,
        b2: -alpha / denominator,
        a1: (-2 * Math.cos(omega)) / denominator,
        a2: (1 - alpha) / denominator,
        z1: 0,
        z2: 0,
        sum: 0,
        height: 0,
      };
    });
    this.port.onmessage = (event) => {
      const value = Number(event.data.sensitivity);
      if (Number.isFinite(value)) this.sensitivity = Math.max(0.5, Math.min(3, value));
    };
  }
  emitFrame() {
    const dt = this.samples / sampleRate;
    const rms = Math.sqrt(this.fullSum / this.samples);
    const bass = Math.sqrt(this.bassSum / this.samples);
    const silent = rms < 0.0007;
    const time = this.totalSamples / sampleRate;
    if (
      !silent &&
      bass > 0.004 &&
      bass > this.bassMean * 1.3 &&
      bass - this.lastBass > Math.max(0.001, this.bassMean * 0.1) &&
      time - this.lastKick > 0.18
    ) {
      this.counter = (this.counter + 1) & 65535;
      this.lastKick = time;
    }
    this.bassMean += (1 - Math.exp(-dt / 0.8)) * (bass - this.bassMean);
    this.lastBass = bass;
    this.fullRef = Math.max(0.06, rms, this.fullRef * Math.exp(-dt / 1.5));
    this.bassRef = Math.max(0.02, bass, this.bassRef * Math.exp(-dt / 1.5));
    const clampByte = (value) => Math.max(0, Math.min(255, Math.round(value)));
    const level = silent ? 0 : clampByte((rms / this.fullRef) * 220 * this.sensitivity);
    const bassLevel =
      silent || bass < 0.0012 ? 0 : clampByte((bass / this.bassRef) * 220 * this.sensitivity);
    const energies = this.filters.map((filter) => Math.sqrt(filter.sum / this.samples));
    this.spectrumRef = Math.max(0.015, ...energies, this.spectrumRef * Math.exp(-dt / 1.2));
    const wave = new Array(48).fill(0);
    for (let i = 0; i < 16; i++) {
      const filter = this.filters[i];
      const target =
        silent || energies[i] < 0.0007
          ? 0
          : clampByte(Math.sqrt(energies[i] / this.spectrumRef) * 220 * this.sensitivity);
      filter.height = silent
        ? 0
        : filter.height + (target - filter.height) * (target > filter.height ? 0.75 : 0.28);
      const height = clampByte(filter.height);
      wave[i * 3] = height;
      wave[i * 3 + 1] = height;
      wave[i * 3 + 2] = height;
      filter.sum = 0;
    }
    this.port.postMessage({
      level,
      bass: bassLevel,
      counter: this.counter,
      wave,
    });
    this.samples = 0;
    this.fullSum = 0;
    this.bassSum = 0;
  }
  process(inputs, outputs) {
    for (const channel of outputs[0] || []) channel.fill(0);
    const channels = inputs[0] || [];
    const size = outputs[0] && outputs[0][0] ? outputs[0][0].length : 128;
    for (let i = 0; i < size; i++) {
      let x = 0;
      for (const channel of channels) x += channel[i] || 0;
      if (channels.length) x /= channels.length;
      this.hp = this.hpAlpha * (this.hp + x - this.previous);
      this.previous = x;
      this.lp += this.lpAlpha * (this.hp - this.lp);
      this.fullSum += x * x;
      this.bassSum += this.lp * this.lp;
      for (const filter of this.filters) {
        const y = filter.b0 * x + filter.z1;
        filter.z1 = filter.z2 - filter.a1 * y;
        filter.z2 = filter.b2 * x - filter.a2 * y;
        filter.sum += y * y;
      }
      this.samples++;
      this.totalSamples++;
      if (this.samples >= sampleRate / 30) this.emitFrame();
    }
    return true;
  }
}
registerProcessor("rave-audio", RaveAudioProcessor);
