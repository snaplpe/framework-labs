// The torsion constant J of a cross-section, worked out from its outline, against shapes whose J is known in closed form and
// against the values steel makers publish for rolled sections.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { torsionConstant } from '../torsion.ts';
import { SECTIONS } from '../../components/lab/engine/parts.ts';

const rect = (a: number, b: number, cy = 0, cz = 0): number[][] => [[cy - a / 2, cz - b / 2], [cy + a / 2, cz - b / 2], [cy + a / 2, cz + b / 2], [cy - a / 2, cz + b / 2]];
const ring = (r: number, n: number, clockwise = false): number[][] => Array.from({ length: n }, (_, i) => { const t = (clockwise ? -1 : 1) * 2 * Math.PI * i / n; return [r * Math.cos(t), r * Math.sin(t)]; });
const close = (got: number, want: number, tol: number, what: string) => assert.ok(Math.abs(got - want) <= tol * want, `${what}: got ${got.toExponential(5)}, the answer is ${want.toExponential(5)} (off by ${((got - want) / want * 100).toFixed(2)}%, allowed ${tol * 100}%)`);

/** Saint-Venant's series for a solid rectangle, long side a, short side b. */
function rectangleJ(a: number, b: number): number {
  let s = 0;
  for (let n = 1; n < 200; n += 2) s += Math.tanh(n * Math.PI * a / (2 * b)) / n ** 5;
  return a * b ** 3 * (1 / 3 - 64 / Math.PI ** 5 * (b / a) * s);
}

test('solid rectangles: Saint-Venant series', () => {
  for (const [a, b] of [[0.1, 0.1], [0.2, 0.1], [0.3, 0.05], [1.2, 0.14]]) close(torsionConstant(rect(b, a)), rectangleJ(a, b), 0.005, `${a} x ${b}`);
});
test('it does not matter where the section sits or which way round it is drawn', () => {
  const j = torsionConstant(rect(0.05, 0.3));
  close(torsionConstant(rect(0.3, 0.05, 7, -3)), j, 1e-6, 'moved and turned');
  close(torsionConstant(rect(0.05, 0.3).reverse()), j, 1e-9, 'drawn clockwise');
});
test('solid round bar: π r⁴ / 2', () => close(torsionConstant(ring(0.04, 96)), Math.PI * 0.04 ** 4 / 2, 0.01, 'bar'));
test('thick round tube: π (ro⁴ - ri⁴) / 2', () => close(torsionConstant(ring(0.05, 96), [ring(0.035, 96, true)]), Math.PI * (0.05 ** 4 - 0.035 ** 4) / 2, 0.01, 'tube'));
test('equilateral triangle: √3 a⁴ / 80', () => { const a = 0.2, h = a * Math.sqrt(3) / 2; close(torsionConstant([[0, -a / 2], [h, 0], [0, a / 2]]), Math.sqrt(3) * a ** 4 / 80, 0.01, 'triangle'); });
test('thin square box: Bredt, 4 Am² t / p, and a little more for the corners', () => {
  const b = 0.1, t = 0.004, bm = b - t, bredt = bm ** 3 * t + 4 * bm * t ** 3 / 3, j = torsionConstant(rect(b, b), [rect(b - 2 * t, b - 2 * t).reverse()]);
  assert.ok(j > bredt && j < 1.025 * bredt, `${j} against ${bredt}`);       // at a sharp corner the wall is thicker than t, which Bredt's formula leaves out
});
test('a very large, very thin box is answered on a coarser grid, in reasonable time, and still right', () => {
  const b = 0.4, t = 0.002, bm = b - t, bredt = bm ** 3 * t + 4 * bm * t ** 3 / 3, began = performance.now(), j = torsionConstant(rect(b, b), [rect(b - 2 * t, b - 2 * t).reverse()]);
  assert.ok(j > bredt && j < 1.01 * bredt, `${j} against ${bredt}`);
  assert.ok(performance.now() - began < 20_000, `${performance.now() - began} ms`);
});
test('on a finer grid the answer for a shape with sloping sides closes in: the triangle within 0.1% at sixteen cells', () => {
  const a = 0.2, h = a * Math.sqrt(3) / 2, exact = Math.sqrt(3) * a ** 4 / 80, tri = [[0, -a / 2], [h, 0], [0, a / 2]];
  const off = [6, 10, 16].map((f) => Math.abs(torsionConstant(tri, [], f) - exact) / exact);
  assert.ok(off[0] > off[1] && off[1] > off[2] && off[2] < 1e-3, `${off}`);
});
test('a thin flat strip: b t³ / 3, less the end effect', () => close(torsionConstant(rect(0.002, 0.3)), rectangleJ(0.3, 0.002), 0.005, 'strip'));
test('a slit tube is far less stiff than a closed one', () => {
  const b = 0.1, t = 0.005, closed = torsionConstant(rect(b, b), [rect(b - 2 * t, b - 2 * t).reverse()]);
  // the same box with a 2 mm slit through one wall: an open section, J about (developed length) t³ / 3
  const slit = torsionConstant([[-b / 2, -b / 2], [b / 2, -b / 2], [b / 2, b / 2], [-b / 2, b / 2], [-b / 2, 0.001], [-b / 2 + t, 0.001], [-b / 2 + t, b / 2 - t], [b / 2 - t, b / 2 - t], [b / 2 - t, -b / 2 + t], [-b / 2 + t, -b / 2 + t], [-b / 2 + t, -0.001], [-b / 2, -0.001]]);
  close(slit, 4 * (b - t) * t ** 3 / 3, 0.06, 'slit box');
  assert.ok(closed > 50 * slit);
});

// rolled steel sections as the lab's catalogue draws them (root radii included), against the makers' tables
test('IPE 200: published It = 6.98 cm⁴', () => close(torsionConstant(SECTIONS.ipe200.outer, SECTIONS.ipe200.holes), 6.98e-8, 0.03, 'IPE 200'));
test('HEB 200: published It = 59.28 cm⁴', () => close(torsionConstant(SECTIONS.heb200.outer, SECTIONS.heb200.holes), 59.28e-8, 0.03, 'HEB 200'));
test('SHS 100 x 100 x 5: published It = 439 cm⁴', () => close(torsionConstant(SECTIONS.shs.outer, SECTIONS.shs.holes), 439e-8, 0.03, 'SHS'));

test('an outline that is not a shape is refused', () => {
  assert.throws(() => torsionConstant([[0, 0], [1, 0]]), /outline/);
  assert.throws(() => torsionConstant([[0, 0], [1, 0], [2, 0]]), /no area/);
});
