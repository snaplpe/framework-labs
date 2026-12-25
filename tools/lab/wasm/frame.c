// The number work of the structural solver (src/components/lab/engine/structure.ts, where it is explained), for speed. The same steps in the same order, so that the
// answers are the same to the last few digits. Everything it needs lies in one block of memory per assembly; `S` says where. Build: tools/lab/wasm/build.sh
#include <wasm_simd128.h>
typedef double f64; typedef int i32; typedef unsigned char u8;
#define EXPORT(n) __attribute__((export_name(#n))) n
typedef struct {
  i32 n, m, nb, moving, factors, its, spare0, spare1;
  i32 *order, *colPtr, *rows, *updPtr, *up, *ia, *ib, *pa, *pb, *off; u8 *soft, *inK, *foot;
  f64 *Ga, *Gb, *D, *Dt, *cap, *Lo, *Dg, *Lt, *mass, *I, *q, *v, *acc, *res, *dq, *q0, *v0, *f, *y, *loc, *set, *drag, *p, *slip, *press, *T, *V, *grip, *give, *left, *len, *wide, *util, *tension, *shear, *moment, *pull, *push, *kp, *kslip, *kpress;
  f64 dt, cm, ck, GAMMA, BETA, VISCOUS, AIRY, SOFT, OPEN, EASE, G, first;
} S;
static inline f64 sq(f64 x) { return __builtin_sqrt(x); }
static inline f64 ab(f64 x) { return __builtin_fabs(x); }
static inline f64 mx(f64 a, f64 b) { return a > b ? a : b; }
static inline f64 mn(f64 a, f64 b) { return a < b ? a : b; }
static inline f64 sg(f64 x) { return x > 0 ? 1 : x < 0 ? -1 : 0; }
static void zero(f64 *a, i32 n) { for (i32 i = 0; i < n; i++) a[i] = 0; }
// T += s x (row of 6)
static inline void axpy6(f64 *t, f64 s, const f64 *x) { v128_t k = wasm_f64x2_splat(s); for (i32 i = 0; i < 6; i += 2) wasm_v128_store(t + i, wasm_f64x2_add(wasm_v128_load(t + i), wasm_f64x2_mul(k, wasm_v128_load(x + i)))); }

