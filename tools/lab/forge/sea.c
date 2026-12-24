// The skin of moving water: ripples (as heights), foam, and a splash.
//   gcc -O3 -march=native -ffast-math -fopenmp sea.c -o sea -lm && ./sea OUT SIZE
#include "forge.h"
static int N; static const char *OUT;
static void raw(const char *name, const float *a, int w, int h, int c) { char p[512]; snprintf(p, 512, "%s/%s.raw", OUT, name); FILE *f = fopen(p, "wb"); int hd[3] = {w, h, c}; fwrite(hd, 4, 3, f); fwrite(a, 4, (size_t)w * h * c, f); fclose(f); printf("%s\n", name); }
// ripples: many small waves of all directions, mostly downstream (along u), steeper the shorter they are, with sharp crests and long troughs
static void ripples(void) {
  float *z = calloc((size_t)N * N, 4); Rng r = {11}; int n = 260; float kx[260], ky[260], a[260], ph[260]; for (int i = 0; i < n; i++) { float k = 2.5f * powf(34.f, (float)i / n), t = (rnd(&r) + rnd(&r) + rnd(&r) - 1.5f) * 1.5f; kx[i] = roundf(k * cosf(t)); ky[i] = roundf(k * sinf(t)); if (!kx[i] && !ky[i]) kx[i] = 1; float q = sqrtf(kx[i] * kx[i] + ky[i] * ky[i]); a[i] = powf(q, -1.42f); ph[i] = 6.2832f * rnd(&r); }
  #pragma omp parallel for
  for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) { float u = (i + .5f) / N, v = (j + .5f) / N, s = 0; for (int k = 0; k < n; k++) { float w = sinf(6.2831853f * (kx[k] * u + ky[k] * v) + ph[k]); s += a[k] * w; } z[j * N + i] = expf(.8f * s); }
  raw("ripples", z, N, N, 1); free(z);
}
// foam: lace drawn out between bubbles of all sizes. R: how much foam there has to be before this spot is white (0: at once), G: fine bubbles
static void foams(void) {
  float *c = calloc((size_t)N * N * 2, 4);
  #pragma omp parallel for
  for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) { float u = (i + .5f) / N, v = (j + .5f) / N, wx = .018f * fbm(u, v, 5, 5, 4, .55f, 3), wy = .018f * fbm(u, v, 5, 5, 4, .55f, 4); Cellp a = cells(u + wx, v + wy, 11, 14, .95f, 1), b = cells(u + 1.4f * wx, v + 1.4f * wy, 27, 33, .95f, 2), d = cells(u + wx, v + wy, 74, 80, .95f, 6), e = cells(u, v, 190, 190, .95f, 7);
    float lace = smooth(.20f, 0, a.e) * .95f + smooth(.22f, 0, b.e) * .75f + smooth(.28f, 0, d.e) * .4f, n = fbm(u, v, 4, 4, 5, .6f, 9), t = clampf(.62f - .42f * lace - .55f * n, .02f, 1); c[2 * (j * N + i)] = t; c[2 * (j * N + i) + 1] = clampf(.55f + .35f * smooth(.35f, 0, e.e) - .4f * smooth(.3f, .05f, e.d) * u01(e.id) + .25f * n, 0, 1); }
  raw("seafoam", c, N, N, 2); free(c);
}
// four splashes side by side, two by two: sheets torn into strings and drops, thrown upwards. Just how thick it is
static void splash(void) {
  int n = N / 2; float *c = calloc((size_t)N * N, 4);
  for (int q = 0; q < 4; q++) { Rng r = {100 + q}; float *t = calloc((size_t)n * n, 4);
    for (int k = 0; k < 2600; k++) { float g = powf(rnd(&r), .7f), an = (rnd(&r) - .5f) * 2.3f, len = g * (.42f + .08f * sinf(an * 7 + q * 2)), x = .5f + sinf(an) * len, y = .5f - cosf(an) * len * .95f + .22f + .10f * g * g, s = (.0025f + .012f * powf(rnd(&r), 5)) * (1.35f - g), al = rng2(&r, .3f, 1) * (1.15f - g); float st = 1 + 2.4f * rnd(&r); 
      int i0 = (x - s * 3) * n, i1 = (x + s * 3) * n, j0 = (y - s * 3 * st) * n, j1 = (y + s * 3 * st) * n; for (int j = j0; j <= j1; j++) for (int i = i0; i <= i1; i++) { if (i < 0 || j < 0 || i >= n || j >= n) continue; float dx = ((i + .5f) / n - x), dy = ((j + .5f) / n - y); float ax = dx * cosf(an) + dy * sinf(an), ay = (-dx * sinf(an) + dy * cosf(an)) / st, d = sqrtf(ax * ax + ay * ay) / s; t[j * n + i] += al * smooth(1.5f, .2f, d); } }
    for (int j = 0; j < n; j++) for (int i = 0; i < n; i++) { float u = (i + .5f) / n, v = (j + .5f) / n, dx = u - .5f, dy = v - .66f, d = sqrtf(dx * dx * 1.5f + dy * dy * 2.f), m = .38f * smooth(.36f, .02f, d) * (.6f + .8f * fbm(u, v, 6, 6, 5, .6f, 40 + q)), e = smooth(0, .08f, u) * smooth(1, .92f, u) * smooth(0, .08f, v) * smooth(1, .92f, v); c[((q >> 1) * n + j) * N + (q & 1) * n + i] = clampf((1 - expf(-1.1f * t[j * n + i]) + m) * e, 0, 1); } free(t); }
  raw("splash", c, N, N, 1); free(c);
}
int main(int c, char **v) { (void)c; OUT = v[1]; N = atoi(v[2]); ripples(); foams(); splash(); return 0; }
