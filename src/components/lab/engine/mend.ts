// Finding out what was too weak, and making it good. When a disaster is over, the book of what gave way (sim.faults) is gone through: every fixing and every part that failed is put with
// its like, the roof's tiles together, the roof on its walls, the walls on their floor; what went first comes first; and for each there is a cure: the hardware a builder would use, as much
// of it as the loads of that disaster ask for, on all of its like and not only on those that happened to go, for the next one may come from the other side.
import { fixingKey, MEMBERS, SOLIDS, type FixingKey, type MemberKind, type SolidKind } from './parts.ts';
import { burns } from './hazards.ts';
import type { Fault, Fit, Link, Part, Sim } from './sim.ts';
import type { Saved } from './state.ts';
import { fitter } from './fit.ts';
import { bollards, wedge, type Pile, type Plot } from './shield.ts';
import { tell } from './explain.ts';
import { coatsKey, type Coat, type Coats } from './coat.ts';
import { clamp, qrot, type Vec3 } from './math.ts';

export type Area = 'tiles' | 'roof' | 'gable' | 'trim' | 'solar' | 'chimney' | 'wall' | 'base' | 'floor' | 'frame' | 'glazing' | 'facade' | 'shaft' | 'porch' | 'rail' | 'stairs' | 'out' | 'in' | 'part';
const IN: Partial<Record<Area, string>> = {
  tiles: 'pantiles ridge_clay ridge', roof: 'roof_panel roof_tiles roof_deck corrugated z_purlin c_purlin dormer skylight cupola roof_vent', gable: 'gable gable_clad gable_brick gable_glass gable_apex', trim: 'barge fascia gutter downpipe swan_neck',
  solar: 'solar dish mast louvre_screen chiller', chimney: 'chimney stack', wall: 'wall_render wall_clad wall_brick partition brick_wall block_wall', base: 'floor_slab plinth flag', floor: 'hollowcore clt', frame: 'heb200 ipe200 shs glulam oak_beam post pole t_slot lvl joist stud',
  glazing: 'window door slider sash_window cottage_window panel_door barn_doors shutter inner_door lobby_doors garage', facade: 'curtain_bay brick_bay', shaft: 'core_wall', porch: 'porch_deck porch_rail porch_post porch_step door_hood canopy decking deck_board', rail: 'glass_rail steel_rail', stairs: 'stairs steps',
  out: 'planter potted_tree hedge bench patio_table patio_chair parasol bbq bin bicycle lamp_post mailbox water_butt heat_pump ac_unit picket_fence fence gate doormat wall_light boulder duck bollard',
  in: 'sofa armchair coffee_table tv bookshelf floor_lamp fireplace radiator dining_table dining_chair base_unit wall_cabinet island fridge cooker washer bed wardrobe bedside desk desk_bench bath toilet basin shower strip_light',
};
const AREA = new Map<string, Area>(); for (const [a, l] of Object.entries(IN)) for (const k of l!.split(' ')) AREA.set(k, a as Area);
export const areaOf = (kind: string): Area => AREA.get(kind) ?? 'part';

// What a joint between two of them belongs to: the first of these that either is part of; and for the bones of a building, what they do for one another.
const LEADS: Area[] = ['in', 'out', 'solar', 'chimney', 'tiles', 'trim', 'porch', 'rail', 'glazing', 'facade', 'stairs'];
export type Group = Area | 'top' | 'corner' | 'foot' | 'loose' | 'cars' | 'mud' | 'fire' | `pair:${string}`;
export function groupOf(a: string, b: string | null): Group {
  const A = areaOf(a), B: Area | 'ground' = b === null ? 'ground' : areaOf(b), has = (x: Area) => A === x || B === x; for (const l of LEADS) if (has(l)) return l;
  if (has('part')) return `pair:${[a, b ?? 'ground'].sort().join('+')}`;
  if (A === 'roof' && B === 'roof') return 'roof'; if (has('roof') || has('gable')) return 'top'; if (B === 'ground' || has('base')) return A === 'shaft' || B === 'shaft' ? 'shaft' : 'foot';
  if (A === 'wall' && B === 'wall') return 'corner'; if (has('floor')) return 'floor'; if (has('shaft')) return 'shaft'; return A === 'frame' && B === 'frame' ? 'frame' : 'corner';
}

