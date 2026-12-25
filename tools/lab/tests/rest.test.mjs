// Everything in the catalogue that is made of pieces, put down as anybody would put it down (stand.mjs). Nothing may break, come apart, or work anywhere near its limit just from
// standing there. (A dormer has a sloping foot: it is made to sit on a roof, and falls over anywhere else.)          node rest.test.mjs [kind ...]
import { stand, solidKinds } from './stand.mjs';
const only = process.argv.slice(2), kinds = only.length ? only : solidKinds.filter((k) => k !== 'dormer'); let bad = 0, n = 0;
for (const kind of kinds) {
  let worst = 0, how = '', why = ''; const fell = new Set();
  const made = stand(kind, (sim, o, way, i) => {
    if (sim.objects.includes(o)) { if (i > 5 && o.maxUtil > worst) { worst = o.maxUtil; how = way.name; why = sim.jointsOf(o).filter((j) => j.T > 25).sort((a, b) => b.use - a.use).slice(0, 3).map((j) => `${j.a}-${j.b} ${(j.use * 100).toFixed(0)}%`).join(' '); } }
    else if (!sim.objects.some((q) => q.mass > 0.95 * o.mass && !q.L)) fell.add(way.name);      // (a loaf that hops off its board is not a break)
  });
  if (!made) continue; n++; const ok = !fell.size && worst < 0.75; if (!ok) { bad++; console.log(`FAIL ${kind}: ${fell.size ? `breaks (${Array.from(fell).join('; ')}), ` : ''}works at ${(worst * 100).toFixed(0)}% (${how}) ${why}`); }
}
console.log(`${n} kinds, ${bad} not at rest`); process.exit(bad ? 1 : 0);
