// What is inside: broken faces of concrete, brick, clay, stone, plaster, wood and foam, and glass that has gone to dice.
//   gcc -O3 -march=native -ffast-math -fopenmp broken.c -o broken -lm && ./broken OUT SIZE [name...]
#include "forge.h"
static const char *OUT; static int N;
static int want(int c, char **v, const char *n) { if (c < 4) return 1; for (int i = 3; i < c; i++) if (!strcmp(v[i], n)) return 1; return 0; }

// Broken concrete: grey paste full of sand, with the stones either snapped through, left standing proud, or pulled out leaving their print
static void concrete(void) {
  Map m = make(N, N, .5f, .5f); Rng r = {77};
  EACH(m) { UV
    float a = fbm(u, v, 9, 9, 3, .5f, 1), b = fbm(u, v, 60, 60, 3, .6f, 2), t = fbm(u, v, 5, 5, 4, .5f, 8); Cellp s = cells(u, v, 760, 760, .95f, 3); float n = noise(u * 900, v * 900, 900, 900, 12);
    m.z[k] = .0026f * a + .0011f * b + .00020f * (1 - s.d) * u01(s.id) + .00006f * n;
    V3 paste = mix3(hex(0xaeaaa0), hex(0x918e87), clampf(.5f + .9f * t, 0, 1)); paste = mul3(paste, .94f + .2f * b + .05f * n); float sd = u01(hash(s.id)); m.c[k] = mix3(paste, sd < .5f ? hex(0xbdb39c) : hex(0x857c6f), .35f * smooth(.55f, .2f, s.d)); m.r[k] = .94f; }
  uint32_t sandy[] = {0xc9bb9d, 0xa8977c, 0x8b7f70, 0xd8cfba, 0x6b655d, 0xb39d80, 0x9b938a, 0x57534e};
  for (int q = 0; q < 34000; q++) { float R = .00022f + .0011f * powf(rnd(&r), 3.2f), x = rnd(&r) * m.W, y = rnd(&r) * m.H, up = rng2(&r, .1f, .75f); Stone s = stone(&r, R, .75f); V3 c = mul3(hex(sandy[(int)(rnd(&r) * 8)]), rng2(&r, .8f, 1.1f)); float zc = m.z[wrap((int)(y / m.H * N), N) * N + wrap((int)(x / m.W * N), N)], show = rng2(&r, .35f, .95f);
    AROUND(m, x, y, 1.1f * R) float d = stoneOut(&s, px, py); if (d > 0) continue; float z = zc - (1 - up) * R + stoneTop(&s, px, py, .2f * R); if (z > m.z[k]) { m.z[k] = z; m.c[k] = mix3(m.c[k], c, show); m.r[k] = .8f; } DONE }
  uint32_t pal[] = {0x8d8a84, 0xa39a8b, 0x7a746c, 0xb5a78f, 0x6b6a6c, 0x94826d, 0x575a5e, 0xc2b7a4, 0x8a7566, 0x9fa3a2};
  float *own = calloc((size_t)N * N, 4);
  for (int q = 0; q < 5200; q++) {
    float R = .0021f + .0099f * powf(1 - (float)q / 5200, 3.2f), x = rnd(&r) * m.W, y = rnd(&r) * m.H; { int c = wrap((int)(y / m.H * N), N) * N + wrap((int)(x / m.W * N), N); if (own[c] > 0) continue; int bad = 0; for (int a = 0; a < 10 && !bad; a++) { int d = wrap((int)((y + .85f * R * sinf(a * .628f)) / m.H * N), N) * N + wrap((int)((x + .85f * R * cosf(a * .628f)) / m.W * N), N); if (own[d] > 0) bad = 1; } if (bad) continue; }
    Stone s = stone(&r, R, .8f); float how = rnd(&r), sink = R * rng2(&r, .35f, .75f), tx = rng2(&r, -.22f, .22f), ty = rng2(&r, -.22f, .22f), zc = 0; int nc = 0; V3 base = hex(pal[(int)(rnd(&r) * 10)]); float dark = rng2(&r, .8f, 1.12f), band = rnd(&r); uint32_t sd = q * 7919 + 5; float ba = 6.28f * rnd(&r);
    AROUND(m, x, y, .3f * R) if (px * px + py * py < .09f * R * R) { zc += m.z[k]; nc++; } DONE zc /= nc;
    AROUND(m, x, y, 1.25f * R) float d = stoneOut(&s, px, py), u = (px + x) / m.W, v = (py + y) / m.H, wob = .0005f * noise(u * 210, v * 210, 210, 210, 31); d += wob; if (d > 0) { if (d < .0007f && how > .3f) { m.z[k] -= .0004f * (1 - d / .0007f); m.c[k] = mul3(m.c[k], .72f + .28f * d / .0007f); } continue; }
      own[k] = 1; float f1 = noise(u * 300, v * 300, 300, 300, sd), f2 = fbm(u, v, 110, 110, 3, .6f, sd + 9), st = noise((px * cosf(ba) + py * sinf(ba)) * 500 + 3 * f2, band * 50, 4096, 64, sd); V3 c = mul3(base, dark * (1 + .13f * f2 + .1f * f1 + (band > .6f ? .16f * st : 0)));
      if (how < .26f) { float e = clampf(-d / R, 0, 1), z = zc + .0004f - sink * sqrtf(1 - (1 - e) * (1 - e)); m.z[k] = fminf(m.z[k], z + .00016f * f1 + .0004f * f2); m.c[k] = mix3(mul3(hex(0xa3a096), .96f + .16f * f2 + .06f * f1), c, .14f); m.r[k] = .88f; }        // its print in the paste: smooth and paler
      else if (how < .62f) { float z = zc - sink + stoneTop(&s, px, py, .0008f); if (z > m.z[k]) { float film = smooth(.1f, .5f, noise(u * 90, v * 90, 90, 90, sd + 3)); m.z[k] = z + .00006f * f1; m.c[k] = mix3(c, hex(0xb4b0a6), .55f * film + .25f * smooth(-.0012f, 0, d)); m.r[k] = mix(.7f, .92f, film); } else own[k] = .5f; }   // standing proud, some paste still on it
      else { m.z[k] = zc + tx * px + ty * py + .0011f * f2 + .00012f * f1; m.c[k] = mul3(c, 1.08f); m.r[k] = .62f; }              // snapped through
    DONE
  }
  for (int q = 0; q < 900; q++) { float R = .0004f + .0021f * powf(rnd(&r), 4), x = rnd(&r) * m.W, y = rnd(&r) * m.H; AROUND(m, x, y, R) float d = sqrtf(px * px + py * py) / R; if (d < 1 && own[k] == 0) { m.z[k] -= .8f * R * sqrtf(1 - d * d); m.c[k] = mul3(m.c[k], .86f); } DONE }     // air bubbles
  save(&m, OUT, "concrete_broken", .012f);
}

