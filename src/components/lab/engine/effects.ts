// What a simulated disaster looks like: flames, smoke and glow, the light going out of the sky, and where dust comes from. The weather itself is in weather.ts, the air that
// carries the dust in dust.ts, water in torrent.ts. Nothing here changes the physics; it reads the running hazard (hazards.ts) and the parts.
import type * as THREE_NS from 'three';
import type { Part, Sim, SimEvent } from './sim';
import type { HazardRun } from './hazards';
import { createDust, type Hue } from './dust';
import { createWeather } from './weather';
import { SCREEN, UNPRINT, type Air, type Glow, type Post } from './post';

type T3 = typeof THREE_NS;
type Vec3 = [number, number, number];
/** How wide the eye is open. In the lab it always is as wide; at night in one of the places thirty times wider, and what is given in the lab's own light would blind. `scale` keeps weather from doing so, `lab` makes a light look as
 *  strong as it does in the lab, `dark` is how much of a night it is (0..1). */
export interface Eye { scale: number; lab: number; dark: number; dust?: Glow }      // dust: the light it hangs in, where that is not the lab's own
interface Env { scene: THREE_NS.Scene; camera: THREE_NS.PerspectiveCamera; sun: THREE_NS.DirectionalLight; hemi: THREE_NS.HemisphereLight; base(): THREE_NS.Color; target(): THREE_NS.Vector3; floorY: number; floor: THREE_NS.MeshStandardMaterial; renderer: THREE_NS.WebGLRenderer; post: Post; maps: string; drops: number; hueOf(mat: unknown): Hue; dusty(mat: unknown): number;
  flashed?(): void;                                          // there was lightning in the clouds
  open(): boolean;                                           // are we out in the open, under a sky of its own?
  eye(): Eye;
  lamps(): { sun: number; hemi: number; env: number }; mood(m: number, sunLeft: number, sky: THREE_NS.Color, far: number, flash: number, air: ((p: Vec3) => Vec3) | null, run: HazardRun | null): boolean }      // how bright the lights are when nothing is the matter; and whoever else has to know how dark it has become (true: it draws the haze itself)

// what the sky and the light do: [sky colour, how far towards it, sunlight left, fog distance]
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const MOOD: Record<string, [number, number, number, number]> = {
  earthquake: [0xb9b2a4, 0.25, 0.9, 400], wind: [0x9aa3ad, 0.7, 0.62, 300], storm: [0x4b5560, 0.92, 0.25, 190], tornado: [0x4a534d, 0.94, 0.24, 170],
  cars: [0xc9c4ba, 0.15, 1, 500], mystery: [0xbfdcf5, 0.6, 1.05, 500], mystery2: [0x1a2238, 0.9, 0.3, 320], landslide: [0x8f8674, 0.75, 0.6, 260],
  crane: [0xd9dde1, 0.10, 1, 700], flood: [0x8a9299, 0.8, 0.5, 300], fire: [0x2a2320, 0.86, 0.2, 260], wildfire: [0x6a4026, 0.9, 0.3, 120],
};

