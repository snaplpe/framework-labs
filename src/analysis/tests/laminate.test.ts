// A plate built in layers: what it resists with, worked out from its layers (laminate.ts).
// Run: npm run test:analysis
import test from 'node:test';
import assert from 'node:assert/strict';
import { laminate, type Layer } from '../laminate.ts';
import { AnalysisError } from '../model.ts';

const close = (got: number, want: number, tol: number, what: string) => assert.ok(Math.abs(got - want) <= tol * Math.abs(want), `${what}: got ${got}, expected ${want} (off by ${((got / want - 1) * 100).toFixed(3)}%)`);

test('one layer of an ordinary material is the ordinary plate: E t/(1 - ν²), E t³/12(1 - ν²), and 5/6 of G t in shear', () => {
  const E = 30e9, nu = 0.2, G = E / 2.4, t = 0.18, L = laminate([{ thickness: t, E1: E, E2: E, nu12: nu, G12: G, G13: G, G23: G }]), k = E / (1 - nu * nu);
  close(L.A[0], k * t, 1e-12, 'A11'); close(L.A[1], nu * k * t, 1e-12, 'A12'); close(L.A[2], k * t, 1e-12, 'A22'); close(L.A[3], G * t, 1e-12, 'A66');
  close(L.D[0], k * t ** 3 / 12, 1e-12, 'D11'); close(L.D[1], nu * k * t ** 3 / 12, 1e-12, 'D12'); close(L.D[2], k * t ** 3 / 12, 1e-12, 'D22'); close(L.D[3], G * t ** 3 / 12, 1e-12, 'D66');
  close(L.S[0], 5 / 6 * G * t, 1e-12, 'S1'); close(L.S[1], 5 / 6 * G * t, 1e-12, 'S2'); close(L.thickness, t, 1e-12, 'thickness');
  // and cutting that one layer into five changes nothing
  const cut = laminate(Array.from({ length: 5 }, () => ({ thickness: t / 5, E1: E, E2: E, nu12: nu, G12: G, G13: G, G23: G })));
  for (const key of ['A', 'D', 'S'] as const) cut[key].forEach((v, i) => close(v, L[key][i], 1e-12, `${key}${i} cut in five`));
});

test('one layer stiffer one way than the other: E1 and E2 each with the factor 1/(1 - ν12 ν21), and ν21 = ν12 E2/E1', () => {
  const E1 = 12e9, E2 = 4e9, nu12 = 0.3, G12 = 0.7e9, G13 = 0.6e9, G23 = 0.1e9, t = 0.05, L = laminate([{ thickness: t, E1, E2, nu12, G12, G13, G23 }]), f = 1 - nu12 * nu12 * E2 / E1;
  close(L.A[0], E1 * t / f, 1e-12, 'A11'); close(L.A[2], E2 * t / f, 1e-12, 'A22'); close(L.A[1], nu12 * E2 * t / f, 1e-12, 'A12'); close(L.A[3], G12 * t, 1e-12, 'A66');
  close(L.D[0], E1 * t ** 3 / 12 / f, 1e-12, 'D11'); close(L.D[2], E2 * t ** 3 / 12 / f, 1e-12, 'D22');
  close(L.S[0], 5 / 6 * G13 * t, 1e-12, 'S1 goes with G13'); close(L.S[1], 5 / 6 * G23 * t, 1e-12, 'S2 goes with G23');
  // the same layer laid across: the two directions change places
  const X = laminate([{ thickness: t, E1, E2, nu12, G12, G13, G23, across: true }]);
  close(X.A[0], L.A[2], 1e-12, 'A11 across'); close(X.A[2], L.A[0], 1e-12, 'A22 across'); close(X.A[1], L.A[1], 1e-12, 'A12 across'); close(X.S[0], L.S[1], 1e-12, 'S1 across'); close(X.S[1], L.S[0], 1e-12, 'S2 across'); close(X.D[0], L.D[2], 1e-12, 'D11 across');
});

// ---- cross-laminated timber as its makers publish it
// "Stiffness matrix for CLT", Stora Enso, 02/2015: for each standard panel, per metre width, the bending stiffness along and across the
// outer layers (kN m²/m), the shear stiffness along and across (kN/m) and the stiffness in stretching along and across (kN/m). Boards
// of C24: E along the grain 12 500 N/mm², nothing across it, G 690 N/mm², rolling shear 50 N/mm².
const board = (mm: number, across: boolean): Layer => ({ thickness: mm / 1000, E1: 12.5e9, E2: 0, nu12: 0, G12: 0.7 * 690e6, G13: 690e6, G23: 50e6, across });
const PUBLISHED: [string, number[], number, number, number, number, number, number][] = [
  ['100 L3s', [30, 40, 30], 975.7, 66.7, 6640, 23011, 750000, 500000],
  ['120 L3s', [40, 40, 40], 1733.0, 66.7, 8923, 23005, 1000000, 500000],
  ['100 L5s', [20, 20, 20, 20, 20], 825.0, 216.7, 7986, 4437, 750000, 500000],
  ['140 L5s', [40, 20, 20, 20, 40], 2640.9, 216.7, 12709, 4434, 1250000, 500000],
  ['160 L5s', [40, 20, 40, 20, 40], 3800.0, 466.7, 17638, 4704, 1500000, 500000],
  ['200 L5s', [40, 40, 40, 40, 40], 6600.0, 1733.0, 15971, 8874, 1500000, 1000000]];
