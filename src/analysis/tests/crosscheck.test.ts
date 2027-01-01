// This engine against three other solvers, on every benchmark and cross-check model each of them can represent.
// Their answers are kept in ../crosscheck/reference (made by tools/analysis/crosscheck, see the README there), so this runs
// without any of them installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BENCHMARKS } from '../benchmarks/catalog.ts';
import { PLATE_BENCHMARKS } from '../benchmarks/plates.ts';
import { CROSS } from '../crosscheck/models.ts';
import { differences, type Reference } from '../crosscheck/compare.ts';
import { fromLab } from '../lab/fromLab.ts';
import { LAB, labScene } from './labScenes.ts';

const tower = await labScene('tower');
/** Every benchmark, every cross-check model, and the lab's ready-made tower as the converter makes it. */
const MODELS = [...BENCHMARKS.map((b) => ({ id: b.id, model: b.model })), ...PLATE_BENCHMARKS.map((b) => ({ id: b.id, model: b.model })), ...CROSS, { id: 'LAB-tower', model: fromLab(tower.scene, LAB, { mass: tower.mass }).model! }];
const reference = (name: string): Reference => JSON.parse(readFileSync(new URL(`../crosscheck/reference/${name}.json`, import.meta.url), 'utf8'));

// Plates, which only OpenSees has among the three. Its four-node shell bends by the same rule as this engine's (MITC4), so on plates
// that are rectangles the two agree like any other model. Two things differ, and are compared accordingly:
//   * in its own plane OpenSees's shell is the plain four-node element, which is a fifth too stiff when a wall one element deep is
//     bent in its plane. This engine's is within 0.01% of the closed form there (P05, P06), so those two are not compared;
//   * on plates that are not parallelograms the two programs differ in detail. Both approach the same answer as the mesh is made
//     finer; at the benchmark's mesh their movements are within 0.2% of each other (P11, P12). Reactions are not compared there.
const NOT_COMPARED = new Set(['P05', 'P06']), ODD_SHAPED: Record<string, number> = { P11: 2e-3, P12: 2e-3 };

// tolerance: one part in a million, as CONVENTIONS.md section 10 has it. `least`: how many load cases that solver has to have been compared on.
for (const [name, least] of [['pynite', 40], ['opensees', 60], ['frame3dd', 30]] as const) {
  test(`agrees with ${name} to one part in a million`, () => {
    const ref = reference(name);
    let compared = 0;
    for (const { id, model } of MODELS) for (const d of NOT_COMPARED.has(id) ? [] : differences(id, model, ref)) {
      compared++;
      if (id in ODD_SHAPED) { assert.ok(d.movement <= ODD_SHAPED[id] && d.rotation <= 2 * ODD_SHAPED[id], `${id}: movement differs from ${ref.tool} by ${d.movement.toExponential(2)}, rotation by ${d.rotation.toExponential(2)}`); continue; }
      for (const what of ['movement', 'rotation', 'force', 'moment'] as const) assert.ok(d[what] <= 1e-6, `${id}, load case ${d.case}: ${what} differs from ${ref.tool} by ${d[what].toExponential(2)} of the largest`);
    }
    assert.ok(compared >= least, `${compared} load cases compared with ${ref.tool}`);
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

test('the lab\'s glass tower, converted, gives the same answers in OpenSees', () => {
  const d = differences('LAB-tower', MODELS[MODELS.length - 1].model, reference('opensees'));
  assert.equal(d.length, 1, 'the tower was compared');
  for (const what of ['movement', 'rotation', 'force', 'moment'] as const) assert.ok(d[0][what] <= 1e-6, `${what} differs by ${d[0][what].toExponential(2)}`);
});

test('in its own plane this engine\'s plate is far closer to the closed form than OpenSees\'s shell is, which is why those two benchmarks are not compared', () => {
  const ref = reference('opensees');
  for (const id of NOT_COMPARED) { const b = PLATE_BENCHMARKS.find((x) => x.id === id)!, d = differences(id, b.model, ref)[0]; assert.ok(d.movement > 0.1 && d.movement < 0.3, `${id}: ${d.movement}`); }
});
