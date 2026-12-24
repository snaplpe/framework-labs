import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), n = process.argv[2] ?? 'dining_chair', o = s.addBlock([0, SOLIDS[n].dims[1] / 2 + 0.003, 0], undefined, n), DT = s.world.timestep; const cols = []; s.world.forEachCollider((c) => cols.push(c));
console.log('timestep', DT, 'colliders', cols.length, 'weight', (o.mass * 9.81).toFixed(1));
for (let i = 0; i < 90; i++) { s.step(1 / 60); if (i % 6 && i > 12) continue; let raw = 0, list = []; for (let a = 0; a < cols.length; a++) for (let b = a + 1; b < cols.length; b++) s.world.contactPair(cols[a], cols[b], (m, f) => { let F = 0; for (let k = 0; k < m.numContacts(); k++) F += m.contactImpulse(k) / DT; raw += F * Math.abs(m.normal().y); list.push(`${a}-${b}:${m.numContacts()}/${m.numSolverContacts()} ${F.toFixed(0)}N`); });
  let mine = 0; const pairs = []; o.touch.forEach((p) => { mine += p.F; pairs.push(`${p.F.toFixed(0)}${p.felt ? '' : '?'}`); }); console.log(i, 'raw', raw.toFixed(0), list.join(' '), '| touch', o.touch.size, mine.toFixed(0), pairs.join(' '), '| cs', o.cs.reduce((x, c) => x + c.F, 0).toFixed(0), 'load', (o.load * 2).toFixed(0), o.cl.asleep ? 'asleep' : ''); }
process.exit(0);
