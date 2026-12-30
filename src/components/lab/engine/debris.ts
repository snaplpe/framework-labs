// The small stuff: chips of concrete, brick and tile, crumbs of plaster, splinters, dice of toughened glass, slivers of window glass.
// Too small and too many to be bodies in the physics, but they fall, tumble, bounce, roll and lie on whatever is under them all the same: each
// flies on its own, slowed by the air as something of its size and weight is, and looks ahead for what it is about to hit with a ray.
import type * as THREE_NS from 'three';
import type { Chunk, Part, Sim, Vec3 } from './sim';
import { CRACK } from './fracture.ts';
import { alias, shaded } from './alias.ts';
import { cross, dot, len, qrot, rng, sub, unit, hyp3, hyp4 } from './math.ts';
import { box, cut, faceArea, faceNormal, type Solid } from './solid.ts';

export type Bit = 'concrete' | 'brick' | 'clay' | 'sandstone' | 'granite' | 'plaster' | 'dice' | 'glass' | 'wood' | 'board' | 'foam' | 'plastic' | 'metal';
// shape: what one looks like; rho: how heavy; spring: how much of its speed it keeps when it bounces; size: from, to (metres, the radius of a sphere as big); many: how many come off a square metre of crack
interface Kind { shape: 'lump' | 'cube' | 'sliver' | 'spike' | 'flake'; rho: number; spring: number; size: [number, number]; many: number }
export const BITS: Record<Bit, Kind> = {
  concrete: { shape: 'lump', rho: 2350, spring: 0.28, size: [0.0035, 0.019], many: 420 }, sandstone: { shape: 'lump', rho: 2200, spring: 0.2, size: [0.003, 0.017], many: 420 }, granite: { shape: 'lump', rho: 2700, spring: 0.36, size: [0.003, 0.017], many: 300 },
  brick: { shape: 'lump', rho: 1900, spring: 0.25, size: [0.003, 0.016], many: 620 }, clay: { shape: 'flake', rho: 2000, spring: 0.25, size: [0.003, 0.013], many: 700 }, plaster: { shape: 'lump', rho: 800, spring: 0.08, size: [0.002, 0.011], many: 900 },
  dice: { shape: 'cube', rho: 2500, spring: 0.32, size: [0.0052, 0.0075], many: 900 }, glass: { shape: 'sliver', rho: 2500, spring: 0.25, size: [0.006, 0.022], many: 700 }, wood: { shape: 'spike', rho: 480, spring: 0.3, size: [0.003, 0.012], many: 900 },
  board: { shape: 'flake', rho: 620, spring: 0.2, size: [0.003, 0.012], many: 700 }, foam: { shape: 'lump', rho: 35, spring: 0.15, size: [0.004, 0.018], many: 500 }, plastic: { shape: 'flake', rho: 1300, spring: 0.35, size: [0.004, 0.016], many: 160 }, metal: { shape: 'flake', rho: 7200, spring: 0.3, size: [0.003, 0.01], many: 120 },
};
// two directions along a face
const faceArt = (n: Vec3): [Vec3, Vec3] => { const a = unit(Math.abs(n[1]) < 0.9 ? cross([0, 1, 0], n) : cross([1, 0, 0], n)); return [a, cross(n, a)]; };
export const bitOf = (mk: string): Bit => (({ concrete: 'concrete', precast: 'concrete', rc: 'concrete', fibrecem: 'concrete', sandstone: 'sandstone', granite: 'granite', brick: 'brick', clay: 'clay', gypsum: 'plaster', studwall: 'plaster', castiron: 'metal', glass: 'dice', float: 'glass', acrylic: 'plastic', pvc: 'plastic', gfrp: 'plastic', cfrp: 'plastic', wpc: 'board',
  osb: 'board', chipboard: 'board', mdf: 'board', hardboard: 'board', xps: 'foam' }) as Record<string, Bit>)[mk] ?? 'wood';