// The hardware. How much one of them holds, pulled and sheared (N), and how close they can sit (m). Characteristic strengths of what is on the market: storm clips and screws for tiles,
// nailed ties and straps of light steel, ribbed angle brackets and hold-downs for timber panels, bolted plates for steel, resin anchors in concrete, screw piles in the ground.
export type Hard = 'hook' | 'cap' | 'strap' | 'tie' | 'angle' | 'hold' | 'plate' | 'gusset' | 'anchor' | 'bolt' | 'pile';
export const HARD: Record<Hard, { one: string; many: string; T: number; V: number; pitch: number }> = {
  hook: { one: 'storm hook', many: 'storm hooks', T: 1100, V: 800, pitch: 0.15 }, cap: { one: 'sealed screw', many: 'sealed screws with washers', T: 2600, V: 2000, pitch: 0.2 }, strap: { one: 'steel strap', many: 'steel straps', T: 2800, V: 2500, pitch: 0.3 },
  tie: { one: 'nailed storm tie', many: 'nailed storm ties', T: 5500, V: 5000, pitch: 0.2 }, angle: { one: 'ribbed angle bracket', many: 'ribbed angle brackets', T: 15000, V: 16000, pitch: 0.25 }, hold: { one: 'heavy hold-down', many: 'heavy hold-downs', T: 60000, V: 45000, pitch: 0.4 },
  plate: { one: 'nailed steel plate', many: 'nailed steel plates', T: 17000, V: 18000, pitch: 0.25 }, gusset: { one: 'bolted steel plate', many: 'bolted steel plates', T: 110000, V: 110000, pitch: 0.3 }, anchor: { one: 'M20 anchor set in resin', many: 'M20 anchors set in resin', T: 45000, V: 50000, pitch: 0.3 },
  bolt: { one: 'M12 through bolt', many: 'M12 through bolts', T: 24000, V: 20000, pitch: 0.2 }, pile: { one: 'steel screw pile', many: 'steel screw piles', T: 160000, V: 150000, pitch: 1 },
};
const FOR: Record<FixingKey, Hard[]> = {
  foam: ['bolt'], board: ['tie'], tile: ['hook'], cap: ['cap'], gauge: ['cap', 'bolt'], sheet: ['bolt'], wood: ['tie', 'angle', 'hold'], clt: ['plate', 'gusset'], plate: ['angle', 'hold'], foot: ['angle', 'hold'], mineral: ['anchor', 'gusset'], metal: ['gusset'], frame: ['tie', 'angle'],
  bracket: ['strap'], hook: ['bolt'], tie: ['tie', 'angle'], flash: ['strap', 'angle'], hang: ['gusset'], stud: ['gusset'], base: ['gusset'], cast: ['gusset'], clamp: ['anchor'], stack: ['gusset'], channel: ['angle'], mullion: ['strap', 'angle'], tieback: ['gusset'],
  strap: ['anchor'], heavy: ['gusset'], footing: ['pile'], deep: ['pile'], driven: ['pile'],
};
/** What it takes to make this joint `r` times as strong: which hardware, how many, and what the joint holds with them. */
export function harder(l: Link, r: number): { hard: Hard; n: number; T: number; V: number } {
  const list = FOR[fixingKey(l.fixing)] ?? ['bolt'], more = (r - 1) * Math.max(l.Tcap, 0.7 * l.Vcap); let hard = list[list.length - 1], n = 1;
  for (const h of list) { const H = HARD[h], room = 2 * (1 + Math.floor(l.len / H.pitch)); hard = h; n = clamp(Math.ceil(more / H.T), 1, room); if (n * H.T >= more * 0.95) break; } const H = HARD[hard]; return { hard, n, T: l.Tcap + n * H.T, V: l.Vcap + n * H.V };
}

