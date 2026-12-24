// Air round a building coming down, with the dust in it: a small wind tunnel of cells (Stam 1999, "Stable Fluids", on a staggered grid). What falls pushes the
// air out from under it, and the air takes the dust along. Three kinds of dust, by colour. All arrays are 32-bit floats, x fastest, then z, then y.
//   u, v, w   speed through the low-x, low-y and low-z side of every cell      d0 d1 d2   dust, 0 to about 1      bg   the wind further out, at 9 x 5 x 9 points
typedef float f32; typedef unsigned u32; typedef unsigned char u8;
#define EXPORT(n) __attribute__((export_name(#n)))
extern unsigned char __heap_base; static u32 brk = 0;
static void *grab(u32 bytes) { if (!brk) brk = (u32)&__heap_base; brk = (brk + 15) & ~15u; void *p = (void *)brk; brk += bytes; u32 have = __builtin_wasm_memory_size(0) * 65536u; if (brk > have) __builtin_wasm_memory_grow(0, (brk - have + 65535) / 65536); return p; }
static int nx, ny, nz, N; static f32 h, *u, *v, *w, *d[3], *bg, *t0, *t1, *t2, *p, *dv; static u8 *out;
#define ID(i, j, k) (((j) * nz + (k)) * nx + (i))
static inline f32 cl(f32 x, f32 a, f32 b) { return x < a ? a : x > b ? b : x; } static f32 ex(f32 x) { x = 1 + x / 256; for (int i = 0; i < 8; i++) x *= x; return x; }     // e to the x, for small x
EXPORT(init) void init(int a, int b, int c, f32 s) { brk = 0; nx = a; ny = b; nz = c; h = s; N = a * b * c; f32 **all[] = {&u, &v, &w, &d[0], &d[1], &d[2], &t0, &t1, &t2, &p, &dv}; for (u32 i = 0; i < sizeof all / sizeof *all; i++) { *all[i] = grab(N * 4); for (int k = 0; k < N; k++) (*all[i])[k] = 0; } bg = grab(9 * 5 * 9 * 3 * 4); out = grab(N * 4); for (int k = 0; k < 9 * 5 * 9 * 3; k++) bg[k] = 0; }
EXPORT(where) void *where(int i) { void *a[] = {u, v, w, d[0], d[1], d[2], bg, out}; return a[i]; }
// a value between the points of a grid, given where in cells
static inline f32 at(const f32 *q, f32 x, f32 y, f32 z) {
  x = cl(x, 0, nx - 1.001f); y = cl(y, 0, ny - 1.001f); z = cl(z, 0, nz - 1.001f); int i = (int)x, j = (int)y, k = (int)z; f32 a = x - i, b = y - j, c = z - k; int o = ID(i, j, k), s = nx, r = nx * nz;
  f32 e0 = q[o] + (q[o + 1] - q[o]) * a, e1 = q[o + s] + (q[o + s + 1] - q[o + s]) * a, e2 = q[o + r] + (q[o + r + 1] - q[o + r]) * a, e3 = q[o + r + s] + (q[o + r + s + 1] - q[o + r + s]) * a; e0 += (e1 - e0) * c; e2 += (e3 - e2) * c; return e0 + (e2 - e0) * b;
}
static inline f32 far(int c, f32 x, f32 y, f32 z) { x = cl(x / nx * 8, 0, 7.999f); y = cl(y / ny * 4, 0, 3.999f); z = cl(z / nz * 8, 0, 7.999f); int i = (int)x, j = (int)y, k = (int)z; f32 a = x - i, b = y - j, e = z - k, t = 0; for (int q = 0; q < 8; q++) { int I = q & 1, J = (q >> 1) & 1, K = q >> 2; t += bg[3 * (((j + J) * 9 + k + K) * 9 + i + I) + c] * (I ? a : 1 - a) * (J ? b : 1 - b) * (K ? e : 1 - e); } return t; }
// dt; pull: how fast the air falls in with the wind outside, 1/s; sink: how fast the dust settles, m/s; fade: share lost a second
EXPORT(step) f32 step(f32 dt, f32 pull, f32 sink, f32 fade) {
  f32 c = dt / h, k1 = 1 - ex(-pull * dt); int r = nx * nz;
  // the wind outside
  for (int j = 0; j < ny; j++) for (int k = 0; k < nz; k++) for (int i = 0; i < nx; i++) { int o = ID(i, j, k); f32 e = (i == 0 || k == 0 || i == nx - 1 || k == nz - 1 || j == ny - 1) ? 1 : k1; u[o] += (far(0, i, j + .5f, k + .5f) - u[o]) * e; v[o] += (far(1, i + .5f, j, k + .5f) - v[o]) * e; w[o] += (far(2, i + .5f, j + .5f, k) - w[o]) * e; if (!j) v[o] = 0; }
  // no more air may flow into a cell than out of it
  for (int o = 0; o < N; o++) { dv[o] = 0; p[o] *= .6f; }
  for (int j = 0; j < ny - 1; j++) for (int k = 0; k < nz - 1; k++) for (int i = 0; i < nx - 1; i++) { int o = ID(i, j, k); dv[o] = u[o + 1] - u[o] + v[o + r] - v[o] + w[o + nx] - w[o]; }
  for (int it = 0; it < 14; it++) for (int col = 0; col < 2; col++) for (int j = 0; j < ny - 1; j++) for (int k = 1; k < nz - 1; k++) for (int i = 1 + ((j + k + col) & 1); i < nx - 1; i += 2) { int o = ID(i, j, k); f32 s = p[o - 1] + p[o + 1] + p[o - nx] + p[o + nx] + p[o + r] + (j ? p[o - r] : 0), n = j ? 6 : 5; p[o] += 1.6f * ((s - dv[o]) / n - p[o]); }
  for (int j = 0; j < ny; j++) for (int k = 1; k < nz; k++) for (int i = 1; i < nx; i++) { int o = ID(i, j, k); u[o] -= p[o] - p[o - 1]; w[o] -= p[o] - p[o - nx]; if (j) v[o] -= p[o] - p[o - r]; }
  // everything is carried to where the air takes it: look back along the flow for what arrives here
  for (int j = 0; j < ny; j++) for (int k = 0; k < nz; k++) for (int i = 0; i < nx; i++) {
    int o = ID(i, j, k); f32 a = u[o], b = at(v, i - .5f, j + .5f, k), e = at(w, i - .5f, j, k + .5f); t0[o] = at(u, i - a * c, j - b * c, k - e * c);
    b = v[o]; a = at(u, i + .5f, j - .5f, k); e = at(w, i, j - .5f, k + .5f); t1[o] = j ? at(v, i - a * c, j - b * c, k - e * c) : 0; e = w[o]; a = at(u, i + .5f, j, k - .5f); b = at(v, i, j + .5f, k - .5f); t2[o] = at(w, i - a * c, j - b * c, k - e * c); }
  f32 *x = u; u = t0; t0 = x; x = v; v = t1; t1 = x; x = w; w = t2; t2 = x; f32 keep = ex(-fade * dt), sum = 0;
  for (int j = 0; j < ny; j++) for (int k = 0; k < nz; k++) for (int i = 0; i < nx; i++) {
    int o = ID(i, j, k); f32 a = i < nx - 1 ? .5f * (u[o] + u[o + 1]) : u[o], b = (j < ny - 1 ? .5f * (v[o] + v[o + r]) : v[o]) - sink, e = k < nz - 1 ? .5f * (w[o] + w[o + nx]) : w[o]; if (!j && b < 0) b *= .4f; f32 X = i - a * c, Y = j - b * c, Z = k - e * c; int in = X > -1 && X < nx && Z > -1 && Z < nz && Y < ny;
    if (!in) { t0[o] = t1[o] = t2[o] = 0; continue; } t0[o] = keep * at(d[0], X, Y, Z); t1[o] = keep * at(d[1], X, Y, Z); t2[o] = keep * at(d[2], X, Y, Z); sum += t0[o] + t1[o] + t2[o]; }
  for (int q = 0; q < 3; q++) { f32 *y = d[q]; if (q == 0) { d[0] = t0; t0 = y; } else if (q == 1) { d[1] = t1; t1 = y; } else { d[2] = t2; t2 = y; } }
  for (int o = 0; o < N; o++) for (int q = 0; q < 3; q++) out[4 * o + q] = (u8)(255.f * __builtin_sqrtf(cl(d[q][o], 0, 1)) + .5f); return sum;
}