// One bit's shape, about as big as a ball of radius 1. Every one is a lump with flat sides cut off it, flattened or drawn out.
function shapeOf(T: typeof THREE_NS, kind: Kind['shape'], n: number, uvScale: number): THREE_NS.BufferGeometry {
  const r = rng(n * 977 + kind.length * 31), h: Record<Kind['shape'], Vec3> = { lump: [1.05, 0.85, 0.78], cube: [0.92, 0.8, 0.78], sliver: [1.9, 0.16, 0.8], spike: [4.6, 0.32, 0.42], flake: [1.45, 0.34, 1.1] }; let s: Solid = box(h[kind]);
  const cuts = kind === 'cube' ? 3 : kind === 'spike' ? 5 : 9;
  for (let i = 0; i < cuts; i++) {
    let d: Vec3 = kind === 'sliver' || kind === 'flake' ? [r() - 0.5, 0.12 * (r() - 0.5), r() - 0.5] : kind === 'spike' ? [(i & 1 ? 1 : -1) * 0.12, r() - 0.5, r() - 0.5] : [r() - 0.5, r() - 0.5, r() - 0.5]; d = unit(d); let far = 0; for (const v of s.v) far = Math.max(far, dot(v, d));
    s = cut(s, d, far * (kind === 'cube' ? 0.86 + 0.12 * r() : kind === 'spike' ? 0.35 + 0.4 * r() : 0.62 + 0.3 * r()), CRACK) ?? s;
  }
  const pos: number[] = [], nor: number[] = [], uv: number[] = []; for (const f of s.f) { const q = faceNormal(s, f), [a, b] = faceArt(q); for (let i = 1; i + 1 < f.length; i++) for (const k of [f[0], f[i], f[i + 1]]) { const p = s.v[k]; pos.push(...p); nor.push(...q); uv.push((dot(p, a) + n * 3.7) * uvScale, (dot(p, b) + n * 1.9) * uvScale); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); return g;
}

const G = 9.81, FORMS = 3;
interface Pile { mesh: THREE_NS.InstancedMesh; n: number; of: Int32Array; dirty: boolean }
export function createDebris(T: typeof THREE_NS, scene: THREE_NS.Scene, material: (b: Bit) => THREE_NS.Material, most: number) {
  // (cap: how many may be seen at once; HOLD: how many there is room for. The rest of the room is for those that are kept out of sight while a show is gone back and on in.)
  const HOLD = 2 * most; const P = new Float32Array(3 * HOLD), V = new Float32Array(3 * HOLD), Q = new Float32Array(4 * HOLD), W = new Float32Array(3 * HOLD), S = new Float32Array(HOLD), K = new Float32Array(HOLD), N = new Float32Array(4 * HOLD), look = new Float32Array(HOLD), pile = new Int32Array(HOLD), slot = new Int32Array(HOLD), born = new Float64Array(HOLD), hush = new Float32Array(HOLD), spring = new Float32Array(HOLD); let cap = most;
  // Where a disaster is shown from what was written down, and can be gone back and on in: the moment of it at which each came off (when), and whether that is later than the moment the picture is at (hid: it is kept, out of sight and still).
  // till: the moment at which it had to make room for newer ones (it is seen from `when` up to then).
  const when = new Float64Array(HOLD), till = new Float64Array(HOLD).fill(Infinity), hid = new Uint8Array(HOLD); let stamp = 0, hidN = 0, timed = false;
  const still = new Uint8Array(HOLD), on: (Part | null)[] = new Array(HOLD).fill(null), was = new Float32Array(3 * HOLD); let count = 0, clock = 0, turn = 0;
  const piles: Pile[] = [], index = new Map<string, number>(), q = new T.Quaternion(), col = new T.Color(), R = Math.random, rr = (x: number, y: number) => x + (y - x) * R();
  function pileOf(b: Bit, form: number) {
    const key = `${b}${form}`; let i = index.get(key); if (i !== undefined) return i; const k = BITS[b], size = 512, mesh = new T.InstancedMesh(shapeOf(T, k.shape, form, b === 'wood' ? 0.012 : 0.022), alias(material(b), 'copies'), size); shaded(T, mesh, 'copies'); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = b !== 'dice' && b !== 'glass'; mesh.receiveShadow = true; mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.setColorAt(0, col.set(1, 1, 1)); scene.add(mesh);
    i = piles.length; piles.push({ mesh, n: 0, of: new Int32Array(size), dirty: true }); index.set(key, i); return i;
  }
  function grow(p: Pile) {                                   // twice the room
    const o = p.mesh, size = o.instanceMatrix.count * 2, mesh = new T.InstancedMesh(o.geometry, o.material, size); shaded(T, mesh, 'copies'); (mesh.instanceMatrix.array as Float32Array).set(o.instanceMatrix.array as Float32Array); mesh.setColorAt(0, col.set(1, 1, 1)); (mesh.instanceColor!.array as Float32Array).set(o.instanceColor!.array as Float32Array);
    mesh.count = o.count; mesh.frustumCulled = false; mesh.castShadow = o.castShadow; mesh.receiveShadow = true; mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.remove(o); o.dispose(); scene.add(mesh); p.mesh = mesh; const of = new Int32Array(size); of.set(p.of); p.of = of;
  }
  function drop(i: number) {                                 // one goes: the last of its pile and the last of all take its places
    const p = piles[pile[i]], s = slot[i], l = p.n - 1; if (s !== l) { const j = p.of[l]; p.of[s] = j; slot[j] = s; const M = p.mesh.instanceMatrix.array as Float32Array, C = p.mesh.instanceColor!.array as Float32Array; M.copyWithin(16 * s, 16 * l, 16 * l + 16); C.copyWithin(3 * s, 3 * l, 3 * l + 3); p.mesh.instanceColor!.needsUpdate = true; } p.n--; p.mesh.count = p.n; p.dirty = true;
    if (hid[i]) { hidN--; hid[i] = 0; } const z = --count; if (i === z) return; for (const [A, w] of [[P, 3], [V, 3], [Q, 4], [W, 3], [N, 4], [was, 3]] as [Float32Array, number][]) A.copyWithin(w * i, w * z, w * z + w); S[i] = S[z]; K[i] = K[z]; when[i] = when[z]; till[i] = till[z]; hid[i] = hid[z]; hid[z] = 0; look[i] = look[z]; pile[i] = pile[z]; slot[i] = slot[z]; born[i] = born[z]; hush[i] = hush[z]; still[i] = still[z]; spring[i] = spring[z]; on[i] = on[z]; piles[pile[i]].of[slot[i]] = i;
  }
  function put(i: number) {
    const p = piles[pile[i]], M = p.mesh.instanceMatrix.array as Float32Array, o = 16 * slot[i], k = 4 * i, x = Q[k], y = Q[k + 1], z = Q[k + 2], w = Q[k + 3], s = hid[i] ? 0 : S[i], x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    M[o] = (1 - (yy + zz)) * s; M[o + 1] = (xy + wz) * s; M[o + 2] = (xz - wy) * s; M[o + 3] = 0; M[o + 4] = (xy - wz) * s; M[o + 5] = (1 - (xx + zz)) * s; M[o + 6] = (yz + wx) * s; M[o + 7] = 0; M[o + 8] = (xz + wy) * s; M[o + 9] = (yz - wx) * s; M[o + 10] = (1 - (xx + yy)) * s; M[o + 11] = 0; M[o + 12] = P[3 * i]; M[o + 13] = P[3 * i + 1]; M[o + 14] = P[3 * i + 2]; M[o + 15] = 1; p.dirty = true;
  }
  function add(b: Bit, p: Vec3, v: Vec3, size: number, shade = 1) {
    if (count - hidN >= cap) {      // as many as may be seen are there: one that has lain there a good while goes (in a show it is kept, out of sight: gone back, it lies there again)
      let old = -1; for (let k = 0; k < 24; k++) { const j = Math.floor(R() * count); if (hid[j]) continue; if (old < 0 || (still[j] - still[old] || born[old] - born[j]) > 0) old = j; } for (let j = 0; old < 0 && j < count; j++) if (!hid[j]) old = j;
      if (old >= 0) { if (timed) { till[old] = stamp; hid[old] = 1; hidN++; put(old); } else drop(old); }
    }
    if (count >= HOLD) { let old = -1; for (let k = 0; k < 32 && old < 0; k++) { const j = Math.floor(R() * count); if (hid[j]) old = j; } for (let j = count - 1; old < 0 && j >= 0; j--) if (hid[j]) old = j; drop(old < 0 ? Math.floor(R() * count) : old); }      // (no room at all: one that is out of sight goes for good)
    const k = BITS[b], i = count++, w = pileOf(b, Math.floor(R() * FORMS)), L = piles[w]; if (L.n >= L.of.length) grow(L); pile[i] = w; slot[i] = L.n; L.of[L.n++] = i;
    for (let j = 0; j < 3; j++) { P[3 * i + j] = p[j]; V[3 * i + j] = v[j]; W[3 * i + j] = rr(-1, 1) * Math.min(30, 4 + 0.25 * len(v) / size); } const u = [rr(-1, 1), rr(-1, 1), rr(-1, 1), rr(-1, 1)], l = hyp4(u[0], u[1], u[2], u[3]) || 1; for (let j = 0; j < 4; j++) Q[4 * i + j] = u[j] / l;
    S[i] = size; K[i] = 0.5 * 1.2 * 1.1 * 0.75 / (size * k.rho) * (k.shape === 'spike' || k.shape === 'sliver' || k.shape === 'flake' ? 2.2 : 1); N[4 * i] = 0; N[4 * i + 1] = 1; N[4 * i + 2] = 0; N[4 * i + 3] = 0; look[i] = 0.07 * R(); born[i] = clock; hush[i] = 0; still[i] = 0; on[i] = null; spring[i] = k.spring; when[i] = stamp; till[i] = Infinity; hid[i] = 0;
    const sh = shade * rr(0.86, 1.1); L.mesh.setColorAt(slot[i], col.setRGB(sh, sh * rr(0.97, 1.02), sh * rr(0.95, 1.02))); L.mesh.instanceColor!.needsUpdate = true; put(i); return i;
  }
  const some = (x: number) => Math.floor(x) + (R() < x - Math.floor(x) ? 1 : 0);
  const pick = ([lo, hi]: [number, number]) => lo * Math.pow(hi / lo, Math.pow(R(), 2.6));       // many small ones, a few big ones
  // The bits that come off the cracked faces of a piece as it breaks away: `hard`: how violently; v: which way they are thrown, m/s
  function crumbs(o: Chunk, b: Bit, hard: number, v: Vec3, budget: number): number {
    const k = BITS[b], lv = o.body.linvel(), w = o.body.angvel(); let made = 0; const tied = new Map<string, number>(); for (const j of o.bonds) if (j.k > 0.5 * j.k0) for (const i of [j.a, j.b]) tied.set(`${i}|${j.tag}`, 1);
    o.cells.forEach((c, ci) => c.s.f.forEach((f, qi) => {
      if (c.s.tag[qi] < CRACK || tied.has(`${ci}|${c.s.tag[qi]}`) || made >= budget) return; const { A } = faceArea(c.s, f), n = qrot(o.wr, faceNormal(c.s, f)), much = some(Math.min(budget - made, A * k.many * (0.5 + 0.5 * Math.min(hard, 4)) * 0.5));
      for (let j = 0; j < much; j++) {
        const t = 1 + Math.floor(R() * (f.length - 2)), x = Math.sqrt(R()), y = R(), p0 = c.s.v[f[0]], p1 = c.s.v[f[t]], p2 = c.s.v[f[t + 1]], l: Vec3 = [0, 1, 2].map((d) => p0[d] * (1 - x) + p1[d] * x * (1 - y) + p2[d] * x * y - o.home[d]) as Vec3, r = qrot(o.wr, l), s = pick(k.size), go = rr(0.1, 1.1) * (0.4 + 0.35 * Math.min(hard, 6)), spin = cross([w.x, w.y, w.z], r);
        add(b, [o.wp[0] + r[0] + n[0] * s, o.wp[1] + r[1] + n[1] * s, o.wp[2] + r[2] + n[2] * s], [lv.x + spin[0] + n[0] * go + v[0] * R() + rr(-0.35, 0.35) * go, lv.y + spin[1] + n[1] * go + v[1] * R() + rr(0, 0.6) * go, lv.z + spin[2] + n[2] * go + v[2] * R() + rr(-0.35, 0.35) * go], s); made++;
      }
    })); return made;
  }
  // a clump of glass dice comes apart into them, each where it was
  function crumble(cells: Solid[], home: Vec3, at: Vec3, r: { x: number; y: number; z: number; w: number }, v: Vec3, w: Vec3, budget: number) {
    let A = 0; for (const s of cells) { let most = 0; for (const f of s.f) most = Math.max(most, faceArea(s, f).A); A += most; } const step = Math.max(0.0125, Math.sqrt(A / Math.max(budget, 1)));
    for (const s of cells) {
      let best = 0, big = 0; s.f.forEach((f, i) => { const x = faceArea(s, f).A; if (x > big) { big = x; best = i; } }); const f = s.f[best], n = faceNormal(s, f), [u, t] = faceArt(n), o = s.v[f[0]], pl = f.map((i) => { const d = sub(s.v[i], o); return [dot(d, u), dot(d, t)]; }); let deep = 0; for (const p of s.v) deep = Math.min(deep, dot(sub(p, o), n));
      const xs = pl.map((p) => p[0]), ys = pl.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) {
        const X = x + rr(-0.35, 0.35) * step, Y = y + rr(-0.35, 0.35) * step; let inside = true; for (let i = 0; i < pl.length && inside; i++) { const c = pl[i], d = pl[(i + 1) % pl.length]; if ((d[0] - c[0]) * (Y - c[1]) - (d[1] - c[1]) * (X - c[0]) < 0) inside = false; } if (!inside) continue;
        const l: Vec3 = [0, 1, 2].map((d) => o[d] + u[d] * X + t[d] * Y + n[d] * deep / 2 - home[d]) as Vec3, g = qrot(r, l), sp = cross(w, g), kick = 0.25 + 0.12 * len(v); add('dice', [at[0] + g[0], Math.max(0.006, at[1] + g[1]), at[2] + g[2]], [v[0] * rr(0.5, 1) + sp[0] + rr(-1, 1) * kick, v[1] * rr(0.4, 1) + sp[1] + rr(-0.3, 1.2) * kick, v[2] * rr(0.5, 1) + sp[2] + rr(-1, 1) * kick], rr(0.0052, 0.0075) * Math.sqrt(Math.min(4, step / 0.0125)));
      }
    }
  }
  // a handful from one place: splinters where a board snapped, slivers from a window. `half`: how big the place is, turned as r
  function burst(b: Bit, n: number, at: Vec3, r: { x: number; y: number; z: number; w: number }, half: Vec3, v: Vec3, out: number, scale = 1) {
    for (let i = 0; i < n; i++) { const l = qrot(r, [rr(-half[0], half[0]), rr(-half[1], half[1]), rr(-half[2], half[2])]), s = pick(BITS[b].size) * scale; add(b, [at[0] + l[0], Math.max(s, at[1] + l[1]), at[2] + l[2]], [v[0] + rr(-1, 1) * out, v[1] + rr(-0.4, 1) * out, v[2] + rr(-1, 1) * out], s); }
  }
  // ---- moving them
  let land: ((x: number, z: number) => number) | null = null; const slope: Vec3 = [0, 1, 0];        // the lie of the land, where it is not level
  const ray = { origin: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 0 } };
  let busy = 0;                            // in how many of the heaps something has moved
  // it strikes a face: how deep it got (dist) and which way that faces
  function meetWith(i: number, j: number, nx: number, ny: number, nz: number, dist: number, r: number, h: number) {
    P[j] -= nx * dist; P[j + 1] -= ny * dist; P[j + 2] -= nz * dist; const vn = V[j] * nx + V[j + 1] * ny + V[j + 2] * nz; if (!(vn < 0)) return;
    const e1 = vn < -0.4 ? spring[i] * rr(0.4, 1.3) : 0, jn = -(1 + e1) * vn, tx = V[j] - vn * nx, ty = V[j + 1] - vn * ny, tz = V[j + 2] - vn * nz, vt = hyp3(tx, ty, tz), f = Math.max(0, 1 - (0.55 * jn + 0.02) / (vt + 1e-6)), rough = vn < -0.8 ? 0.18 * jn : 0;
    V[j] = tx * f + nx * -e1 * vn + rr(-rough, rough); V[j + 1] = ty * f + ny * -e1 * vn; V[j + 2] = tz * f + nz * -e1 * vn + rr(-rough, rough);
    // it rolls with what is left of its speed along the ground
    const g = 0.5, inv = 1 / Math.max(r, 0.002); W[j] += g * (Math.max(-40, Math.min(40, (ny * V[j + 2] - nz * V[j + 1]) * inv)) - W[j]); W[j + 1] += g * (0 - W[j + 1]); W[j + 2] += g * (Math.max(-40, Math.min(40, (nx * V[j + 1] - ny * V[j]) * inv)) - W[j + 2]);
    if (ny > 0.6 && hyp3(V[j], V[j + 1], V[j + 2]) < 0.14) { if ((hush[i] += h) > 0.05) { still[i] = 1; const o = on[i]; if (o) { was[j] = o.wp[0]; was[j + 1] = o.wp[1]; was[j + 2] = o.wp[2]; } lie(i, nx, ny, nz); } }
  }
  // solid: is this part where its body in the physics is? (Where the scene is only shown from what was written down the bodies stay behind, and nothing can lie on one whose part has gone.)
  let firm: ((o: Part) => boolean) | null = null; const real = (c: unknown) => { const o = simNow!.partOf(c as never); return !o || firm!(o); }; let simNow: Sim | null = null;
  function step(dt: number, sim: Sim, air: ((p: Vec3) => Vec3) | null, shift: Vec3, solid: ((o: Part) => boolean) | null = null) {
    firm = solid; simNow = sim;
    busy = 0; if (!count) return; clock += dt; const n = Math.min(4, Math.max(1, Math.ceil(dt / 0.012))), h = dt / n, moved = Math.abs(shift[0]) + Math.abs(shift[1]) + Math.abs(shift[2]) > 1e-6; turn++; let rays = 320;
    for (let i = count - 1; i >= 0; i--) {
      const j = 3 * i, k = 4 * i; if (hid[i]) continue;
      if (still[i]) {
        const o = on[i];
        if (o) { const t = o.wp; if (!o.cl.parts.length || (solid && !solid(o)) || Math.abs(t[0] - was[j]) + Math.abs(t[1] - was[j + 1]) + Math.abs(t[2] - was[j + 2]) > 4e-3) { still[i] = 0; look[i] = 0; hush[i] = 0; const v = o.body.linvel(); V[j] = v.x; V[j + 1] = Math.min(0, v.y); V[j + 2] = v.z; on[i] = null; N[k] = 0; N[k + 1] = 1; N[k + 2] = 0; N[k + 3] = 0; } else continue; }
        else if (moved) { P[j] += shift[0]; P[j + 1] += shift[1]; P[j + 2] += shift[2]; put(i); if (R() < 0.02) { still[i] = 0; V[j + 1] = 0.2 * R(); V[j] = rr(-0.2, 0.2); V[j + 2] = rr(-0.2, 0.2); } continue; }
        else { if (!air || (i + turn) % 20) continue; const w = air([P[j], P[j + 1] + 0.05, P[j + 2]]), sp2 = (w[0] * w[0] + w[1] * w[1] + w[2] * w[2]) * 0.3; if (K[i] * sp2 < 0.55 * G) continue; still[i] = 0; hush[i] = 0; V[j + 1] = 0.6 * Math.sqrt(sp2) * 0.2 * R(); }        // the wind picks it up again
        if (still[i]) continue;
      }
      // look where it is going, some way ahead
      if ((look[i] -= dt) <= 0 && rays-- > 0) {
        const T0 = 0.09, x = V[j], y = V[j + 1] - G * T0 / 2, z = V[j + 2], sp = hyp3(x, y, z) || 1, far = sp * T0 + 0.05 + S[i]; ray.origin.x = P[j]; ray.origin.y = P[j + 1] + 0.004; ray.origin.z = P[j + 2]; ray.dir.x = x / sp; ray.dir.y = y / sp; ray.dir.z = z / sp;
        const hit = sim.world.castRayAndGetNormal(ray as never, far, true, undefined, undefined, undefined, undefined, solid ? real as never : undefined); look[i] = T0 * rr(0.7, 1); on[i] = null; N[k] = 0; N[k + 1] = 1; N[k + 2] = 0; N[k + 3] = 0;
        if (hit && hit.timeOfImpact > 1e-4) { const nn = hit.normal, d = hit.timeOfImpact; if (nn.x * ray.dir.x + nn.y * ray.dir.y + nn.z * ray.dir.z < 0) { N[k] = nn.x; N[k + 1] = nn.y; N[k + 2] = nn.z; N[k + 3] = nn.x * (ray.origin.x + ray.dir.x * d) + nn.y * (ray.origin.y + ray.dir.y * d) + nn.z * (ray.origin.z + ray.dir.z * d); on[i] = sim.partOf(hit.collider); } }
      }
      const w = air ? air([P[j], P[j + 1], P[j + 2]]) : null, r = 0.62 * S[i], w0 = w ? w[0] : 0, w1 = w ? w[1] : 0, w2 = w ? w[2] : 0, nx = N[k], ny = N[k + 1], nz = N[k + 2], nd = N[k + 3];
      for (let s = 0; s < n; s++) {
        const rx = V[j] - w0, ry = V[j + 1] - w1, rz = V[j + 2] - w2, sp = hyp3(rx, ry, rz), d = Math.min(0.9, K[i] * sp * h); V[j] -= rx * d; V[j + 1] -= ry * d + G * h; V[j + 2] -= rz * d; P[j] += V[j] * h; P[j + 1] += V[j + 1] * h; P[j + 2] += V[j + 2] * h;
        const wild = land !== null && (Math.abs(P[j]) > 16 || Math.abs(P[j + 2]) > 10); let low = 0; if (wild) { const x = P[j], z = P[j + 2]; low = land!(x, z); if (P[j + 1] < low + 0.4) { const gx = (land!(x + 0.3, z) - low) / 0.3, gz = (land!(x, z + 0.3) - low) / 0.3, l = 1 / hyp3(gx, 1, gz); slope[0] = -gx * l; slope[1] = l; slope[2] = -gz * l; } }
        // what it was seen to be flying at, and then the ground
        let dist = nx * P[j] + ny * P[j + 1] + nz * P[j + 2] - nd - r; if (dist < 0 && dist >= -0.05 - r) meetWith(i, j, nx, ny, nz, dist, r, h);
        const gy = wild ? slope[1] : 1; dist = (P[j + 1] - low) * gy - r; if (dist < 0) { on[i] = null; if (wild) meetWith(i, j, slope[0], gy, slope[2], dist, r, h); else meetWith(i, j, 0, 1, 0, dist, r, h); }
        if (still[i]) break;
      }
      if (!still[i]) { const x = W[j] * dt / 2, y = W[j + 1] * dt / 2, z = W[j + 2] * dt / 2, a0 = Q[k], b0 = Q[k + 1], c0 = Q[k + 2], d0 = Q[k + 3]; let a1 = a0 + x * d0 + y * c0 - z * b0, b1 = b0 + y * d0 + z * a0 - x * c0, c1 = c0 + z * d0 + x * b0 - y * a0, d1 = d0 - x * a0 - y * b0 - z * c0; const l = 1 / hyp4(a1, b1, c1, d1); a1 *= l; b1 *= l; c1 *= l; d1 *= l; Q[k] = a1; Q[k + 1] = b1; Q[k + 2] = c1; Q[k + 3] = d1; }
      put(i); if (P[j + 1] < (land ? land(P[j], P[j + 2]) : 0) - 4 || Math.abs(P[j]) > 90 || Math.abs(P[j + 2]) > 90) drop(i);
    }
    busy = flush();
  }
  // Hands the graphics card where they are now. No more of them are drawn than it has been told about: one it knows nothing of yet would show up for one picture as a boulder in the middle of the slab.
  function flush(): number { let n = 0; for (const p of piles) if (p.dirty) { n++; p.dirty = false; p.mesh.count = p.n; p.mesh.instanceMatrix.clearUpdateRanges(); p.mesh.instanceMatrix.addUpdateRange(0, 16 * p.n); p.mesh.instanceMatrix.needsUpdate = true; } return n; }
  const up = new T.Vector3(), way = new T.Vector3(), tw = new T.Quaternion();
  function lie(i: number, nx: number, ny: number, nz: number) {      // flat things come to lie flat, with the thin way up
    q.set(Q[4 * i], Q[4 * i + 1], Q[4 * i + 2], Q[4 * i + 3]); up.set(0, 1, 0).applyQuaternion(q); way.set(nx, ny, nz); if (up.dot(way) < 0) way.negate(); tw.setFromUnitVectors(up, way); q.premultiply(tw); Q[4 * i] = q.x; Q[4 * i + 1] = q.y; Q[4 * i + 2] = q.z; Q[4 * i + 3] = q.w;
  }
  return {
    add, crumbs, crumble, burst, step, flush, setLand(h: ((x: number, z: number) => number) | null) { land = h; }, get count() { return count; }, get busy() { return busy; }, get room() { return cap; }, set room(n: number) { cap = Math.min(most, n); while (count - hidN > cap) drop(0); },
    clear() { while (count) drop(count - 1); timed = false; },
    /** The moment of the disaster that is being shown: what comes off from now on came off then. */
    set time(t: number) { stamp = t; },
    /** A new show begins: whatever lies about already was there before it. */
    rebase() { when.fill(-1e9, 0, count); till.fill(Infinity, 0, count); hid.fill(0, 0, count); hidN = 0; stamp = 0; timed = true; for (let i = 0; i < count; i++) put(i); flush(); },
    /** The picture is at this moment now: what came off later is out of sight, what came off before lies where it came to lie. */
    show(t: number) {
      hidN = 0; for (let i = 0; i < count; i++) { const h = when[i] > t || till[i] <= t ? 1 : 0; hidN += h; if (h !== hid[i]) { hid[i] = h; put(i); } }
      const over = count - hidN - cap; if (over > 0) { const seen: number[] = []; for (let i = 0; i < count; i++) if (!hid[i]) seen.push(i); seen.sort((a, b) => when[a] - when[b]); for (let k = 0; k < over; k++) { const i = seen[k]; till[i] = t; hid[i] = 1; hidN++; put(i); } }      // (more than may be seen: the oldest make room, as they would have)
      flush();
    },
    /** What came off between these two moments is to come off afresh: the picture is going through them again. */
    forget(after: number, upTo: number) { for (let i = count - 1; i >= 0; i--) { if (when[i] > after && when[i] <= upTo) drop(i); else if (till[i] > after && till[i] <= upTo) till[i] = Infinity; } },      // (and what had to make room in that time may yet stay: that is settled afresh as well)
    get shown() { return count - hidN; }, dispose() { for (const p of piles) { scene.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.dispose(); } },
  };
}
export type Debris = ReturnType<typeof createDebris>;
