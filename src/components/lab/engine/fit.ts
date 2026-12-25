// Where a bracket goes. A joint knows the patch in which two parts meet; along the edges of that patch they form a corner, or lie flush with one another, or cannot be got at. Rays find out
// which, and exactly how the two surfaces run there (a roof does not meet a wall at a right angle), and the hardware is set against them: an angle into the corner, a plate across the seam.
// Where neither edge is free it goes right through, and only its head shows.
import { add, cross, dot, len, qinv, qrot, scale, sub, unit, type Vec3 } from './math.ts';
import { coatsKey, type Coats } from './coat.ts';
import type { Fit, Link, Member, Part, Sim } from './sim.ts';
import type { Hard } from './mend.ts';

interface Model { corner: string; flush: string; through: string }
const MODEL: Record<Hard, Model> = {
  hook: { corner: 'fit_tie', flush: 'fit_strap', through: 'fit_cap' }, cap: { corner: 'fit_tie', flush: 'fit_strap', through: 'fit_cap' }, strap: { corner: 'fit_tie', flush: 'fit_strap', through: 'fit_cap' }, tie: { corner: 'fit_tie', flush: 'fit_strap', through: 'fit_cap' },
  angle: { corner: 'fit_angle', flush: 'fit_plate', through: 'fit_bolt' }, hold: { corner: 'fit_hold', flush: 'fit_plate', through: 'fit_bolt' }, plate: { corner: 'fit_angle', flush: 'fit_plate', through: 'fit_bolt' }, gusset: { corner: 'fit_cleat', flush: 'fit_gusset', through: 'fit_bolt' },
  anchor: { corner: 'fit_cleat', flush: 'fit_gusset', through: 'fit_bolt' }, bolt: { corner: 'fit_tie', flush: 'fit_strap', through: 'fit_bolt' }, pile: { corner: 'fit_pile', flush: 'fit_pile', through: 'fit_bolt' },
};
// how far its legs reach along either surface, or a plate to either side of the seam and across
const REACH: Record<string, [number, number]> = { fit_tie: [0.062, 0.062], fit_angle: [0.105, 0.105], fit_hold: [0.063, 0.34], fit_cleat: [0.15, 0.15], fit_strap: [0.12, 0.02], fit_plate: [0.12, 0.06], fit_gusset: [0.16, 0.10] };
interface Spot { kind: string; p: Vec3; x: Vec3; y: Vec3; z: Vec3; in?: boolean }      // in: it is in a room
// on small things small hardware
const SMALL: Record<string, string> = { fit_angle: 'fit_tie', fit_hold: 'fit_tie', fit_cleat: 'fit_tie', fit_plate: 'fit_strap', fit_gusset: 'fit_strap', fit_bolt: 'fit_cap' };

