// How the solver behaves beyond the textbook answers: what it refuses, what it reports, and that an answer does not depend on
// how the model happens to be drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solve, ENGINE } from '../solve.ts';
import { stationAt } from '../results.ts';
import { AnalysisError, type MemberDef, type Model, type NodeDef, type SupportDef, type Vec3 } from '../model.ts';
import { BENCHMARKS, I200, STEEL, TUBE } from '../benchmarks/catalog.ts';

const n = (id: string, x: number, y: number, z = 0): NodeDef => ({ id, at: [x, y, z] });
const bar = (id: string, from: string, to: string, more: Partial<MemberDef> = {}): MemberDef => ({ id, from, to, material: STEEL, section: I200, ...more });
const flat = (...ids: string[]): SupportDef[] => ids.map((node) => ({ node, fix: ['uz', 'rx', 'ry'] }));
const refuses = (model: Model, code: string) => { try { solve(model); } catch (e) { assert.ok(e instanceof AnalysisError, String(e)); assert.equal(e.code, code, e.message); return e; } assert.fail(`solved a model it should refuse as ${code}`); };
const close = (a: number, b: number, rel = 1e-9) => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1e-300), `${a} against ${b}`);
const benchmark = (id: string) => BENCHMARKS.find((b) => b.id === id)!.model;

test('a structure with no supports is refused', () => {
  refuses({ nodes: [n('A', 0, 0), n('B', 3, 0)], members: [bar('AB', 'A', 'B')], supports: [], cases: [{ id: 'load', nodeLoads: [{ node: 'B', force: [0, -1e3, 0] }] }] }, 'no-supports');
});

test('a beam that can swing about its one support is refused, and the error says where', () => {
  const e = refuses({ nodes: [n('A', 0, 0), n('B', 3, 0)], members: [bar('AB', 'A', 'B')], supports: [{ node: 'A', fix: 'pinned' }], cases: [{ id: 'load', nodeLoads: [{ node: 'B', force: [0, -1e3, 0] }] }] }, 'mechanism');
  assert.ok(e.node === 'A' || e.node === 'B', `names node ${e.node}`); assert.ok(e.dof, 'names a direction');
});

test('a post on a pin that nothing braces is refused', () => {
  refuses({ nodes: [n('A', 0, 0), n('B', 0, 3)], members: [bar('AB', 'A', 'B')], supports: [{ node: 'A', fix: 'pinned' }], cases: [{ id: 'load', nodeLoads: [{ node: 'B', force: [1e3, 0, 0] }] }] }, 'mechanism');
});

test('a moment put on a joint that only truss bars meet at is refused', () => {
  const m = structuredClone(benchmark('B22')); m.cases[0].nodeLoads = [{ node: 'T', moment: [0, 0, 500] }];
  assert.equal(refuses(m, 'mechanism').node, 'T');
});

test('mistakes in the model are refused in plain words', () => {
  const ok = (): Model => ({ nodes: [n('A', 0, 0), n('B', 3, 0)], members: [bar('AB', 'A', 'B')], supports: [{ node: 'A', fix: 'fixed' }], cases: [{ id: 'load', nodeLoads: [{ node: 'B', force: [0, -1e3, 0] }] }] });
  solve(ok());
  let m = ok(); m.members[0].to = 'Z'; assert.match(refuses(m, 'bad-model').message, /Z/);
  m = ok(); m.nodes[1].at = [0, 0, 0]; refuses(m, 'bad-model');
  m = ok(); m.members[0].material = { ...STEEL, E: 0 }; refuses(m, 'bad-model');
  m = ok(); m.nodes.push(n('A', 1, 1)); refuses(m, 'bad-model');
  m = ok(); m.cases[0].pointLoads = [{ member: 'AB', a: 3.5, force: [0, -1, 0] }]; refuses(m, 'bad-model');
  m = ok(); m.cases[0].lineLoads = [{ member: 'nope', w1: [0, -1, 0] }]; refuses(m, 'bad-model');
  m = ok(); m.supports.push({ node: 'Q', fix: 'pinned' }); refuses(m, 'bad-model');
  m = ok(); m.members[0].release = { from: ['rz'], to: ['rz', 'uy'] }; refuses(m, 'bad-model');      // nothing left to hold the member sideways
  m = ok(); m.cases.push({ id: 'load' }); refuses(m, 'bad-model');
  m = ok(); m.nodes[1].at = [3, NaN, 0]; refuses(m, 'bad-model');
});

