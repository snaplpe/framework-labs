import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import { house } from '../../../src/components/lab/engine/prebuilt.ts';
await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = [], f = (x, n = 2) => x.toFixed(n), run = (t) => { for (let i = 0; i < t * 60; i++) sim.step(1 / 60); };
const PARTS = house([-10.6, 0, -0.6]); for (const p of PARTS) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
sim.assemble(made, undefined, made.filter((_, i) => PARTS[i].founded)); run(2); const w = made.find((o) => o.kind === 'window'), t = w.body.translation(); sim.grab(w);
for (let i = 0; i < 90; i++) { const k = Math.min(1, i / 40); sim.moveHeld([t.x + 1.5 * k, t.y + 0.22, t.z + 0.6 * k], t.y); sim.step(1 / 60); }
sim.release(); const was = new Map(); let shown = 0; const E = () => { let e = 0; for (const o of sim.objects) e += o.mass * (9.81 * o.wp[1] + 0.5 * Math.hypot(...o.cl.v) ** 2); return e; }; let e0 = E(); let peak = 0;
const A = +(process.argv[2] ?? 100), B = +(process.argv[3] ?? 170), ST = +(process.argv[4] ?? 4), seen = new Set();
for (let i = 0; i < B; i++) {
  sim.step(1 / 60); for (const e of sim.events.splice(0)) if (i > A - 40 && (e.type === 'unlink')) console.log(i, 'unlink', e.a, 'from', e.b, e.how, f(e.force / 1000, 1), 'kN');
  if (i < A || i % ST) continue; const roofs = sim.objects.filter((o) => o.label === 'Tiled roof panel' && !o.cells), cls = [...new Set(roofs.map((o) => o.cl))].filter((c) => c.parts.length > 1);
  for (const c of cls) { const list = []; for (const o of c.parts) o.touch.forEach((p) => { const m = p.a === o ? p.b : p.a; if (m && m.cl !== c && m.mass > 60) list.push(`${o.label.slice(0, 9)}#${o.id} on ${m.label.slice(0, 18)}#${m.id} of ${m.cl.parts.length}${m.cl.anchored ? 'A' : ''} deep ${f(p.deep * 1000, 0)} ${p.felt ? 'felt' : 'new'}`); }); console.log('frame', i, 'roof of', c.parts.length, f(c.m, 0), 'kg y', f(c.parts.find((o) => o.label === 'Tiled roof panel').wp[1]), 'v', c.v.map((q) => f(q)).join(','), c.anchored ? 'anchored' : '', '|', list.slice(0, 7).join(' ; ')); }
}
process.exit(0);