// ---------- what happened ----------
interface Went { t: number; how: string; use: number; fault: Fault }
/** Which disaster it was. */
export interface Run { kind: string; level: number; heading: number; at: Vec3 | null }
/** A disaster that is over, told of the scene it started from. */
export interface Report { joints: (Went | null)[]; parts: (Fault[] | null)[]; peakL: number[]; peakP: number[]; end: ({ p: Vec3; up: number } | null)[]; count: number }
export function report(sim: Sim, saved: Saved, ids: { parts: Map<number, number>; links: Map<number, number> }): Report {
  const joints: Report['joints'] = saved.links.map(() => null), parts: Report['parts'] = saved.parts.map(() => null), peakL = saved.links.map(() => 0), peakP = saved.parts.map(() => 0), end: Report['end'] = saved.parts.map(() => null); let count = 0;
  for (const f of sim.faults) {
    if (f.k === 'joint') { const i = ids.links.get(f.link); if (i !== undefined && !joints[i]) { joints[i] = { t: f.t, how: f.how, use: f.use, fault: f }; count++; } continue; }
    const i = ids.parts.get(f.a); if (i === undefined) continue; (parts[i] ??= []).push(f); if (parts[i]!.length === 1) count++;
  }
  for (const l of sim.links) { const i = ids.links.get(l.id); if (i !== undefined) peakL[i] = l.peak ?? 0; }
  for (const o of sim.objects) { const i = ids.parts.get(o.id); if (i === undefined) continue; peakP[i] = o.peak ?? 0; const q = o.wr; end[i] = { p: [...o.wp], up: 1 - 2 * (q.x * q.x + q.z * q.z) }; }
  return { joints, parts, peakL, peakP, end, count };
}

// ---------- what to do about it ----------
export interface Trouble {
  key: Group; title: string; why: string; cure: string; first: number; hit: number; of: number; need: number; held: boolean;       // first: when, s; hit: how many went, of how many; need: how many times as strong it has to be; held: nothing went, but it was close
  links: number[]; parts: number[]; tough: number; guard: number;                                                                    // which fixings and parts of the saved scene get it; how many times as strong the parts are made, and how many times as well they stand up to fire
  at: number[]; where: Vec3[];                                                                                                       // the worst of it, first things first (fixings; ~n for part n), and where that is
  build?: { posts?: [number, number][]; piles?: Pile[]; tall?: number; lot?: number };                                               // what is put up besides: crash bollards, or a wall of sheet piles so high
  joints: Map<number, Mended>; on: Map<number, Fit[]>;                                                                               // worked out by `scan`: what goes on every fixing, and on parts by themselves
}
interface Mended { hard: Hard; n: number; T: number; V: number; fits: Fit[]; shade?: Shade }
const NAMES: Partial<Record<Group, string>> = {
  tiles: 'Roof tiles', roof: 'Roof panels to each other', top: 'Roof to the walls', corner: 'Walls to each other', foot: 'Walls to the ground floor', floor: 'Floors', frame: 'The frame', trim: 'Gutters and roof edges', solar: 'Rooftop equipment', chimney: 'Chimney', glazing: 'Windows and doors',
  facade: 'Façade', shaft: 'Concrete shaft', porch: 'Porch and decking', rail: 'Railings', stairs: 'Stairs', out: 'Things in the garden', in: 'Things indoors', loose: 'Loose things', base: 'Ground floor', wall: 'Wall panels', gable: 'Gables', cars: 'The side the cars come from', mud: 'The side it comes down from', fire: 'What the fire fed on',
};
// how many times as strong a joint of each is made at the least: what holds little to begin with has the furthest to go
const LEAST: Partial<Record<Group, number>> = { tiles: 9, trim: 6, solar: 5, porch: 7, rail: 5, chimney: 6, glazing: 6, out: 6, in: 5, corner: 4, top: 5, foot: 4, roof: 4, floor: 3, frame: 3, facade: 5, shaft: 2.5, stairs: 5 };
const TOUGH: Partial<Record<Area, number>> = { chimney: 4, porch: 4, trim: 3, solar: 3, glazing: 4, facade: 3.5, wall: 3, roof: 3, gable: 3, floor: 2.5, frame: 2.2, rail: 3, stairs: 3, out: 4, in: 2.5, tiles: 1.6, base: 2.5, shaft: 2, part: 2.5 };
const GUARD = 8;                             // a clear intumescent coat, as fire tests of treated timber go: it swells up, keeps the heat out and does not feed the flames
export const labelOf = (kind: string) => ((SOLIDS as Record<string, { label: string }>)[kind as SolidKind] ?? (MEMBERS as Record<string, { label: string }>)[kind as MemberKind])?.label ?? kind;
export const stuffIn = (kind: string) => String((SOLIDS as unknown as Record<string, { material: string }>)[kind]?.material ?? (MEMBERS as unknown as Record<string, { material: string }>)[kind]?.material ?? '');

