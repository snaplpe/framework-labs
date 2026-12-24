import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), n = process.argv[2] ?? 'dining_table'; const o = s.addBlock([0, SOLIDS[n].dims[1] / 2 + 0.001, 0], undefined, n); s.anchor ? s.anchor(o) : s.attach(o); console.log(s.links.length, 'links');
for (let i = 0; i < 90; i++) { s.step(1 / 60); if (i < 30 && i % 3 === 0) console.log(i, 'util', (o.kitU ?? 0).toFixed(2), 'load', s.links.map((l) => l.Fi.map((x) => x.toFixed(0)).join('/')).join(' '), 'M', s.links.map((l) => l.Mi.map((x) => x.toFixed(0)).join('/')).join(' ')); for (const e of s.events) console.log((i / 60).toFixed(2), e.type, e.label, (e.point ?? []).map((x) => x.toFixed(2)).join(',')); s.events.length = 0; }
