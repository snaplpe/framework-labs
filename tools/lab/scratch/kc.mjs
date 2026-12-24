import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor });
for (const k of ['stairs', 'dining_table', 'sofa', 'bed']) { s.clear(); const o = s.addBlock([0, 0, 0], undefined, k); o.body.setTranslation({ x: 0, y: o.half[1] + 0.002, z: 0 }, true); const l = []; for (let i = 0; i < 60; i++) { s.step(1 / 60); if (i % 12 === 0) l.push(s.objects[0].wp[1].toFixed(3) + '/' + s.objects.length + '/' + s.objects[0].cs.length); } console.log(k, o.half[1].toFixed(3), l.join(' ')); }
