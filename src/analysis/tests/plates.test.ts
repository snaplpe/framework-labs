// The plate element against its benchmarks, and the things any finite element has to get right.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRAINED, PLATE_BENCHMARKS, PLATE_STEEL, mesh, restingPlate } from '../benchmarks/plates.ts';
import { laminate, type Layer } from '../laminate.ts';
import { plateGeometry, plateLoad, plateStiffness, solidMake } from '../plate.ts';
import { solve } from '../solve.ts';
import { AnalysisError, type Model, type PlateDef, type Vec3 } from '../model.ts';

for (const b of PLATE_BENCHMARKS) {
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

// an odd-shaped plate somewhere in space, facing nowhere in particular
const ODD: Vec3[] = [[0.3, 1.1, -0.4], [1.5, 1.6, 0.1], [1.9, 2.9, 0.75], [0.1, 2.5, 0.25]];
test('a plate that moves or turns as a whole feels nothing: six ways of moving cost no force', () => {
  // make the four corners lie in one plane: the fourth is put in the plane of the first three
  const [a, b, c] = ODD, e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], d: Vec3 = [a[0] - 0.2 * e1[0] + 0.9 * e2[0], a[1] - 0.2 * e1[1] + 0.9 * e2[1], a[2] - 0.2 * e1[2] + 0.9 * e2[2]];
  const corners = [a, b, c, d], geom = plateGeometry(corners), K = plateStiffness(geom, solidMake(PLATE_STEEL.E, 0.3, PLATE_STEEL.G, 0.03));
  // rigid movements written in the plate's own axes: three shifts, three turns about its first corner
  const [X, Y, Z] = geom.axes, local = corners.map((p) => { const r = [p[0] - a[0], p[1] - a[1], p[2] - a[2]]; return [r[0] * X[0] + r[1] * X[1] + r[2] * X[2], r[0] * Y[0] + r[1] * Y[1] + r[2] * Y[2], 0]; });
  let stiffest = 0; for (let i = 0; i < 24; i++) stiffest = Math.max(stiffest, K[i * 25]);
  for (let mode = 0; mode < 6; mode++) {
    const v = new Float64Array(24);
    local.forEach((r, n) => { if (mode < 3) v[6 * n + mode] = 1; else { const w = [0, 0, 0]; w[mode - 3] = 1; v[6 * n] = w[1] * r[2] - w[2] * r[1]; v[6 * n + 1] = w[2] * r[0] - w[0] * r[2]; v[6 * n + 2] = w[0] * r[1] - w[1] * r[0]; v[6 * n + 3 + (mode - 3)] = 1; } });
    let worst = 0; for (let i = 0; i < 24; i++) { let f = 0; for (let j = 0; j < 24; j++) f += K[i * 24 + j] * v[j]; worst = Math.max(worst, Math.abs(f)); }
    assert.ok(worst < 1e-9 * stiffest, `mode ${mode}: force ${worst} against stiffness ${stiffest}`);
  }
  for (let i = 0; i < 24; i++) for (let j = 0; j < i; j++) assert.ok(Math.abs(K[i * 24 + j] - K[j * 24 + i]) < 1e-9 * stiffest, 'symmetric');
});

