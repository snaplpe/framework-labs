// The lab out in the open: the lie of the land, and what floats and what sinks. Run: node tools/lab/tests/land.test.mjs
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
import { createCalm, createDisplacer } from '../../../src/components/lab/engine/calm.ts';
import { createHazard } from '../../../src/components/lab/engine/hazards.ts';
import { house } from '../../../src/components/lab/engine/prebuilt.ts';
await RAPIER.init(); let failed = 0;
const check = (name, got, want, tol) => { const ok = Math.abs(got - want) <= tol; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${got.toFixed(3)} (expected ${want.toFixed(3)} +/- ${tol})`); };
const yes = (name, cond, note = '') => { if (!cond) failed++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${note ? ': ' + note : ''}`); };
const fresh = () => createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), run = (sim, s, each) => { for (let i = 0; i < s * 60; i++) { each?.(1 / 60); sim.step(1 / 60); } };
const soft = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
{ // which way round the land lies: up towards +x, down towards +z
  const sim = fresh(), h = (x, z) => 3 * soft(20, 30, x) - 5 * soft(20, 30, z); sim.setLand(h); const at = [[40, 0], [0, 40], [-40, 0], [0, -40], [3, 2]], b = at.map(([x, z]) => sim.addBlock([x, h(x, z) + 0.6, z], undefined, 'brick')); run(sim, 3);
  at.forEach(([x, z], i) => check(`a brick at (${x}, ${z}) lies on the land`, b[i].wp[1] - b[i].half[1], h(x, z), 0.02)); yes('and is still there', b.every((o) => sim.objects.includes(o)));
  sim.setLand(null); const c = sim.addBlock([40, 0.6, 0], undefined, 'brick'); run(sim, 2); check('back in the lab the floor is level again', c.wp[1] - c.half[1], 0, 0.02);
}
{ // a slope: friction holds a brick on one in five, a ball rolls away
  const sim = fresh(), h = (x) => -0.2 * Math.max(0, x - 18); sim.setLand((x) => h(x)); const b = sim.addBlock([30, h(30) + 0.2, 0], undefined, 'brick'), n = Object.keys(SOLIDS).find((k) => SOLIDS[k].shape === 'ball' || k === 'boulder'), o = sim.addBlock([30, h(30) + 0.7, 5], undefined, n, [0.8, 0.8, 0.8]); run(sim, 4); check('a brick stays on a slope of one in five', b.wp[0], 30, 0.4); yes(`a ${n} rolls down it`, o.wp[0] > 34, `${(o.wp[0] - 30).toFixed(1)} m`);
}
{ // a lake three metres deep
  const sim = fresh(), h = (x) => -4 * soft(18, 24, x); sim.setLand((x) => h(x)); const calm = createCalm(sim, createDisplacer({ MATERIALS, SOLIDS })), level = (x) => (h(x) < -1 ? -1 : -1e6), splashes = []; const tick = (dt) => calm(dt, (x) => level(x), 1000, (p, s, v) => splashes.push(v));
  const wood = sim.addMember('timber_beam' in MEMBERS ? 'timber_beam' : Object.keys(MEMBERS).find((k) => /timber|joist/.test(k)), [40, 1, 0], undefined, 2), brick = sim.addBlock([40, 1, 6], undefined, 'brick'); run(sim, 14, tick); const rho = wood.mass / (wood.sec.A * wood.L), H = 2 * wood.half[1];
  yes('a timber floats', wood.wp[1] > -1.3 && wood.wp[1] < -0.8, `${wood.wp[1].toFixed(2)} m, ${rho.toFixed(0)} kg/m3`); check('a brick lies on the bottom', brick.wp[1] - brick.half[1], -4, 0.05); yes('both splashed', splashes.length >= 2, splashes.map((v) => v.toFixed(1)).join(', ')); void H; const v = wood.body.linvel(); yes('the timber has come to rest', Math.hypot(v.x, v.y, v.z) < 0.12, Math.hypot(v.x, v.y, v.z).toFixed(3));
}
{ // a wave over land that falls away: what floats out there is where the water is drawn
  const sim = fresh(), h = (x, z) => -3 * soft(17, 34, Math.hypot(x, z)); sim.setLand(h); const list = house([-10.6, 0, -0.6]), made = list.map((p) => (p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined))); sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); run(sim, 1);
  const hz = createHazard(RAPIER, sim, { MATERIALS, SOLIDS }, { kind: 'flood', level: 3, heading: 0, floorY: 0, at: [-10.6, 0, -0.6], still: (x, z) => Math.min(h(x, z), 0) }); sim.hazard = hz; let bad = 0; run(sim, 12); for (const o of sim.objects) { if (!Number.isFinite(o.wp[1])) bad++; else if (o.wp[1] < h(o.wp[0], o.wp[2]) - 0.6) bad++; } yes('nothing sinks into the hillside', bad === 0, `${bad} of ${sim.objects.length}`); const out = sim.objects.filter((o) => Math.hypot(o.wp[0], o.wp[2]) > 20); yes('things are carried off down the hill', out.length > 5, `${out.length} beyond 20 m, at ${(out.reduce((s, o) => s + o.wp[1], 0) / Math.max(1, out.length)).toFixed(1)} m`);
}
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
