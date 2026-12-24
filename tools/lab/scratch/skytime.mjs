import { createSolver } from '../../../src/components/lab/engine/skywork.ts';
// a room 6 x 3 x 5 m with a window, as boxes
const B = []; const box = (c, h, op = 1) => B.push(...c, 1, 0, 0, 0, 1, 0, 0, 0, 1, ...h, op);
box([0, 1.5, -2.5], [3, 1.5, 0.1]); box([-3, 1.5, 0], [0.1, 1.5, 2.5]); box([3, 1.5, 0], [0.1, 1.5, 2.5]); box([0, 3.05, 0], [3.2, 0.1, 2.7]); box([-2, 1.5, 2.5], [1, 1.5, 0.1]); box([2, 1.5, 2.5], [1, 1.5, 0.1]); box([0, 0.4, 2.5], [1, 0.4, 0.1]); box([0, 2.7, 2.5], [1, 0.3, 0.1]);
for (let i = 0; i < 200; i++) box([12 * Math.sin(i), 1, 9 * Math.cos(i * 1.7)], [0.3, 1, 0.1]);
for (const fine of [true, false]) { const s = createSolver(fine); s.set(new Float32Array(B), [5, 10, 4]); let t = performance.now(), l, k = 0, t0 = t; while (!s.calm) { const q = s.step(); if (q) { l = q; k++; if (k < 5) console.log('round', k, (performance.now() - t).toFixed(0), 'ms'); t = performance.now(); } }
  const f = (h) => { const e = (h >> 10) & 31, m = h & 1023, g = h & 0x8000 ? -1 : 1; return e ? g * 2 ** (e - 15) * (1 + m / 1024) : 0; }; const at = (p) => { const i = [0, 1, 2].map((k) => Math.floor((p[k] - l.lo[k]) / l.cell)), j = 4 * (i[0] + l.n[0] * (i[1] + l.n[1] * i[2])); return [0, 1, 2, 3].map((k) => f(l.data[j + k]).toFixed(3)).join(' '); };
  console.log(fine, l.n, l.cell.toFixed(3), 'total', (performance.now() - t0).toFixed(0), 'ms; near window', at([0, 1.5, 1.8]), '| middle', at([0, 1, 0]), '| back corner', at([-2.6, 0.5, -2.1]), '| outside', at([0, 1.2, 4.2])); }
