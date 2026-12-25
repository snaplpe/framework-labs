// Where light finds its way: the arithmetic behind sky.ts, with nothing of the page in it, so that it can run beside it (see sky.worker.ts).
//
// The space round what has been built is cut into cells. From every cell near a surface lines go out in all directions: one that gets away brings the light of the sky, or of the ground
// outside; one that meets a wall brings back some of the light that wall had when it was last looked at, and of the sun if the sun falls on it. After a few rounds the light has gone from
// wall to wall and settled. What is kept for each cell is how much light it gets and from which side mostly: four numbers. Four more say the same of the light of long ceiling lamps, when
// there are any and it is dark: there can be any number of them, and what they give goes from wall to wall just the same.
import type { Vec3 } from './math.ts';

// What the light sees of a part: a box, and how much of the light it stops. Packed as 16 numbers: middle, three axes, half sizes, how much it stops.
export type Shades = Float32Array;
export interface Lit { n: Vec3; lo: Vec3; cell: number; data: Uint16Array; round: number; calm: boolean; lamps: boolean }      // lamps: the light of the lamps follows after that of the sky, in as many cells again
export const GROUND = 0.42, OPEN: [number, number] = [(1 + GROUND) / 2, (1 - GROUND) / 2];      // what the ground outside is worth beside the sky; how much light there is out in the open, and how much more from above
const ALBEDO = 0.56, SUN = 1.45, ROUNDS = 12, SETS = 16;

