// Headless checks of the lab's physics and stress solver against hand calculations.
// Run:  node tools/lab/tests/physics.test.mjs     (Node 22.18+, which runs the TypeScript engine file directly)
import RAPIER from '@dimforge/rapier3d-compat';
import { createSim, KINDS, MATERIALS, isMember } from '../../../src/components/lab/engine/sim.ts';

await RAPIER.init();
let failed = 0;
const check = (name, got, want, tol) => {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${got.toFixed(3)} (expected ${want.toFixed(3)} +/- ${tol})`);
};
const yes = (name, cond, note = '') => { if (!cond) failed++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${note ? ': ' + note : ''}`); };
const run = (sim, seconds) => { for (let i = 0; i < seconds * 60; i++) sim.step(1 / 60); };
const fresh = () => createSim(RAPIER);
const g = 9.81;

// 1. a block at rest carries its own weight
{
  const sim = fresh(), b = sim.addBlock([0, 0.25, 0]);
  run(sim, 2);
  check('block mass, kg', b.mass, 300, 0.5);
  check('block: contact force / weight', b.load * 2 / (b.mass * g), 1, 0.02);
}

// 2. plank bridging two blocks, under its own weight then with a block at mid-span
{
  const sim = fresh();
  sim.addBlock([-1.25, 0.25, 0]); sim.addBlock([1.25, 0.25, 0]);
  const p = sim.addMember('plank', [0, 0.53, 0]);
  run(sim, 3);
  const S = KINDS.plank.section.Sz, w = p.mass * g / 3;
  console.log(`     plank alone: ${(p.sigma / 1e6).toFixed(2)} MPa, sag ${(p.defl * 1000).toFixed(2)} mm, mass ${p.mass.toFixed(1)} kg`);
  yes('plank alone is lightly stressed', p.maxUtil > 0.005 && p.maxUtil < 0.06, `${(p.maxUtil * 100).toFixed(1)}%`);
  sim.addBlock([0, 0.82, 0]);
  run(sim, 4);
  // The plank bears on the inner edges of the supports (2.0 m span) and the rigid block bears on the sagging plank
  // along its two edges, 0.5 m apart: two line loads of half the block's weight each.
  const EI = MATERIALS.timber.E * KINDS.plank.section.Izz, Ph = 300 * g / 2, arm = 0.75;
  const M = w * (2 ** 2 / 8 - 0.5 ** 2 / 2) + Ph * arm;
  const d = Ph * arm * (3 * 2 ** 2 - 4 * arm ** 2) / (24 * EI) + 5 * w * 2 ** 4 / (384 * EI) - w * 0.5 ** 2 * 2 ** 2 / (16 * EI);
  console.log(`     loaded plank: ${(p.sigma / 1e6).toFixed(2)} MPa (${(p.maxUtil * 100).toFixed(1)}%), sag ${(p.defl * 1000).toFixed(1)} mm, tension ${(p.tension / 1e6).toFixed(2)} MPa on side [${p.tensionSide}] at station ${p.tensionK}, mode ${p.mode}`);
  check('loaded plank: bending stress, MPa', p.sigma / 1e6, M / S / 1e6, 0.5);
  check('loaded plank: mid-span sag, mm', (p.v[12] - (p.v[4] + p.v[20]) / 2) * -1000, d * 1000, 0.8);
  yes('tension is on the underside at mid-span', p.tensionSide[0] === -1 && Math.abs(p.tensionK - 12) <= 2);
  yes('plank holds one block', sim.objects.includes(p));
  // 3. a second and third block: C24 gives way
  sim.addBlock([0, 1.33, 0]); run(sim, 3);
  const two = sim.objects.includes(p) ? p.maxUtil : 1;
  sim.addBlock([0, 1.84, 0]); run(sim, 3);
  const ev = sim.events.find((e) => e.type === 'fracture');
  yes('plank snaps under three blocks', !!ev, ev ? `at ${(ev.sigma / 1e6).toFixed(1)} MPa, ${ev.mode}` : `two blocks: ${(two * 100).toFixed(0)}%`);
}

// 4. a member flat on the ground with a block on it: bearing only, no bending
for (const kind of ['plank', 'sheet', 'ply', 'beam', 'tube']) {
  const sim = fresh(), m = sim.addMember(kind, [0, KINDS[kind].section.hy + 0.002, 0]);
  run(sim, 1.5); sim.addBlock([0.2, 2 * KINDS[kind].section.hy + 0.26, 0]); run(sim, 3);
  yes(`${kind} flat on the ground under a block stays unstressed`, sim.objects.includes(m) && m.maxUtil < 0.06, `${(m.maxUtil * 100).toFixed(1)}%`);
}