// Fired clay broken open: grainy, full of small pores and bits of other colours. A brick is coarse, with a darker heart in places; a roof tile is fine and even
static void clay(const char *name, int brick) {
  Map m = make(N, N, brick ? .32f : .25f, brick ? .32f : .25f); Rng r = {brick ? 5 : 9}; V3 A = hex(brick ? 0xb8613f : 0xcf7d54), B = hex(brick ? 0x8c3f2a : 0xb9633f), C = hex(brick ? 0xcf8a63 : 0xe0a079);
  EACH(m) { UV
    float a = fbm(u, v, 7, 7, 4, .55f, 1), b = fbm(u, v, 48, 48, 4, .62f, 2), h = ridge(u, v, 14, 14, 3, .5f, 3), t = fbm(u, v, 4, 4, 4, .55f, 5); Cellp g = cells(u, v, brick ? 230 : 330, brick ? 230 : 330, .95f, 6); float id = u01(g.id);
    m.z[k] = (brick ? .0021f : .0011f) * a + (brick ? .0011f : .00045f) * b + (brick ? .0008f : .0005f) * h + (brick ? .0003f : .00012f) * (1 - g.d) * (id > .4f);
    float str = fbm(u, v, 3, 11, 4, .6f, 15); V3 c = mix3(A, B, clampf(.5f + 1.1f * t + .5f * str, 0, 1)); if (brick) c = mix3(c, hex(0x5a3029), .55f * smooth(.22f, .6f, str + .5f * t)); c = mix3(c, C, clampf(.35f * b + .2f * h, 0, .5f)); if (id > .95f) c = mix3(c, hex(id > .985f ? 0xd9b596 : 0x6b3022), .5f * smooth(.6f, .2f, g.d)); m.c[k] = mul3(c, .92f + .2f * u01(hash(g.id))); m.r[k] = .95f; }
  for (int q = 0; q < (brick ? 1500 : 420); q++) {        // grit: burnt grains, chalk, ironstone
    float R = (brick ? .0003f : .0002f) + (brick ? .0027f : .0011f) * powf(rnd(&r), 6), x = rnd(&r) * m.W, y = rnd(&r) * m.H; Stone s = stone(&r, R, .7f); float how = rnd(&r), t = rnd(&r), zc = m.z[wrap((int)(y / m.H * N), N) * N + wrap((int)(x / m.W * N), N)]; V3 c = mul3(hex(t < .16f ? 0xdcc0a0 : t < .5f ? 0x7a4030 : t < .72f ? 0x47302b : t < .86f ? 0xa8694c : 0xc99a7a), rng2(&r, .85f, 1.1f));
    AROUND(m, x, y, 1.1f * R) float d = stoneOut(&s, px, py); if (d > 0) continue; if (how < .35f) { m.z[k] -= .7f * R * sqrtf(clampf(-d / R, 0, 1)); m.c[k] = mul3(m.c[k], .8f); } else { m.z[k] = fmaxf(m.z[k], zc - .5f * R + stoneTop(&s, px, py, 0)); m.c[k] = c; m.r[k] = .75f; } DONE }
  for (int q = 0; q < (brick ? 2600 : 900); q++) { float R = .0003f + (brick ? .0015f : .0005f) * powf(rnd(&r), 5), x = rnd(&r) * m.W, y = rnd(&r) * m.H, e = rng2(&r, .4f, 1), an = 3.14f * rnd(&r), ca = cosf(an), sa = sinf(an); AROUND(m, x, y, R) float X = px * ca + py * sa, Y = (-px * sa + py * ca) / e, d = sqrtf(X * X + Y * Y) / R; if (d < 1) { m.z[k] -= .9f * R * sqrtf(1 - d * d); m.c[k] = mul3(m.c[k], .7f); } DONE }
  save(&m, OUT, name, .008f);
}

