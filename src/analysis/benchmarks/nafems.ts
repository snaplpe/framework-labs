// The standard NAFEMS benchmarks this engine can take on: the linear elastic tests that need only plates.
//
// Source: NAFEMS, "The Standard NAFEMS Benchmarks", TNSB rev. 3, October 1990 (tests LE1, LE5 and LE6). The statements of the
// problems and their targets are as the makers of commercial programs reproduce them in their own verification manuals
// (Abaqus Benchmarks Guide 4.2.1, 4.2.5, 4.2.6; Altair OptiStruct OS-V 0010, 0040, 0050; Ansys VMFEBSTA-LE5; Autodesk, COMSOL
// and SOLIDWORKS for single ones). Two things those manuals leave to a figure were worked out here and are stated below:
//   * LE5, where point A is: thin-walled beam theory (Vlasov) gives 107.9 MPa at the free edge of a flange 2.5 m from the held
//     end, and 36.0 MPa at the corner with the web. The target is 108: A is on the free edge.
//   * LE6, the plate and the load: the target is Morley's answer for a rhombic plate with corners of 30 degrees, whose largest
//     moment at the middle is 0.0191 q a². With sides of 1 m, 10 mm thick and 0.7 kPa that is 6 x 0.0191 x 700 / 0.01² = 0.802 MPa.
//     (One manual prints the load as 7.0 kPa; its own input files and the others have 0.7.)
// Every target here is a stress at a point, the hardest thing to get from four-cornered plates: each benchmark is run on a
// run of meshes, and the tolerance is for the finest.

import type { Material, Model, NodeDef, NodeLoad, PlateDef, Solution, SupportDef, Vec3 } from '../model.ts';
import { principal, stressAtNode } from '../results.ts';
import { mesh } from './plates.ts';

export const NAFEMS_STEEL: Material = { name: 'steel (NAFEMS)', E: 210e9, G: 210e9 / 2.6, nu: 0.3, density: 7800 };
const C = 'load';

export interface MeshedBenchmark {
  id: string; title: string; source: string;
  meshes: number[];                     // how finely it is cut, coarsest first (what the number means is each benchmark's own)
  build: (n: number) => Model;
  // tol: as a share of the target. closes: the answer should come closer to the target as the mesh is made finer, and tol is for the
  // finest mesh. Otherwise (a target from a simpler theory than plates, which plates settle a little off) tol is for every mesh.
  checks: { what: string; target: number; tol: number; closes: boolean; get: (model: Model, s: Solution, n: number) => number }[];
}

// ---- LE1: elliptic membrane
// A quarter of a flat ring between two ellipses, 0.1 m thick: inside (x/2)² + y² = 1, outside (x/3.25)² + (y/2.75)² = 1. It cannot
// move across the two straight cuts (ux = 0 on the Y axis, uy = 0 on the X axis) and is pushed outwards on its outer edge by 10 MPa.
// Target: the stress along the edge at D, where the inner ellipse meets the X axis (2, 0): σyy = 92.7 MPa.
function le1(n: number): Model {
  const around = 3 * n, across = 2 * n, nodes: NodeDef[] = [], plates: PlateDef[] = [], supports: SupportDef[] = [], nodeLoads: NodeLoad[] = [], p = 10e6, t = 0.1;
  for (let i = 0; i <= around; i++) for (let j = 0; j <= across; j++) {
    const a = i / around * Math.PI / 2, s = j / across, inner = [2 * Math.cos(a), Math.sin(a)], outer = [3.25 * Math.cos(a), 2.75 * Math.sin(a)];
    nodes.push({ id: `${i}_${j}`, at: [i === around ? 0 : inner[0] + (outer[0] - inner[0]) * s, i === 0 ? 0 : inner[1] + (outer[1] - inner[1]) * s, 0] });
    supports.push({ node: `${i}_${j}`, fix: ['uz', 'rx', 'ry', ...(i === around ? ['ux' as const] : []), ...(i === 0 ? ['uy' as const] : [])] });
  }
  for (let i = 0; i < around; i++) for (let j = 0; j < across; j++) plates.push({ id: `${i}_${j}`, nodes: [`${i}_${j}`, `${i}_${j + 1}`, `${i + 1}_${j + 1}`, `${i + 1}_${j}`], material: NAFEMS_STEEL, thickness: t });
  // the pressure on each straight piece of the outer edge: its length times the thickness times p, square to it and outwards, half to each end
  for (let i = 0; i < around; i++) {
    const a = nodes.find((q) => q.id === `${i}_${across}`)!.at, b = nodes.find((q) => q.id === `${i + 1}_${across}`)!.at, f: Vec3 = [p * t * (b[1] - a[1]) / 2, -p * t * (b[0] - a[0]) / 2, 0];
    nodeLoads.push({ node: `${i}_${across}`, force: f }, { node: `${i + 1}_${across}`, force: f });
  }
  return { nodes, members: [], plates, supports, cases: [{ id: C, nodeLoads }] };
}