test('the same floor gives the same answer lying flat, stood on edge, or tilted', () => {
  const build = (o: Vec3, e1: Vec3, e2: Vec3): number => {
    const n = 4, { nodes, plates } = mesh(3, 2, n, n, PLATE_STEEL, 0.05, o, e1, e2), normal: Vec3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const supports = nodes.filter((p) => p.id.startsWith('0_') || p.id.endsWith('_0')).map((p) => ({ node: p.id, fix: 'fixed' as const }));
    const m: Model = { nodes, members: [], plates, supports, cases: [{ id: 'c', areaLoads: plates.map((p) => ({ plate: p.id, q: [0, 0, -4e3] as Vec3, axes: 'local' as const })), nodeLoads: [{ node: `${n}_${n}`, force: [e1[0] * 5e3, e1[1] * 5e3, e1[2] * 5e3] }] }] };
    const k = solve(m).cases.c, d = k.u[`${n}_${n}`];
    assert.ok(k.balance.relative < 1e-10 && k.residual < 1e-10);
    return d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2];         // how far the free corner moves out of the plate's plane
  };
  const flat = build([0, 0, 0], [1, 0, 0], [0, 1, 0]), c = Math.cos(0.7), s = Math.sin(0.7);
  assert.ok(Math.abs(flat) > 1e-4);
  for (const [o, e1, e2] of [[[1, 2, 3], [0, 0, 1], [1, 0, 0]], [[0, 0, 0], [0, 1, 0], [0, 0, 1]], [[-2, 1, 0.5], [c, s, 0], [-s * 0.6, c * 0.6, 0.8]]] as [Vec3, Vec3, Vec3][])
    assert.ok(Math.abs(build(o, e1, e2) - flat) < 1e-9 * Math.abs(flat), `${e1} ${e2}`);
});

test('finer meshes come closer: the built-in plate at 4, 8 and 16 plates a side', () => {
  const a = 4, t = 0.04, q = 5e3, D = PLATE_STEEL.E * t ** 3 / (12 * (1 - 0.09)), exact = 0.00126532 * q * a ** 4 / D;
  const off = [2, 4, 8].map((n) => {
    const { nodes, plates } = mesh(a / 2, a / 2, n, n, PLATE_STEEL, t, [0, 0, 0], [0, 0, 1], [1, 0, 0]);
    const supports = nodes.map((p) => { const [i, j] = p.id.split('_').map(Number); return { node: p.id, fix: [...new Set(['ux', 'uz', 'ry', ...(i === 0 || j === 0 ? ['uy', 'rx', 'rz'] : []), ...(i === n ? ['rx'] : []), ...(j === n ? ['rz'] : [])])] as ('ux' | 'uy' | 'uz' | 'rx' | 'ry' | 'rz')[] }; });
    return Math.abs(-solve({ nodes, members: [], plates, supports, cases: [{ id: 'c', areaLoads: plates.map((p) => ({ plate: p.id, q: [0, -q, 0] as Vec3 })) }] }).cases.c.u[`${n}_${n}`][1] - exact) / exact;
  });
  assert.ok(off[0] > off[1] && off[1] > off[2], `${off}`);
  assert.ok(off[2] < 0.01 && off[1] / off[2] > 2.5, `the error should fall about fourfold each time the plates are halved: ${off}`);
});

test('a very thin plate does not lock: the built-in plate a thousandth of its width thick is as close as a thick one', () => {
  const a = 4, q = 5, n = 8;
  for (const t of [0.04, 0.004]) {
    const D = PLATE_STEEL.E * t ** 3 / (12 * (1 - 0.09)), exact = 0.00126532 * q * a ** 4 / D, { nodes, plates } = mesh(a / 2, a / 2, n, n, PLATE_STEEL, t, [0, 0, 0], [0, 0, 1], [1, 0, 0]);
    const supports = nodes.map((p) => { const [i, j] = p.id.split('_').map(Number); return { node: p.id, fix: [...new Set(['ux', 'uz', 'ry', ...(i === 0 || j === 0 ? ['uy', 'rx', 'rz'] : []), ...(i === n ? ['rx'] : []), ...(j === n ? ['rz'] : [])])] as ('ux' | 'uy' | 'uz' | 'rx' | 'ry' | 'rz')[] }; });
    const got = -solve({ nodes, members: [], plates, supports, cases: [{ id: 'c', areaLoads: plates.map((p) => ({ plate: p.id, q: [0, -q, 0] as Vec3 })) }] }).cases.c.u[`${n}_${n}`][1];
    assert.ok(Math.abs(got - exact) < 0.01 * exact, `t = ${t}: ${got} against ${exact}`);
  }
});

