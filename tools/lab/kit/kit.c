// Fast helpers for the model maker (lib.py): soft normals, and how much of the sky every point sees.   gcc -O3 -march=native -ffast-math -shared -fPIC -o /tmp/kit.so kit.c -lm -lpthread
#include <math.h>
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
typedef float f; typedef struct { f x, y, z; } V;
static inline V sub(V a, V b) { return (V){a.x - b.x, a.y - b.y, a.z - b.z}; } static inline V cr(V a, V b) { return (V){a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline f dt(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; } static inline V nm(V a) { f l = sqrtf(dt(a, a)); l = l > 1e-20f ? 1 / l : 0; return (V){a.x * l, a.y * l, a.z * l}; }

// normals for every corner: the faces round a point count together as long as they turn less than `limit` (its cosine) from this one, each by its size and angle
static int by(const void *a, const void *b) { const long long x = *(const long long *)a, y = *(const long long *)b; return x < y ? -1 : x > y; }
void soften(const f *pos, const int *tri, int nt, f limit, f *out) {
  V *fn = malloc(nt * sizeof(V)); f *ar = malloc(nt * 4); const V *P = (const V *)pos; for (int t = 0; t < nt; t++) { V c = cr(sub(P[tri[3 * t + 1]], P[tri[3 * t]]), sub(P[tri[3 * t + 2]], P[tri[3 * t]])); ar[t] = sqrtf(dt(c, c)); fn[t] = nm(c); }
  // corners sorted by where they are (a tenth of a hundredth of a millimetre)
  typedef struct { long long k; int c; } K; K *ks = malloc(3L * nt * sizeof(K)); for (int c = 0; c < 3 * nt; c++) { V p = P[tri[c]]; long long x = llrintf(p.x * 1e5f) + 1048576, y = llrintf(p.y * 1e5f) + 1048576, z = llrintf(p.z * 1e5f) + 1048576; ks[c] = (K){(x << 42) | (y << 21) | z, c}; }
  qsort(ks, 3L * nt, sizeof(K), by);
  for (int i = 0; i < 3 * nt;) { int j = i; while (j < 3 * nt && ks[j].k == ks[i].k) j++; for (int a = i; a < j; a++) { int ca = ks[a].c; V n = fn[ca / 3], s = {0, 0, 0}; for (int b = i; b < j; b++) { int cb = ks[b].c, tb = cb / 3, q = cb % 3; if (dt(n, fn[tb]) < limit) continue; V o = P[tri[cb]], e1 = nm(sub(P[tri[3 * tb + (q + 1) % 3]], o)), e2 = nm(sub(P[tri[3 * tb + (q + 2) % 3]], o)); f d = dt(e1, e2); f w = ar[tb] * acosf(d > 1 ? 1 : d < -1 ? -1 : d); s.x += fn[tb].x * w; s.y += fn[tb].y * w; s.z += fn[tb].z * w; } s = nm(s); if (dt(s, s) < .5f) s = n; memcpy(out + 3 * ca, &s, 12); } i = j; }
  free(fn); free(ar); free(ks);
}

// ---- a tree of boxes over the triangles, and rays through it
typedef struct { f lo[3], hi[3]; int a, n; } B; static B *bv; static int nb; static int *ix; static const V *PT; static const int *TR; static V *mid;
static void grow(B *b, V p) { f q[3] = {p.x, p.y, p.z}; for (int k = 0; k < 3; k++) { if (q[k] < b->lo[k]) b->lo[k] = q[k]; if (q[k] > b->hi[k]) b->hi[k] = q[k]; } }
static int make(int a, int n) {
  int me = nb++; B b = {{1e9, 1e9, 1e9}, {-1e9, -1e9, -1e9}, a, n}; B c = b; for (int i = a; i < a + n; i++) { for (int k = 0; k < 3; k++) grow(&b, PT[TR[3 * ix[i] + k]]); grow(&c, mid[ix[i]]); }
  if (n > 4) { int ax = 0; f w = 0; for (int k = 0; k < 3; k++) if (c.hi[k] - c.lo[k] > w) { w = c.hi[k] - c.lo[k]; ax = k; }
    if (w > 1e-7f) { // the best of twelve cuts by the surface they leave
      enum { N = 12 }; B bin[N]; int cnt[N] = {0}; for (int i = 0; i < N; i++) bin[i] = (B){{1e9, 1e9, 1e9}, {-1e9, -1e9, -1e9}, 0, 0}; f s = N / w * .9999f; for (int i = a; i < a + n; i++) { f m = ((f *)&mid[ix[i]])[ax]; int q = (int)((m - c.lo[ax]) * s); cnt[q]++; for (int k = 0; k < 3; k++) grow(&bin[q], PT[TR[3 * ix[i] + k]]); }
      f best = 1e30f; int cut = -1; for (int q = 1; q < N; q++) { B l = {{1e9, 1e9, 1e9}, {-1e9, -1e9, -1e9}, 0, 0}, r = l; int nl = 0, nr = 0; for (int i = 0; i < N; i++) { B *t = i < q ? &l : &r; if (!cnt[i]) continue; *(i < q ? &nl : &nr) += cnt[i]; for (int k = 0; k < 3; k++) { if (bin[i].lo[k] < t->lo[k]) t->lo[k] = bin[i].lo[k]; if (bin[i].hi[k] > t->hi[k]) t->hi[k] = bin[i].hi[k]; } } if (!nl || !nr) continue; f dl[3], dr[3]; for (int k = 0; k < 3; k++) { dl[k] = l.hi[k] - l.lo[k]; dr[k] = r.hi[k] - r.lo[k]; } f co = nl * (dl[0] * dl[1] + dl[1] * dl[2] + dl[2] * dl[0]) + nr * (dr[0] * dr[1] + dr[1] * dr[2] + dr[2] * dr[0]); if (co < best) { best = co; cut = q; } }
      if (cut > 0) { int i = a, j = a + n - 1; while (i <= j) { f m = ((f *)&mid[ix[i]])[ax]; if ((int)((m - c.lo[ax]) * s) < cut) i++; else { int t = ix[i]; ix[i] = ix[j]; ix[j--] = t; } } if (i > a && i < a + n) { make(a, i - a); int r = make(i, a + n - i); b.a = r; b.n = 0; } } } }
  bv[me] = b; return me;
}
static int hit(V o, V d, f far) {
  int st[64], sp = 0; st[sp++] = 0; f id[3] = {1 / d.x, 1 / d.y, 1 / d.z}, oo[3] = {o.x, o.y, o.z};
  while (sp) { int me = st[--sp]; const B *b = bv + me; f t0 = 0, t1 = far; for (int k = 0; k < 3; k++) { f a = (b->lo[k] - oo[k]) * id[k], c = (b->hi[k] - oo[k]) * id[k]; if (a > c) { f t = a; a = c; c = t; } if (a > t0) t0 = a; if (c < t1) t1 = c; } if (t0 > t1 * 1.00001f) continue;
    if (b->n) { for (int i = b->a; i < b->a + b->n; i++) { const int *t = TR + 3 * ix[i]; V a = PT[t[0]], e1 = sub(PT[t[1]], a), e2 = sub(PT[t[2]], a), p = cr(d, e2); f det = dt(e1, p); if (fabsf(det) < 1e-14f) continue; f iv = 1 / det; V s = sub(o, a); f u = dt(s, p) * iv; if (u < 0 || u > 1) continue; V q = cr(s, e1); f v = dt(d, q) * iv; if (v < 0 || u + v > 1) continue; f tt = dt(e2, q) * iv; if (tt > 2e-5f && tt < far) return 1; } }
    else { st[sp++] = me + 1; st[sp++] = b->a; } } return 0;
}
typedef struct { const f *p, *n; int a, b, rays; f far, ground; unsigned char *out; } Job;
static void *work(void *x) {
  Job *j = x; for (int i = j->a; i < j->b; i++) { V p = {j->p[3 * i], j->p[3 * i + 1], j->p[3 * i + 2]}, n = {j->n[3 * i], j->n[3 * i + 1], j->n[3 * i + 2]}, t = nm(fabsf(n.y) < .9f ? cr(n, (V){0, 1, 0}) : cr(n, (V){1, 0, 0})), s = cr(n, t); V o = {p.x + n.x * 4e-4f, p.y + n.y * 4e-4f, p.z + n.z * 4e-4f}; f open = 0, r0 = fmodf(i * .754877f, 1), r1 = fmodf(i * .569840f, 1);
    for (int k = 0; k < j->rays; k++) { f u = (k + .5f) / j->rays, a = 6.2831853f * fmodf(k * .61803399f + r0, 1), r = sqrtf(fmodf(u + r1 / j->rays, 1)), z = sqrtf(1 - r * r); V d = {t.x * r * cosf(a) + s.x * r * sinf(a) + n.x * z, t.y * r * cosf(a) + s.y * r * sinf(a) + n.y * z, t.z * r * cosf(a) + s.z * r * sinf(a) + n.z * z}; if (d.y < 0 && j->ground > -1e8f) { f g = (j->ground - o.y) / d.y; if (g < j->far * .6f) { if (hit(o, d, g)) continue; open += .35f; continue; } } if (!hit(o, d, j->far)) open += 1; }
    j->out[i] = (unsigned char)(255 * open / j->rays + .5f); } return 0;
}
void sky(const f *tp, const int *tri, int nt, const f *p, const f *n, int np, int rays, f far, f ground, unsigned char *out) {
  PT = (const V *)tp; TR = tri; bv = malloc(2L * nt * sizeof(B) + 64); ix = malloc(nt * 4L); mid = malloc(nt * sizeof(V)); nb = 0; for (int i = 0; i < nt; i++) { ix[i] = i; V a = PT[tri[3 * i]], b = PT[tri[3 * i + 1]], c = PT[tri[3 * i + 2]]; mid[i] = (V){(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3}; } make(0, nt);
  enum { T = 2 }; pthread_t th[T]; Job j[T]; for (int i = 0; i < T; i++) { j[i] = (Job){p, n, (int)((long)np * i / T), (int)((long)np * (i + 1) / T), rays, far, ground, out}; pthread_create(&th[i], 0, work, &j[i]); } for (int i = 0; i < T; i++) pthread_join(th[i], 0); free(bv); free(ix); free(mid);
}
