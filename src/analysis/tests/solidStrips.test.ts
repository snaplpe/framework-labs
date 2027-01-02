// A layered plate against a solid model of the same thing. CalculiX modelled strips of the lab's cross-laminated panels as solids,
// every layer in bricks, with no plate theory in it (tools/analysis/crosscheck/calculix_strips.py). Here the engine's own strip of
// layered plates is held against those: this is what checks the rule for how a layered plate shears through its thickness, which
// a second plate program cannot.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mesh } from '../benchmarks/plates.ts';
import { laminate } from '../laminate.ts';
import { crossLaminated } from '../lab/timber.ts';
import type { Model } from '../model.ts';
import { solve } from '../solve.ts';

interface Strip { thickness: number; across: boolean; span: number; load: number; sag: number }
const REF: { tool: string; strips: Strip[] } = JSON.parse(readFileSync(new URL('../crosscheck/reference/calculix_strips.json', import.meta.url), 'utf8'));

/** The engine's strip: 32 layered plates along the span, resting on both ends under its own weight, kept from moving sideways or twisting. */
function sagOf(s: Strip): number {
  const n = 32, { nodes, plates } = mesh(s.span, 0.2, n, 1, { name: 'cross-laminated timber', E: 11e9, G: 11e9 / 16, density: 470 }, s.thickness), layers = crossLaminated(s.thickness, 11e9, 11e9 / 16);
  for (const p of plates) { p.layers = layers; p.along = s.across ? [0, 1, 0] : [1, 0, 0]; }
  const model: Model = { nodes, members: [], plates, supports: nodes.map((p) => { const end = p.at[0] === 0 || Math.abs(p.at[0] - s.span) < 1e-12; return { node: p.id, fix: ['uy', 'rx', 'rz', ...(end ? ['uz' as const] : []), ...(p.at[0] === 0 ? ['ux' as const] : [])] }; }),
    cases: [{ id: 'weight', gravity: [0, 0, -9.81] }] };
  return -solve(model).cases.weight.u[`${n / 2}_0`][2];
}

test('strips of every standard cross-laminated panel, both ways round: the engine\'s layered plates sag as CalculiX\'s solids do', async (t) => {
  assert.equal(REF.tool, 'CalculiX'); assert.equal(REF.strips.length, 30);
  for (const s of REF.strips) {
    const deep = Math.round(s.span / s.thickness), allowed = deep >= 30 ? 3e-3 : deep >= 20 ? 6e-3 : 4.5e-2;
    await t.test(`${s.thickness * 1000} mm, outer boards ${s.across ? 'across' : 'along'} the span, ${s.span} m (${deep} times its depth): within ${allowed * 100}%`, () => {
      const got = sagOf(s), off = got / s.sag - 1;
      assert.ok(Math.abs(off) <= allowed, `plates ${got}, solid ${s.sag}: ${(off * 100).toFixed(2)}% off`);
      if (deep <= 10) assert.ok(off > -2e-3, 'on a very short span the plate errs on the soft side, if at all');
    });
  }
});

test('those strips are a real test of the shear rule: without shear the plates would be up to half out', () => {
  // the worst case: 100 mm panel spanning 1 m along its outer boards. Bending alone gives less than half the solid's sag
  const s = REF.strips.find((x) => x.thickness === 0.1 && !x.across && x.span === 1)!, l = laminate(crossLaminated(0.1, 11e9, 11e9 / 16));
  const bending = 5 * s.load * s.span ** 4 / (384 * l.D[0]), shear = s.load * s.span ** 2 / (8 * l.S[0]);
  assert.ok(bending / s.sag < 0.5 && Math.abs((bending + shear) / s.sag - 1) < 0.04, `bending ${bending}, shear ${shear}, solid ${s.sag}`);
  // and the plain rule of 5/6 G t with the boards' own G would leave most of that out: the layers lying across roll
  assert.ok(s.load * s.span ** 2 / (8 * (5 / 6 * 11e9 / 16 * 0.1)) < 0.2 * shear);
});
