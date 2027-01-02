// Structures with no textbook answer, built to be run in other solvers as well (tools/analysis/crosscheck) and compared.
// Between them they use every kind of member, support and load the engine takes, in three dimensions.

import type { LoadCase, Material, MemberDef, Model, NodeDef, Section, SupportDef } from '../model.ts';
import { I200, JOIST, STEEL, TIMBER, TUBE } from '../benchmarks/catalog.ts';
import { mesh } from '../benchmarks/plates.ts';
import type { Layer } from '../laminate.ts';

/** A rolled steel I-section of about 300 mm. */
const I300: Section = { name: 'I 300', A: 53.8e-4, Iz: 8356e-8, Iy: 604e-8, J: 20.1e-8 };
/** A 100 x 250 timber beam with shear areas. */
const DEEP: Section = { name: '100 x 250', A: 0.025, Iz: 0.1 * 0.25 ** 3 / 12, Iy: 0.25 * 0.1 ** 3 / 12, J: 6.2e-5, Asy: 0.025 * 5 / 6, Asz: 0.025 * 5 / 6 };

const n = (id: string, x: number, y: number, z = 0): NodeDef => ({ id, at: [x, y, z] });
const m = (id: string, from: string, to: string, material: Material, section: Section, more: Partial<MemberDef> = {}): MemberDef => ({ id, from, to, material, section, ...more });

export interface CrossModel { id: string; title: string; model: Model }
export const CROSS: CrossModel[] = [];

// ---- X1: a two-storey frame, two bays by one, rigid joints, three load cases
{ const xs = [0, 5.2, 9.7], zs = [0, 4.3], ys = [0, 3.1, 6.0], id = (i: number, k: number, j: number) => `N${i}${k}${j}`;
  const nodes: NodeDef[] = [], members: MemberDef[] = [], supports: SupportDef[] = [];
  xs.forEach((x, i) => zs.forEach((z, k) => ys.forEach((y, j) => nodes.push(n(id(i, k, j), x, y, z)))));
  xs.forEach((_, i) => zs.forEach((_z, k) => {
    supports.push({ node: id(i, k, 0), fix: i === 1 ? 'pinned' : 'fixed' });
    for (let j = 0; j < 2; j++) members.push(m(`C${i}${k}${j}`, id(i, k, j), id(i, k, j + 1), STEEL, i === 1 ? I200 : TUBE, i === 1 ? { roll: k ? Math.PI / 2 : 0.35 } : {}));
  }));
  for (let j = 1; j <= 2; j++) {
    zs.forEach((_z, k) => { for (let i = 0; i < 2; i++) members.push(m(`BX${i}${k}${j}`, id(i, k, j), id(i + 1, k, j), STEEL, I300)); });
    xs.forEach((_x, i) => members.push(m(`BZ${i}${j}`, id(i, 0, j), id(i, 1, j), STEEL, I200)));
  }
  const bx = members.filter((b) => b.id.startsWith('BX')), bz = members.filter((b) => b.id.startsWith('BZ'));
  const cases: LoadCase[] = [
    { id: 'gravity', gravity: [0, -9.81, 0], lineLoads: [...bx.map((b) => ({ member: b.id, w1: [0, b.id.endsWith('1') ? -12e3 : -8e3, 0] as [number, number, number] })), ...bz.map((b) => ({ member: b.id, w1: [0, -5e3, 0] as [number, number, number] }))] },
    { id: 'wind', nodeLoads: [...[1, 2].flatMap((j) => zs.map((_z, k) => ({ node: id(0, k, j), force: [9e3, 0, 0] as [number, number, number] }))), ...[1, 2].flatMap((j) => xs.map((_x, i) => ({ node: id(i, 0, j), force: [0, 0, 6e3] as [number, number, number] })))],
      lineLoads: ['C000', 'C001', 'C010', 'C011'].map((member) => ({ member, w1: [2e3, 0, 0] as [number, number, number] })) },
    { id: 'mixed', nodeLoads: [{ node: id(2, 1, 2), force: [-4e3, -15e3, 2.5e3], moment: [1.2e3, -0.8e3, 2e3] }],
      pointLoads: [{ member: 'BX011', a: 1.3, force: [0, -20e3, 3e3] }, { member: 'BZ12', a: 2.9, force: [1.5e3, -7e3, 0], moment: [0, 0, 900] }, { member: 'C101', a: 1.1, force: [2.2e3, 0, -1.7e3], axes: 'local' }],
      lineLoads: [{ member: 'BX112', a: 0.8, b: 3.6, w1: [0, -3e3, 0], w2: [0, -9e3, 1e3], axes: 'local' }, { member: 'BZ21', a: 0, b: 2.0, w1: [0, -6e3, 0], w2: [0, -1e3, 0] }] },
  ];
  CROSS.push({ id: 'X1', title: 'Two-storey frame in three dimensions, two bays by one', model: { nodes, members, supports, cases } }); }

