// How the picture is put together. The scene is drawn in full brightness range into a buffer of its own, with its depth kept, and then:
//   shade     crevices and the undersides of things get less light from the sky than open faces (ambient occlusion, from the depth)
//   volumes   what is not a surface - the tornado, clouds of dust - is worked out by walking along every line of sight through it, up to the first solid thing
//   glare     very bright things bleed a little light round themselves
//   print     the brightness range is brought down to what a screen can show, as a camera does
import type * as THREE_NS from 'three';

type Vec3 = [number, number, number];
export interface Twister { x: number; z: number; rc: number; top: number; spin: number; rise: number; dir: [number, number]; on: number }      // where, how wide its core, how high the cloud, how far it has turned and risen, which way it travels
export interface Mist { tex: THREE_NS.Data3DTexture; min: Vec3; size: Vec3; drift: Vec3 }                                                         // dust in the air: how much of each colour in every cell of a box
export interface Air { twister: Twister | null; mist: Mist | null; time: number; floor: number; sun: THREE_NS.Vector3; sunCol: THREE_NS.Color; sky: THREE_NS.Color; ground: THREE_NS.Color; far: THREE_NS.Color; reach: number; wet: number; rain: number; fall: THREE_NS.Vector3; wash: THREE_NS.Color }
export interface Post { render(scene: THREE_NS.Scene, camera: THREE_NS.PerspectiveCamera, air: Air | null, murk?: { col: number; thick: number } | null): void; set(o: { ao?: number; glare?: number; steps?: number; samples?: number }): void; noise(): THREE_NS.Data3DTexture | null; unprint(c: THREE_NS.Color): number[]; shaders: Record<string, THREE_NS.ShaderMaterial>; dispose(): void }

// Some things are given in the colours they should have on the screen (the page's background, skies, spray). Drawn into the full-range buffer they still have to go through the print, so
// they are put in as the colour that comes out of it right: three.js's ACES curve turned round. `hdr` is 0 when a scene is drawn straight to the screen, and then nothing is changed.
export const SCREEN = { hdr: { value: 0 }, expose: { value: 1 } };
export const UNPRINT = `uniform float hdr, expose; vec3 unprint(vec3 c) { if (hdr < 0.5) return c; vec3 y = pow(clamp(c, 0.0, 0.985), vec3(2.2)); y = vec3(dot(y, vec3(0.643038, 0.311187, 0.045775)), dot(y, vec3(0.059269, 0.931436, 0.009295)), dot(y, vec3(0.005962, 0.063929, 0.930118))); y = clamp(y, 0.0, 0.985);
  vec3 a = 0.983729 * y - 1.0, b = 0.4329510 * y - 0.0245786, k = 0.238081 * y + 0.000090537, x = (-b - sqrt(max(b * b - 4.0 * a * k, 0.0))) / (2.0 * a); return max(vec3(dot(x, vec3(1.764741, -0.675778, -0.088963)), dot(x, vec3(-0.147028, 1.160252, -0.013224)), dot(x, vec3(-0.036337, -0.162437, 1.198773))), 0.0) * 0.6 / expose; }`;

const QUAD = 'varying vec2 vUv, vUv0; void main() { vUv = vUv0 = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const DEPTH = `uniform sampler2D tDepth; uniform vec2 clip; float far01(vec2 u) { return texture2D(tDepth, u).r; } float zAt(vec2 u) { float d = far01(u); return clip.x * clip.y / (clip.y - d * (clip.y - clip.x)); }`;