static void factor(S *s, f64 inertia, f64 viscous) {
  i32 n = s->n, m = s->m; f64 *Lo = s->Lo, *Dg = s->Dg, *Ga = s->Ga, *Gb = s->Gb; s->factors++; s->moving = inertia == s->cm; zero(Lo, 36 * s->nb); zero(Dg, 36 * n);
  for (i32 k = 0; k < n; k++) { i32 o = s->order[k]; f64 *d = Dg + 36 * k, *I = s->I + 9 * o; d[0] = d[7] = d[14] = s->mass[o] * inertia; for (i32 r = 0; r < 3; r++) for (i32 c = 0; c < 3; c++) d[6 * (r + 3) + c + 3] = I[3 * r + c] * inertia; }
  for (i32 e = 0; e < m; e++) {
    const f64 *ga = Ga + 36 * e, *gb = Gb + 36 * e; i32 two = s->pb[e] >= 0, flip = s->pa[e] <= s->pb[e], sf = s->soft[e]; f64 *da = Dg + 36 * s->pa[e], *db = Dg + 36 * s->pb[e], *lo = Lo + 36 * s->off[e];
    if (sf == 1 || sf == 3) {
      f64 KA[36], KB[36]; zero(KA, 36); zero(KB, 36); const f64 *dt = s->Dt + 36 * e;
      for (i32 r = 0; r < 6; r++) for (i32 k = 0; k < 6; k++) { f64 x = dt[6 * r + k] * viscous; if (x != 0) { axpy6(KA + 6 * r, x, ga + 6 * k); axpy6(KB + 6 * r, x, gb + 6 * k); } }
      for (i32 r = 0; r < 6; r++) for (i32 i = 0; i < 6; i++) { f64 x = ga[6 * r + i], y = gb[6 * r + i]; axpy6(da + 6 * i, x, KA + 6 * r); if (two) { axpy6(db + 6 * i, y, KB + 6 * r); if (flip) axpy6(lo + 6 * i, y, KA + 6 * r); else axpy6(lo + 6 * i, x, KB + 6 * r); } }
      continue;
    }
    f64 w = (sf == 2 ? s->OPEN : 1) * viscous; const f64 *hi = flip ? gb : ga, *lw = flip ? ga : gb;
    for (i32 r = 0; r < 6; r++) { f64 k = s->D[6 * e + r] * w; if (k == 0) continue; for (i32 i = 0; i < 6; i++) { f64 x = k * ga[6 * r + i]; if (x != 0) axpy6(da + 6 * i, x, ga + 6 * r); if (two) { f64 y = k * gb[6 * r + i], z = k * hi[6 * r + i]; if (y != 0) axpy6(db + 6 * i, y, gb + 6 * r); if (z != 0) axpy6(lo + 6 * i, z, lw + 6 * r); } } }
  }
  for (i32 k = 0; k < n; k++) {
    f64 *d = Dg + 36 * k;
    for (i32 c = 0; c < 6; c++) { f64 t = d[7 * c]; for (i32 j = 0; j < c; j++) t -= d[6 * c + j] * d[6 * c + j]; f64 l = sq(t > 1e-9 ? t : 1e-9); d[7 * c] = l; for (i32 r = c + 1; r < 6; r++) { f64 u = d[6 * r + c]; for (i32 j = 0; j < c; j++) u -= d[6 * r + j] * d[6 * c + j]; d[6 * r + c] = u / l; } }
    f64 l00 = 1 / d[0], l10 = d[6], l11 = 1 / d[7], l20 = d[12], l21 = d[13], l22 = 1 / d[14], l30 = d[18], l31 = d[19], l32 = d[20], l33 = 1 / d[21], l40 = d[24], l41 = d[25], l42 = d[26], l43 = d[27], l44 = 1 / d[28], l50 = d[30], l51 = d[31], l52 = d[32], l53 = d[33], l54 = d[34], l55 = 1 / d[35];
    i32 c0 = s->colPtr[k], c1 = s->colPtr[k + 1];
    for (f64 *b = Lo + 36 * c0, *end = Lo + 36 * c1; b < end; b += 6) {
      f64 x0 = b[0] * l00, x1 = (b[1] - x0 * l10) * l11, x2 = (b[2] - x0 * l20 - x1 * l21) * l22, x3 = (b[3] - x0 * l30 - x1 * l31 - x2 * l32) * l33, x4 = (b[4] - x0 * l40 - x1 * l41 - x2 * l42 - x3 * l43) * l44;
      b[0] = x0; b[1] = x1; b[2] = x2; b[3] = x3; b[4] = x4; b[5] = (b[5] - x0 * l50 - x1 * l51 - x2 * l52 - x3 * l53 - x4 * l54) * l55;
    }
    // (the blocks of this column turned on their side, so that the updates run along rows)
    for (i32 b = c0; b < c1; b++) { const f64 *a = Lo + 36 * b; f64 *t = s->Lt + 36 * (b - c0); for (i32 r = 0; r < 6; r++) for (i32 c = 0; c < 6; c++) t[6 * c + r] = a[6 * r + c]; }
    for (i32 u = s->updPtr[k]; u < s->updPtr[k + 1]; u++) {
      i32 t = s->up[3 * u]; const f64 *x = Lo + 36 * s->up[3 * u + 1], *y = s->Lt + 36 * (s->up[3 * u + 2] - c0); f64 *w = t < 0 ? Dg + 36 * (-1 - t) : Lo + 36 * t;
      for (i32 r = 0; r < 6; r++, x += 6, w += 6) {
        v128_t a0 = wasm_v128_load64_splat(x), a1 = wasm_v128_load64_splat(x + 1), a2 = wasm_v128_load64_splat(x + 2), a3 = wasm_v128_load64_splat(x + 3), a4 = wasm_v128_load64_splat(x + 4), a5 = wasm_v128_load64_splat(x + 5);
        for (i32 c = 0; c < 6; c += 2) {
          v128_t z = wasm_f64x2_add(wasm_f64x2_add(wasm_f64x2_mul(a0, wasm_v128_load(y + c)), wasm_f64x2_mul(a1, wasm_v128_load(y + 6 + c))), wasm_f64x2_add(wasm_f64x2_add(wasm_f64x2_mul(a2, wasm_v128_load(y + 12 + c)), wasm_f64x2_mul(a3, wasm_v128_load(y + 18 + c))), wasm_f64x2_add(wasm_f64x2_mul(a4, wasm_v128_load(y + 24 + c)), wasm_f64x2_mul(a5, wasm_v128_load(y + 30 + c)))));
          wasm_v128_store(w + c, wasm_f64x2_sub(wasm_v128_load(w + c), z));
        }
      }
    }
  }
  for (i32 e = 0; e < m; e++) s->inK[e] = s->soft[e];
}

