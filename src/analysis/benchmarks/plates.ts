// Plate problems with known answers, for the plate element (plate.ts). Same form as catalog.ts.
//
// Two kinds. "Patch" problems have answers the element must give exactly, whatever the shape of the elements: a field of constant
// stress or constant curvature. The others are textbook plates (Timoshenko & Woinowsky-Krieger, Theory of Plates and Shells) that
// a mesh only approaches: for those the tolerance is what the stated mesh is required to reach, and is written next to each.

import type { AreaLoad, LoadCase, Material, Model, NodeDef, PlateDef, Solution, SupportDef, Vec3 } from '../model.ts';
import type { Benchmark, Check } from './catalog.ts';

const C = 'load', EXACT = 1e-9;
const check = (what: string, expected: number, get: (s: Solution) => number, tol = EXACT, scale?: number): Check => ({ what, expected, tol, scale, get });
const u = (node: string, i: number) => (s: Solution) => s.cases[C].u[node][i];
const model = (nodes: NodeDef[], plates: PlateDef[], supports: SupportDef[], load: Omit<LoadCase, 'id'>): Model => ({ nodes, members: [], plates, supports, cases: [{ id: C, ...load }] });

export const PLATE_STEEL: Material = { name: 'steel', E: 200e9, G: 200e9 / 2.6, nu: 0.3, density: 7850 };
/** Stiff and without sideways strain: a strip of it is exactly a beam. */
const NO_POISSON: Material = { name: 'no Poisson', E: 30e9, G: 15e9, nu: 0 };
const D = (m: Material, t: number) => m.E * t ** 3 / (12 * (1 - m.nu! ** 2));

/**
 * A rectangle a by b cut into n1 by n2 plates. It starts at `origin`, its sides run along `e1` and `e2`, and the plates face e1 × e2.
 * Node i_j is i steps along e1 and j along e2; plate i_j has that node as its first corner. `moved` shifts chosen nodes within the plane.
 */
export function mesh(a: number, b: number, n1: number, n2: number, mat: Material, t: number, origin: Vec3 = [0, 0, 0], e1: Vec3 = [1, 0, 0], e2: Vec3 = [0, 1, 0], moved: Record<string, [number, number]> = {}): { nodes: NodeDef[]; plates: PlateDef[] } {
  const nodes: NodeDef[] = [], plates: PlateDef[] = [];
  for (let i = 0; i <= n1; i++) for (let j = 0; j <= n2; j++) {
    const [d1, d2] = moved[`${i}_${j}`] ?? [0, 0], s = i * a / n1 + d1, r = j * b / n2 + d2;
    nodes.push({ id: `${i}_${j}`, at: [origin[0] + e1[0] * s + e2[0] * r, origin[1] + e1[1] * s + e2[1] * r, origin[2] + e1[2] * s + e2[2] * r] });
  }
  for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) plates.push({ id: `${i}_${j}`, nodes: [`${i}_${j}`, `${i + 1}_${j}`, `${i + 1}_${j + 1}`, `${i}_${j + 1}`], material: mat, thickness: t });
  return { nodes, plates };
}
const each = (n1: number, n2: number, f: (i: number, j: number) => SupportDef | SupportDef[] | null): SupportDef[] => { const out: SupportDef[] = []; for (let i = 0; i <= n1; i++) for (let j = 0; j <= n2; j++) { const s = f(i, j); if (s) out.push(...(Array.isArray(s) ? s : [s])); } return out; };
/** A tensor [xx, yy, xy] given in the axes X, Y, as it reads in a plate's own axes (for plates lying in the X-Y plane). */
const inAxes = (T: Vec3, axes: [Vec3, Vec3, Vec3]): Vec3 => { const c = axes[0][0], s = axes[0][1]; return [c * c * T[0] + s * s * T[1] + 2 * s * c * T[2], s * s * T[0] + c * c * T[1] - 2 * s * c * T[2], (c * c - s * s) * T[2] + s * c * (T[1] - T[0])]; };

export const PLATE_BENCHMARKS: Benchmark[] = [];
const add = (b: Benchmark) => { PLATE_BENCHMARKS.push(b); };

