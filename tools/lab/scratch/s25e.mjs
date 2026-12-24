import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import { house } from '../../../src/components/lab/engine/prebuilt.ts';
await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = [], f = (x, n = 2) => x.toFixed(n), run = (t) => { for (let i = 0; i < t * 60; i++) sim.step(1 / 60); };
const PARTS = house([-10.6, 0, -0.6]); for (const p of PARTS) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
sim.assemble(made, undefined, made.filter((_, i) => PARTS[i].founded)); run(2); const w = made.find((o) => o.kind === 'window'), t = w.body.translation(); sim.grab(w);
for (let i = 0; i < 90; i++) { const k = Math.min(1, i / 40); sim.moveHeld([t.x + 1.5 * k, t.y + 0.22, t.z + 0.6 * k], t.y); sim.step(1 / 60); }
sim.release(); const was = new Map(); let shown = 0; const E = () => { let e = 0; for (const o of sim.objects) e += o.mass * (9.81 * o.wp[1] + 0.5 * Math.hypot(...o.cl.v) ** 2); return e; }; let e0 = E(); let peak = 0;
const A = +(process.argv[2] ?? 150), B = +(process.argv[3] ?? 170);
for (let i = 0; i < B; i++) { sim.step(1 / 60); if (i < A) continue; const seen = new Set();
  for (const o of sim.objects) o.touch.forEach((p) => { if (seen.has(p) || !p.a || !p.b || p.deep < 0.12) return; seen.add(p); let d = 0; for (const x of p.a.shapes) for (const y of p.b.shapes) if (x.c && y.c) { const c = x.c.contactCollider(y.c, 0); if (c) d = Math.min(d, c.distance); }
    if (p.a.mass > 30 && p.b.mass > 30) console.log(i, `${p.a.label}#${p.a.id}${p.a.cells ? ' piece' : ''} ${f(p.a.mass, 0)}kg`, 'x', `${p.b.label}#${p.b.id}${p.b.cells ? ' piece' : ''} ${f(p.b.mass, 0)}kg`, 'deep by the pair', f(p.deep * 1000, 0), 'by the shapes', f(-d * 1000, 0), p.felt ? 'felt' : 'new', p.a.cl === p.b.cl ? 'same' : `${p.a.cl.parts.length}/${p.b.cl.parts.length}`); }); }
process.exit(0);
