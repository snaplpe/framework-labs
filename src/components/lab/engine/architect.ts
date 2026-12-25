// Designs a building out of a number. Every kind of building here is a set of rules taken from how such buildings are really put together: how steep the roof is and how far it hangs over,
// how the openings line up from floor to floor and share the wall out evenly between them, what the walls are faced with and what colours belong to that, where the chimney stands, what is in
// front of the door and what is inside. The number decides everything the rules leave open, so the same number always gives the same building and the next one gives another.
//
// What comes out is a list of catalogue parts (see works.ts): the lab fixes them together where they touch, and from then on it is a structure like any other.
import type { Coat, CoatKind } from './coat.ts';
import type { Placed } from './prebuilt.ts';
import { BACK, F, LEFT, R, S, T, UP, Works, X, Z, chance, spread, whole, type Chance, type Hole, type Roof, type Skin, type V3, type Vol } from './works.ts';

const c = (k: CoatKind, colour: number, g = 0.2, w = 0.08): Coat => ({ k, c: colour, g, w });
type Shade = [name: string, colour: number];
const DOORS: Shade[] = [['navy', 0x26344d], ['forest green', 0x2f4a3b], ['pillar-box red', 0x9c2028], ['teal', 0x235a5f], ['mustard', 0xc8962f], ['duck-egg', 0x8fb0ab], ['black', 0x18191b], ['plum', 0x4a2238], ['sage', 0x7f8f79]];
const CLAY: Coat[] = [c('engobe', 0xb5573a, 0.12, 0.2), c('engobe', 0x9c4a32, 0.1, 0.35), c('engobe', 0x6b3a28, 0.1, 0.25), c('engobe', 0xc8693c, 0.1, 0.25)];
const SLATE: Coat[] = [c('engobe', 0x3b3c3f, 0.2, 0.12), c('engobe', 0x4a5058, 0.2, 0.15), c('engobe', 0x55504c, 0.15, 0.2)];
const WHITE = c('paint', 0xf1eee6, 0.3, 0.05), PLASTER = c('paint', 0xf0ece2, 0.08, 0), DARK = 0x26282b;

export const STYLES = {
  cottage: { label: 'Cottage', note: 'Steep roof, small panes, a garden in front' },
  farmhouse: { label: 'Farmhouse', note: 'Boarded walls, a long porch, a metal roof' },
  cabin: { label: 'Cabin', note: 'Dark or red timber, deep eaves, a deck' },
  villa: { label: 'Villa', note: 'Flat roofs, big glass, one box over another' },
  townhouse: { label: 'Townhouse', note: 'Brick, rows of sash windows, two chimneys' },
  bungalow: { label: 'Bungalow', note: 'Long and low, with a garage' },
  barn: { label: 'Barn', note: 'Great doors, posts and beams, a turret' },
  office: { label: 'Office', note: 'Steel frame and glass, furnished' },
  greenhouse: { label: 'Greenhouse', note: 'Nothing but glass and thin metal' },
  lookout: { label: 'Lookout tower', note: 'A cabin on tall braced legs' },
} as const;
export type Style = keyof typeof STYLES;
export interface Design { style: Style; seed: number; name: string; note: string; parts: Placed[]; size: [number, number, number] }

interface Told { name: string; note: string }
type Rules = (w: Works, r: Chance) => Told;

// ---------- what is inside ----------
/** A living room between x0 and x1, its back to the wall at z0, looking towards +z. */
function living(w: Works, r: Chance, x0: number, x1: number, z0: number, z1: number, y: number) {
  const xc = (x0 + x1) / 2, W = x1 - x0, D = z1 - z0; w.loose('sofa', xc, y, z0 + 0.62); if (D > 2.4) w.loose('coffee_table', xc, y, z0 + 1.65); if (W > 3.0) w.loose('floor_lamp', xc + (r.odds(0.5) ? 1.32 : -1.32), y, z0 + 0.45);
  if (D > 3.5) { if (r.odds(0.6)) w.loose('tv', xc, y, z1 - 0.32, BACK); else { w.loose('armchair', xc - 0.75, y, z0 + 2.75, BACK); if (W > 3.2) w.loose('armchair', xc + 0.75, y, z0 + 2.75, BACK); } } if (W > 4.4) w.loose('bookshelf', x0 + 0.52, y, z0 + 0.2);
}
/** Units along a wall at z0, n of them from x0, with the fridge at the end. */
function kitchen(w: Works, x0: number, z0: number, n: number, y: number, top: boolean) {
  let x = x0; for (let i = 0; i < n; i++) { const k = i === 1 ? 'cooker' : 'base_unit', d = k === 'cooker' ? 0.6 : 0.62; w.loose(k, x + d / 2, y, z0 + 0.335); if (top && k !== 'cooker') w.stand('wall_cabinet', x + d / 2, y + 1.45, z0 + 0.186); x += d + 0.004; } w.loose('fridge', x + 0.31, y, z0 + 0.34);
}
function dining(w: Works, x: number, z: number, y: number, long = false) { const t: V3 = long ? X : Z; w.loose('dining_table', x, y, z, t); for (const s of [-1, 1]) for (const q of [-0.42, 0.42]) { if (long) w.loose('dining_chair', x + s * 0.72, y, z + q, [-s, 0, 0]); else w.loose('dining_chair', x + q, y, z + s * 0.72, [0, 0, -s]); } }
function bedroom(w: Works, r: Chance, x0: number, x1: number, z0: number, z1: number, y: number) { const xc = (x0 + x1) / 2; w.loose('bed', xc, y, z0 + 1.06); if (x1 - x0 > 2.9) for (const s of [-1, 1]) w.loose('bedside', xc + s * 1.12, y, z0 + 0.26); if (z1 - z0 > 3.2) { if (r.odds(0.6)) w.loose('wardrobe', x0 + 0.72, y, z1 - 0.36, BACK); else w.loose('desk', x0 + 0.78, y, z1 - 0.40, BACK); } }
function bathroom(w: Works, x0: number, z0: number, y: number) { w.loose('bath', x0 + 0.42, y, z0 + 0.9, X); w.stand('basin', x0 + 1.25, y + 0.001, z0 + 0.229); w.loose('toilet', x0 + 2.0, y, z0 + 0.38); }

// ---------- out of doors ----------
/** A garden in front of a house: from x0 to x1, the fence `z` in front of the wall line zf, a gate at the path. */
function garden(w: Works, r: Chance, x0: number, x1: number, zf: number, z: number, xp: number, paint: Coat, picket: boolean) {
  const ze = zf + z, L = picket ? 1.802 : 1.62, kind = picket ? 'picket_fence' as const : 'hedge' as const, gate = 1.01; let a = xp - gate / 2 - 0.001, b = xp + gate / 2 + 0.001; const coat = picket ? { coats: { white_wood: paint } } : {};
  while (a - L > x0 - 0.3) { w.stand(kind, a - L / 2, 0, ze, Z, { founded: true, ...coat }); a -= L; } while (b + L < x1 + 0.3) { w.stand(kind, b + L / 2, 0, ze, Z, { founded: true, ...coat }); b += L; }
  if (picket) w.stand('gate', xp, 0, ze, Z); return [a, b] as [number, number];
}
const beside = (r: Chance): 'planter' | 'potted_tree' => (r.odds(0.5) ? 'planter' : 'potted_tree');

