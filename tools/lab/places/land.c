// Landforms: noise, rivers cutting into rising ground, screes, rain, how much sky every spot sees, and meshes as fine as the eye can tell from where it stands.
//   gcc -O3 -march=native -ffast-math -shared -fPIC -fopenmp -o /tmp/land.so tools/lab/places/land.c -lm      (land.py does it)
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
typedef uint32_t u32;
static inline u32 hsh(int x, int y, u32 s) { u32 h = (u32)x * 374761393u + (u32)y * 668265263u + s * 2246822519u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; h *= 2654435769u; return h ^ (h >> 15); }
static inline float u01(u32 h) { return (h >> 8) * (1.0f / 16777216.0f); }
static inline float lerpf(float a, float b, float t) { return a + (b - a) * t; }
static inline float clampf(float v, float a, float b) { return v < a ? a : v > b ? b : v; }
static inline float grad(float x, float y, u32 s) {          // gradient noise, about -1..1
  int i = (int)floorf(x), j = (int)floorf(y); float fx = x - i, fy = y - j, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10), r[4];
  for (int k = 0; k < 4; k++) { int a = k & 1, b = k >> 1; float t = u01(hsh(i + a, j + b, s)) * 6.2831853f; r[k] = cosf(t) * (fx - a) + sinf(t) * (fy - b); } return 1.5f * lerpf(lerpf(r[0], r[1], u), lerpf(r[2], r[3], u), v);
}
// kind: 0 rolling, 1 ridged, 2 billowed. x0, z0: the place of the first cell; wx, wz: how far each cell is shifted before it is looked up (or NULL)
void fbm(float *o, int w, int h, double x0, double z0, double cell, float freq, int oct, float gain, float lac, u32 seed, int kind, const float *wx, const float *wz) {
#pragma omp parallel for
  for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
    int q = j * w + i; float x = (float)(x0 + i * cell) + (wx ? wx[q] : 0), y = (float)(z0 + j * cell) + (wz ? wz[q] : 0), f = freq, a = 1, s = 0, t = 0, prev = 1;
    for (int k = 0; k < oct; k++) { float n = grad(x * f, y * f, seed + k * 101u); if (kind == 1) { n = 1 - fabsf(n) * 1.35f; n *= n; n *= prev; prev = clampf(n * 1.6f, 0, 1); } else if (kind == 2) n = fabsf(n) * 2 - 1; s += a * n; t += a; a *= gain; f *= lac; } o[q] = s / t;
  }
}
// cells: distance to the nearest point (F1), to the second (F2), and a number that belongs to the nearest
void cells(float *f1, float *f2, float *id, int w, int h, double x0, double z0, double cell, float freq, u32 seed, float jit, const float *wx, const float *wz) {
#pragma omp parallel for
  for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
    int q = j * w + i; float x = ((float)(x0 + i * cell) + (wx ? wx[q] : 0)) * freq, y = ((float)(z0 + j * cell) + (wz ? wz[q] : 0)) * freq; int a = (int)floorf(x), b = (int)floorf(y); float d1 = 1e9f, d2 = 1e9f, n = 0;
    for (int v = b - 1; v <= b + 1; v++) for (int u = a - 1; u <= a + 1; u++) { u32 r = hsh(u, v, seed); float px = u + 0.5f + jit * (u01(r) - 0.5f), py = v + 0.5f + jit * (u01(r * 48271u + 11u) - 0.5f), d = (px - x) * (px - x) + (py - y) * (py - y); if (d < d1) { d2 = d1; d1 = d; n = u01(r * 69621u + 7u); } else if (d < d2) d2 = d; }
    f1[q] = sqrtf(d1); if (f2) f2[q] = sqrtf(d2); if (id) id[q] = n;
  }
}

