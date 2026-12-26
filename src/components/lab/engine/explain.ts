// What happened and what is done about it, in words somebody who has never built anything can follow, and with the numbers that go with them.
import { areaOf, HARD, labelOf, stuffIn, type Area, type Hard, type Report, type Run, type Trouble } from './mend.ts';
import type { Fault, Link } from './sim.ts';
import type { Saved } from './state.ts';

const digits = (v: number) => (v < 9.95 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US')), force = (N: number) => (N < 950 ? `${Math.max(10, Math.round(N / 10) * 10)} N` : `${digits(N / 1000)} kN`), mpa = (p: number) => `${digits(p / 1e6)} MPa`;
const list = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`), upper = (s: string) => s && s[0].toUpperCase() + s.slice(1), lower = (s: string) => (/^[A-Z][a-zé]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s), an = (s: string) => `${/^([aeiou]|MDF|LVL|OSB|SUV)/i.test(s) && !/^(uni|use)/i.test(s) ? 'an' : 'a'} ${s}`;
const many = (n: number, one: string, more: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`, after = (t: number) => (t < 0.95 ? 'within a second' : `after ${digits(t)} s`);

// How one says it: the names in the parts panel are made for a list, not for a sentence.
const SPOKEN: Record<string, string> = {
  wall_render: 'white wall panel', wall_clad: 'timber-clad wall panel', wall_brick: 'brick-faced wall panel', gable: 'gable', gable_clad: 'timber-clad gable', gable_brick: 'brick-faced gable', ridge: 'length of ridge', pantiles: 'course of tiles', barn_doors: 'pair of barn doors', steps: 'flight of steps', gutter: 'length of gutter', barge: 'fascia board',
  fascia: 'roof-edge board', swan_neck: 'gutter elbow', stack: 'length of chimney brickwork', weight20: '20 kg weight', weight50: '50 kg weight', plate20: '20 kg weight plate', drum_full: 'full steel drum', drum_empty: 'empty steel drum', water_tank: 'full water tank', door: 'front door', desk_bench: 'row of desks', ply9: 'sheet of thin plywood', ply12: 'sheet of plywood',
  ply25: 'sheet of thick plywood', osb11: 'sheet of thin OSB', osb22: 'sheet of thick OSB', mdf18: 'sheet of MDF', mdf_mr12: 'sheet of MDF', pb9: 'sheet of thin plasterboard', pb_fire: 'sheet of plasterboard', pb_mr: 'sheet of plasterboard', xps: 'sheet of insulation', spruce_ply: 'sheet of plywood', chipboard: 'sheet of chipboard', melamine: 'sheet of chipboard', hardboard: 'sheet of hardboard',
  porch_post: 'porch post', partition: 'partition wall', roof_panel: 'roof panel', roof_tiles: 'tiled roof panel', floor_slab: 'floor slab', planter: 'planter', mailbox: 'letterbox', tv: 'television', wall_light: 'wall light', brick_wall: 'brick wall', block_wall: 'blockwork wall', window: 'window', shs: 'hollow steel post', decking: 'deck board', slab_stack: 'stack of paving slabs', brick_pack: 'pack of bricks',
};
const spoken = (kind: string) => SPOKEN[kind] ?? lower(labelOf(kind));
// what broke, and what it takes to break it
function broke(f: Fault, kind: string): string {
  const it = upper(an(spoken(kind))), n = f.cap > 1 ? f.force / f.cap : f.force, times = n > 1.15 && n < 60 ? `, ${digits(n)} times what it can take` : n >= 60 ? ', many times harder than it can take' : ', just past what it can take'; if (f.cap > 1 && n < 0.97) return `${it} was bent over until it broke.`;
  switch (f.how) {
    case 'struck': return f.speed > 0.5 ? `${it} was hit at ${digits(f.speed)} m/s${times}.` : `${it} was struck${times}.`;
    case 'pressed': return f.cap > 1 ? `${it} was pushed in with ${force(f.force)}. It is good for ${force(f.cap)}.` : `${it} was pushed in${times}.`;
    case 'bending': case 'tension': return `${it} was bent to ${mpa(f.force)} and snapped. It is good for ${mpa(f.cap)}.`;
    case 'shear': return `${it} was sheared through at ${mpa(f.force)}. It is good for ${mpa(f.cap)}.`;
    case 'compression': case 'crushed': return `${it} was crushed at ${mpa(f.force)}. It is good for ${mpa(f.cap)}.`;
    case 'buckling': return `${it} bowed out sideways and snapped: it is too slender for what came down on it.`;
    case 'buckled': return `${it} bowed out sideways under ${force(f.force)}. As slender as it is, it holds ${force(f.cap)}.`;
    case 'yielded': return `${it} was bent for good: ${mpa(f.force)}, and it gives at ${mpa(f.cap)}.`;
    case 'heat': return `${it} cracked in the heat.`;
    case 'racked': return `${it} was pushed out of square until its own joints let go.`;
    default: return `${it} was bent over until it broke.`;
  }
}

// What the broken parts are changed for. They look the same afterwards: that is the point.
const BETTER: Partial<Record<Area, string>> = {
  glazing: 'Laminated storm glass goes into the same frames', facade: 'Laminated glass and deeper ribs go behind the same front', chimney: 'Two steel bands go round the stack and a threaded bar down its middle', porch: 'Deck and posts are changed for hardwood of the same size', trim: 'Gutters and boards are changed for a heavier gauge of the same shape',
  solar: 'Stiffer rails and frames go under the equipment', wall: 'The panels are changed for the heavy grade, with the same face and thicker boards inside', roof: 'The panels are changed for the heavy grade, with the same face and thicker boards inside', gable: 'The gables are changed for the heavy grade, with the same face', floor: 'The slabs are changed for ones with twice the steel in them',
  base: 'The slab is cast again with twice the steel in it', shaft: 'The shaft is cast again with twice the steel in it', rail: 'The rails get thicker posts of the same shape', stairs: 'The stairs get steel corners under every tread', out: 'What broke is braced with steel corners', in: 'What broke is braced with steel corners', tiles: 'Broken tiles are changed for the hardest-fired grade',
};
function better(kind: string): string {
  const a = areaOf(kind), m = stuffIn(kind), what = spoken(kind); if (a !== 'part' && a !== 'frame') return BETTER[a] ?? '';
  return /steel|s355|galv|stainless|rebar|alu|iron/.test(m) ? `The ${what} is changed for one of the same size with thicker walls` : /timber|oak|glulam|lvl|ply|osb|mdf|bamboo|chip|clt/.test(m) ? `Steel plates are let into the ${what}, out of sight` : /concrete|rc|precast|stone|granite|brick/.test(m) ? `The ${what} gets steel bars, set in resin` : /glass|float/.test(m) ? `The ${what} is changed for laminated glass` : `The ${what} is changed for a stronger grade of the same size`;
}

export function tell(t: Trouble, r: Report, saved: Saved, links: (Link | undefined)[], run: Run) {
  const n0 = t.at[0], name = (i: number) => (i < 0 ? 'the ground' : an(spoken(saved.parts[i].kind)));
  if (t.key === 'cars') {
    t.why = `${upper(run.level === 0 ? 'one car' : 'cars')} came straight at it, and nothing was in the way. No wall is made to stop that.`;
    t.cure = `${many(t.build!.posts!.length, 'crash bollard', 'crash bollards')} ${run.level === 3 ? 'all round it' : 'across the way they come'}: steel tubes filled with concrete, each on a footing that stops a car. They stand 1.35 m apart, so people still walk through.`; return;
  }
  if (t.key === 'mud') {
    t.why = 'Mud and boulders, twice as heavy as water, ran straight into it. A wall that takes all of that would have to be as thick as a bunker’s.';
    t.cure = `A wedge of ${t.build!.piles!.length} steel sheet piles, ${digits(t.build!.tall!)} m high and driven just as deep, with its point uphill. It does not stop the flow: it parts it, and most goes by on either side.`; return;
  }
  if (t.key === 'fire') {
    const ash = r.parts.map((f, i) => ({ i, t: f?.find((x) => x.k === 'burnt')?.t ?? -1 })).filter((x) => x.t >= 0).sort((a, b) => a.t - b.t), soft = (i: number) => /pvc|acrylic|poly|xps|plastic/.test(stuffIn(saved.parts[i].kind)), mins = Math.max(1, Math.round((ash[0]?.t ?? t.first) * 1.5)), wood = !ash.length || ash.some((x) => !soft(x.i));
    t.why = `${ash.length ? `${many(ash.length, 'part', 'parts')} burnt away` : `${many(t.hit, 'part', 'parts')} gave way in the heat`}, the first ${many(mins, 'minute', 'minutes')} in: ${name(ash[0]?.i ?? ~n0)}. ${wood ? 'Bare timber feeds a fire as fast as it can take hold.' : 'Plastic is soft long before timber burns.'}`;
    t.cure = `${wood ? `A clear fire-retardant coat on ${t.parts.length} parts, which cannot be seen, and fire-rated glass in the same frames. Treated timber does not feed the flames and chars ${t.guard} times slower.` : ''}${t.parts.some(soft) ? `${wood ? ' ' : ''}Plastic gutters and pipes are changed for steel of the same shape and colour.` : ''}`; return;
  }
  if (t.key === 'loose') {
    const w = saved.parts[~n0]; t.why = `${t.hit === t.of ? (t.hit === 1 ? `${upper(name(~n0))} just stood there` : 'Nothing held them down') : `${t.hit} of ${many(t.of, 'loose thing', 'loose things')} ${t.hit === 1 ? 'was' : 'were'} thrown about`}. ${t.hit === 1 || !w ? 'Only its own weight kept it in place.' : `Only their own weight kept them in place, and that was not enough for ${name(~n0)}.`}`;
    t.cure = `Each is fixed to what it stands on or leans against, with brackets and anchors sized for the load.`; return;
  }
  // ---- fixings ----
  const w = n0 >= 0 ? r.joints[n0] : null, went = t.links.filter((i) => r.joints[i]).length, gone = t.parts.filter((i) => r.parts[i]).length, say: string[] = [];
  if (t.held) say.push(`Nothing gave way here, but it was close: the joint between ${name(saved.links[n0].a)} and ${name(saved.links[n0].b)} ${r.peakL[n0] > 0.985 ? 'was at its limit' : `got to ${Math.round(100 * r.peakL[n0])}% of what it holds`}.`);
  else {
    const j = t.at.find((n) => n >= 0), f = (w ?? (j !== undefined ? r.joints[j] : null))?.fault, L = j !== undefined ? links[j] ?? null : null, s = j !== undefined ? saved.links[j] : null;
    if (f && s && L) { const u = f.how === 'levered off' ? ' m' : ''; say.push(`${upper(name(s.a))} came off ${name(s.b)} ${run.kind === 'crane' ? 'in the fall' : after(f.t)}: its ${L.count === 1 ? L.fixing.one : `${L.count} ${L.fixing.name}`}${s.firm && s.firm > 1 ? ', and what was added last time,' : ''} ${L.count === 1 && !(s.firm && s.firm > 1) ? 'was' : 'were'} ${f.how} at ${force(f.force)}${u}${f.force < 1.12 * f.cap ? `, which is as much as ${L.count === 1 ? 'it holds' : 'they hold'}` : `. ${L.count === 1 ? 'It holds' : 'They hold'} ${force(f.cap)}${u}`}.`); if (went > 1) say.push(`${went} of ${t.links.length} such joints went.`); }
    const p = t.at.find((n) => n < 0), b = p !== undefined ? r.parts[~p]?.find((x) => x.k !== 'gone' && x.k !== 'burnt') : undefined; if (b) { say.push(broke(b, saved.parts[~p!].kind)); if (gone > 1) say.push(`${gone} broke.`); }
  }
  t.why = say.join(' ');
  // ---- what goes in: counted as it can be seen; where it is all out of sight, as it was reckoned ----
  const seen = new Map<string, number>(), hidden = new Map<Hard, number>(), shade = new Map<string, number>(); let was = 0, now = 0; const see = (kind: string) => seen.set(kind, (seen.get(kind) ?? 0) + 1);
  t.joints.forEach((m, i) => { const l = links[i]!; was += l.Tcap; now += m.T; for (const f of m.fits) see(f.kind); if (!m.fits.length) hidden.set(m.hard, (hidden.get(m.hard) ?? 0) + m.n); if (m.shade) shade.set(m.shade, (shade.get(m.shade) ?? 0) + 1); }); t.on.forEach((l) => l.forEach((f) => see(f.kind)));
  const put: string[] = [], times = was > 0 ? now / was : 1, colour = Array.from(shade).sort((a, b) => b[1] - a[1])[0]?.[0], tone = colour === 'black' ? ', in black to go with the timber' : colour === 'white' ? ', in white like the walls' : colour === 'its own colour' ? ', painted like the rest of the metalwork' : '';
  const holds = times > 1.4 ? (t.joints.size === 1 ? ` The joint then holds about ${Math.round(times)} times as much.` : ` Each joint then holds about ${Math.round(times)} times as much.`) : '';
  if (t.key === 'tiles') { const h = seen.get('fit_hook') ?? 0, c = seen.get('fit_cap') ?? 0; if (h || c) put.push(`${h ? `A steel storm hook on the nose of every tile, ${h.toLocaleString('en-US')} in all` : ''}${h && c ? ', and ' : ''}${c ? `${h ? 'two' : 'Two'} sealed screws through every ridge tile` : ''}.${holds}`); else if (t.joints.size) put.push(`Longer screws and clips under every tile.${holds}`); }
  else if (Array.from(t.joints.keys()).filter((i) => (saved.links[i].firm ?? 1) > 1).length > 0.6 * t.joints.size && t.joints.size) put.push(`As much hardware again, out of sight behind the first.${holds.replace('times as much', 'times as much as it does now')}`);
  else {
    const l = Array.from(seen).filter(([k]) => k !== 'fit_band').sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => many(n, ...(MODELS[k] ?? ['bracket', 'brackets']))); if (l.length < 2) for (const [h, n] of Array.from(hidden).sort((a, b) => b[1] - a[1]).slice(0, 2 - l.length)) l.push(`${many(n, HARD[h].one, HARD[h].many)} out of sight`);
    if (l.length) put.push(`${upper(list(l))}${tone}.${holds}`);
  }
  if (t.tough > 1) { const kinds = Array.from(new Set(t.at.filter((n) => n < 0).map((n) => saved.parts[~n].kind))), l = Array.from(new Set(kinds.map(better))).filter(Boolean).slice(0, 2); for (const s of l) put.push(`${s}, ${t.tough % 1 ? digits(t.tough) : t.tough} times as strong.`); }
  t.cure = put.join(' ');
}
const MODELS: Record<string, [string, string]> = {
  fit_tie: ['storm tie', 'storm ties'], fit_angle: ['ribbed angle bracket', 'ribbed angle brackets'], fit_hold: ['heavy hold-down', 'heavy hold-downs'], fit_cleat: ['bolted steel angle', 'bolted steel angles'], fit_strap: ['steel strap', 'steel straps'], fit_plate: ['nailed steel plate', 'nailed steel plates'],
  fit_gusset: ['bolted steel plate', 'bolted steel plates'], fit_hook: ['storm hook', 'storm hooks'], fit_cap: ['sealed screw', 'sealed screws'], fit_bolt: ['through bolt', 'through bolts'], fit_pile: ['steel screw pile', 'steel screw piles'],
};
