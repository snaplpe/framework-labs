// Every benchmark in the catalog, against its textbook answer.   Run: npm run test:analysis
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BENCHMARKS } from '../benchmarks/catalog.ts';
import { solve } from '../solve.ts';

for (const b of BENCHMARKS) {
  test(`${b.id} ${b.title}`, async (t) => {
    const s = solve(b.model);
    for (const c of b.checks) {
      await t.test(c.what, () => {
        const got = c.get(s), scale = Math.abs(c.expected) || c.scale || 1, off = Math.abs(got - c.expected) / scale;
        assert.ok(off <= c.tol, `got ${got}, the answer is ${c.expected}: off by ${off.toExponential(2)} of it (allowed ${c.tol})`);
      });
    }
    await t.test('loads and reactions balance', () => {
      for (const k of Object.values(s.cases)) { assert.ok(k.balance.relative < 1e-9, `out of balance by ${k.balance.relative.toExponential(2)}`); assert.ok(k.residual < 1e-9, `residual ${k.residual.toExponential(2)}`); }
    });
  });
}

test('the catalog has at least 20 benchmarks, each with its own id', () => {
  assert.ok(BENCHMARKS.length >= 20, `${BENCHMARKS.length} benchmarks`);
  assert.equal(new Set(BENCHMARKS.map((b) => b.id)).size, BENCHMARKS.length);
});
