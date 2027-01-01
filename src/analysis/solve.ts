// The solver: takes a model (model.ts), checks it, and works out how every node moves and what every member and support
// carries, for each load case. The method is the direct stiffness method, the one the established frame programs use.
// What is reported, and with which signs, is in CONVENTIONS.md.

import { AnalysisError, DOFS, type CaseResult, type Dof, type LoadCase, type LocalLoad, type MemberResult, type Model, type PlateResult, type Six, type Solution, type Vec3 } from './model.ts';
import { fixedEndForces, localAxes, localStiffness, release, type Axes, type Released, type Stiff } from './frame.ts';
import { plateForces, plateGeometry, plateLoad, plateStiffness, type PlateGeom } from './plate.ts';
import { add, createSkyline, factor, solveInPlace } from './skyline.ts';
import { stationOf, stationPlaces } from './results.ts';

export const ENGINE = 'analysis 0.3.0';
export interface SolveOptions { stations?: number }       // how many evenly spaced places along each member results are kept at (11)

const bad = (message: string, where: { node?: string; member?: string } = {}) => new AnalysisError('bad-model', message, where);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const vec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(finite);
const dofIndex = (d: Dof, what: string): number => { const i = DOFS.indexOf(d); if (i < 0) throw bad(`${what}: "${d}" is not one of ${DOFS.join(', ')}`); return i; };

interface Slab { id: string; at: number[]; geom: PlateGeom; R: number[]; E: number; nu: number; G: number; t: number; kg: Float64Array; wt: number }
/** Anything with a stiffness between some nodes: a member (two nodes) or a plate (four). k is square, six directions per node, global axes. */
interface Piece { at: number[]; k: Float64Array }
interface Bar { id: string; a: number; b: number; A: Vec3; arms: [Vec3, Vec3] | null; ax: Axes; R: number[]; stiff: Stiff; k0: Float64Array; rel: Released; kg: Float64Array; wt: number }

/** d (six numbers per node, global) to local axes, or with `back` the other way. R: the local axes as rows. */
function turn(R: number[], v: ArrayLike<number>, back = false): Float64Array {
  const o = new Float64Array(v.length);
  for (let b = 0; b < v.length; b += 3) for (let i = 0; i < 3; i++)
    o[b + i] = back ? R[i] * v[b] + R[3 + i] * v[b + 1] + R[6 + i] * v[b + 2] : R[i * 3] * v[b] + R[i * 3 + 1] * v[b + 1] + R[i * 3 + 2] * v[b + 2];
  return o;
}
/** Tᵀ·k·T: a member's stiffness in global axes. */
function toGlobal(k: Float64Array, R: number[]): Float64Array {
  const n = Math.round(Math.sqrt(k.length)), t = new Float64Array(n * n), g = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let b = 0; b < n; b += 3) for (let c = 0; c < 3; c++)
    t[i * n + b + c] = k[i * n + b] * R[c] + k[i * n + b + 1] * R[3 + c] + k[i * n + b + 2] * R[6 + c];
  for (let a = 0; a < n; a += 3) for (let r = 0; r < 3; r++) for (let j = 0; j < n; j++)
    g[(a + r) * n + j] = R[r] * t[a * n + j] + R[3 + r] * t[(a + 1) * n + j] + R[6 + r] * t[(a + 2) * n + j];
  return g;
}

