// How much the answers for a building move when its panels are cut finer (lab/meshCheck.ts), and reading the movement at any
// place on a plate (results.ts: movementAt).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BENCHMARKS } from '../benchmarks/catalog.ts';
import { PLATE_BENCHMARKS } from '../benchmarks/plates.ts';
import { gableOnWallScene } from '../crosscheck/labModels.ts';
import { CROSS } from '../crosscheck/models.ts';
import { meshCheck } from '../lab/meshCheck.ts';
import { movementAt, stationAt } from '../results.ts';
import { solve } from '../solve.ts';
import { LAB, labScene } from './labScenes.ts';

test('the movement at any place on a plate is read between its corners: exact where the plate moves as a plane', () => {
  // P01: four odd-shaped plates stretched and sheared in their plane: u = a x + b y, v = c x + d y everywhere
  const b = PLATE_BENCHMARKS.find((x) => x.id === 'P01')!, r = solve(b.model).cases.load, [a, bb, c, d] = [3e-4, 1e-4, -2.5e-4, 2e-4];
  for (const [x, y] of [[0.3, 0.4], [1.9, 0.1], [1.17, 0.88], [0, 2], [1.5, 1.5], [0.61, 1.99]]) {
    const got = movementAt(b.model, r, [x, y, 0])!;
    assert.ok(got && Math.abs(got.u[0] - (a * x + bb * y)) < 1e-12 && Math.abs(got.u[1] - (c * x + d * y)) < 1e-12 && Math.abs(got.u[2]) < 1e-15, `at ${x}, ${y}: ${got?.u}`);
    assert.ok(b.model.plates!.some((p) => p.id === got.plate));
  }
  assert.equal(movementAt(b.model, r, [2.5, 1, 0]), null, 'off the edge of every plate');
  assert.equal(movementAt(b.model, r, [1, 1, 0.3]), null, 'above them');
  assert.ok(movementAt(b.model, r, [1, 1, 0.0004]), 'within a millimetre of the surface counts as on it');
});

test('a place on a member is read along the member, as the member itself moves there', () => {
  const b = BENCHMARKS.find((x) => x.model.members.length === 1 && x.model.cases.some((c) => c.lineLoads?.length))!, r = solve(b.model).cases[b.model.cases[0].id], m = b.model.members[0];
  const from = b.model.nodes.find((n) => n.id === m.from)!.at, to = b.model.nodes.find((n) => n.id === m.to)!.at, L = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  for (const f of [0, 0.3, 0.5, 1]) {
    const here = movementAt(b.model, r, [0, 1, 2].map((k) => from[k] + (to[k] - from[k]) * f) as [number, number, number])!, want = stationAt(r, m.id, f * L).d;
    assert.ok(here && here.member === m.id && here.plate === undefined); for (const k of [0, 1, 2]) assert.ok(Math.abs(here.u[k] - want[k]) <= 1e-12 * Math.hypot(...want) + 1e-18, `${f} along: ${here.u} against ${want}`);
  }
  assert.ok(Math.hypot(...movementAt(b.model, r, [0, 1, 2].map((k) => from[k] + (to[k] - from[k]) * 0.5) as [number, number, number])!.u) > 0, 'and it does move at its middle');
  assert.equal(movementAt(b.model, r, [from[0] + 0.3 * (to[0] - from[0]), from[1] + 0.3 * (to[1] - from[1]) + 0.05, from[2] + 0.3 * (to[2] - from[2]) + 0.05]), null, '50 mm off its line');
  assert.equal(movementAt(b.model, r, [0, 1, 2].map((k) => to[k] + (to[k] - from[k]) * 0.2) as [number, number, number]), null, 'past its end');
  // a member that starts at the end of a stiff arm is found where it is, not where its node is (X6: beams ending on arms)
  const x6 = CROSS.find((c) => c.id === 'X6')!.model, armed = x6.members.find((q) => q.offset?.from && Math.hypot(...q.offset.from) > 0.05)!, rr = solve(x6).cases[x6.cases[0].id], res = rr.members[armed.id];
  const node = x6.nodes.find((n) => n.id === armed.from)!.at, start = [0, 1, 2].map((k) => node[k] + armed.offset!.from![k]), there = [0, 1, 2].map((k) => start[k] + res.axes[0][k] * 0.4 * res.L) as [number, number, number];
  const got = movementAt(x6, rr, there)!, want = stationAt(rr, armed.id, 0.4 * res.L).d;
  assert.ok(got && got.member === armed.id, `found ${got?.member}`); for (const k of [0, 1, 2]) assert.ok(Math.abs(got.u[k] - want[k]) <= 1e-12 * Math.hypot(...want));
});

