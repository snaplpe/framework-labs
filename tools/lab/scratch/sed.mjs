import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import { PIECES } from '../../../src/components/lab/engine/pieces.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor });
for (const k of ['car_sedan', 'car_hatch', 'tv']) { const o = s.addBlock([0, 1, 0], undefined, k), P = PIECES[k]; console.log(k, 'mass', o.mass, 'pieces', P.pieces.reduce((a, p) => a + p.m, 0), 'spec', P.mass, 'left', o.car?.left && [...o.car.left].length, P.pieces.length, 'car.mass', o.car?.mass);
  if (o.car) { const has = new Set(P.joints.flatMap((j) => [j.a, j.b])); console.log('unjointed', P.pieces.map((p, i) => [p.n, i, p.m]).filter(([n, i]) => !has.has(i) && !has.has(n)).map((x) => x.join(':')).join(', ')); } }
process.exit(0);
