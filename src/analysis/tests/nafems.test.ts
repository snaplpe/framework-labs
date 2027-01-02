// The standard NAFEMS benchmarks (benchmarks/nafems.ts): each on a run of meshes, held to its published target on the finest.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAFEMS, zSectionEdgeStress } from '../benchmarks/nafems.ts';
import { solve } from '../solve.ts';

for (const b of NAFEMS) {
  test(`${b.id} ${b.title}`, async (t) => {
    const runs = b.meshes.map((n) => { const model = b.build(n), s = solve(model); return { n, model, s, got: b.checks.map((c) => c.get(model, s, n)) }; });
    for (const [k, c] of b.checks.entries()) {
      const off = runs.map((r) => r.got[k] / c.target - 1), trail = runs.map((r, q) => `${r.model.plates!.length} plates: ${(off[q] * 100).toFixed(2)}%`).join(', ');
      if (c.closes) {
        await t.test(`${c.what}: the finest mesh is within ${c.tol * 100}% of ${c.target}`, () => assert.ok(Math.abs(off[off.length - 1]) <= c.tol, trail));
        await t.test(`${c.what}: each finer mesh is closer than the coarsest, and the last two agree to within the tolerance`, () => {
          for (let q = 1; q < off.length; q++) assert.ok(Math.abs(off[q]) < Math.abs(off[0]), trail);
          assert.ok(Math.abs(off[off.length - 1] - off[off.length - 2]) <= c.tol, trail);
        });
      } else {
        await t.test(`${c.what}: every mesh is within ${c.tol * 100}% of ${c.target}`, () => assert.ok(off.every((v) => Math.abs(v) <= c.tol), trail));
        await t.test(`${c.what}: the last two meshes agree to within a quarter of the tolerance`, () => assert.ok(Math.abs(off[off.length - 1] - off[off.length - 2]) <= c.tol / 4, trail));
      }
    }
    await t.test('loads and reactions balance on every mesh', () => { for (const r of runs) for (const k of Object.values(r.s.cases)) assert.ok(k.balance.relative < 1e-9 && k.residual < 1e-9, `${r.n}: out of balance by ${k.balance.relative.toExponential(2)}, residual ${k.residual.toExponential(2)}`); });
  });
}

test('LE5: where point A is. Thin-walled beam theory gives the target at the free edge of a flange, 2.5 m from the held end', () => {
  assert.ok(Math.abs(zSectionEdgeStress(2.5) / 108e6 - 1) < 2e-3, `${zSectionEdgeStress(2.5)}`);
  assert.ok(zSectionEdgeStress(0) > zSectionEdgeStress(2.5) && Math.abs(zSectionEdgeStress(10)) < 1e-6, 'most at the held end, none at the free end');
  assert.ok(Math.abs(zSectionEdgeStress(2.5, 'corner') / 35.96e6 - 1) < 1e-3, 'and a third of that, the other way, at the corner with the web');
});

test('LE5: the two free edges have the same stress, as the section is the same turned half way round', () => {
  const b = NAFEMS.find((x) => x.id === 'LE5')!, model = b.build(2), s = solve(model), [top, bottom] = [b.checks[0].get(model, s, 2), b.checks[1].get(model, s, 2)];
  assert.ok(top < 0 && Math.abs(top / bottom - 1) < 1e-9, `${top} and ${bottom}`);
});

test('LE6: the target is Morley\'s moment for this plate and load', () => {
  assert.ok(Math.abs(6 * 0.0191 * 700 * 1 / 0.01 ** 2 / 0.802e6 - 1) < 1e-3);
});

test('LE1: the loads put on the outer edge add up to the pressure on its shadow each way', () => {
  // 10 MPa on a 0.1 m thick edge that spans 3.25 m along X and 2.75 m along Y
  const load = NAFEMS[0].build(4).cases[0].nodeLoads!, sum = [0, 1].map((k) => load.reduce((t, l) => t + l.force![k], 0));
  assert.ok(Math.abs(sum[0] / (10e6 * 0.1 * 2.75) - 1) < 1e-12 && Math.abs(sum[1] / (10e6 * 0.1 * 3.25) - 1) < 1e-12, `${sum}`);
});
