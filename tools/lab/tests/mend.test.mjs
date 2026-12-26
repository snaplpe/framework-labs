// Auto fix: does it find what was too weak, and does what it puts in help? The same disaster is run on a building before and after.      node mend.test.mjs [style:number:kind:level:seconds ...] [-v] [-w: in words] [-rounds=2]
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor, isSolidKind } from '../../../src/components/lab/engine/parts.ts';
import { design } from '../../../src/components/lab/engine/architect.ts';
import { modern } from '../../../src/components/lab/engine/prebuilt.ts';
import { tower } from '../../../src/components/lab/engine/tower.ts';
import { createHazard } from '../../../src/components/lab/engine/hazards.ts';
import { save, load } from '../../../src/components/lab/engine/state.ts';
import { diagnose, mend, report, scan } from '../../../src/components/lab/engine/mend.ts';
await RAPIER.init(); const args = process.argv.slice(2), full = args.includes('-w'), v = full || args.includes('-v'), rounds = +(args.find((a) => a.startsWith('-rounds='))?.slice(8) ?? 1), list = args.filter((a) => a[0] !== '-'), HOME = [-10.6, 0, -0.6]; let bad = 0;
if (!list.length) list.push('modern:0:tornado:1:12', 'modern:0:wind:3:12', 'modern:0:earthquake:4:14', 'farmhouse:206:tornado:2:12', 'office:205:earthquake:3:12');
const fresh = () => createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor });
for (const what of list) {
  const [style, no, kind, level, secs] = what.split(':'), at = style === 'modern' ? [HOME[0], 0, HOME[2]] : [0, 0, 0], parts = style === 'modern' ? modern(HOME) : style === 'tower' ? tower([0, 0, 0]) : design(style, +no).parts; let sim = fresh();
  const made = parts.map((p) => (isSolidKind(p.kind) ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined))); made.forEach((o, i) => { if (parts[i].coats) o.coats = parts[i].coats; });
  sim.assemble(made.filter((_, i) => !parts[i].loose), undefined, made.filter((_, i) => parts[i].founded)); const counts = [], whole = []; let said = [];
  for (let k = 0; k <= rounds; k++) {
    for (let i = 0; i < 60; i++) sim.step(1 / 60); const { state, ids } = save(sim), run = { kind, level: +level, heading: 0, at }; sim.hazard = createHazard(RAPIER, sim, { MATERIALS, SOLIDS }, { kind, level: +level, heading: 0, floorY: 0, at, seed: 7 });
    for (let i = 0; i < +secs * 60; i++) { sim.step(1 / 60); sim.events.length = 0; } sim.hazard = null; const r = report(sim, state, ids); counts.push(r.count); whole.push(r.end.filter(Boolean).length); sim.free(); sim = fresh();
    const again = load(sim, state), links = sim.links.slice(), t = diagnose(r, state, run); sim.step(1 / 60); const t0 = performance.now(); for (const _ of scan(sim, t, r, state, again, links, run)); const ms = performance.now() - t0; if (!k) said = t;
    if (v) { console.log(`   -- round ${k}: ${r.count} gave way (gone over in ${ms.toFixed(0)} ms, ${t.reduce((n, x) => { x.joints.forEach((m) => { n += m.fits.length; }); x.on.forEach((f) => { n += f.length; }); return n; }, 0)} pieces of hardware)`); for (const x of t) console.log(`      ${x.held ? 'held ' : x.first.toFixed(1).padStart(4) + 's'} ${String(x.hit).padStart(3)} of ${String(x.of).padEnd(4)} ${x.title} · x${x.need.toFixed(1)}${x.tough > 1 ? ` parts x${x.tough}` : ''}${full ? `\n             ${x.why}\n             -> ${x.cure}` : ''}`); }
    if (k < rounds) for (const x of t) mend(sim, x, again, links);
  }
  const ok = counts[1] < 0.4 * counts[0] || counts[1] < 12; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: gave way ${counts.join(' -> ')}; parts left ${whole.join(' -> ')} of ${parts.length}; ${said.length} troubles: ${said.slice(0, 5).map((x) => x.title).join(', ')}`); sim.free();
}
console.log(bad ? `${bad} failed` : 'all mended'); process.exit(bad ? 1 : 0);
