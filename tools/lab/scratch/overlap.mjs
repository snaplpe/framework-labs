import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import * as P from '../../../src/components/lab/engine/prebuilt.ts';
await SIMD.init(); const f = (x, n = 1) => x.toFixed(n);
for (const [name, make] of [['house', P.house], ['modern', P.modern]]) {
  const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), list = make([-10.6, 0, -0.6]), made = list.map((p) => (p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
  sim.step(1 / 60); sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); sim.step(1 / 60);
  const out = new Map(); for (let i = 0; i < made.length; i++) for (let j = i + 1; j < made.length; j++) { let d = 0; for (const a of made[i].shapes) for (const b of made[j].shapes) { if (!a.c || !b.c) continue; const c = a.c.contactCollider(b.c, 0); if (c && c.distance < d) d = c.distance; } if (d < -0.004) { const k = `${made[i].label} x ${made[j].label}`, o = out.get(k) ?? { n: 0, d: 0, linked: 0 }; o.n++; o.d = Math.min(o.d, d); if (sim.links.some((l) => (l.a === made[i] && l.b === made[j]) || (l.b === made[i] && l.a === made[j]))) o.linked++; out.set(k, o); } }
  console.log(name, made.length, 'parts'); for (const [k, o] of [...out].sort((a, b) => a[1].d - b[1].d)) console.log('  ', f(-o.d * 1000), 'mm', k, 'x' + o.n, 'fixed', o.linked);
}
process.exit(0);
