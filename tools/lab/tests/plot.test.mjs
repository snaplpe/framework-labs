// Finding a place for a building: every kind and many numbers, on the slab as the lab opens (the modern house on its left part) and on an empty one.      node plot.test.mjs [how many]
import { STYLES, design } from '../../../src/components/lab/engine/architect.ts';
import { PREBUILT } from '../../../src/components/lab/engine/prebuilt.ts';
import { findSpot, planOf, setDown } from '../../../src/components/lab/engine/plot.ts';
const many = +(process.argv[2] ?? 60), SLAB = [16, 10], eye = [-24, 25], house = planOf(PREBUILT.house.build([-10.6, 0, -0.6])), box = (p) => [p.x0, p.x1, p.z0, p.z1]; let bad = 0; const t = { n: 0, worst: 0 };
console.log('the modern house takes up', box(house).map((x) => x.toFixed(1)).join(' '), 'and is', house.y1.toFixed(1), 'm high');
for (const s of Object.keys(STYLES)) {
  let alone = 0, beside = 0, w = 0, d = 0, h = 0; const turns = [0, 0, 0, 0];
  for (let i = 1; i <= many; i++) {
    const { parts } = design(s, i * 37), plan = planOf(parts), t0 = performance.now(), a = findSpot(plan, [], SLAB, eye, [0, 0]), b = findSpot(plan, [box(house)], SLAB, eye, [0, 0]); t.n++; t.worst = Math.max(t.worst, performance.now() - t0); w = Math.max(w, plan.x1 - plan.x0); d = Math.max(d, plan.z1 - plan.z0); h = Math.max(h, plan.y1);
    if (a) alone++; if (b) { beside++; turns[b.q]++; const at = planOf(setDown(parts, plan, b, 0)); if (at.x0 < -16 || at.x1 > 16 || at.z0 < -10 || at.z1 > 10 || (at.x0 < house.x1 + 0.5 && at.x1 > house.x0 - 0.5 && at.z0 < house.z1 + 0.5 && at.z1 > house.z0 - 0.5)) { bad++; console.log('FAIL', s, i * 37, 'stands in the way', box(at).map((x) => x.toFixed(2)).join(' ')); } }
  }
  if (alone < many) bad++; console.log(`${alone === many ? 'ok  ' : 'FAIL'} ${s}: up to ${w.toFixed(1)} x ${d.toFixed(1)} m, ${h.toFixed(1)} m high · alone ${alone}/${many}, beside the house ${beside}/${many} · turned ${turns.join('/')}`);
}
console.log(`${t.n} buildings, the longest search ${t.worst.toFixed(1)} ms${bad ? `, ${bad} failed` : ', all fine'}`); process.exit(bad ? 1 : 0);
