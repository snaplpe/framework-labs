// A broken piece of a model, cut out of it along its cracks. It is nothing but arithmetic on long rows of numbers, so it can be done anywhere: on the page, or by a helper beside it (cut.worker.ts). A lorry at Max
// has a hundred thousand triangles, and to cut one of its pieces takes up to a quarter of a second: the page draws the light model of it until the helper is through.
import { Earcut } from 'three/src/extras/Earcut.js';
import { CRACK } from './fracture.ts';
import { PLAIN, type Finish } from './finishes.ts';
import { cross, dot, hyp3, unit, type Vec3 } from './math.ts';
import { noise } from './shards.ts';
import { faceNormal, type Solid } from './solid.ts';
import { TEXTURES } from './textures.ts';

export interface Run { start: number; count: number; m: number; piece: number; fin: string }      // (fin: the finish it came with)
type Row = ArrayLike<number>;
/** The model as it is drawn: places, normals, maps, tint, surface, wheels, and the triangles. */
export interface Whole4 { P: Row; N: Row; U: Row; T: Row; S: Row; O: Row | null; I: Row; mats: string[]; runs: Run[] }
export interface Broken { piece: number; zone: Solid; key: string }
export interface Cut { pos: Float32Array; nor: Float32Array; uv: Float32Array; tint: Uint8Array; surf: Uint8Array; on: Uint8Array | null; idx: Uint16Array | Uint32Array; groups: [number, number, number][]; mats: string[]; lo: Vec3; hi: Vec3; c: Vec3; r: number }

export const toSrgb = (c: number, k: number) => ((c >> (16 - 8 * k)) & 255) / 255, linear = (x: number) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
// everything that shares a map and a treatment is drawn in one go; for what is painted that includes what is under the paint
export const keyOf = (n: string, f: Finish) => (f.over ? `${f.t}|c:${f.over.k}|${f.over.c.toString(16)}|${f.over.r}|${f.over.m}` : f.k === 'picture' ? `|picture|${n}` : `${f.t ?? ''}|${f.k ?? ''}`);
// what a piece shows where it has broken through, by its material in the physics
const CORE: Record<string, Finish> = {
  oak: { t: 'wood_broken', c: 0xd9b88c, r: 1 }, timber: { t: 'wood_broken', c: 0xffffff, r: 1 }, plywood: { t: 'wood_broken', c: 0xe6cfa4, r: 1 }, chipboard: { t: 'wood_broken', c: 0xc7a878, r: 1.1 }, mdf: { c: 0xb08a5e, r: 0.95 }, foam: { t: 'foam_broken', c: 0xefe2b4, r: 1 }, ceramic: { t: 'gypsum_broken', c: 0xfffdf8, r: 0.9 }, brick: { t: 'brick_broken', c: 0xffffff, r: 1 }, clay: { t: 'clay_broken', c: 0xffffff, r: 1 }, precast: { t: 'concrete_broken', c: 0xffffff, r: 1 }, concrete: { t: 'concrete_broken', c: 0xffffff, r: 1 }, granite: { t: 'granite_broken', c: 0xffffff, r: 1 }, gypsum: { t: 'gypsum_broken', c: 0xffffff, r: 1 }, castiron: { t: 'ironcast', c: 0x7b7d80, r: 1, m: 0.7 }, glass: { c: 0x8fc9b8, r: 0.08, m: 0.62, k: 'glass' }, float: { c: 0x7fc0ac, r: 0.06, m: 0.66, k: 'glass' }, acrylic: { c: 0xe8f1f4, r: 0.12, m: 0.5, k: 'glass' }, paper: { t: 'paper', c: 0xffffff, r: 1 }, soil: { t: 'soil', c: 0xffffff, r: 1 }, pvc: { c: 0x3a3c3f, r: 0.6 } };
const RAGGED: Record<string, [number, number]> = { oak: [0.022, 26], timber: [0.026, 24], plywood: [0.012, 34], chipboard: [0.008, 40], mdf: [0.004, 40], foam: [0.012, 20], paper: [0.008, 30] };        // how far a break wanders, m, and how quickly
type P2 = { x: number; y: number };
function fill4(p: P2[]): number[][] { const l = p.length; if (l > 2 && p[l - 1].x === p[0].x && p[l - 1].y === p[0].y) p.pop(); const v: number[] = []; for (const q of p) v.push(q.x, q.y); const t = Earcut.triangulate(v, [], 2), out: number[][] = []; for (let i = 0; i < t.length; i += 3) out.push([t[i], t[i + 1], t[i + 2]]); return out; }

