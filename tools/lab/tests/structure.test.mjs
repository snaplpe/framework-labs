// The structural solver on its own, against answers worked out by hand.   node tools/lab/tests/structure.test.mjs
import { createStructure, node, joint } from '../../../src/components/lab/engine/structure.ts';
let failed = 0; const g = 9.81;
const check = (name, got, want, tol) => { const ok = Math.abs(got - want) <= tol; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${got.toPrecision(5)} (expected ${want.toPrecision(5)} +/- ${tol.toPrecision(2)})`); };
const yes = (name, cond, note = '') => { if (!cond) failed++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${note ? ': ' + note : ''}`); };
const box = (m, x, y, z) => [m * (y * y + z * z) / 12, 0, 0, 0, m * (x * x + z * z) / 12, 0, 0, 0, m * (x * x + y * y) / 12];
const big = { T: 1e9, V: 1e9, grip: 0.4, give: 0.01 };
const loads = (n, f) => { const o = new Float64Array(6 * n); f.forEach((r, i) => o.set(r, 6 * i)); return o; };
const DT = 1 / 60;

{ // a bracket: 100 kg held off a wall by one fixing half a metre from its middle. The fixing carries its weight, and the weight times the arm
  const N = [node(100, box(100, 1, 0.2, 0.2))], J = [joint({ a: 0, b: -1, ra: [-0.5, 0, 0], rb: [0, 0, 0], n: [-1, 0, 0], t: [0, 1, 0], kn: 1e7, ks: 5e6, len: 0.2, wide: 0.2, ...big })];
  const s = createStructure(N, J, DT); s.settle(loads(1, [[0, -100 * g, 0, 0, 0, 0]]));
  check('bracket: shear in the fixing, N', J[0].shear, 100 * g, 0.01); check('bracket: moment in the fixing, N m', J[0].moment, 100 * g * 0.5, 0.01); check('bracket: no pull on it, N', J[0].tension, 0, 1e-6);
  // sag at the middle: shear give plus the turn of the fixing times the arm (turning about z opens the patch along its length)
  check('bracket: sag of its middle, mm', -N[0].q[1] * 1000, (100 * g / 5e6 + 100 * g * 0.5 / (1e7 * 0.2 * 0.2 / 12) * 0.5) * 1000, 1e-4);
}
{ // a stiff bar on three props, not equally stiff and not evenly spaced: the load goes where the stiffness is (solved by hand as a 2 x 2)
  const xs = [-1, 0.2, 1], ks = [4e6, 1e6, 2e6], P = 5000, xp = 0.4, S0 = ks.reduce((a, k) => a + k, 0), S1 = ks.reduce((a, k, i) => a + k * xs[i], 0), S2 = ks.reduce((a, k, i) => a + k * xs[i] ** 2, 0);
  const det = S0 * S2 - S1 * S1, y = (P * S2 - P * xp * S1) / det, th = (S0 * P * xp - S1 * P) / det, want = xs.map((x, i) => ks[i] * (y + th * x));
  const N = [node(50, box(50, 2, 0.1, 0.1))], J = xs.map((x, i) => joint({ a: 0, b: -1, ra: [x, 0, 0], rb: [0, 0, 0], n: [0, -1, 0], t: [0, 0, 1], kn: ks[i], ks: 1, len: 1e-4, wide: 1e-4, ...big }));
  const s = createStructure(N, J, DT); s.settle(loads(1, [[0, -P, 0, 0, 0, -P * xp]]));
  J.forEach((j, i) => check(`bar on three props: prop ${i + 1}, N`, -Math.sign(j.F[1]) * Math.hypot(...j.F) * -1, want[i], 0.02 * P));
}
{ // one mass on one spring, let go from rest under its weight: it swings about the resting place at sqrt(k / m), and dies away
  const m = 200, f = 3, k = m * (2 * Math.PI * f) ** 2, N = [node(m, box(m, 1, 1, 1))], J = [joint({ a: 0, b: -1, ra: [0, 0, 0], rb: [0, 0, 0], n: [0, 1, 0], t: [1, 0, 0], kn: k, ks: k, len: 1, wide: 1, ...big, give: 1 })];
  const s = createStructure(N, J, DT), L = loads(1, [[0, -m * g, 0, 0, 0, 0]]), y = []; for (let i = 0; i < 240; i++) { s.step(L); y.push(N[0].q[1]); }
  const rest = -m * g / k, cross = []; for (let i = 1; i < y.length; i++) if ((y[i - 1] - rest) * (y[i] - rest) < 0) cross.push(i - 1 + (y[i - 1] - rest) / (y[i - 1] - y[i]));
  const T = 2 * (cross[8] - cross[0]) / 8 * DT; check('mass on a spring: how long it takes to swing, s', T, 1 / f, 0.02 / f);
  check('mass on a spring: swings to nearly twice its resting sag at first', Math.min(...y) / rest, 2, 0.25); check('mass on a spring: comes to rest where it should, mm', y[239] * 1000, rest * 1000, 0.03 * Math.abs(rest * 1000));
}
{ // pulled with twice what it can hold, a fixing gives: the mass is off with (F - cap) / m, and it lets go when it has been dragged its limit
  const m = 300, cap = 2000, F = 4000, give = 0.012, N = [node(m, box(m, 1, 1, 1))], J = [joint({ a: 0, b: -1, ra: [0, 0, 0], rb: [0, 0, 0], n: [1, 0, 0], t: [0, 1, 0], kn: 2e7, ks: 1e7, len: 0.5, wide: 0.1, T: cap, V: cap, grip: 0.4, give })];
  const s = createStructure(N, J, 1 / 480), L = loads(1, [[-F, 0, 0, 0, 0, 0]]); let t = 0, most = 0; while (!J[0].gone && t < 2) { s.step(L); t += 1 / 480; most = Math.max(most, J[0].tension); }
  check('overloaded fixing: how long it holds on, s', t, Math.sqrt(2 * give * m / (F - cap)), 0.008); check('overloaded fixing: the most it ever carries is its strength, N', most, cap, 1);
  yes('pressed together it carries anything', (() => { const N2 = [node(m, box(m, 1, 1, 1))], J2 = [joint({ ...J[0] })]; createStructure(N2, J2, DT).settle(loads(1, [[50000, 0, 0, 0, 0, 0]])); return !J2[0].gone && J2[0].util < 1; })());
}
{ // four fixings in a row share a load; one is made weak: it gives, holds what it can, and the others take up the rest
  const N = [node(100, box(100, 2, 0.1, 0.1))], J = [-0.9, -0.3, 0.3, 0.9].map((x, i) => joint({ a: 0, b: -1, ra: [x, 0, 0], rb: [0, 0, 0], n: [0, 1, 0], t: [1, 0, 0], kn: 1e7, ks: 1e7, len: 0.05, wide: 0.05, T: i === 1 ? 300 : 5000, V: 5000, grip: 0.4, give: 0.02 }));
  const s = createStructure(N, J, DT); s.settle(loads(1, [[0, -4000, 0, 0, 0, 0]]));
  check('weak one of four: holds its strength, N', J[1].tension, 300, 1); check('weak one of four: the four still add up to the load, N', J.reduce((a, j) => a + j.tension, 0), 4000, 4); yes('weak one of four: nothing has let go', !J.some((j) => j.gone));
}
{ // a crate standing on four feet, pushed sideways: it holds while the push is under what its feet grip, rocks when pushed high up, and never hangs on
  const m = 400, h = 2, w = 0.8, mk = () => { const N = [node(m, box(m, w, h, w))], J = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => joint({ a: 0, b: -1, ra: [x * w / 2, -h / 2, z * w / 2], rb: [0, 0, 0], n: [0, -1, 0], t: [1, 0, 0], kn: 4e7, ks: 2e7, len: 0.05, wide: 0.05, T: 1, V: 1, grip: 0.6, give: 1, foot: true })); return [createStructure(N, J, DT), N, J]; };
  let [s, N, J] = mk(); s.settle(loads(1, [[0, -m * g, 0, 0, 0, 0]])); check('crate on four feet: each carries a quarter, N', J[0].F[1], m * g / 4, 1);
  const P = 0.2 * m * g; s.settle(loads(1, [[P, -m * g, 0, 0, 0, -P * 0.5]]));       // pushed half a metre above its middle
  const far = J[1].F[1] + J[2].F[1], close = J[0].F[1] + J[3].F[1]; check('pushed: the far feet take what the push tips onto them, N', far - close, Math.min(m * g, 2 * P * 1.5 / w), 0.01 * m * g); check('pushed: the feet hold it back, N', J.reduce((a, j) => a + j.F[0], 0), -P, 1);
  [s, N, J] = mk(); s.settle(loads(1, [[0, -m * g, 0, 0, 0, 0]])); const L = loads(1, [[0.8 * m * g, -m * g, 0, 0, 0, 0.8 * m * g]]); for (let i = 0; i < 12; i++) s.step(L); yes('pushed harder than it grips: it slides', N[0].q[0] > 0.01, `${(N[0].q[0] * 1000).toFixed(0)} mm in a fifth of a second; free sliding would be ${(0.5 * (0.8 - 0.6) * g * 0.04 * 1000).toFixed(0)}`);
  [s, N, J] = mk(); s.settle(loads(1, [[0, -m * g, 0, 0, 0, 0]])); const U = loads(1, [[0, m * g, 0, 0, 0, 0]]); for (let i = 0; i < 6; i++) s.step(U); check('lifted: nothing holds it down, mm in a tenth of a second', N[0].q[1] * 1000, 0.5 * g * 0.01 * 1000, 12);
}
{ // a random space frame hung from the ground: every node in balance, and the ground carries the lot
  let seed = 5; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), n = 140, P = [], N = [], J = [];
  for (let i = 0; i < n; i++) { P.push([R() * 10, R() * 5, R() * 6]); const m = 5 + R() * 300; N.push(node(m, box(m, 1 + R(), 0.2, 0.5 + R()))); }
  const link = (a, b) => { const M = b < 0 ? [P[a][0], 0, P[a][2]] : P[a].map((x, c) => (x + P[b][c]) / 2), sub = (u, w) => u.map((x, c) => x - w[c]), nn = [R() - 0.5, R() - 0.5, R() - 0.5], l = Math.hypot(...nn);
    J.push(joint({ a, b, ra: sub(M, P[a]), rb: b < 0 ? [0, 0, 0] : sub(M, P[b]), n: nn.map((x) => x / l), t: [1, 0, 0], kn: 1e7 * (1 + 9 * R()), ks: 1e7 * (1 + 4 * R()), len: 0.2 + 2 * R(), wide: 0.14, ...big })); };
  for (let i = 0; i < n; i++) { const d = P.map((p, k) => [Math.hypot(...p.map((x, c) => x - P[i][c])), k]).sort((a, b) => a[0] - b[0]); for (let k = 1; k <= 3; k++) link(i, d[k][1]); if (P[i][1] < 0.6) link(i, -1); }
  link(0, -1); const s = createStructure(N, J, DT), L = loads(n, N.map((o) => [0, -o.m * g, 0, 0, 0, 0])); s.settle(L);
  const up = J.filter((j) => j.b < 0).reduce((a, j) => a + j.F[1], 0), W = N.reduce((a, o) => a + o.m * g, 0); check('space frame: what the ground carries / what it weighs', up / W, 1, 1e-4);
  const bal = N.map((o) => [0, -o.m * g, 0]); for (const j of J) for (let c = 0; c < 3; c++) { bal[j.a][c] += j.F[c]; if (j.b >= 0) bal[j.b][c] -= j.F[c]; } yes('space frame: every node in balance', Math.max(...bal.flat().map(Math.abs)) < 0.05, `worst ${Math.max(...bal.flat().map(Math.abs)).toExponential(1)} N`);
  let t = performance.now(); const f0 = s.stats.factors; for (let i = 0; i < 200; i++) { L[1] += 5; s.step(L); } const ms = (performance.now() - t) / 200; console.log(`     ${n} nodes, ${J.length} fixings: ${s.stats.blocks} blocks, ${ms.toFixed(2)} ms a step (${s.stats.factors - f0} factorisation in 200 steps, ${s.stats.its} iterations)`);
  t = performance.now(); for (let i = 0; i < 30; i++) createStructure(N, J, DT); console.log(`     setting it up: ${((performance.now() - t) / 30).toFixed(2)} ms`);
  t = performance.now(); const s2 = createStructure(N, J, DT); for (let i = 0; i < 30; i++) s2.settle(L); console.log(`     settling, a factorisation and two solves: ${((performance.now() - t) / 30).toFixed(2)} ms`);
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