test('a gable on a wall, cut at three sizes: the same weight reaches the ground each time, and the report says how far each answer moved', () => {
  const check = meshCheck(gableOnWallScene(), LAB, {}, [0.75, 0.375, 0.1875]);
  assert.deepEqual(check.runs.map((r) => r.mesh), [0.75, 0.375, 0.1875]);
  assert.ok(check.runs[0].plates < check.runs[1].plates && check.runs[1].plates < check.runs[2].plates);
  for (const r of check.runs) { assert.ok(Math.abs(r.carried / check.runs[0].carried - 1) < 1e-9, 'the supports carry the same'); assert.ok(r.balance < 1e-9 && r.seconds >= 0 && r.most.moved > 0); }
  // the probes: the place that moves most at the coarsest size, and the highest place in the building (the gable's top, 3.6 m up)
  assert.equal(check.probes.length, 2); assert.ok(Math.abs(check.probes[1][1] - 3.6) < 1e-9);
  for (const r of check.runs) assert.equal(r.probes.length, 2);
  assert.ok(Math.abs(check.runs[0].probes[0] - check.runs[0].most.moved) < 1e-12, 'the first probe is where the coarsest moves most');
  // how far the answers moved from each size to the next, as a share of the finest: the largest over the probes and the largest movement
  assert.equal(check.change.length, 2);
  const byHand = (k: number) => Math.max(...[0, 1].map((p) => Math.abs(check.runs[k + 1].probes[p] - check.runs[k].probes[p]) / check.runs[2].probes[p]), Math.abs(check.runs[k + 1].most.moved - check.runs[k].most.moved) / check.runs[2].most.moved);
  for (const k of [0, 1]) assert.ok(Math.abs(check.change[k] - byHand(k)) < 1e-12);
  // a fixing is joined from end to end whatever the mesh size, so cutting finer changes little: under 2% each time
  // (joined only at points part way along, as fixings used to be, this gable's answers moved by 10% and then 4%)
  assert.ok(check.change.every((c) => c < 0.02), `it has settled: ${check.change}`);
});

test('probes can be given, and a place that is on no plate at some size is reported as not a number rather than guessed', () => {
  const check = meshCheck(gableOnWallScene(), LAB, {}, [0.75, 0.375], [[0, 2.4, 2.4], [5, 5, 5]]);
  assert.ok(check.runs.every((r) => r.probes[0] > 0 && Number.isNaN(r.probes[1]))); assert.ok(check.change.every((c) => Number.isFinite(c)), 'the place that is nowhere does not spoil the rest');
  assert.throws(() => meshCheck(gableOnWallScene(), LAB, {}, [0.75]), /two mesh sizes or more/);
  assert.throws(() => meshCheck({ parts: [], links: [] }, LAB, {}, [0.75, 0.375]), /nothing here to analyse/);
});

test('the lab\'s house gives the same answers cut at 0.75 m and at half that: within 1.5%', async () => {
  // measured 0.4%. Before every node on a fixing was joined across it, and while one place shrank with the mesh, this was 3.8%
  const { scene, mass } = await labScene('house'), check = meshCheck(scene, LAB, { mass }, [0.75, 0.375]);
  assert.ok(check.change[0] < 0.015, `moved by ${check.change[0]}`);
  assert.ok(check.runs[1].plates > 2 * check.runs[0].plates, 'and it was cut finer');
  for (const r of check.runs) assert.ok(Math.abs(r.carried - check.runs[0].carried) < 1e-6 * r.carried && r.carried > 1e5, 'the same weight on its supports each time');
});
test('the lab\'s tower gives the same answers cut at 0.75 m and at 0.5 m: within 1.5%', async () => {
  // measured 0.5%; it was 6.7%
  const { scene, mass } = await labScene('tower'), check = meshCheck(scene, LAB, { mass }, [0.75, 0.5]);
  assert.ok(check.change[0] < 0.015, `moved by ${check.change[0]}`);
  assert.ok(check.runs[1].plates > 1.5 * check.runs[0].plates, 'and it was cut finer');
});
