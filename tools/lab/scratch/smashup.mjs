// node smashup.mjs level seconds [kind]: a disaster run on the show house, with what the vehicles come to and how long each frame takes
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
import * as P from '../../../src/components/lab/engine/prebuilt.ts'; import * as Hz from '../../../src/components/lab/engine/hazards.ts';
await SIMD.init(); const cat = { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }, s = createSim(SIMD, cat), lv = +(process.argv[2] ?? 1), secs = +(process.argv[3] ?? 6), kind = process.argv[4] ?? 'cars', f = (x, n = 1) => x.toFixed(n);
const HOME = [-10.6, 0, -0.6], list = P.modern(HOME), made = list.map((p) => (p.kind in SOLIDS ? s.addBlock(p.pos, p.quat, p.kind, p.scale) : s.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
s.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); for (let i = 0; i < 60; i++) s.step(1 / 60); s.events.length = 0;
const run = Hz.createHazard(SIMD, s, { MATERIALS, SOLIDS }, { kind, level: lv, heading: +(process.argv[5] ?? 0), floorY: 0, at: HOME }); s.hazard = run;
let worst = 0, sum = 0, n = 0; const t0 = performance.now(), kinds = {};
for (let i = 0; i < secs * 60 && !run.done; i++) { const a = performance.now(); s.step(1 / 60); const ms = performance.now() - a; worst = Math.max(worst, ms); sum += ms; n++; while (s.events.length) { const e = s.events.shift(); kinds[e.type] = (kinds[e.type] ?? 0) + 1; }
  if (i % 30 === 0) { const cs = s.objects.filter((o) => o.car); console.log(f(i / 60), 'ms', f(sum / n), 'parts', s.objects.length, '|', cs.map((o) => `${o.car.kind.slice(4)} ${f(Math.hypot(...o.cl.v) * 3.6, 0)}km/h at ${f(o.wp[0])},${f(o.wp[1])},${f(o.wp[2])} in ${f(Math.max(...o.car.cells.map((c) => Math.max(c.d[0], c.d[4], c.d[5]))), 2)} roof ${f(Math.max(...o.car.cells.map((c) => c.d[2])), 2)} ${f(o.mass, 0)}/${f(o.car.mass, 0)}kg`).join(' | ')); sum = 0; n = 0; } }
console.log('worst frame', f(worst), 'ms; events', kinds); const R0 = run.readout ? run.readout() : []; console.log(R0.map((r) => r.join(': ')).join('\n')); process.exit(0);