// ---- X2: a tapering truss tower
{ const nodes: NodeDef[] = [], members: MemberDef[] = [], half = [1.2, 1.0, 0.8, 0.6], corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]], id = (lv: number, c: number) => `T${lv}${c}`;
  half.forEach((h, lv) => corner.forEach(([sx, sz], c) => nodes.push(n(id(lv, c), sx * h, 2.0 * lv, sz * h))));
  const t = (name: string, a: string, b: string) => members.push(m(name, a, b, STEEL, TUBE, { kind: 'truss' }));
  for (let lv = 0; lv < 3; lv++) for (let c = 0; c < 4; c++) {
    t(`leg${lv}${c}`, id(lv, c), id(lv + 1, c));
    t(`ring${lv}${c}`, id(lv + 1, c), id(lv + 1, (c + 1) % 4));
    t(`dia${lv}${c}`, id(lv, c), id(lv + 1, (c + 1) % 4));
    if (c === 0) t(`plan${lv}`, id(lv + 1, 0), id(lv + 1, 2));
  }
  CROSS.push({ id: 'X2', title: 'Tapering truss tower', model: { nodes, members, supports: [0, 1, 2, 3].map((c): SupportDef => ({ node: id(0, c), fix: 'pinned' })),
    cases: [{ id: 'top', nodeLoads: [{ node: id(3, 0), force: [14e3, -30e3, 0] }, { node: id(3, 1), force: [14e3, -30e3, 5e3] }, { node: id(3, 2), force: [0, -45e3, 5e3] }, { node: id(2, 3), force: [-6e3, 0, 8e3] }] },
      { id: 'weight', gravity: [0, -9.81, 0] }] } }); }

// ---- X3: a pitched portal frame with a hinge at the ridge, pinned feet and a tie (X3r: the same with a rigid ridge and no tie)
{ const nodes = [n('A', 0, 0), n('B', 0, 4), n('C', 6, 6.5), n('D', 12, 4), n('E', 12, 0)], flat: SupportDef[] = nodes.map((k) => ({ node: k.id, fix: ['uz', 'rx', 'ry'] }));
  const frame = (hinged: boolean): MemberDef[] => [m('AB', 'A', 'B', STEEL, I300), m('BC', 'B', 'C', STEEL, I200, hinged ? { release: { to: ['rz'] } } : {}), m('CD', 'C', 'D', STEEL, I200), m('ED', 'E', 'D', STEEL, I300),
    ...(hinged ? [m('tie', 'B', 'D', STEEL, TUBE, { kind: 'truss' })] : [])];
  const cases: LoadCase[] = [{ id: 'roof', gravity: [0, -9.81, 0], lineLoads: [{ member: 'BC', w1: [0, -4.5e3, 0] }, { member: 'CD', w1: [0, -4.5e3, 0] }] },
    { id: 'wind', lineLoads: [{ member: 'AB', w1: [1.8e3, 0, 0] }, { member: 'BC', w1: [0, 1.2e3, 0], axes: 'local' }], nodeLoads: [{ node: 'D', force: [3e3, 0, 0] }] }];
  CROSS.push({ id: 'X3', title: 'Pitched portal frame: hinge at the ridge, pinned feet, a tie between the knees', model: { nodes, members: frame(true), supports: [{ node: 'A', fix: ['ux', 'uy'] }, { node: 'E', fix: ['ux', 'uy'] }, ...flat], cases } });
  CROSS.push({ id: 'X3r', title: 'Pitched portal frame: rigid ridge, pinned feet', model: { nodes, members: frame(false), supports: [{ node: 'A', fix: ['ux', 'uy'] }, { node: 'E', fix: ['ux', 'uy'] }, ...flat], cases } }); }

