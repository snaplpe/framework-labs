// Everything there is to know about one part, as a sheet somebody who builds, designs or checks structures can read: what it is made of and what that can take, its
// measurements and the properties of its cross-section, and what is happening to it this instant: how much of its strength is in use, the forces inside it, how far it has
// bent and whether it will stay bent, where it is and how fast it is going, what holds it, and the fire, wind and water on it. A part that has broken lists what it broke into.
import { KINDS, type Section } from './parts.ts';
import { isChunk, isMember, type Link, type Member, type Part, type Sim } from './sim.ts';
import type { HazardRun } from './hazards.ts';

export type SheetTone = 'ok' | 'warn' | 'bad';
export interface SheetRow { label: string; value: string; tone?: SheetTone; hint?: string }
export interface SheetGroup { id: string; title: string; rows: SheetRow[]; open?: boolean }
export interface Sheet {
  id: number; name: string; what: string;          // what: one line under the name (what kind of thing, or what it is a piece of)
  status: string; tone: SheetTone; used: number; peak: number;      // used, peak: how much of its strength is in use now, and the most since the disaster began (0..1 and beyond)
  groups: SheetGroup[];
}
export interface Pieces { count: number; mass: number; list: Sheet[]; many: boolean }      // many: more than can usefully be listed one by one (then list is empty)
/** What is known about a part besides what the part itself carries. */
export interface Trace { home: Float32Array | null; speed: number; peakSpeed: number; peak: number; links0: number }      // home: where it was (and how it was turned) when the disaster began

export const MOST_PIECES = 5, G = 9.81;
const fmt = (v: number, d = 1) => (Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
const sig = (v: number) => { const a = Math.abs(v); return fmt(v, a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3); };
const mm = (m: number, d = 0) => `${fmt(m * 1000, d)} mm`, metres = (m: number) => (Math.abs(m) < 0.995 ? mm(m) : `${fmt(m, 2)} m`);
const mpa = (p: number) => `${sig(p / 1e6)} MPa`, gpa = (p: number) => `${sig(p / 1e9)} GPa`;
const force = (N: number) => { const a = Math.abs(N); return a < 995 ? `${fmt(N, 0)} N` : a < 995e3 ? `${sig(N / 1e3)} kN` : `${sig(N / 1e6)} MN`; };
const moment = (Nm: number) => (Math.abs(Nm) < 995 ? `${fmt(Nm, 0)} N·m` : `${sig(Nm / 1e3)} kN·m`);
const kg = (m: number) => (m < 0.995 ? `${fmt(m * 1000, 0)} g` : m < 995 ? `${sig(m)} kg` : `${sig(m / 1000)} t`);
const energy = (J: number) => (J < 995 ? `${fmt(J, J < 10 ? 1 : 0)} J` : `${sig(J / 1000)} kJ`);
const share = (u: number) => (u > 9.99 ? 'over 1,000%' : `${fmt(u * 100, u < 0.0995 ? 1 : 0)}%`);
const tone = (u: number): SheetTone => (u >= 1 ? 'bad' : u >= 0.7 ? 'warn' : 'ok');
const volume = (v: number) => (v < 1e-3 ? `${fmt(v * 1e6, 0)} cm³` : v < 1 ? `${sig(v * 1000)} litres (${fmt(v, 3)} m³)` : `${sig(v)} m³`);
const upper = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s), deg = (r: number) => `${fmt(r * 180 / Math.PI, Math.abs(r) < 0.175 ? 1 : 0)}°`;
export const rootOf = (o: Part): number => (isChunk(o) ? (o.from as { root?: number }).root ?? o.from.id : o.root ?? o.id);
const CHECK: Record<string, string> = { bending: 'Bending', shear: 'Shear', compression: 'Compression', buckling: 'Buckling', tension: 'Tension' };

