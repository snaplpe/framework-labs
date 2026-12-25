// Everything in the catalogue that is made of pieces, put down as anybody would put it down: on level ground, turned any way, let go a millimetre or two centimetres up.
// Nothing may break, come apart, or work anywhere near its limit just from standing there. (A dormer has a sloping foot: it is made to sit on a roof, and falls over anywhere else.)          node rest.test.mjs [kind ...]
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const only = process.argv.slice(2), kinds = only.length ? only : Object.keys(SOLIDS).filter((k) => k !== 'dormer'); let bad = 0, n = 0;
for (const kind of kinds) {
  let worst = 0, how = '', fell = 0; const why = new Map();
  for (const turn of [0, 0.4, Math.PI / 2, 2.1]) for (const drop of kind === 'basin' ? [0.001] : [0.001, 0.02]) {      // (a basin on its pedestal, with no wall behind it, is as easily tipped over as a real one)
    const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), o = sim.addBlock([0.1, 3, 0.05], { x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) }, kind);
    if (!o.kit) break; o.body.setTranslation({ x: 0.1, y: o.half[1] - (o.off?.[1] ?? 0) + drop, z: 0.05 }, true); let most = 0;
    for (let i = 0; i < 150; i++) { sim.step(1 / 60); if (i > 5 && sim.objects.includes(o) && o.maxUtil > most) { most = o.maxUtil; if (most > worst) { worst = most; how = `turned ${turn.toFixed(1)}, from ${drop * 1000} mm`; why.clear(); for (const j of sim.jointsOf(o).sort((a, b) => b.use - a.use).slice(0, 3)) why.set(`${j.a}-${j.b}`, `${(j.use * 100).toFixed(0)}%`); } } }
    if (sim.objects.length > 1 && Math.max(...sim.objects.map((q) => q.mass)) < 0.95 * o.mass) fell++;      // (a loaf that hops off its board is not a break)
  }
  if (!worst && !fell) { n++; continue; } n++; const ok = !fell && worst < 0.75; if (!ok) { bad++; console.log(`FAIL ${kind}: ${fell ? `breaks ${fell} times of 8, ` : ''}works at ${(worst * 100).toFixed(0)}% (${how}) ${Array.from(why, ([k, v]) => `${k} ${v}`).join(' ')}`); }
}
console.log(`${n} kinds, ${bad} not at rest`); process.exit(bad ? 1 : 0);
