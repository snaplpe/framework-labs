// The crane as it is seen. Where it stands, how its boom, its hook and what hangs from that move is worked out in lift.ts; here its models are put where that says, the plates of its
// tracks are run round, and every rope is drawn from the place it leaves to the place it goes to. Everything there is more than one of is one model, drawn as many times as it is there.
import type * as THREE_NS from 'three';
import { LOOKS } from './pieces';
import type { createKitView } from './kitview';
import { alias, shaded } from './alias.ts';
import { BEAM, PLATE, type Crane } from './lift.ts';
import { add, qaxis, qmul, qrot, sub, unit, type Quat, type Vec3, hyp3 } from './math.ts';

type T3 = typeof THREE_NS;
interface Lot { mesh: THREE_NS.InstancedMesh; cap: number; ready: boolean; list: Float32Array; n: number; geo: THREE_NS.BufferGeometry | null }
export interface CraneView { update(c: Crane | null, ground: (x: number, z: number) => number): boolean; fetch(): void; drop(): void; readonly shown: boolean; raft(dims: Vec3): { geo: THREE_NS.BufferGeometry; mats: string[] } | null }      // raft: the platform by itself, let go and lying about: one model, its middle at the origin

const NAMES = ['track', 'shoe', 'base', 'upper', 'foot', 'bay', 'tip', 'hook', 'node', 'bar', 'beam', 'lug', 'deck', 'mat'];
// one plate of the track after another round the wheels: where on the way it is, which way it runs there and which way is out (as in tools/lab/kit/m_crane.py)
const TA = 3.74, TR = 0.70, TC = 0.85, SHOES = 44, ROUND = 4 * TA + 2 * Math.PI * TR;
function onTrack(s: number): [number, number, number, number, number, number] {
  s = ((s % ROUND) + ROUND) % ROUND; if (s < 2 * TA) return [-TA + s, TC + TR, 1, 0, 0, 1]; s -= 2 * TA;
  if (s < Math.PI * TR) { const t = s / TR; return [TA + TR * Math.sin(t), TC + TR * Math.cos(t), Math.cos(t), -Math.sin(t), Math.sin(t), Math.cos(t)]; } s -= Math.PI * TR;
  if (s < 2 * TA) return [TA - s, TC - TR, -1, 0, 0, -1]; const t = (s - 2 * TA) / TR; return [-TA - TR * Math.sin(t), TC - TR * Math.cos(t), -Math.cos(t), Math.sin(t), -Math.sin(t), -Math.cos(t)];
}

