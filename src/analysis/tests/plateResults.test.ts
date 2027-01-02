// What is inside a plate away from its middle, and the stress at a node (results.ts: plateAt, stressAtNode, principal).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLATE_BENCHMARKS, PLATE_STEEL, mesh } from '../benchmarks/plates.ts';
import { AnalysisError, type Model } from '../model.ts';
import { plateAt, principal, stressAtNode } from '../results.ts';
import { solve } from '../solve.ts';

const bench = (id: string) => PLATE_BENCHMARKS.find((b) => b.id === id)!;
const G = 1 / Math.sqrt(3), PLACES: [number, number][] = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0.3, -0.7], [-G, -G], [G, G], [1, 0]];
const near = (got: number, want: number, tol: number, what: string, scale = Math.abs(want)) => assert.ok(Math.abs(got - want) <= tol * scale, `${what}: got ${got}, expected ${want}`);

test('under constant strain, bending or shear, a plate of any shape has the same forces at every point of it', () => {
  for (const [id, key] of [['P01', 'N'], ['P02', 'M'], ['P18', 'Q']] as const) {
    const r = solve(bench(id).model).cases.load;
    for (const [plate, p] of Object.entries(r.plates)) {
      const size = Math.hypot(...p[key]); assert.ok(size > 0);
      for (const [xi, eta] of PLACES) { const here = plateAt(p, xi, eta); for (const what of ['N', 'M', 'Q'] as const) here[what].forEach((v, k) => near(v, p[what][k], 1e-9, `${id} plate ${plate} ${what}[${k}] at (${xi}, ${eta})`, size * (what === key ? 1 : key === 'Q' ? 1 : 1e3))); }
    }
  }
});

test('the four integration points of a plate are given in the order of its corners, and its middle is their mean for a rectangle', () => {
  const r = solve(bench('P06').model).cases.load, p = r.plates['4_0'];
  assert.equal(p.at.length, 4);
  for (const what of ['N', 'M', 'Q'] as const) p[what].forEach((v, k) => near(p.at.reduce((t, a) => t + a[what][k], 0) / 4, v, 1e-9, `${what}[${k}]`, Math.hypot(...p.N)));
  [[-G, -G], [G, -G], [G, G], [-G, G]].forEach(([xi, eta], q) => plateAt(p, xi, eta).N.forEach((v, k) => near(v, p.at[q].N[k], 1e-12, `point ${q}`, Math.hypot(...p.N))));
});

test('a deep strip bent in its own plane: within its one plate the stress runs from 6M/h² pulling at one edge to 6M/h² pushing at the other', () => {
  // P05: 10 m long, 1 m deep, 0.1 m thick, a couple of 50 kN m at its end, bottom pulled. N is force per metre of depth-wise width: stress times thickness
  const r = solve(bench('P05').model).cases.load, edge = 6 * 5e4 / (1 * 1) / 0.1 * 0.1;       // 6M/(t h²) is the stress; times t
  for (const plate of ['2_0', '5_0', '8_0']) for (const xi of [-1, 0, 0.6]) {
    near(plateAt(r.plates[plate], xi, -1).N[0], edge, 5e-4, `${plate}: bottom edge`); near(plateAt(r.plates[plate], xi, 1).N[0], -edge, 5e-4, `${plate}: top edge`);
    near(plateAt(r.plates[plate], xi, 0.5).N[0], -edge / 2, 5e-4, `${plate}: half way up to the top`);
    assert.ok(Math.abs(plateAt(r.plates[plate], xi, 0).N[0]) < 1e-6 * edge, 'nothing at mid-depth');
  }
});

test('the same strip stood on end, so that its depth runs along the plates\' other direction: the same stresses, and none at the very middle', () => {
  // 1 m deep along X, 10 m long along Y, one plate across the depth: held at the bottom end, a couple of 50 kN m at the top
  const L = 10, h = 1, n = 10, Mo = 5e4, { nodes, plates } = mesh(h, L, 1, n, PLATE_STEEL, 0.1);
  const model: Model = { nodes, members: [], plates, supports: [...nodes.map((p) => ({ node: p.id, fix: ['uz', 'rx', 'ry'] as ('uz' | 'rx' | 'ry')[] })), { node: '0_0', fix: ['ux', 'uy'] }, { node: '1_0', fix: ['uy'] }],
    cases: [{ id: 'load', nodeLoads: [{ node: `0_${n}`, force: [0, Mo / h, 0] }, { node: `1_${n}`, force: [0, -Mo / h, 0] }] }] };
  const r = solve(model).cases.load, edge = 6 * Mo / (h * h);           // N along the strip at its edges: 6M/(t h²) times t
  for (const plate of ['0_2', '0_5', '0_8']) {
    const p = r.plates[plate], along = Math.abs(p.axes[0][0]) > 0.5 ? 1 : 0;       // which of the plate's own directions runs along the strip (Y)
    assert.equal(along, 1, 'the plate\'s own x is across the strip');
    near(plateAt(p, -1, 0.3).N[1], edge, 5e-4, `${plate}: the edge at x = 0 is pulled`); near(plateAt(p, 1, -0.4).N[1], -edge, 5e-4, `${plate}: the edge at x = 1 is pushed`); near(plateAt(p, 0.5, 0).N[1], -edge / 2, 5e-4, `${plate}: half way`);
    assert.ok(Math.abs(p.N[1]) < 1e-6 * edge && Math.abs(plateAt(p, 0, 0.9).N[1]) < 1e-6 * edge, `nothing at mid-depth: ${p.N[1]}`);
    near(p.at[0].N[1], edge / Math.sqrt(3), 5e-4, 'at the integration point nearest the first corner');
  }
});