test('directions nothing is stiff in are left out and listed', () => {
  const s = solve(benchmark('B22'));
  const rot = s.inactive.filter((d) => d.node === 'T').map((d) => d.dof).sort();
  assert.deepEqual(rot, ['rx', 'ry', 'rz']);
  assert.deepEqual(s.cases.load.u.T.slice(3), [0, 0, 0]);
});

test('cutting a member into pieces does not change the answer', () => {
  const L = 5, w = 8e3, whole = solve(benchmark('B09'));
  const cuts = [0, 1.1, 2.6, 4.2, L], nodes = cuts.map((x, i) => n('N' + i, x, 0)), at = (x: number): Vec3 => [0, -w * x / L, 0];
  const members = cuts.slice(1).map((_, i) => bar('M' + i, 'N' + i, 'N' + (i + 1)));
  const pieces = solve({ nodes, members, supports: [{ node: 'N0', fix: ['ux', 'uy'] }, { node: 'N4', fix: ['uy'] }, ...flat(...nodes.map((k) => k.id))],
    cases: [{ id: 'load', lineLoads: members.map((m, i) => ({ member: m.id, w1: at(cuts[i]), w2: at(cuts[i + 1]) })) }] });
  close(stationAt(pieces.cases.load, 'M1', 2.5 - 1.1).u[1], stationAt(whole.cases.load, 'AB', 2.5).u[1]);
  close(stationAt(pieces.cases.load, 'M2', 3.0 - 2.6).Mz, stationAt(whole.cases.load, 'AB', 3.0).Mz);
  close(pieces.cases.load.reactions.N4[1], whole.cases.load.reactions.B[1]);
  close(pieces.cases.load.u.N2[1], stationAt(whole.cases.load, 'AB', 2.6).u[1]);
});

test('a load over part of a member equals the same load on a member cut there', () => {
  const L = 6, a = 1.5, b = 4.0, w1: Vec3 = [0, -3e3, 0], w2: Vec3 = [0, -7e3, 0];
  const one = solve({ nodes: [n('A', 0, 0), n('B', L, 0)], members: [bar('AB', 'A', 'B')], supports: [{ node: 'A', fix: 'fixed' }, { node: 'B', fix: ['uy'] }, ...flat('B')],
    cases: [{ id: 'load', lineLoads: [{ member: 'AB', a, b, w1, w2 }] }] });
  const cut = solve({ nodes: [n('A', 0, 0), n('P', a, 0), n('Q', b, 0), n('B', L, 0)], members: [bar('AP', 'A', 'P'), bar('PQ', 'P', 'Q'), bar('QB', 'Q', 'B')],
    supports: [{ node: 'A', fix: 'fixed' }, { node: 'B', fix: ['uy'] }, ...flat('P', 'Q', 'B')], cases: [{ id: 'load', lineLoads: [{ member: 'PQ', w1, w2 }] }] });
  close(one.cases.load.reactions.B[1], cut.cases.load.reactions.B[1]);
  close(one.cases.load.reactions.A[5], cut.cases.load.reactions.A[5]);
  close(stationAt(one.cases.load, 'AB', a).u[1], cut.cases.load.u.P[1]);
  close(stationAt(one.cases.load, 'AB', b).u[1], cut.cases.load.u.Q[1]);
  close(stationAt(one.cases.load, 'AB', 2.75).Mz, stationAt(cut.cases.load, 'PQ', 2.75 - a).Mz);
});

