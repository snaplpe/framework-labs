// The cross-check models that come out of the lab: its two ready-made buildings as the converter makes them, and a gable on a
// wall at three mesh sizes. One list, used by the tests and by the script that writes the models out for the other solvers.

import type { Model } from '../model.ts';
import { fromLab, type LabScene } from '../lab/fromLab.ts';
import { LAB, labScene } from '../tests/labScenes.ts';
import { withSolidPlates, type CrossModel } from './models.ts';

/** The lab's catalogue with a hole put in every gable, which leaves the gables as weight: every plate of the house is then a rectangle. */
const GABLES_AS_WEIGHT = { ...LAB, MEMBERS: Object.fromEntries(Object.entries(LAB.MEMBERS).map(([kind, m]) => [kind, kind.startsWith('gable') ? { ...m, section: { ...m.section, holes: [[[0, -0.1], [0, 0.1], [0.1, 0]]] } } : m])) } as typeof LAB;

/** A wall panel standing on the ground with a gable on it, in the wall's plane: the lab scene. */
export function gableOnWallScene(): LabScene {
  const s = Math.SQRT1_2, part = (kind: string, pos: number[], quat = { x: 0, y: 0, z: 0, w: 1 }) => ({ kind, pos, quat, k: { s: 1, e: 1 }, scale: [1, 1] });
  const link = (a: number, b: number, at: number[]) => ({ a, b, at, n: [0, -1, 0], t: [0, 0, 1], len: 1.2, wide: 0.14, T: 1e5, V: 1e5 });
  return { parts: [part('wall_render', [0, 1.2, 0], { x: 0, y: 0, z: s, w: s }), part('gable', [0, 2.8, 0])], links: [link(0, -1, [0, 0, 0]), link(1, 0, [0, 2.4, 0])] } as unknown as LabScene;
}
/** That scene converted, cut at the mesh size given: under its own weight, and pushed at its top in and out of its plane. */
export function gableOnWall(mesh: number): Model {
  const model = fromLab(gableOnWallScene(), LAB, { mesh }).model!, top = model.nodes.reduce((best, n) => (n.at[1] > best.at[1] ? n : best));
  return { ...model, cases: [...model.cases, { id: 'push', nodeLoads: [{ node: top.id, force: [800, 0, 300] }] }] };
}

export async function labModels(): Promise<CrossModel[]> {
  const tower = await labScene('tower'), house = await labScene('house');
  return [
    { id: 'LAB-tower-solid', title: 'The lab\'s glass tower: steel frame, floors and concrete core, under its own weight and what it carries (hollow planks taken as solid)', model: withSolidPlates(fromLab(tower.scene, LAB, { mass: tower.mass }).model!) },
    { id: 'LAB-house', title: 'The lab\'s timber house: walls, roof and gables of cross-laminated panels, under its own weight and what it carries', model: fromLab(house.scene, LAB, { mass: house.mass }).model! },
    { id: 'LAB-house-walls', title: 'The same house with its two gables left as weight, so that every plate is a rectangle', model: fromLab(house.scene, GABLES_AS_WEIGHT, { mass: house.mass }).model! },
    ...[0.75, 0.375, 0.1875].map((mesh) => ({ id: `LAB-gable-${mesh * 1e4}`, title: `A timber gable on a wall panel, cut into plates no longer than ${mesh} m`, model: gableOnWall(mesh) })),
  ];
}
