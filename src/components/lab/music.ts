// The lab's music, played from recordings of real instruments (public/lab/music: single notes of the Fluid R3 GM sound font by Frank Wen, a few to the octave; the notes between are
// the nearest recording played a little faster or slower). Two pieces, both written for the lab:
//   the song: sixteen bars in C that go round for as long as the lab is open, quietly: tuba and guitar under a glockenspiel tune;
//   the start: three bars of funk in E and a last chord, when a disaster starts: slap bass, clavinet, brass and a drum kit.
// Nothing sounds before the visitor has touched the page (browsers do not allow it), and the song stops while the page is out of sight.

const HAVE: Record<string, number[]> = {
  slap_bass_1: [28, 31, 34, 37, 40, 43, 46, 49, 52], clavinet: [52, 55, 58, 61, 64, 67, 70, 73, 76, 79], brass_section: [52, 55, 58, 61, 64, 67, 70, 73, 76, 79, 82],
  tuba: [31, 34, 37, 40, 43, 46, 49, 52, 55], acoustic_guitar_nylon: [52, 55, 58, 61, 64, 67, 70, 73, 76, 79], glockenspiel: [72, 75, 78, 81, 84, 87, 90, 93, 96],
  marimba: [55, 58, 61, 64, 67, 70, 73, 76, 79, 82], pizzicato_strings: [48, 51, 54, 57, 60, 63, 66, 69, 72, 75, 78], whistle: [72, 75, 78, 81, 84, 87, 90, 93],
};
type Inst = keyof typeof HAVE | 'drums';
/** One sound: when (in beats from the start of the piece), what, how long (beats) and how hard. A drum has a name in place of a pitch. */
export interface Hit { at: number; inst: Inst; note: number | string; len: number; vel: number }