// ================= the kinds of building =================
const cottage: Rules = (w, r) => {
  const two = r.odds(0.45), W = r.pick([7.2, 8.64, 11.04]), D = r.pick([5.04, 5.52]), H = two ? 5.1 : 2.4, v: Vol = { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2, y0: S, H }, door = r.pick(DOORS), wall = r.pick(['lime', 'lime', 'brick', 'whitebrick'] as const), lime = r.pick([['White', 0xf4f1e8], ['Cream', 0xebe0c8], ['Pink', 0xe2bfae], ['Ochre', 0xd9b878], ['White', 0xf0eee8]] as Shade[]);
  const skin: Skin = wall === 'lime' ? { kind: 'wall_render', out: c('limewash', lime[1], 0, 0.22), in: PLASTER } : { kind: 'wall_brick', out: wall === 'whitebrick' ? c('limewash', 0xf4f1e8, 0, 0.35) : undefined, in: PLASTER }, sash = two && r.odds(0.4), ww = sash ? 0.96 : 1.2, wh = sash ? 1.5 : 1.05, wy = sash ? 0.75 : 0.9;
  const slate = !two || r.odds(0.4), clay = r.pick(CLAY), roofing = slate ? r.pick([clay, r.pick(SLATE)]) : clay, frames = r.odds(0.75) ? undefined : { white_wood: c('paint', r.pick([0x8b9a85, 0x59626a, 0x26344d]), 0.35, 0.05) }, win = (s: number, y: number): Hole => ({ s, w: ww, y, h: wh, kind: sash ? 'sash_window' : 'cottage_window', coats: frames }), up = 2.7;
  const n = W > 10 ? 2 : 1, wide = [...Array(n).fill(ww), 0.96, ...Array(n).fill(ww)] as number[], at = spread(W, wide), di = n, front: Hole[] = []; at.forEach((s, i) => { if (i === di) { front.push({ s, w: 0.96, y: 0, h: 2.1, kind: 'panel_door', coats: { dgreen: c('paint', door[1], 0.65, 0.04) } }); if (two) front.push({ s, w: 0.96, y: up + 0.9, h: 1.05, kind: 'cottage_window', coats: frames }); } else { front.push(win(s, wy)); if (two) front.push(win(s, up + (sash ? 0.75 : 0.9))); } });
  w.slab(v.x0, v.x1, v.z0, v.z1); w.wall(v, 'front', skin, front);
  const backAt = spread(W, [1.2, 1.2]); w.wall(v, 'back', skin, backAt.flatMap((s) => (two ? [win(s + (1.2 - ww) / 2, wy), win(s + (1.2 - ww) / 2, up + (sash ? 0.75 : 0.9))] : [win(s, wy)])));
  const e: -1 | 1 = !two && r.odds(0.5) ? -1 : 1, sl = D - 2 * T, zs = e < 0 ? 'left' as const : 'right' as const, zo = e < 0 ? 'right' as const : 'left' as const; w.wall(v, zs, skin, []); const sw = Math.round((sl - 1.2) / 2 / 0.24) * 0.24; w.wall(v, zo, skin, two ? [win(sw + (1.2 - ww) / 2, wy), win(sw + (1.2 - ww) / 2, up + (sash ? 0.75 : 0.9))] : [win(sw, wy)]);
  // the door leads into the middle; stairs behind it if there is an upstairs
  const xd = -W / 2 + at[di] + 0.48, stackZ = r.pick([0, -0.6, 0.6]); w.plinth(v, 'front', [[at[di] - 0.18, at[di] + 1.14]]); w.plinth(v, 'back'); w.plinth(v, zo); const cz = stackZ + D / 2 - T; w.plinth(v, zs, [[cz - 0.30, cz + 0.30]]);
  const pitch = two ? r.pick([40, 45]) : 45, roof = w.gabled({ x0: v.x0, x1: v.x1, z0: v.z0, z1: v.z1, top: S + H, pitch, eaves: two ? 0.30 : 0.34, cover: slate ? 'tiles' : 'pantiles', coat: roofing, trim: r.odds(0.6) ? WHITE : c('stain', 0x3f2817, 0.2, 0.1), skin, stacks: [{ end: e, z: stackZ, half: 0.29 }], gutter: c('plastic', DARK, 0.4, 0), pipes: [[-1, v.x0 + 0.3], [-1, v.x1 - 0.3]] });
  const brick = r.odds(0.7) ? undefined : c('limewash', 0xf4f1e8, 0, 0.5); w.chimney(e * (W / 2 + 0.278), stackZ, e, roof.clear(stackZ) + 1.505, brick);
  if (slate && pitch === 45 && !two) { const xs = n === 2 ? [-W / 2 + (at[0] + at[1] + 1.2) / 2, W / 2 - (at[0] + at[1] + 1.2) / 2] : [0]; for (const x of xs) { const p = roof.slope(1, x, 0, 0.004), q = 2.05 / 2, dz = 1.75 / 2, zf = D / 2 - 0.62, yf = p[1] - (zf - p[2]); w.put('dormer', [x, yf + q, zf - dz], X, UP, { coats: { terracotta: roofing, ...(frames ?? {}) } }); } }
  if (two) { w.onWall(v, 'front', 'door_hood', at[di] + 0.48, S + 1.98, { coats: { terracotta: roofing } }, true); if (sash && r.odds(0.5)) w.shutters(v, 'front', front.filter((h) => h.kind === 'sash_window'), { dgreen: c('paint', door[1], 0.4, 0.1) }); }
  w.lamp(v, 'front', at[di] + 0.48, two ? 0.90 : 0.74, S + 1.62, 1);
  if (two) { const well = { x0: v.x0 + T + 0.001, x1: v.x0 + T + 0.94, z0: 0, z1: 0 }, zc = v.z0 + T + 0.90 + 1.655; well.z0 = zc - 1.652; well.z1 = zc + 0.97; w.floor(v, S + up, well); w.stand('stairs', v.x0 + T + 0.4595 + 0.002, S, zc, Z); }
  // rooms
  const xl = v.x0 + T + (two ? 1.0 : 0), xr = v.x1 - T; w.loose('fireplace', e * (W / 2 - T - 0.33), S, stackZ, [-e, 0, 0]); if (e > 0 || !two) { w.loose('armchair', e * (W / 2 - T - 1.9), S, stackZ + 0.95, [e, 0, 0]); w.loose('armchair', e * (W / 2 - T - 1.9), S, stackZ - 0.35, [e, 0, 0]); } if (e < 0) dining(w, xr - 1.35, 0.55, S); else dining(w, xl + 1.4, 0.75, S); kitchen(w, e > 0 ? xl + 0.02 : xr - 2.5, v.z0 + T + 0.004, 3, S, false);
  if (two) { bedroom(w, r, xr - 3.4, xr, v.z0 + T + 0.02, v.z1 - T, S + up); if (W > 8) bathroom(w, xl + 0.15, v.z0 + T + 0.02, S + up); }
  // the garden
  const [ga, gb] = garden(w, r, v.x0 - 0.6, v.x1 + 0.6, v.z1, 2.5, xd, WHITE, r.odds(0.7)); void ga; void gb; w.stand('porch_step', xd, 0, v.z1 + 0.183, Z, { founded: true, scale: [0.72, 1, 1] }); w.path(xd, v.z1 + 0.46, v.z1 + 2.42); for (const s of [-1, 1]) w.loose(beside(r), xd + s * 1.14, 0, v.z1 + 0.40); if (W > 8 && r.odds(0.7)) w.loose('bench', W / 2 - 1.1, 0, v.z1 + 0.42); if (r.odds(0.6)) w.stand('mailbox', xd + 0.95, 0, v.z1 + 2.98, Z, { founded: true }); if (r.odds(0.5)) w.loose('water_butt', v.x1 - 0.4, 0, v.z0 - 0.42, BACK);
  const look = wall === 'lime' ? `${lime[0]} limewashed` : wall === 'brick' ? 'Red brick' : 'White brick'; return { name: `${look} cottage`, note: `${two ? 'Two storeys' : 'One storey'} · ${slate ? 'plain tiles' : 'clay pantiles'} at ${pitch}° · ${door[0]} door` };
};

const box = (W: number, D: number, H: number, x = 0, z = 0, y0 = S): Vol => ({ x0: x - W / 2, x1: x + W / 2, z0: z - D / 2, z1: z + D / 2, y0, H });
const dim = (colour: number) => ((colour >> 16) * 0.3 + ((colour >> 8) & 255) * 0.59 + (colour & 255) * 0.11) / 255 < 0.42;
const mid = (W: number, w: number) => Math.round((W - w) / 2 / 0.24) * 0.24;

const farmhouse: Rules = (w, r) => {
  const modern = r.odds(0.6), wide = r.odds(0.5), ww = modern ? 1.2 : 0.96, dw = modern ? 1.2 : 0.96, n = wide ? 2 : 1, row = [...Array(n).fill(ww), dw, ...Array(n).fill(ww)] as number[], W = whole(wide ? 9.6 : 8.4, row), D = r.pick([5.52, 6.0]), up = 2.7, v = box(W, D, 5.1), paint = r.pick([['White', 0xf1eee6], ['White', 0xefece3], ['Cream', 0xe9dfc9], ['Sage green', 0x8b9a85], ['Navy', 0x26344d], ['Charcoal', 0x33363a], ['Red', 0x7d2a26]] as Shade[]), dark = dim(paint[1]);
  const skin: Skin = { kind: 'wall_clad', out: c('paint', paint[1], 0.22, r.from(0, 0.14)), in: PLASTER }, black = c('paint', 0x1d1f21, 0.3, 0.05), trim = dark ? WHITE : r.pick([WHITE, WHITE, black]), door = r.pick(DOORS), metal = r.odds(0.65), roofing = metal ? c('powder', r.pick([0x33383d, 0x151617, 0x4a4f54, 0x5a3a2c]), 0.35, 0.04) : r.pick(SLATE), pitch = r.pick([38, 40, 42]);
  const wh = modern ? 1.2 : 1.5, wy = modern ? 0.9 : 0.75, win = (s: number, y: number): Hole => ({ s, w: ww, y, h: wh, kind: modern ? 'window' : 'sash_window' }), at = spread(W, row), di = n;
  w.slab(v.x0, v.x1, v.z0, v.z1); w.wall(v, 'front', skin, at.flatMap((s, i): Hole[] => (i === di ? [modern ? { s, w: 1.2, y: 0, h: 2.1, kind: 'door' } : { s, w: 0.96, y: 0, h: 2.1, kind: 'panel_door', coats: { dgreen: c('paint', door[1], 0.65, 0.04) } }, win(s + (dw - ww) / 2, up + wy)] : [win(s, wy), win(s, up + wy)])));
  const wing: -1 | 0 | 1 = r.pick([1, 1, 0] as const), sl = D - 2 * T, bs = spread(W, [ww, 2.4]); w.wall(v, 'back', skin, [win(bs[0], wy), win(bs[0], up + wy), { s: bs[1], w: 2.4, y: 0, h: 2.1, kind: 'slider' }, win(bs[1] + (2.4 - ww) / 2, up + wy)]); w.wall(v, 'left', skin, [win(mid(sl, ww), up + wy)]); w.wall(v, 'right', skin, wing ? [] : [win(mid(sl, ww), wy), win(mid(sl, ww), up + wy)]);
  w.corners(v, trim, wing ? [[-1, -1], [-1, 1]] : undefined, 0.09); w.plinth(v, 'back', [[bs[1] - 0.1, bs[1] + 2.5]]); w.plinth(v, 'left'); if (!wing) w.plinth(v, 'right');
  const roof = w.gabled({ x0: v.x0, x1: v.x1, z0: v.z0, z1: v.z1, top: S + 5.1, pitch, eaves: 0.38, cover: metal ? 'metal' : 'tiles', coat: roofing, trim, skin, verge: 0.30, gutter: c('plastic', dark ? 0x1d1f21 : 0xeeeeea, 0.4, 0), pipes: [[-1, v.x0 + 0.3], [-1, v.x1 - 0.3]] }); void roof;
  // the porch along the front
  const px = W / 2 - 0.23, xd = -W / 2 + at[di] + dw / 2, posts = [-px, -px / 3 - 0.12, px / 3 + 0.12, px], nd = Math.round(W / 2.4), wd = W / nd; w.lean({ x0: v.x0 + 0.155, x1: v.x1 - 0.155, zw: v.z1, yw: S + 3.28, run: 1.92, pitch: 13, foot: S + 0.001, posts, cover: metal ? 'metal' : 'tiles', coat: roofing, trim, post: dark ? WHITE : trim }); const zp = v.z1 + 1.85;
  for (let i = 0; i < nd; i++) w.stand('porch_deck', v.x0 + wd * (i + 0.5), 0, v.z1 + 0.003 + 0.96, Z, { founded: true, scale: [(wd - 0.002) / 2.4, 1, 1] }); w.stand('porch_step', xd, 0, v.z1 + 1.92 + 0.188, Z, { founded: true });
  for (const [a, b] of [[posts[0], posts[1]], [posts[2], posts[3]]]) { const l = b - a - 0.142; for (const q of [0, 1]) w.stand('steel_rail', a + 0.071 + l * (0.25 + 0.5 * q), S + 0.001, zp, Z, { scale: [(l / 2 - 0.002) / 1.5, 0.92, 1] }); } for (const x of [-px, ...(wing ? [] : [px])]) w.stand('steel_rail', x, S + 0.001, v.z1 + 0.003 + (1.92 - 0.14) / 2, [Math.sign(x), 0, 0], { scale: [(1.92 - 0.15) / 1.5, 0.92, 1] });
  w.loose('doormat', xd, S + 0.001, v.z1 + 0.32); w.loose('bench', xd + (at[di + 1] ? 1.9 : 2), S + 0.001, v.z1 + 0.32); w.loose(beside(r), xd - 1.15, S + 0.001, v.z1 + 0.34); w.lamp(v, 'front', at[di] + dw / 2, dw / 2 + 0.24, S + 1.66);
  if (!modern && r.odds(0.7)) w.shutters(v, 'front', at.map((s) => win(s, up + wy)), { dgreen: c('paint', door[1], 0.4, 0.1) });
  // a lower wing beside it: a garage, or one more room
  let extra = '';
  if (wing) {
    const g = r.odds(0.6), Wg = 4.8, V: Vol = { x0: v.x1, x1: v.x1 + Wg, z0: v.z0 + 0.36, z1: v.z1 - 0.60, y0: S, H: 2.4 }, Dg = V.z1 - V.z0, sg = Dg - 2 * T; extra = g ? ', a garage beside it' : ', a garden room beside it';
    w.slab(V.x0 + 0.001, V.x1, V.z0, V.z1); w.wall(V, 'front', skin, g ? [{ s: mid(Wg, 2.4), w: 2.4, y: 0, h: 2.1, kind: 'garage' }] : [{ s: mid(Wg, 2.4), w: 2.4, y: 0, h: 2.1, kind: 'slider' }]); w.wall(V, 'back', skin, [win(mid(Wg, ww), modern ? 0.9 : 0.6)]); w.wall(V, 'right', skin, [win(mid(sg, ww), modern ? 0.9 : 0.6)]);
    w.corners(V, trim, [[1, -1], [1, 1]], 0.09); w.plinth(V, 'right'); const f = w.frame(V, 'back'); void f; w.within([0, 0, 0], 0, () => { w.plinth({ ...V, x0: V.x0 + 0.06 }, 'back'); w.plinth({ ...V, x0: V.x0 + 0.06 }, 'front', [[mid(Wg, 2.4) - 0.1, mid(Wg, 2.4) + 2.42]]); });
    w.gabled({ x0: V.x0 + 0.004, x1: V.x1, z0: V.z0, z1: V.z1, top: S + 2.4, pitch, eaves: 0.34, cover: metal ? 'metal' : 'tiles', coat: roofing, trim, skin, ends: [false, true], verge: 0.28, gutter: c('plastic', dark ? 0x1d1f21 : 0xeeeeea, 0.4, 0), pipes: [[-1, V.x1 - 0.3]] });
    if (g) { w.loose('bicycle', V.x0 + 0.55, S, V.z0 + 1.6, X); w.loose('bin', V.x1 + 0.75, 0, V.z1 - 0.9, X); w.loose('bin', V.x1 + 0.75, 0, V.z1 - 1.6, X); } else { w.loose('dining_table', V.x0 + Wg / 2, S, (V.z0 + V.z1) / 2); for (const q of [-0.45, 0.45]) for (const e of [-1, 1]) w.loose('dining_chair', V.x0 + Wg / 2 + q, S, (V.z0 + V.z1) / 2 + e * 0.72, [0, 0, -e]); }
  }
  // indoors
  const xl = w.flight(v, S, up), xr = v.x1 - T; w.partition([xr - 3.6, v.z0 + T + 0.002], [xr - 3.6, v.z1 - T - 0.002], S, up - F - 0.002, 1.2, PLASTER); living(w, r, xr - 3.55, xr, v.z0 + T + 2.6, v.z1 - T, S); kitchen(w, xl + 0.05, v.z0 + T + 0.004, 1, S, false); dining(w, xl + 1.3, v.z1 - T - 1.7, S); bedroom(w, r, xr - 3.5, xr, v.z0 + T + 0.02, v.z1 - T, S + up); if (W > 9) bathroom(w, xl + 0.2, v.z0 + T + 0.02, S + up); w.path(xd, v.z1 + 2.34, v.z1 + 4.2, 1.2); if (r.odds(0.5)) w.stand('mailbox', xd + 1.1, 0, v.z1 + 4.1, Z, { founded: true });
  return { name: `${paint[0]} farmhouse`, note: `Two storeys and a porch${extra} · ${metal ? 'metal' : 'tiled'} roof at ${pitch}°` };
};

