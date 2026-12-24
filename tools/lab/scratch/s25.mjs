import SIMD from '@dimforge/rapier3d-simd-compat';
globalThis.DBG = 1;
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import { house } from '../../../src/components/lab/engine/prebuilt.ts';
await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = [], f = (x, n = 2) => x.toFixed(n), run = (t) => { for (let i = 0; i < t * 60; i++) sim.step(1 / 60); };
const PARTS = house([-10.6, 0, -0.6]); for (const p of PARTS) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
sim.assemble(made, undefined, made.filter((_, i) => PARTS[i].founded)); run(2); const w = made.find((o) => o.kind === 'window'), t = w.body.translation(); sim.grab(w);
for (let i = 0; i < 90; i++) { const k = Math.min(1, i / 40); sim.moveHeld([t.x + 1.5 * k, t.y + 0.22, t.z + 0.6 * k], t.y); sim.step(1 / 60); }
sim.release(); const was = new Map(); let shown = 0; const E = () => { let e = 0; for (const o of sim.objects) e += o.mass * (9.81 * o.wp[1] + 0.5 * Math.hypot(...o.cl.v) ** 2); return e; }; let e0 = E(); let peak = 0;
for (let i = 0; i < 1200; i++) {
  sim.step(1 / 60); const e = E(); if (e > e0 + 300 && shown < 60) console.log('frame', i, 'energy up by', f((e - e0) / 1000, 2), 'kJ of', f(e / 1000, 0)); e0 = e;
  for (const o of sim.objects) { const v = Math.hypot(...o.cl.v), u = was.get(o.id) ?? 0; if (v > Math.max(6, peak * 0.9) && v > u + 1.2 && o.mass > (+process.argv[2] || 1) && shown < 60) { shown++; peak = Math.max(peak, v); console.log(i, o.label, `${f(o.mass, 1)}kg #${o.id} v ${f(u)} -> ${f(v)} [${o.cl.v.map((x) => f(x, 1))}] at ${o.wp.map((x) => f(x, 1))} parts ${o.cl.parts.length} touch`, o.cs.slice(0, 4).map((c) => { const q = sim.objects.find((x) => x.id === c.other); return `${q ? q.label + ' ' + f(q.mass, 0) + 'kg v' + f(Math.hypot(...q.cl.v), 1) : c.other} F${f(c.F / 1000, 1)}kN deep ${f((c.deep ?? 0) * 1000, 0)}mm`; }).join(' | ')); } was.set(o.id, v); }
}
let far = 0, fast = 0; for (const o of sim.objects) { far = Math.max(far, Math.hypot(o.wp[0] + 10.6, o.wp[2] + 0.6)); } console.log('peak', f(peak), 'far', f(far)); process.exit(0);
