// A plate built in layers (cross-laminated timber, plywood, any laminate): what it resists with, worked out from its layers.
//
// Each layer is a sheet that is stiff along its own direction 1 and less stiff along its direction 2. A layer lies with its
// direction 1 along the plate's direction 1, or across it. From the layers come the four things a plate element needs:
//   A: how it resists being stretched and sheared in its plane (per unit width, N/m)
//   D: how it resists being bent and twisted (N m)
//   S: how it resists being sheared through its thickness (N/m)
// A and D are the classical sums over the layers. S is the stiffness that stores the same energy as the shear stress that beam
// theory puts through the layers (for one uniform layer this is the familiar 5/6 of G t). In cross-laminated timber the layers
// laid across roll on their soft side, and S comes out at a sixth of G t or less: a third of the sag of a short floor can be shear.
//
// Only layups that are the same above and below their middle are taken: for those, stretching and bending do not mix.

import { AnalysisError } from './model.ts';

/** One layer. Its direction 1 is the plate's direction 1, unless `across`. */
export interface Layer {
  thickness: number;      // m
  E1: number;             // Pa, along its own direction 1 (for timber: along the grain)
  E2: number;             // Pa, across it. May be nought (boards not glued edge to edge carry nothing across the grain)
  nu12?: number;          // sideways strain along 2 per stretch along 1. Left out: none
  G12: number;            // Pa, shear in the plane of the layer
  G13: number;            // Pa, shear through the thickness in the plane of direction 1
  G23: number;            // Pa, shear through the thickness in the plane of direction 2 (for timber: rolling shear)
  across?: boolean;       // laid with its direction 1 across the plate's direction 1
}

/** What a layered plate resists with, in its own two directions. A and D: [11, 12, 22, 66]. S: [1, 2]. */
export interface Laminate { thickness: number; A: [number, number, number, number]; D: [number, number, number, number]; S: [number, number] }

const GAUSS3 = [[-Math.sqrt(0.6), 5 / 9], [0, 8 / 9], [Math.sqrt(0.6), 5 / 9]];

export function laminate(layers: Layer[]): Laminate {
  const bad = (message: string) => new AnalysisError('bad-model', message);
  if (!layers.length) throw bad('a layered plate needs at least one layer');
  layers.forEach((l, i) => {
    const name = `layer ${i + 1}`, nu = l.nu12 ?? 0;
    if (!(Number.isFinite(l.thickness) && l.thickness > 0)) throw bad(`${name}: its thickness has to be above nought`);
    if (!(Number.isFinite(l.E1) && l.E1 > 0)) throw bad(`${name}: E1 has to be above nought`);
    if (!(Number.isFinite(l.E2) && l.E2 >= 0)) throw bad(`${name}: E2 cannot be below nought`);
    for (const key of ['G12', 'G13', 'G23'] as const) if (!(Number.isFinite(l[key]) && l[key] > 0)) throw bad(`${name}: ${key} has to be above nought`);
    if (!(nu * nu * l.E2 < l.E1)) throw bad(`${name}: nu12 is too large for its E1 and E2 (nu12² E2/E1 has to be below 1)`);
  });
  const h = layers.reduce((t, l) => t + l.thickness, 0);
  // each layer's stiffness in the plate's directions [11, 12, 22, 66], its two shear moduli, and where it starts and stops (z measured up from the middle)
  let top = h / 2;
  const of = layers.map((l) => {
    const nu = l.nu12 ?? 0, f = 1 - nu * nu * l.E2 / l.E1, q1 = l.E1 / f, q2 = l.E2 / f, q12 = nu * l.E2 / f, from = top - l.thickness, to = top;
    top = from;
    return { Q: l.across ? [q2, q12, q1, l.G12] : [q1, q12, q2, l.G12], G: l.across ? [l.G23, l.G13] : [l.G13, l.G23], from, to };
  });
  const A = [0, 1, 2, 3].map((k) => of.reduce((t, l) => t + l.Q[k] * (l.to - l.from), 0)), D = [0, 1, 2, 3].map((k) => of.reduce((t, l) => t + l.Q[k] * (l.to ** 3 - l.from ** 3) / 3, 0));
  const B = [0, 1, 2, 3].map((k) => of.reduce((t, l) => t + l.Q[k] * (l.to ** 2 - l.from ** 2) / 2, 0));
  if (B.some((b, k) => Math.abs(b) > 1e-9 * (Math.abs(A[k]) + Math.abs(A[0])) * h)) throw bad('the layers have to be the same above and below its middle: a plate that bends when it is stretched is not taken');
  if (!(A[0] * A[2] - A[1] * A[1] > 0)) throw bad('the layers leave the plate nothing to resist being stretched one of its two ways: layers have to lie both ways, or have an E2');
  // shear through the thickness, each way: S = D² / ∫ g²/G dz, where g(z) is the first moment, weighted by stiffness, of what lies above z
  const S = [0, 1].map((dir) => {
    const k = dir === 0 ? 0 : 2;
    let above = 0, energy = 0;
    for (const l of of) {
      const mid = (l.to + l.from) / 2, half = (l.to - l.from) / 2;
      for (const [x, w] of GAUSS3) { const z = mid + half * x, g = above + l.Q[k] * (l.to * l.to - z * z) / 2; energy += w * half * g * g / l.G[dir]; }
      above += l.Q[k] * (l.to * l.to - l.from * l.from) / 2;
    }
    return D[k] * D[k] / energy;
  });
  return { thickness: h, A: A as Laminate['A'], D: D as Laminate['D'], S: S as Laminate['S'] };
}