const cabin: Rules = (w, r) => {
  const front = r.odds(0.5), W = front ? r.pick([6.0, 7.2]) : r.pick([7.2, 8.4]), D = r.pick([4.8, 5.28]), H = 2.4, v = box(W, D, H), wood = r.pick([['Red', c('paint', 0x7a2a22, 0.05, 0.12)], ['Black-stained', c('stain', 0x1e1714, 0.15, 0.05)], ['Charred timber', c('charred', 0x151413, 0.3, 0)], ['Weathered', c('weathered', 0xa3a199, 0, 0.2)], ['Dark oak', c('stain', 0x3f2817, 0.2, 0.05)], ['Pine green', c('stain', 0x33513a, 0.2, 0.08)]] as [string, Coat][]);
  const skin: Skin = { kind: 'wall_clad', out: wood[1], in: r.odds(0.5) ? c('oil', 0xc08a4e, 0.3, 0) : c('wash', 0xf4f1e8, 0.1, 0) }, white = wood[0] === 'Red' || r.odds(0.4), trim = white ? WHITE : c('paint', 0x1b1c1e, 0.25, 0.08), roofing = r.pick(['tiles', 'corrugated', 'corrugated'] as const), cover = roofing === 'tiles' ? c('engobe', 0x35373a, 0.2, 0.1) : r.pick([c('powder', 0x222426, 0.3, 0.06), c('galv', 0xb4b9bc, 0.4, 0.1), c('rust', 0x7a4225, 0, 0.45)]), pitch = r.pick([30, 34, 38]);
  const small = { white_wood: white ? WHITE : trim }, win = (s: number): Hole => (white ? { s, w: 1.2, y: 0.9, h: 1.05, kind: 'cottage_window', coats: small } : { s, w: 1.2, y: 0.9, h: 1.2, kind: 'window' });
  // the long house looks out along its side; the short one through its gable: the same building turned round
  const build = () => {
    const sl = D - 2 * T; w.slab(v.x0, v.x1, v.z0, v.z1); const face = front ? 'right' as const : 'front' as const, other = front ? 'front' as const : 'right' as const;
    if (front) { const s = mid(sl, 2.4 + 0.24 + 0.96); w.wall(v, 'right', skin, [{ s, w: 2.4, y: 0, h: 2.1, kind: 'slider' }, { s: s + 2.64, w: 0.96, y: 0, h: 2.1, kind: 'panel_door', coats: { dgreen: trim, white_wood: trim } }]); const f = spread(W, [1.2, 1.2]); w.wall(v, 'front', skin, f.map(win)); w.wall(v, 'back', skin, [win(f[1])]); w.wall(v, 'left', skin, [win(mid(sl, 1.2))]); }
    else { const s = spread(W, W > 8 ? [1.2, 0.96, 2.4] : [0.96, 2.4]), k = W > 8 ? 1 : 0; w.wall(v, 'front', skin, [...(k ? [win(s[0])] : []), { s: s[k], w: 0.96, y: 0, h: 2.1, kind: 'panel_door', coats: { dgreen: trim, white_wood: trim } }, { s: s[k + 1], w: 2.4, y: 0, h: 2.1, kind: 'slider' }]); const f = spread(W, [1.2, 1.2]); w.wall(v, 'back', skin, f.map(win)); w.wall(v, 'right', skin, [win(mid(sl, 1.2))]); w.wall(v, 'left', skin, []); }
    w.corners(v, trim, undefined, 0.09); const stackZ = front ? 0.9 : -0.8; for (const f of ['front', 'back', 'left', 'right'] as const) if (f !== face) w.plinth(v, f, f === 'left' ? [[stackZ + D / 2 - T - 0.3, stackZ + D / 2 - T + 0.3]] : []); void other;
    const end = -1 as const, g = w.gabled({ x0: v.x0, x1: v.x1, z0: v.z0, z1: v.z1, top: S + H, pitch, eaves: front ? 0.42 : 0.62, verge: front ? [0.28, 1.15] : 0.35, cover: roofing, coat: cover, ridge: roofing === 'tiles' ? undefined : cover, trim, skin, stacks: [{ end, z: stackZ, half: 0.29 }], gutter: c('plastic', DARK, 0.4, 0), pipes: [[-1, v.x1 - 0.3]] }); w.chimney(v.x0 - 0.278, stackZ, end, g.clear(stackZ) + 1.505); w.plinth;
    // the deck in front
    const L = front ? D : W, n = Math.round(L / 2.4), q = L / n; for (let i = 0; i < n; i++) if (front) w.stand('porch_deck', v.x1 + 0.963, 0, v.z0 + q * (i + 0.5), X, { founded: true, scale: [(q - 0.002) / 2.4, 1, 1] }); else w.stand('porch_deck', v.x0 + q * (i + 0.5), 0, v.z1 + 0.963, Z, { founded: true, scale: [(q - 0.002) / 2.4, 1, 1] });
    // a stove, a bed, a table
    w.loose('fireplace', v.x0 + T + 0.33, S, stackZ, X); w.loose('armchair', v.x0 + T + 1.9, S, stackZ, LEFT);
  };
  if (front) w.within([0, 0, 0], 3, () => { build(); w.loose('sofa', 1.2, S, v.z0 + T + 0.55); w.loose('coffee_table', 1.2, S, v.z0 + T + 1.6); w.loose('bed', 0.6, S, v.z1 - T - 1.06, BACK); w.loose('patio_chair', v.x1 + 1.0, S + 0.001, -1.2, X); w.loose('patio_chair', v.x1 + 1.0, S + 0.001, -0.4, X); w.loose('floor_lamp', 2.52 + (W - 6) / 2, S, v.z0 + T + 0.3); });
  else { build(); const xr = v.x1 - T; w.loose('bed', xr - 1.1, S, v.z0 + T + 1.06); w.loose('bedside', xr - 2.22, S, v.z0 + T + 0.24); dining(w, 0.3, 0.75, S); w.loose('floor_lamp', xr - 0.35, S, v.z1 - T - 0.35); w.loose('bench', v.x0 + 1.1, S + 0.001, v.z1 + 0.33); w.loose('patio_chair', v.x1 - 1.2, S + 0.001, v.z1 + 1.1); w.loose('patio_chair', v.x1 - 2.1, S + 0.001, v.z1 + 1.1); }
  const hx = front ? D / 2 : W / 2, hz = front ? W / 2 : D / 2; w.loose('timber_pack', hx + 1.05, 0, -hz + 1.4, X); w.stand('porch_step', front ? 0 : -hx + 1.2, 0, hz + 1.92 + 0.188, Z, { founded: true }); if (r.odds(0.5)) w.loose('bicycle', -hx - 0.55, 0, 0.6, LEFT); if (r.odds(0.5)) w.loose('bbq', hx + 1.1, 0, hz + 0.8); w.path(front ? 0 : -hx + 1.2, hz + 2.34, hz + 4.0, 1.0);
  return { name: `${wood[0]} cabin`, note: `One room, a stove and a deck · ${roofing === 'tiles' ? 'tiled' : 'corrugated'} roof at ${pitch}°${front ? ' · looks out through its gable' : ''}` };
};