// ---- patch tests: four plates of odd shapes round a middle node that is off centre. The edge nodes are moved as a field of constant
//      strain (or curvature) would move them; the middle node, left free, has to follow the same field, and every plate report the same stress.
const PATCH = { '1_1': [0.17, -0.12] as [number, number], '1_0': [0.1, 0] as [number, number], '0_1': [0, -0.08] as [number, number] };
{ const t = 0.02, m = PLATE_STEEL, { nodes, plates } = mesh(2, 2, 2, 2, m, t, [0, 0, 0], [1, 0, 0], [0, 1, 0], PATCH);
  // in the plane: u = a x + b y, v = c x + d y
  const a = 3e-4, b = 1e-4, c = -2.5e-4, d = 2e-4, ex = a, ey = d, gxy = b + c, k = m.E / (1 - m.nu! ** 2);
  const N: Vec3 = [k * t * (ex + m.nu! * ey), k * t * (ey + m.nu! * ex), m.G * t * gxy];
  const at = (id: string) => nodes.find((p) => p.id === id)!.at;
  add({ id: 'P01', title: 'Patch of four odd-shaped plates stretched and sheared in their plane', source: 'constant strain: every plate has N = t·D·ε, and the free middle node moves as the field does',
    model: model(nodes, plates, each(2, 2, (i, j) => { const [x, y] = at(`${i}_${j}`); return i === 1 && j === 1 ? { node: '1_1', fix: ['uz', 'rx', 'ry'] } : { node: `${i}_${j}`, fix: ['ux', 'uy', 'uz', 'rx', 'ry'], settle: { ux: a * x + b * y, uy: c * x + d * y } }; }), {}),
    checks: [
      check('middle node, along X', a * at('1_1')[0] + b * at('1_1')[1], u('1_1', 0)),
      check('middle node, along Y', c * at('1_1')[0] + d * at('1_1')[1], u('1_1', 1)),
      check('middle node turns in the plane by half of (dv/dx - du/dy)', (c - b) / 2, u('1_1', 5)),
      ...plates.flatMap((p) => [0, 1, 2].map((q) => check(`plate ${p.id}: N${['x', 'y', 'xy'][q]}`, 0, (s) => s.cases[C].plates[p.id].N[q] - inAxes(N, s.cases[C].plates[p.id].axes)[q], EXACT, Math.hypot(...N)))),
    ] });
  // bending: w = (A x² + B y² + C x y) / 2
  const A = 2e-3, B = -1e-3, Cc = 1.5e-3, Db = D(m, t), w = (x: number, y: number) => (A * x * x + B * y * y + Cc * x * y) / 2, rx = (x: number, y: number) => B * y + Cc * x / 2, ry = (x: number, y: number) => -(A * x + Cc * y / 2);
  const M: Vec3 = [-Db * (A + m.nu! * B), -Db * (B + m.nu! * A), -Db * (1 - m.nu!) / 2 * Cc];
  add({ id: 'P02', title: 'The same patch bent and twisted', source: 'constant curvature: every plate has M = -D·(w,xx + ν w,yy) and so on, no shear, and the free middle node follows the field',
    model: model(nodes, plates, each(2, 2, (i, j) => { const [x, y] = at(`${i}_${j}`); return i === 1 && j === 1 ? { node: '1_1', fix: ['ux', 'uy', 'rz'] } : { node: `${i}_${j}`, fix: 'fixed', settle: { uz: w(x, y), rx: rx(x, y), ry: ry(x, y) } }; }), {}),
    checks: [
      check('middle node, deflection', w(at('1_1')[0], at('1_1')[1]), u('1_1', 2)),
      check('middle node, turn about X', rx(at('1_1')[0], at('1_1')[1]), u('1_1', 3)),
      check('middle node, turn about Y', ry(at('1_1')[0], at('1_1')[1]), u('1_1', 4)),
      ...plates.flatMap((p) => [0, 1, 2].map((q) => check(`plate ${p.id}: M${['x', 'y', 'xy'][q]}`, 0, (s) => s.cases[C].plates[p.id].M[q] - inAxes(M, s.cases[C].plates[p.id].axes)[q], EXACT, Math.hypot(...M)))),
      ...plates.map((p) => check(`plate ${p.id}: no shear`, 0, (s) => Math.hypot(...s.cases[C].plates[p.id].Q), EXACT, Math.hypot(...M) / 2)),
    ] });
  // shear through the thickness: w = gx x + gy y with no corner turning. The edge nodes are held to that; the middle node is kept from turning
  // and left free to rise or fall. It has to sit on the same slope, and every plate report the same shear. This holds only if the shear
  // strains are turned into x and y with the plate's shape as it is at each point: taking that shape at the plate's middle, as some
  // programs do, passes on rectangles and fails here.
  const gx = 2e-4, gy = -1.2e-4, Q: [number, number] = [5 / 6 * m.G * t * gx, 5 / 6 * m.G * t * gy];
  add({ id: 'P18', title: 'The same patch sheared through its thickness, its corners kept from turning', source: 'constant shear strain: every plate has Q = (5/6)·G·t·γ, and the middle node, free to move up and down, stays on the slope',
    model: model(nodes, plates, each(2, 2, (i, j) => { const [x, y] = at(`${i}_${j}`); return i === 1 && j === 1 ? { node: '1_1', fix: ['ux', 'uy', 'rx', 'ry', 'rz'] } : { node: `${i}_${j}`, fix: 'fixed', settle: { uz: gx * x + gy * y } }; }), {}),
    checks: [
      check('middle node, deflection', gx * at('1_1')[0] + gy * at('1_1')[1], u('1_1', 2)),
      ...plates.flatMap((p) => [0, 1].map((q) => check(`plate ${p.id}: Q${['x', 'y'][q]}`, 0, (s) => { const ax = s.cases[C].plates[p.id].axes; return s.cases[C].plates[p.id].Q[q] - (Q[0] * ax[q][0] + Q[1] * ax[q][1]); }, EXACT, Math.hypot(...Q)))),
      ...plates.map((p) => check(`plate ${p.id}: no moment`, 0, (s) => Math.hypot(...s.cases[C].plates[p.id].M), EXACT, Math.hypot(...Q))),
    ] }); }