test('a plate carries its own weight: the supports take density × thickness × area × g', () => {
  const { nodes, plates } = mesh(3, 2, 3, 2, PLATE_STEEL, 0.05, [0, 0, 0], [0, 0, 1], [1, 0, 0]);
  const k = solve({ nodes, members: [], plates, supports: nodes.filter((p) => p.id.startsWith('0_')).map((p) => ({ node: p.id, fix: 'fixed' as const })), cases: [{ id: 'c', gravity: [0, -9.81, 0] }] }).cases.c;
  const up = Object.values(k.reactions).reduce((r, v) => r + v[1], 0);
  assert.ok(Math.abs(up - 7850 * 0.05 * 6 * 9.81) < 1e-9 * up, `${up}`);
  assert.ok(Math.abs(k.applied.force[1] + up) < 1e-9 * up);
});

test('a load spread over an odd-shaped plate acts at the middle of its area, and the plate reports its true area', () => {
  const corners: Vec3[] = [[0, 0, 0], [2, 0, 0], [1.5, 1, 0], [0, 1, 0]], g = plateGeometry(corners), f = plateLoad(g, [0, 0, -3]);       // a trapezium: area 1.75, centroid at x = 37/42
  let total = 0, moment = 0; corners.forEach((p, i) => { total += f[6 * i + 2]; moment += f[6 * i + 2] * p[0]; });
  assert.ok(Math.abs(g.area - 1.75) < 1e-12);
  assert.ok(Math.abs(total + 3 * 1.75) < 1e-12, `${total}`);
  assert.ok(Math.abs(moment / total - 37 / 42) < 1e-12, `the load acts at x = ${moment / total}`);
  const k = solve({ nodes: corners.map((at, i) => ({ id: `${i}`, at })), members: [], plates: [{ id: 'p', nodes: ['0', '1', '2', '3'], material: PLATE_STEEL, thickness: 0.02 }], supports: [{ node: '0', fix: 'fixed' }, { node: '3', fix: 'fixed' }], cases: [{ id: 'c', nodeLoads: [{ node: '1', force: [0, 0, -1] }] }] }).cases.c;
  assert.ok(Math.abs(k.plates.p.area - 1.75) < 1e-12);
});

test('a strip that runs along its plates\' second side reports its shear and moment on that side', () => {
  const L = 2.4, b = 0.5, t = 0.05, P = 400, n = 16, NOP = { E: 30e9, G: 15e9, nu: 0 }, { nodes, plates } = mesh(b, L, 1, n, NOP, t);       // length along Y
  const k = solve({ nodes, members: [], plates, supports: [{ node: '0_0', fix: 'fixed' }, { node: '1_0', fix: 'fixed' }], cases: [{ id: 'c', nodeLoads: [{ node: `0_${n}`, force: [0, 0, -P / 2] }, { node: `1_${n}`, force: [0, 0, -P / 2] }] }] }).cases.c;
  const near = (got: number, want: number) => assert.ok(Math.abs(got - want) < 1e-6 * Math.abs(want), `${got} against ${want}`);
  near(k.plates['0_5'].Q[1], -P / b); near(k.plates['0_4'].M[1], P * (L - 4.5 * L / n) / b);
  assert.ok(Math.abs(k.plates['0_5'].Q[0]) < 1e-6 * P / b);
});

test('two loads on the same plate add up', () => {
  const { nodes, plates } = mesh(1, 1, 1, 1, PLATE_STEEL, 0.02), supports = [{ node: '0_0', fix: 'fixed' as const }, { node: '0_1', fix: 'fixed' as const }];
  const tip = (areaLoads: { plate: string; q: Vec3 }[]) => solve({ nodes, members: [], plates, supports, cases: [{ id: 'c', areaLoads }] }).cases.c.u['1_1'][2];
  const one = tip([{ plate: '0_0', q: [0, 0, -5e3] }]), two = tip([{ plate: '0_0', q: [0, 0, -2e3] }, { plate: '0_0', q: [0, 0, -3e3] }]);
  assert.ok(Math.abs(one) > 1e-6 && Math.abs(two - one) < 1e-12 * Math.abs(one));
});

