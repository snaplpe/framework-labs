import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import { house } from '../../../src/components/lab/engine/prebuilt.ts';
await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = [], f = (x, n = 2) => x.toFixed(n), run = (t) => { for (let i = 0; i < t * 60; i++) sim.step(1 / 60); };
const PARTS = house([-10.6, 0, -0.6]); for (const p of PARTS) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
sim.assemble(made, undefined, made.filter((_, i) => PARTS[i].founded)); run(2); const w = made.find((o) => o.kind === 'window'), t = w.body.translation(); sim.grab(w);
for (let i = 0; i < 90; i++) { const k = Math.min(1, i / 40); sim.moveHeld([t.x + 1.5 * k, t.y + 0.22, t.z + 0.6 * k], t.y); sim.step(1 / 60); }
sim.release(); const was = new Map(); let shown = 0; const E = () => { let e = 0; for (const o of sim.objects) e += o.mass * (9.81 * o.wp[1] + 0.5 * Math.hypot(...o.cl.v) ** 2); return e; }; let e0 = E(); let peak = 0;
const B = +(process.argv[2] ?? 170); let was = new Map();
// how deep every whole roof panel and every whole wall are in one another, by the shapes themselves
const deep = () => { const out = []; const R = sim.objects.filter((o) => o.label === 'Tiled roof panel' && !o.cells), W = sim.objects.filter((o) => /Wall panel|Gable/.test(o.label) && !o.cells); for (const a of R) for (const b of W) { let d = 0; for (const x of a.shapes) for (const y of b.shapes) if (x.c && y.c) { const c = x.c.contactCollider(y.c, 0); if (c) d = Math.min(d, c.distance); } if (d < -0.02) out.push([`${a.id}x${b.id}`, d, a, b]); } return out; };
for (let i = 0; i < B; i++) { sim.step(1 / 60); const now = deep(); for (const [k, d, a, b] of now) { const w = was.get(k) ?? 0; if (d < w - 0.015) { was.set(k, d); const p = [...a.touch.values()].find((p) => p.a === b || p.b === b); console.log(i, k, a.label, 'in', b.label, f(-d * 1000, 0), 'mm', a.cl === b.cl ? 'same cluster of ' + a.cl.parts.length : `clusters of ${a.cl.parts.length} and ${b.cl.parts.length}${b.cl.anchored ? 'A' : ''}`, 'v', a.cl.v.map((q) => f(q)).join(','), 'and', b.cl.v.map((q) => f(q)).join(','), p ? `pair deep ${f(p.deep * 1000, 0)} ${p.felt ? 'felt' : 'new'}` : 'NO PAIR'); } } }
process.exit(0);
