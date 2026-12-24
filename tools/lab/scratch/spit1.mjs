// watches a heap for pieces that are thrown out of it: node spit.mjs [seconds]
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts'; import { house } from '../../../src/components/lab/engine/prebuilt.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), list = house([-10.6, 0, -0.6]), made = list.map((p) => (p.kind in SOLIDS ? s.addBlock(p.pos, p.quat, p.kind, p.scale) : s.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
s.assemble(made, undefined, made.filter((_, i) => list[i].founded)); for (let i = 0; i < 120; i++) s.step(1 / 60);
const w = made.find((o) => o.kind === 'window'), t = w.body.translation(); s.grab(w); for (let i = 0; i < 90; i++) { const f = Math.min(1, i / 40); s.moveHeld([t.x + 1.5 * f, t.y + 0.22, t.z + 0.6 * f], t.y); s.step(1 / 60); } s.release();
const T0 = +(process.argv[2] ?? 40.7), T1 = +(process.argv[3] ?? 41.1), ids = (process.argv[4] ?? '1499,1571,1645,3').split(',').map(Number); let was = new Map();
for (let i = 0; i < 60 * T1; i++) { s.step(1 / 60); const ev = s.events.splice(0); if (i / 60 < T0) { if (i % 6 === 0) was = new Map(s.objects.map((o) => [o, [...o.wp]])); continue; }
  const far = []; for (const o of s.objects) { const p = was.get(o); if (p) { const d = Math.hypot(...o.wp.map((x, k) => x - p[k])); if (d > 0.15) far.push(`${o.label}#${o.id} ${o.mass.toFixed(2)}kg went ${d.toFixed(2)} v${Math.hypot(...Object.values(o.body.linvel())).toFixed(1)}`); } was.set(o, [...o.wp]); }
  console.log((i / 60).toFixed(3), 'objects', s.objects.length, 'events', ev.map((e) => `${e.type} ${e.label} ${(e.speed ?? 0).toFixed(1)}`).join(', '), far.length ? 'JUMPED ' + far.join(' ; ') : '');
  for (const o of s.objects) if (ids.includes(o.id)) { const v = o.body.linvel(), w = o.body.angvel(); console.log('    #' + o.id, o.label, 'at', o.wp.map((x) => x.toFixed(3)).join(','), 'v', [v.x, v.y, v.z].map((x) => x.toFixed(2)).join(','), 'w', Math.hypot(w.x, w.y, w.z).toFixed(1), o.cl.asleep ? 'asleep' : '', 'worn', o.cl.restless, 'cs', o.cs.length, o.cs.slice(0, 5).map((c) => `${c.other}:${c.F.toFixed(0)}`).join(' ')); } }
process.exit(0);
