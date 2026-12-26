// Where the lab stands: on its slab, or somewhere on Earth. This is the only part of the places that the lab itself talks to. It fetches a place, sets its light over the scene, draws what
// lies round about, and puts everything back the way it was when one returns to the lab.
import type * as THREE_NS from 'three';
import { HAZE, createAir, type Air, type AirSpec, type AirState, type Uniforms } from './kit/air';
import { LIT, NOISE } from './kit/glsl';
import { createCast, type Cast } from './kit/cast';
import { createTrace, type Trace } from './kit/trace';
import type { Land } from './kit/land';
import { woods } from './kit/woods';

type T3 = typeof THREE_NS;
type V3 = [number, number, number];
/** What a place is built with. */
export interface Ground { THREE: T3; renderer: THREE_NS.WebGLRenderer; camera: THREE_NS.PerspectiveCamera; near: THREE_NS.Group; back: THREE_NS.Scene; air: Air; trace: Trace; cast: Cast; max: boolean; dir: string; base: string; lens: Vista['lens']; still: () => boolean; blocked(x: number, z: number): boolean }      // blocked: does something the visitor has built stand there?

export interface Knob { id: string; label: string; min: number; max: number; step: number; value: number; show?(v: number): string }
export interface Place {
  land: Land;
  knobs: Knob[]; turn(id: string, v: number): void;          // what the visitor can change besides the time of day
  acts?: { id: string; label: string }[]; act?(id: string): void;      // what can be set going with a button
  casts: boolean;                                            // it has things further off that throw shadows (trees, rocks)
  update(dt: number, eye: THREE_NS.Vector3): void;
  point?(p: V3 | null, v: [number, number], down: boolean): void;      // where on the ground the pointer is, and how fast it goes
  water?(x: number, z: number, still?: boolean): number;     // how high the water stands there now, or (still) on the whole; -1e6 where there is none
  splash?(p: V3, size: number, speed: number): void;         // something has fallen into it
  snow?(): number;                                           // how much snow there is to lie on things now
  detail?(max: boolean): void; dispose(): void;
}
export interface PlaceKind { dust: [number, number, number]; sea?: number; air: AirSpec; hour: number; soft: [number, number, number]; marks?: [number, number]; open?: number; snow?: number; view: { turn: number; up: number; fill: number }; build(g: Ground): Promise<Place> }      // dust: the colour of what is thrown up from the ground; soft: how deep the ground gives, how fast marks fill in again (m/s), how fast grass stands up again; snow: how much of it lies on whatever stands in the open; sea: which way a wave from the sea runs, degrees; open: how far the eye opens here against elsewhere (dark ground wants more light than pale sand); marks: the middle of the stretch of ground that keeps marks; view: from where the house is first seen, and how much of the picture it takes
export interface Vista { back: THREE_NS.Scene; eye(camera: THREE_NS.PerspectiveCamera): THREE_NS.PerspectiveCamera; veil: THREE_NS.ShaderMaterial; lens: { color: THREE_NS.Texture | null; depth: THREE_NS.Texture | null; resolve: (() => void) | null } }      // lens: the picture as far as it has got, for water to look through
export interface StageEnv { THREE: T3; scene: THREE_NS.Scene; camera: THREE_NS.PerspectiveCamera; renderer: THREE_NS.WebGLRenderer; sun: THREE_NS.DirectionalLight; hemi: THREE_NS.HemisphereLight; hide: THREE_NS.Object3D[]; base: string; load(id: string): Promise<PlaceKind>; max: boolean; blocked?(x: number, z: number): boolean; dome?: THREE_NS.Object3D }      // dome: the sky of a storm, which has to be behind the hills
export interface Stage {
  readonly id: string | null; readonly on: boolean; readonly busy: boolean; readonly vista: Vista | null; readonly place: Place | null; readonly kind: PlaceKind | null; readonly air: Air | null;
  go(id: string | null): Promise<boolean>;
  light: { sun: number; hemi: number; env: number };         // how bright the lab's own lights are to be, before a disaster dims them
  exposure: number;                                         // how far the eye has opened
  readonly dust: { sun: V3; sky: V3; ground: V3; far: V3; earth: V3; reach: number } | undefined;      // the light that dust hangs in out there, and what it is made of
  tall: number;                                             // how high what has been built stands, m: how far up shadows and lying snow have to reach
  wide: number;                                             // how far out something stands that throws one of those shadows, when that is further than usual
  update(dt: number, stirred: boolean): void;               // before the picture is drawn
  hour(h: number): void; turn(id: string, v: number): void; act(id: string): void; detail(max: boolean): void;
  mood(m: number, sunLeft: number, sky: V3, far: number, flash: number, domed: boolean, wind: V3 | null, vortex: { x: number; z: number; rc: number } | null): void;      // a disaster takes the light away and brings weather of its own
  rained(wet: number, rain: number): void;                  // how wet the ground is from it, and how hard it is raining
  point(at: THREE_NS.Vector2 | null, down: boolean, dt: number): void;      // where the pointer is on the picture
  settle(): void; dispose(): void;
}

