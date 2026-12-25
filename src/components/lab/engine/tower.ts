// The big building: a tower of ten storeys, put together the way they are. A concrete shaft for the lifts and stairs holds it up against the wind; steel columns and beams carry floors of
// precast planks; aluminium and glass hangs on the edge of every floor. The two top storeys step back behind a terrace, and on the roof stand the cooling plant behind its louvres, solar
// panels and a mast. All of it is ordinary catalogue parts (see works.ts), so all of it can come apart.
import type { Placed } from './prebuilt.ts';
import type { Coat } from './coat.ts';
import { BACK, LEFT, S, UP, Works, X, Z, type Side, type V3 } from './works.ts';

const c = (k: Coat['k'], v: number, g = 0.3, w = 0): Coat => ({ k, c: v, g, w });
const N = 10, LOW = 8, B = 0.152, OUT = 0.107;      // storeys; how many of them have the full plan; how thick the skin is; how far in front of the edge of a floor its middle hangs
interface Plan { x0: number; x1: number; z0: number; z1: number }

export function tower(at: [number, number, number]): Placed[] {
  const w = new Works(at), H = (i: number) => (i ? 3.6 : 4.2), Y = (i: number) => S + (i ? 4.2 + 3.6 * (i - 1) : 0), full: Plan = { x0: -6, x1: 6, z0: -4.5, z1: 4.5 }, small: Plan = { x0: -6, x1: 3, z0: -4.5, z1: 1.5 }, plan = (i: number) => (i < LOW ? full : small);
  const bronze = c('powder', 0x3a332c, 0.35), steel = c('powder', 0xe9e7e1), stone = c('masonry', 0xcfc6b6, 0.1, 0.1), metal = { bronze_metal: bronze }, fascia = { coats: { face: c('paint', 0x3a332c, 0.35) } };
  w.slab(full.x0 - 0.36, full.x1 + 0.36, full.z0 - 0.36, full.z1 + 0.36, 0, S, 0.009);
  // the shaft: concrete from floor to floor
  const C = { x0: -3, x1: 0, z0: -4.05, z1: -1.65 };
  for (let i = 0; i < N; i++) {
    const p = plan(i), y = Y(i), h = H(i), roof = i === N - 1, step = i === LOW - 1, o = roof || step ? B : 0, xs = i < LOW ? [-5.84, -1.5, 2.84, 5.84] : [-5.84, -1.5, 2.84], zs = i < LOW ? [-4.34, 1.34, 4.34] : [-4.34, 1.34], col = i < 3 ? 1.35 : i < 6 ? 1.2 : 1;
    w.storey(xs, zs, p.x0 - (roof ? B : 0), p.x1 + o, p.z0 - (roof ? B : 0), p.z1 + o, y, h, { steel, col, plank: 2.4, deep: 0.3, span: [p.x0, p.x1] });
    // the skin: every unit hangs on the edge of its own floor and is held at its head by the edge of the next, which may move up and down past it; it stands where the floor goes on outside (the street, the terrace)
    for (const f of ['front', 'back', 'left', 'right'] as Side[]) {
      const along = f === 'front' || f === 'back', a = along ? p.x0 : p.z0, n = Math.round(((along ? p.x1 : p.z1) - a) / 3), hung = i > 0 && !(i === LOW && (f === 'front' || f === 'right')), under = roof || (step && (f === 'front' || f === 'right')), foot = hung ? y - 0.119 : y, tall = y + h - (under ? 0.2005 : 0.126) - foot, face: V3 = f === 'front' ? Z : f === 'back' ? BACK : f === 'left' ? LEFT : X;
      for (let j = 0; j < n; j++) {
        const s = a + 3 * (j + 0.5), door = i === 0 && f === 'front' && j === 2, out = door ? 0.152 : OUT, x = f === 'left' ? p.x0 - out : f === 'right' ? p.x1 + out : s, z = f === 'front' ? p.z1 + out : f === 'back' ? p.z0 - out : s;
        w.stand(door ? 'lobby_doors' : 'curtain_bay', x, foot, z, face, { coats: metal, scale: [0.9973, tall / 3.6, 1] });
      }
    }
    // posts at the corners, each fixed to its own floor only
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const hung = i > 0 && !(i === LOW && (a > 0 || b > 0)), foot = hung ? y - 0.2 : y, L = y + h - 0.21 - foot, x = a < 0 ? p.x0 - B / 2 : p.x1 + B / 2, z = b < 0 ? p.z0 - B / 2 : p.z1 + B / 2;
      w.bar('shs', [x, foot + 0.001, z], [x, foot + L, z], Z, { scale: [1, (B - 0.001) / 0.1, (B - 0.001) / 0.1], coats: { face: bronze } });
    }
    const t = h - 0.202, th = i ? 1 : 1.5, e = 0.101 + 0.1 * th, wall = (x0: number, z0: number, x1: number, z1: number, n: V3) => { const L = Math.hypot(x1 - x0, z1 - z0); w.put('core_wall', [(x0 + x1) / 2, y + t / 2, (z0 + z1) / 2], UP, n, { L: t, scale: [1, th, L / 1.2] }); };      // (thicker at the foot, round the door)
    wall(C.x0 + 0.1, C.z0, C.x0 + 0.1, C.z1, LEFT); wall(C.x1 - 0.1, C.z0, C.x1 - 0.1, C.z1, X); wall(C.x0 + e, C.z0 + 0.1, C.x1 - e, C.z0 + 0.1, BACK);
    if (i) wall(C.x0 + e, C.z1 - 0.1, C.x1 - e, C.z1 - 0.1, Z);
    else { const m = C.x1 - e - 0.4195; wall(C.x0 + e, C.z1 - 0.1, m - 0.42, C.z1 - 0.1, Z);      // (the door is hard against the side wall, which carries one end of what is over it)
      w.put('core_wall', [m, y + (2.06 + t) / 2, C.z1 - 0.1], UP, Z, { L: t - 2.06, scale: [1, th, 0.838 / 1.2] }); w.stand('inner_door', m, y + 0.004, C.z1 - 0.1, Z, { coats: { white: c('paint', 0x8b8f90, 0.4) } }); }
    const ly = y + h - 0.2 - 0.0765; for (const [x, z, d] of (i < LOW ? [[-3.7, 2.85, X], [0.7, 2.85, X], [4.35, -1.5, Z]] : [[-3.7, 0.1, X], [1.4, -1.5, Z]]) as [number, number, V3][]) w.stand('strip_light', x, ly, z, d === X ? Z : X);
  }
  // what is in it
  w.loose('sofa', -4.7, S, 2.2, X); w.loose('coffee_table', -3.5, S, 2.2, X); w.loose('sofa', -2.3, S, 2.2, LEFT); w.loose('island', 4.2, S, -2.6); w.loose('potted_tree', 5.2, S, 3.7); w.loose('potted_tree', -5.2, S, 3.7);
  for (const [i, x, z] of [[1, 4.67, -1.5], [1, -4.65, 2.85], [2, 4.67, -1.5], [3, -4.65, 2.85], [4, 4.67, -1.5], [6, -4.65, 2.85]] as const) w.loose('desk_bench', x, Y(i), z, X);      // (each on one plank)
  // the edge of the terrace and of the roof
  const rim = (y: number, a: [number, number], b: [number, number], n: V3) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.ceil(L / 5.2), d: V3 = [(b[0] - a[0]) / L, 0, (b[1] - a[1]) / L]; for (let q = 0; q < k; q++) { const s = L / k * (q + 0.5); w.put('barge', [a[0] + d[0] * s + n[0] * 0.0155, y - 0.09, a[1] + d[2] * s + n[2] * 0.0155], [n[2], 0, -n[0]], UP, { L: L / k - 0.002, ...fascia }); } };
  const yt = Y(LOW), yr = Y(N - 1) + 3.6, f1 = full.x1 + B, g1 = full.z1 + B, s0 = small.x0 - B, s1 = small.x1 + B, u0 = small.z0 - B, u1 = small.z1 + B;
  rim(yt, [full.x0, g1], [f1 + 0.0295, g1], Z); rim(yt, [f1, full.z0], [f1, g1 - 0.002], X); rim(yr, [s0 - 0.0295, u1], [s1 + 0.0295, u1], Z); rim(yr, [s0 - 0.0295, u0], [s1 + 0.0295, u0], BACK); rim(yr, [s0, u0 + 0.002], [s0, u1 - 0.002], LEFT); rim(yr, [s1, u0 + 0.002], [s1, u1 - 0.002], X);
  const rail = (a: [number, number], b: [number, number], n: V3) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(L / 1.9)), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; for (let q = 0; q < k; q++) { const s = L / k * (q + 0.5); w.stand('glass_rail', a[0] + d[0] * s, yt + 0.001, a[1] + d[1] * s, n, { scale: [(L / k - 0.018) / 1.5, 1, 1] }); } };
  rail([-5.9, 4.55], [5.98, 4.55], Z); rail([5.94, 4.48], [5.94, -4.32], X); rail([3.3, -4.42], [5.88, -4.42], BACK); rail([-5.83, 1.8], [-5.83, 4.48], LEFT);
  w.loose('patio_table', 4.5, yt, 2.9); w.loose('patio_chair', 3.45, yt, 2.9, X); w.loose('patio_chair', 5.55, yt, 2.9, LEFT); w.loose('planter', -4.6, yt, 2.3); w.loose('planter', -1.5, yt, 2.3); w.loose('potted_tree', 5.4, yt, -3.6); w.loose('potted_tree', 5.4, yt, -0.6);
  // up on the roof
  for (const x of [-4.3, -0.95]) w.loose('chiller', x, yr + 0.003, -3.0); for (let q = 0; q < 3; q++) w.stand('louvre_screen', -4.5 + 3.012 * q, yr + 0.003, -1.55, Z); w.stand('louvre_screen', 3.06, yr + 0.003, -3.14, X);
  for (const x of [-4.6, -2.5, -0.4]) w.put('solar', [x, yr + 0.022, 0.35], X, UP, {}); w.stand('mast', 1.9, yr + 0.001, -3.2, Z);
  // the pavement
  w.slab(full.x0 - 0.36, full.x1 + 0.36, full.z1 + 0.37, full.z1 + 3.0, 0, 0.06); const zp = full.z1 + 0.37; for (const x of [-4.4, -2.2, 5.0]) w.loose('potted_tree', x, 0.06, zp + 0.55); w.loose('bench', -3.3, 0.06, zp + 0.55); for (const x of [-5.9, 5.9]) w.stand('lamp_post', x, 0.061, zp + 2.2, Z); w.loose('bicycle', 6.0, 0.06, zp + 0.9, X); w.loose('bicycle', 5.55 + 1.0, 0.06, zp + 1.0, X); w.parts.pop(); void stone;
  return w.parts;
}
