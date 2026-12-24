import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
import * as Hz from '../../../src/components/lab/engine/hazards.ts';
await SIMD.init(); const cat = { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }, s = createSim(SIMD, cat), f = (x, n = 2) => x.toFixed(n);
s.addBlock([0, 0.2, 60], undefined, 'block');
const run = Hz.createHazard(SIMD, s, { MATERIALS, SOLIDS }, { kind: 'cars', level: 2, heading: 0, floorY: 0, at: [-10, 0, 0] }); s.hazard = run;
for (let i = 0; i < 12 * 60 && !run.done; i++) { s.step(1 / 60); s.events.length = 0; if (i % 30 === 0) console.log(f(i / 60, 1), s.objects.filter((o) => o.car).map((o) => `${o.car.kind.slice(4)} x ${f(o.wp[0], 0)} y ${f(o.wp[1])} v ${f(Math.hypot(...o.cl.v) * 3.6, 0)} w ${o.car.wheels.map((w) => (w.on ? 1 : 0)).join('')} ${o.car.way ? 'way' : '-'}`).join(' | ')); }
process.exit(0);
