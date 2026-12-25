// does the start scene stand when it is built a second time, after the house has been carried and dropped? node again.mjs [carry 0|1]
import SIMD from '@dimforge/rapier3d-simd-compat'; import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import * as PB from '../../../src/components/lab/engine/prebuilt.ts';
const [carry = 1] = process.argv.slice(2).map(Number);
await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), yaw = (a) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
let made; const starter = () => { sim.clear(); sim.addBlock([-1.25, 0.25, 0.5]); sim.addBlock([1.25, 0.25, 0.5]); const pl = sim.addMember('plank', [0, 0.53, 0.5]); sim.addBlock([0, 0.807, 0.5]); sim.addMember('beam', [-0.4, 0.05, -1.7], yaw(0.22)); sim.addBlock([2.7, 0.25, -1.5], yaw(0.4)); sim.addMember('tube', [1.7, 0.03, 2.3], yaw(0.12)); sim.addMember('sheet', [-2.2, 0.01, 2.05], yaw(-0.08));
  const PARTS = PB.modern([-10.6, -0.04, -0.6]); made = PARTS.map((p) => (p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
  sim.assemble(made.filter((_, i) => !PARTS[i].loose), undefined, made.filter((_, i) => PARTS[i].founded)); made.forEach((o) => { o.lot = (made.lot = 1); }); return pl; };
const steps = (s) => { for (let i = 0; i < Math.round(s * 60); i++) sim.step(1 / 60); }, say = (t) => { console.log(t, '| parts', sim.objects.length, '| events', sim.events.map((e) => `${e.type}:${e.a ?? e.label}${e.b ? '/' + e.b : ''}`).slice(0, 8).join(' ')); sim.events.length = 0; };
let pl = starter(); steps(3); say('first'); console.log('plank', (pl.maxUtil * 100).toFixed(0) + '%');
if (carry) { const d = made.find((o) => o.kind === 'door'), t = [...d.wp]; sim.grab(d); for (let i = 1; i <= 20; i++) { sim.moveHeld([t[0] - 1.5 * i / 20, t[1] + 0.22, t[2]], t[1]); steps(1 / 30); } sim.release(); steps(4); say('carried'); }
for (let k = 0; k < 3; k++) { pl = starter(); for (let i = 0; i < 6; i++) { steps(0.5); if (sim.events.length) say(`again ${k} ${(i + 1) / 2} s`); } console.log(`again ${k}: plank`, sim.objects.includes(pl) ? (pl.maxUtil * 100).toFixed(0) + '%' : 'BROKEN', 'parts', sim.objects.length); }
process.exit(0);