export function createCraneView(THREE: T3, scene: THREE_NS.Scene, kits: ReturnType<typeof createKitView>, warm: (list: THREE_NS.Object3D[]) => Promise<void>): CraneView {
  const lots = new Map<string, Lot>(), M = new THREE.Matrix4(), N = new THREE.Matrix4(), F = new THREE.Matrix4().makeScale(1, 1, -1), v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion(); let sign = '', shown = false;

  // Wire rope: strands laid round one another. However long a rope is drawn, the strands keep their size; too fine to be seen, they are one even grey.
  const wire = new THREE.MeshStandardMaterial({ color: 0x8b8f94, roughness: 0.5, metalness: 0.75, envMapIntensity: 1.15 }), give = THREE.Material.prototype.onBeforeCompile;
  wire.onBeforeCompile = function (this: THREE_NS.Material, sh, r) {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLay;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLay = vec2( uv.x, uv.y * length( instanceMatrix[1].xyz ) / length( instanceMatrix[0].xyz ) );');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLay;').replace('#include <color_fragment>', `#include <color_fragment>
      { float s = vLay.x * 6.0 + vLay.y / 2.1, f = clamp( 1.6 - 2.2 * fwidth( s ), 0.0, 1.0 ), k = abs( fract( s ) * 2.0 - 1.0 ); diffuseColor.rgb *= mix( 0.62, mix( 1.12, 0.16, smoothstep( 0.55, 1.0, k ) ), f ); }`);
    give.call(this, sh, r);
  };
  wire.customProgramCacheKey = () => 'crane-wire';
  const cord = new THREE.CylinderGeometry(1, 1, 1, 9, 1, true).translate(0, 0.5, 0); cord.setAttribute('uv', cord.getAttribute('uv').clone());

  function lot(key: string): Lot {
    let l = lots.get(key); if (l) return l; l = { mesh: new THREE.InstancedMesh(new THREE.BufferGeometry(), wire, 1), cap: 0, ready: false, list: new Float32Array(16 * 16), n: 0, geo: null }; lots.set(key, l); return l;
  }
  function put(key: string, m: THREE_NS.Matrix4) { const l = lot(key); if (16 * (l.n + 1) > l.list.length) { const more = new Float32Array(2 * l.list.length); more.set(l.list); l.list = more; } l.list.set(m.elements, 16 * l.n++); }
  const quat = (o: Quat) => q.set(o.x, o.y, o.z, o.w), at = (p: Vec3, r: Quat, sx: number, sy = sx, sz = sx) => M.compose(v.set(p[0], p[1], p[2]), quat(r), w.set(sx, sy, sz));
  const Y: Vec3 = [0, 1, 0], X0: Vec3 = [0, 1, 0]; void X0;
  function rope(a: Vec3, b: Vec3, r: number) {
    const d = sub(b, a), L = hyp3(d[0], d[1], d[2]); if (L < 1e-3) return; const u = unit(d), c = 1 + u[1]; if (c < 1e-6) q.set(1, 0, 0, 0); else q.set(u[2], 0, -u[0], c).normalize();
    M.compose(v.set(a[0], a[1], a[2]), q, w.set(r, L, r)); put('rope', M);
  }

  function lay(c: Crane, ground: (x: number, z: number) => number) {
    lots.forEach((l) => { l.n = 0; }); const S = c.size, yaw = qaxis(Y, c.yaw), R = (p: Vec3): Vec3 => add(c.at, qrot(yaw, [S * p[0], S * p[1], S * p[2]])), low = 0.028;      // (its cleats bite into the ground a little)
    const sit = (p: Vec3): Vec3 => R([p[0], p[1] - low, p[2]]);
    // ---- what it stands on where the ground is rough: oak mats, as many deep as it takes
    if (c.pad) for (const z of [-3.9, 3.9]) for (let i = 0; i < 7; i++) {
      const p = add(c.pad, qrot(yaw, [S * (-4.65 + 1.55 * i), 0, S * z])), g = Math.min(ground(p[0], p[2]), ground(p[0] + 1.3 * S, p[2]), ground(p[0] - 1.3 * S, p[2]), ground(p[0], p[2] + 1.3 * S), ground(p[0], p[2] - 1.3 * S)); let y = p[1]; for (let k = 0; k < 9; k++) { y -= 0.275 * S; at([p[0], y, p[2]], qmul(yaw, qaxis(Y, 0.012 * Math.sin(5 * i + 3 * k + z))), S); put('mat', M); if (y < g - 0.05) break; }
    }
    // ---- the undercarriage: two tracks, one the mirror image of the other, and their plates
    at(sit([0, 0, 3.9]), yaw, S); put('track', M); at(sit([0, 0, -3.9]), yaw, S); M.multiply(F); N.copy(F).multiply(M); put('track~', N);
    const run = c.run / S; for (const z of [-3.9, 3.9]) for (let i = 0; i < SHOES; i++) {
      const [x, y, tx, ty, ox, oy] = onTrack((i + 0.5) * ROUND / SHOES + run); N.set(tx, ox, 0, x, ty, oy, 0, y, 0, 0, 1, 0, 0, 0, 0, 1); at(sit([0, 0, z]), yaw, S); M.multiply(N); put('shoe', M);
    }
    at(sit([0, 0, 0]), yaw, S); put('base', M); at(sit([0, 2.12, 0]), yaw, S); put('upper', M);
    // ---- the boom, length by length, and what holds it up
    const boomQ = qmul(yaw, qaxis([0, 0, 1], c.luff)), pin = R([2.35, 3.24, 0]), B = (p: Vec3): Vec3 => add(pin, qrot(boomQ, [S * p[0], S * p[1], S * p[2]])), L0 = 7 + 6 * c.bays;
    at(pin, boomQ, S); put('foot', M); for (let i = 0; i < c.bays; i++) { at(B([7 + 6 * i, 0, 0]), boomQ, S); put('bay', M); } at(B([L0, 0, 0]), boomQ, S); put('tip', M);
    const top = R([-4.7, 10.82 - low, 0]), head = B([L0 + 5.05, 1.05, 0]), side = qrot(yaw, [0, 0, 1]), along = unit(sub(head, top)), far = Math.hypot(...sub(head, top)), harp = add(top, [along[0] * Math.min(7 * S, 0.3 * far), along[1] * Math.min(7 * S, 0.3 * far), along[2] * Math.min(7 * S, 0.3 * far)] as Vec3), off = (p: Vec3, z: number): Vec3 => add(p, [side[0] * z * S, side[1] * z * S, side[2] * z * S]);
    for (let i = 0; i < 6; i++) rope(off(top, -0.36 + 0.144 * i), off(harp, -0.30 + 0.12 * i), 0.017 * S); at(harp, qmul(yaw, qaxis(Y, Math.PI / 2)), 1.55 * S, 0.72 * S, 0.72 * S); put('bar', M);
    for (const z of [-0.62, 0.62]) rope(off(harp, z), off(head, z), 0.036 * S);
    rope(R([0.95, 3.61 - low, 0.1]), B([L0 + 5.72, 0.86, 0.1]), 0.016 * S); rope(R([-0.4, 3.59 - low, -0.1]), B([L0 + 5.72, 0.86, -0.1]), 0.016 * S);
    // ---- the hook, on as many falls of rope as it has wheels for
    const hookQ = qmul(c.tilt, yaw), H = (p: Vec3): Vec3 => add(c.hook, qrot(hookQ, [S * p[0], S * p[1], S * p[2]])), wheels = (x: number, z: number): Vec3 => add(c.tip, qrot(yaw, [S * x, 0, S * z])); at(c.hook, hookQ, S); put('hook', M);
    for (let i = 0; i < 5; i++) { const z = -0.30 + 0.15 * i, t = -0.40 + 0.16 * i; rope(H([0.49, 2.45, z]), wheels(0.49, t), 0.0175 * S); rope(H([-0.49, 2.45, z]), wheels(-0.49, t + 0.16), 0.0175 * S); }
    // ---- the frame under it, and the slings it hangs in
    const f = c.frame, k = 1 + 0.45 * (S - 1), P = (p: Vec3): Vec3 => add(f.p, qrot(f.q, p)), ahead = qrot(hookQ, [1, 0, 0]);
    for (const z of [-f.b, f.b]) { at(P([0, 0, z]), f.q, 2 * f.a, k, k); put('bar', M); } const turn = qmul(f.q, qaxis(Y, Math.PI / 2)), last = f.cross - 1;
    for (let i = 0; i <= last; i++) {
      const x = -f.a + 2 * f.a * i / last; at(P([x, 0, 0]), turn, 2 * f.b, 0.8 * k, 0.8 * k); put('bar', M);
      for (const z of [-f.b, f.b]) { const e = P([x, 0.33 * k, z]); at(P([x, 0, z]), f.q, k); put('node', M); if (i === 0 || i === last || (last > 3 && i % 2 === 0)) { const d = sub(e, c.hook), s = d[0] * ahead[0] + d[2] * ahead[2] > 0 ? 1 : -1; rope(H([s * 0.34, 0.02, 0]), e, 0.026 * k); } }
    }
    for (const s of c.slings) rope(s.from, s.to, 0.015);
    // ---- the platform: beams, a plate over them, an eye at both ends of every beam
    if (c.deck) {
      const d = c.deck, D = (p: Vec3): Vec3 => add(d.p, qrot(d.q, p)), cross1 = qmul(d.q, qaxis(Y, Math.PI / 2)), back = qmul(d.q, qaxis(Y, -Math.PI / 2)), nx = Math.max(1, Math.round(2 * d.a / 1.2)), nz = Math.max(1, Math.round(2 * d.b / 1.2)), sx = 2 * d.a / nx / 1.2, sz = 2 * d.b / nz / 1.2;
      for (let i = 0; i < d.beams; i++) { const x = -d.a + 0.2 + (2 * d.a - 0.4) * i / (d.beams - 1), y = -PLATE - BEAM / 2; at(D([x, y, 0]), cross1, 2 * d.b, 1, 1); put('beam', M); at(D([x, y, -d.b]), cross1, 1); put('lug', M); at(D([x, y, d.b]), back, 1); put('lug', M); }
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { at(D([-d.a + (i + 0.5) * 1.2 * sx, -PLATE, -d.b + (j + 0.5) * 1.2 * sz]), d.q, sx, 1, sz); put('deck', M); }
    }
  }

  function sync(key: string, l: Lot): boolean {
    let geo: THREE_NS.BufferGeometry = cord, mats: THREE_NS.Material | THREE_NS.Material[] = wire;
    if (key !== 'rope') { const name = `crane_${key.replace('~', '')}`, g = kits.geometry(name, LOOKS[name].dims); if (!g) return false; geo = g.geo; mats = kits.materials(g.mats); }
    if (l.cap < l.n || l.geo !== geo) {
      if (l.ready) scene.remove(l.mesh); l.mesh.dispose(); const cap = Math.max(1, Math.ceil(l.n * 1.2)), m = new THREE.InstancedMesh(geo, alias(mats, 'copies'), cap); shaded(THREE, m, 'copies'); l.mesh = m; l.cap = cap; l.geo = geo; l.ready = false; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (key.endsWith('~')) { m.matrixAutoUpdate = false; m.matrix.copy(F); }
      m.count = 1; m.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0)); void warm([m]).then(() => { if (l.mesh !== m) return; scene.add(m); l.ready = true; sign = ''; });      // (its shaders first: a picture that has to wait for them stands still)
    }
    if (!l.ready) return false; const a = l.mesh.instanceMatrix.array as Float32Array; a.set(l.list.subarray(0, 16 * l.n)); l.mesh.count = l.n; l.mesh.visible = l.n > 0; l.mesh.instanceMatrix.needsUpdate = true; return true;
  }
  const rafts = new Map<string, { geo: THREE_NS.BufferGeometry; mats: string[] }>();
  function raft(dims: Vec3) {
    const [L, h, B] = dims, key = `${dims.map((x) => x.toFixed(3))}|${kits.quality}`, had = rafts.get(key); if (had) return had; const kit = (n: string) => kits.geometry(`crane_${n}`, LOOKS[`crane_${n}`].dims), beam = kit('beam'), lug = kit('lug'), deck = kit('deck'); if (!beam || !lug || !deck) return null;
    const all: { g: THREE_NS.BufferGeometry; mats: string[]; m: THREE_NS.Matrix4 }[] = [], a = L / 2, b = B / 2, n = Math.max(2, Math.round(L / 1.3) + 1), nx = Math.max(1, Math.round(L / 1.2)), nz = Math.max(1, Math.round(B / 1.2)), T = h / 2, turn = qaxis(Y, Math.PI / 2), back = qaxis(Y, -Math.PI / 2), add1 = (k: { geo: THREE_NS.BufferGeometry; mats: string[] }) => all.push({ g: k.geo, mats: k.mats, m: M.clone() });
    for (let i = 0; i < n; i++) { const x = -a + 0.2 + (L - 0.4) * i / (n - 1), y = T - PLATE - BEAM / 2; at([x, y, 0], turn, B, 1, 1); add1(beam); at([x, y, -b], turn, 1); add1(lug); at([x, y, b], back, 1); add1(lug); }
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { at([-a + (i + 0.5) * L / nx, T - PLATE, -b + (j + 0.5) * B / nz], { x: 0, y: 0, z: 0, w: 1 }, L / nx / 1.2, 1, B / nz / 1.2); add1(deck); }
    const mats = Array.from(new Set(all.flatMap((x) => x.mats))), runs = mats.map(() => [] as number[]), out = new THREE.BufferGeometry(), nv = all.reduce((s, x) => s + x.g.getAttribute('position').count, 0), R3 = new THREE.Matrix3(); let v0 = 0;
    const first = all[0].g; for (const name of Object.keys(first.attributes)) { const s = first.getAttribute(name) as THREE_NS.BufferAttribute; out.setAttribute(name, new THREE.BufferAttribute(new (s.array.constructor as Float32ArrayConstructor)(nv * s.itemSize), s.itemSize, s.normalized)); }
    for (const { g, mats: mine, m } of all) {
      const c = g.getAttribute('position').count; for (const name of Object.keys(first.attributes)) { const s = g.getAttribute(name) as THREE_NS.BufferAttribute | undefined, d = out.getAttribute(name) as THREE_NS.BufferAttribute; if (s) (d.array as Float32Array).set(s.array as Float32Array, v0 * d.itemSize); }
      const p = out.getAttribute('position'), r = out.getAttribute('normal'); R3.getNormalMatrix(m); for (let i = v0; i < v0 + c; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); p.setXYZ(i, v.x, v.y, v.z); v.fromBufferAttribute(r, i).applyMatrix3(R3).normalize(); r.setXYZ(i, v.x, v.y, v.z); }
      const idx = g.getIndex()!; for (const q1 of g.groups) { const to = runs[mats.indexOf(mine[q1.materialIndex ?? 0])]; for (let i = q1.start; i < q1.start + q1.count; i++) to.push(idx.getX(i) + v0); } v0 += c;
    }
    const idx: number[] = []; runs.forEach((r, i) => { out.addGroup(idx.length, r.length, i); for (const x of r) idx.push(x); }); out.setIndex(idx); out.computeBoundingBox(); out.computeBoundingSphere(); const got = { geo: out, mats }; rafts.set(key, got); return got;
  }
  const mark = (c: Crane) => { const r = (x: number) => Math.round(x * 2000); let s = `${r(c.run)}|${r(c.luff)}|${c.hook.map(r)}|${c.frame.p.map(r)}|${r(c.frame.q.y)}|${kits.quality}|`; if (c.deck) s += `${c.deck.p.map(r)}|${r(c.deck.q.x)}|${r(c.deck.q.y)}|${r(c.deck.q.z)}|`; for (let i = 0; i < c.slings.length; i += 3) s += r(c.slings[i].to[0] + 1.7 * c.slings[i].to[1] + 2.3 * c.slings[i].to[2]) + ','; return s; };
  return {
    get shown() { return shown; }, raft,
    fetch() { for (const n of NAMES) kits.geometry(`crane_${n}`, LOOKS[`crane_${n}`].dims); },
    update(c, ground) {
      if (!c) { if (!shown) return false; shown = false; sign = ''; lots.forEach((l) => { l.mesh.visible = false; }); return true; }
      const now = mark(c); if (shown && now === sign) { let wait = false; lots.forEach((l) => { if (l.n && !l.ready) wait = true; }); if (!wait) return false; } sign = now; shown = true; lay(c, ground); lots.forEach((l, key) => { if (l.n) sync(key, l); else l.mesh.visible = false; }); return true;
    },
    drop() { lots.forEach((l) => { scene.remove(l.mesh); l.mesh.dispose(); }); lots.clear(); rafts.forEach((r) => r.geo.dispose()); cord.dispose(); wire.dispose(); shown = false; },
  };
}
