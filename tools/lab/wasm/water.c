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
static void fluxes(void) {
  for (int j = 0; j < ny; j++) for (int i = 1; i < nx; i++) {
    int k = j * nx + i; f32 h1 = eta[k - 1] - zb[k - 1], h2 = eta[k] - zb[k]; if (h1 <= dry && h2 <= dry) { fh[k] = fu[k] = fv[k] = ff[k] = pl[k] = pr[k] = 0; continue; }
    // (a slope is only taken where the water next door is really next door: not through a wall, and not over a dry patch)
    int a = i > 1 && h1 > .02f && h2 > .02f && eta[k - 2] - zb[k - 2] > .02f && bx[k] < eta[k] && bx[k - 1] < eta[k - 1], b = i < nx - 1 && h1 > .02f && h2 > .02f && eta[k + 1] - zb[k + 1] > .02f && bx[k] < eta[k - 1] && bx[k + 1] < eta[k];
    SIDES(eta, k, 1, el, er, a, b) SIDES(U, k, 1, ul, ur, a, b) SIDES(V, k, 1, vl, vr, a, b) el = maxf(el, zb[k - 1]); er = maxf(er, zb[k]);
    Flux F = line(el, ul, vl, foam[k - 1], zb[k - 1], er, ur, vr, foam[k], zb[k], bx[k], gx[k]); fh[k] = F.h; fu[k] = F.u; fv[k] = F.v; ff[k] = F.c; pl[k] = F.pl; pr[k] = F.pr;
  }
  for (int j = 1; j < ny; j++) for (int i = 0; i < nx; i++) {
    int k = j * nx + i, s = nx; f32 h1 = eta[k - s] - zb[k - s], h2 = eta[k] - zb[k]; if (h1 <= dry && h2 <= dry) { gh[k] = gu[k] = gv[k] = gf[k] = ql[k] = qr[k] = 0; continue; }
    int a = j > 1 && h1 > .02f && h2 > .02f && eta[k - 2 * s] - zb[k - 2 * s] > .02f && by[k] < eta[k] && by[k - s] < eta[k - s], b = j < ny - 1 && h1 > .02f && h2 > .02f && eta[k + s] - zb[k + s] > .02f && by[k] < eta[k - s] && by[k + s] < eta[k];
    SIDES(eta, k, s, el, er, a, b) SIDES(V, k, s, ul, ur, a, b) SIDES(U, k, s, vl, vr, a, b) el = maxf(el, zb[k - s]); er = maxf(er, zb[k]);
    Flux F = line(el, ul, vl, foam[k - s], zb[k - s], er, ur, vr, foam[k], zb[k], by[k], gy[k]); gh[k] = F.h; gv[k] = F.u; gu[k] = F.v; gf[k] = F.c; ql[k] = F.pl; qr[k] = F.pr;
  }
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