test('the equations of a long strip of plates stay narrow, whatever order its nodes are given in', () => {
  const { nodes, plates } = mesh(40, 1, 40, 1, PLATE_STEEL, 0.05), shuffled = nodes.map((_, k) => nodes[(k * 37) % nodes.length]);
  const s = solve({ nodes: shuffled, members: [], plates, supports: [{ node: '0_0', fix: 'fixed' }, { node: '0_1', fix: 'fixed' }], cases: [{ id: 'c', nodeLoads: [{ node: '40_0', force: [0, 0, -1] }] }] });
  assert.ok(s.stats.stored < 24 * s.stats.free, `${s.stats.stored} numbers kept for ${s.stats.free} unknowns`);
});

test('a floor of 1600 plates is solved without keeping more than 90 numbers per unknown (a band solver would keep 250)', () => {
  const n = 40, { nodes, plates } = mesh(4, 4, n, n, PLATE_STEEL, 0.05);
  const s = solve({ nodes, members: [], plates, supports: nodes.filter((p) => p.id.startsWith('0_')).map((p) => ({ node: p.id, fix: 'fixed' as const })), cases: [{ id: 'c', gravity: [0, 0, -9.81] }] });
  assert.ok(s.stats.stored < 90 * s.stats.free, `${s.stats.stored} numbers kept for ${s.stats.free} unknowns`);
  assert.ok(s.cases.c.residual < 1e-10 && s.cases.c.balance.relative < 1e-10);
});

