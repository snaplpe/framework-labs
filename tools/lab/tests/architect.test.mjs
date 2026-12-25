// The architect: does what it draws stand? For every kind and a run of numbers: is every part fixed to something, does any part stand in another, how hard does the hardest-working one
// work, does anything move, and how long does a sixtieth of a second take.     node architect.test.mjs [style|all] [first number] [how many] [-v]
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor, isSolidKind } from '../../../src/components/lab/engine/parts.ts';
import { STYLES, design, ready } from '../../../src/components/lab/engine/architect.ts';
await SIMD.init();
const [style = 'all', first = '1', many = '6'] = process.argv.slice(2).filter((a) => a !== '-v'), v = process.argv.includes('-v'); let bad = 0;
export function put(sim, list) {
  const made = list.map((p) => (isSolidKind(p.kind) ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
  sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); return made;
}
// how deep two parts stand in one another: along the way they are pushed apart most easily
function deep(a, b) { let d = 0; for (const s of a.shapes) for (const t of b.shapes) { const c = s.c && t.c ? s.c.contactCollider(t.c, 0) : null; if (c && -c.distance > d) d = -c.distance; } return d; }
export function check(list, secs = 3, lim = 0.012) {
  const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = put(sim, list), out = { parts: list.length, links: sim.links.length, alone: [], clash: [], over: [], moved: [], lost: 0, ms: 0, groups: 0, lim };
  const at = (o) => `${o.kind}(${o.wp.map((x) => x.toFixed(2)).join(',')})`;
  made.forEach((o, i) => { if (!list[i].loose && !o.links.length) out.alone.push(at(o)); });
  const box = made.map((o) => { const q = o.wr, m = (x, y, z) => { const ix = q.w * x + q.y * z - q.z * y, iy = q.w * y + q.z * x - q.x * z, iz = q.w * z + q.x * y - q.y * x, iw = -q.x * x - q.y * y - q.z * z; return [ix * q.w - iw * q.x - iy * q.z + iz * q.y, iy * q.w - iw * q.y - iz * q.x + ix * q.z, iz * q.w - iw * q.z - ix * q.y + iy * q.x]; }, a = m(o.half[0], 0, 0), b = m(0, o.half[1], 0), c = m(0, 0, o.half[2]), f = m(...o.off); return { c: o.wp.map((x, k) => x + f[k]), e: [0, 1, 2].map((k) => Math.abs(a[k]) + Math.abs(b[k]) + Math.abs(c[k])) }; });
  for (let i = 0; i < made.length; i++) for (let j = 0; j < i; j++) { if ([0, 1, 2].some((k) => Math.abs(box[i].c[k] - box[j].c[k]) > box[i].e[k] + box[j].e[k] - 0.004)) continue; const d = deep(made[i], made[j]); if (d > (/^ridge/.test(made[i].kind + '|') || /^ridge/.test(made[j].kind) ? 0.030 : 0.008)) out.clash.push([d, `${at(made[i])} in ${at(made[j])}`]); }
  out.clash.sort((a, b) => b[0] - a[0]); const was = made.map((o) => [...o.wp]); const seen = new Set(); let n = 0; const go = (o) => { const st = [o]; while (st.length) { const p = st.pop(); if (seen.has(p)) continue; seen.add(p); for (const l of p.links) for (const q of [l.a, l.b]) if (q && !seen.has(q)) st.push(q); } }; made.forEach((o, i) => { if (!list[i].loose && !seen.has(o)) { n++; go(o); } }); out.groups = n;
  let t = performance.now(), worst = 0; const steps = Math.round(secs * 60), over = new Map(); for (let i = 0; i < steps; i++) { const t0 = performance.now(); sim.step(1 / 60); worst = Math.max(worst, performance.now() - t0); if (i > 20) for (const o of sim.objects) if (o.maxUtil > 0.75) over.set(o, Math.max(over.get(o) ?? 0, o.maxUtil)); } out.ms = (performance.now() - t) / steps; out.worst = worst;
  over.forEach((u, o) => out.over.push([u, `${at(o)} ${o.mode ?? ''}`])); out.over.sort((a, b) => b[0] - a[0]); out.links2 = sim.links.length; out.fix = Math.max(0, ...sim.links.map((l) => l.util)); const wl = sim.links.slice().sort((a, b) => b.util - a.util)[0]; out.fixAt = wl ? `${at(wl.a)} to ${wl.b ? at(wl.b) : 'the ground'}` : '';
  made.forEach((o, i) => { if (!sim.objects.includes(o)) { out.lost++; out.moved.push([9, `${list[i].kind} is gone`]); return; } const d = Math.hypot(...o.wp.map((x, k) => x - was[i][k])); if (d > (out.lim ?? 0.012)) out.moved.push([d, `${at(o)}${list[i].loose ? ' (loose)' : ''}`]); }); out.moved.sort((a, b) => b[0] - a[0]); out.most = Math.max(0, ...sim.objects.map((o) => o.maxUtil)); out.sag = sim.objects.filter((o) => o.v && o.L).map((o) => [Math.max(...Array.from(o.v, Math.abs), ...Array.from(o.w, Math.abs)), o]).filter(([d, o]) => d > Math.max(0.008, o.L / 250)).map(([d, o]) => [d, `${at(o)} L ${o.L.toFixed(2)}`]).sort((a, b) => b[0] - a[0]); out.events = sim.events.map((e) => e.type).filter((e, i, a) => a.indexOf(e) === i); out.kg = made.reduce((s, o) => s + o.mass, 0); return out;
}
if (process.argv[1].endsWith('architect.test.mjs')) {
  for (const s of style === 'all' ? Object.keys(STYLES).filter(ready) : [style]) for (let i = +first; i < +first + +many; i++) {
    const d = design(s, i), o = check(d.parts), ok = !o.alone.length && !o.moved.length && !o.over.length && o.links === o.links2 && !o.clash.length && !o.sag.length; if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${s} ${i}: ${d.name}, ${d.note} · ${o.parts} parts, ${o.links} joints${o.links2 !== o.links ? ` (${o.links - o.links2} gone)` : ''}, ${o.groups} groups, ${(o.kg / 1000).toFixed(0)} t · most used ${(o.most * 100).toFixed(0)}%, fixing ${(o.fix * 100).toFixed(0)}% (${o.fixAt}) · ${o.ms.toFixed(1)} ms a step, worst ${o.worst.toFixed(0)}${o.events.length ? ' · ' + o.events : ''}`);
    const show = v ? 40 : 6; for (const [k, l] of [['alone', o.alone], ['clash', o.clash.map((c) => `${(c[0] * 1000).toFixed(0)} mm ${c[1]}`)], ['over', o.over.map((c) => `${(c[0] * 100).toFixed(0)}% ${c[1]}`)], ['sags', o.sag.map((c) => `${(c[0] * 1000).toFixed(0)} mm ${c[1]}`)], ['moved', o.moved.map((c) => `${(c[0] * 1000).toFixed(0)} mm ${c[1]}`)]]) if (l.length) console.log(`       ${k} (${l.length}): ${l.slice(0, show).join(' | ')}`);
  }
  console.log(bad ? `${bad} failed` : 'all stand'); process.exit(bad ? 1 : 0);
}
