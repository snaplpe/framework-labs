// The air over a place: the sun and the moon on their way across the sky, the colour the air scatters (worked out from what air is made of, after Hillaire 2020, "A Scalable and
// Production Ready Sky and Atmosphere Rendering Technique"), clouds, stars, the light that all of it throws on the ground, and how the eye adapts to it.
//
// Light is counted so that a white surface shows the number itself: `uSunCol` is what the sun adds to a white surface that faces it, skyIrr(n) what the sky adds.
import type * as THREE_NS from 'three';
import { LIT, NOISE, OUT } from './glsl';

type T3 = typeof THREE_NS;
type V3 = [number, number, number];
export interface AirSpec {
  lat: number; north: number; tilt: number;                 // latitude; which way north is (degrees from -z towards +x); how far north the sun stands that day (its declination)
  moon: number;                                             // how many hours the moon runs behind the sun
  aurora?: number;                                          // how strong the northern lights are at night (0..1)
  haze: number; cover: number; base: number; top: number; lumps: number; wisps: number;      // dust in the air (1: clear); share of the sky under cloud; undersides and tops of the clouds, km; their size; high thin cloud
  ground: V3;                                               // what the land looks like from afar: how much of each colour it sends back
  wind: V3;                                                 // which way (x, z) and how fast, m/s
  mist: [number, number, number];                           // fog that lies on the land: how thick per metre at its foot, where that is, how high it reaches
}
export type AirState = { hour: number } & AirSpec;

// ---------- what air does to light, per km ----------
const RG = 6360, RT = 6460, BR = [5.802e-3, 13.558e-3, 33.1e-3], BM = 3.996e-3, BX = 4.44e-3, BO = [0.65e-3, 1.881e-3, 0.085e-3];
const E0: V3 = [4.0 * 0.95, 4.0, 4.0 * 1.13];                // sunlight above the air, in the white balance of a camera set for daylight
const TW = 128, TH = 48, MS = 20;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), mixf = (a: number, b: number, k: number) => a + (b - a) * k, smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const HM = Math.sqrt(RT * RT - RG * RG);
const probit = (p: number) => { const t = Math.sqrt(-2 * Math.log(Math.min(p, 1 - p))), z = t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t); return p < 0.5 ? -z : z; };      // how far from the middle of a bell curve a share of it lies

/** The two tables of the air: how much light gets through it to a height from an angle, and what light scattered many times adds. */
function tables(haze: number) {
  const T = new Float32Array(TW * TH * 4), M = new Float32Array(MS * MS * 4);
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
    const rho = HM * (j / (TH - 1)), r = Math.sqrt(rho * rho + RG * RG), dmin = RT - r, dmax = rho + HM, d = dmin + (i / (TW - 1)) * (dmax - dmin), mu = d < 1e-6 ? 1 : clamp((HM * HM - rho * rho - d * d) / (2 * r * d), -1, 1); let a = 0, b = 0, c = 0; const n = 40;
    for (let k = 0; k < n; k++) { const t = d * (k + 0.5) / n, h = Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG; a += Math.exp(-h / 8); b += Math.exp(-h / 1.2); c += Math.max(0, 1 - Math.abs(h - 25) / 15); }
    const s = d / n; for (let k = 0; k < 3; k++) T[4 * (j * TW + i) + k] = Math.exp(-s * (BR[k] * a + BX * haze * b + BO[k] * c)); T[4 * (j * TW + i) + 3] = 1;
  }
  const through = (h: number, mu: number): V3 => {
    const r = RG + clamp(h, 0, 99.9); if (mu < 0 && r * r * (mu * mu - 1) + RG * RG > 0) return [0, 0, 0]; const rho = Math.sqrt(Math.max(0, r * r - RG * RG)), d = Math.max(0, -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + RT * RT))), dmin = RT - r, dmax = rho + HM;
    const x = clamp((d - dmin) / (dmax - dmin), 0, 1) * (TW - 1), y = clamp(rho / HM, 0, 1) * (TH - 1), i = Math.min(TW - 2, Math.floor(x)), j = Math.min(TH - 2, Math.floor(y)), fx = x - i, fy = y - j, o = 4 * (j * TW + i), W = 4 * TW; return [0, 1, 2].map((k) => mixf(mixf(T[o + k], T[o + 4 + k], fx), mixf(T[o + W + k], T[o + W + 4 + k], fx), fy)) as V3;
  };
  const dirs = 32, steps = 16;
  for (let j = 0; j < MS; j++) for (let i = 0; i < MS; i++) {
    const cs = i / (MS - 1) * 2 - 1, h0 = 0.01 + (j / (MS - 1)) * 99.8, r0 = RG + h0, sun = [Math.sqrt(1 - cs * cs), cs]; const L = [0, 0, 0], F = [0, 0, 0];
    for (let q = 0; q < dirs; q++) {
      const y = 1 - 2 * (q + 0.5) / dirs, s = Math.sqrt(1 - y * y), a = q * 2.399963, dx = s * Math.cos(a), dz = s * Math.sin(a), b = r0 * y, dg = b * b - (r0 * r0 - RG * RG), hit = y < 0 && dg > 0, len = hit ? -b - Math.sqrt(dg) : -b + Math.sqrt(b * b - (r0 * r0 - RT * RT)), dt = len / steps, t = [1, 1, 1];
      for (let k = 0; k < steps; k++) {
        const u = (k + 0.5) * dt, px = dx * u, py = r0 + y * u, pz = dz * u, r = Math.hypot(px, py, pz), h = r - RG, er = Math.exp(-h / 8), em = Math.exp(-h / 1.2) * haze, eo = Math.max(0, 1 - Math.abs(h - 25) / 15), Ts = through(h, (px * sun[0] + py * sun[1]) / r);
        for (let c = 0; c < 3; c++) { const sc = BR[c] * er + BM * em, ex = BR[c] * er + BX * em + BO[c] * eo + 1e-9, st = Math.exp(-ex * dt), g = (1 - st) / ex; L[c] += t[c] * sc * Ts[c] / (4 * Math.PI) * g; F[c] += t[c] * sc * g; t[c] *= st; }
      }
      if (hit) { const px = dx * len, py = r0 + y * len, r = Math.hypot(px, py, dz * len), m = (px * sun[0] + py * sun[1]) / r, Ts = through(0, m); for (let c = 0; c < 3; c++) L[c] += t[c] * Ts[c] * Math.max(0, m) * 0.25 / Math.PI; }
    }
    for (let c = 0; c < 3; c++) M[4 * (j * MS + i) + c] = L[c] / dirs / (1 - Math.min(0.98, F[c] / dirs)); M[4 * (j * MS + i) + 3] = 1;
  }
  return { T, M, through };
}