// A lamp: its middle, half its length as an arrow, how strong it is. It shines downwards, and a little to the sides.
export type Tubes = Float32Array; export const TUBE = 7;
export interface Solver { set(list: Shades, sun: Vec3, tubes?: Tubes): void; step(): Lit | null; readonly calm: boolean }
export function createSolver(fine: boolean): Solver {
  const rays = fine ? 34 : 24, most: Vec3 = fine ? [98, 42, 86] : [80, 36, 70], least = fine ? 0.165 : 0.2, far = 126, pad = 3;
  // evenly spread directions, in several sets each turned its own way: neighbours look along different lines, and what they saw is then shared out
  const D = new Float32Array(3 * SETS * rays), O = new Int8Array(3 * SETS * rays * far);
  for (let q = 0; q < SETS; q++) {
    const a = q * 2.0944 + 0.4, b = Math.acos(1 - 2 * ((q * 0.618 + 0.21) % 1)), c = q * 1.3, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
    for (let i = 0; i < rays; i++) {
      const y = 1 - 2 * (i + 0.5) / rays, r = Math.sqrt(1 - y * y), t = i * 2.399963; let v = [r * Math.cos(t), y, r * Math.sin(t)]; v = [ca * v[0] - sa * v[1], sa * v[0] + ca * v[1], v[2]]; v = [v[0], cb * v[1] - sb * v[2], sb * v[1] + cb * v[2]]; v = [cc * v[0] - sc * v[2], v[1], sc * v[0] + cc * v[2]];
      const e = q * rays + i; D.set(v, 3 * e); walk(v as Vec3, O, 3 * e * far);
    }
  }
  function walk(d: Vec3, o: Int8Array, at: number) { const m = Math.max(Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2])) || 1; for (let s = 0; s < far; s++) for (let k = 0; k < 3; k++) o[at + 3 * s + k] = Math.floor(0.5 + d[k] / m * (s + 1)); }

  let nx = 0, ny = 0, nz = 0, cell = least, lo: Vec3 = [0, 0, 0], op = new Float32Array(0), gap = new Uint8Array(0), near = new Uint8Array(0), sunny = new Float32Array(0), E = new Float32Array(0), G = new Float32Array(0), tmp = new Float32Array(0), had: { lo: Vec3; n: Vec3; cell: number; E: Float32Array; E2: Float32Array | null } | null = null;
  let tubes: Tubes = new Float32Array(0), lit = false, E2 = new Float32Array(0), G2 = new Float32Array(0), D2 = new Float32Array(0);      // the same for the lamps: what a cell has, had, and gets from them directly
  const at = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  function lay(L: Shades) {
    const N0 = L.length / 16, a: Vec3 = [1e9, 1e9, 1e9], b: Vec3 = [-1e9, -1e9, -1e9], e = [0, 0, 0]; const reach = (o: number) => { for (let k = 0; k < 3; k++) e[k] = Math.abs(L[o + 3 + k]) * L[o + 12] + Math.abs(L[o + 6 + k]) * L[o + 13] + Math.abs(L[o + 9 + k]) * L[o + 14]; };
    for (let i = 0; i < N0; i++) { const o = 16 * i; reach(o); for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k], L[o + k] - e[k]); b[k] = Math.max(b[k], L[o + k] + e[k]); } }
    if (!N0) { a[0] = a[2] = -1; b[0] = b[2] = 1; } a[1] = 0; b[1] = Math.max(b[1], 1); cell = least; for (const k of [0, 2]) cell = Math.max(cell, (b[k] - a[k]) / (most[k] - 2 * pad));
    // (something tall gets more of them one above the other than a house does: what counts is how many there are in all)
    const size = () => [0, 1, 2].map((k) => Math.ceil((b[k] - a[k]) / cell) + (k === 1 ? pad + 1 : 2 * pad)); let n = size(); while (n[1] > 122 || n[0] * n[1] * n[2] > most[0] * most[1] * most[2]) { cell *= 1.03; n = size(); } [nx, ny, nz] = n; lo = [(a[0] + b[0]) / 2 - nx * cell / 2, -cell, (a[2] + b[2]) / 2 - nz * cell / 2]; const N = nx * ny * nz;
    if (op.length !== N) { op = new Float32Array(N); gap = new Uint8Array(N); near = new Uint8Array(N); sunny = new Float32Array(N); E = new Float32Array(4 * N); G = new Float32Array(4 * N); tmp = new Float32Array(4 * N); } else { op.fill(0); near.fill(0); sunny.fill(0); }
    if (lit && E2.length !== 4 * N) { E2 = new Float32Array(4 * N); G2 = new Float32Array(4 * N); D2 = new Float32Array(4 * N); }
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) op[at(x, 0, z)] = 1;                       // the floor
    for (let i = 0; i < N0; i++) {                            // each box darkens the cells it passes through by how much of them it fills across
      const o = 16 * i, h = [L[o + 12], L[o + 13], L[o + 14]], s = [...h].sort((p, q) => q - p), t = L[o + 15] * Math.min(1, 2 * s[0] / cell) * Math.min(1, 2 * s[1] / cell); if (t < 0.02) continue; reach(o);
      const r = cell * 0.5, m = h.map((v, j) => Math.max(v + 0.3 * r, 1.02 * r * (Math.abs(L[o + 3 + 3 * j]) + Math.abs(L[o + 4 + 3 * j]) + Math.abs(L[o + 5 + 3 * j])))), i0 = [0, 1, 2].map((k) => Math.max(0, Math.floor((L[o + k] - e[k] - r - lo[k]) / cell))), i1 = [0, 1, 2].map((k) => Math.min(n[k] - 1, Math.floor((L[o + k] + e[k] + r - lo[k]) / cell)));
      for (let z = i0[2]; z <= i1[2]; z++) for (let y = i0[1]; y <= i1[1]; y++) for (let x = i0[0]; x <= i1[0]; x++) {
        const px = lo[0] + (x + 0.5) * cell - L[o], py = lo[1] + (y + 0.5) * cell - L[o + 1], pz = lo[2] + (z + 0.5) * cell - L[o + 2]; let ok = true; for (let j = 0; j < 3 && ok; j++) ok = Math.abs(px * L[o + 3 + 3 * j] + py * L[o + 4 + 3 * j] + pz * L[o + 5 + 3 * j]) <= m[j]; if (ok) { const q = at(x, y, z); op[q] = 1 - (1 - op[q]) * (1 - t); }
      }
    }
  }
  // how many cells there are in every direction before anything is met: lines cross open space in leaps
  function clear() {
    const N = nx * ny * nz, X = nx, XY = nx * ny; for (let i = 0; i < N; i++) gap[i] = op[i] > 0.01 ? 0 : 60;
    for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
      let g = gap[i]; if (!g) continue; const l = x > 0, r = x < nx - 1, f = y > 0, b = y < ny - 1; if (l) g = Math.min(g, gap[i - 1] + 1); if (f) { g = Math.min(g, gap[i - X] + 1); if (l) g = Math.min(g, gap[i - X - 1] + 1); if (r) g = Math.min(g, gap[i - X + 1] + 1); }
      if (z > 0) { const j = i - XY; g = Math.min(g, gap[j] + 1); if (l) g = Math.min(g, gap[j - 1] + 1); if (r) g = Math.min(g, gap[j + 1] + 1); if (f) { g = Math.min(g, gap[j - X] + 1); if (l) g = Math.min(g, gap[j - X - 1] + 1); if (r) g = Math.min(g, gap[j - X + 1] + 1); } if (b) { g = Math.min(g, gap[j + X] + 1); if (l) g = Math.min(g, gap[j + X - 1] + 1); if (r) g = Math.min(g, gap[j + X + 1] + 1); } } gap[i] = g;
    }
    for (let z = nz - 1, i = N - 1; z >= 0; z--) for (let y = ny - 1; y >= 0; y--) for (let x = nx - 1; x >= 0; x--, i--) {
      let g = gap[i]; if (!g) continue; const l = x > 0, r = x < nx - 1, f = y > 0, b = y < ny - 1; if (r) g = Math.min(g, gap[i + 1] + 1); if (b) { g = Math.min(g, gap[i + X] + 1); if (l) g = Math.min(g, gap[i + X - 1] + 1); if (r) g = Math.min(g, gap[i + X + 1] + 1); }
      if (z < nz - 1) { const j = i + XY; g = Math.min(g, gap[j] + 1); if (l) g = Math.min(g, gap[j - 1] + 1); if (r) g = Math.min(g, gap[j + 1] + 1); if (f) { g = Math.min(g, gap[j - X] + 1); if (l) g = Math.min(g, gap[j - X - 1] + 1); if (r) g = Math.min(g, gap[j - X + 1] + 1); } if (b) { g = Math.min(g, gap[j + X] + 1); if (l) g = Math.min(g, gap[j + X - 1] + 1); if (r) g = Math.min(g, gap[j + X + 1] + 1); } } gap[i] = g;
    }
    for (let i = 0; i < N; i++) near[i] = gap[i] <= 3 ? 1 : 0;       // only what lies near a surface is ever asked for
  }
  function begin() {                                          // what was known of the light before is a good beginning
    for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i += 4) {
      let j = -1; if (had) { const p = Math.floor((lo[0] + (x + 0.5) * cell - had.lo[0]) / had.cell), q = Math.floor((lo[1] + (y + 0.5) * cell - had.lo[1]) / had.cell), r = Math.floor((lo[2] + (z + 0.5) * cell - had.lo[2]) / had.cell); if (p >= 0 && q >= 0 && r >= 0 && p < had.n[0] && q < had.n[1] && r < had.n[2]) j = 4 * (p + had.n[0] * (q + had.n[1] * r)); }
      if (j >= 0) { const e = had!.E; G[i] = e[j]; G[i + 1] = e[j + 1]; G[i + 2] = e[j + 2]; G[i + 3] = e[j + 3]; } else { G[i] = OPEN[0]; G[i + 1] = 0; G[i + 2] = OPEN[1]; G[i + 3] = 0; }
      if (lit) { const e = had?.E2; for (let k = 0; k < 4; k++) G2[i + k] = j >= 0 && e ? e[j + k] : 0; }
    }
  }
  // what the lamps give a cell directly: each is looked at from there at two points along it, through whatever stands between
  function shine(x: number, y: number, z: number, i: number) {
    const f = 4 * i, px = lo[0] + (x + 0.5) * cell, py = lo[1] + (y + 0.5) * cell, pz = lo[2] + (z + 0.5) * cell; let c0 = 0, cx = 0, cy = 0, cz = 0;
    for (let q = 0; q < tubes.length; q += TUBE) for (const h of [-0.55, 0.55]) {
      const dx = tubes[q] + h * tubes[q + 3] - px, dy = tubes[q + 1] + h * tubes[q + 4] - py, dz = tubes[q + 2] + h * tubes[q + 5] - pz, d2 = dx * dx + dy * dy + dz * dz; if (d2 > 90 || dy < -0.3) continue; const d = Math.sqrt(d2) || 1e-3;
      let T = 1; const n = Math.floor((d - 1.3 * cell) / cell); for (let s = 1; s <= n && T > 0.03; s++) { const k = s * cell / d, a = Math.floor(x + 0.5 + dx * k / cell), b = Math.floor(y + 0.5 + dy * k / cell), c = Math.floor(z + 0.5 + dz * k / cell); if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) break; const j = a + nx * (b + ny * c), g = gap[j]; if (g > 1) { s += g - 2 > 0 ? g - 2 : 0; continue; } T *= 1 - op[j]; } if (T <= 0.03) continue;
      const e = 0.5 * tubes[q + 6] * T * (0.22 + 0.78 * Math.max(0, dy / d)) / Math.max(0.16, d2); c0 += 0.35 * e; cx += 0.65 * e * dx / d; cy += 0.65 * e * dy / d; cz += 0.65 * e * dz / d;
    }
    D2[f] = c0; D2[f + 1] = cx; D2[f + 2] = cy; D2[f + 3] = cz;
  }
  function gather(x: number, y: number, z: number, i: number, set: number) {
    let c0 = 0, cx = 0, cy = 0, cz = 0, b0 = 0, bx = 0, by = 0, bz = 0; const g0 = gap[i] || 1;
    for (let r = 0; r < rays; r++) {
      const e = set * rays + r, d0 = D[3 * e], d1 = D[3 * e + 1], d2 = D[3 * e + 2], o = 3 * e * far - 3; let T = 1, L = 0, M = 0, s = g0;
      for (;;) {
        if (s > far) { L += T * (d1 > 0 ? 1 : GROUND); break; } const w = o + 3 * s, p = x + O[w], q = y + O[w + 1], c = z + O[w + 2]; if (p < 0 || q < 0 || c < 0 || p >= nx || q >= ny || c >= nz) { L += T * (d1 > 0 ? 1 : GROUND); break; }
        const j = p + nx * (q + ny * c), a = op[j]; if (a <= 0.01) { s += gap[j]; continue; }
        const l = s > 1 ? x + O[w - 3] + nx * (y + O[w - 2] + ny * (z + O[w - 1])) : i, f = 4 * l; L += T * a * ALBEDO * (Math.max(0, G[f] - 0.75 * (G[f + 1] * d0 + G[f + 2] * d1 + G[f + 3] * d2)) + 0.55 * SUN * sunny[l]); if (lit) M += T * a * ALBEDO * Math.max(0, G2[f] - 0.75 * (G2[f + 1] * d0 + G2[f + 2] * d1 + G2[f + 3] * d2)); T *= 1 - a; if (T < 0.02) break; s++;
      }
      c0 += L; cx += L * d0; cy += L * d1; cz += L * d2; if (lit) { b0 += M; bx += M * d0; by += M * d1; bz += M * d2; }
    }
    const w = 1 / rays, f = 4 * i; if (lit) { E2[f] = D2[f] + b0 * w; E2[f + 1] = D2[f + 1] + 2 * bx * w; E2[f + 2] = D2[f + 2] + 2 * by * w; E2[f + 3] = D2[f + 3] + 2 * bz * w; } E[f] = c0 * w; E[f + 1] = 2 * cx * w; E[f + 2] = 2 * cy * w; E[f + 3] = 2 * cz * w;
  }
  const shut = (i: number) => op[i] > 0.5;
  function spread(E: Float32Array, step: number, n: number, c: (x: number, y: number, z: number) => number) {     // shares out along one axis, never through anything solid
    tmp.set(E); for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
      if (!near[i] || shut(i)) continue; const q = c(x, y, z), p = q > 0 && near[i - step] && !shut(i - step), r = q < n - 1 && near[i + step] && !shut(i + step); if (!p && !r) continue;
      const w = 1 / (2 + (p ? 1 : 0) + (r ? 1 : 0)); for (let k = 0; k < 4; k++) E[4 * i + k] = w * (2 * tmp[4 * i + k] + (p ? tmp[4 * (i - step) + k] : 0) + (r ? tmp[4 * (i + step) + k] : 0));
    }
  }
  function close(E: Float32Array, dark: number) {                                          // cells inside something solid take on what their open neighbours have (the darker the more), for those who look at it blurred
    const got = tmp; got.fill(0); for (let pass = 0; pass < 2; pass++) for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
      if (!shut(i) || got[i]) continue; let n = 0, a = 0, b = 0, c = 0, d = 0; for (let k = 0; k < 6; k++) { const p = x + (k === 0 ? 1 : k === 1 ? -1 : 0), q = y + (k === 2 ? 1 : k === 3 ? -1 : 0), r = z + (k === 4 ? 1 : k === 5 ? -1 : 0); if (p < 0 || q < 0 || r < 0 || p >= nx || q >= ny || r >= nz) continue; const j = at(p, q, r); if (shut(j) && !(pass && got[j] === 1)) continue; const v = dark + E[4 * j], w = fine ? 1 / (v * v) : 1 / v; n += w; a += w * E[4 * j]; b += w * E[4 * j + 1]; c += w * E[4 * j + 2]; d += w * E[4 * j + 3]; }
      if (n) { got[i] = pass + 1; E[4 * i] = a / n; E[4 * i + 1] = b / n; E[4 * i + 2] = c / n; E[4 * i + 3] = d / n; } else { E[4 * i] = 2.5 * dark; E[4 * i + 1] = E[4 * i + 2] = E[4 * i + 3] = 0; }
    }
  }
  const f32 = new Float32Array(1), i32 = new Int32Array(f32.buffer), half = (v: number) => { f32[0] = v; const x = i32[0], s = (x >> 16) & 0x8000, e = ((x >> 23) & 255) - 112; return e <= 0 ? s : e >= 31 ? s | 0x7bff : s | (e << 10) | ((x >> 13) & 0x3ff); };

  let job: Generator<Lit | null> | null = null, next: { list: Shades; sun: Vec3; tubes: Tubes } | null = null, round = ROUNDS;
  function* work(todo: { list: Shades; sun: Vec3; tubes: Tubes } | null): Generator<Lit | null> {
    if (todo) {
      tubes = todo.tubes; lit = tubes.length > 0; lay(todo.list); yield null; clear(); begin(); yield null; const o = new Int8Array(3 * far); walk(todo.sun, o, 0);
      for (let z = 0, i = 0; z < nz; z++) { for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) if (near[i] && !shut(i)) { let T = 1; for (let s = gap[i] || 1; s <= far;) { const p = x + o[3 * s - 3], q = y + o[3 * s - 2], r = z + o[3 * s - 1]; if (p < 0 || r < 0 || q < 0 || p >= nx || q >= ny || r >= nz) break; const j = p + nx * (q + ny * r); if (gap[j]) { s += gap[j]; continue; } T *= 1 - op[j]; if (T < 0.02) { T = 0; break; } s++; } sunny[i] = T; if (lit) shine(x, y, z, i); } if (z % (lit ? 2 : 6) === 1) yield null; }
    } else { G.set(E); if (lit) G2.set(E2); }
    for (let z = 0, i = 0; z < nz; z++) { for (let y = 0; y < ny; y++) { for (let x = 0; x < nx; x++, i++) { if (near[i] && !shut(i)) gather(x, y, z, i, ((x & 1) + 2 * (y & 1) + 4 * (z & 1) + 8 * ((x >> 1) + (y >> 1) + (z >> 1) & 1) + 5 * round) % SETS); else if (!shut(i)) { const c = at(Math.min(nx - 1, x - (x % 3) + 1), Math.min(ny - 1, y - (y % 3) + 1), Math.min(nz - 1, z - (z % 3) + 1)); if (c >= i || near[c] || shut(c)) gather(x, y, z, i, (5 * round) % SETS); else for (let k = 0; k < 4; k++) { E[4 * i + k] = E[4 * c + k]; if (lit) E2[4 * i + k] = E2[4 * c + k]; } } } if (y % 8 === 7) yield null; } }
    for (const e of lit ? [E, E2] : [E]) for (let k = 0; k < 2; k++) { spread(e, 1, nx, (x) => x); spread(e, nx, ny, (_x, y) => y); spread(e, nx * ny, nz, (_x, _y, z) => z); yield null; }
    const b = todo ? 0.75 : round < 4 ? 1 : 1 / (round - 2); if (b < 1) for (let i = 0; i < E.length; i++) { E[i] = G[i] + (E[i] - G[i]) * b; if (lit) E2[i] = G2[i] + (E2[i] - G2[i]) * b; } close(E, 0.02); if (lit) { yield null; close(E2, 0.004); } yield null;
    had = { lo: [...lo], n: [nx, ny, nz], cell, E: E.slice(), E2: lit ? E2.slice() : null }; const data = new Uint16Array(E.length * (lit ? 2 : 1)); for (let i = 0, j = 0; j < op.length; j++) { const s = fine && shut(j); for (let k = 0; k < 4; k++, i++) { data[i] = s && k === 0 ? half(-Math.max(1e-3, E[i])) : half(E[i]); if (lit) data[E.length + i] = s && k === 0 ? half(-Math.max(1e-4, E2[i])) : half(E2[i]); } }
    yield { n: [nx, ny, nz], lo: [...lo], cell, data, round, calm: round >= ROUNDS, lamps: lit };
  }
  return {
    set(list, sun, tubes = new Float32Array(0)) { next = { list, sun, tubes }; round = 0; },
    // a small piece of the work; now and then it comes to something
    step() { if (!job) { if (next) { job = work(next); next = null; round = 1; } else if (round < ROUNDS) { round++; job = work(null); } else return null; } const r = job.next(); if (r.done) { job = null; return null; } return r.value; },
    get calm() { return !job && !next && round >= ROUNDS; },
  };
}
