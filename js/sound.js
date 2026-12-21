// Motor de sonido procedural (Web Audio API) — sin archivos externos ni dependencias.

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('catan_muted') === '1';
  }

  _ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('catan_muted', this.muted ? '1' : '0');
    if (!this.muted) this.click();
    return this.muted;
  }

  isMuted() {
    return this.muted;
  }

  _tone(freq, dur, { type = 'sine', gain = 0.14, delay = 0, endFreq = null } = {}) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  _noise(dur, { gain = 0.08, delay = 0, filterFreq = 1200, filterType = 'bandpass' } = {}) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start(now);
  }

  click() {
    this._tone(640, 0.045, { type: 'triangle', gain: 0.08, endFreq: 420 });
  }

  diceRoll() {
    // Traqueteo de dados de madera
    for (let i = 0; i < 6; i++) {
      const d = i * 0.055 + Math.random() * 0.02;
      this._noise(0.035, { gain: 0.11, delay: d, filterFreq: 900 + Math.random() * 700 });
      this._tone(180 + Math.random() * 140, 0.04, { type: 'triangle', gain: 0.07, delay: d, endFreq: 110 });
    }
    // Golpe final sobre la mesa
    this._tone(140, 0.1, { type: 'sine', gain: 0.16, delay: 0.36, endFreq: 75 });
  }

  buildWood() {
    // Golpe cálido de madera para poblado/carretera
    this._tone(210, 0.08, { type: 'triangle', gain: 0.18, endFreq: 120 });
    this._tone(340, 0.11, { type: 'sine', gain: 0.12, delay: 0.05, endFreq: 260 });
    this._noise(0.05, { gain: 0.08, filterFreq: 800 });
  }

  buildShip() {
    // Salpicadura suave + chasquido de vela
    this._noise(0.22, { gain: 0.11, filterFreq: 650, filterType: 'lowpass' });
    this._tone(280, 0.12, { type: 'sine', gain: 0.11, delay: 0.06, endFreq: 440 });
  }

  buildCity() {
    // Acorde sólido de piedra / campana
    this._tone(261.6, 0.28, { type: 'triangle', gain: 0.15 });
    this._tone(329.6, 0.32, { type: 'triangle', gain: 0.12, delay: 0.06 });
    this._tone(392.0, 0.38, { type: 'triangle', gain: 0.14, delay: 0.12 });
    this._tone(523.2, 0.45, { type: 'sine', gain: 0.1, delay: 0.18 });
  }

  knight() {
    // Destello metálico de espada
    this._tone(980, 0.16, { type: 'sawtooth', gain: 0.05, endFreq: 620 });
    this._tone(1480, 0.22, { type: 'triangle', gain: 0.07, delay: 0.02, endFreq: 1240 });
    this._noise(0.07, { gain: 0.06, filterFreq: 2800, filterType: 'highpass' });
  }

  barbarianTick() {
    this._tone(130, 0.14, { type: 'sawtooth', gain: 0.08, endFreq: 95 });
  }

  barbarianHorn() {
    // Cuerno grave de guerra
    this._tone(110, 0.65, { type: 'sawtooth', gain: 0.1, endFreq: 98 });
    this._tone(165, 0.55, { type: 'sawtooth', gain: 0.07, delay: 0.05, endFreq: 146 });
  }

  robber() {
    // Tono tenso descendente
    this._tone(330, 0.16, { type: 'triangle', gain: 0.13, endFreq: 220 });
    this._tone(240, 0.24, { type: 'triangle', gain: 0.13, delay: 0.12, endFreq: 145 });
  }

  trade() {
    // Tintineo de monedas
    this._tone(1250, 0.14, { type: 'sine', gain: 0.1 });
    this._tone(1680, 0.22, { type: 'sine', gain: 0.11, delay: 0.07 });
  }

  cardDraw() {
    this._noise(0.09, { gain: 0.08, filterFreq: 2100 });
    this._tone(520, 0.09, { type: 'triangle', gain: 0.07, delay: 0.03, endFreq: 740 });
  }

  fogReveal() {
    // Arpegio brillante de descubrimiento
    [523.2, 659.2, 784, 1046.5].forEach((f, i) => {
      this._tone(f, 0.28, { type: 'sine', gain: 0.09, delay: i * 0.06 });
    });
  }

  turnStart() {
    this._tone(440, 0.18, { type: 'triangle', gain: 0.1 });
    this._tone(554.4, 0.24, { type: 'sine', gain: 0.09, delay: 0.09 });
  }

  victory() {
    // Fanfarria triunfal
    const notes = [
      [392.0, 0.00, 0.16],
      [523.2, 0.14, 0.16],
      [659.2, 0.28, 0.18],
      [784.0, 0.44, 0.55],
      [659.2, 0.44, 0.55],
    ];
    for (const [f, d, dur] of notes) {
      this._tone(f, dur, { type: 'triangle', gain: 0.13, delay: d });
    }
  }
}

export const sound = new SoundEngine();