const AIRGL = `
  uniform sampler2D tThrough, tMany, tSky; uniform float uHaze; uniform vec4 uMist;
  const float RG = ${RG}.0, RT = ${RT}.0, HM = ${HM.toFixed(4)}; const vec3 BR = vec3(${BR.join(', ')}), BO = vec3(${BO.join(', ')});
  vec3 through(float h, float mu) {
    float r = RG + clamp(h, 0.0, 99.9); if (mu < 0.0 && r * r * (mu * mu - 1.0) + RG * RG > 0.0) return vec3(0.0); float rho = sqrt(max(0.0, r * r - RG * RG)), d = max(0.0, -r * mu + sqrt(max(0.0, r * r * (mu * mu - 1.0) + RT * RT))), a = RT - r, b = rho + HM;
    vec2 u = vec2((d - a) / (b - a), rho / HM); return textureLod(tThrough, (clamp(u, 0.0, 1.0) * vec2(${TW - 1}.0, ${TH - 1}.0) + 0.5) / vec2(${TW}.0, ${TH}.0), 0.0).rgb; }
  vec3 many(float h, float mu) { return textureLod(tMany, (vec2(mu * 0.5 + 0.5, clamp(h / 99.8, 0.0, 1.0)) * ${MS - 1}.0 + 0.5) / ${MS}.0, 0.0).rgb; }
  // the picture of the clear sky: all the way round, and finer the nearer the horizon
  vec2 skyUv(vec3 d) { float e = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963; return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, 0.5 + 0.5 * sign(e) * sqrt(abs(e))); }
  vec3 clearSky(vec3 d) { return textureLod(tSky, skyUv(d), 0.0).rgb; }
`;
/** Haze: what the air between the eye and a point takes away and adds, and the mist that lies on the land. For shaders that draw what is far off, and for the picture itself. */
export const HAZE = AIRGL + `
  uniform vec3 uMistCol, uMistSun; uniform vec4 uShut, uShutLow;
  // a sky that has closed over (a disaster): how it looks along the horizon and further up, and how far it has closed. What is far off fades into that and not into a clear sky
  vec3 shutSky(float up) { return mix(uShutLow.rgb, uShut.rgb, uShutLow.a * smoothstep(-0.02, 0.26, up)); }
  float lying(float y0, float y1, float H) { float a = y0 / H, b = y1 / H, d = b - a; return abs(d) < 1e-3 ? exp(-a) : (exp(-a) - exp(-b)) / d; }      // the mean of exp(-y / H) between two heights
  vec4 mistOn(vec3 eye, vec3 rd, float d) { if (uMist.x <= 0.0) return vec4(0.0, 0.0, 0.0, 1.0); float y1 = eye.y + rd.y * d, od = uMist.x * d * lying(max(eye.y - uMist.y, -uMist.z), max(y1 - uMist.y, -uMist.z), uMist.z), T = exp(-od), mu = max(dot(rd, uSun), 0.0), g = 0.72, ph = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5); vec3 col = uMistCol + uMistSun * ph; if (uShut.a > 0.0) col = mix(col, shutSky(rd.y), uShut.a); return vec4(col * (1.0 - T), T); }
  vec3 hazed(vec3 c, vec3 eye, vec3 p) {
    vec3 v = p - eye; float d = length(v); vec3 rd = v / max(d, 1e-3), T = exp(-d * 1e-3 * (BR * lying(eye.y, p.y, 8000.0) + ${BX} * uHaze * lying(eye.y, p.y, 1200.0))); vec3 far = clearSky(normalize(vec3(rd.x, max(rd.y, 0.0) + 0.012, rd.z))); if (uShut.a > 0.0) far = mix(far, shutSky(rd.y), uShut.a);
    c = c * T + far * (1.0 - T); vec4 m = mistOn(eye, rd, d); return c * m.a + m.rgb;
  }
`;

const SKYLUT = `
  varying vec2 vUv; uniform vec3 uS, uSE, uM, uME, uGround;
  ${AIRGL}
  vec3 scatter(vec3 rd, vec3 sd, vec3 E) {
    float r0 = RG + 0.005, b = r0 * rd.y, dg = b * b - (r0 * r0 - RG * RG); bool hit = rd.y < 0.0 && dg > 0.0; float len = hit ? -b - sqrt(dg) : -b + sqrt(b * b - (r0 * r0 - RT * RT)), mu = dot(rd, sd), pr = 0.0596831 * (1.0 + mu * mu), g = 0.8, pm = 0.1193662 * (1.0 - g * g) / (2.0 + g * g) * (1.0 + mu * mu) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
    vec3 L = vec3(0.0), T = vec3(1.0); const int N = 36; float t0 = 0.0;
    for (int i = 0; i < N; i++) {
      float a = (float(i) + 1.0) / float(N), t1 = len * a * a, dt = t1 - t0, t = t0 + 0.4 * dt; t0 = t1; vec3 p = vec3(0.0, r0, 0.0) + rd * t; float r = length(p), h = r - RG, er = exp(-h / 8.0), em = exp(-h / 1.2) * uHaze, eo = max(0.0, 1.0 - abs(h - 25.0) / 15.0), ms = dot(p, sd) / r;
      vec3 sr = BR * er, ex = sr + ${BX} * em + BO * eo + 1e-9, st = exp(-ex * dt); float sm = ${BM} * em; vec3 S = (sr * pr + sm * pm) * through(h, ms) + (sr + sm) * many(h, ms); L += T * S * (1.0 - st) / ex; T *= st;
    }
    if (hit) { vec3 p = vec3(0.0, r0, 0.0) + rd * len; float m = dot(normalize(p), sd); L += T * uGround * 0.318 * through(0.0, m) * max(m, 0.0); }
    return L * E;
  }
  // After sunset the eye gets used to the dark, thousands of times over, and sees what is left of the day as a deep blue with a band of fire where the sun went down. That is drawn as it is seen, not as it would be measured.
  vec3 dusk(vec3 d, vec3 s) {
    float on = smoothstep(0.03, -0.09, s.y), left = smoothstep(-0.34, -0.08, s.y); if (on <= 0.0) return vec3(0.0); float y = max(d.y, 0.0), az = dot(normalize(d.xz + 1e-5), normalize(s.xz + 1e-5)) * 0.5 + 0.5, k = mix(0.09, 1.0, left);
    if (d.y < 0.0) return uGround * vec3(0.0036, 0.0056, 0.0105) * k * on;
    vec3 c = mix(vec3(0.0060, 0.0092, 0.0150), vec3(0.0016, 0.0044, 0.0122), pow(y, 0.42)) * k; c += left * az * az * az * (vec3(0.066, 0.025, 0.0070) * exp(-y * 11.0) + vec3(0.017, 0.0098, 0.0078) * exp(-y * 5.0));
    float e0 = 0.05 - s.y * 1.5; return (c + smoothstep(-0.15, -0.03, s.y) * (1.0 - az) * (1.0 - az) * exp(-pow((y - e0) / 0.075, 2.0)) * vec3(0.0105, 0.0042, 0.0062)) * on;
  }
  void main() { float a = (vUv.x - 0.5) * 6.2831853, v = vUv.y * 2.0 - 1.0, e = sign(v) * v * v * 1.5707963; vec3 d = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a)); gl_FragColor = vec4(scatter(d, uS, uSE) + scatter(d, uM, uME) + dusk(d, uS), 1.0); }`;

// ---------- clouds ----------
// The block they are carved from: masses broken into lumps, made on the graphics card once.
const BLOCK = `
  varying vec2 vUv; uniform float layer;
  vec3 h33(vec3 p) { uvec3 q = uvec3(ivec3(p)) * uvec3(1597334673U, 3812015801U, 2798796415U); q = (q.x ^ q.y ^ q.z) * uvec3(1597334673U, 3812015801U, 2798796415U); return -1.0 + 2.0 * vec3(q) * (1.0 / float(0xffffffffU)); }
  float grad(vec3 x, float f) { vec3 p = floor(x), w = fract(x), u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0); float s[8]; for (int i = 0; i < 8; i++) { vec3 o = vec3(i & 1, (i >> 1) & 1, i >> 2); s[i] = dot(h33(mod(p + o, f)), w - o); } return mix(mix(mix(s[0], s[1], u.x), mix(s[2], s[3], u.x), u.y), mix(mix(s[4], s[5], u.x), mix(s[6], s[7], u.x), u.y), u.z); }
  float cells(vec3 x, float f) { vec3 p = floor(x), w = fract(x); float m = 1e4; for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec3 o = vec3(i, j, k), h = h33(mod(p + o, f)) * 0.5 + 0.5, d = w - o - h; m = min(m, dot(d, d)); } return 1.0 - m; }
  float gfbm(vec3 p, float f) { float s = 0.0, a = 1.0; for (int i = 0; i < 6; i++) { s += a * grad(p * f, f); f *= 2.0; a *= 0.55; } return s; }
  float cfbm(vec3 p, float f) { return cells(p * f, f) * 0.625 + cells(p * f * 2.0, f * 2.0) * 0.25 + cells(p * f * 4.0, f * 4.0) * 0.125; }
  float re(float x, float a, float b, float c, float d) { return (x - a) / (b - a) * (d - c) + c; }
  void main() { vec3 p = vec3(vUv, layer); float g = clamp(gfbm(p, 4.0) * 0.5 + 0.5, 0.0, 1.0), c = cfbm(p, 4.0), m = cfbm(p, 8.0), f = cfbm(p, 16.0); gl_FragColor = vec4(clamp(re(g, 0.0, 1.0, c, 1.0), 0.0, 1.0), c, m, f); }`;
