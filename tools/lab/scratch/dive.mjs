import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
await SIMD.init(); const s = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), k = process.argv[2] ?? 'car_sedan', o = s.addBlock([0, SOLIDS[k].dims[1] / 2 + 0.001, 0], undefined, k), car = o.car, f = (x, n = 3) => x.toFixed(n);
o.body.setLinvel({ x: 13.9, y: 0, z: 0 }, true); car.brake = +(process.argv[3] ?? 1);
for (let i = 0; i < 60; i++) { s.step(s.world.timestep + 1e-9); const p = s.ofCar(car), q = p.wr, pitch = Math.asin(2 * (q.x * q.y + q.w * q.z)) * 57.3; if (i % 3 === 0) console.log(i, 'v', f(p.cl.v[0], 2), 'vy', f(p.cl.v[1], 2), 'pitch', f(pitch, 2), 'w', p.cl.w.map((x) => f(x, 2)).join(' '), 'up', car.wheels.map((w) => f(w.up)).join(' '), 'F', p.cs.map((c) => `${f(c.f[1], 0)}/${f(c.f[0], 0)}@${c.other}`).join(' '), 'touch', p.touch.size); }
process.exit(0);
