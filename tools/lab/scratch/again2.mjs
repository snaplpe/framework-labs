import SIMD from '@dimforge/rapier3d-simd-compat'; import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor });
for (let k = 0; k < 12; k++) { sim.clear(); sim.addBlock([-1.25, 0.25, 0.5]); sim.addBlock([1.25, 0.25, 0.5]); const pl = sim.addMember('plank', [0, 0.53, 0.5]), b = sim.addBlock([0, 0.807, 0.5]); const tr = []; let top = 0, at = 0;
  for (let i = 0; i < 90 + k; i++) { sim.step(1 / 60); if (sim.objects.includes(pl)) { if (pl.maxUtil > top) { top = pl.maxUtil; at = i; } if (i < 24) tr.push((pl.maxUtil * 100).toFixed(0) + '/' + (b.v ? '' : '') + (1000 * (b.wp[1] - 0.807)).toFixed(1)); } }
  console.log(k, 'beat', sim.beat, 'peak', (top * 100).toFixed(0) + '% at', at, sim.objects.includes(pl) ? 'holds' : 'BROKE', tr.join(' ')); sim.events.length = 0; }
process.exit(0);
