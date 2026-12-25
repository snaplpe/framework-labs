// undo the fixings of every wall panel in turn, wait, fix it back: nothing should break
import SIMD from '@dimforge/rapier3d-simd-compat'; import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import * as PB from '../../../src/components/lab/engine/prebuilt.ts';
await SIMD.init(); const only = process.argv[2];
for (let n = 0; n < 40; n++) {
  const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), P = PB.modern([-10.6, 0, -0.6]), made = P.map((p) => (p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined))), walls = made.filter((o) => /^wall_/.test(o.kind) && o.kind !== 'wall_light'); if (n >= walls.length) break; if (only && +only !== n) continue;
  sim.assemble(made.filter((_, i) => !P[i].loose), undefined, made.filter((_, i) => P[i].founded)); for (let i = 0; i < 90; i++) sim.step(1 / 60); sim.events.length = 0; const w = walls[n], links = w.links.length; sim.detach(w); for (let i = 0; i < 120; i++) sim.step(1 / 60); const a = sim.events.map((e) => `${e.type} ${e.label ?? e.a ?? ''}`); sim.events.length = 0; const back = sim.attach(w).length; for (let i = 0; i < 180; i++) sim.step(1 / 60);
  console.log(n, w.kind, w.wp.map((x) => x.toFixed(1)).join(' '), 'links', links, '->', back, '| loose:', a.slice(0, 6).join(', ') || 'nothing', '| back:', sim.events.map((e) => `${e.type} ${e.label ?? e.a ?? ''}`).slice(0, 6).join(', ') || 'nothing'); sim.free?.();
}
process.exit(0);