test('turning the whole structure in space turns the answer with it', () => {
  const base = benchmark('B27'), flatAnswer = solve(base).cases.load;
  // a turn of 0.83 rad about the axis (2, -1, 3), as a matrix
  const ax = [2, -1, 3].map((v) => v / Math.hypot(2, -1, 3)), c = Math.cos(0.83), s = Math.sin(0.83), t = 1 - c, [x, y, z] = ax;
  const Rm = [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
  const turn = (v: Vec3): Vec3 => [0, 1, 2].map((i) => Rm[i][0] * v[0] + Rm[i][1] * v[1] + Rm[i][2] * v[2]) as Vec3;
  const turned: Model = { ...base, nodes: base.nodes.map((k) => ({ ...k, at: turn(k.at) })), cases: [{ id: 'load', nodeLoads: base.cases[0].nodeLoads!.map((l) => ({ ...l, force: turn(l.force!) })) }] };
  const got = solve(turned).cases.load;
  for (const id of ['B', 'C']) {
    const want = [...turn(flatAnswer.u[id].slice(0, 3) as Vec3), ...turn(flatAnswer.u[id].slice(3) as Vec3)];
    for (let i = 0; i < 6; i++) assert.ok(Math.abs(got.u[id][i] - want[i]) < 1e-9 * Math.abs(flatAnswer.u.C[1]), `${id} ${i}: ${got.u[id][i]} against ${want[i]}`);
  }
  close(Math.abs(stationAt(got, 'AB', 1).T), Math.abs(stationAt(flatAnswer, 'AB', 1).T));
});

test('a load given along the member and the same load given in global axes agree', () => {
  const Lh = 3, Lv = 4, L = 5, frame = (axes: 'local' | 'global', w: Vec3, f: Vec3): Model => ({ nodes: [n('A', 0, 0), n('B', Lh, Lv)], members: [{ id: 'AB', from: 'A', to: 'B', material: STEEL, section: TUBE }],
    supports: [{ node: 'A', fix: 'fixed' }], cases: [{ id: 'load', lineLoads: [{ member: 'AB', w1: w, axes }], pointLoads: [{ member: 'AB', a: 2, force: f, axes }] }] });
  // local x = (0.6, 0.8, 0), local y = z × x with z = x × Y = (0, 0, 0.6)/0.6 = Z, so y = (-0.8, 0.6, 0)
  const g = solve(frame('global', [0, -1000, 0], [500, 0, 300])).cases.load, l = solve(frame('local', [-800, -600, 0], [300, -400, 300])).cases.load;
  for (let i = 0; i < 6; i++) close(g.u.B[i], l.u.B[i], 1e-9);
  close(g.reactions.A[1], 1000 * L); close(g.reactions.A[0], -500); close(g.reactions.A[2], -300);
});

test('stations run from end to end, include where loads sit, and match a direct reading', () => {
  const s = solve(benchmark('B06')).cases.load, st = s.members.AB.stations;
  assert.equal(st[0].x, 0); close(st[st.length - 1].x, 3.9);
  assert.ok(st.some((k) => Math.abs(k.x - 1.3) < 1e-12), 'a station at the load');
  assert.ok(st.length >= 11);
  for (const k of st) close(k.Mz, stationAt(s, 'AB', k.x).Mz, 1e-12);
  const more = solve(benchmark('B06'), { stations: 41 }).cases.load.members.AB.stations; assert.ok(more.length >= 41);
  const mid = solve(benchmark('B03')).cases.load.members.AB.stations;      // here the load sits exactly on one of the even places
  for (let i = 1; i < mid.length; i++) assert.ok(mid[i].x > mid[i - 1].x, `station ${i} is at ${mid[i].x}, after ${mid[i - 1].x}`);
});

test('a solve says which engine made it and how well conditioned it was', () => {
  const s = solve(benchmark('B01'));
  assert.equal(s.engine, ENGINE); assert.match(ENGINE, /^analysis \d+\.\d+\.\d+$/);
  assert.ok(s.stats.pivotRatio > 0 && s.stats.pivotRatio <= 1);
  assert.equal(s.stats.nodes, 2); assert.equal(s.stats.members, 1); assert.equal(s.stats.dofs, 12);
});

test('several load cases are solved together and add up', () => {
  const m = structuredClone(benchmark('B04')); m.cases = [{ id: 'spread', lineLoads: [{ member: 'AB', w1: [0, -7.2e3, 0] }] }, { id: 'point', pointLoads: [{ member: 'AB', a: 2, force: [0, -5e3, 0] }] },
    { id: 'both', lineLoads: [{ member: 'AB', w1: [0, -7.2e3, 0] }], pointLoads: [{ member: 'AB', a: 2, force: [0, -5e3, 0] }] }];
  const s = solve(m), mid = (c: string) => stationAt(s.cases[c], 'AB', 3.05).u[1];
  close(mid('spread') + mid('point'), mid('both'));
  close(s.cases.spread.reactions.A[1] + s.cases.point.reactions.A[1], s.cases.both.reactions.A[1]);
});

test('a direction that is both held and on a spring is refused', () => {
  refuses({ nodes: [n('A', 0, 0), n('B', 3, 0)], members: [bar('AB', 'A', 'B')], supports: [{ node: 'A', fix: 'fixed' }, { node: 'B', fix: ['uy'], spring: { uy: 1e5 } }], cases: [{ id: 'load', nodeLoads: [{ node: 'B', force: [0, -1e3, 0] }] }] }, 'bad-model');
});

test('a structure that is only just held gets a warning with its answer', () => {
  const post = (k: number): Model => ({ nodes: [n('A', 0, 0), n('B', 0, 3)], members: [bar('AB', 'A', 'B')], supports: [{ node: 'A', fix: 'pinned' }, { node: 'A', fix: ['ry'], spring: { rx: k, rz: k } }], cases: [{ id: 'load', nodeLoads: [{ node: 'B', force: [0, -1e3, 0] }] }] });
  assert.ok(solve(post(5e-4)).warnings.some((w) => /close to being free to move/.test(w)), 'a warning for a spring a ten-thousand-millionth as stiff as the post');
  assert.equal(solve(post(5e5)).warnings.length, 0, 'none for a proper spring');
});

test('nodes are renumbered so that the matrix stays narrow however the model is listed', () => {
  // a ladder of 60 rungs whose nodes are listed in a jumbled order
  const rungs = 60, ids: string[] = [], nodes: NodeDef[] = [], members: MemberDef[] = [];
  for (let i = 0; i <= rungs; i++) for (const side of ['L', 'R']) { ids.push(side + i); }
  const jumbled = ids.map((id, i) => ({ id, key: (i * 7919) % 127 })).sort((a, b) => a.key - b.key).map((k) => k.id);
  for (const id of jumbled) nodes.push(n(id, id[0] === 'L' ? 0 : 1, Number(id.slice(1)) * 0.5));
  for (let i = 0; i <= rungs; i++) { members.push(bar('rung' + i, 'L' + i, 'R' + i)); if (i) { members.push(bar('l' + i, 'L' + (i - 1), 'L' + i)); members.push(bar('r' + i, 'R' + (i - 1), 'R' + i)); } }
  const s = solve({ nodes, members, supports: [{ node: 'L0', fix: 'fixed' }, { node: 'R0', fix: 'fixed' }], cases: [{ id: 'load', nodeLoads: [{ node: 'L' + rungs, force: [1e3, 0, 0] }] }] });
  assert.equal(s.stats.free, 6 * 2 * rungs);
  assert.ok(s.stats.stored < 30 * s.stats.free, `${s.stats.stored} numbers kept for ${s.stats.free} unknowns`);
  assert.ok(s.cases.load.balance.relative < 1e-9);
});

test('a flat truss with nothing holding it out of its plane: that direction is left out, with a warning, and the answer stands', () => {
  const held = solve(benchmark('B22')), m = structuredClone(benchmark('B22')); m.supports = m.supports.filter((k) => k.node !== 'T');
  const s = solve(m);
  assert.ok(s.inactive.some((d) => d.node === 'T' && d.dof === 'uz'));
  assert.ok(s.warnings.some((w) => /T/.test(w) && /uz/.test(w)), s.warnings.join(' | '));
  close(s.cases.load.u.T[1], held.cases.load.u.T[1]);
  assert.equal(held.warnings.length, 0);
});

test('the same truss tilted in space, with nothing holding it out of its plane, is refused', () => {
  const m = structuredClone(benchmark('B22')); m.supports = m.supports.filter((k) => k.node !== 'T');
  const c = Math.cos(0.4), s = Math.sin(0.4);
  for (const k of m.nodes) k.at = [k.at[0], k.at[1] * c, k.at[1] * s];       // leaned back about the X axis
  m.cases[0].nodeLoads = [{ node: 'T', force: [0, -40e3 * c, -40e3 * s] }];
  assert.equal(refuses(m, 'mechanism').node, 'T');
});
