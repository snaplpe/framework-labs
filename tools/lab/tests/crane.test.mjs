// The crane: what it lifts stays whole on the way up, falls as things fall, and breaks as it lands, the more so the higher it was.      node crane.test.mjs [-v]
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor, isSolidKind } from '../../../src/components/lab/engine/parts.ts';
import { modern } from '../../../src/components/lab/engine/prebuilt.ts';
import { createHazard, HAZARDS } from '../../../src/components/lab/engine/hazards.ts';
import { save, load } from '../../../src/components/lab/engine/state.ts';
import { qinv, qrot, sub } from '../../../src/components/lab/engine/math.ts';
await RAPIER.init(); const v = process.argv.includes('-v'), HOME = [-10.6, 0, -0.6], list = modern(HOME); let bad = 0;
const ok = (what, good, said = '') => { if (!good) bad++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}${said !== '' ? ': ' + said : ''}`); };
const build = () => { const sim = createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = list.map((p) => (isSolidKind(p.kind) ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined))); sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); for (let i = 0; i < 60; i++) sim.step(1 / 60); return sim; };
const mean = (sim, on) => { let m = 0, y = 0, u = 0; for (const o of on) { if (!sim.objects.includes(o)) continue; m += o.mass; y += o.mass * o.wp[1]; u += o.mass * o.body.linvel().y; } return { m, y: y / m, v: u / m }; };
const left = [];
for (const level of [0, 1, 2, 3]) {
  const sim = build(), L = HAZARDS.crane.levels[level], joints = sim.links.length, on = [...sim.objects], hz = createHazard(RAPIER, sim, { MATERIALS, SOLIDS }, { kind: 'crane', level, heading: 30, floorY: 0, at: HOME, seed: 5 }); sim.hazard = hz;
  const y0 = mean(sim, on).y; let top = 0, up = -1, t0 = 0, fell = 0, tFall = 0, low = 9, sprang = 0, peak = 0; for (let i = 0; i < 45 * 60 && !hz.done; i++) {
    sim.step(1 / 60); sim.events.length = 0; const s = hz.readout()[0][1], q = mean(sim, on); if (s === 'Hanging') { top = Math.max(top, q.y - y0); up = sim.links.length; peak = sim.faults.filter((f) => f.k === 'joint').length; }
    if (s === 'Falling' && !t0) t0 = sim.time; if (s === 'Falling') { fell = Math.max(fell, -q.v); tFall = sim.time - t0; } if (s === 'Down') { low = Math.min(low, q.y); sprang = Math.max(sprang, q.y - low); }
  }
  const D = sim.deckAt(), half = [hz.crane.frame.a, hz.crane.frame.b - 0.25]; let under = 0; if (level < 2) for (const o of sim.objects) { if (o.kind === 'raft') continue; const e = qrot(o.wr, o.off), d = qrot(qinv(D.q), sub([o.wp[0] + e[0], o.wp[1] + e[1], o.wp[2] + e[2]], D.p)); if (Math.abs(d[0]) < half[0] - 0.1 && Math.abs(d[2]) < half[1] - 0.1 && d[1] < -0.12) { under += o.mass; if (v) console.log('     under it:', o.label, o.mass.toFixed(1), d.map((x) => x.toFixed(2)).join(' ')); } }
  left.push(sim.links.length); const free = Math.sqrt(2 * 9.81 * (L.h - 0.34)); if (v) console.log(`   ${L.name}: rose ${top.toFixed(2)} m, fell for ${tFall.toFixed(2)} s, ${fell.toFixed(1)} m/s, joints ${joints} -> ${up} -> ${sim.links.length}, sprang back ${sprang.toFixed(2)} m, ${hz.time.toFixed(1)} s`);
  ok(`${L.name}: it goes up ${L.h} m`, Math.abs(top - L.h) < 0.25, top.toFixed(2)); ok(`${L.name}: not one joint lets go on the way up`, up === joints && peak === 0, `${up} of ${joints}`);
  if (level < 2) ok(`${L.name}: it lands as fast as anything that has fallen that far`, Math.abs(fell - free) < 0.12 * free, `${fell.toFixed(1)} m/s, ${free.toFixed(1)} in free fall`); if (level < 2) ok(`${L.name}: what has landed stays down`, sprang < 0.35, sprang.toFixed(2) + ' m'); if (level < 2) ok(`${L.name}: nothing is driven through the platform`, under < 60, `${under.toFixed(0)} kg`);
  ok(`${L.name}: it is over in the end`, hz.done, hz.time.toFixed(1) + ' s'); hz.stop?.(); hz.leave(); sim.hazard = null; for (let i = 0; i < 120; i++) sim.step(1 / 60); sim.events.length = 0; let wild = 0; for (const o of sim.objects) { const u = o.body.linvel(); wild = Math.max(wild, Math.hypot(u.x, u.y, u.z)); } ok(`${L.name}: once the crane has gone what is left stays put`, wild < 9, wild.toFixed(1) + ' m/s');
  const before = save(sim).state.parts.length; sim.clear(); ok(`${L.name}: and nothing of it is left in the way`, sim.world.bodies.len() <= 1, `${sim.world.bodies.len()} body left of ${before}`); sim.free();
}
ok('the higher it was the less holds together', left[0] > 0.4 * 412 && left[1] < 0.35 * left[0] && left[3] < left[0], left.join(', '));
// stopped half way, and put back
{ const sim = build(), { state } = save(sim), hz = createHazard(RAPIER, sim, { MATERIALS, SOLIDS }, { kind: 'crane', level: 1, heading: 0, floorY: 0, at: HOME, seed: 1 }); sim.hazard = hz; for (let i = 0; i < 60 * 10; i++) sim.step(1 / 60); sim.events.length = 0; hz.stop?.(); sim.hazard = null; for (let i = 0; i < 60; i++) sim.step(1 / 60); const D = sim.deckAt(), n = sim.links.length; ok('stopped half way it hangs there, whole', D.p[1] > 3 && n === 412, `${D.p[1].toFixed(1)} m up, ${n} joints`);
  hz.leave(); for (let i = 0; i < 240; i++) sim.step(1 / 60); sim.events.length = 0; ok('and falls once the crane goes', sim.deckAt()?.p[1] < 1.5 || !sim.deckAt(), `${sim.deckAt()?.p[1].toFixed(1)} m`); sim.clear(); load(sim, state); for (let i = 0; i < 60; i++) sim.step(1 / 60); ok('put back it stands as it stood', sim.links.length === 412 && sim.objects.length === 145 && !sim.deckAt(), `${sim.links.length} joints, ${sim.objects.length} parts`); sim.free(); }
console.log(bad ? `${bad} failed` : 'all well with the crane'); process.exit(bad ? 1 : 0);
