// Tools for making surface maps out of real shapes: a height for every point (in metres), a colour and a roughness, all repeating
// seamlessly. Stones, grains, fibres and pores are put in one by one; the normal map and the shading in the hollows come out of the heights.
#pragma once
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <omp.h>
typedef struct { float x, y, z; } V3;
typedef struct { int w, h; float W, H; float *z; V3 *c; float *r; } Map;           // w x h points covering W x H metres: height, colour (linear), roughness
static inline float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
static inline float mix(float a, float b, float t) { return a + (b - a) * t; }
static inline V3 mix3(V3 a, V3 b, float t) { return (V3){mix(a.x, b.x, t), mix(a.y, b.y, t), mix(a.z, b.z, t)}; }
static inline V3 mul3(V3 a, float t) { return (V3){a.x * t, a.y * t, a.z * t}; }
static inline float smooth(float a, float b, float x) { x = clampf((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
static inline V3 hex(uint32_t c) { float f[3]; for (int i = 0; i < 3; i++) { float v = ((c >> (16 - 8 * i)) & 255) / 255.f; f[i] = v <= .04045f ? v / 12.92f : powf((v + .055f) / 1.055f, 2.4f); } return (V3){f[0], f[1], f[2]}; }
static inline uint32_t hash(uint32_t x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
static inline uint32_t hash2(int x, int y, uint32_t s) { return hash((uint32_t)x * 73856093u ^ hash((uint32_t)y * 19349663u ^ hash(s))); }
static inline float u01(uint32_t h) { return (h >> 8) * (1.f / 16777216.f); }
typedef struct { uint64_t s; } Rng;
static inline float rnd(Rng *r) { r->s = r->s * 6364136223846793005ull + 1442695040888963407ull; return ((uint32_t)(r->s >> 40)) * (1.f / 16777216.f); }
static inline float rng2(Rng *r, float a, float b) { return a + (b - a) * rnd(r); }
static inline int wrap(int a, int n) { a %= n; return a < 0 ? a + n : a; }
static const float GX[16] = {1, .9239f, .7071f, .3827f, 0, -.3827f, -.7071f, -.9239f, -1, -.9239f, -.7071f, -.3827f, 0, .3827f, .7071f, .9239f}, GY[16] = {0, .3827f, .7071f, .9239f, 1, .9239f, .7071f, .3827f, 0, -.3827f, -.7071f, -.9239f, -1, -.9239f, -.7071f, -.3827f};
// smooth noise, about -1 to 1, repeating every px, py cells
static inline float noise(float x, float y, int px, int py, uint32_t s) {
  int X = (int)floorf(x), Y = (int)floorf(y); float u = x - X, v = y - Y, fu = u * u * u * (u * (u * 6 - 15) + 10), fv = v * v * v * (v * (v * 6 - 15) + 10); int x0 = wrap(X, px), x1 = wrap(X + 1, px), y0 = wrap(Y, py), y1 = wrap(Y + 1, py);
  int a = hash2(x0, y0, s) & 15, b = hash2(x1, y0, s) & 15, c = hash2(x0, y1, s) & 15, d = hash2(x1, y1, s) & 15;
  float n0 = GX[a] * u + GY[a] * v, n1 = GX[b] * (u - 1) + GY[b] * v, n2 = GX[c] * u + GY[c] * (v - 1), n3 = GX[d] * (u - 1) + GY[d] * (v - 1); return 1.5f * mix(mix(n0, n1, fu), mix(n2, n3, fu), fv);
}
// several sizes of it: u, v from 0 to 1 over the map, fx, fy cells across it at the coarsest
static inline float fbm(float u, float v, int fx, int fy, int oct, float gain, uint32_t s) { float a = 1, t = 0, n = 0; for (int i = 0; i < oct; i++) { t += a * noise(u * fx, v * fy, fx, fy, s + i * 101); n += a; a *= gain; fx *= 2; fy *= 2; } return t / n; }
static inline float ridge(float u, float v, int fx, int fy, int oct, float gain, uint32_t s) { float a = 1, t = 0, n = 0; for (int i = 0; i < oct; i++) { t += a * (1 - 2 * fabsf(noise(u * fx, v * fy, fx, fy, s + i * 57))); n += a; a *= gain; fx *= 2; fy *= 2; } return t / n; }
// cells round scattered points: distance to the nearest and to the edge with the next, and which one it is
typedef struct { float d, e; uint32_t id; float dx, dy; } Cellp;
static inline Cellp cells(float u, float v, int fx, int fy, float jit, uint32_t s) {
  float x = u * fx, y = v * fy; int X = (int)floorf(x), Y = (int)floorf(y); float d1 = 1e9, d2 = 1e9; Cellp r = {0}; float bx = 0, by = 0, cx = 0, cy = 0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { uint32_t h = hash2(wrap(X + i, fx), wrap(Y + j, fy), s); float px = X + i + .5f + jit * (u01(h) - .5f), py = Y + j + .5f + jit * (u01(hash(h)) - .5f), dx = px - x, dy = py - y, d = dx * dx + dy * dy; if (d < d1) { d2 = d1; cx = bx; cy = by; d1 = d; bx = dx; by = dy; r.id = h; } else if (d < d2) { d2 = d; cx = dx; cy = dy; } }
  float ex = cx - bx, ey = cy - by, l = sqrtf(ex * ex + ey * ey) + 1e-9f; r.e = ((bx + cx) * ex + (by + cy) * ey) / (2 * l); r.d = sqrtf(d1); r.dx = bx; r.dy = by; return r;
}
static Map make(int w, int h, float W, float H) { Map m = {w, h, W, H, calloc((size_t)w * h, 4), calloc((size_t)w * h, sizeof(V3)), calloc((size_t)w * h, 4)}; return m; }
#define EACH(m) _Pragma("omp parallel for schedule(static)") for (int j = 0; j < (m).h; j++) for (int i = 0, k = j * (m).w; i < (m).w; i++, k++)
#define UV float u = (i + .5f) / m.w, v = (j + .5f) / m.h; (void)u; (void)v;
// call f for every point within r metres of (x, y), wrapped round the map: k its index, px, py where it lies from there in metres
#define AROUND(m, x, y, rr) { float sx_ = (m).W / (m).w, sy_ = (m).H / (m).h; int i0_ = (int)floorf(((x) - (rr)) / sx_), i1_ = (int)ceilf(((x) + (rr)) / sx_), j0_ = (int)floorf(((y) - (rr)) / sy_), j1_ = (int)ceilf(((y) + (rr)) / sy_); \
  for (int jj_ = j0_; jj_ <= j1_; jj_++) for (int ii_ = i0_; ii_ <= i1_; ii_++) { int k = wrap(jj_, (m).h) * (m).w + wrap(ii_, (m).w); float px = (ii_ + .5f) * sx_ - (x), py = (jj_ + .5f) * sy_ - (y); (void)k;
#define DONE }}
// a crushed or rounded stone, seen from above: n flat faces looking up in all directions, and an outline
typedef struct { int n; float nx[14], ny[14], nz[14], h[14]; int m; float ox[12], oy[12], od[12]; } Stone;
static Stone stone(Rng *r, float R, float flat) {
  Stone s; s.n = 8 + (int)(rnd(r) * 6); for (int i = 0; i < s.n; i++) { float a = 6.2832f * rnd(r), t = i == 0 ? rng2(r, 0, .2f) : rng2(r, .35f, 1.25f); s.nx[i] = sinf(t) * cosf(a); s.ny[i] = sinf(t) * sinf(a); s.nz[i] = cosf(t); s.h[i] = R * rng2(r, .78f, 1.f) * (i == 0 ? flat : mix(flat, 1, sinf(t))); }
  s.m = 6 + (int)(rnd(r) * 5); float a0 = 6.2832f * rnd(r), as = rng2(r, .68f, 1), ca = cosf(a0), sa = sinf(a0); for (int i = 0; i < s.m; i++) { float a = 6.2832f * (i + .7f * rnd(r)) / s.m, x = cosf(a), y = sinf(a); s.ox[i] = x; s.oy[i] = y; s.od[i] = R * rng2(r, .82f, 1.f) * sqrtf(powf(x * ca + y * sa, 2) + as * as * powf(-x * sa + y * ca, 2)); } return s;
}
static inline float stoneTop(const Stone *s, float x, float y, float soft) { float z = 1e9; for (int i = 0; i < s->n; i++) { float t = (s->h[i] - s->nx[i] * x - s->ny[i] * y) / fmaxf(s->nz[i], .12f); if (soft > 0) { float h = clampf(.5f + .5f * (z - t) / soft, 0, 1); z = z > 1e8 ? t : mix(z, t, h) - soft * h * (1 - h); } else z = fminf(z, t); } return z; }
static inline float stoneOut(const Stone *s, float x, float y) { float d = -1e9; for (int i = 0; i < s->m; i++) d = fmaxf(d, s->ox[i] * x + s->oy[i] * y - s->od[i]); return d; }     // below nought inside its outline
// how much of the sky each point sees, looked up along 12 lines
static float *occlusion(const Map *m, float reach) {
  float *o = malloc((size_t)m->w * m->h * 4), sx = m->W / m->w, sy = m->H / m->h;
  #pragma omp parallel for schedule(static)
  for (int j = 0; j < m->h; j++) for (int i = 0; i < m->w; i++) { float z = m->z[j * m->w + i], t = 0; for (int a = 0; a < 12; a++) { float cx = cosf(a * .5236f + .1f), cy = sinf(a * .5236f + .1f), top = 0; for (int s = 1; s <= 7; s++) { float d = reach * s * s / 49.f; int x = (int)lroundf(cx * d / sx), y = (int)lroundf(cy * d / sy); if (!x && !y) continue; float q = (m->z[wrap(j + y, m->h) * m->w + wrap(i + x, m->w)] - z) / d; if (q > top) top = q; } float s = top / sqrtf(1 + top * top); t += 1 - s * s; } o[j * m->w + i] = t / 12; }
  return o;
}
static void blurz(Map *m, int n) { float *t = malloc((size_t)m->w * m->h * 4); for (int p = 0; p < n; p++) { _Pragma("omp parallel for") for (int j = 0; j < m->h; j++) for (int i = 0; i < m->w; i++) { float a = 0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) a += m->z[wrap(j + y, m->h) * m->w + wrap(i + x, m->w)] * (y ? 1 : 2) * (x ? 1 : 2); t[j * m->w + i] = a / 16; } memcpy(m->z, t, (size_t)m->w * m->h * 4); } free(t); }
static void save(Map *m, const char *dir, const char *name, float reach) {     // height, colour, roughness and occlusion, one after the other, as 32-bit numbers
  char p[512]; snprintf(p, 512, "%s/%s.f32", dir, name); FILE *f = fopen(p, "wb"); float *o = occlusion(m, reach); float hd[4] = {m->w, m->h, m->W, m->H}; size_t n = (size_t)m->w * m->h; fwrite(hd, 4, 4, f); fwrite(m->z, 4, n, f); fwrite(m->c, 12, n, f); fwrite(m->r, 4, n, f); fwrite(o, 4, n, f); fclose(f); free(o); printf("%s %dx%d\n", name, m->w, m->h);
}