// ---- a strip of plates is a beam
{ const L = 2.4, b = 0.5, t = 0.05, m = NO_POISSON, EI = m.E * b * t ** 3 / 12, Mo = 900, P = 400, n = 4;
  const strip = (n1: number, load: Omit<LoadCase, 'id'>) => { const { nodes, plates } = mesh(L, b, n1, 1, m, t); return model(nodes, plates, [{ node: '0_0', fix: 'fixed' }, { node: '0_1', fix: 'fixed' }], load); };
  add({ id: 'P03', title: 'Cantilever strip of plates bent by a moment at its end', source: 'a beam: tip deflection ML²/2EI, tip slope ML/EI, the same moment per metre of width all along',
    model: strip(n, { nodeLoads: [{ node: `${n}_0`, moment: [0, -Mo / 2, 0] }, { node: `${n}_1`, moment: [0, -Mo / 2, 0] }] }),        // about -Y: the tip goes up (+Z)
    checks: [
      check('tip deflection', Mo * L * L / (2 * EI), u(`${n}_0`, 2)),
      check('tip slope', -Mo * L / EI, u(`${n}_1`, 4)),
      check('moment in the first plate', -Mo / b, (s) => s.cases[C].plates['0_0'].M[0]),          // the +Z face is squeezed: negative
      check('moment in the last plate', -Mo / b, (s) => s.cases[C].plates[`${n - 1}_0`].M[0]),
      check('no moment across the strip', 0, (s) => s.cases[C].plates['1_0'].M[1], EXACT, Mo / b),
    ] });
  const n2 = 16, GAs = 5 / 6 * m.G * b * t;
  add({ id: 'P04', title: 'Cantilever strip of 16 plates with a load at its end', source: 'a beam: PL³/3EI + PL/(5/6·GA). Required of 16 plates: within 0.2%',
    model: strip(n2, { nodeLoads: [{ node: `${n2}_0`, force: [0, 0, -P / 2] }, { node: `${n2}_1`, force: [0, 0, -P / 2] }] }),
    checks: [
      check('tip deflection', -(P * L ** 3 / (3 * EI) + P * L / GAs), u(`${n2}_0`, 2), 2e-3),
      check('shear in a plate, per metre of width', -P / b, (s) => s.cases[C].plates['5_0'].Q[0], 1e-6),
      check('moment at the middle of plate 4, per metre of width', P * (L - 4.5 * L / n2) / b, (s) => s.cases[C].plates['4_0'].M[0], 1e-6),
    ] }); }

