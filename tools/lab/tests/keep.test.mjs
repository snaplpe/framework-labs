// A project file: whatever is saved comes back the same, and nothing that is not one gets in.
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor, isSolidKind } from '../../../src/components/lab/engine/parts.ts';
import { PREBUILT } from '../../../src/components/lab/engine/prebuilt.ts';
import { design, STYLES } from '../../../src/components/lab/engine/architect.ts';
import { load, save } from '../../../src/components/lab/engine/state.ts';
import { pack, unpack } from '../../../src/components/lab/engine/keep.ts';
import { coatsKey } from '../../../src/components/lab/engine/coat.ts';
await RAPIER.init(); let failed = 0; const ok = (name, cond, note = '') => { if (!cond) failed++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${note !== '' ? ': ' + note : ''}`); };
const scenes = { house: PREBUILT.house.build([-6, 0, 0]), tower: PREBUILT.tower.build([0, 0, 0]), ...Object.fromEntries(Object.keys(STYLES).map((k) => [k, design(k, 7).parts])) };
for (const [name, list] of Object.entries(scenes)) {
  const sim = createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = list.map((p) => (isSolidKind(p.kind) ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
  sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); made.forEach((o, i) => { o.lot = 1; if (list[i].coats) { o.coats = list[i].coats; o.ck = coatsKey(list[i].coats); } }); for (let i = 0; i < 40; i++) sim.step(1 / 60);
  const a = save(sim).state, text = JSON.stringify(pack(a, { name, place: 'beach', hour: 9.5 })), b = unpack(text); for (let i = 0; i < 60; i++) sim.step(1 / 60); const go = save(sim).state; sim.clear(); load(sim, b.state); for (let i = 0; i < 60; i++) sim.step(1 / 60); const c = save(sim).state;
  let far = 0, who = ''; go.parts.forEach((p, i) => { const e = Math.hypot(...p.pos.map((x, k) => x - c.parts[i].pos[k])); if (e > far) { far = e; who = p.kind; } }); const dull = a.parts.every((p, i) => p.kind === b.state.parts[i].kind && (p.ck ?? '') === (b.state.parts[i].ck ?? ''));
  ok(name, a.parts.length === c.parts.length && a.links.length === c.links.length && far < 0.02 && dull && b.about.name === name && b.about.place === 'beach', `${a.parts.length} parts, ${a.links.length} fixings, ${(text.length / 1024).toFixed(0)} KB, a second later at most ${(far * 1000).toFixed(1)} mm (${who}) from where it would have been anyway`); sim.free();
}
const good = JSON.stringify(pack({ parts: [{ kind: 'plank', pos: [0, 1, 0], quat: { x: 0, y: 0, z: 0, w: 1 }, L: 3, scale: [1, 1], k: { s: 1, e: 1 } }], links: [] }, { name: 'x', place: null, hour: 12 })), bent = (f) => { const o = JSON.parse(good); f(o); return JSON.stringify(o); };
ok('one plank comes back', unpack(good).state.parts.length === 1);
{ const arc = Array.from({ length: 25 }, (_, k) => 0.05 * Math.sin(k / 24 * Math.PI)), flat = arc.map(() => 0), one = (bend) => JSON.stringify(pack({ parts: [{ kind: 'plank', pos: [0, 1, 0], quat: { x: 0, y: 0, z: 0, w: 1 }, L: 3, scale: [1, 1], k: { s: 1, e: 1 }, bend }], links: [] }, { name: 'x', place: null, hour: 12 }));
  const b = unpack(one({ z: arc, y: flat, pz: arc, py: flat, on: [500, 1.5] })).state.parts[0].bend; ok('and a bent one bent', b.z.every((x, k) => Math.abs(x - arc[k]) < 1e-4) && b.pz.length === 25 && b.on[0] === 500); let no = ''; try { unpack(one({ z: arc.slice(1), y: flat, on: [0, 0] })); } catch (e) { no = e.message; } ok('turned away: half a bend', /cannot be opened/.test(no), no); }
for (const [what, text] of [['no JSON', 'hello'], ['something else', '{"a":1}'], ['an unknown part', bent((o) => { o.parts[0].k = 'dragon'; })], ['a part at infinity', bent((o) => { o.parts[0].p = [1e9, 0, 0]; })], ['no number', bent((o) => { o.parts[0].p = [null, 0, 0]; })], ['a fixing to nowhere', bent((o) => { o.links = [[0, 5, [0, 0, 0], [0, 1, 0], [1, 0, 0], 1, 1, 1, 1, 0, -1]]; })], ['a million parts', bent((o) => { o.parts = Array(7000).fill(o.parts[0]); })], ['a finish with code in it', bent((o) => { o.coats = [{ '<b>': { k: 'paint', c: 1, g: 0, w: 0 } }]; o.parts[0].c = 0; })], ['a newer version', bent((o) => { o.v = 2; })]]) { let said = ''; try { unpack(text); } catch (e) { said = e.message; } ok(`turned away: ${what}`, !!said, said); }
console.log(failed ? `\n${failed} failed` : '\nprojects are kept as they are'); process.exit(failed ? 1 : 0);