// ---- what it is made of
function material(o: Part): SheetGroup {
  const m = o.mat, rows: SheetRow[] = [{ label: 'Material', value: m.name }, { label: 'Density', value: `${fmt(m.density, 0)} kg/m³` }, { label: "Stiffness (Young's modulus E)", value: gpa(m.E) },
    { label: upper(m.limit), value: mpa(m.strength), hint: 'What it takes in tension and in bending' }];
  if (m.comp) rows.push({ label: 'Compressive strength', value: mpa(m.comp) });
  rows.push({ label: 'Shear strength', value: mpa(m.shear) }, { label: 'How it fails', value: m.ductile ? 'Ductile: it yields and stays bent before it tears' : m.brittle ? 'Brittle: it snaps at its limit' : 'It gives way at its limit' });
  if (m.elong) rows.push({ label: 'Stretch before it tears', value: `${fmt(m.elong * 100, 0)}%` });
  rows.push({ label: 'Friction (coefficient)', value: fmt(m.friction, 2) });
  if (o.tough && o.tough !== 1) rows.push({ label: 'Strengthened', value: `${sig(o.tough)} times its strength as supplied` });
  if (o.k.s < 0.995 || o.k.e < 0.995) rows.push({ label: 'Strength left', value: share(o.k.s), tone: o.k.s < 0.5 ? 'bad' : 'warn', hint: 'Heat takes strength away' }, { label: 'Stiffness left', value: share(o.k.e), tone: o.k.e < 0.5 ? 'bad' : 'warn' });
  return { id: 'material', title: 'Material', rows };
}

// ---- its measurements
function sectionRows(s: Section, L: number): SheetRow[] {
  const r = Math.sqrt(Math.max(0, s.Imin) / Math.max(1e-12, s.A)), cm4 = (I: number) => `${sig(I * 1e8)} cm⁴`, cm3 = (S: number) => `${sig(S * 1e6)} cm³`;
  return [{ label: 'Cross-section area A', value: s.A < 1e-3 ? `${fmt(s.A * 1e6, 0)} mm²` : `${sig(s.A * 1e4)} cm²` },
    { label: 'Second moment of area, strong axis', value: cm4(Math.max(s.Izz, s.Iyy)) }, { label: 'Second moment of area, weak axis', value: cm4(Math.min(s.Izz, s.Iyy)) },
    { label: 'Elastic section modulus, strong axis', value: cm3(Math.max(s.Sz, s.Sy)) }, { label: 'Elastic section modulus, weak axis', value: cm3(Math.min(s.Sz, s.Sy)) },
    { label: 'Plastic section modulus, strong axis', value: cm3(Math.max(s.Zz, s.Zy)) }, { label: 'Shear area', value: `${fmt(Math.max(s.Avy, s.Avz) * 1e6, 0)} mm²` },
    { label: 'Radius of gyration (least)', value: mm(r, 1) }, { label: 'Slenderness L/r', value: r > 0 ? fmt(L / r, 0) : '–', hint: 'The higher, the sooner it buckles' }];
}
function measurements(o: Part): SheetGroup {
  const rows: SheetRow[] = [], weight = `${force(o.mass * G)} (at 9.81 m/s²)`;
  if (isMember(o)) {
    const resized = o.scale[0] !== 1 || o.scale[1] !== 1, b = o.sec.box;
    rows.push({ label: 'Length', value: `${fmt(o.L, 3)} m` + (o.piece && o.fullL > o.L + 1e-6 ? ` of ${fmt(o.fullL, 3)} m as made` : '') }, { label: 'Section', value: resized ? `${fmt(b[3] * 2000, 0)} × ${fmt(b[2] * 2000, 0)} mm (resized)` : /[a-z]/i.test(KINDS[o.kind].size) ? KINDS[o.kind].size.replace(/^(\d[\d.]*) across$/, '$1 mm across') : `${KINDS[o.kind].size} mm` },
      { label: 'Overall size', value: `${fmt(o.L * 1000, 0)} × ${fmt(b[3] * 2000, 0)} × ${fmt(b[2] * 2000, 0)} mm` }, { label: 'Volume of material', value: volume(o.sec.A * o.L) }, { label: 'Mass', value: kg(o.mass) }, { label: 'Weight', value: weight }, { label: 'Mass per metre', value: `${sig(o.mass / Math.max(1e-6, o.L))} kg/m` },
      ...sectionRows(o.sec, o.L));
  } else if (isChunk(o)) {
    rows.push({ label: 'Size', value: `${o.dims.map((v) => fmt(v * 1000, 0)).join(' × ')} mm` }, { label: 'Volume of material', value: volume(o.mass / o.mat.density) }, { label: 'Mass', value: kg(o.mass) }, { label: 'Weight', value: weight }, { label: 'Broken off', value: o.from.label });
    if (o.cells.length > 1) rows.push({ label: 'Still holding together', value: `${o.cells.length} fragments, cracked` });
  } else {
    const d = o.dims, V = o.shape === 'cyl' ? Math.PI * d[0] * d[0] / 4 * d[1] : d[0] * d[1] * d[2];
    rows.push({ label: 'Size', value: o.shape === 'cyl' ? `Ø${fmt(d[0] * 1000, 0)} × ${fmt(d[1] * 1000, 0)} mm` : `${d.map((v) => fmt(v * 1000, 0)).join(' × ')} mm` }, { label: 'Volume it takes up', value: volume(V) });
    if (o.checked) rows.push({ label: 'Volume of material', value: volume(o.mass / o.mat.density) });
    rows.push({ label: 'Mass', value: kg(o.mass) }, { label: 'Weight', value: weight }); if (!o.checked && V > 0) rows.push({ label: 'Mass for its size', value: `${fmt(o.mass / V, 0)} kg/m³`, hint: 'Made of several materials, or hollow' });
    if (o.shape !== 'cyl') rows.push({ label: 'Footprint', value: `${sig(d[0] * d[2])} m²` });
  }
  return { id: 'size', title: 'Measurements and weight', rows };
}