// ---- LE5: Z-section cantilever
// 10 m long, all of one end held. The section is a Z of 0.1 m plate: a web 2 m deep with a flange 1 m wide at each end of it, one to
// each side. The free end is twisted by 1.2 MN m, put on as a shear of 0.6 MN spread along the end of each flange, in its own plane.
// Target: the stress along the length at A, on the free edge of a flange 2.5 m from the held end, at mid-thickness: -108 MPa.
// The other flange's free edge has the same (the section is the same turned half way round its length), and by the same beam
// theory the corner where a flange meets the web has +36.0 MPa.
const Z = { length: 10, web: 2, flange: 1, t: 0.1, shear: 0.6e6 };
function le5(n: number): Model {
  const nx = 8 * n, nf = n, nw = 2 * n, m = 2 * nf + nw, nodes: NodeDef[] = [], plates: PlateDef[] = [], supports: SupportDef[] = [], nodeLoads: NodeLoad[] = [];
  // round the section from the free edge of the top flange (y = 1, z = 1) to the web, down the web, and out along the bottom flange to (-1, -1)
  const onSection = (s: number): [number, number] => (s <= nf ? [Z.flange * (1 - s / nf), Z.web / 2] : s <= nf + nw ? [0, Z.web / 2 - Z.web * (s - nf) / nw] : [-Z.flange * (s - nf - nw) / nf, -Z.web / 2]);
  for (let i = 0; i <= nx; i++) for (let s = 0; s <= m; s++) { const [y, z] = onSection(s); nodes.push({ id: `${i}_${s}`, at: [Z.length * i / nx, y, z] }); if (i === 0) supports.push({ node: `0_${s}`, fix: 'fixed' }); }
  for (let i = 0; i < nx; i++) for (let s = 0; s < m; s++) plates.push({ id: `${i}_${s}`, nodes: [`${i}_${s}`, `${i + 1}_${s}`, `${i + 1}_${s + 1}`, `${i}_${s + 1}`], material: NAFEMS_STEEL, thickness: Z.t });
  for (let q = 0; q < nf; q++) for (const end of [q, q + 1]) {
    nodeLoads.push({ node: `${nx}_${end}`, force: [0, Z.shear / nf / 2, 0] }, { node: `${nx}_${m - end}`, force: [0, -Z.shear / nf / 2, 0] });      // top flange one way, bottom flange the other
  }
  return { nodes, members: [], plates, supports, cases: [{ id: C, nodeLoads }] };
}
/** The same by thin-walled beam theory (Vlasov): the size of the stress at the free edge of a flange, x from the held end, or at the corner where the flange meets the web. */
export function zSectionEdgeStress(x: number, at: 'edge' | 'corner' = 'edge'): number {
  const { length: L, web: h, flange: b, t } = Z, E = NAFEMS_STEEL.E, G = NAFEMS_STEEL.G, J = (2 * b + h) * t ** 3 / 3, Iw = b ** 3 * h ** 2 * t * (b + 2 * h) / (12 * (2 * b + h));
  const k = Math.sqrt(G * J / (E * Iw)), bimoment = Z.shear * h / k * Math.sinh(k * (L - x)) / Math.cosh(k * L);
  return bimoment * (at === 'edge' ? h * b * (b + h) : h * b * b) / (2 * (2 * b + h)) / Iw;        // the bimoment times how far the section warps there
}

