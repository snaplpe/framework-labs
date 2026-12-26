// What it all sounds like. Everything is cut from recordings (tools/lab/sound/make.py): loops for the wind, the rain, the ground and the sea, and strips of short ones for whatever is
// struck, breaks or is walked on. Nothing is fetched, and no sound is made, before the visitor has clicked something and has the sound on. A sound comes from where it happens: from the
// left or the right, fainter and duller the further off it is, and as much later as it takes to get here.
import { CLAPS, HITS, LOOPS, STEPS } from './sounds.ts';

type Vec3 = [number, number, number];
export type Hit = keyof typeof HITS;
export type Tread = keyof typeof STEPS;
// every loop that can be heard by itself, and the recording it is made from
const VOICES = { wind: 'wind', roar: 'wind', rain: 'rain', fire: 'fire', surf: 'surf', wave: 'surf', flood: 'stream', brook: 'stream', birds: 'birds', night: 'night', rumble: 'rumble', diesel: 'diesel', motor: 'diesel' } as const satisfies Record<string, keyof typeof LOOPS>;
export type Voice = keyof typeof VOICES;
interface Channel { src: AudioBufferSourceNode; low: BiquadFilterNode; gain: GainNode; idle: number }
type Bits = readonly (readonly number[])[]; const hits = HITS as Record<Hit, Bits>, steps = STEPS as Record<Tread, Bits>;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x), MOST = 26;
export type Sound = ReturnType<typeof createSound>;

