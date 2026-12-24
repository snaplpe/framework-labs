// node burst.mjs [names]: every joint let go at once. The pieces should drop, not be thrown apart.
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import { PIECES } from '../../../src/components/lab/engine/pieces.ts';
await SIMD.init(); const want = process.argv.slice(2);
for (const n of Object.keys(PIECES)) {
  if (!SOLIDS[n] || (want.length && !want.includes(n))) continue; const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), o = s.addBlock([0, SOLIDS[n].dims[1] / 2 + 0.002, 0], undefined, n); for (let i = 0; i < 20; i++) s.step(1 / 60);
  o.k = { ...o.k, s: 1e-7 }; let top = 0, who = '', got = 0; for (let i = 0; i < 14; i++) { s.step(1 / 60); got = Math.max(got, s.objects.length); for (const c of s.objects) { const v = c.body.linvel(), x = Math.hypot(v.x, v.z) + Math.max(0, v.y); if (x > top) { top = x; who = c.cells ? [...new Set(c.cells.map((q) => o.kit.spec.pieces[o.kit.zones[q.piece].piece].n))].join(' ') : c.label; } } }
  console.log(`${top > 0.6 ? 'BURSTS' : 'ok    '} ${n.padEnd(14)} ${got} of ${PIECES[n].pieces.length} pieces, fastest ${top.toFixed(2)} m/s ${top > 0.3 ? who.slice(0, 80) : ''}`);
}
process.exit(0);