// ---- LE6: skew plate under normal pressure
// A plate of four equal sides of 1 m, its corners 30 and 150 degrees, 10 mm thick, resting on its four edges (uz = 0 along them and
// nothing else), under 0.7 kPa. Target: the largest principal stress on its lower face at its middle, E: 0.802 MPa.
// Also checked: Morley's deflection at the middle, 0.000408 q a⁴/D.
const SKEW = { a: 1, t: 0.01, q: 700 };
function le6(n: number): Model {
  const { nodes, plates } = mesh(SKEW.a, SKEW.a, n, n, NAFEMS_STEEL, SKEW.t, [0, 0, 0], [1, 0, 0], [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), 0]), supports: SupportDef[] = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) if (i === 0 || j === 0 || i === n || j === n) supports.push({ node: `${i}_${j}`, fix: ['uz', ...(i === 0 && j === 0 ? ['ux' as const, 'uy' as const] : []), ...(i === n && j === 0 ? ['uy' as const] : [])] });
  return { nodes, members: [], plates, supports, cases: [{ id: C, areaLoads: plates.map((p) => ({ plate: p.id, q: [0, 0, -SKEW.q] as Vec3 })) }] };
}

export const NAFEMS: MeshedBenchmark[] = [
  { id: 'LE1', title: 'Elliptic membrane: a quarter ring between two ellipses, pushed outwards on its outer edge', source: 'NAFEMS TNSB rev. 3, test LE1. Target 92.7 MPa. Required of the finest mesh (96 plates round by 64 across): within 2%',
    meshes: [4, 8, 16, 32], build: le1,
    checks: [{ what: 'stress along the edge at D', target: 92.7e6, tol: 0.02, closes: true, get: (model, s) => stressAtNode(model, s.cases[C], '0_0')[1][1] }] },
  { id: 'LE5', title: 'Z-section cantilever twisted at its free end', source: 'NAFEMS TNSB rev. 3, test LE5. Target -108 MPa, which is thin-walled beam theory (107.9). Plates also shear, and commercial programs\' plates give 110 to 112. Required of every mesh: within 4%',
    meshes: [1, 2, 4, 8], build: le5,
    checks: [
      { what: 'stress along the length at A, the free edge of the top flange', target: -108e6, tol: 0.04, closes: false, get: (model, s, n) => stressAtNode(model, s.cases[C], `${2 * n}_0`)[0][0] },
      { what: 'the same at the free edge of the bottom flange', target: -108e6, tol: 0.04, closes: false, get: (model, s, n) => stressAtNode(model, s.cases[C], `${2 * n}_${4 * n}`)[0][0] },
      { what: 'at the corner where the top flange meets the web (beam theory: +36.0 MPa)', target: zSectionEdgeStress(2.5, 'corner'), tol: 0.08, closes: false, get: (model, s, n) => stressAtNode(model, s.cases[C], `${2 * n}_${n}`, 'middle', [`${2 * n}_${n - 1}`, `${2 * n - 1}_${n - 1}`])[0][0] }] },
  { id: 'LE6', title: 'Skew plate, corners of 30 degrees, resting on its edges under pressure', source: 'NAFEMS TNSB rev. 3, test LE6 (Morley\'s plate). Target 0.802 MPa. The corners of 150 degrees make it slow to settle: commercial four-node plates are 4 to 12% low at 8 by 8. Required of the finest mesh (64 by 64): within 3%',
    meshes: [8, 16, 32, 64], build: le6,
    checks: [
      { what: 'largest principal stress on the lower face at the middle', target: 0.802e6, tol: 0.03, closes: true, get: (model, s, n) => principal(stressAtNode(model, s.cases[C], `${n / 2}_${n / 2}`, 'bottom'))[0] },
      { what: 'deflection at the middle (Morley)', target: -0.000408 * SKEW.q * SKEW.a ** 4 / (NAFEMS_STEEL.E * SKEW.t ** 3 / (12 * (1 - 0.09))), tol: 0.03, closes: true, get: (_model, s, n) => s.cases[C].u[`${n / 2}_${n / 2}`][2] }] },
];