const townhouse: Rules = (w, r) => {
  const three = r.odds(0.5), wide = r.odds(0.4), W = wide ? 9.6 : 7.2, D = r.pick([6.24, 6.72]), up = 2.7, floors = three ? 3 : 2, H = up * floors - 0.3, v = box(W, D, H), brick = r.pick([['Red-brick', undefined], ['Red-brick', undefined], ['London stock', c('tint', 0xc9a06b, 0, 0)], ['Dark-brick', c('tint', 0x5d4030, 0, 0)], ['White-painted', c('masonry', 0xf2efe7, 0.1, 0.1)], ['Pink-painted', c('masonry', 0xdcb3a3, 0.1, 0.1)], ['Blue-painted', c('masonry', 0x9dbad0, 0.1, 0.1)]] as [string, Coat | undefined][]), skin: Skin = { kind: 'wall_brick', out: brick[1], in: PLASTER }, door = r.pick(DOORS);
  const n = wide ? 5 : 3, at = spread(W, Array(n).fill(0.96) as number[]), di = wide ? 2 : r.pick([0, 2]), stone = !brick[1] || brick[1].k === 'tint', sash = (s: number, f: number): Hole => (f === 2 ? { s, w: 0.96, y: f * up + 0.9, h: 1.2, kind: 'sash_window', lintel: stone } : { s, w: 0.96, y: f * up + 0.75, h: 1.5, kind: 'sash_window', lintel: stone }), row = Array.from({ length: floors }, (_, f) => f);
  w.slab(v.x0, v.x1, v.z0, v.z1); w.wall(v, 'front', skin, at.flatMap((s, i) => row.map((f): Hole => (i === di && f === 0 ? { s, w: 0.96, y: 0, h: 2.1, kind: 'panel_door', lintel: stone, coats: { dgreen: c('paint', door[1], 0.85, 0) } } : sash(s, f)))));
  const bs = spread(W, [0.96, 0.96]); w.wall(v, 'back', skin, bs.flatMap((s) => row.map((f) => sash(s, f)))); w.wall(v, 'left', skin, []); w.wall(v, 'right', skin, []);
  const roof = w.gabled({ x0: v.x0, x1: v.x1, z0: v.z0, z1: v.z1, top: S + H, pitch: 35, eaves: 0.26, verge: 0.10, cover: 'tiles', coat: r.pick(SLATE), trim: WHITE, skin, stacks: [{ end: -1, z: 0, half: 0.29 }, { end: 1, z: 0, half: 0.29 }], gutter: c('plastic', DARK, 0.4, 0), pipes: [[-1, v.x0 + 0.3], [-1, v.x1 - 0.3]] }); for (const e of [-1, 1] as const) w.chimney(e * (W / 2 + 0.278), 0, e, roof.clear(0) + 1.505, brick[1]);
  const xd = v.x0 + at[di] + 0.48; w.plinth(v, 'front', [[at[di] - 0.18, at[di] + 1.14]]); w.plinth(v, 'back'); for (const f of ['left', 'right'] as const) w.plinth(v, f, [[D / 2 - T - 0.3, D / 2 - T + 0.3]]);
  // steps, railings along the pavement, boxes under the windows
  w.stand('porch_step', xd, 0, v.z1 + 0.183, Z, { founded: true, scale: [0.72, 1, 1] }); const zr = v.z1 + 1.35, gap = 0.72, runs: [number, number][] = [[v.x0 - 0.1, xd - gap], [xd + gap, v.x1 + 0.1]]; for (const [a, b] of runs) { if (b - a < 0.5) continue; const m = Math.max(1, Math.round((b - a) / 1.5)), l = (b - a) / m; for (let i = 0; i < m; i++) w.stand('steel_rail', a + l * (i + 0.5), 0, zr, Z, { founded: true, scale: [(l - 0.002) / 1.5, 1, 1] }); }
  for (const q of [xd - gap, xd + gap]) { const m = 1; for (let i = 0; i < m; i++) w.stand('steel_rail', q + (q < xd ? -0.03 : 0.03), 0, v.z1 + 0.71, X, { founded: true, scale: [1.18 / 1.5, 1, 1] }); } w.path(xd, v.z1 + 0.46, v.z1 + 1.4, 1.1); w.loose('potted_tree', xd - 1.15, 0, v.z1 + 0.45); w.loose('potted_tree', xd + 1.15, 0, v.z1 + 0.45); w.lamp(v, 'front', at[di] + 0.48, 0.70, S + 1.7, 1); if (r.odds(0.6)) w.loose('bin', xd > 0 ? v.x0 + 0.5 : v.x1 - 0.5, 0, v.z1 + 0.62); if (r.odds(0.4)) w.loose('bicycle', v.x0 + 1.0, 0, zr + 0.42);
  // floor over floor
  let xl = v.x0 + T; for (let f = 1; f < floors; f++) xl = w.flight(v, S + up * (f - 1), up); const xr = v.x1 - T; w.partition([xl + 0.06, v.z1 - T - 2.0], [xl + 0.06, v.z1 - T - 0.002], S, up - F - 0.002, undefined, PLASTER);
  if (di === 0 || wide) { living(w, r, xr - 3.6, xr, v.z0 + T + 0.6, v.z1 - T, S); kitchen(w, xl + 0.05, v.z0 + T + 0.004, wide ? 2 : 1, S, false); } else { kitchen(w, xl + 0.2, v.z0 + T + 0.004, 4, S, false); dining(w, xl + 1.9, v.z1 - T - 2.2, S); }
  bedroom(w, r, xr - 3.4, xr, v.z0 + T + 0.02, v.z1 - T, S + up); if (three) { w.loose('desk', xr - 0.9, S + 2 * up, v.z0 + T + 0.38); w.loose('dining_chair', xr - 0.9, S + 2 * up, v.z0 + T + 1.0, BACK); w.loose('bookshelf', xl + 0.8, S + 2 * up, v.z0 + T + 0.18); w.loose('sofa', xr - 1.3, S + 2 * up, v.z1 - T - 0.55, BACK); }
  return { name: `${brick[0]} townhouse`, note: `${three ? 'Three' : 'Two'} storeys, ${n} windows wide · slate roof · ${door[0]} door` };
};

const bungalow: Rules = (w, r) => {
  const W = r.pick([12.0, 13.2]), D = r.pick([6.0, 6.48]), v = box(W, D, 2.4), wall = r.pick([['Red-brick', { kind: 'wall_brick' }], ['Buff-brick', { kind: 'wall_brick', out: c('tint', 0xc9a06b, 0, 0) }], ['Grey-brick', { kind: 'wall_brick', out: c('tint', 0x85837d, 0, 0) }], ['White', { kind: 'wall_render' }]] as [string, Skin][]), skin: Skin = { ...wall[1], in: PLASTER }, accent: Skin = { kind: 'wall_clad', out: r.pick([c('oil', 0xa8642c, 0.35, 0), c('stain', 0x3f2817, 0.2, 0.05), c('paint', 0x2c2e31, 0.2, 0.05)]), in: PLASTER }, pitch = r.pick([20, 24]), roofing = r.pick([...SLATE, CLAY[2]]);
  const at = spread(W, [1.92, 1.2, 1.92, 2.4]), pane = (s: number): Hole => ({ s, w: 1.92, y: 0.9, h: 1.2, kind: 'window' }), xd = v.x0 + at[1] + 0.6, a0 = at[0] + 1.92, a1 = at[2], cut = Math.round((a0 + 0.24) / 0.24) * 0.24, cut2 = Math.round((a1 - 0.24) / 0.24) * 0.24;
  w.slab(v.x0, v.x1, v.z0, v.z1); w.wall(v, 'front', skin, [pane(at[0])], 0, cut); w.wall(v, 'front', accent, [{ s: at[1], w: 1.2, y: 0, h: 2.1, kind: 'door' }], cut, cut2); w.wall(v, 'front', skin, [pane(at[2]), { s: at[3], w: 2.4, y: 0, h: 2.1, kind: 'garage' }], cut2);
  const bs = spread(W, [1.2, 1.2, 2.4, 1.2]), sl = D - 2 * T; w.wall(v, 'back', skin, [...[bs[0], bs[1], bs[3]].map((s): Hole => ({ s, w: 1.2, y: 0.9, h: 1.2, kind: 'window' })), { s: bs[2], w: 2.4, y: 0, h: 2.1, kind: 'slider' }]); w.wall(v, 'left', skin, []); w.wall(v, 'right', skin, [{ s: mid(sl, 1.2), w: 1.2, y: 0.9, h: 1.2, kind: 'window' }]);
  const sz = -0.9, roof = w.gabled({ x0: v.x0, x1: v.x1, z0: v.z0, z1: v.z1, top: S + 2.4, pitch, eaves: 0.62, verge: 0.42, cover: 'tiles', coat: roofing, trim: r.odds(0.5) ? WHITE : c('paint', DARK, 0.25, 0.05), skin, stacks: [{ end: -1, z: sz, half: 0.29 }], gutter: c('plastic', DARK, 0.4, 0), pipes: [[-1, v.x0 + 0.3], [-1, v.x1 - 0.3]] }); w.chimney(v.x0 - 0.278, sz, -1, roof.clear(sz) + 1.505, wall[1].out?.k === 'tint' ? wall[1].out : undefined);
  w.plinth(v, 'front', [[at[1] - 0.45, at[1] + 1.65], [at[3] - 0.05, at[3] + 2.45]]); w.plinth(v, 'back', [[bs[2] - 0.1, bs[2] + 2.5]]); w.plinth(v, 'right'); w.plinth(v, 'left', [[sz + D / 2 - T - 0.3, sz + D / 2 - T + 0.3]]);
  w.stand('porch_step', xd, 0, v.z1 + 0.183, Z, { founded: true, scale: [1, 1, 1] }); w.path(xd, v.z1 + 0.46, v.z1 + 2.9, 1.2); const gx = v.x0 + at[3] + 1.2; for (const q of [-0.66, 0.66]) w.path(gx + q, v.z1 + 0.10, v.z1 + 2.9, 1.24); w.lamp(v, 'front', at[1] + 0.6, 0.80, S + 1.66); w.loose('potted_tree', xd - 1.25, 0, v.z1 + 0.42); w.loose('planter', v.x0 + at[0] + 0.96, 0, v.z1 + 0.42); w.loose('planter', v.x0 + at[2] + 0.96, 0, v.z1 + 0.42);
  let hx = v.x0 - 0.2; while (hx + 1.6 < xd - 1.2) { w.stand('hedge', hx + 0.8, 0, v.z1 + 3.2, Z, { founded: true }); hx += 1.62; } if (r.odds(0.7)) w.stand('mailbox', xd + 0.95, 0, v.z1 + 3.0, Z, { founded: true }); if (r.odds(0.6)) w.stand('lamp_post', xd + 1.05, 0, v.z1 + 1.3, Z, { founded: true });
  // behind: a terrace; inside: garage, living room, kitchen, bedroom
  const bx = v.x0 + bs[2] + 1.2; for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) w.put('flag', [bx - 1.36 + 0.905 * i, 0.0252, v.z0 - 0.42 - 0.605 * j], X, UP, { L: 0.9, founded: true }); w.loose('patio_table', bx, 0.051, v.z0 - 1.1); w.loose('patio_chair', bx - 1.05, 0.051, v.z0 - 1.1, X); w.loose('patio_chair', bx + 1.05, 0.051, v.z0 - 1.1, LEFT); if (r.odds(0.6)) w.loose('bbq', bx + 2.4, 0, v.z0 - 1.2);
  const pg = v.x0 + (at[2] + 1.92 + at[3]) / 2, pb = v.x0 + cut; w.partition([pg, v.z0 + T + 0.002], [pg, v.z1 - T - 0.002], S, 2.4 - 0.004, 1.2, PLASTER); w.partition([pb, v.z0 + T + 0.002], [pb, v.z1 - T - 0.002], S, 2.4 - 0.004, D - 2 * T - 1.3, PLASTER);
  bedroom(w, r, v.x0 + T + 0.4, pb - 0.06, v.z0 + T + 0.02, v.z1 - T, S); living(w, r, pg - 3.6, pg - 0.06, v.z0 + T + 1.1, v.z1 - T, S); kitchen(w, pb + 0.1, v.z0 + T + 0.004, 3, S, false); w.loose('bicycle', v.x1 - T - 0.45, S, 0.6, LEFT); w.loose('washer', pg + 0.45, S, v.z0 + T + 0.33); w.loose('bookshelf', gx + 0.4, S, v.z0 + T + 0.18);
  return { name: `${wall[0]} bungalow`, note: `${W.toFixed(1)} m long, garage and terrace · tiled roof at ${pitch}°` };
};

