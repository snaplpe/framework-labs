import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), n = process.argv[2] ?? 'planter', o = s.addBlock([0, SOLIDS[n].dims[1] / 2, 0], undefined, n);
for (let i = 0; i < 150; i++) { if (i === 60) { for (const q of s.objects) s.wake?.(q); o.body.wakeUp(); s.hazard = { step() {}, frame() { for (const q of s.objects) { q.ext.length = 0; q.body.resetForces(false); q.body.resetTorques(false); } } }; } s.step(1 / 60); if (i % 15 === 14 || s.events.length) console.log(i, 'util', (o.kitU ?? 0).toFixed(2), s.jointsOf(o).map((j) => `${j.a}-${j.b} ${j.use.toFixed(2)}/${j.T.toFixed(0)}`).join(' '), 'cs', o.cs.map((c) => c.F.toFixed(0) + '@' + c.p.map((x) => x.toFixed(2)).join(',')).join(' ')); for (const e of s.events.splice(0)) console.log('  ', i, e.type, e.label, e.mat?.name); }
process.exit(0);
