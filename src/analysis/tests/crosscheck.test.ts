// This engine against three other solvers, on every benchmark and cross-check model each of them can represent.
// Their answers are kept in ../crosscheck/reference (made by tools/analysis/crosscheck, see the README there), so this runs
// without any of them installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BENCHMARKS } from '../benchmarks/catalog.ts';
import { PLATE_BENCHMARKS } from '../benchmarks/plates.ts';
import { CROSS, withSolidPlates } from '../crosscheck/models.ts';
import { differences, type Difference, type Reference } from '../crosscheck/compare.ts';
import { fromLab } from '../lab/fromLab.ts';
import { LAB, labScene } from './labScenes.ts';

const tower = await labScene('tower');
/** Every benchmark, every cross-check model, and the lab's ready-made tower as the converter makes it (its hollow floor planks taken as solid: see withSolidPlates). */
const MODELS = [...BENCHMARKS.map((b) => ({ id: b.id, model: b.model })), ...PLATE_BENCHMARKS.map((b) => ({ id: b.id, model: b.model })), ...CROSS, { id: 'LAB-tower-solid', model: withSolidPlates(fromLab(tower.scene, LAB, { mass: tower.mass }).model!) }];
const reference = (name: string): Reference => JSON.parse(readFileSync(new URL(`../crosscheck/reference/${name}.json`, import.meta.url), 'utf8'));
const worked = new Map<string, Difference[]>();
/** This engine against one of the others on one model: worked out once, however many tests ask. */
const against = (name: string, id: string): Difference[] => { const key = `${name} ${id}`; if (!worked.has(key)) worked.set(key, differences(id, MODELS.find((m) => m.id === id)!.model, reference(name))); return worked.get(key)!; };

// Plates, which only OpenSees has among the three. Its ASDShellQ4 bends by the same rule as this engine's plate (MITC4) and, like it,
// has extra ways of deforming in its own plane. On plates that are rectangles, bent or loaded across, the two agree like any other
// model. Three things are compared more loosely, each to what was measured with room to spare (CONVENTIONS.md section 10):
//   * IN_PLANE: a wall bent in its own plane. The two programs' extra in-plane modes are not the same ones: movements agree to 1 part
//     in 10,000. How far each corner turns in the plane of the plate is a matter of formulation, and is not compared;
//   * ODD_SHAPED: on plates that are not parallelograms the two differ in detail. Both approach the same answer as the mesh is made
//     finer; at the benchmark's mesh their movements are within 0.2% of each other. Reactions are not compared there;
//   * BUILDING: a whole building, where members are fixed to single corners of plates. How a plate resists being turned in its own
//     plane at one corner is where the two programs differ most, and it decides how far a post fixed to the edge of a floor swings:
//     movements agree to 0.1%, reactions to 0.4%. Rotations are not compared.
const IN_PLANE: Record<string, number> = { P05: 2e-4, P06: 2e-4 }, ODD_SHAPED: Record<string, number> = { P11: 2e-3, P12: 2e-3 }, BUILDING: Record<string, { movement: number; force: number }> = { 'LAB-tower-solid': { movement: 2e-3, force: 1e-2 } };

// tolerance: one part in a million, as CONVENTIONS.md section 10 has it. `least`: how many load cases that solver has to have been compared on.
for (const [name, least] of [['pynite', 40], ['opensees', 62], ['frame3dd', 30]] as const) {
  test(`agrees with ${name} to one part in a million`, () => {
    const tool = reference(name).tool;
    let compared = 0;
    for (const { id } of MODELS) for (const d of against(name, id)) {
      compared++;
      const within = (what: 'movement' | 'rotation' | 'force' | 'moment', tol: number) => assert.ok(d[what] <= tol, `${id}, load case ${d.case}: ${what} differs from ${tool} by ${d[what].toExponential(2)} of the largest (allowed ${tol})`);
      if (id in ODD_SHAPED) { within('movement', ODD_SHAPED[id]); within('rotation', 2 * ODD_SHAPED[id]); }
      else if (id in IN_PLANE) { within('movement', IN_PLANE[id]); within('force', 1e-6); within('moment', 1e-6); }
      else if (id in BUILDING) { within('movement', BUILDING[id].movement); within('force', BUILDING[id].force); within('moment', BUILDING[id].force); }
      else for (const what of ['movement', 'rotation', 'force', 'moment'] as const) within(what, 1e-6);
    }
    assert.ok(compared >= least, `${compared} load cases compared with ${tool}`);
  });
  test(`every model ${name} was not run on says why`, () => {
    const ref = reference(name);
    for (const { id } of MODELS) { const m = ref.models[id]; assert.ok(m, `${id} is missing from the ${ref.tool} reference`); assert.ok(m.cases || (m.skipped && m.skipped.length > 3), `${id}: neither answers nor a reason`); }
  });
}

test('the cross-check models cover trusses, hinges, shear deformation, turned sections and every kind of load', () => {
  const all = CROSS.map((c) => c.model), members = all.flatMap((m) => m.members), cases = all.flatMap((m) => m.cases);
  assert.ok(members.some((m) => m.kind === 'truss')); assert.ok(members.some((m) => m.release)); assert.ok(members.some((m) => m.section.Asy)); assert.ok(members.some((m) => m.roll));
  assert.ok(cases.some((c) => c.gravity)); assert.ok(cases.some((c) => c.pointLoads?.some((l) => l.moment))); assert.ok(cases.some((c) => c.lineLoads?.some((l) => l.a !== undefined && l.w2)));
});

test('the lab\'s glass tower, converted with its floors and core, was solved by OpenSees too: the two agree to 0.2% on movement and 1% on reactions', () => {
  const d = against('opensees', 'LAB-tower-solid'), model = MODELS[MODELS.length - 1].model, kept = Object.keys(reference('opensees').models['LAB-tower-solid'].cases!.weight.u).length;
  assert.equal(d.length, 1, 'the tower was compared');
  assert.ok(model.plates!.length > 3000 && model.members.length > 500, 'plates and members both');
  assert.ok(kept >= 250 && kept <= model.nodes.length, `${kept} nodes compared`);
  assert.ok(d[0].movement <= 2e-3 && d[0].force <= 1e-2, `movement differs by ${d[0].movement.toExponential(2)}, reactions by ${d[0].force.toExponential(2)}`);
  // and the two are not the same program giving the same answer: they do differ, by about what was measured when the tolerance was set
  assert.ok(d[0].movement > 1e-5, `${d[0].movement}`);
});

test('a wall bent in its own plane: this engine\'s plate and OpenSees\'s agree to 1 part in 10,000', () => {
  for (const id of Object.keys(IN_PLANE)) { const d = against('opensees', id)[0]; assert.ok(d.movement > 1e-9 && d.movement <= IN_PLANE[id], `${id}: ${d.movement}`); }
});