// ---- what is in it just now
function bendOf(o: Member): { out: number; angle: number; kept: number } {
  // how far out of straight it is, and by what angle its two ends now differ in direction
  let lo = Infinity, hi = -Infinity, lo2 = Infinity, hi2 = -Infinity; const n = o.a?.length ?? 0; for (let k = 0; k < n; k++) { const a = o.a[k], b = o.b[k]; if (a < lo) lo = a; if (a > hi) hi = a; if (b < lo2) lo2 = b; if (b > hi2) hi2 = b; }
  const angle = n ? Math.hypot(hi - lo, hi2 - lo2) : 0; return { out: Math.abs(o.defl), angle: Number.isFinite(angle) ? angle : 0, kept: Math.abs(o.set) };
}
function inside(o: Part, t: Trace | null): SheetGroup {
  const rows: SheetRow[] = [], u = o.maxUtil, peak = Math.max(t?.peak ?? 0, u);
  rows.push({ label: 'Strength in use now', value: share(u), tone: tone(u) }, { label: 'Most so far', value: share(peak), tone: tone(peak), hint: 'Since the disaster began' });
  if (isMember(o)) {
    const cap = o.cap || o.mat.strength, top = (a: Float32Array | undefined) => { let m = 0, at = 0; if (a) for (let k = 0; k < a.length; k++) if (Math.abs(a[k]) > Math.abs(m)) { m = a[k]; at = k; } return { m, at }; }, where = (k: number) => (o.xs && o.xs.length > k ? `, ${fmt(o.xs[k] + o.L / 2, 2)} m from its end` : '');
    rows.push({ label: 'What governs', value: CHECK[o.mode] ?? upper(o.mode ?? 'bending') }, { label: 'Peak stress', value: `${mpa(o.sigma)} of ${mpa(cap)}${where(o.maxK)}`, tone: tone(u) });
    if (o.tension > 0.01 * o.mat.strength) rows.push({ label: 'Peak tensile stress', value: `${mpa(o.tension)}${where(o.tensionK)}` });
    rows.push({ label: 'Axial force', value: Math.abs(o.axial) < 0.5 ? '0 N' : `${force(Math.abs(o.axial))} ${o.axial < 0 ? 'compression' : 'tension'}` });
    if (o.Pcr > 0) rows.push({ label: 'Buckling load (Euler)', value: force(o.Pcr) + (o.axial < 0 ? ` · ${share(-o.axial / o.Pcr)} in use` : ''), tone: o.axial < 0 ? tone(-o.axial / o.Pcr) : undefined });
    const mz = top(o.Mz), my = top(o.My), M = Math.abs(mz.m) >= Math.abs(my.m) ? mz : my; if (o.Mz) rows.push({ label: 'Largest bending moment', value: `${moment(Math.abs(M.m))}${where(M.at)}` });
    if (o.Mz && o.xs && o.xs.length > 1) { let V = 0; for (let k = 1; k < o.xs.length; k++) { const dx = o.xs[k] - o.xs[k - 1]; if (dx > 1e-6) V = Math.max(V, Math.abs((o.Mz[k] - o.Mz[k - 1]) / dx), Math.abs((o.My[k] - o.My[k - 1]) / dx)); } rows.push({ label: 'Largest shear force', value: force(V), hint: 'From how the bending moment changes along it' }); }
    const b = bendOf(o);
    rows.push({ label: 'Bent by', value: b.out < 5e-5 ? 'Not measurably' : `${mm(b.out, b.out < 0.01 ? 1 : 0)} out of straight` + (b.angle > 0.002 ? `, ${deg(b.angle)} end to end` : '') + (b.out > 1e-4 ? ` (span/${fmt(o.L / b.out, 0)})` : ''), tone: b.kept > 0.002 ? 'bad' : b.out > o.L / 200 ? 'warn' : undefined });
    rows.push({ label: 'Of that, it will stay bent by', value: b.kept < 5e-5 ? 'Nothing: it springs back' : mm(b.kept, b.kept < 0.01 ? 1 : 0), tone: b.kept > 0.002 ? 'bad' : undefined });
    if (o.yielded) rows.push({ label: 'Yielded', value: 'Yes: the material has gone past its elastic limit', tone: 'bad' }); if (o.buckled) rows.push({ label: 'Buckled', value: 'Yes: it has given way sideways', tone: 'bad' });
  } else if (!isChunk(o)) {
    rows.push({ label: 'Bearing pressure', value: o.sigma < 1e5 ? `${sig(o.sigma / 1000)} kPa` : mpa(o.sigma) }); if (o.checked) rows.push({ label: o.mat.comp ? 'Compressive strength' : upper(o.mat.limit), value: mpa(o.mat.comp ?? o.mat.strength) });
    if (o.breaks > 0) rows.push({ label: 'Force that breaks it', value: force(o.breaks) }, { label: 'Hardest it has been struck', value: `${share(o.hit)} of that`, tone: tone(o.hit) });
    if (o.kitU !== undefined && o.kitU > 0.005) rows.push({ label: 'Its weakest joint', value: `${share(o.kitU)} in use`, tone: tone(o.kitU) }); if (o.broken) rows.push({ label: 'Broken', value: 'Yes', tone: 'bad' });
  }
  rows.push({ label: 'Force pressing on it', value: force(o.load), hint: 'Everything that touches it, added up' });
  return { id: 'now', title: 'Stress and forces', rows, open: true };
}

