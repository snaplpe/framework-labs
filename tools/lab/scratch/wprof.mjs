import RAPIER from '/home/claude/framework-labs/node_modules/@dimforge/rapier3d-simd-compat/dist/rapier.mjs';
import { createSim } from '/home/claude/framework-labs/src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '/home/claude/framework-labs/src/components/lab/engine/parts.ts';
import { modern } from '/home/claude/framework-labs/src/components/lab/engine/prebuilt.ts';
import { createHazard } from '/home/claude/framework-labs/src/components/lab/engine/hazards.ts';
await RAPIER.init(); const HOME = [-10.6, 0, -0.6], [kind = 'flood', level = '3', secs = '8'] = process.argv.slice(2);
const sim = createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), list = modern(HOME);
const made = list.map((p) => (p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); for (let i = 0; i < 60; i++) sim.step(1 / 60);
const h = createHazard(RAPIER, sim, { MATERIALS, SOLIDS }, { kind, level: +level, heading: 0, floorY: 0, at: HOME }); sim.hazard = h; let hz = 0, ws = 0, all = 0, n = 0; const f0 = h.frame, w0 = sim.world.step.bind(sim.world); h.frame = (dt) => { const t = performance.now(); f0(dt); hz += performance.now() - t; }; sim.world.step = (q) => { const t = performance.now(); w0(q); ws += performance.now() - t; };
for (let i = 0; i < +secs * 60; i++) { const t = performance.now(); sim.step(1 / 60); all += performance.now() - t; n++; if (n === 60) { console.log(`${((i + 1) / 60).toFixed(0)} s: all ${(all / n).toFixed(1)} ms, disaster ${(hz / n).toFixed(1)}, rapier ${(ws / n).toFixed(1)}, rest ${((all - hz - ws) / n).toFixed(1)} | ${sim.objects.length} parts ${sim.objects.filter((o) => o.cells).length} pieces`); hz = ws = all = n = 0; } }
