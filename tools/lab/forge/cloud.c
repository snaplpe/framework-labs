// A block of cloud, 64 points a side, that repeats in all three directions: what smoke, dust, storm clouds and the tornado are cut out of.
//   red: billows (smooth noise swollen by round cells)   green: smaller and smaller round cells   blue: plain smooth noise
//   gcc -O3 -march=native -ffast-math -fopenmp cloud.c -o cloud -lm && ./cloud OUT
#include "forge.h"
#define S 64
static inline uint32_t h3(int x, int y, int z, uint32_t s) { return hash((uint32_t)x * 73856093u ^ hash((uint32_t)y * 19349663u ^ hash((uint32_t)z * 83492791u ^ s))); }
static float perlin(float x, float y, float z, int p, uint32_t s) {
  int X = (int)floorf(x), Y = (int)floorf(y), Z = (int)floorf(z); float u = x - X, v = y - Y, w = z - Z, f[3] = {u * u * u * (u * (u * 6 - 15) + 10), v * v * v * (v * (v * 6 - 15) + 10), w * w * w * (w * (w * 6 - 15) + 10)}, t = 0;
  for (int k = 0; k < 8; k++) { int i = k & 1, j = (k >> 1) & 1, l = k >> 2; uint32_t h = h3(wrap(X + i, p), wrap(Y + j, p), wrap(Z + l, p), s) % 12; static const float g[12][3] = {{1,1,0},{-1,1,0},{1,-1,0},{-1,-1,0},{1,0,1},{-1,0,1},{1,0,-1},{-1,0,-1},{0,1,1},{0,-1,1},{0,1,-1},{0,-1,-1}}; float d = g[h][0] * (u - i) + g[h][1] * (v - j) + g[h][2] * (w - l); t += d * (i ? f[0] : 1 - f[0]) * (j ? f[1] : 1 - f[1]) * (l ? f[2] : 1 - f[2]); } return t;
}
static float worley(float x, float y, float z, int p, uint32_t s) { int X = (int)floorf(x), Y = (int)floorf(y), Z = (int)floorf(z); float m = 9; for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { uint32_t h = h3(wrap(X + i, p), wrap(Y + j, p), wrap(Z + k, p), s); float a = X + i + u01(h) - x, b = Y + j + u01(hash(h)) - y, c = Z + k + u01(hash(hash(h))) - z, d = a * a + b * b + c * c; if (d < m) m = d; } return 1 - fminf(1, sqrtf(m)); }
static float pf(float x, float y, float z, int f, int o, uint32_t s) { float a = 1, t = 0, n = 0; for (int i = 0; i < o; i++) { t += a * perlin(x * f, y * f, z * f, f, s + i); n += a; a *= .55f; f *= 2; } return t / n; }
static float wf(float x, float y, float z, int f, int o, uint32_t s) { float a = 1, t = 0, n = 0; for (int i = 0; i < o; i++) { t += a * worley(x * f, y * f, z * f, f, s + i); n += a; a *= .5f; f *= 2; } return t / n; }
int main(int c, char **v) { (void)c; static float R[S * S * S], G[S * S * S], B[S * S * S];
  #pragma omp parallel for
  for (int k = 0; k < S; k++) for (int j = 0; j < S; j++) for (int i = 0; i < S; i++) { float x = (i + .5f) / S, y = (j + .5f) / S, z = (k + .5f) / S, p = .5f + .9f * pf(x, y, z, 4, 4, 1), w = wf(x, y, z, 4, 3, 9); int q = (k * S + j) * S + i; R[q] = clampf((p - (1 - w) * .62f) / (1 - .45f * .62f) , 0, 1); G[q] = wf(x, y, z, 8, 3, 21); B[q] = clampf(.5f + .85f * pf(x, y, z, 5, 4, 40), 0, 1); }
  float *a[3] = {R, G, B}; for (int q = 0; q < 3; q++) { float lo = 9, hi = -9; for (int i = 0; i < S * S * S; i++) { lo = fminf(lo, a[q][i]); hi = fmaxf(hi, a[q][i]); } for (int i = 0; i < S * S * S; i++) a[q][i] = (a[q][i] - lo) / (hi - lo); }
  static unsigned char out[512 * 512 * 3]; for (int k = 0; k < S; k++) for (int j = 0; j < S; j++) for (int i = 0; i < S; i++) { int px = (k % 8) * S + i, py = (k / 8) * S + j, q = (k * S + j) * S + i; for (int z = 0; z < 3; z++) out[3 * (py * 512 + px) + z] = (unsigned char)(255 * a[z][q] + .5f); }
  FILE *f = fopen(v[1], "wb"); fwrite(out, 1, sizeof out, f); fclose(f); return 0; }
