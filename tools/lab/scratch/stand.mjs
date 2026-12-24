// what happens in the ready-made house when it is left alone
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor, isSolidKind } from '../../../src/components/lab/engine/parts.ts'; import * as P from '../../../src/components/lab/engine/prebuilt.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }); const list = P.PREBUILT.house.build([0, 0, 0]), made = list.map((p) => isSolidKind(p.kind) ? s.addBlock(p.pos, p.quat, p.kind, p.scale) : s.addMember(p.kind, p.pos, p.quat, p.L, null, 0, p.scale?.slice(1)));
s.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); const at = made.map((o) => [...o.wp]); let t = 0; const n0 = s.links.length;
for (let i = 0; i < 300; i++) { const a = performance.now(); s.step(1 / 60); const q = performance.now() - a; t += q; if (i % 50 === 49) console.log('frame', i + 1, q.toFixed(2), 'ms');  for (const e of s.events) console.log((i / 60).toFixed(2), e.type, e.label ?? e.a, e.b ?? '', (e.point ?? []).map((x) => x.toFixed(2)).join(',')); s.events.length = 0; }
made.forEach((o, i) => { const d = Math.hypot(...o.wp.map((x, k) => x - at[i][k])); if (d > 0.01) console.log(o.label, 'moved', d.toFixed(3), s.objects.includes(o) ? '' : 'gone', at[i].map((x) => x.toFixed(2)).join(',')); }); console.log(made.length, 'parts', n0, 'fixings', (t / 300).toFixed(2), 'ms a frame');