export function createStage(env: StageEnv): Stage {
  const { THREE, scene, camera, renderer, sun, hemi } = env, LAB = { sun: sun.intensity, hemi: hemi.intensity, env: scene.environmentIntensity }; let max = env.max;
  const near = new THREE.Group(), back = new THREE.Scene(), eye2 = new THREE.PerspectiveCamera(); scene.add(near); back.matrixWorldAutoUpdate = true; const { cast, dispose: castOff } = createCast(THREE, renderer), white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
  const pm = new THREE.PMREMGenerator(renderer), aCube = () => new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), faces = new THREE.CubeCamera(0.3, 90000, aCube()); let cube = faces.renderTarget, shown = aCube();      // (one is looked at while the other is being drawn)
  faces.children.forEach((c) => c.layers.set(4)); faces.coordinateSystem = renderer.coordinateSystem; faces.updateCoordinateSystem();
  let air: Air | null = null, trace: Trace | null = null, place: Place | null = null, kind: PlaceKind | null = null, id: string | null = null, asked = 0, busy = false, rim: THREE_NS.WebGLRenderTarget | null = null, was: { pos: THREE_NS.Vector3; at: THREE_NS.Vector3; col: THREE_NS.Color; cam: number[]; env: THREE_NS.Texture | null; hide: boolean[]; far: number; near: number; bias: number[] } | null = null;
  const light = { ...LAB }, key = new THREE.Vector3(0, 1, 0), focus = new THREE.Vector3(-2, 0, 0); let exposure = 0.8, tall = 0, breadth = 0, due = 0, again = 14, faceAt = 0, first = false, midKey = new THREE.Vector3(), midDue = true;
  // the wide shadow: trees and rocks, in a picture of its own that is taken only when the sun has moved
  // what the lab's things look like from above: where snow lies on them
  const TOP = 44, topLight = new THREE.DirectionalLight(0xffffff, 0), topEyes = new THREE.Camera(), lain = { on: false, amount: 0, due: 2 }; topLight.castShadow = true; topLight.position.set(0, 31, 0); topLight.target.position.set(0, 0, 0); topLight.up.set(0, 0, 1); Object.assign(topLight.shadow.camera, { left: TOP / 2, right: -TOP / 2, top: TOP / 2, bottom: -TOP / 2, near: 1, far: 33 }); topLight.shadow.camera.updateProjectionMatrix(); topLight.shadow.mapSize.set(2048, 2048); topEyes.layers.set(0);
  const midLight = new THREE.DirectionalLight(); midLight.castShadow = true; const MID = 130, midEyes = new THREE.Camera(); midEyes.layers.set(1);
  function midMap() { const n = max ? 4096 : 2048; midLight.shadow.map?.dispose(); const depth = new THREE.DepthTexture(n, n, THREE.UnsignedIntType); depth.compareFunction = THREE.LessEqualCompare; depth.minFilter = depth.magFilter = THREE.LinearFilter; midLight.shadow.mapSize.set(n, n); midLight.shadow.map = new THREE.WebGLRenderTarget(n, n, { depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }) as never; }
  function wide() {
    if (!air || !place?.casts) return; if (!midLight.shadow.map) midMap(); const c = midLight.shadow.camera, el = Math.max(0.12, key.y), h = MID * el + 22; midLight.position.copy(key).multiplyScalar(420); midLight.target.position.set(0, 0, 0); Object.assign(c, { left: -MID, right: MID, top: h, bottom: -h, near: 40, far: 800 }); c.updateProjectionMatrix(); cast(midLight, scene, midEyes);
    const U = air.uniforms; U.uMid.value = (midLight.shadow.map as unknown as THREE_NS.WebGLRenderTarget).depthTexture; (U.uMidM.value as THREE_NS.Matrix4).copy(midLight.shadow.matrix); (U.uMidP.value as THREE_NS.Vector4).set(1 / midLight.shadow.mapSize.x, 1 / midLight.shadow.mapSize.y, 0.0006, 1); midKey.copy(key); midDue = false;
  }
  function aimSun() {                                        // the lab's own shadow, pointed the way the light comes from and drawn tightly round the slab
    const c = sun.shadow.camera, el = Math.max(0.1, key.y), R = Math.max(21, breadth), up = R * el + 9, over = Math.max(0, tall - 9); sun.target.position.copy(focus); sun.position.copy(key).multiplyScalar(70).add(focus); const k = { left: -R, right: R, top: up + over * Math.sqrt(1 - Math.min(1, el * el)), bottom: -up * 0.9, near: 5 - over, far: 150 } as Record<string, number>, w = c as unknown as Record<string, number>; if (Object.keys(k).some((q) => w[q] !== k[q])) { Object.assign(c, k); c.updateProjectionMatrix(); } sun.target.updateMatrixWorld();
  }
  // everything round about, mirrored in windows and lakes and thrown back as light: a cube of six pictures, taken one after the other
  function face(k: number) { const c = faces.children[k] as THREE_NS.PerspectiveCamera, old = renderer.getRenderTarget(), auto = renderer.autoClear, S = renderer.shadowMap, sa = S.autoUpdate, sn = S.needsUpdate, U = (air!.sky.children[0] as THREE_NS.Mesh).material as THREE_NS.ShaderMaterial; faces.position.set(-2, 2.2, 0); faces.updateMatrixWorld(true); S.autoUpdate = false; S.needsUpdate = false; U.uniforms.uDisc.value = 0; cube.texture.generateMipmaps = k === 5; renderer.setRenderTarget(cube, k); renderer.autoClear = true; const f0 = c.near, f1 = c.far; c.near = 60; c.far = 90000; c.updateProjectionMatrix(); renderer.render(back, c); renderer.autoClear = false; renderer.clearDepth(); c.near = 0.4; c.far = 2600; c.updateProjectionMatrix(); const bg = scene.background; scene.background = null; renderer.render(scene, c); scene.background = bg; c.near = f0; c.far = f1; U.uniforms.uDisc.value = 1; renderer.setRenderTarget(old); renderer.autoClear = auto; S.autoUpdate = sa; S.needsUpdate = sn; }
  function mirrorAll() { [cube, shown] = [shown, cube]; air!.light(shown); rim = pm.fromCubemap(shown.texture, rim); scene.environment = rim.texture; }


  const veil = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: {}, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }' });
  // the air between the eye and what stands near, and the corners that get less light
  function veils() {
    // (the same object, filled anew: three.js goes on reading the one it was given with the first place, as long as the program is the same)
    for (const k of Object.keys(veil.uniforms)) delete veil.uniforms[k]; Object.assign(veil.uniforms, { ...(air!.uniforms as Record<string, THREE_NS.IUniform>), tMain: { value: null }, tDepth: { value: null }, tAo: { value: null }, clip: { value: new THREE.Vector2() }, hp: { value: new THREE.Vector2() }, proj: { value: new THREE.Vector2() }, ao: { value: 0 }, toWorld: { value: new THREE.Matrix4() }, tTop: { value: white }, uTopM: { value: topLight.shadow.matrix }, uLain: { value: new THREE.Vector4() } });
    veil.fragmentShader = `varying vec2 vUv; uniform sampler2D tMain, tDepth, tAo; uniform vec2 clip, hp, proj; uniform float ao; uniform mat4 toWorld, uTopM; uniform sampler2D tTop; uniform vec4 uLain; ${NOISE} ${LIT} ${HAZE}
      float zAt(vec2 u) { float d = texture2D(tDepth, u).r; return clip.x * clip.y / (clip.y - d * (clip.y - clip.x)); }
      vec3 posAt(vec2 u) { return uEye + mat3(toWorld) * (vec3((u * 2.0 - 1.0) * proj, -1.0) * zAt(u)); }
      // snow that has settled: on whatever is the topmost thing there and lies flat enough to hold it
      vec3 snowed(vec3 c, vec3 P, float z) { vec4 q = uTopM * vec4(P, 1.0); vec2 e = min(q.xy, 1.0 - q.xy); if (min(e.x, e.y) <= 0.0) return c; float d = unRGBA(texture2D(tTop, q.xy)); if (d > 0.9999) return c; float dy = (d - q.z) * uLain.y; if (abs(dy) > 0.5) return c; vec2 px = 1.0 / vec2(textureSize(tDepth, 0)); vec3 a = posAt(vUv + vec2(px.x, 0.0)) - P, a2 = P - posAt(vUv - vec2(px.x, 0.0)), b = posAt(vUv + vec2(0.0, px.y)) - P, b2 = P - posAt(vUv - vec2(0.0, px.y)); if (dot(a2, a2) < dot(a, a)) a = a2; if (dot(b2, b2) < dot(b, b)) b = b2; vec3 N = normalize(cross(a, b)); float n1 = vnoise(P.xz * 2.1 + P.y) * 0.55 + vnoise(P.xz * 7.7) * 0.30 + vnoise(P.xz * 31.0) * 0.15, k = smoothstep(0.50, 0.72, N.y + 0.25 * (n1 - 0.5)) * (1.0 - smoothstep(0.035 + 0.05 * (1.0 - N.y), 0.09 + 0.10 * (1.0 - N.y), abs(dy))) * smoothstep(1.0 - uLain.x, 1.22 - uLain.x, n1 * 0.8 + 0.30); if (k <= 0.0) return c;
        float h = 0.03, x1 = vnoise((P.xz + vec2(h, 0.0)) * 3.1) - vnoise((P.xz - vec2(h, 0.0)) * 3.1), z1 = vnoise((P.xz + vec2(0.0, h)) * 3.1) - vnoise((P.xz - vec2(0.0, h)) * 3.1); vec3 M = normalize(N + vec3(-x1, 0.0, -z1) * 0.9); return mix(c, vec3(0.86, 0.88, 0.92) * (uSunCol * max(dot(M, uSun), 0.0) * sunShade(P, N) + skyIrr(M)), k); }
      void main() { vec4 s = texture2D(tMain, vUv); float raw = texture2D(tDepth, vUv).r; vec3 c = s.rgb; if (raw < 0.999999) { float z = zAt(vUv);
        if (ao > 0.0 && z < 90.0) { float a = 0.0, w = 0.0; vec2 b = (floor(vUv / hp - 0.5) + 0.5) * hp; for (int i = 0; i < 4; i++) { vec2 q = b + hp * vec2(mod(float(i), 2.0), floor(float(i) / 2.0)), t = texture2D(tAo, q).rg; float k = 1.0 / (0.02 + abs(t.g - z) / max(z, 0.1)); a += t.r * k; w += k; } a /= w; float lit = dot(c, vec3(0.3, 0.6, 0.1)) / max(1e-4, dot(uSunCol, vec3(0.3, 0.6, 0.1))); c *= mix(1.0, a, ao * (1.0 - 0.45 * smoothstep(0.35, 0.9, lit))); }
        vec3 rv = vec3((vUv * 2.0 - 1.0) * proj, -1.0) * z, P = uEye + mat3(toWorld) * rv; if (uLain.x > 0.0 && z < 80.0) c = snowed(c, P, z); c = hazed(c, uEye, P); } gl_FragColor = vec4(c, 1.0); }`; veil.needsUpdate = true;
  }
  const ray = new THREE.Raycaster(); let handAt: V3 = [0, 0, 0], hadHand = false;
  const vista: Vista = { back, veil, lens: { color: null, depth: null, resolve: null }, eye(c) { eye2.copy(c, false); eye2.layers.enableAll(); eye2.near = 60; eye2.far = 90000; eye2.updateProjectionMatrix(); eye2.position.copy(c.position); eye2.quaternion.copy(c.quaternion); eye2.updateMatrixWorld(true); return eye2; } };

  function leave() {
    if (!was) return; woods.list = []; place?.dispose(); air?.dispose(); trace?.dispose(); near.clear(); back.clear(); if (env.dome) scene.add(env.dome); place = null; air = null; trace = null; kind = null; id = null; sun.position.copy(was.pos); sun.target.position.copy(was.at); sun.target.updateMatrixWorld(); sun.color.copy(was.col); const c = sun.shadow.camera; [c.left, c.right, c.top, c.bottom, c.near, c.far] = was.cam; c.updateProjectionMatrix(); scene.environment = was.env; [sun.shadow.bias, sun.shadow.normalBias, sun.shadow.radius] = was.bias; env.hide.forEach((h, i) => { h.visible = was!.hide[i]; }); camera.near = was.near; camera.far = was.far; camera.updateProjectionMatrix(); camera.layers.set(0); Object.assign(light, LAB); exposure = 0.8; was = null; midLight.shadow.map?.dispose(); midLight.shadow.map = null;
  }
  async function go(to: string | null): Promise<boolean> {
    const turn = ++asked; if (to === id && !busy) return true; if (!to) { busy = false; leave(); return true; } busy = true;
    try {
      const k = await env.load(to); if (turn !== asked) return false; leave(); LAB.env = scene.environmentIntensity; const c = sun.shadow.camera; was = { pos: sun.position.clone(), at: sun.target.position.clone(), col: sun.color.clone(), cam: [c.left, c.right, c.top, c.bottom, c.near, c.far], env: scene.environment, hide: env.hide.map((h) => h.visible), near: camera.near, far: camera.far, bias: [sun.shadow.bias, sun.shadow.normalBias, sun.shadow.radius] };
      const a = createAir(THREE, renderer, k.air, k.hour, { max, base: `${env.base}/sky` }), t = createTrace(THREE, renderer, { scene, cast, max, deep: k.soft[0], heal: k.soft[1], spring: k.soft[2], centre: k.marks }), n2 = new THREE.Group(), b2 = new THREE.Scene(); a.uniforms.uRound.value = shown.texture; key.copy(a.key);
      const p = await k.build({ THREE, renderer, camera, near: n2, back: b2, air: a, trace: t, cast, max, dir: `${env.base}/${to}`, base: env.base, lens: vista.lens, still: () => turn !== asked, blocked: (x, z) => env.blocked?.(x, z) ?? false }); if (turn !== asked) { p.dispose(); a.dispose(); t.dispose(); was = null; return false; }
      air = a; trace = t; kind = k; place = p; id = to; for (const q of [...n2.children]) near.add(q); for (const q of [...b2.children]) back.add(q); back.add(a.sky); if (env.dome) back.add(env.dome); near.add(p.land.mesh); if (p.land.far) back.add(p.land.far); near.traverse((q) => { q.layers.enable(1); if (!q.userData.lab) q.layers.disable(0); }); camera.layers.enable(1); camera.near = 0.12; camera.far = 2600; camera.updateProjectionMatrix(); env.hide.forEach((h) => { h.visible = false; }); veils(); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; first = true; midDue = true; lain.on = false; lain.due = 2; busy = false; return true;
    } catch (e) { if (turn === asked) { busy = false; if (!place) was = null; } throw e; }
  }
  function settleSnow(dt: number, stirred: boolean) {       // it slides off while everything shakes, and comes back little by little
    const want = place!.snow?.() ?? kind!.snow!; lain.amount += (stirred ? Math.min(0.12, want) - lain.amount : want - lain.amount) * Math.min(1, dt * (stirred ? 0.8 : lain.on ? 0.05 : 60)); lain.on = true; if (stirred) lain.due = 1; if (lain.due > 0) { lain.due--; const c = topLight.shadow.camera, span = Math.max(32, tall + 6); if (c.far !== span + 1) { c.far = span + 1; c.updateProjectionMatrix(); topLight.position.y = span - 1; } topLight.updateMatrixWorld(); cast(topLight, scene, topEyes); } const u = veil.uniforms; if (u.tTop) { u.tTop.value = topLight.shadow.map?.texture ?? white; (u.uLain.value as THREE_NS.Vector4).set(topLight.shadow.map ? lain.amount : 0, topLight.shadow.camera.far - 1, 0, 0); }
  }
  function show() {                                          // the light of this moment, on the lab's own lamps
    const a = air!, p = place!; key.copy(a.key); aimSun(); const over = p.land.sunny() * a.shaded, m = Math.max(a.keyCol.r, a.keyCol.g, a.keyCol.b, 1e-6); sun.color.setRGB(a.keyCol.r / m, a.keyCol.g / m, a.keyCol.b / m); light.sun = m * Math.PI * over; light.hemi = 0; light.env = 1; exposure = a.exposure * (kind!.open ?? 1); const U = a.uniforms; U.uNear.value = sun.shadow.map?.texture ?? white; U.uNearM.value = sun.shadow.matrix; (U.uNearP.value as THREE_NS.Vector4).set(1 / sun.shadow.mapSize.x, 1 / sun.shadow.mapSize.y, 0.0005, sun.shadow.map ? 1 : 0);
  }
  return {
    get id() { return id; }, get on() { return !!place; }, get busy() { return busy; }, get vista() { return place ? vista : null; }, get place() { return place; }, get kind() { return kind; }, get air() { return air; }, light, get exposure() { return exposure; },
    get dust(): Stage['dust'] {
      if (!place) return undefined; const U = air!.uniforms, s = U.uSh.value as THREE_NS.Vector3[], k = U.uSunCol.value as THREE_NS.Color, f = U.uMistCol.value as THREE_NS.Color, m = U.uMist.value as THREE_NS.Vector4, over = place.land.sunny() * air!.shaded, half = (way: number): V3 => [s[0].x + way * s[1].x, s[0].y + way * s[1].y, s[0].z + way * s[1].z].map((v) => 0.5 * Math.max(0, v)) as V3;
      return { sun: [k.r * over, k.g * over, k.b * over], sky: half(0.6), ground: half(-0.6), far: [f.r, f.g, f.b], earth: kind!.dust, reach: 1 / Math.max(m.x * Math.exp(-Math.max(-1, (2 - m.y) / m.z)), 1 / 1500) };
    }, get wide() { return breadth; }, set wide(v) { breadth = v; }, get tall() { return tall; }, set tall(v) { if (v !== tall) { tall = v; lain.due = 1; } }, go,
    update(dt, stirred) {
      if (!place || !air || !trace) return; const moved = air.update(dt, camera.position); if (stirred) trace.stir(); trace.update(dt); show();
      if (moved || first) { place.land.sunMoved(); due = Math.max(due, 2); again = 14; if (first || midKey.angleTo(key) > 0.006) midDue = true; }
      place.update(dt, camera.position); if (midDue && place.casts) wide(); if (kind!.snow !== undefined) settleSnow(dt, stirred);
      if (first) { first = false; for (let k = 0; k < 6; k++) face(k); mirrorAll(); for (let k = 0; k < 6; k++) face(k); mirrorAll(); due = 1; faceAt = 0; }      // (twice: what the ground throws back depends on the sky light that comes out of the first round)
      else if (due > 0) { face(faceAt++); if (faceAt === 6) { faceAt = 0; mirrorAll(); due--; } } else if (air.restless && again > 0) { again--; due = 1; }
    },
    hour(h) { air?.set({ hour: h }); }, turn(k, v) { if (!place) return; const q = place.knobs.find((x) => x.id === k); if (q) q.value = v; place.turn(k, v); due = Math.max(due, 2); },
    act(k) { place?.act?.(k); },
    mood(m, left, sky, far, flash, domed, wind, vortex) {
      if (!air) return; const u = domed ? ((env.dome as THREE_NS.Mesh | undefined)?.material as THREE_NS.ShaderMaterial | undefined)?.uniforms : null, a = u?.thin.value as THREE_NS.Color, b = u?.thick.value as THREE_NS.Color;      // (the cloud of a storm on the whole: half way between its thin and its thick)
      air.storm({ m, sun: left, sky, far, flash, domed, over: u ? [(a.r + b.r) / 2, (a.g + b.g) / 2, (a.b + b.b) / 2, u.cover.value as number] : undefined, wind, vortex });
    },
    rained(wet, rain) { if (air) (air.uniforms.uRain.value as THREE_NS.Vector2).set(wet, rain); },
    point(at, down, dt) {
      if (!place?.point) return; if (!at) { place.point(null, [0, 0], false); hadHand = false; return; } ray.setFromCamera(at, camera); const o = ray.ray.origin, d = ray.ray.direction; let t = 0.3, hit = false;
      for (let k = 0; k < 90 && t < 160; k++) { const y = o.y + d.y * t - place.land.height(o.x + d.x * t, o.z + d.z * t); if (y < 0.01) { hit = true; break; } t += Math.max(0.02, y / (Math.max(0.12, -d.y) + 0.35)); if (d.y > 0.05 && y > 60) break; }
      if (!hit) { place.point(null, [0, 0], false); hadHand = false; return; } const p: V3 = [o.x + d.x * t, o.y + d.y * t, o.z + d.z * t], v: [number, number] = hadHand && dt > 0 ? [(p[0] - handAt[0]) / dt, (p[2] - handAt[2]) / dt] : [0, 0]; handAt = p; hadHand = true; place.point(p, v, down);
    },
    detail(m) { if (m === max) return; max = m; if (place) { midLight.shadow.map?.dispose(); midLight.shadow.map = null; midDue = true; air!.detail(m); place.detail?.(m); } },
    settle() { if (!place || !air) return; air.finish(); show(); wide(); if (kind!.snow !== undefined) { lain.due = 1; settleSnow(1, false); } for (let q = 0; q < 2; q++) { for (let k = 0; k < 6; k++) face(k); mirrorAll(); } show(); },
    dispose() { asked++; leave(); castOff(); cube.dispose(); shown.dispose(); rim?.dispose(); pm.dispose(); white.dispose(); veil.dispose(); scene.remove(near); },
  };
}
export type { AirSpec, AirState, Uniforms };