/** Stiff arms. How the two nodes move (twelve, global) to how the ends of the member move: an end goes with its node and is swung by the node's turning. */
function atEnds(arms: [Vec3, Vec3] | null, v: Float64Array): Float64Array {
  if (!arms) return v;
  const o = Float64Array.from(v);
  for (let e = 0; e < 2; e++) { const [x, y, z] = arms[e], b = 6 * e, rx = v[b + 3], ry = v[b + 4], rz = v[b + 5]; o[b] += ry * z - rz * y; o[b + 1] += rz * x - rx * z; o[b + 2] += rx * y - ry * x; }
  return o;
}
/** Stiff arms. What the joints put on the ends of the member (twelve, global) to what that is at the nodes: the same force, and its moment about the node. */
function atNodes(arms: [Vec3, Vec3] | null, f: Float64Array): Float64Array {
  if (!arms) return f;
  const o = Float64Array.from(f);
  for (let e = 0; e < 2; e++) { const [x, y, z] = arms[e], b = 6 * e, fx = f[b], fy = f[b + 1], fz = f[b + 2]; o[b + 3] += y * fz - z * fy; o[b + 4] += z * fx - x * fz; o[b + 5] += x * fy - y * fx; }
  return o;
}
/** A member's global stiffness between its ends, to the same between its nodes. */
function withArms(k: Float64Array, arms: [Vec3, Vec3] | null): Float64Array {
  if (!arms) return k;
  const half = new Float64Array(144), col = new Float64Array(12), out = new Float64Array(144);
  for (let j = 0; j < 12; j++) {           // k times the arm matrix, a column at a time: column j is k times (how the ends move when node direction j moves by one)
    const unit = new Float64Array(12); unit[j] = 1; const e = atEnds(arms, unit);
    for (let i = 0; i < 12; i++) { let v = 0; for (let q = 0; q < 12; q++) v += k[i * 12 + q] * e[q]; half[i * 12 + j] = v; }
  }
  for (let j = 0; j < 12; j++) { for (let i = 0; i < 12; i++) col[i] = half[i * 12 + j]; const n = atNodes(arms, col); for (let i = 0; i < 12; i++) out[i * 12 + j] = n[i]; }
  return out;
}

/** An order to number the nodes in that keeps connected nodes close together (reverse Cuthill-McKee), so the matrix stays narrow. */
function ordering(n: number, pairs: [number, number][]): number[] {
  const near: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of pairs) { near[a].push(b); near[b].push(a); }
  const seen = new Uint8Array(n), order: number[] = [], byDegree = (a: number, b: number) => near[a].length - near[b].length || a - b;
  const starts = Array.from({ length: n }, (_, i) => i).sort(byDegree);
  for (const s of starts) {
    if (seen[s]) continue;
    seen[s] = 1; order.push(s);
    for (let q = order.length - 1; q < order.length; q++) {
      const next = near[order[q]].filter((k) => !seen[k]).sort(byDegree);
      for (const k of next) if (!seen[k]) { seen[k] = 1; order.push(k); }
    }
  }
  return order.reverse();
}

