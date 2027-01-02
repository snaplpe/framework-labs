// Reading a solved member anywhere along its length: the internal forces at a cut, and how far that point has moved.
// Both are exact for the loads the engine takes (point loads and loads that vary in a straight line): the forces come from
// balancing the part of the member before the cut, the movement from adding up its curvature from the `from` end.
// Signs are in CONVENTIONS.md section 8.

import { AnalysisError, type CaseResult, type LocalLoad, type MemberResult, type Model, type PlateResult, type Station, type Vec3 } from './model.ts';
import { pointwise } from './frame.ts';

const GAUSS = [[-Math.sqrt(0.6), 5 / 9], [0, 8 / 9], [Math.sqrt(0.6), 5 / 9]];

/** N, Vy, Vz, T, My, Mz at distance x (just before any point load that sits exactly there). */
export function forcesAt(m: MemberResult, x: number): [number, number, number, number, number, number] {
  const e = m.ends.from;
  // everything acting on the part of the member before the cut, as a force and as a moment about the cut
  let fx = e[0], fy = e[1], fz = e[2], mx = e[3], my = e[4] + x * e[2], mz = e[5] - x * e[1];
  pointwise(m.loads, x, (s, f, mo) => {
    fx += f[0]; fy += f[1]; fz += f[2]; my -= (s - x) * f[2]; mz += (s - x) * f[1];
    if (mo) { mx += mo[0]; my += mo[1]; mz += mo[2]; }
  });
  return [-fx, -fy, -fz, -mx, -my, -mz];
}

/** Where along the member something changes abruptly: the places an integral has to stop and start again. */
function breaks(loads: LocalLoad[], x: number): number[] {
  const at = [0, x];
  for (const q of loads) { if (q.type === 'point') { if (q.a > 0 && q.a < x) at.push(q.a); } else { if (q.a > 0 && q.a < x) at.push(q.a); if (q.b > 0 && q.b < x) at.push(q.b); } }
  return at.sort((a, b) => a - b);
}

/** Internal forces and movement at distance x from the `from` end of a solved member. */
export function stationOf(m: MemberResult, x: number): Station {
  const [N, Vy, Vz, T, My, Mz] = forcesAt(m, x), u0 = m.u.from, k = m.stiff;
  let ux = u0[0], uy = u0[1] + u0[5] * x, uz = u0[2] - u0[4] * x;
  const at = breaks(m.loads, x);
  for (let i = 0; i + 1 < at.length; i++) {
    const half = (at[i + 1] - at[i]) / 2, mid = (at[i + 1] + at[i]) / 2;
    if (half <= 0) continue;
    for (const [g, wt] of GAUSS) {
      const s = mid + half * g, f = forcesAt(m, s), w = wt * half;
      ux += w * f[0] / k.EA;
      uy += w * (x - s) * f[5] / k.EIz; if (k.GAsy > 0) uy += w * f[1] / k.GAsy;
      uz -= w * (x - s) * f[4] / k.EIy; if (k.GAsz > 0) uz += w * f[2] / k.GAsz;
    }
  }
  const [ax, ay, az] = m.axes;
  const d: Vec3 = [ux * ax[0] + uy * ay[0] + uz * az[0], ux * ax[1] + uy * ay[1] + uz * az[1], ux * ax[2] + uy * ay[2] + uz * az[2]];
  return { x, N, Vy, Vz, T, My, Mz, u: [ux, uy, uz], d };
}

/** Internal forces and movement at distance x along one member of a solved load case. */
export function stationAt(result: CaseResult, member: string, x: number): Station {
  const m = result.members[member];
  if (!m) throw new Error(`there is no member ${member} in this result`);
  return stationOf(m, Math.min(Math.max(x, 0), m.L));
}

/** The distances stations are put at: `count` of them evenly from end to end, and one wherever a load starts, stops or sits. */
export function stationPlaces(L: number, loads: LocalLoad[], count: number): number[] {
  const at: number[] = [];
  for (let i = 0; i < count; i++) at.push(i === count - 1 ? L : L * i / (count - 1));
  for (const q of loads) { if (q.type === 'point') at.push(q.a); else at.push(q.a, q.b); }
  at.sort((a, b) => a - b);
  return at.filter((v, i) => i === 0 || v - at[i - 1] > 1e-12 * L);
}

// ---- plates