// ---- a short thick strip cut into odd-shaped plates: a tenth of its deflection is shear, which the odd shapes must not spoil
{ const L = 1, b = 0.5, t = 0.4, m = NO_POISSON, P = 5e5, n = 8, EI = m.E * b * t ** 3 / 12, GAs = 5 / 6 * m.G * b * t;
  const push: Record<string, [number, number]> = {}; for (let i = 1; i < n; i++) { push[`${i}_1`] = [(i % 2 ? 0.25 : -0.25) * L / n, (i % 3 - 1) * 0.06]; push[`${i}_0`] = [(i % 2 ? -0.2 : 0.2) * L / n, 0]; push[`${i}_2`] = [(i % 3 - 1) * 0.2 * L / n, 0]; }
  const { nodes, plates } = mesh(L, b, n, 2, m, t, [0, 0, 0], [1, 0, 0], [0, 1, 0], push);
  add({ id: 'P12', title: 'Short thick cantilever strip cut into 16 odd-shaped plates, load at its end', source: 'a beam: PL³/3EI + PL/(5/6·GA), of which the second part is 9%. Required: within 0.5%',
    model: model(nodes, plates, ['0_0', '0_1', '0_2'].map((node) => ({ node, fix: 'fixed' as const })), { nodeLoads: [{ node: `${n}_0`, force: [0, 0, -P / 4] }, { node: `${n}_1`, force: [0, 0, -P / 2] }, { node: `${n}_2`, force: [0, 0, -P / 4] }] }),
    checks: [check('tip deflection', -(P * L ** 3 / (3 * EI) + P * L / GAs), u(`${n}_1`, 2), 5e-3)] }); }

// ---- a deep strip loaded in its own plane (a wall on its side)
{ const L = 10, h = 1, t = 0.1, m = PLATE_STEEL, I = t * h ** 3 / 12, Mo = 5e4, n = 10;
  const { nodes, plates } = mesh(L, h, n, 1, m, t);
  const flat = each(n, 1, (i, j) => ({ node: `${i}_${j}`, fix: ['uz', 'rx', 'ry'] }));
  add({ id: 'P05', title: 'Deep strip bent in its own plane by a couple at its end, ten plates long and one deep', source: 'pure bending: v = κx²/2 along an edge, κ = M/EI. The element has to give this with one plate through the depth. Required: within 0.03% (the tie on how the corners turn costs 0.022%)',
    model: model(nodes, plates, [...flat, { node: '0_0', fix: ['ux', 'uy'] }, { node: '0_1', fix: ['ux'] }], { nodeLoads: [{ node: `${n}_0`, force: [Mo / h, 0, 0] }, { node: `${n}_1`, force: [-Mo / h, 0, 0] }] }),       // bottom pulled, top pushed: the tip goes up (+Y)
    checks: [
      check('tip deflection', Mo * L * L / (2 * m.E * I), u(`${n}_0`, 1), 3e-4),
      check('stress resultant at mid-depth', 0, (s) => s.cases[C].plates['4_0'].N[0], EXACT, Mo / (h * h)),
    ] });
  const P = 3e4;
  add({ id: 'P06', title: 'The same strip with a load at its end, in its own plane', source: 'PL³/3EI + (4 + 5ν)PL/2Eht (Timoshenko & Goodier, a cantilever held at the middle of its root). Required of 10 by 1 plates, root fully held: within 0.5%',
    model: model(nodes, plates, [...flat, { node: '0_0', fix: ['ux', 'uy'] }, { node: '0_1', fix: ['ux', 'uy'] }], { nodeLoads: [{ node: `${n}_0`, force: [0, P / 2, 0] }, { node: `${n}_1`, force: [0, P / 2, 0] }] }),
    checks: [check('tip deflection', P * L ** 3 / (3 * m.E * I) + (4 + 5 * m.nu!) * P * L / (2 * m.E * h * t), u(`${n}_0`, 1), 5e-3)] }); }

