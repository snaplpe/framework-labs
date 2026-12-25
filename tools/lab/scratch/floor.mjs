// every piece of furniture on a springy upper floor: does it stay whole?
import SIMD from '@dimforge/rapier3d-simd-compat'; import { createSim } from '../../../src/components/lab/engine/sim.ts'; import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor, CATALOGUE } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const want = process.argv.slice(2), IN = new Set(['Living room', 'Kitchen and dining', 'Bedroom, bathroom and stairs', 'Garden', 'Tall buildings']); const q = { x: 0, y: 0, z: 0, w: 1 }, s2 = Math.SQRT1_2; let bad = 0;
for (const t of CATALOGUE) for (const g of t.groups) if (IN.has(g.name)) for (const k of g.kinds) {
  if (!SOLIDS[k] || (want.length && !want.includes(k)) || /stairs|inner_door|bay|lobby|strip|wall_cab|radiator|mast|parasol/.test(k)) continue;
  const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), up = { x: 0, y: 0, z: s2, w: s2 }; const parts = [], posts = [];
  for (const z of [-2.5, 2.5]) for (const x of [-1.2, 0, 1.2]) { const p = s.addMember('wall_render', [x, 1.2, z], { x: 0.5, y: 0.5, z: 0.5, w: 0.5 }, 2.4); parts.push(p); posts.push(p); }
  for (const x of [-1.2, 0, 1.2]) parts.push(s.addMember('clt', [x, 2.48, 0], { x: 0, y: -s2, z: 0, w: s2 }, 5.14, null, 0, [1.6, 1]));
  s.assemble(parts, undefined, posts); const d = SOLIDS[k].dims, o = s.addBlock([0.1, 2.56 + d[1] / 2 + 0.001, 0.2], undefined, k); let ev = [], top = 0; for (let i = 0; i < 300; i++) { s.step(1 / 60); if (s.objects.includes(o) && i > 30) top = Math.max(top, o.maxUtil); for (const e of s.events.splice(0)) ev.push(`${e.type}@${(i / 60).toFixed(1)}`); }
  const still = s.objects.includes(o), m = still ? Math.hypot(o.wp[0] - 0.1, o.wp[2] - 0.2) : 9; const ok = still && !ev.length && m < 0.02 && top < 0.8; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${k}: used ${(top * 100).toFixed(0)}%, moved ${(m * 1000).toFixed(0)} mm ${ev.slice(0, 5)}`);
}
console.log(bad ? `${bad} failed` : 'all fine');
