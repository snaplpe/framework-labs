// Undo and redo: whatever is done to a scene can be taken back, step by step, and done again, and what has been put back stands as it stood.
// Run:  node tools/lab/tests/history.test.mjs [-v]
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor, isSolidKind } from '../../../src/components/lab/engine/parts.ts';
import { modern } from '../../../src/components/lab/engine/prebuilt.ts';
import { createHistory } from '../../../src/components/lab/engine/history.ts';
import { createHazard } from '../../../src/components/lab/engine/hazards.ts';
import { load, save } from '../../../src/components/lab/engine/state.ts';
import { coatsKey } from '../../../src/components/lab/engine/coat.ts';
await RAPIER.init(); let failed = 0; const ok = (name, cond, note = '') => { if (!cond) failed++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${note !== '' ? ': ' + note : ''}`); };
const sim = createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), run = (s) => { for (let i = 0; i < s * 60; i++) sim.step(1 / 60); sim.events.length = 0; };
let picked = null, scratch = 0; const paint = (o, c) => { o.coats = c; o.ck = c ? coatsKey(c) : ''; };
const H = createHistory({ sim, whole: (s) => { scratch++; if (sim.hazard) { sim.hazard.stop(); sim.hazard = null; } sim.clear(); return load(sim, s); }, repaint: paint, picked: () => picked, pick: (o) => { picked = o; }, changed: () => {} });
sim.addBlock([-1.25, 0.25, 0.5]); sim.addBlock([1.25, 0.25, 0.5]); const plank = sim.addMember('plank', [0, 0.53, 0.5]); sim.addBlock([0, 0.807, 0.5]);
const list = modern([-10.6, 0, -0.6]), made = list.map((p) => (isSolidKind(p.kind) ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); made.forEach((o) => { o.lot = 1; }); run(1.5);
// what a scene is, regardless of the order its parts are in
const look = () => { const s = save(sim).state, key = (p) => `${p.kind} ${p.pos.map((x) => (Math.round(x * 50) / 50).toFixed(2))} ${p.lot ?? ''} ${p.coats ? coatsKey(p.coats) : ''}`; return { parts: s.parts.map(key).sort(), links: s.links.length, state: s }; };
const apart = (a, b) => { const B = [...b.parts]; let n = 0; for (const k of a.parts) { const i = B.indexOf(k); if (i < 0) n++; else B.splice(i, 1); } return n + B.length; };
// (a part may have settled across the edge of the grid it is compared on: then its nearest twin counts)
const like = (a, b) => { const left = [...b.state.parts]; let far = 0, gone = 0; for (const p of a.state.parts) { let best = -1, d = 0.02; left.forEach((q, i) => { if (q.kind !== p.kind || (q.coats ? coatsKey(q.coats) : '') !== (p.coats ? coatsKey(p.coats) : '')) return; const e = Math.hypot(q.pos[0] - p.pos[0], q.pos[1] - p.pos[1], q.pos[2] - p.pos[2]); if (e < d) { d = e; best = i; } }); if (best < 0) gone++; else { far = Math.max(far, d); left.splice(best, 1); } } return { same: !gone && !left.length && a.links === b.links, note: `${a.state.parts.length} parts, ${a.links} fixings against ${b.state.parts.length}, ${b.links}; ${gone + left.length} differ, farthest ${(far * 1000).toFixed(1)} mm` }; };
const seen = [look()], names = []; let n0 = sim.objects.length;
const act = (name, f) => { const s = H.take(); f(); H.push(name, s); run(1); names.push(name); seen.push(look()); };
const wall = () => sim.objects.find((o) => /^Wall panel, white/.test(o.label)), roof = () => sim.objects.filter((o) => /Tiled roof/.test(o.label))[2];
act('move the plank', () => { sim.grab(sim.objects.find((o) => o.kind === 'plank')); sim.moveHeld([3, 0.4, 3], 0.03); for (let i = 0; i < 60; i++) sim.step(1 / 60); sim.release(); run(1.5); });
act('take a wall away', () => { sim.remove(wall()); });
act('undo the fixings of a roof panel', () => { const o = roof(); if (o) sim.detach(o); });
act('paint', () => { for (const o of sim.objects.filter((q) => /Wall panel/.test(q.label)).slice(0, 4)) paint(o, { face: { k: 'paint', c: 0x335577, g: 0.3, w: 0.2 } }); });
act('carry the house', () => { const o = wall() ?? sim.objects.find((q) => /Wall panel/.test(q.label)); sim.grab(o); const y = o.wp[1]; for (let i = 0; i < 50; i++) { sim.moveHeld([o.wp[0] + 0.05, y + 0.2, o.wp[2]], y); sim.step(1 / 60); } sim.release(); run(2); });
act('add a block', () => { picked = sim.addBlock([5, 0.25, 5]); });
const t = []; const timed = (f) => { const a = performance.now(); f(); t.push(performance.now() - a); };
for (let i = names.length - 1; i >= 0; i--) { let name; const s0 = scratch; timed(() => { name = H.undo(); }); const now = look(), r = like(now, seen[i]); ok(`undo "${name}"`, name === names[i] && r.same, `${r.note}; ${scratch > s0 ? 'all of it anew' : 'only what differs'}, ${t[t.length - 1].toFixed(0)} ms`); }
ok('then there is nothing left to undo', H.undo() === null && H.steps.undo === null); const s1 = look(); run(3); ok('and it stands as it stood', like(look(), s1).same && sim.objects.every((o) => !('cells' in o)), like(look(), s1).note);
for (let i = 0; i < names.length; i++) { let name; timed(() => { name = H.redo(); }); const r = like(look(), seen[i + 1]); ok(`redo "${name}"`, name === names[i] && r.same, `${r.note}, ${t[t.length - 1].toFixed(0)} ms`); }
ok('and nothing left to do again', H.redo() === null); run(2); ok('the selected part is selected again', picked && sim.objects.includes(picked) && Math.abs(picked.wp[0] - 5) < 0.01);
// a disaster: undo puts everything back, and redo gives the wreck
{ const before = look(), s = H.take(); H.push('the crane', s); H.turn(); const hz = createHazard(RAPIER, sim, { MATERIALS, SOLIDS }, { kind: 'earthquake', level: 4, heading: 0, floorY: 0, at: [-10, 0, 0], seed: 3 }); sim.hazard = hz; for (let i = 0; i < 60 * 8; i++) sim.step(1 / 60); hz.stop(); sim.hazard = null; const wreck = look(); ok('the quake has done something', wreck.links < before.links * 0.8, `${before.links} fixings before, ${wreck.links} after`);
  H.undo(); ok('undo after the quake', like(look(), before).same, like(look(), before).note); run(2); ok('it stands', like(look(), before).same, like(look(), before).note);
  H.undo(); ok('and the step before that as well', like(look(), seen[names.length - 1]).same, like(look(), seen[names.length - 1]).note); H.redo(); H.redo(); ok('redo gives the wreck back', Math.abs(look().links - wreck.links) < 3 && look().state.parts.length === wreck.state.parts.length, `${look().links} fixings, ${look().state.parts.length} things`); H.undo(); }
// Reset goes to the moment before the disaster, wherever that lies: behind, ahead, or on another branch
{ const step = (name, f) => { const s = H.take(); f(); H.push(name, s); run(0.6); }, blocks = () => sim.objects.filter((o) => o.kind === 'block' && o.wp[2] > 6).length;
  step('one', () => sim.addBlock([0, 0.25, 7])); const before = look(), shot = H.take(); H.push('the storm', shot); H.turn(); const gone = sim.objects.filter((o) => o.kind === 'block' && o.wp[2] > 6)[0]; sim.remove(gone); run(0.3); step('two', () => sim.addBlock([1.5, 0.25, 7])); step('three', () => sim.addBlock([3, 0.25, 7]));
  ok('what there was before a disaster is not there after it', H.lastTurn() === shot && H.here(shot).parts.some((o) => !o)); H.until(shot, 'Reset'); ok('Reset takes back the disaster and all that came after it', like(look(), before).same && H.steps.undo === 'one' && H.steps.redo === 'the storm', like(look(), before).note);
  const h = H.here(shot), sv = shot.state; ok('it says what stands for what', h.parts.length === sv.parts.length && h.parts.every((o, i) => o && o.kind === sv.parts[i].kind && Math.hypot(o.wp[0] - sv.parts[i].pos[0], o.wp[2] - sv.parts[i].pos[2]) < 0.02) && h.links.every((l, i) => l && l.a === h.parts[sv.links[i].a] && (sv.links[i].b < 0 ? !l.b : l.b === h.parts[sv.links[i].b])));
  const n = H.steps.undo; H.until(shot, 'Reset'); ok('Reset twice is no step of its own', H.steps.undo === n && H.steps.redo === 'the storm'); H.redo(); H.redo(); ok('all of it can be done again, one by one', H.steps.undo === 'two' && H.steps.redo === 'three' && blocks() === 1, blocks()); H.redo(); H.until(shot, 'Reset');
  H.undo(); ok('one more step back', blocks() === 0 && H.steps.redo === 'one'); H.until(shot, 'Reset'); ok('Reset from before it goes on to it', like(look(), before).same && H.steps.undo === 'one' && H.steps.redo === 'the storm', H.steps.undo);
  H.undo(); step('another way', () => sim.addBlock([6, 0.25, 7])); H.until(shot, 'Reset'); ok('and from another branch it is a step', like(look(), before).same && H.steps.undo === 'Reset' && H.steps.redo === null); H.undo(); ok('that can be taken back too', blocks() === 1 && H.steps.undo === 'another way' && sim.objects.some((o) => Math.abs(o.wp[0] - 6) < 0.02 && o.wp[2] > 6)); H.undo(); }
// a new step does away with what was undone
{ H.undo(); const s = H.take(); picked = sim.addBlock([7, 0.25, 5]); H.push('another block', s); ok('a new step ends the redo list', H.steps.redo === null && H.steps.undo === 'another block'); }
{ const n = H.steps; for (let i = 0; i < 300; i++) { const s = H.take(); H.push('nudge', s, 'nudge'); } let k = 0; while (H.steps.undo === 'nudge') { H.undo(); k++; } ok('a hundred nudges in a row are one step', k === 1, k); void n; }
console.log(`\n${failed ? failed + ' failed' : 'all steps can be taken back and done again'}; longest ${Math.max(...t).toFixed(0)} ms`); process.exit(failed ? 1 : 0);