// ground plans of the saved parts that come down to where a car or a person could meet them
function plots(saved: Saved, near: (i: number) => boolean): Plot[] {
  const out: Plot[] = []; saved.parts.forEach((p, i) => {
    if (!near(i)) return; const S = (SOLIDS as unknown as Record<string, { dims: number[] }>)[p.kind], M = (MEMBERS as unknown as Record<string, { L: number; section: { hy: number; hz: number } }>)[p.kind], s = p.scale, h = S ? S.dims.map((d, k) => d * (s[k] ?? 1) / 2) : [(p.L ?? M.L) / 2, M.section.hy * (s[0] ?? 1), M.section.hz * (s[1] ?? 1)], e = [0, 0, 0];
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((v, k) => { const d = qrot(p.quat, v as Vec3); for (let a = 0; a < 3; a++) e[a] += Math.abs(d[a]) * h[k]; }); if (p.pos[1] - e[1] < 1.1) out.push([p.pos[0] - e[0], p.pos[0] + e[0], p.pos[2] - e[2], p.pos[2] + e[2]]);
  }); return out;
}

/** What was too weak, first things first. */
export function diagnose(r: Report, saved: Saved, run: Run): Trouble[] {
  interface Bag { key: Group; links: number[]; parts: Set<number>; went: number[]; broke: number[]; first: number; use: number; peak: number; high: number }
  const bags = new Map<Group, Bag>(), bag = (key: Group) => { let b = bags.get(key); if (!b) bags.set(key, (b = { key, links: [], parts: new Set(), went: [], broke: [], first: Infinity, use: 0, peak: 0, high: -1 })); return b; }, fire = run.kind === 'fire', out: Trouble[] = [];
  saved.links.forEach((l, i) => {
    const b = bag(groupOf(saved.parts[l.a].kind, l.b < 0 ? null : saved.parts[l.b].kind)), w = r.joints[i]; b.links.push(i); if (r.peakL[i] > b.peak) { b.peak = r.peakL[i]; b.high = i; } if (w) { b.went.push(i); b.first = Math.min(b.first, w.t); b.use = Math.max(b.use, w.use); }
  });
  const tied = new Set<number>(); for (const l of saved.links) { tied.add(l.a); if (l.b >= 0) tied.add(l.b); }
  saved.parts.forEach((p, i) => {
    const a = areaOf(p.kind), faults = r.parts[i], own = faults?.filter((f) => f.k !== 'gone' && f.k !== 'burnt') ?? [];
    if (!tied.has(i)) { const e = r.end[i], far = e ? Math.hypot(e.p[0] - p.pos[0], e.p[2] - p.pos[2]) : 9, q = p.quat, up0 = 1 - 2 * (q.x * q.x + q.z * q.z), b = bag('loose'); b.parts.add(i); if (far > 0.35 || (e && Math.abs(e.up - up0) > 0.5) || faults) { b.broke.push(i); b.first = Math.min(b.first, faults?.[0].t ?? 99); b.use = Math.max(b.use, 1); } return; }
    const key: Group = a === 'part' ? `pair:${p.kind}` : a; if (!own.length) return; const b = bag(key); b.broke.push(i); b.parts.add(i); b.first = Math.min(b.first, own[0].t); b.use = Math.max(b.use, ...own.map((f) => f.use));
  });
  const spot = (n: number): Vec3 => (n >= 0 ? saved.links[n].at : saved.parts[~n].pos), all = (key: Group, t: Partial<Trouble>): Trouble => ({ key, title: NAMES[key] ?? pairName(key), why: '', cure: '', first: 0, hit: 0, of: 0, need: 1, held: false, links: [], parts: [], tough: 1, guard: 1, at: [], where: (t.at ?? []).map(spot), joints: new Map(), on: new Map(), ...t });
  // In a fire things let go because what they are fixed to has burnt: more brackets would not help. What helps is that it does not burn.
  if (fire) {
    const hit = saved.parts.map((_, i) => i).filter((i) => r.parts[i]?.some((f) => f.k === 'burnt' || f.how === 'heat') || (r.parts[i] && burns(stuffIn(saved.parts[i].kind)))), when = (i: number) => r.parts[i]![0].t; if (hit.length) {
      const can = saved.parts.map((_, i) => i).filter((i) => burns(stuffIn(saved.parts[i].kind)) || r.parts[i] || areaOf(saved.parts[i].kind) === 'glazing' || areaOf(saved.parts[i].kind) === 'in'); hit.sort((a, b) => when(a) - when(b)); out.push(all('fire', { first: when(hit[0]), hit: hit.length, of: saved.parts.length, parts: can, guard: GUARD, at: hit.map((i) => ~i) }));
    }
  }
  // Cars: no wall is made for that. They are stopped before they get there, which leaves the building as it is.
  if ((run.kind === 'cars' || run.kind === 'landslide') && r.count) {
    const c = run.at ?? [0, 0, 0], lots = new Map<number, number>(); saved.parts.forEach((p) => { if (p.lot !== undefined && Math.hypot(p.pos[0] - c[0], p.pos[2] - c[2]) < 12) lots.set(p.lot, (lots.get(p.lot) ?? 0) + 1); }); const lot = Array.from(lots).sort((a, b) => b[1] - a[1])[0]?.[0], hits = saved.parts.map((_, i) => i).filter((i) => r.parts[i]?.length);
    const target = plots(saved, (i) => (lot !== undefined ? saved.parts[i].lot === lot : Math.hypot(saved.parts[i].pos[0] - c[0], saved.parts[i].pos[2] - c[2]) < 5)), all0 = plots(saved, () => true), first = Math.min(...r.parts.map((f) => f?.[0].t ?? Infinity), ...r.joints.map((j) => j?.t ?? Infinity)), base = { first: Math.min(first, 99) - 0.01, at: hits.slice(0, 1).map((i) => ~i) }, there = (k: string) => saved.parts.filter((p) => p.kind === k).length;
    if (run.kind === 'cars') { const posts = bollards(target, all0, c, run.heading, run.level === 3); if (posts.length && !there('bollard')) out.push(all('cars', { ...base, hit: posts.length, of: posts.length, build: { posts, lot }, where: posts.map(([x, z]): Vec3 => [x, 1.0, z]) })); }
    else { const piles = wedge(target, all0, c, run.heading), tall = [3, 3, 4.5, 6][run.level] ?? 3; if (piles.length > 3 && there('sheet_pile') < 6) out.push(all('mud', { ...base, hit: piles.length, of: piles.length, build: { piles, tall, lot }, where: piles.map((p): Vec3 => [p.x, tall * 0.8, p.z]) })); }
  }
  if (!fire || !out.length) bags.forEach((b) => {
    const hit = b.went.length + b.broke.length, held = !hit; if (held && b.peak < 0.9) return; const area = (Object.keys(IN) as string[]).includes(b.key) ? (b.key as Area) : null;
    // all of a kind that broke by itself, not only the one that did
    const kinds = new Set(b.broke.map((i) => saved.parts[i].kind)); saved.parts.forEach((p, i) => { if (kinds.has(p.kind) && (b.key !== 'loose' || !tied.has(i))) b.parts.add(i); });
    const least = LEAST[b.key] ?? 3, need = clamp(1.6 * Math.max(b.use, b.peak), least, least * 2), when = (n: number) => (n >= 0 ? r.joints[n]!.t : r.parts[~n]?.[0].t ?? 99), at = held ? [b.high] : [...b.went, ...b.broke.map((i) => ~i)].sort((x, y) => when(x) - when(y));
    out.push(all(b.key, { first: b.first, hit, of: b.links.length + b.parts.size, need, held, links: b.links, parts: Array.from(b.parts), tough: b.broke.length && b.key !== 'loose' ? TOUGH[area ?? 'part'] ?? 2.5 : 1, at }));
  });
  out.sort((a, b) => (a.held === b.held ? a.first - b.first : a.held ? 1 : -1)); return out;
}
function pairName(k: string): string { const [a, b] = k.replace('pair:', '').split('+'); return b === undefined ? labelOf(a) : a === 'ground' ? `${labelOf(b)} to the ground` : b === 'ground' ? `${labelOf(a)} to the ground` : a === b ? `${labelOf(a)} to its like` : `${labelOf(a)} to ${labelOf(b).toLowerCase()}`; }

