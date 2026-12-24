import RAPIER from '/home/claude/framework-labs/node_modules/@dimforge/rapier3d-simd-compat/dist/rapier.mjs';
import { createSim } from '/home/claude/framework-labs/src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '/home/claude/framework-labs/src/components/lab/engine/parts.ts';
import { modern } from '/home/claude/framework-labs/src/components/lab/engine/prebuilt.ts';
await RAPIER.init(); const HOME = [-10.6, 0, -0.6];
for (const ax of [0, 2]) { const sim = createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), list = modern(HOME);
const made = list.map((p) => (p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); for (let i = 0; i < 120; i++) sim.step(1 / 60);
const watch = { gable: made.find((o) => o.kind === 'gable'), roof: made.find((o) => o.kind === 'roof_panel'), ridge: made.find((o) => o.kind === 'ridge_clay'), wall: made.filter((o) => o.kind === 'wall_render')[3], tile: made.find((o) => o.kind === 'pantiles') }, x0 = {}; for (const k in watch) x0[k] = [...watch[k].wp];
const rec = Object.fromEntries(Object.keys(watch).map((k) => [k, []])); let t = 0; const A = 0.003;
for (let i = 0; i < 150; i++) { t += 1 / 120; const s = Math.min(1, t / 0.02), g = [0, 0, 0]; g[ax] = A * s; sim.moveGround(g); sim.step(1 / 120); for (const k in watch) rec[k].push((watch[k].wp[ax] - x0[k][ax] - g[ax]) * 1000); }
for (const k in rec) { const r = rec[k]; let peaks = []; for (let i = 1; i < r.length - 1; i++) if (r[i] > r[i - 1] && r[i] >= r[i + 1] && r[i] > 0.01) peaks.push([i / 120, r[i]]); console.log('axis', ax, k.padEnd(6), r.slice(0, 40).map((x) => x.toFixed(2)).join(' '), '| peaks', peaks.slice(0, 5).map((p) => `${p[0].toFixed(3)}s ${p[1].toFixed(2)}mm`).join(', ')); } }