export function createPost(THREE: typeof THREE_NS, renderer: THREE_NS.WebGLRenderer, base: string): Post {
  const size = new THREE.Vector2(), now = new THREE.Vector2(-1, -1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; stage.add(quad);
  const opt = { ao: 1, glare: 1, steps: 56, samples: 4 }, HF = THREE.HalfFloatType, target = (w: number, h: number, o: object = {}) => new THREE.WebGLRenderTarget(Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h)), { type: HF, depthBuffer: false, ...o });
  let main: THREE_NS.WebGLRenderTarget | null = null, half: THREE_NS.WebGLRenderTarget[] = [], full: THREE_NS.WebGLRenderTarget | null = null, chain: THREE_NS.WebGLRenderTarget[] = [];
  function fit() {
    renderer.getDrawingBufferSize(size); if (size.equals(now) && main) return; now.copy(size); free(); const w = size.x, h = size.y; const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedInt248Type); depthTexture.format = THREE.DepthStencilFormat;
    main = target(w, h, { depthBuffer: true, stencilBuffer: true, samples: opt.samples, depthTexture }); full = target(w, h); half = [target(w / 2, h / 2), target(w / 2, h / 2), target(w / 2, h / 2)]; for (let i = 1; i <= 6; i++) chain.push(target(w / 2 ** i, h / 2 ** i));
  }
  function free() { main?.depthTexture?.dispose(); main?.dispose(); full?.dispose(); half.forEach((t) => t.dispose()); chain.forEach((t) => t.dispose()); main = full = null; half = []; chain = []; }
  const shader = (fragmentShader: string, uniforms: Record<string, unknown>) => { const u: Record<string, { value: unknown }> = {}; for (const k of Object.keys(uniforms)) u[k] = { value: uniforms[k] }; return new THREE.ShaderMaterial({ vertexShader: QUAD, fragmentShader, uniforms: u as never, depthTest: false, depthWrite: false, toneMapped: true }); };
  const run = (m: THREE_NS.ShaderMaterial, to: THREE_NS.WebGLRenderTarget | null) => { quad.material = m; renderer.setRenderTarget(to); renderer.render(stage, eye); };

  // ---- crevices (after McGuire, Mara and Luebke 2012, "Scalable Ambient Obscurance")
  const aoMat = shader(`${DEPTH} varying vec2 vUv0; uniform vec2 px, proj; uniform float reach;
    vec3 P(vec2 u) { u = (floor(u / px) + 0.5) * px; float z = zAt(u); return vec3((u * 2.0 - 1.0) * proj * z, -z); }
    void main() {
      vec2 vUv = (floor(vUv0 / px) + 0.5) * px; vec3 p = P(vUv); if (far01(vUv) > 0.99999 || -p.z > 90.0) { gl_FragColor = vec4(1.0); return; } vec3 l = p - P(vUv - vec2(px.x, 0.0)), r = P(vUv + vec2(px.x, 0.0)) - p, d = p - P(vUv - vec2(0.0, px.y)), t = P(vUv + vec2(0.0, px.y)) - p;
      vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(t.z) ? d : t)); float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832, R = reach / -p.z / proj.y * 0.5, sum = 0.0; R = min(R, 0.22);
      for (int i = 0; i < 14; i++) { float a = (float(i) + 0.5) / 14.0, th = a * 6.2832 * 5.0 + spin; vec2 u = vUv + vec2(cos(th) * proj.y / proj.x, sin(th)) * R * a; vec3 v = P(u) - p; float vv = dot(v, v), vn = dot(v, n), f = max(reach * reach - vv, 0.0); sum += f * f * f * max((vn - 0.012 * -p.z * 0.12 - 0.004) / (vv + 0.004), 0.0); }
      float ao = 0.4 + 0.6 * exp(-1.35 * sum * 5.0 / 14.0 / pow(reach, 6.0) * 0.55 * reach); gl_FragColor = vec4(ao, -p.z, 0.0, 1.0); }`, { tDepth: null, clip: new THREE.Vector2(), px: new THREE.Vector2(), proj: new THREE.Vector2(), reach: 0.75 });
  const softMat = shader(`uniform sampler2D tIn; uniform vec2 way; varying vec2 vUv; void main() { vec2 c = texture2D(tIn, vUv).rg; float s = c.r, w = 1.0; for (int i = -4; i <= 4; i++) { if (i == 0) continue; vec2 q = texture2D(tIn, vUv + way * float(i)).rg; float k = exp(-float(i * i) / 9.0) * max(0.0, 1.0 - abs(q.g - c.g) / (0.03 * c.g + 0.02)); s += q.r * k; w += k; } gl_FragColor = vec4(s / w, c.g, 0.0, 1.0); }`, { tIn: null, way: new THREE.Vector2() });

  // ---- volumes
  let noise: THREE_NS.Data3DTexture | null = null, asked = false;
  function fetchNoise() {                                    // the block of cloud (tools/lab/forge/cloud.c), its 64 layers laid out eight by eight
    if (asked) return; asked = true; const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(im, 0, 0); const s = g.getImageData(0, 0, 512, 512).data, d = new Uint8Array(64 * 64 * 64 * 4); for (let k = 0; k < 64; k++) for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) { const a = 4 * ((Math.floor(k / 8) * 64 + j) * 512 + (k % 8) * 64 + i), b = 4 * ((k * 64 + j) * 64 + i); d[b] = s[a]; d[b + 1] = s[a + 1]; d[b + 2] = s[a + 2]; d[b + 3] = 255; } const t = new THREE.Data3DTexture(d, 64, 64, 64); t.format = THREE.RGBAFormat; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; noise = t; }; im.src = `${base}/cloud.webp`;
  }
  const volMat = shader(`${DEPTH} varying vec2 vUv; uniform highp sampler3D tNoise, tMist; uniform mat4 toWorld; uniform vec3 eyeAt, sunDir, sunCol, skyCol, gndCol, farCol, mistMin, mistSize, drift; uniform vec2 proj; uniform vec4 tw, ts; uniform vec3 tl; uniform float time, floorY, steps, mistOn, reach;
    // tw: x, z, core radius, cloud height; ts: how far it has turned (rad), risen, how much there is of it, and how strong it is; tl: which way it travels, and how far it leans
    vec2 turn(vec2 q, float a) { float c = cos(a), s = sin(a); return vec2(c * q.x - s * q.y, s * q.x + c * q.y); }
    vec2 axis(float x, float h) { return tw.xy + tl.xy * tl.z * (x * x - 0.12) + 0.10 * tw.z * vec2(sin(h / tw.z * 0.8 + time * 0.7), cos(h / tw.z * 0.65 + time * 0.9)) * smoothstep(0.0, 0.5, x); }
    float waist(float x) { return mix(0.26, 0.52, ts.w) + mix(0.16, 0.36, ts.w) * x + 1.5 * x * x * x * x; }
    // how thick the tornado is at a point; dirt: how much of that is earth and not cloud
    float twister(vec3 p, float lod, out float dirt) {
      float h = p.y - floorY, x = h / tw.w; dirt = 0.0; if (x > 1.28 || h < 0.0) return 0.0; vec2 q = (p.xz - axis(x, h)) / tw.z; float r = length(q), y = h / tw.z; if (r > 7.5) return 0.0;
      // it turns as one, like a wheel, and every height a little behind the one below, which draws the streaks out into a screw
      vec2 a = turn(q, ts.x * 0.85 + y * 0.55), b = turn(q, ts.x * 0.38 + y * 0.3); vec4 n1 = textureLod(tNoise, vec3(a.x, y * 0.42 - ts.y, a.y) * 0.24, lod), n2 = textureLod(tNoise, vec3(b.x, y * 0.8 - ts.y * 0.6, b.y) * 0.13 + 0.37, lod); vec4 n3 = lod < 0.5 ? textureLod(tNoise, vec3(a.x, y * 0.5 - ts.y, a.y) * 0.85, 0.0) : vec4(0.27, 0.5, 0.5, 1.0);
      float R = waist(x), edge = R * (1.0 + 0.62 * (n1.r - 0.3) + 0.30 * (n1.g - 0.5) + 0.14 * (n3.g - 0.5)), core = smoothstep(edge + 0.05 + 0.10 * x, edge - 0.06, r) * mix(smoothstep(0.0, 0.9, y - 0.2 + 0.8 * n1.b), 1.0, ts.w);
      float roof = smoothstep(0.74, 1.0, x + 0.30 * (n2.r - 0.3) + 0.12 * (n1.g - 0.5)) * smoothstep(7.2, 4.0, r + 2.0 * (n2.b - 0.5));
      // earth: a low ring of it flung out round the foot, and a sleeve carried some way up
      float up = 0.42 + 0.75 * ts.w, ring = smoothstep(3.1, 1.1, r + 1.9 * (0.55 - n2.g) + 0.8 * (0.35 - n1.r)) * smoothstep(up * 1.25, 0.0, y + up * 1.3 * (0.55 - n2.g) + 0.35 * (0.3 - n1.r)), sleeve = smoothstep(R * 1.75 + 0.25, R * 0.9, r + 0.55 * (0.5 - n1.g) + 0.4 * (0.3 - n2.r)) * smoothstep(2.6 * up, 0.25, y);
      float d1 = core * 11.0, d2 = roof * 4.0, d3 = (ring * 4.6 + sleeve * 3.6) * clamp(0.9 + 2.6 * (n1.r - 0.34) + 1.5 * (n3.r - 0.3) + 0.9 * (n2.g - 0.5), 0.0, 2.2), sum = d1 + d2 + max(d3, 0.0); dirt = max(d3, 0.0) / max(sum, 1e-4); return sum * ts.z / tw.z;
    }
    vec3 dustCol; float dust(vec3 p, float lod) {
      vec3 u = (p - mistMin) / mistSize; if (any(lessThan(u, vec3(0.0))) || any(greaterThan(u, vec3(1.0)))) return 0.0; vec3 s = texture(tMist, u.xzy).rgb; s *= s; float d = s.r + s.g + s.b; if (d < 0.0006) return 0.0; dustCol = (s.r * vec3(0.63, 0.61, 0.58) + s.g * vec3(0.56, 0.36, 0.26) + s.b * vec3(0.47, 0.39, 0.29)) / d;
      vec3 q = p - drift; vec4 n = textureLod(tNoise, q * 0.13, lod), m = lod < 1.2 ? textureLod(tNoise, q * 0.42 + n.b * 0.12, lod) : vec4(0.27, 0.5, 0.5, 1.0), o = lod < 0.5 ? textureLod(tNoise, q * 1.25 + m.b * 0.1, 0.0) : vec4(0.27, 0.5, 0.5, 1.0); vec3 e = min(u, 1.0 - u); float rim = smoothstep(0.0, 0.06, min(e.x, min(e.z, 1.0 - u.y))); float eat = 0.75 * (0.62 - n.r) + 0.42 * (0.55 - m.r) + 0.2 * (0.55 - o.g), k = d * 5.0; return max(0.0, min(k, 1.0 + 0.25 * k) - eat * (0.35 + 0.65 * smoothstep(2.4, 0.3, k)) * min(1.0, k * 2.0)) * 2.6 * rim * smoothstep(0.0, 0.12, k);
    }
    void main() {
      vec3 rv = vec3((vUv * 2.0 - 1.0) * proj, -1.0); float len = length(rv); vec3 rd = normalize(mat3(toWorld) * rv); float tEnd = far01(vUv) > 0.99999 ? 1e4 : zAt(vUv) * len, t0 = 1e5, t1 = -1.0;
      vec2 A = vec2(1e5, -1.0), B = A;
      if (ts.z > 0.0) { float R = tw.z * 7.6; vec2 o = eyeAt.xz - tw.xy - tl.xy * tl.z * 0.4, d = rd.xz; float a = dot(d, d), b = dot(o, d), c = dot(o, o) - R * R, k = b * b - a * c; if (k > 0.0) { k = sqrt(k); A = vec2((-b - k) / a, (-b + k) / a); float y0 = (floorY - eyeAt.y) / rd.y, y1 = (floorY + tw.w * 1.28 - eyeAt.y) / rd.y; A = vec2(max(A.x, min(y0, y1)), min(A.y, max(y0, y1))); A = vec2(max(A.x, 0.0), min(A.y, tEnd)); if (A.y > A.x) { t0 = A.x; t1 = A.y; } } }
      if (mistOn > 0.0) { vec3 a = (mistMin - eyeAt) / rd, b = (mistMin + mistSize - eyeAt) / rd, lo = min(a, b), hi = max(a, b); B = vec2(max(max(lo.x, max(lo.y, lo.z)), 0.0), min(min(hi.x, min(hi.y, hi.z)), tEnd)); if (B.y > B.x) { t0 = min(t0, B.x); t1 = max(t1, B.y); } }
      if (t1 <= t0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), ds = (t1 - t0) / steps, t = t0, T = 1.0, mean = 0.0; vec3 L = vec3(0.0); float mu = dot(rd, sunDir), g = 0.55, ph = 0.6 + 0.9 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) * 0.25;
      for (float i = 0.0; i < 140.0; i++) {
        if (t >= t1 || T < 0.012) break; float jit = fract(grain + i * 0.61803399), guess = min(ds, 0.5); vec3 p = eyeAt + rd * (t + guess * jit); float step1 = ds, sig = 0.0, dirt = 0.0; vec3 alb = vec3(0.0), amb = vec3(0.0); float shade = 0.0;
        if (t > A.x && t < A.y) {
          // (nothing of it is further out than this, below the cloud: skip through the clear air to there)
          float h = p.y - floorY, x = h / tw.w, r = length(p.xz - axis(x, h)) / tw.z, clear = x < 0.62 ? r - max(waist(x) * 1.75 + 0.3, 3.4 * smoothstep(1.9, 0.6, h / tw.z)) : 0.0; if (clear > 0.3) step1 = max(0.55 * clear * tw.z, 0.1); else {
            step1 = max(tw.z * 0.15, ds * 0.75); float s1 = twister(p, 0.0, dirt); if (s1 > 0.002) { float q, w = tw.z * 0.32, od = twister(p + sunDir * w, 1.5, q) * w * 1.3 + twister(p + sunDir * w * 2.6, 2.0, q) * w * 2.0 + twister(p + sunDir * w * 6.0, 2.5, q) * w * 4.0, ou = twister(p + vec3(0.0, w * 0.9, 0.0), 1.0, q) * w * 1.2 + twister(p + vec3(0.0, w * 3.0, 0.0), 2.0, q) * w * 2.4; sig += s1; alb += s1 * mix(vec3(0.70, 0.72, 0.74), vec3(0.50, 0.385, 0.27), dirt); shade += s1 * exp(-od * 0.55); amb += s1 * (skyCol * 1.25 * exp(-ou * 0.55) + gndCol * (0.22 + 0.25 * exp(-ou * 0.3))); }
          }
        }
        if (mistOn > 0.0 && t > B.x && t < B.y) { float s2 = dust(p, 0.0); if (s2 > 0.002) { vec3 c = dustCol; float od = dust(p + sunDir * 0.6, 1.0) * 0.8 + dust(p + sunDir * 1.7, 1.5) * 1.6 + dust(p + sunDir * 4.0, 2.0) * 2.4, ou = dust(p + vec3(0.0, 0.45, 0.0), 0.8) * 0.7 + dust(p + vec3(0.0, 1.5, 0.0), 1.5) * 1.6; sig += s2; alb += s2 * c; shade += s2 * exp(-od * 0.5); amb += s2 * (skyCol * 1.3 * exp(-ou * 0.6) + gndCol * (0.25 + 0.3 * exp(-ou * 0.3))); } step1 = min(step1, max(0.35, ds)); }
        if (sig > 0.002) { float a = 1.0 - exp(-sig * min(step1, t1 - t)); vec3 c = alb / sig * (sunCol * ph * shade / sig + amb / sig); c = mix(c, farCol, 1.0 - exp(-t / reach)); L += T * a * c; mean += T * a * t; T *= 1.0 - a; } t += step1;
      }
      gl_FragColor = vec4(L, T);
    }`,
    { tDepth: null, clip: new THREE.Vector2(), tNoise: null, tMist: null, toWorld: new THREE.Matrix4(), eyeAt: new THREE.Vector3(), sunDir: new THREE.Vector3(0, 1, 0), sunCol: new THREE.Color(), skyCol: new THREE.Color(), gndCol: new THREE.Color(), farCol: new THREE.Color(), mistMin: new THREE.Vector3(), mistSize: new THREE.Vector3(1, 1, 1), drift: new THREE.Vector3(), proj: new THREE.Vector2(), tw: new THREE.Vector4(), ts: new THREE.Vector4(), tl: new THREE.Vector3(), time: 0, floorY: 0, steps: 56, mistOn: 0, reach: 400 });
  // (and wet ground mirrors what stands on it: the ray that a point of the floor sends back is followed over the picture itself until it passes behind something)
  const laidMat = shader(`${DEPTH} varying vec2 vUv; uniform sampler2D tMain, tAo; uniform highp sampler3D tNoise; uniform mat4 toWorld; uniform vec3 eyeAt, up, skyCol; uniform vec2 hp, proj; uniform float ao, wet, rain, floorY, time;
    vec2 rings(vec2 p) { vec2 n = vec2(0.0); for (int k = 0; k < 2; k++) { vec2 q = p * (k == 0 ? 3.1 : 4.7) + float(k) * 7.7, c = floor(q), f = q - c; float a = fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453), b = fract(a * 57.31 + 0.13), t = time * (1.1 + 0.7 * b) + a * 9.0, age = fract(t); vec2 m = 0.5 + 0.28 * (fract(vec2(a, b) * (floor(t) + 1.7) * 13.13) - 0.5), d = f - m; float r = length(d), w = r - age * 0.42; n += step(b, rain) * d / max(r, 0.02) * sin(clamp(w * 46.0, -6.2832, 6.2832)) * exp(-abs(w) * 9.0) * (1.0 - age) * (1.0 - age); } return n; }
    void main() {
      vec4 s = texture2D(tMain, vUv); vec3 c = s.rgb; float raw = far01(vUv), z = zAt(vUv); if (ao > 0.0 && raw < 0.99999) { float a = 0.0, w = 0.0; vec2 b = (floor(vUv / hp - 0.5) + 0.5) * hp; for (int i = 0; i < 4; i++) { vec2 q = b + hp * vec2(mod(float(i), 2.0), floor(float(i) / 2.0)), s = texture2D(tAo, q).rg; float k = 1.0 / (0.02 + abs(s.g - z) / max(z, 0.1)); a += s.r * k; w += k; } a /= w; float lit = dot(c, vec3(0.3, 0.6, 0.1)); c *= mix(1.0, a, ao * (1.0 - 0.35 * smoothstep(0.5, 2.5, lit))); }
      if (wet > 0.01 && raw < 0.99999) {
        vec3 rv = vec3((vUv * 2.0 - 1.0) * proj, -1.0), p = rv * z, wp = eyeAt + mat3(toWorld) * p; if (abs(wp.y - floorY) < 0.006 + 0.0006 * z) {
          float n0 = textureLod(tNoise, vec3(wp.xz * 0.055, 0.2), 0.0).b, n1 = textureLod(tNoise, vec3(wp.xz * 0.19, 0.6), 0.0).r, pool = smoothstep(0.46, 0.60, 0.72 * n0 + 0.45 * n1 + 0.10 * wet) * wet, near = smoothstep(26.0, 6.0, z);
          vec2 g = rings(wp.xz) * 0.16 * near * (0.35 + 0.65 * pool) + (1.0 - pool) * 0.05 * (textureLod(tNoise, vec3(wp.xz * 2.7, 0.4), 0.0).gb - 0.5); vec3 N = normalize(vec3(g.x, 1.0, g.y)), nv = normalize(transpose(mat3(toWorld)) * N), d = normalize(p), r = reflect(d, nv); float cs = max(dot(-d, nv), 0.0), F = 0.02 + 0.98 * pow(1.0 - cs, 5.0); F = mix(F * 0.55, min(1.0, F * 1.6 + 0.03), pool) * wet;
          vec3 got = skyCol * (0.55 + 0.45 * smoothstep(0.7, 0.0, dot(r, up))); float t = 0.06 + 0.01 * z, last = 0.0; vec2 uh = vec2(-1.0); for (int i = 0; i < 26; i++) { vec3 q = p + r * t; if (q.z > -0.12) break; vec2 u = q.xy / -q.z / proj * 0.5 + 0.5; if (u.x < 0.0 || u.x > 1.0 || u.y < 0.0 || u.y > 1.0) break; float zs = zAt(u), gap = -q.z - zs; if (gap > 0.0 && gap < 0.25 + (t - last) * 1.3) { float lo = last, hi = t; for (int k = 0; k < 5; k++) { float md = 0.5 * (lo + hi); vec3 e = p + r * md; vec2 v = e.xy / -e.z / proj * 0.5 + 0.5; if (-e.z > zAt(v)) { hi = md; u = v; } else lo = md; } uh = u; break; } if (zs > 180.0) uh = u; last = t; t *= 1.27; }
          if (uh.x >= 0.0) { vec2 e = smoothstep(vec2(0.0), vec2(0.06), min(uh, 1.0 - uh)); vec4 m = texture2D(tMain, uh); got = mix(got, m.rgb + skyCol * (1.0 - clamp(m.a, 0.0, 1.0)), e.x * e.y); }
          c = c * (1.0 - F * 0.9) * (1.0 - 0.32 * pool) + got * F * s.a;
        }
      }
      gl_FragColor = vec4(c, s.a); }`, { tDepth: null, clip: new THREE.Vector2(), tMain: null, tAo: null, tNoise: null, toWorld: new THREE.Matrix4(), eyeAt: new THREE.Vector3(), up: new THREE.Vector3(), skyCol: new THREE.Color(), hp: new THREE.Vector2(), proj: new THREE.Vector2(), ao: 0, wet: 0, rain: 0, floorY: 0, time: 0 });
  // ---- glare (Jimenez 2014: halving, then doubling back up, with wide soft kernels)
  const downMat = shader(`uniform sampler2D tIn, tVol; uniform vec2 px; uniform float first, vol; varying vec2 vUv; vec3 S(float x, float y) { vec3 c = texture2D(tIn, vUv + px * vec2(x, y)).rgb; if (first > 0.5) { c = min(c, vec3(60.0)); if (vol > 0.0) c *= texture2D(tVol, vUv + px * vec2(x, y)).a; float l = max(c.r, max(c.g, c.b)); c *= smoothstep(1.6, 4.5, l) / (1.0 + 0.06 * l); } return c; }
    void main() { vec3 c = S(0.0, 0.0) * 0.125 + (S(-2.0, -2.0) + S(2.0, -2.0) + S(-2.0, 2.0) + S(2.0, 2.0)) * 0.03125 + (S(-2.0, 0.0) + S(2.0, 0.0) + S(0.0, -2.0) + S(0.0, 2.0)) * 0.0625 + (S(-1.0, -1.0) + S(1.0, -1.0) + S(-1.0, 1.0) + S(1.0, 1.0)) * 0.125; gl_FragColor = vec4(c, 1.0); }`, { tIn: null, tVol: null, px: new THREE.Vector2(), first: 0, vol: 0 });
  const upMat = shader(`uniform sampler2D tIn; uniform vec2 px; varying vec2 vUv; vec3 S(float x, float y) { return texture2D(tIn, vUv + px * vec2(x, y)).rgb; } void main() { gl_FragColor = vec4((S(0.0, 0.0) * 4.0 + (S(-1.0, 0.0) + S(1.0, 0.0) + S(0.0, -1.0) + S(0.0, 1.0)) * 2.0 + S(-1.0, -1.0) + S(1.0, -1.0) + S(-1.0, 1.0) + S(1.0, 1.0)) / 16.0, 0.8); }`, { tIn: null, px: new THREE.Vector2() }); upMat.blending = THREE.CustomBlending; upMat.blendSrc = THREE.OneFactor; upMat.blendDst = THREE.SrcAlphaFactor; upMat.transparent = true;
  // ---- the print. How much of a point the scene covers is kept with its colour, so the page behind shows through edges, glass and rain as itself. The volumes are worked out at
  // half size and laid over here, without bleeding across the edges of things, by how it all looks on the screen: a thin veil of dust shows against a white page as it does against a dark sky.
  const printMat = shader(`${DEPTH} varying vec2 vUv; uniform sampler2D tIn, tGlare, tVol; uniform vec3 page, eyeAt, fall, wash, murkCol; uniform mat4 toWorld; uniform vec2 hp, proj; uniform float glare, vol, rain, time, tall, murk;
    float h1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    // one curtain of falling drops on a cylinder of this radius round the eye, each a streak as long as it falls while the shutter is open
    float curtain(vec3 rd, float D, float wide, float seed) {
      float hr = max(length(rd.xz), 0.04), an = atan(rd.z, rd.x), sec = 0.19, k = floor(an / sec), mid = (k + 0.5) * sec, y = rd.y / hr * D + eyeAt.y; vec2 tg = vec2(-sin(mid), cos(mid)), v = vec2(dot(fall.xz, tg), fall.y); float V = length(v); v /= V; vec2 c = vec2((an - mid) * D, y); float along = dot(c, v), across = dot(c, vec2(-v.y, v.x)) / wide, col = floor(across), a = h1(vec2(col, k + seed)), S = 0.10 * V, row = (along - V * time * (0.88 + 0.24 * a)) / S + a * 31.0, cell = floor(row), b = h1(vec2(cell, col * 1.7 + k * 3.1 + seed)), f = row - cell, len = 0.018 * V / S * (0.6 + 0.8 * b), px = 2.0 * tall * D / hr / 1080.0, w = max(0.0009, px * 1.05), x = abs(across - col - 0.12 - 0.76 * fract(b * 7.13)) * wide;
      return step(b, rain) * smoothstep(w, 0.0, x) * smoothstep(0.0, len * 0.3, f) * smoothstep(len, len * 0.6, f) * min(1.0, 0.0011 / w * 2.2);
    }
    vec3 show(vec3 c) { return linearToOutputTexel(vec4(toneMapping(c), 1.0)).rgb; }
    void main() {
      vec4 s = texture2D(tIn, vUv); s.a = clamp(s.a, 0.0, 1.0); vec3 c = linearToOutputTexel(vec4(page, 1.0)).rgb; if (s.a > 0.002) c = mix(c, show(s.rgb / s.a), s.a);
      if (vol > 0.0) { float z = min(zAt(vUv), 400.0), w = 0.0; vec4 v = vec4(0.0); vec2 b = (floor(vUv / hp - 0.5) + 0.5) * hp; for (int j = -1; j <= 2; j++) for (int i = -1; i <= 2; i++) { vec2 q = b + hp * vec2(float(i), float(j)), e = (vUv - q) / hp; float k = exp(-dot(e, e) * 0.7) / (0.03 + abs(min(zAt(q), 400.0) - z) / max(z, 0.1)); v += texture2D(tVol, q) * k; w += k; } v /= w; if (v.a < 0.998) c = mix(show(v.rgb / (1.0 - v.a)), c, v.a); }
      if (rain > 0.01) { vec3 rv = vec3((vUv * 2.0 - 1.0) * proj, -1.0), rd = mat3(toWorld) * rv; float hr = length(rd.xz), zz = far01(vUv) > 0.99999 ? 1e4 : zAt(vUv), r = 0.0; for (int i = 0; i < 6; i++) { float D = 2.6 * pow(1.62, float(i)); if (D / max(hr, 0.04) < zz) r += curtain(rd, D, 0.021 * D, float(i) * 5.3) * (0.62 - 0.05 * float(i)); if (D / max(hr, 0.04) < zz) r += curtain(rd, D * 1.27, 0.017 * D, float(i) * 9.7 + 2.0) * (0.5 - 0.05 * float(i)); } c = mix(c, show(wash), min(0.85, r)); float veil = 1.0 - exp(-min(zz, 120.0) * 0.0035 * rain); c = mix(c, show(wash * 0.5), veil); }
      if (glare > 0.0) c = 1.0 - (1.0 - c) * (1.0 - show(glare * texture2D(tGlare, vUv).rgb));
      // The eye under water: a few metres of murk, lighter towards the surface, with shafts of light swaying down from it.
      if (murk > 0.0) {
        vec3 rv = vec3((vUv * 2.0 - 1.0) * proj, -1.0), rd = normalize(mat3(toWorld) * rv); float d = far01(vUv) > 0.99999 ? 1e4 : zAt(vUv) * length(rv), up = 0.5 + 0.5 * rd.y, an = atan(rd.z, rd.x), shaft = (0.5 + 0.5 * sin(an * 19.0 + time * 0.6)) * (0.5 + 0.5 * sin(an * 31.0 - time * 0.9 + 1.7));
        vec3 m = murkCol * (0.35 + 1.15 * up * up + 0.5 * shaft * smoothstep(0.45, 1.0, up)); c = mix(m, c * (0.35 + murkCol), exp(-d * murk));
      }
      gl_FragColor = vec4(c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0, 1.0); }`, { tDepth: null, clip: new THREE.Vector2(), tIn: null, tGlare: null, tVol: null, page: new THREE.Color(), hp: new THREE.Vector2(), glare: 0, vol: 0, eyeAt: new THREE.Vector3(), fall: new THREE.Vector3(0, -8, 0), wash: new THREE.Color(), toWorld: new THREE.Matrix4(), proj: new THREE.Vector2(), rain: 0, time: 0, tall: 0.5, murk: 0, murkCol: new THREE.Color() });

  // the same way back as UNPRINT, for colours set from here (linear in, linear out)
  function unprint(c: THREE_NS.Color): number[] {
    const m = (v: number[], k: number[]) => [0, 1, 2].map((i) => k[3 * i] * v[0] + k[3 * i + 1] * v[1] + k[3 * i + 2] * v[2]), y = m([c.r, c.g, c.b].map((v) => Math.min(0.967, v)), [0.643038, 0.311187, 0.045775, 0.059269, 0.931436, 0.009295, 0.005962, 0.063929, 0.930118]);
    const x = y.map((q) => { q = Math.min(0.985, Math.max(0, q)); const a = 0.983729 * q - 1, b = 0.432951 * q - 0.0245786, k = 0.238081 * q + 0.000090537; return (-b - Math.sqrt(Math.max(0, b * b - 4 * a * k))) / (2 * a); }); return m(x, [1.764741, -0.675778, -0.088963, -0.147028, 1.160252, -0.013224, -0.036337, -0.162437, 1.198773]).map((v) => Math.max(0, v) * 0.6 / renderer.toneMappingExposure);
  }
  const bg = new THREE.Color(), fg = new THREE.Color(), cc = new THREE.Color(), V = new THREE.Vector2();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const U = (m: THREE_NS.ShaderMaterial) => m.uniforms as Record<string, { value: any }>;
  return {
    set(o) { if (o.samples !== undefined && o.samples !== opt.samples) now.set(-1, -1); Object.assign(opt, o); }, unprint, shaders: { volumes: volMat, crevices: aoMat, print: printMat }, noise() { fetchNoise(); return noise; },
    render(scene, camera, air, murk) {
      fit(); const w = size.x, h = size.y, back = scene.background as THREE_NS.Color | null, fog = scene.fog as THREE_NS.Fog | null, auto = renderer.info.autoReset, clear = renderer.getClearAlpha(), page = !!back?.isColor;
      if (page) { bg.copy(back!); scene.background = null; } if (fog) { fg.copy(fog.color); const x = unprint(fog.color); fog.color.setRGB(x[0], x[1], x[2]); } SCREEN.hdr.value = 1; SCREEN.expose.value = renderer.toneMappingExposure;
      renderer.getClearColor(cc); renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(main); renderer.render(scene, camera); renderer.setClearColor(cc, clear); if (page) scene.background = back; if (fog) fog.color.copy(fg); SCREEN.hdr.value = 0; renderer.info.autoReset = false;
      const depth = main!.depthTexture, tan = Math.tan(camera.fov * Math.PI / 360) / camera.zoom, prj = V.set(tan * camera.aspect, tan);
      if (opt.ao > 0) { const u = U(aoMat); u.tDepth.value = depth; u.clip.value.set(camera.near, camera.far); u.px.value.set(1 / w, 1 / h); u.proj.value.copy(prj); run(aoMat, half[0]); const s = U(softMat); s.tIn.value = half[0].texture; s.way.value.set(2 / w, 0); run(softMat, half[1]); s.tIn.value = half[1].texture; s.way.value.set(0, 2 / h); run(softMat, half[0]); }
      const vol = !!air && !!noise && (!!air.twister || !!air.mist); if (air && !noise && (air.twister || air.mist || air.wet)) fetchNoise();
      if (vol && air) {
        const u = U(volMat), t = air.twister; u.tDepth.value = depth; u.clip.value.set(camera.near, camera.far); u.tNoise.value = noise; u.toWorld.value.copy(camera.matrixWorld); u.eyeAt.value.copy(camera.position); u.sunDir.value.copy(air.sun); u.sunCol.value.copy(air.sunCol); u.skyCol.value.copy(air.sky); u.gndCol.value.copy(air.ground); u.farCol.value.copy(air.far); u.proj.value.copy(prj); u.time.value = air.time; u.floorY.value = air.floor; u.steps.value = opt.steps; u.reach.value = air.reach;
        if (t) { u.tw.value.set(t.x, t.z, t.rc, t.top); u.ts.value.set(t.spin, t.rise, t.on, Math.min(1, Math.max(0, (t.rc - 2) / 9))); u.tl.value.set(t.dir[0], t.dir[1], -0.16 * t.top); } else u.ts.value.set(0, 0, 0, 0);
        const m = air.mist; u.mistOn.value = (m ? 1 : 0); if (m) { u.tMist.value = m.tex; u.mistMin.value.set(...m.min); u.mistSize.value.set(...m.size); u.drift.value.set(...m.drift); } run(volMat, half[2]);
      }
      const l = U(laidMat); l.tDepth.value = depth; l.clip.value.set(camera.near, camera.far); l.tMain.value = main!.texture; l.tAo.value = half[0].texture; l.hp.value.set(1 / half[0].width, 1 / half[0].height); l.ao.value = opt.ao; const wet = air && noise ? air.wet : 0; l.wet.value = wet; if (wet && air) { l.tNoise.value = noise; l.toWorld.value.copy(camera.matrixWorld); l.eyeAt.value.setFromMatrixPosition(camera.matrixWorld); l.up.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse); l.skyCol.value.copy(air.far); l.proj.value.copy(prj); l.rain.value = air.rain; l.floorY.value = air.floor; l.time.value = air.time; } run(laidMat, full);
      if (opt.glare > 0) { const d = U(downMat), up = U(upMat); let from: THREE_NS.WebGLRenderTarget = full!; chain.forEach((t, i) => { d.tIn.value = from.texture; d.px.value.set(1 / from.width, 1 / from.height); d.first.value = (i ? 0 : 1); d.tVol.value = half[2].texture; d.vol.value = (vol ? 1 : 0); run(downMat, t); from = t; }); renderer.autoClear = false; for (let i = chain.length - 1; i > 0; i--) { up.tIn.value = chain[i].texture; up.px.value.set(1 / chain[i].width, 1 / chain[i].height); run(upMat, chain[i - 1]); } renderer.autoClear = true; }
      const p = U(printMat); p.tDepth.value = depth; p.clip.value.set(camera.near, camera.far); p.tIn.value = full!.texture; p.tGlare.value = chain[0].texture; p.tVol.value = half[2].texture; p.hp.value.set(1 / half[2].width, 1 / half[2].height); p.vol.value = (vol ? 1 : 0); p.murk.value = murk?.thick ?? 0; if (murk) { p.murkCol.value.setHex(murk.col, THREE.LinearSRGBColorSpace); p.toWorld.value.copy(camera.matrixWorld); p.proj.value.copy(prj); p.time.value = performance.now() / 1000; } p.rain.value = air && !murk ? air.rain : 0; if (air && !murk && air.rain > 0.01) { p.toWorld.value.copy(camera.matrixWorld); p.eyeAt.value.setFromMatrixPosition(camera.matrixWorld); p.fall.value.copy(air.fall); p.wash.value.copy(air.wash); p.proj.value.copy(prj); p.time.value = air.time; p.tall.value = tan; } p.page.value.copy(page ? bg : cc.setRGB(0, 0, 0)); p.glare.value = (opt.glare * 0.16); run(printMat, null); renderer.info.autoReset = auto;
    },
    dispose() { free(); noise?.dispose(); for (const m of [aoMat, softMat, volMat, laidMat, downMat, upMat, printMat]) m.dispose(); quad.geometry.dispose(); },
  };
}
