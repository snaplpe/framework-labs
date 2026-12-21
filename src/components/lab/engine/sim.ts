// The 3D Lab's physics: rigid bodies (Rapier) plus a beam-theory stress solver.
//
// Nothing in this file touches the DOM or the renderer, and it imports nothing
// at run time, so the same file runs headless under Node for testing
// (tools/lab/tests).
//
// How stress is found. Every frame the solver reads the contact forces Rapier
// actually resolved on each member and builds the internal force diagrams along
// its length: bending moment about both axes, shear both ways and axial force,
// with the member's own weight and inertia included (d'Alembert). From those:
//   fibre stress   sigma(y, z) = N / A - Mz * y / Izz - My * z / Iyy   (tension positive)
//                  for sections with a product of inertia (angles, Z-purlins) the full unsymmetric form is used,
//                  so they are stressed, and lean, the way they really do
//   shear stress   tau = V / Av
//   buckling       a member in compression is checked against its Euler load, pi^2 E Imin / L^2 (pin-ended strut)
//   shape          curvature = M / EI (+ any permanent plastic curvature), integrated twice
// Tension and compression are compared with their own strengths, which matters for concrete, stone,
// cast iron and glass: they crack on the stretched side long before they crush.
// The member's collision shape follows the solved shape, so loads sit in the sag.
//
// What happens at the limit depends on the material:
//   brittle (timber, boards, stone, glass, cast iron, composites): it snaps where the stress peaked
//   ductile (steel, aluminium, PVC, reinforced concrete): the outer fibres yield at 100%; once the
//     whole section has yielded (the plastic moment) a hinge forms and the member bends permanently
//
// The parts themselves (materials, cross-sections, sizes) are data in parts.ts and are handed to createSim.

import type RAPIER from '@dimforge/rapier3d-compat';
import type { Fixing, Material, MemberKind, MemberSpec, Section, SolidKind, SolidSpec } from './parts';

type Rapier = typeof RAPIER;
export interface Catalogue {
  MEMBERS: Record<MemberKind, MemberSpec>; SOLIDS: Record<SolidKind, SolidSpec>; MATERIALS: Record<string, Material>;
  scaleSection(s: Section, sy: number, sz: number): Section;
  fixingFor(a: Material, b: Material | null): Fixing;
}

const G = 9.81;
export const NS = 24;                 // station intervals along a member
const CONTACT_HZ = 480;               // stiffness of contacts, as the natural frequency of the lighter body on the contact
const MAX_V = 25, MAX_W = 40;         // the fastest anything may move or spin, m/s and rad/s (a fall from 30 m ends at 24 m/s)
const MAX_TIP = 30;                    // the fastest the far end of a tumbling part may sweep, m/s: long things turn slowly
const U_MAX = 5;                      // the highest utilisation reported: past this a part is breaking, not carrying
const MAX_DV = 0.35;                   // the most speed anything may gain in one physics step, m/s (gravity gives 0.08)
const FIX = 0.7;                      // fixings as built on site against the catalogue value of the fasteners
const HIT = 3;                        // an instantaneous force this many times over capacity is a blow, and breaks at once
const SNAP_HOLD = 0.1;                // a brittle member breaks after this long over its strength, s
const ROLL = 0.03;                    // rolling resistance of a round bar, as a fraction of its weight
const FOLLOW = 0.3;                  // how fast the collision shape may move to follow the bend, m/s
const DT = 1 / 120;                   // fixed physics step
const TAU = 0.09;                     // smoothing time for the force diagrams, seconds
const PLASTIC_RATE = 0.8;             // hinge rotation speed: curvature per second per unit of overload
const GRIP = 0.4;                     // friction between two parts pressed together at a fixing
const LINK_SLIP = 0.012;              // fasteners that have been dragged this far out of line have failed, whatever the sums say, metres
const LINK_HOLD = 0.2;                // and a connection this long over its capacity before it lets go, seconds
const BUCKLE_HOLD = 0.25;             // a strut has to stay over its buckling load this long before it gives way, seconds

export type Vec3 = [number, number, number];
export interface Quat { x: number; y: number; z: number; w: number }
const QI: Quat = { x: 0, y: 0, z: 0, w: 1 };

export const PLATFORM = { x: 32, z: 20, thick: 0 };   // the work slab is flush with the lab floor: it is a painted surface, not a step,
                                                      // so hiding it during a simulation or a scene change moves nothing and breaks nothing
export const FLOOR = 160;             // the lab floor around the platform, metres square

// ---- small vector helpers (plain arrays) ----
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function qrot(q: Quat, v: Vec3): Vec3 {
  const { x, y, z, w } = q, [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + y * tz - z * ty, vy + w * ty + z * tx - x * tz, vz + w * tz + x * ty - y * tx];
}
function qmul(a: Quat, b: Quat): Quat {
  return { x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
           z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z };
}
const qaxis = (ax: Vec3, ang: number): Quat => { const s = Math.sin(ang / 2); return { x: ax[0] * s, y: ax[1] * s, z: ax[2] * s, w: Math.cos(ang / 2) }; };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---- what the rest of the app sees ----
interface Carried {
  held: boolean; ghost: boolean; releasing: boolean; lowering: number | null; relT: number;
  target: Vec3; restY: number; grabX: number; released: number; born: number;
}
interface Common extends Carried {
  id: number; label: string; mat: Material; body: RAPIER.RigidBody; mass: number;
  half: Vec3; off: Vec3;  // bounding box: half sizes, and its centre measured from the body's origin (the centroid)
  pv: Vec3;             // its velocity at the last reading (for its acceleration)
  ext: Contact[];       // forces put on it this frame from outside the physics: wind, water (a simulation sets these)
  k: { s: number; e: number };   // what is left of its strength and of its stiffness, 0..1 (fire lowers them)
  fire: FireState | null;        // how hot and how burnt it is, once a fire simulation has touched it
  hits: Hit[];                   // blows it took during this frame (see strike())
  freed: number;                 // when a fixing on it was last undone or broke
  load: number;         // contact force on it, N
  sigma: number;        // peak stress, Pa
  maxUtil: number;      // peak stress as a share of the material's strength
}
export interface Block extends Common {
  kind: SolidKind; shape: 'box' | 'cyl'; dims: Vec3; scale: Vec3;
  checked: boolean;       // made of one material, so its crushing stress means something
  breaks: number;         // a window or door: the force through it that breaks it, N (0: it does not break)
  hit: number;            // how hard it was last struck, as a multiple of what would break it
  broken: boolean; overT: number;
}
interface Seg { c: RAPIER.Collider; xc: number; yo: number; zo: number; q0: Quat | null; y: number; z: number; s: number }
export interface Member extends Common {
  kind: MemberKind; sec: Section; L: number; piece: boolean;
  hot: number;                              // how long it has been loaded past its strength, s (a heavy overload counts for more)
  tearK: number;                            // the station where a hinge has folded as far as the metal will stretch (-1: none)
  blow: number;                             // the force on it this instant as a multiple of its strength, when that is a blow (else 0)
  roll: number;                             // a round bar or tube: its radius, m (0 for every other section)
  scale: [number, number]; fullL: number;   // how the profile was resized (height, width), and the length it was made at
  uo: number;                               // where this piece started along the original member (keeps the grain continuous across a break)
  xs: Float32Array;                         // station positions along the member
  Mz: Float32Array; My: Float32Array;       // bending moments (from forces along y, along z)
  N: Float32Array;                          // axial force, tension positive
  Vy: Float32Array; Vz: Float32Array;       // shear forces
  v: Float32Array; w: Float32Array;         // deflected shape along y and z (elastic + permanent)
  kpz: Float32Array; kpy: Float32Array;     // permanent (plastic) curvature
  util: Float32Array;                       // governing utilisation at each station
  maxK: number; mode: Mode;                 // where the peak is, and which check governs there
  cap: number;                              // the strength `sigma` is being compared with, Pa
  tension: number; tensionK: number; tensionAt: [number, number];   // peak tensile stress, its station, and the fibre of the section it is in (y, z)
  axial: number; Pcr: number;               // axial force (compression negative) and the Euler buckling load, N
  overT: number; buckled: boolean;          // how long it has been over its buckling load; whether it has given way
  defl: number;                             // sag right now, m
  set: number;                              // permanent sag left by yielding, m
  yielded: boolean;
  segs: Seg[];
}
export type Mode = 'bending' | 'compression' | 'shear' | 'buckling';
export type Part = Block | Member;
export const isMember = (o: Part): o is Member => 'sec' in o;

export interface Contact { p: Vec3; f: Vec3; F: number; other: number }
// A blow: a contact force far above anything static, on a body whose speed changed sharply in the same physics step.
export interface Hit { F: number; p: Vec3; f: Vec3; striker: Part | null; vpre: Vec3 }
// Two parts fixed together (or one part fixed down to the platform, b = null). The fixing is rigid until the force through it
// passes what its fasteners can take; then it lets go.
export interface Link {
  id: number; a: Part; b: Part | null; joint: RAPIER.ImpulseJoint;
  pa: Vec3; na: Vec3;                 // where it is and which way it faces (from a towards b), in a's own frame
  pb: Vec3;                           // the same point in b's frame (the world's, for the platform): the two drift apart as the fixing gives
  len: number;                        // how long the two parts touch, m
  fixing: Fixing; count: number;      // what it is fixed with, and how many
  Tcap: number; Vcap: number; Mcap: number;
  F: Vec3; M: Vec3;                   // force and moment passing through it, on a (world axes, smoothed)
  Fi: Vec3; Mi: Vec3;                 // the same, at this instant
  tension: number; shear: number; moment: number; util: number; overT: number;
}
export type SimEvent =
  | { type: 'strike'; point: Vec3; label: string }
  | { type: 'blast'; point: Vec3; label: string }
  | { type: 'burnt'; point: Vec3; label: string }
  | { type: 'ignite'; point: Vec3; label: string }
  | { type: 'unlink'; point: Vec3; a: string; b: string; fixing: Fixing; count: number; how: 'pulled out' | 'sheared off' | 'levered off'; force: number; cap: number }
  | { type: 'fracture'; point: Vec3; sigma: number; cap: number; label: string; mode: Mode; mat: Material; parts: Member[] }
  | { type: 'yield'; point: Vec3; label: string; mat: Material; part: Member }
  | { type: 'buckle'; point: Vec3; label: string; force: number; Pcr: number; part: Member }
  | { type: 'shatter'; point: Vec3; label: string; force: number; cap: number }
  | { type: 'crush'; point: Vec3; label: string; sigma: number; mat: Material; parts: Block[] }
  | { type: 'lost'; label: string };

export interface Sim {
  world: RAPIER.World; objects: Part[]; links: Link[]; events: SimEvent[]; held: Part | null; time: number; contacts: Contact[]; forceScale: number;
  addBlock(pos: Vec3, quat?: Quat, kind?: SolidKind, scale?: Vec3): Block;
  addMember(kind: MemberKind, pos: Vec3, quat?: Quat, L?: number, vel?: { lin: Vec3; ang: Vec3 } | null, uo?: number, scale?: [number, number], fullL?: number): Member;
  remove(obj: Part): void;
  attach(obj: Part, toPlatform?: boolean, reach?: number): Link[];   // fix it to every part it touches or is within `reach` of (or, touching none, to the platform)
  link(a: Part, b: Part | null, at: Vec3, normal: Vec3, len: number): Link;   // put back a fixing that is known (restoring a saved scene)
  assemble(parts: Part[], reach?: number, founded?: Part[]): void;                     // fix a set of parts just placed to each other wherever they touch, before anything has moved
  detach(obj: Part): number;
  linkPoint(l: Link): Vec3;
  groupOf(obj: Part): Part[];                             // it and everything fixed to it, directly or through other parts
  clear(): void;
  raycast(o: Vec3, d: Vec3, exclude?: Part | null): { obj: Part | null; point: Vec3; normal: { x: number; y: number; z: number } } | null;
  worldHalfHeight(obj: Part): number;
  restHeight(obj: Part, cx: number, cz: number): number | null;
  grab(obj: Part, worldPoint?: Vec3 | null, also?: Part[]): void;   // `also`: other parts (and what they are fixed to) that travel with it
  moveHeld(target: Vec3, restY?: number): void;
  release(): void;
  rotateHeld(mode: 'yaw' | 'roll' | 'pitch', angle?: number): void;
  memberPoint(obj: Member, k: number, y?: number, z?: number): Vec3;
  fibreStress(obj: Member, k: number, y: number, z: number): number;
  frozen: boolean;
  hazard: Hazard | null;                                  // the disaster being simulated, if any
  ground: RAPIER.RigidBody;                               // the platform and the floor: one body, moved by an earthquake
  moveGround(to: Vec3): void;                             // where the ground should be after the next physics step
  shatter(obj: Block, why?: string): void;                // break a window, door or panel's glass
  burn(obj: Part): void;                                  // a part burnt away to nothing
  setFrozen(on: boolean): void;                           // freeze: nothing moves or falls until it is switched off; parts can still be carried and set down
  step(frameDt: number): void;
  free(): void;
}