const barn: Rules = (w, r) => {
  const W = r.pick([8.4, 9.6, 11.04]), D = 7.2, H = 3.0, v = box(W, D, H), wood = r.pick([['Red', c('paint', 0x7d2a26, 0.06, 0.2)], ['Red', c('paint', 0x8a2a22, 0.06, 0.35)], ['Black', c('stain', 0x1e1714, 0.12, 0.1)], ['Weathered', c('weathered', 0xa3a199, 0, 0.2)], ['White', c('paint', 0xefece3, 0.1, 0.2)]] as [string, Coat][]), trim = wood[0] === 'White' ? c('paint', 0x7d2a26, 0.1, 0.1) : WHITE, skin: Skin = { kind: 'wall_clad', out: wood[1] }, roofing = r.pick([c('galv', 0xb4b9bc, 0.4, 0.2), c('rust', 0x7a4225, 0, 0.5), c('powder', 0x2b2e31, 0.3, 0.1)]), sl = D - 2 * T, two = W > 10;
  w.within([0, 0, 0], 3, () => {                             // it looks out through its gable
    w.slab(v.x0, v.x1, v.z0, v.z1); const g = mid(sl, 2.4), small = (s: number): Hole => ({ s, w: 0.96, y: 1.2, h: 0.9, kind: 'cottage_window', coats: { white_wood: trim } }); w.wall(v, 'right', skin, [{ s: g, w: 2.4, y: 0, h: 2.3, kind: 'barn_doors' }, small(0.72), small(sl - 0.72 - 0.96)]); w.wall(v, 'left', skin, [small(mid(sl, 0.96))]);
    const f = spread(W, two ? [0.96, 0.96, 0.96] : [0.96, 0.96]); w.wall(v, 'front', skin, f.map(small)); w.wall(v, 'back', skin, [...f.slice(1).map(small), { s: f[0], w: 0.96, y: 0, h: 2.1, kind: 'panel_door', coats: { dgreen: trim, white_wood: trim } }]);
    w.corners(v, trim, undefined, 0.09); w.plinth(v, 'front'); w.plinth(v, 'back', [[f[0] - 0.05, f[0] + 1.0]]); w.plinth(v, 'left'); w.plinth(v, 'right', [[g - 0.05, g + 2.45]]);
    const roof = w.gabled({ x0: v.x0, x1: v.x1, z0: v.z0, z1: v.z1, top: S + H, pitch: 40, eaves: 0.42, verge: 0.42, cover: 'corrugated', coat: roofing, trim, skin, gutter: c('plastic', DARK, 0.4, 0) }), apex = roof.slope(1, 0, 0, 0); void apex; const a = S + H + roof.rise + (R + 0.0225) / Math.cos(40 * Math.PI / 180) - (0.475) * Math.tan(40 * Math.PI / 180);
    for (const x of two ? [-W / 4, W / 4] : [0]) w.stand('cupola', x, a + 0.002, 0, Z, { coats: { white_wood: trim } });
    w.put('barn_doors', [v.x1 + 0.0635, S + H + 0.42 + 0.6, 0], [0, 0, -1], UP, { scale: [0.5, 0.52, 1] });      // the door of the hay loft
    // inside: two rows of posts, a tie beam over each pair, the packs and drums that end up in a barn
    const n = two ? 3 : 2; for (let i = 1; i <= n; i++) { const x = v.x0 + W * i / (n + 1); w.bar('oak_beam', [x, S + H - 0.10, v.z0 + T + 0.002], [x, S + H - 0.10, v.z1 - T - 0.002], UP, { scale: [1, 1.33, 1.33] }); for (const z of [-1.6, 1.6]) { w.bar('oak_beam', [x, S + 0.001, z], [x, S + H - 0.2015, z], Z, { scale: [1, 1.2, 1.2] }); w.bar('oak_beam', [x, S + H - 0.85, z + Math.sign(z) * 0.0], [x, S + H - 0.2, z - Math.sign(z) * 0.0], Z, { scale: [1, 0.01, 0.01] }); w.parts.pop(); } }
    w.loose('timber_pack', v.x0 + 1.6, S, v.z0 + 1.0); w.loose('ply_pack', v.x0 + 1.6, S, v.z1 - 1.0); w.loose('drum_full', v.x0 + 0.6, S, 0.4); w.loose('drum_empty', v.x0 + 0.6, S, -0.35); if (r.odds(0.6)) w.loose('water_tank', v.x1 - 0.95, S, v.z1 - 0.95); if (r.odds(0.6)) w.loose('bicycle', v.x1 - 1.4, S, v.z0 + 0.5); w.loose('bulk_bag', v.x1 - 2.4, S, v.z1 - 0.8);
  });
  const x = D / 2, z = W / 2; for (const e of [-1, 1]) for (let i = 0; i < 2; i++) w.stand('fence', e * (x + 0.30 + 0.905 + 1.812 * i), 0, z - 0.35, Z, { founded: true }); w.loose('water_butt', -x + 0.55, 0, z + 0.45); if (r.odds(0.5)) w.loose('timber_pack', x + 1.3, 0, 0.5, X); w.path(0, z + 0.15, z + 2.2, 1.8);
  return { name: `${wood[0]} barn`, note: `${W.toFixed(1)} m deep, posts and tie beams inside · ${two ? 'two turrets' : 'a turret'} on the ridge` };
};

