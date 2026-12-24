import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts'; import { PIECES } from '../../../src/components/lab/engine/pieces.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor });
for (const k of ['car_sedan', 'tv', 'bookshelf']) { const o = s.addBlock([0, 1, 0], undefined, k), P = PIECES[k], K = o.kit ?? o.cells; console.log(k, o.mass, Object.keys(o).filter((x) => /kit|cell|from/.test(x)));
  const cells = o.kit?.cells ?? o.cells; if (cells) { const by = P.pieces.map(() => 0); for (const c of cells) by[c.piece ?? c.zone] += c.m ?? 0; P.pieces.forEach((p, i) => { if (Math.abs(by[i] - p.m) > 0.01 * p.m + 0.02) console.log('  ', p.n, 'table', p.m, 'cells', by[i].toFixed(2), 'hulls', p.h.length); }); } }
process.exit(0);
