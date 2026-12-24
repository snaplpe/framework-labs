// Water on the move: the shallow-water equations on a grid, for floods, tsunamis and debris flows. Finite volumes, second order in space and
// time (MUSCL with the generalised minmod limiter, Heun), the HLL flux with a dry front, and hydrostatic reconstruction (Audusse et al. 2004), which keeps
// still water still over any bed and lets a wall be a step in the bed on the line between two cells. Forces on what stands in the way are read
// off those same lines: the pressure left over when the water is stopped.
//
// Built with clang for WebAssembly SIMD; see build.sh. All arrays are 32-bit floats, nx by ny cells, i along the flow, j across it.
//   eta  height of the water surface      hu, hv  depth times speed, along and across      zb  height of the bed
//   bx   height of the barrier on the line between cell (i-1, j) and (i, j); by between (i, j-1) and (i, j); -1e3 where there is none
//   gx, gy  how much of the line is open below the barrier (leaks round a closed door), as a share
//   sx, sy, sk  drag put on the water by things standing or floating in it: their speed, and how strongly they hold it, 1/m (per depth of water: Cd A / 2V)
//   foam  white water, 0 to 1
#include <wasm_simd128.h>
typedef float f32; typedef unsigned u32;
#define EXPORT(n) __attribute__((export_name(#n)))
#define G 9.81f
extern unsigned char __heap_base; static u32 brk = 0;
EXPORT(alloc) void *alloc(u32 bytes) { if (!brk) brk = (u32)&__heap_base; brk = (brk + 15) & ~15u; void *p = (void *)brk; brk += bytes; u32 have = __builtin_wasm_memory_size(0) * 65536u; if (brk > have) __builtin_wasm_memory_grow(0, (brk - have + 65535) / 65536); return p; }
EXPORT(reset) void reset(void) { brk = 0; }
static inline f32 absf(f32 x) { return __builtin_fabsf(x); } static inline f32 maxf(f32 a, f32 b) { return a > b ? a : b; } static inline f32 minf(f32 a, f32 b) { return a < b ? a : b; } static inline f32 sq(f32 x) { return __builtin_sqrtf(x); }
static int nx, ny; static f32 dx, *eta, *hu, *hv, *zb, *bx, *by, *gx, *gy, *svx, *svy, *svk, *foam;            // the state and what is in it
static f32 *e0, *u0, *v0, *f0, *fh, *fu, *fv, *ff, *gh, *gu, *gv, *gf, *pl, *pr, *ql, *qr, *U, *V, *band;       // work: the state before the step, the fluxes, the levels either side of every line, speeds; band: how much stronger or weaker the flow comes in, row by row
static f32 fric = 0.0009f, turb = 0, mu = 0, yield = 0, dry = 1e-3f;                                             // the bed's roughness (Manning's n, squared); for mud: turbulent (Voellmy, 1/xi), sliding and plastic friction
#define N (nx * ny)
EXPORT(init) f32 *init(int a, int b, f32 d) {
  reset(); nx = a; ny = b; dx = d; f32 **all[] = {&eta, &hu, &hv, &zb, &bx, &by, &gx, &gy, &svx, &svy, &svk, &foam, &pl, &pr, &ql, &qr, &U, &V, &e0, &u0, &v0, &f0, &fh, &fu, &fv, &ff, &gh, &gu, &gv, &gf, &band};
  f32 *first = 0; for (u32 i = 0; i < sizeof all / sizeof *all; i++) { *all[i] = alloc((u32)(N + 16) * 4); if (!i) first = eta; f32 *p = *all[i]; f32 x = all[i] == &bx || all[i] == &by ? -1e3f : all[i] == &band ? 1 : 0; for (int k = 0; k < N + 16; k++) p[k] = x; } return first;
}
EXPORT(ground) void ground(f32 n2g, f32 voellmy, f32 slope, f32 plastic) { fric = n2g; turb = voellmy; mu = slope; yield = plastic; }
static inline f32 lim(f32 a, f32 b) { if (a * b <= 0) return 0; f32 c = .5f * (a + b), m = 1.3f * minf(absf(a), absf(b)); m = minf(m, absf(c)); return c < 0 ? -m : m; }       // slopes no steeper than either side allows
// One line between two cells: from the left the surface el, speed ul (across it), vl (along it), foam cl; the bed on each side; the barrier b on the line and how much of it leaks.
typedef struct { f32 h, u, v, c, pl, pr; } Flux;
static inline Flux line(f32 el, f32 ul, f32 vl, f32 cl, f32 zl, f32 er, f32 ur, f32 vr, f32 cr, f32 zr, f32 b, f32 leak) {
  Flux F = {0, 0, 0, 0, 0, 0}; f32 z = maxf(maxf(zl, zr), b), hl = maxf(0, el - z), hr = maxf(0, er - z), Hl = maxf(0, el - zl), Hr = maxf(0, er - zr);
  if (hl > dry || hr > dry) {
    f32 a = sq(G * hl), c = sq(G * hr); if (hl <= dry) ul = vl = 0; if (hr <= dry) ur = vr = 0;
    f32 s1, s2; if (hl <= dry) { s1 = ur - 2 * c; s2 = ur + c; } else if (hr <= dry) { s1 = ul - a; s2 = ul + 2 * a; } else { f32 us = .5f * (ul + ur) + a - c, cs = .5f * (a + c) + .25f * (ul - ur); cs = maxf(cs, 0); s1 = minf(ul - a, us - cs); s2 = maxf(ur + c, us + cs); }
    f32 ql_ = hl * ul, qr_ = hr * ur, ml = ql_ * ul + .5f * G * hl * hl, mr = qr_ * ur + .5f * G * hr * hr;
    if (s1 >= 0) { F.h = ql_; F.u = ml; } else if (s2 <= 0) { F.h = qr_; F.u = mr; } else { f32 d = 1 / (s2 - s1); F.h = (s2 * ql_ - s1 * qr_ + s1 * s2 * (hr - hl)) * d; F.u = (s2 * ml - s1 * mr + s1 * s2 * (qr_ - ql_)) * d; }
    if (F.h > 0) { F.v = F.h * vl; F.c = F.h * cl; } else { F.v = F.h * vr; F.c = F.h * cr; }
  }
  if (leak > 0 && b > maxf(zl, zr)) { f32 d = el - er, top = minf(maxf(el, er), b) - maxf(zl, zr); if (top > dry) { f32 q = .6f * leak * top * sq(2 * G * absf(d)); if (d < 0) q = -q; F.h += q; F.c += q * (q > 0 ? cl : cr); } }        // through the gaps, as through a sluice
  F.pl = .5f * G * (Hl * Hl - hl * hl); F.pr = .5f * G * (Hr * Hr - hr * hr); return F;                                                                                                                                  // what the step in the bed, or the wall, holds back on either side
}
static void speeds(void) { for (int k = 0; k < N; k++) { f32 h = eta[k] - zb[k]; if (h > dry) { f32 h4 = h * h * h * h, d = 1.41421f * h / sq(h4 + maxf(h4, 1e-7f)); U[k] = hu[k] * d; V[k] = hv[k] * d; } else { eta[k] = maxf(eta[k], zb[k]); if (h < 0) eta[k] = zb[k]; U[k] = V[k] = 0; hu[k] = hv[k] = 0; } } }
// the values just left and right of a line, from the slopes in the cells on both sides
#define SIDES(q, k, d, L, R, okl, okr) f32 L = q[k - d], R = q[k]; if (okl) L += .5f * lim(q[k - d] - q[k - 2 * d], q[k] - q[k - d]); if (okr) R -= .5f * lim(q[k] - q[k - d], q[k + d] - q[k]);
// The same for every line of the grid, four lines at a time: every choice is made with masks, so nothing depends on where the four fall.
typedef f32 f4 __attribute__((vector_size(16))); typedef int i4 __attribute__((vector_size(16)));
static inline f4 ld(const f32 *p) { return (f4)wasm_v128_load(p); }
static inline void st(f32 *p, f4 x) { wasm_v128_store(p, (v128_t)x); }
static inline f4 all(f32 x) { return (f4){x, x, x, x}; }
static inline f4 pick(i4 m, f4 a, f4 b) { return (f4)wasm_v128_bitselect((v128_t)a, (v128_t)b, (v128_t)m); }
static inline f4 mx4(f4 a, f4 b) { return (f4)wasm_f32x4_pmax((v128_t)a, (v128_t)b); }
static inline f4 mn4(f4 a, f4 b) { return (f4)wasm_f32x4_pmin((v128_t)a, (v128_t)b); }
static inline f4 ab4(f4 a) { return (f4)wasm_f32x4_abs((v128_t)a); }
static inline f4 sq4(f4 a) { return (f4)wasm_f32x4_sqrt((v128_t)a); }
static inline f4 lim4(f4 a, f4 b) { f4 c = all(.5f) * (a + b), m = mn4(all(1.3f) * mn4(ab4(a), ab4(b)), ab4(c)); m = pick(c < all(0), -m, m); return pick(a * b <= all(0), all(0), m); }
static void sweep(int k, int s, i4 first, i4 last, const f32 *Q, const f32 *P, const f32 *bar, const f32 *gap, f32 *Fh, f32 *Fn, f32 *Ft, f32 *Fc, f32 *Pl, f32 *Pr) {        // Q: speed across the line, P: along it
  const f4 O = all(0), D = all(dry), g = all(G), H = all(.5f), T = all(.02f); f4 e1 = ld(eta + k - s), e2 = ld(eta + k), zl = ld(zb + k - s), zr = ld(zb + k), h1 = e1 - zl, h2 = e2 - zr; i4 live = (h1 > D) | (h2 > D);
  if (!wasm_v128_any_true((v128_t)live)) { st(Fh + k, O); st(Fn + k, O); st(Ft + k, O); st(Fc + k, O); st(Pl + k, O); st(Pr + k, O); return; }
  f4 e0_ = ld(eta + k - 2 * s), e3 = ld(eta + k + s), b = ld(bar + k), u1 = ld(Q + k - s), u2 = ld(Q + k), w1 = ld(P + k - s), w2 = ld(P + k), c1 = ld(foam + k - s), c2 = ld(foam + k); i4 deep = (h1 > T) & (h2 > T);
  i4 a_ = ~first & deep & (e0_ - ld(zb + k - 2 * s) > T) & (b < e2) & (ld(bar + k - s) < e1), b_ = ~last & deep & (e3 - ld(zb + k + s) > T) & (b < e1) & (ld(bar + k + s) < e2);
  f4 de = e2 - e1, du = u2 - u1, dw = w2 - w1; f4 el = e1 + pick(a_, H * lim4(e1 - e0_, de), O), ul = u1 + pick(a_, H * lim4(u1 - ld(Q + k - 2 * s), du), O), vl = w1 + pick(a_, H * lim4(w1 - ld(P + k - 2 * s), dw), O);
  f4 er = e2 - pick(b_, H * lim4(de, e3 - e2), O), ur = u2 - pick(b_, H * lim4(du, ld(Q + k + s) - u2), O), vr = w2 - pick(b_, H * lim4(dw, ld(P + k + s) - w2), O); el = mx4(el, zl); er = mx4(er, zr);
  f4 zz = mx4(zl, zr), z = mx4(zz, b), hl = mx4(O, el - z), hr = mx4(O, er - z), Hl = mx4(O, el - zl), Hr = mx4(O, er - zr); i4 nl = hl <= D, nr = hr <= D;
  ul = pick(nl, O, ul); vl = pick(nl, O, vl); ur = pick(nr, O, ur); vr = pick(nr, O, vr); f4 a = sq4(g * hl), c = sq4(g * hr), us = H * (ul + ur) + a - c, cs = mx4(O, H * (a + c) + all(.25f) * (ul - ur));
  f4 s1 = pick(nl, ur - c - c, pick(nr, ul - a, mn4(ul - a, us - cs))), s2 = pick(nl, ur + c, pick(nr, ul + a + a, mx4(ur + c, us + cs))), ql_ = hl * ul, qr_ = hr * ur, ml = ql_ * ul + H * g * hl * hl, mr = qr_ * ur + H * g * hr * hr;
  f4 d = all(1) / mx4(s2 - s1, all(1e-6f)), fh1 = (s2 * ql_ - s1 * qr_ + s1 * s2 * (hr - hl)) * d, fu1 = (s2 * ml - s1 * mr + s1 * s2 * (qr_ - ql_)) * d; i4 L = s1 >= O, R = s2 <= O; f4 fh_ = pick(L, ql_, pick(R, qr_, fh1)), fu_ = pick(L, ml, pick(R, mr, fu1)); i4 wetl = ~(nl & nr);
  fh_ = pick(wetl, fh_, O); fu_ = pick(wetl, fu_, O); i4 out = fh_ > O; f4 fv_ = fh_ * pick(out, vl, vr), fc_ = fh_ * pick(out, c1, c2);
  f4 lk = ld(gap + k), df = el - er, top = mn4(mx4(el, er), b) - zz; i4 leaks = (lk > O) & (b > zz) & (top > D); if (wasm_v128_any_true((v128_t)leaks)) { f4 q = all(.6f) * lk * top * sq4(all(2 * G) * ab4(df)); q = pick(df < O, -q, q); q = pick(leaks, q, O); fh_ += q; fc_ += q * pick(q > O, c1, c2); }
  f4 pl_ = H * g * (Hl * Hl - hl * hl), pr_ = H * g * (Hr * Hr - hr * hr); st(Fh + k, pick(live, fh_, O)); st(Fn + k, pick(live, fu_, O)); st(Ft + k, pick(live, fv_, O)); st(Fc + k, pick(live, fc_, O)); st(Pl + k, pick(live, pl_, O)); st(Pr + k, pick(live, pr_, O));
}
static void fluxes(void) {
  const i4 no = {0, 0, 0, 0}; for (int j = 0; j < ny; j++) for (int i = 1; i < nx; i += 4) { int t = i > nx - 4 ? nx - 4 : i; i4 at = {t, t + 1, t + 2, t + 3}; sweep(j * nx + t, 1, at <= (i4){1, 1, 1, 1}, at >= (i4){nx - 1, nx - 1, nx - 1, nx - 1}, U, V, bx, gx, fh, fu, fv, ff, pl, pr); }
  for (int j = 1; j < ny; j++) for (int i = 0; i < nx; i += 4) { int t = i > nx - 4 ? nx - 4 : i; sweep(j * nx + t, nx, j <= 1 ? ~no : no, j >= ny - 1 ? ~no : no, V, U, by, gy, gh, gv, gu, gf, ql, qr); }
}
// what comes in and goes out over the edges of the grid. in: depth and speed upstream; hold: a level kept at the far side and the sides (less than nothing: free to run out)
static f32 inH = 0, inU = 0, inC = 0, holdL = -1, holdS = -1;
EXPORT(edges) void edges(f32 h, f32 u, f32 c, f32 far, f32 side) { inH = h; inU = u; inC = c; holdL = far; holdS = side; }
static void add(f32 r) {
  for (int j = 0; j < ny; j++) {
    int row = j * nx, k = row, e = row + nx - 1; Flux A = line(zb[k] + inH * band[j], inU * (.5f + .5f * band[j]), 0, inC, zb[k], eta[k], U[k], V[k], foam[k], zb[k], -1e3f, 0), B = line(eta[e], U[e], V[e], foam[e], zb[e], holdL >= 0 ? holdL : eta[e], U[e], V[e], foam[e], zb[e], -1e3f, 0);
    for (int i = 0; i < nx; i++) {
      k = row + i; f32 hl = i ? fh[k] : A.h, ul = i ? fu[k] : A.u, vl = i ? fv[k] : A.v, cl = i ? ff[k] : A.c, pp = i ? pr[k] : A.pr, hr = i < nx - 1 ? fh[k + 1] : B.h, ur = i < nx - 1 ? fu[k + 1] : B.u, vr = i < nx - 1 ? fv[k + 1] : B.v, cr = i < nx - 1 ? ff[k + 1] : B.c, pq = i < nx - 1 ? pl[k + 1] : B.pl;
      f32 hd, ud, vd, cd, qp, hu_, uu, vu, cu, qq; Flux C;
      if (j) { hd = gh[k]; ud = gu[k]; vd = gv[k]; cd = gf[k]; qp = qr[k]; } else { C = line(holdS >= 0 ? holdS : eta[k], V[k], U[k], foam[k], zb[k], eta[k], V[k], U[k], foam[k], zb[k], -1e3f, 0); hd = C.h; vd = C.u; ud = C.v; cd = C.c; qp = C.pr; }
      if (j < ny - 1) { hu_ = gh[k + nx]; uu = gu[k + nx]; vu = gv[k + nx]; cu = gf[k + nx]; qq = ql[k + nx]; } else { C = line(eta[k], V[k], U[k], foam[k], zb[k], holdS >= 0 ? holdS : eta[k], V[k], U[k], foam[k], zb[k], -1e3f, 0); hu_ = C.h; vu = C.u; uu = C.v; cu = C.c; qq = C.pl; }
      f32 h = eta[k] - zb[k], hc = foam[k] * maxf(h, 0), h1 = h - r * (hr - hl + hu_ - hd); if (h1 < 0) h1 = 0;
      hu[k] -= r * (ur + pq - ul - pp + uu - ud); hv[k] -= r * (vr - vl + vu + qq - vd - qp); hc -= r * (cr - cl + cu - cd); eta[k] = zb[k] + h1; foam[k] = h1 > .004f ? minf(1, maxf(0, hc / h1)) : 0;
    }
  }
}
// Drag of the bed and of what stands or floats in the water, taken in so that it can only ever slow the difference, never turn it round
static void slow(f32 dt) {
  for (int k = 0; k < N; k++) {
    f32 h = eta[k] - zb[k]; if (h <= dry) { hu[k] = hv[k] = 0; continue; } f32 u = hu[k] / h, v = hv[k] / h, s = sq(u * u + v * v), hh = maxf(h, .02f), a4 = sq(sq(hh)), h43 = hh * a4 * sq(sq(a4));                  // (h to the power 1.31, near enough 4/3)
    f32 d = dt * G * (fric * s / h43 + turb * s / hh); if (mu > 0 || yield > 0) d += dt * (mu * G * hh + yield) / (hh * maxf(s, .02f)); u /= 1 + d; v /= 1 + d;
    if (svk[k] > 0) { f32 a = u - svx[k], b = v - svy[k], w = sq(a * a + b * b), q = 1 / (1 + dt * svk[k] * w); u = svx[k] + a * q; v = svy[k] + b * q; } hu[k] = h * u; hv[k] = h * v;
  }
}
// White water is made where the surface is steep and rising, where the flow is torn, and at a front running over dry ground; it fades as the bubbles come out
static void whiten(f32 dt) {
  f32 fade = 1 - dt / 2.4f; for (int j = 1; j < ny - 1; j++) for (int i = 1; i < nx - 1; i++) {
    int k = j * nx + i; f32 h = eta[k] - zb[k]; if (h < .01f) { foam[k] = 0; continue; } f32 ex = (eta[k + 1] - zb[k + 1] > dry && eta[k - 1] - zb[k - 1] > dry) ? (eta[k + 1] - eta[k - 1]) / (2 * dx) : 0, ey = (eta[k + nx] - zb[k + nx] > dry && eta[k - nx] - zb[k - nx] > dry) ? (eta[k + nx] - eta[k - nx]) / (2 * dx) : 0;
    f32 steep = sq(ex * ex + ey * ey), up = (eta[k] - e0[k]) / dt, cv = -(U[k + 1] - U[k - 1] + V[k + nx] - V[k - nx]) / (2 * dx), sh = absf(U[k + nx] - U[k - nx]) / (2 * dx) + absf(V[k + 1] - V[k - 1]) / (2 * dx), sp = sq(U[k] * U[k] + V[k] * V[k]), front = (eta[k + 1] - zb[k + 1] <= dry || eta[k - 1] - zb[k - 1] <= dry || eta[k + nx] - zb[k + nx] <= dry || eta[k - nx] - zb[k - nx] <= dry) ? 2.2f * minf(1, sp / 3) : 0;
    f32 make = minf(2.5f, maxf(0, steep - .32f) * 2.6f + maxf(0, up - 1.2f) * .16f + maxf(0, cv - 1.8f) * .18f + maxf(0, sh - 1.6f) * .14f * minf(1, sp / 2) + front); foam[k] = minf(.92f, foam[k] * fade + dt * make * (1.f - foam[k]) * 1.4f);
  }
}
EXPORT(fastest) f32 fastest(void) { f32 m = .1f; for (int k = 0; k < N; k++) { f32 h = eta[k] - zb[k]; if (h > dry) m = maxf(m, maxf(absf(U[k]), absf(V[k])) + sq(G * h)); } return m; }
EXPORT(step) int step(f32 T, int most) {
  int n = 0; speeds(); while (T > 1e-6f && n < most) {
    f32 dt = minf(T, .42f * dx / maxf(fastest(), maxf(inU + sq(G * inH), .1f))), r = dt / dx; for (int k = 0; k < N; k++) { e0[k] = eta[k]; u0[k] = hu[k]; v0[k] = hv[k]; f0[k] = foam[k]; }
    fluxes(); add(r); speeds(); fluxes(); add(r);
    for (int k = 0; k < N; k++) { eta[k] = .5f * (eta[k] + maxf(e0[k], zb[k])); hu[k] = .5f * (hu[k] + u0[k]); hv[k] = .5f * (hv[k] + v0[k]); foam[k] = .5f * (foam[k] + f0[k]); }
    slow(dt); speeds(); whiten(dt); T -= dt; n++;
  } return n;
}
EXPORT(where) f32 *where(int i) { f32 *a[] = {eta, hu, hv, zb, bx, by, gx, gy, svx, svy, svk, foam, pl, pr, ql, qr, U, V, band}; return a[i]; }