// ---- square floor plates (a quarter is modelled: the two far edges are lines of symmetry). Y is up, the plate lies in the X-Z plane.
{ const a = 4, t = 0.04, m = PLATE_STEEL, q = 5e3, n = 8, Db = D(m, t), P = 2e4;
  const { nodes, plates } = mesh(a / 2, a / 2, n, n, m, t, [0, 0, 0], [0, 0, 1], [1, 0, 0]);       // node i_j: i along Z, j along X. The plates face up
  const inPlane = (i: number, j: number): SupportDef => ({ node: `${i}_${j}`, fix: ['ux', 'uz', 'ry'] });
  // an edge along X (i = 0) or along Z (j = 0) is an outer edge; i = n and j = n are the lines of symmetry
  const symmetry = (i: number, j: number): SupportDef[] => [...(i === n ? [{ node: `${i}_${j}`, fix: ['rx'] } as SupportDef] : []), ...(j === n ? [{ node: `${i}_${j}`, fix: ['rz'] } as SupportDef] : [])];
  const simply = each(n, n, (i, j) => [inPlane(i, j), ...symmetry(i, j), ...(i === 0 ? [{ node: `${i}_${j}`, fix: ['uy', 'rz'] } as SupportDef] : []), ...(j === 0 ? [{ node: `${i}_${j}`, fix: ['uy', 'rx'] } as SupportDef] : [])]);
  const clamped = each(n, n, (i, j) => [inPlane(i, j), ...symmetry(i, j), ...(i === 0 || j === 0 ? [{ node: `${i}_${j}`, fix: ['uy', 'rx', 'rz'] } as SupportDef] : [])]);
  const spread: AreaLoad[] = plates.map((p) => ({ plate: p.id, q: [0, -q, 0] })), middle = `${n}_${n}`, last = `${n - 1}_${n - 1}`;
  add({ id: 'P07', title: 'Square plate resting on its four edges, even load', source: 'Timoshenko & Woinowsky-Krieger table 8: w = 0.004062 q a⁴/D, M = 0.0479 q a² at the middle (ν = 0.3). Required of 16 by 16 plates: deflection within 0.2%, moment within 1.5%',
    model: model(nodes, plates, simply, { areaLoads: spread }),
    checks: [
      check('deflection at the middle', -0.00406235 * q * a ** 4 / Db, u(middle, 1), 2e-3),
      check('moment in the plate nearest the middle', -0.0478864 * q * a * a, (s) => s.cases[C].plates[last].M[0], 0.015),      // sagging with the plate facing up: the top is squeezed
      check('a quarter of the load on the supports', q * a * a / 4, (s) => Object.values(s.cases[C].reactions).reduce((r, v) => r + v[1], 0), 1e-9),
    ] });
  // the same plate cut into plates of odd shapes: every inner node pushed a fifth of a plate off the grid, this way and that
  const push: Record<string, [number, number]> = {}; for (let i = 1; i < n; i++) for (let j = 1; j < n; j++) push[`${i}_${j}`] = [((i + 2 * j) % 3 - 1) * 0.2 * a / (2 * n), ((2 * i + j) % 3 - 1) * 0.2 * a / (2 * n)];
  const odd = mesh(a / 2, a / 2, n, n, m, t, [0, 0, 0], [0, 0, 1], [1, 0, 0], push);
  add({ id: 'P11', title: 'The same plate and load, cut into plates of odd shapes', source: 'as P07. Required of 16 by 16 odd-shaped plates: deflection within 0.5%',
    model: model(odd.nodes, odd.plates, simply, { areaLoads: spread }),
    checks: [
      check('deflection at the middle', -0.00406235 * q * a ** 4 / Db, u(middle, 1), 5e-3),
      check('a quarter of the load on the supports', q * a * a / 4, (s) => Object.values(s.cases[C].reactions).reduce((r, v) => r + v[1], 0), 1e-9),
    ] });
  add({ id: 'P08', title: 'Square plate built in on its four edges, even load', source: 'Timoshenko & Woinowsky-Krieger table 35: w = 0.00126 q a⁴/D at the middle. Required of 16 by 16 plates: within 0.2%',
    model: model(nodes, plates, clamped, { areaLoads: spread }),
    checks: [check('deflection at the middle', -0.00126532 * q * a ** 4 / Db, u(middle, 1), 2e-3)] });
  add({ id: 'P09', title: 'Square plate resting on its four edges, one load at the middle', source: 'Timoshenko & Woinowsky-Krieger table 23: w = 0.01160 P a²/D. Required of 16 by 16 plates: within 0.1%',
    model: model(nodes, plates, simply, { nodeLoads: [{ node: middle, force: [0, -P / 4, 0] }] }),
    checks: [check('deflection at the middle', -0.0116008 * P * a * a / Db, u(middle, 1), 1e-3)] }); }