const villa: Rules = (w, r) => {
  const W = 10.8, D = r.pick([6.0, 6.48]), v = box(W, D, 2.54, 0, -0.3), WU = r.pick([6.0, 7.2]), fwd = r.pick([0.9, 1.2, 1.2]), yu = S + 2.7, U: Vol = { x0: v.x0, x1: v.x0 + WU, z0: v.z0, z1: v.z1 + fwd, y0: yu, H: 2.4 };
  const low: Skin = { ...r.pick([{ kind: 'wall_render' }, { kind: 'wall_render', out: c('masonry', 0x3f4447, 0.1, 0) }, { kind: 'core_wall' }, { kind: 'wall_brick', out: c('tint', 0x2f3133, 0, 0) }] as Skin[]), in: PLASTER }, high: Skin = { ...r.pick(low.kind === 'wall_render' && !low.out ? [{ kind: 'wall_clad', out: c('charred', 0x151413, 0.3, 0) }, { kind: 'wall_clad', out: c('oil', 0xa8642c, 0.35, 0) }] as Skin[] : [{ kind: 'wall_render' }, { kind: 'wall_clad', out: c('oil', 0xb5783a, 0.35, 0) }] as Skin[]), in: PLASTER }, edge = r.odds(0.6) ? c('powder', 0x26282b, 0.3, 0) : c('powder', 0xeceae4, 0.3, 0);
  w.slab(v.x0, v.x1, v.z0, v.z1); w.slab(v.x0 + 0.02, U.x1, v.z1 + 0.002, v.z1 + fwd + 0.3, 0, 0.12); const at = spread(W, [2.4, 1.2, 2.4, 2.4]), sl = D - 2 * T; w.wall(v, 'front', low, [{ s: at[0], w: 2.4, y: 0, h: 2.1, kind: 'slider' }, { s: at[1], w: 1.2, y: 0, h: 2.1, kind: 'door' }, { s: at[2], w: 2.4, y: 0, h: 2.1, kind: 'slider' }, { s: at[3], w: 2.4, y: 0, h: 2.1, kind: 'garage' }]);
  const bs = spread(W, [1.2, 2.4, 0.96]); w.wall(v, 'back', low, [{ s: bs[0], w: 1.2, y: 0.9, h: 1.2, kind: 'window' }, { s: bs[1], w: 2.4, y: 0, h: 2.1, kind: 'slider' }, { s: bs[2], w: 0.96, y: 0.9, h: 1.2, kind: 'window' }]); w.wall(v, 'left', low, []); w.wall(v, 'right', low, [{ s: mid(sl, 1.2), w: 1.2, y: 0.9, h: 1.2, kind: 'window' }]);
  // the floor over it carries the box above and runs out in front of the wall below; beside the box it is a roof terrace
  const wx = v.x0 + T + 0.001, zc = v.z0 + T + 0.90 + 1.655, well = { x0: wx, x1: wx + 0.939, z0: zc - 1.652, z1: zc + 0.97 }, y = yu - F / 2, plank = (kind: string, a: number, b: number, p: number, q: number) => { if (q - p > 0.1) w.put(kind, [(a + b) / 2, y, (p + q) / 2], Z, UP, { L: q - p, scale: [1, kind === 'clt' ? F / 0.1 : 1, (b - a - 0.001) / 1.2] }); };
  plank('clt', U.x0, well.x0, U.z0, U.z1); plank('clt', well.x0, well.x1, U.z0, well.z0); plank('clt', well.x0, well.x1, well.z1, U.z1); { const n = Math.round((U.x1 - well.x1) / 1.7), q = (U.x1 - well.x1) / n; for (let i = 0; i < n; i++) plank('clt', well.x1 + q * i, well.x1 + q * (i + 1), U.z0, U.z1); } { const n = Math.round((v.x1 - U.x1) / 1.7), q = (v.x1 - U.x1) / n; for (let i = 0; i < n; i++) plank('roof_panel', U.x1 + q * i, U.x1 + q * (i + 1), v.z0, v.z1); } w.stand('stairs', wx + 0.4605, S, zc, Z);
  const lip = (a: V3, b: V3, n: V3) => { const L = Math.hypot(b[0] - a[0], b[2] - a[2]), k = Math.ceil(L / 5.2), d: V3 = [(b[0] - a[0]) / L, 0, (b[2] - a[2]) / L]; for (let i = 0; i < k; i++) { const s = L / k * (i + 0.5); w.put('barge', [a[0] + d[0] * s + n[0] * 0.0155, yu - 0.108, a[2] + d[2] * s + n[2] * 0.0155], [n[2], 0, -n[0]], UP, { L: L / k - 0.002, coats: { face: { ...edge, k: 'paint' } } }); } };
  lip([U.x0, 0, U.z1], [U.x1, 0, U.z1], Z); lip([U.x1 + 0.03, 0, v.z1], [v.x1, 0, v.z1], Z); lip([v.x1, 0, v.z0], [v.x1, 0, v.z1], X); lip([U.x0, 0, U.z0], [U.x0, 0, U.z1], LEFT); lip([U.x1, 0, v.z1 + 0.03], [U.x1, 0, U.z1], X); lip([U.x0, 0, v.z0], [v.x1, 0, v.z0], BACK);
  for (const x of [U.x0 + 0.16, U.x1 - 0.16]) w.bar('shs', [x, 0.121, U.z1 - 0.16], [x, yu - F - 0.001, U.z1 - 0.16], Z, { coats: { face: { ...edge, k: 'powder' } } });
  // the box above
  const us = spread(WU, WU > 7 ? [2.4, 2.4] : [2.4, 1.2]), side = U.z1 - U.z0 - 2 * T; w.wall(U, 'front', high, us.map((s, i): Hole => (WU > 7 || !i ? { s, w: 2.4, y: 0, h: 2.1, kind: 'slider' } : { s, w: 1.2, y: 0.9, h: 1.2, kind: 'window' }))); w.wall(U, 'back', high, [{ s: mid(WU, 1.2), w: 1.2, y: 0.9, h: 1.2, kind: 'window' }]); w.wall(U, 'left', high, []); w.wall(U, 'right', high, [{ s: mid(side, 2.4), w: 2.4, y: 0, h: 2.1, kind: 'slider' }]);
  w.flat(U.x0 - 0.35, U.x1 + 0.35, U.z0 - 0.20, U.z1 + 0.45, yu + 2.4, { ...edge, k: 'paint' }); for (const x of r.odds(0.7) ? [0.9, 2.7] : []) w.put('solar', [U.x0 + x, yu + 2.4 + R + 0.0185, U.z0 + 1.2], X, UP, {});
  for (const s of us) if (WU > 7 || s === us[0]) for (const q of [0.6, 1.8]) w.stand('glass_rail', U.x0 + s + q, yu + 0.001, U.z1 - T - 0.10, Z, { scale: [1.19 / 1.5, 0.95, 1] }); w.parts.splice(w.parts.length - (WU > 7 ? 4 : 2), WU > 7 ? 4 : 2);
  const tx = v.x1 - U.x1 - 0.1, m = Math.max(1, Math.round(tx / 1.5)); for (const z of [v.z1 - 0.05, v.z0 + 0.05]) for (let i = 0; i < m; i++) w.stand('glass_rail', U.x1 + 0.05 + tx / m * (i + 0.5), yu + 0.001, z, Z, { scale: [(tx / m - 0.018) / 1.5, 1, 1] }); { const L = D - 0.2, k = Math.round(L / 1.5); for (let i = 0; i < k; i++) w.stand('glass_rail', v.x1 - 0.05, yu + 0.001, v.z0 + 0.1 + L / k * (i + 0.5), X, { scale: [(L / k - 0.018) / 1.5, 1, 1] }); }
  w.loose('patio_table', (U.x1 + v.x1) / 2, yu, -0.3); w.loose('patio_chair', (U.x1 + v.x1) / 2, yu, 0.55, BACK); w.loose('patio_chair', (U.x1 + v.x1) / 2, yu, -1.15, Z); w.loose('planter', v.x1 - 0.65, yu, v.z1 - 0.45); w.stand('heat_pump', v.x1 - 1.4, 0, v.z0 - 0.32, BACK, { founded: true });
  // indoors and in front
  const xl = wx + 0.94, xg = v.x0 + (at[2] + 2.4 + at[3]) / 2; w.partition([xg, v.z0 + T + 0.002], [xg, v.z1 - T - 0.002], S, 2.536, 1.3, PLASTER); living(w, r, xg - 3.7, xg - 0.06, v.z0 + T + 1.7, v.z1 - T, S); kitchen(w, xl + 0.4, v.z0 + T + 0.004, 4, S, true); w.loose('island', xl + 1.9, S, v.z0 + T + 2.0); w.loose('bicycle', v.x1 - T - 0.45, S, 0, LEFT); bedroom(w, r, U.x1 - T - 3.6, U.x1 - T - 0.9, U.z0 + T + 0.02, U.z1 - T - 1.0, yu);
  const xd = v.x0 + at[1] + 0.6; w.path(xd, v.z1 + fwd + 0.35, v.z1 + fwd + 2.4, 1.2); for (const q of [-0.66, 0.66]) w.path(v.x0 + at[3] + 1.2 + q, v.z1 + 0.1, v.z1 + fwd + 2.4, 1.24); w.loose('potted_tree', xd - 1.0, 0.121, v.z1 + 0.42); w.loose('potted_tree', xd + 1.0, 0.121, v.z1 + 0.42); if (r.odds(0.7)) for (const q of [0, 1]) w.stand('hedge', v.x0 + 0.8 + 1.62 * q, 0, v.z1 + fwd + 2.3, Z, { founded: true });
  const names: Record<string, string> = { wall_render: low.out ? 'graphite' : 'white', core_wall: 'concrete', wall_brick: 'black-brick', wall_clad: 'timber' }; return { name: `${high.kind === 'wall_clad' ? (high.out!.k === 'charred' ? 'Charred-timber' : 'Timber') : 'White'} and ${names[low.kind]} villa`, note: `Two flat-roofed boxes, the upper one out by ${fwd} m · roof terrace, garage` };
};

