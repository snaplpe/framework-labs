// Things built out of catalogue parts. Each is only a list of parts and where they go: once placed they are ordinary
// parts, held together by nothing but weight and friction, so any piece can be picked up, moved or taken away.

import type { Coats } from './coat.ts';
import { tower } from './tower.ts';
export interface Placed {
  kind: string;
  loose?: boolean;        // furniture: it stands where it is put, fixed to nothing
  founded?: boolean;      // a foundation: fixed down to the ground it stands on
  pos: [number, number, number];
  quat: { x: number; y: number; z: number; w: number };
  coats?: Coats;          // what it is painted with
  L?: number;                       // members: length, m
  scale?: [number, number, number]; // resize, as the gear button does it: [length (loads only), height, width]
}

// rotation that takes a part's own axes (length, up, width) to the given directions
function basis(ex: number[], ey: number[]): Placed['quat'] {
  const ez = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]];
  const m00 = ex[0], m11 = ey[1], m22 = ez[2], t = m00 + m11 + m22;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return { w: s / 4, x: (ey[2] - ez[1]) / s, y: (ez[0] - ex[2]) / s, z: (ex[1] - ey[0]) / s }; }
  if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return { w: (ey[2] - ez[1]) / s, x: s / 4, y: (ey[0] + ex[1]) / s, z: (ez[0] + ex[2]) / s }; }
  if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return { w: (ez[0] - ex[2]) / s, x: (ey[0] + ex[1]) / s, y: s / 4, z: (ez[1] + ey[2]) / s }; }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2; return { w: (ex[1] - ey[0]) / s, x: (ez[0] + ex[2]) / s, y: (ez[1] + ey[2]) / s, z: s / 4 };
}