test('cross-laminated timber: bending, shear and stretching stiffness of six standard panels as their maker publishes them', () => {
  for (const [name, mm, D11, D22, S1, S2, A11, A22] of PUBLISHED) {
    const L = laminate(mm.map((t, i) => board(t, i % 2 === 1)));
    close(L.D[0] / 1e3, D11, 1e-3, `${name}: bending along`); close(L.D[2] / 1e3, D22, 1e-3, `${name}: bending across`);
    close(L.S[0] / 1e3, S1, 1e-2, `${name}: shear along`); close(L.S[1] / 1e3, S2, 1e-2, `${name}: shear across`);
    close(L.A[0] / 1e3, A11, 1e-3, `${name}: stretching along`); close(L.A[2] / 1e3, A22, 1e-3, `${name}: stretching across`);
    close(L.A[3] / 1e3, 483 * mm.reduce((a, b) => a + b, 0), 1e-9, `${name}: shear in its plane, 0.7 of G`);
  }
});

test('the shear stiffness of a layered plate is the one that stores the same energy as the true shear stress through its layers', () => {
  // S = D² / ∫ g(z)²/G(z) dz, with g(z) the stiffness-weighted first moment of everything above z. Here the integral is done the slow way,
  // in four thousand slices to a layer, for five layers that all carry something, with a Poisson's ratio
  const layers: Layer[] = [40, 20, 30, 20, 40].map((mm, i) => ({ thickness: mm / 1000, E1: 11e9, E2: 0.37e9, nu12: 0.35, G12: 0.5e9, G13: 0.69e9, G23: 0.05e9, across: i % 2 === 1 })), h = 0.15, n = 4000;
  for (const dir of [0, 1]) {
    const Q = (l: Layer) => (dir === 0) !== !!l.across ? l.E1 / (1 - l.nu12! ** 2 * l.E2 / l.E1) : l.E2 / (1 - l.nu12! ** 2 * l.E2 / l.E1), G = (l: Layer) => ((dir === 0) !== !!l.across ? l.G13 : l.G23);
    let D = 0, g = 0, energy = 0, top = h / 2;
    for (const l of layers) {
      const dz = l.thickness / n;
      for (let k = 0; k < n; k++) { const z = top - (k + 0.5) * dz, half = Q(l) * z * dz / 2; D += Q(l) * (z * z + dz * dz / 12) * dz; g += half; energy += g * g / G(l) * dz; g += half; }
      top -= l.thickness;
    }
    close(laminate(layers).S[dir], D * D / energy, 1e-6, `S${dir + 1}`);
    assert.ok(Math.abs(g) < 1e-6 * D / h, 'what lies above the bottom balances about the middle');
  }
});

test('layers that are not the same above and below the middle, or make no sense, are refused in plain words', () => {
  const ok: Layer = { thickness: 0.03, E1: 11e9, E2: 0.4e9, nu12: 0, G12: 0.5e9, G13: 0.7e9, G23: 0.05e9 };
  const refuses = (layers: Layer[], words: RegExp) => assert.throws(() => laminate(layers), (e: unknown) => e instanceof AnalysisError && e.code === 'bad-model' && words.test(e.message), String(words));
  refuses([], /needs at least one layer/);
  refuses([ok, { ...ok, across: true }], /same above and below its middle/);
  refuses([{ ...ok, thickness: 0 }], /thickness/); refuses([{ ...ok, E1: -1 }], /E1/); refuses([{ ...ok, E1: 0, E2: 0 }], /E1 has to be above nought/); refuses([{ ...ok, G13: 0 }], /G13/); refuses([{ ...ok, nu12: 6 }], /nu12/); refuses([{ ...ok, E1: 4e9, E2: 1e9, nu12: 2 }], /nu12/);      // the second: exactly at the limit, where the stiffness would be one over nought
  // boards that carry nothing across their grain, all laid the same way: along the plate, or across it
  refuses([{ ...ok, E2: 0 }], /nothing to resist being stretched one of its two ways/);
  refuses([{ ...ok, E2: 0, across: true }], /nothing to resist being stretched one of its two ways/);
  assert.doesNotThrow(() => laminate([{ ...ok, E2: 0 }, { ...ok, E2: 0, across: true }, { ...ok, E2: 0 }]));
  assert.doesNotThrow(() => laminate([ok, { ...ok, across: true }, ok]));
});