// Where they gather, one tile of 25.6 km: how much of a cloud there is over a spot, and how tall it grows.
const GATHER = `
  varying vec2 vUv; uniform float uLumps; ${NOISE}
  vec2 hp(vec2 p, float f) { return hash22(mod(p, f) + 3.17); } float gn(vec2 x, float f) { vec2 p = floor(x), w = fract(x), u = w * w * (3.0 - 2.0 * w); float a = dot(hp(p, f) * 2.0 - 1.0, w), b = dot(hp(p + vec2(1.0, 0.0), f) * 2.0 - 1.0, w - vec2(1.0, 0.0)), c = dot(hp(p + vec2(0.0, 1.0), f) * 2.0 - 1.0, w - vec2(0.0, 1.0)), d = dot(hp(p + 1.0, f) * 2.0 - 1.0, w - 1.0); return mix(mix(a, b, u.x), mix(c, d, u.x), u.y); }
  float cn(vec2 x, float f) { vec2 p = floor(x), w = fract(x); float m = 9.0; for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = vec2(i, j), d = w - o - hp(p + o, f); m = min(m, dot(d, d)); } return 1.0 - sqrt(m); }
  void main() { float F = uLumps; vec2 q = vUv + 0.012 * vec2(gn(vUv * F * 2.0, F * 2.0), gn(vUv * F * 2.0 + 5.0, F * 2.0)); float big = gn(q * 5.0, 5.0) + 0.5 * gn(q * 10.0, 10.0), c = cn(q * F, F) * 0.62 + cn(q * F * 2.0, F * 2.0) * 0.30 + 0.35 * gn(q * F * 1.0, F), s = clamp(0.5 + 0.62 * big + 0.85 * (c - 0.42), 0.0, 1.0); gl_FragColor = vec4(s, clamp(0.55 + 0.8 * gn(q * 7.0 + 3.0, 7.0) + 0.3 * (c - 0.4), 0.0, 1.0), clamp(0.5 + gn(q * 3.0, 3.0), 0.0, 1.0), 1.0); }`;
const CLOUD = `
  uniform highp sampler3D tBlock; uniform sampler2D tGather; uniform vec4 uC; uniform vec3 uDrift;       // uC: how much has to have gathered for a cloud, underside, top (km), how dense; uDrift: how far the wind has carried them (km)
  // a heap of cloud is a dome with a flat underside, and bumps on it, and smaller bumps on those
  float cloudAt(vec3 p, float h, float lod, float fine) {
    if (h < 0.0 || h > 1.0) return 0.0; p += uDrift; vec2 w = textureLod(tGather, p.xz / 25.6, 0.0).rg; float s = min((w.r - uC.x) / 0.30, 1.25); if (s <= 0.0) return 0.0;
    float tall = mix(0.20, 0.82, smoothstep(0.30, 0.85, w.g)) * (0.35 + 0.65 * min(s, 1.0)), up = smoothstep(0.0, 0.30, h); vec4 n = textureLod(tBlock, p * vec3(0.3125, 0.36, 0.3125), lod);
    float f = 1.35 * s - 0.40 - 0.92 * pow(h / tall, 1.5) + ((n.g - 0.71) * 1.5 + (n.r - 0.86) * 1.5) * (0.55 + 0.45 * up) - 1.5 * smoothstep(0.78, 1.0, h); if (f < -0.32) return 0.0;
    vec4 m = textureLod(tBlock, p * vec3(0.86, 0.94, 0.86) + 0.37, lod); f += (m.g - 0.71) * 0.95 + (m.b - 0.72) * 0.42; f *= f > 0.0 ? smoothstep(0.0, 0.045 + 0.05 * n.b, h) : 1.0; if (f <= 0.0) return 0.0;
    if (fine > 0.5) { vec4 k = textureLod(tBlock, p * 3.1 + 0.4 * (m.b - 0.72), max(0.0, lod - 0.7)); float e = mix(0.72 - k.b, k.b - 0.72, up) * 0.62 + (k.a - 0.72) * 0.26; f += (e - 0.045) * (1.0 - smoothstep(0.10, 0.75, f)); if (f <= 0.0) return 0.0; }
    return clamp(f * mix(2.2, 6.0, smoothstep(0.10, 0.55, s)), 0.0, 1.0) * mix(0.5, 1.0, smoothstep(0.0, 0.4, h)) * smoothstep(0.0, 0.30, s);
  }
  float shell(float y, float R) { float b = RG * y; return -b + sqrt(max(0.0, b * b + R * R - RG * RG)); }
`;
/** The strip of sky the clouds are drawn on: once round, from the horizon to straight up. */
const STRIP = `
  float upOf(float v) { return (0.30 * v + 0.70 * v * v) * 1.5707963; } float vOf(float e) { e = clamp(e / 1.5707963, 0.0, 1.0); return (-0.30 + sqrt(0.09 + 2.8 * e)) / 1.4; }
  vec2 stripUv(vec3 d) { return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, vOf(asin(clamp(d.y, 0.0, 1.0)))); }`;
const MARCH = `
  varying vec2 vUv; ${NOISE} ${LIT} ${AIRGL} ${CLOUD} ${STRIP} uniform vec3 uKey, uKeyE, uBelow; uniform float uSteps, uFine;
  float hg(float mu, float g) { return 0.0795775 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5); }
  float heightOf(vec3 p) { return length(vec3(p.x, p.y + RG, p.z)) - RG; }
  void main() {
    float a = (vUv.x - 0.5) * 6.2831853, e = upOf(vUv.y); vec3 rd = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a)); float R0 = RG + uC.y, R1 = RG + uC.z, deep0 = uC.z - uC.y, t0 = shell(rd.y, R0), t1 = min(shell(rd.y, R1), t0 + 34.0); if (t0 > 95.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    // long strides through clear air; at the first touch of cloud one stride back and on in short ones, for what one sees of a cloud is its outermost fifty metres
    float mu = dot(rd, uKey), grain = hash12(gl_FragCoord.xy + 0.5), stride = max(0.075, t0 * 0.0075) * 72.0 / uSteps, t = t0 + stride * grain, T = 1.0, mean = 0.0, wsum = 0.0, inside = -1.0;
    vec3 L = vec3(0.0), up = clearSky(vec3(0.0, 1.0, 0.0)) * 0.36, down, sunHere = vec3(0.0); for (int k = 0; k < 4; k++) { float q = float(k) * 1.5708 + 0.6; up += clearSky(vec3(0.74 * cos(q), 0.67, 0.74 * sin(q))) * 0.16; } down = uBelow * (up + uKeyE * through(0.0, uKey.y) * max(uKey.y, 0.0) * 0.3183); float p1 = hg(mu, 0.80) * 0.60 + hg(mu, 0.25) * 0.34;
    for (int i = 0; i < 420; i++) {
      if (t > t1 || T < 0.012) break; float far = t * 0.0009, lod = clamp(log2((inside > 0.0 ? 0.020 : 0.06) * 40.0 + far * 40.0), 0.0, 3.0), ds = inside > 0.0 ? max(0.016, t * 0.0011) * 72.0 / uSteps : stride; vec3 p = rd * t; float y = heightOf(p), h = (y - uC.y) / deep0, d = cloudAt(vec3(p.x, y, p.z), h, lod, uFine);
      if (d <= 0.001) { if (inside > 0.0) inside -= 1.0; t += inside > 0.0 ? ds * 1.6 : stride; if (inside <= 0.0) inside = -1.0; continue; }
      if (inside < 0.0) { inside = 7.0; t -= stride * (0.9 - 0.1 * grain); continue; } inside = 7.0;
      if (wsum == 0.0) { float r = y + RG; sunHere = through(y, ((p.y + RG) * uKey.y + dot(p.xz, uKey.xz)) / r) * uKeyE; }
      float od = 0.0, s0 = 0.0, s1 = 0.020 * (0.85 + 0.3 * grain); for (int k = 0; k < 8; k++) { vec3 q = p + uKey * mix(s0, s1, 0.5); float yq = heightOf(q); od += cloudAt(vec3(q.x, yq, q.z), (yq - uC.y) / deep0, min(3.0, lod + float(k) * 0.35), k < 4 ? uFine : 0.0) * (s1 - s0); s0 = s1; s1 = s1 * 1.65 + 0.014; } od *= uC.w;
      float thick = d * uC.w * ds, st = exp(-thick); vec3 J = sunHere * (p1 * exp(-0.85 * od) * 3.0 + 0.300 * exp(-0.30 * od) + 0.070 * exp(-0.07 * od)) * mix(1.0, 1.0 - exp(-d * uC.w * 0.10 - 0.15), 0.6 * (1.0 - 0.8 * max(mu, 0.0)));
      float open = exp(-d * uC.w * (1.0 - h) * deep0 * 0.028); J += up * (0.36 + 0.50 * h) * open + down * 0.34 * (1.0 - h) * (1.0 - h);
      L += T * J * (1.0 - st); mean += T * (1.0 - st) * t; wsum += T * (1.0 - st); T *= st; t += ds;
    }
    if (wsum > 0.0) { float D = mean / wsum, y = rd.y * D; vec3 A = exp(-D * (BR * exp(-y * 0.5 / 8.0) + ${BX} * uHaze * exp(-y * 0.5 / 1.2))); vec3 f = clearSky(normalize(vec3(rd.x, max(rd.y, 0.01), rd.z))); L = L * A + f * (1.0 - A) * (1.0 - T); float w = smoothstep(95.0, 50.0, D); L *= w; T = mix(1.0, T, w); }
    gl_FragColor = vec4(L, T); }`;