// ---- where it is and how it moves
function motion(o: Part, t: Trace | null, ground: number): SheetGroup {
  const p = o.wp, rows: SheetRow[] = [{ label: 'Position (x, height, z)', value: `${fmt(p[0], 2)}, ${fmt(p[1], 2)}, ${fmt(p[2], 2)} m` }, { label: 'Height of its centre above the ground', value: metres(Math.max(0, p[1] - ground)) }];
  if (t?.home) {
    const h = t.home, d = Math.hypot(p[0] - h[0], p[1] - h[1], p[2] - h[2]), q = o.wr, dot = Math.abs(q.x * h[3] + q.y * h[4] + q.z * h[5] + q.w * h[6]), turn = 2 * Math.acos(Math.min(1, dot));
    rows.push({ label: 'Moved since the start', value: d < 5e-4 ? 'Not measurably' : `${metres(d)}` + (Math.abs(p[1] - h[1]) > 0.005 ? ` (${p[1] < h[1] ? 'down' : 'up'} ${metres(Math.abs(p[1] - h[1]))})` : ''), tone: d > 0.05 ? 'warn' : undefined }, { label: 'Turned since the start', value: turn < 0.002 ? 'Not measurably' : deg(turn), tone: turn > 0.09 ? 'warn' : undefined });
  }
  const v = t?.speed ?? 0; rows.push({ label: 'Speed', value: v < 0.005 ? 'At rest' : `${sig(v)} m/s (${fmt(v * 3.6, v < 3 ? 1 : 0)} km/h)` });
  if (t && t.peakSpeed > 0.05) rows.push({ label: 'Fastest so far', value: `${sig(t.peakSpeed)} m/s (${fmt(t.peakSpeed * 3.6, t.peakSpeed < 3 ? 1 : 0)} km/h)` });
  if (v >= 0.05) rows.push({ label: 'Energy of motion', value: energy(0.5 * o.mass * v * v) }, { label: 'Momentum', value: `${sig(o.mass * v)} kg·m/s` });
  return { id: 'motion', title: 'Position and movement', rows, open: true };
}