test('stress at a node is the mean of what the plates that meet there have at that corner, on the face asked for', () => {
  // P02: four odd-shaped plates under constant bending and twist, all in the X-Y plane with z up: on the top face the stress is 6M/t²
  const b = bench('P02'), r = solve(b.model).cases.load, t = 0.02, p = r.plates['0_0'];
  // its moments in the model's axes (its own x is along X here only if its first side is: turn them to be sure)
  const [c, s] = [p.axes[0][0], p.axes[0][1]], Mx = c * c * p.M[0] + s * s * p.M[1] - 2 * s * c * p.M[2], My = s * s * p.M[0] + c * c * p.M[1] + 2 * s * c * p.M[2], Mxy = s * c * (p.M[0] - p.M[1]) + (c * c - s * s) * p.M[2];
  const top = stressAtNode(b.model, r, '1_1', 'top'), bottom = stressAtNode(b.model, r, '1_1', 'bottom'), middle = stressAtNode(b.model, r, '1_1');
  const size = 6 * Math.hypot(Mx, My, Mxy) / t ** 2;
  near(top[0][0], 6 * Mx / t ** 2, 1e-9, 'σxx on top', size); near(top[1][1], 6 * My / t ** 2, 1e-9, 'σyy on top', size); near(top[0][1], 6 * Mxy / t ** 2, 1e-9, 'τxy on top', size); near(top[1][0], top[0][1], 1e-12, 'symmetric', size);
  for (const k of [0, 1, 2]) { assert.ok(Math.abs(top[k][2]) < 1e-9 * size && Math.abs(top[2][k]) < 1e-9 * size, 'nothing through the thickness'); for (const j of [0, 1, 2]) { near(bottom[k][j], -top[k][j], 1e-9, 'the bottom face has the opposite', size); assert.ok(Math.abs(middle[k][j]) < 1e-9 * size, 'and the middle none'); } }
  // P01: the same patch stretched and sheared in its plane: the same on every face, N/t
  const b1 = bench('P01'), r1 = solve(b1.model).cases.load, q = r1.plates['1_0'], [c1, s1] = [q.axes[0][0], q.axes[0][1]];
  const Nx = c1 * c1 * q.N[0] + s1 * s1 * q.N[1] - 2 * s1 * c1 * q.N[2];
  for (const face of ['top', 'middle', 'bottom'] as const) near(stressAtNode(b1.model, r1, '1_1', face)[0][0], Nx / t, 1e-9, `σxx, ${face}`);
});

test('a cantilever strip with a load at its end: the stress on its top face at each node along it is the beam\'s, 6P(L - x)/bt²', () => {
  // P04: 2.4 m long, 0.5 m wide, 50 mm thick, 16 plates, 400 N at the end pushing down (-Z): the top face is pulled
  const b = bench('P04'), r = solve(b.model).cases.load, L = 2.4, stress = (x: number) => 6 * 400 * (L - x) / (0.5 * 0.05 ** 2);
  for (const i of [1, 2, 5, 8, 12, 15]) for (const j of [0, 1]) near(stressAtNode(b.model, r, `${i}_${j}`, 'top')[0][0], stress(i * L / 16), 1e-2, `node ${i}_${j}`);
  // at the root there is only the first plate to go by, and it has one moment along its length: that at its middle. The root comes out one thirty-second low
  const root = stressAtNode(b.model, r, '0_0', 'top')[0][0];
  assert.ok(root < stress(0) && root > 0.96 * stress(0) && Math.abs(root / stress(L / 32) - 1) < 1e-2, `root: ${root} against ${stress(0)}`);
  near(stressAtNode(b.model, r, '8_0', 'bottom')[0][0], -stress(L / 2), 1e-2, 'the bottom face is pushed');
});