// what the clouds leave of the sun, seen from above: one tile of 25.6 km
const SHADE = `varying vec2 vUv; ${LIT} ${AIRGL} ${CLOUD} uniform vec3 uKey; void main() { vec3 p = vec3((vUv.x - 0.5) * 25.6, 0.0, (vUv.y - 0.5) * 25.6), d = uKey / max(uKey.y, 0.16); float od = 0.0; for (int i = 0; i < 14; i++) { float h = (float(i) + 0.5) / 14.0, y = mix(uC.y, uC.z, h); od += cloudAt(vec3(p.x + d.x * y, y, p.z + d.z * y) - vec3(uDrift.x, 0.0, uDrift.z), h, 2.0, 0.0); } od *= uC.w * (uC.z - uC.y) / 14.0; gl_FragColor = vec4(vec3(0.10 + 0.90 * exp(-0.55 * od)), 1.0); }`;

/** The sky itself, for whoever draws it: clear air, stars, moon, sun, high thin cloud, and the strip of clouds over it. */
const SKY = `
  varying vec3 vDir; ${NOISE} ${LIT} ${HAZE} ${STRIP} uniform sampler2D tOld, tNew, tNight, tMoon; uniform highp sampler3D tBlock; uniform vec4 uC; uniform vec3 uDrift, uMoonDir, uMoonE, uSunDir, uSunE, uOldAt, uNewAt; uniform mat3 uStars; uniform sampler2D tAurora; uniform float uAurora, uMix, uDisc, uWisps, uNight, uStorm; uniform vec3 uStormCol;
  // the clouds drift: what was drawn a little while ago is found again where the wind has taken it
  vec3 blown(vec3 d, vec3 was) { float y = max(d.y, 0.015), s = shellAt(y); vec3 p = d * s, q = p + vec3(uDrift.x - was.x, 0.0, uDrift.z - was.z); return normalize(vec3(q.x, p.y, q.z)); }
  // (the coarse strip, there for the first moments after the sun has moved, is smoothed over: its dots would show as steps along the edges of the clouds)
  vec4 onStrip(sampler2D t, vec3 d) {
    vec2 u = stripUv(d), s = vec2(textureSize(t, 0)); if (s.x > 2000.0) return textureLod(t, u, 0.0); vec2 p = u * s - 0.5, f = fract(p), b = floor(p), w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0, g0 = w0 + w1, g1 = 1.0 - g0, a = (b - 0.5 + w1 / g0) / s, c = (b + 1.5 + w3 / g1) / s;
    return (textureLod(t, a, 0.0) * g0.x + textureLod(t, vec2(c.x, a.y), 0.0) * g1.x) * g0.y + (textureLod(t, vec2(a.x, c.y), 0.0) * g0.x + textureLod(t, c, 0.0) * g1.x) * g1.y; }
  void main() {
    vec3 d = normalize(vDir); vec3 L = clearSky(d);
    // stars and the Milky Way, dimmed by the air low down
    vec3 T = through(0.0, max(d.y, 0.0)); if (d.y > -0.02 && uNight > 0.001) { vec3 s = uStars * d; vec3 m = texture(tNight, vec2(atan(s.y, s.x) * 0.15915494 + 0.5, asin(clamp(s.z, -1.0, 1.0)) * 0.31830989 + 0.5)).rgb; m *= m; m = mix(vec3(dot(m, vec3(0.3333))), m, 0.5) * vec3(0.92, 0.97, 1.12); L += m * T * uNight; }
    if (uAurora > 0.0 && d.y > 0.0) L += textureLod(tAurora, stripUv(d), 0.0).rgb * uAurora;
    if (uDisc > 0.0) {
      float c = dot(d, uMoonDir); if (c > 0.9999 && uMoonE.g > 0.0) { vec3 x = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir)), y = cross(uMoonDir, x); vec2 q = vec2(dot(d, x), dot(d, y)) / 0.0078; float r = dot(q, q); if (r < 1.0) { vec3 nn = normalize(x * q.x + y * q.y - uMoonDir * sqrt(1.0 - r)); float lit = smoothstep(-0.08, 0.35, dot(nn, uSunDir)); vec3 a = texture(tMoon, vec2(0.5 + asin(q.x) * 0.3183 * 0.98, 0.5 + asin(q.y) * 0.3183)).rgb; L += a * a * T * (0.015 + lit) * uMoonE * smoothstep(1.0, 0.94, r); } }
      float k = 1.0 - dot(d, uSunDir), e = 1.0 - k / 1.15e-5; if (e > 0.0) L += uSunE * T * min(smoothstep(0.0, 0.10, e) * (0.4 + 0.6 * sqrt(max(e, 0.0))) * 900.0, 260.0); L += uSunE * T * (0.010 / (1.0 + k * 26000.0) * 6.0 + 0.0012 / (1.0 + k * 900.0));
    }
    float gone = 1.0;
    if (d.y > 0.0) {
      // cirrus: ice, very high and thin, combed by the wind
      if (uWisps > 0.0) {
        vec2 q = d.xz / (d.y + 0.09) * 0.62 + uDrift.xz * 0.04 + 3.0, w = q + 0.34 * (texture(tBlock, vec3(q * 0.17, 0.31)).gb - 0.71); float streak = 0.0, am = 1.0; vec2 v = vec2(w.x * 0.10 + w.y * 0.035, w.y * 0.62 - w.x * 0.11); for (int i = 0; i < 4; i++) { streak += am * (texture(tBlock, vec3(v, 0.17 + 0.21 * float(i))).r - 0.86); v = v * vec2(2.3, 2.05) + 0.37; am *= 0.75; }
        float where = smoothstep(0.62, 0.86, texture(tBlock, vec3(q * 0.045 + 0.31, 0.77)).g), f = smoothstep(-0.02, 0.24, streak + 0.10 * where - 0.03) * where * uWisps * smoothstep(0.03, 0.28, d.y), mu = max(dot(d, uSun), 0.0); L = L * (1.0 - 0.45 * f) + f * (uSunCol * (0.30 + 0.5 * pow(mu, 8.0) + 1.3 * pow(mu, 80.0)) * (1.0 - 0.55 * step(0.001, uNight)) + skyIrr(vec3(0.0, 1.0, 0.0)) * 0.25); gone *= 1.0 - f * 0.6; }
      vec4 a = onStrip(tOld, blown(d, uOldAt)), b = onStrip(tNew, blown(d, uNewAt)), c = mix(a, b, uMix); L = L * c.a + c.rgb; gone *= c.a; }
    if (uDisc > 1.5) { gl_FragColor = vec4(vec3(gone), 1.0); return; }
    if (uStorm > 0.0) L = mix(L, uStormCol, uStorm);
    vec4 m = mistOn(uEye, d, d.y < -0.001 ? min(2e4, -uEye.y / d.y) : 2e4); L = L * m.a + m.rgb;
    gl_FragColor = vec4(L, 1.0); ${OUT} }`.replace('shellAt(y)', '(-RG * y + sqrt(RG * RG * y * y + 2.0 * RG * uC.y * 1.15 + uC.y * uC.y))');