const office: Rules = (w, r) => {
  const nx = r.pick([3, 4]), nz = 2, floors = r.pick([1, 2, 2, 3]), W = 3 * nx, D = 3 * nz, h = 3.6, x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2, frame = r.pick([['Bronze', 0x4b4138], ['Black', 0x1d1f21], ['White', 0xe6e4de], ['Grey', 0x6d7276]] as Shade[]), metal = c('powder', frame[1], 0.3, 0), brick = r.odds(0.35), steel = c('powder', r.pick([0xe9e7e1, 0x2c2f33, 0x7d2a26]), 0.3, 0), bay = brick ? 'brick_bay' as const : 'curtain_bay' as const, back = brick ? 0.132 : 0.107, bd = brick ? 0.302 : 0.152, coat = { bronze_metal: metal };
  w.slab(x0 - 0.36, x1 + 0.36, z0 - 0.36, z1 + 0.36, 0, S, 0.009); const xs = nx === 3 ? [x0 + 0.16, 0, x1 - 0.16] : [x0 + 0.16, x0 + 4, x1 - 4, x1 - 0.16], zs = [z0 + 0.16, z1 - 0.16], door = Math.floor(nx / 2);
  const cx = nx === 3 ? 1.5 : 0, core = { x0: cx - 1.2, x1: cx + 1.2, z0: z0 + 0.45, z1: z0 + 2.7 };
  // Panels of concrete and brick stand on one another. A curtain wall hangs on the edge of its own floor and is only held at its head by the next one, which can move up and down past it: a
  // floor that sags would break the glass under it. (The blinds inside begin 85 mm under the head: that far it can go up beside the floor.)
  const foot = (f: number) => S + h * f - (f ? (brick ? 0.2 : 0.119) : 0), head = (f: number) => S + h * (f + 1) - (brick ? 0.2 : f === floors - 1 ? 0.2005 : 0.126), tall = (f: number): V3 => [brick ? 0.9995 : 0.9973, (head(f) - foot(f)) / 3.6, 1], slim = bd - 0.001;
  for (let f = 0; f < floors; f++) {
    const y = S + h * f, top = f === floors - 1, o = top ? bd : 0; w.storey(xs, zs, x0 - o, x1 + o, z0 - o, z1 + o, y, h, { steel, span: [x0, x1] });
    for (let i = 0; i < nx; i++) for (const sg of [1, -1]) { const x = x0 + 3 * (i + 0.5), n: V3 = [0, 0, sg]; if (sg > 0 && f === 0 && i === door) w.stand('lobby_doors', x, y, z1 + (brick ? 0.142 : 0.152), n, { coats: coat, scale: [0.9973, brick ? (h - 0.402) / 3.6 : tall(0)[1], 1] }); else w.stand(bay, x, foot(f), sg * (D / 2 + back), n, { coats: coat, scale: tall(f) }); }
    for (let i = 0; i < nz; i++) for (const sg of [1, -1]) w.stand(bay, sg * (W / 2 + back), foot(f), z0 + 3 * (i + 0.5), [sg, 0, 0], { coats: coat, scale: tall(f) });
    for (const a of [-1, 1]) for (const b of [-1, 1]) w.bar('shs', [a * (W / 2 + bd / 2), y - (f ? 0.2 : 0) + 0.001, b * (D / 2 + bd / 2)], [a * (W / 2 + bd / 2), y + h - 0.21, b * (D / 2 + bd / 2)], Z, { scale: [1, slim / 0.1, slim / 0.1], coats: { face: metal } });
    // the shaft for lifts and stairs: concrete from floor to floor, holding the frame up against the wind
    const H = h - 0.202, wallAt = (a: [number, number], b: [number, number], n: V3) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); w.put('core_wall', [(a[0] + b[0]) / 2, y + H / 2, (a[1] + b[1]) / 2], UP, n, { L: H, scale: [1, 1, L / 1.2] }); }; wallAt([core.x0 + 0.1, core.z0], [core.x0 + 0.1, core.z1], LEFT); wallAt([core.x1 - 0.1, core.z0], [core.x1 - 0.1, core.z1], X); wallAt([core.x0 + 0.201, core.z0 + 0.1], [core.x1 - 0.201, core.z0 + 0.1], BACK); const g = core.x0 + 0.201, e = core.x1 - 0.201, m = (g + e) / 2; for (const [a, b] of [[g, m - 0.42], [m + 0.42, e]]) wallAt([a, core.z1 - 0.1], [b, core.z1 - 0.1], Z); w.put('core_wall', [m, y + (2.06 + H) / 2, core.z1 - 0.1], UP, Z, { L: H - 2.06, scale: [1, 1, 0.838 / 1.2] }); w.stand('inner_door', m, y + 0.004, core.z1 - 0.1, Z, { coats: { white: c('paint', 0x8b8f90, 0.4, 0) } });
    // light and desks
    const ly = y + h - 0.2 - 0.0765; for (let i = 0; i < nx; i++) for (const z of [0.7, 2.0]) w.stand('strip_light', x0 + 3 * (i + 0.5), ly, z, Z); for (const x of [x0 + 0.95, x1 - 0.95]) if (Math.abs(x - cx) > 2.2) w.stand('strip_light', x, ly, -1.5, X);
    const spots = nx === 3 ? [[-2.3, 1.35]] : [[-3.4, 1.3], [3.4, 1.3]]; if (f === 0) { w.loose('sofa', x0 + 1.4, S, -1.2, X); w.loose('coffee_table', x0 + 2.6, S, -1.2, X); w.loose('potted_tree', x0 + 0.6, S, 2.3); } else for (const [x, z] of spots) w.loose('desk_bench', x, y, z); w.loose('bookshelf', x1 - 0.32, y, 1.2, LEFT); if (r.odds(0.6)) w.loose('potted_tree', x1 - 0.5, y, 2.4);
  }
  const yr = S + h * floors, edge = c('paint', frame[1], 0.3, 0), a0 = x0 - bd, a1 = x1 + bd, b0 = z0 - bd, b1 = z1 + bd, rim = (a: V3, b: V3, n: V3) => { const L = Math.hypot(b[0] - a[0], b[2] - a[2]), k = Math.ceil(L / 5.2), d: V3 = [(b[0] - a[0]) / L, 0, (b[2] - a[2]) / L]; for (let i = 0; i < k; i++) { const s = L / k * (i + 0.5); w.put('barge', [a[0] + d[0] * s + n[0] * 0.0155, yr - 0.09, a[2] + d[2] * s + n[2] * 0.0155], [n[2], 0, -n[0]], UP, { L: L / k - 0.002, coats: { face: edge } }); } };
  rim([a0 - 0.0295, 0, b1], [a1 + 0.0295, 0, b1], Z); rim([a0 - 0.0295, 0, b0], [a1 + 0.0295, 0, b0], BACK); rim([a0, 0, b0 + 0.002], [a0, 0, b1 - 0.002], LEFT); rim([a1, 0, b0 + 0.002], [a1, 0, b1 - 0.002], X);
  w.loose('chiller', cx, yr + 0.003, -0.9); for (let i = 0; i < (nx === 3 ? 2 : 3); i++) w.stand('louvre_screen', cx + (i - (nx === 3 ? 0.5 : 1)) * 3.004, yr + 0.003, 0.85, Z); if (nx === 4) for (const x of [-5.1, 5.1]) w.put('solar', [x, yr + 0.022, 0.4], Z, UP, {}); else for (const z of [-1.2, 1.2]) w.put('solar', [-3.2, yr + 0.022, z], X, UP, {});
  const dx = x0 + 3 * (door + 0.5); w.put('canopy', [dx, S + 2.95, z1 + 0.30 + 0.45], X, UP, { scale: [1.7, 1, 1] }); w.parts.pop(); w.path(dx, z1 + 0.62, z1 + 2.8, 1.8); for (const q of [-1, 1]) { w.loose('potted_tree', dx + q * 1.7, 0, z1 + 0.85); w.stand('hedge', dx + q * 2.9, 0, z1 + 2.2, Z, { founded: true }); } w.loose('bicycle', x1 + 0.9, 0, 1.2, X);
  return { name: `${frame[0]} ${brick ? 'and brick' : 'glass'} office`, note: `${floors === 1 ? 'One storey' : floors === 2 ? 'Two storeys' : 'Three storeys'} · steel frame, concrete lift shaft, ${W} × ${D} m` };
};

const greenhouse: Rules = (w, r) => {
  const nx = r.pick([5, 6, 7]), nz = 4, W = nx + 0.04, D = nz + 0.04, base = 0.6, eaves = r.pick([2.1, 2.25]), pitch = r.pick([28, 32]) * Math.PI / 180, cs = Math.cos(pitch), sn = Math.sin(pitch), paint = r.pick([['White', 0xf0eee6], ['Green', 0x2f4a3b], ['Black', 0x1c1e20], ['Sage', 0x8b9a85]] as Shade[]), metal = { coats: { face: c('powder', paint[1], 0.35, 0.02) } }, x0 = -W / 2, z1 = D / 2, t = 0.04, pane = 0.55, th = 0.012 * pane, brick = { founded: true }, whitewash = r.odds(0.3) ? { coats: { face: c('limewash', 0xf4f1e8, 0, 0.4) } } : {};
  for (const sg of [1, -1]) { const n = Math.ceil(W / 1.9); for (let i = 0; i < n; i++) w.put('brick_wall', [x0 + W / n * (i + 0.5), base / 2, sg * (z1 - 0.0525)], X, UP, { scale: [(W / n - 0.002) / 1.8, base / 1.2, 0.5], ...brick, ...whitewash }); }
  const dz = D - 0.212, door = 1.0; w.put('brick_wall', [x0 + 0.0525, base / 2, 0], Z, UP, { scale: [dz / 1.8, base / 1.2, 0.5], ...brick, ...whitewash }); for (const sg of [1, -1]) w.put('brick_wall', [-x0 - 0.0525, base / 2, sg * (door / 2 + (dz - door) / 4)], Z, UP, { scale: [(dz - door) / 2 / 1.8, base / 1.2, 0.5], ...brick, ...whitewash });
  const bar = (a: V3, b: V3, ey: V3) => w.bar('t_slot', a, b, ey, metal), rail = (a: V3, b: V3) => w.bar('shs', a, b, UP, { scale: [1, 0.4, 0.4], ...metal }), zp = z1 - 0.052, xp = -x0 - 0.052, yw = eaves; for (const sg of [1, -1]) {
    for (let i = 0; i <= nx; i++) { const x = -nx / 2 + i, q = i === 0 ? x + 0.001 : i === nx ? x - 0.001 : x; bar([q, base + 0.001, sg * zp], [q, yw - 0.0005, sg * zp], Z); }
    rail([x0 + 0.001, yw + t / 2, sg * zp], [-x0 - 0.001, yw + t / 2, sg * zp]);
    for (let i = 0; i < nx; i++) w.put('glass', [-nx / 2 + i + 0.5, (base + yw) / 2 + 0.01, sg * (zp + t / 2 + th / 2 + 0.001)], UP, [0, 0, sg], { L: yw - base + 0.01, scale: [1, pane, 0.996] });
  }
  // rafters from the eaves to the ridge, glass on them, and a rod across under every pair, or they would push the eaves apart; a triangle of glass in each gable
  for (let i = 1; i < nx; i++) w.bar('tube', [-nx / 2 + i, yw + t / 2, -zp + 0.021], [-nx / 2 + i, yw + t / 2, zp - 0.021], UP, { scale: [1, 0.6, 0.6], ...metal });
  const run = zp + 0.02, len = (run - 0.022) / cs, yr = yw + t + run * Math.tan(pitch); w.bar('shs', [x0 + 0.001, yr - 0.032, 0], [-x0 - 0.001, yr - 0.032, 0], UP, { scale: [1, 0.8, 0.4], ...metal });
  for (const sg of [1, -1]) { const down: V3 = [0, -sn, sg * cs], n: V3 = [0, cs, sg * sn], P = (d: number, off: number, x: number): V3 => [x, yr + 0.001 - sn * (d + 0.022 / cs) + cs * off, sg * (0.022 + cs * d) + sg * sn * off]; for (let i = 0; i <= nx; i++) { const x = -nx / 2 + i + (i === 0 ? 0.001 : i === nx ? -0.001 : 0); w.bar('t_slot', P(0, t / 2, x), P(len, t / 2, x), n, metal); } for (let i = 0; i < nx; i++) { const a = P(-0.01, t + th / 2 + 0.001, -nx / 2 + i + 0.5), b = P(len + 0.05, t + th / 2 + 0.001, -nx / 2 + i + 0.5); w.put('glass', [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], down, n, { L: len + 0.06, scale: [1, pane, 0.996] }); } }
  for (const e of [-1, 1]) {
    const jb = door / 2 - 0.022, zsz = e < 0 ? [-1, 0, 1] : [-jb, jb, -1.25, 1.25]; for (const z of zsz) bar([e * xp, (e > 0 && Math.abs(z) < 0.6 ? 0 : base) + 0.001, z], [e * xp, yw - 0.0005, z], X); bar([e * xp, yw + t / 2, -zp + 0.022], [e * xp, yw + t / 2, zp - 0.022], UP); const xg = e * (xp + t / 2 + th / 2 + 0.001), edges = e < 0 ? [-zp + 0.02, -1, 0, 1, zp - 0.02] : [-zp + 0.02, -1.25, -jb, jb, 1.25, zp - 0.02];
    for (let i = 1; i < edges.length; i++) { const a = edges[i - 1], b = edges[i], gap = e > 0 && i === 3; if (!gap) w.put('glass', [xg, (base + yw) / 2 + 0.01, (a + b) / 2], UP, [e, 0, 0], { L: yw - base + 0.01, scale: [1, pane, b - a - 0.004] }); else w.put('glass', [xg, yw / 2 + 0.032, 0], UP, [e, 0, 0], { L: yw - 0.046, scale: [1, pane, b - a - 0.004] }); }      // (the door)
    const wide = 2 * (zp - 0.02), hi = wide / 2 * Math.tan(pitch) * 0.93; w.put('gable_glass', [xg - e * 0.024, yw + t + 0.002 + hi / 3, 0], [e, 0, 0], UP, { scale: [1, hi / 1.2, wide / 4.8] });
  }
  // staging down both sides with pots on it, a path down the middle
  for (const sg of [1, -1]) for (let i = 0; i < Math.floor((nx - 0.6) / 1.45); i++) { const x = x0 + 1.0 + 1.46 * i, k = (i + (sg > 0 ? 1 : 0)) % 3; if (k === 2) w.loose('potted_tree', x, 0, sg * (z1 - 0.62)); else { w.loose('patio_table', x, 0, sg * (z1 - 0.62), Z, { scale: [0.98, 1, 0.9] }); w.loose('planter', x, 0.742, sg * (z1 - 0.64), [0, 0, -sg], { scale: [0.9, 0.7, 0.8] }); } } w.within([0, 0, 0], 1, () => w.path(0, x0 + 1.15, -x0 + 1.6, 0.8)); w.loose('water_butt', -x0 + 0.5, 0, -z1 + 0.5, X); w.loose('bench', x0 + 1.4, 0, z1 + 0.5);
  return { name: `${paint[0]} greenhouse`, note: `${nx} × ${nz} m of glass on a brick base · roof at ${Math.round(pitch * 180 / Math.PI)}°` };
};