// ---- plates and members together
{ const L = 2.4, b = 0.5, t = 0.05, m = NO_POISSON, n = 4, Mo = 900, beamI = 3.2e-6, EIp = m.E * b * t ** 3 / 12, EIb = m.E * beamI, Mp = Mo * EIp / (EIp + EIb), Mb = Mo - Mp;
  const { nodes, plates } = mesh(L, b, n, 2, m, t);          // two plates across, so there is a line of nodes down the middle for the beam
  const rib = Array.from({ length: n }, (_, i) => ({ id: `rib${i}`, from: `${i}_1`, to: `${i + 1}_1`, material: m, section: { A: 2e-3, Iz: 1e-6, Iy: beamI, J: 1e-6 } }));       // a beam lying flat in the X-Y plane bends out of it about its local y
  add({ id: 'P10', title: 'A strip of plates with a beam along its middle, bent by moments at the end', source: 'the two bend together: tip deflection ML²/2(EI of the plates + EI of the beam), and each takes moment in proportion to its stiffness',
    model: { nodes, members: rib, plates, supports: ['0_0', '0_1', '0_2'].map((node) => ({ node, fix: 'fixed' as const })), // the end moment put on as the two would share it: the plates' part spread across the width, the beam's part at the middle
      cases: [{ id: C, nodeLoads: [{ node: `${n}_0`, moment: [0, -Mp / 4, 0] }, { node: `${n}_1`, moment: [0, -(Mp / 2 + Mb), 0] }, { node: `${n}_2`, moment: [0, -Mp / 4, 0] }] }] },
    checks: [
      check('tip deflection', Mo * L * L / (2 * (EIp + EIb)), u(`${n}_1`, 2)),
      check('moment in the plates, per metre of width', -Mp / b, (s) => s.cases[C].plates['2_0'].M[0]),
      check('moment in the beam', Mb, (s) => Math.abs(s.cases[C].members.rib2.stations[5].My)),
    ] }); }

// ---- plates that are stiffer one way than the other (one layer with a grain), and plates built in layers

/**
 * The deflection at (x, y) of a rectangle a by b resting on its four edges under an even load q, when it is stiffer along a than
 * along b and shears through its thickness: the double sine series for a thick plate (Reddy, Theory and Analysis of Elastic Plates
 * and Shells, simply supported, first-order shear theory). D: [D11, D12, D22, D66], direction 1 along a. S: [S1, S2].
 * With S very large it is the classical series of Timoshenko & Woinowsky-Krieger for a thin plate.
 */
export function restingPlate(a: number, b: number, q: number, D: number[], S: number[], x = a / 2, y = b / 2, terms = 199): number {
  let w = 0;
  for (let m = 1; m <= terms; m += 2) for (let n = 1; n <= terms; n += 2) {
    const al = m * Math.PI / a, be = n * Math.PI / b, Q = 16 * q / (Math.PI * Math.PI * m * n);
    const k11 = S[0] * al * al + S[1] * be * be, k12 = S[0] * al, k13 = S[1] * be, k22 = D[0] * al * al + D[3] * be * be + S[0], k23 = (D[1] + D[3]) * al * be, k33 = D[3] * al * al + D[2] * be * be + S[1];
    const det = k11 * (k22 * k33 - k23 * k23) - k12 * (k12 * k33 - k23 * k13) + k13 * (k12 * k23 - k22 * k13);
    w += Q * (k22 * k33 - k23 * k23) / det * Math.sin(al * x) * Math.sin(be * y);
  }
  return w;
}