// 5. carrying is a ghost: a block carried through a loaded plank disturbs nothing
{
  const sim = fresh();
  sim.addBlock([-1.25, 0.25, 0]); sim.addBlock([1.25, 0.25, 0]);
  const p = sim.addMember('plank', [0, 0.53, 0]); run(sim, 2);
  const before = p.body.translation().y, c = sim.addBlock([0, 2.5, 2]);
  sim.grab(c);
  for (let i = 0; i < 180; i++) { sim.moveHeld([0, 0.6, 2 - i * 0.022]); sim.step(1 / 60); }
  yes('carried block passes through without moving the plank', Math.abs(p.body.translation().y - before) < 0.001 && sim.objects.includes(p), `${Math.abs(p.body.translation().y - before).toExponential(1)} m`);
}

// 6. two aluminium box beams side by side on a 2.4 m span, loaded with two columns of blocks until a plastic hinge forms
{
  const sim = fresh();
  sim.addBlock([-1.45, 0.25, 0]); sim.addBlock([1.45, 0.25, 0]);
  const a = sim.addMember('tube', [0, 0.527, -0.16]), b = sim.addMember('tube', [0, 0.527, 0.16]);
  run(sim, 2);
  const My = MATERIALS.aluminium.strength * KINDS.tube.section.Sz, Mp = MATERIALS.aluminium.strength * KINDS.tube.section.Zz;
  console.log(`     first yield at ${(My / 1000).toFixed(2)} kN m, plastic hinge at ${(Mp / 1000).toFixed(2)} kN m per tube`);
  let layers = 0, before = 0;
  for (; layers < 5 && Math.max(a.set, b.set) < 0.004; layers++) {
    before = Math.max(a.set, b.set);
    sim.addBlock([-0.251, 0.81 + layers * 0.502, 0]); sim.addBlock([0.251, 0.81 + layers * 0.502, 0]); run(sim, 4);
    console.log(`     ${2 * layers + 2} blocks: ${(a.maxUtil * 100).toFixed(0)}% / ${(b.maxUtil * 100).toFixed(0)}%, moment ${(Math.max(...a.Mz) / 1000).toFixed(2)} kN m, sag ${(a.defl * 1000).toFixed(1)} mm, permanent ${(a.set * 1000).toFixed(1)} mm`);
  }
  run(sim, 4);
  const bent = Math.max(a.set, b.set);
  yes('no permanent bend below the plastic moment', before < 0.001, `${(before * 1000).toFixed(2)} mm`);
  yes('overloaded aluminium takes a permanent bend', bent > 0.004, `${(bent * 1000).toFixed(1)} mm under ${2 * layers} blocks`);
  yes('it yields: an event is raised', sim.events.some((e) => e.type === 'yield'));
  yes('aluminium does not snap', sim.objects.includes(a) && sim.objects.includes(b));
  for (const o of [...sim.objects]) if (!isMember(o) && o.body.translation().y > 0.6) sim.remove(o);
  run(sim, 3);
  yes('the bend stays after unloading', Math.max(a.set, b.set) > 0.9 * bent && Math.max(a.defl, b.defl) > 0.7 * bent, `sag now ${(Math.max(a.defl, b.defl) * 1000).toFixed(1)} mm`);
  yes('and it carries no load any more', Math.max(a.maxUtil, b.maxUtil) < 0.05, `${(Math.max(a.maxUtil, b.maxUtil) * 100).toFixed(1)}%`);
}

// 7. plywood and aluminium bridging: sane numbers
for (const kind of ['ply', 'tube', 'sheet', 'beam']) {
  const sim = fresh();
  sim.addBlock([-0.95, 0.25, 0]); sim.addBlock([0.95, 0.25, 0]);
  const m = sim.addMember(kind, [0, 0.5 + KINDS[kind].section.hy + 0.003, 0]); run(sim, 3);
  const own = m.maxUtil;
  sim.addBlock([0, 0.5 + 2 * KINDS[kind].section.hy + 0.27, 0]); run(sim, 3);
  console.log(`     ${kind}: own weight ${(own * 100).toFixed(1)}%, with a block ${sim.objects.includes(m) ? (m.maxUtil * 100).toFixed(0) + '%, sag ' + (m.defl * 1000).toFixed(1) + ' mm, ' + m.mode : 'SNAPPED'}`);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
