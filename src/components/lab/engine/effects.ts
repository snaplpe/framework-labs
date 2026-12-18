// What a simulated disaster looks like: rain, lightning, dust on the wind, a tornado's funnel, flood water, flames, smoke, and the
// light going out of the sky. Nothing here changes the physics; it reads the running hazard (hazards.ts) and the parts.
import type * as THREE_NS from 'three';
import type { Part, Sim, SimEvent } from './sim';
import type { HazardRun } from './hazards';

type T3 = typeof THREE_NS;
type Vec3 = [number, number, number];
interface Env { scene: THREE_NS.Scene; camera: THREE_NS.PerspectiveCamera; sun: THREE_NS.DirectionalLight; hemi: THREE_NS.HemisphereLight; base(): THREE_NS.Color; target(): THREE_NS.Vector3; floorY: number }

// what the sky and the light do: [sky colour, how far towards it, sunlight left, fog distance]
const MOOD: Record<string, [number, number, number, number]> = {
  earthquake: [0xb9b2a4, 0.25, 0.9, 400], wind: [0x9aa3ad, 0.7, 0.62, 300], storm: [0x4b5560, 0.92, 0.25, 190], tornado: [0x4a534d, 0.94, 0.24, 170],
  flood: [0x8a9299, 0.8, 0.5, 300], fire: [0x2a2320, 0.86, 0.2, 260], wildfire: [0x6a4026, 0.9, 0.3, 120],
};

