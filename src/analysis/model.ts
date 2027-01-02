// The Analysis engine's data: what a structure is described with, and what a solve gives back.
// Units, axes and signs are in CONVENTIONS.md. Nothing in this file runs.

import type { Layer } from './laminate.ts';

export type Vec3 = [number, number, number];
export type Six = [number, number, number, number, number, number];

/** The six directions of a node, in the order every vector of six is in. */
export const DOFS = ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'] as const;
export type Dof = (typeof DOFS)[number];

export interface Material {
  name?: string;
  E: number;          // Young's modulus, Pa
  G: number;          // shear modulus, Pa
  density?: number;   // kg/m3 (needed only for self-weight)
  nu?: number;        // Poisson's ratio: used by plates only. Left out, it is the one that E and G imply (E/2G - 1)
}

export interface Section {
  name?: string;
  A: number;          // area, m2
  Iz: number;         // second moment about local z (bending in the local x-y plane), m4
  Iy: number;         // second moment about local y (bending in the local x-z plane), m4
  J: number;          // torsion constant, m4
  Asy?: number;       // shear area for shear along local y, m2: given, bending in x-y includes shear deformation
  Asz?: number;       // the same along local z
}

export interface NodeDef { id: string; at: Vec3 }

export interface MemberDef {
  id: string;
  from: string; to: string;             // node ids: local x runs from `from` to `to`
  material: Material;
  section: Section;
  roll?: number;                        // turn of the section about local x, rad
  kind?: 'frame' | 'truss';             // truss: axial force only
  release?: { from?: Dof[]; to?: Dof[] };   // local directions that pass nothing to the joint at that end
  offset?: { from?: Vec3; to?: Vec3 };  // a stiff arm at that end: from the node to where the member itself ends, global axes, m
}

/** A flat plate with four corners: a piece of floor, wall or roof. Its corners are given in order round its edge. */
export interface PlateDef {
  id: string;
  nodes: [string, string, string, string];      // local x runs along the first side; seen from the side local z points to, the corners run anticlockwise
  material: Material;
  thickness: number;                    // m
  bendingThickness?: number;            // m: the thickness to bend as, where that is not the thickness it stretches and weighs as (a plank with hollow cores)
  // A plate stiffer one way than the other, or built in layers (laminate.ts): its layers from the top down, which have to add up to its
  // thickness. Its stiffness then comes from them; its material still gives its name and its weight.
  layers?: Layer[];
  along?: Vec3;                         // with layers: the direction the layers call 1 (the grain of the outer layers), in the model's axes. Its part in the plane of the plate is what counts. Left out: the plate's own x
}

export interface SupportDef {
  node: string;
  fix?: Dof[] | 'fixed' | 'pinned';     // held at zero: all six, the three translations, or the ones listed
  spring?: Partial<Record<Dof, number>>;    // held through a spring: N/m or N.m/rad
  settle?: Partial<Record<Dof, number>>;    // a held direction moved by this much: m or rad
}

export interface NodeLoad { node: string; force?: Vec3; moment?: Vec3 }
/** A force and/or moment at distance `a` from the `from` end. */
export interface PointLoad { member: string; a: number; force?: Vec3; moment?: Vec3; axes?: 'global' | 'local' }
/** Force per metre of member from distance `a` (default 0) to `b` (default the whole length): `w1` at a, in a straight line to `w2` (default w1) at b. */
export interface LineLoad { member: string; a?: number; b?: number; w1: Vec3; w2?: Vec3; axes?: 'global' | 'local' }

/** Force per square metre spread evenly over a plate: in global axes unless said to be in the plate's own (where z is square to it). */
export interface AreaLoad { plate: string; q: Vec3; axes?: 'global' | 'local' }

export interface LoadCase {
  id: string;
  gravity?: Vec3;                       // m/s2: every member and plate with a density then carries its own weight
  nodeLoads?: NodeLoad[];
  pointLoads?: PointLoad[];
  lineLoads?: LineLoad[];
  areaLoads?: AreaLoad[];
}

