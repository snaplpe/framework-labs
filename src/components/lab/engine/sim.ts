// The 3D Lab's physics.
//
//   rigid bodies   Rapier: falling, sliding, hitting, stacking
//   assemblies     parts fixed together share one rigid body; what passes through the fixings, and how the assembly sways, comes
//                  from the structural solver (structure.ts). A fixing that has been dragged too far lets go, and the assembly comes apart there
//   members        beam theory: the stress along every beam, board and panel, how far it bends, and where it breaks
//   breaking       brittle things go into pieces with the shapes, weights and rough edges of real ones (fracture.ts)
//
// Nothing in this file touches the page or the renderer, so the same file runs headless under Node for testing (tools/lab/tests).
//
// How stress is found. Every step the solver reads the contact forces Rapier actually resolved on each member, adds what its fixings
// pass into it, and builds the internal force diagrams along its length: bending moment about both axes, shear both ways and axial
// force, with the member's own weight and inertia included (d'Alembert). From those:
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
//   ductile (steel, aluminium, reinforced concrete): the outer fibres yield at 100%; once the
//     whole section has yielded (the plastic moment) a hinge forms and the member bends permanently
//
// The parts themselves (materials, cross-sections, sizes) are data in parts.ts and are handed to createSim.

import type RAPIER from '@dimforge/rapier3d-compat';
import type { Fixing, FixingKey, Material, MemberKind, MemberSpec, PartKind, Section, SolidKind, SolidSpec } from './parts';
import { PIECES } from './pieces.ts';
import { coatsKey, type Coats } from './coat.ts';
import { JOINT, kitBody, type KitBody } from './kitbody.ts';
import { axisOf, boxOf, dentOf, holds as yields, hurtAt, limitOf, luck, newCar, reshape, shatters, shiftAt, sideOf, type Car, type Crush, type Dent } from './cars.ts';
import { createStructure, joint, LEVER, node, type Joint, type Node, type Structure } from './structure.ts';
import { add, clamp, cross, dot, inv3, len, mv, principal, QI, qaxis, qinv, qmat, qmul, qnorm, qrot, qturn, rng, scale, sub, turned, unit, xyz, type Quat, type Vec3, type XYZ, hyp2, hyp3 } from './math.ts';
import { box, cut as cutSolid, faceNormal, facePatch, patch, prism, type OBB, type Patch, type Solid } from './solid.ts';
import { across, CRACK, bond, boxCuts, cellOf, divide, extent, groups, isPlate, loosen, MORTAR, post, RULES, sections, shell, squashSeeds, strike, thinAxis, tiling, type Blow, type Bond, type Cell, type Cut, type Masonry, type Rule } from './fracture.ts';
export type { Quat, Vec3 } from './math.ts';

type Rapier = typeof RAPIER;
export interface Catalogue {
  MEMBERS: Record<MemberKind, MemberSpec>; SOLIDS: Record<SolidKind, SolidSpec>; MATERIALS: Record<string, Material>;
  scaleSection(s: Section, sy: number, sz: number): Section;
  fixingFor(a: Material, b: Material | null, ra?: FixingKey, rb?: FixingKey, cast?: boolean): Fixing;
}

const G = 9.81;
export const NS = 24;                 // station intervals along a member
const MAX_V = 90, MAX_W = 40;         // the fastest anything may move or spin, m/s and rad/s
const MAX_TIP = 45;                   // the fastest the far end of a tumbling part may sweep, m/s: long things turn slowly
const U_MAX = 5;                      // the highest utilisation reported: past this a part is breaking, not carrying
const FIX = 0.7;                      // fixings as built on site against the catalogue value of the fasteners
const SNAP_HOLD = 0.1;                // a brittle member breaks after this long over its strength, s (sooner the further over it is)
const ROLL = 0.03;                    // rolling resistance of a round bar, as a fraction of its weight
const FOLLOW = 3;                     // how fast the collision shape may move to follow the bend, m/s
const TAU = 0.05;                     // smoothing time for the force diagrams, seconds
const PLASTIC_RATE = 0.8;             // hinge rotation speed: curvature per second per unit of overload
const GRIP = 0.4;                     // friction between two parts pressed together at a fixing
const LINK_HOLD = 0.2;                // glass holds a force past its rating this long before it goes, seconds (less the further past it is)
const BUCKLE_HOLD = 0.25;             // a strut has to stay over its buckling load this long before it gives way, seconds
const REACH = 0.02;                   // parts this close can be fixed together, m
const SWEEP = 0.8;                    // how far ahead a fast thing looks for what it is about to hit, m (as far as anything goes in a step)
const RUBBLE = 420;                   // about how many broken pieces there may be: past this things break into fewer and bigger ones, and the rest is dust
const CRUMB = 4;                      // a loose broken piece lighter than this is only ever pushed about, kg

export const PLATFORM = { x: 32, z: 20, thick: 0 };   // the work slab is flush with the lab floor: it is a painted surface, not a step,
                                                      // so hiding it during a simulation or a scene change moves nothing and breaks nothing
export const FLOOR = 160;             // the lab floor around the platform, metres square
const LEVEL = [16.4, 10.4];             // out in the open the ground is dead level this far from the middle, m
const AWAY = 170;                     // what has been carried further than this is out of sight and gone, m

// ---- what the rest of the app sees ----
// The rigid body a part belongs to, asked and told about through the part: a part fixed to others answers for its own place in the assembly.
export interface Body {
  readonly handle: number; readonly raw: RAPIER.RigidBody;
  translation(): XYZ; rotation(): Quat; linvel(): XYZ; angvel(): XYZ; mass(): number;
  setTranslation(v: XYZ, wake: boolean): void; setRotation(q: Quat, wake: boolean): void; setLinvel(v: XYZ, wake: boolean): void; setAngvel(v: XYZ, wake: boolean): void;
  addForce(f: XYZ, wake: boolean): void; addForceAtPoint(f: XYZ, p: XYZ, wake: boolean): void; applyImpulse(j: XYZ, wake: boolean): void; applyImpulseAtPoint(j: XYZ, p: XYZ, wake: boolean): void;
  resetForces(wake: boolean): void; resetTorques(wake: boolean): void; setLinearDamping(k: number): void; setAngularDamping(k: number): void;
  lockRotations(on: boolean, wake: boolean): void; setEnabledTranslations(x: boolean, y: boolean, z: boolean, wake: boolean): void;
  numColliders(): number; collider(i: number): RAPIER.Collider; isSleeping(): boolean; wakeUp(): void;
}
interface Carried {
  held: boolean; ghost: boolean; releasing: boolean; lowering: number | null; relT: number;
  target: Vec3; restY: number; grabX: number; released: number; born: number;
}
// one convex piece of a part's collision shape, in the part's own frame. A long part that bends is a chain of them, and they follow the bend.
interface Shape { cell?: number; make(): RAPIER.ColliderDesc; feel: Vec3; p: Vec3; q: Quat; c: RAPIER.Collider | null; seg: { x: number; y0: number; z0: number; q0: Quat; p: Vec3; a: number; b: number; on: [number, number]; look: number; fall: number } | null }
// a box round one piece of a part, for finding what it touches (`exact`: the piece is that box)
interface Feel { c: Vec3; q: Quat; h: Vec3; exact: boolean; v?: Vec3[] }
interface Common extends Carried {
  lot?: number;         // which ready-made building it came with, until somebody moves it by itself
  stem?: number;        // which one it broke off from
  root?: number;        // the part it is a length of, once that has snapped
  peak?: number;        // the most of its strength it has had to use since the disaster began
  tough?: number;       // how many times as strong as it came it has been made (what k starts from)
  fits?: Fit[];         // the hardware that did it
  guard?: number;       // how many times as well as it came it stands up to fire
  coats?: Coats; ck?: string;    // what it is painted with, surface by surface, and that as one word (only for the eye)
  id: number; label: string; mat: Material; body: Body; mass: number;
  half: Vec3; off: Vec3;  // bounding box: half sizes, and its centre measured from the body's origin (the centroid)
  pv: Vec3;             // its velocity at the last reading (for its acceleration)
  ext: Contact[];       // forces put on it this frame from outside the physics: wind, water (a simulation sets these)
  k: { s: number; e: number };   // what is left of its strength and of its stiffness, 0..1 (fire lowers them)
  fire: FireState | null;        // how hot and how burnt it is, once a fire simulation has touched it
  load: number;         // contact force on it, N
  sigma: number;        // peak stress, Pa
  maxUtil: number;      // peak stress as a share of the material's strength
  links: Link[];        // the fixings on it
  // ---- how it sits in its assembly
  cl: Cluster;
  lp: Vec3; lq: Quat;                // its place in the assembly's frame, as built
  cm: Vec3; J: number[]; lc: Vec3;   // its centre of mass and its inertia about it, in its own frame; and that centre in the assembly's
  el: Node | null; lax: Float64Array | null; laxAt: number;                   // how far the structural solver has it moved and turned from there
  dp: Vec3; dq: Quat; laidP: Vec3; laidQ: Quat;     // its place with that included, and where its collision shape was last put
  wp: Vec3; wr: Quat;                // and where that is in the world
  shapes: Shape[]; feel: Feel[]; friction: number; bounce: number;
  touch: Set<Pair>; cs: Contact[];   // what it is touching, and the forces on it this step
  worn: number;                      // how much of its resistance to a knock earlier knocks have used up, 0..1
  car?: Car | null; dent?: Dent | null;      // a vehicle: how it folds and rolls (cars.ts); or a piece that has come off one, in the shape it had then
}
export interface Block extends Common {
  kind: SolidKind; shape: 'box' | 'cyl'; dims: Vec3; scale: Vec3;
  checked: boolean;       // made of one material, so its crushing stress means something
  breaks: number;         // a window or door: the force through it that breaks it, N (0: it does not break)
  hit: number;            // how hard it was last struck, as a multiple of what would break it
  broken: boolean; overT: number;
  cuts: Cut[] | null;     // a brittle block: the sections its bending is checked at
  kit: KitBody | null;    // a fitting or a piece of furniture: the pieces and joints it is made of
  kitU?: number;          // how near its worst joint is to its strength
}
// The end of a member that has snapped: which crack it is (both sides of it have the same number, and fit), where along the original member,
// which side of the section was being stretched, and how suddenly it went (0 slowly, 1 with a bang).
export interface Break { seed: number; at: number; pull: [number, number]; bang: number }
// What a broken piece came from: its surface, its grain and its strength are still those of the whole.
export interface Whole { id: number; kind: PartKind; label: string; mat: Material; bases: Solid[]; rho: number; L: number; uo: number; fullL: number; scale: number[]; dims: Vec3; wall: Masonry | null; tiled: [number, number] | null; kit?: KitBody | null; coats?: Coats; ck?: string; stem?: number; root?: number }
// A piece of something that broke: one or more cells still holding together, in the frame of the whole it came from (`home`: where its middle was there).
export interface Chunk extends Common {
  kind: PartKind; from: Whole; cells: Cell[]; bonds: Bond[]; home: Vec3; dims: Vec3;
  cuts: Cut[]; crumb: boolean; worst: Cut | null; kitU?: number;
}
export interface Member extends Common {
  kind: MemberKind; sec: Section; L: number; piece: boolean;
  hot: number;                              // how long it has been loaded past its strength, s (a heavy overload counts for more)
  tearK: number;                            // the station where a hinge has folded as far as the metal will stretch (-1: none)
  blow: number;                             // the worst this instant, before smoothing, as a multiple of its strength
  blowK: number;                            // and where
  spring: number;                           // the energy it would have taken up in bending under that load, J
  shock: number;                            // the energy of blows it is still taking up, J
  bang: number;                             // struck, and past what it could take by this much (0: overloaded slowly)
  roll: number;                             // a round bar or tube: its radius, m (0 for every other section)
  scale: [number, number]; fullL: number;   // how the profile was resized (height, width), and the length it was made at
  uo: number;                               // where this piece started along the original member (keeps the grain continuous across a break)
  xs: Float32Array;                         // station positions along the member
  Mz: Float32Array; My: Float32Array;       // bending moments (from forces along y, along z)
  N: Float32Array;                          // axial force, tension positive
  Vy: Float32Array; Vz: Float32Array;       // shear forces
  u: Float32Array; v: Float32Array; w: Float32Array;         // how far each station has moved from the straight member, along x, y and z (elastic + permanent)
  a: Float32Array; b: Float32Array;         // which way the member runs there: its angle from the straight, towards y and towards z
  kz: Float32Array; ky: Float32Array;       // curvature now, and how fast it is changing
  kvz: Float32Array; kvy: Float32Array;
  kpz: Float32Array; kpy: Float32Array;     // the part of it that is permanent (plastic)
  om: [number, number];                     // how fast it swings of its own accord, bending about z and about y, rad/s
  rides: number;                            // what it carries, as a multiple of its own weight: that has to swing with it
  util: Float32Array;                       // governing utilisation at each station
  maxK: number; mode: Mode;                 // where the peak is, and which check governs there
  cap: number;                              // the strength `sigma` is being compared with, Pa
  tension: number; tensionK: number; tensionAt: [number, number];   // peak tensile stress, its station, and the fibre of the section it is in (y, z)
  axial: number; Pcr: number;               // axial force (compression negative) and the Euler buckling load, N
  overT: number; buckled: boolean;          // how long it has been over its buckling load; whether it has given way
  defl: number;                             // sag right now, m
  set: number;                              // permanent sag left by yielding, m
  yielded: boolean;
  ends: [Break | null, Break | null];       // where it has snapped off, at its -x and its +x end
  sum: number; turn: number; steady: boolean; skipped: number;      // what was on it when it was last worked out; whether it had come to rest under that; steps since
}
export type Mode = 'bending' | 'compression' | 'shear' | 'buckling';
/** How a member is bent: its curvature at every station, towards y and towards z, 1/m; how much of that is for good; and what it carries (N, and as a multiple of its own weight). */
export interface Bow { z: number[]; y: number[]; pz?: number[]; py?: number[]; on: [number, number] }
export type Part = Block | Member | Chunk;
export const isMember = (o: Part): o is Member => 'sec' in o;
export const isChunk = (o: Part): o is Chunk => 'cells' in o;

// A force on a part at a point (world axes). `other`: the part it comes from, by number (-2 the ground, -3 wind or water).
export interface Contact { p: Vec3; f: Vec3; F: number; other: number; deep?: number }
interface Pair { key: string; c1: RAPIER.Collider; c2: RAPIER.Collider; a: Part | null; b: Part | null; fa: Contact[]; fb: Contact[]; F: number; felt: boolean; deep: number; meet: Meet; woke: number }
// Everything two parts touch one another at. F: how hard they push in all; Fw: how hard last step; live: counts down from the last blow; met: how
// fast the two would run into one another this step if they did not push. ca, cb: the first (the second) is a loose part caught between this and something else.
interface Meet { a: Part | null; b: Part | null; pairs: Set<Pair>; F: number; Fw: number; live: number; met: number; since: number; ca: boolean; cb: boolean; peak?: number; odd: number; deck?: boolean }      // deck: the other side is not the ground but the platform a crane lifts with
// An assembly: parts fixed to one another, moving as one rigid body. Fixed down to the ground it rides on it.
export interface Cluster {
  id: number; body: RAPIER.RigidBody; parts: Part[]; anchored: boolean;
  m: number; com: Vec3; I: number[]; Ii: number[];       // mass, centre and inertia, in the body's frame
  home: Vec3;                                            // anchored: where it stands when the ground is where it started
  rides: { p: Vec3; q: Quat } | null;                    // anchored to the platform of a crane: where it stands on that
  t: Vec3; r: Quat; v: Vec3; w: Vec3; pv: Vec3; pw: Vec3;   // where it is and how it moves; and how it moved before the last step
  st: Structure | null; feet: Joint[]; green: boolean;   // its structural model; never yet settled under its own weight
  f: Float64Array; still: number; calm: boolean; asleep: boolean; had: number;         // the loads last solved for; how long nothing has changed; so there is nothing to do; and it is left out of the physics, and how hard things pressed on it then
  dv: Vec3; dw: Vec3;                                    // the speed the contact solver left it with, when some was given back to it afterwards
  pt: Vec3; pr: Quat;                                                   // where it was before the last step
  mark: Vec3; face: Quat; path: number; restless: number;               // where it was half a second ago, how far it has travelled since, and for how many half seconds it has only trembled
  ref: number[]; touches: number; lazy: boolean;                        // where it was when it last moved to speak of; how many things it touches
  stout: number;                                         // how many times its real mass the contact solver is told it has (more than 1 only while squeezed)
}
// Two parts fixed together (or one part fixed down to the platform, b = null).
export interface Link {
  id: number; a: Part; b: Part | null;
  pa: Vec3; na: Vec3; ta: Vec3;       // where it is, which way it faces (from a towards b) and which way it runs, in a's own frame
  len: number; wide: number;          // how long and how wide a patch the two parts share there, m
  fixing: Fixing; count: number;      // what it is fixed with, and how many
  Tcap: number; Vcap: number;         // what they hold together, pulled and sheared, N
  F: Vec3; M: Vec3;                   // force and moment passing through it, on a (world axes, smoothed)
  Fi: Vec3; Mi: Vec3;                 // the same, at this instant
  tension: number; shear: number; moment: number; util: number;
  peak?: number;                      // the most of its strength it has had to use since the disaster began
  fits?: Fit[]; firm?: number;        // brackets and the like that have been added to it, on a; how much stiffer they make it
  slip: number;                       // how far it has been dragged, as a share of what it can stand: 1 and it lets go
  deck?: boolean;                     // (b: null) not to the ground: chained down on the platform of a crane
  j: Joint | null;                    // its place in the structural model
}
/** A piece of hardware put in to hold something better, such as an angle bracket. It is drawn on the part it sits on (`p`: where, `m`: where its model's x, y and z go, three numbers each, in
 *  that part's own frame), and what it holds is counted in what the joint or the part can take. */
export interface Fit { kind: string; p: Vec3; m: number[]; coats?: Coats; ck?: string }
/** What gave way in a disaster, and why: the first time each thing did. For whoever wants to know afterwards what was too weak. `a`, `b`: the ids of the whole parts it happened to
 *  (b: null for the ground); `link`: the id of the fixing; `t`: seconds into the disaster. */
export interface Fault { t: number; k: 'joint' | 'broke' | 'glass' | 'bent' | 'burnt' | 'gone'; a: number; b: number | null; link: number; at: Vec3; how: string; force: number; cap: number; speed: number; use: number; mat: Material; label: string }      // use: how many times what it could take was on it
export type SimEvent =
  | { type: 'strike'; point: Vec3; label: string }
  | { type: 'blast'; point: Vec3; label: string }
  | { type: 'burnt'; point: Vec3; label: string }
  | { type: 'ignite'; point: Vec3; label: string }
  | { type: 'unlink'; point: Vec3; a: string; b: string; fixing: Fixing; count: number; how: 'pulled out' | 'sheared off' | 'levered off'; force: number; cap: number }
  | { type: 'fracture'; point: Vec3; sigma: number; cap: number; label: string; mode: Mode; mat: Material; parts: Member[] }
  | { type: 'yield'; point: Vec3; label: string; mat: Material; part: Member }
  | { type: 'buckle'; point: Vec3; label: string; force: number; Pcr: number; part: Member }
  | { type: 'shatter'; point: Vec3; label: string; force: number; cap: number; part: Block }
  | { type: 'crumble'; point: Vec3; label: string; mat: Material; cells: Solid[]; home: Vec3; rot: Quat; vel: Vec3; spin: Vec3; dir: Vec3; speed: number }     // a clump of toughened glass gone to dice
  | { type: 'crush'; point: Vec3; label: string; sigma: number; mat: Material; parts: Part[] }
  | { type: 'smash'; point: Vec3; dir: Vec3; speed: number; label: string; mat: Material; area: number; size: number; hard: number; first: boolean; parts: Part[] }   // area: how much new surface; size: how big the patch that was hit is; hard: how far past what it takes
  | { type: 'lost'; label: string };

export interface Sim {
  readonly faults: Fault[];                        // what gave way in the last disaster, in the order it did
  world: RAPIER.World; objects: Part[]; links: Link[]; events: SimEvent[]; held: Part | null; time: number; contacts: Contact[];
  panesOf(o: Part): { was: number; cap: number }[];
  jointsOf(o: Part): { a: string; b: string; use: number; T: number }[];                    // how hard each joint of a fitting is working
  addBlock(pos: Vec3, quat?: Quat, kind?: SolidKind, scale?: Vec3): Block;
  addMember(kind: MemberKind, pos: Vec3, quat?: Quat, L?: number, vel?: { lin: Vec3; ang: Vec3 } | null, uo?: number, scale?: [number, number], fullL?: number): Member;
  addChunk(from: Whole, cells: Cell[], bonds: Bond[], pos: Vec3, quat: Quat, car?: Car | null, warp?: ((p: Vec3) => Vec3) | null, off?: boolean): Chunk;   // put back a broken piece (restoring a saved scene)
  remove(obj: Part): void;
  attach(obj: Part, toPlatform?: boolean, reach?: number): Link[];   // fix it to every part it touches or is within `reach` of (or, touching none, to the platform)
  link(a: Part, b: Part | null, at: Vec3, normal: Vec3, len: number, along?: Vec3, wide?: number): Link;   // put back a fixing that is known (restoring a saved scene)
  assemble(parts: Part[], reach?: number, founded?: Part[]): void;                     // fix a set of parts just placed to each other wherever they touch, before anything has moved
  detach(obj: Part): number;
  unlink(l: Link): void;                                  // undo this one fixing
  bowOf(o: Part): Bow | undefined;                        // how it is bent (undefined: it is as good as straight)
  bow(o: Part, b: Bow): void;                             // bends one that has just been put there, all at once
  linkPoint(l: Link): Vec3;
  restOf(o: Part): { p: Vec3; q: Quat };                   // where it would be if its building did not give under its own weight: that is how it is saved, or it would sink a little more every time it is put back
  groupOf(obj: Part): Part[];                             // it and everything fixed to it, directly or through other parts
  clear(): void;
  raycast(o: Vec3, d: Vec3, exclude?: Part | Set<Part> | null): { obj: Part | null; point: Vec3; normal: { x: number; y: number; z: number } } | null;
  stands(x: number, z: number): boolean;     // is there something there that one would walk into?
  partOf(c: RAPIER.Collider): Part | null;                // whose collision shape is this?
  ofCar(car: Car): Part | null;                           // what a vehicle is now: bits come off it, and what is left is a new part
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
  groundAt(): Vec3;                                      // where the ground is now
  settleGround(): void;                                  // the shaking is over: let it come gently back to where it belongs
  moveGround(to: Vec3): void;                             // where the ground should be after the next physics step
  // A platform that things stand on and that goes its own way: what a crane lifts them with. `half`: its half length, thickness and width; its upper side is at the height of `p`. Null takes it away.
  setDeck(half: Vec3 | null, p?: Vec3, q?: Quat): void;
  moveDeck(p: Vec3, q: Quat): void;                       // where it should be after the next physics step
  freeDeck(mass: number, hinge?: { at: Vec3; axis: Vec3 } | null): void;      // it is let go: from now on it falls like anything else, or hangs by one edge. Called again without a hinge, that lets go too
  beach(mass: number): void;                              // it has come down and stays where it lies, a part like any other, and what is still made fast to it is fixed to it
  deckAt(): { p: Vec3; q: Quat; v: Vec3 } | null;
  jolt(v: number): void;                                  // the platform has met the ground at this speed, and stops: all that stands on it is struck from below
  unmoor(parts: Part[]): number;                          // undo everything that holds these to the ground, or to the platform
  board(parts: Part[]): number;                           // what holds these to the ground is undone there and made fast to the platform instead; how many fixings that was
  shatter(obj: Part, why?: string): void;                 // break a window, door or panel's glass
  glazed(obj: Part): boolean;                             // is there glass in it that can still break?
  burn(obj: Part): void;                                  // a part burnt away to nothing
  dented(obj: Part): void;                                // a vehicle whose crumpling has been set from outside: its collision shape follows
  setLand(h: ((x: number, z: number) => number) | null): void;      // the lie of the land round about, where the lab stands somewhere on Earth
  landAt(x: number, z: number): number;                   // how high the ground is there
  soft: boolean;                                          // the ground is earth and grass, not concrete
  setFrozen(on: boolean): void;                           // freeze: nothing moves or falls until it is switched off; parts can still be carried and set down
  step(frameDt: number): void;
  slice(frameDt: number, ms: number): boolean;            // the same, but only for so long: true once it is done (and until then it goes on from where it was)
  finish(): void;                                         // the rest of a step that is being worked out in slices
  readonly midway: boolean;                               // is there one?
  coarse: boolean;                                        // steps of a fortieth of a second will do for the biggest wrecks
  readonly pace: number;                                  // how long a step is, s
  free(): void;
}

// A part in a fire: its temperature, whether it is alight, and how deep the char has gone.
export interface FireState { T: number; burning: boolean; since: number; char: number; out: boolean; mins?: number }
// A simulated disaster. `step` runs before every physics step (to move the ground); `frame` runs once per frame, before the
// physics, and puts its forces on the parts (Part.ext, and the same forces on their bodies).
export interface Hazard { step(dt: number): void; frame(dt: number): void; frames?(dt: number): Generator<void, void> }      // frames: the same as frame, with pauses in it

export function createSim(R: Rapier, cat: Catalogue): Sim {
  const { MEMBERS, SOLIDS, MATERIALS } = cat;
  const world = new R.World({ x: 0, y: -G, z: 0 });
  let DT = 1 / 120;                                        // the physics step: 120 a second, 60 while hundreds of pieces are in motion
  world.timestep = DT;
  // (after every step the library goes over all bodies and shapes, to give a face to any that came to be inside it: soft ones that have torn. There are none here: everything is made and taken away by hand)
  (world as unknown as { mapNewSoftBodies(): void }).mapNewSoftBodies = () => {};
  // Contacts are springs whose stiffness follows the lighter body, so at the library's own 30 Hz a tonne set on a brick pushes the
  // brick into the floor. They can be as stiff as the solver has sub-steps to follow (a tenth of its rate, measured: past that a block
  // on a plank chatters and walks): very stiff while little is moving, less so when hundreds of pieces are.
  let grade = -1;
  function tune() {
    let n = 0, busy = 0; clusters.forEach((cl) => { if (!cl.anchored && !cl.calm) n++; if (!cl.calm) busy += cl.parts.length; });      // (busy: all the parts of what is moving or being shaken, fixed together or not)
    const g = n <= (grade === 0 ? 50 : 36) ? 0 : n <= (grade === 1 ? 110 : 85) ? 1 : n <= (grade === 2 ? 260 : 210) ? 2 : n <= (grade === 3 ? 470 : 400) ? 3 : n <= (grade === 4 ? 780 : 680) ? 4 : 5, pace = n > (DT > 0.01 ? 130 : 210) || busy > (DT > 0.01 ? 90 : 110) ? (sim.coarse && n > (DT > 0.02 ? 420 : 520) ? 1 / 40 : 1 / 60) : 1 / 120; if (g === grade && pace === DT) return; grade = g;
    if (pace !== DT) { DT = pace; world.timestep = DT; clusters.forEach((cl) => cl.st?.retime(DT)); }
    // (in a crowd a beam is one box and not two flanges and a web: nine in ten of the pairs looked at do not touch, and there are nine times as many between things of three pieces)
    if (g >= 3) for (const o of objects) if (isMember(o) && o.sec.pieces.length > 1 && o.feel.length > 1 && !o.held) { unlay(o); chain(o, rough(o)); lay(o); }
    const it = [32, 24, 14, 8, 6, 4][g]; world.numSolverIterations = it; world.integrationParameters.contact_natural_frequency = it * 11 / (120 * DT);
  }

  const ground = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
  const flat: RAPIER.Collider[] = [], slab = (x: number, z: number, a: number, b: number) => world.createCollider(R.ColliderDesc.cuboid(a, 1, b).setTranslation(x, -1, z).setFriction(0.75).setRestitution(0.02), ground);
  function level() {                                       // the slab and the lab floor: one flush surface at y = 0, that goes on, out of sight, for what is thrown or driven that far
    flat.push(slab(0, 0, FLOOR / 2, FLOOR / 2)); for (const [x, z, a, b] of [[1, 0, 1, 2.5], [-1, 0, 1, 2.5], [0, 1, 0.5, 1], [0, -1, 0.5, 1]]) flat.push(slab(1.5 * FLOOR * x, 1.5 * FLOOR * z, a * FLOOR, b * FLOOR));
  } level();
  // Somewhere on Earth: level where things are built, and round about it the lie of the land, for what is thrown or driven that far
  const hilly: RAPIER.Collider[] = []; let landAt: ((x: number, z: number) => number) | null = null;
  function setLand(h: ((x: number, z: number) => number) | null) {
    for (const c of [...hilly.splice(0), ...flat.splice(0)]) world.removeCollider(c, true); landAt = h; if (!h) { level(); return; } const n = 300, size = 2 * AWAY + 10, H = new Float32Array((n + 1) * (n + 1)), at = (i: number) => (i / n - 0.5) * size;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const x = at(j), z = at(i); H[j * (n + 1) + i] = Math.abs(x) < LEVEL[0] && Math.abs(z) < LEVEL[1] ? -0.08 : h(x, z); }       // (column by column: a column runs along z)
    hilly.push(slab(0, 0, LEVEL[0] + 0.4, LEVEL[1] + 0.4), world.createCollider(R.ColliderDesc.heightfield(n, n, H, { x: size, y: 1, z: size }).setFriction(0.8).setRestitution(0.02), ground));
  }
  // The platform a crane lifts with. As long as it hangs it goes where the crane takes it, and what stands on it rides on it as it rode on the ground. Let go, it is a thing like any other: a raft of steel.
  let deck: { body: RAPIER.RigidBody; col: RAPIER.Collider; half: Vec3; p: Vec3; q: Quat; v: Vec3; w: Vec3; a: Vec3; al: Vec3; to: { p: Vec3; q: Quat } | null } | null = null, raft: { o: Block; half: Vec3; hook: RAPIER.RigidBody | null } | null = null;
  const crew = new Set<Part>(); let jolted = 0, sprung = 0;            // all that is on it; how fast it was going when it met the ground, until that has been felt
  function takeDeck() { crew.clear(); if (!deck) return; for (const x of Array.from(pairs.values())) if (x.meet.deck) { const o = x.a; part(x); if (o) stir(o.cl); } world.removeRigidBody(deck.body); deck = null; }
  function setDeck(half: Vec3 | null, p: Vec3 = [0, 0, 0], q: Quat = QI) {
    for (const l of links) if (l.deck) { l.deck = undefined; touched.add(l.a.cl); }      // (what was made fast to it stands on the ground again)
    takeDeck(); if (raft) { if (raft.hook) world.removeRigidBody(raft.hook); if (objects.includes(raft.o)) remove(raft.o); raft = null; } if (!half) return;
    const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(p[0], p[1], p[2]).setRotation(q)), col = world.createCollider(R.ColliderDesc.cuboid(half[0], half[1], half[2]).setTranslation(0, -half[1], 0).setFriction(0.9).setRestitution(0).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), body);
    deck = { body, col, half, p, q, v: [0, 0, 0], w: [0, 0, 0], a: [0, 0, 0], al: [0, 0, 0], to: null };
  }
  function asRaft({ half: h, p, q }: { half: Vec3; p: Vec3; q: Quat }, mass: number): Block { const o = addBlock(sub(p, qrot(q, [0, h[1], 0])), q, 'raft', [2 * h[0] / SOLIDS.raft.dims[0], 2 * h[1] / SOLIDS.raft.dims[1], 2 * h[2] / SOLIDS.raft.dims[2]]); o.mass = mass; o.J = boxI(mass, 2 * h[0], 2 * h[1], 2 * h[2]); weigh(o.cl); return o; }
  // It has come down and stays where it lies: a thing among things, too heavy to shift, and what is still made fast to it is fixed to it from now on.
  function beach(mass: number) {
    if (!deck) return; const D = deck, tied = links.filter((l) => l.deck), o = asRaft(D, mass); for (const l of tied) l.deck = undefined; takeDeck(); raft = { o, half: D.half, hook: null };
    for (const l of tied) { l.b = o; o.links.push(l); touched.add(l.a.cl); } const l = makeLink(o, null, sub(D.p, qrot(D.q, [0, 2 * D.half[1], 0])), [0, -1, 0], 1.8 * D.half[0], qrot(D.q, [1, 0, 0]), 1.8 * D.half[2]); l.Tcap = l.Vcap = 6e6; touched.add(o.cl);
  }
  function freeDeck(mass: number, hinge: { at: Vec3; axis: Vec3 } | null = null) {
    if (raft?.hook) { world.removeRigidBody(raft.hook); raft.hook = null; raft.o.cl.body.setAngularDamping(0.05); stir(raft.o.cl); }
    if (deck) {
      const D = deck, h = D.half, o = asRaft(D, mass), c = o.wp;
      o.cl.v = add(D.v, cross(D.w, sub(c, D.p))); o.cl.w = D.w; o.cl.body.setLinvel(xyz(o.cl.v), true); o.cl.body.setAngvel(xyz(D.w), true); takeDeck(); raft = { o, half: h, hook: null };
    } if (!raft || !objects.includes(raft.o)) return; const o = raft.o;
    // (the axis is told in the frame the two have in common: so what it hangs from is turned the way it is)
    if (hinge) { raft.hook = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(hinge.at[0], hinge.at[1], hinge.at[2]).setRotation(o.wr)); const back = qinv(o.wr); world.createImpulseJoint(R.JointData.revolute({ x: 0, y: 0, z: 0 }, xyz(qrot(back, sub(hinge.at, o.wp))), xyz(qrot(back, hinge.axis))), raft.hook, o.cl.body, true); o.cl.body.setAngularDamping(0.3); }
  }
  const deckAt = (): { p: Vec3; q: Quat; v: Vec3 } | null => { if (deck) return { p: deck.p, q: deck.q, v: deck.v }; if (!raft || !objects.includes(raft.o)) return null; const o = raft.o; return { p: add(o.wp, qrot(o.wr, [0, raft.half[1], 0])), q: o.wr, v: o.cl.v }; };
  const deckV = (P: Vec3): Vec3 => add(deck!.v, cross(deck!.w, sub(P, deck!.p)));
  // how fast the point P of something that is fixed down is carried along: with the ground, or with that platform
  const ridden = (cl: Cluster, P: Vec3): Vec3 => (cl.rides && deck ? deckV(P) : gv);
  const footOf = (m: Meet | null | undefined, P: Vec3): Vec3 => (deck && m?.deck ? deckV(P) : gv);
  function unmoor(parts: Part[]): number { let n = 0; for (const o of parts) for (const l of [...o.links]) if (!l.b) { unlink(l); n++; } for (const o of parts) stir(o.cl); return n; }
  function board(parts: Part[]): number {
    if (!deck) return 0; world.propagateModifiedBodyPositionsToColliders(); const all = new Set(parts), low = new Set<Part>(); let n = 0; all.forEach((o) => crew.add(o));
    for (const o of all) for (const l of o.links) if (!l.b) { l.deck = true; n += l.count; low.add(o); }
    // (what was put together but never fixed down is chained on where it stands)
    for (const cl of new Set(Array.from(all).map((o) => o.cl))) if (cl.parts.length > 1 && !cl.anchored) for (const o of [...cl.parts]) if (o.wp[1] - worldHalfHeight(o) < deck.p[1] + 0.05) for (const l of attach(o, true)) if (!l.b) l.deck = true;
    for (const o of all) { touched.add(o.cl); stir(o.cl); } return n;
  }
  let gp: Vec3 = [0, 0, 0], gv: Vec3 = [0, 0, 0], ga: Vec3 = [0, 0, 0], shaking = false;       // where the ground is, how fast it moves, and its acceleration

  const objects: Part[] = [], events: SimEvent[] = [], contacts: Contact[] = [], links: Link[] = [], clusters = new Set<Cluster>();
  let nextId = 1, acc = 0;
  tune();

  // ================= bodies: a part answers for its own place in the assembly it is in =================
  function facade(o: Part): Body {
    const com = (): XYZ => { const c = qrot(o.wr, o.cm); return { x: o.wp[0] + c[0], y: o.wp[1] + c[1], z: o.wp[2] + c[2] }; };
    const reread = (cl: Cluster) => { const v = cl.body.linvel(), w = cl.body.angvel(); cl.v = [v.x, v.y, v.z]; cl.w = [w.x, w.y, w.z]; };
    return {
      get handle() { return o.cl.body.handle; }, get raw() { return o.cl.body; },
      translation: () => ({ x: o.wp[0], y: o.wp[1], z: o.wp[2] }), rotation: () => ({ ...o.wr }), mass: () => o.mass,
      linvel() { const v = speedOf(o); return { x: v[0], y: v[1], z: v[2] }; },
      angvel() { const w = spinOf(o); return { x: w[0], y: w[1], z: w[2] }; },
      setTranslation(p, wake) { const cl = o.cl, d: Vec3 = [p.x - o.wp[0], p.y - o.wp[1], p.z - o.wp[2]]; cl.t = add(cl.t, d); cl.body.setTranslation(xyz(cl.t), wake); place(cl); },
      setRotation(q, wake) { const cl = o.cl, turn = qmul(q, qinv(o.wr)), p = o.wp, r = qrot(turn, sub(cl.t, p)); cl.t = add(p, r); cl.r = qnorm(qmul(turn, cl.r)); cl.body.setTranslation(xyz(cl.t), wake); cl.body.setRotation(cl.r, wake); place(cl); },
      setLinvel(v, wake) { const cl = o.cl, now = speedOf(o); if (cl.anchored) return; cl.v = [cl.v[0] + v.x - now[0], cl.v[1] + v.y - now[1], cl.v[2] + v.z - now[2]]; cl.body.setLinvel(xyz(cl.v), wake); if (wake) stir(cl); },
      setAngvel(w, wake) { const cl = o.cl; if (cl.anchored) return; const v = speedOf(o); cl.w = [w.x, w.y, w.z]; cl.body.setAngvel(w, wake); if (cl.parts.length > 1) { const n = speedOf(o); cl.v = add(cl.v, sub(v, n)); cl.body.setLinvel(xyz(cl.v), wake); } if (wake) stir(cl); },
      addForce(f, wake) { if (wake && o.cl.asleep) rouse(o.cl); o.cl.body.addForceAtPoint(f, com(), wake); }, addForceAtPoint(f, p, wake) { if (wake && o.cl.asleep) rouse(o.cl); o.cl.body.addForceAtPoint(f, p, wake); if (wake) stir(o.cl); },
      applyImpulse(j, wake) { if (wake && o.cl.asleep) rouse(o.cl); o.cl.body.applyImpulseAtPoint(j, com(), wake); reread(o.cl); if (wake) stir(o.cl); }, applyImpulseAtPoint(j, p, wake) { if (wake && o.cl.asleep) rouse(o.cl); o.cl.body.applyImpulseAtPoint(j, p, wake); reread(o.cl); if (wake) stir(o.cl); },
      resetForces(wake) { o.cl.body.resetForces(wake); }, resetTorques(wake) { o.cl.body.resetTorques(wake); },
      setLinearDamping(k) { o.cl.body.setLinearDamping(k); }, setAngularDamping(k) { o.cl.body.setAngularDamping(k); },
      lockRotations(on, wake) { o.cl.body.lockRotations(on, wake); }, setEnabledTranslations(x, y, z, wake) { o.cl.body.setEnabledTranslations(x, y, z, wake); },
      numColliders: () => o.shapes.length, collider: (i) => o.shapes[i].c!, isSleeping: () => o.cl.asleep, wakeUp() { rouse(o.cl); },
    };
  }
  // how fast a part's own middle moves, its share of the assembly's sway included
  function speedOf(o: Part): Vec3 {
    const cl = o.cl; if (cl.parts.length === 1 && !cl.anchored) return cl.v;
    const c = add(o.wp, qrot(o.wr, o.cm)), m = add(cl.t, qrot(cl.r, cl.com)), v = add(cl.v, cross(cl.w, sub(c, m)));
    return o.el ? add(v, qrot(cl.r, [o.el.v[0], o.el.v[1], o.el.v[2]])) : v;
  }
  const spinOf = (o: Part): Vec3 => (o.el && (o.cl.parts.length > 1 || o.cl.anchored) ? add(o.cl.w, qrot(o.cl.r, [o.el.v[3], o.el.v[4], o.el.v[5]])) : o.cl.w);
  const stir = (cl: Cluster) => { cl.still = 0; cl.calm = false; };
  // What has come to rest is simply fixed where it lies until something happens to it. (The library has a sleep of its own, but in version 0.21 it loses
  // track of what a sleeping body stands on: woken again, it falls through the floor for as long as it had slept.) What it touches is remembered meanwhile.
  // It wakes when something new touches it or stops touching it, or presses on it differently: so a disturbance spreads through a heap only as far as it is felt.
  const woke = new Set<Pair>(), pressed = (cl: Cluster) => { let F = 0; for (const o of cl.parts) o.touch.forEach((p) => { F += p.F; }); return F; };
  function doze(cl: Cluster) { if (cl.asleep) return; cl.had = pressed(cl); cl.calm = cl.asleep = true; cl.v = [0, 0, 0]; cl.w = [0, 0, 0]; cl.body.setLinvel({ x: 0, y: 0, z: 0 }, false); cl.body.setAngvel({ x: 0, y: 0, z: 0 }, false); cl.body.setBodyType(R.RigidBodyType.Fixed, false); }
  function wake(cl: Cluster) { stir(cl); if (!cl.asleep) return; cl.asleep = false; cl.body.setBodyType(R.RigidBodyType.Dynamic, true); for (const o of cl.parts) o.touch.forEach((p) => { p.woke = beat; woke.add(p); }); }
  // something has changed for an assembly: it and all that lies on it, under it or against it is to be looked at again
  function rouse(cl: Cluster) { if (cl.anchored || !(cl.calm || cl.asleep)) { stir(cl); return; } wake(cl); for (const o of cl.parts) o.touch.forEach((p) => { const m = p.a === o ? p.b : p.a; if (m && !m.cl.anchored && m.cl.calm) wake(m.cl); }); }

  const newBody = (t: Vec3, q: Quat) => world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(t[0], t[1], t[2]).setRotation(q).setCanSleep(false).setSoftCcdPrediction(SWEEP).setLinearDamping(0.02).setAngularDamping(0.12));
  function newCluster(body: RAPIER.RigidBody, t: Vec3, r: Quat): Cluster {
    const cl: Cluster = { id: nextId++, body, parts: [], anchored: false, m: 0, com: [0, 0, 0], I: [], Ii: [], home: [0, 0, 0], rides: null, t, r, v: [0, 0, 0], w: [0, 0, 0], pv: [0, 0, 0], pw: [0, 0, 0], st: null, feet: [], green: true, f: new Float64Array(0), still: 0, calm: false, asleep: false, had: 0, pt: [...t], pr: { ...r }, mark: [...t], face: { ...r }, path: 0, restless: 0, dv: [0, 0, 0], dw: [0, 0, 0], ref: [1e9, 0, 0, 0, 0, 0], touches: 0, lazy: false, stout: 1 };
    clusters.add(cl); return cl;
  }
  // what an assembly weighs and how it turns, from its parts
  function weigh(cl: Cluster) {
    let m = 0; const c: Vec3 = [0, 0, 0];
    for (const o of cl.parts) { o.lc = add(o.lp, qrot(o.lq, o.cm)); m += o.mass; for (let k = 0; k < 3; k++) c[k] += o.mass * o.lc[k]; }
    for (let k = 0; k < 3; k++) c[k] /= m;
    const I = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const o of cl.parts) {
      const J = turned(qmat(o.lq), o.J), [x, y, z] = sub(o.lc, c), d2 = x * x + y * y + z * z, v = [x, y, z];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) I[3 * i + j] += J[3 * i + j] + o.mass * ((i === j ? d2 : 0) - v[i] * v[j]);
    }
    cl.m = m; cl.com = c; cl.I = I; cl.Ii = inv3(I);
    tell(cl, 1);
  }
  // Contacts are only as stiff as the lighter body lets them be, so a sliver of brick under fifty tonnes would be pushed clean through the
  // floor before it could feel the load. While it is squeezed like that the solver is told it is heavier (and that gravity pulls it less, so it weighs the same).
  function tell(cl: Cluster, k: number) {
    const p = principal(cl.I); cl.stout = k; cl.body.setAdditionalMassProperties(cl.m * k, xyz(cl.com), { x: p.d[0] * k, y: p.d[1] * k, z: p.d[2] * k }, p.q, false); cl.body.setGravityScale(1 / k, false);
  }
  // where every part of an assembly is now: the body's place, the part's place in it, and how far the structure has moved there
  function place(cl: Cluster) {
    if (cl.parts.length === 1 && !cl.anchored) { const o = cl.parts[0]; o.wp = cl.t; o.wr = cl.r; return; }
    for (const o of cl.parts) {
      const e = o.el?.q; let p = o.lp, q = o.lq;
      if (e && (Math.abs(e[0]) + Math.abs(e[1]) + Math.abs(e[2]) > 1e-6 || Math.abs(e[3]) + Math.abs(e[4]) + Math.abs(e[5]) > 1e-6)) {
        const turn = qturn([e[3], e[4], e[5]]), r = qrot(turn, sub(o.lp, o.lc)); p = [o.lc[0] + e[0] + r[0], o.lc[1] + e[1] + r[1], o.lc[2] + e[2] + r[2]]; q = qnorm(qmul(turn, o.lq));
      }
      o.dp = p; o.dq = q; const w = qrot(cl.r, p); o.wp = [cl.t[0] + w[0], cl.t[1] + w[1], cl.t[2] + w[2]]; o.wr = qmul(cl.r, q);
      if (Math.abs(p[0] - o.laidP[0]) + Math.abs(p[1] - o.laidP[1]) + Math.abs(p[2] - o.laidP[2]) > 1.5e-3 || Math.abs(q.x - o.laidQ.x) + Math.abs(q.y - o.laidQ.y) + Math.abs(q.z - o.laidQ.z) > 1.5e-3) shift(o);
    }
  }
  function sync(cl: Cluster) {
    const t = cl.body.translation(), r = cl.body.rotation(), v = cl.body.linvel(), w = cl.body.angvel();
    cl.t = [t.x, t.y, t.z]; cl.r = { x: r.x, y: r.y, z: r.z, w: r.w }; if (cl.anchored) { cl.v = ridden(cl, add(cl.t, qrot(cl.r, cl.com))); cl.w = cl.rides && deck ? deck.w : [0, 0, 0]; } else { cl.v = [v.x, v.y, v.z]; cl.w = [w.x, w.y, w.z]; }
    place(cl);
  }

  // ---------- collision shapes ----------
  const leaving = new Set<Part>();                         // pieces of vehicles that have only just come off
  const owner = new Map<number, Part>(), pairs = new Map<string, Pair>(), meets = new Map<string, Meet>(), queue = new R.EventQueue(true);
  let turns = 0; const pkey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const at = (o: Part, s: Shape): [Vec3, Quat] => [add(o.dp, qrot(o.dq, s.p)), qmul(o.dq, s.q)];
  function lay(o: Part) {                                  // put a part's shapes on the body it belongs to now
    for (const s of o.shapes) {
      const [p, q] = at(o, s), put = (d: RAPIER.ColliderDesc, c: Vec3) => world.createCollider(d.setDensity(0).setFriction(o.friction).setRestitution(o.bounce).setTranslation(c[0], c[1], c[2]).setRotation(q).setSensor(o.ghost).setCollisionGroups(carOf(o) ? 0x0002ffff : leaving.has(o) ? 0xfffffffd : 0xffffffff).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), o.cl.body);
      try { s.c = put(s.make(), p); } catch { const f = o.feel[o.shapes.indexOf(s)] ?? o.feel[0]; s.c = put(R.ColliderDesc.cuboid(...(f.h.map((x) => Math.max(x, 0.002)) as Vec3)), add(o.dp, qrot(o.dq, f.c))); }          // (now and then the library cannot make sense of a set of points: the box round them will do)
      owner.set(s.c.handle, o);
    }
    o.laidP = o.dp; o.laidQ = o.dq;
  }
  function shift(o: Part) { for (const s of o.shapes) if (s.c) { const [p, q] = at(o, s); s.c.setTranslationWrtParent(xyz(p)); s.c.setRotationWrtParent(q); } o.laidP = o.dp; o.laidQ = o.dq; }
  function unlay(o: Part) { for (const p of Array.from(o.touch)) part(p); for (const s of o.shapes) if (s.c) { owner.delete(s.c.handle); world.removeCollider(s.c, false); s.c = null; } }
  function part(p: Pair) { woke.delete(p); pairs.delete(p.key); p.meet.pairs.delete(p); p.a?.touch.delete(p); p.b?.touch.delete(p); }
  function meet() {                                        // who has started or stopped touching whom
    queue.drainCollisionEvents((h1, h2, on) => {
      const key = pkey(h1, h2), had = pairs.get(key);
      if (!on) { if (had && !((!had.a || had.a.cl.anchored || had.a.cl.asleep) && (!had.b || had.b.cl.anchored || had.b.cl.asleep))) { const idle = had.meet.pairs.size > 1 && had.F < 0.02 * G * Math.min(had.a?.cl.m ?? 1e9, had.b?.cl.m ?? 1e9); part(had); if (!idle) { if (had.a) stir(had.a.cl); if (had.b) stir(had.b.cl); } } return; }       // (things at rest go on touching, whatever the library says; and that two of many faces that carry nothing part or meet is no news to things that touch in other places)
      if (had) return;
      let c1 = world.getCollider(h1), c2 = world.getCollider(h2), a = owner.get(h1) ?? null, b = owner.get(h2) ?? null;
      if (!c1 || !c2 || (!a && !b) || (a && b && a.cl === b.cl)) return;
      if (!a || (b && b.id < a.id)) { [a, b] = [b, a]; [c1, c2] = [c2, c1]; }          // always the older of the two first, and the ground last
      const on2 = !b && !!deck && (h1 === deck.col.handle || h2 === deck.col.handle), mk = `${a ? a.id : 0}|${b ? b.id : on2 ? 'd' : 0}`; let meet = meets.get(mk); if (!meet) meets.set(mk, meet = { a, b, ...(on2 ? { deck: true } : {}), pairs: new Set(), F: 0, Fw: 0, live: 0, met: 0, since: 0, ca: false, cb: false, odd: turns++ & 1 });
      const news = !meet.pairs.size, p: Pair = { key, c1, c2, a, b, fa: [], fb: [], F: 0, felt: true, deep: 0, meet, woke: 0 }; meet.pairs.add(p); pairs.set(key, p); a?.touch.add(p); b?.touch.add(p); if (news) { if (a) stir(a.cl); if (b) stir(b.cl); }
    });
  }
  // Of a patch with more than four points the library solves four, and the others go on showing an old figure: so its choice is made over again here, in the
  // same order and the same precision (rapier, manifold_reduction.rs: the deepest, the farthest from that, then the farthest to either side of the two).
  // As bits: which points count.
  const f32 = Math.fround, NEAR = world.integrationParameters.normalizedPredictionDistance * world.integrationParameters.lengthUnit;
  function solved(m: RAPIER.TempContactManifold, n: number, ns: number, first: RAPIER.Collider): number {
    let pick: number[] = []; const P: Vec3[] = []; for (let i = 0; i < n; i++) { const l = m.localContactPoint1(i); P.push(l ? [l.x, l.y, l.z] : [1e9, 0, 0]); if (n <= 4) pick.push(i); }
    if (n > 4) {
      const less = (a: Vec3, b: Vec3): Vec3 => [f32(a[0] - b[0]), f32(a[1] - b[1]), f32(a[2] - b[2])], by = (a: Vec3, b: Vec3) => f32(f32(f32(a[0] * b[0]) + f32(a[1] * b[1])) + f32(a[2] * b[2]));
      let A = -1, B = -1, C = -1, D = -1, x = Infinity; for (let i = 0; i < n; i++) { const d = m.contactDist(i); if (d < x) { x = d; A = i; } } x = -Infinity; for (let i = 0; i < n; i++) { const d = less(P[i], P[A]), l = by(d, d); if (i !== A && !(m.contactDist(i) > NEAR) && l > x) { x = l; B = i; } }
      if (B < 0) return 1 << A; const u = less(P[B], P[A]), nl = m.localNormal1(), v: Vec3 = [nl.x, nl.y, nl.z], t: Vec3 = [f32(f32(u[1] * v[2]) - f32(v[1] * u[2])), f32(f32(u[2] * v[0]) - f32(v[2] * u[0])), f32(f32(u[0] * v[1]) - f32(v[0] * u[1]))]; let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; i++) { if (i === A || i === B || m.contactDist(i) > NEAR) continue; const d = by(less(P[i], P[A]), t); if (d < lo) { lo = d; C = i; } if (d > hi) { hi = d; D = i; } } pick = C < 0 ? [A, B] : C === D ? [A, B, C] : [A, B, C, D];
    }
    if (pick.length > ns) {                                  // some were let go as too far off to touch in this step
      const t = first.translation(), q = first.rotation(), W = pick.map((i) => { const w = qrot(q, P[i]); return [w[0] + t.x, w[1] + t.y, w[2] + t.z]; }), kept: number[] = [];
      for (let j = 0; j < ns; j++) { const c = m.solverContactPoint(j); if (!c) continue; let best = -1, d = Infinity; W.forEach((w, i) => { if (kept.includes(pick[i])) return; const e = (w[0] - c.x) ** 2 + (w[1] - c.y) ** 2 + (w[2] - c.z) ** 2; if (e < d) { d = e; best = i; } }); if (best >= 0) kept.push(pick[best]); } pick = kept;
    }
    let bits = 0; for (const i of pick) bits |= 1 << i; return bits;
  }
  function read(p: Pair) {                                 // the forces the last step resolved between two shapes, on each of the two parts
    p.fa.length = p.fb.length = 0; p.F = 0; p.deep = 0; let t: XYZ | null = null, q: Quat = QI;
    world.contactPair(p.c1, p.c2, (m, flipped) => {
      const n = m.numContacts(), ns = m.numSolverContacts(); if (!n || !ns) return; const nr = m.normal(), sg = flipped ? 1 : -1;        // the push on the first is away from the second
      const used = n > 4 || ns < n ? solved(m, n, ns, flipped ? p.c2 : p.c1) : -1;
      for (let i = 0; i < n; i++) {
        if (!(used & (1 << i))) continue; p.deep = Math.max(p.deep, -m.contactDist(i));
        const F = m.contactImpulse(i) / DT; if (!(F > 1e-2)) continue;
        const l = flipped ? m.localContactPoint2(i) : m.localContactPoint1(i); if (!l) continue;
        if (!t) { t = p.c1.translation(); q = p.c1.rotation(); }
        const w = qrot(q, [l.x, l.y, l.z]), P: Vec3 = [w[0] + t.x, w[1] + t.y, w[2] + t.z], f: Vec3 = [sg * nr.x * F, sg * nr.y * F, sg * nr.z * F]; p.F += F;
        const deep = -m.contactDist(i); if (p.a) p.fa.push({ p: P, f, F, other: p.b ? p.b.id : -2, deep });
        if (p.b) p.fb.push({ p: P, f: [-f[0], -f[1], -f[2]], F, other: p.a ? p.a.id : -2, deep });
      }
    });
  }

  // ================= making parts =================
  function register<T extends Part>(o: T, pos: Vec3, quat: Quat): T {
    const q = qnorm(quat), cl = newCluster(newBody(pos, q), pos, q);
    o.cl = cl; o.wp = pos; o.wr = q; o.body = facade(o); cl.parts.push(o); objects.push(o); lay(o); weigh(cl);
    if (sim.frozen) cl.body.setBodyType(R.RigidBodyType.Fixed, true);
    return o;
  }
  const common = (): Omit<Common, 'id' | 'label' | 'mat' | 'mass' | 'half' | 'off' | 'body' | 'cl'> & { body: Body; cl: Cluster } => ({
    pv: [0, 0, 0], ext: [], k: { s: 1, e: 1 }, fire: null, held: false, ghost: false, releasing: false, lowering: null, relT: 0, target: [0, 0, 0], restY: 0, grabX: 0, released: -1, born: sim.time, load: 0, sigma: 0, maxUtil: 0, links: [],
    lp: [0, 0, 0], lq: QI, cm: [0, 0, 0], J: [], lc: [0, 0, 0], el: null, lax: null, laxAt: 0, dp: [0, 0, 0], dq: QI, laidP: [0, 0, 0], laidQ: QI, wp: [0, 0, 0], wr: QI, shapes: [], feel: [], friction: 0.5, bounce: 0.03, touch: new Set(), cs: [], worn: 0, body: null as unknown as Body, cl: null as unknown as Cluster });
  const boxI = (m: number, x: number, y: number, z: number) => [m * (y * y + z * z) / 12, 0, 0, 0, m * (x * x + z * z) / 12, 0, 0, 0, m * (x * x + y * y) / 12];
  const shape = (make: () => RAPIER.ColliderDesc, p: Vec3 = [0, 0, 0], q: Quat = QI, feel: Vec3 = [0, 0, 0]): Shape => ({ make, feel, p, q, c: null, seg: null });

  function addBlock(pos: Vec3, quat: Quat = QI, kind: SolidKind = 'block', scale: Vec3 = [1, 1, 1]): Block {
    const K: SolidSpec = SOLIDS[kind], d: Vec3 = [K.dims[0] * scale[0], K.dims[1] * scale[1], K.dims[2] * scale[2]], round = K.shape === 'cyl', rock = K.model === 'boulder';
    const mat: Material = K.material ? MATERIALS[K.material]
      : { name: K.made ?? K.label, E: 0, strength: Infinity, shear: Infinity, limit: '', density: K.density, friction: K.friction ?? 0.5, brittle: false, ductile: false };
    const kit = PIECES[kind] ? bodyOf(kind, d) : null, mass = kit ? kit.mass : K.density * d[0] * d[1] * d[2] * (round ? Math.PI / 4 : 1), o: Block = { ...common(), id: nextId++, kind, shape: K.shape, dims: d, scale, checked: !!K.material && !K.model, breaks: kit ? 0 : K.breaks ?? 0, hit: 0, broken: false, overT: 0, cuts: null, kit, label: K.label, mat, mass, half: [d[0] / 2, d[1] / 2, d[2] / 2], off: [0, 0, 0] };
    o.friction = K.friction ?? mat.friction; o.bounce = K.bounce ?? 0.03; o.J = boxI(mass, d[0], d[1], d[2]);
    if (kit) {
      // Furniture and fittings: other things meet the pieces it is made of, not the space between them
      o.cm = [...kit.c]; o.J = [...kit.I]; if (kit.spec.car) { o.car = newCar(kind, kit.spec, o.id, o.cm); if (K.paint !== undefined) o.car.paint = K.paint; o.friction = 0.45; o.maxUtil = 0; carShapes(o, o.car, [0, 0, 0]); garage.set(o.car, o); return register(o, pos, quat); } const every = kit.cells.map((q) => { const e = extent(q.s); return { q, e, l: Math.max(e.hi[0] - e.lo[0], e.hi[1] - e.lo[1], e.hi[2] - e.lo[2]), out: false }; });
      // (all that it stands on or sticks out with, and of what lies between only the bigger pieces)
      for (let k = 0; k < 3; k++) { const lo = Math.min(...every.map((x) => x.e.lo[k])), hi = Math.max(...every.map((x) => x.e.hi[k])); for (const x of every) if (x.l > 0.03 && (x.e.lo[k] < lo + (k === 1 ? 0.012 : 0.004) || x.e.hi[k] > hi - 0.004)) x.out = true; }
      if (kit.spec.solid) { const f = Array.isArray(kit.spec.solid) ? kit.spec.solid : kit.spec.dims, h = [0, 1, 2].map((k) => d[k] / 2 * f[k] / kit.spec.dims[k]) as Vec3, c = [0, 1, 2].map((k) => (f[3 + k] ?? 0) * d[k] / kit.spec.dims[k]) as Vec3; o.shapes.push(shape(() => R.ColliderDesc.cuboid(h[0], h[1], h[2]), c)); o.feel.push({ c, q: QI, h, exact: true }); every.length = 0; }
      const rest = every.filter((x) => !x.out && x.l > 0.07).sort((a, b) => b.l - a.l), must = every.filter((x) => x.out), big = [...must, ...rest.slice(0, Math.max(8, 30 - must.length))];
      for (const { q, e } of big.length || kit.spec.solid ? big : kit.cells.slice(0, 1).map((q) => ({ q, e: extent(q.s) }))) {
        const pts = new Float32Array(3 * q.s.v.length), h: Vec3 = [(e.hi[0] - e.lo[0]) / 2, (e.hi[1] - e.lo[1]) / 2, (e.hi[2] - e.lo[2]) / 2], c: Vec3 = [...q.c]; q.s.v.forEach((v, i) => pts.set([v[0] - c[0], v[1] - c[1], v[2] - c[2]], 3 * i));
        if (boxy(q, h)) o.shapes.push(shape(() => R.ColliderDesc.cuboid(h[0], h[1], h[2]), [(e.lo[0] + e.hi[0]) / 2, (e.lo[1] + e.hi[1]) / 2, (e.lo[2] + e.hi[2]) / 2])); else o.shapes.push(shape(() => R.ColliderDesc.convexHull(pts) ?? R.ColliderDesc.cuboid(h[0], h[1], h[2]), c)); o.feel.push({ c: [(e.lo[0] + e.hi[0]) / 2, (e.lo[1] + e.hi[1]) / 2, (e.lo[2] + e.hi[2]) / 2], q: QI, h, exact: false, v: q.s.v.map((v): Vec3 => [...v]) });
      }
    } else if (K.hit?.length) {
      // A fitting or a piece of furniture that is not simply a box: a table is a top on four legs, a parasol a base, a pole and a
      // canopy. Other things bump into those boxes, not into the space between them. (None of them lies outside what is drawn.)
      let vol = 0, cy = 0;
      for (const h of K.hit) {
        const b = h.slice(); for (let k = 0; k < 3; k++) { const lo = Math.max(-0.5, h[k] - h[k + 3] / 2), hi = Math.min(0.5, h[k] + h[k + 3] / 2); b[k] = (lo + hi) / 2; b[k + 3] = hi - lo; }
        const v = b[3] * b[4] * b[5]; vol += v; cy += v * b[1];
        const s: Vec3 = [Math.max(0.005, b[3] * d[0] / 2), Math.max(0.005, b[4] * d[1] / 2), Math.max(0.005, b[5] * d[2] / 2)], c: Vec3 = [b[0] * d[0], b[1] * d[1], b[2] * d[2]];
        o.shapes.push(shape(() => R.ColliderDesc.cuboid(s[0], s[1], s[2]), c)); o.feel.push({ c, q: QI, h: s, exact: true });
      }
      o.cm = [0, Math.min(0, cy / vol) * d[1], 0];
    } else if (rock) { o.J = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => (i === j ? 0.1 * mass * d[0] * d[0] : 0))); o.shapes.push(shape(() => R.ColliderDesc.ball(d[0] / 2))); }
    else if (round) { const r = d[0] / 2, x = mass * (3 * r * r + d[1] * d[1]) / 12; o.J = [x, 0, 0, 0, mass * r * r / 2, 0, 0, 0, x]; o.shapes.push(shape(() => R.ColliderDesc.cylinder(d[1] / 2, r))); }
    else o.shapes.push(shape(() => R.ColliderDesc.cuboid(d[0] / 2, d[1] / 2, d[2] / 2)));
    if (o.checked && !round && ruleOf.has(mat)) o.cuts = boxCuts(o.half);
    if (!o.feel.length) o.feel.push({ c: [0, 0, 0], q: QI, h: o.half, exact: !round && !rock, v: round ? ring(d[0] / 2).flatMap(([a, b]): Vec3[] => [[a, -d[1] / 2, b], [a, d[1] / 2, b]]) : undefined });
    return register(o, pos, quat);
  }

  // A vehicle is the blocks it folds up in; its wheels are felt for with rays (see roll)
  const garage = new Map<Car, Block | Chunk>();
  // (the body, the cabin and a truck's box each as one block: what is in there falls through it, and comes out below or beside it)
  const free = () => {
    const rooms: { c: Block | Chunk; lo: Vec3; hi: Vec3 }[] = []; garage.forEach((c, car) => { if (!objects.includes(c)) return; const by = new Map<number, { c: Block | Chunk; lo: Vec3; hi: Vec3 }>(); for (const s of c.shapes) { if (s.cell === undefined) continue; const q = car.cells[s.cell], k = q.sort === 3 || q.sort === 4 ? q.sort : 0, { h } = boxOf(q); let b = by.get(k); if (!b) { b = { c, lo: [9e9, 9e9, 9e9], hi: [-9e9, -9e9, -9e9] }; by.set(k, b); rooms.push(b); } for (let a = 0; a < 3; a++) { b.lo[a] = Math.min(b.lo[a], s.p[a] - h[a]); b.hi[a] = Math.max(b.hi[a], s.p[a] + h[a]); } } });
    leaving.forEach((o) => { if (!objects.includes(o)) { leaving.delete(o); return; } const r = 0.01 + 0.8 * Math.min(...o.half), at = add(o.wp, qrot(o.wr, o.off)); if (rooms.some(({ c, lo, hi }) => { const d = qrot(qinv(c.wr), sub(at, c.wp)); return d[0] > lo[0] - r && d[0] < hi[0] + r && d[1] > lo[1] - r && d[1] < hi[1] + r && d[2] > lo[2] - r && d[2] < hi[2] + r; })) return; leaving.delete(o); for (const s of o.shapes) s.c?.setCollisionGroups(0xffffffff); });
  };
  function carShapes(o: Block | Chunk, car: Car, home: Vec3) {
    o.shapes = []; o.feel = []; car.cells.forEach((c, i) => { if (c.gone) return; const { p, h } = boxOf(c), at = sub(p, home), s = shape(() => { const b = boxOf(c); return R.ColliderDesc.cuboid(b.h[0], b.h[1], b.h[2]); }, at); s.cell = i; o.shapes.push(s); o.feel.push({ c: at, q: QI, h, exact: true }); });
  }
  const homeOf = (o: Block | Chunk): Vec3 => (isChunk(o) ? o.home : [0, 0, 0]), carOf = (o: Part | null): Car | null => (o && !isMember(o) ? o.car ?? null : null);
  function refit(o: Block | Chunk, car: Car) { const home = homeOf(o); o.shapes.forEach((s, k) => { if (s.cell === undefined) return; const { p, h } = boxOf(car.cells[s.cell]); s.p = sub(p, home); o.feel[k] = { c: s.p, q: QI, h, exact: true }; if (s.c) { s.c.setHalfExtents(xyz(h)); s.c.setTranslationWrtParent(xyz(at(o, s)[0])); } }); }

  const bodies = new Map<string, KitBody>();
  function bodyOf(kind: string, d: Vec3): KitBody { const key = `${kind}|${d.map((x) => x.toFixed(4)).join('|')}`; let b = bodies.get(key); if (!b) bodies.set(key, (b = kitBody(PIECES[kind], d, (k) => { const m = (MATERIALS as Record<string, Material>)[k]; return m ? (/crush/.test(m.limit) ? m.strength / 8 : m.strength) : 10e6; }))); return b; }
  const kitOf = (o: Part): KitBody | null => (isMember(o) ? null : isChunk(o) ? o.from.kit ?? null : o.kit);
  const ring = (r: number) => Array.from({ length: 24 }, (_, i) => [r * Math.cos(i * Math.PI / 12), r * Math.sin(i * Math.PI / 12)]);
  const along = qaxis([0, 0, 1], -Math.PI / 2);             // Rapier's cylinder stands along y; a member runs along x
  // A member's collision shape is its section's own pieces (flanges and web, the legs of an angle, a round bar, a convex outline), or its
  // bounding box. One that will visibly bend is a chain of short links that follow the bent shape; a stiff one is a single length.
  // One link of a member that bends: the ends inside it run on into the next link as a blunt point. Cut off square they would be faces of their own, and a load whose
  // edge happens to stand over such a joint would be squeezed sideways by the pair of them with ten times its weight.
  function linkOf(h: number, ring: number[][], first: boolean, last: boolean) {
    let y = 0, z = 0; for (const [a, b] of ring) { y += a / ring.length; z += b / ring.length; }
    const v: number[] = [], tip = 0.45 * h, at = (x: number, s: number) => { for (const [a, b] of ring) v.push(x, y + (a - y) * s, z + (b - z) * s); };
    at(-h / 2, 1); at(h / 2, 1); if (!first) at(-h / 2 - tip, 0.25); if (!last) at(h / 2 + tip, 0.25); return new Float32Array(v);
  }
  // In a crowd: as few links as come within 3 mm of the bend, and none so long that, lying askew, it seems to be in the way of everything round it.
  const rough = (o: Member) => clamp(Math.max(Math.ceil(Math.sqrt(o.defl / 0.003)), Math.ceil(o.L / 1.7)), 1, 12);
  function chain(o: Member, links: number) {
    const { sec, L } = o, h = L / links, pieces = sec.pieces.length && !(grade >= 3 && sec.pieces.length > 1) ? sec.pieces : [['box', ...sec.box] as ['box', number, number, number, number]];
    o.shapes = []; o.feel = [];
    for (const p of pieces) {
      let y = 0, z = 0, q = QI, make: (j: number) => RAPIER.ColliderDesc, half: [number, number]; const cut = (ring: number[][]) => [0, 1, 2].map((k) => linkOf(h, ring, k === 0, k === 2)), which = (j: number) => (j === 0 ? 0 : j === links - 1 ? 2 : 1);
      if (p[0] === 'box') { const [, cy, cz, hy, hz] = p; y = cy; z = cz; half = [hy, hz]; const v = links > 1 ? cut([[-hy, -hz], [hy, -hz], [hy, hz], [-hy, hz]]) : null; make = (j) => (v && R.ColliderDesc.convexHull(v[which(j)])) || R.ColliderDesc.cuboid(h / 2, hy, hz); }
      else if (p[0] === 'round') { const r = p[1]; half = [r, r]; q = along; make = () => R.ColliderDesc.cylinder(h / 2, r); }
      else {
        const v = links > 1 ? cut(p[1]) : [linkOf(h, p[1], true, true)], ys = p[1].map((a) => a[0]), zs = p[1].map((a) => a[1]);
        const y0 = Math.min(...ys), y1 = Math.max(...ys), z0 = Math.min(...zs), z1 = Math.max(...zs); half = [(y1 - y0) / 2, (z1 - z0) / 2];
        make = (j) => R.ColliderDesc.convexHull(v[links > 1 ? which(j) : 0]) ?? R.ColliderDesc.cuboid(h / 2, half[0], half[1]);
        o.feel.push({ c: [0, (y0 + y1) / 2, (z0 + z1) / 2], q: QI, h: [L / 2, half[0], half[1]], exact: false, v: p[1].flatMap(([a, b]): Vec3[] => [[-L / 2, a, b], [L / 2, a, b]]) });
      }
      if (p[0] !== 'poly') o.feel.push({ c: [0, y, z], q: QI, h: [L / 2, half[0], half[1]], exact: p[0] === 'box', v: p[0] === 'round' ? ring(half[0]).flatMap(([a, b]): Vec3[] => [[-L / 2, a, b], [L / 2, a, b]]) : undefined });
      for (let j = 0; j < links; j++) { const x = -L / 2 + h * (j + 0.5), s = shape(() => make(j), [x, y, z], q, p[0] === 'round' ? [half[0], h / 2, half[1]] : [h / 2, half[0], half[1]]); s.seg = { x, y0: y, z0: z, q0: q, p: [x, 0, 0], a: 0, b: 0, on: [-9, -9], look: j, fall: 0 }; o.shapes.push(s); }
    }
  }
  function addMember(kind: MemberKind, pos: Vec3, quat: Quat = QI, L: number = MEMBERS[kind].L, vel: { lin: Vec3; ang: Vec3 } | null = null, uo = 0,
    scale: [number, number] = [1, 1], fullL: number = L): Member {
    const K = MEMBERS[kind], mat: Material = MATERIALS[K.material], sec = cat.scaleSection(K.section, scale[0], scale[1]);
    const round = sec.pieces.length === 1 && sec.pieces[0][0] === 'round', m = sec.A * L * mat.density, rl = mat.density * L, n = NS + 1, xs = new Float32Array(n), arr = () => new Float32Array(n);
    for (let k = 0; k < n; k++) xs[k] = -L / 2 + L * k / NS;
    const o: Member = { ...common(), id: nextId++, kind, label: K.label, mat, sec, L, xs, mass: m, half: [L / 2, sec.box[2], sec.box[3]], off: [0, sec.box[0], sec.box[1]],
      Mz: arr(), My: arr(), N: arr(), Vy: arr(), Vz: arr(), u: arr(), v: arr(), w: arr(), a: arr(), b: arr(), kz: arr(), ky: arr(), kvz: arr(), kvy: arr(), kpz: arr(), kpy: arr(), util: arr(), om: [0, 0], rides: 0,
      hot: 0, blow: 0, blowK: 0, spring: 0, shock: 0, bang: 0, tearK: -1, roll: round ? (sec.pieces[0] as ['round', number])[1] : 0, cap: mat.strength, maxK: 0, mode: 'bending', tension: 0, tensionK: 0, tensionAt: [0, 0],
      axial: 0, Pcr: Math.PI * Math.PI * mat.E * sec.Imin / (L * L), overT: 0, buckled: false, defl: 0, set: 0, yielded: false, piece: L < fullL - 1e-6, ends: [null, null], sum: 0, turn: 0, steady: false, skipped: 0, uo, scale, fullL };
    o.friction = mat.friction; o.bounce = 0.05; if (K.coats) { o.coats = K.coats; o.ck = coatsKey(K.coats); }
    o.om = [Math.PI ** 2 * Math.sqrt(mat.E * sec.Izz * L / m) / (L * L), Math.PI ** 2 * Math.sqrt(mat.E * sec.Iyy * L / m) / (L * L)];
    o.J = [rl * (sec.Izz + sec.Iyy), 0, 0, 0, m * L * L / 12 + rl * sec.Iyy, -rl * sec.Iyz, 0, -rl * sec.Iyz, m * L * L / 12 + rl * sec.Izz];
    // would it sag two millimetres under its own weight and a kilonewton a metre?
    chain(o, 5 * (m * G / L + 1000) * L ** 4 / (384 * mat.E * sec.Izz) > 0.002 ? clamp(Math.round(L / 0.25), 2, 12) : 1);      // (the way it is meant to lie; should it bend over its other side after all, see `follow`)
    register(o, pos, quat);
    if (vel) { o.body.setLinvel(xyz(vel.lin), true); o.body.setAngvel(xyz(vel.ang), true); }
    return o;
  }

  // ---- pieces of things that have broken
  const ruleOf = new Map<Material, Rule>(); for (const [k, m] of Object.entries(MATERIALS)) if (RULES[k]) ruleOf.set(m, RULES[k]);
  const TILED: Record<string, [number, number]> = { pantiles: [6, 0.34] };              // roof tiles laid as one patch: how many side by side, and how far apart up the slope
  const WALLS: Record<string, Masonry> = { brick_wall: { l: 0.24, h: 0.075, run: 2 }, block_wall: { l: 0.45, h: 0.225, run: 1 } };
  let rubble = 0;                          // how many there are
  // The book of what gave way (see Fault).
  const faults: Fault[] = [], noted = new Set<string>(), paneMat = (m: Material) => m === lib.float || m === lib.glass; let began = 0, byLoad = false;
  const rootOf = (o: Part): number => (isChunk(o) ? o.from.root ?? o.from.id : o.root ?? o.id);
  function note(k: Fault['k'], o: Part, at: Vec3, more: Partial<Fault> = {}) {
    if (!sim.hazard || faults.length > 6000) return; const a = rootOf(o); if (k !== 'joint') { const key = `${k}|${a}`; if (noted.has(key)) return; noted.add(key); }
    faults.push({ t: sim.time - began, k, a, b: null, link: -1, at: [at[0], at[1], at[2]], how: '', force: 0, cap: 0, speed: 0, use: 1, mat: o.mat, label: o.label, ...more });
  }
  // A part as one solid, for cutting up. Null for what does not come apart in lumps: metal, tubes and trays, and made-up things like a fridge.
  function wholeOf(o: Part): Whole | null {
    if (isChunk(o)) return o.from; if (!isMember(o) && o.kit) return { id: o.id, kind: o.kind, label: o.label, mat: o.mat, bases: [], rho: 1, L: 0, uo: 0, fullL: 0, scale: [...o.scale], dims: [...o.dims], wall: null, tiled: null, kit: o.kit, coats: o.coats, ck: o.ck, stem: o.lot ?? o.stem, root: rootOf(o) }; if (!ruleOf.has(o.mat)) return null;
    let bases: Solid[], L = 0, uo = 0, fullL = 0;
    if (isMember(o)) {
      const h = o.sec.hull; let A = 0; for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; A += (a[0] * b[1] - a[1] * b[0]) / 2; } L = o.L; uo = o.uo; fullL = o.fullL;
      const x = o.L / 2, P = o.sec.pieces; bases = o.sec.A > 0.45 * A || TILED[o.kind] ? [prism(h, -x, x)] : P.length > 1 ? P.flatMap((p) => (p[0] === 'box' ? [box([x, p[3], p[4]], [0, p[1], p[2]])] : p[0] === 'poly' ? [prism(p[1], -x, x)] : [])) : shell(o.sec.outer, o.sec.holes, -x, x);
      if (!bases.length) return null;
    } else { if (!o.checked) return null; bases = [o.shape === 'cyl' ? post(o.dims[0] / 2, o.dims[1]) : box(o.half)]; }
    let V = 0; const tiled = TILED[o.kind] ?? null; for (const b of tiled ? tiling((o as Member).sec.outer, -L / 2, L / 2, tiled[0], tiled[1]) : bases.map((b) => cellOf(b))) V += b.vol;
    return { id: o.id, kind: o.kind, label: o.label, mat: o.mat, bases, rho: o.mass / V, L, uo, fullL, scale: [...o.scale], dims: [2 * o.half[0], 2 * o.half[1], 2 * o.half[2]], wall: WALLS[o.kind] ?? null, tiled, coats: o.coats, ck: o.ck, stem: o.lot ?? o.stem, root: rootOf(o) };
  }
  // The contact solver only looks at the first four corners of a face. On one with more a piece would teeter: all but four corners, spread as wide as they go, are
  // set back by a hair, so that it rests on those four.
  function proud(s: Solid): Float64Array {
    const out = new Float64Array(3 * s.v.length); for (const f of s.f) {
      if (f.length < 5) continue; const n = faceNormal(s, f), keep = new Set<number>(); let far = 0, a = f[0], b = f[1]; for (const i of f) for (const j of f) { const d = len(sub(s.v[i], s.v[j])); if (d > far) { far = d; a = i; b = j; } }
      keep.add(a); keep.add(b); const u = unit(sub(s.v[b], s.v[a])), w: Vec3 = cross(n, u); let hi = -1, lo = 1, p = -1, q = -1; for (const i of f) { const d = dot(sub(s.v[i], s.v[a]), w); if (d > hi) { hi = d; p = i; } if (d < lo) { lo = d; q = i; } } if (p >= 0) keep.add(p); if (q >= 0) keep.add(q);
      for (const i of f) if (!keep.has(i)) for (let k = 0; k < 3; k++) out[3 * i + k] += 0.0005 * n[k];
    } return out;
  }
  // car: this piece is the rest of a vehicle; warp: it has been bent out of the shape its cells have
  // Rails, boards, panes: what fills its box to within a twentieth is a box as far as anything that touches it goes, and boxes are found out about ten times as fast.
  // (with few about they keep their eased edges: on square ends a broken frame would go on standing under a load that ought to bring it down)
  const boxy = (q: Cell, h: Vec3) => grade >= 2 && q.vol > 0.95 * 8 * h[0] * h[1] * h[2];
  function addChunk(from: Whole, cells: Cell[], bonds: Bond[], pos: Vec3, quat: Quat, car: Car | null = null, warp: ((p: Vec3) => Vec3) | null = null, off = false): Chunk {
    let V = 0; const c: Vec3 = [0, 0, 0], lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity], J = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const rho = (q: Cell) => q.rho ?? from.rho; let mass = 0;
    for (const q of cells) { V += q.vol; const w = q.vol * rho(q); mass += w; for (let k = 0; k < 3; k++) c[k] += w * q.c[k]; for (const v of q.s.v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); } } for (let k = 0; k < 3; k++) c[k] /= mass; void V;
    let mat = from.mat; if (from.kit) { const by = new Map<string, number>(); for (const q of cells) by.set(q.mat!, (by.get(q.mat!) ?? 0) + q.vol * rho(q)); let top = 0; by.forEach((m, k) => { if (m > top && (MATERIALS as Record<string, Material>)[k]) { top = m; mat = (MATERIALS as Record<string, Material>)[k]; } }); }
    for (const q of cells) { const d = sub(q.c, c), d2 = dot(d, d); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) J[3 * i + j] += rho(q) * (q.I[3 * i + j] + q.vol * ((i === j ? d2 : 0) - d[i] * d[j])); }
    const half: Vec3 = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2], most = Math.max(half[0], half[1], half[2]), ways = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).filter((_, i) => half[i] > 0.4 * most);
    const o: Chunk = { ...common(), id: nextId++, kind: from.kind, label: from.label, mat, mass, half, off: [(hi[0] + lo[0]) / 2 - c[0], (hi[1] + lo[1]) / 2 - c[1], (hi[2] + lo[2]) / 2 - c[2]], from, cells, bonds, home: c, dims: [2 * half[0], 2 * half[1], 2 * half[2]], cuts: mass > CRUMB && !from.kit ? sections(cells, bonds, ways, 4) : [], crumb: mass < CRUMB && cells.every((q) => q.zone === cells[0].zone), worst: null };
    o.J = J; o.friction = mat.friction; o.bounce = 0.04; o.stem = from.stem; if (car) { o.car = car; o.friction = 0.45; carShapes(o, car, c); garage.set(car, o); }
    // (in a crowd, a piece whose cells fill up what is drawn tight round them all is that one shape)
    let one: Float32Array | null = null; if (!car && !from.kit && cells.length > 1 && grade >= 2) {
      one = new Float32Array(cells.flatMap((q) => q.s.v.flatMap((v) => { const p = sub(warp ? add(v, warp(v)) : v, c); return [p[0] * 0.985, p[1] * 0.985, p[2] * 0.985]; }))); const d = R.ColliderDesc.convexHull(one), t = d && world.createCollider(d.setSensor(true)), all = t ? t.volume() : 0; if (t) world.removeCollider(t, false); if (!(all > 0) || V < 0.84 * all) one = null;
      if (one) { const v: Vec3[] = []; for (let i = 0; i < one.length; i += 3) v.push([one[i], one[i + 1], one[i + 2]]); const pts = one; o.shapes.push(shape(() => R.ColliderDesc.convexHull(pts) ?? R.ColliderDesc.cuboid(half[0], half[1], half[2]), [0, 0, 0])); o.feel.push({ c: [...o.off], q: QI, h: half, exact: false, v }); }
    }
    if (!car && !one) for (const q of cells) {
      const n = q.s.v.length, pts = new Float32Array(3 * n), a: Vec3 = [Infinity, Infinity, Infinity], b: Vec3 = [-Infinity, -Infinity, -Infinity], v = q.s.v.map((p): Vec3 => sub(warp ? add(p, warp(p)) : p, c)); for (const p of v) for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k], p[k]); b[k] = Math.max(b[k], p[k]); }
      const h: Vec3 = [(b[0] - a[0]) / 2, (b[1] - a[1]) / 2, (b[2] - a[2]) / 2], f = Math.max(0.94, 1 - 0.0005 / Math.min(h[0], h[1], h[2])), m = sub(q.c, c);        // a hair smaller than it is, so that pieces lying side by side in a crack are not wedged
      if (from.kit && !warp && boxy(q, h)) { const g = [0, 1, 2].map((k) => Math.max(0.6 * h[k], h[k] - 0.0006)) as Vec3; o.shapes.push(shape(() => R.ColliderDesc.cuboid(g[0], g[1], g[2]), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2])); o.feel.push({ c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], q: QI, h, exact: false, v }); continue; }
      const e = proud(q.s); v.forEach((p, i) => pts.set([(p[0] - m[0]) * f - e[3 * i], (p[1] - m[1]) * f - e[3 * i + 1], (p[2] - m[2]) * f - e[3 * i + 2]], 3 * i));
      o.shapes.push(shape(() => R.ColliderDesc.convexHull(pts) ?? R.ColliderDesc.cuboid(h[0], h[1], h[2]), m)); o.feel.push({ c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], q: QI, h, exact: false, v });
    }
    rubble++; if (off) leaving.add(o); return register(o, pos, quat);
  }

  function remove(o: Part) {
    const i = objects.indexOf(o); if (i < 0) return; wakeMates(o);
    if (sim.held === o) dropCarry();
    for (const l of [...o.links]) unlink(l);
    unlay(o); objects.splice(i, 1); o.held = false; if (isChunk(o)) rubble--;
    const cl = o.cl; cl.parts.splice(cl.parts.indexOf(o), 1);
    if (!cl.parts.length) { cl.st?.drop(); cl.st = null; touched.delete(cl); clusters.delete(cl); world.removeRigidBody(cl.body); } else touched.add(cl);
  }
  function clear() { setDeck(null); for (const o of [...objects]) remove(o); touched.clear(); rests = []; resetGround(); }

  // ================= assemblies: who is fixed to whom, and so which parts move as one =================
  const touched = new Set<Cluster>();
  const mate = (l: Link, o: Part) => (l.a === o ? l.b : l.a);
  // Fixings have been made or have let go. Work out which parts still hang together, and give each group a body: the biggest keeps the one
  // it had, what has come away gets one of its own, and all of it carries on moving as it was.
  function flush() {
    while (touched.size) {
      const olds = Array.from(touched).filter((c) => clusters.has(c)); touched.clear();
      const pool = olds.flatMap((c) => c.parts), was = new Map<Part, { t: Vec3; r: Quat; v: Vec3; w: Vec3; e: Vec3[] | null }>(), seen = new Set<Part>(), groups: Part[][] = [];
      for (const s of pool) {
        if (seen.has(s)) continue; seen.add(s); const g = [s];
        for (let i = 0; i < g.length; i++) for (const l of g[i].links) { const m = mate(l, g[i]); if (m && !seen.has(m)) { seen.add(m); g.push(m); } }
        groups.push(g);
      }
      for (const c of groups.flat().map((o) => o.cl)) if (!olds.includes(c)) olds.push(c);         // (a new fixing reaches into an assembly nobody had mentioned)
      for (const g of groups) for (const o of g) {
        const cl = o.cl, e = o.el, tri = (a: Float64Array, k: number): Vec3 => qrot(cl.r, [a[k], a[k + 1], a[k + 2]]);
        was.set(o, { t: add(cl.t, qrot(cl.r, o.lp)), r: qmul(cl.r, o.lq), v: speedOf(o), w: spinOf(o), e: e ? [tri(e.q, 0), tri(e.q, 3), tri(e.v, 0), tri(e.v, 3), tri(e.a, 0), tri(e.a, 3)] : null });
      }
      const spare = new Set(olds); groups.sort((a, b) => b.length - a.length);
      const jobs = groups.map((g) => {
        const n = new Map<Cluster, number>(); for (const o of g) if (spare.has(o.cl)) n.set(o.cl, (n.get(o.cl) ?? 0) + o.shapes.length);
        let best: Cluster | null = null, most = 0; n.forEach((k, c) => { if (k > most) { most = k; best = c; } });
        if (best) spare.delete(best); return { g, cl: best as Cluster | null };
      });
      for (const c of olds) c.parts = [];
      for (const { g, cl: had } of jobs) {
        const anchored = g.some((o) => o.links.some((l) => !l.b)), one = g.length === 1 && !anchored; let cl = had;
        if (!cl) { const o = g[0], s = was.get(o)!, t = one ? o.wp : s.t, r = one ? o.wr : QI; cl = newCluster(newBody(t, r), t, r); }
        cl.parts = g; cl.st?.drop(); cl.st = null; cl.still = 0; cl.calm = false; const wasUp = cl.anchored || cl.asleep; cl.asleep = false;
        if (one) {                                           // on its own: the body is the part, where it had got to
          const o = g[0]; cl.t = o.wp; cl.r = qnorm(o.wr); cl.body.setTranslation(xyz(cl.t), true); cl.body.setRotation(cl.r, true);
          const moved = o.cl !== cl; if (moved) unlay(o); o.cl = cl; o.lp = o.dp = [0, 0, 0]; o.lq = o.dq = QI; o.el = null; if (moved) lay(o); else shift(o);
        } else {
          const inv = qinv(cl.r); cl.green = g.every((o) => !o.el);
          for (const o of g) {
            const s = was.get(o)!, moved = o.cl !== cl; if (moved) unlay(o);
            if (moved || o.lp !== o.dp || o.cl.parts !== g) { o.lp = qrot(inv, sub(s.t, cl.t)); o.lq = qnorm(qmul(inv, s.r)); }
            o.cl = cl; o.dp = o.lp; o.dq = o.lq; o.lc = add(o.lp, qrot(o.lq, o.cm));
            if (o.el && s.e) { const put = (a: Float64Array, k: number, v: Vec3) => { const x = qrot(inv, v); a[k] = x[0]; a[k + 1] = x[1]; a[k + 2] = x[2]; }; put(o.el.q, 0, s.e[0]); put(o.el.q, 3, s.e[1]); put(o.el.v, 0, s.e[2]); put(o.el.v, 3, s.e[3]); put(o.el.a, 0, s.e[4]); put(o.el.a, 3, s.e[5]); }
          }
          place(cl); for (const o of g) if (!o.shapes[0].c) lay(o);
        }
        weigh(cl); cl.anchored = anchored; cl.rides = null;
        if (sim.frozen && !g[0].held) cl.body.setBodyType(R.RigidBodyType.Fixed, true);
        else if (anchored) {
          const D = deck && g.some((o) => o.links.some((l) => !l.b && l.deck)) ? deck : null, back = D ? qinv(D.q) : QI; cl.rides = D ? { p: qrot(back, sub(cl.t, D.p)), q: qmul(back, cl.r) } : null;
          cl.home = sub(cl.t, gp); cl.body.setBodyType(R.RigidBodyType.KinematicPositionBased, true); cl.v = ridden(cl, add(cl.t, qrot(cl.r, cl.com))); cl.w = D ? D.w : [0, 0, 0];
        }
        else {
          if (wasUp || !had) cl.body.setBodyType(R.RigidBodyType.Dynamic, true);
          // it carries on with the momentum its parts had
          const p: Vec3 = [0, 0, 0], h: Vec3 = [0, 0, 0], c = add(cl.t, qrot(cl.r, cl.com));
          for (const o of g) { const s = was.get(o)!, oc = add(o.wp, qrot(o.wr, o.cm)), mv0 = [s.v[0] * o.mass, s.v[1] * o.mass, s.v[2] * o.mass] as Vec3, l = cross(sub(oc, c), mv0), i = mv(turned(qmat(o.wr), o.J), s.w); for (let k = 0; k < 3; k++) { p[k] += mv0[k]; h[k] += l[k] + i[k]; } }
          cl.v = [p[0] / cl.m, p[1] / cl.m, p[2] / cl.m]; cl.w = one ? was.get(g[0])!.w : qrot(cl.r, mv(cl.Ii, qrot(qinv(cl.r), h)));
          cl.body.setLinvel(xyz(cl.v), true); cl.body.setAngvel(xyz(cl.w), true);
        }
        // and what each part was doing beyond that is its sway in the assembly it is in now
        if (!one) { const inv = qinv(cl.r), c = add(cl.t, qrot(cl.r, cl.com)); for (const o of g) if (o.el) { const s = was.get(o)!, dv = qrot(inv, sub(s.v, add(cl.v, cross(cl.w, sub(add(o.wp, qrot(o.wr, o.cm)), c))))), dw = qrot(inv, sub(s.w, cl.w)); o.el.v.set(dv, 0); o.el.v.set(dw, 3); if (!anchored) o.el.a.fill(0); } }
      }
      spare.forEach((c) => { c.st?.drop(); c.st = null; clusters.delete(c); world.removeRigidBody(c.body); });
      rests = rests.filter((r) => r.a.cl === r.b.cl && clusters.has(r.a.cl) && r.a.cl.parts.includes(r.a) && r.b.cl.parts.includes(r.b));      // (once they are in different assemblies the physics library looks after them)
    }
  }
  // everything fixed to a part, directly or through other parts: the part itself first
  function groupOf(o: Part): Part[] { flush(); return [o, ...o.cl.parts.filter((p) => p !== o)]; }

  // ================= picking and dragging =================
  function standsAt(x: number, z: number) { const hit = world.castRay(new R.Ray({ x, y: 1.7, z }, { x: 0, y: -1, z: 0 }), 1.55, true); return !!hit && owner.has(hit.collider.handle); }
  function raycast(o: Vec3, d: Vec3, exclude: Part | Set<Part> | null = null) {
    // a carried part, and everything fixed to it and carried with it, is not in the way of the cursor
    const skip = exclude instanceof Set ? exclude : exclude ? new Set(sim.held === exclude ? carry : [exclude]) : null;
    const hit = world.castRayAndGetNormal(new R.Ray(xyz(o), xyz(d)), 200, true, undefined, undefined, undefined, undefined, skip ? (c) => { const p = owner.get(c.handle); return !p || !skip.has(p); } : undefined);
    if (!hit) return null;
    const t = hit.timeOfImpact;
    return { obj: owner.get(hit.collider.handle) ?? null, point: [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t] as Vec3, normal: hit.normal };
  }
  // How far the body's origin sits above the lowest point of its bounding box, as it is turned now.
  function worldHalfHeight(o: Part) {
    const q = o.wr, h = o.half; return Math.abs(qrot(q, [h[0], 0, 0])[1]) + Math.abs(qrot(q, [0, h[1], 0])[1]) + Math.abs(qrot(q, [0, 0, h[2]])[1]) - qrot(q, o.off)[1];
  }
  // Where a part would come to rest if lowered straight down at (cx, cz): sweeps its whole box, so nothing under it is missed.
  // A part fixed to others is carried with them, so the whole assembly is swept.
  function restHeight(obj: Part, cx: number, cz: number) {
    const t0 = obj.wp, group = sim.held === obj ? carry : [obj], mine = new Set(group); let rest: number | null = null;
    for (const g of group) {
      const h = g.half, o = qrot(g.wr, g.off), t = g.wp;
      const hit = world.castShape({ x: cx + t[0] - t0[0] + o[0], y: 40 + t[1] - t0[1] + o[1], z: cz + t[2] - t0[2] + o[2] }, g.wr, { x: 0, y: -1, z: 0 },
        new R.Cuboid(h[0], h[1], h[2]), 0, 80, true, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, (c) => { const p = owner.get(c.handle); return !p || (!mine.has(p) && !minor(p)); });
      if (hit && (rest == null || 40 - hit.time_of_impact > rest)) rest = 40 - hit.time_of_impact;
    }
    return rest;
  }
  function setGhost(o: Part, on: boolean) { o.ghost = on; for (const s of o.shapes) s.c?.setSensor(on); if (on) for (const p of Array.from(o.touch)) part(p); }
  let regrip: Part[] = [];                 // carried parts that were fixed to the ground when they were picked up
  let carry: Part[] = [];                  // the held part and everything travelling with it
  const carried = () => new Set(carry.map((g) => g.cl));
  // A house is not stood on a chair or a brick that happens to lie there: next to a building what is light and loose does not count as ground. It is shoved out from
  // under it when it is let down.
  let bulk = 0;                            // what is carried weighs this much, when it is a building
  const minor = (p: Part) => bulk > 0 && !p.held && !p.cl.anchored && p.cl.m < Math.min(500, 0.01 * bulk);
  function dropCarry() { bulk = 0; for (const g of carry) { g.held = false; g.releasing = false; g.lowering = null; } carry = []; sim.held = null; }
  // Who comes along when something is picked up. With a building go the things that came with it (the porch, the planters by the door) as long as nobody has moved them,
  // and whatever stands on its floor or lies about on it, down to the bits of a lamp that fell on the porch: left behind they would be under it when it is set down.
  // A single beam or slab is still pulled away from under what it carries.
  function company(obj: Part, also: Part[]): Part[] {
    const set = new Set([obj, ...also].map((o) => o.cl)); let n = 0; set.forEach((cl) => { n += cl.parts.length; });
    if (n <= 12) { set.forEach((cl) => cl.parts.forEach((o) => { o.lot = undefined; })); return Array.from(set).flatMap((cl) => cl.parts); }
    if (obj.lot) for (const o of objects) if (o.lot === obj.lot) set.add(o.cl);
    const byId = new Map(objects.map((g) => [g.id, g])); for (let more = true; more;) {
      more = false; clusters.forEach((cl) => { if (cl.anchored || set.has(cl)) return; let on = 0, sum = 0; for (const g of cl.parts) for (const c of g.cs) { if (!(c.f[1] > 0)) continue; sum += c.f[1]; const q = byId.get(c.other); if (q && set.has(q.cl)) on += c.f[1]; } if (on > 0.9 * sum && sum > 0) { set.add(cl); more = true; } });
    }
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; set.forEach((cl) => cl.parts.forEach((o) => { const m = qmat(o.wr); for (let k = 0; k < 3; k++) { const e = Math.abs(m[3 * k]) * o.half[0] + Math.abs(m[3 * k + 1]) * o.half[1] + Math.abs(m[3 * k + 2]) * o.half[2]; lo[k] = Math.min(lo[k], o.wp[k] - e); hi[k] = Math.max(hi[k], o.wp[k] + e); } }));
    clusters.forEach((cl) => { if (cl.anchored || set.has(cl) || cl.m > 60) return; if (cl.parts.every((o) => o.wp.every((x, k) => x > lo[k] - 0.05 && x < hi[k] + 0.05))) set.add(cl); });
    return Array.from(set).flatMap((cl) => cl.parts);
  }
  // A carried part is a ghost: it touches nothing and nothing touches it until it is set down.
  function grab(obj: Part, worldPoint: Vec3 | null = null, also: Part[] = []) {
    flush(); if (sim.held) finishRelease(sim.held);
    regrip = []; const all = company(obj, also);
    for (const o of all) for (const l of [...o.links]) if (!l.b) { regrip.push(o); unlink(l); }      // lifting it pulls it off the ground; set down again, it is fixed down again
    flush(); carry = Array.from(new Set(all.map((o) => o.cl))).flatMap((c) => c.parts);          // a ready-made assembly in several pieces travels as one
    carry.sort((a, b) => (a === obj ? -1 : b === obj ? 1 : 0));
    bulk = 0; if (carry.length > 12) carried().forEach((cl) => { bulk += cl.m; });
    sim.held = obj; obj.releasing = false; obj.lowering = null; obj.relT = 0; obj.target = [...obj.wp]; obj.restY = obj.wp[1];
    for (const g of carry) { g.held = true; g.grabX = g === obj && worldPoint && isMember(g) ? clamp(dot(sub(worldPoint, g.wp), qrot(g.wr, [1, 0, 0])), -g.L / 2, g.L / 2) : 0; wakeMates(g); setGhost(g, true); }
    carried().forEach((cl) => { cl.asleep = false; cl.body.setBodyType(R.RigidBodyType.Dynamic, true); cl.body.lockRotations(true, true); cl.w = [0, 0, 0]; cl.body.setAngvel({ x: 0, y: 0, z: 0 }, true); stir(cl); });
  }
  function moveHeld(target: Vec3, restY?: number) { const o = sim.held; if (o && !o.releasing) { o.target = target; o.restY = restY ?? target[1]; } }
  // Letting go: the ghost finishes travelling to its spot, turns solid, and is lowered like a crane load until it touches.
  function release() { const o = sim.held; if (o) o.releasing = true; }
  function finishRelease(o: Part) {
    const list = carry.length ? carry : [o];
    new Set(list.map((g) => g.cl)).forEach((cl) => { cl.body.lockRotations(false, true); cl.v = [0, 0, 0]; cl.body.setLinvel({ x: 0, y: 0, z: 0 }, true); if (sim.frozen) cl.body.setBodyType(R.RigidBodyType.Fixed, true); stir(cl); });
    for (const g of list) { g.held = false; g.released = sim.time; if (g.ghost) setGhost(g, false); }
    o.lowering = null; o.releasing = false; if (sim.held === o) { sim.held = null; carry = []; bulk = 0; }
    for (const g of regrip) if (objects.includes(g)) anchor(g, 0.03);
    regrip = []; flush();
  }
  // mode: 'yaw' (turn on the spot), 'roll' (flip on edge), 'pitch' (stand up / lay down). Anything fixed to it turns with it.
  function rotateHeld(mode: 'yaw' | 'roll' | 'pitch', angle = Math.PI / 2) {
    const o = sim.held; if (!o) return;
    const q = o.wr, c: Vec3 = [...o.wp], turn = mode === 'yaw' ? qaxis([0, 1, 0], angle) : qmul(qmul(q, qaxis(mode === 'roll' ? [1, 0, 0] : [0, 0, 1], angle)), qinv(q));
    carried().forEach((cl) => { cl.t = add(c, qrot(turn, sub(cl.t, c))); cl.r = qnorm(qmul(turn, cl.r)); cl.body.setTranslation(xyz(cl.t), true); cl.body.setRotation(cl.r, true); place(cl); });
  }

  // ================= fixing parts together =================
  const obb = (o: Part, f: Feel): OBB => { const m = qmat(qmul(o.wr, f.q)); return { c: add(o.wp, qrot(o.wr, f.c)), ax: [[m[0], m[3], m[6]], [m[1], m[4], m[7]], [m[2], m[5], m[8]]], h: f.h }; };
  const bounds = (o: Part) => { const m = qmat(o.wr), h = o.half, c = add(o.wp, qrot(o.wr, o.off)); return { c, e: [0, 1, 2].map((i) => Math.abs(m[3 * i]) * h[0] + Math.abs(m[3 * i + 1]) * h[1] + Math.abs(m[3 * i + 2]) * h[2]) }; };
  // The patch two parts share where they touch, or come within `reach` of each other (b = null: the ground): found from the boxes round
  // their pieces, and where a piece is not a box itself, checked against its real shape.
  function touching(a: Part, b: Part | null, reach: number): Patch | null {
    const list: Patch[] = [], under: OBB = { c: [a.wp[0], gp[1] - 1, a.wp[2]], ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], h: [20, 1, 20] };
    if (b) { const p = bounds(a), q = bounds(b); for (let i = 0; i < 3; i++) if (Math.abs(p.c[i] - q.c[i]) > p.e[i] + q.e[i] + reach) return null; }
    const corners = (o: Part, f: Feel): Vec3[] => (f.v ?? [0, 1, 2, 3, 4, 5, 6, 7].map((k) => add(f.c, qrot(f.q, [k & 1 ? f.h[0] : -f.h[0], k & 2 ? f.h[1] : -f.h[1], k & 4 ? f.h[2] : -f.h[2]])))).map((x) => add(o.wp, qrot(o.wr, x)));
    if (!b) { for (const f of a.feel) { if (f.exact) { const p = patch(obb(a, f), under, reach); if (p) list.push(p); } else { const v = corners(a, f), [x, z] = [a.wp[0], a.wp[2]], p = facePatch(v, [[x - 20, gp[1], z - 20], [x + 20, gp[1], z - 20], [x + 20, gp[1], z + 20], [x - 20, gp[1], z + 20]], [0, -1, 0], reach); if (p) list.push(p); } } }
    else for (const f of a.feel) for (const g of b.feel) {
      const p = patch(obb(a, f), obb(b, g), reach); if (!p) continue; if (f.exact && g.exact) { list.push(p); continue; }
      // where a piece is not a box: which way the two real shapes face each other, and the outline their faces share
      let near: RAPIER.ShapeContact | null = null; for (const s of a.shapes) for (const t of b.shapes) { const c = s.c && t.c ? s.c.contactCollider(t.c, reach) : null; if (c && (!near || c.distance < near.distance)) near = c; }
      // (two that touch to the last digit have no direction between them as far as the engine can tell, or one that is mostly chance: then the one that the boxes round them give, if they share more that way)
      if (near) {
        const m = near.normal1, A = corners(a, f), B = corners(b, g); let q = hyp3(m.x, m.y, m.z) > 0.5 ? facePatch(A, B, [m.x, m.y, m.z], reach) : null;
        if (!q || Math.abs(near.distance) < 5e-4) { const w = facePatch(A, B, p.n, reach); if (w && (!q || w.len * w.wide > q.len * q.wide)) q = w; } if (q) list.push(q);
      }
    }
    if (!list.length) return null;
    // several pieces touching: the biggest patch says which way it faces, and together they say how far it reaches
    list.sort((x, y) => y.len * y.wide - x.len * x.wide); const n = list[0].n, same = list.filter((p) => dot(p.n, n) > 0.7), pts: Vec3[] = [], c: Vec3 = [0, 0, 0]; let A = 0;
    for (const p of same) { const w = Math.max(p.len * p.wide, 1e-7), s = cross(p.n, p.t); A += w; for (let k = 0; k < 3; k++) c[k] += w * p.p[k]; for (const i of [-0.5, 0.5]) for (const j of [-0.5, 0.5]) pts.push([0, 1, 2].map((k) => p.p[k] + p.t[k] * i * p.len + s[k] * j * p.wide) as Vec3); }
    const span = (d: Vec3) => { let lo = Infinity, hi = -Infinity; for (const p of pts) { const x = dot(p, d); lo = Math.min(lo, x); hi = Math.max(hi, x); } return hi - lo; };
    let t = same[0].t, L = -1; for (const p of same) for (const d of [p.t, cross(p.n, p.t)]) { const f = unit(sub(d, [n[0] * dot(d, n), n[1] * dot(d, n), n[2] * dot(d, n)])), w = span(f); if (w > L + 1e-6) { L = w; t = f; } }
    return { p: [c[0] / A, c[1] / A, c[2] / A], n, t, len: Math.max(L - reach, 0.01), wide: Math.max(span(cross(n, t)) - reach, 0.01) };
  }
  function makeLink(a: Part, b: Part | null, P: Vec3, n: Vec3, length: number, t: Vec3 = [1, 0, 0], wide = 0.1): Link {
    const inv = qinv(a.wr), role = (o: Part | null) => { if (!o) return undefined; if (o.kind in MEMBERS) return MEMBERS[o.kind as MemberKind].fix; const s = SOLIDS[o.kind as SolidKind] as SolidSpec; const inv = qinv(o.wr); return s.head && qrot(inv, sub(P, o.wp))[1] - o.off[1] > 0.75 * o.half[1] ? (s.head === 'stack' && Math.abs(qrot(inv, n)[1]) > 0.7 ? 'channel' : s.head) : s.fix; }, fixing = cat.fixingFor(a.mat, b ? b.mat : null, role(a), role(b), !b && a.kind in SOLIDS && !!SOLIDS[a.kind as SolidKind].cast), count = clamp(1 + Math.floor(length / fixing.spacing), length > 0.2 && wide > 0.08 ? Math.min(fixing.one === 'structural screw' ? 6 : 4, fixing.max) : 2, fixing.max);
    const l: Link = { id: nextId++, a, b, pa: qrot(inv, sub(P, a.wp)), na: qrot(inv, unit(n)), ta: qrot(inv, unit(t)), len: length, wide, fixing, count, Tcap: FIX * count * fixing.tension, Vcap: FIX * count * fixing.shear,
      F: [0, 0, 0], M: [0, 0, 0], Fi: [0, 0, 0], Mi: [0, 0, 0], tension: 0, shear: 0, moment: 0, util: 0, slip: 0, j: null };
    links.push(l); a.links.push(l); b?.links.push(l); touched.add(a.cl); if (b) touched.add(b.cl); wakeMates(a); if (b) wakeMates(b);
    return l;
  }
  // A thin sheet is screwed down all along its length and not only at its middle: from one row of screws to the next it carries itself, and no further.
  function fasten(a: Part, b: Part, p: Patch): Link[] {
    const s = [a, b].find((o) => isMember(o) && o.half[1] < 0.02 && o.L > 1.7) as Member | undefined, n = s && Math.abs(dot(unit(p.t), qrot(s.wr, [1, 0, 0]))) > 0.9 ? clamp(Math.ceil(p.len / 1.15), 1, 6) : 1;
    return Array.from({ length: n }, (_, k) => makeLink(a, b, add(p.p, scale(p.t, p.len * ((k + 0.5) / n - 0.5))), p.n, p.len / n, p.t, p.wide));
  }
  function unlink(l: Link) {
    const i = links.indexOf(l); if (i < 0) return; links.splice(i, 1); if (l.fits?.length) l.a.fits = [...(l.a.fits ?? []), ...l.fits];      // (its brackets stay on the part they were put on)
    for (const o of [l.a, l.b]) if (o) { o.links.splice(o.links.indexOf(l), 1); touched.add(o.cl); wakeMates(o); }
  }
  function wakeMates(o: Part) { rouse(o.cl); o.touch.forEach((p) => { const m = p.a === o ? p.b : p.a; if (m && m.cl !== o.cl) rouse(m.cl); }); }
  const linkPoint = (l: Link): Vec3 => add(l.a.wp, qrot(l.a.wr, l.pa));
  function attach(obj: Part, toPlatform = true, reach = REACH): Link[] {
    world.propagateModifiedBodyPositionsToColliders();
    const made: Link[] = [];
    for (const b of objects) {
      if (b === obj || b.held || obj.links.some((l) => mate(l, obj) === b)) continue;
      const p = touching(obj, b, reach); if (p) made.push(...fasten(obj, b, p));
    }
    if (!made.length && toPlatform && !obj.links.length) { const l = anchor(obj, reach); if (l) made.push(l); }
    flush(); return made;
  }
  // Parts placed as a ready-made assembly are fixed where they stand, before anything has started to fall. No two joints on a real site are equally
  // well made: their strengths scatter by a fifth or so either way, which is why a building gives way in one place first and not all at once.
  function assemble(parts: Part[], reach = 0.006, founded: Part[] = []) {
    world.propagateModifiedBodyPositionsToColliders();
    for (let i = 0; i < parts.length; i++) for (let j = 0; j < i; j++) { const a = parts[i], b = parts[j]; if (a.links.some((l) => mate(l, a) === b)) continue; const p = touching(a, b, reach); if (p) { const r = rng(7919 * (i + 1) + 104729 * (j + 1)); for (const l of fasten(a, b, p)) { const f = Math.exp(0.2 * clamp(Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.2832 * r()), -2, 2)); l.Tcap *= f; l.Vcap *= f; } } }
    for (const o of founded) anchor(o, reach);
    flush();
  }
  // A foundation: fixed down to the ground it stands on, whatever else it is fixed to.
  function anchor(obj: Part, reach = REACH): Link | null {
    if (obj.links.some((l) => !l.b)) return null;
    const p = touching(obj, null, reach); return p ? makeLink(obj, null, p.p, p.n, p.len, p.t, p.wide) : null;
  }
  // Taken loose, a part keeps what hangs on it and on nothing else: a wall panel comes out with its lamp.
  function detach(obj: Part) { const hangs = (l: Link) => { const q = mate(l, obj); return !!q && obj.links.length > 1 && q.links.length === 1 && q.mass < 0.25 * obj.mass; }, mine = obj.links.filter((l) => !hangs(l)); mine.forEach(unlink); flush(); return mine.length; }
  function link(a: Part, b: Part | null, P: Vec3, n: Vec3, length: number, t?: Vec3, wide?: number) { return makeLink(a, b, P, n, length, t, wide); }      // (the assembly is worked out when the scene next moves)

  // ================= the structural model of an assembly =================
  // Two parts of one assembly that are not fixed to one another, or no longer, but press on each other all the same: a roof whose fixings to the wall under it have gone
  // still lies on that wall. Within an assembly the physics library looks for no contacts, so the structure has to know: each is held off the other
  // by the corners of the patch they share, which press and grip but do not pull.
  interface Rest { a: Part; b: Part; pa: Vec3; pb: Vec3; ab: Quat; na: Vec3; ta: Vec3; len: number; wide: number; kn: number; gap: number; js: Joint[] }      // where it is in each part, how a's axes lie in b's, which way it faces from a to b and how it runs (in a); gap: what is open between them (-1: whatever has opened since they were built together)
  let rests: Rest[] = [];
  const restOf = (a: Part, b: Part) => rests.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
  function lies(l: Link) {                                    // a fixing has let go: what is left is that the two still lie against each other
    const { a, b } = l; if (!b || a.cl !== b.cl || restOf(a, b)) return; const at = add(a.lp, qrot(a.lq, l.pa)), inv = qinv(b.lq);
    rests.push({ a, b, pa: l.pa, pb: qrot(inv, sub(at, b.lp)), ab: qmul(inv, a.lq), na: l.na, ta: l.ta, len: l.len, wide: l.wide, kn: clamp(l.count * l.fixing.kn, 2e6, 2e8), gap: -1, js: [] });
  }
  // A part that has sagged or swung inside its assembly may have come up against another that it is not fixed to; and what lay on something may have slid off it.
  function within(cl: Cluster) {
    if (cl.parts.length < 2 || cl.calm || cl.green || !cl.st || cl.parts[0].held) return; let news = false;
    for (let i = rests.length - 1; i >= 0; i--) { const r = rests[i]; if (r.a.cl !== cl) continue; const n = qrot(r.a.wr, r.na), d = sub(add(r.b.wp, qrot(r.b.wr, r.pb)), add(r.a.wp, qrot(r.a.wr, r.pa))), up = dot(d, n), off = len(sub(d, scale(n, up))); if (up > 0.2 || off > 0.5 * Math.max(r.len, r.wide) + 0.05) { rests.splice(i, 1); news = true; } }
    const moved = cl.parts.filter((o) => { const d = sub(o.dp, o.lp); return dot(d, d) > 2.5e-4 || Math.abs(o.dq.x * o.lq.w - o.dq.w * o.lq.x) + Math.abs(o.dq.y * o.lq.w - o.dq.w * o.lq.y) + Math.abs(o.dq.z * o.lq.w - o.dq.w * o.lq.z) > 0.02; }), went = new Set(moved);
    if (moved.length) { world.propagateModifiedBodyPositionsToColliders(); const box = new Map(cl.parts.map((o) => [o, bounds(o)]));
      for (const o of moved) for (const m of cl.parts) {
        if (m === o || (went.has(m) && m.id < o.id)) continue; const p = box.get(o)!, q = box.get(m)!; if (Math.abs(p.c[0] - q.c[0]) > p.e[0] + q.e[0] || Math.abs(p.c[1] - q.c[1]) > p.e[1] + q.e[1] || Math.abs(p.c[2] - q.c[2]) > p.e[2] + q.e[2]) continue;
        if (o.links.some((l) => mate(l, o) === m) || restOf(o, m)) continue; let near: RAPIER.ShapeContact | null = null; for (const s of o.shapes) for (const t of m.shapes) { const c = s.c && t.c ? s.c.contactCollider(t.c, 0) : null; if (c && c.distance < -0.001 && (!near || c.distance < near.distance)) near = c; } if (!near) continue;
        const f = touching(o, m, 0.004), n: Vec3 = [near.normal1.x, near.normal1.y, near.normal1.z], same = !!f && dot(f.n, n) > 0.8, P: Vec3 = same ? f!.p : [(near.point1.x + near.point2.x) / 2, (near.point1.y + near.point2.y) / 2, (near.point1.z + near.point2.z) / 2], io = qinv(o.wr), im = qinv(m.wr), t = same ? f!.t : unit(Math.abs(n[1]) < 0.9 ? cross(n, [0, 1, 0]) : cross(n, [1, 0, 0]));
        rests.push({ a: o, b: m, pa: qrot(io, sub(P, o.wp)), pb: qrot(im, sub(P, m.wp)), ab: qmul(im, o.wr), na: qrot(io, n), ta: qrot(io, t), len: same ? f!.len : 0.05, wide: same ? f!.wide : 0.05, kn: 2e7, gap: 0, js: [] }); news = true;
      } }
    if (news) { cl.st.drop(); cl.st = null; }
  }
  // what the ground pushes back with on the parts that stand on it, and those that only lie against each other on one another, for their own stresses
  function leant(cl: Cluster) {
    for (const j of cl.feet) { const F = hyp3(j.F[0], j.F[1], j.F[2]); if (F <= 1) continue; const o = cl.parts[j.a], m = j.b < 0 ? null : cl.parts[j.b], p = add(cl.t, qrot(cl.r, add(o.lc, j.ra))), f = qrot(cl.r, j.F); o.cs.push({ p, f, F, other: m ? m.id : -2 }); if (m) m.cs.push({ p, f: scale(f, -1), F, other: o.id }); }
  }
  function raise(cl: Cluster) {
    const no = new Map<Part, number>(), js: Joint[] = [], fresh: number[] = [], inv = qinv(cl.r), down = qrot(inv, [0, -1, 0]), side = qrot(inv, [1, 0, 0]); cl.feet = [];
    cl.parts.forEach((o, i) => { no.set(o, i); const I = turned(qmat(o.lq), o.J); if (o.el) { o.el.I = I; o.el.m = o.mass; } else o.el = node(o.mass, I); });
    cl.parts.forEach((o, i) => {
      for (const l of o.links) if (l.a === o) {
        const p = add(o.lp, qrot(o.lq, l.pa)), g = { a: i, b: l.b ? no.get(l.b)! : -1, ra: sub(p, o.lc), rb: l.b ? sub(p, l.b.lc) : [0, 0, 0] as Vec3, n: qrot(o.lq, l.na), t: qrot(o.lq, l.ta) };
        if (l.j) Object.assign(l.j, g); else { l.j = joint({ ...g, kn: (l.firm ?? 1) * l.count * l.fixing.kn, ks: (l.firm ?? 1) * l.count * l.fixing.ks, len: l.len, wide: l.wide, T: l.Tcap, V: l.Vcap, grip: GRIP, give: l.fixing.give, last: l.fixing.last }); fresh.push(js.length); }
        js.push(l.j);
      }
      // An assembly fixed to the ground rides on it, so the physics library sees no contact between the two: whatever part of it merely
      // stands there is held up by the corners it stands on, which can press but not pull.
      if (!cl.anchored || o.links.some((l) => !l.b)) return;
      const low: Vec3[] = []; for (const f of o.feel) for (let k = 0; k < 8; k++) { const c = add(o.lp, qrot(o.lq, add(f.c, qrot(f.q, [k & 1 ? f.h[0] : -f.h[0], k & 2 ? f.h[1] : -f.h[1], k & 4 ? f.h[2] : -f.h[2]])))); if (cl.t[1] + qrot(cl.r, c)[1] - gp[1] < 0.006) low.push(c); }
      if (!low.length) return;
      const far = (x: number, z: number) => low.reduce((a, b) => { const p = qrot(cl.r, a), q = qrot(cl.r, b); return q[0] * x + q[2] * z > p[0] * x + p[2] * z + 1e-6 ? b : a; }), ends = Array.from(new Set([far(1, 1), far(1, -1), far(-1, 1), far(-1, -1)])), kn = Math.max(2e7, o.mass * G / 1e-4) / ends.length;
      for (const c of ends) { const j = joint({ a: i, b: -1, ra: sub(c, o.lc), rb: [0, 0, 0], n: down, t: side, kn, ks: kn / 2, len: 0.05, wide: 0.05, T: 1, V: 1, grip: 0.6, give: 1, foot: true }); cl.feet.push(j); js.push(j); }
    });
    const late: [number, number][] = [];
    for (const r of rests) {
      const i = no.get(r.a), k = no.get(r.b); if (i === undefined || k === undefined) continue; const s = cross(r.na, r.ta), us = r.len > 0.25 ? [-0.42 * r.len, 0.42 * r.len] : [0], ws = r.wide > 0.25 ? [-0.42 * r.wide, 0.42 * r.wide] : [0], N = us.length * ws.length; let q = 0;
      for (const u of us) for (const w of ws) {
        const d = add(scale(r.ta, u), scale(s, w)), g = { a: i, b: k, ra: sub(add(r.a.lp, qrot(r.a.lq, add(r.pa, d))), r.a.lc), rb: sub(add(r.b.lp, qrot(r.b.lq, add(r.pb, qrot(r.ab, d)))), r.b.lc), n: qrot(r.a.lq, r.na), t: qrot(r.a.lq, r.ta) }, j = r.js[q];
        if (j) Object.assign(j, g); else { r.js.push(joint({ ...g, kn: r.kn / N, ks: r.kn / N / 2, len: 0.05, wide: 0.05, T: 1, V: 1, grip: GRIP, give: 1, foot: true })); late.push([js.length, r.gap]); } js.push(r.js[q++]); cl.feet.push(r.js[q - 1]);
      }
    }
    for (const o of cl.parts) o.lax = null;
    cl.st?.drop(); cl.st = createStructure(cl.parts.map((o) => o.el!), js, DT); if (!cl.green) for (const e of fresh) cl.st.ease(e);
    for (const [e, gap] of late) { cl.st.ease(e); js[e].p[0] = gap < 0 ? Math.min(js[e].p[0], 0) : js[e].p[0] - gap; }
    cl.f = new Float64Array(6 * cl.parts.length).fill(1e30);
  }
  const quiet = (l: Link) => { l.Fi = [0, 0, 0]; l.Mi = [0, 0, 0]; l.F = [0, 0, 0]; l.M = [0, 0, 0]; l.tension = l.shear = l.moment = l.util = 0; };
  // the loads on every part of an assembly: what touches it, its weight, and the pull of the assembly's own movement
  function loadsOn(cl: Cluster): Float64Array {
    const n = cl.parts.length, inv = qinv(cl.r), f = new Float64Array(6 * n), C = add(cl.t, qrot(cl.r, cl.com)), Ft: Vec3 = [0, 0, 0], Mt: Vec3 = [0, 0, 0], at0: Vec3[] = [];
    cl.parts.forEach((o, i) => {
      const c = add(o.wp, qrot(o.wr, o.cm)), F: Vec3 = [0, -o.mass * G, 0], M: Vec3 = [0, 0, 0]; at0.push(c);
      for (const k of o.cs) { const x = k.p[0] - c[0], y = k.p[1] - c[1], z = k.p[2] - c[2], [a, b, d] = k.f; F[0] += a; F[1] += b; F[2] += d; M[0] += y * d - z * b; M[1] += z * a - x * d; M[2] += x * b - y * a; }
      f.set(F, 6 * i); f.set(M, 6 * i + 3);
      if (!cl.anchored) { const m = cross(sub(c, C), F); for (let k = 0; k < 3; k++) { Ft[k] += F[k]; Mt[k] += M[k] + m[k]; } }
    });
    // Riding on the ground it feels the ground's acceleration; free, it is accelerating as a whole under whatever is on it. Either way
    // the difference is what its fixings have to pass on.
    const w = qrot(inv, cl.w), a: Vec3 = cl.anchored ? (cl.rides && deck ? add(add(deck.a, cross(deck.al, sub(C, deck.p))), cross(deck.w, cross(deck.w, sub(C, deck.p)))) : ga) : [Ft[0] / cl.m, Ft[1] / cl.m, Ft[2] / cl.m], al: Vec3 = cl.anchored ? [0, 0, 0] : mv(cl.Ii, sub(qrot(inv, Mt), cross(w, mv(cl.I, w)))), aw = qrot(cl.r, al);
    cl.parts.forEach((o, i) => {
      const F: Vec3 = [f[6 * i], f[6 * i + 1], f[6 * i + 2]], M: Vec3 = [f[6 * i + 3], f[6 * i + 4], f[6 * i + 5]], m = o.mass; let ax = a;
      if (!cl.anchored) { const d = sub(at0[i], C); ax = add(a, add(cross(aw, d), cross(cl.w, cross(cl.w, d)))); }
      const Fl = qrot(inv, [F[0] - m * ax[0], F[1] - m * ax[1], F[2] - m * ax[2]]); let Ml = qrot(inv, M); if (!cl.anchored) { const I = o.el!.I; Ml = sub(Ml, add(mv(I as number[], al), cross(w, mv(I as number[], w)))); }
      f.set(Fl, 6 * i); f.set(Ml, 6 * i + 3);
    });
    return f;
  }
  // The sway of an assembly that is free to move is only what its parts do against each other. Anything in it that carries all of them along, or
  // turns them all together, is movement of the whole and belongs to its body; left where it is it would push the parts through their surroundings for ever.
  function centre(cl: Cluster) {
    const sum = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const o of cl.parts) { const e = o.el!, r = sub(o.lc, cl.com), I = e.I; for (const [a, k] of [[e.v, 0], [e.q, 6]] as [Float64Array, number][]) { const x = a[0] * o.mass, y = a[1] * o.mass, z = a[2] * o.mass; sum[k] += x; sum[k + 1] += y; sum[k + 2] += z; for (let i = 0; i < 3; i++) sum[k + 3 + i] += I[3 * i] * a[3] + I[3 * i + 1] * a[4] + I[3 * i + 2] * a[5]; sum[k + 3] += r[1] * z - r[2] * y; sum[k + 4] += r[2] * x - r[0] * z; sum[k + 5] += r[0] * y - r[1] * x; } }
    const part2 = (k: number): [Vec3, Vec3] => [[sum[k] / cl.m, sum[k + 1] / cl.m, sum[k + 2] / cl.m], mv(cl.Ii, [sum[k + 3], sum[k + 4], sum[k + 5]])], [dv, dw] = part2(0), [dq, dt] = part2(6), fast = len(dv) + len(dw) > 1e-4, far = len(dq) + len(dt) > 1e-6; if (!fast && !far) return;
    for (const o of cl.parts) { const e = o.el!, r = sub(o.lc, cl.com), a = cross(dw, r), b = cross(dt, r); for (let i = 0; i < 3; i++) { if (fast) { e.v[i] -= dv[i] + a[i]; e.v[3 + i] -= dw[i]; } if (far) { e.q[i] -= dq[i] + b[i]; e.q[3 + i] -= dt[i]; } } }
    if (fast) { const v = qrot(cl.r, dv), w = qrot(cl.r, dw); cl.v = add(cl.v, v); cl.w = add(cl.w, w); if (late.has(cl)) { cl.dv = add(cl.dv, v); cl.dw = add(cl.dw, w); } cl.body.setLinvel(xyz(cl.v), false); cl.body.setAngvel(xyz(cl.w), false); }
    if (far) { const c = add(cl.t, qrot(cl.r, add(cl.com, dq))), r = qnorm(qmul(cl.r, qturn(dt))); cl.t = sub(c, qrot(r, cl.com)); cl.r = r; cl.body.setTranslation(xyz(cl.t), false); cl.body.setRotation(cl.r, false); }
  }
  // Where a part would be if nothing gave: in an assembly, without the sway; and what stands loose on a floor, as much higher as the floor has gone down under it.
  const sunk = (o: Part, deep = 0): number => {
    let F = 0, d = 0; if (deep < 5) o.touch.forEach((p) => { const m = p.a === o ? p.b : p.a; if (!m || m.cl === o.cl) return; let up = 0; for (const c of p.a === o ? p.fa : p.fb) up += c.f[1]; if (!(up > 0)) return; F += up; d += up * (m.cl.parts.length > 1 || m.cl.anchored ? (m.el ? qrot(m.cl.r, [m.el.q[0], m.el.q[1], m.el.q[2]])[1] : 0) : sunk(m, deep + 1)); }); return F > 0.3 * o.mass * G ? d / F : 0;
  };
  function unsagged(o: Part): { p: Vec3; q: Quat } {
    const cl = o.cl; if (cl.parts.length > 1 || cl.anchored) return o.el ? { p: add(cl.t, qrot(cl.r, o.lp)), q: qmul(cl.r, o.lq) } : { p: [...o.wp], q: o.wr };
    const d = o.held || cl.touches === 0 ? 0 : sunk(o); return { p: [o.wp[0], o.wp[1] - (Math.abs(d) < 0.2 ? d : 0), o.wp[2]], q: o.wr };
  }
  // A new building sinks a little under its own weight, a tall one by an inch at the top. What has been put down on its floors goes with them; it does not drop after them.
  function sink(cl: Cluster) {
    const low = (o: Part) => o.wp[1] + qrot(o.wr, o.off)[1] - bounds(o).e[1], tops = cl.parts.flatMap((o) => { const d = qrot(cl.r, [o.el!.q[0], o.el!.q[1], o.el!.q[2]]); if (d[1] > -1e-3) return []; const b = bounds(o); return [{ b, y: b.c[1] + b.e[1], d: d[1] }]; }); if (!tops.length) return;
    const free = Array.from(clusters).filter((q) => q !== cl && !q.anchored && !q.parts[0].held && len(q.v) < 0.3).map((q) => ({ q, y: Math.min(...q.parts.map(low)) })).sort((a, b) => a.y - b.y);
    for (const { q, y } of free) {
      let down = 0; const mine = q.parts.map(bounds); for (const t of tops) if (Math.abs(t.y - y) < 0.012 && mine.some((m) => Math.abs(m.c[0] - t.b.c[0]) < m.e[0] + t.b.e[0] && Math.abs(m.c[2] - t.b.c[2]) < m.e[2] + t.b.e[2])) down = down ? Math.max(down, t.d) : t.d; if (!(down < 0)) continue;      // (what it stands on, and of several the one that sinks least)
      for (const m of mine) tops.push({ b: m, y: m.c[1] + m.e[1], d: down }); q.t = [q.t[0], q.t[1] + down, q.t[2]]; q.body.setTranslation(xyz(q.t), true); place(q);
    }
  }
  // One step of the structure: the loads on every part of the assembly go in, what passes through its fixings and how it has moved come out.
  function* strain(cl: Cluster, alpha: number): Generator<void, Link[]> {
    const gone: Link[] = []; if (cl.parts.length < 2 && !cl.anchored) return gone;
    if (cl.parts[0].held) { for (const o of cl.parts) for (const l of o.links) if (l.a === o) quiet(l); return gone; }
    if (!cl.st) raise(cl);
    const n = cl.parts.length; let f = loadsOn(cl);
    // nothing has changed and nothing is moving: there is nothing to work out
    let same = !cl.green; for (let i = 0; i < n && same; i++) { const tol = (cl.lazy ? 0.05 : 0.002) * cl.parts[i].mass * G + (cl.lazy ? 6 : 0.5); for (let k = 0; k < 6; k++) if (Math.abs(f[6 * i + k] - cl.f[6 * i + k]) > tol) { same = false; break; } }
    if (same && (cl.calm || (cl.lazy && beat % 4 !== cl.id % 4))) { leant(cl); return gone; }
    const st = cl.st!;
    for (const o of cl.parts) for (const l of o.links) if (l.a === o && l.j) { l.j.T = Math.max(l.Tcap, 1); l.j.V = Math.max(l.Vcap, 1); l.j.left = Math.max(0.02, Math.min(l.a.k.s, l.b ? l.b.k.s : 1) * charred(l)); }      // a fixing is no better than the weaker of the two parts it is in
    const first = cl.green; if (first) { st.settle(f); cl.green = false; sink(cl); } else { st.begin(f); if (n > 60) yield; const tries = new Map<Meet, Try>(), most = DT > 0.01 ? (n > 220 ? 3 : n > 100 ? 5 : 7) : 7; for (let k = 0; k < most && outran(cl, tries, k === most - 1); k++) { f = loadsOn(cl); st.again(f); if (n > 60) yield; } st.finish(); }
    cl.f = f;
    // (a fixing can fling a part no faster than this, and nothing else in here can go faster than what pushes it)
    for (const o of cl.parts) {
      const v = o.el!.v, R0 = Math.max(o.half[0], o.half[1], o.half[2]), sp = Math.max(hyp3(v[0], v[1], v[2]), hyp3(v[3], v[4], v[5]) * R0); if (sp < 3) continue;
      let most = 3; o.touch.forEach((p) => { const m = p.a === o ? p.b : p.a; most = Math.max(most, 1.2 * (m && !m.cl.anchored ? Math.max(len(m.cl.pv), len(m.cl.v)) * Math.min(1, 2 * m.cl.m / (m.cl.m + o.mass)) : 0)); }); for (const e of o.ext) most = Math.max(most, 3 + e.F * DT / o.mass);
      if (sp > most) for (let k = 0; k < 6; k++) { v[k] *= most / sp; o.el!.a[k] = 0; }
    }
    let top = 0; for (const o of cl.parts) { const v = o.el!.v; top = Math.max(top, Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]), Math.abs(v[3]) + Math.abs(v[4]) + Math.abs(v[5])); }
    cl.still = same && top < (cl.lazy ? 2e-3 : 2e-4) ? cl.still + DT : 0; if (cl.anchored) cl.calm = cl.still > 0.3; let hard = 0; for (const o of cl.parts) for (const l of o.links) if (l.util > hard) hard = l.util;
    cl.lazy = hard < 0.6 && top < 0.01 && !shaking;          // hardly moving and well within its strength: small changes in what lies on it do not matter
    const ease = first ? 1 : alpha;
    for (const o of cl.parts) for (const l of o.links) if (l.a === o && l.j) {
      const j = l.j, F = qrot(cl.r, j.F), M = qrot(cl.r, j.Mo); l.Fi = F; l.Mi = M; l.slip = j.slip / j.give;
      for (let k = 0; k < 3; k++) { l.F[k] += ease * (F[k] - l.F[k]); l.M[k] += ease * (M[k] - l.M[k]); }
      l.tension += ease * (j.tension - l.tension); l.shear += ease * (j.shear - l.shear); l.moment += ease * (j.moment - l.moment); l.util += ease * (j.util - l.util); if (j.util > (l.peak ?? 0)) l.peak = j.util;
      if (j.gone) gone.push(l);
    }
    if (!cl.anchored) centre(cl);
    place(cl);
    leant(cl); return gone;
  }

  // ================= internal forces, stress and shape of one member =================
  // The shape a member takes from how sharply it curves at every station. The centreline is stepped out at its true length, so a bar that folds
  // also gets shorter from end to end; then it is turned and shifted so that the body's own axis runs through the middle of it.
  function bend(o: Member, kz = o.kz, ky = o.ky) {
    const { u, v, w, a, b, xs } = o, n = NS + 1, dx = o.L / NS; let x = 0, y = 0, z = 0, p = 0, q = 0, mx = 0, my = 0, mz = 0;
    u[0] = v[0] = w[0] = a[0] = b[0] = 0;
    for (let k = 1; k < n; k++) {
      const p1 = p + (kz[k - 1] + kz[k]) / 2 * dx, q1 = q + (ky[k - 1] + ky[k]) / 2 * dx, pm = (p + p1) / 2, qm = (q + q1) / 2, th = hyp2(pm, qm), f = th > 1e-4 ? Math.sin(th) / th : 1;
      x += Math.cos(th) * dx; y += f * pm * dx; z += f * qm * dx; p = p1; q = q1; u[k] = x; v[k] = y; w[k] = z; a[k] = p; b[k] = q;
      const g = k === NS ? 0.5 : 1; mx += g * x; my += g * y; mz += g * z;
    }
    mx /= NS; my /= NS; mz /= NS; let sxx = 0, sxy = 0, sxz = 0;
    for (let k = 0; k < n; k++) { const g = k === 0 || k === NS ? 0.5 : 1, X = u[k] - mx; sxx += g * X * X; sxy += g * X * (v[k] - my); sxz += g * X * (w[k] - mz); }
    const ty = sxy / sxx, tz = sxz / sxx, c = 1 / Math.sqrt(1 + ty * ty + tz * tz), dy = ty * c, dz = tz * c, ay = Math.atan(ty), az = Math.atan(tz), e = 1 / (1 + c);
    for (let k = 0; k < n; k++) {                          // turn the fitted line onto x
      const X = u[k] - mx, Y = v[k] - my, Z = w[k] - mz, h = (dy * Y + dz * Z) * e;
      u[k] = c * X + dy * Y + dz * Z - xs[k]; v[k] = Y - dy * (X + h); w[k] = Z - dz * (X + h); a[k] -= ay; b[k] -= az;
    }
  }
  // largest distance between the bent member and the straight line through its ends
  function sagOf(o: Member) {
    const { u, v, w, xs } = o, x0 = xs[0] + u[0], X = xs[NS] + u[NS] - x0, Y = v[NS] - v[0], Z = w[NS] - w[0], l2 = X * X + Y * Y + Z * Z || 1; let d = 0;
    for (let k = 1; k < NS; k++) { const x = xs[k] + u[k] - x0, y = v[k] - v[0], z = w[k] - w[0], t = clamp((x * X + y * Y + z * Z) / l2, 0, 1); d = Math.max(d, hyp3(x - t * X, y - t * Y, z - t * Z)); }
    return d;
  }
  // how far along the member (at its true length) the point nearest to (x, y, z) in its own axes is
  function near(o: Member, x: number, y: number, z: number) {
    if (o.defl < 0.02) return clamp(x, -o.L / 2, o.L / 2); let best = Infinity, at = 0; const { u, v, w, xs } = o;
    for (let k = 0; k < NS; k++) {
      const X = xs[k] + u[k], ex = xs[k + 1] + u[k + 1] - X, ey = v[k + 1] - v[k], ez = w[k + 1] - w[k], t = clamp(((x - X) * ex + (y - v[k]) * ey + (z - w[k]) * ez) / (ex * ex + ey * ey + ez * ez || 1), 0, 1), d = (x - X - t * ex) ** 2 + (y - v[k] - t * ey) ** 2 + (z - w[k] - t * ez) ** 2;
      if (d < best) { best = d; at = xs[k] + t * (xs[k + 1] - xs[k]); }
    }
    return at;
  }
  // the turn of the cross-section where the member runs at angles (a, b) to the straight
  const turnAt = (a: number, b: number) => qturn([0, -b, a]);
  // the stretch of a member's length that another part (or the platform) lies along: [middle, length], and how far the patch the two share reaches across it, [up, sideways]
  function lapAlong(m: Member, l: Link): [number, number, number, number] {
    // the patch the two share, seen along the member
    const mine = l.a === m, inv = qinv(m.wr), P = qrot(inv, sub(linkPoint(l), m.wp)), t = mine ? l.ta : qrot(inv, qrot(l.a.wr, l.ta)), n = mine ? l.na : qrot(inv, qrot(l.a.wr, l.na)), s = cross(n, t);
    const reach = (k: number) => Math.abs(t[k]) * l.len + Math.abs(s[k]) * l.wide; return [near(m, P[0], P[1], P[2]), reach(0), reach(1), reach(2)];
  }
  // the point forces on the member being worked on: where along it, the force in its own axes, and the body it comes from (-9: none)
  const NP = 768, X = new Float64Array(NP), Px = new Float64Array(NP), Py = new Float64Array(NP), Pz = new Float64Array(NP), Ps = new Int32Array(NP), Wx = new Float64Array(NS + 1), Wy = new Float64Array(NS + 1), Wz = new Float64Array(NS + 1);
  const Qz = new Float64Array(NP), Qy = new Float64Array(NP);      // (and the moment that goes in there as such)
  let np = 0; const pt = (x: number, a: number, b: number, c: number, s: number, sy = 0, sz = 0) => { if (np < NP) { X[np] = x; Px[np] = a; Py[np] = b; Pz[np] = c; Qz[np] = Qy[np] = 0; SPy[np] = sy; SPz[np] = sz; Ps[np++] = s; } };
  // What a member rests on and hangs from, when there is more than two of it. The assembly is worked out with every part stiff in itself, which shares a load out over all the fixings of a
  // long rail in a straight line, near or far. A slender one bends between them, and the nearest take the most: a beam on springs, each fixing one, loaded with everything there is.
  // What the fixings carry is set right in place. Two unknowns a station (how far, how steep), a band matrix four wide.
  const SPy = new Float64Array(NP), SPz = new Float64Array(NP), KB = new Float64Array(8 * (NS + 1)), fB = new Float64Array(2 * (NS + 1));
  function onSprings(P: Float64Array, S: Float64Array, L: number, EI: number, xs: ArrayLike<number>) {
    const n = NS + 1, N = 2 * n, h = L / NS; let lo = Infinity, hi = -Infinity, most = 0; for (let i = 0; i < np; i++) if (S[i] > 0) { lo = Math.min(lo, X[i]); hi = Math.max(hi, X[i]); most = Math.max(most, S[i]); }
    if (!(hi - lo > 0.3 * L) || most * (hi - lo) ** 3 < 20 * EI) return;                        // held in one place, or too stiff to notice
    KB.fill(0); fB.fill(0); let F = 0, M = 0; const a = EI / (h * h * h), K = (i: number, j: number, v: number) => { KB[4 * i + (i - j)] += v; };      // (row i, column j <= i)
    for (let e = 0; e < NS; e++) { const i = 2 * e; K(i, i, 12 * a); K(i + 1, i, 6 * h * a); K(i + 1, i + 1, 4 * h * h * a); K(i + 2, i, -12 * a); K(i + 2, i + 1, -6 * h * a); K(i + 2, i + 2, 12 * a); K(i + 3, i, 6 * h * a); K(i + 3, i + 1, 2 * h * h * a); K(i + 3, i + 2, -6 * h * a); K(i + 3, i + 3, 4 * h * h * a); }
    for (let i = 0; i < np; i++) { const f = (X[i] + L / 2) / h, k = clamp(Math.floor(f), 0, NS - 1), r = clamp(f - k, 0, 1); fB[2 * k] += P[i] * (1 - r); fB[2 * k + 2] += P[i] * r; F += P[i]; M += P[i] * X[i]; const s = S[i]; if (s > 0) { K(2 * k, 2 * k, s * (1 - r) * (1 - r)); K(2 * k + 2, 2 * k, s * r * (1 - r)); K(2 * k + 2, 2 * k + 2, s * r * r); } }
    let J = 0; for (let k = 0; k < n; k++) J += (k === 0 || k === NS ? h / 2 : h) * xs[k] * xs[k]; for (let k = 0; k < n; k++) fB[2 * k] -= (k === 0 || k === NS ? h / 2 : h) * (F / L + M / J * xs[k]);      // its weight and what it takes to move it
    for (let j = 0; j < N; j++) {                                                                  // Cholesky
      let d = KB[4 * j]; for (let k = Math.max(0, j - 3); k < j; k++) d -= KB[4 * j + j - k] ** 2; if (!(d > 0)) return; d = Math.sqrt(d); KB[4 * j] = d;
      for (let i = j + 1; i <= Math.min(N - 1, j + 3); i++) { let v = KB[4 * i + i - j]; for (let k = Math.max(0, i - 3); k < j; k++) v -= KB[4 * i + i - k] * KB[4 * j + j - k]; KB[4 * i + i - j] = v / d; }
    }
    for (let i = 0; i < N; i++) { let v = fB[i]; for (let k = Math.max(0, i - 3); k < i; k++) v -= KB[4 * i + i - k] * fB[k]; fB[i] = v / KB[4 * i]; }
    for (let i = N - 1; i >= 0; i--) { let v = fB[i]; for (let k = i + 1; k <= Math.min(N - 1, i + 3); k++) v -= KB[4 * k + k - i] * fB[k]; fB[i] = v / KB[4 * i]; }
    for (let i = 0; i < np; i++) if (S[i] > 0) { const f = (X[i] + L / 2) / h, k = clamp(Math.floor(f), 0, NS - 1), r = clamp(f - k, 0, 1); P[i] -= S[i] * (fB[2 * k] * (1 - r) + fB[2 * k + 2] * r); }
  }
  // How sharply a hinge can fold before it tears. The outer fibre reaches its elongation at break over a hinge about as long as the
  // section is deep, which is a rotation of about four times that strain (0.8 rad for mild steel, 0.4 for aluminium): a tube or an I-section
  // cracks there. A solid bar or a sheet spreads the bend over several thicknesses and can be folded nearly flat, as in the bend test.
  const foldLimit = (o: Member) => (o.sec.A > 3 * o.sec.box[2] * o.sec.box[3] ? 12 : 4) * (o.mat.elong ?? 0.15) / (o.L / NS);
  const Yp = new Float64Array(NP), Zp = new Float64Array(NP), Xp = new Float64Array(NP), dev = new Float64Array(NS + 1), dew = new Float64Array(NS + 1), back = new Uint8Array(NS + 1);
  // A thin sheet screwed down flat along something stiffer cannot bend by itself there: it takes the shape of what is under it. Which stations lie on something, and how that curves.
  const bedded = new Uint8Array(NS + 1), bed = new Float64Array(NS + 1);
  // the point forces in order along the member (equal ones stay as they came)
  const order = new Int32Array(NP); function inLine(m: number): Int32Array { for (let i = 0; i < m; i++) { const x = X[i]; let j = i - 1; while (j >= 0 && X[order[j]] > x) { order[j + 1] = order[j]; j--; } order[j + 1] = i; } return order; }
  const outlines = new WeakMap<object, [Float64Array, Float64Array]>(), outlineOf = (h: readonly (readonly number[])[]) => { let o = outlines.get(h); if (!o) outlines.set(h, (o = [Float64Array.from(h, (p) => p[0]), Float64Array.from(h, (p) => p[1])])); return o; };
  function solveMember(obj: Member, alpha: number, dt: number) {
    const { L, xs, sec, mat } = obj, t = obj.wp, q = obj.wr, ex = qrot(q, [1, 0, 0]), ey = qrot(q, [0, 1, 0]), ez = qrot(q, [0, 0, 1]), n = NS + 1, dx = L / NS, U = obj.u, V = obj.v, W3 = obj.w;      // (what is asked for at every station is looked up once: this runs for every part in every step)
    let load = 0; np = 0;
    for (const c of obj.cs) { const r = sub(c.p, t); pt(near(obj, dot(r, ex), dot(r, ey), dot(r, ez)), dot(c.f, ex), dot(c.f, ey), dot(c.f, ez), c.other); load += c.F; }
    let side = 0; for (let i = 0; i < np; i++) side += hyp2(Py[i], Pz[i]);      // what lies on it and what it lies on, but not what is fixed to it: that is held by the assembly
    if (obj.held) { const w = obj.mass * G; pt(obj.grabX, w * ex[1], w * ey[1], w * ez[1], -9); }   // the hand carrying it
    // fixings: each passes a force and a moment into the member where it is fixed. Where the two overlap along the member the moment goes in as a pair of forces
    // at the two ends of that, the way a beam built into a wall levers against the near and far edges of its pocket. Where they meet end on (a wall panel on its
    // footing) it goes in as such: one edge of the end presses, the other pulls. A patch with something of both shares it by the squares of the two lengths.
    let runLo = Infinity, runHi = -Infinity, springs = 0; const thin = obj.half[1] < 0.02, slim = obj.links.length > 2 && L > 12 * Math.max(obj.half[1], obj.half[2] * 0.5); if (thin) { bedded.fill(0); bed.fill(0); }
    for (const l of obj.links) {
      const sg = l.a === obj ? 1 : -1, P = linkPoint(l), r = sub(P, t), lap = lapAlong(obj, l), d = clamp(lap[1], 0.06, L / 2), pz = slim ? 1 : lap[1] * lap[1] / Math.max(lap[1] * lap[1] + lap[2] * lap[2], 1e-9), py = slim ? 1 : lap[1] * lap[1] / Math.max(lap[1] * lap[1] + lap[3] * lap[3], 1e-9), x = clamp(lap[0], -L / 2 + d / 2, L / 2 - d / 2), F: Vec3 = [sg * l.Fi[0], sg * l.Fi[1], sg * l.Fi[2]];
      runLo = Math.min(runLo, x - d / 2); runHi = Math.max(runHi, x + d / 2);
      if (thin && l.b && lap[1] > 0.3) {
        const m = l.a === obj ? l.b : l.a; if (Math.abs(dot(qrot(l.a.wr, l.na), ey)) > 0.9 && m.half[1] > 1.5 * obj.half[1]) {
          const along = isMember(m) && Math.abs(dot(qrot(m.wr, [1, 0, 0]), ex)) > 0.9 ? m : null, up = along ? Math.sign(dot(qrot(m.wr, [0, 1, 0]), ey)) * (Math.abs(dot(qrot(m.wr, [0, 1, 0]), ey)) > 0.9 ? 1 : 0) : 0;
          for (let k = Math.max(0, Math.ceil((lap[0] - lap[1] / 2 + L / 2) / dx - 0.3)); k <= NS && xs[k] <= lap[0] + lap[1] / 2 + 0.3 * dx; k++) { bedded[k] = 1; if (along && up) { const k2 = Math.round((dot(sub(add(t, scale(ex, xs[k])), m.wp), qrot(m.wr, [1, 0, 0])) / along.L + 0.5) * NS); if (k2 >= 0 && k2 <= NS) bed[k] = up * along.kz[k2]; } }
        }
      }
      const fk = (x + L / 2) / dx, k0 = clamp(Math.floor(fk), 0, NS - 1), fr = fk - k0, cx = x + U[k0] + (U[k0 + 1] - U[k0]) * fr, cy = V[k0] + (V[k0 + 1] - V[k0]) * fr, cz = W3[k0] + (W3[k0 + 1] - W3[k0]) * fr;
      const m = cross([r[0] - cx * ex[0] - cy * ey[0] - cz * ez[0], r[1] - cx * ex[1] - cy * ey[1] - cz * ez[1], r[2] - cx * ex[2] - cy * ey[2] - cz * ez[2]], F), M: Vec3 = [sg * l.Mi[0] + m[0], sg * l.Mi[1] + m[1], sg * l.Mi[2] + m[2]], mz = pz * dot(M, ez) / d, my = py * dot(M, ey) / d;
      // (the force itself is spread over the length they share too: a wall standing on a slab is held all along its foot;
      // and so is the moment, pressing harder towards one end and pulling harder towards the other)
      const a = dot(F, ex), b = dot(F, ey), c = dot(F, ez); load += len(F);
      const j = l.j, ny = j ? dot(qrot(l.a.wr, l.na), ey) ** 2 : 0, nz = j ? dot(qrot(l.a.wr, l.na), ez) ** 2 : 0, sy = j ? j.kn * ny + j.ks * (1 - ny) : 0, sz = j ? j.kn * nz + j.ks * (1 - nz) : 0; if (j) springs++;
      if (d > 3 * dx) for (const k of [-0.4, -0.2, 0, 0.2, 0.4]) pt(x + k * d, a * 0.2, b * 0.2 + mz * k / 0.4, c * 0.2 - my * k / 0.4, -9, sy * 0.2, sz * 0.2);
      else { pt(x, a, b, c, -9, sy, sz); pt(x + d / 2, 0, mz, -my, -9); pt(x - d / 2, 0, -mz, my, -9); }
      if (!slim) { pt(x, 0, 0, 0, -9); Qz[np - 1] = (1 - pz) * dot(M, ez); Qy[np - 1] = (py - 1) * dot(M, ey); }
    }
    if (slim && springs > 2 && !obj.held) { onSprings(Py, SPy, L, mat.E * obj.k.e * sec.Izz, xs); onSprings(Pz, SPz, L, mat.E * obj.k.e * sec.Iyy, xs); }
    // where on the bent member each of them acts: a load that stands to one side of the line of thrust bends it further
    const ft = mat.strength * obj.k.s, fc = (mat.comp ?? mat.strength) * obj.k.s, fv = mat.shear * obj.k.s, Pcr = obj.Pcr * obj.k.e, E = mat.E * obj.k.e;
    const bow = obj.axial < -0.02 * Pcr ? L / 750 : 0;     // nothing is quite straight: a strut starts out a fraction of a per cent off true, towards its weak side
    for (let k = 0; k < n; k++) { const e = bow * Math.sin(Math.PI * k / NS); dev[k] = V[k] - e * sec.bd[0]; dew[k] = W3[k] - e * sec.bd[1]; }
    let Fx = 0, Fy = 0, Fz = 0, My1 = 0, Mz1 = 0;
    for (let i = 0; i < np; i++) {
      const f = (X[i] + L / 2) / dx, k = clamp(Math.floor(f), 0, NS - 1), r = clamp(f - k, 0, 1); Xp[i] = X[i] + U[k] + (U[k + 1] - U[k]) * r; Yp[i] = dev[k] + (dev[k + 1] - dev[k]) * r; Zp[i] = dew[k] + (dew[k + 1] - dew[k]) * r;
      Fx += Px[i]; Fy += Py[i]; Fz += Pz[i]; Mz1 += Py[i] * Xp[i] - Px[i] * Yp[i] + Qz[i]; My1 += Pz[i] * Xp[i] - Px[i] * Zp[i] + Qy[i];
    }
    // weight + inertia as station loads that exactly balance the other forces on a rigid bar (d'Alembert)
    let Sz = 0, Sy = 0; for (let k = 0; k < n; k++) { const wk = k === 0 || k === NS ? dx / 2 : dx, x = xs[k] + U[k]; Sz += wk * (x * x + dev[k] * dev[k]); Sy += wk * (x * x + dew[k] * dew[k]); }
    const az = -Mz1 / Sz, ay = -My1 / Sy;
    for (let k = 0; k < n; k++) { const wk = k === 0 || k === NS ? dx / 2 : dx, x = xs[k] + U[k]; Wx[k] = wk * (-Fx / L - az * dev[k] - ay * dew[k]); Wy[k] = wk * (-Fy / L + az * x); Wz[k] = wk * (-Fz / L + ay * x); }
    // A flat support touching the member over a length carries whatever sits directly above it straight through
    // (bearing, no bending). Rigid-body contact forces alone cannot tell where along that length the reaction acts.
    const chained = obj.shapes.length > obj.feel.length, half = L / obj.shapes.length * obj.feel.length / 2, real = np; let bodies: number[] = []; for (let i = 0; i < real; i++) if (Ps[i] > -3 && !bodies.includes(Ps[i])) bodies.push(Ps[i]); if (bodies.length > 24) bodies = bodies.slice(0, 24);
    for (const src of bodies) for (const [P, W] of [[Py, Wy], [Pz, Wz]] as const) {
      let net = 0, lo = Infinity, hi = -Infinity; for (let i = 0; i < real; i++) if (Ps[i] === src) { net += P[i]; lo = Math.min(lo, X[i]); hi = Math.max(hi, X[i]); }
      if (Math.abs(net) < 1) continue; const sg = Math.sign(net);
      // which stretches lie on it: for a stiff member all there is between the outermost points of contact, for one that bends those known to be touching
      if (chained) {
        back.fill(0); for (let i = 0; i < real; i++) if (Ps[i] === src) back[clamp(Math.round((X[i] + L / 2) / dx), 0, NS)] = 1;
        if (sg * (P === Py ? ey : ez)[1] > 0.5) for (const sh of obj.shapes) for (const e of [0, 1]) if (sh.seg!.on[e] === src) { const x0 = sh.seg!.x + (e - 1) * half, x1 = x0 + half; for (let k = Math.ceil((x0 + L / 2) / dx - 0.01); k <= Math.floor((x1 + L / 2) / dx + 0.01); k++) if (k >= 0 && k < n) { back[k] = 1; lo = Math.min(lo, xs[k]); hi = Math.max(hi, xs[k]); } }
      } else for (let k = 0; k < n; k++) back[k] = xs[k] >= lo && xs[k] <= hi ? 1 : 0;
      if (hi - lo < 0.02) continue;
      const held = (x: number) => (chained ? back[clamp(Math.round((x + L / 2) / dx), 0, NS)] === 1 : x >= lo && x <= hi);
      let Rr = 0, D = 0, M0 = 0, Md = 0;
      for (let i = 0; i < real; i++) if (Ps[i] === src) { if (sg * P[i] > 0) { Rr += sg * P[i]; M0 += P[i] * X[i]; } } else if (sg * P[i] < 0 && held(X[i])) { D += -sg * P[i]; Md += -sg * P[i] * X[i]; }
      for (let k = 0; k < n; k++) if (sg * W[k] < 0 && back[k]) { D += -sg * W[k]; Md += -sg * W[k] * xs[k]; }
      const T = Math.min(Rr, D); if (!(T > 0)) continue;
      const kr = 1 - T / Rr, kd = 1 - T / D; for (let i = 0; i < real; i++) if (Ps[i] === src) { if (sg * P[i] > 0) P[i] *= kr; } else if (sg * P[i] < 0 && held(X[i])) P[i] *= kd;
      for (let k = 0; k < n; k++) if (sg * W[k] < 0 && back[k]) W[k] *= kd;
      const couple = (T / Rr * M0 - sg * T / D * Md) / (hi - lo);       // keeps the moment balance: edge reactions
      if (P === Py) { pt(lo, 0, -couple, 0, src); pt(hi, 0, couple, 0, src); } else { pt(lo, 0, 0, -couple, src); pt(hi, 0, 0, couple, src); }
    }
    for (let i = real; i < np; i++) { const f = (X[i] + L / 2) / dx, k = clamp(Math.floor(f), 0, NS - 1), r = clamp(f - k, 0, 1); Xp[i] = X[i] + U[k] + (U[k + 1] - U[k]) * r; Yp[i] = dev[k]; Zp[i] = dew[k]; }
    const turn = inLine(np);      // in order along the member

    const kmax = foldLimit(obj); let tearK = -1;
    const Mpz = (mat.hingeAtLimit ? sec.Sz : sec.Zz) * ft, Mpy = (mat.hingeAtLimit ? sec.Sy : sec.Zy) * ft, Np = sec.A * ft;
    const D = sec.Izz * sec.Iyy - sec.Iyz * sec.Iyz, ED = E * D, hull = sec.hull, settled = !obj.held && sim.time - obj.released > 0.15 && sim.time - obj.born > 0.15;
    let maxU = 0, maxK = 0, mode: Mode = 'bending', sig = 0, cap = ft, ten = 0, tenK = 0, tenY = 0, tenZ = 0, nsum = 0, blow = 0, blowK = NS >> 1, still = 0, off = 0, spring = 0;
    // a run fixed on brackets (a gutter on its fascia) spans from bracket to bracket, not from one end of the run to the other: while it
    // is still fixed, its bending is that of the short span, which is less by the square of the ratio
    const clips = MEMBERS[obj.kind].clips ?? 0, run = clips > 0 && runHi > runLo ? Math.min(1, (clips / Math.max(clips, runHi - runLo)) ** 2) : 1;
    // What it carries has to swing with it, so a loaded plank dips slowly and an empty one quivers.
    obj.rides += alpha * (Math.max(0, side / (2 * obj.mass * G) - 0.5) * 2 - obj.rides);
    // Spanning, it rings a little; lying on something along its length it does not ring at all.
    let lies = 0; if (chained) { let a = Infinity, b = -Infinity; for (const sh of obj.shapes) for (const e of sh.seg!.on) if (e !== -9) { a = Math.min(a, sh.seg!.x); b = Math.max(b, sh.seg!.x); lies++; } lies = lies > 1.2 * obj.shapes.length || (lies && b - a > 0.6 * L) ? 1 : 0; }
    const heft = 1 + obj.rides + 2 * Math.abs(obj.axial) / (obj.mass * G) * (4.93 * obj.defl / L) ** 2, wz = obj.om[0] ** 2 * obj.k.e / heft, wy = obj.om[1] ** 2 * obj.k.e / heft, damp = lies ? 2.2 : 0.5, cz = damp * Math.sqrt(wz), cy = damp * Math.sqrt(wy), top = mat.ductile ? Infinity : 1.3;
    // A blow lasts a step or two and is far more than what rests there: it can break the member (below), but its shape follows what bears on it.
    const cut = Math.min(1, 4 * (obj.load + obj.mass * G) / Math.max(load, 1)), chord = hyp3(L + U[NS] - U[0], V[NS] - V[0], W3[NS] - W3[0]);
    const { kvz: KVZ, kvy: KVY, kpz: KPZ, kpy: KPY, kz: KZ, ky: KY, Mz: MZ, My: MY, Vy: VY, Vz: VZ, N: NN, util: UT, a: AA, b: BB } = obj, { Izz, Iyy, Iyz, Sz: SZ, Sy: SY, Avy: AVY, Avz: AVZ, A: AS } = sec, ductile = mat.ductile, [HY, HZ] = outlineOf(hull), nh = HY.length;
    let i = 0, sx = 0, sy0 = 0, sz0 = 0, my0 = 0, mz0 = 0;                 // everything to the left of the station: forces, and their moments about the member's middle
    for (let k = 0; k < n; k++) {
      const x = xs[k];
      for (; i < np && X[turn[i]] < x; i++) { const p = turn[i]; sx += Px[p]; sy0 += Py[p]; sz0 += Pz[p]; mz0 += Py[p] * Xp[p] - Px[p] * Yp[p] + Qz[p]; my0 += Pz[p] * Xp[p] - Px[p] * Zp[p] + Qy[p]; }
      if (k) { const j = k - 1, xj = xs[j] + U[j]; sx += Wx[j]; sy0 += Wy[j]; sz0 += Wz[j]; mz0 += Wy[j] * xj - Wx[j] * dev[j]; my0 += Wz[j] * xj - Wx[j] * dew[j]; }
      const xk = x + U[k], th = hyp2(AA[k], BB[k]), sn = th > 1e-4 ? Math.sin(th) / th : 1, tx = Math.cos(th), ty = sn * AA[k], tz = sn * BB[k];
      const mz = thin && bedded[k] ? bed[k] * E * Izz : (sy0 * xk - mz0 - sx * dev[k]) * run, my = (sz0 * xk - my0 - sx * dew[k]) * run, ax = -(sx * tx + sy0 * ty + sz0 * tz), qy = sy0 + ax * ty, qz = sz0 + ax * tz;
      { const m = Math.abs(mz) / SZ + Math.abs(my) / SY, s = ax / AS, b = Math.max((m + s) / ft, (m - s) / fc, Math.max(Math.abs(qy) / AVY, Math.abs(qz) / AVZ) / fv); if (b > blow) { blow = b; blowK = k; } spring += (mz * mz / Izz + my * my / Iyy) * (k === 0 || k === NS ? 0.5 : 1); }     // this instant, unsmoothed
      MZ[k] += alpha * (mz - MZ[k]); MY[k] += alpha * (my - MY[k]); NN[k] += alpha * (ax - NN[k]); VY[k] += alpha * (qy - VY[k]); VZ[k] += alpha * (qz - VZ[k]);
      const Mz = MZ[k], My = MY[k], sa = NN[k] / AS; nsum += NN[k];
      // fibre stress is linear over the section, so its extremes are at corners of the convex outline
      const ky = (Mz * Iyy - My * Iyz) / D, kz = (My * Izz - Mz * Iyz) / D; let st = -Infinity, sc = Infinity, py = 0, pz = 0;
      for (let h = 0; h < nh; h++) { const s = sa - ky * HY[h] - kz * HZ[h]; if (s > st) { st = s; py = HY[h]; pz = HZ[h]; } if (s < sc) sc = s; }
      const ut = st / ft, uc = -sc / fc, ub = Math.max(ut, uc), us = Math.max(Math.abs(VY[k]) / AVY, Math.abs(VZ[k]) / AVZ) / fv, u = Math.max(ub, us); UT[k] = u;
      if (u > maxU) { maxU = u; maxK = k; if (us > ub) { mode = 'shear'; sig = us * fv; cap = fv; } else if (uc > ut * 1.02) { mode = 'compression'; sig = -sc; cap = fc; } else { mode = 'bending'; sig = st; cap = ft; } }
      if (st > ten) { ten = st; tenK = k; const bend = st - sa > 0.02 * st; tenY = bend ? py : 0; tenZ = bend ? pz : 0; }
      // The curvature this moment asks for, and how quickly the member and what it carries get there.
      const lim = Math.min(1, top / Math.max(1e-9, Math.abs(mz) / (SZ * ft) + Math.abs(my) / (SY * ft))) * cut * run, wantZ = (mz * Iyy - my * Iyz) / ED * lim, wantY = (my * Izz - mz * Iyz) / ED * lim;
      let elz = KZ[k] - KPZ[k], ely = KY[k] - KPY[k], fast = 1;
      // a section that has yielded pushes back with its plastic moment and no more: whatever the load asks beyond that goes into folding it
      // there, and with all the bending in one place it folds the faster for it
      if (ductile && settled) { const iz = E * (Izz * elz + Iyz * ely), iy = E * (Iyy * ely + Iyz * elz), r = Math.abs(iz) / Mpz + Math.abs(iy) / Mpy + Math.abs(ax) / Np; if (r > 0.99) fast = 8; }
      const vz = (KVZ[k] + dt * wz * fast * (wantZ - elz)) / (1 + dt * cz + dt * dt * wz), vy = (KVY[k] + dt * wy * fast * (wantY - ely)) / (1 + dt * cy + dt * dt * wy);
      KVZ[k] = vz; KVY[k] = vy; KZ[k] += dt * vz; KY[k] += dt * vy; still = Math.max(still, Math.abs(vz), Math.abs(vy)); if (!ductile || fast === 1) off = Math.max(off, Math.abs(wantZ - elz), Math.abs(wantY - ely));
      if (ductile && settled) {
        elz = KZ[k] - KPZ[k]; ely = KY[k] - KPY[k]; const hard = 1 + 0.4 * Math.min(1, hyp2(KPZ[k], KPY[k]) / kmax);      // it hardens as it stretches
        const iz = E * (Izz * elz + Iyz * ely), iy = E * (Iyy * ely + Iyz * elz), rb = Math.abs(iz) / Mpz + Math.abs(iy) / Mpy, most = Math.max(0.1, 1 - Math.abs(ax) / Np) * hard;
        if (rb > most) { const f = 1 - most / rb; KPZ[k] += elz * f; KPY[k] += ely * f; const kp = hyp2(KPZ[k], KPY[k]); if (kp > kmax) { KPZ[k] *= kmax / kp; KPY[k] *= kmax / kp; } if (kp >= 0.98 * kmax && k > 0 && k < NS) tearK = k; }
        // the stress stops where the metal gives
        if (UT[k] > 1.15) UT[k] = 1.15;
      }
    }
    // Buckling: a pin-ended strut gives way sideways at its Euler load, however strong the material is.
    obj.axial = (nsum - obj.N[0] - obj.N[NS]) / (n - 2);
    const ubk = obj.axial < 0 ? -obj.axial / Pcr : 0, mid = NS >> 1; obj.overT = ubk >= 1 && settled ? obj.overT + dt : 0;
    if (ubk > maxU || (ubk >= 1 && mode !== 'shear')) { maxU = Math.max(maxU, ubk); maxK = mode === 'shear' || maxU === ubk ? mid : maxK; mode = 'buckling'; sig = -obj.axial / sec.A; cap = Pcr / sec.A; }
    if (ubk > 0.02) for (let k = 0; k < n; k++) if (obj.util[k] < ubk) obj.util[k] = ubk;
    if (mat.ductile && obj.overT > BUCKLE_HOLD && !obj.buckled) { obj.buckled = obj.yielded = true; events.push({ type: 'buckle', point: memberPoint(obj, mid), label: obj.label, force: -obj.axial, Pcr: obj.Pcr, part: obj }); note('bent', obj, memberPoint(obj, mid), { how: 'buckled', force: -obj.axial, cap: obj.Pcr }); }
    obj.blow = blow; obj.blowK = clamp(blowK, 1, NS - 1); obj.tearK = tearK; obj.spring = spring * dx / (2 * E);
    // Nothing carries more than it can: a ductile section tops out at its plastic capacity plus a little strain hardening, and the
    // rest of the demand goes into folding it. A brittle one over its strength is already breaking, so the figure stops at U_MAX.
    const most = mat.ductile ? 1.15 : U_MAX; if (maxU > most) { sig *= most / maxU; maxU = most; } for (let k = 0; k < n; k++) if (obj.util[k] > most) obj.util[k] = most;
    obj.maxUtil = maxU; obj.maxK = maxK; obj.mode = mode; obj.sigma = sig; obj.cap = cap; obj.tension = ten; obj.tensionK = tenK; obj.tensionAt = [tenY, tenZ]; obj.load += alpha * (load - obj.load);

    // what stays when the load is gone
    if (mat.ductile && settled) {
      let any = 0; for (let k = 0; k < n; k++) any = Math.max(any, Math.abs(obj.kpz[k]), Math.abs(obj.kpy[k]));
      if (any > 1e-5) { bend(obj, obj.kpz, obj.kpy); const was = obj.set; obj.set = sagOf(obj); if (!obj.yielded && obj.set > 0.002 && was <= 0.002) { obj.yielded = true; events.push({ type: 'yield', point: memberPoint(obj, maxK), label: obj.label, mat, part: obj }); note('bent', obj, memberPoint(obj, maxK), { how: 'yielded', force: obj.sigma, cap: obj.cap }); } }
    }
    bend(obj);
    // pressed at its ends, it can straighten no faster than it can lift what presses on it
    if (obj.axial < -obj.mass * G) {
      const now = hyp3(L + obj.u[NS] - obj.u[0], obj.v[NS] - obj.v[0], obj.w[NS] - obj.w[0]) - chord, lim = 0.3 * dt;
      if (now > lim) { const f = 1 - lim / now; for (let k = 0; k < n; k++) { obj.kz[k] -= dt * obj.kvz[k] * f; obj.ky[k] -= dt * obj.kvy[k] * f; obj.kvz[k] *= 1 - f; obj.kvy[k] *= 1 - f; } bend(obj); }
    }
    obj.defl = sagOf(obj);
    obj.steady = still * L * L / 10 < 0.0008 && off * L * L / 10 < 0.0004 && obj.maxUtil < 0.9 && Math.abs(blow - obj.maxUtil) < 0.004 + 0.02 * obj.maxUtil; if (!obj.steady && (still * L * L / 10 > 0.004 || off * L * L / 10 > 0.002) && obj.cl.still > 0) obj.cl.still = 0;             // still swinging, or not yet where its load wants it: not at rest
    follow(obj, dt, settled);
  }
  // the collision shape follows the bent shape, so loads sit in the sag
  function follow(obj: Member, dt: number, settled: boolean) {
    const { L, xs } = obj, dx = L / NS, step2 = L / obj.shapes.length * obj.feel.length;
    // Stiff no longer: from here on its shape follows the bend. With hundreds of things in motion that is done with as few links as will come within 3 mm of it.
    const most = clamp(Math.round(L / 0.25), 3, 12), few = grade >= 3, now = obj.shapes.length / obj.feel.length, want = few ? rough(obj) : most;
    if (settled && L > 0.6 && (now === 1 ? obj.defl > (few ? 0.012 : 0.004) : few && (beat + obj.id) % 16 === 0 && (want > 1.3 * now || now > 1.6 * want + 1))) { unlay(obj); chain(obj, want); lay(obj); }
    if (obj.shapes.length === obj.feel.length || !settled) return; let stopped = 0;
    for (const sh of obj.shapes) {
      const s = sh.seg!, fk = (s.x + L / 2) / dx, k = clamp(Math.floor(fk), 0, NS - 1), r = fk - k, mix = (f: Float32Array) => f[k] + (f[k + 1] - f[k]) * r;
      const p: Vec3 = [s.x + mix(obj.u), mix(obj.v), mix(obj.w)], a = mix(obj.a), b = mix(obj.b); let d: Vec3 = [p[0] - s.p[0], p[1] - s.p[1], p[2] - s.p[2]], far = len(d), da = a - s.a, db = b - s.b;
      // only once the shape has really changed: nudging colliders for every flicker in the forces would itself shake the parts resting on them
      const look = () => { const c = sh.c!.translation(), q2 = sh.c!.rotation(), ax = qrot(qmul(q2, qinv(s.q0)), [1, 0, 0]), h = sh.feel, down = Math.abs(qrot(q2, [h[0], 0, 0])[1]) + Math.abs(qrot(q2, [0, h[1], 0])[1]) + Math.abs(qrot(q2, [0, 0, h[2]])[1]); for (const e of [0, 1]) { const g = (e - 0.5) * 0.92 * step2, r = world.castRay(new R.Ray({ x: c.x + ax[0] * g, y: c.y + ax[1] * g, z: c.z + ax[2] * g }, { x: 0, y: -1, z: 0 }), down + 2e-3, true, undefined, undefined, undefined, undefined, (o2) => owner.get(o2.handle)?.cl !== obj.cl); s.on[e] = r ? under(r.collider) : -9; } };
      const under = (c: RAPIER.Collider) => owner.get(c.handle)?.id ?? -2, cast = (dir: Vec3, go: number) => {
        const from = sh.c!.translation(), q2 = sh.c!.rotation(), behind = new Set<number>(); for (let n = 0; n < 6; n++) {
          const hit = world.castShape(from, q2, xyz(dir), sh.c!.shape, 0, go, true, undefined, undefined, undefined, undefined, (o2) => !behind.has(o2.handle) && owner.get(o2.handle)?.cl !== obj.cl); if (!hit || hit.time_of_impact > 1e-6) return hit;
          // it touches this already, and what lies on it does not stand in its way as it goes down
          const c = hit.collider.projectPoint(from, false)?.point; if (!c || (c.x - from.x) * dir[0] + (c.y - from.y) * dir[1] + (c.z - from.z) * dir[2] > 0) return hit; behind.add(hit.collider.handle);
        } return null;
      };
      if (far < 1e-3 && Math.abs(da) + Math.abs(db) < 2e-3) {
        if (++s.look % 30 === 0) look();                     // is it lying on something here?
        continue;
      }
      let f = Math.min(1, FOLLOW * dt / Math.max(far, 1e-9));
      // It does not drop away from under its load: the two go down together, slower than free fall.
      const sinks = -(qrot(obj.wr, d)[1]) / (far || 1); if (sinks > 0.3) { f = Math.min(f, (s.fall + 0.5 * G * dt) * dt / Math.max(far * sinks, 1e-9)); s.fall = f * far * sinks / dt; } else s.fall = 0;
      // and never down into what the member is lying on: a sheet flat on the floor is held all along its length, whatever
      // the handful of contact points says, so it cannot sag
      const dir = qrot(obj.wr, [d[0] / (far || 1), d[1] / (far || 1), d[2] / (far || 1)]), go = far * f;
      if (go > 1e-5 && dir[1] < -0.5) {
        const hit = cast(dir, go + 5e-4); if (hit) look(); else s.on = [-9, -9];
        if (hit) { const h = Math.max(0, hit.time_of_impact - 5e-4) / go; if (h < 0.05) { stopped++; continue; } f *= h; }
      } else if (dir[1] > 0.5 && go > 1e-4) s.on = [-9, -9];
      // pushing against something that bears on it there, it can only move as fast as it can shift that
      if (go > 0.4 * dt) { const h = L / obj.shapes.length * obj.feel.length; for (const c of obj.cs) if (dot(dir, c.f) < -0.3 * c.F && Math.abs(dot(sub(c.p, obj.wp), qrot(obj.wr, [1, 0, 0])) - s.p[0]) < h) { f = Math.min(f, 0.4 * dt / far); break; } }
      d = [d[0] * f, d[1] * f, d[2] * f]; s.p = add(s.p, d); s.a += da * f; s.b += db * f; const turn = turnAt(s.a, s.b);
      sh.p = add(s.p, qrot(turn, [0, s.y0, s.z0])); sh.q = qmul(turn, s.q0); const [pp, qq] = at(obj, sh); sh.c!.setTranslationWrtParent(xyz(pp)); sh.c!.setRotationWrtParent(qq);
    }
    if (stopped) for (let k = 0; k <= NS; k++) { if (obj.kz[k] * obj.kvz[k] > 0) obj.kvz[k] *= 0.5; if (obj.ky[k] * obj.kvy[k] > 0) obj.kvy[k] *= 0.5; }       // where it slaps down on something it stops: it does not ring on
  }
  // A bent member as plain data, and one that has just been put there bent like that: it lies in the sag it had, and what is on it does not have to sink into it all over again.
  function bowOf(o: Part): Bow | undefined {
    if (!isMember(o)) return undefined; const some = (f: Float32Array) => f.some((x) => x !== 0), stays = some(o.kpz) || some(o.kpy), l = (f: Float32Array) => Array.from(f, (x) => +x.toPrecision(5)); if (!stays && o.defl < 1e-3) return undefined;
    return { z: l(o.kz), y: l(o.ky), ...(stays ? { pz: l(o.kpz), py: l(o.kpy) } : {}), on: [Math.round(o.load), +o.rides.toFixed(3)] };
  }
  function bow(o: Part, b: Bow) {
    if (!isMember(o) || b.z.length !== NS + 1 || b.y.length !== NS + 1) return; o.kz.set(b.z); o.ky.set(b.y); [o.load, o.rides] = b.on; if (b.pz?.length === NS + 1 && b.py?.length === NS + 1) { o.kpz.set(b.pz); o.kpy.set(b.py); bend(o, o.kpz, o.kpy); o.set = sagOf(o); o.yielded = o.set > 0.002; } bend(o); o.defl = sagOf(o);
    if (o.shapes.length === o.feel.length) { if (o.L <= 0.6 || o.defl <= 0.004) return; unlay(o); chain(o, clamp(Math.round(o.L / 0.25), 3, 12)); lay(o); }
    for (const sh of o.shapes) { const s = sh.seg!, f = (s.x + o.L / 2) / o.L * NS, k = clamp(Math.floor(f), 0, NS - 1), mix = (a: Float32Array) => a[k] + (a[k + 1] - a[k]) * (f - k); s.p = [s.x + mix(o.u), mix(o.v), mix(o.w)]; s.a = mix(o.a); s.b = mix(o.b); const turn = turnAt(s.a, s.b); sh.p = add(s.p, qrot(turn, [0, s.y0, s.z0])); sh.q = qmul(turn, s.q0); } shift(o);
  }
  // world position of station k on the bent member; (y, z) picks a point of the cross-section
  const memberPoint = (o: Member, k: number, y = 0, z = 0): Vec3 => add(o.wp, qrot(o.wr, add([o.xs[k] + o.u[k], o.v[k], o.w[k]], y || z ? qrot(turnAt(o.a[k], o.b[k]), [0, y, z]) : [0, 0, 0])));
  // stress in one fibre of the cross-section at station k (tension positive), Pa
  function fibreStress(obj: Member, k: number, y: number, z: number) {
    const s = obj.sec, D = s.Izz * s.Iyy - s.Iyz * s.Iyz, Mz = obj.Mz[k], My = obj.My[k];
    return obj.N[k] / s.A - ((Mz * s.Iyy - My * s.Iyz) * y + (My * s.Izz - Mz * s.Iyz) * z) / D;
  }

  // ================= breaking =================
  // What the fixings of a part that has broken become: every screw stays in the piece it went into.
  interface Kept { other: Part | null; P: Vec3; n: Vec3; t: Vec3; len: number; wide: number; count: number; from: boolean; T: number; V: number }
  function keep(o: Part): Kept[] {
    return o.links.map((l) => { const left = Math.max(0.05, 1 - l.slip); return { other: mate(l, o), P: linkPoint(l), n: qrot(l.a.wr, l.na), t: qrot(l.a.wr, l.ta), len: l.len, wide: l.wide, count: l.count, from: l.a === o, T: l.Tcap * left, V: l.Vcap * left }; });
  }
  // The hardware on a part that is about to come apart, and which of its pieces each bit of it is on then.
  const hardware = (o: Part) => [...(o.fits ?? []), ...o.links.flatMap((l) => (l.a === o ? l.fits ?? [] : []))].map((f) => ({ f, P: add(o.wp, qrot(o.wr, f.p)) }));
  function rebolt(bits: { f: Fit; P: Vec3 }[], pick: (P: Vec3) => Part | null) { for (const { f, P } of bits) { const p = pick(P); if (p && !(isChunk(p) && p.crumb)) (p.fits ??= []).push({ ...f, p: qrot(qinv(p.wr), sub(P, p.wp)) }); } }
  function rehang(k: Kept, pick: (P: Vec3) => Part | null) {
    const by = new Map<Part, number[]>(); for (let i = 0; i < k.count; i++) { const s = k.count > 1 ? (i / (k.count - 1) - 0.5) * 0.92 * k.len : 0, p = pick(add(k.P, scale(k.t, s))); if (p) { const l = by.get(p); if (l) l.push(s); else by.set(p, [s]); } }
    by.forEach((at, p) => {
      if (isChunk(p) && p.crumb) return;                     // a screw pulls straight through a crumb
      const a = Math.min(...at), b = Math.max(...at), l = makeLink(p, k.other, add(k.P, scale(k.t, (a + b) / 2)), k.from ? k.n : [-k.n[0], -k.n[1], -k.n[2]], Math.max(b - a, Math.min(0.06, k.len)), k.t, k.wide);
      l.count = at.length; l.Tcap = k.T * at.length / k.count; l.Vcap = k.V * at.length / k.count;
    });
  }
  // The pieces a part has come to, each group of cells that still hang together a thing of its own, moving as that bit of the part was moving.
  // `out`: how fast the pieces round the blow fly apart, m/s.
  function apart(o: Part, w: Whole, cells: Cell[], bonds: Bond[], blow: Blow | null, out: number, drift?: (g: number[]) => [Vec3, Vec3]): Part[] {
    const home: Vec3 = isChunk(o) ? o.home : [0, 0, 0], t = o.wp, q = o.wr, inv = qinv(q), mid = add(t, qrot(q, o.cm)), lv = speedOf(o), av = spinOf(o), kept = keep(o), rand = rng(o.id * 31 + 7), parts: Part[] = [], owns = new Array<Part | null>(cells.length).fill(null);
    // of a vehicle, whatever its core is in goes on being the vehicle, less what has come off it
    const car = carOf(o), dent: Dent | null = car ? dentOf(car) : isMember(o) ? null : o.dent ?? null, ofPiece = (i: number) => w.kit!.zones[cells[i].piece!].piece, warp = dent && dent.ver ? (p: Vec3) => shiftAt(dent, p) : null;
    const bits = hardware(o); remove(o);
    for (const g of groups(cells, bonds)) {
      let m = 0; const c: Vec3 = [0, 0, 0]; for (const i of g) { const q = cells[i].vol * (cells[i].rho ?? w.rho); m += q; for (let k = 0; k < 3; k++) c[k] += q * cells[i].c[k]; } for (let k = 0; k < 3; k++) c[k] /= m;
      if (m < (rubble > 1.2 * RUBBLE ? 8 : rubble > 0.85 * RUBBLE ? 3.5 : rubble > 0.5 * RUBBLE ? 1 : 0.03)) continue;      // too small to matter among all that lies about already: it is dust and grit from here on
      const no = new Map(g.map((i, j) => [i, j])), bs = bonds.filter((b) => b.k > 0 && no.has(b.a) && no.has(b.b)).map((b): Bond => ({ ...b, a: no.get(b.a)!, b: no.get(b.b)! })), pos: Vec3 = add(t, qrot(q, sub(c, home))), rest = car && g.some((i) => ofPiece(i) === car.core) ? car : null; if (rest) { const have = new Set(g.map(ofPiece)); for (const x of rest.cells) if (!have.has(x.piece)) x.gone = true; for (const x of rest.wheels) if (!have.has(x.piece)) x.gone = true; }
      const p = addChunk(w, g.map((i) => cells[i]), bs, pos, q, rest, rest ? null : warp, !!dent && !rest); if (dent && !rest) p.dent = dent;
      let v = add(lv, cross(av, sub(pos, mid))), spin = av; if (drift) { const [dv, dw] = drift(g); v = add(v, dv); spin = add(spin, dw); }
      if (blow && out > 0) {
        const d = sub(c, blow.P), a = dot(d, blow.n), side = sub(d, scale(blow.n, a)), r = len(d), near = Math.exp(-r / (0.25 + 2 * blow.r)) * out, u = unit(side); if (g.length < 4) { v = add(v, qrot(q, add(scale(u, near * (0.5 + rand())), scale(blow.n, near * (rand() - 0.35))))); spin = add(av, qrot(q, scale(cross(u, blow.n), -near * (2 + 5 * rand())))); }
      }
      p.body.setLinvel(xyz(v), true); p.body.setAngvel(xyz(spin), true); p.k = { ...o.k }; p.fire = o.fire ? { ...o.fire } : null; for (const i of g) owns[i] = p; parts.push(p);
    }
    const nearest = (P: Vec3) => {                           // the piece a point of the part is in now
      const x = add(qrot(inv, sub(P, t)), home); let best = -1, d = Infinity;
      cells.forEach((c, i) => { let far = -Infinity; for (const f of c.s.f) { const a = c.s.v[f[0]], n = cross(sub(c.s.v[f[1]], a), sub(c.s.v[f[2]], c.s.v[f[1]])), l = len(n); if (l > 1e-12) far = Math.max(far, dot(sub(x, a), n) / l); } if (far < d) { d = far; best = i; } });
      return best < 0 ? null : owns[best];
    };
    for (const k of kept) rehang(k, nearest); rebolt(bits, nearest);
    return parts;
  }
  const surface = (bonds: Bond[]) => { let A = 0; for (const b of bonds) if (!(b.k > 0)) A += 2 * b.A; return A; };
  // A part is struck harder than it can take, x times over, at P, the push on it along `dir`, over a patch of radius r, by something closing at v.
  function smash(o: Part, P: Vec3, dir: Vec3, r: number, x: number, v: number): Part[] {
    const w = wholeOf(o); if (!w) return []; if (w.kit) return smashKit(o as Block | Chunk, w, P, dir, r, x, v); const R = ruleOf.get(o.mat)!, inv = qinv(o.wr), room = Math.max(5, RUBBLE - rubble), seed = (o.id * 7919 + 104729 * (nextId % 9973)) >>> 0, rand = rng(seed + 1);
    const blow: Blow = { P: add(qrot(inv, sub(P, o.wp)), isChunk(o) ? o.home : [0, 0, 0]), n: qrot(inv, dir), r, x }; let cells: Cell[], bonds: Bond[];
    if (!isChunk(o)) ({ cells, bonds } = strike(w.bases, R, blow, room, seed, w.wall, w.tiled ? tiling((o as Member).sec.outer, -w.L / 2, w.L / 2, w.tiled[0], w.tiled[1]) : null));
    else if (o.cells.every((c) => c.zone === o.cells[0].zone)) ({ cells, bonds } = strike(o.cells.map((c) => c.s), R, blow, Math.min(room, 6), seed));
    else {
      // it is cracked already: what is loose round the blow comes out, and a big piece right under it is broken up itself
      cells = o.cells; bonds = o.bonds.map((b) => ({ ...b })); let hit = 0, d = Infinity; cells.forEach((c, i) => { const e = len(sub(c.c, blow.P)); if (e < d) { d = e; hit = i; } });
      const zone = cells[hit].zone, mine = cells.filter((c) => c.zone === zone), big = Math.cbrt(mine.reduce((a, c) => a + c.vol, 0)), hard = Math.log2(Math.max(1, x)); let cracked = false;
      if (big > 2.2 * R.size && big ** 3 * w.rho > 3 && !w.wall && !w.tiled) {
        const fresh = strike(mine.map((c) => c.s), R, blow, Math.min(room, 8), seed).cells; if (fresh.some((c) => c.zone !== fresh[0].zone)) {
          // the new pieces take the old one's place, and what it was still joined to is joined to whichever of them now lies against it
          const rest = cells.filter((c) => c.zone !== zone), no = new Map(rest.map((c, i) => [c, i])), k = new Map<Cell, number>(), first = rest.length, list = [...rest, ...fresh]; for (const b of bonds) { const p = cells[b.a], q = cells[b.b]; if (p.zone === zone && q.zone !== zone) k.set(q, b.k); else if (q.zone === zone && p.zone !== zone) k.set(p, b.k); }
          const near = list.map((c, i) => (i >= first || k.has(c) ? c : { ...c, s: { v: [], f: [], tag: [] } })), more = bond(near, (i, j) => (i >= first && j >= first ? 1 : k.get(list[Math.min(i, j)]) ?? 0)).filter((b) => b.a >= first || b.b >= first);
          bonds = [...bonds.filter((b) => cells[b.a].zone !== zone && cells[b.b].zone !== zone).map((b) => ({ ...b, a: no.get(cells[b.a])!, b: no.get(cells[b.b])! })), ...more]; cells = list; cracked = true;
        }
      }
      const core = r + 0.06 + 0.5 * R.size * (1 + hard); if (!loosen(bonds, blow, core, core * 1.7, R.tie, rand, R.grain) && !cracked) return [];
    }
    if (R.way === 'dice' && isChunk(o)) { crumble(o, dir, v); return []; }                    // a clump of dice only ever held together by being jammed
    if (cells.length < 2) return []; const first = !isChunk(o), area = bonds.length ? surface(bonds) : 3 * Math.cbrt(cells.length) * cellArea(o), parts = apart(o, w, cells, bonds, blow, Math.min(3, 0.12 * v));
    events.push({ type: 'smash', point: P, dir, speed: v, label: o.label, mat: o.mat, area, size: r, hard: x, first, parts }); note(paneMat(o.mat) ? 'glass' : 'broke', o, P, { how: 'struck', speed: v, force: x, cap: 1 });
    if (R.way === 'dice') for (const p of [...parts]) { const at = isChunk(p) ? len(sub(p.home, blow.P)) : 9; if (rand() < 0.12 + 0.12 * (x - 1) + 0.9 * Math.exp(-((at / (0.14 + 1.3 * r)) ** 2))) { crumble(p as Chunk, dir, 0.2 * v); parts.splice(parts.indexOf(p), 1); } }      // round the blow, and all over if it was hard enough, it goes to dice at once
    return parts;
  }
  // Furniture and fittings: pieces held together by joints. The piece that was struck breaks by itself if it is of something brittle; what the blow does to the joints
  // comes out of the structure below.
  const holds = (b: Bond) => b.k * b.A * JOINT.ft, lib = MATERIALS as Record<string, Material>, blows = new WeakMap<Part, number>();
  // (the faces of a piece as planes, worked out once: this is asked for every contact of every frame)
  const planes = new WeakMap<Cell['s'], Float64Array>();
  function planesOf(s: Cell['s']): Float64Array {
    let p = planes.get(s); if (p) return p; const out: number[] = [];
    for (const f of s.f) { const a = s.v[f[0]], n = cross(sub(s.v[f[1]], a), sub(s.v[f[2]], s.v[f[1]])), l = len(n); if (l > 1e-12) out.push(n[0] / l, n[1] / l, n[2] / l, dot(n, a) / l); }
    planes.set(s, (p = new Float64Array(out))); return p;
  }
  function nearestCell(cells: Cell[], P: Vec3): number {
    let best = 0, d = Infinity; const x = P[0], y = P[1], z = P[2];
    for (let i = 0; i < cells.length; i++) {
      const q = planesOf(cells[i].s); let far = -Infinity;
      for (let k = 0; k < q.length; k += 4) { const e = q[k] * x + q[k + 1] * y + q[k + 2] * z - q[k + 3]; if (e > far) { far = e; if (far >= d) break; } }
      if (far < d) { d = far; best = i; }
    }
    return best;
  }
  const inKit = (o: Block | Chunk, P: Vec3): Vec3 => { const p = qrot(qinv(o.wr), sub(P, o.wp)); return isChunk(o) ? add(p, o.home) : p; };
  function hitKit(o: Block | Chunk, h: Hit, K: KitBody): { x: number; at: number } {
    const cells = isChunk(o) ? o.cells : K.cells, at = nearestCell(cells, inKit(o, h.P)), m = lib[cells[at].mat!], R = m ? ruleOf.get(m) : undefined; if (!R) return { x: 0, at };
    const other = stiff(h.by), E = 0.5 * h.F * DT * h.v * other / (other + R.hard); let mass = 0; for (const c of cells) if (c.zone === cells[at].zone) mass += c.vol * c.rho!;
    const local = Math.min(mass, h.by ? 2.5 * (h.by.cl.anchored ? h.by.mass : h.by.cl.m) : Infinity), x = E * Math.min(1, 3 * mass / o.mass) / (Math.max(local, 0.05) * R.e50 * o.k.s * Math.max(0.1, 1 - o.worn)); if (x < 1 && x > 0.3) o.worn = Math.min(0.8, o.worn + 0.25 * x * x);
    return { x, at };
  }
  // The jolt goes through all of it: a pane or a piece of china can break without having been hit itself.
  function harmKit(o: Block | Chunk, h: Hit, K: KitBody): number {
    let best = hitKit(o, h, K); const cells = isChunk(o) ? o.cells : K.cells, dv = h.F * DT / (o.cl.anchored ? 1e9 : o.mass), seen = new Set<Solid>(); if (dv > 1.5) cells.forEach((c, i) => { if (seen.has(c.zone) || i === best.at) return; seen.add(c.zone); const m = lib[c.mat!], R = m ? ruleOf.get(m) : undefined; if (!R || (R.way !== 'dice' && R.way !== 'glass')) return; const x = 0.6 * 0.5 * Math.min(dv, h.v) ** 2 / (R.e50 * o.k.s) * (0.6 + 0.8 * ((o.id * 0.618 + i * 0.37) % 1)); if (x > Math.max(1, best.x)) best = { x, at: i }; });
    blows.set(o, best.at); return best.x;
  }
  function smashKit(o: Block | Chunk, w: Whole, P: Vec3, dir: Vec3, r: number, x: number, v: number): Part[] {
    const K = w.kit!, inv = qinv(o.wr), room = Math.max(5, RUBBLE - rubble), seed = (o.id * 7919 + 104729 * (nextId % 9973)) >>> 0, rand = rng(seed + 1), blow: Blow = { P: inKit(o, P), n: qrot(inv, dir), r, x }, old = isChunk(o) ? o.cells : K.cells, bonds0 = isChunk(o) ? o.bonds : K.bonds;
    const at = Math.min(blows.get(o) ?? nearestCell(old, blow.P), old.length - 1), key = old[at].mat!, mat = lib[key] ?? o.mat, R = ruleOf.get(mat), zone = old[at].zone, mine = old.filter((c) => c.zone === zone), mass = mine.reduce((a, c) => a + c.vol * c.rho!, 0); if (!R || mass < 0.12) return [];
    const dice = R.way === 'dice', s = strike(mine.map((c) => c.s), R, blow, Math.min(room, dice ? 30 : 14), seed); if (s.cells.length < 2) return [];
    const ends = old[at].zone.f.map((f, i) => ({ n: faceNormal(old[at].zone, f), p: old[at].zone.v[f[0]], tag: old[at].zone.tag[i] })).filter((e) => e.tag >= CRACK); if (ends.length) for (const z of Array.from(new Set(s.cells.map((c) => c.zone)))) { let q: Solid | null = z; for (const e of ends) if (q) q = cutSolid(q, e.n, dot(e.n, e.p), e.tag); if (q && q !== z) for (const c of s.cells) if (c.zone === z) c.zone = q; }
    const V = s.cells.reduce((a, c) => a + c.vol, 0), rest = old.filter((c) => c.zone !== zone), first = rest.length, no = new Map(rest.map((c, i) => [c, i])), fresh = s.cells.map((c) => ({ ...c, rho: mass / V, mat: key, piece: old[at].piece })), k = (/crush/.test(mat.limit) ? mat.strength / 8 : mat.strength) / JOINT.ft, spot = (p: Vec3) => first + nearestCell(fresh, p), cells = [...rest, ...fresh];
    const bonds = [...bonds0.filter((b) => !(old[b.a].zone === zone && old[b.b].zone === zone)).map((b) => { const ia = old[b.a].zone === zone, ib = old[b.b].zone === zone; return { ...b, a: ia ? spot(b.c) : no.get(old[b.a])!, b: ib ? spot(b.c) : no.get(old[b.b])!, k: dice && (ia || ib) ? 0 : b.k }; }), ...s.bonds.map((b) => ({ ...b, a: b.a + first, b: b.b + first, k: b.k * k, k0: b.k0 * k }))];
    const whole = !isChunk(o), parts = apart(o, w, cells, bonds, blow, Math.min(3, 0.12 * v)); events.push({ type: 'smash', point: P, dir, speed: v, label: o.label, mat, area: surface(s.bonds), size: r, hard: x, first: whole, parts }); note(paneMat(mat) ? 'glass' : 'broke', o, P, { how: byLoad ? 'pressed' : 'struck', speed: byLoad ? 0 : v, force: x, cap: 1, mat });
    if (dice) for (const p of [...parts]) if (isChunk(p) && p.cells.every((c) => c.mat === key) && p.cells.length < 6 && rand() < 0.75) { crumble(p, dir, 0.2 * v); parts.splice(parts.indexOf(p), 1); }
    return parts;
  }
  // What passes through the joints is worked out as for any other assembly (structure.ts): every piece a node, every joint a spring with a strength, dragged along once
  // it is asked for more than it holds, until it lets go. Its loads are what touches it, and the pull of its own pieces on one another as the whole of it is moved.
  // A pane is also a plate held along its edges, that breaks when the wind, the water or something leaning on it bends it past its strength.
  // cap: what it takes pressed square on, spread over it, N. u, w: its two ways along; edge: what it takes pressed on its edges along each before it buckles, free and held in a frame
  interface Pane { cell: number; n: Vec3; cap: number; load: number; hot: number; was: number; u: Vec3; w: Vec3; edge: [number, number][]; side: [number, number]; held: number }
  interface Frame { was: Float64Array; st: Structure; js: Joint[]; of: Bond[]; node: number[]; at: Vec3[]; f: Float64Array; sum: Float64Array; n: number; fresh: boolean; calm: number; panes: Map<Solid, Pane>; grips: Map<Link, Grip>; raw: Float64Array }
  interface Grip { i: number; x: Vec3; Ji: number[]; at: Float64Array }
  const frames = new WeakMap<Part, Frame>(), SKIP = 2, popped: [Block | Chunk, Pane][] = [];
  function panesOf(cells: Cell[]): Map<Solid, Pane> {
    const out = new Map<Solid, Pane>(), size = new Map<Solid, { lo: Vec3; hi: Vec3; m: number; cell: number }>(); cells.forEach((c, i) => { const R = lib[c.mat!] ? ruleOf.get(lib[c.mat!]) : undefined; if (!R || (R.way !== 'dice' && R.way !== 'glass')) return; const e = extent(c.s), had = size.get(c.zone); if (!had) size.set(c.zone, { lo: e.lo, hi: e.hi, m: c.vol * c.rho!, cell: i }); else { had.m += c.vol * c.rho!; for (let k = 0; k < 3; k++) { had.lo[k] = Math.min(had.lo[k], e.lo[k]); had.hi[k] = Math.max(had.hi[k], e.hi[k]); } } });
    size.forEach((q, z) => { const e = [0, 1, 2].map((k) => q.hi[k] - q.lo[k]), t = e.indexOf(Math.min(...e)), [a, b] = e.filter((_, k) => k !== t).sort((x, y) => y - x), M = lib[cells[q.cell].mat!], A = a * b, thick = q.m / (M.density * A); if (b < 0.12 || e[t] > 0.05) return;
      // (a sealed unit shares the load between its two panes; the numbers are those for a plate held along four sides)
      const n: Vec3 = [0, 0, 0]; n[t] = 1; const ax = [0, 1, 2].filter((k) => k !== t), lites = e[t] > 1.6 * thick ? 2 : 1, t1 = thick / lites, way = (k: number): Vec3 => [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0], EI = 0.6 * Math.PI ** 2 * M.E * t1 ** 3 / 12 * lites * (M.name.startsWith('Tough') ? 2.5 : 1), edge = ax.map((k, i): [number, number] => { const L = e[k], W = e[ax[1 - i]]; return [EI * W / (L * L), Math.max(EI * W / (L * L), 4 * EI / (0.95 * W))]; });
      out.set(z, { cell: q.cell, n, cap: M.strength * thick * thick / ((e[t] > 1.6 * thick ? 2 : 1) * 0.75 / (1 + 1.61 * (b / a) ** 3) * b * b) * A, load: 0, was: 0, hot: 0, u: way(ax[0]), w: way(ax[1]), edge, side: [0, 0], held: 0 }); }); return out;
  }
  function frameOf(o: Block | Chunk, cells: Cell[], bonds: Bond[]): Frame {
    let fr = frames.get(o); if (fr) return fr; const ids = new Map<Solid, number>(), no: number[] = [], m: number[] = [], at: Vec3[] = []; for (const c of cells) { let i = ids.get(c.zone); if (i === undefined) { ids.set(c.zone, (i = m.length)); m.push(0); at.push([0, 0, 0]); } no.push(i); const w = c.vol * c.rho!; m[i] += w; for (let k = 0; k < 3; k++) at[i][k] += w * c.c[k]; }
    for (let i = 0; i < m.length; i++) for (let k = 0; k < 3; k++) at[i][k] /= m[i];
    const I = m.map(() => [0, 0, 0, 0, 0, 0, 0, 0, 0]); cells.forEach((c, n) => { const i = no[n], d = sub(c.c, at[i]), d2 = dot(d, d), w = c.rho!; for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) I[i][3 * r + q] += w * (c.I[3 * r + q] + c.vol * ((r === q ? d2 : 0) - d[r] * d[q])); }); for (let i = 0; i < I.length; i++) for (let r = 0; r < 3; r++) I[i][4 * r] += 2e-4 * m[i] + 1e-5;
    const js: Joint[] = [], of: Bond[] = [];
    for (const b of bonds) {
      const p = no[b.a], q = no[b.b]; if (b.fast || !(b.k > 0) || p === q) continue; let t: Vec3 = [1, 0, 0], far = 0; for (const u of b.pts) for (const v of b.pts) { const d = sub(u, v), l = len(d); if (l > far + 1e-9) { far = l; t = scale(d, 1 / l); } } if (b.joint && b.pts.length === 4) { const d = sub(b.pts[1], b.pts[0]), e = sub(b.pts[3], b.pts[0]); t = unit(len(d) >= len(e) ? d : e); }
      const S = b.S, st = t[0] * (S[0] * t[0] + S[3] * t[1] + S[5] * t[2]) + t[1] * (S[3] * t[0] + S[1] * t[1] + S[4] * t[2]) + t[2] * (S[5] * t[0] + S[4] * t[1] + S[2] * t[2]), l = Math.max(1e-3, Math.sqrt(12 * Math.max(st, 0) / b.A)), wide = Math.max(1e-3, b.A / l), d = !b.joint && dot(b.n, sub(at[q], at[p])) < 0 ? -1 : 1;
      // (a piece that is split across is as strong in bending as its section: a sixth of its depth against the solver's lever arm for fixings)
      const H = holds(b) * (b.joint ? 1 : 0.4), left = b.k / b.k0, T = b.joint ? b.pull! * left : H, V = b.joint ? b.shear! * left : H, loose = b.joint && H < 25; js.push(joint({ a: p, b: q, ra: sub(b.c, at[p]), rb: sub(b.c, at[q]), n: scale(b.n, d), t, kn: Math.max(2e5, H * 900), ks: Math.max(1.5e5, H * 700), len: l, wide, T, V, grip: 0.45, give: loose ? 0.06 : b.joint ? 0.014 : 0.004 })); of.push(b);
    }
    const n = 6 * m.length; fr = { st: createStructure(m.map((x, i) => node(x, I[i])), js, SKIP * DT), js, of, node: no, at, f: new Float64Array(n).fill(1e30), sum: new Float64Array(n), was: new Float64Array(n), n: 0, fresh: true, calm: 0, panes: panesOf(cells), grips: new Map(), raw: new Float64Array(n) }; for (const b of bonds) if (b.k > 0 && !b.fast) for (const c of [b.a, b.b]) { const g = fr.panes.get(cells[c].zone); if (g) g.held++; } frames.set(o, fr); return fr;
  }
  const press = (g: Pane, f: Vec3, blow = 1) => { g.load += dot(f, g.n) * blow; g.side[0] += Math.abs(dot(f, g.u)) / 2; g.side[1] += Math.abs(dot(f, g.w)) / 2; };
  // Is any glass in it bent, or pressed on its edges, harder than it can take? Glass that has been so for a moment goes.
  function glassUnder(o: Block | Chunk, panes: Map<Solid, Pane>, n: number) {
    panes.forEach((g) => {
      const k = o.k.s, h = g.held >= 3 ? 1 : 0; g.was = Math.abs(g.load) / n; const u = Math.max(g.was / (g.cap * k), g.side[0] / n / (g.edge[0][h] * k), g.side[1] / n / (g.edge[1][h] * k)); g.load = 0; g.side = [0, 0];
      g.hot = u >= 1 ? g.hot + n * DT * Math.min(u * u, 80) : Math.max(0, g.hot - DT); if (g.hot > 0.05) { g.hot = 0; popped.push([o, g]); }
    });
  }
  const plates = new WeakMap<Part, Map<Solid, Pane>>();
  function lonePane(o: Chunk) { let m = plates.get(o); if (!m) plates.set(o, (m = panesOf(o.cells))); if (!m.size) return; const inv = qinv(o.wr), g = Array.from(m.values())[0]; for (const c of o.cs) if (c.F > 1e-3) press(g, qrot(inv, c.f), c.other === -3 ? 1 : 3); glassUnder(o, m, 1); }
  // Where a fixing bears on a model and which of its pieces hold it. It stays the same while the two are fixed together, so it is worked out once.
  function gripOf(o: Block | Chunk, l: Link, cells: Cell[], fr: Frame, inv: Quat): Grip {
    const p = inKit(o, linkPoint(l)), t = qrot(inv, qrot(l.a.wr, l.ta)), q = cross(qrot(inv, qrot(l.a.wr, l.na)), t), ends = kitOf(o)?.spec.solid ? [-0.44, -0.147, 0.147, 0.44] : [-0.46, 0.46], u = l.len > 0.25 ? ends.map((x) => x * l.len) : [0], v = l.wide > 0.25 ? ends.map((x) => x * l.wide) : [0], i = fr.node[nearestCell(cells, p)], x = sub(p, fr.at[i]), own = kitOf(o)?.spec.grips;
    if (own && u.length > 1 && Math.abs(t[0]) > 0.9) { const k = isChunk(o) ? 1 : o.dims[0] / kitOf(o)!.spec.dims[0], at = own.map((g) => (g * k - p[0]) / t[0]).filter((q) => Math.abs(q) < l.len / 2 + 0.08); if (at.length) u.splice(0, u.length, ...at); }      // (where its own brackets are)
    if (u.length * v.length === 1) return { i, x, Ji: [], at: new Float64Array(0) };
    const rs = u.flatMap((x, i) => v.flatMap((y, j): Vec3[] => (u.length === 4 && v.length === 4 && i % 3 && j % 3 ? [] : [add(scale(t, x), scale(q, y))]))), J = [1e-6, 0, 0, 0, 1e-6, 0, 0, 0, 1e-6]; for (const r of rs) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) J[3 * i + j] += (i === j ? dot(r, r) : 0) - r[i] * r[j];
    return { i, x, Ji: Array.from(inv3(J)), at: new Float64Array(rs.flatMap((r) => { const P = add(p, r), n = fr.node[nearestCell(cells, P)]; return [...r, ...sub(P, fr.at[n]), n]; })) };
  }
  function strainKit(o: Block | Chunk, cells: Cell[], bonds: Bond[]): Set<Bond> | null {
    const fr = frameOf(o, cells, bonds); if (!fr.js.length) return null; const n = fr.at.length, f = fr.sum, inv = qinv(o.wr), mid: Vec3 = isChunk(o) ? add(o.home, o.cm) : o.cm;
    const put = (i: number, p: Vec3, q: Vec3) => { const x = cross(sub(p, fr.at[i]), q); for (let k = 0; k < 3; k++) { f[6 * i + k] += q[k]; f[6 * i + 3 + k] += x[k]; } };
    const car = carOf(o); if (car) { const by = (piece: number) => { const K = kitOf(o)!, i = cells.findIndex((c) => K.zones[c.piece!].piece === piece); return i < 0 ? -1 : fr.node[i]; }, core = by(car.core), feet = stands.get(car) ?? []; for (const c of o.cs) if (c.F > 1e-3) { const w = feet.find((x) => x.c === c), i = w ? by(car.wheels[w.w].piece) : core; put(i < 0 ? core : i, inKit(o, c.p), scale(qrot(inv, c.f), w ? 1 : Math.min(1, 60 * o.mass * G / c.F))); } }
    else for (const c of o.cs) if (c.F > 1e-3) { const p = inKit(o, c.p), i = nearestCell(cells, p), f = qrot(inv, c.f), g = fr.panes.size ? fr.panes.get(cells[i].zone) : undefined; put(fr.node[i], p, f); if (g) press(g, f, c.other === -3 ? 1 : 3); }
    // (a fixing over a wide patch, four legs on a floor or the length of a frame in a wall, holds whichever pieces lie within that patch; brickwork, a ring round its flue, is bedded all the way round)
    for (const l of o.links) {
      let g = fr.grips.get(l); if (!g) fr.grips.set(l, (g = gripOf(o, l, cells, fr, inv))); const F = qrot(inv, l.Fi), M = qrot(inv, l.Mi), sg = l.a === o ? 1 : -1; for (let j = 0; j < 3; j++) { F[j] *= sg; M[j] *= sg; }
      const { i, x, Ji, at } = g, h = 6 * i, m = at.length / 7; if (!m) { f[h] += F[0]; f[h + 1] += F[1]; f[h + 2] += F[2]; f[h + 3] += M[0] + x[1] * F[2] - x[2] * F[1]; f[h + 4] += M[1] + x[2] * F[0] - x[0] * F[2]; f[h + 5] += M[2] + x[0] * F[1] - x[1] * F[0]; continue; }
      const c0 = Ji[0] * M[0] + Ji[1] * M[1] + Ji[2] * M[2], c1 = Ji[3] * M[0] + Ji[4] * M[1] + Ji[5] * M[2], c2 = Ji[6] * M[0] + Ji[7] * M[1] + Ji[8] * M[2], F0 = F[0] / m, F1 = F[1] / m, F2 = F[2] / m; let [r0, r1, r2] = M;
      for (let k = 0; k < at.length; k += 7) {                                // [where from the middle of the patch, where from the middle of its piece, which piece]
        const a = at[k], b = at[k + 1], c = at[k + 2], u = at[k + 3], v = at[k + 4], w = at[k + 5], q = 6 * at[k + 6], t0 = c1 * c - c2 * b, t1 = c2 * a - c0 * c, t2 = c0 * b - c1 * a, g0 = F0 + t0, g1 = F1 + t1, g2 = F2 + t2;
        f[q] += g0; f[q + 1] += g1; f[q + 2] += g2; f[q + 3] += v * g2 - w * g1; f[q + 4] += w * g0 - u * g2; f[q + 5] += u * g1 - v * g0; r0 -= b * t2 - c * t1; r1 -= c * t0 - a * t2; r2 -= a * t1 - b * t0;
      }
      f[h + 3] += r0; f[h + 4] += r1; f[h + 5] += r2;
    }
    // Its joints are worked out every other step from the mean of what pressed on it; in a standing building, at 120 steps a second, every fourth, as long as that hardly changes.
    if (++fr.n < SKIP) return null; if (DT < 0.01 && !car && o.cl.anchored && fr.n < 2 * SKIP) { const w = 0.15 * o.mass * G * fr.n; let near = !fr.fresh; for (let i = 0; i < f.length && near; i++) near = Math.abs(f[i] - fr.raw[i] * fr.n) < w; if (near) return null; }
    for (let i = 0; i < f.length; i++) fr.raw[i] = f[i] /= fr.n; const lapse = fr.n * DT;
    if (fr.panes.size) { fr.js.forEach((j, i) => { const b = fr.of[i]; for (const c of [b.a, b.b]) { const g = fr.panes.get(cells[c].zone); if (g) press(g, scale(j.F, fr.n), 0); } }); glassUnder(o, fr.panes, fr.n); } fr.n = 0;
    // what they come to speeds the whole of it up, and every piece takes its share of that along
    const F: Vec3 = [0, 0, 0], M: Vec3 = [0, 0, 0]; for (let i = 0; i < n; i++) { const q: Vec3 = [f[6 * i], f[6 * i + 1], f[6 * i + 2]], y = cross(sub(fr.at[i], mid), q); for (let k = 0; k < 3; k++) { F[k] += q[k]; M[k] += f[6 * i + 3 + k] + y[k]; } }
    const a = scale(F, 1 / o.mass), al = mv(inv3(o.J), M), w = qrot(inv, o.cl.w), nodes = fr.st.nodes; let same = 0, big = o.mass * G;
    for (let i = 0; i < n; i++) { const nd = nodes[i], r = sub(fr.at[i], mid), ac = add(a, add(cross(al, r), cross(w, cross(w, r)))), Ia = mv(nd.I as number[], al); for (let k = 0; k < 3; k++) { f[6 * i + k] -= nd.m * ac[k]; f[6 * i + 3 + k] -= Ia[k]; } } for (let i = 0; i < f.length; i++) { same = Math.max(same, Math.abs(f[i] - fr.f[i])); big = Math.max(big, Math.abs(f[i])); }
    const near = !car && len(o.cl.v) < 0.03 && len(o.cl.w) < 0.05 ? 0.1 * big + 1 : 0.02 * big + 0.5;      // (on an upper floor what presses on it is never quite the same from one step to the next)
    if (same < near && fr.calm > 12) { f.fill(0); return null; } fr.calm = same < near ? fr.calm + 1 : 0; fr.f.set(f); f.fill(0);
    for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) fr.was[6 * i + k] = nodes[i].v[k]; fr.js.forEach((j, i) => { j.left = o.k.s * (car ? car.left.get(fr.of[i].tag) ?? 1 : 1); }); if (fr.fresh && len(o.cl.v) < 0.1) fr.st.settle(fr.f); else { fr.st.retime(lapse); fr.st.step(fr.f); } fr.fresh = false;
    // only what the pieces do against one another counts: anything that moves or turns them all alike belongs to the body
    for (const key of ['v', 'q'] as const) {
      const p: Vec3 = [0, 0, 0], h: Vec3 = [0, 0, 0]; for (let i = 0; i < n; i++) { const nd = nodes[i], e = nd[key], q: Vec3 = [e[0] * nd.m, e[1] * nd.m, e[2] * nd.m], y = cross(sub(fr.at[i], mid), q), z = mv(nd.I as number[], [e[3], e[4], e[5]]); for (let k = 0; k < 3; k++) { p[k] += q[k]; h[k] += y[k] + z[k]; } }
      const u = scale(p, 1 / o.mass), t = mv(inv3(o.J), h); for (let i = 0; i < n; i++) { const e = nodes[i][key], y = cross(t, sub(fr.at[i], mid)); for (let k = 0; k < 3; k++) { e[k] -= u[k] + y[k]; e[3 + k] -= t[k]; } }
    }
    let top = 0, lets: Set<Bond> | null = null; fr.js.forEach((j, i) => { if (j.T > 25) top = Math.max(top, j.util); if (j.gone) (lets ??= new Set()).add(fr.of[i]); }); o.kitU = top; return lets;
  }
  function undo(o: Block | Chunk, lets: Set<Bond>): Part[] {
    const w = wholeOf(o); if (!w?.kit) return []; const cells = isChunk(o) ? o.cells : w.kit.cells, src = isChunk(o) ? o.bonds : w.kit.bonds, bonds = src.map((b) => (lets.has(b) ? { ...b, k: 0 } : { ...b })), b0 = Array.from(lets)[0], P = add(o.wp, qrot(o.wr, sub(b0.c, isChunk(o) ? o.home : [0, 0, 0]))), fr = frames.get(o)!, q = o.wr, dir = qrot(q, b0.n);
    // each bit goes on with the speed it had already picked up against the rest (not what the load of the last moment would do to it by itself: that load is
    // the floor or the thing leaning on it, and stops the instant it gives way)
    const drift = (g: number[]): [Vec3, Vec3] => { let m = 0; const v: Vec3 = [0, 0, 0], u: Vec3 = [0, 0, 0]; for (const i of g) { const n = 6 * fr.node[i], k = cells[i].vol * cells[i].rho!; m += k; for (let j = 0; j < 3; j++) { v[j] += k * fr.was[n + j]; u[j] += k * fr.was[n + 3 + j]; } } const s = 1 / m, c = Math.min(1, 1.5 / Math.max(1e-6, len(v) * s)), d = Math.min(1, 6 / Math.max(1e-6, len(u) * s)); return [qrot(q, scale(v, s * c)), qrot(q, scale(u, s * d))]; };
    const first = !isChunk(o), parts = apart(o, w, cells, bonds, null, 0, drift); events.push({ type: 'smash', point: P, dir, speed: 0.3, label: o.label, mat: lib[cells[b0.a].mat!] ?? o.mat, area: 0, size: 0.05, hard: 1, first, parts }); note('broke', o, P, { how: 'racked', mat: lib[cells[b0.a].mat!] ?? o.mat }); return parts;
  }
  function pop(o: Block | Chunk, cell: number): Part[] { const w = wholeOf(o); if (!w?.kit) return []; const c = (isChunk(o) ? o.cells : w.kit.cells)[cell]; if (!c) return []; blows.set(o, cell); const e = extent(c.s), d = [0, 1, 2].map((k) => e.hi[k] - e.lo[k]), n: Vec3 = [0, 0, 0]; n[d.indexOf(Math.min(...d))] = 1; byLoad = true; try { return smashKit(o, w, add(o.wp, qrot(o.wr, sub(c.c, isChunk(o) ? o.home : [0, 0, 0]))), qrot(o.wr, n), 0.05, 2.2, 0.6); } finally { byLoad = false; } }
  const brittle = (c: Cell) => { const R = lib[c.mat!] ? ruleOf.get(lib[c.mat!]) : undefined; return !!R && (R.way === 'dice' || R.way === 'glass'); }, glassIn = (o: Part) => { const K = kitOf(o); return !K ? -1 : (isChunk(o) ? o.cells : K.cells).findIndex((c) => brittle(c) && c.vol * c.rho! > 0.25 && !!K.zones[c.piece!] && K.cells.some((q) => q.zone === c.zone)); };
  // More weight on it than it was made to carry: the joints under the load give, most of them at once
  function collapse(o: Block): Part[] {
    const w = wholeOf(o)!, K = o.kit!, rand = rng(o.id * 17 + 3), bonds = K.bonds.map((b) => (b.fast || rand() < 0.3 ? { ...b } : { ...b, k: 0 })), top = add(o.wp, [0, o.half[1] * 0.6, 0]), parts = apart(o, w, K.cells, bonds, null, 0); events.push({ type: 'smash', point: top, dir: [0, -1, 0], speed: 0.5, label: o.label, mat: o.mat, area: 0.02, size: 0.1, hard: 1, first: true, parts }); note('broke', o, top, { how: 'crushed', force: o.load, cap: (o.kit?.spec.carry ?? 0) * o.k.s }); return parts;
  }
  function crumble(o: Chunk, dir: Vec3, v: number) { events.push({ type: 'crumble', point: [...o.wp], label: o.label, mat: o.mat, cells: o.cells.map((c) => c.s), home: o.home, rot: { ...o.wr }, vel: speedOf(o), spin: spinOf(o), dir, speed: v }); remove(o); }
  // What a small loose piece bears before it is flattened: a hollow one folds long before its material is crushed.
  const squash = (o: Chunk) => { const [a, b, c] = o.half, s = clamp(o.mass / (Math.max(1, o.mat.density) * 8 * a * b * c), 0.01, 1); return 3000 + 0.6 * s * s * Math.min(4e8, o.mat.comp ?? o.mat.strength) * 4 * Math.max(a * b, b * c, a * c); };
  const cellArea = (o: Part) => { const [a, b, c] = o.half; return 4 * Math.min(a * b, b * c, a * c) + 1e-4; };
  // A lump or a cracked wall gives way slowly, straight across at a section that is carrying too much.
  function crackAt(o: Block | Chunk, c: Cut): Part[] {
    const w = wholeOf(o); if (!w) return []; const rand = rng(o.id * 13 + 5); let cells: Cell[], bonds: Bond[];
    if (isChunk(o)) { cells = o.cells; bonds = o.bonds.map((b) => (c.bonds.includes(b) ? { ...b, k: 0 } : { ...b })); }
    else {
      // both sides of the crack are stepped, as it wanders through the material
      const wide = Math.max(...c.pts.map((p) => Math.abs(p[0]))), deep = Math.max(...c.pts.map((p) => Math.abs(p[1]))), n = clamp(Math.round(wide / Math.max(deep, 0.02) * 0.9), 1, 4), m = clamp(Math.round(deep / Math.max(wide, 0.02) * 0.9), 1, 4), seeds: Vec3[] = [], thick = Math.min(wide, deep), side: number[] = [];
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const u = (2 * (i + 0.5 + (rand() - 0.5) * 0.4) / n - 1) * wide, v = (2 * (j + 0.5 + (rand() - 0.5) * 0.4) / m - 1) * deep, off = (rand() - 0.5) * 0.5 * thick; for (const g of [-1, 1]) { seeds.push(add(c.c, add(scale(c.ax, off + g * 0.6 * thick), add(scale(c.t1, u), scale(c.t2, v))))); side.push(g); } }
      cells = divide(w.bases, seeds, [1, 1, 1]); bonds = bond(cells, (a, b) => ((dot(sub(cells[a].c, c.c), c.ax) > 0) === (dot(sub(cells[b].c, c.c), c.ax) > 0) ? 1 : 0)); void side;
    }
    const P = add(o.wp, qrot(o.wr, sub(c.c, isChunk(o) ? o.home : [0, 0, 0]))), dir = qrot(o.wr, c.ax), area = surface(bonds), parts = apart(o, w, cells, bonds, null, 0);
    events.push({ type: 'smash', point: P, dir, speed: 0.3, label: o.label, mat: o.mat, area, size: 0.05, hard: 1, first: !isChunk(o), parts }); note('broke', o, P, { how: 'bent' }); return parts;
  }
  // A lump squeezed past its strength.
  function crush(o: Block): Part[] {
    const w = wholeOf(o); if (!w) return []; const up = qrot(qinv(o.wr), [0, 1, 0]), P = o.wp, sigma = Math.min(o.sigma, 1.3 * (o.mat.comp ?? o.mat.strength)), cells = divide(w.bases, squashSeeds(w.bases[0], up, rng(o.id)), [1, 1, 1]), parts = apart(o, w, cells, [], { P: [0, 0, 0], n: up, r: Math.min(...o.half), x: 1 }, 0.5);
    events.push({ type: 'crush', point: P, label: o.label, sigma, mat: o.mat, parts }); note('broke', o, P, { how: 'crushed', force: sigma, cap: o.mat.comp ?? o.mat.strength }); return parts;
  }

  // A brittle member breaks across. Loaded slowly past its strength it snaps in two at the worst section; struck, it breaks where it was hit and
  // a second time along its length. The pieces start out as bent as they were, and spring back.
  function fracture(obj: Member): Part[] {
    const { L, xs } = obj, burst = obj.bang > 1.6, at0 = obj.bang ? obj.blowK : obj.maxK, deep = 2 * Math.min(obj.half[1], obj.half[2]), minPiece = Math.min(0.3, 0.22 * L);
    const xf = clamp(xs[at0], -L / 2 + minPiece, L / 2 - minPiece), where = memberPoint(obj, at0), mode = obj.bang ? 'bending' as Mode : obj.mode, cap = obj.bang ? obj.mat.strength : obj.cap, sigma = Math.min(obj.bang ? obj.bang * obj.mat.strength : obj.sigma, 1.4 * cap), bang = clamp((Math.max(obj.bang, obj.maxUtil) - 1) / 3, 0, 1);
    const cuts = [-L / 2, xf, L / 2]; if (burst) { const lo = xf + L / 2, hi = L / 2 - xf; if (Math.max(lo, hi) >= 2 * minPiece + 0.3) cuts.push(lo > hi ? (xf - L / 2) / 2 : (xf + L / 2) / 2); cuts.sort((a, b) => a - b); }
    const s0 = hyp2(obj.tensionAt[0], obj.tensionAt[1]) || 1, pull: [number, number] = [obj.tensionAt[0] / s0, obj.tensionAt[1] / s0], cracks = cuts.map((x): Break => ({ seed: nextId++, at: obj.uo + x + L / 2, pull, bang }));
    const parts: Member[] = [], kept = keep(obj), bits = hardware(obj), t = obj.wp, q = obj.wr, mid = add(t, qrot(q, obj.cm)), lv = speedOf(obj), av = spinOf(obj), at = (f: Float32Array, x: number) => { const k = clamp((x + L / 2) / L * NS, 0, NS), i = Math.min(NS - 1, Math.floor(k)); return f[i] + (f[i + 1] - f[i]) * (k - i); };
    remove(obj);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const x0 = cuts[i], x1 = cuts[i + 1], cx = (x0 + x1) / 2, a = at(obj.a, cx), b = at(obj.b, cx), P = add(t, qrot(q, [cx + at(obj.u, cx), at(obj.v, cx), at(obj.w, cx)])), r = qmul(q, turnAt(a, b));
      const p = addMember(obj.kind, P, r, x1 - x0, null, obj.uo + x0 + L / 2, obj.scale, obj.fullL); p.coats = obj.coats; p.ck = obj.ck; p.stem = obj.lot ?? obj.stem; p.root = rootOf(obj); p.ends = [i ? cracks[i] : obj.ends[0], i + 2 < cuts.length ? cracks[i + 1] : obj.ends[1]];
      // the bend it had there, in its own stations; and the place of its axis that puts every section where it was
      if (obj.defl > 0.001) {
        for (let k = 0; k <= NS; k++) { const x = cx + p.xs[k]; p.kz[k] = at(obj.kz, x); p.ky[k] = at(obj.ky, x); p.kvz[k] = at(obj.kvz, x); p.kvy[k] = at(obj.kvy, x); p.kpz[k] = at(obj.kpz, x); p.kpy[k] = at(obj.kpy, x); }
        bend(p); p.defl = sagOf(p); const m = NS >> 1, rr = qnorm(qmul(r, qinv(turnAt(p.a[m], p.b[m])))); p.body.setRotation(rr, true); p.body.setTranslation(xyz(sub(P, qrot(rr, [p.xs[m] + p.u[m], p.v[m], p.w[m]]))), true);
      }
      p.body.setLinvel(xyz(add(lv, cross(av, sub(P, mid)))), true); p.body.setAngvel(xyz(av), true); p.k = { ...obj.k }; p.fire = obj.fire ? { ...obj.fire } : null; parts.push(p);        // as hot and as burnt as what it broke from
    }
    const inv = qinv(q); for (const k of kept) rehang(k, (X) => { const x = near(obj, ...qrot(inv, sub(X, t))); for (let i = 0; i + 1 < cuts.length; i++) if (x <= cuts[i + 1] || i + 2 === cuts.length) return parts[i]; return null; }); rebolt(bits, (X) => { const x = near(obj, ...qrot(inv, sub(X, t))); for (let i = 0; i + 1 < cuts.length; i++) if (x <= cuts[i + 1] || i + 2 === cuts.length) return parts[i]; return null; });
    const all: Part[] = [...parts, ...slivers(obj, xf, pull, bang, where, add(lv, cross(av, sub(where, mid))))];
    events.push({ type: 'fracture', point: where, sigma, cap, mode, label: obj.label, mat: obj.mat, parts }); note('broke', obj, where, { how: bang ? 'struck' : mode, force: sigma, cap }); void deep;
    return all;
  }
  // Timber that lets go in bending throws long splinters off its stretched side.
  function slivers(o: Member, x: number, pull: [number, number], bang: number, P: Vec3, v: Vec3): Part[] {
    const R = ruleOf.get(o.mat), w = wholeOf(o), h = o.half; if (!R || !w || (R.way !== 'wood' && R.way !== 'layers') || Math.min(h[1], h[2]) < 0.012 || rubble > RUBBLE) return []; const rand = rng(o.id * 97 + 3), n = Math.round(rand() * 1.4 + 2 * bang), made: Part[] = [], onY = Math.abs(pull[0]) * h[1] >= Math.abs(pull[1]) * h[2] || !pull[1], a = onY ? 1 : 2, b = 3 - a, sg = Math.sign(onY ? pull[0] : pull[1]) || -1;
    for (let i = 0; i < n; i++) {
      const l = clamp((3 + 5 * rand()) * h[a] * 2, 0.12, Math.min(0.9, 0.6 * o.L)), th = clamp((0.1 + 0.16 * rand()) * 2 * h[a], 0.006, 0.05), wd = clamp((0.12 + 0.25 * rand()) * 2 * h[b], 0.008, 0.09), c: Vec3 = [clamp(x + (rand() - 0.5) * l, -o.L / 2 + l / 2, o.L / 2 - l / 2), 0, 0]; c[a] = o.off[a] + sg * (h[a] - th / 2); c[b] = o.off[b] + (rand() - 0.5) * 1.6 * (h[b] - wd);
      const e: Vec3 = [l / 2, 0, 0]; e[a] = th / 2; e[b] = wd / 2; let s: Solid | null = box(e, c); const skew = (g: number, k: number, off: number) => { const nn: Vec3 = [th / l * 1.7 * g, 0, 0]; nn[a] = -sg; nn[b] = k; const u = unit(nn); if (s) s = cutSolid(s, u, dot(u, c) + off, 6); }; skew(1, 0, th * 0.12); skew(-1, 0.2 * (rand() - 0.5), th * 0.12); if (!s) continue;       // tapered to nothing at both ends
      const cell = cellOf(s); if (cell.vol * w.rho < 0.01) continue; const out = qrot(o.wr, [0, a === 1 ? sg : 0, a === 2 ? sg : 0]), p = addChunk(w, [cell], [], add(add(o.wp, qrot(o.wr, cell.c)), scale(out, th * 1.2)), o.wr);
      const go = 0.6 + (1.2 + 3 * bang) * rand(); p.body.setLinvel(xyz(add(v, add(scale(out, go), qrot(o.wr, [(rand() - 0.5) * 1.5 * go, 0, 0])))), true); p.body.setAngvel(xyz(qrot(o.wr, [(rand() - 0.5) * 12, (rand() - 0.5) * 9, (rand() - 0.5) * 9])), true); p.k = { ...o.k }; made.push(p);
    }
    void P; return made;
  }

  interface Knock { m: Meet; P: Vec3; n: Vec3; r: number; F: number; v: number }       // where, which way it pushes the first of the two, over how big a patch, how hard, how fast they were closing
  interface Hit extends Knock { by: Part | null; el: Float64Array[] | null }                 // the same for one of the two, what hit it, and what it was doing before
  const slight = (o: Part) => isChunk(o) && o.crumb && !o.links.length;
  // how stiff a thing is where it is touched, Pa: of two that knock together the softer takes more of the energy
  const SOFT: Record<string, number> = { sandbag: 5e6, cement_bag: 8e6, bulk_bag: 6e6, water_tank: 4e7, drum_empty: 1e8, drum_full: 3e8, gas_cylinder: 5e9, timber_pack: 4e8, ply_pack: 6e8 };
  const stiff = (o: Part | null): number => {
    if (!o) return sim.soft ? 3e7 : 2.5e10; if (carOf(o)) return 6e7; if (isMember(o) || isChunk(o) || o.checked) return ruleOf.get(o.mat)?.hard ?? Math.min(o.mat.E / 2, 1e11);
    const K = SOLIDS[o.kind] as SolidSpec; return SOFT[o.kind] ?? (K.model === 'duck' ? 2e5 : K.model === 'boulder' ? 4e10 : 3e8);
  };
  // How far past what it can take a knock is (1: it just breaks). Lumps go by the energy each kilogram has to soak up; a sheet or a wall can
  // also be driven through, against its shear strength round the edge of what hits it.
  function harm(o: Part, h: Hit): number {
    if (carOf(o)) return 0;                                  // (it folds: see crash)
    const kit = kitOf(o); if (kit) return harmKit(o as Block | Chunk, h, kit);
    const R = ruleOf.get(o.mat), w = R ? wholeOf(o) : null; if (!R || !w) return 0;
    if (R.way === 'dice' && isChunk(o)) return h.v > 0.9 ? h.v : 0;
    const E = 0.5 * h.F * DT * h.v, other = stiff(h.by), mine = E * other / (other + R.hard), local = Math.min(o.mass, h.by ? 2.5 * Math.min(h.by.cl.anchored ? h.by.mass : h.by.cl.m, 50 * h.by.mass) : Infinity), e = [...o.half].sort((a, b) => a - b), slim = R.way === 'grain' || R.way === 'dice' ? clamp(3 * e[0] / e[1], 0.2, 1) : 1;
    const joints = w.wall ? 0.25 : w.tiled ? 0.5 : 1; let x = mine / (local * R.e50 * slim * joints * o.k.s * Math.max(0.1, 1 - o.worn));
    const t = thinAxis(o.half), n = qrot(qinv(o.wr), h.n); if (isPlate(o.half) && Math.abs(n[t]) > 0.6) { const d = 2 * o.half[t], Fp = R.punch * (w.wall ? MORTAR : 1) * o.k.s * d * Math.PI * (2 * h.r + d); x = Math.max(x, mine / (Fp * d / 3), h.F / Fp); }
    if (x < 1 && x > 0.3) o.worn = Math.min(0.85, o.worn + 0.3 * x * x);       // it held, but it is not what it was
    return x;
  }
  // Bending, squeezing and shear in a lump, at the few sections prepared for it. The loads on the near side of a section have to be carried
  // across it. What lies flat on something passes its load straight down wherever that reaches across the section: only the rest has to bend it.
  function strainLump(o: Block | Chunk, cuts: Cut[], alpha: number, hit: boolean): Cut | null {
    const inv = qinv(o.wr), home: Vec3 = isChunk(o) ? o.home : [0, 0, 0], mid = add(home, o.cm), r0 = ruleOf.get(o.mat)!, k0 = o.k.s, joint = !isChunk(o) && WALLS[o.kind] ? MORTAR : 1, ft = (/crush/.test(o.mat.limit) ? r0.flex ?? o.mat.strength / 8 : o.mat.strength) * k0 * joint, fc = (o.mat.comp ?? o.mat.strength) * k0, fv = o.mat.shear * k0, rho = isChunk(o) ? o.from.rho : o.mass / (o.dims[0] * o.dims[1] * o.dims[2]);
    const L: { p: Vec3; f: Vec3; m: Vec3 | null; g: number }[] = [], pads = new Map<number, { n: Vec3; list: number[]; at?: { c: Vec3; t: Vec3; len: number; wide: number } }>(), F: Vec3 = [0, 0, 0], M: Vec3 = [0, 0, 0];
    const put = (p: Vec3, f: Vec3, m: Vec3 | null, g: number) => { L.push({ p, f, m, g }); const c = cross(sub(p, mid), f); for (let i = 0; i < 3; i++) { F[i] += f[i]; M[i] += c[i] + (m ? m[i] : 0); } };
    for (const c of o.cs) { const g = c.other === -3 ? 0 : c.other === -2 ? -2 : c.other; put(add(qrot(inv, sub(c.p, o.wp)), home), qrot(inv, c.f), null, g); if (g) { const e = pads.get(g); if (e) e.list.push(L.length - 1); else pads.set(g, { n: unit(qrot(inv, c.f)), list: [L.length - 1] }); } }
    for (const l of o.links) { const sg = l.a === o ? 1 : -1, g = -1000 - l.id, p = add(qrot(inv, sub(linkPoint(l), o.wp)), home), n = qrot(inv, qrot(l.a.wr, l.na)); put(p, qrot(inv, [sg * l.Fi[0], sg * l.Fi[1], sg * l.Fi[2]]), qrot(inv, [sg * l.Mi[0], sg * l.Mi[1], sg * l.Mi[2]]), g); pads.set(g, { n, list: [L.length - 1], at: { c: p, t: qrot(inv, qrot(l.a.wr, l.ta)), len: l.len, wide: l.wide } }); }
    if (!L.length) return null; const a = scale(F, 1 / o.mass), al = mv(inv3(o.J), M); let worst: Cut | null = null, go: Cut | null = null;
    for (const c of cuts) {
      const f: Vec3 = [0, 0, 0], m: Vec3 = [0, 0, 0], load = (p: Vec3, q: Vec3, mo: Vec3 | null) => { const x = cross(sub(p, c.c), q); for (let i = 0; i < 3; i++) { f[i] += q[i]; m[i] += x[i] + (mo ? mo[i] : 0); } }, free: { n: Vec3; F: Vec3; lo: Vec3; hi: Vec3 }[] = [], skip = new Set<number>();
      pads.forEach((e, g) => {                              // things it lies against on both sides of this section
        if (Math.abs(dot(e.n, c.ax)) > 0.5) return; let lo: Vec3 | null = null, hi: Vec3 | null = null; const ends: Vec3[] = e.at ? [-0.5, 0.5].flatMap((i) => [-0.5, 0.5].map((j) => add(e.at!.c, add(scale(e.at!.t, i * e.at!.len), scale(cross(e.n, e.at!.t), j * e.at!.wide))))) : e.list.map((i) => L[i].p);
        for (const p of ends) { if (!lo || dot(p, c.ax) < dot(lo, c.ax)) lo = p; if (!hi || dot(p, c.ax) > dot(hi, c.ax)) hi = p; } if (!lo || !hi || dot(lo, c.ax) > c.at - 0.01 || dot(hi, c.ax) < c.at + 0.01) return;
        const S: Vec3 = [0, 0, 0]; for (const i of e.list) for (let j = 0; j < 3; j++) S[j] += L[i].f[j]; free.push({ n: unit(S), F: S, lo, hi }); skip.add(g);
      });
      for (const l of L) if (!skip.has(l.g) && dot(l.p, c.ax) < c.at) load(l.p, l.f, l.m);
      const mm = rho * c.m, ac = scale(add(a, cross(al, sub(c.mc, mid))), -mm); load(c.mc, ac, scale(mv(c.J, al), -rho));
      for (const e of free) {                                // as much of what they push with as this side needs, where it is needed
        const R0 = len(e.F); if (!(R0 > 0)) continue; const need = -dot(f, e.n), s = clamp(need, 0, R0); if (!(s > 0)) continue; const arm = cross(c.ax, e.n), mo = dot(m, arm) / (dot(arm, arm) || 1), lo = dot(e.lo, c.ax) - c.at, x = clamp(-mo / s, lo, 0), P = add(c.c, scale(c.ax, x)); load(P, scale(e.n, s), null);
        // and square to that it is held on the middle of the face it presses on
        const y = cross(c.ax, arm), my = dot(m, c.ax); void y; void my;
      }
      const r = across(c, f, m), ut = r.pull / ft, uc = r.press / fc, us = r.shear / fv, u = Math.max(ut, uc, us); c.u += alpha * (u - c.u); const now = hit ? Math.max(u, c.u) : c.u;
      c.how = us >= ut && us >= uc ? 2 : uc > ut ? 1 : 0; c.s = c.how === 2 ? r.shear : c.how === 1 ? r.press : r.pull; c.hot = now >= 1 ? c.hot + DT * Math.min(now * now, 80) : Math.max(0, c.hot - DT / 2);
      if (!worst || c.u > worst.u) worst = c; if (c.hot > SNAP_HOLD * (o.mat.ductile ? 8 : 1) && (!go || now > go.u)) go = c;
    }
    if (worst && worst.u > o.maxUtil) { o.maxUtil = Math.min(U_MAX, worst.u); o.sigma = worst.s; } if (isChunk(o)) o.worst = worst; return go;
  }
  // Screws and nails in burning timber lead the heat in along themselves, and the wood that holds them chars: they let go long before the timber does.
  // What is left of them after so many minutes is exp(-0.08 t), EN 1995-1-2, 6.2.2.1 (the reduced load method for nails and screws). The code vouches for that for twenty
  // minutes and no longer: after those they go quickly.
  const charred = (l: Link) => { const t = Math.max(l.a.fire?.mins ?? 0, l.b?.fire?.mins ?? 0); return t > 0 ? Math.exp(-0.08 * t - (t > 20 ? 0.25 * (t - 20) : 0)) : 1; };
  // Rolling resistance: a round bar lying on something loses spin about its own axis at a steady rate, as a real tube does on a
  // real floor, so it stays where it is put and rolls to a stop instead of wandering off. It still rolls down a slope of more than a degree or so.
  function rolling() {
    for (const o of objects) {
      if (!isMember(o) || !o.roll || o.held || o.cl.parts.length > 1 || o.cl.anchored || o.cl.calm) continue;
      const w = o.cl.w, ax = qrot(o.wr, [1, 0, 0]), spin = dot(w, ax); if (!spin || Math.abs(ax[1]) > 0.7) continue;       // standing on end
      const d = -Math.sign(spin) * Math.min(Math.abs(spin), ROLL * G / o.roll * DT); o.cl.w = [w[0] + ax[0] * d, w[1] + ax[1] * d, w[2] + ax[2] * d]; o.cl.body.setAngvel(xyz(o.cl.w), false);
    }
  }
  // The contact solver is good but not honest: handed something it cannot resolve in one step (thirty tonnes set down on a seven-kilo joist,
  // parts that overlapped while they were fixed together and have just come loose) it pushes them apart with speed that came from nowhere.
  // So its books are checked. Within a pile of things that touch, what some gain others must have lost, or gravity, wind or the moving ground
  // must have given; and a thing cannot be knocked faster than something heavy enough was moving. All of it is measured against the ground.
  const heat = (cl: Cluster, v: Vec3, w: Vec3) => { const u = sub(v, gv), l = qrot(qinv(cl.r), w); return 0.5 * cl.m * dot(u, u) + 0.5 * dot(l, mv(cl.I, l)); };
  const cap = (cl: Cluster) => {                             // nothing in here moves faster than this, or spins faster than its size allows
    const sv = len(cl.v); let hit = false; if (sv > MAX_V) { cl.v = [cl.v[0] * MAX_V / sv, cl.v[1] * MAX_V / sv, cl.v[2] * MAX_V / sv]; hit = true; }
    let reach = 0.05; for (const o of cl.parts) reach = Math.max(reach, len(o.lp) + Math.max(o.half[0], o.half[1], o.half[2]));
    const sw = len(cl.w), spin = Math.min(MAX_W, MAX_TIP / reach); if (sw > spin) { cl.w = [cl.w[0] * spin / sw, cl.w[1] * spin / sw, cl.w[2] * spin / sw]; hit = true; }
    if (hit) { cl.body.setLinvel(xyz(cl.v), false); cl.body.setAngvel(xyz(cl.w), false); }
  };
  // (what a small thing does as it spins reaches no further than its own edge)
  const lever = (cl: Cluster, r: Vec3): Vec3 => { if (cl.parts.length > 1) return r; const h = cl.parts[0].half, l = len(r), m = hyp3(h[0], h[1], h[2]); return l > m ? scale(r, m / l) : r; };
  function honest(awake: Set<Cluster>) {
    const seen = new Set<Cluster>();
    awake.forEach((s) => {
      if (seen.has(s)) return; const pile = island(s, seen); if (pile.some((cl) => cl.parts[0].held)) return;
      let gain = 0, lost = 0, slack = 0; const books = pile.map((cl) => {
        const e0 = heat(cl, cl.pv, cl.pw), e1 = heat(cl, cl.v, cl.w); let W = -cl.m * G * DT * (cl.v[1] + cl.pv[1]) / 2, push = 0.01, live = 0;            // (push: what overlapping things may come apart with, m/s)
        for (const o of cl.parts) { const more = borne.get(o); if (o.ext.length || more) { const v = speedOf(o); for (const l of [o.ext, more]) if (l) for (const e of l) { W += Math.max(0, dot(e.f, v)) * DT; live += e.F; } } o.touch.forEach((p) => { const m = p.a === o ? p.b : p.a; if (p.deep > 0.004) push = Math.max(push, 0.12 * Math.sqrt(Math.min(1, (m && !m.cl.anchored ? m.cl.m : 500) / cl.m)));      // (and a splinter does not lift a house)
          if ((p.meet.deck || m?.cl.rides) && deck) for (const c of p.a === o ? p.fa : p.fb) { W += Math.max(0, dot(c.f, deckV(c.p))) * DT; live += 0.2 * c.F; }
          if (m?.cl.anchored && m.el) push = Math.max(push, 1.2 * hyp3(m.el.v[0], m.el.v[1], m.el.v[2])); }); }
        const d = e1 - e0 - W; if (d > 0) gain += d; else lost -= d; slack += 0.5 * cl.m * push * push; return { cl, e0, e1, W, d, live: live / cl.m * DT };
      });
      const k = gain > lost + slack ? (lost + slack) / gain : 1;
      for (const x of books) {
        const cl = x.cl; let f = x.d > 0 && k < 1 ? Math.sqrt(Math.max(0, x.e0 + x.W + k * x.d) / Math.max(x.e1, 1e-9)) : 1;
        // Squeezed between two things that close on it, a piece can shoot out faster than they move, but friction stops that where the wedge is
        // shallow, so it is never by much; and a push cannot leave anything faster than what pushed it. What it touches is asked how fast it was going there.
        // Nor does anything in a heap bounce: thrown back the way it came, it keeps a tenth of its speed and whatever its neighbours give it.
        const u0 = sub(cl.pv, gv), u = sub(cl.v, gv), now = len(u) * f, was = len(u0), back = dot(u, u0) < 0 && now > 0.05, spun = dot(cl.w, cl.pw) < 0 && len(cl.w) > 0.1; let turn = 1;
        if (now > was + 0.15 || back || spun) {
          let most = was + 0.15 + 1.5 * x.live, near = 0, keep = 0.1, size = 0.05, met = 0; const c = add(cl.t, qrot(cl.r, cl.com));
          for (const o of cl.parts) {
            keep = Math.max(keep, o.bounce + 0.07); size = Math.max(size, o.half[0], o.half[1], o.half[2]);
            o.touch.forEach((p) => {
              if (!p.felt) return; met++; const m = p.a === o ? p.b : p.a; if (!m) { if (p.meet.deck && deck) { const v = len(sub(deckV(c), gv)); near = Math.max(near, v); most = Math.max(most, 1.3 * v + 0.15 + 1.5 * x.live); } return; } const y = m.cl; let sp = y.anchored ? (m.el ? hyp3(m.el.v[0], m.el.v[1], m.el.v[2]) : 0) + (y.rides ? len(sub(ridden(y, c), gv)) : 0) : len(sub(add(y.pv, cross(y.pw, lever(y, sub(c, add(y.t, qrot(y.r, y.com)))))), gv)); if (isMember(m) && m.defl > 1e-4) sp += Math.max(Math.abs(m.kvz[NS >> 1]), Math.abs(m.kvy[NS >> 1])) * m.L * m.L / 9;
              if (!y.anchored) sp *= Math.min(1, 2 * y.m / (y.m + cl.m)); near = Math.max(near, sp); if (sp > 0.05) most = Math.max(most, 1.6 * sp + 0.15 + 1.5 * x.live);      // (a heavy thing hardly notices a light one)
            });
          }
          if (now > most) f *= most / now;
          if (back && met) { const lim = keep * was + 1.1 * near + 0.05 + 1.5 * x.live; if (now > lim) f = Math.min(f, f * lim / now); }
          if (spun && met) { const lim = keep * len(cl.pw) + (1.1 * near + 0.05 + 1.5 * x.live) / size, w1 = len(cl.w) * f; if (w1 > lim) turn = lim / w1; }
        }
        if (turn < 0.999 && f >= 0.999) { cl.w = [cl.w[0] * turn, cl.w[1] * turn, cl.w[2] * turn]; cl.body.setAngvel(xyz(cl.w), false); } else if (turn < 0.999) cl.w = [cl.w[0] * turn, cl.w[1] * turn, cl.w[2] * turn];
        if (f < 0.999) { cl.v = add(gv, [u[0] * f, u[1] * f, u[2] * f]); cl.w = [cl.w[0] * f, cl.w[1] * f, cl.w[2] * f]; cl.body.setLinvel(xyz(cl.v), false); cl.body.setAngvel(xyz(cl.w), false); }
        cap(cl);
      }
    });
  }
  // A crumb caught under tonnes can be driven metres in the one step before its speed is put right. It has gone no further than it could at the speed it is left with.
  function tether(cl: Cluster) {
    if (cl.parts[0].held) return; const d = sub(cl.t, cl.pt), l = len(d); if (l < 0.02) return; let reach = 0.05; for (const o of cl.parts) reach = Math.max(reach, len(o.lp)); const most = (Math.max(len(cl.v), len(cl.pv)) + reach * Math.max(len(cl.w), len(cl.pw))) * DT * 1.15 + 0.012; if (l <= most) return;
    const r = qnorm(qmul(qturn(scale(cl.w, DT)), cl.pr)), c = add(add(cl.pt, qrot(cl.pr, cl.com)), scale(cl.v, DT)); cl.r = r; cl.t = sub(c, qrot(r, cl.com)); cl.body.setTranslation(xyz(cl.t), true); cl.body.setRotation(cl.r, true); place(cl);
  }
  const bottom = (o: Part) => {                               // the height of the lowest point of a part, as it lies now
    let y = Infinity; if (isMember(o)) { for (const k of [0, NS >> 1, NS]) for (const h of o.sec.hull) y = Math.min(y, memberPoint(o, k, h[0], h[1])[1]); return y; }
    for (const f of o.feel) { if (f.v) { for (const v of f.v) y = Math.min(y, o.wp[1] + qrot(o.wr, v)[1]); continue; } const q = qmul(o.wr, f.q), c = add(o.wp, qrot(o.wr, f.c)); y = Math.min(y, c[1] - Math.abs(qrot(q, [f.h[0], 0, 0])[1]) - Math.abs(qrot(q, [0, f.h[1], 0])[1]) - Math.abs(qrot(q, [0, 0, f.h[2]])[1])); } return y;
  };
  // Pressed hard enough something thin can be pushed so far into the floor that the solver would let it out at the bottom. The floor is solid: it is put back on top.
  function afloat(cl: Cluster) {
    // (on open land, which slopes, it is enough that its middle does not get under the ground)
    if (landAt) { let c: Vec3 = [0, 0, 0]; for (const o of cl.parts) c = add(c, add(o.wp, qrot(o.wr, o.feel[0]?.c ?? o.off))); c = scale(c, 1 / cl.parts.length); if (Math.abs(c[0]) > LEVEL[0] || Math.abs(c[2]) > LEVEL[1]) { const up = gp[1] + landAt(c[0], c[2]) - 0.12 - c[1]; if (up <= 0 || cl.parts[0].held) return; cl.t = [cl.t[0], cl.t[1] + up + 0.1, cl.t[2]]; if (cl.v[1] < gv[1]) { cl.v = [cl.v[0], gv[1], cl.v[2]]; cl.body.setLinvel(xyz(cl.v), true); } cl.body.setTranslation(xyz(cl.t), true); place(cl); return; } }
    if (cl.t[1] > gp[1] + 0.6 || cl.parts[0].held) return; let low = Infinity, thin = Infinity; for (const o of cl.parts) { const h = worldHalfHeight(o); low = Math.min(low, o.wp[1] - h); thin = Math.min(thin, o.half[0], o.half[1], o.half[2]); }
    const most = Math.max(0.012, Math.min(0.08, 0.7 * thin)); let under = gp[1] - low; if (under < most) return;
    low = Infinity; for (const o of cl.parts) low = Math.min(low, bottom(o)); under = gp[1] - low; if (under < most) return;      // (that was its box; this is its real shape)
    cl.t = [cl.t[0], cl.t[1] + under - 0.002, cl.t[2]]; if (cl.v[1] < gv[1]) { cl.v = [cl.v[0], gv[1], cl.v[2]]; cl.body.setLinvel(xyz(cl.v), true); } cl.body.setTranslation(xyz(cl.t), true); place(cl);
  }
  // Nor does anything go through the platform of a crane once that has been dropped: what was on it and has been driven into it in this step, is put back on top.
  function aboard(cl: Cluster) {
    if (!raft || cl === raft.o.cl || cl.anchored || cl.parts[0].held) return; const R0 = raft.o, h = raft.half, back = qinv(R0.wr), inside = (p: Vec3): Vec3 => qrot(back, sub(p, R0.wp)), c = add(cl.t, qrot(cl.r, cl.com)), c1 = inside(c); if (c1[1] > h[1] + 6 || c1[1] < -h[1] - 1) return;
    const was = qrot(qinv(R0.cl.pr), sub(add(cl.pt, qrot(cl.pr, cl.com)), R0.cl.pt)); if (was[1] < h[1] * 0.35) return; let low = h[1], thin = Infinity;      // (what was below it, or beside it, stays there)
    const see = (p: Vec3) => { const x = inside(p); if (Math.abs(x[0]) < h[0] - 0.02 && Math.abs(x[2]) < h[2] - 0.02 && x[1] < low) low = x[1]; }, n = qrot(R0.wr, [0, 1, 0]);
    for (const o of cl.parts) {
      const m = inside(add(o.wp, qrot(o.wr, o.off))), e = hyp3(o.half[0], o.half[1], o.half[2]); if (m[1] - e > low || Math.abs(m[0]) > h[0] + e || Math.abs(m[2]) > h[2] + e) continue; thin = Math.min(thin, o.half[0], o.half[1], o.half[2]);
      if (isMember(o)) { for (const k of [0, NS >> 1, NS]) for (const q of o.sec.hull) see(memberPoint(o, k, q[0], q[1])); continue; }
      for (const f of o.feel) { if (f.v) { for (const v of f.v) see(add(o.wp, qrot(o.wr, v))); continue; } const q = qmul(o.wr, f.q), p = add(o.wp, qrot(o.wr, f.c)); for (let i = 0; i < 8; i++) see(add(p, qrot(q, [i & 1 ? f.h[0] : -f.h[0], i & 2 ? f.h[1] : -f.h[1], i & 4 ? f.h[2] : -f.h[2]]))); }
    }
    const under = h[1] - low; if (under < Math.max(0.012, Math.min(0.06, 0.7 * thin))) return; cl.t = add(cl.t, scale(n, under - 0.002)); const slow = dot(sub(cl.v, add(R0.cl.v, cross(R0.cl.w, sub(c, R0.wp)))), n);
    if (slow < 0) { cl.v = sub(cl.v, scale(n, slow)); cl.body.setLinvel(xyz(cl.v), true); } cl.body.setTranslation(xyz(cl.t), true); place(cl);
  }
  // how fast the point P of an assembly was moving before the last step
  const before = (o: Part | null, P: Vec3, m?: Meet): Vec3 => (!o ? footOf(m, P) : o.cl.anchored ? ridden(o.cl, P) : add(o.cl.pv, cross(o.cl.pw, sub(P, add(o.cl.t, qrot(o.cl.r, o.cl.com))))));

  // ================= blows =================
  // The contact solver takes an assembly for one rigid body, and one fixed to the ground for an immovable one: whatever hits it is stopped
  // dead within the step. Really the part that is hit gives, as much as its own mass and what it is fixed to let it, and the two slow down
  // together. The structural model knows how readily it gives, and so what the two really passed to one another in the step; the rest of the push is taken back.
  const whole = (cl: Cluster, P: Vec3, n: Vec3) => { const r = sub(P, add(cl.t, qrot(cl.r, cl.com))), c = qrot(qinv(cl.r), cross(r, n)); return 1 / cl.m + dot(c, mv(cl.Ii, c)); };      // the same for a whole assembly as one rigid body
  const mobility = (o: Part, P: Vec3, n: Vec3): number => {                     // change of speed at P along n, for a unit of impulse there
    const cl = o.cl;
    if (cl.parts.length < 2 && !cl.anchored) return whole(cl, P, n);
    if (!cl.st) return 1 / o.mass; if (!o.lax || beat - o.laxAt > 24) { o.lax = cl.st.gives(cl.parts.indexOf(o)); o.laxAt = beat; }
    const inv = qinv(cl.r), f = qrot(inv, n), m = cross(qrot(inv, sub(P, add(o.wp, qrot(o.wr, o.cm)))), f), g = [f[0], f[1], f[2], m[0], m[1], m[2]]; let s = 0;
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) s += g[i] * o.lax[6 * i + j] * g[j];
    return Math.max(s, 1e-9);
  };
  // how fast the point P of a part was moving before the last step and would have gone on, with nothing touching it
  const heading = (o: Part | null, P: Vec3, m?: Meet): Vec3 => {
    if (!o) return footOf(m, P); const cl = o.cl; let v = before(o, P); if (!cl.anchored) v = [v[0], v[1] - G * DT, v[2]];
    if (o.el && (cl.parts.length > 1 || cl.anchored)) { const e = o.el, r = sub(P, add(o.wp, qrot(o.wr, o.cm))), l = (k: number): Vec3 => qrot(cl.r, [e.v[k] + DT * e.a[k], e.v[k + 1] + DT * e.a[k + 1], e.v[k + 2] + DT * e.a[k + 2]]); v = add(v, add(l(0), cross(l(3), r))); if (!cl.anchored) v = [v[0], v[1] + G * DT, v[2]]; }
    return v;
  };
  // What stands against a push at P along n: how readily it gives (S), how fast it was coming the other way (v), and how much of S is that of
  // an assembly that has been carrying the push already. A loose part with something behind it passes the push on to that: a board
  // squeezed between a house and a joist weighs next to nothing, but it does not get out of the way.
  function behind(o: Part, P: Vec3, n: Vec3, from: Meet, depth: number): { S: number; v: number; held: number; caught: boolean } {
    const S0 = mobility(o, P, n), v0 = -dot(heading(o, P), n); if (o.cl.parts.length > 1 || o.cl.anchored) return { S: S0, v: v0, held: S0, caught: false }; if (depth > 3) return { S: S0, v: v0, held: 0, caught: false };
    let w = 1 / S0, wv = v0 * w, hold = 0, caught = false; const seen = new Set<Meet>([from]);
    o.touch.forEach((q) => {
      const m = q.meet; if (seen.has(m)) return; seen.add(m); const at = push(m); if (!at || !(m.F > 0)) return; const mine = m.a === o, on = mine ? dot(at.n, n) : -dot(at.n, n); if (on > -0.4) return;      // only what pushes back against it
      const other = mine ? m.b : m.a, x = other ? behind(other, at.P, n, m, depth + 1) : { S: 1e-9, v: -dot(footOf(m, at.P), n), held: 0 }, k = 1 / x.S; caught = true; w += k; wv += x.v * k; hold += x.held * k * k;
    });
    return { S: 1 / w, v: wv / w, held: hold / (w * w), caught };
  }
  // where two parts push on one another, taken together, and which way (on the first of the two)
  function push(m: Meet): { P: Vec3; n: Vec3 } | null {
    const P: Vec3 = [0, 0, 0], f: Vec3 = [0, 0, 0]; let F = 0;
    m.pairs.forEach((p) => { for (const c of p.fa) { F += c.F; for (let k = 0; k < 3; k++) { P[k] += c.p[k] * c.F; f[k] += c.f[k]; } } });
    m.F = F; if (!(F > 1e-6) || len(f) < 1e-9) return null; return { P: [P[0] / F, P[1] / F, P[2] / F], n: unit(f) };
  }
  // Weights w of points at (X, Y), changed as little as can be so that their middle comes to lie at 0: each is multiplied by exp(a x + b y), and a and b are found by Newton's method.
  function evenly(w: number[], X: number[], Y: number[]) {
    const n = w.length, w0 = w.slice(); let R = 0, a = 0, b = 0; for (let i = 0; i < n; i++) R = Math.max(R, Math.abs(X[i]), Math.abs(Y[i])); if (R < 1e-4) return;
    for (let k = 0; k < 14; k++) {
      let s = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0; for (let i = 0; i < n; i++) { const q = w[i], u = X[i], v = Y[i]; s += q; x += q * u; y += q * v; xx += q * u * u; yy += q * v * v; xy += q * u * v; }
      x /= s; y /= s; if (hyp2(x, y) < 2e-3 * R) return; const least = 1e-4 * R * R, A = xx / s - x * x + least, C = yy / s - y * y + least, B = xy / s - x * y, det = A * C - B * B; let da = (B * y - C * x) / det, db = (B * x - A * y) / det;
      const far = R * hyp2(da, db); if (far > 2.5) { da *= 2.5 / far; db *= 2.5 / far; } a += da; b += db; let top = -Infinity; for (let i = 0; i < n; i++) top = Math.max(top, a * X[i] + b * Y[i]); for (let i = 0; i < n; i++) w[i] = w0[i] * Math.exp(a * X[i] + b * Y[i] - top);
    }
  }
  function share(m: Meet) {
    const built = (o: Part | null) => !!o && (o.cl.parts.length > 1 || o.cl.anchored || o.cl.asleep) && !o.held; let at = push(m); if (!at) { m.Fw = 0; return; }
    if (m.a?.held || m.b?.held) { cutTo(m, 0); m.Fw = 0; return; }               // still on the crane: it feels for the ground, and nothing carries it yet
    if (!built(m.a) && !built(m.b)) { m.Fw = m.F; return; }
    const speed = (P: Vec3, n: Vec3) => -dot(sub(heading(m.a, P, m), heading(m.b, P, m)), n); const light = Math.min(m.a && !m.a.cl.anchored ? m.a.cl.m : Infinity, m.b && !m.b.cl.anchored ? m.b.cl.m : Infinity), fast = speed(at.P, at.n);
    if (fast > 0.25 || m.F > 1.5 * m.Fw + 4 * light * G + 200) m.live = fast > 0.25 ? 24 : 6; if (m.live <= 0) { m.Fw = m.F; return; } m.live--;
    // Over the patch where they meet, a rigid-body solver may put the push anywhere; really it is spread by how far each point is pressed in. But its middle is where the two were
    // stopped, and stays there: a sofa stands on its four feet, not on the one that is pressed in deepest, however crooked it came down.
    const list: [Contact, Contact | undefined][] = []; m.pairs.forEach((p) => p.fa.forEach((c, i) => list.push([c, p.fb[i]])));
    if (list.length > 1) {
      let top = -Infinity, sum = 0; for (const [x] of list) top = Math.max(top, x.deep ?? 0); const w = list.map(([x]) => clamp(1 + ((x.deep ?? 0) - top) / 1e-3, 0.03, 1)), e1 = unit(Math.abs(at.n[1]) < 0.8 ? cross([0, 1, 0], at.n) : cross([1, 0, 0], at.n)), e2 = cross(at.n, e1), mid = at.P, off = list.map(([x]) => sub(x.p, mid)); if (list.length > 2) evenly(w, off.map((d) => dot(d, e1)), off.map((d) => dot(d, e2))); for (const x of w) sum += x;
      const F = m.F; list.forEach(([x, y], i) => { const k = x.F > 0 ? F * w[i] / sum / x.F : 0; for (const c of [x, y]) if (c) { c.f = [c.f[0] * k, c.f[1] * k, c.f[2] * k]; c.F *= k; } }); at = push(m); if (!at) { m.Fw = 0; return; }
    }
    const { P, n } = at, back: Vec3 = [-n[0], -n[1], -n[2]], A = m.a ? behind(m.a, P, n, m, 0) : null, B = m.b ? behind(m.b, P, back, m, 0) : null;
    const close = (A ? A.v : -dot(footOf(m, P), n)) + (B ? B.v : -dot(footOf(m, P), back)), Sa = A ? A.S : 0, Sb = B ? B.S : 0, held = (A ? A.held : 0) + (B ? B.held : 0), J = (close + held * m.Fw * DT) / (Sa + Sb);
    // And it cannot come on faster than the softer of the two is squeezed: sand, a tyre, a mattress take several steps over it (Hertz: a patch of radius a on stuff of stiffness E pushes back 2aE for every metre it is pressed in)
    const E = 1 / (1 / stiff(m.a) + 1 / stiff(m.b)); let r = clamp(J / (m.F * DT), 0, 1); if (E < 3e8) { let far = 0.06; for (const [x] of list) far = Math.max(far, 2 * len(sub(x.p, P))); const most = m.Fw + 0.7 * far * E * Math.max(0, close) * DT + 0.2 * light * G; if (most < r * m.F) r = most / m.F; }
    m.met = close + held * m.Fw * DT; m.ca = !!A?.caught; m.cb = !!B?.caught; if (r < 0.98) cutTo(m, r); m.Fw = m.F;
  }
  // The solver moved each body on by the speed it had left it with. With some of its speed given back it has gone that much further.
  const late = new Set<Cluster>();
  function catchUp() {
    late.forEach((cl) => {
      if (!clusters.has(cl) || cl.anchored) return; cap(cl);
      const e = sub(cl.v, cl.dv), g = sub(cl.w, cl.dw), d: Vec3 = [e[0] * DT, e[1] * DT, e[2] * DT], turn = qturn([g[0] * DT, g[1] * DT, g[2] * DT]), c = qrot(cl.r, cl.com), m = qrot(turn, c);
      cl.t = [cl.t[0] + d[0] + c[0] - m[0], cl.t[1] + d[1] + c[1] - m[1], cl.t[2] + d[2] + c[2] - m[2]]; cl.r = qnorm(qmul(turn, cl.r)); cl.body.setTranslation(xyz(cl.t), true); cl.body.setRotation(cl.r, true); place(cl);
    });
    late.clear();
  }
  // Something jammed between two parts of a house pushes them apart with great forces that cancel, and moves the house nowhere. So what two assemblies do to one
  // another is added up over all the places where they touch: if most of it cancels, there is nothing to give back.
  const nets = new Map<string, { f: Vec3; sum: number; n: number }>(), netKey = (a: Cluster, b: Cluster) => (a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`);
  function jams(busy: Set<Meet>) {
    nets.clear(); busy.forEach((m) => { if (!m.a || !m.b || m.a.cl.parts.length + m.b.cl.parts.length < 3) return; const k = netKey(m.a.cl, m.b.cl), d = m.a.cl.id < m.b.cl.id ? 1 : -1; let x = nets.get(k); if (!x) nets.set(k, (x = { f: [0, 0, 0], sum: 0, n: 0 })); x.n++; m.pairs.forEach((p) => { for (const c of p.fa) { x!.sum += c.F; for (let i = 0; i < 3; i++) x!.f[i] += d * c.f[i]; } }); });
  }
  const jammed = (m: Meet) => { if (!m.a || !m.b) return false; const x = nets.get(netKey(m.a.cl, m.b.cl)); return !!x && x.n > 1 && len(x.f) < 0.6 * x.sum; };
  // Only the share r of this push was really passed: each of the two gets the rest of it back, up to the speed it had before they met. A loose
  // piece caught between two heavier things gets nothing: it goes along with them, and would only be flung about by the difference of two great pushes.
  function cutTo(m: Meet, r: number, exact = false) {       // exact: nothing else had a hand in it, whatever it looks like
    const at = push(m); if (!at) return; const jam = !exact && jammed(m);
    for (const [o, caught, d] of [[m.a, m.ca, at.n], [m.b, m.cb, [-at.n[0], -at.n[1], -at.n[2]]]] as [Part | null, boolean, Vec3][]) {
      if (!o || caught || o.cl.anchored || o.cl.asleep || (jam && o.cl.m > 2 * (o === m.a ? m.b! : m.a!).cl.m)) continue; const cl = o.cl, slowed = dot(sub(moving(o, at.P), heading(o, at.P)), d), mid = add(cl.t, qrot(cl.r, cl.com)), J: Vec3 = [0, 0, 0], T: Vec3 = [0, 0, 0];
      // (what the solver's push did to it there: its points may face different ways, and off its middle they turn it as well)
      m.pairs.forEach((p) => { for (const c of o === m.a ? p.fa : p.fb) { const t = cross(sub(c.p, mid), c.f); for (let k = 0; k < 3; k++) { J[k] += c.f[k] * DT; T[k] += t[k] * DT; } } }); const did = dot(add(scale(J, 1 / cl.m), cross(qrot(cl.r, mv(cl.Ii, qrot(qinv(cl.r), T))), sub(at.P, mid))), d);
      const q = exact ? (1 - r) * DT : did > 1e-9 ? clamp(slowed / ((1 - r) * did), 0, 1) * (1 - r) * DT : 0; if (!(q > 0)) continue;
      m.pairs.forEach((p) => { for (const c of o === m.a ? p.fa : p.fb) cl.body.applyImpulseAtPoint({ x: -c.f[0] * q, y: -c.f[1] * q, z: -c.f[2] * q }, xyz(c.p), true); });
      const v = cl.body.linvel(), w = cl.body.angvel(), v0 = Math.max(len(cl.pv), len(cl.v)) + 0.03, w0 = Math.max(len(cl.pw), len(cl.w)) + 0.3; if (!late.has(cl)) { late.add(cl); cl.dv = cl.v; cl.dw = cl.w; } cl.v = [v.x, v.y, v.z]; cl.w = [w.x, w.y, w.z];
      // (never more than it had: wedged between several faces a splinter would be shot out by the sum of what each gives back)
      const x = len(cl.v), y = len(cl.w); if (x > v0 || y > w0) { if (x > v0) cl.v = scale(cl.v, v0 / x); if (y > w0) cl.w = scale(cl.w, w0 / y); cl.body.setLinvel(xyz(cl.v), true); cl.body.setAngvel(xyz(cl.w), true); }
    }
    m.pairs.forEach((p) => { for (const list of [p.fa, p.fb]) for (const c of list) { c.f = [c.f[0] * r, c.f[1] * r, c.f[2] * r]; c.F *= r; } p.F *= r; }); m.F *= r;
  }
  const moving = (o: Part | null, P: Vec3): Vec3 => {                          // how fast the point P of a part moves now
    if (!o) return gv; const cl = o.cl, v = cl.anchored ? ridden(cl, P) : add(cl.v, cross(cl.w, sub(P, add(cl.t, qrot(cl.r, cl.com)))));
    return o.el && (cl.parts.length > 1 || cl.anchored) ? add(v, add(qrot(cl.r, [o.el.v[0], o.el.v[1], o.el.v[2]]), cross(qrot(cl.r, [o.el.v[3], o.el.v[4], o.el.v[5]]), sub(P, add(o.wp, qrot(o.wr, o.cm)))))) : v;
  };
  // ================= vehicles =================
  // Which blocks of a car a push comes through, and how much of each of their faces it covers. n: the way it pushes the car.
  interface Struck { c: Crush; s: number; share: number; P: Vec3; cos: number; gap: number; late: number }          // gap: how far apart they still were when the step began; late: the part of the step they are then in touch
  function struck(o: Block | Chunk, car: Car, m: Meet, n: Vec3, go: number): Struck[] {
    const q = qrot(qinv(o.wr), n), home = homeOf(o), seen = new Map<Crush, { s: number; lo: Vec3; hi: Vec3; gap: number }>();
    m.pairs.forEach((p) => {
      const mine = m.a === o, h = (mine ? p.c1 : p.c2).handle, sh = o.shapes.find((x) => x.c?.handle === h); if (!sh || sh.cell === undefined) return; const c = car.cells[sh.cell], s = sideOf(c, q); if (s < 0) return;
      world.contactPair(p.c1, p.c2, (mf, flipped) => {
        for (let i = 0; i < mf.numContacts(); i++) { const gap = mf.contactDist(i); if (gap > 0.008 + go) continue; const l = mine !== flipped ? mf.localContactPoint1(i) : mf.localContactPoint2(i); if (!l) continue; const at: Vec3 = [sh.p[0] + home[0] + l.x, sh.p[1] + home[1] + l.y, sh.p[2] + home[2] + l.z]; let e = seen.get(c); if (!e) seen.set(c, (e = { s, lo: [...at], hi: [...at], gap })); e.gap = Math.min(e.gap, gap); for (let k = 0; k < 3; k++) { e.lo[k] = Math.min(e.lo[k], at[k]); e.hi[k] = Math.max(e.hi[k], at[k]); } }
      });
    });
    const out: Struck[] = []; seen.forEach((e, c) => { const a = axisOf(e.s), b = boxOf(c); let share = 1; for (let k = 0; k < 3; k++) if (k !== a) share *= clamp((e.hi[k] - e.lo[k] + 0.14 + 1.6 * c.d[e.s]) / (2 * b.h[k]), 0.3, 1); out.push({ c, s: e.s, share: Math.max(0.15, share), P: add(o.wp, qrot(o.wr, sub(scale(add(e.lo, e.hi), 0.5), home))), cos: Math.max(0.5, Math.abs(q[a])), gap: Math.max(0, e.gap), late: e.gap > 0.004 && go > 0 ? clamp(1 - e.gap / go, 0.02, 1) : 1 }); }); return out;
  }
  // Two cars run into one another block by block. Where they will be at the end of this step no block of one may be inside a block of the other, looking along the push:
  // both are driven in until none is, the softer more than the harder. (Left overlapping, the blocks would push each other out sideways with the force of a press.)
  function nest(a: Block | Chunk, A: Car, b: Block | Chunk, B: Car, n: Vec3, part: number) {
    const u = unit(Math.abs(n[1]) < 0.8 ? cross([0, 1, 0], n) : cross([1, 0, 0], n)), w = cross(n, u), see = (o: Block | Chunk, car: Car) => {
      const cl = o.cl, on = late.has(cl) ? scale(sub(cl.v, cl.dv), DT) : ([0, 0, 0] as Vec3), home = homeOf(o), ax = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((e) => qrot(o.wr, e)), out: { c: Crush; m: number[]; r: number[] }[] = [];
      for (const c of car.cells) { if (c.gone) continue; const { p, h } = boxOf(c), P = add(add(o.wp, on), qrot(o.wr, sub(p, home))), l = [n, u, w]; out.push({ c, m: l.map((x) => dot(P, x)), r: l.map((x) => h[0] * Math.abs(dot(ax[0], x)) + h[1] * Math.abs(dot(ax[1], x)) + h[2] * Math.abs(dot(ax[2], x))) }); } return out;
    }, la = see(a, A), lb = see(b, B), needA = new Float64Array(la.length), needB = new Float64Array(lb.length);
    la.forEach((x, i) => lb.forEach((y, j) => { if (x.m[0] < y.m[0]) return; for (const k of [1, 2]) if (Math.abs(x.m[k] - y.m[k]) > x.r[k] + y.r[k] - 0.012) return; const d = y.m[0] + y.r[0] - (x.m[0] - x.r[0]) - 1e-3; if (d > 0) { needA[i] = Math.max(needA[i], d); needB[j] = Math.max(needB[j], d); } }));
    for (const [o, car, l, need, k, sg] of [[a, A, la, needA, part, 1], [b, B, lb, needB, 1 - part, -1]] as [Block | Chunk, Car, typeof la, Float64Array, number, number][]) {
      const q = qrot(qinv(o.wr), scale(n, sg)); let any = false; l.forEach((x, i) => { if (!(need[i] > 1e-4) || !(k > 0)) return; const s = sideOf(x.c, q); if (s < 0) return; x.c.d[s] = Math.min(x.c.d[s] + need[i] * k / Math.max(0.5, Math.abs(q[axisOf(s)])), 1.02 * x.c.most[s]); any = true; }); if (any) { car.fresh = car.pressed = true; refit(o, car); }
    }
  }
  // Two things meet, and one of them is a car (or both are). The solver has stopped them dead, as if they were blocks of iron. What is folding can push back only as
  // hard as it takes to fold it: the rest of the push is taken back, they go on into one another at the speed that is left, and the sides that were pressed go in by as much.
  // Every way they push is dealt with by itself: a wing may be scraping along what the bumper has run into.
  function crash(m: Meet) {
    if ((!carOf(m.a) && !carOf(m.b)) || !(m.F > 0) || m.a?.held || m.b?.held) return; const ways: { n: Vec3; pairs: Set<Pair>; F: number }[] = [];
    m.pairs.forEach((p) => { let n: Vec3 | null = null; world.contactPair(p.c1, p.c2, (mf, flipped) => { if (n || !mf.numContacts()) return; const q = mf.normal(), sg = flipped ? 1 : -1; n = [sg * q.x, sg * q.y, sg * q.z]; }); if (!n) return; let w = ways.find((x) => dot(x.n, n!) > 0.93); if (!w) ways.push((w = { n, pairs: new Set(), F: 0 })); w.pairs.add(p); w.F += p.F; });
    if (ways.length < 2) { fold(m, []); return; } let F = 0, peak = 0; ways.sort((a, b) => b.F - a.F); for (const w of ways) { const part: Meet = { ...m, pairs: w.pairs, F: w.F }; if (w.F > 0) fold(part, ways.filter((x) => x !== w).map((x) => x.n)); F += part.F; peak = Math.max(peak, part.peak ?? 0); } m.F = m.Fw = F; m.peak = peak;
  }
  function fold(m: Meet, others: Vec3[]) {
    const A = carOf(m.a), B = carOf(m.b), got = push(m); if (!got) return; const { P, n } = got, back: Vec3 = [-n[0], -n[1], -n[2]];
    const v0 = -dot(sub(heading(m.a, P), heading(m.b, P)), n), go = Math.max(0, v0) * DT, la = A ? struck(m.a as Block, A, m, n, go) : [], lb = B ? struck(m.b as Block, B, m, back, go) : [], ma = m.a && !m.a.cl.anchored ? m.a.cl : null, mb = m.b && !m.b.cl.anchored ? m.b.cl : null, S = (ma ? whole(ma, P, n) : 0) + (mb ? whole(mb, P, n) : 0), take = (l: Struck[], x: number) => { if (!l.length) return Infinity; let F = 0; for (const e of l) F += yields(e.c, e.s, e.share, x * e.cos) / e.cos * e.late; return F; };
    let x = 0, F = Math.min(take(la, 0), take(lb, 0)); if (F === Infinity) return; if (v0 > 0.4) for (let i = 0; i < 4; i++) { x = Math.max(0, v0 - F * DT * S) * DT / 2; F = Math.min(take(la, x), take(lb, x)); }
    if (m.F <= F) {
      // it holds. What had been bent without giving way springs back, and they part at a tenth of the speed they met with, more after a tap
      if (!((m.peak ?? 0) > 0.8) || !(S > 0)) return; const u = m.peak! * (0.09 + 0.32 * Math.exp(-m.peak! / 2.5)), J = Math.max(0, u + -dot(sub(moving(m.a, P), moving(m.b, P)), n)) / S; m.peak = 0; if (J > 0) for (const [cl, d] of [[ma, 1], [mb, -1]] as [Cluster | null, number][]) if (cl && !cl.asleep) { cl.body.applyImpulseAtPoint({ x: n[0] * J * d, y: n[1] * J * d, z: n[2] * J * d }, xyz(P), true); const v = cl.body.linvel(), w = cl.body.angvel(); cl.v = [v.x, v.y, v.z]; cl.w = [w.x, w.y, w.z]; }
      return;
    }
    const r = F / m.F; m.peak = Math.max(m.peak ?? 0, v0);
    const most = 0.45 * (1 - r) * m.F * DT; cutTo(m, r, true); m.Fw = m.F;
    // (the solver's friction went with a push that was never that big: what is left of it, over and above its share, is taken back too)
    for (const o of [m.a, m.b]) {
      if (!o || o.cl.anchored || o.cl.asleep) continue; const cl = o.cl; let d = sub(moving(o, P), heading(o, P)); for (const x of [n, ...others]) d = sub(d, scale(x, dot(d, x))); const l = len(d); if (l < 0.02) continue; const u = scale(d, 1 / l), J = -Math.min(most, (1 - r) * l / whole(cl, P, u)); if (!late.has(cl)) { late.add(cl); cl.dv = cl.v; cl.dw = cl.w; }
      cl.body.applyImpulseAtPoint({ x: u[0] * J, y: u[1] * J, z: u[2] * J }, xyz(P), true); const v = cl.body.linvel(), w = cl.body.angvel(); cl.v = [v.x, v.y, v.z]; cl.w = [w.x, w.y, w.z];
    }
    // how far each side goes in: the weaker of two cars first, and once they push back equally hard both
    const past = (e: Struck) => Math.max(0, -dot(sub(moving(m.a, e.P), moving(m.b, e.P)), n) * DT - e.gap), deep = (l: Struck[]) => l.reduce((a, e) => a + past(e), 0) / l.length; let part = la.length ? 1 : 0;
    if (la.length && lb.length) { const d = deep(la), Fa = take(la, 0), Fb = take(lb, 0), Ka = (take(la, 0.01) - Fa) / 0.01, Kb = (take(lb, 0.01) - Fb) / 0.01, first = Fa < Fb ? Math.min(d, (Fb - Fa) / Ka) : 0, second = Fb < Fa ? Math.min(d, (Fa - Fb) / Kb) : 0, rest = Math.max(0, d - first - second); part = d > 0 ? (first + rest * Kb / (Ka + Kb)) / d : 0.5; }
    if (A && B) { if (la.length && lb.length) nest(m.a as Block, A, m.b as Block, B, n, part); A.hit = Math.max(A.hit, v0); B.hit = Math.max(B.hit, v0); return; }
    for (const [car, o, l, k] of [[A, m.a, la, part], [B, m.b, lb, 1 - part]] as [Car | null, Block | Chunk, Struck[], number][]) {
      if (!car || !l.length || !(k > 0)) continue; let any = false; for (const e of l) { const d = past(e) * k * e.cos; if (d > 2e-5) { e.c.d[e.s] = Math.min(e.c.d[e.s] + d, 1.02 * e.c.most[e.s]); any = true; } }
      if (any) { car.fresh = car.pressed = true; car.hit = Math.max(car.hit, v0); refit(o, car); }
    }
  }
  // What the folding does to the rest of it. Joints in bent metal hold less, and in the end nothing; toughened glass goes when its frame is bent a hand's breadth, lamps when they are pushed in.
  function crease(car: Car, o: Block | Chunk) {
    if (car.fresh) { car.fresh = false; reshape(car); }
    const K = kitOf(o)!, cells = isChunk(o) ? o.cells : K.cells, name = (i: number) => K.spec.pieces[K.zones[cells[i].piece!].piece].n; let more = false;
    for (const b of isChunk(o) ? o.bonds : K.bonds) { if (!b.joint) continue; const i = K.zones[cells[b.b].piece!].piece === car.core ? b.a : b.b, at = b.c, s = hurtAt(car, at); car.left.set(b.tag, clamp(1.2 - s / (limitOf(name(i)) * (0.7 + 0.7 * luck(car, b.tag))), 0, 1)); }
    const seen = new Set<Solid>(); for (let i = 0; i < cells.length && !more; i++) { const c = cells[i]; if (seen.has(c.zone)) continue; seen.add(c.zone); const lim = shatters(name(i)); if (lim === Infinity || !K.cells.some((q) => q.zone === c.zone)) continue; if (hurtAt(car, c.c) > lim * (0.7 + 0.8 * luck(car, i + 7))) { popped.push([o, { cell: i } as Pane]); more = true; } }
    car.pressed = more;                                      // (one at a time: the car is a new thing after each)
  }
  // ---- how they roll
  // Every wheel stands on whatever is under it by a spring and a damper, and holds the road by its tyre: sideways as hard as it is dragged sideways, lengthways as
  // the driver or the brakes want, and both together no more than mu times what it carries.
  const pushes: { b: RAPIER.RigidBody; f: Vec3; t: Vec3 }[] = [], shove = (cl: Cluster, f: Vec3, P: Vec3) => { const t = cross(sub(P, add(cl.t, qrot(cl.r, cl.com))), f); cl.body.addForce(xyz(f), true); cl.body.addTorque(xyz(t), true); pushes.push({ b: cl.body, f, t }); };
  const unshove = () => { for (const { b, f, t } of pushes) { b.addForce({ x: -f[0], y: -f[1], z: -f[2] }, false); b.addTorque({ x: -t[0], y: -t[1], z: -t[2] }, false); } pushes.length = 0; };
  const borne = new Map<Part, Contact[]>(), stands = new Map<Car, { on: Part | null; c: Contact; w: number }[]>(), MU = 0.82;
  function roll() {
    borne.clear(); if (!garage.size) return;
    garage.forEach((o, car) => {
      if (!objects.includes(o) || carOf(o) !== car) { garage.delete(car); stands.delete(car); return; } const cl = o.cl, had = stands.get(car);
      if (cl.asleep && had && beat % 8 === 0 && had.some((x) => x.on && !objects.includes(x.on))) rouse(cl);
      if (o.held || cl.asleep || cl.anchored) { if (had && cl.asleep) lean(o, had); return; } const list: { on: Part | null; c: Contact; w: number }[] = [], up = qrot(o.wr, [0, 1, 0]), ahead = qrot(o.wr, [1, 0, 0]), home = homeOf(o), way = car.way; let turn = 0, gas = 0;
      if (way) { const side: Vec3 = [-way.d[2], 0, way.d[0]], off = dot(sub(o.wp, way.from), side), e = Math.atan2(dot(ahead, side), dot(ahead, way.d)), v = dot(cl.v, way.d); turn = clamp(1.1 * e + 0.06 * off, -0.5, 0.5); gas = clamp((way.v - v) * 2, -5, 3.5) * cl.m; }
      const live = car.wheels.filter((w) => !w.gone).length || 1;
      car.wheels.forEach((w, k) => {
        if (w.gone) return; const hub = add(o.wp, qrot(o.wr, sub(add(w.p, w.push), home))), from = add(hub, scale(up, 0.25)), reach = 0.25 + w.r; if (w.steers) w.turn += clamp(turn - w.turn, -2.5 * DT, 2.5 * DT);
        w.locked = hyp2(w.push[0], w.push[2]) > 0.09; const hit = up[1] > 0.12 ? world.castRayAndGetNormal(new R.Ray(xyz(from), { x: -up[0], y: -up[1], z: -up[2] }), reach + 0.12, true, undefined, undefined, undefined, undefined, (c) => owner.get(c.handle)?.cl !== cl && !c.isSensor()) : null;
        if (!hit) { w.on = false; w.up += (-0.11 - w.up) * 0.12; w.rate *= 0.999; w.spin += w.rate * DT; return; }
        const on = owner.get(hit.collider.handle) ?? null, h = reach - hit.timeOfImpact, Q = add(from, scale(up, -hit.timeOfImpact)), nr: Vec3 = [hit.normal.x, hit.normal.y, hit.normal.z], v = sub(moving(o, Q), moving(on, Q)), k0 = w.m * G / w.give, rise = dot(v, nr), damp = 2 * Math.sqrt(k0 * w.m) * (rise < 0 ? 0.28 : 0.5), F = Math.min(backing(on, rise), clamp(k0 * (w.give + h) + (h > 0.07 ? 14 * k0 * (h - 0.07) : 0) - damp * rise, 0, 6.5 * w.m * G));
        w.on = true; w.up = clamp(h, -0.12, 0.14); if (dot(nr, up) < 0.35) return;
        const d = qrot(qaxis(up, w.turn), ahead), f = unit(sub(d, scale(nr, dot(d, nr)))), side = cross(f, nr), vf = dot(v, f), vs = dot(v, side), most = MU * F * DT;
        let jf = w.locked ? -clamp(0.5 * vf * w.m, -most, most) : car.brake > 0 ? -clamp(0.5 * vf * w.m, -car.brake * most, car.brake * most) : gas / live * DT - clamp(vf * w.m, -0.012 * F * DT, 0.012 * F * DT), js = -clamp(0.35 * vs * w.m, -most, most); const j = hyp2(jf, js); if (j > most && j > 0) { jf *= most / j; js *= most / j; }
        const slides = w.locked || (car.brake > 0.9 && Math.abs(vf) > 0.5); w.rate = slides ? 0 : vf / w.r; w.spin += w.rate * DT;
        const J: Vec3 = [nr[0] * F * DT + f[0] * jf + side[0] * js, nr[1] * F * DT + f[1] * jf + side[1] * js, nr[2] * F * DT + f[2] * jf + side[2] * js]; shove(cl, scale(J, 1 / DT), Q);
        const c: Contact = { p: Q, f: scale(J, 1 / DT), F: len(J) / DT, other: on ? on.id : -2, deep: 0 }; list.push({ on, c, w: k });
        if (on && !on.cl.anchored && !on.cl.asleep) shove(on.cl, scale(J, -1 / DT), Q); else if (on && !on.cl.anchored && !had?.some((x) => x.on === on)) rouse(on.cl);
      });
      stands.set(car, list); lean(o, list);
    });
  }
  // A wheel cannot push a loose board harder than the board can push back: with what holds it from behind, and with its own weight until it moves as fast as the wheel.
  const backing = (on: Part | null, rise: number) => { if (!on || on.cl.anchored || on.cl.asleep) return Infinity; let held = 0; for (const o of on.cl.parts) o.touch.forEach((p) => { if (p.felt) held += p.F; }); return 1.6 * held + on.cl.m * (Math.max(0, -rise) + 0.3) / DT; };
  function lean(o: Part, l: { on: Part | null; c: Contact; w: number }[]) {
    const put = (p: Part, c: Contact) => { const x = borne.get(p); if (x) x.push(c); else borne.set(p, [c]); };
    for (const { on, c } of l) { put(o, c); if (on) put(on, { ...c, f: scale(c.f, -1), other: o.id }); }
  }

  // Nothing that is pushed can run ahead of what pushes it. If a part did in the step just taken (its fixings had begun to give, so it went
  // more easily than it promised), the push was too big, and the right one lies between nothing and that: it is narrowed down until the two
  // keep pace, which is how hard a part that is giving way still pushes back. True if the step has to be taken again.
  interface Try { lo: number; hi: number; vlo: number; vhi: number; hi2: number; vhi2: number }
  function outran(cl: Cluster, tries: Map<Meet, Try>, last: boolean): boolean {
    let any = false; const seen = new Set<Meet>();
    for (const o of cl.parts) o.touch.forEach((q) => {
      const p = q.meet; if (!(p.live > 0) || seen.has(p)) return; seen.add(p); const at = push(p), mine = p.a === o; if (!at || !(p.F * DT > 0.02)) return; const P = at.P, f: Vec3 = mine ? at.n : [-at.n[0], -at.n[1], -at.n[2]];
      const d = unit(f), J = p.F * DT, ahead = dot(sub(moving(o, P), moving(mine ? p.b : p.a, P)), d), slack = 0.05 + 0.1 * Math.abs(p.met); let t = tries.get(p);
      if (!t) { if (ahead < slack) return; tries.set(p, t = { lo: 0, hi: J, vlo: -Math.max(p.met, 0.01), vhi: ahead, hi2: 0, vhi2: 0 }); }
      else if (ahead > 0) { t.hi2 = t.hi; t.vhi2 = t.vhi; t.hi = J; t.vhi = ahead; } else { t.lo = J; t.vlo = ahead; }
      if (last ? ahead < slack : Math.abs(ahead) < slack) return;
      // Past what the fixings hold, speed grows in proportion to the push: two tries that were too hard point straight at the right one.
      let to = t.lo + (t.hi - t.lo) * 0.5; if (t.vhi2 > t.vhi && t.hi2 > t.hi) { const x = t.hi - t.vhi * (t.hi2 - t.hi) / (t.vhi2 - t.vhi); if (x > t.lo && x < t.hi) to = x; }
      if (last) to = t.lo; if (Math.abs(to - J) < 1e-3 * J) return; cutTo(p, Math.max(to, 1e-3) / J); p.Fw = p.F; any = true;
    });
    return any;
  }

  // ================= carrying, from step to step =================
  // Is any carried part inside something that is not being carried? A ghost can be carried through anything, but it must not
  // turn solid there: two solid bodies that start out overlapping are thrown apart.
  function buried(): boolean {
    const mine = new Set(carry);
    for (const o of carry) {
      const h = o.half, c = add(o.wp, qrot(o.wr, o.off)), near: RAPIER.Collider[] = [];
      world.intersectionsWithShape(xyz(c), o.wr, new R.Cuboid(h[0], h[1], h[2]), (k) => { near.push(k); return true; }, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, (k) => { const p = owner.get(k.handle); return !p || (!mine.has(p) && !minor(p)); });
      for (const s of near.length ? o.shapes : []) for (const c2 of near) { const hit = s.c!.contactCollider(c2, 0); if (hit && hit.distance < -0.004) return true; }
    }
    return false;
  }
  // What is light and lies where the building comes down goes out to the nearest side of it; loose rubble is ground to dust.
  function clearWay(o: Part) {
    const drop = o.wp[1] - o.restY + 0.08, there = new Set<Cluster>(), lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (const g of carry) {
      const h = g.half, c = add(g.wp, qrot(g.wr, g.off)), m = qmat(g.wr), e = [0, 1, 2].map((k) => Math.abs(m[3 * k]) * h[0] + Math.abs(m[3 * k + 1]) * h[1] + Math.abs(m[3 * k + 2]) * h[2]);
      lo[0] = Math.min(lo[0], c[0] - e[0]); hi[0] = Math.max(hi[0], c[0] + e[0]); lo[1] = Math.min(lo[1], c[2] - e[2]); hi[1] = Math.max(hi[1], c[2] + e[2]);
      for (const s of [0, 0.5, 1]) world.intersectionsWithShape({ x: c[0], y: c[1] - s * drop, z: c[2] }, g.wr, new R.Cuboid(h[0] + 0.01, h[1] + 0.01, h[2] + 0.01), (k) => { const p = owner.get(k.handle); if (p) there.add(p.cl); return true; }, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, (k) => { const p = owner.get(k.handle); return !!p && minor(p); });
    }
    there.forEach((cl) => {
      if (cl.parts.every((p) => isChunk(p) && p.mass < 8)) { for (const p of [...cl.parts]) crumble(p as Chunk, [0, 1, 0], 0); return; }
      const a = [Infinity, Infinity], b = [-Infinity, -Infinity]; for (const p of cl.parts) { const m = qmat(p.wr), h = p.half, c = add(p.wp, qrot(p.wr, p.off)); [0, 2].forEach((k, i) => { const e = Math.abs(m[3 * k]) * h[0] + Math.abs(m[3 * k + 1]) * h[1] + Math.abs(m[3 * k + 2]) * h[2]; a[i] = Math.min(a[i], c[k] - e); b[i] = Math.max(b[i], c[k] + e); }); }
      const out = [lo[0] - b[0], hi[0] - a[0], lo[1] - b[1], hi[1] - a[1]], own = new Set(cl.parts), ways: Vec3[] = [];       // how far to each side
      [0, 1, 2, 3].sort((i, j) => Math.abs(out[i]) - Math.abs(out[j])).forEach((i) => { const d = out[i] + Math.sign(out[i]) * 0.12, along = i < 2 ? b[1] - a[1] : b[0] - a[0]; for (let n = 0; n < 9; n++) { const s = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * (along + 0.1); ways.push(i < 2 ? [d, 0.004, s] : [s, 0.004, d]); } });
      const free = (d: Vec3) => cl.parts.every((p) => { let on = false; const c = add(add(p.wp, qrot(p.wr, p.off)), d); world.intersectionsWithShape(xyz(c), p.wr, new R.Cuboid(p.half[0], p.half[1], p.half[2]), () => { on = true; return false; }, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, (k) => { const q = owner.get(k.handle); return !!q && !own.has(q); }); return !on; });
      const d = ways.find(free) ?? ways[0]; for (const p of cl.parts) { for (const t of Array.from(p.touch)) part(t); } wakeMates(cl.parts[0]);
      cl.t = add(cl.t, d); cl.v = [0, 0, 0]; cl.w = [0, 0, 0]; cl.body.setTranslation(xyz(cl.t), true); cl.body.setLinvel(xyz(cl.v), true); cl.body.setAngvel(xyz(cl.w), true); place(cl); stir(cl); world.propagateModifiedBodyPositionsToColliders();
    });
  }
  // the carried parts turn solid where they are, unless that is inside something: then they are lifted clear first
  function solid(o: Part) { if (bulk) clearWay(o); if (o.relT < 8 && buried()) { o.target[1] += 0.1; o.restY += 0.1; return; } carry.forEach((c) => setGhost(c, false)); o.lowering = sim.time; }
  function holdStep() {
    const o = sim.held; if (!o) return;
    const t = o.wp, g = o.target;
    if (o.releasing && o.lowering == null && hyp3(g[0] - t[0], g[1] - t[1], g[2] - t[2]) < 0.02) solid(o);
    // lowered like a crane load: gently, because what it will touch first is not always what was under the cursor
    if (o.lowering != null) g[1] = Math.max(o.restY - 0.08, g[1] - (g[1] - o.restY > 0.03 ? 0.3 : 0.08) * DT);
    let v: Vec3 = [(g[0] - t[0]) * 16, (g[1] - t[1]) * 16, (g[2] - t[2]) * 16]; const sp = len(v); if (sp > 12) v = [v[0] * 12 / sp, v[1] * 12 / sp, v[2] * 12 / sp];
    carried().forEach((cl) => { cl.v = v; cl.w = [0, 0, 0]; cl.body.setLinvel(xyz(v), true); cl.body.setAngvel({ x: 0, y: 0, z: 0 }, true); });
  }

  // ================= one step =================
  let gnext: Vec3 | null = null;
  const moveGround = (to: Vec3) => { gnext = [to[0], to[1], to[2]]; glide = null; };
  // When the shaking is over (or is stopped halfway) the ground glides back to where it belongs, gently enough that nothing standing on it notices
  let glide: { p: Vec3; v: Vec3; t: number } | null = null; const GLIDE = 2.6;
  const settleGround = () => { gnext = null; glide = Math.hypot(...gp) + Math.hypot(...gv) > 1e-4 ? { p: [gp[0], gp[1], gp[2]], v: [gv[0], gv[1], gv[2]], t: 0 } : null; };
  const resetGround = () => { gnext = glide = null; gp = [0, 0, 0]; gv = [0, 0, 0]; ga = [0, 0, 0]; ground.setTranslation({ x: 0, y: 0, z: 0 }, true); ground.setNextKinematicTranslation({ x: 0, y: 0, z: 0 }); };
  function* tick(): Generator<void, void> {
    if (sim.hazard && !sim.frozen) { sim.hazard.step(DT); yield; }
    flush(); holdStep(); rolling(); roll(); if (leaving.size && beat % 4 === 0) free();
    // the ground, and everything fixed down to it
    if (!gnext && glide) { const g = glide, x = Math.min(1, (g.t += DT) / GLIDE), a = 1 - x * x * x * (10 - x * (15 - 6 * x)), b = GLIDE * (x - x * x * x * (6 - x * (8 - 3 * x))); gnext = [g.p[0] * a + g.v[0] * b, g.p[1] * a + g.v[1] * b, g.p[2] * a + g.v[2] * b]; if (x >= 1) { gnext = [0, 0, 0]; glide = null; } }
    const to = gnext ?? gp, nv: Vec3 = [(to[0] - gp[0]) / DT, (to[1] - gp[1]) / DT, (to[2] - gp[2]) / DT]; ga = [(nv[0] - gv[0]) / DT, (nv[1] - gv[1]) / DT, (nv[2] - gv[2]) / DT]; gnext = null;
    const moving = len(nv) > 1e-9 || shaking; shaking = len(nv) > 1e-9;
    if (!sim.frozen) clusters.forEach((cl) => { if (cl.asleep && (!cl.calm || moving || (sim.hazard && cl.parts.some((o) => o.ext.length > 0)))) wake(cl); });
    if (moving) { ground.setNextKinematicTranslation(xyz(to)); clusters.forEach((cl) => { if (cl.anchored && !cl.rides) { cl.body.setNextKinematicTranslation(xyz(add(cl.home, to))); cl.calm = false; } }); }
    if (deck) {
      const D = deck, vb = D.v, wb = D.w; if (!D.to && len(vb) + len(wb) > 1e-4) { const lv = len(vb), lw = len(wb), a = Math.max(0, 1 - 1.8 * DT / Math.max(lv, 1e-9)), b = Math.max(0, 1 - 0.8 * DT / Math.max(lw, 1e-9)); D.to = { p: add(D.p, scale(vb, a * DT)), q: qnorm(qmul(qturn(scale(wb, b * DT)), D.q)) }; }      // (nobody is driving any more: it does not stop dead, it comes to rest)
      const t = D.to ?? { p: D.p, q: D.q }, d = qmul(t.q, qinv(D.q)), k = d.w < 0 ? -2 : 2; D.v = scale(sub(t.p, D.p), 1 / DT); D.w = [d.x * k / DT, d.y * k / DT, d.z * k / DT]; D.to = null;
      D.a = scale(sub(D.v, vb), 1 / DT); D.al = scale(sub(D.w, wb), 1 / DT);
      if (len(D.v) + len(D.w) + len(D.a) > 1e-6) { clusters.forEach((cl) => { if (!cl.rides) return; cl.body.setNextKinematicTranslation(xyz(add(t.p, qrot(t.q, cl.rides.p)))); cl.body.setNextKinematicRotation(qnorm(qmul(t.q, cl.rides.q))); cl.calm = false; }); D.body.setNextKinematicTranslation(xyz(t.p)); D.body.setNextKinematicRotation(t.q); const up = (o: Part | null) => { if (!o || o.cl.rides || !clusters.has(o.cl)) return; if (o.cl.asleep) wake(o.cl); else stir(o.cl); }; crew.forEach(up); for (const p of pairs.values()) if (p.meet.deck || p.a?.cl.rides || p.b?.cl.rides) { up(p.a); up(p.b); } } D.p = t.p; D.q = t.q;
    }
    clusters.forEach((cl) => { cl.pv = cl.v; cl.pw = cl.w; cl.pt = cl.t; cl.pr = cl.r; });
    yield; world.step(queue); yield; unshove(); sim.time += DT; gp = to; gv = nv; meet();
    if (sim.frozen) { carried().forEach((cl) => sync(cl)); settleHeld(); return; }

    const awake = new Set<Cluster>(), alpha = 1 - Math.exp(-DT / TAU);
    clusters.forEach((cl) => {
      if (cl.rides && deck) { cl.t = add(deck.p, qrot(deck.q, cl.rides.p)); cl.r = qnorm(qmul(deck.q, cl.rides.q)); cl.home = sub(cl.t, gp); cl.v = ridden(cl, add(cl.t, qrot(cl.r, cl.com))); cl.w = deck.w; place(cl); return; }
      if (cl.anchored) { if (moving) { cl.t = add(cl.home, gp); cl.v = gv; place(cl); } return; }
      if (cl.asleep) return;
      sync(cl); awake.add(cl);
    });
    honest(awake); awake.forEach(tether); awake.forEach(afloat); if (raft && awake.has(raft.o.cl)) awake.forEach(aboard); yield;
    // The forces the step resolved. Those between things that are asleep have not changed.
    // (In a crowd the push between two loose pieces that hardly move is looked up every other step.)
    const busy = new Set<Meet>(), many = DT > 0.01 && rubble > 120, dull = (o: Part | null) => !o || (isChunk(o) && !o.links.length && o.cl.parts.length === 1 && Math.abs(o.cl.pv[0]) + Math.abs(o.cl.pv[1]) + Math.abs(o.cl.pv[2]) < 1.5);
    const feel = (p: Pair): boolean => {
      if (many && (beat & 1) === p.meet.odd && p.fa.length && dull(p.a) && dull(p.b)) return false; const live = (p.a && awake.has(p.a.cl)) || (p.b && awake.has(p.b.cl)); if (!live) return false;
      if ((!p.a || slight(p.a)) && (!p.b || slight(p.b))) { p.felt = true; return false; }                     // crumbs on crumbs, or on the ground: nobody needs to know how hard
      read(p); p.felt = p.F > 0; if (p.F > 0 || p.meet.Fw > 0) busy.add(p.meet); return true;
    };
    let seen = 0; for (const p of Array.from(pairs.values())) if (feel(p) && ++seen % 200 === 0) yield;
    jams(busy); yield; seen = 0; for (const m of Array.from(busy)) { share(m); if (++seen % 80 === 0) yield; } if (garage.size) busy.forEach(crash);
    // Something at rest has been run into. It was fixed while the step was worked out; now it wakes, and gets the push it should have had, unless
    // there is something behind it that takes the push.
    busy.forEach((m) => {
      for (const o of [m.a, m.b]) {
        if (!o || !o.cl.asleep || !(m.F > 0)) continue; const at = push(m); if (!at) continue; const cl = o.cl, d = o === m.a ? 1 : -1, v0 = -dot(sub(before(m.a, at.P, m), before(m.b, at.P, m)), at.n); if (v0 < 0.3 && m.F < 1.5 * cl.had + 0.5 * cl.m * G + 20) continue; wake(cl); awake.add(cl);
        if (v0 < 0.3 || (o === m.a ? m.ca : m.cb)) continue; const J = Math.min(m.F * DT, 1.05 * v0 / whole(cl, at.P, at.n)) * d;
        cl.body.applyImpulseAtPoint({ x: at.n[0] * J, y: at.n[1] * J, z: at.n[2] * J }, xyz(at.P), true); const v = cl.body.linvel(), w = cl.body.angvel(); cl.v = [v.x, v.y, v.z]; cl.w = [w.x, w.y, w.z];
      }
    });
    // or what lies on it has shifted
    const touchy = new Set<Cluster>(); busy.forEach((m) => { for (const o of [m.a, m.b]) if (o?.cl.asleep) touchy.add(o.cl); }); touchy.forEach((cl) => { const F = pressed(cl); if (Math.abs(F - cl.had) > (cl.parts.length === 1 && isChunk(cl.parts[0]) ? 0.4 : 0.1) * Math.max(cl.had, cl.m * G) + 20) { wake(cl); awake.add(cl); } });
    // What ran into what: more than fifteen times the lighter one's weight, and closing at more than half a metre a second.
    const knocks: Knock[] = [];
    busy.forEach((m) => {
      if (!(m.F > 300)) return; const ma = m.a && !m.a.cl.anchored ? m.a.cl.m : Infinity, mb = m.b && !m.b.cl.anchored ? m.b.cl.m : Infinity; if (m.F < 15 * Math.min(ma, mb) * G) return;
      const at = push(m); if (!at) return; const v = -dot(sub(before(m.a, at.P, m), before(m.b, at.P, m)), at.n); if (v < 0.5) return;
      let r = 0; m.pairs.forEach((p) => { for (const c of p.fa) { const d = sub(c.p, at.P); r += c.F * dot(d, d); } }); knocks.push({ m, P: at.P, n: at.n, r: clamp(1.1 * Math.sqrt(r / m.F), 0.015, 1.5), F: m.F, v });
    });
    settleHeld(); yield;
    const work: Part[] = [];
    clusters.forEach((cl) => {
      if (cl.anchored && cl.calm && !sim.hazard) { let live = false; for (const o of cl.parts) { if (borne.has(o)) live = true; if (!live) o.touch.forEach((p) => { const m = p.a === o ? p.b : p.a; if (m && awake.has(m.cl)) live = true; }); } if (!live) return; }
      else if (!cl.anchored && !awake.has(cl)) return;
      cl.touches = 0; for (const o of cl.parts) { const cs: Contact[] = []; o.touch.forEach((p) => { if (p.felt) cl.touches++; for (const c of p.a === o ? p.fa : p.fb) cs.push(c); }); for (const e of o.ext) cs.push(e); const more = borne.get(o); if (more) { for (const e of more) cs.push(e); if (carOf(o)) cl.touches += more.length; } o.cs = cs; work.push(o); }
    });
    // what was struck, and what it was doing before (a part that is knocked out did not first take off with the whole of the blow)
    const hitParts = new Map<Part, Hit>();
    for (const k of knocks) for (const o of [k.m.a, k.m.b]) {
      if (!o) continue; const first = o === k.m.a, by = first ? k.m.b : k.m.a; if (by && !by.cl.anchored && by.cl.m < o.mass / 60 && k.v < 12) continue;       // something much heavier than what struck it does not notice
      const had = hitParts.get(o); if (!had || k.F > had.F) hitParts.set(o, { ...k, n: first ? k.n : [-k.n[0], -k.n[1], -k.n[2]], by, el: had?.el ?? (o.el ? [o.el.q.slice(), o.el.v.slice()] : null) });
    }

    // the platform of the crane has come down: what stands on it is stopped as if it had fallen by itself
    if (sprung && deck) {      // (and a step later it springs back a little, and pulls at what holds it down)
      const n = qrot(deck.q, [0, 1, 0]); for (const cl of clusters) if (cl.rides) for (const o of cl.parts) if (o.el && o.links.some((l) => !l.b)) { const u = qrot(qinv(cl.r), n); for (let k = 0; k < 3; k++) o.el.v[k] += sprung * u[k]; } sprung = 0;
    }
    if (jolted && deck) {
      const n = qrot(deck.q, [0, 1, 0]), v = jolted; sprung = 0.2 * v; jolted = 0; for (const cl of clusters) if (cl.rides) for (const o of cl.parts) for (const l of o.links) if (!l.b) {
        const F = o.mass * v / DT, had = hitParts.get(o); if (had && had.F > F) continue; const e = [...o.half].sort((a, b) => a - b); hitParts.set(o, { m: { a: o, b: null, pairs: new Set(), F, Fw: F, live: 0, met: v, since: 0, ca: false, cb: false, odd: 0, deck: true }, P: linkPoint(l), n, r: clamp(0.6 * Math.sqrt(e[0] * e[1]), 0.03, 0.6), F, v, by: null, el: had?.el ?? null });
      }
    }

    // ---- the assemblies: what passes through every fixing, and which have been dragged too far
    const resist = new Map<Part, number>(), loose: Link[] = [];
    let done = 0; for (const cl of Array.from(new Set(work.map((o) => o.cl)))) { loose.push(...(yield* strain(cl, alpha))); if ((done += cl.parts.length) > 40) { done = 0; yield; } }
    catchUp(); yield;
    for (const l of loose) {
      const j = l.j!, lever = j.util - hyp2(j.pull, j.push), how = lever > j.pull && lever > j.push ? 'levered off' : j.pull >= j.push ? 'pulled out' : 'sheared off', Mcap = l.Tcap * Math.max(LEVER * l.len, 0.04);
      events.push({ type: 'unlink', point: linkPoint(l), a: l.a.label, b: l.b ? l.b.label : 'the platform', fixing: l.fixing, count: l.count, how, force: how === 'sheared off' ? Math.max(j.shear, l.Vcap) : how === 'pulled out' ? Math.max(j.tension, l.Tcap) : Math.max(j.moment, Mcap), cap: how === 'sheared off' ? l.Vcap : how === 'pulled out' ? l.Tcap : Mcap });
      { const e = events[events.length - 1] as Extract<SimEvent, { type: 'unlink' }>; note('joint', l.a, e.point, { b: l.b ? rootOf(l.b) : null, link: l.id, how, force: e.force, cap: e.cap, use: Math.max(1, j.util) }); }
      for (const o of [l.a, l.b]) if (o && hitParts.has(o)) resist.set(o, (resist.get(o) ?? 0) + Math.min(l.Tcap, l.Vcap));
      lies(l); unlink(l);
    }
    for (const cl of Array.from(clusters)) if (beat % 3 === cl.id % 3) { within(cl); if (cl.parts.length > 40) yield; }
    // ---- the members and the lumps
    const crowd = DT < 0.01 || work.length > 160, snap: Member[] = [], smashes: { o: Part; P: Vec3; n: Vec3; r: number; x: number; v: number; m: Meet | null }[] = [], crushed: Block[] = [], fallen: Block[] = [], flat: Chunk[] = [], undone: [Block | Chunk, Set<Bond>][] = [], cracked: [Block | Chunk, Cut][] = [];
    // (what is done for each of them is a function of its own: the browser makes quick code of that, but not of a generator as long as this one)
    const look = (o: Part): void => {
      const age = sim.time - Math.max(o.released, o.born), settled = !o.held && age > 0.15, hit = hitParts.get(o), x = hit && !o.held && age > (isChunk(o) ? 0.04 : 0.15) ? harm(o, hit) : 0;
      if (isMember(o)) {
        // (while nothing on it changes and it has taken its shape there is nothing new to find: it is looked at again now and then all the same)
        let sum = 0, turn = 0; for (const c of o.cs) { sum += c.F; turn += c.F * (c.p[0] + c.p[1] + c.p[2] - o.wp[0] - o.wp[1] - o.wp[2]); } for (const l of o.links) { sum += Math.abs(l.Fi[0]) + Math.abs(l.Fi[1]) + Math.abs(l.Fi[2]); turn += Math.abs(l.Mi[0]) + Math.abs(l.Mi[1]) + Math.abs(l.Mi[2]); }
        const w = o.mass * G, tol = 0.04 * w + 0.02 * o.sum + 2, idle = !hit && settled && o.steady && Math.abs(sum - o.sum) < tol && Math.abs(turn - o.turn) < tol * (0.5 + 0.3 * o.L); if (idle && ++o.skipped < 12) return;
        if (!idle && crowd && !hit && settled && o.maxUtil < 0.4 && !o.skipped) { o.skipped = 1; return; }          // (with hundreds in motion, one that is far from its strength is worked out every other step)
        const gap = o.skipped + 1; o.skipped = 0; o.sum = sum; o.turn = turn; solveMember(o, gap > 1 ? 1 - Math.exp(-gap * DT / TAU) : alpha, DT); if (!settled) { o.hot = 0; return; }
        if (x >= 1) { smashes.push({ o, ...hit!, x }); return; }
        // A blow is over before the member has had time to bend, so what counts is not how hard it was but how much energy it brought: the member
        // takes that up as a spring, on top of what it is carrying, and breaks if that is more than it can hold at its strength (the sudden-load
        // formula of the textbooks). And hit fast enough it breaks where it is hit, before the rest of it has felt anything.
        const lies = hit && hit.r > 0.26 * o.L && Math.abs(dot(hit.n, qrot(o.wr, [0, o.half[1] < o.half[2] ? 1 : 0, o.half[1] < o.half[2] ? 0 : 1]))) > 0.8 ? 0.04 : 1;       // (landing flat, it is held up all over at once)
        o.shock *= Math.exp(-0.6 * o.om[0] * DT); let sudden = 0, brought = 0, holds = 0;
        if (hit) {
          const with0 = hit.by ? (hit.by.cl.anchored ? hit.by.mass : hit.by.cl.m) : Infinity, share = with0 === Infinity ? 1 : with0 / (with0 + 0.5 * o.mass), other = stiff(hit.by), own = ruleOf.get(o.mat)?.hard ?? Math.min(o.mat.E / 2, 1e11);
          brought = 0.5 * hit.F * DT * hit.v * lies * share * other / (other + 0.02 * own); o.shock += brought; holds = o.spring / Math.max(o.blow * o.blow, 1e-12);
          const wave = hit.by && lies === 1 ? hit.v * share * Math.sqrt(o.mat.E * o.mat.density) * 1.5 / (1.4 * o.mat.strength * o.k.s) * Math.min(1, other / (0.2 * own)) : 0;       // stress = speed x sqrt(E rho) x (depth over radius of gyration)
          sudden = o.blow > 0.02 ? Math.max(0.8 * o.maxUtil + Math.sqrt(o.shock / Math.max(holds, 1e-9)) / 1.15, 0.8 * wave) : 0;        // (short loads are carried rather better than long ones)
          if (o.mat.ductile && sudden > 1) {
            // metal is bent on the spot: what it cannot take up as a spring goes into turning a hinge against its plastic moment
            const ax = qrot(o.wr, [0, 1, 0]), az = qrot(o.wr, [0, 0, 1]), fy = dot(hit.n, ax), fz = dot(hit.n, az), tot = hyp2(fy, fz) || 1, left = Math.max(0, brought * Math.min(1, tot) ** 2 - holds), Mp = o.mat.strength * o.k.s * (o.sec.Zz * Math.abs(fy) + o.sec.Zy * Math.abs(fz)) / tot, th = Math.min(1.1, left / Mp);
            const k = clamp(Math.round((dot(sub(hit.P, o.wp), qrot(o.wr, [1, 0, 0])) + o.L / 2) / o.L * NS), 2, NS - 2), dx = o.L / NS, kmax = foldLimit(o);
            if (th > 0.02) { const z = clamp(o.kpz[k] - fy / tot * th / dx, -kmax, kmax), y = clamp(o.kpy[k] - fz / tot * th / dx, -kmax, kmax); o.kz[k] += z - o.kpz[k]; o.ky[k] += y - o.kpy[k]; o.kpz[k] = z; o.kpy[k] = y; if (hyp2(o.kpz[k], o.kpy[k]) >= 0.98 * kmax) o.tearK = k; }
          }
        }
        if (o.tearK > 0 && o.L > 0.7) { o.maxK = o.tearK; o.mode = 'bending'; o.sigma = o.cap = o.mat.strength; o.blow = 0; snap.push(o); return; }
        // It snaps once the overload has lasted, sooner the further past its strength it is: twice breaks it in a quarter of the time.
        const u = Math.max(o.maxUtil, o.ext.length ? o.blow : 0); o.hot = u >= 1 ? o.hot + DT * Math.min(u * u, 80) : Math.max(0, o.hot - DT / 2);
        if (o.mat.brittle && (o.hot > SNAP_HOLD || sudden > 1) && o.L > Math.max(0.45, 5 * o.half[1]) && (sudden > 1 || o.blow > 1 || o.mode !== 'buckling' || o.overT > BUCKLE_HOLD)) {
          const way = ruleOf.get(o.mat)?.way;
          if (way === 'dice' || (sudden > 1 && isPlate(o.half) && (way === 'grain' || way === 'plastic' || way === 'foam'))) smashes.push(hit ? { o, ...hit, x: clamp(sudden, 1.3, 12) } : { o, P: memberPoint(o, o.maxK), n: qrot(o.wr, [0, 1, 0]), r: 0.05, x: 2, v: 0.5, m: null });      // toughened glass goes all at once, whatever broke it
          else { o.bang = sudden > 1 ? sudden : 0; snap.push(o); if (hit) resist.set(o, (resist.get(o) ?? 0) + hit.F * (sudden > 1 ? 1 - Math.sqrt(1 - 1 / (sudden * sudden)) : 1) / 2); }
        }
        return;
      }
      let F = 0; for (const c of o.cs) F += c.F; o.load += alpha * (F * (isChunk(o) && slight(o) ? 1 : 0.5) - o.load);              // force passing through it
      if (o.cl.parts.length === 1 && !o.cl.anchored) {
        // (only while it lies still under something heavier: a thing on the move has to have the mass it has)
        let heavy = 0; if (o.load > 40 * o.mass * G && len(o.cl.v) < 0.15 && !hit) o.touch.forEach((p) => { const m = p.a === o ? p.b : p.a; if (m && p.F > 0) heavy = Math.max(heavy, m.cl.anchored ? 0 : m.cl.m); });
        const k = heavy > 4 * o.mass ? clamp(Math.min(o.load / (o.mass * G * 25), heavy / o.mass), 1, 2000) : 1; if (k > 1.6 * o.cl.stout || k < o.cl.stout / 2) tell(o.cl, k);
      }
      if (x >= 1 && (isChunk(o) || !o.breaks)) { smashes.push({ o, ...hit!, x }); return; }
      if (carOf(o)) { o.sigma = 0; o.maxUtil = 0; if (age > 0.05 && !o.held) { const K = kitOf(o)!, l = strainKit(o as Block, isChunk(o) ? o.cells : K.cells, isChunk(o) ? o.bonds : K.bonds); if (l) undone.push([o as Block, l]); } return; }
      if (!isChunk(o) && o.kit) {
        const u = o.load / (o.kit.spec.carry * o.k.s); o.sigma = 0; o.maxUtil = Math.min(U_MAX, u); o.overT = u >= 1 && settled ? o.overT + DT : 0; if (o.overT > 0.15) { fallen.push(o); return; }
        if (settled) { const l = strainKit(o, o.kit.cells, o.kit.bonds); if (l) undone.push([o, l]); o.maxUtil = Math.min(U_MAX, Math.max(u, o.kitU ?? 0)); } return;
      }
      if (isChunk(o) && o.mass < 8 && !o.held && o.load > squash(o)) { flat.push(o); return; }
      if (isChunk(o) && o.from.kit) { o.sigma = 0; o.maxUtil = 0; if (age > 0.03 && !o.held && !o.bonds.length && o.cs.length) lonePane(o); if (age > 0.03 && !o.held && o.bonds.length) { const l = strainKit(o, o.cells, o.bonds); if (l) undone.push([o, l]); o.maxUtil = Math.min(U_MAX, o.kitU ?? 0); } return; }
      if (isChunk(o)) { o.sigma = 0; o.maxUtil = 0; if (o.cuts.length && settled) { const c = strainLump(o, o.cuts, alpha, !!hit); if (c) cracked.push([o, c]); } return; }
      // bearing area: the face that is flat to the ground as the block lies now
      const d = o.dims, up2 = [0, 1, 2].map((i) => Math.abs(qrot(o.wr, [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0])[1])), ax = up2[0] > up2[1] && up2[0] > up2[2] ? 0 : up2[1] >= up2[2] ? 1 : 2;
      const area = o.shape === 'cyl' ? (ax === 1 ? Math.PI * d[0] * d[0] / 4 : d[0] * d[1] * 0.2) : d[0] * d[1] * d[2] / d[ax], sigma = o.load / area; o.sigma = sigma; o.maxUtil = Math.min(U_MAX, sigma / ((o.mat.comp ?? o.mat.strength) * o.k.s));
      if (o.breaks && !o.broken) {
        // a window or door breaks when more force passes through it (from what rests on it, or through its fixings) than its frame and glass can take
        let through = o.load, pushed = 0; for (const l of o.links) through = Math.max(through, len(l.F)); for (const e of o.ext) pushed += e.F; through = Math.max(through, pushed);        // wind or water pressing on the glass itself
        const rated = o.breaks * o.k.s, u = Math.max(through, hit && hit.F > 3 * rated ? hit.F : 0) / rated; o.maxUtil = Math.min(U_MAX, through / rated);
        o.overT = u >= 1 && settled ? o.overT + DT * Math.min(u * u, 80) : Math.max(0, o.overT - DT / 2);
        if (o.overT > LINK_HOLD) { o.broken = true; events.push({ type: 'shatter', point: [...o.wp], label: o.label, force: Math.max(through, hit?.F ?? 0), cap: o.breaks, part: o }); note('glass', o, o.wp, { how: hit ? 'struck' : 'pressed', force: Math.max(through, hit?.F ?? 0), cap: o.breaks }); if (hit) resist.set(o, rated); }
      } else if (o.checked && !o.mat.ductile && settled && sim.time - o.born > 0.3) {
        const over = o.maxUtil >= 1; o.overT = over ? o.overT + DT : 0;
        if (o.overT > LINK_HOLD && Math.max(d[0], d[2]) > 0.08 && o.shape === 'box') crushed.push(o);          // loaded past its crushing strength
        else if (o.cuts) { const c = strainLump(o, o.cuts, alpha, !!hit); if (c) cracked.push([o, c]); }
      }
    };
    done = 0; for (const o of work) { if (++done % 24 === 0) yield; look(o); }
    yield; for (const o of snap) if (objects.includes(o)) { fracture(o); yield; }
    for (const o of flat) if (objects.includes(o)) { crumble(o, [0, 1, 0], 0); yield; }
    for (const [o, c] of cracked) if (objects.includes(o)) { crackAt(o, c); yield; }
    for (const o of crushed) if (objects.includes(o)) { crush(o); yield; }
    for (const o of fallen) if (objects.includes(o)) { collapse(o); yield; }
    for (const [o, l] of undone) if (hitParts.has(o) && !carOf(o)) { let H = 0; l.forEach((b) => { H += holds(b); }); const h = hitParts.get(o)!, cells = isChunk(o) ? o.cells : o.kit!.cells, z = cells[nearestCell(cells, inKit(o, h.P))].zone; let m = 0; for (const c of cells) if (c.zone === z) m += c.vol * c.rho!; resist.set(o, (resist.get(o) ?? 0) + (H + m * h.v / DT) / 2); }
    // a net of cracks holds a big piece of toughened glass together for a moment, no more
    for (const o of work) if (isChunk(o) && ruleOf.get(o.mat)?.way === 'dice' && sim.time - o.born > 0.12 + 0.5 * ((o.id * 0.618) % 1) && Math.max(o.half[0], o.half[1], o.half[2]) > 0.09 && objects.includes(o)) crumble(o, [0, -1, 0], 0);
    const met = new Set<Meet>();
    // What was struck has broken or been knocked out: it did not stop what struck it, only held it back as hard as it could while it lasted.
    // The rest of the push is taken back, and the two meet again in the next step as what they are now: loose things.
    for (const k of smashes) if (k.m && k.m.F > 0 && !met.has(k.m)) { met.add(k.m); if (k.x > 1.02) cutTo(k.m, 1 - Math.sqrt(1 - 1 / k.x)); }      // (breaking it took a share 1/x of the energy there was)
    if (resist.size) for (const k of knocks) for (const o of [k.m.a, k.m.b]) { const m = k.m; if (!o || !resist.has(o) || met.has(m) || !(m.F > 0)) continue; met.add(m); cutTo(m, clamp(2 * resist.get(o)! / m.F, 0, 1)); const e = hitParts.get(o)?.el; if (e && o.el) { o.el.q.set(e[0]); o.el.v.set(e[1]); } }
    if (met.size) catchUp();
    for (const [car, o] of garage) if (car.pressed && objects.includes(o)) { crease(car, o); yield; }
    for (const [o, l] of undone) if (objects.includes(o)) { undo(o, l); yield; }
    for (const [o, g] of popped.splice(0)) if (objects.includes(o)) { pop(o, g.cell); yield; }
    for (const k of smashes) if (objects.includes(k.o)) { smash(k.o, k.P, k.n, k.r, k.x, k.v); yield; }
    flush(); yield;
    // rest: things that touch come to rest together, once none of them has moved for half a second, and are then left alone until something touches them
    // Pieces of a heap that go on trembling between their neighbours without getting anywhere: the solver cannot make up its mind, and real rubble grinds that
    // away at its edges. What is really going somewhere (a wall that starts to lean) covers ground, and is left alone.
    if (!shaking) clusters.forEach((cl) => {
      if (cl.anchored || cl.calm || !cl.touches || cl.parts[0].held) return; let reach = 0.05; for (const o of cl.parts) reach = Math.max(reach, len(o.lp) + o.half[0], len(o.lp) + o.half[1], len(o.lp) + o.half[2]); const u = len(cl.v) + reach * len(cl.w); cl.path += u * DT;
      if (beat % 60 === cl.id % 60) { const d = qmul(qinv(cl.face), cl.r), net = len(sub(cl.t, cl.mark)) + 2 * reach * hyp3(d.x, d.y, d.z); cl.restless = cl.path > 1e-3 && net < 0.3 * cl.path ? Math.min(8, cl.restless + 1) : net > 0.02 ? 0 : Math.max(0, cl.restless - 1); cl.mark = [...cl.t]; cl.face = { ...cl.r }; cl.path = 0; }
      if (cl.restless > 1 && u < 0.8 && u > 1e-3) { const k = 1 - 0.035 * cl.restless; cl.v = scale(cl.v, k); cl.w = scale(cl.w, k); cl.body.setLinvel(xyz(cl.v), false); cl.body.setAngvel(xyz(cl.w), false); }
      // after five seconds of that it is wedged where it is, and stays there until something near it moves
      if (cl.restless >= 5 && u < 0.8 && !(sim.hazard && cl.parts.some((o) => o.ext.length > 0))) { doze(cl); cl.restless = 3; }
    });
    if (!shaking) {
      clusters.forEach((cl) => {
        if (cl.anchored || cl.calm || cl.parts[0].held) return; if (sim.hazard && cl.parts.some((o) => o.ext.length > 0)) { cl.still = 0; return; }        // (what the wind or the water has hold of is not at rest)
        // (still means it has not got anywhere: under a heap a splinter can tremble without moving a hair's breadth)
        const far = Math.abs(cl.t[0] - cl.ref[0]) + Math.abs(cl.t[1] - cl.ref[1]) + Math.abs(cl.t[2] - cl.ref[2]) + 0.3 * (Math.abs(cl.r.x - cl.ref[3]) + Math.abs(cl.r.y - cl.ref[4]) + Math.abs(cl.r.z - cl.ref[5]));
        if (far > 1.2e-3 || (cl.touches === 0 && cl.parts.length < 2)) { cl.ref = [cl.t[0], cl.t[1], cl.t[2], cl.r.x, cl.r.y, cl.r.z]; cl.still = 0; } else if (cl.parts.length < 2 || cl.still > 0 || !cl.st) cl.still += DT;
      });
      if (beat % 12 === 0) rest();
    }
    if (++beat % 12 === 0) {
      woke.forEach((p) => { if (beat - p.woke < 4) return; woke.delete(p); let n = 0; world.contactPair(p.c1, p.c2, (m) => { n += m.numContacts(); }); if (!n) part(p); });       // (those that no longer touch now they have been woken)
      tune(); meets.forEach((m, k) => { if (m.pairs.size) m.since = beat; else if (beat - m.since > 30) meets.delete(k); }); }
  }
  let beat = 0;
  // everything free to move that touches `s`, directly or through something else that is free to move
  function island(s: Cluster, seen: Set<Cluster>) {
    const isl = [s]; seen.add(s);
    for (let i = 0; i < isl.length; i++) for (const o of isl[i].parts) o.touch.forEach((p) => { const m = p.a === o ? p.b : p.a; if (m && !m.cl.anchored && !seen.has(m.cl)) { seen.add(m.cl); isl.push(m.cl); } });
    return isl;
  }
  // The forces it goes to sleep with are the ones it is judged by for as long as it lies there, so they had better add up to its weight: a chair on four legs
  // trembles between them, and a moment later they do.
  const balanced = (cl: Cluster) => { let y = 0, x = 0; for (const o of cl.parts) for (const c of o.cs) { y += c.f[1]; x += hyp2(c.f[0], c.f[2]); } return Math.abs(y - cl.m * G) < 0.04 * cl.m * G && x < 1.2 * cl.m * G; };
  function rest() {
    const seen = new Set<Cluster>();
    clusters.forEach((s) => {
      if (s.anchored || s.calm || seen.has(s)) return; const isl = island(s, seen);
      if (isl.every((cl) => (cl.calm || (cl.still > 0.6 && (cl.still > 3 || balanced(cl)))) && !cl.parts[0].held)) isl.forEach(doze); else for (const cl of isl) if (cl.still > 4.5 && !cl.parts[0].held) doze(cl);        // all of it, or whatever has lain still for a good while (longer than it takes all of it: with one of them asleep the push between them is not what it was, and that wakes it again)
    });
  }
  function settleHeld() {
    const h = sim.held; if (!h) return;
    if (h.lowering != null && (sim.time - h.lowering > 1.4 || carry.some((c) => { let on = false; c.touch.forEach((p) => { if (p.felt) on = true; }); return on; }))) finishRelease(h);
    else if (h.releasing && h.lowering == null && (h.relT += DT) > 2) solid(h);
  }
  function tally() { contacts.length = 0; const n = objects.length; for (let i = 0; i < n; i++) { const o = objects[i], cs = o.cs, m = cs.length; for (let k = 0; k < m; k++) if (cs[k].other !== -3) contacts.push(cs[k]); if (storm && o.maxUtil > (o.peak ?? 0)) o.peak = o.maxUtil; } }
  function speeds() { for (let i = 0; i < objects.length; i++) objects[i].pv = speedOf(objects[i]); }
  function* stepping(frameDt: number): Generator<void, void> {
    flush(); acc += Math.min(frameDt, 0.05); let steps = 0;
    if (sim.hazard && !sim.frozen && acc >= DT) { const h = sim.hazard, d = Math.min(frameDt, 0.05); if (h.frames) yield* h.frames(d); else h.frame(d); yield; }
    speeds(); while (acc >= DT - 1e-9 && steps < 6) { yield* tick(); acc -= DT; steps++; }
    if (!steps) return;
    tally();
    for (const o of [...objects]) if (o.wp[1] < (landAt ? landAt(o.wp[0], o.wp[2]) : 0) - 8 || o.wp[0] * o.wp[0] + o.wp[2] * o.wp[2] > (isChunk(o) && rubble > 100 ? (o.mass < 25 && rubble > 350 ? 0.07 : 0.16) : 1) * AWAY * AWAY) { events.push({ type: 'lost', label: o.label }); note('gone', o, o.wp, { how: 'carried off' }); remove(o); }
    flush();
  }

  // When hundreds of pieces are in motion one step can take longer than a picture may. Then it is worked out in slices, a few milliseconds of every picture, and the page draws what
  // lies between the last two steps meanwhile. Whatever anybody asks of the scene in the middle of a step waits for the rest of it (`own`).
  let job: Generator<void, void> | null = null, inside = false;
  const go = () => { inside = true; try { return !!job!.next().done; } catch (e) { job = null; throw e; } finally { inside = false; } };
  function finish() { if (!job || inside) return; while (job && !go()); job = null; }
  function step(frameDt: number) { finish(); job = stepping(frameDt); while (!go()); job = null; }
  function slice(frameDt: number, ms: number): boolean { const t = performance.now(); job ??= stepping(frameDt); do if (go()) { job = null; return true; } while (performance.now() - t < ms); return false; }
  const own = <A extends unknown[], T>(f: (...a: A) => T) => (...a: A): T => { finish(); return f(...a); };

  function setFrozen(on: boolean) {
    flush(); sim.frozen = on; const mine = carried();
    clusters.forEach((cl) => {
      if (mine.has(cl)) return; cl.asleep = false;
      cl.body.setBodyType(on ? R.RigidBodyType.Fixed : cl.anchored ? R.RigidBodyType.KinematicPositionBased : R.RigidBodyType.Dynamic, true); stir(cl);
      if (!on) { for (const o of cl.parts) o.released = sim.time; cl.v = [0, 0, 0]; cl.w = [0, 0, 0]; if (!cl.anchored) { cl.body.setLinvel(xyz(cl.v), true); cl.body.setAngvel(xyz(cl.w), true); } }
    });
    if (on) for (const l of links) quiet(l);
  }
  function shatter(o: Part, why = 'force') {
    const g = glassIn(o); if (g >= 0) { pop(o as Block | Chunk, g); flush(); return; } if (isMember(o) || isChunk(o) || o.broken || !o.breaks) return; o.broken = true; events.push({ type: 'shatter', point: [...o.wp], label: o.label, force: why === 'heat' ? 0 : o.load, cap: o.breaks, part: o }); note('glass', o, o.wp, { how: why }); }
  function burn(o: Part) { events.push({ type: 'burnt', point: [...o.wp], label: o.label }); note('burnt', o, o.wp, { how: 'burnt' }); remove(o); }
  let storm: Hazard | null = null;
  const sim: Sim = {
    panesOf: (o) => (isMember(o) ? [] : Array.from(frames.get(o)?.panes.values() ?? [])),
    jointsOf: (o) => { if (isMember(o)) return []; const fr = frames.get(o), K = isChunk(o) ? o.from.kit : o.kit, cells = isChunk(o) ? o.cells : K?.cells; if (!fr || !K || !cells) return []; const name = (i: number) => { const z = K.zones[cells[fr.node.indexOf(i)].piece!]; return K.spec.pieces[z.piece].n; }; return fr.js.map((j) => ({ a: name(j.a), b: name(j.b), use: j.util, T: j.T })); },
    world, objects, links, events, held: null, time: 0, contacts, frozen: false, soft: false, setFrozen: own(setFrozen), get hazard() { return storm; }, set hazard(h) { finish(); storm = h; if (h) { began = sim.time; faults.length = 0; noted.clear(); for (const l of links) l.peak = 0; for (const o of objects) o.peak = 0; } }, faults, ground, shatter: own(shatter), glazed: (o) => (isMember(o) || isChunk(o) ? glassIn(o) >= 0 : !!o.breaks || glassIn(o) >= 0), burn: own(burn), dented: (o) => { if (!isMember(o) && o.car) refit(o, o.car); }, link: own(link), setDeck: own(setDeck), moveDeck: (p, q) => { if (deck) deck.to = { p, q }; }, freeDeck: own(freeDeck), beach: own(beach), deckAt, jolt: (v) => { jolted = v; }, unmoor: own(unmoor), board: own(board), moveGround, settleGround, groundAt: () => gp, setLand, landAt: (x, z) => (landAt ? landAt(x, z) : 0),
    addBlock: own(addBlock), addMember: own(addMember), addChunk: own(addChunk), remove: own(remove), attach: own(attach), assemble: own(assemble), detach: own(detach), unlink: own(unlink), linkPoint, restOf: unsagged, bowOf, bow: own(bow), groupOf, clear: own(clear), raycast, stands: standsAt, partOf: (c) => owner.get(c.handle) ?? null, ofCar: (car) => garage.get(car) ?? null, worldHalfHeight, restHeight, grab: own(grab), moveHeld: own(moveHeld), release: own(release), rotateHeld: own(rotateHeld), memberPoint, fibreStress, step, slice, finish, get midway() { return !!job; }, coarse: false, get pace() { return DT; },
    free() { world.free(); },
  };
  return sim;
}