const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// A single-storey modern house, 7.2 m by 4.8 m, standing at `at` (the middle of its plan, at ground level). Every piece is a catalogue part:
//   ground     two concrete floor slabs
//   walls      140 mm wall panels 2.4 m tall, white render with a dark timber-clad corner, timber showing inside;
//              short panels laid across as sills under the windows and lintels over every opening
//   openings   a front door with a sidelight, a 2.4 m sliding glass door, three windows
//   roof       a pitched roof of tiled panels meeting at a ridge, on a gable panel at each end; ridge tiles, gutters, downpipes, two solar panels
//   terrace    a free-standing softwood deck in front of the sliding door (boards on joists at 575 mm centres), and a paving-flag step at the front door
// Nothing is glued by this list: the lab fixes the pieces together with Attach, the way a user would.
export function house(at: [number, number, number]): Placed[] {
  const S = 0.2, T = 0.14, H = 2.4, W = 7.2, D = 4.8, R = 0.16, up = [0, 1, 0];
  const parts: Placed[] = [];
  const p = (x: number, y: number, z: number): [number, number, number] => [at[0] + x, at[1] + y, at[2] + z];
  type Wall = { n: number[]; at(s: number): [number, number] };      // outward normal, and where a distance s along the wall is on plan
  const front: Wall = { n: [0, 0, 1], at: (s) => [-W / 2 + s, D / 2 - T / 2] }, back: Wall = { n: [0, 0, -1], at: (s) => [-W / 2 + s, -D / 2 + T / 2] };
  const left: Wall = { n: [-1, 0, 0], at: (s) => [-W / 2 + T / 2, -D / 2 + T + s] }, right: Wall = { n: [1, 0, 0], at: (s) => [W / 2 - T / 2, -D / 2 + T + s] };
  // a panel stood on end, s0..s1 along the wall
  const panel = (w: Wall, kind: string, s0: number, s1: number) => { const [x, z] = w.at((s0 + s1) / 2); parts.push({ kind, L: H, scale: [1, 1, (s1 - s0) / 1.2], pos: p(x, S + H / 2, z), quat: basis(up, w.n) }); };
  // a panel laid across (a sill or a lintel), from height y0 to y1
  const across = (w: Wall, kind: string, s0: number, s1: number, y0: number, y1: number) => { const [x, z] = w.at((s0 + s1) / 2); parts.push({ kind, L: s1 - s0, scale: [1, 1, (y1 - y0) / 1.2], pos: p(x, S + (y0 + y1) / 2, z), quat: basis(cross(up, w.n), w.n) }); };
  const unit = (w: Wall, kind: string, s0: number, s1: number, y0: number, size: [number, number, number]) => { const [x, z] = w.at((s0 + s1) / 2); parts.push({ kind, scale: [(s1 - s0) / size[0], 1, 1], pos: p(x, S + y0 + size[1] / 2, z), quat: basis(cross(up, w.n), up) }); };
  const windowBay = (w: Wall, kind: string, s0: number) => { across(w, kind, s0, s0 + 1.2, 0, 0.9); unit(w, 'window', s0, s0 + 1.2, 0.9, [1.2, 1.2, 0.12]); across(w, kind, s0, s0 + 1.2, 2.1, H); };

  for (const x of [-2, 2]) parts.push({ founded: true, kind: 'floor_slab', scale: [1, 1, 2], pos: p(x, S / 2, 0), quat: basis([1, 0, 0], up) });
  // front: clad corner, door, sliding door, render, window
  panel(front, 'wall_clad', 0, 1.2);
  unit(front, 'door', 1.2, 2.4, 0, [1.2, 2.1, 0.12]); across(front, 'wall_clad', 1.2, 2.4, 2.1, H);
  unit(front, 'slider', 2.4, 4.8, 0, [2.4, 2.1, 0.14]); across(front, 'wall_render', 2.4, 4.8, 2.1, H);
  panel(front, 'wall_render', 4.8, 6.0); windowBay(front, 'wall_render', 6.0);
  // back
  panel(back, 'wall_render', 0, 2.4); windowBay(back, 'wall_render', 2.4); panel(back, 'wall_render', 3.6, 6.0); panel(back, 'wall_render', 6.0, 7.2);
  // sides fit between the front and back walls
  const side = D - 2 * T;
  panel(left, 'wall_clad', 0, side / 2); panel(left, 'wall_clad', side / 2, side);
  panel(right, 'wall_render', 0, (side - 1.2) / 2); windowBay(right, 'wall_render', (side - 1.2) / 2); panel(right, 'wall_render', (side + 1.2) / 2, side);
  // pitched roof at 24 degrees. The underside of each slope passes through the outer top edge of its wall and they meet over the middle.
  const pitch = 24 * Math.PI / 180, c = Math.cos(pitch), sn = Math.sin(pitch), rise = D / 2 * Math.tan(pitch), over = 0.45, len = (D / 2 + over) / c, top = S + H;
  for (const x of [-W / 2 + T / 2, W / 2 - T / 2]) parts.push({ kind: 'gable', scale: [1, rise / 1.2, 1], pos: p(x, top + rise / 3, 0), quat: basis([1, 0, 0], up) });
  const rw = (W + 0.5) / 4;
  for (const sg of [1, -1]) {
    const n = [0, c, sg * sn], down = [0, -sn, sg * c], mid = (D / 2 + over) / 2;                      // slope normal, and the way down the slope
    const centre = (off: number): [number, number, number] => [0, top + rise - mid * Math.tan(pitch) + n[1] * off, sg * mid + n[2] * off];
    for (let i = 0; i < 4; i++) { const q = centre(R / 2 + 0.002); parts.push({ kind: 'roof_tiles', L: len, scale: [1, 1, rw / 1.2], pos: p(-W / 2 - 0.25 + rw * (i + 0.5), q[1], q[2]), quat: basis(down, n) }); }
    // gutter under the eaves edge
    parts.push({ kind: 'gutter', L: W + 0.5, pos: p(0, top - over * Math.tan(pitch) - 0.02, sg * (D / 2 + over + 0.05)), quat: basis([1, 0, 0], up) });
    // solar panels on the sunny slope
    if (sg > 0) for (const x of [1.0, 2.8]) { const q = centre(R + 0.035 / 2 + 0.006); parts.push({ kind: 'solar', pos: p(x, q[1] + 0.12 * sn, q[2] - 0.12 * c), quat: basis([1, 0, 0], n) }); }
  }
  for (const x of [-(W + 0.5) / 4, (W + 0.5) / 4]) parts.push({ kind: 'ridge', L: (W + 0.5) / 2, pos: p(x, top + rise + R / c - 0.045, 0), quat: basis([1, 0, 0], up) });
  // downpipes at the two back corners
  for (const x of [-W / 2 + 0.3, W / 2 - 0.3]) parts.push({ kind: 'downpipe', L: H, pos: p(x, S + H / 2, -D / 2 - 0.036), quat: basis(up, [0, 0, -1]) });
  // terrace in front of the sliding door: free-standing, seven joists on edge at 575 mm centres, eleven deck boards across them
  const dx0 = -1.3, dx1 = 2.3, dz = D / 2 + 0.3 + 0.02, nj = 7;
  for (let i = 0; i < nj; i++) parts.push({ founded: true, kind: 'joist', L: 1.74, pos: p(dx0 + 0.075 + (dx1 - dx0 - 0.15) * i / (nj - 1), 0.1, dz + 0.87), quat: basis([0, 0, 1], up) });
  for (let i = 0; i < 11; i++) parts.push({ kind: 'decking', L: dx1 - dx0, pos: p((dx0 + dx1) / 2, 0.2 + 0.0145, dz + 0.085 + i * 0.157), quat: basis([1, 0, 0], up) });
  // a step at the front door
  parts.push({ kind: 'flag', scale: [1, 2, 1], pos: p(-1.8, 0.05, D / 2 + 0.3 + 0.46), quat: basis([0, 0, 1], up) });
  return parts;
}

