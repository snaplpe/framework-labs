// How much the answers for a building move when its panels are cut finer (lab/meshCheck.ts), and reading the movement at any
// place on a plate (results.ts: movementAt).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLATE_BENCHMARKS } from '../benchmarks/plates.ts';
import { gableOnWallScene } from '../crosscheck/labModels.ts';
import { meshCheck } from '../lab/meshCheck.ts';
import { movementAt } from '../results.ts';
import { solve } from '../solve.ts';
import { LAB } from './labScenes.ts';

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
  assert.ok(check.change[1] < check.change[0], `it settles: ${check.change}`);
});

test('probes can be given, and a place that is on no plate at some size is reported as not a number rather than guessed', () => {
  const check = meshCheck(gableOnWallScene(), LAB, {}, [0.75, 0.375], [[0, 2.4, 2.4], [5, 5, 5]]);
  assert.ok(check.runs.every((r) => r.probes[0] > 0 && Number.isNaN(r.probes[1])));
  assert.throws(() => meshCheck(gableOnWallScene(), LAB, {}, [0.75]), /two mesh sizes or more/);
  assert.throws(() => meshCheck({ parts: [], links: [] }, LAB, {}, [0.75, 0.375]), /nothing here to analyse/);
});
