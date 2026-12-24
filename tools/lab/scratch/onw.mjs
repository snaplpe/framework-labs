import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), w = s.addBlock([0, 0.6, 0], undefined, 'window'), run = (t) => { for (let i = 0; i < t * 60; i++) { s.step(1 / 60); for (const e of s.events.splice(0)) console.log(i, e.type, e.label, e.mat?.name); } };
const show = (t) => console.log(t, 'use', w.maxUtil.toFixed(2), 'load', w.load.toFixed(0), 'carry', w.kit.spec.carry, s.jointsOf(w).sort((a, b) => b.use - a.use).slice(0, 6).map((j) => `${j.a}-${j.b} ${j.use.toFixed(2)}/${j.T}`).join(' | '), 'panes', s.panesOf(w).map((g) => `${g.was.toFixed(0)}/${g.cap.toFixed(0)} edge ${g.edge.map((e) => e.map((x) => x.toFixed(0)).join('/')).join(' ')}`).join(' ; '));
run(2); show('alone'); s.addBlock([0, 1.2 + 0.07, 0], undefined, 'weight20'); for (let i = 0; i < 12; i++) { run(0.05); show('20 kg ' + i); } run(3); show('20 kg');
process.exit(0);
