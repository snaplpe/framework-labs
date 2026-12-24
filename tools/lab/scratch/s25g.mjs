import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import { house } from '../../../src/components/lab/engine/prebuilt.ts';
await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = [], f = (x, n = 2) => x.toFixed(n), run = (t) => { for (let i = 0; i < t * 60; i++) sim.step(1 / 60); };
const PARTS = house([-10.6, 0, -0.6]); for (const p of PARTS) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
sim.assemble(made, undefined, made.filter((_, i) => PARTS[i].founded)); run(2); const w = made.find((o) => o.kind === 'window'), t = w.body.translation(); sim.grab(w);
for (let i = 0; i < 90; i++) { const k = Math.min(1, i / 40); sim.moveHeld([t.x + 1.5 * k, t.y + 0.22, t.z + 0.6 * k], t.y); sim.step(1 / 60); }
sim.release(); const was = new Map(); let shown = 0; const E = () => { let e = 0; for (const o of sim.objects) e += o.mass * (9.81 * o.wp[1] + 0.5 * Math.hypot(...o.cl.v) ** 2); return e; }; let e0 = E(); let peak = 0;
const A = +(process.argv[2] ?? 130), B = +(process.argv[3] ?? 136); let on = false, row = '';
globalThis.TR = (k, cls) => { if (!on) return; let c = null; cls.forEach((x) => { if (!c || x.m > c.m) c = x; }); if (k === 'start') { console.log(row); row = ''; } row += ` ${k} y ${f(c.t[1], 4)} v ${f(c.v[1], 4)} |`; if (k === 'start') row += ` ${c.parts.length} parts ${c.asleep ? 'asleep' : ''} `; };
globalThis.TRC = (x) => { if (on) row += '\n' + x + '\n'; };
for (let i = 0; i < B; i++) { on = i >= A; if (on) row += ` #${i}`; sim.step(1 / 60); } console.log(row); process.exit(0);