test('principal stresses: the three stresses along the directions that carry no shear, largest first', () => {
  const close3 = (got: number[], want: number[]) => got.forEach((v, k) => assert.ok(Math.abs(v - want[k]) < 1e-9, `${got} against ${want}`));
  close3(principal([[5, 0, 0], [0, -2, 0], [0, 0, 1]]), [5, 1, -2]);
  close3(principal([[2, 1, 0], [1, 2, 0], [0, 0, 0]]), [3, 1, 0]);
  close3(principal([[0, 0, 0], [0, 0, 0], [0, 0, 0]]), [0, 0, 0]);
  close3(principal([[1, 0, 2], [0, 1, 0], [2, 0, 3]]), [2 + Math.sqrt(5), 1, 2 - Math.sqrt(5)]);      // two of its directions already carry no shear between them, and the same stress
  close3(principal([[1, 2, 3], [2, 4, 5], [3, 5, 6]]), [11.344814282762, 0.170915188827, -0.515729471589]);       // a full one, from numpy.linalg.eigvalsh
  // pure shear of 4 in a plane tilted any way: +4, 0, -4
  const a = [Math.cos(0.7), 0, Math.sin(0.7)], bb = [0, 1, 0], tau = [0, 1, 2].map((i) => [0, 1, 2].map((j) => 4 * (a[i] * bb[j] + bb[i] * a[j])));
  close3(principal(tau), [4, 0, -4]);
  close3(principal([[7e8, 0, 0], [0, 7e8, 0], [0, 0, 7e8]]).map((v) => v / 7e8), [1, 1, 1]);
});

test('stress at a node is refused in plain words where it would mean nothing', () => {
  // two plates meeting at a right angle along a fold
  const flat = mesh(1, 1, 1, 1, PLATE_STEEL, 0.02), up = mesh(1, 1, 1, 1, PLATE_STEEL, 0.02, [0, 0, 0], [1, 0, 0], [0, 0, 1]);
  const fold: Model = { nodes: [...flat.nodes, { id: 'a', at: [0, 0, 1] }, { id: 'b', at: [1, 0, 1] }], members: [], plates: [{ ...flat.plates[0], id: 'floor' }, { ...up.plates[0], id: 'wall', nodes: ['0_0', '1_0', 'b', 'a'] }],
    supports: [{ node: '0_1', fix: 'fixed' }, { node: '1_1', fix: 'fixed' }], cases: [{ id: 'c', nodeLoads: [{ node: 'a', force: [0, 300, -500] }] }] };
  const r = solve(fold).cases.c, says = (run: () => unknown, words: RegExp) => assert.throws(run, (e: unknown) => e instanceof AnalysisError && words.test(e.message), String(words));
  says(() => stressAtNode(fold, r, '0_0', 'top'), /plates that meet at node 0_0 do not lie in one plane: name the ones to take/);
  assert.doesNotThrow(() => stressAtNode(fold, r, '0_0', 'top', ['floor'])); assert.doesNotThrow(() => stressAtNode(fold, r, 'a', 'top'));
  says(() => stressAtNode(fold, r, '0_0', 'top', ['wall', 'nope']), /plate nope/);
  says(() => stressAtNode(fold, r, 'a', 'top', ['floor']), /plate floor does not have node a/);
  says(() => stressAtNode(fold, r, 'zz'), /no plate at node zz/);
  // layers have a stress each, not one: and a cored plate is not solid
  const layered: Model = { ...fold, plates: [{ ...flat.plates[0], id: 'floor', layers: [{ thickness: 0.02, E1: 1e10, E2: 1e9, G12: 1e9, G13: 1e9, G23: 1e8 }] }] };
  says(() => stressAtNode(layered, solve({ ...layered, nodes: flat.nodes, cases: [{ id: 'c', nodeLoads: [{ node: '0_0', force: [0, 0, -5] }] }] }).cases.c, '0_0'), /built in layers/);
  const cored: Model = { ...fold, nodes: flat.nodes, plates: [{ ...flat.plates[0], id: 'floor', bendingThickness: 0.03 }], cases: [{ id: 'c', nodeLoads: [{ node: '0_0', force: [0, 0, -5] }] }] };
  says(() => stressAtNode(cored, solve(cored).cases.c, '0_0'), /bends as a thicker one/);
  // where two plates at a node face opposite ways, "top" is the first one's
  const twoWays: Model = { ...bench('P02').model, plates: bench('P02').model.plates!.map((p, k) => (k === 1 ? { ...p, nodes: [p.nodes[0], p.nodes[3], p.nodes[2], p.nodes[1]] as typeof p.nodes } : p)) };
  const a = stressAtNode(bench('P02').model, solve(bench('P02').model).cases.load, '1_1', 'top'), b = stressAtNode(twoWays, solve(twoWays).cases.load, '1_1', 'top');
  for (const i of [0, 1]) for (const j of [0, 1]) near(b[i][j], a[i][j], 1e-9, 'a plate turned over gives the same', Math.abs(a[0][0]));
});
