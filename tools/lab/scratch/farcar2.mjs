import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const cat = { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }, s = createSim(SIMD, cat), f = (x, n = 2) => x.toFixed(n);
const mk = (k, y) => { const o = s.addBlock([70, y, k * 6], undefined, k ? 'car_sedan' : 'block'); o.body.setLinvel({ x: 25, y: 0, z: 0 }, true); return o; }; const c = mk(1, 0.72), b = mk(0, 0.12);
for (let i = 0; i < 240; i++) { s.step(1 / 60); s.events.length = 0; if (i % 12 === 0) console.log(f(i / 60, 1), 'car', c.wp.map((x) => f(x)).join(' '), 'v', c.cl.v.map((x) => f(x)).join(' '), '| block', b.wp.map((x) => f(x)).join(' '), 'v', b.cl.v.map((x) => f(x)).join(' ')); }
process.exit(0);