// ---- X4: short deep timber members (shear deformation matters), in three dimensions
{ const nodes = [n('A', 0, 0, 0), n('B', 0, 1.2, 0), n('C', 1.5, 1.2, 0), n('D', 1.5, 0, 0), n('E', 1.5, 1.2, 1.1), n('F', 0.4, 0, 1.6)];
  const members = [m('AB', 'A', 'B', TIMBER, DEEP), m('BC', 'B', 'C', TIMBER, DEEP), m('DC', 'D', 'C', TIMBER, JOIST, { roll: 0.5 }), m('CE', 'C', 'E', TIMBER, DEEP), m('FE', 'F', 'E', TIMBER, JOIST), m('BE', 'B', 'E', TIMBER, DEEP, { roll: -0.3 })];
  CROSS.push({ id: 'X4', title: 'Short deep timber frame (shear deformation counted)', model: { nodes, members, supports: [{ node: 'A', fix: 'fixed' }, { node: 'D', fix: 'fixed' }, { node: 'F', fix: 'pinned' }],
    cases: [{ id: 'nodes', nodeLoads: [{ node: 'C', force: [2e3, -9e3, 1e3] }, { node: 'E', force: [-1e3, -4e3, 3e3], moment: [300, 200, -400] }] },
      { id: 'spread', gravity: [0, -9.81, 0], lineLoads: [{ member: 'BC', w1: [0, -6e3, 800] }, { member: 'CE', w1: [500, -4e3, 0] }, { member: 'BE', w1: [0, -2e3, 0], axes: 'local' }] },
      { id: 'points', pointLoads: [{ member: 'BC', a: 0.4, force: [0, -5e3, 1.5e3] }, { member: 'FE', a: 0.9, force: [1e3, -2e3, 0] }] }] } }); }

// ---- X4c: the point loads of X4 again, with the two members cut where the loads sit so that each load is on a joint
{ const x4 = CROSS.find((c) => c.id === 'X4')!.model, at = (id: string) => x4.nodes.find((k) => k.id === id)!.at, along = (a: string, b: string, d: number): [number, number, number] => {
    const A = at(a), B = at(b), L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]); return [A[0] + (B[0] - A[0]) * d / L, A[1] + (B[1] - A[1]) * d / L, A[2] + (B[2] - A[2]) * d / L]; };
  const bc = x4.members.find((k) => k.id === 'BC')!, fe = x4.members.find((k) => k.id === 'FE')!;
  CROSS.push({ id: 'X4c', title: 'The same timber frame with its point loads on joints', model: { nodes: [...x4.nodes, { id: 'G', at: along('B', 'C', 0.4) }, { id: 'H', at: along('F', 'E', 0.9) }],
    members: [...x4.members.filter((k) => k.id !== 'BC' && k.id !== 'FE'), { ...bc, id: 'BG', to: 'G' }, { ...bc, id: 'GC', from: 'G' }, { ...fe, id: 'FH', to: 'H' }, { ...fe, id: 'HE', from: 'H' }],
    supports: x4.supports, cases: [{ id: 'points', nodeLoads: [{ node: 'G', force: [0, -5e3, 1.5e3] }, { node: 'H', force: [1e3, -2e3, 0] }] }] } }); }

// ---- X5: I-sections meeting at odd angles, each turned about its own length
{ const nodes = [n('P', 0.3, 3.1, -0.2), n('A', -2.2, 0, -1.5), n('B', 2.6, 0.4, -1.1), n('C', 0.5, -0.3, 2.8), n('Q', 1.9, 3.6, 1.4)];
  const members = [m('AP', 'A', 'P', STEEL, I200, { roll: 0.6 }), m('BP', 'B', 'P', STEEL, I300, { roll: -1.1 }), m('CP', 'C', 'P', STEEL, I200, { roll: 2.0 }), m('PQ', 'P', 'Q', STEEL, I300, { roll: 0.25 })];
  CROSS.push({ id: 'X5', title: 'I-sections meeting at odd angles, each turned about its own length', model: { nodes, members, supports: ['A', 'B', 'C'].map((node): SupportDef => ({ node, fix: 'fixed' })),
    cases: [{ id: 'tip', nodeLoads: [{ node: 'Q', force: [3e3, -8e3, -2e3], moment: [400, 0, -600] }] },
      { id: 'along', lineLoads: [{ member: 'PQ', w1: [0, -2.5e3, 0] }, { member: 'AP', w1: [0, -1e3, 600], axes: 'local' }], pointLoads: [{ member: 'BP', a: 1.7, force: [0, 0, 4e3], axes: 'local' }] }] } }); }

