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

const tower = await labScene('tower'), house = await labScene('house');
/** Every benchmark, every cross-check model, and the lab's two ready-made buildings as the converter makes them (the tower's hollow floor planks taken as solid: see withSolidPlates). */
const MODELS = [...BENCHMARKS.map((b) => ({ id: b.id, model: b.model })), ...PLATE_BENCHMARKS.map((b) => ({ id: b.id, model: b.model })), ...CROSS, { id: 'LAB-tower-solid', model: withSolidPlates(fromLab(tower.scene, LAB, { mass: tower.mass }).model!) },
  { id: 'LAB-house', model: fromLab(house.scene, LAB, { mass: house.mass }).model! }];
const reference = (name: string): Reference => JSON.parse(readFileSync(new URL(`../crosscheck/reference/${name}.json`, import.meta.url), 'utf8'));
const worked = new Map<string, Difference[]>();
/** This engine against one of the others on one model: worked out once, however many tests ask. */
const against = (name: string, id: string): Difference[] => { const key = `${name} ${id}`; if (!worked.has(key)) worked.set(key, differences(id, MODELS.find((m) => m.id === id)!.model, reference(name))); return worked.get(key)!; };

// Plates, which only OpenSees has among the three. Its ASDShellQ4 bends by the same rule as this engine's plate (MITC4), has the
// same extra ways of deforming in its own plane, and ties the turning of a corner in the plane of the plate by the same rule. On
// plates that are rectangles or parallelograms the two programs therefore agree like any other model, a whole building included.
// One thing is compared more loosely (CONVENTIONS.md section 10):
//   * ODD_SHAPED: on plates that are not parallelograms the two programs' extra in-plane shapes are not the same ones. Both approach
//     the same answer as the mesh is made finer; at the benchmark's mesh their movements are within 0.2% of each other. Reactions are
//     not compared there.
const ODD_SHAPED: Record<string, number> = { P11: 2e-3, P12: 2e-3 };

// tolerance: one part in a million, as CONVENTIONS.md section 10 has it. `least`: how many load cases that solver has to have been compared on.
for (const [name, least] of [['pynite', 40], ['opensees', 67], ['frame3dd', 30]] as const) {
  test(`agrees with ${name} to one part in a million`, () => {
    const tool = reference(name).tool;
    let compared = 0;
    for (const { id } of MODELS) for (const d of against(name, id)) {
      compared++;
      const within = (what: 'movement' | 'rotation' | 'force' | 'moment', tol: number) => assert.ok(d[what] <= tol, `${id}, load case ${d.case}: ${what} differs from ${tool} by ${d[what].toExponential(2)} of the largest (allowed ${tol})`);
      if (id in ODD_SHAPED) { within('movement', ODD_SHAPED[id]); within('rotation', 2 * ODD_SHAPED[id]); }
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

test('the lab\'s glass tower, converted with its floors and core, gives the same answers in OpenSees: one part in a billion', () => {
  const d = against('opensees', 'LAB-tower-solid'), model = MODELS.find((m) => m.id === 'LAB-tower-solid')!.model, kept = Object.keys(reference('opensees').models['LAB-tower-solid'].cases!.weight.u).length;
  assert.equal(d.length, 1, 'the tower was compared');
  assert.ok(model.plates!.length > 3000 && model.members.length > 500, 'plates and members both');
  assert.ok(kept >= 250 && kept <= model.nodes.length, `${kept} nodes compared`);
  for (const what of ['movement', 'rotation', 'force', 'moment'] as const) assert.ok(d[0][what] <= 1e-9, `${what} differs by ${d[0][what].toExponential(2)}`);
});

test('the lab\'s timber house, its walls and roof converted as cross-laminated panels, gives the same answers in OpenSees: one part in a million', () => {
  const d = against('opensees', 'LAB-house'), model = MODELS.find((m) => m.id === 'LAB-house')!.model, theirs = reference('opensees').models['LAB-house'].cases!.weight;
  assert.equal(d.length, 1, 'the house was compared');
  assert.ok(model.plates!.length > 500 && model.plates!.every((p) => p.layers && p.layers.length >= 3 && p.along), 'every plate is layered timber with a grain');
  assert.ok(Object.keys(theirs.u).length >= 250 && Object.keys(theirs.reactions).length === model.supports.length, 'movements at 250 nodes or more, and every support');
  // one in a million, not a billion: OpenSees's material cannot have nothing across the grain, so there it has a billionth of the stiffness along it (run_opensees.py)
  for (const what of ['movement', 'rotation', 'force', 'moment'] as const) assert.ok(d[0][what] <= 1e-6, `${what} differs by ${d[0][what].toExponential(2)}`);
});

test('a wall bent in its own plane: this engine\'s plate and OpenSees\'s agree to one part in a billion, turning of the corners included', () => {
  for (const id of ['P05', 'P06']) { const d = against('opensees', id)[0]; for (const what of ['movement', 'rotation', 'force', 'moment'] as const) assert.ok(d[what] <= 1e-9, `${id}: ${what} differs by ${d[what].toExponential(2)}`); }
});

test('loads that balance among themselves: reactions that are only rounding are no difference, and a real one still shows', () => {
  // a bar pulled with 1 kN from both ends, held just enough not to drift: the supports have nothing to carry
  const bar = BENCHMARKS[0].model.members[0], model = { nodes: [{ id: 'a', at: [0, 0, 0] as [number, number, number] }, { id: 'b', at: [2, 0, 0] as [number, number, number] }],
    members: [{ id: 'ab', from: 'a', to: 'b', material: bar.material, section: bar.section }], supports: [{ node: 'a', fix: 'fixed' as const }],
    cases: [{ id: 'pull', nodeLoads: [{ node: 'a', force: [-1e3, 0, 0] as [number, number, number] }, { node: 'b', force: [1e3, 0, 0] as [number, number, number] }] }] };
  const own = differences('m', model, { tool: 't', version: '', notes: '', models: { m: { cases: { pull: { u: { a: [0, 0, 0, 0, 0, 0], b: [0, 0, 0, 0, 0, 0] }, reactions: { a: [0, 0, 0, 0, 0, 0] } } } } } })[0];
  assert.ok(own.movement > 0.5, 'the movements, which this made-up reference has as nought, do differ');
  const other = (rx: number, mz: number): Reference => ({ tool: 't', version: '', notes: '', models: { m: { cases: { pull: { u: {}, reactions: { a: [rx, 0, 0, 0, 0, mz] } } } } } });
  const rounding = differences('m', model, other(3e-10, -2e-10))[0];
  assert.ok(rounding.force < 1e-9 && rounding.moment < 1e-9, `rounding counted as a difference: ${rounding.force}, ${rounding.moment}`);
  const real = differences('m', model, other(2, 0))[0], turned = differences('m', model, other(0, 5))[0];
  assert.ok(Math.abs(real.force - 2e-3) < 1e-9, `a reaction 2 N out on loads of 1 kN is 0.2%: got ${real.force}`);
  assert.ok(Math.abs(turned.moment - 5 / (1e3 * 2)) < 1e-9, `a moment 5 N m out on 1 kN over 2 m: got ${turned.moment}`);
});