static void solve(S *s, const f64 *r, f64 *x) {
  i32 n = s->n; f64 *y = s->y, *Dg = s->Dg, *Lo = s->Lo;
  for (i32 k = 0; k < n; k++) { i32 o = 6 * s->order[k]; for (i32 c = 0; c < 6; c++) y[6 * k + c] = r[o + c]; }
  for (i32 k = 0; k < n; k++) {
    f64 *d = Dg + 36 * k, *o = y + 6 * k; for (i32 c = 0; c < 6; c++) { f64 t = o[c]; for (i32 j = 0; j < c; j++) t -= d[6 * c + j] * o[j]; o[c] = t / d[7 * c]; }
    v128_t o0 = wasm_v128_load(o), o1 = wasm_v128_load(o + 2), o2 = wasm_v128_load(o + 4);
    for (i32 b = s->colPtr[k]; b < s->colPtr[k + 1]; b++) { f64 *w = y + 6 * s->rows[b], *l = Lo + 36 * b; for (i32 q = 0; q < 6; q++, l += 6) { v128_t t = wasm_f64x2_add(wasm_f64x2_add(wasm_f64x2_mul(wasm_v128_load(l), o0), wasm_f64x2_mul(wasm_v128_load(l + 2), o1)), wasm_f64x2_mul(wasm_v128_load(l + 4), o2)); w[q] -= wasm_f64x2_extract_lane(t, 0) + wasm_f64x2_extract_lane(t, 1); } }
  }
  for (i32 k = n - 1; k >= 0; k--) {
    f64 *d = Dg + 36 * k, *o = y + 6 * k; for (i32 b = s->colPtr[k]; b < s->colPtr[k + 1]; b++) { f64 *w = y + 6 * s->rows[b], *l = Lo + 36 * b; for (i32 q = 0; q < 6; q++) axpy6(o, -w[q], l + 6 * q); }
    for (i32 c = 5; c >= 0; c--) { f64 t = o[c]; for (i32 j = c + 1; j < 6; j++) t -= d[6 * j + c] * o[j]; o[c] = t / d[7 * c]; }
  }
  for (i32 k = 0; k < n; k++) { i32 o = 6 * s->order[k]; for (i32 c = 0; c < 6; c++) x[o + c] = y[6 * k + c]; }
}

static void tangent(S *s, i32 e, f64 *gd, f64 *sc) {
  const f64 *D = s->D + 6 * e; f64 *t = s->Dt + 36 * e, gg = 0; for (i32 r = 0; r < 6; r++) { sc[r] = D[r] * mx(sc[r], s->SOFT); gd[r] *= sc[r]; } for (i32 r = 0; r < 6; r++) if (sc[r] > 0) gg += gd[r] * gd[r] / sc[r];
  for (i32 r = 0; r < 6; r++) for (i32 c = 0; c < 6; c++) t[6 * r + c] = (r == c ? sc[r] : 0) - (gg > 0 ? (1 - s->SOFT) * gd[r] * gd[c] / gg : 0);
}
static inline f64 dot6(const f64 *a, const f64 *b) { v128_t t = wasm_f64x2_add(wasm_f64x2_add(wasm_f64x2_mul(wasm_v128_load(a), wasm_v128_load(b)), wasm_f64x2_mul(wasm_v128_load(a + 2), wasm_v128_load(b + 2))), wasm_f64x2_mul(wasm_v128_load(a + 4), wasm_v128_load(b + 4))); return wasm_f64x2_extract_lane(t, 0) + wasm_f64x2_extract_lane(t, 1); }