const lookout: Rules = (w, r) => {
  const wood = r.pick([['Larch', undefined], ['Weathered', c('weathered', 0xa3a199, 0, 0.2)], ['Dark', c('stain', 0x3f2817, 0.2, 0.05)], ['Red', c('stain', 0x7a3222, 0.15, 0.1)]] as [string, Coat | undefined][]), more = wood[1] ? { coats: { face: wood[1] } } : {}, hx = 2.7, hz = 1.3, y1 = 2.7, y2 = 5.4, top = y2 + 2.35, k = 1.4, post = 0.21, legs: [number, number][] = []; for (const x of [-hx, 0, hx]) for (const z of [-hz, hz]) legs.push([x, z]); const deck = 0.1;
  for (const [x, z] of legs) { w.stand('cube300', x, 0, z, Z, { founded: true, scale: [1.6, 0.6, 1.6] }); w.bar('oak_beam', [x, 0.181, z], [x, y2 - deck - 0.201, z], Z, { scale: [1, k, k], ...more }); }
  // beams under the deck, the deck round the opening where the stairs come up
  const yb = y2 - deck - 0.10; for (const z of [-hz, hz]) w.bar('glulam', [-hx - 0.105, yb, z], [hx + 0.105, yb, z], UP, { scale: [1, 0.2 / 0.316, 0.14 / 0.09], ...more }); for (const x of [-hx, 0, hx]) if (x) w.bar('glulam', [x, yb, -hz + 0.071], [x, yb, hz - 0.071], UP, { scale: [1, 0.2 / 0.316, 0.14 / 0.09], ...more });
  const lay = (x0: number, x1: number, z0: number, z1: number, y: number, along: V3 = X) => { const W = along === X ? z1 - z0 : x1 - x0, L = along === X ? x1 - x0 : z1 - z0, n = Math.max(1, Math.round(W / 1.3)); for (let i = 0; i < n; i++) { const q = W / n * (i + 0.5); w.put('clt', along === X ? [(x0 + x1) / 2, y - deck / 2, z0 + q] : [x0 + q, y - deck / 2, (z0 + z1) / 2], along, UP, { L, scale: [1, 1, (W / n - 0.002) / 1.2], ...more }); } }, e = 0.16;
  lay(-hx - e, hx + e, -hz - e, -0.26, y2); lay(1.654, hx + e, -0.258, hz + e, y2, Z); lay(-hx - e, -1.0, -0.258, hz + e, y2, Z);
  // half way up: the landing, its own beams on the legs
  for (const x of [-hx + 0.0]) { w.bar('glulam', [x, y1 - deck - 0.10, -hz + 0.106], [x, y1 - deck - 0.10, hz - 0.106], UP, { scale: [1, 0.2 / 0.316, 0.14 / 0.09], ...more }); } lay(-hx - e + 0.02, -1.654, -hz + 0.107, -0.001, y1); lay(-hx - e + 0.02, -1.25, 0.001, hz - 0.107, y1); for (const [x, z] of [[-1.72, -1.10], [-1.72, -0.20], [-1.40, 0.20], [-1.40, 1.10]]) w.bar('oak_beam', [x, 0.001, z], [x, y1 - deck - 0.001, z], Z, { founded: true, scale: [1, 0.7, 0.7], ...more }); for (const z of [0.342, 1.098]) w.bar('post', [1.585, 0.001, z], [1.585, y1 - 0.001, z], Z, { founded: true, scale: [1, 0.72, 0.72], ...more });
  w.stand('stairs', 0, 0, -0.72, X); w.stand('stairs', 0, y1, 0.72, LEFT);
  // a brace across every bay, on the outside of the legs, leaning against its neighbour
  const brace = (p: V3, q: V3, n: V3) => { const o = post / 2 + 0.0235; w.bar('stud', [p[0] + n[0] * o, p[1], p[2] + n[2] * o], [q[0] + n[0] * o, q[1], q[2] + n[2] * o], n, { scale: [1, 1, 1.4], ...more }); };
  for (const z of [-hz, hz]) { const n: V3 = [0, 0, Math.sign(z)]; brace([-hx, 0.45, z], [-0.09, 4.75, z], n); brace([hx, 0.45, z], [0.09, 4.75, z], n); } brace([hx, 0.45, -hz], [hx, 4.75, hz], X); brace([-hx, 0.30, hz], [-hx, 2.30, -hz], LEFT); brace([-hx, 2.95, -hz], [-hx, 4.85, hz], LEFT);
  // railing round the deck and round the well
  const rail = (a: [number, number], b: [number, number], n: V3) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.round(L / 1.5)); for (let i = 0; i < m; i++) { const s = (i + 0.5) / m; w.stand('steel_rail', a[0] + (b[0] - a[0]) * s, y2 + 0.001, a[1] + (b[1] - a[1]) * s, n, { scale: [(L / m - 0.003) / 1.5, 1, 1] }); } }, q = hz + e - 0.05, p = hx + e - 0.05; rail([-p, -q], [p, -q], BACK); rail([p, -q + 0.04], [p, q - 0.04], X); rail([-p, -q + 0.04], [-p, q - 0.04], LEFT); rail([1.72, q], [p, q], Z); rail([-p, q], [-1.04, q], Z); rail([-1.0, -0.30], [1.62, -0.30], Z); rail([-1.04, -0.22], [-1.04, q - 0.04], X);
  // a roof on four posts, tied across: the slopes push the beams apart
  for (const [x, z] of legs) if (x) w.bar('oak_beam', [x, y2 + 0.001, z], [x, top - 0.201, z], Z, { scale: [1, 1, 1], ...more }); for (const z of [-hz, hz]) w.bar('glulam', [-hx - 0.5, top - 0.10, z], [hx + 0.5, top - 0.10, z], UP, { scale: [1, 0.2 / 0.316, 0.14 / 0.09], ...more }); for (const x of [-hx, -hx / 3, hx / 3, hx]) w.bar('glulam', [x, top - 0.10, -hz + 0.071], [x, top - 0.10, hz - 0.071], UP, { scale: [1, 0.2 / 0.316, 0.14 / 0.09], ...more });
  const cover = r.pick([c('galv', 0xb4b9bc, 0.4, 0.1), c('powder', 0x222426, 0.3, 0.05), c('powder', 0x2f4a3b, 0.3, 0.05), c('powder', 0x7a2b22, 0.3, 0.08)]); w.gabled({ x0: -hx - 0.4, x1: hx + 0.4, z0: -hz - 0.07, z1: hz + 0.07, top, pitch: 30, eaves: 0.45, verge: 0.15, cover: 'corrugated', coat: cover, trim: wood[1] ?? c('oil', 0xc08a4e, 0.3, 0), gutters: false });
  w.loose('bench', 0.6, y2, -hz + 0.35); w.stand('fence', hx + 1.6, 0, 1.2, Z, { founded: true }); w.path(hx + 0.4, -0.72, 1.6, 0.9); w.parts.splice(w.parts.length - 4, 4);
  return { name: `${wood[0]} lookout tower`, note: `Deck at ${y2} m on six braced legs · two flights of stairs · sheet-metal roof` };
};

const RULES: Record<Style, Rules> = { cottage, farmhouse, cabin, townhouse, bungalow, barn, villa, office, greenhouse, lookout };

/** The building a number stands for, its front looking towards +z, the middle of its plan at `at`. */
export function design(style: Style, seed: number, at: V3 = [0, 0, 0]): Design {
  const r = chance(seed * 31 + Object.keys(STYLES).indexOf(style) * 7919 + 17), w = new Works(at), told = RULES[style](w, r); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of w.parts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.pos[k]); hi[k] = Math.max(hi[k], p.pos[k]); }
  return { style, seed, ...told, parts: w.parts, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
}
export const ready = (s: Style) => !!RULES[s];
void F; void LEFT; void R; void ({} as Roof);