export function fitter(sim: Sim) {
  const ray = (o: Vec3, d: Vec3) => { const h = sim.raycast(o, d); if (!h) return null; const t = len(sub(h.point, o)), n: Vec3 = [h.normal.x, h.normal.y, h.normal.z]; return { o: h.obj, t, p: h.point, n: dot(n, d) > 0 ? scale(n, -1) : n }; };
  // is there still this part's surface a little way off along it?
  const runs = (o: Part, p: Vec3, dir: Vec3, n: Vec3, far: number) => { const h = ray(add(add(p, scale(dir, far)), scale(n, 0.03)), scale(n, -1)); return !!h && h.o === o && h.t > 0.001 && Math.abs(h.t - 0.03) < 0.012; };
  // Is that glass? Nobody drills into it.
  const glassy = (o: Part, p: Vec3, n: Vec3) => { const q = add(p, scale(n, -0.002)), s = o.shapes.find((x) => !!x.c && x.c.containsPoint({ x: q[0], y: q[1], z: q[2] })), K = 'kit' in o ? o.kit : null; return /glass|float|acrylic|polycarb/.test(K && s?.cell !== undefined ? K.cells[s.cell]?.mat ?? '' : 'sec' in o ? o.kind : ''); };
  const size = (ok: (k: number) => boolean) => (ok(1) ? 1 : ok(0.75) ? 0.75 : ok(0.55) ? 0.55 : 0);

  function corner(E: Vec3, d: Vec3, up: Vec3, F: Part, S: Part, kind: string): Spot | null {
    const O = add(E, add(scale(d, 0.05), scale(up, 0.05))), a = ray(O, scale(up, -1)), b = ray(O, scale(d, -1)); if (!a || !b || a.o !== F || b.o !== S || a.t < 0.002 || b.t < 0.002 || a.t > 0.13 || b.t > 0.13 || glassy(F, a.p, a.n) || glassy(S, b.p, b.n)) return null;
    const c = dot(a.n, b.n), det = 1 - c * c; if (det < 0.2) return null; const da = dot(sub(a.p, O), a.n), db = dot(sub(b.p, O), b.n), C = add(O, add(scale(a.n, (da - c * db) / det), scale(b.n, (db - c * da) / det))); let z = unit(cross(a.n, b.n)), u = cross(z, a.n), v = cross(z, b.n);
    if (dot(u, b.n) < 0) u = scale(u, -1); if (dot(v, a.n) < 0) v = scale(v, -1); let fF = F, fS = S, nF = a.n, nS = b.n;
    if (kind === 'fit_hold' && Math.abs(v[1]) < Math.abs(u[1])) { [u, v] = [v, u]; [fF, fS] = [fS, fF]; [nF, nS] = [nS, nF]; }                                     // (its strap goes up, its foot along the ground)
    if (dot(cross(u, v), z) < 0) z = scale(z, -1); const [lx, ly] = REACH[kind], k = size((q) => runs(fF, C, u, nF, 0.9 * lx * q) && runs(fS, C, v, nS, 0.9 * ly * q)); return k ? { kind, p: C, x: scale(u, k), y: scale(v, k), z: scale(z, k) } : null;
  }
  function flush(E: Vec3, d: Vec3, n: Vec3, a: Part, b: Part, kind: string): Spot | null {
    const O = add(E, scale(d, 0.06)), g = ray(add(O, scale(n, -0.035)), scale(d, -1)), h = ray(add(O, scale(n, 0.035)), scale(d, -1)); if (!g || !h || g.o !== a || h.o !== b || g.t < 0.002 || h.t < 0.002 || g.t > 0.14 || h.t > 0.14 || dot(g.n, h.n) < 0.97) return null;
    const z = unit(add(g.n, h.n)), step = dot(sub(g.p, h.p), z); if (Math.abs(step) > 0.008 || z[1] > 0.7 || glassy(a, g.p, g.n) || glassy(b, h.p, h.n)) return null; /* (and never where one walks) */ let x = sub(h.p, g.p); x = unit(sub(x, scale(z, dot(x, z)))); const y = cross(z, x), P = add(scale(add(g.p, h.p), 0.5), scale(z, Math.abs(step) / 2)), [lx, ly] = REACH[kind];
    const k = size((q) => runs(b, P, x, z, 0.9 * lx * q) && runs(a, P, x, z, -0.9 * lx * q) && (ly < 0.03 || (runs(a, add(P, scale(x, -0.03)), y, z, 0.9 * ly * q) && runs(a, add(P, scale(x, -0.03)), y, z, -0.9 * ly * q)))); return k ? { kind, p: P, x: scale(x, k), y: scale(y, k), z: scale(z, k) } : null;
  }
  function through(P: Vec3, dir: Vec3, a: Part, b: Part | null, kind: string): Spot | null {
    const h = ray(add(P, scale(dir, 1.2)), scale(dir, -1)); if (!h || (h.o !== a && h.o !== b) || h.t < 0.02 || h.t > 1.35 || glassy(h.o as Part, h.p, h.n)) return null; const y = h.n; if (y[1] > 0.6 && kind === 'fit_bolt') kind = 'fit_cap'; let x: Vec3 = Math.abs(y[0]) > 0.8 ? [0, 0, 1] : [1, 0, 0]; x = unit(sub(x, scale(y, dot(x, y)))); return { kind, p: h.p, x, y, z: cross(x, y) };
  }

  // Is it in a room? There is something over it, and something in front of it.
  function indoors(s: Spot): boolean { const flat = s.kind === 'fit_plate' || s.kind === 'fit_strap' || s.kind === 'fit_gusset', d = unit(flat ? s.z : add(s.x, s.y)), o = add(s.p, scale(d, 0.16)), h = unit([d[0], 0, d[2]] as Vec3), up = ray(o, [0, 1, 0]); if (!up || up.t > 14 || !up.o) return false; const f = Math.hypot(d[0], d[2]) > 0.2 ? ray(o, h) : null; return Math.hypot(d[0], d[2]) <= 0.2 ? true : !!f && !!f.o && f.t < 14; }
  /** Puts `n` of this hardware on a joint, wherever it can be got at. */
  function onJoint(l: Link, hard: Hard, n: number): Spot[] {
    const { a, b } = l; let M = MODEL[hard]; if (!b) return []; const least = (o: Part) => Math.max(...o.half); if (Math.min(least(a), least(b)) < 0.36) M = { corner: SMALL[M.corner] ?? M.corner, flush: SMALL[M.flush] ?? M.flush, through: SMALL[M.through] ?? M.through }; const P = sim.linkPoint(l), nn = unit(qrot(a.wr, l.na)), t = unit(qrot(a.wr, l.ta)), w = cross(nn, t), out: Spot[] = [];
    const inside = (o: Part, X: Vec3) => o.shapes.some((s) => !!s.c && s.c.containsPoint({ x: X[0], y: X[1], z: X[2] })), sides: { d: Vec3; r: number; e: Vec3; l: number }[] = [w, scale(w, -1)].map((d) => ({ d, r: l.wide / 2, e: t, l: l.len })); if (l.len < 0.5) sides.push(...[t, scale(t, -1)].map((d) => ({ d, r: l.len / 2, e: w, l: l.wide })));
    const tries = sides.map((s) => {
      const E = add(P, scale(s.d, s.r)), A = inside(a, add(E, sub(scale(s.d, 0.012), scale(nn, 0.010)))), B = inside(b, add(E, add(scale(s.d, 0.012), scale(nn, 0.010)))); if (A && B) return null;
      return (q: number): Spot | null => { const X = add(E, scale(s.e, q * s.l)); return A ? corner(X, s.d, nn, a, b, M.corner) : B ? corner(X, s.d, scale(nn, -1), b, a, M.corner) : flush(X, s.d, nn, a, b, M.flush); };
    }).map((f, i) => { const e = 0.5 - 0.022 / Math.max(0.05, sides[i].l), s = f && (f(0) || f(0.3) || f(-0.3) || f(e) || f(-e)); return s ? { f: f!, l: sides[i].l, in: indoors(s) } : null; }).filter((x): x is NonNullable<typeof x> => !!x);
    // (where it can go in a room it does, and the outside stays as it was)
    if (tries.some((x) => x.in)) for (let i = tries.length - 1; i >= 0; i--) if (!tries[i].in) tries.splice(i, 1); const slim = tries.every((x) => !x.in) && M.flush === 'fit_plate';
    if (tries.length) { const all = tries.reduce((s, x) => s + x.l, 0); for (const x of tries) { const wide = 0.11, room = Math.max(1, Math.floor(x.l / wide)), m = Math.min(room, Math.ceil(x.l / 0.42) + 1, Math.max(1, Math.round(n * x.l / all))); let got = 0; const put = (q: number) => { const s = x.f(q); if (!s) return; got++; out.push({ ...s, in: x.in, ...(slim && s.kind === 'fit_plate' ? { kind: 'fit_strap' } : {}) }); }, edge = Math.min(0.5, 0.06 / Math.max(x.l, 0.06)); for (let k = 0; k < m; k++) put(m === 1 ? 0 : (-0.5 + edge) + (1 - 2 * edge) * k / (m - 1));
      if (!got) for (const at of [0.022, 0.045]) for (const g of [-1, 1]) if (got < 2) put(g * (0.5 - at / Math.max(0.05, x.l))); } }      // (what stands on legs meets the floor only at the corners)
    if (!out.length) for (const d of [nn, scale(nn, -1)]) { const m = Math.min(n, Math.max(1, Math.floor(l.len / 0.14))); for (let k = 0; k < m; k++) { const Q = add(P, scale(t, l.len * ((k + 0.5) / m - 0.5) * 0.94)), s = through(Q, d, a, b, M.through); if (s && len(sub(s.p, Q)) < 0.34) out.push({ ...s, in: indoors(s) }); }      // (it goes through the joint, not through the seat of a chair above it)
      if (out.length) break; }
    return out;
  }
  /** Small angles in the corners of a thing's own joints: where its rails meet its posts, its legs its seat. */
  function within(o: Part, most = 8): Spot[] {
    const K = 'kit' in o && !('cells' in o) ? o.kit : null; if (!K || 'sec' in o) return []; const had = new Set<string>(), list = K.bonds.filter((b) => b.joint && K.cells[b.a].piece !== K.cells[b.b].piece).sort((p, q) => q.A - p.A).filter((b) => { const k = [K.cells[b.a].piece, K.cells[b.b].piece].sort().join(); if (had.has(k)) return false; had.add(k); return true; }), out: Spot[] = [];
    const held = (i: number, X: Vec3) => o.shapes.some((q) => q.cell === i && !!q.c && q.c.containsPoint({ x: X[0], y: X[1], z: X[2] })), W = (v: Vec3) => qrot(o.wr, v);
    for (const b of list) {
      if (out.length >= most) break; const p = b.pts, t0 = sub(p[1], p[0]), w0 = sub(p[3], p[0]), P = add(o.wp, W(b.c)), n = unit(W(b.n)), t = W(t0), w = W(w0), lt = len(t0), lw = len(w0); let best: Spot | null = null;
      for (const [d, r] of [[w, lw], [scale(w, -1), lw], [t, lt], [scale(t, -1), lt]] as [Vec3, number][]) { if (best || r < 1e-4) continue; const u = scale(d, 1 / r), E = add(P, scale(u, r / 2)), A = held(b.a, add(E, sub(scale(u, 0.010), scale(n, 0.008)))), B = held(b.b, add(E, add(scale(u, 0.010), scale(n, 0.008)))); if (A === B) continue; best = corner(E, u, A ? n : scale(n, -1), o, o, 'fit_tie'); }
      if (best) out.push(best);
    } return out;
  }
  // The nose of every tile along the lower edge of a course: where it is, from the outline of the course.
  function hooks(o: Member): Spot[] {
    const ax = qrot(o.wr, [1, 0, 0]), sg = ax[1] < 0 ? 1 : -1, y = qrot(o.wr, [0, 1, 0]), up = y[1] > 0 ? 1 : -1, H = o.half[2], out: Spot[] = [], ring = o.sec.outer; const top = (z: number) => { let v = -9; for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; if ((p[1] - z) * (q[1] - z) > 0 || p[1] === q[1]) continue; v = Math.max(v, up * (p[0] + (q[0] - p[0]) * (z - p[1]) / (q[1] - p[1]))); } return v; };
    const N = 6; for (let i = 0; i < N; i++) { let best = 9, at = 0; for (let k = 1; k < 12; k++) { const z = -H + 2 * H * (i + k / 12) / N, v = top(z); if (v > -8 && v < best) { best = v; at = z; } } if (best > 8) continue; out.push({ kind: 'fit_hook', p: add(o.wp, qrot(o.wr, [sg * o.L / 2, up * best, at])), x: qrot(o.wr, [0, 0, -sg * up]), y: scale(y, up), z: scale(ax, sg) }); }
    return out;
  }
  /** On top of a ridge, or along a sheet: screws from above. */
  function caps(o: Member, n: number, kind = 'fit_cap'): Spot[] { const ax = qrot(o.wr, [1, 0, 0]), out: Spot[] = []; for (let k = 0; k < n; k++) { const s = through(add(o.wp, scale(ax, o.L * ((k + 0.5) / n - 0.5) * 0.9)), [0, 1, 0], o, null, kind); if (s) out.push(s); } return out; }
  /** Steel bands round a stack. */
  function bands(o: Part): Spot[] { const [w, h, d] = [2 * o.half[0], 2 * o.half[1], 2 * o.half[2]], r = (v: Vec3) => qrot(o.wr, v); return (h > 0.9 ? [-0.27, 0.27] : [-0.2]).map((k) => ({ kind: 'fit_band', p: add(o.wp, r([0, k * h, 0])), x: r([(w + 0.002) / 0.561, 0, 0]), y: r([0, 1, 0]), z: r([0, 0, (d + 0.002) / 0.561]) })); }
  /** Screw piles along the edges of a slab that stands on the ground. */
  function piles(l: Link, n: number): Spot[] {
    const o = l.a, y0 = sim.linkPoint(l)[1], out: Spot[] = [], h = o.half, up: Vec3 = [0, 1, 0]; const sides = ([[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]] as Vec3[]).map((v) => { const k = v[0] ? 0 : 2; return { d: qrot(o.wr, v), r: h[k], e: qrot(o.wr, v[0] ? [0, 0, 1] : [1, 0, 0]), l: 2 * h[2 - k] }; }).filter((s) => Math.abs(s.d[1]) < 0.1);
    const free = sides.map((s) => { const at: Vec3[] = [], m = Math.max(1, Math.round(s.l / 1.2)); for (let k = 0; k < m; k++) { const E = add(o.wp, add(scale(s.d, s.r), scale(s.e, s.l * ((k + 0.5) / m - 0.5)))), q: Vec3 = [E[0], y0 + 0.09, E[2]], g = ray(add(q, scale(s.d, 0.34)), scale(s.d, -1)); if (g && g.o === o && Math.abs(g.t - 0.34) < 0.03) at.push([g.p[0], y0, g.p[2]]); } return at.map((p) => ({ p, d: s.d })); }).flat();
    const m = Math.min(n, free.length); for (let i = 0; i < m; i++) { const f = free[Math.floor((i + 0.5) * free.length / m)]; out.push({ kind: 'fit_pile', p: f.p, x: cross(up, f.d), y: up, z: f.d }); } return out;
  }
  /** The same, said in a part's own frame, so that it goes where the part goes. */
  const inside = (o: Part, s: Spot[], coats?: Coats): Fit[] => { const q = qinv(o.wr), ck = coats ? coatsKey(coats) : ''; return s.map((f) => { const x = qrot(q, f.x), y = qrot(q, f.y), z = qrot(q, f.z); return { kind: f.kind, p: qrot(q, sub(f.p, o.wp)), m: [...x, ...y, ...z], ...(ck ? { coats, ck } : {}) }; }); };
  return { onJoint, within, hooks, caps, bands, piles, inside };
}