// Sandstone: grain by grain, breaking in shallow steps along its beds. Granite: crystals, each split along its own flat faces
static void sandstone(void) {
  Map m = make(N, N, .5f, .5f);
  EACH(m) { UV
    float w = .02f * fbm(u, v, 4, 4, 3, .5f, 1), a = fbm(u, v, 7, 7, 4, .55f, 2), b = fbm(u, v, 60, 60, 3, .6f, 3), bed = fbm(u, v + w, 2, 22, 4, .6f, 4), q0 = (a + .35f * bed) * 5, st = (floorf(q0) + smooth(.62f, 1, q0 - floorf(q0))) / 5, gr = noise(u * 1000, v * 1000, 1000, 1000, 11); Cellp g = cells(u, v, 640, 640, .95f, 5); float id = u01(g.id);
    m.z[k] = .0030f * mix(a, st, .7f) + .0005f * b + .00035f * (1 - g.d) * id; V3 c = mix3(hex(0xd3b78d), hex(0xb58f63), clampf(.5f + 1.2f * bed, 0, 1)); c = mix3(c, hex(0xe3d2b0), clampf(.5f * b, 0, .6f)); if (id > .93f) c = mix3(c, hex(id > .97f ? 0x6a4a35 : 0xf2ead8), .7f); m.c[k] = mul3(c, .88f + .2f * u01(hash(g.id)) + .07f * gr + .08f * b); m.r[k] = .96f; }
  save(&m, OUT, "sandstone_broken", .010f);
}
static void granite(void) {
  Map m = make(N, N, .4f, .4f);
  EACH(m) { UV
    float wx = .0032f * fbm(u, v, 110, 110, 3, .6f, 1), wy = .0032f * fbm(u, v, 110, 110, 3, .6f, 2), a = fbm(u, v, 6, 6, 5, .58f, 3), b = fbm(u, v, 80, 80, 3, .6f, 13); Cellp g = cells(u + wx, v + wy, 112, 112, .98f, 4), s = cells(u + 1.4f * wx, v + 1.4f * wy, 260, 260, .98f, 5); float id = u01(g.id), sm = u01(s.id), n = noise(u * 620, v * 620, 620, 620, 6), cl = fbm(u, v, 9, 9, 3, .5f, 9);
    float tx = u01(hash(g.id + 1)) - .5f, ty = u01(hash(g.id + 2)) - .5f, X = g.dx * m.W / 112, Y = g.dy * m.H / 112, z = .0036f * a + .0009f * b + .75f * (tx * X + ty * Y) + .0007f * (u01(hash(g.id + 3)) - .5f) + .00006f * n; V3 c; float ro;
    if (id < .38f) { c = mul3(mix3(hex(0x8e8b85), hex(0x74726e), u01(hash(g.id + 5))), .95f + .16f * n); ro = .34f; z += .0005f * fbm(u, v, 170, 170, 2, .6f, 7); }           // quartz: glassy, uneven
    else if (id < .8f) { c = mix3(hex(0xcdc7bb), hex(0xb0a89b), clampf(.5f + .5f * n + .4f * (u01(hash(g.id + 6)) - .5f), 0, 1)); c = mul3(c, 1 + .06f * sinf((X * tx + Y * ty) * 12000)); ro = .5f; }     // white feldspar, in fine steps
    else { c = mix3(hex(0xbf9c8c), hex(0xa5827a), clampf(.5f + .6f * n, 0, 1)); ro = .52f; }                                                                             // pink feldspar
    if (sm < .16f + .16f * cl) { float t2x = u01(hash(s.id + 1)) - .5f, t2y = u01(hash(s.id + 2)) - .5f; c = hex(sm < .12f ? 0x2b2924 : 0x4b433a); ro = .3f; z += -.0002f + 1.1f * (t2x * s.dx + t2y * s.dy) * m.W / 260; }      // black mica in flakes, in clusters
    c = mix3(c, mul3(hex(0x9a958c), .9f), .35f * smooth(.10f, 0, g.e)); m.z[k] = z; m.c[k] = mul3(c, .93f + .16f * a); m.r[k] = ro; }
  save(&m, OUT, "granite_broken", .008f);
}
// Plaster: chalk white, soft, full of tiny bubbles
static void gypsum(void) {
  Map m = make(N, N, .25f, .25f); Rng r = {3};
  EACH(m) { UV float a = fbm(u, v, 8, 8, 4, .55f, 1), b = fbm(u, v, 46, 46, 5, .68f, 2), h = ridge(u, v, 22, 22, 3, .55f, 4); Cellp g = cells(u + .004f * b, v + .004f * a, 120, 120, .95f, 3), q = cells(u, v, 420, 420, .95f, 7); m.z[k] = .0015f * a + .0011f * b + .0005f * h + .0005f * smooth(.6f, .1f, g.d) * u01(g.id) + .00014f * (1 - q.d) * u01(q.id); m.c[k] = mul3(mix3(hex(0xe9e6de), hex(0xcfcbc0), clampf(.5f + a, 0, 1)), .94f + .12f * b); m.r[k] = .97f; }
  for (int q = 0; q < 3800; q++) { float R = .00012f + .0011f * powf(rnd(&r), 7), x = rnd(&r) * m.W, y = rnd(&r) * m.H; AROUND(m, x, y, R) float d = sqrtf(px * px + py * py) / R; if (d < 1) { m.z[k] -= .8f * R * sqrtf(1 - d * d); m.c[k] = mul3(m.c[k], .9f); } DONE }
  save(&m, OUT, "gypsum_broken", .005f);
}
// Wood torn along its length: bundles of fibres pulled up, ending raggedly one over the other. Fibres run along u
static void wood(void) {
  int w = 2 * N, h = N; Map m = make(w, h, .6f, .15f); Rng r = {21};
  EACH(m) { UV float ring = fbm(u, v, 2, 26, 3, .55f, 1), f = fbm(u, v, 6, 260, 3, .7f, 2), g = fbm(u, v, 14, 620, 2, .7f, 3), a = fbm(u, v, 4, 12, 3, .5f, 4); m.z[k] = .0010f * a + .00045f * f + .00016f * g; V3 c = mix3(hex(0xe9cf9f), hex(0xc99a5f), smooth(-.1f, .55f, ring)); m.c[k] = mul3(c, .95f + .13f * f + .08f * g); m.r[k] = .86f; }
  for (int q = 0; q < 2600; q++) {                      // the bundles: long strips lying on the rest, pointed at one or both ends
    float t = 1 - (float)q / 2600, L = rng2(&r, .012f, .12f) * (.35f + .65f * t), B = L * rng2(&r, .012f, .035f) + .0003f, T = B * rng2(&r, .3f, .75f), x = rnd(&r) * m.W, y = rnd(&r) * m.H, tilt = rng2(&r, -.02f, .02f), lift = rng2(&r, 0, .0012f) * (rnd(&r) < .3f ? 1 : .15f), sh = rng2(&r, .84f, 1.12f), dir = rnd(&r) < .5f ? 1 : -1; uint32_t sd = q * 31 + 7; float zc = m.z[wrap((int)(y / m.H * h), h) * w + wrap((int)(x / m.W * w), w)];
    float sx = m.W / w, sy = m.H / h; int i0 = (int)floorf((x - L / 2) / sx), i1 = (int)ceilf((x + L / 2) / sx), jr = (int)ceilf((B + L * .02f) / sy) + 1, jc = (int)(y / sy);
    for (int jj = jc - jr; jj <= jc + jr; jj++) for (int ii = i0; ii <= i1; ii++) { float px = (ii + .5f) * sx - x, py = (jj + .5f) * sy - y - tilt * px, s = dir * px / L + .5f; if (s < 0 || s > 1) continue; float wd = B * .5f * smooth(0, .06f, s) * (1 - powf(s, 2.2f)) * (1 + .35f * noise(px * 260 + q, q * .37f, 4096, 4096, sd)), q1 = fabsf(py) / (wd + 1e-7f); if (q1 > 1) continue; int k = wrap(jj, h) * w + wrap(ii, w); float n = noise(px * 25, py * 3800, 4096, 4096, sd), z = zc + T * sqrtf(1 - q1 * q1) + lift * s * s + .00010f * n; if (z > m.z[k]) { m.z[k] = z; float v = (jj + .5f) / h, u = (ii + .5f) / w, ring = fbm(wrap(ii, w) / (float)w, v - floorf(v), 2, 26, 3, .55f, 1); (void)u; m.c[k] = mul3(mix3(hex(0xefd8ac), hex(0xcfa268), smooth(-.1f, .55f, ring)), sh * (.96f + .12f * n)); } } }
  save(&m, OUT, "wood_broken", .004f);
}
static void foam(void) {
  Map m = make(N, N, .3f, .3f); EACH(m) { UV float a = fbm(u, v, 9, 9, 4, .55f, 1), b = fbm(u, v, 40, 40, 3, .6f, 4); Cellp g = cells(u, v, 210, 210, .9f, 2); float cup = u01(g.id); m.z[k] = .0022f * a + .0008f * b - .0004f * (1 - smooth(0, .5f, g.d)) * (cup > .35f) + .00025f * smooth(.12f, 0, g.e); m.c[k] = mul3((V3){.88f, .88f, .88f}, .9f + .1f * u01(hash(g.id)) + .05f * a); m.r[k] = .8f; } save(&m, OUT, "foam_broken", .006f);
}
// Toughened glass gone to dice: a net of cracks, each little block tilted its own way. Colour carries the brightness of the cracks, roughness their whiteness
static void dice(void) {
  Map m = make(N, N, .4f, .4f); EACH(m) { UV float wx = .0010f * noise(u * 40, v * 40, 40, 40, 8), wy = .0010f * noise(u * 40, v * 40, 40, 40, 9); Cellp g = cells(u + wx, v + wy, 38, 38, .8f, 1), g2 = cells(u + wx, v + wy, 38, 38, .8f, 1); float X = g.dx * m.W / 38, Y = g.dy * m.H / 38, tx = u01(hash(g.id + 1)) - .5f, ty = u01(hash(g.id + 2)) - .5f, e = g2.e * m.W / 38, crack = smooth(.0007f, .0001f, e), near = smooth(.0032f, 0, e), sh = noise(u * 420 + 5 * tx, v * 420, 420, 420, 3);
    m.z[k] = .10f * (tx * X + ty * Y) - .0010f * crack; float w = clampf(crack * .9f + near * (.18f + .16f * sh) + .05f * u01(g.id), 0, 1); m.c[k] = (V3){w, w, w}; m.r[k] = mix(.04f, .6f, crack); } save(&m, OUT, "dice", .003f);
}
// The bed of a brick that has come off its wall: sandy mortar still stuck to it, and the bare brick where that has pulled away
static void mortar(const char *name, int block) {
  Map m = make(N, N, .4f, .4f); Rng r = {41};
  EACH(m) { UV
    float a = fbm(u, v, 6, 6, 4, .55f, 1), b = fbm(u, v, 50, 50, 4, .62f, 2), e = fbm(u, v, 9, 9, 5, .6f, 3) + .25f * b, on = smooth(-.10f, -.02f, e), n = noise(u * 700, v * 700, 700, 700, 4); Cellp g = cells(u, v, 520, 520, .95f, 5); float id = u01(g.id);
    V3 mo = mix3(hex(0xc4bcab), hex(0xa29a8b), clampf(.5f + a + .4f * b, 0, 1)); mo = mix3(mo, id < .5f ? hex(0xd8cdb4) : id < .85f ? hex(0x978a76) : hex(0x5e564c), .5f * smooth(.55f, .15f, g.d)); V3 br = block ? mix3(hex(0x9d9b95), hex(0x7f7d78), clampf(.5f + 1.2f * b, 0, 1)) : mix3(hex(0xb4603f), hex(0x8f4531), clampf(.5f + 1.2f * b, 0, 1));
    m.z[k] = .0011f * a + .0006f * b + .00018f * (1 - g.d) * id * on + .0024f * on + .00006f * n; m.c[k] = mix3(mul3(br, .95f + .1f * n), mul3(mo, .95f + .1f * n), on * (.86f + .14f * smooth(-.02f, .2f, e))); m.r[k] = .95f; }
  for (int q = 0; q < 500; q++) { float R = .0003f + .0016f * powf(rnd(&r), 4), x = rnd(&r) * m.W, y = rnd(&r) * m.H; AROUND(m, x, y, R) float d = sqrtf(px * px + py * py) / R; if (d < 1) { m.z[k] -= .8f * R * sqrtf(1 - d * d); m.c[k] = mul3(m.c[k], .82f); } DONE }
  save(&m, OUT, name, .008f);
}
int main(int c, char **v) {
  OUT = v[1]; N = atoi(v[2]);
  if (want(c, v, "concrete")) concrete(); if (want(c, v, "brick")) clay("brick_broken", 1); if (want(c, v, "clay")) clay("clay_broken", 0); if (want(c, v, "sandstone")) sandstone(); if (want(c, v, "granite")) granite(); if (want(c, v, "gypsum")) gypsum(); if (want(c, v, "wood")) wood(); if (want(c, v, "foam")) foam(); if (want(c, v, "dice")) dice(); if (want(c, v, "mortar")) { mortar("mortar_broken", 0); mortar("mortar_block", 1); }
  return 0;
}