// The colour it comes in: next to painted steel that steel's paint, on wood black, on white walls white; on brick, tiles and concrete as it leaves the zinc bath.
const LOCK = 0.0858, RUST: Coat = { k: 'rust', c: 0x9a8c74, g: 0, w: 0.72 };       // how far in front of the middle of a sheet pile its interlocks are, m; and the colour rolled steel has had time to go to
const BLACK: Coat = { k: 'powder', c: 0x1d1e20, g: 0.3, w: 0 }, WHITE: Coat = { k: 'powder', c: 0xeceae4, g: 0.35, w: 0 }, STEELY: Area[] = ['frame', 'facade', 'rail', 'glazing', 'solar'];
const metalwork = (kind: string, coats?: Coats): Coat | undefined => {
  const a = areaOf(kind); if (coats && STEELY.includes(a)) { const c = Object.entries(coats).find(([k, c]) => /metal|alu|steel|galv|face|trim/.test(k) && /powder|paint|enamel/.test(c.k))?.[1]; if (c) return c; }
  if (a !== 'trim') return undefined; const c = coats && Object.values(coats).find((c) => /powder|paint|enamel|plastic/.test(c.k)), tint = (MEMBERS as unknown as Record<string, { skin?: { tint?: number } }>)[kind]?.skin?.tint; return c ?? (tint === undefined ? undefined : { k: 'powder', c: tint, g: 0.35, w: 0 });      // gutters and boards come in a colour of their own
};
export type Shade = 'its own colour' | 'black' | 'white' | 'zinc';
/** `room`: it is seen from indoors, and `house` is the colour of the metalwork there. */
export function shadeFor(a: { kind: string; coats?: Coats }, b: { kind: string; coats?: Coats } | null, room = false, house?: Coat): { shade: Shade; coat?: Coat } {
  if (room && ![a, b].some((o) => o && /frame|facade|rail/.test(areaOf(o.kind)))) return house ? { shade: 'its own colour', coat: { ...house, k: 'powder', w: 0 } } : { shade: 'zinc' };
  for (const o of [a, b]) { const c = o && metalwork(o.kind, o.coats); if (c) return { shade: 'its own colour', coat: { ...c, k: 'powder', w: 0 } }; }
  const wood = (o: { kind: string } | null) => !!o && /timber|oak|glulam|lvl|plywood|clt_clad|bamboo|wpc/.test(stuffIn(o.kind)), pale = (o: { kind: string } | null) => !!o && /^(wall_render|gable|partition|wall_brick|gable_brick)$/.test(o.kind);
  return wood(a) || wood(b) ? { shade: 'black', coat: BLACK } : pale(a) || pale(b) ? { shade: 'white', coat: WHITE } : { shade: 'zinc' };
}
/** The colour most of the metalwork of a building has, if it has one. */
function livery(parts: (Part | undefined)[], lot?: number): Coat | undefined { const n = new Map<number, { c: Coat; n: number }>(); for (const o of parts) { if (!o || (lot !== undefined && o.lot !== lot)) continue; const c = metalwork(o.kind, o.coats); if (c) { const e = n.get(c.c) ?? { c, n: 0 }; e.n++; n.set(c.c, e); } } return Array.from(n.values()).sort((a, b) => b.n - a.n)[0]?.c; }

