import type { SimEvent } from '../sim/sim';

/** Loudness and stereo position of a sound relative to the listener. */
export interface Placement {
  gain: number;
  pan: number;
}

/** Everything is synthesised; there are no audio files. Starts on the first user gesture, as browsers require. */
export class Sound {
  muted = false;

  private context: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private laser: { gain: GainNode; stop(): void } | null = null;
  private rain: GainNode | null = null;
  private raining = false;
  private lastBoom = -1;

  /** Call from a click or key press. */
  unlock(): void {
    if (this.context !== null) {
      if (this.context.state === 'suspended') void this.context.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const c = (this.context = new AudioContext());
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 10;
    limiter.attack.value = 0.002;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(limiter).connect(c.destination);

    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.setRain(this.raining);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.context !== null) this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.context.currentTime, 0.02);
  }

  setRain(on: boolean): void {
    this.raining = on;
    const c = this.context;
    if (c === null) return;
    if (this.rain === null) {
      if (!on) return;
      const gain = c.createGain();
      gain.gain.value = 0;
      const source = c.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      source.connect(this.filter('bandpass', 2600, 0.4)).connect(gain).connect(this.master);
      source.start();
      this.rain = gain;
    }
    this.rain.gain.setTargetAtTime(on ? 0.035 : 0, c.currentTime, 0.6);
  }

  setLaser(on: boolean): void {
    const c = this.context;
    if (c === null || on === (this.laser !== null)) return;
    if (!on) {
      this.laser!.stop();
      this.laser = null;
      return;
    }
    const gain = c.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.13, c.currentTime, 0.03);
    gain.connect(this.master);
    const filter = this.filter('lowpass', 1400, 6);
    filter.connect(gain);
    const wobble = c.createOscillator();
    const depth = c.createGain();
    wobble.frequency.value = 27;
    depth.gain.value = 500;
    wobble.connect(depth).connect(filter.frequency);
    const voices = [88, 88.9, 176.6].map((f) => {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(filter);
      return o;
    });
    const sizzle = c.createBufferSource();
    sizzle.buffer = this.noise;
    sizzle.loop = true;
    const hiss = c.createGain();
    hiss.gain.value = 0.25;
    sizzle.connect(this.filter('highpass', 4200, 0.7)).connect(hiss).connect(gain);
    const sources = [wobble, sizzle, ...voices];
    for (const s of sources) s.start();
    this.laser = {
      gain,
      stop: () => {
        gain.gain.setTargetAtTime(0, c.currentTime, 0.04);
        for (const s of sources) s.stop(c.currentTime + 0.3);
      },
    };
  }

  play(event: SimEvent, at: Placement): void {
    if (this.context === null || this.muted || at.gain < 0.01) return;
    switch (event.type) {
      case 'launch': return this.launch(at);
      case 'explosion': return this.explosion(at, event.size);
      case 'stick': return this.beep(at);
      case 'place': return this.pop(at, 520, 210, 0.3);
      case 'chisel': return this.chip(at);
      case 'land': return this.rubble(at, Math.min(1, event.size / 14), 0);
    }
  }

  private launch(at: Placement): void {
    const c = this.context!, t = c.currentTime, out = this.output(at, 0.5);
    this.burst(out, t, 0.75, 'bandpass', 420, 2600, 1.1, 0.9);
    this.tone(out, t, 'sawtooth', 190, 55, 0.22, 0.35);
  }

  private explosion(at: Placement, size: number): void {
    const c = this.context!, t = c.currentTime;
    // A chain of barrels lands within a few frames: thin it out instead of clipping.
    const crowd = t - this.lastBoom < 0.05 ? 0.35 : 1;
    this.lastBoom = t;
    const weight = Math.min(1.3, size / 8);
    const out = this.output(at, crowd);
    this.tone(out, t, 'sine', 105, 26, 0.95 * weight, 1.1);
    this.tone(out, t, 'triangle', 210, 42, 0.16, 0.6);
    this.burst(out, t, 0.06, 'highpass', 1800, 900, 0.5, 0.7);
    this.burst(out, t, 1.3, 'lowpass', 1900, 90, 0.6, 1.0);
    if (crowd === 1) this.rubble(at, 0.6 * weight, 0.16);
  }

  /** Random clacks, thinning out. */
  private rubble(at: Placement, weight: number, delay: number): void {
    const c = this.context!, out = this.output(at, 0.5 * weight);
    const start = c.currentTime + delay;
    this.burst(out, start, 0.9, 'lowpass', 420, 110, 0.7, 0.9);
    const clacks = Math.round(6 + weight * 16);
    for (let k = 0; k < clacks; k++) {
      const t = start + Math.random() ** 1.6 * 1.2;
      const f = 260 + Math.random() * 1500;
      this.burst(out, t, 0.02 + Math.random() * 0.05, 'bandpass', f, f * 0.7, 5, 1.1 * (1 - (t - start) * 0.6));
    }
  }

  private beep(at: Placement): void {
    const c = this.context!, out = this.output(at, 0.25);
    this.tone(out, c.currentTime, 'square', 1480, 1480, 0.3, 0.05);
    this.tone(out, c.currentTime + 0.09, 'square', 1980, 1980, 0.3, 0.06);
  }

  private pop(at: Placement, from: number, to: number, gain: number): void {
    const c = this.context!, out = this.output(at, gain);
    this.tone(out, c.currentTime, 'sine', from, to, 1, 0.09);
    this.burst(out, c.currentTime, 0.015, 'highpass', 2500, 2500, 0.7, 0.4);
  }

  private chip(at: Placement): void {
    const c = this.context!, out = this.output(at, 0.4);
    const f = 900 + Math.random() * 700;
    this.burst(out, c.currentTime, 0.07, 'bandpass', f, f * 0.5, 3, 1.2);
  }

  private output(at: Placement, gain: number): AudioNode {
    const c = this.context!;
    const g = c.createGain();
    g.gain.value = at.gain * gain;
    const pan = c.createStereoPanner();
    pan.pan.value = at.pan;
    g.connect(pan).connect(this.master);
    return g;
  }

  private filter(type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
    const f = this.context!.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  private tone(out: AudioNode, t: number, type: OscillatorType, from: number, to: number, gain: number, length: number): void {
    const c = this.context!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length * 0.7);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + length);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + length);
  }

  private burst(
    out: AudioNode, t: number, length: number, type: BiquadFilterType, from: number, to: number, q: number, gain: number,
  ): void {
    const c = this.context!;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = this.filter(type, from, q);
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + length);
    const g = c.createGain();
    g.gain.setValueAtTime(Math.max(0.001, gain), t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + length);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random(), length + 0.02);
  }
}