// ---- what holds it
function fixings(o: Part, links: Link[], t: Trace | null): SheetGroup | null {
  const mine = links.filter((l) => l.a === o || l.b === o), was = t?.links0 ?? mine.length; if (!mine.length && !was) return null;
  const rows: SheetRow[] = [{ label: 'Fixings holding it', value: was > mine.length ? `${mine.length} of ${was}: ${was - mine.length} torn out` : String(mine.length), tone: was > mine.length ? (mine.length ? 'warn' : 'bad') : undefined }];
  for (const l of [...mine].sort((a, b) => b.util - a.util).slice(0, 4)) { const other = l.a === o ? l.b : l.a;
    rows.push({ label: `${l.count} ${l.count === 1 ? l.fixing.one : l.fixing.name}, to ${other ? other.label.toLowerCase() : l.deck ? 'the platform' : 'the ground'}`, value: `${share(l.util)} · pulled ${force(Math.max(0, l.tension))} of ${force(l.Tcap)}, sheared ${force(l.shear)} of ${force(l.Vcap)}`, tone: tone(l.util) }); }
  if (mine.length > 4) rows.push({ label: 'And', value: `${mine.length - 4} more, all working less hard` });
  return { id: 'fixings', title: 'Fixings', rows };
}

// ---- what the disaster puts on it
function surroundings(o: Part, hz: HazardRun | null, ground: number): SheetGroup | null {
  const rows: SheetRow[] = [], p = o.wp, f = o.fire;
  if (f) { rows.push({ label: 'Temperature', value: `${fmt(f.T, 0)} °C`, tone: f.T > 300 ? 'bad' : f.T > 80 ? 'warn' : undefined }, { label: 'On fire', value: f.burning ? 'Yes' : f.out ? 'It has burnt out' : 'No', tone: f.burning ? 'bad' : undefined });
    if (f.char > 1e-4) rows.push({ label: 'Charred to a depth of', value: mm(f.char, 1), tone: 'warn' }); if (f.mins !== undefined) rows.push({ label: 'Fire resistance', value: `${fmt(f.mins, 0)} minutes` }); }
  if (hz?.air) { const w = hz.air([p[0], p[1], p[2]]), v = Math.hypot(w[0], w[1], w[2]); if (v > 0.3) rows.push({ label: 'Wind here', value: `${sig(v)} m/s (${fmt(v * 3.6, 0)} km/h)`, tone: v > 30 ? 'bad' : v > 15 ? 'warn' : undefined }, { label: 'Wind pressure', value: `${fmt(0.613 * v * v, 0)} Pa`, hint: 'On a face square to the wind' }); }
  const flow = hz?.flow as (HazardRun['flow'] & { at?(x: number, z: number): { eta: number; h: number; u: number; v: number } }) | null | undefined;
  if (flow?.at) { const a = flow.at(p[0], p[2]); if (a.h > 0.01) { const sp = Math.hypot(a.u, a.v), under = a.eta - (p[1] - o.half[1]); rows.push({ label: 'Water depth here', value: metres(a.h), tone: 'warn' }, { label: 'Water speed', value: `${sig(sp)} m/s` }); if (under > 0) rows.push({ label: 'Under water', value: under >= 2 * o.half[1] ? 'Wholly' : `By ${metres(under)}`, tone: 'warn' }, { label: 'Pressure of the flow', value: `${fmt(500 * sp * sp, 0)} Pa`, hint: 'On a face square to the flow' }); } }
  else if (hz?.water) { const top = hz.water.level(p[0], p[2]), under = top - (p[1] - o.half[1]); if (under > 0.005) rows.push({ label: 'Water over its underside', value: metres(under), tone: 'warn' }); }
  if (hz && Math.hypot(hz.ground[0], hz.ground[2]) > 5e-4) rows.push({ label: 'The ground has moved', value: mm(Math.hypot(hz.ground[0], hz.ground[1], hz.ground[2]), 0) });
  void ground; return rows.length ? { id: 'around', title: 'Ground, fire, wind and water', rows, open: true } : null;
}