// ---- X6: a two-bay frame in three dimensions whose beams stop at the faces of the columns, sit above them or pass beside them (stiff arms)
{ const nodes = [n('A', 0, 0, 0), n('B', 0, 3.4, 0), n('C', 5.1, 0, 0.3), n('D', 5.1, 3.7, 0.3), n('E', 5.4, 0, 4.2), n('F', 5.4, 3.1, 4.2), n('G', 0.2, 3.4, 4.0)];
  const members = [m('AB', 'A', 'B', STEEL, I300, { roll: 0.4 }), m('CD', 'C', 'D', STEEL, I300), m('EF', 'E', 'F', STEEL, I200, { roll: -0.7 }),
    m('BD', 'B', 'D', STEEL, I200, { offset: { from: [0.15, 0.1, 0], to: [-0.15, -0.2, 0.05] } }),          // between the column faces, a little high at one end
    m('DF', 'D', 'F', STEEL, I200, { roll: 0.3, offset: { from: [0.02, 0.12, 0.16] }, release: { to: ['rz', 'ry'] } }),      // stiff arm at one end, a hinge at the other
    m('FG', 'F', 'G', TIMBER, DEEP, { offset: { from: [-0.1, 0.2, 0.05], to: [0.1, 0.15, -0.1] } }),          // short deep timber, arms both ends, shear deformation counted
    m('GB', 'G', 'B', STEEL, I200, { offset: { to: [0, 0.25, 0.14] }, release: { from: ['rz'] } })];
  CROSS.push({ id: 'X6', title: 'Frame whose beams end on stiff arms: at column faces, above and beside the joints', model: { nodes, members, supports: [{ node: 'A', fix: 'fixed' }, { node: 'C', fix: 'fixed' }, { node: 'E', fix: 'pinned' }],
    cases: [{ id: 'nodes', nodeLoads: [{ node: 'B', force: [12e3, -20e3, 4e3] }, { node: 'F', force: [-3e3, -15e3, 6e3], moment: [500, -300, 800] }, { node: 'G', force: [0, -9e3, -5e3] }] },
      { id: 'spread', gravity: [0, -9.81, 0], lineLoads: [{ member: 'BD', w1: [0, -14e3, 0] }, { member: 'DF', w1: [0, -6e3, 1e3], axes: 'local' }, { member: 'FG', a: 0.8, b: 3.1, w1: [0, -3e3, 0] }],
        pointLoads: [{ member: 'GB', a: 1.3, force: [2e3, -7e3, 0] }, { member: 'BD', a: 2.0, force: [0, -4e3, 1e3], moment: [0, 600, 0] }] }] } }); }


// X7: a floor of cross-laid timber, five layers, with its grain at 25 degrees to its edges, so that every term of its stiffness is in
// play: bending along and across the grain, twist, the two coupling them that only a turned grain brings, and shear through the
// thickness that differs both ways. One edge sits on a wall, one far corner on a post.
{ const board = (mm: number, across = false): Layer => ({ thickness: mm / 1000, E1: 11e9, E2: 11e9 / 30, nu12: 0, G12: 483e6, G13: 690e6, G23: 50e6, across });
  const layers = [board(40), board(20, true), board(40), board(20, true), board(40)], turn = 25 * Math.PI / 180;
  const { nodes, plates } = mesh(3, 2.4, 6, 5, { name: 'cross-laid timber', E: 11e9, G: 690e6, density: 470 }, 0.16, [0, 3, 0], [1, 0, 0], [0, 0, 1]);
  for (const p of plates) { p.layers = layers; p.along = [Math.cos(turn), 0, Math.sin(turn)]; }
  CROSS.push({ id: 'X7', title: 'Floor of cross-laid timber, five layers, its grain at 25 degrees to its edges', model: { nodes, members: [], plates,
    supports: [...[0, 1, 2, 3, 4, 5].map((j): SupportDef => ({ node: `0_${j}`, fix: 'pinned' })), { node: '6_5', fix: ['uy'] }],
    cases: [{ id: 'weight', gravity: [0, -9.81, 0] },
      { id: 'loads', nodeLoads: [{ node: '4_2', force: [0, -5e3, 0] }, { node: '6_0', force: [3e3, -1e3, 2e3] }, { node: '3_5', force: [0, 0, -4e3], moment: [150, 0, -200] }] }] } }); }

/**
 * The same model with every cored plate taken as solid: as thick in bending as it is in stretching. The other solvers have no
 * plate that bends as a thicker one without also shearing as one, so a building with hollow planks is compared in this form.
 */
export function withSolidPlates(model: Model): Model {
  return { ...model, plates: model.plates?.map(({ bendingThickness: _, ...plate }) => plate) };
}
