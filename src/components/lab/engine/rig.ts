// The camera. OrbitControls carries it along and zooms; turning it is done here, because it has to go on where an orbit would end, which is at the ground. There the
// camera stays where it is and looks up instead, as far as straight overhead, and it never goes under the floor. With the keys (W A S D or the arrows) it is walked about;
// on foot (see `walk`) it looks round from where it stands, at the height of a person's eyes, goes up steps and does not go through walls.
import type * as THREE_NS from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

type T3 = typeof THREE_NS;
export interface RigEnv {
  floor(x: number, z: number): number;                       // how high the ground is there
  near(): number;                                            // how close to it the camera may come
  bound(): number;                                           // how far from the middle it may be walked, m
  button(): number;                                          // which mouse button turns the view (0 left, 2 right)
  calm: boolean;                                             // no gliding to a stop
  mine?(): boolean;                                          // the arrows with Shift belong to somebody else just now
  under(x: number, y: number, z: number): number | null;     // on foot: the height of whatever is underfoot, from the height y down
  wall(x: number, y: number, z: number, dx: number, dz: number, far: number): number;      // and how far it is to a wall that way
}
export interface Rig { update(dt: number): void; reset(): void; readonly active: boolean; readonly moving: boolean; readonly tilt: number; walk(on: boolean, at?: [number, number, number]): void; readonly walking: boolean; stick(x: number, y: number): void; halt(): void; dispose(): void }
const EYE = 1.62, STEP = 0.42, clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const WAY: Record<string, [number, number]> = { w: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };

