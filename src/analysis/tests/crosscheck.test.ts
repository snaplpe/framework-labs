// This engine against three other solvers, on every benchmark and cross-check model each of them can represent.
// Their answers are kept in ../crosscheck/reference (made by tools/analysis/crosscheck, see the README there), so this runs
// without any of them installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BENCHMARKS } from '../benchmarks/catalog.ts';
import { CROSS } from '../crosscheck/models.ts';
import { differences, type Reference } from '../crosscheck/compare.ts';

const MODELS = [...BENCHMARKS.map((b) => ({ id: b.id, model: b.model })), ...CROSS];
const reference = (name: string): Reference => JSON.parse(readFileSync(new URL(`../crosscheck/reference/${name}.json`, import.meta.url), 'utf8'));

// tolerance: one part in a million, as CONVENTIONS.md section 10 has it. `least`: how many load cases that solver has to have been compared on.
for (const [name, least] of [['pynite', 40], ['opensees', 40], ['frame3dd', 30]] as const) {
  test(`agrees with ${name} to one part in a million`, () => {
    const ref = reference(name);
    let compared = 0;
    for (const { id, model } of MODELS) for (const d of differences(id, model, ref)) {
      compared++;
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