static void forces(S *s, i32 damped, i32 give) {
  for (i32 e = 0; e < s->m; e++) {
    const f64 *ga = s->Ga + 36 * e, *gb = s->Gb + 36 * e, *D = s->D + 6 * e, *qa = s->q + 6 * s->ia[e], *va = s->v + 6 * s->ia[e], *qb = s->q + 6 * s->ib[e], *vb = s->v + 6 * s->ib[e], *p = s->p + 6 * e; i32 two = s->ib[e] >= 0; f64 f[6], *set = s->set + 6 * e, *loc = s->loc + 6 * e;
    for (i32 r = 0; r < 6; r++) { f64 a = dot6(ga + 6 * r, qa), w = damped ? dot6(ga + 6 * r, va) : 0; if (two) { a += dot6(gb + 6 * r, qb); if (damped) w += dot6(gb + 6 * r, vb); } f[r] = D[r] * (a - p[r] + s->VISCOUS * w); }
    f64 f0 = f[0], f1 = f[1], f2 = f[2], f3 = f[3], f4 = f[4], f5 = f[5], gd[6], sc[6]; s->soft[e] = 0; s->drag[e] = 0; zero(set, 6);
    if (s->foot[e]) {
      if (f0 >= 0) { set[1] = f1 / D[1]; set[2] = f2 / D[2]; f0 = f1 = f2 = 0; s->soft[e] = 2; }
      else { f64 sh = sq(f1 * f1 + f2 * f2), most = s->press[e] * s->grip[e]; if (sh > most) { f64 k = most / sh; set[1] = f1 * (1 - k) / D[1]; set[2] = f2 * (1 - k) / D[2]; zero(gd, 6); gd[1] = f1 / sh; gd[2] = f2 / sh; zero(sc, 6); sc[0] = 1; sc[1] = sc[2] = k; tangent(s, e, gd, sc); f1 *= k; f2 *= k; s->soft[e] = 3; } }
      loc[0] = f0; loc[1] = f1; loc[2] = f2; loc[3] = loc[4] = loc[5] = 0; continue;
    }
    f64 len = s->len[e], wide = s->wide[e], T = s->T[e], V = s->V[e], c3 = s->cap[3 * e], c4 = s->cap[3 * e + 1], c5 = s->cap[3 * e + 2];
    f64 press = s->press[e], sh = sq(f1 * f1 + f2 * f2), hold = s->grip[e] * press, e3 = hold * (len + wide) / 4, e4 = s->EASE * wide * press, e5 = s->EASE * len * press;
    f64 a3 = ab(f3), a4 = ab(f4), a5 = ab(f5), te = f0 > 0 ? f0 : 0, ve = sh > hold ? sh - hold : 0, m3 = a3 > e3 ? a3 - e3 : 0, m4 = a4 > e4 ? a4 - e4 : 0, m5 = a5 > e5 ? a5 - e5 : 0;
    f64 wr = mn(1, s->slip[e] / s->give[e]), worn = s->left[e] * (1 - 0.5 * wr * wr), w = mx(worn, 1e-3), hT = te / T, hV = ve / V, u = (sq(hT * hT + hV * hV) + m3 / c3 + m4 / c4 + m5 / c5) / w;
    s->util[e] = u; f64 t1 = te, v1 = ve, x3 = m3, x4 = m4, x5 = m5;
    if (u > 1 && give) {
      f64 d0 = D[0], d1 = D[1], d3 = D[3], d4 = D[4], d5 = D[5], g0 = 0, gv = 0, g3 = 0, g4 = 0, g5 = 0, dd = 1;
      for (i32 it = 0; it < 12; it++) {
        f64 a = t1 / T, b = v1 / V, h = sq(a * a + b * b), over = (h + x3 / c3 + x4 / c4 + x5 / c5) / w - 1; if (it && over < 1e-6) break;
        g0 = h > 0 ? t1 / (T * T * h) / w : 0; gv = h > 0 ? v1 / (V * V * h) / w : 0; g3 = x3 > 0 ? 1 / c3 / w : 0; g4 = x4 > 0 ? 1 / c4 / w : 0; g5 = x5 > 0 ? 1 / c5 / w : 0;
        dd = d0 * g0 * g0 + d1 * gv * gv + d3 * g3 * g3 + d4 * g4 * g4 + d5 * g5 * g5; f64 l = over / dd;
        t1 = mx(0, t1 - l * d0 * g0); v1 = mx(0, v1 - l * d1 * gv); x3 = mx(0, x3 - l * d3 * g3); x4 = mx(0, x4 - l * d4 * g4); x5 = mx(0, x5 - l * d5 * g5);
      }
      f64 ks = sh > 0 ? (v1 + mn(sh, hold)) / sh : 1, n0 = te != 0 ? t1 : f0, n1 = f1 * ks, n2 = f2 * ks, n3 = sg(f3) * (x3 + mn(a3, e3)), n4 = sg(f4) * (x4 + mn(a4, e4)), n5 = sg(f5) * (x5 + mn(a5, e5));
      set[0] = (f0 - n0) / d0; set[1] = (f1 - n1) / d1; set[2] = (f2 - n2) / d1; set[3] = (f3 - n3) / d3; set[4] = (f4 - n4) / d4; set[5] = (f5 - n5) / d5;
      gd[0] = g0; gd[1] = sh > 0 ? gv * f1 / sh : 0; gd[2] = sh > 0 ? gv * f2 / sh : 0; gd[3] = g3 * sg(f3); gd[4] = g4 * sg(f4); gd[5] = g5 * sg(f5); sc[0] = sc[3] = sc[4] = sc[5] = 1; sc[1] = sc[2] = ks; tangent(s, e, gd, sc);
      f0 = n0; f1 = n1; f2 = n2; f3 = n3; f4 = n4; f5 = n5; s->soft[e] = 1; f64 a = set[3] * len / 2, b = set[4] * wide / 2, c = set[5] * len / 2; s->drag[e] = sq(set[0] * set[0] + set[1] * set[1] + set[2] * set[2]) + sq(a * a + b * b + c * c);
    }
    s->tension[e] = t1; s->shear[e] = v1; s->moment[e] = sq(x3 * x3 + x4 * x4 + x5 * x5); s->pull[e] = t1 / T; s->push[e] = v1 / V; loc[0] = f0; loc[1] = f1; loc[2] = f2; loc[3] = f3; loc[4] = f4; loc[5] = f5;
  }
}
static void residual(S *s, i32 moving) {
  f64 *res = s->res, *f = s->f;
  for (i32 i = 0; i < s->n; i++) {
    i32 k = 6 * i; if (!moving) { for (i32 c = 0; c < 6; c++) res[k + c] = f[k + c]; continue; } const f64 *I = s->I + 9 * i; f64 a[6]; for (i32 c = 0; c < 6; c++) a[c] = s->acc[k + c] + s->AIRY * s->v[k + c]; f64 m = s->mass[i];
    res[k] = f[k] - m * a[0]; res[k + 1] = f[k + 1] - m * a[1]; res[k + 2] = f[k + 2] - m * a[2]; res[k + 3] = f[k + 3] - I[0] * a[3] - I[1] * a[4] - I[2] * a[5]; res[k + 4] = f[k + 4] - I[3] * a[3] - I[4] * a[4] - I[5] * a[5]; res[k + 5] = f[k + 5] - I[6] * a[3] - I[7] * a[4] - I[8] * a[5];
  }
  for (i32 e = 0; e < s->m; e++) { f64 *ra = res + 6 * s->ia[e], *rb = res + 6 * s->ib[e]; const f64 *ga = s->Ga + 36 * e, *gb = s->Gb + 36 * e; i32 two = s->ib[e] >= 0; for (i32 r = 0; r < 6; r++) { f64 l = s->loc[6 * e + r]; if (l == 0) continue; axpy6(ra, -l, ga + 6 * r); if (two) axpy6(rb, -l, gb + 6 * r); } }
}
static i32 small(S *s, f64 tight) { const f64 *f = s->f, *res = s->res; for (i32 i = 0; i < s->n; i++) { i32 k = 6 * i; f64 w = tight * (s->mass[i] * s->G + ab(f[k]) + ab(f[k + 1]) + ab(f[k + 2])) + 100 * tight; for (i32 c = 0; c < 6; c++) if (ab(res[k + c]) > w) return 0; } return 1; }
static void bear(S *s) { for (i32 e = 0; e < s->m; e++) s->press[e] = mx(0, -s->loc[6 * e]); }

