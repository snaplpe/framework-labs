// node kb.mjs name [drop m] [load kind]: how a fitting takes a fall, joint by joint
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), [,, n, drop = '0', load] = process.argv, o = s.addBlock([0, SOLIDS[n].dims[1] / 2 + 0.002 + +drop, 0], undefined, n); const K = o.kit, P = K.spec.pieces;
const names = (c) => { const by = new Map(); for (const x of c.cells) { const z = K.zones[x.piece]; const k = P[z.piece].n; by.set(k, (by.get(k) ?? 0) + 1); } return [...by.keys()].join(' '); };
let seen = new Set(); for (let i = 0; i < 240; i++) { if (load && i === 60) s.addBlock([0, SOLIDS[n].dims[1] + 0.4, 0], undefined, load); s.step(1 / 60); if (i % 30 === 0) console.log(i, 'maxUtil', o.maxUtil.toFixed(2), 'touch', o.cs.length, 'force', o.cs.reduce((a, c) => a + c.F, 0).toFixed(0)); if (s.events.length) { for (const e of s.events) console.log(i, e.type, e.label, e.mat?.name ?? e.mat?.label ?? '', 'hard', (e.hard ?? 0).toFixed(1), 'v', (e.speed ?? 0).toFixed(1), 'at', (e.point ?? []).map((x) => x.toFixed(2)).join(',')); s.events.length = 0; } }
for (const c of s.objects) if (c.cells) console.log(names(c), '|', c.mass.toFixed(1), 'kg', c.wp.map((x) => x.toFixed(2)).join(','));
