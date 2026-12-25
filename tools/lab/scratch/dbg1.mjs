import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '/home/claude/framework-labs/src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor, isSolidKind } from '/home/claude/framework-labs/src/components/lab/engine/parts.ts';
import { design } from '/home/claude/framework-labs/src/components/lab/engine/architect.ts';
globalThis.__KD = process.argv[6]; await SIMD.init(); const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), list = design(process.argv[2] ?? 'cottage', +(process.argv[3] ?? 1)).parts, want = new RegExp(process.argv[4] ?? 'bed|stairs');
const made = list.map((p) => (isSolidKind(p.kind) ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded));
const at = (o) => `${o.kind}(${o.wp.map((x) => x.toFixed(3)).join(',')})`;
for (const o of made.filter((o) => want.test(o.kind))) { console.log(at(o), 'links', o.links.map((l) => `${(l.a === o ? l.b : l.a) ? at(l.a === o ? l.b : l.a) : 'ground'} x${l.count} len ${l.len.toFixed(2)}x${l.wide.toFixed(2)}`).join(' | ')); }
for (let i = 0; i < 90; i++) { sim.step(1 / 60); if (sim.events.length) { console.log('step', i, sim.events.splice(0).map((e) => `${e.type} ${e.label ?? e.obj?.kind ?? ''} ${(e.point ?? e.p ?? []).map?.((x) => +x.toFixed?.(2)) ?? ''}`).slice(0, 4).join(' | ')); } if (i < 12 || i % 15 === 0) console.log(i, made.filter((o) => want.test(o.kind) && sim.objects.includes(o)).map((o) => `${o.kind} ${(o.maxUtil * 100).toFixed(0)}% y ${(o.wp[1] * 1000).toFixed(1)} F ${(o.load ?? 0).toFixed(0)}`).join(' · ')); }
if (process.argv[5]) { const s2 = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), m2 = list.map((p) => (isSolidKind(p.kind) ? s2.addBlock(p.pos, p.quat, p.kind, p.scale) : s2.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
s2.assemble(m2.filter((_, i) => !list[i].loose), undefined, m2.filter((_, i) => list[i].founded)); for (let i = 0; i < 9; i++) s2.step(1 / 60);
for (const o of m2.filter((o) => want.test(o.kind))) for (const l of o.links) console.log(o.kind, 'to', l.a === o ? (l.b ? at(l.b) : 'ground') : at(l.a), 'F', l.Fi.map((x) => x.toFixed(0)).join(','), 'M', l.Mi.map((x) => x.toFixed(0)).join(','), 'util', l.util.toFixed(2)); }