void EXPORT(settle)(S *s) {
  i32 N = 6 * s->n; for (i32 e = 0; e < s->m; e++) s->soft[e] = 0; zero(s->v, N); zero(s->acc, N);
  for (i32 it = 0; it < 16; it++) {
    forces(s, 0, 1); bear(s); forces(s, 0, 1); residual(s, 0); if (it && small(s, 1e-6)) break; i32 same = 1; for (i32 e = 0; e < s->m; e++) if (s->soft[e] != s->inK[e]) { same = 0; break; }
    if (!it || !same) factor(s, 20, 1); solve(s, s->res, s->dq); for (i32 k = 0; k < N; k++) s->q[k] += s->dq[k];
  }
  forces(s, 0, 1); for (i32 k = 0; k < 6 * s->m; k++) s->p[k] += s->set[k]; bear(s); for (i32 e = 0; e < s->m; e++) s->inK[e] = 255; s->moving = 0;
}
static f64 look(S *s) {
  i32 N = 6 * s->n; f64 a = 1 / (s->BETA * s->dt * s->dt), g = s->GAMMA * s->dt; for (i32 k = 0; k < N; k++) { s->acc[k] = (s->q[k] - s->q0[k]) * a; s->v[k] = s->v0[k] + g * s->acc[k]; }
  forces(s, 1, 1); residual(s, 1); f64 x = 0; const f64 *r = s->res; for (i32 i = 0; i < s->n; i++) { i32 k = 6 * i; const f64 *I = s->I + 9 * i; f64 J = (I[0] + I[4] + I[8]) / 3; x += (r[k] * r[k] + r[k + 1] * r[k + 1] + r[k + 2] * r[k + 2]) / s->mass[i] + (r[k + 3] * r[k + 3] + r[k + 4] * r[k + 4] + r[k + 5] * r[k + 5]) / J; } return x;
}
static void copy(f64 *to, const f64 *from, i32 n) { for (i32 i = 0; i < n; i++) to[i] = from[i]; }
// One step in time; the state goes in and comes out in q, v, acc, p, slip and press. Returns whether a fixing has let go (its slip is past its give).
// again: the step just taken once more, under other loads (f), beginning at where that one ended up, which is close by.
i32 EXPORT(step)(S *s, i32 again) {
  i32 N = 6 * s->n, m = s->m; f64 dt = s->dt;
  if (again) { copy(s->p, s->kp, 6 * m); copy(s->slip, s->kslip, m); copy(s->press, s->kpress, m); }
  else {
    copy(s->kp, s->p, 6 * m); copy(s->kslip, s->slip, m); copy(s->kpress, s->press, m);
    for (i32 k = 0; k < N; k++) { s->q0[k] = s->q[k] + dt * s->v[k] + dt * dt * (0.5 - s->BETA) * s->acc[k]; s->v0[k] = s->v[k] + dt * (1 - s->GAMMA) * s->acc[k]; }
  }
  i32 it = 0, poor = 0, most = s->n > 200 ? 6 : s->n > 100 ? 9 : 12; f64 left = look(s); if (!again) s->first = left;      // (a big one that is coming apart all over: what is still missing then is made up for in the next step)
  for (; it < most; it++) {
    i32 giving = 0, few = 0; for (i32 e = 0; e < m; e++) { u8 k = s->soft[e]; if (k == 1 || k == 3) giving = 1; if (k != s->inK[e]) few++; } i32 other = !s->moving || few > m / 100;
    if (it && (small(s, giving ? 1e-3 : 2e-4) || (giving && left < 1e-3 * s->first))) break;
    i32 fresh = 0; if (other || poor) { factor(s, s->cm, s->ck); fresh = 1; }
    solve(s, s->res, s->dq); for (i32 k = 0; k < N; k++) s->q[k] += s->dq[k]; f64 now = look(s);
    if (!fresh && now > 0.25 * left) { for (i32 k = 0; k < N; k++) s->q[k] -= s->dq[k]; look(s); factor(s, s->cm, s->ck); solve(s, s->res, s->dq); for (i32 k = 0; k < N; k++) s->q[k] += s->dq[k]; now = look(s); }
    f64 part = 1, best = now, at = 1;
    for (i32 h = 0; h < 4 && now > 0.9 * left; h++) { f64 to = part / 2; for (i32 k = 0; k < N; k++) s->q[k] += (to - part) * s->dq[k]; part = to; now = look(s); if (now < best) { best = now; at = part; } }
    if (at != part) { for (i32 k = 0; k < N; k++) s->q[k] += (at - part) * s->dq[k]; now = look(s); }
    poor = now > 0.04 * left; left = now;
  }
  s->its = it; bear(s); i32 gone = 0;
  for (i32 e = 0; e < m; e++) { if (!s->soft[e]) continue; i32 c = s->foot[e] ? 3 : 6; for (i32 r = 0; r < c; r++) s->p[6 * e + r] += s->set[6 * e + r]; if (s->foot[e]) continue; s->slip[e] += s->drag[e]; if (s->slip[e] > s->give[e]) gone = 1; }
  return gone;
}
void EXPORT(gives)(S *s, i32 i, f64 *C) {
  if (!s->moving) factor(s, s->cm, s->ck); f64 k = s->GAMMA / (s->BETA * s->dt * s->dt); i32 N = 6 * s->n;
  for (i32 c = 0; c < 6; c++) { zero(s->res, N); s->res[6 * i + c] = 1; solve(s, s->res, s->dq); for (i32 r = 0; r < 6; r++) C[6 * r + c] = s->dq[6 * i + r] * k; }
}