export function createEffects(THREE: T3, env: Env) {
  const { scene, camera, sun, hemi } = env;
  let mood = 0, moodKey = 'wind', clock = 0;
  const fog = new THREE.Fog(0xffffff, 300, 900); scene.fog = fog;
  const sky = new THREE.Color(), tmp = new THREE.Color();

  // ---------- soft round particles, simulated here and drawn as points ----------
  const POINT_VS = `attribute float size; attribute vec4 tint; varying vec4 vTint; uniform float scale;
    void main() { vTint = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * scale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`;
  const DEEP = { tDeep: { value: null as THREE_NS.Texture | null }, deep: { value: 0 } };
  const POINT_FS = `${UNPRINT} uniform highp sampler2D tDeep; uniform float deep, dim; varying vec4 vTint; void main() { if (deep > 0.5 && gl_FragCoord.z > texelFetch(tDeep, ivec2(gl_FragCoord.xy), 0).r) discard; float r = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.08, r); gl_FragColor = vec4(unprint(vTint.rgb * dim), vTint.a * a * a); }`;
  interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; s0: number; s1: number; c0: number[]; c1: number[]; a: number; lift: number; wind: number }
  function cloud(max: number, additive: boolean, order: number) {
    const pos = new Float32Array(max * 3), size = new Float32Array(max), tint = new Float32Array(max * 4), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tint', new THREE.BufferAttribute(tint, 4).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({ vertexShader: POINT_VS, fragmentShader: POINT_FS, uniforms: { scale: { value: 600 }, dim: { value: 1 }, ...SCREEN, ...DEEP }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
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
  const haze = cloud(7000, false, 5), glow = cloud(7000, true, 6), only = new THREE.Scene();
  const R = Math.random, rr = (a: number, b: number) => a + (b - a) * R();
  const puff = (x: number, y: number, z: number, o: Partial<P>): P => ({ x, y, z, vx: 0, vy: 0, vz: 0, age: 0, life: 1, s0: 0.3, s1: 1, c0: [0.5, 0.5, 0.5], c1: [0.5, 0.5, 0.5], a: 0.4, lift: 0, wind: 0, ...o });
  const SMOKE = [0.09, 0.085, 0.08], SMOKE2 = [0.3, 0.29, 0.28];
  let flash = 0, nextFlash = 2;
  const dust = createDust(THREE), weather = createWeather(THREE, { scene, camera, sun, floorY: env.floorY, floor: env.floor, base: env.maps, renderer: env.renderer, noise: () => env.post.noise(), unprint: env.post.unprint, most: env.drops }); let falling = new WeakMap<Part, number>(), air0: Air | null = null;
  // Where dust comes from: what breaks, by how much of it broke; what lands heavily; and anything loose lying on ground that shakes or that the wind goes over
  function raise(e: SimEvent, k: number, wetly: boolean, raining: boolean, slow = 1) {      // (k: how much of it; slow: how much of its speed, where it is of a while ago)
    if (e.type === 'smash' && e.area > 0) { const a = Math.min(1, 0.25 + 0.5 * e.area + 0.05 * e.hard) * env.dusty(e.mat) * (wetly ? 0.08 : raining ? 0.35 : 1); dust.puff(e.point, a * k, clamp(0.45 + 1.1 * Math.sqrt(e.area), 0.5, 1.8), env.hueOf(e.mat), [e.dir[0] * e.speed * 0.25 * slow, 0.4 * slow, e.dir[2] * e.speed * 0.25 * slow]); }
    else if (wetly) return; else if (e.type === 'crush') dust.puff(e.point, 0.8 * k, 1, env.hueOf(e.mat), [0, 0.5 * slow, 0]); else if (e.type === 'fracture' && !e.mat.ductile) dust.puff(e.point, 0.16 * k, 0.55, 2);
  }
  function kickUp(run: HazardRun | null, sim: Sim, dt: number, c: Vec3) {
    const wetly = !!run?.flow, raining = !!run && run.rain > 0.3;
    for (const e of sim.events) raise(e, 1, wetly, raining);
    if (!wetly) for (const o of sim.objects) {                 // (things that come down: how fast they were falling a moment ago against now)
      if (o.cl.asleep || o.cl.anchored || o.held) continue; const v = o.body.linvel(), was = falling.get(o) ?? 0, big = 4 * o.half[0] * o.half[2]; falling.set(o, v.y); if (was < -1.6 && v.y > 0.35 * was && o.mass > 6 && big > 0.05) dust.puff([o.wp[0], Math.max(env.floorY + 0.15, o.wp[1] - 0.5 * o.half[1]), o.wp[2]], Math.min(0.9, 0.012 * Math.abs(was) * Math.sqrt(o.mass)) * (raining ? 0.4 : 1) * (0.25 + 0.75 * env.dusty(o.mat)), clamp(0.6 * Math.sqrt(big) + 0.35, 0.5, 1.8), o.wp[1] - env.floorY < 0.8 && o.mass > 40 ? 0 : env.hueOf(o.mat));
    }
    if (run?.kind === 'earthquake' && !run.done) {
      const v = Math.hypot(run.ground[0] - prevG[0], run.ground[2] - prevG[2]) / Math.max(dt, 1e-3); quakeV += (v - quakeV) * 0.2;
      for (let i = due('quake', Math.min(60, quakeV * 90)); i > 0; i--) { const o = sim.objects.length && R() < 0.7 ? sim.objects[Math.floor(R() * sim.objects.length)] : null; if (o) dust.puff(corners(o, true), 0.10, 0.6, env.hueOf(o.mat)); else dust.puff([c[0] + rr(-13, 13), env.floorY + 0.1, c[2] + rr(-11, 11)], 0.07, 1.1, 0, [0, 0.3, 0]); }
    }
    if (run?.kind === 'wind' && !run.done && run.air) { const w = run.air([c[0], env.floorY + 3, c[2]]), sp = Math.hypot(w[0], w[2]); for (let i = due('grit', Math.min(40, sp * 0.7)); i > 0; i--) { const a = rr(-12, 12), b = rr(-13, 8); dust.puff([c[0] + w[0] / (sp || 1) * b - w[2] / (sp || 1) * a, env.floorY + 0.15, c[2] + w[2] / (sp || 1) * b + w[0] / (sp || 1) * a], Math.min(0.13, sp * 0.0022), rr(0.6, 1.3), 2, [0, 0.8, 0]); } }
    // a crane has let go: the platform drives the air out from under it as it lands, and the dust with it
    const cr = run?.crane; if (cr && cr.thud > 0) {
      const v = Math.min(24, cr.thud), at = cr.deck ?? { p: [c[0], env.floorY + 0.35, c[2]] as Vec3, q: { x: 0, y: 0, z: 0, w: 1 }, a: cr.frame.a, b: cr.frame.b }, round = 2 * (at.a + at.b) * 2, n = Math.min(90, Math.round(round / 0.55)); cr.thud = 0;
      for (let i = 0; i < n; i++) { let s = round * (i + R()) / n; const { a, b } = at; let x = 0, z = 0, ox = 0, oz = 0; if (s < 2 * a) { x = s - a; z = b; oz = 1; } else if ((s -= 2 * a) < 2 * b) { x = a; z = b - s; ox = 1; } else if ((s -= 2 * b) < 2 * a) { x = a - s; z = -b; oz = -1; } else { x = -a; z = s - 2 * a - b; ox = -1; }
        const cs = 1 - 2 * at.q.y * at.q.y, sn = 2 * at.q.w * at.q.y, turn2 = (p: number, q: number): [number, number] => [cs * p + sn * q, -sn * p + cs * q], [px, pz] = turn2(x + 0.3 * ox, z + 0.3 * oz), [vx, vz] = turn2(ox + 0.35 * rr(-1, 1), oz + 0.35 * rr(-1, 1)), go = v * rr(0.35, 0.75);
        dust.puff([at.p[0] + px, env.floorY + 0.2, at.p[2] + pz], Math.min(0.62, 0.05 + 0.032 * v) * rr(0.6, 1.2), rr(0.7, 1.2), env.open() ? 2 : 0, [vx * go, 0.05 * v * rr(0.5, 1.5), vz * go]); }
    }
    if (run) { prevG[0] = run.ground[0]; prevG[1] = run.ground[1]; prevG[2] = run.ground[2]; }
  }

  // ---------- (visitors) ----------
  const saucers: THREE_NS.Group[] = [];
  {
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x8d949c, metalness: 0.9, roughness: 0.28 }), domeMat = new THREE.MeshStandardMaterial({ color: 0x7fe9ff, emissive: 0x2bbbd6, emissiveIntensity: 1.2, transparent: true, opacity: 0.75, roughness: 0.1 });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 }), bellyMat = new THREE.MeshBasicMaterial({ color: 0xb8ffd9 });
    const hull = new THREE.LatheGeometry([[0, -0.55], [1.6, -0.6], [3.4, -0.3], [5.4, 0.05], [5.6, 0.2], [5.3, 0.35], [3.2, 0.75], [1.9, 0.95], [0, 1.0]].map(([x, y]) => new THREE.Vector2(x, y)), 48);
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group(); g.add(new THREE.Mesh(hull, hullMat));
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.9, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), domeMat); dome.position.y = 0.85; g.add(dome);
      const belly = new THREE.Mesh(new THREE.CircleGeometry(1.5, 28), bellyMat); belly.rotation.x = Math.PI / 2; belly.position.y = -0.62; g.add(belly);
      for (let k = 0; k < 12; k++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), lampMat); l.position.set(Math.cos(k / 12 * 6.283) * 4.6, -0.12, Math.sin(k / 12 * 6.283) * 4.6); g.add(l); }
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 4, 1, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0x9dffc8, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })); beam.renderOrder = 5; g.add(beam); g.userData.beam = beam;
      g.visible = false; scene.add(g); saucers.push(g);
    }
  }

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
  function update(run: HazardRun | null, sim: Sim, dt: number, turn = dt) {
    clock += turn; step = dt;
    const key = run ? (run.kind === 'fire' && run.flames ? 'wildfire' : run.kind) : moodKey; if (run) moodKey = key;
    mood += ((run && !run.done ? 1 : 0) - mood) * (1 - Math.exp(-dt / 1.6));
    const see = env.eye(), [col, amt1, light, far] = env.open() && key === 'fire' ? [MOOD.fire[0], 0.3 - 0.15 * see.dark, 0.6 + 0.4 * see.dark, 700] : MOOD[key], amt0 = env.open() && (key === 'cars' || key === 'crane' || key === 'earthquake' || key === 'mystery') ? 0 : amt1,      // (one house on fire does not take the sky away; the smoke does what it does by itself)
      amt = amt0 * (run?.vortex ? 0.55 + 0.45 * Math.min(1, run.vortex.rc / 10) : 1), m = mood * amt;
    const night = 1 - 0.80 * see.dark; haze.mat.uniforms.dim.value = 1 - 0.45 * see.dark;
    sky.copy(env.base()).lerp(tmp.setHex(col), m).multiplyScalar(night); (scene.background as THREE_NS.Color).copy(sky);
    fog.color.copy(sky); fog.near = 300 + (far * 0.25 - 300) * m; fog.far = 900 + (far - 900) * m;
    const lamp0 = env.lamps(), sun0 = lamp0.sun, hemi0 = lamp0.hemi; scene.environmentIntensity = lamp0.env * (1 - 0.6 * m);
    const shut = moodKey === 'storm' || moodKey === 'tornado' ? mood : 0;      // (under a closed sky there is hardly a sun to cast shadows)
    sun.intensity = sun0 * (1 - (1 - light) * mood) * (1 - 0.55 * shut) + flash * 5 * see.lab; hemi.intensity = hemi0 * (1 - 0.4 * m) * (1 - 0.2 * shut) + flash * 1.1 * see.lab;
    const air = run?.air ?? null, c = env.target(); if (env.mood(m, (1 - (1 - light) * mood) * (1 - 0.55 * shut), sky, far, flash, run && !run.done ? air : null, run)) { fog.near = 1e5; fog.far = 2e5; }

    // events anywhere: something broke, so there is dust
    for (const ev of sim.events) {                           // the view empties this list every frame, after us
      const e = ev as SimEvent & { point?: Vec3 };
      if (!e.point) continue;
      if (e.type === 'strike') {                              // lightning: the bolt, the flash, and what it throws up
        flash = 1; weather.strike(e.point as Vec3);
        for (let k = 0; k < 26; k++) glow.add(puff(e.point[0], e.point[1], e.point[2], { vx: rr(-5, 5), vy: rr(0, 7), vz: rr(-5, 5), life: rr(0.2, 0.7), s0: rr(0.2, 0.7), s1: 0.05, c0: [0.8, 0.9, 1], c1: [1, 0.6, 0.2], a: 0.8, lift: -6 }));
        for (let k = 0; k < 8; k++) smoke(e.point, 0.7, SMOKE2);
      }
      if (e.type === 'burnt') { for (let k = 0; k < 10; k++) smoke(e.point, 0.8); for (let k = 0; k < 8; k++) glow.add(puff(e.point[0], e.point[1], e.point[2], { vx: rr(-1.5, 1.5), vy: rr(1, 4), vz: rr(-1.5, 1.5), life: rr(0.8, 1.8), s0: 0.09, s1: 0.03, c0: [1, 0.6, 0.2], c1: [0.8, 0.15, 0.02], a: 0.9, lift: -2, wind: 0.3 })); }
      if (e.type === 'blast') { for (let k = 0; k < 60; k++) glow.add(puff(e.point[0], e.point[1], e.point[2], { vx: rr(-7, 7), vy: rr(-1, 9), vz: rr(-7, 7), life: rr(0.3, 0.9), s0: rr(1, 2.4), s1: 0.3, c0: [1, 0.85, 0.5], c1: [0.9, 0.2, 0.03], a: 0.7, lift: 2 })); for (let k = 0; k < 30; k++) smoke(e.point, 1.6); flash = Math.max(flash, 0.6); }
    }

    // ---- storm: lightning
    flash *= Math.exp(-dt / 0.09);
    if (run?.kind === 'storm' && !run.done && (nextFlash -= dt) < 0) { nextFlash = rr(1.5, 5); flash = Math.max(flash, 0.55); env.flashed?.(); }      // sheet lightning, off in the cloud
    // ---- (visitors)
    const us = run && !run.done && run.ufos ? run.ufos : [];
    for (let i = 0; i < saucers.length; i++) {
      const g = saucers[i], u = us[i]; g.visible = !!u; if (!u) continue;
      const k = u.r / 4, drop = (u.y - env.floorY) / k, beam = g.userData.beam as THREE_NS.Mesh;
      g.position.set(u.x, u.y, u.z); g.scale.setScalar(k); g.rotation.y = clock * 1.4;
      beam.scale.set(1, drop, 1); beam.position.y = -drop / 2 - 0.6; beam.visible = u.on > 0.02; (beam.material as THREE_NS.MeshBasicMaterial).opacity = 0.17 * u.on * (0.85 + 0.15 * Math.sin(clock * 9 + i));
      if (u.on > 0.3) for (let n = due('beam' + i, 30 * k); n > 0; n--) { const a = R() * 6.283, r = u.r * Math.sqrt(R()); glow.add(puff(u.x + Math.cos(a) * r, env.floorY + rr(0, 1), u.z + Math.sin(a) * r, { vy: rr(3, 7), life: rr(0.8, 1.6), s0: 0.12, s1: 0.04, c0: [0.6, 1, 0.8], c1: [0.3, 0.9, 0.6], a: 0.7, lift: 2 })); }
    }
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
    if (dt > 0) lamp.intensity += ((hot ? Math.min(46, 10 + Math.sqrt(hot) * 5) * (0.85 + 0.3 * R()) * see.lab : 0) - lamp.intensity) * 0.25;      // (while everything stands still the fire goes on shining as it did)
    if (hot) lamp.position.set(fx / hot, fy / hot + 1.2, fz / hot);

    // ---- a crane's exhausts: a shimmer while it stands, black when it has to pull
    if (run?.crane && !run.done) { const k = run.crane, S = k.size, cy = Math.cos(k.yaw), sy = Math.sin(k.yaw); for (let n = due('diesel', 5 + 34 * k.smoke); n > 0; n--) { const x = (R() < 0.5 ? -4.82 : -4.42) * S, y = 5.24 * S, z = 1.7 * S, g = 0.30 - 0.20 * k.smoke; haze.add(puff(k.at[0] + cy * x + sy * z, k.at[1] + y, k.at[2] - sy * x + cy * z, { vx: rr(-0.25, 0.25) - 0.5 * cy, vy: rr(1.4, 2.6), vz: rr(-0.25, 0.25) + 0.5 * sy, life: rr(1.0, 2.2), s0: 0.16 * S, s1: rr(0.9, 1.7) * S, c0: [g, g, g * 1.03], c1: [0.42, 0.42, 0.43], a: 0.05 + 0.15 * k.smoke, lift: 0.3, wind: 0.8 })); } }

    haze.mat.uniforms.scale.value = glow.mat.uniforms.scale.value = 0.5 * window.innerHeight / Math.tan(camera.fov * Math.PI / 360);
    haze.step(dt, air); glow.step(dt, air);
    const mid: Vec3 = run ? hzMid : [c.x, env.floorY, c.z], burning = moodKey === 'fire' || moodKey === 'wildfire'; if (!burning || mood < 0.02) kickUp(run, sim, dt, mid); dust.update(dt, sim, air, mid, env.floorY, run && !run.done ? run.rain : 0);
    weather.open = env.open(); air0 = weather.update(run, dt, m, sky, mid, flash, 1 - (1 - light) * mood, see, turn); air0.mist = dust.mist;
  }
  let hzMid: Vec3 = [0, 0, 0];
  return {
    update, dust,
    begin(mid: Vec3) { hzMid = mid; nextFlash = 2.5; },
    blaze: lamp, air: () => air0, skyLight: () => weather.skyLight(), dome: weather.dome, bright: () => weather.bright, clear() { dust.clear(); haze.live.length = glow.live.length = 0; falling = new WeakMap(); quakeV = 0; flash = 0; },
    /** The picture has been taken to another moment: what comes and goes slowly is as it was then, at once. */
    snap(e: { mood: number; rain: number; wet: number; twister: number }) { mood = e.mood; weather.set(e.rain, e.wet, e.twister); },
    /** ... and the dust of what broke in the seconds before that moment hangs in the air, thinner the longer ago it was. */
    echo(list: { e: unknown; age: number }[], run: HazardRun | null) { if ((moodKey === 'fire' || moodKey === 'wildfire') && mood >= 0.02) return; const wetly = !!run?.flow, raining = !!run && run.rain > 0.3; const wash = 0.1 + 0.5 * (run?.rain ?? 0); for (let i = list.length - 1; i >= 0; i--) { const { e, age } = list[i], ev = e as SimEvent & { point?: Vec3 }; if (!ev.point) continue; const w = run?.air ? run.air(ev.point) : null, gone = wash + (w ? 0.08 * Math.hypot(w[0], w[1], w[2]) : 0), k = 1.8 * Math.exp(-gone * age); if (k > 0.02) raise(ev, k, wetly, raining, Math.exp(-1.2 * age)); } },      // (the latest first: there is only room for so many)
    peek: () => ({ haze: haze.live.length, glow: glow.live.length, dust: Math.round(dust.amount), mood: Math.round(mood * 100) / 100, lamp: Math.round(lamp.intensity) }),
    // the fire by itself, laid over a picture that is on the screen already
    over(depth: THREE_NS.Texture) { DEEP.tDeep.value = depth; DEEP.deep.value = 1; const auto = env.renderer.autoClear; env.renderer.autoClear = false; env.renderer.setRenderTarget(null); for (const p of [haze, glow]) { const at = p.mesh.parent; only.add(p.mesh); p.mesh.visible = true; env.renderer.render(only, camera); at?.add(p.mesh); } env.renderer.autoClear = auto; DEEP.deep.value = 0; DEEP.tDeep.value = null; }, hide(on: boolean) { haze.mesh.visible = glow.mesh.visible = !on; },
    plain: () => (moodKey === 'fire' || moodKey === 'wildfire') && mood > 0.02,       // the fire is drawn the way it always was
    dispose() { for (const g of saucers) scene.remove(g); weather.dispose(); dust.dispose(); for (const o of [haze.mesh, glow.mesh]) { scene.remove(o); o.geometry.dispose(); (o.material as THREE_NS.Material).dispose(); } scene.remove(lamp); scene.fog = null; },
  };
}