/**
 * Goes over the building, fixing by fixing, and works out where the hardware sits and how much of it there is; then says what happened and what is done about it. In small steps, for on a tall building it
 * takes a second or two. `parts`, `links`: the saved scene as it stands again, in the same order (and one step of the physics must have gone by since, for the rays to meet it).
 */
// Where it would be stumbled over, or looks like nothing on earth, it stays out of sight: at the foot of a door, under a mat.
const plainly = (l: Link) => { const k = [l.a.kind, l.b?.kind ?? '']; return k.includes('doormat') || (k.some((x) => /door|slider|garage/.test(x)) && Math.abs(qrot(l.a.wr, l.na)[1]) > 0.7); };
export function* scan(sim: Sim, list: Trouble[], r: Report, saved: Saved, parts: (Part | undefined)[], links: (Link | undefined)[], run: Run): Generator<void> {
  const F = fitter(sim), there = (o: Part | null | undefined): o is Part => !!o && sim.objects.includes(o), liv = new Map<number | undefined, Coat | undefined>(), house = (o: Part) => { if (!liv.has(o.lot)) liv.set(o.lot, livery(parts, o.lot)); return liv.get(o.lot); };
  for (const t of list) {
    const sit = (i: number, f: ReturnType<typeof F.within>, coats?: Coats) => { if (f.length) t.on.set(i, F.inside(parts[i]!, f, coats)); };
    for (const i of t.links) {
      const l = links[i]; if (!l) continue; const h = harder(l, t.need), key = fixingKey(l.fixing), m: Mended = { ...h, fits: [] }; t.joints.set(i, m); if (!there(l.a)) continue;
      for (const n of [saved.links[i].a, saved.links[i].b]) { const o = n < 0 ? null : parts[n]; if (o && 'sec' in o && !o.fits && !t.on.has(n)) { if (key === 'tile' && o.kind === 'pantiles') sit(n, F.hooks(o)); else if (key === 'cap' && /^ridge/.test(o.kind)) sit(n, F.caps(o, 2)); } }
      if (l.fits || key === 'tile' || key === 'cap' || key === 'flash' || plainly(l)) continue; const f = key === 'footing' ? F.piles(l, h.n) : F.onJoint(l, h.hard, h.n); if (f.length) { const c = shadeFor(l.a, l.b, f.every((x) => x.in), house(l.a)); m.shade = c.shade; m.fits = F.inside(l.a, f, c.coat && { galv: c.coat }); } yield;
    }
    if (t.tough > 1) for (const i of t.parts) { const o = parts[i], a = o ? areaOf(o.kind) : ''; if (!there(o) || o.fits || t.on.has(i)) continue; const c = shadeFor(o, null).coat; if (o.kind === 'stack') sit(i, F.bands(o)); else if (['porch', 'rail', 'stairs', 'out', 'trim', 'part'].includes(a)) sit(i, F.within(o), c && { galv: c }); yield; }
    tell(t, r, saved, links, run);
  }
}