export interface Model {
  nodes: NodeDef[];
  members: MemberDef[];
  plates?: PlateDef[];
  supports: SupportDef[];
  cases: LoadCase[];
}

// ---- results

/** The internal forces and the deflection at one place along a member (local axes; signs as in CONVENTIONS.md section 8). */
export interface Station {
  x: number;                            // distance from the `from` end, m
  N: number; Vy: number; Vz: number;    // N
  T: number; My: number; Mz: number;    // N.m
  u: Vec3;                              // how far this point has moved, local axes, m
  d: Vec3;                              // the same in global axes
}

/** A load on a member as the solver keeps it: in local axes. */
export type LocalLoad =
  | { type: 'point'; a: number; f: Vec3; m: Vec3 }
  | { type: 'line'; a: number; b: number; w1: Vec3; w2: Vec3 };

export interface MemberResult {
  L: number;                            // from one end of the member to the other (between its stiff arms, where it has them)
  axes: [Vec3, Vec3, Vec3];             // local x, y, z as global unit vectors
  ends: { from: Six; to: Six };         // what the joint puts on each end of the member, local axes
  u: { from: Six; to: Six };            // how each end of the member has moved, local axes (differs from the node where a release lets it)
  loads: LocalLoad[];
  stiff: { EA: number; EIy: number; EIz: number; GJ: number; GAsy: number; GAsz: number };    // GAs: 0 where that direction has no shear deformation
  stations: Station[];
}

/** What is inside a plate at its middle, in the plate's own axes, each per metre of width (signs as in CONVENTIONS.md section 8). */
export interface PlateResult {
  axes: [Vec3, Vec3, Vec3];             // local x, y, z as global unit vectors
  area: number;                         // m2
  N: Vec3;                              // forces in its plane: along x, along y, shear. N/m
  M: Vec3;                              // moments: bending along x, bending along y, twist. N.m/m
  Q: [number, number];                  // shear forces across its plane, on the faces square to x and to y. N/m
  // N, M and Q above are at its middle. The same at its four integration points, 1/√3 of the way from the middle towards each corner,
  // in the order of its corners: results.ts (plateAt) carries these to any other point of the plate.
  at: { N: Vec3; M: Vec3; Q: [number, number] }[];
}

export interface CaseResult {
  id: string;
  u: Record<string, Six>;               // node id -> displacement, global
  reactions: Record<string, Six>;       // supported node id -> what the support puts on the structure, global
  members: Record<string, MemberResult>;
  plates: Record<string, PlateResult>;
  applied: { force: Vec3; moment: Vec3 };       // the sum of every load of the case, and its moment about the origin
  balance: { force: Vec3; moment: Vec3; relative: number };    // loads plus reactions: should be nothing. relative: as a share of the loads
  residual: number;                     // the largest force left unbalanced at a joint that is free to move, as a share of the largest forces that meet at such a joint
}

export interface Solution {
  engine: string;                       // engine version
  cases: Record<string, CaseResult>;
  inactive: { node: string; dof: Dof }[];   // directions nothing is stiff in: left out, and zero
  stats: { nodes: number; members: number; plates: number; dofs: number; free: number; stored: number; pivotRatio: number };
  warnings: string[];
}

export type AnalysisErrorCode = 'bad-model' | 'no-supports' | 'mechanism';
/** Thrown instead of returning numbers that mean nothing. */
export class AnalysisError extends Error {
  code: AnalysisErrorCode; node?: string; dof?: Dof; member?: string;
  constructor(code: AnalysisErrorCode, message: string, where: { node?: string; dof?: Dof; member?: string } = {}) {
    super(message); this.name = 'AnalysisError'; this.code = code; this.node = where.node; this.dof = where.dof; this.member = where.member;
  }
}