export function createCutter() {
  // The buffers a cut model is put together in, used over and over. (A lorry in Max has a hundred thousand triangles, and it is made anew every time something comes off it.)
  const cup = { n: 0, room: 0, pos: new Float32Array(0), nor: new Float32Array(0), uv: new Float32Array(0), tint: new Uint8Array(0), surf: new Uint8Array(0), on: new Uint8Array(0) };
  function space(n: number) {
    if (n <= cup.room) return; const r = Math.max(65536, n, 2 * cup.room), f = (a: Float32Array, k: number) => { const b = new Float32Array(k * r); b.set(a); return b; }, u = (a: Uint8Array, k: number) => { const b = new Uint8Array(k * r); b.set(a); return b; };
    cup.pos = f(cup.pos, 3); cup.nor = f(cup.nor, 3); cup.uv = f(cup.uv, 2); cup.tint = u(cup.tint, 4); cup.surf = u(cup.surf, 4); cup.on = u(cup.on, 1); cup.room = r;
  }
  interface Pack { n: number; idx: Uint32Array; pos: Float32Array; nor: Float32Array; uv: Float32Array; tint: Uint8Array; surf: Uint8Array; on: Uint8Array }
  class Ints { a = new Uint32Array(4096); n = 0; want(k: number) { if (this.n + k > this.a.length) { const b = new Uint32Array(Math.max(this.n + k, 2 * this.a.length)); b.set(this.a); this.a = b; } } push(x: number) { if (this.n === this.a.length) this.want(1); this.a[this.n++] = x; } }
  const spare: Ints[] = [], packs = new WeakMap<Run, Pack>();
  let ASKED = new Int32Array(0), WHERE = new Int32Array(0), MARKED = new Int32Array(0), OUT = new Int32Array(0), NEAR = new Int32Array(0), seen4 = 0, mark4 = 0;
  // the corners one run of triangles uses, each once, and the run in terms of them: worked out the first time it is asked for
  function packOf(r: Run, I: ArrayLike<number>, take: (ids: number[]) => Omit<Pack, 'n' | 'idx'>): Pack {
    let p = packs.get(r); if (p) return p; const idx = new Uint32Array(r.count), ids: number[] = [], at = new Map<number, number>(); seen4++;
    for (let i = 0; i < r.count; i++) { const v = I[r.start + i]; let k: number; if (v < ASKED.length) { if (ASKED[v] !== seen4) { ASKED[v] = seen4; WHERE[v] = ids.length; ids.push(v); } k = WHERE[v]; } else { let q = at.get(v); if (q === undefined) { at.set(v, (q = ids.length)); ids.push(v); } k = q; } idx[i] = k; }
    packs.set(r, (p = { n: ids.length, idx, ...take(ids) })); return p;
  }
  const VS = 17; let VB = new Float64Array(VS * 2048), nb = 0, asked4 = 0, HB = new Float64Array(0);      // corners of the triangles being cut, 17 numbers each; and how far each is from every plane, where that has been asked
  function cutUp(base: Whole4, whole: Set<number>, broken: Broken[]): Cut {
    const { P, N, U, T, S, O, I } = base, names = [...base.mats], idx = new Map<number, Ints>(), nv = P.length / 3; let used = 0;
    const list = (m: number) => { let l = idx.get(m); if (!l) { l = spare[used] ??= new Ints(); used++; l.n = 0; idx.set(m, l); } return l; }; if (ASKED.length < nv) { ASKED = new Int32Array(nv); WHERE = new Int32Array(nv); MARKED = new Int32Array(nv); OUT = new Int32Array(nv); NEAR = new Int32Array(nv); seen4 = mark4 = 0; } cup.n = 0;
    const copy = (i: number): number => { if (cup.n >= cup.room) space(cup.n + 1); const k = cup.n++; cup.pos[3 * k] = P[3 * i]; cup.pos[3 * k + 1] = P[3 * i + 1]; cup.pos[3 * k + 2] = P[3 * i + 2]; cup.nor[3 * k] = N[4 * i] / 32767; cup.nor[3 * k + 1] = N[4 * i + 1] / 32767; cup.nor[3 * k + 2] = N[4 * i + 2] / 32767; cup.uv[2 * k] = U[2 * i]; cup.uv[2 * k + 1] = U[2 * i + 1]; for (let c = 0; c < 4; c++) { cup.tint[4 * k + c] = T[4 * i + c]; cup.surf[4 * k + c] = S[4 * i + c]; } cup.on[k] = O ? O[i] : 0; return k; };
    const take = (ids: number[]) => { const at = cup.n; space(at + ids.length); for (const i of ids) copy(i); const n = cup.n; cup.n = at; return { pos: cup.pos.slice(3 * at, 3 * n), nor: cup.nor.slice(3 * at, 3 * n), uv: cup.uv.slice(2 * at, 2 * n), tint: cup.tint.slice(4 * at, 4 * n), surf: cup.surf.slice(4 * at, 4 * n), on: cup.on.slice(at, n) }; };
    for (const r of base.runs) if (whole.has(r.piece)) { const b = packOf(r, I, take), q = b.idx, l = list(r.m), at = cup.n; space(at + b.n); cup.pos.set(b.pos, 3 * at); cup.nor.set(b.nor, 3 * at); cup.uv.set(b.uv, 2 * at); cup.tint.set(b.tint, 4 * at); cup.surf.set(b.surf, 4 * at); cup.on.set(b.on, at); cup.n = at + b.n; l.want(q.length); const a = l.a; let n = l.n; for (let i = 0; i < q.length; i++) a[n++] = at + q[i]; l.n = n; }
    const known = ++seen4, keep = (i: number) => { if (ASKED[i] !== known) { ASKED[i] = known; WHERE[i] = copy(i); } return WHERE[i]; };
    const corner = () => { if (VS * (nb + 1) > VB.length) { const b = new Float64Array(2 * VB.length); b.set(VB); VB = b; } return nb++; };
    const load = (i: number) => { const h = corner(), o = VS * h; VB[o] = P[3 * i]; VB[o + 1] = P[3 * i + 1]; VB[o + 2] = P[3 * i + 2]; VB[o + 3] = N[4 * i] / 32767; VB[o + 4] = N[4 * i + 1] / 32767; VB[o + 5] = N[4 * i + 2] / 32767; VB[o + 6] = U[2 * i]; VB[o + 7] = U[2 * i + 1]; for (let c = 0; c < 4; c++) { VB[o + 8 + c] = T[4 * i + c]; VB[o + 12 + c] = S[4 * i + c]; } VB[o + 16] = O ? O[i] : 0; return h; };
    const mid = (a: number, b: number, t: number) => { const h = corner(), o = VS * h, p = VS * a, q = VS * b; for (let k = 0; k < VS; k++) { const x = VB[p + k]; VB[o + k] = k < 8 || k === 11 ? x + (VB[q + k] - x) * t : x; } return h; };
    const put = (h: number) => { if (cup.n >= cup.room) space(cup.n + 1); const k = cup.n++, o = VS * h; cup.pos[3 * k] = VB[o]; cup.pos[3 * k + 1] = VB[o + 1]; cup.pos[3 * k + 2] = VB[o + 2]; cup.nor[3 * k] = VB[o + 3]; cup.nor[3 * k + 1] = VB[o + 4]; cup.nor[3 * k + 2] = VB[o + 5]; cup.uv[2 * k] = VB[o + 6]; cup.uv[2 * k + 1] = VB[o + 7]; for (let c = 0; c < 4; c++) { cup.tint[4 * k + c] = VB[o + 8 + c]; cup.surf[4 * k + c] = VB[o + 12 + c]; } cup.on[k] = VB[o + 16]; return k; };
    const stack: number[] = []; let poly: number[] = [], next: number[] = [];
    for (const { piece, zone, key } of broken) {
      const [amp, wave] = RAGGED[key] ?? [0, 1], planes = zone.f.map((f, q) => { const n = faceNormal(zone, f); return { n, d: dot(n, zone.v[f[0]]), tag: zone.tag[q] }; }).filter((p) => p.tag >= CRACK), cuts: [Vec3, Vec3][][] = planes.map(() => []), np = planes.length, quick = np < 31, lim = 1.7 * amp + 1e-7;
      const NX = planes.map((p) => p.n[0]), NY = planes.map((p) => p.n[1]), NZ = planes.map((p) => p.n[2]), ND = planes.map((p) => p.d);
      // both sides of a break follow the same wandering line, so they still fit each other
      const side = planes.map(({ n }) => (n[0] > 1e-6 || (Math.abs(n[0]) <= 1e-6 && (n[1] > 1e-6 || (Math.abs(n[1]) <= 1e-6 && n[2] > 0))) ? 1 : -1)), turn = planes.map(({ tag }) => (tag % 997) * 0.37);
      // (each corner is asked about many times over, by every triangle that has it: the answer is kept)
      const off = (h: number, q: number) => {
        const at = np * h + q; if (at < HB.length) { const had = HB[at]; if (had === had) return had; } const o = VS * h, x = VB[o], y = VB[o + 1], z = VB[o + 2], w = NX[q] * x + NY[q] * y + NZ[q] * z - ND[q] + (amp ? side[q] * amp * (noise(x * wave + turn[q], y * wave, z * wave) + 0.6 * noise(x * wave * 3.3, y * wave * 3.3 + turn[q], z * wave * 3.3)) : 0);
        if (at >= HB.length) { const b = new Float64Array(Math.max(4096, 2 * HB.length, at + 1)).fill(NaN); b.set(HB); HB = b; } HB[at] = w; if (at >= asked4) asked4 = at + 1; return w;
      }, plain4 = (o: number, q: number) => NX[q] * VB[o] + NY[q] * VB[o + 1] + NZ[q] * VB[o + 2] - ND[q];
      const now = ++mark4, look4 = (k: number) => { MARKED[k] = now; let out = 0, near = 0; const x = P[3 * k], y = P[3 * k + 1], z = P[3 * k + 2]; for (let q = 0; q < np; q++) { const h = NX[q] * x + NY[q] * y + NZ[q] * z - ND[q]; if (h > lim) out |= 1 << q; if (h > -1.7 * amp - 1e-7) near |= 1 << q; } OUT[k] = out; NEAR[k] = near; };
      for (const r of base.runs) if (r.piece === piece) {
        const l = list(r.m); for (let i = r.start; i < r.start + r.count; i += 3) {
          const k0 = I[i], k1 = I[i + 1], k2 = I[i + 2]; let near = false, dead = false;
          if (quick) { if (MARKED[k0] !== now) look4(k0); if (MARKED[k1] !== now) look4(k1); if (MARKED[k2] !== now) look4(k2); dead = (OUT[k0] & OUT[k1] & OUT[k2]) !== 0; near = (NEAR[k0] | NEAR[k1] | NEAR[k2]) !== 0; }
          else for (let q = 0; q < np; q++) { let all = true, some = false; for (const k of [k0, k1, k2]) { const h = NX[q] * P[3 * k] + NY[q] * P[3 * k + 1] + NZ[q] * P[3 * k + 2] - ND[q]; if (!(h > lim)) all = false; if (h > -1.7 * amp - 1e-7) some = true; } if (all) { dead = true; break; } if (some) near = true; }
          if (dead) continue; if (!near) { l.push(keep(k0)); l.push(keep(k1)); l.push(keep(k2)); continue; }
          // close to a break the surface is divided finely first
          if (asked4) HB.fill(NaN, 0, asked4); asked4 = nb = 0; stack.length = 0; stack.push(load(k0), load(k1), load(k2)); while (stack.length) {
            const t2 = stack.pop()!, t1 = stack.pop()!, t0 = stack.pop()!; if (amp) {
              const o0 = VS * t0, o1 = VS * t1, o2 = VS * t2, e0 = hyp3(VB[o0] - VB[o1], VB[o0 + 1] - VB[o1 + 1], VB[o0 + 2] - VB[o1 + 2]), e1 = hyp3(VB[o1] - VB[o2], VB[o1 + 1] - VB[o2 + 1], VB[o1 + 2] - VB[o2 + 2]), e2 = hyp3(VB[o2] - VB[o0], VB[o2 + 1] - VB[o0 + 1], VB[o2 + 2] - VB[o0 + 2]); let e = 0, far = 0; if (e0 > far) far = e0; if (e1 > far) { far = e1; e = 1; } if (e2 > far) { far = e2; e = 2; }
              if (far > 0.018 && stack.length < 180 && 3 * cup.n < 3e5) { let use = false; for (let q = 0; q < np; q++) { const a = plain4(o0, q), b = plain4(o1, q), c = plain4(o2, q); if (Math.min(a, b, c) < 1.7 * amp && Math.max(a, b, c) > -1.7 * amp) { use = true; break; } } if (use) { const a = e === 0 ? t0 : e === 1 ? t1 : t2, b = e === 0 ? t1 : e === 1 ? t2 : t0, c = e === 0 ? t2 : e === 1 ? t0 : t1, m = mid(a, b, 0.5); stack.push(a, m, c, m, b, c); continue; } }
            }
            poly.length = 0; poly.push(t0, t1, t2); for (let q = 0; q < np && poly.length; q++) {
              let clear = true; const n = poly.length; for (let k = 0; k < n; k++) if (!(off(poly[k], q) <= 0)) { clear = false; break; } if (clear) continue; next.length = 0; let a: Vec3 | null = null, c: Vec3 | null = null;
              for (let k = 0; k < n; k++) { const j = (k + 1) % n, hk = off(poly[k], q), hj = off(poly[j], q); if (hk <= 0) next.push(poly[k]); if ((hk <= 0) !== (hj <= 0)) { const v = mid(poly[k], poly[j], hk / (hk - hj)), o = VS * v; next.push(v); if (hk <= 0) a = [VB[o], VB[o + 1], VB[o + 2]]; else c = [VB[o], VB[o + 1], VB[o + 2]]; } } const w = poly; poly = next; next = w; if (a && c) cuts[q].push([a, c]);
            }
            if (poly.length < 3) continue; const first = put(poly[0]); let last = put(poly[1]); for (let k = 2; k < poly.length; k++) { const v = put(poly[k]); l.push(first); l.push(last); l.push(v); last = v; }
          }
        }
      }
      // and closed along every cut with what is inside
      const f = CORE[key] ?? PLAIN, k = keyOf('', f), T2 = f.t ? TEXTURES[f.t] ?? { w: 1, h: 1 } : { w: 1, h: 1 }; let m = names.indexOf(k); if (m < 0) m = names.push(k) - 1; const look = [...[0, 1, 2].map((q) => 255 * Math.sqrt(linear(toSrgb(f.c, q)))), 235, f.r * 127.5, 255 * (f.m ?? 0), 0, 0];
      planes.forEach(({ n }, q) => {
        if (cuts[q].length < 3) return; const near = cuts[q].every(([a]) => Math.abs(a[0]) < 4.9 && Math.abs(a[1]) < 4.9 && Math.abs(a[2]) < 4.9), id = (p: Vec3): number | string => (near ? (Math.round(p[0] * 2e4) + 1e5) * 4e10 + (Math.round(p[1] * 2e4) + 1e5) * 2e5 + Math.round(p[2] * 2e4) + 1e5 : `${Math.round(p[0] * 2e4)}|${Math.round(p[1] * 2e4)}|${Math.round(p[2] * 2e4)}`), next2 = new Map<number | string, [Vec3, Vec3]>(); for (const e of cuts[q]) next2.set(id(e[1]), [e[1], e[0]]); const ax = unit(Math.abs(n[1]) < 0.9 ? cross([0, 1, 0], n) : cross([1, 0, 0], n)), ay = cross(n, ax), l = list(m);
        while (next2.size) {
          const first = next2.keys().next().value as number | string, loop: Vec3[] = []; let g = first; for (let guard = 0; guard < 6000; guard++) { const e = next2.get(g); if (!e) break; next2.delete(g); loop.push(e[0]); g = id(e[1]); if (g === first) break; } if (loop.length < 3) continue; const flat = loop.map((p) => ({ x: dot(p, ax), y: dot(p, ay) })); let tris: number[][]; try { tris = fill4(flat); } catch { continue; }
          nb = 0; const at = loop.map((p, i) => { const h = corner(); VB.set([...p, ...n, flat[i].x / T2.w, flat[i].y / T2.h, ...look, 0], VS * h); return put(h); }); for (const [i, j, h] of tris) { const a = flat[i], c = flat[j], e = flat[h]; l.push(at[i]); if ((c.x - a.x) * (e.y - a.y) - (c.y - a.y) * (e.x - a.x) > 0) { l.push(at[j]); l.push(at[h]); } else { l.push(at[h]); l.push(at[j]); } }
        }
      });
    }
    const n = cup.n; let many = 0; idx.forEach((l) => { many += l.n; }); const all = n > 65535 ? new Uint32Array(many) : new Uint16Array(many), groups: [number, number, number][] = []; let at = 0; idx.forEach((l, m) => { if (l.n) { groups.push([at, l.n, m]); all.set(l.a.subarray(0, l.n), at); at += l.n; } });
    // (the box round it, as three.js would work it out)
    const p = cup.pos, lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < 3 * n; i += 3) for (let k = 0; k < 3; k++) { const x = p[i + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
    const c: Vec3 = n ? [(lo[0] + hi[0]) * 0.5, (lo[1] + hi[1]) * 0.5, (lo[2] + hi[2]) * 0.5] : [0, 0, 0]; let r2 = 0; for (let i = 0; i < 3 * n; i += 3) { const x = p[i] - c[0], y = p[i + 1] - c[1], z = p[i + 2] - c[2], d = x * x + y * y + z * z; if (d > r2) r2 = d; }
    return { pos: cup.pos.slice(0, 3 * n), nor: cup.nor.slice(0, 3 * n), uv: cup.uv.slice(0, 2 * n), tint: cup.tint.slice(0, 4 * n), surf: cup.surf.slice(0, 4 * n), on: O ? cup.on.slice(0, n) : null, idx: all, groups, mats: names, lo, hi, c, r: Math.sqrt(r2) };
  }
  return { cutUp };
}