// A member stood on end (its length up) with its width along (x, z).
function upright(x: number, z: number) {
  // the columns of the turn: its length goes up, its depth to the side of the wall, its width along it
  const m = [[0, -z, x], [1, 0, 0], [0, x, z]], t = m[0][0] + m[1][1] + m[2][2], q = { x: 0, y: 0, z: 0, w: 1 };
  if (t > 0) { const s = 2 * Math.sqrt(t + 1); q.w = s / 4; q.x = (m[2][1] - m[1][2]) / s; q.y = (m[0][2] - m[2][0]) / s; q.z = (m[1][0] - m[0][1]) / s; }
  else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { const s = 2 * Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]); q.w = (m[2][1] - m[1][2]) / s; q.x = s / 4; q.y = (m[0][1] + m[1][0]) / s; q.z = (m[0][2] + m[2][0]) / s; }
  else if (m[1][1] > m[2][2]) { const s = 2 * Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]); q.w = (m[0][2] - m[2][0]) / s; q.x = (m[0][1] + m[1][0]) / s; q.y = s / 4; q.z = (m[1][2] + m[2][1]) / s; }
  else { const s = 2 * Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]); q.w = (m[1][0] - m[0][1]) / s; q.x = (m[0][2] + m[2][0]) / s; q.y = (m[1][2] + m[2][1]) / s; q.z = s / 4; }
  return q;
}
/** What was done, and how to undo it. `fits`: the hardware that went in; `made`: the parts. */
export interface Repair { fits: { o: Part; f: Fit }[]; made: Part[]; undo(): void }
/** Puts it right, once `scan` has been over it. */
export function mend(sim: Sim, t: Trouble, parts: (Part | undefined)[], links: (Link | undefined)[], floor = 0): Repair {
  const back: (() => void)[] = [], fits: Repair['fits'] = [], made: Part[] = [], kept = new Set<Part>(), here = new Set(sim.objects), live = new Set(sim.links);
  const keep = (o: Part) => { if (kept.has(o)) return; kept.add(o); const { tough, guard, fits: had } = o, s = o.k.s; back.push(() => { o.tough = tough; o.guard = guard; o.fits = had; o.k.s = s; }); };
  const strong = (l: Link, m: Mended, r: number) => {
    const had = { T: l.Tcap, V: l.Vcap, firm: l.firm, fits: l.fits }; back.push(() => { l.Tcap = had.T; l.Vcap = had.V; l.firm = had.firm; l.fits = had.fits; if (l.j) { l.j.T = had.T; l.j.V = had.V; } });
    l.Tcap = Math.max(l.Tcap, m.T); l.Vcap = Math.max(l.Vcap, m.V); l.firm = Math.max(l.firm ?? 1, clamp(Math.sqrt(r), 1, 2.5)); if (l.j) { l.j.T = l.Tcap; l.j.V = l.Vcap; } if (l.fits || !m.fits.length) return; l.fits = m.fits; for (const f of m.fits) fits.push({ o: l.a, f });
  };
  if (t.key === 'loose') { const F = fitter(sim); for (const i of t.parts) { const o = parts[i]; if (!o || o.links.length || !here.has(o)) continue; const l = sim.attach(o); if (!l.length) continue; back.push(() => { if (sim.objects.includes(o)) sim.detach(o); }); for (const x of l) { const h = harder(x, 5), f = F.onJoint(x, h.hard, h.n), c = shadeFor(x.a, x.b, f.every((q) => q.in), livery(parts, o.lot)).coat; strong(x, { ...h, fits: F.inside(x.a, f, c && { galv: c }) }, 5); } } }
  for (const i of t.links) { const l = links[i], m = t.joints.get(i); if (l && m && live.has(l)) strong(l, m, t.need); }
  t.on.forEach((f, i) => { const o = parts[i]; if (!o || !here.has(o) || o.fits) return; keep(o); o.fits = f; for (const x of f) fits.push({ o, f: x }); });
  if (t.tough > 1 || t.guard > 1) for (const i of t.parts) { const o = parts[i]; if (!o || !here.has(o)) continue; keep(o); if (t.guard > 1) o.guard = Math.max(o.guard ?? 1, t.guard); if (t.tough > 1) { o.tough = Math.max(o.tough ?? 1, t.tough); o.k.s = Math.max(o.k.s, o.tough); } }
  if (t.build) {
    const { posts = [], piles = [], tall = 3, lot } = t.build, h = SOLIDS.bollard.dims[1], c = livery(parts, lot);
    for (const [x, z] of posts) { const y = floor + sim.landAt(x, z), o = sim.addBlock([x, y + h / 2, z], undefined, 'bollard'); o.lot = lot; if (c) { o.coats = { brushed: c }; o.ck = coatsKey(o.coats); } sim.link(o, null, [x, y, z], [0, -1, 0], 0.5, [1, 0, 0], 0.5); made.push(o); }
    // piles stand on end, every other one the other way about, their edges in one plane
    for (const p of piles) { const k = p.flip ? -1 : 1, zx = k * p.e[0], zz = k * p.e[1], n: [number, number] = [-zz, zx], y = floor + sim.landAt(p.x, p.z), o = sim.addMember('sheet_pile', [p.x - LOCK * n[0], y + tall / 2, p.z - LOCK * n[1]], upright(zx, zz), tall); o.lot = lot; o.coats = { face: RUST }; o.ck = coatsKey(o.coats); o.tough = o.k.s = 3; const l = sim.link(o, null, [p.x, y, p.z], [0, -1, 0], 0.56, [p.e[0], 0, p.e[1]], 0.3); l.Tcap = l.Vcap = 1.4e6 * tall; made.push(o); }      // (of the heaviest rolling)
    back.push(() => { for (const o of made) if (sim.objects.includes(o)) sim.remove(o); });
  }
  return { fits, made, undo: () => { back.reverse().forEach((f) => f()); } };
}
