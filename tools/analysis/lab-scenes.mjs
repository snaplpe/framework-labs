// Builds the lab's ready-made buildings headless, fixes them together the way the lab does, and writes the saved scene.
import SIMD from '@dimforge/rapier3d-simd-compat';
import { writeFileSync } from 'node:fs';
import { createSim } from '../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../src/components/lab/engine/parts.ts';
import { PREBUILT } from '../../src/components/lab/engine/prebuilt.ts';
import { save } from '../../src/components/lab/engine/state.ts';
await SIMD.init();
console.log('prebuilt:', Object.keys(PREBUILT).join(', '));
for (const [name, entry] of Object.entries(PREBUILT)) {
  const make = entry.build;
  if (typeof make !== 'function') { console.log(name, 'keys', Object.keys(entry)); continue; }
  const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), list = make([0, 0, 0]);
  const made = list.map((p) => (p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
  sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded));
  for (let i = 0; i < 90; i++) sim.step(1 / 60);
  const { state } = save(sim);
  writeFileSync(`/home/claude/solver/lab/${name}.json`, JSON.stringify(state));
  const kinds = {}; for (const p of state.parts) kinds[p.kind] = (kinds[p.kind] ?? 0) + 1;
  console.log(name, 'parts', state.parts.length, 'links', state.links.length, 'to ground', state.links.filter((l) => l.b < 0).length);
  console.log('  kinds', JSON.stringify(kinds));
}
