// The big building: does it stand, is everything in it fixed to something, does anything stand in something else, and what does a step cost.      node tower.test.mjs [seconds] [-v]
import { tower } from '../../../src/components/lab/engine/tower.ts';
import { check } from './architect.test.mjs';
const v = process.argv.includes('-v'), list = tower([0, 0, 0]), by = {}; for (const p of list) by[p.kind] = (by[p.kind] ?? 0) + 1; console.log(list.length, 'parts:', Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(', '));
const o = check(list, +(process.argv[2] ?? 3), 0.045), ok = !o.alone.length && !o.moved.length && !o.over.length && o.links === o.links2 && !o.clash.length && !o.sag.length;
console.log(`${ok ? 'ok  ' : 'FAIL'} ${o.parts} parts, ${o.links} joints${o.links2 !== o.links ? ` (${o.links - o.links2} gone)` : ''}, ${o.groups} groups, ${(o.kg / 1000).toFixed(0)} t · most used ${(o.most * 100).toFixed(0)}%, fixing ${(o.fix * 100).toFixed(0)}% (${o.fixAt}) · ${o.ms.toFixed(1)} ms a step, worst ${o.worst.toFixed(0)}${o.events.length ? ' · ' + o.events : ''}`);
for (const [k, l] of [['alone', o.alone], ['clash', o.clash.map((c) => `${(c[0] * 1000).toFixed(0)} mm ${c[1]}`)], ['over', o.over.map((c) => `${(c[0] * 100).toFixed(0)}% ${c[1]}`)], ['sags', o.sag.map((c) => `${(c[0] * 1000).toFixed(0)} mm ${c[1]}`)], ['moved', o.moved.map((c) => `${(c[0] * 1000).toFixed(0)} mm ${c[1]}`)]]) if (l.length) console.log(`       ${k} (${l.length}): ${l.slice(0, v ? 60 : 10).join(' | ')}`);
process.exit(ok ? 0 : 1);
