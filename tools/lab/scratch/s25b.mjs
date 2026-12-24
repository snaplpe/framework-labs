import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import { house } from '../../../src/components/lab/engine/prebuilt.ts';
await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = [], f = (x, n = 2) => x.toFixed(n), run = (t) => { for (let i = 0; i < t * 60; i++) sim.step(1 / 60); };
const PARTS = house([-10.6, 0, -0.6]); for (const p of PARTS) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
sim.assemble(made, undefined, made.filter((_, i) => PARTS[i].founded)); run(2); const w = made.find((o) => o.kind === 'window'), t = w.body.translation(); sim.grab(w);
for (let i = 0; i < 90; i++) { const k = Math.min(1, i / 40); sim.moveHeld([t.x + 1.5 * k, t.y + 0.22, t.z + 0.6 * k], t.y); sim.step(1 / 60); }
sim.release(); const was = new Map(); let shown = 0; const E = () => { let e = 0; for (const o of sim.objects) e += o.mass * (9.81 * o.wp[1] + 0.5 * Math.hypot(...o.cl.v) ** 2); return e; }; let e0 = E(); let peak = 0;
const ew = new Map(), en = (o) => o.mass * 9.81 * o.wp[1] + 0.5 * o.mass * Math.hypot(...o.cl.v) ** 2;
const A = +(process.argv[2] ?? 335), B = +(process.argv[3] ?? 380);
for (let i = 0; i < B; i++) {
  sim.step(1 / 60); const list = [];
  for (const o of sim.objects) { const e = en(o); if (ew.has(o.id)) list.push([e - ew.get(o.id), o]); ew.set(o.id, e); }
  if (i < A || i % (+process.argv[4] || 4)) continue; list.sort((a, b) => b[0] - a[0]); console.log('frame', i, 'sum', f(list.reduce((a, x) => a + x[0], 0) / 1000), 'kJ');
  const by = new Map(); for (const [d, o] of list) { const k = o.cl; const x = by.get(k) ?? { d: 0, m: 0, n: 0, o }; x.d += d; x.m += o.mass; x.n++; by.set(k, x); }
  for (const x of [...by.values()].sort((a, b) => b.d - a.d).slice(0, 2)) { const c = x.o.cl; console.log('   cluster', x.o.label, 'of', x.n, 'parts', f(x.m, 0), 'kg gained', f(x.d / 1000), 'kJ v', c.v.map((q) => f(q)).join(','), 'w', c.w.map((q) => f(q)).join(','), 'at', c.t.map((q) => f(q)).join(','), c.anchored ? 'anchored' : '');
    const cs = []; for (const o of c.parts) for (const q of o.cs) { const z = sim.objects.find((y) => y.id === q.other); if (z?.cl !== c) cs.push([q.F, `${o.label} <- ${z ? z.label + ' ' + f(z.mass, 0) + 'kg v' + z.cl.v.map((y) => f(y, 1)).join(',') : q.other} F ${q.f.map((y) => f(y / 1000, 1))} at ${q.p.map((y) => f(y))} deep ${f((q.deep ?? 0) * 1000, 0)}`]); } cs.sort((a, b) => b[0] - a[0]); for (const q of cs.slice(0, 5)) console.log('        ', q[1]); }
}
process.exit(0);
