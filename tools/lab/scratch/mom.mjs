import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), put = (k, x, z = 0, yaw = 0) => s.addBlock([x, SOLIDS[k].dims[1] / 2 + 0.001, z], { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, k), f = (x, n = 0) => x.toFixed(n);
const a = put('car_van', -3.2), b = put('car_hatch', 2.3), A = a.car, B = b.car; a.body.setLinvel({ x: 16.7, y: 0, z: 0 }, true); A.brake = B.brake = 0;
for (let i = 0; i < 26; i++) { s.step(s.world.timestep + 1e-9); let P = 0, T = 0; const p = s.ofCar(A), q = s.ofCar(B); for (const o of s.objects) P += o.mass * o.cl.v[0]; for (const o of [p, q]) for (const c of o.cs) if (c.other === -2) T += c.f[0]; console.log(i, 'P', f(P), 'lost', f(2400 * 16.7 - P), 'tyres', f(T / 120), 'A', f(p.cl.v[0], 2), f(p.mass), 'B', f(q.cl.v[0], 2), f(q.mass), 'body', f(p.cl.body.linvel().x, 2), f(q.cl.body.linvel().x, 2), 'n', s.objects.length); }
process.exit(0);
