// does the physics library ever give up in the middle of a disaster? node panic.mjs kind level firstSeed count [seconds]
import SIMD from '@dimforge/rapier3d-simd-compat'; import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import * as PB from '../../../src/components/lab/engine/prebuilt.ts'; import { createHazard } from '../../../src/components/lab/engine/hazards.ts';
const [kind = 'earthquake', level = '3', first = '1', count = '10', secs = '18'] = process.argv.slice(2);
await SIMD.init(); const yaw = (a) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor });
for (let seed = +first; seed < +first + +count; seed++) {
  sim.clear(); sim.addBlock([-1.25, 0.25, 0.5]); sim.addBlock([1.25, 0.25, 0.5]); sim.addMember('plank', [0, 0.53, 0.5]); sim.addBlock([0, 0.807, 0.5]); sim.addMember('beam', [-0.4, 0.05, -1.7], yaw(0.22)); sim.addBlock([2.7, 0.25, -1.5], yaw(0.4)); sim.addMember('tube', [1.7, 0.03, 2.3], yaw(0.12)); sim.addMember('sheet', [-2.2, 0.01, 2.05], yaw(-0.08));
  const PARTS = PB.modern([-10.6, -0.04, -0.6]), made = PARTS.map((p) => (p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
  sim.assemble(made.filter((_, i) => !PARTS[i].loose), undefined, made.filter((_, i) => PARTS[i].founded)); made.forEach((o) => { o.lot = 1; }); for (let i = 0; i < 40; i++) sim.step(1 / 60);
  const h = createHazard(SIMD, sim, { MATERIALS, SOLIDS }, { kind, level: +level, heading: 0, floorY: -0.04, at: [-10.6, 0, 0], seed: seed * 7919 }); sim.hazard = h; let i = 0; const t0 = performance.now();
  try { for (; i < +secs * 60 && !h.done; i++) { sim.step(1 / 60); sim.events.length = 0; } console.log(`${kind} ${level} seed ${seed}: ${(i / 60).toFixed(1)} s, ${sim.objects.length} parts, ${((performance.now() - t0) / i).toFixed(1)} ms a step`); }
  catch (e) { console.log(`${kind} ${level} seed ${seed}: GAVE UP at ${(i / 60).toFixed(2)} s with ${sim.objects.length} parts: ${String(e.stack || e).slice(0, 900)}`); process.exit(1); }
  sim.hazard = null; h.stop();
}
process.exit(0);
