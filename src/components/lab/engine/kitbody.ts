// Fittings and furniture for the physics: a handful of named pieces, each one or more convex bodies of its own material and weight, held together by joints
// that can be pulled or sheared apart. The tables come out of the modelling (tools/lab/kit); here they become the cells and bonds that fracture.ts works with.
//
// Nothing here knows about the physics library or the page.
import { CRACK, bond, cellOf, extent, type Bond, type Cell } from './fracture.ts';
import { box, cut, type Solid } from './solid.ts';
import { cross, len, unit, type Vec3 } from './math.ts';
import type { KitSpec } from './pieces.ts';

// Joints are put to the breaking code as patches of one common stuff, as big a share of it as they are strong: this is what a full patch would hold, Pa
export const JOINT = { ft: 10e6, fv: 10e6, fc: 1e13 };
// A thing made bigger or smaller keeps the thickness of its legs and frames: along every way only the stretches between them grow
export function stretch(spec: { dims: number[]; rigid?: [number, number][][] }, axis: number, to: number): (x: number) => number {
  const D = spec.dims[axis], k = to / D, keep = spec.rigid?.[axis] ?? []; if (Math.abs(k - 1) < 1e-6) return (x) => x; if (!keep.length) return (x) => x * k;
  const at: number[] = [-D / 2]; for (const [a, b] of [...keep].sort((p, q) => p[0] - q[0])) at.push(Math.max(-D / 2, a), Math.min(D / 2, b)); at.push(D / 2); let hard = 0; for (let i = 1; i + 1 < at.length; i += 2) hard += at[i + 1] - at[i];
  const soft = Math.max(1e-6, D - hard), s = Math.max(0.02, (to - hard) / soft), h = to < hard ? to / D : 1, out: number[] = [-to / 2]; for (let i = 0; i + 1 < at.length; i++) out.push(out[i] + (at[i + 1] - at[i]) * (i % 2 ? h : s)); const over = to / 2 / out[out.length - 1];
  return (x) => { let i = 0; while (i + 2 < at.length && x > at[i + 1]) i++; const w = at[i + 1] - at[i]; return (out[i] + (w > 1e-9 ? (x - at[i]) / w : 0) * (out[i + 1] - out[i])) * over; };
}
export interface KitBody { spec: KitSpec; dims: Vec3; mass: number; cells: Cell[]; bonds: Bond[]; I: number[]; c: Vec3; zones: { piece: number; part: number }[] }
let tag = 5e8;                                               // numbers for cuts inside pieces, clear of those handed out while things break
export function kitBody(spec: KitSpec, dims: Vec3, strength: (key: string) => number): KitBody {
  const to = [0, 1, 2].map((a) => stretch(spec, a, dims[a])), grow = dims[0] * dims[1] * dims[2] / (spec.dims[0] * spec.dims[1] * spec.dims[2]), k = spec.rigid ? Math.pow(grow, 0.7) : grow, cells: Cell[] = [], bonds: Bond[] = [], of: number[][] = [], zones: { piece: number; part: number }[] = [];
  spec.pieces.forEach((p, i) => {
    const solids = p.h.map(([v, f]): Solid => { const pts: Vec3[] = []; for (let j = 0; j < v.length; j += 3) pts.push([to[0](v[j]), to[1](v[j + 1]), to[2](v[j + 2])]); return { v: pts, f, tag: f.map((_, j) => j % 90) }; }), lo: Vec3 = [9e9, 9e9, 9e9], hi: Vec3 = [-9e9, -9e9, -9e9];
    for (const s of solids) { const e = extent(s); for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], e.lo[a]); hi[a] = Math.max(hi[a], e.hi[a]); } } const e: Vec3 = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], long = e[0] >= e[1] && e[0] >= e[2] ? 0 : e[1] >= e[2] ? 1 : 2, first = cells.length, list: number[] = [], seams = Array.from({ length: p.split + 1 }, () => ++tag);
    for (let s = 0; s < p.split; s++) {
      const cutAt = (q: number) => lo[long] + e[long] * (q > 0 && q < p.split ? q + 0.0131 : q) / p.split, a = cutAt(s), b = cutAt(s + 1), h: Vec3 = [e[0] / 2 + 1e-3, e[1] / 2 + 1e-3, e[2] / 2 + 1e-3], c: Vec3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]; if (p.split > 1) { h[long] = (b - a) / 2 + (s === 0 || s === p.split - 1 ? 5e-4 : 0); c[long] = (a + b) / 2 + (s === 0 ? -5e-4 : s === p.split - 1 ? 5e-4 : 0); }
      const zone = box(h, c), up: Vec3 = [0, 0, 0], dn: Vec3 = [0, 0, 0]; up[long] = 1; dn[long] = -1; if (s < p.split - 1) zone.tag[2 * long] = seams[s + 1]; if (s > 0) zone.tag[2 * long + 1] = seams[s]; let prev = -1; const z = zones.length; zones.push({ piece: i, part: s });
      for (const base of solids) {
        let q: Solid | null = base; if (s < p.split - 1) q = cut(q, up, b, seams[s + 1]); if (q && s > 0) q = cut(q, dn, -a, seams[s]); if (!q) continue; const cell = cellOf(q, zone); if (!(cell.vol > 1e-10)) continue; cell.mat = p.k; cell.piece = z; const n = cells.push(cell) - 1; list.push(n);
        // the bodies of one piece never part from each other
        if (prev >= 0) { const d: Vec3 = [cell.c[0] - cells[prev].c[0], cell.c[1] - cells[prev].c[1], cell.c[2] - cells[prev].c[2]], m: Vec3 = [(cell.c[0] + cells[prev].c[0]) / 2, (cell.c[1] + cells[prev].c[1]) / 2, (cell.c[2] + cells[prev].c[2]) / 2]; bonds.push({ a: prev, b: n, A: 1e-2, c: m, n: len(d) > 1e-6 ? unit(d) : [1, 0, 0], S: [1e-5, 1e-5, 1e-5, 0, 0, 0], pts: [m], k: 50, k0: 50, tag: 0, fast: true }); } prev = n;
      }
    }
    if (p.split > 1) { const mine = cells.slice(first), str = strength(p.k) / JOINT.ft; for (const b of bond(mine, () => str)) if (b.tag >= CRACK && mine[b.a].piece !== mine[b.b].piece) bonds.push({ ...b, a: b.a + first, b: b.b + first }); }
    let V = 0; for (const n of list) V += cells[n].vol; for (const n of list) cells[n].rho = p.m * k / V; of.push(list);
  });
  const far = (c: Cell, P: Vec3) => { let d = -1e9; for (const f of c.s.f) { const a = c.s.v[f[0]], b = c.s.v[f[1]], e = c.s.v[f[2]], n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [e[0] - b[0], e[1] - b[1], e[2] - b[2]]), l = len(n); if (l > 1e-12) d = Math.max(d, ((P[0] - a[0]) * n[0] + (P[1] - a[1]) * n[1] + (P[2] - a[2]) * n[2]) / l); } return d; };
  // A joint that runs along two pieces holds every part of them it runs past: a tread that has been split across lies on the one below with both its halves.
  for (const [a, b, p, n, t0, l0, w, T0, V0] of spec.joints) {
    if (!of[a].length || !of[b].length) continue; const P0: Vec3 = [to[0](p[0]), to[1](p[1]), to[2](p[2])], nn = unit(n as Vec3), t = t0 as Vec3, s = cross(nn, t), near = (i: number, P: Vec3) => of[i].reduce((x, y) => (far(cells[y], P) < far(cells[x], P) ? y : x), of[i][0]);
    const many = (spec.pieces[a].split > 1 || spec.pieces[b].split > 1) && l0 > 0.12 ? 7 : 1, runs: { x: number; y: number; from: number; to: number }[] = [];
    for (let k = 0; k < many; k++) { const u = many > 1 ? (k + 0.5) / many - 0.5 : 0, Q: Vec3 = [P0[0] + t[0] * u * l0, P0[1] + t[1] * u * l0, P0[2] + t[2] * u * l0], x = near(a, Q), y = near(b, Q), last = runs[runs.length - 1]; if (last && cells[last.x].piece === cells[x].piece && cells[last.y].piece === cells[y].piece) last.to = k + 1; else runs.push({ x, y, from: k, to: k + 1 }); }
    for (const r of runs) {
      const share = (r.to - r.from) / many, l = l0 * share, u0 = many > 1 ? (r.from + r.to) / 2 / many - 0.5 : 0, P: Vec3 = [P0[0] + t[0] * u0 * l0, P0[1] + t[1] * u0 * l0, P0[2] + t[2] * u0 * l0], T = T0 * share, V = V0 * share, A = l * w, str = (T + V) / 2 / (A * JOINT.ft);
      const at = (u: number, v: number): Vec3 => [P[0] + t[0] * u * l + s[0] * v * w, P[1] + t[1] * u * l + s[1] * v * w, P[2] + t[2] * u * l + s[2] * v * w], S = (i: number, j: number) => A * (l * l * t[i] * t[j] + w * w * s[i] * s[j]) / 12;
      bonds.push({ a: r.x, b: r.y, A, c: P, n: nn, S: [S(0, 0), S(1, 1), S(2, 2), S(0, 1), S(1, 2), S(2, 0)], pts: [at(-.5, -.5), at(.5, -.5), at(.5, .5), at(-.5, .5)], k: str, k0: str, tag: ++tag, fast: false, joint: true, pull: T, shear: V });
    }
  }
  // what it weighs, where its middle is and how it turns
  let mass = 0; const c: Vec3 = [0, 0, 0]; for (const q of cells) { const m = q.vol * q.rho!; mass += m; for (let i = 0; i < 3; i++) c[i] += m * q.c[i]; } for (let i = 0; i < 3; i++) c[i] /= mass;
  const I = [0, 0, 0, 0, 0, 0, 0, 0, 0]; for (const q of cells) { const d: Vec3 = [q.c[0] - c[0], q.c[1] - c[1], q.c[2] - c[2]], d2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) I[3 * i + j] += q.rho! * (q.I[3 * i + j] + q.vol * ((i === j ? d2 : 0) - d[i] * d[j])); }
  return { spec, dims, mass, cells, bonds, I, c, zones };
}