test('a cored plate bends as its bending thickness, and stretches, shears and weighs as its own', () => {
  // a strip 2 m long and half a metre wide, built in at one end, of a material with no sideways strain: exactly a beam
  const mat = { name: 'cored', E: 30e9, G: 15e9, nu: 0, density: 2400 }, L = 2, b = 0.5, t = 0.1, tb = 0.2, m = mesh(L, b, 4, 1, mat, t), EI = mat.E * b * tb ** 3 / 12, M = 4000, F = 6000, P = 500;
  for (const p of m.plates) p.bendingThickness = tb;
  const tip = ['4_0', '4_1'], s = solve({ ...m, members: [], supports: [{ node: '0_0', fix: 'fixed' }, { node: '0_1', fix: 'fixed' }], cases: [
    { id: 'turned', nodeLoads: tip.map((node) => ({ node, moment: [0, -M / 2, 0] as Vec3 })) },
    { id: 'pulled', nodeLoads: tip.map((node) => ({ node, force: [F / 2, 0, 0] as Vec3 })) },
    { id: 'pushed', nodeLoads: tip.map((node) => ({ node, force: [0, 0, P / 2] as Vec3 })) },
    { id: 'weight', gravity: [0, 0, -9.81] }] });
  const near = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) <= 1e-9 * Math.abs(want), `${what}: got ${got}, expected ${want}`);
  near(s.cases.turned.u['4_0'][2], M * L * L / (2 * EI), 'it bends as a plate of its bending thickness');
  near(Math.abs(s.cases.turned.plates['1_0'].M[0]), M / b, 'and reports the moment that bends it');
  near(s.cases.pulled.u['4_0'][0], F * L / (mat.E * b * t), 'it stretches as a plate of its own thickness');
  // pushed across at its end: bending, which four plates get to within 2%, and shear, which goes by its own thickness
  const shear = P * L / (5 / 6 * mat.G * b * t), bending = P * L ** 3 / (3 * EI), got = s.cases.pushed.u['4_0'][2];
  assert.ok(Math.abs(got - (bending + shear)) < 0.02 * bending, `pushed: got ${got}, expected about ${bending + shear}`);
  const solid = solve({ ...mesh(L, b, 4, 1, mat, tb), members: [], supports: [{ node: '0_0', fix: 'fixed' }, { node: '0_1', fix: 'fixed' }], cases: [{ id: 'pushed', nodeLoads: tip.map((node) => ({ node, force: [0, 0, P / 2] as Vec3 })) }] });
  near(got - solid.cases.pushed.u['4_0'][2], shear - P * L / (5 / 6 * mat.G * b * tb), 'it shears over its own thickness: softer in shear than a solid plate as thick as it bends, by exactly the difference');
  near(Object.values(s.cases.weight.reactions).reduce((sum, r) => sum + r[2], 0), mat.density * t * b * L * 9.81, 'it weighs as a plate of its own thickness');
  assert.throws(() => solve({ ...mesh(1, 1, 1, 1, mat, t), plates: [{ ...mesh(1, 1, 1, 1, mat, t).plates[0], bendingThickness: 0 }], members: [], supports: [{ node: '0_0', fix: 'fixed' }], cases: [{ id: 'c' }] }), /bending thickness/);
});
test('a corner\'s turning about the normal is tied to the plate by the stated rule: 0.233 of the shear modulus, 1% of it felt at each point and the rest at the middle', () => {
  // One square plate whose corners cannot move, only turn about its normal. Then the only thing that resists a moment about the normal
  // is the tie itself, and what it gives can be worked out by hand (CONVENTIONS.md, "Turning about the normal").
  const mat = { name: 'x', E: 30e9, G: 12e9, nu: 0.25 }, a = 2, t = 0.1, M = 1000, m = mesh(a, a, 1, 1, mat, t), corners = ['0_0', '1_0', '1_1', '0_1'];
  const tie = 0.233 * mat.G * t * a * a, here = Math.sqrt(0.01), middle = Math.sqrt(0.99);
  const s = solve({ ...m, members: [], supports: corners.map((node) => ({ node, fix: ['ux', 'uy', 'uz', 'rx', 'ry'] as const })).map((q) => ({ node: q.node, fix: [...q.fix] })), cases: [
    { id: 'together', nodeLoads: corners.map((node) => ({ node, moment: [0, 0, M] as Vec3 })) },
    { id: 'against', nodeLoads: corners.map((node, i) => ({ node, moment: [0, 0, i % 2 ? -M : M] as Vec3 })) }] });
  const near = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) <= 1e-9 * Math.abs(want), `${what}: got ${got}, expected ${want}`);
  // all four turned the same way: every point of the plate feels the same turning, at its own place and at the middle alike
  for (const c of corners) near(s.cases.together.u[c][5], 4 * M / (tie * (here + middle) ** 2), 'turned together');
  // turned alternately: the middle feels nothing, and only the 1% felt at each point resists (where the turning is a third of a corner's, squared: a ninth)
  corners.forEach((c, i) => near(s.cases.against.u[c][5], (i % 2 ? -1 : 1) * 36 * M / (tie * here ** 2), 'turned against each other'));
});
// ---- plates stiffer one way than the other, and plates in layers
test('the series used as the answer for a grained floor is the textbook one where the textbook has an answer', () => {
  const D = 200e9 * 0.04 ** 3 / (12 * (1 - 0.09)), a = 4, q = 5e3, near = (got: number, want: number, tol: number, what: string) => assert.ok(Math.abs(got / want - 1) < tol, `${what}: got ${got}, expected ${want}`);
  // an ordinary thin square plate (shear stiffness far too high to matter): Timoshenko & Woinowsky-Krieger table 8
  near(restingPlate(a, a, q, [D, 0.3 * D, D, 0.35 * D], [1e13, 1e13]), 0.00406235 * q * a ** 4 / D, 1e-6, 'thin square plate');
  // a plate very long across the grain, with next to nothing tying its strips together, is a row of beams: 5qL⁴/384D + qL²/8S
  near(restingPlate(a, 2000, q, [D, 0, D / 50, D / 1e6], [2e7, 1e7], a / 2, 1000, 1999), 5 * q * a ** 4 / (384 * D) + q * a * a / (8 * 2e7), 2e-4, 'a row of beams that shear');
});
test('a strip built in layers bends as its layers say, and shears as they say', () => {
  // cross-laminated timber 30-40-30, a strip along the grain of its outer layers, built in at one end
  const board = (mm: number, across: boolean, roll = 50e6): Layer => ({ thickness: mm / 1000, E1: 12.5e9, E2: 0, nu12: 0, G12: 483e6, G13: 690e6, G23: roll, across });
  const L = 2, b = 0.5, M = 800, P = 300, tip = ['4_0', '4_1'], mat = { name: 'clt', E: 11e9, G: 0.69e9, density: 470 };
  const strip = (layers: Layer[], along: Vec3) => { const m = mesh(L, b, 4, 1, mat, 0.1); for (const p of m.plates) { p.layers = layers; p.along = along; }
    return solve({ ...m, members: [], supports: [{ node: '0_0', fix: 'fixed' }, { node: '0_1', fix: 'fixed' }], cases: [{ id: 'turned', nodeLoads: tip.map((node) => ({ node, moment: [0, -M / 2, 0] as Vec3 })) }, { id: 'pushed', nodeLoads: tip.map((node) => ({ node, force: [0, 0, P / 2] as Vec3 })) }, { id: 'weight', gravity: [0, 0, -9.81] }] }); };
  const near = (got: number, want: number, what: string, tol = 1e-9) => assert.ok(Math.abs(got - want) <= tol * Math.abs(want), `${what}: got ${got}, expected ${want}`);
  const layers = [board(30, false), board(40, true), board(30, false)], firm = [board(30, false), board(40, true, 500e6), board(30, false)], s = strip(layers, [1, 0, 0]), lam = laminate(layers);
  near(s.cases.turned.u['4_0'][2], M * L * L / (2 * lam.D[0] * b), 'bent by a moment: the outer layers do the work');
  near(lam.D[0], 12.5e9 * (0.1 ** 3 - 0.04 ** 3) / 12, 'which is the stiffness of the section with the middle layer left out');
  // with a middle layer ten times firmer against rolling, nothing changes but the shear: the tip rises less by exactly P L (1/S - 1/S')
  near(s.cases.pushed.u['4_0'][2] - strip(firm, [1, 0, 0]).cases.pushed.u['4_0'][2], P * L / b * (1 / lam.S[0] - 1 / laminate(firm).S[0]), 'the difference the rolling of the middle layer makes', 1e-7);
  assert.ok(P * L / (lam.S[0] * b) > 0.03 * P * L ** 3 / (3 * lam.D[0] * b), 'and shear is no small part of it');
  near(Object.values(s.cases.weight.reactions).reduce((t, r) => t + r[2], 0), 470 * 0.1 * b * L * 9.81, 'it weighs by its material and thickness, as any plate');
  // the same strip with its outer layers running across it has only the middle layer to bend with
  near(strip(layers, [0, 1, 0]).cases.turned.u['4_0'][2], M * L * L / (2 * lam.D[2] * b), 'turned a quarter turn');
  near(lam.D[2], 12.5e9 * 0.04 ** 3 / 12, 'the middle layer alone');
});
test('the tie on a corner\'s turning goes by the layers\' stiffness in shear in their plane', () => {
  const a = 2, M = 1000, m = mesh(a, a, 1, 1, { name: 'x', E: 1e9, G: 1e9 }, 0.1), corners = ['0_0', '1_0', '1_1', '0_1'];
  m.plates[0].layers = [GRAINED]; m.plates[0].along = [Math.cos(0.4), Math.sin(0.4), 0];
  const s = solve({ ...m, members: [], supports: corners.map((node) => ({ node, fix: ['ux', 'uy', 'uz', 'rx', 'ry'] })), cases: [{ id: 'c', nodeLoads: corners.map((node) => ({ node, moment: [0, 0, M] as Vec3 })) }] });
  const want = 4 * M / (0.233 * GRAINED.G12 * 0.1 * a * a * (0.1 + Math.sqrt(0.99)) ** 2);
  assert.ok(Math.abs(s.cases.c.u['1_1'][5] - want) < 1e-9 * want, `got ${s.cases.c.u['1_1'][5]}, expected ${want}`);
});
test('layers and a grain that make no sense for a plate are refused in plain words', () => {
  const one = (change: (p: PlateDef) => void) => { const m = mesh(1, 1, 1, 1, PLATE_STEEL, 0.1); m.plates[0].layers = [GRAINED]; change(m.plates[0]); return { ...m, members: [], supports: [{ node: '0_0', fix: 'fixed' as const }], cases: [{ id: 'c' }] }; };
  const refuses = (change: (p: PlateDef) => void, words: RegExp) => assert.throws(() => solve(one(change)), (e: unknown) => e instanceof AnalysisError && e.code === 'bad-model' && words.test(e.message) && e.member === '0_0', String(words));
  refuses((p) => { p.thickness = 0.12; }, /layers add up to 0.1 m, not its thickness of 0.12 m/);
  refuses((p) => { p.bendingThickness = 0.2; }, /layers or a bending thickness, not both/);
  refuses((p) => { p.along = [0, 0, 1]; }, /grain.*square to the plate/);
  refuses((p) => { p.along = [0, 0, 0]; }, /grain/);
  // a plate on a slope, its grain given as its own normal worked out by hand: rounding leaves a hair of it in the plane, which is no direction
  { const lean = 0.7, m = mesh(1, 1, 1, 1, PLATE_STEEL, 0.1, [0.3, 0.2, 0.1], [1, 0, 0], [0, Math.cos(lean), Math.sin(lean)]); m.plates[0].layers = [GRAINED]; m.plates[0].along = [0, -Math.sin(lean), Math.cos(lean)];
    assert.throws(() => solve({ ...m, members: [], supports: [{ node: '0_0', fix: 'fixed' }], cases: [{ id: 'c' }] }), /grain.*square to the plate/); }
  refuses((p) => { p.layers = [GRAINED, { ...GRAINED, across: true }]; p.thickness = 0.2; }, /same above and below/);
  assert.doesNotThrow(() => solve(one(() => {})));
  assert.throws(() => solve(one((p) => { p.layers = undefined; p.along = [1, 0, 0]; })), /grain.*only.*layers/);
});

