// Puts a model down as anybody would, nine ways: on level ground turned any way, let go a millimetre or two centimetres up, and on the springy floor of a room upstairs.
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s2 = Math.SQRT1_2;
const WAYS = []; for (const turn of [0, 0.4, Math.PI / 2, 2.1]) for (const drop of [0.001, 0.02]) WAYS.push({ turn, drop, up: false, name: `turned ${turn.toFixed(1)}, from ${drop * 1000} mm` }); WAYS.push({ turn: 0, drop: 0.001, up: true, name: 'on a floor upstairs' });
export const solidKinds = Object.keys(SOLIDS);
/** each(sim, object, way) after every step until it returns false. */
export function stand(kind, each, steps = 150) {
  for (const way of WAYS) {
    if (kind === 'basin' && way.drop > 0.01) continue;      // (a basin on its pedestal, with no wall behind it, is as easily tipped over as a real one)
    const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }); let y0 = 0;
    if (way.up) {
      const parts = [], posts = []; for (const z of [-2.5, 2.5]) for (const x of [-1.2, 0, 1.2]) { const p = sim.addMember('wall_render', [x, 1.2, z], { x: 0.5, y: 0.5, z: 0.5, w: 0.5 }, 2.4); parts.push(p); posts.push(p); }
      for (const x of [-1.2, 0, 1.2]) parts.push(sim.addMember('clt', [x, 2.48, 0], { x: 0, y: -s2, z: 0, w: s2 }, 5.14, null, 0, [1.6, 1])); sim.assemble(parts, undefined, posts); y0 = 2.56;
    }
    const o = sim.addBlock([0.1, 9, 0.05], { x: 0, y: Math.sin(way.turn / 2), z: 0, w: Math.cos(way.turn / 2) }, kind); if (!o.kit) return false; o.body.setTranslation({ x: 0.1, y: y0 + o.half[1] - (o.off?.[1] ?? 0) + way.drop, z: 0.05 }, true);
    for (let i = 0; i < steps; i++) { sim.step(1 / 60); if (each(sim, o, way, i) === false) break; }
  }
  return true;
}