// A modern single-storey house, 9.6 m by 5.4 m. One palette throughout: white render, a dark timber-clad entrance bay, charcoal frames,
// a clay pantile roof. Every piece is a catalogue part and a separate body:
//   roof       four deck panels carry thirty-two courses of clay pantiles (each its own part, fixed to the deck), clay ridge tiles on top
//   outside    painted fascias and bargeboards, a brick plinth, a brick chimney stack; a boarded porch along the whole front with a railing, lantern posts and a step up to the door,
//              a bench with its back to the wall, planters, a mat, wall lights; behind the house the downpipes and a heat pump
//   inside     a sofa and table by the glass doors, a dining table and chairs
export function modern(at: [number, number, number]): Placed[] {
  const S = 0.2, T = 0.14, H = 2.4, W = 9.6, D = 5.4, R = 0.16, up = [0, 1, 0], X = [1, 0, 0];
  const parts: Placed[] = [];
  const p = (x: number, y: number, z: number): [number, number, number] => [at[0] + x, at[1] + y, at[2] + z];
  type Wall = { n: number[]; at(s: number): [number, number] };
  const front: Wall = { n: [0, 0, 1], at: (s) => [-W / 2 + s, D / 2 - T / 2] }, back: Wall = { n: [0, 0, -1], at: (s) => [-W / 2 + s, -D / 2 + T / 2] };
  const left: Wall = { n: [-1, 0, 0], at: (s) => [-W / 2 + T / 2, -D / 2 + T + s] }, right: Wall = { n: [1, 0, 0], at: (s) => [W / 2 - T / 2, -D / 2 + T + s] };
  const panel = (w: Wall, kind: string, s0: number, s1: number) => { const [x, z] = w.at((s0 + s1) / 2); parts.push({ kind, L: H, scale: [1, 1, (s1 - s0) / 1.2], pos: p(x, S + H / 2, z), quat: basis(up, w.n) }); };
  const across = (w: Wall, kind: string, s0: number, s1: number, y0: number, y1: number) => { const [x, z] = w.at((s0 + s1) / 2); parts.push({ kind, L: s1 - s0, scale: [1, 1, (y1 - y0) / 1.2], pos: p(x, S + (y0 + y1) / 2, z), quat: basis(cross(up, w.n), w.n) }); };
  const unit = (w: Wall, kind: string, s0: number, s1: number, y0: number, size: [number, number, number]) => { const [x, z] = w.at((s0 + s1) / 2); parts.push({ kind, scale: [(s1 - s0) / size[0], 1, 1], pos: p(x, S + y0 + size[1] / 2, z), quat: basis(cross(up, w.n), up) }); };
  const windowBay = (w: Wall, kind: string, s0: number) => { across(w, kind, s0, s0 + 1.2, 0, 0.9); unit(w, 'window', s0, s0 + 1.2, 0.9, [1.2, 1.2, 0.12]); across(w, kind, s0, s0 + 1.2, 2.1, H); };
  // a fitting or a piece of furniture standing at (x, z) with its foot at height y, facing the way `face` points
  const thing = (kind: string, size: [number, number, number], x: number, y: number, z: number, face = [0, 0, 1], scale?: [number, number, number], founded = false) =>
    parts.push({ kind, scale, founded, pos: p(x, y + size[1] * (scale ? scale[1] : 1) / 2, z), quat: basis(cross(up, face), up), loose: /sofa|table|chair|bench|planter|potted|doormat|floor_lamp/.test(kind) });

  for (const x of [-W / 4, W / 4]) parts.push({ founded: true, kind: 'floor_slab', scale: [W / 2 / 4.0, 1, D / 2.7], pos: p(x, S / 2, 0), quat: basis(X, up) });
  // front: render, a window, the clad entrance bay with the door in it, the glass doors
  panel(front, 'wall_render', 0, 1.2); windowBay(front, 'wall_render', 1.2); panel(front, 'wall_render', 2.4, 3.6);
  panel(front, 'wall_clad', 3.6, 4.2); unit(front, 'door', 4.2, 5.4, 0, [1.2, 2.1, 0.12]); across(front, 'wall_clad', 4.2, 5.4, 2.1, H); panel(front, 'wall_clad', 5.4, 6.0);
  unit(front, 'slider', 6.0, 8.4, 0, [2.4, 2.1, 0.14]); across(front, 'wall_render', 6.0, 8.4, 2.1, H); panel(front, 'wall_render', 8.4, 9.6);
  panel(back, 'wall_render', 0, 2.4); windowBay(back, 'wall_render', 2.4); panel(back, 'wall_render', 3.6, 6.0); windowBay(back, 'wall_render', 6.0); panel(back, 'wall_render', 7.2, 9.6);
  const side = D - 2 * T;
  panel(left, 'wall_render', 0, side / 2); panel(left, 'wall_render', side / 2, side);
  panel(right, 'wall_render', 0, (side - 1.2) / 2); windowBay(right, 'wall_render', (side - 1.2) / 2); panel(right, 'wall_render', (side + 1.2) / 2, side);
  // roof at 32 degrees: deck panels, then the tiles on them
  const pitch = 32 * Math.PI / 180, c = Math.cos(pitch), sn = Math.sin(pitch), rise = D / 2 * Math.tan(pitch), over = 0.45, len = (D / 2 + over) / c, top = S + H;
  for (const x of [-W / 2 + T / 2, W / 2 - T / 2]) parts.push({ kind: 'gable', scale: [1, rise / 1.2, D / 4.8], pos: p(x, top + rise / 3, 0), quat: basis(X, up) });
  const foot = -0.0261, cols = 8;          // (how far the underside of a course of pantiles is below its own middle)
  const rows = 2, fx = W / 2 - 0.003, vx = (W + 0.5) / 2, tw = 2 * fx / cols, run = len / rows, stackX = -W / 2 - 0.288, stackZ = -0.9;
  for (const sg of [1, -1]) {
    const n = [0, c, sg * sn], down = [0, -sn, sg * c], mid = (D / 2 + over) / 2;
    const on = (off: number, along = 0): [number, number, number] => [0, top + rise - mid * Math.tan(pitch) + n[1] * off + down[1] * along, sg * mid + n[2] * off + down[2] * along];
    // a length of roof from a to b down the slope: the deck, a patch of tiles, the half-round tiles along a verge
    const strip = (kind: string, off: number, x: number, a: number, b: number, scale?: [number, number, number]) => { const q = on(off, (a + b - len) / 2); parts.push({ kind, L: b - a, scale, pos: p(x, q[1], q[2]), quat: basis(down, n) }); };
    const deck = (x0: number, x1: number, a: number, b: number) => strip('roof_panel', R / 2 + 0.002, (x0 + x1) / 2, a, b, [1, 1, (x1 - x0) / 1.2]), verge = (e: number, a: number, b: number) => { const m = Math.max(1, Math.round((b - a) / 1.9)); for (let i = 0; i < m; i++) strip('ridge_clay', R + 0.0555, e * (W / 2 + 0.124), a + (b - a) * i / m + 0.002, a + (b - a) * (i + 1) / m - 0.002); };
    const above = (-stackZ - 0.281 - 0.14) / c, below = (-stackZ + 0.281) / c;
    if (sg > 0) { deck(-vx, 0, 0, len); verge(-1, 0, len); }
    else { deck(-W / 2 + 0.001, 0, 0, len); for (const [a, b] of [[0, above], [below, len]]) { deck(-vx, -W / 2, a, b); verge(-1, a, b); } }      // (the chimney stands in the overhang: the roof is let in round it)
    deck(0, vx, 0, len); verge(1, 0, len);
    for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) strip('pantiles', R + 0.005 - foot, -fx + tw * (i + 0.5), r * run, (r + 1) * run - 0.004, [1, 1, (tw - 0.004) / 1.2]);
    for (const x of [-1, 1]) parts.push({ kind: 'gutter', L: (W + 0.5) / 2 - 0.004, pos: p(x * (W + 0.5) / 4, top - over * Math.tan(pitch) - 0.032, sg * (D / 2 + over + 0.0925)), quat: basis(X, up) });
    // the raw edges of the deck are boarded in: a fascia along the eaves for the gutter to hang on, bargeboards up the verges
    for (const x of [-1, 1]) { const q = on(0.050, len / 2 + 0.0152); parts.push({ kind: 'barge', L: (W + 0.5) / 2 - 0.002, pos: p(x * (W + 0.5) / 4, q[1], q[2]), quat: basis(X, n) }); }
    for (const x of [-1, 1]) for (const [a, b] of sg < 0 && x < 0 ? [[0.015, above], [below + 0.006, len + 0.030]] : [[0.015, len + 0.030]]) strip('barge', 0.092, x * (vx + 0.0152), a, b);
    if (sg > 0) for (const x of [-3.3, -1.5]) { const q = on(R + 0.075 + 0.035 / 2, -0.2); parts.push({ kind: 'solar', pos: p(x, q[1], q[2]), quat: basis(X, n) }); }
  }
  for (let i = 0; i < 4; i++) parts.push({ kind: 'ridge_clay', L: (W + 0.5) / 4 - 0.004, pos: p(-(W + 0.5) / 2 + (W + 0.5) / 4 * (i + 0.5), top + rise + R / c + 0.0335, 0), quat: basis(X, up) });
  for (const x of [-1, 1]) thing('gable_apex', [0.62, 0.46, 0.05], x * ((W + 0.5) / 2 + 0.0295 + 0.0255), top + rise + 0.222 - 0.46, 0, [x, 0, 0]);
  // from the gutter behind the house down to the ground
  for (const x of [-W / 2 + 0.3, W / 2 - 0.3]) { thing('swan_neck', [0.079, 0.6, 0.583], x, 1.662, -D / 2 - 0.036 - 0.252, [0, 0, -1]); parts.push({ kind: 'downpipe', L: 1.366, pos: p(x, 0.294 + 0.683, -D / 2 - 0.036), quat: basis(up, [0, 0, -1]) }); }
  // brick from the ground to just over the floor, under a sloping cap, on the three sides without a porch (the chimney stands in one of them)
  const Z = [0, 0, 1], skirt = (along: number[], L: number, x: number, z: number) => parts.push({ founded: true, kind: 'plinth', L: L - 0.002, pos: p(x, 0.1424, z), quat: basis(along, up) }), px = W / 2 + 0.0253, pz = D / 2 + 0.0253, chim = [stackZ - 0.279, stackZ + 0.279];
  skirt(Z, chim[0] + D / 2, -px, (chim[0] - D / 2) / 2); skirt(Z, D / 2 - chim[1], -px, (chim[1] + D / 2) / 2); for (const s of [-1, 1]) skirt([0, 0, -1], D / 2, px, s * D / 4);
  for (const i of [-1, 0, 1]) skirt([-1, 0, 0], (W + 0.12) / 3, i * (W + 0.12) / 3, -pz);
  // a brick chimney on the gable
  for (let i = 0; i < 3; i++) thing('stack', [0.552, 1.2, 0.552], stackX, 1.2 * i, stackZ, [-1, 0, 0], undefined, i === 0); thing('chimney', [0.64, 1.505, 0.64], stackX, 3.6, stackZ, [-1, 0, 0]);
  for (const x of [-0.9, 0.9]) thing('wall_light', [0.11, 0.242, 0.143], x, S + 1.65, D / 2 + 0.0715);
  thing('heat_pump', [1.06, 0.89, 0.44], 3.2, 0, -D / 2 - 0.32, [0, 0, -1], undefined, true);
  // the porch, 9.6 by 1.9 m: four lengths of floor level with the sill, a railing round it that opens in front of the door, one step down
  const dz = D / 2 + 0.003, fz = dz + 1.848, PX = 4.731; for (let i = 0; i < 4; i++) thing('porch_deck', [2.4, 0.2, 1.92], -3.603 + 2.402 * i, 0, dz + 0.96, Z, undefined, true); thing('porch_step', [1.8, 0.1, 0.36], 0, 0, dz + 1.92 + 0.182, Z, undefined, true);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) thing('porch_post', [0.114, 1.1, 0.114], s * (PX - 1.892 * i), S + 0.001, fz);
    for (let i = 0; i < 2; i++) thing('porch_rail', [1.8, 0.92, 0.092], s * (PX - 0.946 - 1.892 * i), S + 0.001, fz); thing('porch_rail', [1.8, 0.92, 0.092], s * PX, S + 0.001, dz + 0.901, [s, 0, 0]);
  }
  thing('doormat', [0.8, 0.022, 0.48], 0, S + 0.001, dz + 0.32); thing('bench', [1.5, 0.885, 0.564], -3.0, S + 0.001, dz + 0.31); for (const x of [-1.62, 4.2]) thing('planter', [0.83, 0.942, 0.456], x, S + 0.001, dz + 0.26);
  // inside
  thing('sofa', [2.1, 0.78, 0.9], 2.4, S, -0.6);
  thing('coffee_table', [1.1, 0.468, 0.6], 2.4, S, 0.8);
  thing('floor_lamp', [0.4, 1.57, 0.4], 3.95, S, -0.95); thing('floor_lamp', [0.4, 1.57, 0.4], -3.95, S, -1.5);
  thing('dining_table', [1.8, 0.832, 0.9], -2.4, S, 0.3);
  for (const z of [-0.55, 1.15]) thing('dining_chair', [0.43, 0.903, 0.475], -2.4, S, z, [0, 0, z < 0 ? 1 : -1]);
  return parts;
}

// What the Prebuilt tab offers.
export const PREBUILT = {
  house: { label: 'Modern house', note: '9.6 × 5.4 m · clay tile roof · deck · furnished', icon: 'M5 22 22 9l17 13M9 20v15h26V20M18 35v-9h8v9', build: modern },
  tower: { label: 'Glass tower', note: 'Ten storeys, 43 m · concrete shaft, steel frame, glass', icon: 'M22 3v6M12 38V15l4-1V9h12v5l4 1v23M8 38h28M16 19h12M16 24h12M16 29h12M20 38v-5h4v5', build: tower },
} satisfies Record<string, { label: string; note: string; icon: string; build(at: [number, number, number]): Placed[] }>;
export type PrebuiltKind = keyof typeof PREBUILT;