test('plates that are not proper plates are refused in plain words', () => {
  const ok = mesh(1, 1, 1, 1, PLATE_STEEL, 0.02), fixed = [{ node: '0_0', fix: 'fixed' as const }, { node: '0_1', fix: 'fixed' as const }], cases = [{ id: 'c', nodeLoads: [{ node: '1_1', force: [0, 0, -1] as Vec3 }] }];
  const refuse = (change: (m: Model) => void, says: RegExp) => { const m: Model = { nodes: ok.nodes.map((p) => ({ ...p, at: [...p.at] as Vec3 })), members: [], plates: ok.plates.map((p) => ({ ...p })), supports: fixed, cases }; change(m);
    assert.throws(() => solve(m), (e: AnalysisError) => e.code === 'bad-model' && says.test(e.message), `${says}`); };
  refuse((m) => { m.nodes[3].at[2] = 0.2; }, /flat/);                                   // a corner out of the plane of the others
  refuse((m) => { m.plates![0].nodes = ['0_0', '1_1', '1_0', '0_1']; }, /in order round its edge/);      // corners not in order round the edge
  refuse((m) => { m.nodes[3].at = [0.6, 0.4, 0]; m.plates![0].nodes = ['0_0', '1_0', '0_1', '1_1']; }, /in order round its edge/);      // and a corner that points inwards
  refuse((m) => { m.plates![0].thickness = 0; }, /thick/);
  refuse((m) => { m.plates![0].nodes = ['0_0', '1_0', '1_1', '1_1']; }, /two of its corners/);
  refuse((m) => { m.plates![0].nodes = ['0_0', '1_0', '1_1', 'nowhere']; }, /nowhere/);
  refuse((m) => { m.plates![0].material = { E: 1e9, G: 1e8 }; }, /Poisson|nu/);            // E and G that no single Poisson's ratio fits, and none given
  refuse((m) => { m.cases[0] = { id: 'c', areaLoads: [{ plate: 'none', q: [0, 0, 1] }] }; }, /none/);
});
