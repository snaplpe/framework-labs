import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import { house } from '../../../src/components/lab/engine/prebuilt.ts';
await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = [], f = (x, n = 2) => x.toFixed(n), run = (t) => { for (let i = 0; i < t * 60; i++) sim.step(1 / 60); };
const PARTS = house([-10.6, 0, -0.6]); for (const p of PARTS) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
sim.assemble(made, undefined, made.filter((_, i) => PARTS[i].founded)); run(2); const w = made.find((o) => o.kind === 'window'), t = w.body.translation(); sim.grab(w);
for (let i = 0; i < 90; i++) { const k = Math.min(1, i / 40); sim.moveHeld([t.x + 1.5 * k, t.y + 0.22, t.z + 0.6 * k], t.y); sim.step(1 / 60); }
sim.release(); const was = new Map(); let shown = 0; const E = () => { let e = 0; for (const o of sim.objects) e += o.mass * (9.81 * o.wp[1] + 0.5 * Math.hypot(...o.cl.v) ** 2); return e; }; let e0 = E(); let peak = 0;
const A = +(process.argv[2] ?? 100), B = +(process.argv[3] ?? 170), ST = +(process.argv[4] ?? 4), len = (v) => Math.hypot(...v);
for (let i = 0; i < B; i++) { sim.step(1 / 60); if (i < A || i % ST) continue; const by = new Map(); for (const o of sim.objects) { const x = by.get(o.cl) ?? { d: 0, o }; const d = o.dp ? len(o.dp.map((q, k) => q - o.lp[k])) : 0; if (d > x.d) { x.d = d; x.o = o; } by.set(o.cl, x); }
  const l = [...by.entries()].filter(([c, x]) => c.parts.length > 1 && x.d > 0.01).sort((a, b) => b[1].d - a[1].d).slice(0, 3); console.log(i, l.map(([c, x]) => `${c.parts.length} parts ${f(c.m, 0)}kg: ${x.o.label}#${x.o.id} shifted ${f(x.d * 1000, 0)} mm [${x.o.dp.map((q, k) => f((q - x.o.lp[k]) * 1000, 0))}] with ${sim.links.filter((k) => k.a === x.o || k.b === x.o).map((k) => `${(k.a === x.o ? k.b : k.a)?.label.slice(0, 14)}#${(k.a === x.o ? k.b : k.a)?.id} ${f(k.util)}`).join(',')}`).join(' || ')); }
process.exit(0);