export function solve(model: Model, options: SolveOptions = {}): Solution {
  const warnings: string[] = [];
  // ---- the nodes
  if (!Array.isArray(model.nodes) || !model.nodes.length) throw bad('the model has no nodes');
  const nodeAt = new Map<string, number>(), N = model.nodes.length;
  model.nodes.forEach((p, i) => {
    if (nodeAt.has(p.id)) throw bad(`two nodes are called ${p.id}`, { node: p.id });
    if (!vec(p.at)) throw bad(`node ${p.id} has no proper position`, { node: p.id });
    nodeAt.set(p.id, i);
  });
  const P = (i: number) => model.nodes[i].at;

  // ---- the members
  const barAt = new Map<string, number>();
  const bars: Bar[] = (model.members ?? []).map((m, i) => {
    const where = { member: m.id };
    if (barAt.has(m.id)) throw bad(`two members are called ${m.id}`, where);
    barAt.set(m.id, i);
    const a = nodeAt.get(m.from), b = nodeAt.get(m.to);
    if (a === undefined) throw bad(`member ${m.id} starts at node ${m.from}, which does not exist`, where);
    if (b === undefined) throw bad(`member ${m.id} ends at node ${m.to}, which does not exist`, where);
    for (const o of [m.offset?.from, m.offset?.to]) if (o !== undefined && !vec(o)) throw bad(`member ${m.id}: a stiff arm is not three numbers`, where);
    const oa = m.offset?.from, ob = m.offset?.to, arms: [Vec3, Vec3] | null = oa || ob ? [oa ?? [0, 0, 0], ob ?? [0, 0, 0]] : null;
    const A: Vec3 = arms ? [P(a)[0] + arms[0][0], P(a)[1] + arms[0][1], P(a)[2] + arms[0][2]] : P(a), B: Vec3 = arms ? [P(b)[0] + arms[1][0], P(b)[1] + arms[1][1], P(b)[2] + arms[1][2]] : P(b);
    const ax = localAxes(A, B, m.roll ?? 0);
    if (!(ax.L > 1e-9)) throw bad(`member ${m.id} has no length`, where);
    if (m.roll !== undefined && !finite(m.roll)) throw bad(`member ${m.id}: its roll is not a number`, where);
    const M = m.material, S = m.section, truss = m.kind === 'truss';
    if (!M || !(finite(M.E) && M.E > 0) || !(finite(M.G) && M.G > 0)) throw bad(`member ${m.id}: its material needs E and G above nought`, where);
    if (!S || ![S.A, S.Iy, S.Iz].every((v) => finite(v) && v > 0) || !(finite(S.J) && (S.J > 0 || (truss && S.J === 0)))) throw bad(`member ${m.id}: its section needs A, Iy, Iz and J above nought`, where);
    for (const v of [S.Asy, S.Asz]) if (v !== undefined && !(finite(v) && v > 0)) throw bad(`member ${m.id}: a shear area has to be above nought, or left out`, where);
    if (M.density !== undefined && !(finite(M.density) && M.density >= 0)) throw bad(`member ${m.id}: its density is not a proper number`, where);
    const stiff: Stiff = { EA: M.E * S.A, EIy: M.E * S.Iy, EIz: M.E * S.Iz, GJ: truss ? 0 : M.G * S.J, GAsy: S.Asy ? M.G * S.Asy : 0, GAsz: S.Asz ? M.G * S.Asz : 0 };
    const k0 = localStiffness(stiff, ax.L);
    const released = [...(m.release?.from ?? []).map((d) => dofIndex(d, `member ${m.id}`)), ...(m.release?.to ?? []).map((d) => 6 + dofIndex(d, `member ${m.id}`)), ...(truss ? [4, 5, 10, 11] : [])];
    const rel = release(k0, released, m.id), R = [...ax.x, ...ax.y, ...ax.z];
    return { id: m.id, a, b, A, arms, ax, R, stiff, k0, rel, kg: withArms(toGlobal(rel.k, R), arms), wt: (M.density ?? -1) * S.A };
  });

  // ---- the plates
  const slabAt = new Map<string, number>();
  const slabs: Slab[] = (model.plates ?? []).map((p, i) => {
    const where = { member: p.id };
    if (slabAt.has(p.id)) throw bad(`two plates are called ${p.id}`, where);
    slabAt.set(p.id, i);
    if (!Array.isArray(p.nodes) || p.nodes.length !== 4) throw bad(`plate ${p.id} needs four corners`, where);
    const at = p.nodes.map((id) => { const k = nodeAt.get(id); if (k === undefined) throw bad(`plate ${p.id} has a corner at node ${id}, which does not exist`, where); return k; });
    if (new Set(at).size !== 4) throw bad(`plate ${p.id} uses a node for two of its corners`, where);
    if (!(finite(p.thickness) && p.thickness > 0)) throw bad(`plate ${p.id}: its thickness has to be above nought`, where);
    const M = p.material;
    if (!M || !(finite(M.E) && M.E > 0) || !(finite(M.G) && M.G > 0)) throw bad(`plate ${p.id}: its material needs E and G above nought`, where);
    const nu = M.nu ?? M.E / (2 * M.G) - 1;
    if (!(finite(nu) && nu >= 0 && nu < 0.5)) throw bad(`plate ${p.id}: its material needs a Poisson's ratio (nu) between 0 and 0.5` + (M.nu === undefined ? `; the one its E and G imply is ${nu.toFixed(2)}, so give one` : ''), where);
    if (M.density !== undefined && !(finite(M.density) && M.density >= 0)) throw bad(`plate ${p.id}: its density is not a proper number`, where);
    const geom = plateGeometry(at.map(P), p.id), R = [...geom.axes[0], ...geom.axes[1], ...geom.axes[2]];
    return { id: p.id, at, geom, R, E: M.E, nu, G: M.G, t: p.thickness, kg: toGlobal(plateStiffness(geom, M.E, nu, M.G, p.thickness), R), wt: (M.density ?? -1) * p.thickness };
  });
  const pieces: Piece[] = [...bars.map((b) => ({ at: [b.a, b.b], k: b.kg })), ...slabs.map((p) => ({ at: p.at, k: p.kg }))];
  const dofOf = (piece: Piece, e: number) => 6 * piece.at[(e / 6) | 0] + (e % 6);

  // ---- the supports
  const held = new Uint8Array(6 * N), spring = new Float64Array(6 * N), settle = new Float64Array(6 * N), supported = new Set<number>();
  for (const s of model.supports ?? []) {
    const i = nodeAt.get(s.node);
    if (i === undefined) throw bad(`a support is at node ${s.node}, which does not exist`, { node: s.node });
    const fix = s.fix === 'fixed' ? [0, 1, 2, 3, 4, 5] : s.fix === 'pinned' ? [0, 1, 2] : (s.fix ?? []).map((d) => dofIndex(d, `the support at ${s.node}`));
    for (const d of fix) held[6 * i + d] = 1;
    for (const [d, k] of Object.entries(s.spring ?? {})) { if (!(finite(k) && k >= 0)) throw bad(`the support at ${s.node}: a spring stiffness has to be nought or more`, { node: s.node }); spring[6 * i + dofIndex(d as Dof, `the support at ${s.node}`)] += k as number; }
    for (const [d, v] of Object.entries(s.settle ?? {})) { if (!finite(v)) throw bad(`the support at ${s.node}: a settlement is not a number`, { node: s.node }); settle[6 * i + dofIndex(d as Dof, `the support at ${s.node}`)] = v as number; }
    if (fix.length || Object.keys(s.spring ?? {}).length) supported.add(i);
  }
  for (let q = 0; q < 6 * N; q++) {
    if (settle[q] !== 0 && !held[q]) throw bad(`node ${model.nodes[(q / 6) | 0].id}: a settlement is given for ${DOFS[q % 6]}, which is not held`, { node: model.nodes[(q / 6) | 0].id });
    if (held[q] && spring[q] > 0) throw bad(`node ${model.nodes[(q / 6) | 0].id}: direction ${DOFS[q % 6]} is both held and on a spring. It can be one or the other`, { node: model.nodes[(q / 6) | 0].id });
  }
  if (!held.some((v) => v === 1) && !spring.some((v) => v > 0)) throw new AnalysisError('no-supports', 'nothing holds the structure: it has no supports');

  // ---- the load cases, each member's loads turned into its local axes
  if (!Array.isArray(model.cases) || !model.cases.length) throw bad('the model has no load case');
  const caseIds = new Set<string>();
  const prepared = model.cases.map((c: LoadCase) => {
    if (caseIds.has(c.id)) throw bad(`two load cases are called ${c.id}`);
    caseIds.add(c.id);
    const node = new Float64Array(6 * N), onBar: LocalLoad[][] = bars.map(() => []), onSlab: (Float64Array | null)[] = slabs.map(() => null);       // onSlab: a plate's loads as forces at its corners, global
    const spread = (i: number, q: Vec3, axes: 'global' | 'local' | undefined) => {
      const p = slabs[i], R = p.R, local: Vec3 = axes === 'local' ? q : [R[0] * q[0] + R[1] * q[1] + R[2] * q[2], R[3] * q[0] + R[4] * q[1] + R[5] * q[2], R[6] * q[0] + R[7] * q[1] + R[8] * q[2]];
      const f = turn(R, plateLoad(p.geom, local), true), had = onSlab[i];
      if (had) for (let e = 0; e < 24; e++) had[e] += f[e]; else onSlab[i] = f;
    };
    for (const l of c.nodeLoads ?? []) {
      const i = nodeAt.get(l.node);
      if (i === undefined) throw bad(`load case ${c.id}: a load is at node ${l.node}, which does not exist`, { node: l.node });
      for (const [v, o] of [[l.force, 0], [l.moment, 3]] as const) { if (v === undefined) continue; if (!vec(v)) throw bad(`load case ${c.id}: the load at node ${l.node} is not three numbers`, { node: l.node }); for (let d = 0; d < 3; d++) node[6 * i + o + d] += v[d]; }
    }
    const local = (bar: Bar, v: Vec3 | undefined, axes: 'global' | 'local' | undefined, what: string): Vec3 => {
      if (v === undefined) return [0, 0, 0];
      if (!vec(v)) throw bad(`load case ${c.id}: ${what} on member ${bar.id} is not three numbers`, { member: bar.id });
      const R = bar.R;
      return axes === 'local' ? [v[0], v[1], v[2]] : [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
    };
    const theBar = (id: string): Bar => { const i = barAt.get(id); if (i === undefined) throw bad(`load case ${c.id}: a load is on member ${id}, which does not exist`, { member: id }); return bars[i]; };
    for (const l of c.pointLoads ?? []) {
      const bar = theBar(l.member), L = bar.ax.L;
      if (!finite(l.a) || l.a < -1e-9 * L || l.a > L * (1 + 1e-9)) throw bad(`load case ${c.id}: a point load on member ${l.member} is at ${l.a} m, off the member (it is ${L} m long)`, { member: l.member });
      onBar[barAt.get(l.member)!].push({ type: 'point', a: Math.min(Math.max(l.a, 0), L), f: local(bar, l.force, l.axes, 'a force'), m: local(bar, l.moment, l.axes, 'a moment') });
    }
    for (const l of c.lineLoads ?? []) {
      const bar = theBar(l.member), L = bar.ax.L, a = l.a ?? 0, b = l.b ?? L;
      if (!finite(a) || !finite(b) || a < -1e-9 * L || b > L * (1 + 1e-9) || !(b > a)) throw bad(`load case ${c.id}: a line load on member ${l.member} runs from ${a} m to ${b} m, which is not a stretch of the member (it is ${L} m long)`, { member: l.member });
      onBar[barAt.get(l.member)!].push({ type: 'line', a: Math.max(a, 0), b: Math.min(b, L), w1: local(bar, l.w1, l.axes, 'a line load'), w2: local(bar, l.w2 ?? l.w1, l.axes, 'a line load') });
    }
    for (const l of c.areaLoads ?? []) {
      const i = slabAt.get(l.plate);
      if (i === undefined) throw bad(`load case ${c.id}: a load is on plate ${l.plate}, which does not exist`, { member: l.plate });
      if (!vec(l.q)) throw bad(`load case ${c.id}: the load on plate ${l.plate} is not three numbers`, { member: l.plate });
      spread(i, l.q, l.axes);
    }
    if (c.gravity !== undefined) {
      if (!vec(c.gravity)) throw bad(`load case ${c.id}: gravity is not three numbers`);
      slabs.forEach((p, i) => {
        if (p.wt < 0) { const w = `plate ${p.id} has no density: it carries no weight of its own`; if (!warnings.includes(w)) warnings.push(w); return; }
        if (p.wt > 0) spread(i, [p.wt * c.gravity![0], p.wt * c.gravity![1], p.wt * c.gravity![2]], 'global');
      });
      bars.forEach((bar, i) => {
        if (bar.wt < 0) { const w = `member ${bar.id} has no density: it carries no weight of its own`; if (!warnings.includes(w)) warnings.push(w); return; }
        const g = c.gravity!, w = local(bar, [bar.wt * g[0], bar.wt * g[1], bar.wt * g[2]], 'global', 'gravity');
        if (w[0] || w[1] || w[2]) onBar[i].push({ type: 'line', a: 0, b: bar.ax.L, w1: w, w2: w });
      });
    }
    return { id: c.id, node, onBar, onSlab };
  });

  // ---- which directions take part
  const diag = new Float64Array(6 * N);
  for (const piece of pieces) for (let e = 0, n = 6 * piece.at.length; e < n; e++) diag[dofOf(piece, e)] += piece.k[e * (n + 1)];
  const inactive: { node: string; dof: Dof }[] = [], eq = new Int32Array(6 * N).fill(-1);
  for (let q = 0; q < 6 * N; q++) if (!held[q] && diag[q] === 0 && spring[q] === 0) {
    inactive.push({ node: model.nodes[(q / 6) | 0].id, dof: DOFS[q % 6] });
    for (const c of prepared) if (c.node[q] !== 0) throw new AnalysisError('mechanism', `load case ${c.id} puts a load on node ${model.nodes[(q / 6) | 0].id} in direction ${DOFS[q % 6]}, and nothing there can resist it`, { node: model.nodes[(q / 6) | 0].id, dof: DOFS[q % 6] });
    held[q] = 2;
    if (q % 6 < 3) warnings.push(`nothing holds node ${model.nodes[(q / 6) | 0].id} along ${DOFS[q % 6]}: that direction is left out of the analysis`);
  }
  const where: number[] = [];
  const joined: [number, number][] = [];
  for (const piece of pieces) for (let a = 0; a < piece.at.length; a++) for (let b = a + 1; b < piece.at.length; b++) joined.push([piece.at[a], piece.at[b]]);
  for (const i of ordering(N, joined)) for (let d = 0; d < 6; d++) if (!held[6 * i + d]) { eq[6 * i + d] = where.length; where.push(6 * i + d); }
  const free = where.length;

  // ---- the stiffness of the whole structure, and its factors
  const first = Int32Array.from({ length: free }, (_, j) => j), idx = (bar: Bar, e: number) => 6 * (e < 6 ? bar.a : bar.b) + (e % 6);
  for (const piece of pieces) {
    const n = 6 * piece.at.length; let low = free;
    for (let e = 0; e < n; e++) { const q = eq[dofOf(piece, e)]; if (q >= 0 && q < low) low = q; }
    for (let e = 0; e < n; e++) { const q = eq[dofOf(piece, e)]; if (q >= 0 && low < first[q]) first[q] = low; }
  }
  const K = createSkyline(first);
  for (const piece of pieces) for (let e = 0, n = 6 * piece.at.length; e < n; e++) {
    const qe = eq[dofOf(piece, e)]; if (qe < 0) continue;
    for (let f = e; f < n; f++) { const qf = eq[dofOf(piece, f)]; if (qf < 0) continue; const v = piece.k[e * n + f]; if (v !== 0 || e === f) add(K, qe, qf, qe === qf && e !== f ? 2 * v : v); }
  }
  for (let j = 0; j < free; j++) if (spring[where[j]] > 0) add(K, j, j, spring[where[j]]);
  const done = factor(K);
  if (done.bad >= 0) {
    const q = where[done.bad], id = model.nodes[(q / 6) | 0].id, dof = DOFS[q % 6];
    throw new AnalysisError('mechanism', `the structure is free to move: the solver found nothing holding node ${id} in direction ${dof}. Look for a missing support, a missing brace or a hinge too many near there`, { node: id, dof });
  }
  if (done.minRatio < 1e-8) warnings.push(`the structure is close to being free to move somewhere (smallest pivot ${done.minRatio.toExponential(1)} of its size): the answers may have lost digits`);

  // ---- each load case
  const count = Math.max(2, Math.floor(options.stations ?? 11));
  const size = Math.max(1, ...model.nodes.map((p) => Math.hypot(p.at[0], p.at[1], p.at[2])));
  const cases: Record<string, CaseResult> = {};
  for (const c of prepared) {
    const fixedEnd = bars.map((bar, i) => c.onBar[i].length ? fixedEndForces(bar.stiff, bar.ax.L, bar.k0, c.onBar[i]) : null);
    const felt = bars.map((bar, i) => fixedEnd[i] ? bar.rel.forces(fixedEnd[i]!) : null);
    // Start with every free direction at rest and every support where it is put (sunk or turned, if it is). Work out what is then
    // out of balance at the joints from the members' own stiffnesses, solve for the movement that takes it up, add it on; and once or
    // twice more for what rounding in the factors leaves, which wins back the digits a badly conditioned structure loses.
    const u = Float64Array.from(settle);
    let largest = 0;
    for (let pass = 0; pass < 3; pass++) {
      const left = new Float64Array(6 * N); left.set(c.node);
      for (const piece of pieces) {
        const n = 6 * piece.at.length, dg = new Float64Array(n); let moved = false;
        for (let e = 0; e < n; e++) { dg[e] = u[dofOf(piece, e)]; if (dg[e] !== 0) moved = true; }
        if (moved) for (let e = 0; e < n; e++) { let v = 0; for (let j = 0; j < n; j++) v += piece.k[e * n + j] * dg[j]; left[dofOf(piece, e)] -= v; }
      }
      bars.forEach((bar, i) => { if (felt[i]) { const g = atNodes(bar.arms, turn(bar.R, felt[i]!, true)); for (let e = 0; e < 12; e++) left[idx(bar, e)] -= g[e]; } });
      slabs.forEach((p, i) => { const f = c.onSlab[i]; if (f) for (let e = 0; e < 24; e++) left[6 * p.at[(e / 6) | 0] + (e % 6)] += f[e]; });
      const more = Float64Array.from(where, (q) => left[q] - spring[q] * u[q]);
      let worst = 0; for (let j = 0; j < free; j++) worst = Math.max(worst, Math.abs(more[j]));
      if (pass === 0) largest = worst; else if (!(worst > 1e-14 * largest)) break;
      solveInPlace(K, more);
      for (let j = 0; j < free; j++) u[where[j]] += more[j];
    }

    // what each member carries, and what the joints give the members
    const given = new Float64Array(6 * N), summed = new Float64Array(6 * N), members: Record<string, MemberResult> = {};      // summed: the sizes of the forces that meet at each joint
    const applied = { force: [0, 0, 0] as Vec3, moment: [0, 0, 0] as Vec3 };
    let sizeF = 0, sizeM = 0;       // how big the forces and moments being balanced are, each counted whichever way it points
    const sum = (at: Vec3, F: ArrayLike<number>, o: number, into: { force: Vec3; moment: Vec3 }, withMoment: boolean) => {
      const fx = F[o], fy = F[o + 1], fz = F[o + 2], mx = at[1] * fz - at[2] * fy, my = at[2] * fx - at[0] * fz, mz = at[0] * fy - at[1] * fx;
      into.force[0] += fx; into.force[1] += fy; into.force[2] += fz;
      into.moment[0] += mx; into.moment[1] += my; into.moment[2] += mz;
      sizeF += Math.hypot(fx, fy, fz); sizeM += Math.hypot(mx, my, mz);
      if (withMoment) { into.moment[0] += F[o + 3]; into.moment[1] += F[o + 4]; into.moment[2] += F[o + 5]; sizeM += Math.hypot(F[o + 3], F[o + 4], F[o + 5]); }
    };
    bars.forEach((bar, i) => {
      const dg = new Float64Array(12); for (let e = 0; e < 12; e++) dg[e] = u[idx(bar, e)];
      const d = turn(bar.R, atEnds(bar.arms, dg)), ends = new Float64Array(12);
      for (let e = 0; e < 12; e++) { let v = felt[i] ? felt[i]![e] : 0; for (let j = 0; j < 12; j++) v += bar.rel.k[e * 12 + j] * d[j]; ends[e] = v; }
      const g = atNodes(bar.arms, turn(bar.R, ends, true)); for (let e = 0; e < 12; e++) given[idx(bar, e)] += g[e];
      for (let e = 0; e < 12; e++) { let v = 0; for (let j = 0; j < 12; j++) v += Math.abs(bar.kg[e * 12 + j] * dg[j]); summed[idx(bar, e)] += v; }
      const own = bar.rel.ends(d, fixedEnd[i] ?? new Float64Array(12));
      const result: MemberResult = { L: bar.ax.L, axes: [bar.ax.x, bar.ax.y, bar.ax.z], ends: { from: Array.from(ends.subarray(0, 6)) as Six, to: Array.from(ends.subarray(6)) as Six },
        u: { from: Array.from(own.subarray(0, 6)) as Six, to: Array.from(own.subarray(6)) as Six }, loads: c.onBar[i], stiff: bar.stiff, stations: [] };
      result.stations = stationPlaces(bar.ax.L, c.onBar[i], count).map((x) => stationOf(result, x));
      members[bar.id] = result;
      // the member's loads, for the balance of the whole structure
      const A = bar.A, { x: X, y: Y, z: Z } = bar.ax;
      const globalOf = (s: number, v: Vec3, m: Vec3 | null) => {
        const at: Vec3 = [A[0] + X[0] * s, A[1] + X[1] * s, A[2] + X[2] * s];
        const F = [0, 1, 2].map((k) => v[0] * X[k] + v[1] * Y[k] + v[2] * Z[k]);
        const M = m ? [0, 1, 2].map((k) => m[0] * X[k] + m[1] * Y[k] + m[2] * Z[k]) : [0, 0, 0];
        sum(at, [...F, ...M], 0, applied, true);
      };
      for (const q of c.onBar[i]) {
        if (q.type === 'point') globalOf(q.a, q.f, q.m);
        else { const h = (q.b - q.a) / 2, mid = (q.a + q.b) / 2; for (const [gp, wt] of [[-Math.sqrt(0.6), 5 / 9], [0, 8 / 9], [Math.sqrt(0.6), 5 / 9]]) { const s = mid + h * gp, r = (s - q.a) / (q.b - q.a), k = wt * h; globalOf(s, [k * (q.w1[0] + r * (q.w2[0] - q.w1[0])), k * (q.w1[1] + r * (q.w2[1] - q.w1[1])), k * (q.w1[2] + r * (q.w2[2] - q.w1[2]))], null); } }
      }
    });
    const plates: Record<string, PlateResult> = {};
    slabs.forEach((p, i) => {
      const dg = new Float64Array(24), f = c.onSlab[i]; for (let e = 0; e < 24; e++) dg[e] = u[6 * p.at[(e / 6) | 0] + (e % 6)];
      for (let e = 0; e < 24; e++) {       // what the plate takes from its corners: its stiffness times their movement, less the share of its own load each corner was given
        let v = f ? -f[e] : 0, size = 0;
        for (let j = 0; j < 24; j++) { v += p.kg[e * 24 + j] * dg[j]; size += Math.abs(p.kg[e * 24 + j] * dg[j]); }
        given[6 * p.at[(e / 6) | 0] + (e % 6)] += v; summed[6 * p.at[(e / 6) | 0] + (e % 6)] += size;
      }
      plates[p.id] = { axes: p.geom.axes, area: p.geom.area, ...plateForces(p.geom, p.E, p.nu, p.G, p.t, turn(p.R, dg)) };
      if (f) for (let k = 0; k < 4; k++) sum(P(p.at[k]), f, 6 * k, applied, false);
    });
    for (let i = 0; i < N; i++) sum(P(i), c.node, 6 * i, applied, true);

    const displacement: Record<string, Six> = {}, reactions: Record<string, Six> = {}, back = { force: [0, 0, 0] as Vec3, moment: [0, 0, 0] as Vec3 };
    let residual = 0, scale = largest;
    for (let i = 0; i < N; i++) {
      displacement[model.nodes[i].id] = Array.from(u.subarray(6 * i, 6 * i + 6)) as Six;
      const r: Six = [0, 0, 0, 0, 0, 0];
      for (let d = 0; d < 6; d++) {
        const q = 6 * i + d, out = given[q] - c.node[q];           // what the members take from the joint, beyond the load put on it
        if (held[q] === 1) r[d] = out;
        else if (held[q] === 0) { r[d] = -spring[q] * u[q]; residual = Math.max(residual, Math.abs(out - r[d])); scale = Math.max(scale, summed[q]); }
      }
      if (supported.has(i)) { reactions[model.nodes[i].id] = r; sum(P(i), r, 0, back, true); }
    }
    const fScale = Math.max(sizeF, sizeM / size, 1e-300), mScale = Math.max(sizeM, fScale * size);       // where everything is moments (a plate bent by couples), the forces are rounding and are measured against the moments
    const bf: Vec3 = [applied.force[0] + back.force[0], applied.force[1] + back.force[1], applied.force[2] + back.force[2]];
    const bm: Vec3 = [applied.moment[0] + back.moment[0], applied.moment[1] + back.moment[1], applied.moment[2] + back.moment[2]];
    cases[c.id] = { id: c.id, u: displacement, reactions, members, plates, applied, balance: { force: bf, moment: bm, relative: Math.max(Math.hypot(...bf) / fScale, Math.hypot(...bm) / mScale) }, residual: scale > 0 ? residual / scale : 0 };
  }
  return { engine: ENGINE, cases, inactive, stats: { nodes: N, members: bars.length, plates: slabs.length, dofs: 6 * N, free, stored: K.v.length, pivotRatio: done.minRatio }, warnings };
}
