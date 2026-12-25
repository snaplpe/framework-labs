// Furniture and fittings: each stands as made, survives a small knock, and comes apart in a fall or under too much weight.   node kits.test.mjs [names]
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts'; import { PIECES } from '../../../src/components/lab/engine/pieces.ts';
await SIMD.init(); const fresh = () => createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), run = (s, t) => { for (let i = 0; i < t * 60; i++) s.step(1 / 60); }, want = process.argv.slice(2); let bad = 0;
const LOOSE = { dormer: 3, basin: 2, floor_lamp: 2, potted_tree: 2, timber_pack: 6 };          // what may come off in a drop of 5 cm: a bowl from its pedestal, a shade, a root ball, a board or two
const HUNG = new Set(['canopy', 'dish', 'wall_light', 'swan_neck', 'door_hood', 'dormer']);                          // (made to hang on a wall or to sit on a roof: nothing to stand on)
for (const n of Object.keys(PIECES)) {
  if (!SOLIDS[n] || (want.length && !want.includes(n))) continue; const h = SOLIDS[n].dims[1] / 2, out = []; let ok = true;
  if (!HUNG.has(n)) { const s = fresh(), o = s.addBlock([0, h + 0.002, 0], undefined, n); run(s, 3); const still = s.objects.includes(o) && !s.events.length, t = still ? o.body.translation() : { x: 9, y: 0, z: 0 }, tilt = still ? 2 * Math.hypot(o.body.rotation().x, o.body.rotation().z) : 9; out.push(still && Math.hypot(t.x, t.z) < 0.01 && tilt < 0.02 ? 'stands' : (ok = false, `DOES NOT STAND (${s.events.map((e) => e.type)} moved ${Math.hypot(t.x, t.z).toFixed(3)} tilt ${tilt.toFixed(2)})`)); }
  const drop = (H, tip = 0) => { const s = fresh(), q = { x: Math.sin(tip / 2), y: 0, z: Math.sin(tip / 3), w: 1 }, l = Math.hypot(q.x, q.z, 1); for (const k of ['x', 'z', 'w']) q[k] /= l; s.addBlock([0, (tip ? h * 1.2 + 0.1 : h) + H, 0], q, n); let fast = 0; for (let i = 0; i < 200; i++) { s.step(1 / 60); for (const o of s.objects) { const v = o.body.linvel(); fast = Math.max(fast, Math.hypot(v.x, v.y, v.z)); } } if (fast > Math.sqrt(2 * 9.81 * (H + 2 * h)) + 4) { ok = false; out.push(`FLIES (${fast.toFixed(0)} m/s)`); } if (s.events.some((e) => e.type === 'lost')) { ok = false; out.push('LOST SOME'); } return s.objects.length; };
  const small = drop(0.05); if (small > (LOOSE[n] ?? 1)) { ok = false; out.push('TOO WEAK'); }
  out.push(`from 5 cm: ${small}`, `1 m: ${drop(1, 0.3)}`, `4 m: ${drop(4, 0.5)} pieces`);
  { const s = fresh(), o = s.addBlock([0, h + 0.002, 0], undefined, n); run(s, 1); s.addBlock([0, 2 * h + 0.3, 0], undefined, 'steel_tonne'); run(s, 2.5); out.push(`a tonne on top: ${s.objects.length - 1}`); if (s.objects.includes(o) && PIECES[n].carry < 9000) { ok = false; out.push('CARRIES TOO MUCH'); } }
  if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${n.padEnd(14)} ${PIECES[n].pieces.length} pieces, ${PIECES[n].joints.length} joints, ${PIECES[n].mass} kg: ${out.join(' · ')}`);
}
console.log(bad ? `${bad} failed` : 'all fine'); process.exit(bad ? 1 : 0);
