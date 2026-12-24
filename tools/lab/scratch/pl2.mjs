import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts'; import { modern } from '../../../src/components/lab/engine/prebuilt.ts'; import { createHazard } from '../../../src/components/lab/engine/hazards.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const HOME = [-10.6, 0, -0.6], s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), list = modern(HOME), made = list.map((p) => (p.kind in SOLIDS ? s.addBlock(p.pos, p.quat, p.kind, p.scale) : s.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
s.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); const o = made.find((q) => q.kind === (process.argv[2] ?? 'planter')); const t0 = o.body.translation(); console.log('at', t0.x, t0.y, t0.z, 'links', o.links.length);
const show = (i) => console.log(i, 'v', Math.hypot(...Object.values(o.body.linvel())).toFixed(3), 'use', s.jointsOf(o).map((j) => j.use.toFixed(2)).join(' '), 'cs', o.cs.map((c) => `${c.other}:${c.F.toFixed(0)}@${c.p.map((x, k) => (x - [t0.x, 0, t0.z][k]).toFixed(2)).join(',')}`).join(' ').slice(0, 300), 'ext', o.ext.length, o.ext.reduce((a, e) => a + e.F, 0).toFixed(0));
for (let i = 0; i < 60; i++) { s.step(1 / 60); if (i % 20 === 19) show(i); for (const e of s.events.splice(0)) console.log('  ', i, e.type, e.label, e.mat?.name); }
s.hazard = createHazard(SIMD, s, { MATERIALS, SOLIDS }, { kind: process.argv[3] ?? 'flood', level: 0, heading: 0, floorY: 0, at: HOME });
for (let i = 0; i < +(process.argv[4] ?? 30); i++) { s.step(1 / 60); if (+(process.argv[5] ?? 0) <= i) show(i); for (const e of s.events.splice(0)) console.log('  ', i, e.type, e.label, e.mat?.name); }
process.exit(0);
