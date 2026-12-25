// The structural solver exists twice, written out in TypeScript and as a C kernel: both must give the same answers.  node tools/lab/tests/frame.test.mjs
import { createStructure, node, joint, FAST } from '../../../src/components/lab/engine/structure.ts';
let failed = 0; const yes = (name, ok, note) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${note}`); };
const rng = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
function build(fast, seed, NX = 5, NY = 3) {                    // a wall of plates fixed to each other and to the ground, some of them only standing on it
  FAST.on = fast; const r = rng(seed), nodes = [], js = [], id = (i, j) => j * NX + i; for (let k = 0; k < NX * NY; k++) nodes.push(node(80 + 60 * r(), [30, 0, 0, 0, 8, 0, 0, 0, 30]));
  const J = (a, b, ra, rb, n, t, T, V) => js.push(joint({ a, b, ra, rb, n, t, kn: 4e6, ks: 3e6, len: 1, wide: 0.1, T: T * (0.7 + 0.6 * r()), V: V * (0.7 + 0.6 * r()), grip: 0.4, give: 0.012 }));
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { if (i) J(id(i - 1, j), id(i, j), [0.6, 0, 0], [-0.6, 0, 0], [1, 0, 0], [0, 1, 0], 6000, 7000); if (j) J(id(i, j - 1), id(i, j), [0, 0.6, 0], [0, -0.6, 0], [0, 1, 0], [1, 0, 0], 6000, 7000); if (!j) { if (i % 2) js.push(joint({ a: id(i, 0), b: -1, ra: [0.4, -0.6, 0], rb: [0, 0, 0], n: [0, -1, 0], t: [1, 0, 0], kn: 2e7, ks: 1e7, len: 0.05, wide: 0.05, T: 1, V: 1, grip: 0.6, give: 1, foot: true })); else J(id(i, 0), -1, [0, -0.6, 0], [0, 0, 0], [0, -1, 0], [1, 0, 0], 9000, 9000); } }
  return { st: createStructure(nodes, js, 1 / 120), nodes, js };
}
const run = (fast, seed, push, steps) => {
  const { st, nodes, js } = build(fast, seed), n = nodes.length, f = new Float64Array(6 * n); for (let i = 0; i < n; i++) f[6 * i + 1] = -nodes[i].m * 9.81; st.settle(f); let gone = -1; const t0 = performance.now();
  for (let k = 0; k < steps; k++) { for (let i = 0; i < n; i++) { f[6 * i + 2] = push * Math.sin(k * 0.11 + i) + push; f[6 * i] = 0.4 * push * Math.cos(k * 0.07 + 2 * i); } if (k === 40) st.retime(1 / 60); let let_go; if (k % 5 === 2) { st.begin(f.map((x) => 1.4 * x)); st.again(f.map((x) => 1.1 * x)); st.again(f); let_go = st.finish(); } else let_go = st.step(f); if (let_go && gone < 0) { gone = k; break; } }
  return { gone, q: nodes.flatMap((o) => [...o.q]), F: js.flatMap((j) => [...j.F, ...j.Mo, j.util, j.slip, j.press]), G: [...st.gives(3)], ms: performance.now() - t0 };
};
const off = (a, b) => { let d = 0, s = 1e-9; for (let i = 0; i < a.length; i++) { d = Math.max(d, Math.abs(a[i] - b[i])); s = Math.max(s, Math.abs(a[i])); } return d / s; };
for (const [name, push, steps] of [['a light push', 60, 200], ['a hard push', 900, 160], ['a very hard push', 1700, 400]]) for (const seed of [1, 7]) {
  const a = run(false, seed, push, steps), b = run(true, seed, push, steps);
  yes(`${name} (${seed})`, a.gone === b.gone && off(a.q, b.q) < 1e-5 && off(a.F, b.F) < 1e-5 && off(a.G, b.G) < 1e-6, `movement within ${off(a.q, b.q).toExponential(1)}, forces ${off(a.F, b.F).toExponential(1)}, first to go at step ${a.gone}/${b.gone}, ${a.ms.toFixed(0)} ms against ${b.ms.toFixed(0)} ms`);
}
console.log(failed ? `${failed} check(s) failed` : 'both agree'); process.exit(failed ? 1 : 0);