export function createEffects(THREE: T3, env: Env) {
  const { scene, camera, sun, hemi } = env;
  const sun0 = sun.intensity, hemi0 = hemi.intensity, envI0 = () => scene.environmentIntensity;
  let envBase = envI0(), mood = 0, moodKey = 'wind', clock = 0;
  const fog = new THREE.Fog(0xffffff, 300, 900); scene.fog = fog;
  const sky = new THREE.Color(), tmp = new THREE.Color();

  // ---------- soft round particles, simulated here and drawn as points ----------
  const POINT_VS = `attribute float size; attribute vec4 tint; varying vec4 vTint; uniform float scale;
    void main() { vTint = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * scale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`;
  const POINT_FS = `varying vec4 vTint; void main() { float r = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.08, r); gl_FragColor = vec4(vTint.rgb, vTint.a * a * a); }`;
  interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; s0: number; s1: number; c0: number[]; c1: number[]; a: number; lift: number; wind: number }
  function cloud(max: number, additive: boolean, order: number) {
    const pos = new Float32Array(max * 3), size = new Float32Array(max), tint = new Float32Array(max * 4), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tint', new THREE.BufferAttribute(tint, 4).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({ vertexShader: POINT_VS, fragmentShader: POINT_FS, uniforms: { scale: { value: 600 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const mesh = new THREE.Points(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = order; scene.add(mesh);
    const live: P[] = [];
    return {
      mesh, live, mat,
      add(p: P) { if (live.length < max) live.push(p); },
      step(dt: number, air: ((p: Vec3) => Vec3) | null) {
        let n = 0;
        for (let i = 0; i < live.length; i++) {
          const p = live[i]; p.age += dt; if (p.age >= p.life) continue;
          if (air && p.wind) { const w = air([p.x, p.y, p.z]), k = 1 - Math.exp(-p.wind * dt); p.vx += (w[0] - p.vx) * k; p.vy += (w[1] - p.vy) * k * 0.6; p.vz += (w[2] - p.vz) * k; }
          p.vy += p.lift * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          if (p.y < env.floorY + 0.02) { p.y = env.floorY + 0.02; p.vy = Math.abs(p.vy) * 0.2; }
          const t = p.age / p.life, fade = Math.min(1, t * 8) * (1 - t) * (1 - t * 0.3);
          pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z; size[n] = p.s0 + (p.s1 - p.s0) * t;
          tint[n * 4] = p.c0[0] + (p.c1[0] - p.c0[0]) * t; tint[n * 4 + 1] = p.c0[1] + (p.c1[1] - p.c0[1]) * t; tint[n * 4 + 2] = p.c0[2] + (p.c1[2] - p.c0[2]) * t; tint[n * 4 + 3] = p.a * fade;
          live[n++] = p;
        }
        live.length = n; geo.setDrawRange(0, n);
        geo.attributes.position.needsUpdate = geo.attributes.size.needsUpdate = geo.attributes.tint.needsUpdate = true;
      },
    };
  }
  const haze = cloud(7000, false, 5), glow = cloud(7000, true, 6);
  const R = Math.random, rr = (a: number, b: number) => a + (b - a) * R();
  const puff = (x: number, y: number, z: number, o: Partial<P>): P => ({ x, y, z, vx: 0, vy: 0, vz: 0, age: 0, life: 1, s0: 0.3, s1: 1, c0: [0.5, 0.5, 0.5], c1: [0.5, 0.5, 0.5], a: 0.4, lift: 0, wind: 0, ...o });
  const DUST = [0.62, 0.57, 0.5], SMOKE = [0.09, 0.085, 0.08], SMOKE2 = [0.3, 0.29, 0.28];
  function dust(p: Vec3, n: number, spread = 0.4, col = DUST) {
    for (let i = 0; i < n; i++) haze.add(puff(p[0] + rr(-spread, spread), p[1] + rr(0, spread), p[2] + rr(-spread, spread), { vx: rr(-0.8, 0.8), vy: rr(0.1, 0.9), vz: rr(-0.8, 0.8), life: rr(1.2, 2.6), s0: rr(0.25, 0.5), s1: rr(1.0, 2.0), c0: col, c1: col, a: 0.3, lift: -0.25, wind: 0.8 }));
  }

  // ---------- rain ----------
  const RAIN_N = 3800, rainGeo = new THREE.BufferGeometry();
  { const a = new Float32Array(RAIN_N * 6), e = new Float32Array(RAIN_N * 2);
    for (let i = 0; i < RAIN_N; i++) { const x = R(), y = R(), z = R(); a.set([x, y, z, x, y, z], i * 6); e[i * 2] = 0; e[i * 2 + 1] = 1; }
    rainGeo.setAttribute('position', new THREE.BufferAttribute(a, 3)); rainGeo.setAttribute('tip', new THREE.BufferAttribute(e, 1)); }
  const rainMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, mid: { value: new THREE.Vector3() }, box: { value: new THREE.Vector3(34, 20, 34) }, vel: { value: new THREE.Vector3(0, -11, 0) }, amount: { value: 0 }, floorY: { value: env.floorY } },
    vertexShader: `attribute float tip; uniform float t; uniform vec3 mid; uniform vec3 box; uniform vec3 vel; uniform float floorY; varying float vA;
      void main() { vec3 p = position * box + vel * (t + position.x * 7.0); p = mod(p, box) - box * 0.5; p.y += box.y * 0.5 - 1.0; p += mid; p -= normalize(vel) * tip * 0.55; vA = (1.0 - tip * 0.7) * step(floorY, p.y); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform float amount; varying float vA; void main() { gl_FragColor = vec4(0.86, 0.9, 0.95, 0.5 * amount * vA); }` });
  const rain = new THREE.LineSegments(rainGeo, rainMat); rain.frustumCulled = false; rain.renderOrder = 7; rain.visible = false; scene.add(rain);

  // ---------- lightning ----------
  const boltGeo = new THREE.BufferGeometry(); boltGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 3), 3));
  const bolt = new THREE.Line(boltGeo, new THREE.LineBasicMaterial({ color: 0xeaf2ff, transparent: true, opacity: 0.95 })); bolt.frustumCulled = false; bolt.visible = false; scene.add(bolt);
  let nextFlash = 3, flash = 0;

  // ---------- flood water ----------
  const waterMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { t: { value: 0 }, floorY: { value: env.floorY }, depth: { value: 0 }, dir: { value: new THREE.Vector2(1, 0) }, mid: { value: new THREE.Vector2() }, front: { value: 0 }, ramp: { value: 0 }, speed: { value: 0 },
      sky: { value: new THREE.Color(0x8a9299) }, sunDir: { value: new THREE.Vector3(0.45, 0.8, 0.38).normalize() } },
    vertexShader: `uniform float t, floorY, depth, front, ramp, speed; uniform vec2 dir, mid; varying vec3 vW, vN; varying float vD, vF;
      // four trains of waves: [along the flow, across it, speed, height]
      vec3 wave(vec2 q, vec4 k, float amp) { float ph = q.x * k.x + q.y * k.y - t * k.z; return vec3(amp * k.w * sin(ph), amp * k.w * k.x * cos(ph), amp * k.w * k.y * cos(ph)); }
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vec2 q = vec2(dot(w.xz - mid, dir), dot(w.xz - mid, vec2(-dir.y, dir.x)));
        float behind = front - q.x, f = ramp > 0.0 ? smoothstep(0.0, ramp, behind) : 1.0, d = depth * f;
        float amp = (0.010 + 0.011 * speed) * min(1.0, d * 3.0), sp = 1.0 + speed;
        vec3 a = wave(q, vec4(1.3, 0.2, 1.4 * sp, 1.0), amp) + wave(q, vec4(2.9, 1.1, 2.3 * sp, 0.55), amp) + wave(q, vec4(0.4, 2.3, 1.7, 0.45), amp) + wave(q, vec4(5.3, -3.1, 3.9 * sp, 0.25), amp);
        float crest = ramp > 0.0 ? 0.28 * depth * exp(-behind * behind / (ramp * ramp * 0.18)) * step(0.0, behind) : 0.0;
        w.y = floorY + d + a.x + crest; vW = w.xyz; vD = d; vF = ramp > 0.0 ? behind / ramp : 9.0;
        vec2 slope = dir * a.y + vec2(-dir.y, dir.x) * a.z; vN = normalize(vec3(-slope.x, 1.0, -slope.y));
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 sky, sunDir; uniform vec2 dir; uniform float t, speed; varying vec3 vW, vN; varying float vD, vF;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { return 0.5 * noise(p) + 0.3 * noise(p * 2.1 + 7.0) + 0.2 * noise(p * 4.3 + 13.0); }
      void main() { if (vD < 0.006) discard;
        // fine ripples on top of the waves: the slope of two sheets of noise sliding past each other
        vec2 flow = dir * t * (0.35 + 0.5 * speed), p = vW.xz * 2.6; float e = 0.08;
        float h0 = fbm(p - flow * 2.6) + fbm(p * 1.7 + flow * 1.1), hx = fbm(p + vec2(e, 0.0) - flow * 2.6) + fbm((p + vec2(e, 0.0)) * 1.7 + flow * 1.1), hz = fbm(p + vec2(0.0, e) - flow * 2.6) + fbm((p + vec2(0.0, e)) * 1.7 + flow * 1.1);
        vec3 n = normalize(vN + vec3(h0 - hx, 0.0, h0 - hz) * (0.9 + 0.5 * speed));
        vec3 v = normalize(cameraPosition - vW); float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        // flood water is opaque with silt: brown where it is shallow, darker where it is deep, streaked along the current
        vec3 body = mix(vec3(0.46, 0.38, 0.26), vec3(0.27, 0.23, 0.16), smoothstep(0.0, 1.8, vD));
        body *= 0.9 + 0.2 * fbm(vec2(dot(vW.xz, dir) * 0.25 - t * 0.3 * speed, dot(vW.xz, vec2(-dir.y, dir.x)) * 1.1));
        body *= 0.55 + 0.45 * max(dot(n, sunDir), 0.0);
        vec3 col = mix(body, sky * 1.05, clamp(fres, 0.0, 0.75));
        col += pow(max(dot(reflect(-sunDir, n), v), 0.0), 90.0) * 0.6;
        float streak = smoothstep(0.66, 0.9, fbm(vec2(dot(vW.xz, dir) * 0.5 - t * speed * 0.5, dot(vW.xz, vec2(-dir.y, dir.x)) * 2.4)));
        float foam = smoothstep(0.8, 0.0, vF) * 0.9 + smoothstep(0.06, 0.0, vD) * 0.5 + min(0.5, speed * 0.09) * streak;
        col = mix(col, vec3(0.83, 0.80, 0.72), clamp(foam, 0.0, 0.85));
        gl_FragColor = vec4(col, mix(0.72, 0.96, smoothstep(0.0, 0.9, vD))); }` });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(110, 110, 150, 150).rotateX(-Math.PI / 2), waterMat); water.frustumCulled = false; water.renderOrder = 3; water.visible = false; scene.add(water);

  // ---------- tornado ----------
  const funnelMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, dark: { value: new THREE.Color(0x35393a) } },
    vertexShader: `uniform float t; varying vec2 vUv; varying float vH; void main() { vUv = uv; vH = position.y; vec3 p = position; float sway = 0.035 * p.y; p.x += sway * sin(t * 0.7 + p.y * 0.12); p.z += sway * cos(t * 0.53 + p.y * 0.1); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform float t; uniform vec3 dark; varying vec2 vUv; varying float vH;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() { float u = vUv.x * 9.0 - t * 2.2 + vH * 0.25; float n = 0.6 * noise(vec2(u, vH * 0.35 - t * 0.8)) + 0.4 * noise(vec2(u * 2.3, vH * 0.9 - t * 1.7));
        float a = (0.22 + 0.5 * n * n) * smoothstep(0.0, 3.0, vH) * smoothstep(46.0, 30.0, vH); gl_FragColor = vec4(dark * (0.7 + 0.6 * n), a); }` });
  const funnel = new THREE.Mesh(new THREE.BufferGeometry(), funnelMat); funnel.frustumCulled = false; funnel.renderOrder = 4; funnel.visible = false; scene.add(funnel);
  let funnelRc = 0;
  const shape = (h: number, rc: number) => rc * (0.34 + 0.012 * h + 0.0009 * h * h);

  // ---------- fire ----------
  const lamp = new THREE.PointLight(0xff7a2a, 0, 40, 1.6); scene.add(lamp);
  const corners = (o: Part, top: boolean): Vec3 => {
    const q = o.body.rotation(), t = o.body.translation(), h = o.half, l: Vec3 = [rr(-h[0], h[0]), rr(-h[1], h[1]), rr(-h[2], h[2])];
    if (top) { const i = Math.floor(R() * 3); l[i] = (R() < 0.5 ? -1 : 1) * h[i]; }
    const x = l[0] + o.off[0], y = l[1] + o.off[1], z = l[2] + o.off[2], tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
    return [t.x + x + q.w * tx + q.y * tz - q.z * ty, t.y + y + q.w * ty + q.z * tx - q.x * tz, t.z + z + q.w * tz + q.x * ty - q.y * tx];
  };
  // A flame is many faint, overlapping, short-lived puffs of light rising off the fuel: where they pile up it is yellow-white, at
  // the edges and the tips it is red.
  function flame(p: Vec3, big: number) {
    glow.add(puff(p[0], p[1], p[2], { vx: rr(-0.35, 0.35), vy: rr(1.3, 3.2) * big, vz: rr(-0.35, 0.35), life: rr(0.4, 1.0), s0: rr(0.5, 1.0) * big, s1: 0.12 * big, c0: [1.0, 0.46, 0.1], c1: [0.7, 0.06, 0.0], a: 0.17, lift: 2.4, wind: 0.6 }));
  }
  function smoke(p: Vec3, big: number, col = SMOKE) {
    haze.add(puff(p[0], p[1] + 0.5, p[2], { vx: rr(-0.4, 0.4), vy: rr(1.6, 2.8), vz: rr(-0.4, 0.4), life: rr(3.5, 6.5), s0: rr(0.5, 0.8) * big, s1: rr(3, 5.5) * big, c0: col, c1: SMOKE2, a: 0.3, lift: 0.5, wind: 0.5 }));
  }

  let quakeV = 0;
  const prevG: Vec3 = [0, 0, 0];
  // so many a second, whatever the frame rate
  const owed: Record<string, number> = {};
  let step = 0;
  const due = (key: string, perSecond: number) => { const v = (owed[key] ?? 0) + perSecond * step, n = Math.floor(v); owed[key] = v - n; return n; };
  function update(run: HazardRun | null, sim: Sim, dt: number) {
    clock += dt; step = dt;
    const key = run ? (run.kind === 'fire' && run.flames ? 'wildfire' : run.kind) : moodKey; if (run) moodKey = key;
    mood += ((run && !run.done ? 1 : 0) - mood) * (1 - Math.exp(-dt / 1.6));
    const [col, amt, light, far] = MOOD[key], m = mood * amt;
    sky.copy(env.base()).lerp(tmp.setHex(col), m); (scene.background as THREE_NS.Color).copy(sky);
    fog.color.copy(sky); fog.near = 300 + (far * 0.25 - 300) * m; fog.far = 900 + (far - 900) * m;
    if (mood < 0.005) envBase = scene.environmentIntensity; else scene.environmentIntensity = envBase * (1 - 0.6 * m);
    sun.intensity = sun0 * (1 - (1 - light) * mood) + flash * 14; hemi.intensity = hemi0 * (1 - 0.4 * m) + flash * 2.5;
    const air = run?.air ?? null, c = env.target();

    // events anywhere: something broke, so there is dust
    for (const ev of sim.events) {                           // the view empties this list every frame, after us
      const e = ev as SimEvent & { point?: Vec3 };
      if (!e.point) continue;
      if (e.type === 'fracture' || e.type === 'unlink' || e.type === 'crush') dust(e.point, e.type === 'unlink' ? 3 : 9);
      if (e.type === 'shatter') dust(e.point, 6, 0.5, [0.8, 0.86, 0.9]);
      if (e.type === 'burnt') { for (let k = 0; k < 10; k++) smoke(e.point, 0.8); for (let k = 0; k < 8; k++) glow.add(puff(e.point[0], e.point[1], e.point[2], { vx: rr(-1.5, 1.5), vy: rr(1, 4), vz: rr(-1.5, 1.5), life: rr(0.8, 1.8), s0: 0.09, s1: 0.03, c0: [1, 0.6, 0.2], c1: [0.8, 0.15, 0.02], a: 0.9, lift: -2, wind: 0.3 })); }
      if (e.type === 'blast') { for (let k = 0; k < 60; k++) glow.add(puff(e.point[0], e.point[1], e.point[2], { vx: rr(-7, 7), vy: rr(-1, 9), vz: rr(-7, 7), life: rr(0.3, 0.9), s0: rr(1, 2.4), s1: 0.3, c0: [1, 0.85, 0.5], c1: [0.9, 0.2, 0.03], a: 0.7, lift: 2 })); for (let k = 0; k < 30; k++) smoke(e.point, 1.6); flash = Math.max(flash, 0.6); }
    }

    // ---- earthquake: dust shaken out of the ground and off whatever is rocking
    if (run?.kind === 'earthquake') {
      const v = Math.hypot(run.ground[0] - prevG[0], run.ground[2] - prevG[2]) / Math.max(dt, 1e-3); quakeV += (v - quakeV) * 0.2;
      const n = due('quake', Math.min(500, quakeV * 900));
      for (let i = 0; i < n && sim.objects.length; i++) {
        const o = sim.objects[Math.floor(R() * sim.objects.length)], p = corners(o, true);
        if (p[1] - env.floorY < 0.7 || R() < 0.15) dust([p[0], Math.max(p[1] - 0.1, env.floorY), p[2]], 1, 0.25);
        else if (R() < 0.3) dust([c.x + rr(-14, 14), env.floorY, c.z + rr(-10, 10)], 1, 0.6);          // and off the ground itself
      }
    }
    if (run) { prevG[0] = run.ground[0]; prevG[1] = run.ground[1]; prevG[2] = run.ground[2]; }

    // ---- wind: rain and grit on it
    const raining = run && !run.done ? run.rain : 0;
    rainMat.uniforms.amount.value += (raining - rainMat.uniforms.amount.value) * (1 - Math.exp(-dt / 1.2));
    rain.visible = rainMat.uniforms.amount.value > 0.01;
    if (rain.visible) { const w = air ? air([c.x, env.floorY + 6, c.z]) : [0, 0, 0]; rainMat.uniforms.t.value = clock; rainMat.uniforms.mid.value.set(c.x, env.floorY, c.z); rainMat.uniforms.vel.value.set(w[0] * 0.55, -11 - Math.abs(w[1]), w[2] * 0.55); }
    if (air && run && !run.done && run.kind !== 'tornado') {
      const w = air([c.x, env.floorY + 3, c.z]), sp = Math.hypot(w[0], w[2]), n = due('grit', Math.min(900, sp * 14));
      for (let i = 0; i < n; i++) {
        const up = -18 - R() * 6, across = rr(-22, 22), x = c.x + (w[0] / (sp || 1)) * up - (w[2] / (sp || 1)) * across, z = c.z + (w[2] / (sp || 1)) * up + (w[0] / (sp || 1)) * across;
        haze.add(puff(x, env.floorY + rr(0.05, 4) * R(), z, { vx: w[0], vz: w[2], life: Math.min(6, 46 / (sp + 1)), s0: rr(0.08, 0.22), s1: rr(0.08, 0.22), c0: [0.5, 0.47, 0.4], c1: [0.5, 0.47, 0.4], a: 0.7, wind: 3 }));
        if (R() < 0.16) haze.add(puff(x, env.floorY + rr(0.2, 2.5), z, { vx: w[0], vz: w[2], life: Math.min(6, 46 / (sp + 1)), s0: rr(1.5, 3), s1: rr(3, 5), c0: DUST, c1: DUST, a: Math.min(0.3, 0.06 + sp * 0.003), wind: 2 }));
      }
    }
    // ---- storm: lightning
    flash *= Math.exp(-dt / 0.09); bolt.visible = flash > 0.25;
    if (run?.kind === 'storm' && !run.done && (nextFlash -= dt) < 0) {
      nextFlash = rr(2.5, 8); flash = 1;
      const a = boltGeo.attributes.position as THREE_NS.BufferAttribute, x0 = c.x + rr(-30, 30), z0 = c.z + rr(-34, -8); let x = x0, z = z0;
      for (let i = 0; i < 40; i++) { const y = 42 - i * (42 - env.floorY) / 39; a.setXYZ(i, x, y, z); x += rr(-1.4, 1.4); z += rr(-1.0, 1.0); }
      a.needsUpdate = true;
    }
    // ---- tornado: the funnel, and what it has picked up
    const vx = run && !run.done ? run.vortex : null; funnel.visible = !!vx;
    if (vx && air) {
      if (funnelRc !== vx.rc) { funnelRc = vx.rc; const pts: THREE_NS.Vector2[] = []; for (let h = 0; h <= 46; h += 2) pts.push(new THREE.Vector2(shape(h, vx.rc) * 0.8, h)); funnel.geometry.dispose(); funnel.geometry = new THREE.LatheGeometry(pts, 40); }
      funnel.position.set(vx.x, env.floorY, vx.z); funnel.rotation.y = -clock * 2.4; funnelMat.uniforms.t.value = clock; funnelMat.uniforms.dark.value.copy(sky).multiplyScalar(0.42);
      for (let i = due('funnel', 1500); i > 0; i--) {         // condensation and dirt, carried round by the wind itself
        const h = R() * R() * 40, r = shape(h, vx.rc) * rr(0.75, 1.25), a = R() * 6.283, low = h < 5, g = rr(0.2, 0.34);
        haze.add(puff(vx.x + Math.cos(a) * r, env.floorY + h + 0.2, vx.z + Math.sin(a) * r, { life: rr(1.6, 3), s0: rr(2, 3.6) * (1 + h * 0.05), s1: rr(3.5, 6) * (1 + h * 0.05), c0: low ? [0.4, 0.34, 0.27] : [g, g, g * 1.03], c1: low ? [0.45, 0.4, 0.33] : [g, g, g], a: low ? 0.34 : 0.3, wind: 6 }));
      }
      for (let i = due('debris', 500); i > 0; i--) { const a = R() * 6.283, r = vx.rc * rr(0.8, 2.6); haze.add(puff(vx.x + Math.cos(a) * r, env.floorY + 0.15, vx.z + Math.sin(a) * r, { life: rr(1.5, 3), s0: rr(0.08, 0.3), s1: rr(0.08, 0.3), c0: [0.3, 0.26, 0.2], c1: [0.3, 0.26, 0.2], a: 0.8, wind: 4 })); }
    }
    // ---- flood
    const wt = run && !run.done ? run.water : null; water.visible = !!wt || waterMat.uniforms.depth.value > 0.01;
    if (wt) {
      const u = waterMat.uniforms; u.t.value = clock; u.depth.value = wt.depth * wt.rise; u.dir.value.set(wt.dir[0], wt.dir[2]); u.mid.value.set(c.x, c.z); u.speed.value = wt.speed; u.sky.value.copy(sky); u.sunDir.value.copy(sun.position).normalize();
      // the front is measured from the centre the hazard was given; the mesh follows the camera target
      u.ramp.value = wt.ramp; u.front.value = wt.front == null ? 1e6 : wt.front - ((c.x - hzMid[0]) * wt.dir[0] + (c.z - hzMid[2]) * wt.dir[2]);
      water.position.set(c.x, 0, c.z);
      if (wt.front != null && wt.ramp > 0) for (let i = due('spray', 700); i > 0; i--) {                     // spray off the face of the bore
        const across = rr(-30, 30), x = hzMid[0] + wt.dir[0] * (wt.front - rr(0, 1.5)) - wt.dir[2] * across, z = hzMid[2] + wt.dir[2] * (wt.front - rr(0, 1.5)) + wt.dir[0] * across;
        haze.add(puff(x, env.floorY + wt.depth * rr(0.2, 1.1), z, { vx: wt.dir[0] * wt.speed * 1.1, vy: rr(0.5, 2.5), vz: wt.dir[2] * wt.speed * 1.1, life: rr(0.5, 1.1), s0: rr(0.3, 0.7), s1: rr(0.9, 1.6), c0: [0.9, 0.89, 0.85], c1: [0.9, 0.89, 0.85], a: 0.35, lift: -5 }));
      }
    } else if (water.visible) waterMat.uniforms.depth.value *= Math.exp(-dt / 2.5);
    // ---- fire
    let hot = 0, fx = 0, fy = 0, fz = 0;
    if (run?.kind === 'fire' && !run.done) {
      const lit = sim.objects.filter((o) => o.fire?.burning), budget = lit.length ? due('flame', Math.min(5200, 300 + lit.length * 150)) : 0;
      for (let i = 0; i < budget && lit.length; i++) {
        const o = lit[Math.floor(R() * lit.length)], p = corners(o, true), big = Math.min(1.6, 0.6 + Math.max(o.half[0], o.half[1], o.half[2]) * 0.5);
        flame(p, big); if (R() < 0.05) smoke(p, big); if (R() < 0.012) glow.add(puff(p[0], p[1], p[2], { vx: rr(-1, 1), vy: rr(2, 5), vz: rr(-1, 1), life: rr(1, 2.4), s0: 0.07, s1: 0.03, c0: [1, 0.7, 0.3], c1: [1, 0.3, 0.05], a: 1, lift: 0.5, wind: 1 }));
        hot++; fx += p[0]; fy += p[1]; fz += p[2];
      }
      const smoulder = sim.objects.filter((o) => o.fire && !o.fire.burning && o.fire.T > 250);
      for (let i = smoulder.length ? due('smoulder', Math.min(40, smoulder.length * 4)) : 0; i > 0; i--) smoke(corners(smoulder[Math.floor(R() * smoulder.length)], true), 0.5, SMOKE2);
      if (run.flames) for (let i = due('front', 2600); i > 0; i--) {                                           // the front itself: a line of flame and the smoke behind it
        const across = rr(-32, 32), back = R() * R() * 4, x = hzMid[0] + run.flames.dir[0] * (run.flames.s - back) - run.flames.dir[2] * across, z = hzMid[2] + run.flames.dir[2] * (run.flames.s - back) + run.flames.dir[0] * across;
        flame([x, env.floorY + rr(0, 1.2), z], rr(1.4, 2.6)); if (R() < 0.07) smoke([x, env.floorY + 2, z], 2.4);
        hot++; fx += x; fy += env.floorY + 1; fz += z;
      }
    }
    lamp.intensity += ((hot ? Math.min(46, 10 + Math.sqrt(hot) * 5) * (0.85 + 0.3 * R()) : 0) - lamp.intensity) * 0.25;
    if (hot) lamp.position.set(fx / hot, fy / hot + 1.2, fz / hot);

    haze.mat.uniforms.scale.value = glow.mat.uniforms.scale.value = 0.5 * window.innerHeight / Math.tan(camera.fov * Math.PI / 360);
    haze.step(dt, air); glow.step(dt, air);
  }
  let hzMid: Vec3 = [0, 0, 0];
  return {
    update,
    begin(mid: Vec3) { hzMid = mid; nextFlash = 2.5; },
    dispose() { for (const o of [haze.mesh, glow.mesh, rain, bolt, water, funnel]) { scene.remove(o); o.geometry.dispose(); (o.material as THREE_NS.Material).dispose(); } scene.remove(lamp); scene.fog = null; },
  };
}