// ---------- water running off, cell to cell, always downhill ----------
typedef struct { float z; int i; } Node;
static void push(Node *H, int *n, Node v) { int c = (*n)++; while (c) { int p = (c - 1) >> 1; if (H[p].z <= v.z) break; H[c] = H[p]; c = p; } H[c] = v; }
static Node pop(Node *H, int *n) { Node r = H[0], v = H[--(*n)]; int p = 0, c; while ((c = 2 * p + 1) < *n) { if (c + 1 < *n && H[c + 1].z < H[c].z) c++; if (H[c].z >= v.z) break; H[p] = H[c]; p = c; } H[p] = v; return r; }
static const int DX[8] = {1, -1, 0, 0, 1, 1, -1, -1}, DY[8] = {0, 0, 1, -1, 1, -1, 1, -1}; static const float DL[8] = {1, 1, 1, 1, 1.41421356f, 1.41421356f, 1.41421356f, 1.41421356f};
// Fills hollows just enough for them to drain, and says for every cell where its water goes (to) and in which order to visit them (lowest first). `out`: cells the water may leave by (else the edges).
static void drain(const float *h, float *f, int n, int m, int *to, int *order, const unsigned char *out, float eps) {
  int N = n * m, cnt = 0, k = 0; Node *H = malloc(sizeof(Node) * (N + 1)); unsigned char *seen = calloc(N, 1);
  for (int i = 0; i < N; i++) { int x = i % n, y = i / n; int edge = out ? out[i] : (x == 0 || y == 0 || x == n - 1 || y == m - 1); if (edge) { f[i] = h[i]; to[i] = i; seen[i] = 1; push(H, &cnt, (Node){h[i], i}); } }
  while (cnt) { Node c = pop(H, &cnt); order[k++] = c.i; int x = c.i % n, y = c.i / n; for (int d = 0; d < 8; d++) { int a = x + DX[d], b = y + DY[d]; if (a < 0 || b < 0 || a >= n || b >= m) continue; int j = b * n + a; if (seen[j]) continue; seen[j] = 1; float z = h[j]; if (z <= c.z) z = c.z + eps * DL[d]; f[j] = z; to[j] = c.i; push(H, &cnt, (Node){z, j}); } }
  // where there is a steeper way down than the one that found it, take that
  for (int i = 0; i < N; i++) { if (to[i] == i) continue; int x = i % n, y = i / n; float best = (f[i] - f[to[i]]) / ((x != to[i] % n && y != to[i] / n) ? 1.41421356f : 1); for (int d = 0; d < 8; d++) { int a = x + DX[d], b = y + DY[d]; if (a < 0 || b < 0 || a >= n || b >= m) continue; int j = b * n + a; float s = (f[i] - f[j]) / DL[d]; if (s > best) { best = s; to[i] = j; } } }
  free(H); free(seen);
}
// Rising ground cut by rivers (Braun and Willett 2013): dh/dt = U - K A^m S, with creep of the slopes (kd) and no slope steeper than `steep` lasting. area: what runs through every cell, m2.
void rivers(float *h, const float *U, const float *K, int n, int m, float cell, float dt, int steps, float mexp, float kd, float steep, const unsigned char *out, float *area) {
  int N = n * m; float *f = malloc(4 * N), *t = malloc(4 * N); int *to = malloc(4 * N), *ord = malloc(4 * N);
  for (int s = 0; s < steps; s++) {
    drain(h, f, n, m, to, ord, out, 1e-3f * cell); for (int i = 0; i < N; i++) area[i] = cell * cell; for (int k = N - 1; k >= 0; k--) { int i = ord[k]; if (to[i] != i) area[to[i]] += area[i]; }
    for (int k = 0; k < N; k++) { int i = ord[k], j = to[i]; if (i == j) continue; int dg = (i % n != j % n) && (i / n != j / n); float dx = cell * (dg ? 1.41421356f : 1), F = K[i] * dt * powf(area[i], mexp) / dx, hr = h[j], z = (h[i] + dt * U[i] + F * hr) / (1 + F); if (h[i] + dt * U[i] < hr) z = h[i] + dt * U[i]; if (steep > 0 && z > hr + steep * dx) z = hr + steep * dx; h[i] = z; }
    if (kd > 0) { float a = kd * dt / (cell * cell); int it = 1 + (int)(a / 0.2f); a /= it; for (int q = 0; q < it; q++) { memcpy(t, h, 4 * N);
#pragma omp parallel for
      for (int y = 1; y < m - 1; y++) for (int x = 1; x < n - 1; x++) { int i = y * n + x; if (out && out[i]) continue; h[i] = t[i] + a * (t[i - 1] + t[i + 1] + t[i - n] + t[i + n] - 4 * t[i]); } } }
  }
  free(f); free(t); free(to); free(ord);
}
void flow(const float *h, int n, int m, float cell, float *area) { int N = n * m; float *f = malloc(4 * N); int *to = malloc(4 * N), *ord = malloc(4 * N); drain(h, f, n, m, to, ord, NULL, 1e-3f * cell); for (int i = 0; i < N; i++) area[i] = cell * cell; for (int k = N - 1; k >= 0; k--) { int i = ord[k]; if (to[i] != i) area[to[i]] += area[i]; } free(f); free(to); free(ord); }
// loose stuff slides until no slope is steeper than `talus` (rise over run; per cell if `tal` is given)
void slide(float *h, int n, int m, float cell, float talus, const float *tal, int it) {
  float *d = malloc(4 * n * m); for (int k = 0; k < it; k++) { memset(d, 0, 4 * n * m); for (int y = 1; y < m - 1; y++) for (int x = 1; x < n - 1; x++) { int i = y * n + x; float T = (tal ? tal[i] : talus) * cell, sum = 0, mx = 0, e[8]; for (int q = 0; q < 8; q++) { float s = h[i] - h[i + DY[q] * n + DX[q]] - T * DL[q]; e[q] = s > 0 ? s : 0; sum += e[q]; if (e[q] > mx) mx = e[q]; } if (sum <= 0) continue; float mv = 0.45f * mx; d[i] -= mv; for (int q = 0; q < 8; q++) d[i + DY[q] * n + DX[q]] += mv * e[q] / sum; } for (int i = 0; i < n * m; i++) h[i] += d[i]; } free(d);
}
// rain, drop by drop: each runs downhill, takes earth along where it is fast and drops it where it is slow. hard: how hard the ground is (1 = as given); wear: what has been taken or left (may be NULL)
void rain(float *h, int n, int m, float cell, int drops, u32 seed, float inertia, float cap, float dep, float ero, float evap, int life, int rad, const float *hard, float *wear) {
  int R = rad, bn = 0; int bx[256], by[256]; float bw[256], bs = 0; for (int y = -R; y <= R; y++) for (int x = -R; x <= R; x++) { float w = R + 0.5f - sqrtf((float)(x * x + y * y)); if (w > 0 && bn < 256) { bx[bn] = x; by[bn] = y; bw[bn++] = w; bs += w; } } for (int i = 0; i < bn; i++) bw[i] /= bs;
  for (int d = 0; d < drops; d++) {
    u32 r = hsh(d, d >> 7, seed); float px = u01(r) * (n - 3) + 1, py = u01(r * 48271u + 77u) * (m - 3) + 1, vx = 0, vy = 0, sp = 1, wa = 1, sed = 0;
    for (int s = 0; s < life; s++) {
      int x = (int)px, y = (int)py; float u = px - x, v = py - y; int i = y * n + x; float a = h[i], b = h[i + 1], c = h[i + n], e = h[i + n + 1], gx = ((b - a) * (1 - v) + (e - c) * v) / cell, gy = ((c - a) * (1 - u) + (e - b) * u) / cell, z = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + e * u) * v;
      vx = vx * inertia - gx * (1 - inertia); vy = vy * inertia - gy * (1 - inertia); float l = sqrtf(vx * vx + vy * vy); if (l < 1e-6f) break; vx /= l; vy /= l; px += vx; py += vy; if (px < 1 || py < 1 || px >= n - 2 || py >= m - 2) break;
      x = (int)px; y = (int)py; u = px - x; v = py - y; int j = y * n + x; float z2 = (h[j] * (1 - u) + h[j + 1] * u) * (1 - v) + (h[j + n] * (1 - u) + h[j + n + 1] * u) * v, dz = z2 - z, C = fmaxf(-dz / cell, 0.01f) * sp * wa * cap * cell;
      if (sed > C || dz > 0) { float q = dz > 0 ? fminf(dz, sed) : (sed - C) * dep; sed -= q; float x0 = px - vx, y0 = py - vy; int X = (int)x0, Y = (int)y0; float U = x0 - X, V = y0 - Y; int k = Y * n + X; h[k] += q * (1 - U) * (1 - V); h[k + 1] += q * U * (1 - V); h[k + n] += q * (1 - U) * V; h[k + n + 1] += q * U * V; if (wear) wear[k] += q; }
      else { float q = fminf((C - sed) * ero / (hard ? hard[i] : 1), -dz); for (int k = 0; k < bn; k++) { int X = i % n + bx[k], Y = i / n + by[k]; if (X < 0 || Y < 0 || X >= n || Y >= m) continue; h[Y * n + X] -= q * bw[k]; if (wear) wear[Y * n + X] -= q * bw[k]; } sed += q; }
      sp = sqrtf(fmaxf(0, sp * sp - dz / cell * 4)); wa *= 1 - evap; if (wa < 0.01f) break;
    }
  }
}
// how much of the sky every cell sees (0..1), looked for in `dirs` directions as far as `reach` metres
void open_sky(const float *h, int n, int m, float cell, float reach, int dirs, float *o) {
#pragma omp parallel for
  for (int y = 0; y < m; y++) for (int x = 0; x < n; x++) { float s = 0, z = h[y * n + x]; for (int d = 0; d < dirs; d++) { float a = (d + 0.37f) * 6.2831853f / dirs, cx = cosf(a), cy = sinf(a), mx = 0; for (float t = 1.5f; t * cell < reach; t *= 1.35f) { int X = (int)(x + cx * t + 0.5f), Y = (int)(y + cy * t + 0.5f); if (X < 0 || Y < 0 || X >= n || Y >= m) break; float k = (h[Y * n + X] - z) / (t * cell); if (k > mx) mx = k; } s += 1 - mx / sqrtf(1 + mx * mx); } o[y * n + x] = s / dirs; }
}
// which cells can be seen from any of the eyes (x, y in cells, z in metres); lift: how much higher the ground is taken to be (trees on it)
void seen(const float *h, int n, int m, float cell, const float *eyes, int ne, float lift, unsigned char *o) {
  memset(o, 0, n * m); for (int e = 0; e < ne; e++) { float ex = eyes[3 * e], ey = eyes[3 * e + 1], ez = eyes[3 * e + 2]; int rays = 4 * (n + m);
#pragma omp parallel for
    for (int r = 0; r < rays; r++) { float a = r * 6.2831853f / rays, cx = cosf(a), cy = sinf(a), hi = -1e9f; for (float t = 1; ; t += 0.7f) { float x = ex + cx * t, y = ey + cy * t; int X = (int)x, Y = (int)y; if (X < 0 || Y < 0 || X >= n - 1 || Y >= m - 1) break; float d = t * cell, u = x - X, v = y - Y; int i = Y * n + X; float z = (h[i] * (1 - u) + h[i + 1] * u) * (1 - v) + (h[i + n] * (1 - u) + h[i + n + 1] * u) * v, k = (z - d * d / 1.70e7f - ez) / d; if (k + lift / d >= hi) { o[i] = o[i + 1] = o[i + n] = o[i + n + 1] = 1; } if (k > hi) hi = k; } } }
}
// A mesh of right-angled triangles (Evans, Kirkpatrick and Townsend 2001), finer where the ground is rough and where the eye is near. n = 2^k + 1. err: how far it may be off, as a share of the
// distance to cell (cx, cy) (r0: the least distance, in cells, that counts). keep: cells that matter (or NULL). Returns the number of triangles; T: three cell numbers each.
static const float *rh; static float *re; static int rn; static const unsigned char *rk; static int *rT; static long rc, rm;
static void split(int ax, int ay, int bx, int by, int cx, int cy) {
  int mx = (ax + bx) >> 1, my = (ay + by) >> 1; if (abs(ax - cx) + abs(ay - cy) > 1 && re[my * rn + mx] > 1.0f) { split(cx, cy, ax, ay, mx, my); split(bx, by, cx, cy, mx, my); return; }
  if (rk) { int x0 = ax < bx ? ax : bx, x1 = ax < bx ? bx : ax, y0 = ay < by ? ay : by, y1 = ay < by ? by : ay; if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy; int st = (x1 - x0) / 24 + 1, ok = 0; for (int y = y0; y <= y1 && !ok; y += st) for (int x = x0; x <= x1; x += st) if (rk[y * rn + x]) { ok = 1; break; } if (!ok) return; }
  if (rc < rm) { rT[3 * rc] = ay * rn + ax; rT[3 * rc + 1] = by * rn + bx; rT[3 * rc + 2] = cy * rn + cx; } rc++;
}
long mesh(const float *h, int n, float cell, float cx, float cy, float r0, float err, const unsigned char *keep, int *T, long most) {
  int t = n - 1; float *E = calloc((size_t)n * n, 4); long tris = (long)t * t * 2 - 2, par = tris - (long)t * t;
  for (long i = tris - 1; i >= 0; i--) {
    long id = i + 2; int ax = 0, ay = 0, bx = 0, by = 0, x = 0, y = 0; if (id & 1) bx = by = x = t; else ax = ay = y = t; while ((id >>= 1) > 1) { int mx = (ax + bx) >> 1, my = (ay + by) >> 1; if (id & 1) { bx = ax; by = ay; ax = x; ay = y; } else { ax = bx; ay = by; bx = x; by = y; } x = mx; y = my; }
    int mx = (ax + bx) >> 1, my = (ay + by) >> 1, dx = mx + my - ay, dy = my + ax - mx; int k = my * n + mx; float d = sqrtf((mx - cx) * (mx - cx) + (my - cy) * (my - cy)); if (d < r0) d = r0; float e = fabsf(0.5f * (h[ay * n + ax] + h[by * n + bx]) - h[k]) / (d * cell * err); if (e > E[k]) E[k] = e;
    if (i < par) { int lx = (ax + x) >> 1, ly = (ay + y) >> 1, qx = (bx + x) >> 1, qy = (by + y) >> 1; float a = E[ly * n + lx], b = E[qy * n + qx]; if (a > E[k]) E[k] = a; if (b > E[k]) E[k] = b; } (void)dx; (void)dy;
  }
  rh = h; re = E; rn = n; rk = keep; rT = T; rc = 0; rm = most; split(0, 0, t, t, t, 0); split(t, t, 0, 0, 0, t); free(E); return rc;
}