export function createSound(base: string) {
  let ctx: AudioContext | null = null, out: GainNode | null = null, loud = 0, dead = false, playing = 0, din = 0, time = 1; const buffers = new Map<string, AudioBuffer | null>(), asked = new Set<string>(), on = new Map<Voice, Channel>(), want = new Map<Voice, { g: number; rate: number; cut: number }>(), lately = new Map<string, number>(); let ear: Vec3 = [0, 0, 0], right: Vec3 = [1, 0, 0];
  function wake() {
    if (dead || loud <= 0 || typeof AudioContext === 'undefined') return; if (!ctx) { try { ctx = new AudioContext(); } catch { loud = 0; return; } const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -14; lim.knee.value = 12; lim.ratio.value = 9; lim.attack.value = 0.002; lim.release.value = 0.22; out = ctx.createGain(); out.gain.value = loud * loud; out.connect(lim); lim.connect(ctx.destination); fetchIn('hits'); }
    if (ctx.state === 'suspended' && !document.hidden) void ctx.resume().catch(() => {});
  }
  function fetchIn(name: string) { if (asked.has(name) || !ctx) return; asked.add(name); const c = ctx; fetch(`${base}/${name}.mp3`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).then((b) => c.decodeAudioData(b)).then((b) => { buffers.set(name, b); }).catch(() => { buffers.set(name, null); }); }
  const EVENTS = ['pointerdown', 'keydown', 'touchend'] as const, seen = () => { if (!ctx) return; if (document.hidden) void ctx.suspend().catch(() => {}); else if (loud > 0) void ctx.resume().catch(() => {}); };
  for (const e of EVENTS) window.addEventListener(e, wake, { capture: true, passive: true }); document.addEventListener('visibilitychange', seen);
  /** One short sound out of a strip. */
  function play(strip: string, at: readonly number[], p: Vec3 | null, power: number, rate: number, dull = 1, late = 0, near = 12) {      // near: at this distance it is half as loud
   
    if (!ctx || !out || ctx.state !== 'running' || loud <= 0 || !time) return; const b = buffers.get(strip); if (!b) { fetchIn(strip); return; }
    const d = p ? Math.hypot(p[0] - ear[0], p[1] - ear[1], p[2] - ear[2]) : 0, g = power / (1 + (d / near) ** 1.15) / (1 + 0.09 * din); if (g < 0.006 || playing >= MOST * clamp(0.3 + 2.4 * g, 0.3, 1.5)) return; din +=      // (in a din the taps are not heard, but the bangs are)
      Math.min(1.5, power); playing++;
    const src = ctx.createBufferSource(), low = ctx.createBiquadFilter(), gain = ctx.createGain(), side = ctx.createStereoPanner?.(); src.buffer = b; src.playbackRate.value = clamp(rate, 0.25, 3) * Math.pow(time, 0.6); low.type = 'lowpass'; low.frequency.value = clamp(19000 * dull / (1 + d / 28), 180, 20000); low.Q.value = 0.3; gain.gain.value = g;
    src.connect(low); low.connect(gain); if (side) { side.pan.value = p && d > 0.5 ? clamp(0.85 * ((p[0] - ear[0]) * right[0] + (p[1] - ear[1]) * right[1] + (p[2] - ear[2]) * right[2]) / d, -0.85, 0.85) : 0; gain.connect(side); side.connect(out); } else gain.connect(out);
    src.onended = () => { playing--; src.disconnect(); low.disconnect(); gain.disconnect(); side?.disconnect(); }; src.start(ctx.currentTime + late + (p ? Math.min(0.5, d / 343) : 0), at[0], at[1]);
  }
  const pick = <T,>(l: readonly T[]): T => l[Math.floor(Math.random() * l.length)];
  return {
    /** 0 to 1. */
    set(v: number) { loud = clamp(v, 0, 1); if (out && ctx) out.gain.setTargetAtTime(loud * loud, ctx.currentTime, 0.04); if (loud > 0 && (ctx || navigator.userActivation?.hasBeenActive)) wake(); },
    get on() { return loud > 0 && !!ctx && ctx.state === 'running'; },
    ears(p: Vec3, r: Vec3) { ear = p; right = r; },
    /** Something is struck or breaks. power: 0.1 a tap, 1 as hard as things get; kg: what it weighs: the heavier, the lower. */
    hit(kind: Hit, p: Vec3, power: number, kg = 10, dull = 1) {
      if (!ctx) return; const now = ctx.currentTime, was = lately.get(kind) ?? -9; if (now - was < 0.028 && power < 0.7) return; lately.set(kind, now); play('hits', pick(hits[kind]), p, clamp(power, 0, 1.4), clamp(1.22 - 0.13 * Math.log(Math.max(0.05, kg) / 6), 0.5, 1.7) * (0.93 + 0.14 * Math.random()), dull, 0, clamp(9 + 4 * Math.log10(Math.max(1, kg)), 9, 26));      // (what is heavy carries further)
     
    },
    clap(p: Vec3 | null, power: number, late = 0) { play('thunder', pick(CLAPS), p, power, 0.85 + 0.3 * Math.random(), p ? 1 : 0.14 + 0.2 * Math.random(), late, 40); },
    step(t: Tread, power: number) { play('steps', pick(steps[t]), null, power, 0.92 + 0.16 * Math.random()); },
    /** How loud one of the lasting sounds is to be from now on, how fast it runs and how much of its highs is left (Hz). */
    want(v: Voice, g: number, rate = 1, cut = 20000) { if (g > 0.003) want.set(v, { g, rate, cut }); else want.delete(v); },
    /** Once a picture. tempo: how fast time goes; in slow motion everything sounds lower, and when it stands still nothing does. */
    frame(dt: number, tempo: number) {
      time = tempo; din *= Math.exp(-dt / 0.14); if (!ctx || !out || ctx.state !== 'running') return; const now = ctx.currentTime, slow = Math.pow(Math.max(tempo, 0.05), 0.6);
      want.forEach((w, v) => {
        if (on.has(v) || !tempo) return; const file = VOICES[v], b = buffers.get(file); if (!b) { fetchIn(file); return; } const [at, len] = LOOPS[file], src = ctx!.createBufferSource(), low = ctx!.createBiquadFilter(), gain = ctx!.createGain(); src.buffer = b; src.loop = true; src.loopStart = at; src.loopEnd = at + len; low.type = 'lowpass'; low.Q.value = 0.2; low.frequency.value = w.cut; gain.gain.value = 0; src.playbackRate.value = w.rate * slow;
        src.connect(low); low.connect(gain); gain.connect(out!); src.start(now, at + Math.random() * len); on.set(v, { src, low, gain, idle: 0 });
      });
      on.forEach((c, v) => {
        const w = want.get(v), g = w && tempo ? w.g : 0; c.gain.gain.setTargetAtTime(g, now, g > c.gain.gain.value ? 0.25 : 0.4); if (w) { c.src.playbackRate.setTargetAtTime(clamp(w.rate * slow, 0.1, 3), now, 0.2); c.low.frequency.setTargetAtTime(clamp(w.cut, 60, 20000), now, 0.15); }
        c.idle = g > 0 ? 0 : c.idle + dt; if (c.idle > 4) { c.src.stop(); c.src.disconnect(); c.low.disconnect(); c.gain.disconnect(); on.delete(v); }
      });
    },
    get stats() { return { state: ctx?.state ?? 'none', playing, din, voices: Array.from(on.keys()), loaded: Array.from(buffers, ([k, b]) => `${k}${b ? '' : '!'}`) }; },
    dispose() { dead = true; for (const e of EVENTS) window.removeEventListener(e, wake, true); document.removeEventListener('visibilitychange', seen); on.clear(); void ctx?.close().catch(() => {}); ctx = null; },
  };
}
