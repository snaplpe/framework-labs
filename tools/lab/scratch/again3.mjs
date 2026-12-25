import SIMD from '@dimforge/rapier3d-simd-compat'; import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor });
for (let k = 0; k < 6; k++) { sim.clear(); const A = sim.addBlock([-1.25, 0.25, 0.5]), B = sim.addBlock([1.25, 0.25, 0.5]), pl = sim.addMember('plank', [0, 0.53, 0.5]), b = sim.addBlock([0, 0.807, 0.5]);
  for (let i = 0; i < 90 + k; i++) { sim.step(1 / 60); if (k === 5 && i > 8 && i < 16 && sim.objects.includes(pl)) { console.log(`-- ${i}: util ${(pl.maxUtil * 100).toFixed(0)}% y ${pl.wp[1].toFixed(4)} v ${pl.cl.v.map((x) => x.toFixed(2))} w ${pl.cl.w.map((x) => x.toFixed(2))} sag ${(1000 * (pl.sag ?? 0)).toFixed(1)} mid v ${(1000 * pl.v[pl.v.length >> 1]).toFixed(1)}`); for (const c of pl.cs) console.log('   ', c.other === A.id ? 'A' : c.other === B.id ? 'B' : c.other === b.id ? 'b' : c.other, 'at', c.p?.map((x) => x.toFixed(3)).join(','), 'f', c.f.map((x) => x.toFixed(0)).join(','), 'F', c.F.toFixed(0)); } } }
process.exit(0);
