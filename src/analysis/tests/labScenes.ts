// Builds the lab's ready-made buildings without a browser, fixed together the way the lab fixes them, and hands back the
// saved scene with the lab's own mass for every part. Used by the converter's tests and by tools/analysis/lab-scenes.mjs.
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../components/lab/engine/sim.ts';
import { CATALOGUE, MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor, type MemberKind, type SolidKind } from '../../components/lab/engine/parts.ts';
import { PREBUILT, type PrebuiltKind } from '../../components/lab/engine/prebuilt.ts';
import { save, type Saved } from '../../components/lab/engine/state.ts';

/** The lab's catalogue, as the converter takes it. */
export const LAB = { MEMBERS, SOLIDS, MATERIALS, CATALOGUE, scaleSection };

let ready: Promise<void> | null = null;
export async function labScene(name: PrebuiltKind): Promise<{ scene: Saved; mass: number[] }> {
  await (ready ??= SIMD.init());
  type Rapier = Parameters<typeof createSim>[0];
  const sim = createSim(SIMD as unknown as Rapier, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), list = PREBUILT[name].build([0, 0, 0]);
  const made = list.map((p) => (p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind as SolidKind, p.scale)
    : sim.addMember(p.kind as MemberKind, p.pos, p.quat, p.L ?? MEMBERS[p.kind as MemberKind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
  sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded));
  const { state, ids } = save(sim), mass: number[] = [];
  for (const o of made) mass[ids.parts.get(o.id)!] = o.mass;
  return { scene: state, mass };
}