// The northern lights: curtains a hundred kilometres up, their folds drifting, their rays flickering, green below and violet where they thin out. Followed step by step along every line of sight, onto a strip like that of the clouds.
const AURORA = `
  varying vec2 vUv; ${NOISE} ${STRIP} uniform float uT, uSteps, uNew, uTurn;
  float fold(vec2 p) { vec2 w = vec2(vnoise(p * 0.50 + uT * 0.021), vnoise(p * 0.50 + 7.3 - uT * 0.017)) - 0.5, v = vec2(vnoise(p * 1.7 - uT * 0.045), vnoise(p * 1.7 + 3.1 + uT * 0.038)) - 0.5; vec2 q = p + 2.6 * w + 0.62 * v; return sin(q.y * 1.35 + 1.2 * sin(q.x * 0.40 + 0.6)); }
  void main() { float a = (vUv.x - 0.5) * 6.2831853, e = upOf(vUv.y); vec3 d = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a)), s = vec3(0.0); float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uTurn, 64.0), vec2(0.06711056, 0.00583715))));
    for (float i = 0.0; i < uSteps; i++) { float f = (i + jit) / uSteps, h = 1.0 + 1.35 * f; vec2 p = d.xz * (h / (d.y + 0.10)) * 1.15; float b = fold(p), wide = 0.045 + 0.10 * f, c = exp(-b * b / (wide * wide * 2.0)); if (c < 0.01) continue; float ray = 0.35 + 0.65 * smoothstep(0.25, 0.80, vnoise(vec2(p.x * 7.0 + uT * 0.35, p.y * 7.0)) * 0.6 + vnoise(vec2(p.x * 19.0 - uT * 0.6, p.y * 19.0)) * 0.4), gate = smoothstep(0.30, 0.62, vnoise(p * 0.33 + vec2(uT * 0.012, 4.0))), v = smoothstep(0.0, 0.05, f) * exp(-f * (2.6 + 2.2 * (1.0 - ray)));
      vec3 k = mix(vec3(0.08, 1.0, 0.36), vec3(0.40, 0.15, 0.85), smoothstep(0.18, 0.72, f)); k += vec3(0.75, 0.10, 0.38) * smoothstep(0.10, 0.0, f) * 0.55; s += k * c * ray * gate * v; }
    gl_FragColor = vec4(s * (7.4 / uSteps) * smoothstep(0.01, 0.16, d.y), uNew); }`;      // each picture is laid thinly over the last: the grain of the few steps is gone, and the lights drift slowly enough for it not to show

const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const DOME = 'varying vec3 vDir; void main() { vec4 v = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0); vDir = transpose(mat3(viewMatrix)) * (v.xyz / v.w); gl_Position = vec4(position.xy, 1.0, 1.0); }';

export type Uniforms = Record<string, { value: unknown }>;
export interface Air {
  uniforms: Uniforms;                                       // for LIT and HAZE: shared by every material out of doors
  sky: THREE_NS.Object3D;                                   // goes into the backdrop
  state: AirState;
  sun: THREE_NS.Vector3; key: THREE_NS.Vector3; keyCol: THREE_NS.Color;      // where the sun is; where the light that throws shadows comes from (sun or moon), and what it adds to a white surface that faces it
  restless: boolean;                                        // the light round about has not come to rest yet: look once more
  exposure: number; night: number;                          // how far the eye has opened; 0 by day, 1 at night
  shaded: number;                                           // how much of the sun the clouds leave at the house just now
  set(s: Partial<AirState>): void;
  update(dt: number, eye: THREE_NS.Vector3): boolean;       // true when the light has changed so much that what mirrors it should be made afresh
  light(cube: THREE_NS.WebGLCubeRenderTarget | null): void; // takes the sky light from a picture of everything round about
  finish(): void;                                           // draws everything that is still being drawn, at once (for pictures)
  storm(s: { m: number; sun: number; sky: V3; far: number; flash: number; domed: boolean; over?: [number, number, number, number]; wind: V3 | null; vortex: { x: number; z: number; rc: number } | null }): void;      // a disaster: how far it has come (0..1), how much sun is left, the colour of its sky, how far one can see
  detail(max: boolean): void; dispose(): void;
}