/** A sheet 100 mm thick with a grain: stiff along it, soft across, and softer still in shear through its thickness. */
export const GRAINED = { thickness: 0.1, E1: 11e9, E2: 0.8e9, nu12: 0.3, G12: 0.6e9, G13: 0.12e9, G23: 0.5e9 };
const SHEET: Material = { name: 'grained sheet', E: 11e9, G: 0.6e9, nu: 0.3, density: 500 };      // for a plate with layers the material gives its name and weight only
{ const g = GRAINED, t = g.thickness, f = 1 - g.nu12 * g.nu12 * g.E2 / g.E1, I = t ** 3 / 12;
  const Dg = [g.E1 * I / f, g.nu12 * g.E2 * I / f, g.E2 * I / f, g.G12 * I], Sg = [5 / 6 * g.G13 * t, 5 / 6 * g.G23 * t], Ag = [g.E1 * t / f, g.nu12 * g.E2 * t / f, g.E2 * t / f, g.G12 * t];
  const a = 3, b = 2.4, q = 2e3, n = 16;
  // the floor lies in the X-Z plane facing up. Node i_j is i steps along Z and j along X, so the plates' own x runs along Z
  for (const [id, alongX] of [['P13', true], ['P14', false]] as const) {
    const lz = alongX ? b : a, lx = alongX ? a : b, { nodes, plates } = mesh(lz, lx, n, n, SHEET, t, [0, 0, 0], [0, 0, 1], [1, 0, 0]);
    for (const p of plates) { p.layers = [g]; p.along = alongX ? [1, 0, 0] : [0, 0, 1]; }
    const resting = each(n, n, (i, j) => [{ node: `${i}_${j}`, fix: ['ux', 'uz', 'ry'] } as SupportDef, ...(i === 0 || i === n ? [{ node: `${i}_${j}`, fix: ['uy', 'rz'] } as SupportDef] : []), ...(j === 0 || j === n ? [{ node: `${i}_${j}`, fix: ['uy', 'rx'] } as SupportDef] : [])]);
    add({ id, title: alongX ? 'A floor of grained sheet resting on its four edges, 3 m along the grain by 2.4 m, even load: the grain square to the plates\' own x' : 'The same floor turned a quarter turn, grain and all: the grain along the plates\' own x',
      source: 'the double sine series for a thick plate stiffer one way than the other (Reddy). A twelfth of the sag is shear. Required of 16 by 16 plates: within 0.5%',
      model: model(nodes, plates, resting, { areaLoads: plates.map((p) => ({ plate: p.id, q: [0, -q, 0] })) }),
      checks: [
        check('deflection at the middle', -restingPlate(a, b, q, Dg, Sg), u(`${n / 2}_${n / 2}`, 1), 5e-3),
        check('all of the load on the supports', q * a * b, (s) => Object.values(s.cases[C].reactions).reduce((r, v) => r + v[1], 0), 1e-9),
      ] });
  }

  // the grain at 30° to the plates: what a stretch, a bend and a shear across the grain bring with them (Jones, Mechanics of Composite Materials, an off-axis layer)
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6), grain: Vec3 = [c, s, 0];
  const turned = (Q: number[]) => ({ xx: Q[0] * c ** 4 + 2 * (Q[1] + 2 * Q[3]) * s * s * c * c + Q[2] * s ** 4, xy: (Q[0] + Q[2] - 4 * Q[3]) * s * s * c * c + Q[1] * (s ** 4 + c ** 4), xs: (Q[0] - Q[1] - 2 * Q[3]) * s * c ** 3 + (Q[1] - Q[2] + 2 * Q[3]) * s ** 3 * c });
  { // pulled along X: it stretches, narrows and shears. The four odd-shaped plates of the patch, loaded along their two ends
    const { nodes, plates } = mesh(2, 2, 2, 2, SHEET, t, [0, 0, 0], [1, 0, 0], [0, 1, 0], PATCH);
    for (const p of plates) { p.layers = [g]; p.along = grain; }
    const N = 1e5, delta = Ag[0] * Ag[2] - Ag[1] * Ag[1], S11 = Ag[2] / delta, S22 = Ag[0] / delta, S12 = -Ag[1] / delta, S66 = 1 / Ag[3];
    const ex = (S11 * c ** 4 + (2 * S12 + S66) * s * s * c * c + S22 * s ** 4) * N, ey = (S12 * (s ** 4 + c ** 4) + (S11 + S22 - S66) * s * s * c * c) * N, gxy = ((2 * S11 - 2 * S12 - S66) * s * c ** 3 - (2 * S22 - 2 * S12 - S66) * s ** 3 * c) * N;
    const at = (id: string) => nodes.find((p) => p.id === id)!.at, pull = (id: string, length: number, sign: number) => ({ node: id, force: [sign * N * length, 0, 0] as Vec3 });
    add({ id: 'P15', title: 'Grained sheet pulled at 30° to its grain: it stretches, narrows and shears', source: 'constant stress in an off-axis layer: strains from its compliance turned through 30° (Jones). Exact on any plates',
      model: model(nodes, plates, [...each(2, 2, (i, j) => ({ node: `${i}_${j}`, fix: ['uz', 'rx', 'ry'] })), { node: '0_0', fix: ['ux', 'uy'] }, { node: '2_0', fix: ['uy'] }],
        { nodeLoads: [pull('0_0', 0.46, -1), pull('0_1', 1, -1), pull('0_2', 0.54, -1), pull('2_0', 0.5, 1), pull('2_1', 1, 1), pull('2_2', 0.5, 1)] }),
      checks: [
        check('far corner, along X', 2 * ex + 2 * gxy, u('2_2', 0)), check('far corner, along Y', 2 * ey, u('2_2', 1)),
        check('middle node, along X', ex * at('1_1')[0] + gxy * at('1_1')[1], u('1_1', 0)), check('middle node, along Y', ey * at('1_1')[1], u('1_1', 1)),
        check('middle node turns with the sheet', -gxy / 2, u('1_1', 5)),
        ...plates.flatMap((p) => [0, 1, 2].map((k) => check(`plate ${p.id}: N${['x', 'y', 'xy'][k]}`, 0, (r) => r.cases[C].plates[p.id].N[k] - inAxes([N, 0, 0], r.cases[C].plates[p.id].axes)[k], EXACT, N))),
      ] }); }
  { // one plate held to a given shape: bent along X only, then sheared through its thickness along X only
    const { nodes, plates } = mesh(1.2, 0.8, 1, 1, SHEET, t); plates[0].layers = [g]; plates[0].along = grain;
    const A = 2e-3, gamma = 1e-4, Db = turned(Dg), xy = (id: string) => nodes.find((p) => p.id === id)!.at;
    const held = (shape: (x: number) => { uz: number; ry: number }): SupportDef[] => nodes.map((p) => ({ node: p.id, fix: 'fixed', settle: { ...shape(xy(p.id)[0]), rx: 0 } }));
    add({ id: 'P16', title: 'One plate of grained sheet, grain at 30°, bent to a curve along X only: the moments that takes, twisting included', source: 'M = -D·(w,xx) with D turned through 30° (Jones): bending along X, the bending across that comes with it, and the twist',
      model: model(nodes, plates, held((x) => ({ uz: A * x * x / 2, ry: -A * x })), {}),
      checks: [check('Mx', -Db.xx * A, (r) => r.cases[C].plates['0_0'].M[0]), check('My', -Db.xy * A, (r) => r.cases[C].plates['0_0'].M[1]), check('Mxy', -Db.xs * A, (r) => r.cases[C].plates['0_0'].M[2]),
        check('the moment the supports put in along the far edge', Db.xx * A * 0.8, (r) => Math.abs(r.cases[C].reactions['1_0'][4] + r.cases[C].reactions['1_1'][4]))] });
    // P17: slopes of different size along X and along Y, so that each shear draws on both (with one slope only, half of that goes untested)
    const gy = -0.6e-4, Sxx = Sg[0] * c * c + Sg[1] * s * s, Sxy = (Sg[0] - Sg[1]) * s * c, Syy = Sg[0] * s * s + Sg[1] * c * c;
    add({ id: 'P17', title: 'The same plate sheared through its thickness, along X and along Y by different amounts', source: 'Q = S·γ with S turned through 30°: Qx = (S1 cos² + S2 sin²)γx + (S1 - S2) sin cos γy, and Qy likewise',
      model: model(nodes, plates, nodes.map((p): SupportDef => ({ node: p.id, fix: 'fixed', settle: { uz: gamma * p.at[0] + gy * p.at[1] } })), {}),
      checks: [check('Qx', Sxx * gamma + Sxy * gy, (r) => r.cases[C].plates['0_0'].Q[0]), check('Qy', Sxy * gamma + Syy * gy, (r) => r.cases[C].plates['0_0'].Q[1]),
        check('the force the supports put in along the far edge', (Sxx * gamma + Sxy * gy) * 0.8, (r) => Math.abs(r.cases[C].reactions['1_0'][2] + r.cases[C].reactions['1_1'][2]))] }); }
}
