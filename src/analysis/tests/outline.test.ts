// A flat panel that is not a rectangle (a gable) is cut into four-cornered plates by lab/outline.ts. These tests say how.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isConvex, meshOutline, tidyOutline, type Cut } from '../lab/outline.ts';

type P = [number, number];
const TRI: P[] = [[0, 0], [4, 0], [0, 3]], dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const areaOf = (c: Cut, q: number[]) => { let s = 0; for (let k = 0; k < 4; k++) { const a = c.at[q[k]], b = c.at[q[(k + 1) % 4]]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
/** Every piece is a proper four-cornered shape with its corners running anticlockwise, and together they cover the outline exactly once. */
function sound(c: Cut, outline: P[]) {
  let total = 0;
  for (const q of c.quads) {
    assert.equal(new Set(q).size, 4, 'four different corners');
    for (let k = 0; k < 4; k++) { const a = c.at[q[k]], b = c.at[q[(k + 1) % 4]], d = c.at[q[(k + 2) % 4]]; assert.ok((b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]) > 1e-12, `corner ${k} of piece ${q} turns the right way`); }
    total += areaOf(c, q);
  }
  let whole = 0; outline.forEach((a, k) => { const b = outline[(k + 1) % outline.length]; whole += (a[0] * b[1] - b[0] * a[1]) / 2; });
  assert.ok(Math.abs(total - whole) < 1e-12 * whole, `the pieces cover ${total}, the outline ${whole}`);
  // every side of a piece is shared with exactly one other piece, or lies on the outline
  const sides = new Map<string, number>();
  for (const q of c.quads) for (let k = 0; k < 4; k++) { const a = q[k], b = q[(k + 1) % 4], key = `${Math.min(a, b)}-${Math.max(a, b)}`; sides.set(key, (sides.get(key) ?? 0) + 1); }
  const onOutline = (p: P) => outline.some((a, k) => { const b = outline[(k + 1) % outline.length], L = dist(a, b); return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L < 1e-9; });
  for (const [key, n] of sides) { const [a, b] = key.split('-').map(Number); if (n === 1) assert.ok(onOutline(c.at[a]) && onOutline(c.at[b]), `side ${key} belongs to one piece only, so it is on the outline`); else assert.equal(n, 2, `side ${key}`); }
  // no node is there twice
  for (let a = 0; a < c.at.length; a++) for (let b = a + 1; b < c.at.length; b++) assert.ok(dist(c.at[a], c.at[b]) > 1e-9, `nodes ${a} and ${b} are in one place`);
}
const nodeAt = (c: Cut, p: P) => { const k = c.at.findIndex((q) => dist(q, p) < 1e-9); assert.ok(k >= 0, `no node at ${p}`); return k; };

test('a triangle is cut from its middle to the middle of each side: three four-cornered pieces', () => {
  const c = meshOutline(TRI, 10, [], 0.15);
  assert.equal(c.quads.length, 3); assert.equal(c.at.length, 7); sound(c, TRI);
  for (const p of [...TRI, [2, 0], [2, 1.5], [0, 1.5], [4 / 3, 1]] as P[]) nodeAt(c, p);
});

test('with a mesh size, every piece is cut again so that no side is longer than it', () => {
  const c = meshOutline(TRI, 0.75, [], 0.15);                  // the longest half side is 2.5 m: four pieces of it
  assert.equal(c.quads.length, 3 * 16); assert.equal(c.at.length, 3 * 25 - 3 * 5 + 1); sound(c, TRI);
  for (const q of c.quads) for (let k = 0; k < 4; k++) assert.ok(dist(c.at[q[k]], c.at[q[(k + 1) % 4]]) <= 0.75 + 1e-9);
  for (const p of [[0.5, 0], [1, 0], [1.5, 0], [2.5, 0], [0, 0.375], [2 + 0.5, 1.5 - 0.375]] as P[]) nodeAt(c, p);      // evenly along each half side
  // evenly along each line from the middle of a side to the middle of the triangle (4/3, 1)
  for (const from of [[2, 0], [2, 1.5], [0, 1.5]] as P[]) for (const f of [0.25, 0.5, 0.75]) nodeAt(c, [from[0] + (4 / 3 - from[0]) * f, from[1] + (1 - from[1]) * f]);
  // and inside a piece, where its sides are cut evenly, on the straight lines between opposite sides: the piece at the corner (0, 0)
  const corners: P[] = [[0, 0], [2, 0], [0, 1.5], [4 / 3, 1]], inside = (x: number, y: number): P => [0, 1].map((k) => (1 - x) * (1 - y) * corners[0][k] + x * (1 - y) * corners[1][k] + (1 - x) * y * corners[2][k] + x * y * corners[3][k]) as P;
  for (const [x, y] of [[0.25, 0.25], [0.5, 0.25], [0.75, 0.5], [0.25, 0.75]]) nodeAt(c, inside(x, y));
});

test('a joint on a side gets a node of its own there, and joints close together share one', () => {
  const joined: P[] = [[1.3, 0], [1.32, 0], [0.61, 0], [3.1, 0], [0, 2.2]], c = meshOutline(TRI, 10, joined, 0.15);
  sound(c, TRI);
  assert.equal(c.on[0], nodeAt(c, [1.3, 0])); assert.equal(c.on[1], c.on[0], 'the joint 20 mm on shares that node');
  assert.equal(c.on[2], nodeAt(c, [0.61, 0])); assert.equal(c.on[3], nodeAt(c, [3.1, 0])); assert.equal(c.on[4], nodeAt(c, [0, 2.2]));
  // the half side with most joints has two, so every half side and every line to the middle is in three
  assert.equal(c.quads.length, 3 * 9);
  // half sides with fewer joints are filled in by halving their longest gap: the base from 2 to 4 has one joint, at 3.1, so a node at 2.55
  nodeAt(c, [2.55, 0]);
  // the side with none is cut evenly
  nodeAt(c, [4 - 4 / 6, 0.5]); nodeAt(c, [4 - 8 / 6, 1]);
});

test('a joint near a corner or the middle of a side is at that corner or middle; one a little off a side is at the nearest place on it', () => {
  const c = meshOutline(TRI, 10, [[0.1, 0], [2.14, 0], [1.86, 0], [1.3, -0.08], [1, 0.06], [3.95, 0.1]], 0.15);
  assert.equal(c.on[0], nodeAt(c, [0, 0])); assert.equal(c.on[1], nodeAt(c, [2, 0])); assert.equal(c.on[2], nodeAt(c, [2, 0]));
  assert.equal(c.on[3], nodeAt(c, [1.3, 0]), 'outside the base by 80 mm'); assert.equal(c.on[4], nodeAt(c, [1, 0]), 'inside it by 60 mm');
  assert.equal(c.on[5], nodeAt(c, [4, 0]), 'near the sharp corner, measured to the corner itself');
  sound(c, TRI);
  // near the far end of a side, and near the first corner when another joint's node is nearer still
  const d = meshOutline(TRI, 10, [[3.9, 0], [0.14, 0], [0.2, 0]], 0.15);
  assert.equal(d.on[0], nodeAt(d, [4, 0])); assert.equal(d.on[1], nodeAt(d, [0, 0]), '140 mm along from the first corner is at that corner'); assert.equal(d.on[2], nodeAt(d, [0.2, 0]));
  // as near one side as another (on the line that halves the sharp corner, 127 mm from both, a hair nearer the second): the first side has it
  const half = Math.atan2(3, 4) / 2, r = 0.4, e = meshOutline(TRI, 10, [[4 - r * Math.cos(half) + 1e-13 * 0.6, r * Math.sin(half) + 1e-13 * 0.8]], 0.15);
  assert.ok(Math.abs(e.at[e.on[0]][1]) < 1e-12 && Math.abs(e.at[e.on[0]][0] - (4 - r * Math.cos(half))) < 1e-9, `on the base, square under it: ${e.at[e.on[0]]}`);
});

test('a joint in the middle of the panel, away from every side, goes to the nearest node', () => {
  const joined: P[] = [[1.2, 0.9], [0.5, 2], [2.4, 0.7]], c = meshOutline(TRI, 0.75, joined, 0.15);
  joined.forEach((p, k) => { const best = Math.min(...c.at.map((q) => dist(q, p))); assert.ok(Math.abs(dist(c.at[c.on[k]], p) - best) < 1e-12 && best > 0, `joint ${k}`); });
  assert.equal(c.quads.length, 48, 'such joints do not change how it is cut');
});

test('filling in puts each extra node in the gap whose pieces are longest, and cuts that gap evenly', () => {
  // the base from 0 to 2 has joints at 0.2 and 0.4; the other half of the base has four, so every half side is in five
  const c = meshOutline(TRI, 10, [[0.2, 0], [0.4, 0], [2.4, 0], [2.8, 0], [3.2, 0], [3.6, 0]], 0.15);
  for (const x of [0.2, 0.4, 0.4 + 1.6 / 3, 0.4 + 3.2 / 3]) nodeAt(c, [x, 0]);          // both extra nodes go in the long gap from 0.4 to 2, which is then in three
  assert.equal(c.at.filter((p) => Math.abs(p[1]) < 1e-9 && p[0] > 1e-9 && p[0] < 2 - 1e-9).length, 4);
  sound(c, TRI);
  // Gaps the same: the first gets the extra node. A mesh size of 0.8 puts every half side in four. Joints at 2/3 and 4/3 leave this half
  // of the base in three equal gaps, so its one extra node halves the first; the other half has gaps of 0.5, 0.5 and 1, and its goes in the last
  const d = meshOutline(TRI, 0.8, [[2 / 3, 0], [4 / 3, 0], [2.5, 0], [3, 0]], 0.15);
  assert.equal(d.quads.length, 3 * 16); nodeAt(d, [1 / 3, 0]); nodeAt(d, [3.5, 0]); sound(d, TRI);
  assert.ok(!d.at.some((p) => dist(p, [1, 0]) < 1e-9 || dist(p, [5 / 3, 0]) < 1e-9), 'the second and third gaps are left whole');
});

test('any outline without a dent is cut the same way: a square into four, a five-sided gable into five', () => {
  const square: P[] = [[0, 0], [2, 0], [2, 2], [0, 2]], house: P[] = [[-2, 0], [2, 0], [2, 1.5], [0, 3], [-2, 1.5]];
  const a = meshOutline(square, 10, [], 0.15), b = meshOutline(house, 0.75, [[-0.9, 0]], 0.15);
  assert.equal(a.quads.length, 4); assert.equal(a.at.length, 9); sound(a, square); nodeAt(a, [1, 1]);
  sound(b, house); assert.equal(b.quads.length % 5, 0); assert.equal(b.on[0], nodeAt(b, [-0.9, 0]));
  // the middle is the centre of area, not the average of the corners: a wall with one sloping end (6 m² of rectangle and 1 m² of triangle)
  const lopsided: P[] = [[0, 0], [4, 0], [3, 2], [0, 2]], l = meshOutline(lopsided, 10, [], 0.15);
  sound(l, lopsided); nodeAt(l, [(6 * 1.5 + 1 * (3 + 1 / 3)) / 7, (6 * 1 + 1 * (2 / 3)) / 7]);
});

test('an outline with a dent, or given clockwise, or with fewer than three corners, is not taken', () => {
  const dented: P[] = [[0, 0], [4, 0], [4, 3], [2, 1], [0, 3]];
  assert.equal(isConvex(TRI), true); assert.equal(isConvex(dented), false); assert.equal(isConvex([...TRI].reverse()), false); assert.equal(isConvex([[0, 0], [1, 0]]), false); assert.equal(isConvex([]), false);
  assert.equal(isConvex([[0, 0], [2, 0], [4, 0], [0, 3]]), false, 'a corner in the middle of a straight side is no corner');
  assert.throws(() => meshOutline(dented, 1, [], 0.15), /dent|anticlockwise/);
  assert.throws(() => meshOutline([...TRI].reverse(), 1, [], 0.15), RangeError);
  for (const size of [0, -1, NaN]) assert.throws(() => meshOutline(TRI, size, [], 0.15), /mesh size/, `a mesh size of ${size}`);
});

test('an outline is tidied first: points given twice and corners in a straight line go, and it is turned to run anticlockwise', () => {
  const messy = [[0, 3], [0, 3], [2, 1.5], [4, 0], [2, 0], [0, 0], [0, 1]], tidy = tidyOutline(messy);
  assert.equal(tidy.length, 3); assert.equal(isConvex(tidy), true);
  for (const p of TRI) assert.ok(tidy.some((q) => dist(q, p) < 1e-12), `corner ${p} kept`);
  assert.deepEqual(tidyOutline(TRI), TRI, 'a tidy one is left as it is');
  assert.equal(isConvex(tidyOutline([[0, 0], [4, 0], [4, 3], [2, 1], [0, 3]])), false, 'tidying does not take out a dent');
});

test('the same outline and joints always give the same nodes in the same order', () => {
  const j: P[] = [[1.3, 0], [0, 2.2], [2.4, 0.7]];
  assert.deepEqual(meshOutline(TRI, 0.75, j, 0.15), meshOutline(TRI.map((p) => [...p] as P), 0.75, j.map((p) => [...p] as P), 0.15));
});

// Nodes of an earlier cutting that have since been joined to something (lab/fromLab.ts joins every node that lies on a fixing) are
// given after the fixings' own joints, with a closer reach: each is to stay where it is
test('a node joined afterwards keeps its place unless another place is within its own, closer, reach; it never takes a fixing\'s joint off its place', () => {
  const place = (c: Cut, j: number) => c.at[c.on[j]].map((v) => +v.toFixed(9));
  // 100 mm past a fixing's joint, with a reach of 50 mm: a node of its own
  let c = meshOutline(TRI, 10, [[0.9, 0], [1, 0]], 0.15, { from: 1, w: 0.05 });
  assert.deepEqual([place(c, 0), place(c, 1)], [[0.9, 0], [1, 0]]); sound(c, TRI);
  // 100 mm before one: the fixing's joint stays at its place, and does not go to the node made for the other
  c = meshOutline(TRI, 10, [[1, 0], [0.9, 0]], 0.15, { from: 1, w: 0.05 });
  assert.deepEqual([place(c, 0), place(c, 1)], [[1, 0], [0.9, 0]]);
  // within its reach of a place already kept, before it or after: it shares that place
  c = meshOutline(TRI, 10, [[1, 0], [0.97, 0], [1.04, 0]], 0.15, { from: 1, w: 0.05 });
  assert.deepEqual([place(c, 0), place(c, 1), place(c, 2)], [[1, 0], [1, 0], [1, 0]]); assert.equal(new Set(c.on).size, 1);
  // two of them close together share the first one's place; three spread out each have their own, in order along the side
  c = meshOutline(TRI, 10, [[1, 0], [1.03, 0]], 0.15, { from: 0, w: 0.05 });
  assert.deepEqual([place(c, 0), place(c, 1)], [[1, 0], [1, 0]]);
  c = meshOutline(TRI, 10, [[1.5, 0], [0.5, 0], [1, 0]], 0.15, { from: 0, w: 0.05 });
  assert.deepEqual([place(c, 0), place(c, 1), place(c, 2)], [[1.5, 0], [0.5, 0], [1, 0]]); sound(c, TRI);
  // its reach is never more than a fixing's joint has: the smaller of the two
  c = meshOutline(TRI, 10, [[0.9, 0], [1, 0]], 0.05, { from: 1, w: 0.2 });
  assert.deepEqual([place(c, 0), place(c, 1)], [[0.9, 0], [1, 0]]);
  // and the closer reach holds at a corner and at the middle of a side too
  c = meshOutline(TRI, 10, [[0.1, 0], [2.1, 0]], 0.15, { from: 0, w: 0.05 });
  assert.deepEqual([place(c, 0), place(c, 1)], [[0.1, 0], [2.1, 0]]);
  c = meshOutline(TRI, 10, [[0.1, 0], [2.1, 0]], 0.15);
  assert.deepEqual([place(c, 0), place(c, 1)], [[0, 0], [2, 0]], 'as joints of fixings they go to the corner and the middle');
  // the first of them is the one numbered `from`: the one before it has the wider reach
  c = meshOutline(TRI, 10, [[0.9, 0], [1, 0], [1.1, 0]], 0.15, { from: 2, w: 0.05 });
  assert.deepEqual([place(c, 0), place(c, 1), place(c, 2)], [[0.9, 0], [0.9, 0], [1.1, 0]]);
});