// A part in a fire: its temperature, whether it is alight, and how deep the char has gone.
export interface FireState { T: number; burning: boolean; since: number; char: number; out: boolean }
// A simulated disaster. `step` runs before every physics step (to move the ground); `frame` runs once per frame, before the
// physics, and puts its forces on the parts (Part.ext, and the same forces on their bodies).
export interface Hazard { step(dt: number): void; frame(dt: number): void }

export function createSim(R: Rapier, cat: Catalogue): Sim {
  const { MEMBERS, SOLIDS, MATERIALS } = cat;
  const world = new R.World({ x: 0, y: -G, z: 0 });
  world.timestep = DT;
  world.numSolverIterations = 14;
  // Contacts are springs whose stiffness follows the lighter body, so at the default 30 Hz a tonne set on a brick pushes the brick
  // into the floor. At 480 Hz a brick under a tonne gives 1.5 mm.
  world.integrationParameters.contact_natural_frequency = CONTACT_HZ;

  const ground = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
  // The slab and the lab floor around it: one flush surface at y = 0. It is laid as a grid of 8 x 6 m flags rather than one
  // big cuboid, because Rapier against a face tens of metres across goes quietly wrong twice over: contactCollider (which
  // attach() and anchor() lean on) stops reporting resting contact, and the contact manifold under a small foot collapses
  // toward a point, so a strut that should stand clamped stands pinned. Flags the size of the old 8 x 6 platform behave.
  // A tile is centred on the origin, so nothing in the middle of the work slab stands on a seam.
  for (let gx = -10; gx <= 10; gx++) for (let gz = -13; gz <= 13; gz++)
    world.createCollider(R.ColliderDesc.cuboid(4, 0.15, 3)
      .setTranslation(gx * 8, -0.15, gz * 6).setFriction(0.75).setRestitution(0.02), ground);

  // Rapier's stored contact impulse is slightly larger than force x dt (solver sub-stepping),
  // so measure the ratio once on a 1 kg cube at rest and divide it out.
  let forceScale = 1;
  {
    const w = new R.World({ x: 0, y: -G, z: 0 }); w.timestep = DT; w.numSolverIterations = world.numSolverIterations; w.integrationParameters.contact_natural_frequency = CONTACT_HZ;
    w.createCollider(R.ColliderDesc.cuboid(2, 0.1, 2).setTranslation(0, -0.1, 0));
    const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 0.25, 0).setCanSleep(false));
    const c = w.createCollider(R.ColliderDesc.cuboid(0.25, 0.25, 0.25).setMass(1), b);
    for (let i = 0; i < 60; i++) w.step();
    let imp = 0;
    w.contactPairsWith(c, (o) => w.contactPair(c, o, (m) => { for (let i = 0; i < m.numContacts(); i++) imp += m.contactImpulse(i); }));
    if (imp > 0) forceScale = clamp(G * DT / imp, 0.5, 1.5);
    w.free();
  }

  const objects: Part[] = [], events: SimEvent[] = [], contacts: Contact[] = [], links: Link[] = [];
  const byBody = new Map<number, Part>();
  let nextId = 1, acc = 0;

  function register<T extends Part>(obj: T): T {
    objects.push(obj); byBody.set(obj.body.handle, obj); if (sim.frozen) obj.body.setBodyType(R.RigidBodyType.Fixed, true);
    // it reports any contact force far beyond its own weight: that is how a blow is noticed in the step it happens
    for (let i = 0; i < obj.body.numColliders(); i++) { const c = obj.body.collider(i); c.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS); c.setContactForceEventThreshold(Math.max(2000, 15 * obj.mass * G)); }
    return obj;
  }

  function bodyDesc(pos: Vec3, quat: Quat) {
    return R.RigidBodyDesc.dynamic().setTranslation(pos[0], pos[1], pos[2]).setRotation(quat)
      .setCanSleep(false).setCcdEnabled(true).setLinearDamping(0.04).setAngularDamping(0.25);
  }
  const qinv = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
  const carried = (): Carried & { pv: Vec3; ext: Contact[]; k: { s: number; e: number }; fire: FireState | null; hits: Hit[]; freed: number } => ({ pv: [0, 0, 0], ext: [], k: { s: 1, e: 1 }, fire: null, hits: [], freed: -1,  held: false, ghost: false, releasing: false, lowering: null, relT: 0, target: [0, 0, 0], restY: 0, grabX: 0, released: -1, born: sim.time });

  function addBlock(pos: Vec3, quat: Quat = QI, kind: SolidKind = 'block', scale: Vec3 = [1, 1, 1]): Block {
    const K = SOLIDS[kind], d: Vec3 = [K.dims[0] * scale[0], K.dims[1] * scale[1], K.dims[2] * scale[2]];
    const mat: Material = K.material ? MATERIALS[K.material]
      : { name: K.made ?? K.label, E: 0, strength: Infinity, shear: Infinity, limit: '', density: K.density, friction: K.friction ?? 0.5, brittle: false, ductile: false };
    let body: RAPIER.RigidBody;
    if (K.model === 'car') {
      // A vehicle: its body rides clear of the ground on four wheels, so it mounts a kerb instead of stopping dead against it.
      // Its mass and inertia are those of the whole box, given to the body directly (see addMember).
      const m = K.density * d[0] * d[1] * d[2], wheel = Math.min(0.5, d[1] * 0.2), clear = wheel * 0.85, hb = (d[1] - clear) / 2;
      body = world.createRigidBody(bodyDesc(pos, quat).setAdditionalMassProperties(m, { x: 0, y: -d[1] * 0.12, z: 0 }, { x: m * (d[1] * d[1] + d[2] * d[2]) / 12, y: m * (d[0] * d[0] + d[2] * d[2]) / 12, z: m * (d[0] * d[0] + d[1] * d[1]) / 12 }, QI));
      world.createCollider(R.ColliderDesc.cuboid(d[0] / 2, hb, d[2] / 2).setTranslation(0, clear / 2, 0).setDensity(0).setFriction(K.friction ?? 0.6).setRestitution(0.05), body);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) world.createCollider(R.ColliderDesc.ball(wheel).setTranslation(sx * (d[0] / 2 - wheel * 1.9), -d[1] / 2 + wheel, sz * (d[2] / 2 - wheel * 0.6)).setDensity(0).setFriction(0.08).setRestitution(0.05), body);
    } else if ((K as { hit?: number[][] }).hit?.length) {
      // A fitting or a piece of furniture that is not simply a box: a table is a top on four legs, a parasol a base, a pole and a
      // canopy. Other things bump into those boxes, not into the space between them. Mass and inertia are the whole thing's.
      const hit = (K as { hit?: number[][] }).hit!.map(h => { const o = h.slice(); for (let k = 0; k < 3; k++) { const lo = Math.max(-0.5, h[k] - h[k + 3] / 2), hi = Math.min(0.5, h[k] + h[k + 3] / 2); o[k] = (lo + hi) / 2; o[k + 3] = hi - lo; } return o; }), m = K.density * d[0] * d[1] * d[2]; let vol = 0, cy = 0;
      for (const h of hit) { const v = h[3] * h[4] * h[5]; vol += v; cy += v * h[1]; }
      body = world.createRigidBody(bodyDesc(pos, quat).setAdditionalMassProperties(m, { x: 0, y: Math.min(0, cy / vol) * d[1], z: 0 }, { x: m * (d[1] * d[1] + d[2] * d[2]) / 12, y: m * (d[0] * d[0] + d[2] * d[2]) / 12, z: m * (d[0] * d[0] + d[1] * d[1]) / 12 }, QI));
      for (const h of hit) world.createCollider(R.ColliderDesc.cuboid(Math.max(0.005, h[3] * d[0] / 2), Math.max(0.005, h[4] * d[1] / 2), Math.max(0.005, h[5] * d[2] / 2)).setTranslation(h[0] * d[0], h[1] * d[1], h[2] * d[2]).setDensity(0).setFriction(K.friction ?? 0.5).setRestitution(K.bounce ?? 0.03), body);
    } else if (K.model === 'boulder') {
      body = world.createRigidBody(bodyDesc(pos, quat).setAngularDamping(0.6));
      world.createCollider(R.ColliderDesc.ball(d[0] / 2).setDensity(K.density / 0.5236).setFriction(K.friction ?? 0.7).setRestitution(K.bounce ?? 0.1), body);
    } else {
      body = world.createRigidBody(bodyDesc(pos, quat));
      const shape = K.shape === 'cyl' ? R.ColliderDesc.cylinder(d[1] / 2, d[0] / 2) : R.ColliderDesc.cuboid(d[0] / 2, d[1] / 2, d[2] / 2);
      world.createCollider(shape.setDensity(K.density).setFriction(K.friction ?? mat.friction).setRestitution(K.bounce ?? 0.03), body);
    }
    return register({ ...carried(), id: nextId++, kind, shape: K.shape, dims: d, scale, checked: !!K.material && !K.model, breaks: K.breaks ?? 0, hit: 0, broken: false, overT: 0, label: K.label, mat, body, half: [d[0] / 2, d[1] / 2, d[2] / 2], off: [0, 0, 0],
      mass: K.model === 'car' || (K as { hit?: number[][] }).hit?.length ? K.density * d[0] * d[1] * d[2] : body.mass(), load: 0, sigma: 0, maxUtil: 0 });
  }
  function addMember(kind: MemberKind, pos: Vec3, quat: Quat = QI, L: number = MEMBERS[kind].L, vel: { lin: Vec3; ang: Vec3 } | null = null, uo = 0,
    scale: [number, number] = [1, 1], fullL: number = L): Member {
    const K = MEMBERS[kind], mat: Material = MATERIALS[K.material], sec = cat.scaleSection(K.section, scale[0], scale[1]);
    const round = sec.pieces.length === 1 && sec.pieces[0][0] === 'round';
    // Mass and rotational inertia of the prism are worked out here, from the section, and given to the body directly; the colliders
    // weigh nothing. (Left to add up the inertia of a row of colliders, the physics library gets the inertia about the member's own
    // axis thousands of times too large, and fixed joints between such bodies shake themselves apart.)
    const m = sec.A * L * mat.density, rl = mat.density * L, Iy = m * L * L / 12 + rl * sec.Iyy, Iz = m * L * L / 12 + rl * sec.Izz, Iyz = -rl * sec.Iyz;
    const phi = 0.5 * Math.atan2(2 * Iyz, Iy - Iz), cp = Math.cos(phi), sp = Math.sin(phi);
    const inertia = { x: rl * (sec.Izz + sec.Iyy), y: Iy * cp * cp + 2 * Iyz * sp * cp + Iz * sp * sp, z: Iy * sp * sp - 2 * Iyz * sp * cp + Iz * cp * cp };
    const desc0 = bodyDesc(pos, quat).setAdditionalMassProperties(m, { x: 0, y: 0, z: 0 }, inertia, qaxis([1, 0, 0], phi));
    const body = world.createRigidBody(desc0);
    // Collision shape: a chain of short links that will follow the bent shape. Each link is the section's own pieces
    // (flanges and web, the legs of an angle, a round bar, a convex outline), or its bounding box.
    const segs: Seg[] = [];
    const nc = clamp(Math.round(L / 0.25), 2, 12), h = L / nc;
    const pieces = sec.pieces.length ? sec.pieces : [['box', ...sec.box] as ['box', number, number, number, number]];
    const lay = qaxis([0, 0, 1], -Math.PI / 2);          // Rapier's cylinder stands along y; a member runs along x
    for (let j = 0; j < nc; j++) {
      const xc = -L / 2 + h * (j + 0.5);
      pieces.forEach((p, i) => {
        let desc: RAPIER.ColliderDesc | null = null, yo = 0, zo = 0, q0: Quat | null = null;
        if (p[0] === 'box') { desc = R.ColliderDesc.cuboid(h / 2, p[3], p[4]); yo = p[1]; zo = p[2]; }
        else if (p[0] === 'round') { desc = R.ColliderDesc.cylinder(h / 2, p[1]).setRotation(lay); q0 = lay; }
        else {
          const v = new Float32Array(p[1].length * 6);
          p[1].forEach((q, n) => { v.set([-h / 2, q[0], q[1], h / 2, q[0], q[1]], n * 6); });
          desc = R.ColliderDesc.convexHull(v);
        }
        if (!desc) { desc = R.ColliderDesc.cuboid(h / 2, sec.box[2], sec.box[3]); yo = sec.box[0]; zo = sec.box[1]; }
        const c = world.createCollider(desc.setTranslation(xc, yo, zo).setDensity(0).setFriction(mat.friction).setRestitution(0.05), body);
        segs.push({ c, xc, yo, zo, q0, y: 0, z: 0, s: 0 });
      });
    }
    if (vel) { body.setLinvel({ x: vel.lin[0], y: vel.lin[1], z: vel.lin[2] }, true); body.setAngvel({ x: vel.ang[0], y: vel.ang[1], z: vel.ang[2] }, true); }
    const n = NS + 1, xs = new Float32Array(n), arr = () => new Float32Array(n);
    for (let k = 0; k < n; k++) xs[k] = -L / 2 + L * k / NS;
    return register({ ...carried(), id: nextId++, kind, label: K.label, mat, sec, body, L, xs, segs, half: [L / 2, sec.box[2], sec.box[3]], off: [0, sec.box[0], sec.box[1]],
      Mz: arr(), My: arr(), N: arr(), Vy: arr(), Vz: arr(), v: arr(), w: arr(), kpz: arr(), kpy: arr(), util: arr(),
      hot: 0, blow: 0, tearK: -1, roll: round ? (sec.pieces[0] as ['round', number])[1] : 0, mass: m, load: 0, sigma: 0, cap: mat.strength, maxUtil: 0, maxK: 0, mode: 'bending', tension: 0, tensionK: 0, tensionAt: [0, 0],
      axial: 0, Pcr: Math.PI * Math.PI * mat.E * sec.Imin / (L * L), overT: 0, buckled: false,
      defl: 0, set: 0, yielded: false, piece: L < fullL - 1e-6, uo, scale, fullL });
  }

  function remove(obj: Part) {
    const i = objects.indexOf(obj);
    if (i < 0) return;
    if (sim.held === obj) dropCarry();
    for (const l of links.filter((l) => l.a === obj || l.b === obj)) unlink(l);
    obj.held = false;
    objects.splice(i, 1); byBody.delete(obj.body.handle); world.removeRigidBody(obj.body);
  }
  function clear() { for (const o of [...objects]) remove(o); }

  // ---- picking and dragging ----
  function raycast(o: Vec3, d: Vec3, exclude: Part | null = null) {
    // a carried part, and everything fixed to it and carried with it, is not in the way of the cursor
    const skip = exclude ? new Set((sim.held === exclude ? carry : [exclude]).map((p) => p.body.handle)) : null;
    const hit = world.castRayAndGetNormal(new R.Ray({ x: o[0], y: o[1], z: o[2] }, { x: d[0], y: d[1], z: d[2] }), 200, true,
      undefined, undefined, undefined, undefined, skip ? (c) => { const p = c.parent(); return !p || !skip.has(p.handle); } : undefined);
    if (!hit) return null;
    const t = hit.timeOfImpact, parent = hit.collider.parent();
    return { obj: (parent && byBody.get(parent.handle)) || null, point: [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t] as Vec3, normal: hit.normal };
  }
  // How far the body's origin sits above the lowest point of its bounding box, as it is turned now.
  function worldHalfHeight(obj: Part) {
    const q = obj.body.rotation(), h = obj.half;
    return Math.abs(qrot(q, [h[0], 0, 0])[1]) + Math.abs(qrot(q, [0, h[1], 0])[1]) + Math.abs(qrot(q, [0, 0, h[2]])[1]) - qrot(q, obj.off)[1];
  }
  // Where a part would come to rest if lowered straight down at (cx, cz): sweeps its whole box, so nothing under it is missed.
  // A part fixed to others is carried with them, so the whole assembly is swept.
  function restHeight(obj: Part, cx: number, cz: number) {
    const t0 = obj.body.translation();
    let rest: number | null = null;
    for (const g of sim.held === obj ? carry : [obj]) {
      const h = g.half, q = g.body.rotation(), o = qrot(q, g.off), t = g.body.translation();
      const hit = world.castShape({ x: cx + t.x - t0.x + o[0], y: 40 + t.y - t0.y + o[1], z: cz + t.z - t0.z + o[2] }, q, { x: 0, y: -1, z: 0 },
        new R.Cuboid(h[0], h[1], h[2]), 0, 80, true, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, g.body);
      if (hit && (rest == null || 40 - hit.time_of_impact > rest)) rest = 40 - hit.time_of_impact;
    }
    return rest;
  }
  function setGhost(o: Part, on: boolean) {
    o.ghost = on;
    for (let i = 0; i < o.body.numColliders(); i++) o.body.collider(i).setSensor(on);
  }
  // everything fixed to a part, directly or through other parts
  function groupOf(obj: Part): Part[] {
    const out = [obj];
    for (let i = 0; i < out.length; i++) for (const l of links) {
      const other = l.a === out[i] ? l.b : l.b === out[i] ? l.a : null;
      if (other && !out.includes(other)) out.push(other);
    }
    return out;
  }
  let regrip: Part[] = [];                 // carried parts that were fixed to the ground when they were picked up
  let carry: Part[] = [];                  // the held part and everything fixed to it: they travel together
  function dropCarry() { for (const g of carry) { g.held = false; g.releasing = false; g.lowering = null; } carry = []; sim.held = null; }
  // A carried part is a ghost: it touches nothing and nothing touches it until it is set down.
  function grab(obj: Part, worldPoint: Vec3 | null = null, also: Part[] = []) {
    if (sim.held) finishRelease(sim.held);
    carry = groupOf(obj);
    for (const o of also) for (const g of groupOf(o)) if (!carry.includes(g)) carry.push(g);      // a ready-made assembly in several pieces travels as one
    regrip = [];
    for (const l of links.filter((l) => !l.b && carry.includes(l.a))) { regrip.push(l.a); unlink(l); }      // lifting it pulls it off the ground; set down again, it is fixed down again
    sim.held = obj; obj.releasing = false; obj.lowering = null; obj.relT = 0;
    const t = obj.body.translation();
    obj.target = [t.x, t.y, t.z]; obj.restY = t.y;
    for (const g of carry) {
      const gt = g.body.translation();
      g.held = true;
      if (sim.frozen) g.body.setBodyType(R.RigidBodyType.Dynamic, true);
      g.grabX = g === obj && worldPoint && isMember(g) ? clamp(dot([worldPoint[0] - gt.x, worldPoint[1] - gt.y, worldPoint[2] - gt.z], qrot(g.body.rotation(), [1, 0, 0])), -g.L / 2, g.L / 2) : 0;
      setGhost(g, true);
      g.body.lockRotations(true, true);
      g.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }
  function moveHeld(target: Vec3, restY?: number) { const o = sim.held; if (o && !o.releasing) { o.target = target; o.restY = restY ?? target[1]; } }
  // Letting go: the ghost finishes travelling to its spot, turns solid, and is lowered like a crane load until it touches.
  function release() { const o = sim.held; if (o) o.releasing = true; }
  function finishRelease(o: Part) {
    for (const g of carry.length ? carry : [o]) {
      if (sim.frozen) g.body.setBodyType(R.RigidBodyType.Fixed, true);
      g.held = false; g.released = sim.time;
      setGhost(g, false);
      g.body.lockRotations(false, true);
      g.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    o.lowering = null; o.releasing = false;
    if (sim.held === o) { sim.held = null; carry = []; }
    for (const g of regrip) if (objects.includes(g)) anchor(g, 0.03);
    regrip = [];
  }
  // mode: 'yaw' (turn on the spot), 'roll' (flip on edge), 'pitch' (stand up / lay down). Anything fixed to it turns with it.
  function rotateHeld(mode: 'yaw' | 'roll' | 'pitch', angle = Math.PI / 2) {
    const o = sim.held; if (!o) return;
    const q = o.body.rotation(), c = o.body.translation();
    const turn = mode === 'yaw' ? qaxis([0, 1, 0], angle) : qmul(qmul(q, qaxis(mode === 'roll' ? [1, 0, 0] : [0, 0, 1], angle)), qinv(q));
    for (const g of carry) {
      const t = g.body.translation(), r = qrot(turn, [t.x - c.x, t.y - c.y, t.z - c.z]), nq = qmul(turn, g.body.rotation()), l = Math.hypot(nq.x, nq.y, nq.z, nq.w);
      g.body.setTranslation({ x: c.x + r[0], y: c.y + r[1], z: c.z + r[2] }, true);
      g.body.setRotation({ x: nq.x / l, y: nq.y / l, z: nq.z / l, w: nq.w / l }, true);
    }
  }

  // ---- contact forces on one object, world space ----
  // The physics reports each contact's impulse a little high, by an amount that grows with how hard the two are pressed into each
  // other. Where a part is held from one side only and has no fixings, Newton's second law gives the true total directly (its
  // weight and its acceleration, along the direction the contacts push), so the readings are scaled to match it.
  function weigh(obj: Part, cs: Contact[], dt: number) {
    if (!cs.length || obj.held || linksOf(obj).length) return;
    const sum: Vec3 = [0, 0, 0]; let tot = 0;
    for (const c of cs) { sum[0] += c.f[0]; sum[1] += c.f[1]; sum[2] += c.f[2]; tot += c.F; }
    const net = Math.hypot(sum[0], sum[1], sum[2]);
    if (net < 0.97 * tot) return;                         // pushed from more than one side: no telling
    const v = obj.body.linvel(), a: Vec3 = [(v.x - obj.pv[0]) / dt, (v.y - obj.pv[1]) / dt + G, (v.z - obj.pv[2]) / dt];
    if (Math.hypot(a[0], a[1] - G, a[2]) > 2) return;     // in the middle of landing or being knocked
    for (const e of obj.ext) { a[0] -= e.f[0] / obj.mass; a[1] -= e.f[1] / obj.mass; a[2] -= e.f[2] / obj.mass; }      // what the wind or water is already providing
    const k = clamp(obj.mass * dot(a, sum) / (net * net), 0.6, 1.2);
    for (const c of cs) { c.F *= k; c.f[0] *= k; c.f[1] *= k; c.f[2] *= k; }
  }
  function gather(obj: Part): Contact[] {
    const out: Contact[] = [];
    const n = obj.body.numColliders();
    for (let ci = 0; ci < n; ci++) {
      const c = obj.body.collider(ci);
      world.contactPairsWith(c, (o) => {
        const op = o.parent();
        if (op && op.handle === obj.body.handle) return;
        world.contactPair(c, o, (m, flipped) => {
          const nrm = m.normal(), sgn = flipped ? 1 : -1;       // force on `c` pushes it away from `o`
          const ct = c.translation(), cq = c.rotation();
          for (let i = 0; i < m.numContacts(); i++) {
            const F = m.contactImpulse(i) / DT * forceScale;
            if (!(F > 1e-3)) continue;
            const lp = flipped ? m.localContactPoint2(i) : m.localContactPoint1(i);
            if (!lp) continue;
            const wp = qrot(cq, [lp.x, lp.y, lp.z]);
            out.push({ p: [wp[0] + ct.x, wp[1] + ct.y, wp[2] + ct.z], f: [sgn * nrm.x * F, sgn * nrm.y * F, sgn * nrm.z * F], F, other: op ? op.handle : -2 });
          }
        });
      });
    }
    return out;
  }

  // ---- fixing parts together ----
  // every part (or the platform, handle = the ground's) that `obj` is touching or within a finger's width of:
  // the closest points between them, and the way from obj to it
  const REACH = 0.02;
  function touching(obj: Part, REACH: number) {
    const out = new Map<number, { pts: Vec3[]; n: Vec3 }>(), near: RAPIER.Collider[] = [];
    const h = obj.half, q = obj.body.rotation(), t = obj.body.translation(), o = qrot(q, obj.off);
    world.intersectionsWithShape({ x: t.x + o[0], y: t.y + o[1], z: t.z + o[2] }, q, new R.Cuboid(h[0] + REACH, h[1] + REACH, h[2] + REACH), (c) => { near.push(c); return true; },
      R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, obj.body);
    for (let ci = 0; ci < obj.body.numColliders(); ci++) {
      const c = obj.body.collider(ci);
      for (const c2 of near) {
        const op = c2.parent(); if (!op) continue;
        const hit = c.contactCollider(c2, REACH); if (!hit) continue;
        let e = out.get(op.handle); if (!e) out.set(op.handle, (e = { pts: [], n: [0, 0, 0] }));
        e.pts.push([(hit.point1.x + hit.point2.x) / 2, (hit.point1.y + hit.point2.y) / 2, (hit.point1.z + hit.point2.z) / 2]);
        e.n[0] += hit.normal1.x; e.n[1] += hit.normal1.y; e.n[2] += hit.normal1.z;
      }
    }
    return out;
  }
  function makeLink(a: Part, b: Part | null, P: Vec3, n: Vec3, len: number): Link {
    const ta = a.body.translation(), qa = a.body.rotation(), other = b ? b.body : ground, tb = other.translation(), qb = other.rotation();
    const pa = qrot(qinv(qa), [P[0] - ta.x, P[1] - ta.y, P[2] - ta.z]), pb = qrot(qinv(qb), [P[0] - tb.x, P[1] - tb.y, P[2] - tb.z]);
    const fixing = cat.fixingFor(a.mat, b ? b.mat : null), count = clamp(1 + Math.floor(len / fixing.spacing), 2, fixing.max);
    const nl = Math.hypot(n[0], n[1], n[2]) || 1, Tcap = FIX * count * fixing.tension;
    const joint = world.createImpulseJoint(R.JointData.fixed({ x: pa[0], y: pa[1], z: pa[2] }, qinv(qa), { x: pb[0], y: pb[1], z: pb[2] }, qinv(qb)), a.body, other, true);
    joint.setContactsEnabled(false);                    // the fixing carries everything between the two, pushing as well as pulling
    const l: Link = { id: nextId++, a, b, joint, pa, pb, na: qrot(qinv(qa), [n[0] / nl, n[1] / nl, n[2] / nl]), len, fixing, count, Tcap, Vcap: FIX * count * fixing.shear, Mcap: Tcap * Math.max(len / 3, 0.04),
      F: [0, 0, 0], M: [0, 0, 0], Fi: [0, 0, 0], Mi: [0, 0, 0], tension: 0, shear: 0, moment: 0, util: 0, overT: 0 };
    links.push(l);
    return l;
  }
  // the bodies a part is fixed to: whatever passes between two fixed parts is counted once, as the fixing
  function partners(obj: Part) { const out = new Set<number>(); for (const l of linksOf(obj)) out.add(l.a === obj ? (l.b ? l.b.body.handle : ground.handle) : l.a.body.handle); return out; }
  // the fixings on each part, looked up once per frame
  let byPart = new Map<Part, Link[]>(), byPartAt = -1, byPartN = -1;
  function linksOf(obj: Part): Link[] {
    if (byPartAt !== sim.time || byPartN !== links.length) {
      byPart = new Map(); byPartAt = sim.time; byPartN = links.length;
      for (const l of links) for (const o of [l.a, l.b]) if (o) { const e = byPart.get(o); if (e) e.push(l); else byPart.set(o, [l]); }
    }
    return byPart.get(obj) ?? NONE;
  }
  const NONE: Link[] = [];
  function unlink(l: Link) {
    const i = links.indexOf(l); if (i < 0) return; links.splice(i, 1); world.removeImpulseJoint(l.joint, true);
    // the two can touch again now, and if they overlapped a hair they spring apart: that is not a blow (see strike)
    l.a.freed = sim.time; if (l.b) l.b.freed = sim.time;
  }
  function linkPoint(l: Link): Vec3 { const t = l.a.body.translation(), p = qrot(l.a.body.rotation(), l.pa); return [t.x + p[0], t.y + p[1], t.z + p[2]]; }
  function attach(obj: Part, toPlatform = true, reach = REACH): Link[] {
    const made: Link[] = [], near = touching(obj, reach);
    const add = (b: Part | null, e: { pts: Vec3[]; n: Vec3 }) => {
      if (links.some((l) => (l.a === obj && l.b === b) || (l.a === b && l.b === obj))) return;
      const P: Vec3 = [0, 0, 0]; let len = 0;
      for (const p of e.pts) { P[0] += p[0] / e.pts.length; P[1] += p[1] / e.pts.length; P[2] += p[2] / e.pts.length; }
      for (const p of e.pts) for (const q of e.pts) len = Math.max(len, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
      const big = (o: Part | null) => (o ? 2 * Math.max(o.half[0], o.half[1], o.half[2]) : 9);
      len = Math.max(len, 0.5 * Math.min(big(obj), big(b)));          // two blocks face to face give only one closest point: take half the smaller one's length
      made.push(makeLink(obj, b, P, e.n, len));
    };
    near.forEach((e, h) => { const b = byBody.get(h); if (b && !b.held) add(b, e); });
    if (!made.length && toPlatform && !links.some((l) => l.a === obj || l.b === obj)) { const e = near.get(ground.handle); if (e) add(null, e); }
    return made;
  }
  // Parts placed as a ready-made assembly are fixed where they stand: the physics is told where they are without being run,
  // so nothing has started to fall when the fixings go on.
  function assemble(parts: Part[], reach = 0.006, founded: Part[] = []) {
    world.propagateModifiedBodyPositionsToColliders(); world.updateSceneQueries();
    for (const o of parts) attach(o, false, reach);
    for (const o of founded) anchor(o, reach);
  }
  // A foundation: fixed down to the ground it stands on, whatever else it is fixed to.
  function anchor(obj: Part, reach = REACH): Link | null {
    if (links.some((l) => l.a === obj && !l.b)) return null;
    const e = touching(obj, reach).get(ground.handle); if (!e) return null;
    const P: Vec3 = [0, 0, 0]; let len = 0;
    for (const p of e.pts) { P[0] += p[0] / e.pts.length; P[1] += p[1] / e.pts.length; P[2] += p[2] / e.pts.length; }
    for (const p of e.pts) for (const q of e.pts) len = Math.max(len, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    return makeLink(obj, null, P, e.n, Math.max(len, Math.max(obj.half[0], obj.half[1], obj.half[2])));
  }
  function detach(obj: Part) { const mine = links.filter((l) => l.a === obj || l.b === obj); mine.forEach(unlink); return mine.length; }

  // What passes through each fixing. Every part must be in balance: its weight, the contact forces on it and its fixings add up to
  // its mass times its acceleration. That gives six equations per part for the six unknowns (force and moment) of each fixing;
  // they are solved together by least squares, which is exact for a chain or tree of parts and shares the load evenly round a closed ring.
  function solveLinks(cs: Map<Part, Contact[]>, alpha: number, dt: number) {
    const bodies: Part[] = [];
    for (const l of links) { if (!bodies.includes(l.a)) bodies.push(l.a); if (l.b && !bodies.includes(l.b)) bodies.push(l.b); }
    const nb = bodies.length, nl = links.length, rhs = new Float64Array(6 * nb), com: Vec3[] = [], wt = new Float64Array(nb);
    bodies.forEach((o, i) => {
      const t = o.body.translation(), v = o.body.linvel(), c: Vec3 = [t.x, t.y, t.z];
      com.push(c);
      rhs[6 * i] = o.mass * (v.x - o.pv[0]) / dt; rhs[6 * i + 1] = o.mass * ((v.y - o.pv[1]) / dt + G); rhs[6 * i + 2] = o.mass * (v.z - o.pv[2]) / dt;
      const fixedTo = partners(o);
      for (const k of cs.get(o) ?? []) {
        if (fixedTo.has(k.other)) continue;
        const r: Vec3 = [k.p[0] - c[0], k.p[1] - c[1], k.p[2] - c[2]], m = cross(r, k.f);
        for (let a = 0; a < 3; a++) { rhs[6 * i + a] -= k.f[a]; rhs[6 * i + 3 + a] -= m[a]; }
        wt[i] += k.F;
      }
      // Each part's balance is trusted in proportion to how small the forces on it are: a ten-tonne slab's contact forces are only
      // known to a few hundred newtons, and that doubt must not be pushed into the fixings of a five-kilo board that touches it.
      wt[i] = 1 / (o.mass * G + wt[i]);
      for (let a = 0; a < 6; a++) rhs[6 * i + a] *= wt[i];
    });
    const P = links.map(linkPoint), ia = links.map((l) => bodies.indexOf(l.a)), ib = links.map((l) => (l.b ? bodies.indexOf(l.b) : -1));
    const A = (x: Float64Array, y: Float64Array) => {
      y.fill(0);
      for (let j = 0; j < nl; j++) for (const [i, sg] of [[ia[j], 1], [ib[j], -1]]) {
        if (i < 0) continue;
        const F: Vec3 = [x[6 * j], x[6 * j + 1], x[6 * j + 2]], m = cross([P[j][0] - com[i][0], P[j][1] - com[i][1], P[j][2] - com[i][2]], F);
        for (let a = 0; a < 3; a++) { y[6 * i + a] += wt[i] * sg * F[a]; y[6 * i + 3 + a] += wt[i] * sg * (m[a] + x[6 * j + 3 + a]); }
      }
    };
    const At = (y: Float64Array, x: Float64Array) => {
      x.fill(0);
      for (let j = 0; j < nl; j++) for (const [i, sg] of [[ia[j], 1], [ib[j], -1]]) {
        if (i < 0) continue;
        const yt: Vec3 = [y[6 * i + 3], y[6 * i + 4], y[6 * i + 5]], m = cross(yt, [P[j][0] - com[i][0], P[j][1] - com[i][1], P[j][2] - com[i][2]]);
        for (let a = 0; a < 3; a++) { x[6 * j + a] += wt[i] * sg * (y[6 * i + a] + m[a]); x[6 * j + 3 + a] += wt[i] * sg * yt[a]; }
      }
    };
    // conjugate gradients on the least-squares problem, from zero (so a ring of fixings gets the smallest set of forces that balances)
    const x = new Float64Array(6 * nl), r = rhs.slice(), sv = new Float64Array(6 * nl), pv = new Float64Array(6 * nl), q = new Float64Array(6 * nb);
    // a bigger assembly needs more passes before the forces have found their way through it
    const ITER = 48;
    At(r, sv); pv.set(sv);
    let gamma = sv.reduce((a, v) => a + v * v, 0);
    const tiny = 1e-7 * (gamma + 1e-12);
    for (let it = 0; it < ITER && gamma > tiny; it++) {
      A(pv, q);
      const qq = q.reduce((a, v) => a + v * v, 0); if (!(qq > 0)) break;
      const al = gamma / qq;
      for (let k = 0; k < x.length; k++) x[k] += al * pv[k];
      for (let k = 0; k < r.length; k++) r[k] -= al * q[k];
      At(r, sv);
      const g2 = sv.reduce((a, v) => a + v * v, 0);
      for (let k = 0; k < pv.length; k++) pv[k] = sv[k] + g2 / gamma * pv[k];
      gamma = g2;
    }
    const failed: Link[] = [];
    links.forEach((l, j) => {
      const carried = l.a.held || !!l.b?.held, fresh = sim.time - l.a.released < 1.2 || (!!l.b && sim.time - l.b.released < 1.2);       // just set down: still settling
      for (let a = 0; a < 3; a++) {
        l.Fi[a] = carried ? 0 : x[6 * j + a]; l.Mi[a] = carried ? 0 : x[6 * j + 3 + a];
        l.F[a] += alpha * (l.Fi[a] - l.F[a]); l.M[a] += alpha * (l.Mi[a] - l.M[a]);
      }
      const n = qrot(l.a.body.rotation(), l.na), fn = dot(l.F, n);
      // Pushing the two together is carried by bearing, not by the fasteners, and it helps them: the parts grip each other
      // (friction takes shear first) and the pressure can shift towards one edge to resist a moment before any fastener is pulled.
      const press = Math.max(0, -fn);
      l.tension = Math.max(0, fn);
      l.shear = Math.max(0, Math.hypot(l.F[0] - fn * n[0], l.F[1] - fn * n[1], l.F[2] - fn * n[2]) - GRIP * press);
      l.moment = Math.max(0, Math.hypot(l.M[0], l.M[1], l.M[2]) - press * 0.4 * l.len);
      const left = Math.max(0.02, Math.min(l.a.k.s, l.b ? l.b.k.s : 1));      // a fixing is no better than the weaker of the two parts it is in
      l.util = (Math.hypot(l.tension / l.Tcap, l.shear / l.Vcap) + l.moment / l.Mcap) / left;
      // overloads add up: a fixing worked past its capacity again and again (an earthquake, gusts) loosens a little each time
      // A blow: the force this instant, before any smoothing. Well past capacity, it tears the fixing out there and then.
      const fi = dot(l.Fi, n), raw = (Math.hypot(Math.max(0, fi) / l.Tcap, Math.max(0, Math.hypot(l.Fi[0] - fi * n[0], l.Fi[1] - fi * n[1], l.Fi[2] - fi * n[2]) - GRIP * Math.max(0, -fi)) / l.Vcap)
        + Math.max(0, Math.hypot(l.Mi[0], l.Mi[1], l.Mi[2]) - Math.max(0, -fi) * 0.4 * l.len) / l.Mcap) / left;
      const u = l.util; void raw;
      l.overT = u >= 1 && !carried && !fresh ? l.overT + dt * Math.min(u * u, 80) : Math.max(0, l.overT - dt / 2);
      // how far the two parts have been dragged out of line at the fixing
      const ob = l.b ? l.b.body : ground, tb = ob.translation(), wb = qrot(ob.rotation(), l.pb), Pa = P[j];
      const slip = Math.hypot(tb.x + wb[0] - Pa[0], tb.y + wb[1] - Pa[1], tb.z + wb[2] - Pa[2]);
      if (l.overT > LINK_HOLD || (slip > LINK_SLIP && !carried && !fresh)) failed.push(l);
    });
    for (const l of failed) {
      const mt = l.moment / l.Mcap, tt = l.tension / l.Tcap, st = l.shear / l.Vcap;
      const how = mt > tt && mt > st ? 'levered off' : tt >= st ? 'pulled out' : 'sheared off';
      events.push({ type: 'unlink', point: linkPoint(l), a: l.a.label, b: l.b ? l.b.label : 'the platform', fixing: l.fixing, count: l.count, how,
        force: how === 'sheared off' ? l.shear : how === 'pulled out' ? l.tension : l.moment, cap: how === 'sheared off' ? l.Vcap : how === 'pulled out' ? l.Tcap : l.Mcap });
      unlink(l);
    }
  }

  // ---- internal forces, stress and shape of one member ----
  // A point force on the member: [position along it, Fx, Fy, Fz, source body (null = own weight and inertia, -1 = the hand)]
  type Pt = [number, number, number, number, number | null];
  const tmpV = new Float32Array(NS + 1), tmpW = new Float32Array(NS + 1);

  // curvature -> shape: integrate twice, then take out the rigid line so only the bend is left
  function integrate(kap: (k: number) => number, xs: Float32Array, dx: number, out: Float32Array, limit: number) {
    const n = xs.length;
    let th = 0, y = 0, sy = 0, sxy = 0, sxx = 0, k0 = kap(0);
    out[0] = 0;
    for (let k = 1; k < n; k++) {
      const k1 = kap(k), th1 = th + (k0 + k1) / 2 * dx;
      y += (th + th1) / 2 * dx; th = th1; k0 = k1; out[k] = y;
    }
    for (let k = 0; k < n; k++) { sy += out[k]; sxy += out[k] * xs[k]; sxx += xs[k] * xs[k]; }
    const c0 = sy / n, c1 = sxy / sxx;
    for (let k = 0; k < n; k++) out[k] = clamp(out[k] - c0 - c1 * xs[k], -limit, limit);
  }
  // largest distance between a shape and the straight line through its ends
  function sagOf(v: Float32Array, w: Float32Array) {
    const n = v.length; let d = 0;
    for (let k = 0; k < n; k++) d = Math.max(d, Math.hypot(v[k] - (v[0] + (v[n - 1] - v[0]) * k / NS), w[k] - (w[0] + (w[n - 1] - w[0]) * k / NS)));
    return d;
  }

  // the stretch of a member's length that another part (or the platform) lies along: [middle, length]
  function lapAlong(m: Member, other: Part | null): [number, number] {
    if (!other) return [0, m.L];
    const t = m.body.translation(), ex = qrot(m.body.rotation(), [1, 0, 0]), ot = other.body.translation(), oq = other.body.rotation();
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 8; i++) {
      const c = qrot(oq, [other.off[0] + (i & 1 ? 1 : -1) * other.half[0], other.off[1] + (i & 2 ? 1 : -1) * other.half[1], other.off[2] + (i & 4 ? 1 : -1) * other.half[2]]);
      const x = dot([ot.x + c[0] - t.x, ot.y + c[1] - t.y, ot.z + c[2] - t.z], ex);
      lo = Math.min(lo, x); hi = Math.max(hi, x);
    }
    lo = Math.max(lo, -m.L / 2); hi = Math.min(hi, m.L / 2);
    return hi > lo ? [(lo + hi) / 2, hi - lo] : [clamp((lo + hi) / 2, -m.L / 2, m.L / 2), 0];
  }
  function solveMember(obj: Member, cs: Contact[], alpha: number, dt: number) {
    const mine = linksOf(obj);
    if (mine.length) { const fixedTo = partners(obj); cs = cs.filter((c) => !fixedTo.has(c.other)); }
    const { L, xs, sec, mat } = obj, t = obj.body.translation(), q = obj.body.rotation();
    const ex = qrot(q, [1, 0, 0]), ey = qrot(q, [0, 1, 0]), ez = qrot(q, [0, 0, 1]);
    const pts: Pt[] = [];
    let load = 0;
    for (const c of cs) {
      const r: Vec3 = [c.p[0] - t.x, c.p[1] - t.y, c.p[2] - t.z];
      pts.push([clamp(dot(r, ex), -L / 2, L / 2), dot(c.f, ex), dot(c.f, ey), dot(c.f, ez), c.other]);
      load += c.F;
    }
    if (obj.held) { const f: Vec3 = [0, obj.mass * G, 0]; pts.push([obj.grabX, dot(f, ex), dot(f, ey), dot(f, ez), -1]); }   // the hand carrying it
    // fixings: each passes a force and a moment into the member where it is fixed. The moment goes in as a pair of forces at the two ends
    // of the length the parts overlap, the way a beam built into a wall levers against the near and far edges of its pocket.
    let runLo = Infinity, runHi = -Infinity;
    for (const l of mine) {
      const sg = l.a === obj ? 1 : -1, P = linkPoint(l), r: Vec3 = [P[0] - t.x, P[1] - t.y, P[2] - t.z], lap = lapAlong(obj, l.a === obj ? l.b : l.a), d = clamp(lap[1], 0.06, L / 2);
      const x = clamp(lap[0], -L / 2 + d / 2, L / 2 - d / 2), F: Vec3 = [sg * l.Fi[0], sg * l.Fi[1], sg * l.Fi[2]];
      runLo = Math.min(runLo, x - d / 2); runHi = Math.max(runHi, x + d / 2);
      const m = cross([r[0] - x * ex[0], r[1] - x * ex[1], r[2] - x * ex[2]], F), M: Vec3 = [sg * l.Mi[0] + m[0], sg * l.Mi[1] + m[1], sg * l.Mi[2] + m[2]];
      const mz = dot(M, ez) / d, my = dot(M, ey) / d;
      pts.push([x, dot(F, ex), dot(F, ey), dot(F, ez), -1], [x + d / 2, 0, mz, -my, -1], [x - d / 2, 0, -mz, my, -1]);
      load += Math.hypot(F[0], F[1], F[2]);
    }
    let Fx = 0, Fy = 0, Fz = 0, My1 = 0, Mz1 = 0;
    for (const p of pts) { Fx += p[1]; Fy += p[2]; Fz += p[3]; My1 += p[2] * p[0]; Mz1 += p[3] * p[0]; }
    // weight + inertia as station loads that exactly balance the contact forces on a rigid bar (d'Alembert)
    const n = xs.length, dx = L / NS;
    let S2 = 0; for (let k = 0; k < n; k++) S2 += (k === 0 || k === NS ? dx / 2 : dx) * xs[k] * xs[k];
    for (let k = 0; k < n; k++) {
      const wk = k === 0 || k === NS ? dx / 2 : dx;
      pts.push([xs[k], wk * -Fx / L, wk * (-Fy / L - My1 / S2 * xs[k]), wk * (-Fz / L - Mz1 / S2 * xs[k]), null]);
    }
    // A flat support touching the member over a length carries whatever sits directly above it straight through
    // (bearing, no bending). Rigid-body contact forces alone cannot tell where along that length the reaction acts.
    const groups = new Map<number, Pt[]>();
    for (const p of pts) { const s = p[4]; if (s != null && s !== -1) { let g = groups.get(s); if (!g) groups.set(s, (g = [])); g.push(p); } }
    for (const grp of Array.from(groups.values())) for (const c of [2, 3] as const) {
      let net = 0, lo = Infinity, hi = -Infinity;
      for (const p of grp) { net += p[c]; lo = Math.min(lo, p[0]); hi = Math.max(hi, p[0]); }
      if (Math.abs(net) < 1 || hi - lo < 0.02) continue;
      const sg = Math.sign(net), src = grp[0][4];
      let Rr = 0, D = 0, M0 = 0, Md = 0;
      for (const p of grp) if (sg * p[c] > 0) { Rr += sg * p[c]; M0 += p[c] * p[0]; }
      const dem = pts.filter((p) => p[4] !== src && sg * p[c] < 0 && p[0] >= lo && p[0] <= hi);
      for (const p of dem) { D += -sg * p[c]; Md += -sg * p[c] * p[0]; }
      const T = Math.min(Rr, D); if (!(T > 0)) continue;
      for (const p of grp) if (sg * p[c] > 0) p[c] *= 1 - T / Rr;
      for (const p of dem) p[c] *= 1 - T / D;
      const couple = (T / Rr * M0 - sg * T / D * Md) / (hi - lo);       // keeps the moment balance: edge reactions
      const ea: Pt = [lo, 0, 0, 0, src], eb: Pt = [hi, 0, 0, 0, src]; ea[c] = -couple; eb[c] = couple; pts.push(ea, eb);
    }

    const ft = mat.strength * obj.k.s, fc = (mat.comp ?? mat.strength) * obj.k.s, fv = mat.shear * obj.k.s, Pcr = obj.Pcr * obj.k.e;
    // how far a hinge can fold before it tears: the outer fibre reaches its elongation at break over a hinge about as long as the
    // section is deep, which is a rotation of about four times that strain (0.8 rad for mild steel, 0.4 for aluminium)
    const kmax = 4 * (mat.elong ?? 0.15) / dx; let tearK = -1;
    const Mpz = (mat.hingeAtLimit ? sec.Sz : sec.Zz) * ft, Mpy = (mat.hingeAtLimit ? sec.Sy : sec.Zy) * ft, Np = sec.A * ft;
    const D = sec.Izz * sec.Iyy - sec.Iyz * sec.Iyz, hull = sec.hull;
    const settled = !obj.held && sim.time - obj.released > 0.15 && sim.time - obj.born > 0.15;
    let maxU = 0, maxK = 0, mode: Mode = 'bending', sig = 0, cap = ft, ten = 0, tenK = 0, tenY = 0, tenZ = 0, nsum = 0, blow = 0, blowK = 0;
    // a run fixed on brackets (a gutter on its fascia) spans from bracket to bracket, not from one end of the run to the other: while it
    // is still fixed, its bending is that of the short span, which is less by the square of the ratio
    const clips = (MEMBERS[obj.kind] as { clips?: number } | undefined)?.clips ?? 0;
    const run = clips > 0 && runHi > runLo ? Math.min(1, (clips / Math.max(clips, runHi - runLo)) ** 2) : 1;
    for (let k = 0; k < n; k++) {
      const x = xs[k];
      let mz = 0, my = 0, ax = 0, vy = 0, vz = 0;
      for (const p of pts) if (p[0] < x) { const a = x - p[0]; mz += p[2] * a; my += p[3] * a; ax -= p[1]; vy += p[2]; vz += p[3]; }
      mz *= run; my *= run;
      { const b = (Math.abs(mz) / sec.Sz + Math.abs(my) / sec.Sy + Math.abs(ax) / sec.A) / ft; if (b > blow) { blow = b; blowK = k; } }     // this instant, unsmoothed
      obj.Mz[k] += alpha * (mz - obj.Mz[k]); obj.My[k] += alpha * (my - obj.My[k]);
      obj.N[k] += alpha * (ax - obj.N[k]); obj.Vy[k] += alpha * (vy - obj.Vy[k]); obj.Vz[k] += alpha * (vz - obj.Vz[k]);
      const Mz = obj.Mz[k], My = obj.My[k], sa = obj.N[k] / sec.A;
      nsum += obj.N[k];
      // fibre stress is linear over the section, so its extremes are at corners of the convex outline
      const ky = (Mz * sec.Iyy - My * sec.Iyz) / D, kz = (My * sec.Izz - Mz * sec.Iyz) / D;
      let st = -Infinity, sc = Infinity, py = 0, pz = 0;
      for (let i = 0; i < hull.length; i++) {
        const s = sa - ky * hull[i][0] - kz * hull[i][1];
        if (s > st) { st = s; py = hull[i][0]; pz = hull[i][1]; }
        if (s < sc) sc = s;
      }
      const ut = st / ft, uc = -sc / fc, ub = Math.max(ut, uc);
      const us = Math.max(Math.abs(obj.Vy[k]) / sec.Avy, Math.abs(obj.Vz[k]) / sec.Avz) / fv;
      const u = Math.max(ub, us);
      obj.util[k] = u;
      if (u > maxU) {
        maxU = u; maxK = k;
        if (us > ub) { mode = 'shear'; sig = us * fv; cap = fv; }
        else if (uc > ut * 1.02) { mode = 'compression'; sig = -sc; cap = fc; }
        else { mode = 'bending'; sig = st; cap = ft; }
      }
      if (st > ten) { ten = st; tenK = k; const bend = st - sa > 0.02 * st; tenY = bend ? py : 0; tenZ = bend ? pz : 0; }
      // ductile members: once the whole section has yielded a hinge forms and keeps folding while the overload lasts
      if (mat.ductile && settled) {
        const rz = Math.abs(Mz) / Mpz, ry = Math.abs(My) / Mpy, r = rz + ry + Math.abs(obj.N[k]) / Np;
        if (r > 1 && rz + ry > 0) {
          // the more it is overloaded the faster it folds, until the metal at the outside of the bend has stretched all it can
          const dk = PLASTIC_RATE * Math.min(r - 1, 4) * dt / (rz + ry);
          obj.kpz[k] = clamp(obj.kpz[k] + dk * rz * Math.sign(Mz), -kmax, kmax);
          obj.kpy[k] = clamp(obj.kpy[k] + dk * ry * Math.sign(My), -kmax, kmax);
          if (Math.hypot(obj.kpz[k], obj.kpy[k]) >= 0.98 * kmax && k > 0 && k < NS) tearK = k;
        }
        // a section that has yielded carries its plastic moment and no more: what the load asks beyond that goes into folding it
        if (obj.util[k] > 1.15) obj.util[k] = 1.15;
      }
    }
    // Buckling: a pin-ended strut gives way sideways at its Euler load, however strong the material is.
    obj.axial = (nsum - obj.N[0] - obj.N[NS]) / (n - 2);
    const ubk = obj.axial < 0 ? -obj.axial / Pcr : 0, mid = NS >> 1;
    obj.overT = ubk >= 1 && settled ? obj.overT + dt : 0;
    if (ubk > maxU) { maxU = ubk; maxK = mid; mode = 'buckling'; sig = -obj.axial / sec.A; cap = Pcr / sec.A; }
    if (ubk > 0.02) for (let k = 0; k < n; k++) if (obj.util[k] < ubk) obj.util[k] = ubk;
    if (mat.ductile && obj.overT > BUCKLE_HOLD) {
      // it kinks at mid-height, about its weak axis, and keeps folding while the load stays on
      const bd = sec.bd, way = Math.sign((obj.v[mid] - (obj.v[0] + obj.v[NS]) / 2) * bd[0] + (obj.w[mid] - (obj.w[0] + obj.w[NS]) / 2) * bd[1]) || -1;
      const dk = PLASTIC_RATE * Math.min(ubk - 1 + 0.25, 1) * dt * 2;
      for (let k = mid - 1; k <= mid + 1; k++) {
        obj.kpz[k] = clamp(obj.kpz[k] - way * dk * bd[0], -kmax, kmax); obj.kpy[k] = clamp(obj.kpy[k] - way * dk * bd[1], -kmax, kmax);
        if (Math.hypot(obj.kpz[k], obj.kpy[k]) >= 0.98 * kmax) tearK = k;
      }
      if (!obj.buckled) { obj.buckled = obj.yielded = true; events.push({ type: 'buckle', point: memberPoint(obj, mid), label: obj.label, force: -obj.axial, Pcr: obj.Pcr, part: obj }); }
    }
    obj.blow = 0; void blow; void blowK;
    obj.tearK = tearK;
    // Nothing carries more than it can: a ductile section tops out at its plastic capacity plus a little strain hardening, and the
    // rest of the demand goes into folding it. A brittle one over its strength is already breaking, so the figure stops at U_MAX.
    const most = mat.ductile ? 1.15 : U_MAX;
    if (maxU > most) { sig *= most / maxU; maxU = most; }
    for (let k = 0; k < n; k++) if (obj.util[k] > most) obj.util[k] = most;
    obj.maxUtil = maxU; obj.maxK = maxK; obj.mode = mode; obj.sigma = sig; obj.cap = cap;
    obj.tension = ten; obj.tensionK = tenK; obj.tensionAt = [tenY, tenZ];
    obj.load += alpha * (load - obj.load);

    // shape = elastic bend + whatever permanent bend yielding has left
    const ED = mat.E * obj.k.e * D;
    if (mat.ductile) {
      integrate((k) => obj.kpz[k], xs, dx, tmpV, 0.4); integrate((k) => obj.kpy[k], xs, dx, tmpW, 0.4);
      const was = obj.set; obj.set = sagOf(tmpV, tmpW);
      if (!obj.yielded && obj.set > 0.002 && was <= 0.002) {
        obj.yielded = true;
        events.push({ type: 'yield', point: memberPoint(obj, maxK), label: obj.label, mat, part: obj });
      }
    }
    integrate((k) => (obj.Mz[k] * sec.Iyy - obj.My[k] * sec.Iyz) / ED + obj.kpz[k], xs, dx, obj.v, 0.4);
    integrate((k) => (obj.My[k] * sec.Izz - obj.Mz[k] * sec.Iyz) / ED + obj.kpy[k], xs, dx, obj.w, 0.4);
    obj.defl = sagOf(obj.v, obj.w);

    // the collision shape follows the bent shape, so loads sit in the sag
    for (const s of obj.segs) {
      const fk = (s.xc + L / 2) / dx, k0 = clamp(Math.floor(fk), 0, NS - 1), fr = fk - k0;
      const y = obj.v[k0] + (obj.v[k0 + 1] - obj.v[k0]) * fr, z = obj.w[k0] + (obj.w[k0 + 1] - obj.w[k0]) * fr;
      const slope = (obj.v[k0 + 1] - obj.v[k0]) / dx;
      // only once the shape has really changed: nudging colliders for every flicker in the forces would itself shake the parts resting on them
      // and no faster than a real member swings into its sag: a part that has just landed on one corner reads, for a moment, as
      // spanning its whole length, and a collision shape that jumped to that sag would throw it into the air
      if (settled && (Math.abs(y - s.y) + Math.abs(z - s.z) > 1e-3 || Math.abs(slope - s.s) > 2e-3)) {
        const lim = FOLLOW * dt;
        let dy = clamp(y - s.y, -lim, lim), dz = clamp(z - s.z, -lim, lim), ds = clamp(slope - s.s, -lim / dx, lim / dx);
        // and never down into what the member is lying on: a sheet flat on the floor is held all along its length, whatever
        // the handful of contact points says, so it cannot sag
        const len = Math.hypot(dy, dz), dir = qrot(obj.body.rotation(), [0, dy / (len || 1), dz / (len || 1)]);
        if (len > 1e-5 && dir[1] < -0.5) {
          const hit = world.castShape(s.c.translation(), s.c.rotation(), { x: dir[0], y: dir[1], z: dir[2] }, s.c.shape, 0, len + 5e-4, true, undefined, s.c.collisionGroups(), s.c, obj.body);
          if (hit) { const f = Math.max(0, hit.time_of_impact - 5e-4) / len; if (f < 0.05) continue; dy *= f; dz *= f; ds *= f; }
        }
        s.y += dy; s.z += dz; s.s += ds;
        const a = Math.atan(s.s), tilt = qaxis([0, 0, 1], a);
        s.c.setTranslationWrtParent({ x: s.xc - s.yo * Math.sin(a), y: s.y + s.yo * Math.cos(a), z: s.z + s.zo });
        s.c.setRotationWrtParent(s.q0 ? qmul(tilt, s.q0) : tilt);
      }
    }
  }

  // world position of station k on the bent member; (y, z) picks a point of the cross-section
  function memberPoint(obj: Member, k: number, y = 0, z = 0): Vec3 {
    const t = obj.body.translation(), p = qrot(obj.body.rotation(), [obj.xs[k], obj.v[k] + y, obj.w[k] + z]);
    return [t.x + p[0], t.y + p[1], t.z + p[2]];
  }
  // stress in one fibre of the cross-section at station k (tension positive), Pa
  function fibreStress(obj: Member, k: number, y: number, z: number) {
    const s = obj.sec, D = s.Izz * s.Iyy - s.Iyz * s.Iyz, Mz = obj.Mz[k], My = obj.My[k];
    return obj.N[k] / s.A - ((Mz * s.Iyy - My * s.Iyz) * y + (My * s.Izz - Mz * s.Iyz) * z) / D;
  }

  // A brittle member breaks. Loaded slowly past its strength it snaps in two at the worst section. Struck (a car, a falling
  // block, something flung by the wind) it goes into several pieces: a second break along its length, and a panel splits down its width too.
  function fracture(obj: Member) {
    const { L, xs } = obj, minPiece = 0.3, burst = obj.blow > HIT;
    const xf = clamp(xs[obj.maxK], -L / 2 + minPiece, L / 2 - minPiece);
    const t = obj.body.translation(), q = obj.body.rotation(), lv = obj.body.linvel(), av = obj.body.angvel();
    const where = memberPoint(obj, obj.maxK), sigma = burst ? obj.blow * obj.mat.strength : obj.sigma, mode = obj.mode, cap = burst ? obj.mat.strength : obj.cap;
    const ey = qrot(q, [0, 1, 0]), ex = qrot(q, [1, 0, 0]), ez = qrot(q, [0, 0, 1]);
    const kept = links.filter((l) => l.a === obj || l.b === obj).map((l) => { const P = linkPoint(l), r: Vec3 = [P[0] - t.x, P[1] - t.y, P[2] - t.z]; return { other: l.a === obj ? l.b : l.a, P, n: qrot(l.a.body.rotation(), l.na), len: l.len, flip: l.a !== obj, x: dot(r, ex), z: dot(r, ez) }; });
    const cuts = [-L / 2, xf, L / 2];
    if (burst) { const lo = xf + L / 2, hi = L / 2 - xf; if (Math.max(lo, hi) >= 2 * minPiece + 0.3) cuts.push(lo > hi ? (xf - L / 2) / 2 : (xf + L / 2) / 2); cuts.sort((a, b) => a - b); }
    const wide = burst && 2 * obj.half[2] >= 0.5, rows = wide ? [-1, 1] : [0], sc: [number, number] = wide ? [obj.scale[0], obj.scale[1] / 2] : obj.scale;
    remove(obj);
    const parts: Member[] = [], where2: { x0: number; x1: number; row: number }[] = [];
    for (let i = 0; i + 1 < cuts.length; i++) for (const row of rows) {
      const x0 = cuts[i], x1 = cuts[i + 1], len = x1 - x0, cx = (x0 + x1) / 2, dir = cx < xf ? -1 : 1;
      const r = qrot(q, [cx + dir * 0.004, 0, obj.off[2] + row * obj.half[2] / 2 * 1.01]);
      const lin = cross([av.x, av.y, av.z], r);
      const spin = qrot(q, [row * (burst ? 1.2 : 0), 0, dir * 0.9]);          // the pieces hinge apart at the break
      parts.push(addMember(obj.kind, [t.x + r[0], t.y + r[1], t.z + r[2]], q, len,
        { lin: [lv.x + lin[0] - ey[0] * 0.2 + ez[0] * row * 0.4, lv.y + lin[1] - ey[1] * 0.2 + ez[1] * row * 0.4, lv.z + lin[2] - ey[2] * 0.2 + ez[2] * row * 0.4], ang: [av.x + spin[0], av.y + spin[1], av.z + spin[2]] }, obj.uo + x0 + L / 2, sc, obj.fullL));
      where2.push({ x0, x1, row });
    }
    for (const piece of parts) { piece.k = { ...obj.k }; piece.fire = obj.fire ? { ...obj.fire } : null; }                      // as hot and as burnt as what it broke from
    for (const k of kept) {                                                                                                   // a fixing stays on the piece it is in
      let i = where2.findIndex((w) => k.x >= w.x0 && k.x <= w.x1 && (w.row === 0 || w.row === (k.z >= obj.off[2] ? 1 : -1))); if (i < 0) i = k.x < xf ? 0 : parts.length - 1;
      makeLink(parts[i], k.other, k.P, k.flip ? [-k.n[0], -k.n[1], -k.n[2]] : k.n, k.len);
    }
    events.push({ type: 'fracture', point: where, sigma, cap, mode, label: obj.label, mat: obj.mat, parts });
    return parts;
  }

  const ZERO = { x: 0, y: 0, z: 0 };
  // Rolling resistance: a round bar lying on something loses spin about its own axis at a steady rate, as a real tube does on a
  // real floor, so it stays where it is put and rolls to a stop instead of wandering off. It still rolls down a slope of more than a degree or so.
  function rolling() {
    for (const o of objects) {
      if (!isMember(o) || !o.roll || o.held) continue;
      const w = o.body.angvel(), ax = qrot(o.body.rotation(), [1, 0, 0]), spin = w.x * ax[0] + w.y * ax[1] + w.z * ax[2];
      if (!spin || Math.abs(ax[1]) > 0.7) continue;       // standing on end
      const d = -Math.sign(spin) * Math.min(Math.abs(spin), ROLL * G / o.roll * DT);
      o.body.setAngvel({ x: w.x + ax[0] * d, y: w.y + ax[1] * d, z: w.z + ax[2] * d }, false);
    }
  }
  // Nothing on a building site moves at hundreds of metres a second, or picks up more than a metre a second in a hundredth of
  // a second. When the solver is handed something it cannot resolve (thirty tonnes set down on a seven-kilo joist), this keeps
  // the result to parts being knocked aside and broken, not fired into the sky.
  const before = new Map<Part, number>(), was = new Map<Part, Vec3>();
  function note() { for (const o of objects) { const v = o.body.linvel(); before.set(o, Math.hypot(v.x, v.y, v.z)); was.set(o, [v.x, v.y, v.z]); } }
  // Blows. Most of a collision is over within one physics step, so it is caught there: the library reports every contact force
  // above a threshold, and those on a body whose speed changed by more than a metre a second in that step are kept (a fall of
  // five centimetres, or anything faster; setting a load down gently is not a blow).
  const queue = new R.EventQueue(true);
  function strike() {
    queue.drainContactForceEvents((ev) => {
      let F = ev.totalForceMagnitude(); if (!(F > 0)) return;
      const c1 = world.getCollider(ev.collider1()), c2 = world.getCollider(ev.collider2()); if (!c1 || !c2) return;
      const b1 = c1.parent(), b2 = c2.parent(), a = b1 ? byBody.get(b1.handle) ?? null : null, b = b2 ? byBody.get(b2.handle) ?? null : null;
      if ((!a && !b) || a === b || a?.held || b?.held) return;
      if ((a && sim.time - a.freed < 0.25) || (b && sim.time - b.freed < 0.25)) return;
      const dv = (o: Part | null) => { if (!o) return 0; const v = o.body.linvel(), w = was.get(o); return w ? Math.hypot(v.x - w[0], v.y - w[1], v.z - w[2]) : 0; };
      if (Math.max(dv(a), dv(b)) < 1.0) return;
      // Rigid bodies stop in one step; real ones crush and give for a few hundredths of a second. The force is what would
      // change the momentum that changed, over 30 ms.
      F = Math.min(F, Math.max(a ? a.mass * dv(a) : 0, b ? b.mass * dv(b) : 0) / 0.03);
      const sa = a ? before.get(a) ?? 0 : 0, sb = b ? before.get(b) ?? 0 : 0, striker = sa >= sb ? a : b, d = ev.totalForce();
      const near = c1.contactCollider(c2, 0.2), p: Vec3 = near ? [near.point1.x, near.point1.y, near.point1.z] : [c1.translation().x, c1.translation().y, c1.translation().z];
      const hit: Hit = { F, p, f: [d.x, d.y, d.z], striker, vpre: striker ? was.get(striker) ?? [0, 0, 0] : [0, 0, 0] };
      // something much heavier than what struck it does not notice (a kerb under a wheel, a slab under a falling brick)
      if (a && a.hits.length < 6 && (!b || b.mass >= a.mass / 4)) a.hits.push(hit);
      if (b && b.hits.length < 6 && (!a || a.mass >= b.mass / 4)) b.hits.push(hit);
    });
  }
  // How hard the worst blow of this frame bends a member, as a multiple of its strength: the force as a point load on a beam,
  // between simply supported (fixed in place) and free (it is flung, and only its own inertia resists).
  function blowOn(obj: Member): { u: number; k: number; sy: number; sz: number } {
    let u = 0, at = 0, sy = 0, sz = 0;
    const t = obj.body.translation(), q = obj.body.rotation(), ex = qrot(q, [1, 0, 0]), ey = qrot(q, [0, 1, 0]), ez = qrot(q, [0, 0, 1]), ft = obj.mat.strength * obj.k.s, L = obj.L, held = linksOf(obj).length ? 1 : 0.5;
    for (const h of obj.hits) {
      const x = clamp(dot([h.p[0] - t.x, h.p[1] - t.y, h.p[2] - t.z], ex), -L / 2 + 0.15 * L, L / 2 - 0.15 * L), lever = (x + L / 2) * (L / 2 - x) / L * held;
      const n = Math.hypot(h.f[0], h.f[1], h.f[2]) || 1, fy = Math.abs(dot(h.f, ey)) / n * h.F, fz = Math.abs(dot(h.f, ez)) / n * h.F;
      const v = (fy * lever / obj.sec.Sz + fz * lever / obj.sec.Sy) / ft;
      if (v > u) { u = v; at = x; const side = h.striker === obj ? -1 : 1, tot = fy + fz || 1; sy = side * Math.sign(dot(h.f, ey)) * fy / tot; sz = side * Math.sign(dot(h.f, ez)) * fz / tot; }
    }
    return { u, k: Math.round((at + L / 2) / L * NS), sy, sz };
  }
  function limit() {
    for (const o of objects) {
      if (o.held) continue;
      const v = o.body.linvel(), w = o.body.angvel(), sv = Math.hypot(v.x, v.y, v.z), sw = Math.hypot(w.x, w.y, w.z);
      const top = Math.min(MAX_V, (before.get(o) ?? 0) + MAX_DV);
      if (sv > top) o.body.setLinvel({ x: v.x * top / sv, y: v.y * top / sv, z: v.z * top / sv }, false);
      const reach = Math.max(o.half[0], o.half[1], o.half[2]), spin = Math.min(MAX_W, MAX_TIP / Math.max(reach, 0.05));
      if (sw > spin) o.body.setAngvel({ x: w.x * spin / sw, y: w.y * spin / sw, z: w.z * spin / sw }, false);
    }
  }
  // Is any carried part inside something that is not being carried? A ghost can be carried through anything, but it must not
  // turn solid there: two solid bodies that start out overlapping are thrown apart.
  function buried(): boolean {
    for (const o of carry) {
      const h = o.half, q = o.body.rotation(), t = o.body.translation(), off = qrot(q, o.off), near: RAPIER.Collider[] = [];
      world.intersectionsWithShape({ x: t.x + off[0], y: t.y + off[1], z: t.z + off[2] }, q, new R.Cuboid(h[0], h[1], h[2]), (c) => { near.push(c); return true; }, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, o.body);
      if (!near.length) continue;
      for (let ci = 0; ci < o.body.numColliders(); ci++) {
        const c = o.body.collider(ci);
        for (const c2 of near) { const hit = c.contactCollider(c2, 0); if (hit && hit.distance < -0.004) return true; }
      }
    }
    return false;
  }
  // the carried parts turn solid where they are, unless that is inside something: then they are lifted clear first
  function solid(o: Part): boolean {
    if (o.relT < 8 && buried()) { o.target[1] += 0.1; o.restY += 0.1; return false; }
    carry.forEach((c) => setGhost(c, false)); o.lowering = sim.time; return true;
  }
  function holdStep() {
    const o = sim.held; if (!o) return;
    const t = o.body.translation(), g = o.target;
    if (o.releasing && o.lowering == null && Math.hypot(g[0] - t.x, g[1] - t.y, g[2] - t.z) < 0.02) solid(o);
    // lowered like a crane load: gently, because what it will touch first is not always what was under the cursor
    if (o.lowering != null) g[1] = Math.max(o.restY - 0.08, g[1] - (g[1] - o.restY > 0.03 ? 0.3 : 0.08) * DT);
    let v: Vec3 = [(g[0] - t.x) * 16, (g[1] - t.y) * 16, (g[2] - t.z) * 16];
    const sp = Math.hypot(v[0], v[1], v[2]), cap = 12;
    if (sp > cap) v = [v[0] * cap / sp, v[1] * cap / sp, v[2] * cap / sp];
    for (const c of carry) { c.body.setLinvel({ x: v[0], y: v[1], z: v[2] }, true); c.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
  }

  function step(frameDt: number) {
    acc += Math.min(frameDt, 0.05);
    let steps = 0;
    if (sim.hazard && !sim.frozen && acc >= DT) sim.hazard.frame(Math.min(frameDt, 0.05));
    while (acc >= DT && steps < 6) {
      if (sim.hazard && !sim.frozen) sim.hazard.step(DT);
      holdStep(); rolling(); note(); world.step(queue); strike(); limit(); acc -= DT; sim.time += DT; steps++;
      const h = sim.held;
      if (h && h.lowering != null && (sim.time - h.lowering > 1.4 || carry.some((c) => gather(c).length))) finishRelease(h);
      else if (h && h.releasing && h.lowering == null && (h.relT += DT) > 2) solid(h);
    }
    if (!steps) return;
    const dt = steps * DT, alpha = 1 - Math.exp(-dt / TAU);
    contacts.length = 0;
    const all = new Map<Part, Contact[]>();
    for (const obj of objects) { const cs = gather(obj); weigh(obj, cs, dt); for (const c of cs) contacts.push(c); for (const e of obj.ext) cs.push(e); all.set(obj, cs); }
    if (links.length && !sim.frozen) solveLinks(all, alpha, dt);
    // a blow on a part goes through its fixings, shared between them; well past what they hold, they tear out at once
    const hadLinks = new Map<Part, number>(), pieces = new Map<Part, Part[]>(), struck = objects.filter((o) => o.hits.length && !sim.frozen);
    for (const o of struck) {
      const mine = [...linksOf(o)]; hadLinks.set(o, mine.length); if (!mine.length) continue;
      let F = 0; for (const h of o.hits) F = Math.max(F, h.F);
      for (const l of mine) {
        const left = Math.max(0.02, Math.min(l.a.k.s, l.b ? l.b.k.s : 1)), u = F / mine.length / (Math.min(l.Tcap, l.Vcap) * left);
        if (u > HIT && links.includes(l)) { events.push({ type: 'unlink', point: linkPoint(l), a: l.a.label, b: l.b ? l.b.label : 'the platform', fixing: l.fixing, count: l.count, how: 'sheared off', force: F / mine.length, cap: l.Vcap }); unlink(l); }
      }
    }
    const crushed: Block[] = [], smashed: Block[] = [];
    const snap: Member[] = [];
    for (const obj of objects) {
      const cs = all.get(obj)!;
      if (!isMember(obj)) {
        let load = 0; for (const c of cs) load += c.F;
        obj.load += alpha * (load / 2 - obj.load);              // force passing through the block
        // bearing area: the face that is flat to the ground as the block lies now
        const d = obj.dims, q = obj.body.rotation(), up = [0, 1, 2].map((i) => Math.abs(qrot(q, [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0])[1]));
        const ax = up[0] > up[1] && up[0] > up[2] ? 0 : up[1] >= up[2] ? 1 : 2;
        const area = obj.shape === 'cyl' ? (ax === 1 ? Math.PI * d[0] * d[0] / 4 : d[0] * d[1] * 0.2) : d[0] * d[1] * d[2] / d[ax];
        obj.sigma = obj.load / area;
        obj.maxUtil = Math.min(U_MAX, obj.sigma / ((obj.mat.comp ?? obj.mat.strength) * obj.k.s));
        const settled = !obj.held && !sim.frozen && sim.time - obj.released > 0.3 && sim.time - obj.born > 0.3;
        // a window or door breaks when more force passes through it (from what rests on it, or through its fixings) than its frame and glass can take
        if (obj.breaks && !obj.broken) {
          let through = obj.load, pushed = 0; for (const l of linksOf(obj)) through = Math.max(through, Math.hypot(l.F[0], l.F[1], l.F[2]));
          for (const e of obj.ext) pushed += e.F; through = Math.max(through, pushed);        // wind or water pressing on the glass itself
          const rated = obj.breaks * obj.k.s;
          obj.maxUtil = Math.min(U_MAX, through / rated);
          let hitF = 0; for (const h of obj.hits) hitF = Math.max(hitF, h.F);
          const u = Math.max(through, hitF > HIT * rated ? hitF : 0) / rated;
          obj.overT = u >= 1 && settled ? obj.overT + dt * Math.min(u * u, 80) : Math.max(0, obj.overT - dt / 2);
          if (obj.overT > LINK_HOLD) { obj.broken = true; const t = obj.body.translation(); events.push({ type: 'shatter', point: [t.x, t.y, t.z], label: obj.label, force: through, cap: obj.breaks }); }
        } else if (obj.checked && !obj.mat.ductile && obj.shape === 'box') {
          // a lump of brittle material loaded past its crushing strength splits
          obj.overT = obj.maxUtil >= 1 && settled ? obj.overT + dt : 0;
          if (obj.overT > LINK_HOLD && Math.max(obj.dims[0], obj.dims[2]) > 0.08) crushed.push(obj);
          else if (settled) {
            // Struck: stopped or started so sharply that the force needed would snap it across. Its weight times its change of
            // speed over the frame is that force; it bends as a slab across its longest side.
            const v = obj.body.linvel(); let F = obj.mass * Math.hypot(v.x - obj.pv[0], v.y - obj.pv[1], v.z - obj.pv[2]) / dt; for (const h of obj.hits) F = Math.max(F, h.F);
            const srt = [d[0], d[1], d[2]].sort((a, b) => a - b), cap = 4 * obj.mat.strength * obj.k.s * srt[1] * srt[0] * srt[0] / 6 / srt[2];
            if (F > HIT * cap && srt[2] > 0.16 && srt[2] > 1.6 * srt[0] && !linksOf(obj).some((l) => !l.b)) { obj.hit = F / cap; smashed.push(obj); }
          }
        }
      } else {
        solveMember(obj, cs, alpha, dt);
        const settled = !obj.held && sim.time - obj.released > 0.15 && sim.time - obj.born > 0.15;
        // it snaps once the overload has lasted: the jolt of something landing on it is over in a few hundredths of a second
        if (obj.hits.length && settled) {
          const b = blowOn(obj);
          if (b.u > HIT && b.u > obj.blow) { obj.blow = b.u; obj.maxK = clamp(b.k, 1, NS - 1); }
          if (obj.mat.ductile && b.u > 1.5) {
            // metal struck hard is bent on the spot, away from the blow: the harder, the further
            const k = clamp(b.k, 1, NS - 1), kmax = 4 * (obj.mat.elong ?? 0.15) / (obj.L / NS), add = Math.min(1.1, 0.1 * (b.u - 1)) / (obj.L / NS);
            obj.kpz[k] = clamp(obj.kpz[k] - b.sy * add, -kmax, kmax); obj.kpy[k] = clamp(obj.kpy[k] - b.sz * add, -kmax, kmax);
            if (Math.hypot(obj.kpz[k], obj.kpy[k]) >= 0.98 * kmax) obj.tearK = k;
          }
        }
        if (obj.tearK > 0 && obj.L > 0.7 && settled) { obj.maxK = obj.tearK; obj.mode = 'bending'; obj.sigma = obj.mat.strength; obj.cap = obj.mat.strength; snap.push(obj); continue; }
        const u = Math.max(obj.maxUtil, obj.blow);
        obj.hot = u >= 1 && settled ? obj.hot + dt * Math.min(u * u, 80) : Math.max(0, obj.hot - dt / 2);
        if (obj.mat.brittle && obj.hot > SNAP_HOLD && obj.L > 0.7 && (obj.blow || obj.mode !== 'buckling' || obj.overT > BUCKLE_HOLD)) snap.push(obj);
      }
    }
    for (const obj of snap) pieces.set(obj, fracture(obj));
    for (const obj of smashed) {
      if (!objects.includes(obj)) continue;
      // across its longest side, and across the next as well if it was hit hard enough
      const t = obj.body.translation(), q = obj.body.rotation(), lv = obj.body.linvel(), av = obj.body.angvel(), d = obj.dims, order = [0, 1, 2].sort((a, b) => d[b] - d[a]);
      const cuts = obj.hit > 3 * HIT && d[order[1]] > 0.3 ? [order[0], order[1]] : [order[0]], sc: Vec3 = [obj.scale[0], obj.scale[1], obj.scale[2]], F = obj.hit;
      for (const a of cuts) sc[a] /= 2;
      remove(obj);
      const parts: Block[] = [];
      for (const s0 of [-1, 1]) for (const s1 of cuts.length > 1 ? [-1, 1] : [0]) {
        const l: Vec3 = [0, 0, 0]; l[cuts[0]] = s0 * d[cuts[0]] / 4 * 1.01; if (cuts.length > 1) l[cuts[1]] = s1 * d[cuts[1]] / 4 * 1.01;
        const o = qrot(q, l), b = addBlock([t.x + o[0], t.y + o[1], t.z + o[2]], q, obj.kind, sc), w = cross([av.x, av.y, av.z], o);
        b.body.setLinvel({ x: lv.x + w[0] + o[0] * 0.5, y: lv.y + w[1] + o[1] * 0.5, z: lv.z + w[2] + o[2] * 0.5 }, true); b.body.setAngvel({ x: av.x + o[2] * 0.8, y: av.y, z: av.z - o[0] * 0.8 }, true);
        b.k = { ...obj.k }; b.fire = obj.fire ? { ...obj.fire } : null; parts.push(b);
      }
      events.push({ type: 'crush', point: [t.x, t.y, t.z], label: obj.label, sigma: F * (obj.mat.comp ?? obj.mat.strength), mat: obj.mat, parts });
      pieces.set(obj, parts);
    }
    // What was struck has broken or come away: it did not stop what struck it. The two share the striker's momentum, as in any
    // collision where they leave together (m1 v = (m1 + m2) v'), and go on from there.
    for (const o of struck) {
      const bits = pieces.get(o) ?? (objects.includes(o) && (hadLinks.get(o) ?? 0) > 0 && !linksOf(o).length ? [o] : null);
      if (bits) {
        let h = o.hits[0]; for (const x of o.hits) if (x.F > h.F) h = x;
        const st = h.striker;
        if (st && st !== o && objects.includes(st) && !bits.includes(st)) {
          const m2 = bits.reduce((m, b) => m + b.mass, 0), k = st.mass / (st.mass + m2), v = { x: h.vpre[0] * k, y: h.vpre[1] * k, z: h.vpre[2] * k };
          st.body.setLinvel(v, true);
          for (const b of bits) { const bv = b.body.linvel(); b.body.setLinvel({ x: bv.x * 0.2 + v.x, y: bv.y * 0.2 + v.y + 0.5, z: bv.z * 0.2 + v.z }, true); }
        }
      }
    }
    for (const o of objects) o.hits.length = 0;
    for (const obj of crushed) {
      const t = obj.body.translation(), q = obj.body.rotation(), ax = obj.dims[0] >= obj.dims[2] ? 0 : 2, sc: Vec3 = [obj.scale[0], obj.scale[1], obj.scale[2]], sigma = obj.sigma, lv = obj.body.linvel();
      sc[ax] /= 2;
      remove(obj);
      const parts = [-1, 1].map((sg) => { const o = qrot(q, [ax === 0 ? sg * obj.dims[0] / 4 : 0, 0, ax === 2 ? sg * obj.dims[2] / 4 : 0]); const b = addBlock([t.x + o[0] * 1.02, t.y + o[1] * 1.02, t.z + o[2] * 1.02], q, obj.kind, sc); b.body.setLinvel({ x: lv.x + o[0] * 0.6, y: lv.y, z: lv.z + o[2] * 0.6 }, true); return b; });
      events.push({ type: 'crush', point: [t.x, t.y, t.z], label: obj.label, sigma, mat: obj.mat, parts });
    }
    for (const obj of objects) { const v = obj.body.linvel(); obj.pv = [v.x, v.y, v.z]; }
    for (const obj of [...objects]) if (obj.body.translation().y < -8) { events.push({ type: 'lost', label: obj.label }); remove(obj); }
  }

  function setFrozen(on: boolean) {
    sim.frozen = on;
    for (const o of objects) {
      if (carry.includes(o)) continue;
      o.body.setBodyType(on ? R.RigidBodyType.Fixed : R.RigidBodyType.Dynamic, true);
      if (!on) { o.released = sim.time; o.body.setLinvel(ZERO, true); o.body.setAngvel(ZERO, true); }
    }
    if (on) for (const l of links) { l.F = [0, 0, 0]; l.M = [0, 0, 0]; l.Fi = [0, 0, 0]; l.Mi = [0, 0, 0]; l.util = l.tension = l.shear = l.moment = 0; }
  }

  function shatter(obj: Block, why = 'force') {
    if (obj.broken || !obj.breaks) return;
    obj.broken = true; const t = obj.body.translation();
    events.push({ type: 'shatter', point: [t.x, t.y, t.z], label: obj.label, force: why === 'heat' ? 0 : obj.load, cap: obj.breaks });
  }
  function burn(obj: Part) { const t = obj.body.translation(); events.push({ type: 'burnt', point: [t.x, t.y, t.z], label: obj.label }); remove(obj); }
  const sim: Sim = {
    world, objects, links, events, held: null, time: 0, contacts, forceScale, frozen: false, setFrozen, hazard: null, ground, shatter, burn, link: makeLink,
    moveGround(to) { ground.setNextKinematicTranslation({ x: to[0], y: to[1], z: to[2] }); },
    addBlock, addMember, remove, attach, assemble, detach, linkPoint, groupOf, clear, raycast, worldHalfHeight, restHeight, grab, moveHeld, release, rotateHeld, memberPoint, fibreStress, step,
    free() { world.free(); },
  };
  return sim;
}