export function createRig(THREE: T3, camera: THREE_NS.PerspectiveCamera, controls: OrbitControls, canvas: HTMLCanvasElement, o: RigEnv): Rig {
  controls.enableRotate = false; controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI;
  let vt = 0, vp = 0, tilt = 0, turning = -1, lx = 0, ly = 0, walking = false, feet = 0, fast = false; const down = new Set<number>(), keys = new Set<string>(), go = new THREE.Vector2(), pad = new THREE.Vector2(), arm = new THREE.Vector3(), S = new THREE.Spherical(), p = new THREE.Vector3(), was = { d: 0, maxD: 0, minD: 0 };
  const turn = (e: PointerEvent) => { const k = 2 * Math.PI / Math.max(200, canvas.clientHeight) * (walking ? 0.55 : 1); vt -= (e.clientX - lx) * k; vp -= (e.clientY - ly) * k; lx = e.clientX; ly = e.clientY; };
  const onDown = (e: PointerEvent) => {
    down.add(e.pointerId); if (e.pointerType === 'touch' ? down.size > 1 : turning >= 0) { turning = -1; return; } if (!controls.enabled || (e.pointerType !== 'touch' && (e.button !== o.button() || e.ctrlKey || e.metaKey || e.shiftKey))) return; turning = e.pointerId; lx = e.clientX; ly = e.clientY;
  };
  const onMove = (e: PointerEvent) => { if (e.pointerId !== turning) return; if (!controls.enabled) { turning = -1; return; } turn(e); };
  const onUp = (e: PointerEvent) => { down.delete(e.pointerId); if (e.pointerId === turning) turning = -1; };
  const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey;
  const onKey = (e: KeyboardEvent) => { fast = e.shiftKey; const k = e.key.toLowerCase(); if (!WAY[k] || typing(e)) return; if (k.startsWith('arrow')) { if (e.shiftKey && o.mine?.()) return; if (e.target instanceof HTMLElement && e.target !== document.body && e.target !== canvas && !canvas.contains(e.target) && e.target.closest('[role="listbox"], [role="tablist"], [role="menu"], [role="slider"]')) return; e.preventDefault(); } keys.add(k); };
  const onKeyUp = (e: KeyboardEvent) => { fast = e.shiftKey; keys.delete(e.key.toLowerCase()); }, onBlur = () => { keys.clear(); down.clear(); turning = -1; };
  canvas.addEventListener('pointerdown', onDown); window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp); window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', onBlur);
  const look = () => { camera.lookAt(controls.target); if (tilt) camera.rotateX(tilt); };
  const lowest = (x: number, z: number) => o.floor(x, z) + o.near();
  // how far down the orbit goes before the camera stands on the ground
  function bottom(from: number, to: number): number { let a = from, b = to; for (let i = 0; i < 14; i++) { const m = (a + b) / 2; p.setFromSphericalCoords(S.radius, m, S.theta).add(controls.target); if (p.y >= lowest(p.x, p.z)) a = m; else b = m; } return a; }
  function step(dt: number) {                              // the keys: the camera and what it looks at go along together, over the lie of the land
    let x = pad.x, y = pad.y; for (const k of Array.from(keys)) { x += WAY[k][0]; y += WAY[k][1]; } const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } const k = 1 - Math.exp(-dt * (l ? 9 : 12)); go.x += (x - go.x) * k; go.y += (y - go.y) * k; if (go.lengthSq() < 1e-5) { go.set(0, 0); return; }
    arm.copy(controls.target).sub(camera.position); const r = arm.length(); arm.y = 0; if (arm.lengthSq() < 1e-8) arm.set(0, 0, -1).applyQuaternion(camera.quaternion).setY(0); arm.normalize(); const speed = (walking ? 1.9 : clamp(r * 0.45, 2.2, 18)) * (fast ? 2.4 : 1) * dt; let dx = (arm.x * go.y - arm.z * go.x) * speed, dz = (arm.z * go.y + arm.x * go.x) * speed;
    if (walking) { const d = Math.hypot(dx, dz); if (d > 1e-7) { for (const h of [0.56, 0.9, 1.45]) { const free = o.wall(camera.position.x, feet + h, camera.position.z, dx / d, dz / d, d + 0.32) - 0.32; if (free < d) { const X = o.wall(camera.position.x, feet + h, camera.position.z, Math.sign(dx), 0, Math.abs(dx) + 0.32) - 0.32, Z = o.wall(camera.position.x, feet + h, camera.position.z, 0, Math.sign(dz), Math.abs(dz) + 0.32) - 0.32; dx = Math.sign(dx) * clamp(X, 0, Math.abs(dx)); dz = Math.sign(dz) * clamp(Z, 0, Math.abs(dz)); } } } }
    const c = camera.position, t = controls.target, f0 = o.floor(t.x, t.z), nx = t.x + dx, nz = t.z + dz, R = o.bound(); if (Math.hypot(c.x + dx, c.z + dz) > R && Math.hypot(c.x + dx, c.z + dz) > Math.hypot(c.x, c.z)) return; const c0 = o.floor(c.x, c.z); c.x += dx; c.z += dz; t.x = nx; t.z = nz; if (!walking) { t.y += o.floor(nx, nz) - f0; c.y += o.floor(c.x, c.z) - c0; }
  }
  // What the camera looks at stays where there is something to look at: not under the ground, not far up in the air and not beyond the edge. Shifting the view could
  // take it there, and from there the camera cannot come closer to anything (it stops at the ground first), which felt like the zoom being stuck.
  function tether() {
    const t = controls.target, c = camera.position, R = o.bound(), d = Math.hypot(t.x, t.z); if (d > R) { const k = R / d - 1, dx = t.x * k, dz = t.z * k; t.x += dx; t.z += dz; c.x += dx; c.z += dz; }
    const f = o.floor(t.x, t.z), top = f + Math.max(12, controls.maxDistance * 0.75), dy = t.y < f ? f - t.y : t.y > top ? top - t.y : 0; if (dy) { t.y += dy; c.y += dy; }
  }
  function onFoot(dt: number) {                            // stand on whatever is underfoot: the ground, a porch, the next tread of a stair
    const c = camera.position; let g = o.floor(c.x, c.z); for (const [x, z] of [[0, 0], [0.13, 0.05], [-0.13, -0.05], [0.05, -0.13], [-0.05, 0.13]]) g = Math.max(g, o.under(c.x + x, feet + STEP + 0.05, c.z + z) ?? -1e9); feet += (g - feet) * (1 - Math.exp(-dt * (g > feet ? 11 : 9))); const y = feet + EYE - c.y; c.y += y; controls.target.y += y;
  }
  function update(dt: number) {
    if (turning >= 0 && !controls.enabled) turning = -1; const still = o.calm ? 1 : 1 - Math.pow(0.92, Math.min(dt, 0.1) * 60); controls.update(); step(dt); if (walking) onFoot(dt); else tether();
    const a = vt * still; let b = vp * still; vt -= a; vp -= b; if (Math.abs(vt) < 1e-6) vt = 0; if (Math.abs(vp) < 1e-6) vp = 0; arm.copy(camera.position).sub(controls.target); S.setFromVector3(arm);
    if (walking) { S.theta += a; S.makeSafe(); arm.setFromSpherical(S); controls.target.copy(camera.position).sub(arm); tilt = clamp(tilt + b, -1.52 - (S.phi - Math.PI / 2), 1.55 - (S.phi - Math.PI / 2)); look(); return; }
    if (a) { if (tilt > 0.002) { S.theta += a; arm.setFromSpherical(S); controls.target.copy(camera.position).sub(arm); } else S.theta += a; }      // (looking up from the ground it turns where it stands)
    if (b < 0 && tilt > 0) { const t = Math.min(tilt, -b); tilt -= t; b += t; }
    if (b) { const to = clamp(S.phi + b, 1e-4, Math.PI - 1e-4); p.setFromSphericalCoords(S.radius, to, S.theta).add(controls.target); if (b > 0 && p.y < lowest(p.x, p.z)) { const end = bottom(S.phi, to); tilt += to - end; S.phi = end; } else S.phi = to; }
    tilt = clamp(tilt, 0, Math.max(0, Math.PI - 0.012 - S.phi)); S.makeSafe(); camera.position.setFromSpherical(S).add(controls.target); const y = lowest(camera.position.x, camera.position.z); if (camera.position.y < y) camera.position.y = y; look();
  }
  return {
    update, get active() { return turning >= 0 || down.size > 1; }, get moving() { return go.lengthSq() > 0 || vt !== 0 || vp !== 0; }, get tilt() { return tilt; }, get walking() { return walking; },
    reset() { tilt = vt = vp = 0; go.set(0, 0); }, halt() { keys.clear(); pad.set(0, 0); }, stick(x, y) { pad.set(x, y); },
    walk(on, at) {
      if (on === walking) return; walking = on; tilt = vt = vp = 0; const c = camera.position, t = controls.target; if (on) { was.d = c.distanceTo(t); was.maxD = controls.maxDistance; was.minD = controls.minDistance; arm.copy(t).sub(c).setY(0); if (arm.lengthSq() < 1e-6) arm.set(0, 0, -1); arm.normalize(); if (at) c.set(...at); feet = Math.max(o.under(c.x, (at ? at[1] : c.y) + 0.3, c.z) ?? -1e9, o.floor(c.x, c.z)); c.y = feet + EYE; t.copy(c).addScaledVector(arm, 2); controls.minDistance = 0.1; controls.enableZoom = controls.enablePan = false; }
      else { controls.enableZoom = controls.enablePan = true; controls.maxDistance = was.maxD; controls.minDistance = was.minD; arm.set(0, 0, -1).applyQuaternion(camera.quaternion).setY(0).normalize(); const d = clamp(was.d, 6, was.maxD * 0.5); t.copy(c).addScaledVector(arm, d * 0.8); t.y = o.floor(t.x, t.z) + 1; c.addScaledVector(arm, -d * 0.2); c.y = Math.max(c.y, o.floor(c.x, c.z)) + d * 0.28; }
    },
    dispose() { canvas.removeEventListener('pointerdown', onDown); window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp); window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur); },
  };
}