export function createAir(THREE: T3, renderer: THREE_NS.WebGLRenderer, spec: AirSpec, hour: number, o: { max: boolean; base: string }): Air {
  const HF = THREE.HalfFloatType, stage = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; stage.add(quad);
  const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), v4 = (x = 0, y = 0, z = 0, w = 0) => new THREE.Vector4(x, y, z, w);
  const target = (w: number, h: number, type: THREE_NS.TextureDataType = HF, wrap = false) => { const t = new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); t.texture.wrapS = THREE.RepeatWrapping; t.texture.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; return t; };
  const table = (d: Float32Array, w: number, h: number) => { const a = new Uint16Array(d.length); for (let i = 0; i < d.length; i++) a[i] = THREE.DataUtils.toHalfFloat(d[i]); const t = new THREE.DataTexture(a, w, h, THREE.RGBAFormat, HF); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  const white = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; })(), black = (() => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); t.needsUpdate = true; return t; })();
  const shut = (() => { const t = new THREE.DepthTexture(1, 1); t.compareFunction = THREE.LessEqualCompare; t.needsUpdate = true; return t; })();
  let tab = tables(spec.haze), hazeWas = spec.haze; const tT = table(tab.T, TW, TH), tM = table(tab.M, MS, MS), skyRT = target(320, 160);
  const loader = new THREE.TextureLoader(), pic = (f: string, u: { value: unknown }) => loader.load(`${o.base}/${f}`, (t) => { t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; u.value = t; });

  const U = {
    uSun: { value: v3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uSh: { value: Array.from({ length: 9 }, () => v3()) }, uEye: { value: v3() }, uTime: { value: 0 }, uWind: { value: v4(1, 0, 2, 0.5) }, uTwist: { value: v4() }, uRain: { value: new THREE.Vector2() }, uGloom: { value: v4() }, uLamp: { value: 0 }, uBlaze: { value: v4() }, uHeat: { value: 1 }, uBulb: { value: Array.from({ length: 14 }, () => v4()) },                     // (eight for the place, six for what has been built)
    uNear: { value: white as THREE_NS.Texture }, uNearM: { value: new THREE.Matrix4() }, uNearP: { value: v4(1, 1, 0.0008, 0) }, uMid: { value: shut as THREE_NS.Texture }, uMidM: { value: new THREE.Matrix4() }, uMidP: { value: v4(1, 1, 0.002, 0) }, uCloud: { value: white as THREE_NS.Texture }, uCloudP: { value: v4(1 / 25600, 0.5, 0.5, 1) }, uHills: { value: white as THREE_NS.Texture }, uHillsP: { value: v4() }, uRound: { value: null as THREE_NS.Texture | null },
    tThrough: { value: tT }, tMany: { value: tM }, tSky: { value: skyRT.texture }, uHaze: { value: spec.haze }, uMist: { value: v4() }, uMistCol: { value: new THREE.Color() }, uMistSun: { value: new THREE.Color() }, uShut: { value: v4() }, uShutLow: { value: v4() },
  };
  const W = {                                               // what only the sky itself needs
    tBlock: { value: null as THREE_NS.Texture | null }, tGather: { value: null as THREE_NS.Texture | null }, uC: { value: v4() }, uDrift: { value: v3() }, tOld: { value: null as THREE_NS.Texture | null }, tNew: { value: null as THREE_NS.Texture | null }, tNight: { value: black as THREE_NS.Texture }, tMoon: { value: white as THREE_NS.Texture },
    uMoonDir: { value: v3(0, 1, 0) }, uMoonE: { value: new THREE.Color() }, uSunDir: { value: v3(0, 1, 0) }, uSunE: { value: new THREE.Color() }, uOldAt: { value: v3() }, uNewAt: { value: v3() }, uStars: { value: new THREE.Matrix3() }, uMix: { value: 1 }, uDisc: { value: 1 }, uWisps: { value: 0 }, uNight: { value: 0 }, uStorm: { value: 0 }, uStormCol: { value: new THREE.Color() }, tAurora: { value: black as THREE_NS.Texture }, uAurora: { value: 0 },
  };
  const mat = (fragmentShader: string, uniforms: Uniforms, vertexShader = QUAD) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: uniforms as never, depthTest: false, depthWrite: false });
  const lutMat = mat(SKYLUT, { tThrough: U.tThrough, tMany: U.tMany, tSky: { value: null }, uHaze: U.uHaze, uMist: U.uMist, uS: W.uSunDir, uSE: W.uSunE, uM: W.uMoonDir, uME: W.uMoonE, uGround: { value: v3() } });
  const blockMat = mat(BLOCK, { layer: { value: 0 } }), gatherMat = mat(GATHER, { uLumps: { value: 14 } });
  const mk = (f: string) => mat(f, { ...U, tBlock: W.tBlock, tGather: W.tGather, uC: W.uC, uDrift: { value: v3() }, uKey: { value: v3(0, 1, 0) }, uKeyE: { value: new THREE.Color() }, uBelow: { value: v3() }, uSteps: { value: 60 }, uFine: { value: 1 } }), marchMat = mk(MARCH), shadeMat = mk(SHADE);
  const skyMat = new THREE.ShaderMaterial({ vertexShader: DOME, fragmentShader: SKY, uniforms: { ...U, ...W } as never, depthWrite: false, depthFunc: THREE.LessEqualDepth });
  const dome = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMat); dome.frustumCulled = false; dome.renderOrder = 50; dome.layers.enable(4); const sky = new THREE.Group(); sky.add(dome);
  // the stars one can see with the naked eye, each where it stands, as bright and as warm or cold as it is (Yale Bright Star Catalogue); the picture behind them has the Milky Way
  let starGeo: THREE_NS.BufferGeometry | null = null, starMat: THREE_NS.ShaderMaterial | null = null, gone = false; void fetch(`${o.base}/stars.bin`).then((r) => r.arrayBuffer()).then((b) => {
    if (gone) return; const a = new Int16Array(b), n = a.length / 4, P = new Float32Array(n * 3), M = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const ra = a[4 * i] / 32767 * Math.PI, de = a[4 * i + 1] / 32767 * Math.PI / 2; P[3 * i] = Math.cos(de) * Math.cos(ra); P[3 * i + 1] = Math.cos(de) * Math.sin(ra); P[3 * i + 2] = Math.sin(de); M[2 * i] = a[4 * i + 2] / 1000; M[2 * i + 1] = a[4 * i + 3] / 1000; }
    starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(P, 3)); starGeo.setAttribute('kind', new THREE.BufferAttribute(M, 2));
    starMat = new THREE.ShaderMaterial({ uniforms: { ...U, ...W } as never, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, vertexShader: `${NOISE} ${LIT} ${HAZE} ${STRIP} attribute vec2 kind; uniform mat3 uStars; uniform sampler2D tNew; uniform float uNight, uStorm; varying vec3 vC;
      void main() { vec3 d = transpose(uStars) * position; if (d.y < -0.02 || uNight <= 0.0 || kind.x > 6.4) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = 0.0; return; } vec4 q = projectionMatrix * vec4(mat3(viewMatrix) * d, 0.0); gl_Position = vec4(q.xy, q.w * 0.999999, q.w); float m = kind.x, k = 0.26 * pow(10.0, -0.25 * m); gl_PointSize = clamp(4.2 - 0.42 * m, 2.0, 5.0);
        float low = max(d.y, 0.0), tw = 1.0 + (0.10 + 0.40 * exp(-low * 5.0)) * sin(uTime * (7.0 + 6.0 * fract(position.x * 971.0)) + position.y * 5000.0) * sin(uTime * 3.1 + position.z * 3000.0); float bv = clamp(kind.y, -0.3, 1.8); vec3 c = bv < 0.4 ? mix(vec3(0.66, 0.79, 1.0), vec3(1.0, 0.98, 0.94), (bv + 0.3) / 0.7) : mix(vec3(1.0, 0.98, 0.94), vec3(1.0, 0.66, 0.36), (bv - 0.4) / 1.4); vC = c * k * tw * through(0.0, low) * (uNight / 0.030) * textureLod(tNew, stripUv(d), 0.0).a * (1.0 - uStorm); }`,
      fragmentShader: `varying vec3 vC; void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard; gl_FragColor = vec4(vC * (1.0 - r) * (1.0 - r) * 1.6, 0.0); ${OUT} }` });
    const p = new THREE.Points(starGeo, starMat); p.frustumCulled = false; p.renderOrder = 51; sky.add(p); }, () => {});
  pic('night.webp', W.tNight); pic('moon.webp', W.tMoon);

  const gl2 = renderer.getContext() as WebGL2RenderingContext, free2 = () => gl2.bindBuffer(gl2.PIXEL_PACK_BUFFER, null);      // (three.js leaves its buffer bound while it waits for an answer)
  // every pass keeps its hands off what the renderer was doing
  function pass(m: THREE_NS.ShaderMaterial, to: THREE_NS.WebGLRenderTarget | THREE_NS.WebGL3DRenderTarget, layer = 0) { const was = renderer.getRenderTarget(), auto = renderer.autoClear; renderer.autoClear = false; quad.material = m; renderer.setRenderTarget(to as THREE_NS.WebGLRenderTarget, layer); renderer.render(stage, cam); renderer.setRenderTarget(was); renderer.autoClear = auto; }
  const N3 = 128, block = new THREE.WebGL3DRenderTarget(N3, N3, N3, { depthBuffer: false }); block.texture.wrapS = block.texture.wrapT = block.texture.wrapR = THREE.RepeatWrapping; block.texture.minFilter = THREE.LinearMipmapLinearFilter; block.texture.magFilter = THREE.LinearFilter; block.texture.generateMipmaps = false;
  { for (let k = 0; k < N3; k++) { blockMat.uniforms.layer.value = (k + 0.5) / N3; pass(blockMat, block, k); } const gl = renderer.getContext() as WebGL2RenderingContext, id = (renderer.properties.get(block.texture) as { __webglTexture: WebGLTexture }).__webglTexture; renderer.state.bindTexture(gl.TEXTURE_3D, id); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAX_LEVEL, 7); gl.generateMipmap(gl.TEXTURE_3D); renderer.state.unbindTexture(); W.tBlock.value = block.texture; }
  const gather = target(512, 512, THREE.UnsignedByteType, true); let lumpsWas = -1; W.tGather.value = gather.texture;
  const shadeRT = target(512, 512, THREE.UnsignedByteType, true);

  // the strips: a quick one, drawn in one go while the sun moves, and two fine ones that take turns being drawn piece by piece
  let max = o.max, quick = target(1024, 160), fine: THREE_NS.WebGLRenderTarget[] = [], cur = 0, job: { rt: THREE_NS.WebGLRenderTarget; k: number; n: number; at: THREE_NS.Vector3 } | null = null, since = 0, blend = 1, blendFor = 1, fresh = 0, hurry = false;      // hurry: there is only the coarse one as yet
 
  const TX = 256, TY = 64, sizeFine = () => (max ? [7168, 896] : [3584, 448]) as [number, number];
  function strips() { fine.forEach((t) => t.dispose()); const [w, h] = sizeFine(); fine = [target(w, h), target(w, h)]; job = null; } strips();
  let lights: THREE_NS.WebGLRenderTarget | null = null; const auroraMat = mat(AURORA, { uT: U.uTime, uSteps: { value: 30 }, uNew: { value: 1 }, uTurn: { value: 0 } }); auroraMat.transparent = true; let kept = false, turnNo = 0;
  const drift = v3(), trueKey = v3(0, 1, 0), pxShade = new Uint8Array(4); let shaded = 1, asking = false, askAt = 0;

  function aim(m: THREE_NS.ShaderMaterial, at: THREE_NS.Vector3) { const u = m.uniforms; u.uDrift.value.copy(at); u.uKey.value.copy(m === marchMat ? trueKey : key); u.uKeyE.value.setRGB(keyE[0], keyE[1], keyE[2]); }
  function drawQuick() { aim(marchMat, drift); marchMat.uniforms.uSteps.value = 34; marchMat.uniforms.uFine.value = 1; pass(marchMat, quick); show(quick, drift, 0); job = null; fresh = 0.35; }
  function show(rt: THREE_NS.WebGLRenderTarget, at: THREE_NS.Vector3, over: number) { if (over > 0 && W.tNew.value) { W.tOld.value = W.tNew.value; W.uOldAt.value.copy(W.uNewAt.value); W.uMix.value = 0; blend = 0; blendFor = over; } else { W.tOld.value = rt.texture; W.uOldAt.value.copy(at); W.uMix.value = 1; blend = 1; } W.tNew.value = rt.texture; W.uNewAt.value.copy(at); }
  function begin() { const free = fine.find((t) => t.texture !== W.tNew.value && t.texture !== W.tOld.value) ?? fine.find((t) => t.texture !== W.tNew.value)!, [w, h] = sizeFine(); if (free.texture === W.tOld.value) { W.tOld.value = W.tNew.value; W.uOldAt.value.copy(W.uNewAt.value); W.uMix.value = 1; blend = 1; } job = { rt: free, k: 0, n: Math.ceil(w / TX) * Math.ceil(h / TY), at: drift.clone() }; }
  function piece(count: number) {
    if (!job) return; const [w, h] = sizeFine(), nx = Math.ceil(w / TX), ny = Math.ceil(h / TY); aim(marchMat, job.at); marchMat.uniforms.uSteps.value = max ? 72 : 54; job.rt.scissorTest = true;
    while (count-- > 0 && job.k < job.n) { const x = job.k % nx, y = ny - 1 - Math.floor(job.k / nx); job.rt.scissor.set(x * TX, y * TY, TX, TY); pass(marchMat, job.rt); job.k++; }
    job.rt.scissorTest = false; if (job.k >= job.n) { show(job.rt, job.at, fresh > 0 ? 0.8 : 5); fresh = 0; since = 0; job = null; cur++; }
  }

  const state: AirState = { hour, ...spec }, sunV = v3(0, 1, 0), moonV = v3(0, 1, 0), key = v3(0, 1, 0), keyCol = new THREE.Color(); let keyE: V3 = [1, 1, 1], exposure = 0.8, night = 0, dirty = true, moved = true, sky0 = 0.6; const was = v3(0, -1, 0);
  function place(h: number, decl: number, out: THREE_NS.Vector3) { const H = (h - 12) * Math.PI / 12, L = state.lat * Math.PI / 180, D = decl * Math.PI / 180, n = state.north * Math.PI / 180, e = -Math.cos(D) * Math.sin(H), no = Math.cos(L) * Math.sin(D) - Math.sin(L) * Math.cos(D) * Math.cos(H), up = Math.sin(L) * Math.sin(D) + Math.cos(L) * Math.cos(D) * Math.cos(H); return out.set(e * Math.cos(n) + no * Math.sin(n), up, e * Math.sin(n) - no * Math.cos(n)); }
  const lum = (c: ArrayLike<number>) => 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2];
  function settle() {                                        // where everything stands, and what light comes from it
    place(state.hour, state.tilt, sunV); place(state.hour - state.moon, -state.tilt, moonV); W.uSunDir.value.copy(sunV); W.uMoonDir.value.copy(moonV); W.uSunE.value.setRGB(...E0);
    night = smooth(-0.02, -0.17, sunV.y); const me = 0.075 * smooth(0.0, 0.10, moonV.y) * smooth(0.02, -0.12, sunV.y) * (0.15 + 0.85 * Math.max(0, -sunV.dot(moonV))); W.uMoonE.value.setRGB(0.80 * me, 0.93 * me, 1.18 * me); W.uNight.value = 0.030 * smooth(-0.05, -0.25, sunV.y);
    const disc = (y: number) => smooth(-0.006, 0.006, y), Ts = tab.through(0.005, Math.max(sunV.y, 0.0005)), Tm = tab.through(0.005, Math.max(moonV.y, 0.0005)), sE = E0.map((e, k) => e * Ts[k] * disc(sunV.y)) as V3, mE = [W.uMoonE.value.r, W.uMoonE.value.g, W.uMoonE.value.b].map((e, k) => e * Tm[k] * disc(moonV.y)) as V3, sun = lum(sE) >= lum(mE);
    key.copy(sun ? sunV : moonV); trueKey.copy(key); if (key.y < 0.01) { key.y = 0.01; key.normalize(); } const kE = sun ? sE : mE; keyE = sun ? [...E0] : [W.uMoonE.value.r, W.uMoonE.value.g, W.uMoonE.value.b]; keyCol.setRGB(kE[0] / Math.PI, kE[1] / Math.PI, kE[2] / Math.PI); U.uSun.value.copy(key); U.uSunCol.value.copy(keyCol);
    const H = (state.hour - 12) * Math.PI / 12 + 1.9, L = state.lat * Math.PI / 180, n = state.north * Math.PI / 180;      // from this place's directions to the sky's own (x to the spring point, z to the pole)
    const N = v3(Math.sin(n), 0, -Math.cos(n)), E = v3(Math.cos(n), 0, Math.sin(n)), P = v3().addScaledVector(N, Math.cos(L)).add(v3(0, Math.sin(L), 0)), Q = v3().addScaledVector(N, -Math.sin(L)).add(v3(0, Math.cos(L), 0)), X = v3().addScaledVector(Q, Math.cos(H)).addScaledVector(E, -Math.sin(H)), Y = v3().addScaledVector(Q, Math.sin(H)).addScaledVector(E, Math.cos(H)); W.uStars.value.set(X.x, X.y, X.z, Y.x, Y.y, Y.z, P.x, P.y, P.z);
    U.uMist.value.set(state.mist[0], state.mist[1], state.mist[2], 0); lutMat.uniforms.uGround.value.set(...state.ground); marchMat.uniforms.uBelow.value.set(...state.ground); W.uC.value.set(0.59 + 0.17 * probit(1 - clamp(state.cover, 0.001, 0.999)), state.base, state.top, 46); W.uWisps.value = state.wisps;
    if (hazeWas !== state.haze) { hazeWas = state.haze; tab = tables(state.haze); const put = (t: THREE_NS.DataTexture, d: Float32Array) => { const a = t.image.data as unknown as Uint16Array; for (let i = 0; i < d.length; i++) a[i] = THREE.DataUtils.toHalfFloat(d[i]); t.needsUpdate = true; }; put(tT, tab.T); put(tM, tab.M); U.uHaze.value = state.haze; }
    if (lumpsWas !== state.lumps) { lumpsWas = state.lumps; gatherMat.uniforms.uLumps.value = state.lumps; pass(gatherMat, gather); }
    pass(lutMat, skyRT); aim(shadeMat, drift); pass(shadeMat, shadeRT); U.uCloud.value = shadeRT.texture; U.uCloudP.value.w = smooth(0.0, 0.06, key.y); shadeAt.copy(drift);
    if (!lit) guess(); see();
  }
  const shadeAt = v3(), clearSh = Array.from({ length: 9 }, () => v3()); let lit = false, leap = false, restless = false, dimmed = false, blown1 = false;
  // until there is a picture to take it from: a sky that is bright above and dim below
  function guess() { const a = v3(0.13, 0.19, 0.30).multiplyScalar(Math.max(0.004, sunV.y + 0.12)), g = v3(...state.ground).multiplyScalar(0.35 * Math.max(0, key.y) * keyCol.g); const s = clearSh; s.forEach((v) => v.set(0, 0, 0)); s[0].copy(a).add(g); s[1].copy(a).sub(g).multiplyScalar(0.7); s.forEach((v, i) => U.uSh.value[i].copy(v)); }
  function see() {                                           // how far the eye opens
    const e = lum([keyCol.r, keyCol.g, keyCol.b]) * (0.35 + 0.65 * Math.max(0, key.y)) * mixf(1, 0.55, state.cover * state.cover) + lum(clearSh[0].toArray()) + 0.6 * lum(clearSh[1].toArray()), E = Math.max(e, 1e-4), hi = 1.12, lo = 0.10; exposure = 1.0 * (E > lo ? Math.pow(hi / E, 0.80) : Math.pow(hi / lo, 0.80) * Math.pow(lo / E, 0.56)); exposure = Math.min(exposure, 44) * (1 - 0.26 * Math.exp(-(((sunV.y - 0.03) / 0.085) ** 2)));      // (into a low sun the eye closes a little)
    { const t = clamp((0.09 - sunV.y) / 0.15, 0, 1); U.uLamp.value = t * t * (3 - 2 * t) * 1.7 / exposure; U.uHeat.value = 1 / exposure; }
    const amb = clearSh[0]; U.uMistCol.value.setRGB(amb.x * 0.95, amb.y * 0.95, amb.z * 0.97); U.uMistSun.value.setRGB(keyCol.r * 0.07, keyCol.g * 0.07, keyCol.b * 0.07);
  }

  // the light of everything round about as nine numbers, from a picture of it on a cube
  const small = new THREE.WebGLRenderTarget(48, 8, { type: THREE.FloatType, depthBuffer: false }), cubeMat = mat(`varying vec2 vUv; uniform samplerCube tCube; void main() { float f = floor(vUv.x * 6.0); vec2 q = vec2(fract(vUv.x * 6.0), vUv.y) * 2.0 - 1.0; vec3 d = f < 0.5 ? vec3(1.0, q.y, -q.x) : f < 1.5 ? vec3(-1.0, q.y, q.x) : f < 2.5 ? vec3(q.x, 1.0, -q.y) : f < 3.5 ? vec3(q.x, -1.0, q.y) : f < 4.5 ? vec3(q.x, q.y, 1.0) : vec3(-q.x, q.y, -1.0); gl_FragColor = vec4(min(textureLod(tCube, d, 3.0).rgb, vec3(40.0)), 1.0); }`, { tCube: { value: null } }), got = new Float32Array(48 * 8 * 4); let reading = false;
  function harmonics(d: Float32Array) {
    const c = Array.from({ length: 9 }, () => [0, 0, 0]); let all = 0; const jump = leap; leap = false;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 48; x++) { const f = Math.floor(x / 8), a = (x % 8 + 0.5) / 4 - 1, b = (y + 0.5) / 4 - 1, v = [[1, b, -a], [-1, b, a], [a, 1, -b], [a, -1, b], [a, b, 1], [-a, b, -1]][f], r = Math.hypot(...v), w = 1 / (r * r * r), [i, j, k] = v.map((q) => q / r), o = 4 * (y * 48 + x), Y = [0.282095, 0.488603 * j, 0.488603 * k, 0.488603 * i, 1.092548 * i * j, 1.092548 * j * k, 0.315392 * (3 * k * k - 1), 1.092548 * i * k, 0.546274 * (i * i - j * j)]; all += w; for (let m = 0; m < 9; m++) for (let q = 0; q < 3; q++) c[m][q] += d[o + q] * Y[m] * w; }
    const n = 4 * Math.PI / all, A = [1, 2 / 3, 2 / 3, 2 / 3, 0.25, 0.25, 0.25, 0.25, 0.25], B = [0.282095, 0.488603, 0.488603, 0.488603, 1.092548, 1.092548, 0.315392, 1.092548, 0.546274]; const s = clearSh, n0 = lum(c.map((q, i) => (i === 0 ? q : [0, 0, 0]))[0]) * n * A[0] * B[0], o0 = lum(s[0].toArray()), off = Math.abs(n0 - o0) / Math.max(n0, o0, 1e-4), k = lit && !jump && off < 0.25 ? 0.5 : 1; restless = off > 0.03; for (let m = 0; m < 9; m++) s[m].lerp(v3(c[m][0], c[m][1], c[m][2]).multiplyScalar(n * A[m] * B[m]), k); lit = true; if (!dimmed) s.forEach((v, i) => U.uSh.value[i].copy(v)); see();
  }
  settle(); drawQuick();
  return {
    uniforms: U as Uniforms, sky, state, sun: sunV, key, keyCol, get exposure() { return exposure; }, get night() { return night; }, get shaded() { return shaded; }, get restless() { return restless; },
    set(s) { const k = Object.keys(s) as (keyof AirState)[]; if (!k.some((q) => JSON.stringify(state[q]) !== JSON.stringify(s[q]))) return; Object.assign(state, s); dirty = true; moved = true; },
    update(dt, eye) {
      U.uTime.value += dt; const w = state.wind, sp = w[2], l = Math.hypot(w[0], w[1]) || 1; if (!blown1) { const q = U.uWind.value as THREE_NS.Vector4; q.x = w[0] / l; q.y = w[1] / l; q.z += (sp - q.z) * Math.min(1, dt * 0.8); } drift.x -= w[0] / l * (3 + sp * 1.1) * dt * 1e-3; drift.z -= w[1] / l * (3 + sp * 1.1) * dt * 1e-3; U.uEye.value.copy(eye); W.uDrift.value.copy(drift);
      U.uCloudP.value.y = 0.5 + (drift.x) / 25.6; U.uCloudP.value.z = 0.5 + (drift.z) / 25.6;
      let changed = false; if (dirty) { dirty = false; settle(); drawQuick(); if (was.distanceTo(sunV) > 0.004) leap = restless = true; changed = was.distanceTo(sunV) > 0.004 || moved; if (changed) was.copy(sunV); moved = false; }
      if (fresh > 0) fresh = Math.max(1e-3, fresh - dt); since += dt; if (!job && (fresh > 0 ? fresh <= 0.002 : since > 14 && blend >= 1)) { hurry = fresh > 0; begin(); } if (job) piece((max ? 2 : 1) * (hurry ? 3 : 1));
      { const k = (state.aurora ?? 0) * smooth(-0.045, -0.16, sunV.y); W.uAurora.value = k * 0.85 / exposure; if (k > 0.003) { const [w, h] = max ? [2048, 384] : [1280, 256]; if (!lights || lights.width !== w) { lights?.dispose(); lights = target(w, h); W.tAurora.value = lights.texture; kept = false; } auroraMat.uniforms.uSteps.value = max ? 44 : 26; for (let i = kept ? 1 : 12; i > 0; i--) { auroraMat.uniforms.uNew.value = kept ? 0.1 : 1 / (13 - i); auroraMat.uniforms.uTurn.value = turnNo++; pass(auroraMat, lights); } kept = true; } else kept = false; }
      if (blend < 1) { blend = Math.min(1, blend + dt / blendFor); W.uMix.value = blend * blend * (3 - 2 * blend); }
      askAt -= dt; if (!asking && askAt <= 0) { askAt = 0.3; asking = true; const q = (v: number) => Math.floor((((v % 1) + 1) % 1) * 512) % 512; renderer.readRenderTargetPixelsAsync(shadeRT, q(U.uCloudP.value.y - 8 / 25600), q(U.uCloudP.value.z), 1, 1, pxShade).then(() => { asking = false; const v = mixf(1, pxShade[0] / 255, U.uCloudP.value.w); shaded += (v - shaded) * 0.4; }, () => { asking = false; askAt = 9; }); free2(); }
      return changed;
    },
    light(cube) { if (!cube) return; U.uRound.value = cube.texture; cubeMat.uniforms.tCube.value = cube.texture; pass(cubeMat, small); if (!lit) { renderer.readRenderTargetPixels(small, 0, 0, 48, 8, got); harmonics(got); } else if (!reading) { reading = true; renderer.readRenderTargetPixelsAsync(small, 0, 0, 48, 8, got).then(() => { reading = false; harmonics(got); }, () => { reading = false; }); free2(); } },
    finish() { if (dirty) { dirty = false; settle(); leap = true; restless = true; } fresh = 0; begin(); piece(1e6); blend = 1; W.uMix.value = 1; W.tOld.value = W.tNew.value; W.uOldAt.value.copy(W.uNewAt.value); },
    storm(s) {
      const { m, sky } = s, over = s.over ?? [sky[0], sky[1], sky[2], 0]; (U.uShut.value as THREE_NS.Vector4).set(over[0], over[1], over[2], Math.min(1, m * 1.15)); (U.uShutLow.value as THREE_NS.Vector4).set(sky[0], sky[1], sky[2], over[3]); W.uStorm.value = s.domed ? 0 : m; W.uStormCol.value.setRGB(sky[0], sky[1], sky[2]); (U.uGloom.value as THREE_NS.Vector4).set(sky[0], sky[1], sky[2], Math.min(0.95, m * 1.1)); if (m <= 0 && !dimmed) return; dimmed = m > 0; const k = s.sun, f = s.flash / exposure, q = 1 - 0.72 * m;
      U.uSunCol.value.setRGB(keyCol.r * k + f * 1.15, keyCol.g * k + f * 1.3, keyCol.b * k + f * 1.5); const g = [sky[0], sky[1], sky[2]].map((v) => v * 0.55 * m); for (let i = 0; i < 9; i++) { U.uSh.value[i].copy(clearSh[i]).multiplyScalar(q); } U.uSh.value[0].add(v3(g[0] + f * 0.30, g[1] + f * 0.34, g[2] + f * 0.40)); U.uSh.value[1].add(v3(g[0], g[1], g[2]).multiplyScalar(0.35));
      const fog = m > 0.01 ? 2.2 * m / Math.max(60, s.far) : 0, M = state.mist; if (fog > M[0]) { U.uMist.value.set(M[0] + fog, 0, 260, 0); U.uMistCol.value.setRGB(sky[0], sky[1], sky[2]); U.uMistSun.value.setRGB(0, 0, 0); } else { U.uMist.value.set(M[0], M[1], M[2], 0); see(); }
      const w = U.uWind.value as THREE_NS.Vector4, tw = U.uTwist.value as THREE_NS.Vector4; if (s.vortex) { tw.set(s.vortex.x, s.vortex.z, s.vortex.rc, 40 * m); } else tw.w = 0; if (s.wind) { const v = Math.hypot(s.wind[0], s.wind[2]); if (v > 1) { w.x = s.wind[0] / v; w.y = s.wind[2] / v; w.z += (Math.max(state.wind[2], v) - w.z) * 0.06; blown1 = true; } } else if (blown1) { blown1 = false; }
    },
    detail(m) { if (m === max) return; max = m; strips(); drawQuick(); },
    dispose() { gone = true; lights?.dispose(); auroraMat.dispose(); starGeo?.dispose(); starMat?.dispose(); [skyRT, gather, shadeRT, quick, small, ...fine].forEach((t) => t.dispose()); block.dispose(); [tT, tM, white, black].forEach((t) => t.dispose()); (W.tNight.value as THREE_NS.Texture).dispose(); (W.tMoon.value as THREE_NS.Texture).dispose(); [lutMat, blockMat, gatherMat, marchMat, shadeMat, skyMat, cubeMat].forEach((m) => m.dispose()); dome.geometry.dispose(); quad.geometry.dispose(); },
  };
}