// ---------- the recordings ----------
const bank = new Map<string, Promise<AudioBuffer | null>>();
function recording(ctx: BaseAudioContext, inst: Inst, key: number | string): Promise<AudioBuffer | null> {
  const name = `${inst}/${key}`; let p = bank.get(name);
  if (!p) { p = fetch(`/lab/music/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => ctx.decodeAudioData(b)).catch(() => null); bank.set(name, p); }
  return p;
}
const nearest = (inst: Inst, midi: number) => HAVE[inst].reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a));
const keyOf = (h: Hit) => (h.inst === 'drums' ? h.note : nearest(h.inst, h.note as number));
/** All the recordings a piece needs, fetched (once) and opened. */
export async function fetchFor(ctx: BaseAudioContext, hits: Hit[]): Promise<Map<string, AudioBuffer>> {
  const want = new Map<string, Promise<AudioBuffer | null>>(); for (const h of hits) { const k = keyOf(h); want.set(`${h.inst}/${k}`, recording(ctx, h.inst, k)); }
  const got = new Map<string, AudioBuffer>(); await Promise.all([...want].map(async ([k, p]) => { const b = await p; if (b) got.set(k, b); })); return got;
}
/** Sets the sounds of a piece on the clock of an audio context: beat 0 is at t0. */
export function play(ctx: BaseAudioContext, out: AudioNode, got: Map<string, AudioBuffer>, hits: Hit[], t0: number, beat: number, from = -Infinity, to = Infinity): void {
  for (const h of hits) {
    if (h.at < from || h.at >= to) continue; const k = keyOf(h), buf = got.get(`${h.inst}/${k}`); if (!buf) continue;
    const t = Math.max(ctx.currentTime, t0 + h.at * beat), src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = buf;
    if (h.inst !== 'drums') src.playbackRate.value = 2 ** (((h.note as number) - (k as number)) / 12);
    const end = t + Math.max(0.05, h.len * beat); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(h.vel, t + 0.004); g.gain.setValueAtTime(h.vel, end); g.gain.setTargetAtTime(0.0001, end, h.inst === 'drums' ? 0.08 : 0.035);
    src.connect(g); g.connect(out); src.start(t); src.stop(end + 0.5);
  }
}

// ---------- the start of a disaster: three bars of funk in E, and a last chord ----------
export const START_BPM = 104;
export const START: Hit[] = (() => {
  const H: Hit[] = [], s = 0.25, sw = 0.04;                                      // a sixteenth, and how late the off ones come (beats)
  const at = (bar: number, step: number) => bar * 4 + step * s + (step % 2 ? sw : 0);
  const d = (bar: number, step: number, note: string, vel: number) => H.push({ at: at(bar, step), inst: 'drums', note, len: 1, vel });
  const n = (inst: Inst, bar: number, step: number, note: number, len: number, vel: number) => H.push({ at: at(bar, step), inst, note, len: len * s * 0.92, vel });
  const chord = (inst: Inst, bar: number, step: number, notes: number[], len: number, vel: number) => { for (const m of notes) n(inst, bar, step, m, len, vel); };
  const E9 = [56, 62, 66], Eb9 = [55, 61, 65], BR = [62, 66, 68, 71], BRb = [61, 65, 67, 70];      // E9 without its root, for the clavinet and for the brass; and the same a half step under it
  // a pick-up on the snare, then the kit
  d(-1, 14, 'snare', 0.5); d(-1, 15, 'snare', 0.75); d(0, 0, 'crash', 0.5);
  for (let bar = 0; bar < 2; bar++) {
    for (const st of [0, 7, 10]) d(bar, st, 'kick', 0.95); if (bar === 1) d(bar, 3, 'kick', 0.6);
    for (const st of [4, 12]) { d(bar, st, 'snare', 0.85); if (bar === 1) d(bar, st, 'clap', 0.5); } for (const st of [7, 9, 15]) d(bar, st, 'snare', 0.16);      // (ghost notes)
    for (let st = 0; st < 16; st++) { if (st === 14) d(bar, st, 'openhat', 0.3); else d(bar, st, 'hat', [0.42, 0.14, 0.3, 0.16][st % 4]); }
    if (bar === 1) for (const st of [0, 4, 8, 12]) d(bar, st, 'cowbell', 0.22);
  }
  // slap bass: the low E thumbed, its octave popped
  for (const [st, m, len, v] of [[0, 28, 2, 1], [3, 28, 1, 0.7], [4, 40, 1, 0.9], [6, 38, 1, 0.75], [7, 40, 1, 0.9], [10, 31, 1, 0.8], [11, 33, 1, 0.8], [12, 34, 1, 0.85], [13, 35, 1, 0.9], [15, 40, 1, 0.9]] as const) n('slap_bass_1', 0, st, m, len, v);
  for (const [st, m, len, v] of [[0, 28, 2, 1], [2, 40, 1, 0.9], [3, 28, 1, 0.7], [6, 43, 1, 0.9], [7, 40, 1, 0.85], [10, 33, 1, 0.85], [11, 33, 1, 0.6], [12, 45, 1, 0.9], [14, 35, 1, 0.85], [15, 38, 1, 0.9]] as const) n('slap_bass_1', 1, st, m, len, v);
  // clavinet: short chords between the beats
  for (let bar = 0; bar < 2; bar++) { for (const [st, v] of [[2, 0.5], [3, 0.3], [5, 0.5], [8, 0.55], [9, 0.3], [11, 0.5], [14, 0.5]] as const) chord('clavinet', bar, st, E9, 0.8, v); chord('clavinet', bar, 15, Eb9, 0.8, 0.45); }
  // brass: two stabs in the first bar, three in the second
  chord('brass_section', 0, 6, BR, 0.9, 0.5); chord('brass_section', 0, 7, BR, 2.5, 0.55);
  chord('brass_section', 1, 0, BR, 0.9, 0.55); chord('brass_section', 1, 9, BRb, 0.9, 0.45); chord('brass_section', 1, 10, BR, 2.5, 0.55);
  // the third bar: everybody plays the same line and stops, then climbs to the last chord
  for (const [st, m, len] of [[0, 28, 2], [3, 31, 2], [6, 33, 2], [8, 34, 1], [9, 35, 2]] as const) { n('slap_bass_1', 2, st, m, len, 1); n('clavinet', 2, st, m + 24, len, 0.6); n('brass_section', 2, st, m + 24, len, 0.5); n('brass_section', 2, st, m + 36, len, 0.4); d(2, st, 'kick', 0.95); d(2, st, st === 9 ? 'snare' : 'hat', st === 9 ? 0.8 : 0.4); }
  for (const [st, up] of [[12, -3], [13, -2], [14, -1]] as const) { chord('brass_section', 2, st, BR.map((m) => m + up), 0.8, 0.5); n('slap_bass_1', 2, st, 40 + up, 0.8, 0.9); d(2, st, 'snare', 0.55 + 0.12 * (st - 12)); } d(2, 15, 'snare', 0.9);
  // the last chord: E7 with a sharp nine, and everything that can ring
  chord('brass_section', 3, 0, [52, 56, 62, 67, 71, 76], 11, 0.5); chord('clavinet', 3, 0, [56, 62, 67], 6, 0.5); n('slap_bass_1', 3, 0, 28, 10, 1); d(3, 0, 'kick', 1); d(3, 0, 'crash', 0.6); d(3, 0, 'snare', 0.5);
  return H;
})();
export const START_BEATS = 3 * 4 + 3;                                             // how long it lasts, with the last chord ringing

// ---------- the song: sixteen bars in C that go round ----------
export const SONG_BPM = 120, SONG_BEATS = 16 * 4;
export const SONG: Hit[] = (() => {
  const H: Hit[] = [], sw = 0.07;                                                 // the off eighths come a little late: it skips along
  const at = (bar: number, eighth: number) => bar * 4 + eighth * 0.5 + (eighth % 2 ? sw : 0);
  const n = (inst: Inst, bar: number, e: number, note: number, len: number, vel: number) => H.push({ at: at(bar, e), inst, note, len: len * 0.5 * 0.9, vel });
  const d = (bar: number, e: number, note: string, vel: number) => H.push({ at: at(bar, e), inst: 'drums', note, len: 1, vel });
  const CH = { C: [60, 64, 67], F: [60, 65, 69], Am: [60, 64, 69], Dm: [62, 65, 69], G: [59, 62, 67], G7: [59, 65, 67] }, LOW = { C: [36, 43], F: [41, 36], Am: [45, 40], Dm: [38, 45], G: [43, 38], G7: [43, 38] };
  const bars: (keyof typeof CH)[] = ['C', 'C', 'F', 'C', 'C', 'Am', 'Dm', 'G7', 'C', 'C', 'F', 'F', 'C', 'G7', 'C', 'G7'];
  bars.forEach((c, bar) => {
    const second = bar >= 8;
    n('tuba', bar, 0, LOW[c][0], 1.6, 0.8); n('tuba', bar, 4, LOW[c][1], 1.6, 0.7);                                   // oom
    for (const e of [2, 6]) for (const m of CH[c]) n('acoustic_guitar_nylon', bar, e, m, 1, 0.42);                     // pah
    for (const e of [3, 7]) for (const m of CH[c]) n('acoustic_guitar_nylon', bar, e, m, 0.7, 0.24);
    d(bar, 0, 'kick', 0.55); d(bar, 4, 'kick', 0.5); d(bar, 2, 'stick', 0.4); d(bar, 6, 'stick', 0.45);
    for (let e = 0; e < 8; e++) d(bar, e, 'maracas', e % 2 ? 0.16 : 0.26);
    if (second) { d(bar, 2, 'tamb', 0.22); d(bar, 6, 'tamb', 0.25); for (const e of [2, 6]) for (const m of CH[c]) n('pizzicato_strings', bar, e, m + 12, 1, 0.26); }
    if (bar % 4 === 0) d(bar, 0, 'triangle', 0.3);
    if ((bar >= 4 && bar < 8) || bar >= 12) { const [r, t, f] = CH[c].map((m) => m + 12); [r, t, f, t, r, t, f, t].forEach((m, e) => n('marimba', bar, e, m, 1, e % 2 ? 0.2 : 0.28)); }      // (the chord, broken, under the tune)
  });
  for (const bar of [7, 15]) for (const e of [4, 5, 6, 7]) d(bar, e, e % 2 ? 'wood' : 'claves', 0.4);                  // (clip, clop, at the end of each half)
  // the tune: [eighth of its bar, note, eighths long] (72 is the C above middle C)
  const TUNE: [number, number, number][][] = [
    [[0, 76, 1], [1, 79, 1], [2, 84, 2], [4, 79, 1], [5, 76, 1], [6, 79, 2]],
    [[0, 81, 1], [1, 79, 1], [2, 76, 2], [4, 72, 2], [6, 74, 1], [7, 76, 1]],
    [[0, 77, 1], [1, 81, 1], [2, 84, 2], [4, 81, 1], [5, 77, 1], [6, 81, 2]],
    [[0, 79, 3], [3, 76, 1], [4, 79, 4]],
    [[0, 76, 1], [1, 79, 1], [2, 84, 2], [4, 86, 1], [5, 84, 1], [6, 81, 2]],
    [[0, 84, 1], [1, 83, 1], [2, 81, 2], [4, 76, 2], [6, 81, 2]],
    [[0, 77, 1], [1, 76, 1], [2, 74, 1], [3, 77, 1], [4, 81, 2], [6, 77, 2]],
    [[0, 79, 1], [1, 81, 1], [2, 83, 1], [3, 86, 1], [4, 79, 4]],
    [[0, 84, 2], [2, 79, 1], [3, 76, 1], [4, 84, 2], [6, 79, 1], [7, 76, 1]],
    [[0, 86, 1], [1, 84, 1], [2, 81, 1], [3, 79, 1], [4, 76, 2], [6, 79, 2]],
    [[0, 81, 2], [2, 77, 1], [3, 81, 1], [4, 84, 2], [6, 81, 2]],
    [[0, 84, 1], [1, 86, 1], [2, 84, 1], [3, 81, 1], [4, 77, 2], [6, 81, 2]],
    [[0, 79, 1], [1, 76, 1], [2, 79, 1], [3, 84, 1], [4, 88, 2], [6, 84, 2]],
    [[0, 86, 2], [2, 83, 1], [3, 79, 1], [4, 83, 1], [5, 86, 1], [6, 89, 2]],
    [[0, 88, 1], [1, 86, 1], [2, 84, 2], [4, 79, 1], [5, 76, 1], [6, 72, 2]],
    [[0, 74, 1], [1, 76, 1], [2, 77, 1], [3, 79, 1], [4, 81, 1], [5, 83, 1], [6, 86, 2]],
  ];
  TUNE.forEach((row, bar) => { for (const [e, m, len] of row) { n('glockenspiel', bar, e, m, Math.max(2, len), 0.5); if (bar >= 8) n('whistle', bar, e, m, len, 0.3); } });      // (the second time round, somebody whistles along)
  return H;
})();

// ---------- playing them in the lab ----------
let ctx: AudioContext | null = null, master: GainNode | null = null, songOut: GainNode | null = null, wantSong = false, level = 0.7, armed = false;
let songGot: Map<string, AudioBuffer> | null = null, songT0 = 0, songDone = 0, timer: ReturnType<typeof setInterval> | null = null, loading = false;
const SONG_GAIN = 0.5, START_GAIN = 0.55; let starts = 0;
function context(): AudioContext | null {
  if (ctx) return ctx; if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!AC) return null;
  ctx = new AC(); const squash = ctx.createDynamicsCompressor(); squash.threshold.value = -10; squash.ratio.value = 4; master = ctx.createGain(); master.gain.value = level; master.connect(squash); squash.connect(ctx.destination);
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) void ctx.suspend(); else if (wantSong) void ctx.resume(); });
  return ctx;
}
function tick() {
  if (!ctx || !songOut || !songGot || !wantSong) return; const beat = 60 / SONG_BPM, now = ctx.currentTime;
  if (songT0 + songDone * beat < now - 0.5) { songT0 = now + 0.1 - songDone * beat; }                                   // (it was held up, say by the page having been out of sight: it goes on from where it was)
  while (songT0 + songDone * beat < now + 2.5) { const bar = Math.round(songDone / 4), inLoop = (bar % 16) * 4; play(ctx, songOut, songGot, SONG, songT0 + (songDone - inLoop) * beat, beat, inLoop, inLoop + 4); songDone += 4; }
}
async function begin() {
  const c = context(); if (!c || !master || loading || timer) return; loading = true;
  try { await c.resume(); songGot ??= await fetchFor(c, SONG); } catch { /* no sound here */ } loading = false;
  if (!wantSong || !songGot?.size || timer) return;
  songOut = c.createGain(); songOut.gain.setValueAtTime(0.0001, c.currentTime); songOut.gain.linearRampToValueAtTime(SONG_GAIN, c.currentTime + 1.5); songOut.connect(master);
  songT0 = c.currentTime + 0.15; songDone = 0; tick(); timer = setInterval(tick, 400);
  void fetchFor(c, START);                                                       // (so that the start tune is on time when it is wanted)
}
function end() { if (timer) { clearInterval(timer); timer = null; } const o = songOut; songOut = null; if (o && ctx) { o.gain.cancelScheduledValues(ctx.currentTime); o.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12); setTimeout(() => o.disconnect(), 1500); } }
function arm() {                                                                   // (a browser lets a page make a sound only after it has been touched)
  if (armed || typeof window === 'undefined') return; armed = true;
  const go = () => { window.removeEventListener('pointerdown', go); window.removeEventListener('keydown', go); armed = false; if (wantSong) void begin(); };
  window.addEventListener('pointerdown', go); window.addEventListener('keydown', go);
}
/** The song that goes round: whether it is wanted, and how loud all the music is (0..1). */
export function song(on: boolean, loud: number): void {
  level = Math.min(1, Math.max(0, loud)); if (master && ctx) master.gain.setTargetAtTime(level, ctx.currentTime, 0.05);
  wantSong = on; if (!on) { end(); return; } if (timer) return;
  if (ctx && ctx.state === 'running') void begin(); else arm();
}
/** A disaster starts: the three bars of funk. The song steps back while they play. */
export async function startTune(loud: number): Promise<void> {
  try {
    const c = context(); if (!c || !master) return; level = Math.min(1, Math.max(0, loud)); master.gain.setTargetAtTime(level, c.currentTime, 0.05); await c.resume(); if (c.state !== 'running') return;
    const got = await fetchFor(c, START); if (!got.size) return; const beat = 60 / START_BPM, t0 = c.currentTime + 0.12 + 0.5 * beat, out = c.createGain(); out.gain.value = START_GAIN; out.connect(master);
    play(c, out, got, START, t0, beat); starts++; const secs = (START_BEATS + 1) * beat; setTimeout(() => out.disconnect(), (secs + 3) * 1000);
    if (songOut) { const g = songOut.gain; g.cancelScheduledValues(c.currentTime); g.setTargetAtTime(SONG_GAIN * 0.12, c.currentTime, 0.08); g.setTargetAtTime(SONG_GAIN, t0 + (START_BEATS - 1) * beat, 0.6); }
  } catch { /* no sound here */ }
}
/** Everything quiet, when the lab is left. */
export function hush(): void { wantSong = false; end(); }
if (typeof window !== 'undefined') (window as unknown as { __music?: unknown }).__music = { state: () => ({ ctx: ctx?.state ?? null, song: !!timer, beats: songDone, starts }), START, START_BPM, START_BEATS, SONG, SONG_BPM, SONG_BEATS, fetchFor, play };      // (for the tests)
