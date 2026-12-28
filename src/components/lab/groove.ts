// A short tune of the lab's own, played when the cache is switched on: two bars of a bass line in E minor with a drum under it and two stabs of a chord over it. All of it is made on the spot
// (nothing is fetched), and it is over in under four seconds.
let ctx: AudioContext | null = null, until = 0;
export function groove(loud = 0.6): void {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!AC) return;
    ctx ??= new AC(); const c = ctx; void c.resume(); if (c.currentTime < until) return;      // (not twice over itself)
    const t0 = c.currentTime + 0.05, beat = 60 / 108, s16 = beat / 4, swing = s16 * 0.18, out = c.createGain(), squash = c.createDynamicsCompressor();
    out.gain.value = 0.5 * Math.min(1, Math.max(0.25, loud)); out.connect(squash); squash.connect(c.destination);
    const at = (step: number) => t0 + step * s16 + (step % 2 ? swing : 0), hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
    const noise = c.createBuffer(1, c.sampleRate * 0.3, c.sampleRate), nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const bass = (step: number, midi: number, len: number, vel = 1) => {
      const t = at(step), o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.value = hz(midi); f.type = 'lowpass'; f.Q.value = 7;
      f.frequency.setValueAtTime(1500 * vel, t); f.frequency.exponentialRampToValueAtTime(240, t + len * s16 * 0.9);      // (the filter closing is what gives each note its "wow")
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.7 * vel, t + 0.008); g.gain.setTargetAtTime(0.0001, t + len * s16 * 0.75, 0.03); o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + len * s16 + 0.2);
    };
    const kick = (step: number) => { const t = at(step), o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.11); g.gain.setValueAtTime(0.95, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.22); };
    const hit = (step: number, high: boolean, vel: number) => {
      const t = at(step), n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), len = high ? 0.045 : 0.15; n.buffer = noise; f.type = high ? 'highpass' : 'bandpass'; f.frequency.value = high ? 7500 : 1900; f.Q.value = high ? 0.7 : 0.9;
      g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); n.connect(f); f.connect(g); g.connect(out); n.start(t); n.stop(t + len + 0.02);
    };
    const stab = (step: number, notes: number[], len: number) => {
      const t = at(step), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 1.1; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16, t + 0.006); g.gain.setTargetAtTime(0.0001, t + len, 0.035); f.connect(g); g.connect(out);
      for (const m of notes) for (const cents of [-7, 7]) { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = hz(m); o.detune.value = cents; o.connect(f); o.start(t); o.stop(t + len + 0.25); }
    };
    // two bars of sixteenths: E1 = 28
    for (const [st, m, len, v] of [[0, 28, 2, 1], [3, 28, 1, 0.7], [4, 40, 1, 0.9], [6, 35, 1, 0.8], [7, 38, 2, 0.9], [10, 28, 1, 0.7], [11, 31, 1, 0.8], [12, 33, 1, 0.9], [14, 34, 1, 0.8], [15, 35, 1, 0.9],
      [16, 28, 2, 1], [19, 28, 1, 0.7], [20, 40, 1, 0.9], [22, 38, 1, 0.8], [23, 35, 2, 0.9], [26, 33, 1, 0.8], [27, 31, 1, 0.8], [28, 28, 4, 1]] as const) bass(st, m, len, v);
    for (const st of [0, 7, 10, 16, 23, 26]) kick(st); for (const st of [4, 12, 20, 28]) hit(st, false, 0.5);
    for (let st = 0; st < 30; st++) hit(st, true, st % 4 === 2 ? 0.2 : st % 2 ? 0.07 : 0.12);
    stab(6, [62, 67, 71, 76], 0.09); stab(14, [62, 67, 71, 76], 0.07); stab(22, [64, 69, 73, 78], 0.09); stab(28, [62, 67, 71, 76], 0.32);      // (an E minor seventh, a step up once, and home)
    until = at(32);
  } catch { /* no sound on this device: the switch still works */ }
}