const CORNER_XI = [-1, 1, 1, -1], CORNER_ETA = [-1, -1, 1, 1], ROOT3 = Math.sqrt(3);

/**
 * The forces in a plate at a place in it. xi and eta run from -1 to 1 across the plate: (-1, -1) is its first corner, xi grows
 * towards its second and eta towards its fourth. The values worked out at its four integration points, where they are most
 * accurate, are carried to the place by fitting a straight-line surface through them (at a corner that is reading on past
 * the points, as stress at the corner of a four-node plate usually is).
 */
export function plateAt(p: PlateResult, xi: number, eta: number): { N: Vec3; M: Vec3; Q: [number, number] } {
  const w = CORNER_XI.map((x, q) => (1 + ROOT3 * x * xi) * (1 + ROOT3 * CORNER_ETA[q] * eta) / 4);
  const mix = <T extends number[]>(key: 'N' | 'M' | 'Q'): T => p.at[0][key].map((_, k) => p.at.reduce((t, a, q) => t + w[q] * a[key][k], 0)) as T;
  return { N: mix<Vec3>('N'), M: mix<Vec3>('M'), Q: mix<[number, number]>('Q') };
}

/**
 * The stress at a node, on one face of the plates that meet there or at their middle: the mean of what each plate has at
 * that corner, as a symmetric three-by-three tensor in the model's axes (Pa). For solid plates of one material. "top" is the
 * face the first plate's own z points to. Where the plates at the node do not lie in one plane (a fold), name the ones to take.
 */
export function stressAtNode(model: Model, k: CaseResult, node: string, face: 'top' | 'middle' | 'bottom' = 'middle', only?: string[]): number[][] {
  const bad = (message: string) => new AnalysisError('bad-model', message, { node });
  const all = model.plates ?? [];
  const these = only ? only.map((id) => { const p = all.find((q) => q.id === id); if (!p) throw bad(`there is no plate ${id}`); if (!p.nodes.includes(node)) throw bad(`plate ${id} does not have node ${node} as a corner`); return p; }) : all.filter((p) => p.nodes.includes(node));
  if (!these.length) throw bad(`there is no plate at node ${node}`);
  const out = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], up = k.plates[these[0].id].axes[2];
  for (const p of these) {
    if (p.layers) throw bad(`plate ${p.id} is built in layers: each layer has a stress of its own, which this does not give`);
    if (p.bendingThickness !== undefined) throw bad(`plate ${p.id} bends as a thicker one than it is (it has hollows): it has no one stress on its face`);
    const r = k.plates[p.id], n = r.axes[2], same = n[0] * up[0] + n[1] * up[1] + n[2] * up[2];
    if (Math.abs(Math.abs(same) - 1) > 1e-9) throw bad(`the plates that meet at node ${node} do not lie in one plane: name the ones to take`);
    const c = p.nodes.indexOf(node), f = plateAt(r, CORNER_XI[c], CORNER_ETA[c]), t = p.thickness, z = face === 'middle' ? 0 : (face === 'top' ? 1 : -1) * Math.sign(same) * t / 2;
    const local = [0, 1, 2].map((q) => f.N[q] / t + 12 * f.M[q] * z / t ** 3), [ex, ey] = r.axes;       // [σx, σy, τxy] in the plate's own axes
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i][j] += (local[0] * ex[i] * ex[j] + local[1] * ey[i] * ey[j] + local[2] * (ex[i] * ey[j] + ey[i] * ex[j])) / these.length;
  }
  return out;
}

/** The three principal stresses of a symmetric stress tensor, largest first (for a plate's face one of them is nought). */
export function principal(stress: number[][]): [number, number, number] {
  const a = stress.map((row) => [...row]);
  // turn the axes, a pair at a time, until no shear is left (Jacobi)
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]), size = Math.abs(a[0][0]) + Math.abs(a[1][1]) + Math.abs(a[2][2]) + off;
    if (off <= 1e-15 * size) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (a[p][q] === 0) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let r = 0; r < 3; r++) { const x = a[r][p], y = a[r][q]; a[r][p] = c * x - s * y; a[r][q] = s * x + c * y; }
      for (let r = 0; r < 3; r++) { const x = a[p][r], y = a[q][r]; a[p][r] = c * x - s * y; a[q][r] = s * x + c * y; }
    }
  }
  return [a[0][0], a[1][1], a[2][2]].sort((x, y) => y - x) as [number, number, number];
}