function statusOf(o: Part, t: Trace | null): { status: string; tone: SheetTone } {
  const u = o.maxUtil;
  if (o.fire?.burning) return { status: 'On fire', tone: 'bad' };
  if (isChunk(o)) return { status: o.cells.length > 1 ? 'Broken off, cracked' : 'Broken piece', tone: 'bad' };
  if (!isMember(o)) return o.broken ? { status: 'Broken', tone: 'bad' } : u >= 1 ? { status: 'Overloaded', tone: 'bad' } : (t?.speed ?? 0) > 0.3 ? { status: 'Moving', tone: 'warn' } : { status: u > 0.7 ? 'Close to its limit' : 'Intact', tone: tone(u) };
  if (o.piece) return { status: 'Broken piece', tone: 'bad' }; if (o.buckled) return { status: 'Buckled', tone: 'bad' }; if (Math.abs(o.set) > 0.002) return { status: 'Permanently bent', tone: 'bad' };
  if (u >= 1) return { status: o.mode === 'buckling' ? 'Past its buckling load' : o.mat.brittle ? 'Past its limit' : 'Yielding', tone: 'bad' };
  if (Math.abs(o.defl) > o.L / 200) return { status: 'Bending', tone: 'warn' }; if ((t?.speed ?? 0) > 0.3) return { status: 'Moving', tone: 'warn' };
  return { status: u > 0.7 ? 'Close to its limit' : u > 0.4 ? 'Working hard' : 'Intact', tone: tone(u) };
}

/** The sheet of one part. */
export function sheetOf(o: Part, sim: Sim, hz: HazardRun | null, t: Trace | null, piece?: { n: number; of: number; whole: string }): Sheet {
  const ground = sim.groundAt()[1] + (sim.landAt ? sim.landAt(o.wp[0], o.wp[2]) : 0), s = statusOf(o, t), groups: SheetGroup[] = [inside(o, t), motion(o, t, ground)];
  const around = surroundings(o, hz, ground); if (around) groups.push(around); const fx = fixings(o, sim.links, t); if (fx) groups.push(fx); groups.push(measurements(o), material(o));
  const name = piece ? `Piece ${piece.n} of ${piece.of}` : o.label + (isMember(o) ? ` · ${fmt(o.L, 2)} m` : '');
  const what = piece ? `${isMember(o) ? `${fmt(o.L, 2)} m length` : 'Piece'} of ${piece.whole.toLowerCase()} · ${kg(o.mass)}` : isChunk(o) ? `Broken off ${o.from.label.toLowerCase()} · ${kg(o.mass)}` : `${o.mat.name} · ${kg(o.mass)}`;
  return { id: o.id, name, what, status: s.status, tone: s.tone, used: o.maxUtil, peak: Math.max(t?.peak ?? 0, o.maxUtil), groups };
}
/** A part that is no longer there as one, because it broke: what is still known of it. */
export function goneSheet(was: Sheet, pieces: number): Sheet {
  return { ...was, status: pieces > MOST_PIECES ? 'Broken into more than 5 pieces' : pieces > 1 ? `Broken into ${pieces} pieces` : 'Broken', tone: 'bad', groups: was.groups.filter((g) => g.id === 'size' || g.id === 'material').map((g) => ({ ...g, title: g.id === 'size' ? 'Measurements and weight, as it was' : g.title })) };
}
export const sheetText = (s: Sheet, pieces?: Pieces | null): string => [s.name, s.what, `Status: ${s.status}`, '', ...s.groups.flatMap((g) => [g.title.toUpperCase(), ...g.rows.map((r) => `${r.label}: ${r.value}`), '']),
  ...(pieces ? [pieces.many ? `BROKEN INTO MORE THAN ${MOST_PIECES} PIECES (${pieces.count}, ${kg(pieces.mass)} together)` : `BROKEN INTO ${pieces.count} PIECES`, '', ...pieces.list.flatMap((p) => sheetText(p).split('\n').concat(''))] : [])].join('\n');
export type { Member };
