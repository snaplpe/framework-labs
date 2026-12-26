// The beach: a bay of pale sand with palms behind it, a shallow lagoon where the swell comes in and breaks, a reef further out, and an island on the horizon.
import type { Ground, Place, PlaceKind } from './stage';
import { createLand, type LandInfo } from './kit/land';
import { MARKS } from './kit/trace';
import { chart, things } from './kit/land';
import { createGrass } from './kit/grass';
import { createNursery, createPlants } from './kit/plants';
import { createProps } from './kit/props';
import { GULL, createCrabs, createFlock, createPod, createSchool } from './kit/life';
import { createSpray } from './kit/motes';
import { SHALLOWS, SHORE, createSea, type Bay } from './kit/sea';

const S = [0.5736, -0.8192], R = 420, FAR = 40, bay: Bay = { cx: S[0] * (FAR + R), cz: S[1] * (FAR + R), r: R, level: -1.6, sx: S[0], sz: S[1] };
const CLEAR: [number, number, number] = [0.36, 0.062, 0.040], TINT: [number, number, number] = [0.010, 0.105, 0.115];      // how fast the water takes red, green and blue out of the light, per metre; what it gives back
const kind: PlaceKind = {
  air: { lat: -17, north: 139, tilt: -12, moon: 12.4, haze: 1.0, cover: 0.20, base: 0.70, top: 2.1, lumps: 9, wisps: 0.35, ground: [0.10, 0.12, 0.11], wind: [-0.75, 0.55, 4.6], mist: [0, -50, 30] },
  dust: [0.68, 0.59, 0.46], sea: 120, hour: 9.4, soft: [0.035, 0.0004, 0.5], marks: [6, -12], view: { turn: -35, up: 7, fill: 0.62 },
  async build(g: Ground): Promise<Place> {
    const { THREE, renderer, air, trace, near, dir } = g, info = (await (await fetch(`${dir}/place.json`)).json()) as LandInfo & { things: Record<string, [number, number]> }; let max = g.max, rough = 0.95;
    const sea = createSea(THREE, renderer, { bay, air, max, base: g.base, height: rough, lens: g.lens, reach: 1000, clear: CLEAR, tint: TINT });
    const sand = { uClearW: { value: new THREE.Vector3(...CLEAR) } };
    const land = await createLand(THREE, renderer, { info, dir, grounds: `${g.base}/ground`, max, air, soak: 0.35, reach: 1000, uniforms: { ...sea.uniforms, ...trace.uniforms, ...sand },
      head: `${MARKS} ${SHALLOWS(bay)} uniform vec3 uClearW;`,
      lift: 'if (max(abs(p.x), abs(p.z)) < 60.0) { vec2 q0 = shoreOf(p.xz); p.y += marksAt(p.xz).z * smoothstep(-2.0, -12.0, q0.x); }',
      paint: `{ vec2 sq = shoreOf(p.xz); bool reach1 = sq.x > ${(SHORE.d0 + 0.5).toFixed(1)} && sq.x < ${(SHORE.d1 - 1).toFixed(1)} && abs(sq.y) < 318.0; vec4 ss = reach1 ? texture(tSurf, simUv(sq)) : vec4(0.0), ff = reach1 ? texture(tFoam, simUv(sq)) : vec4(0.0); float up = p.y - SEA, water = reach1 ? ss.y : max(0.0, -up), sandy = max(0.0, 1.0 - w[3] - w[4]);
        // where something has pressed the sand down
        vec4 mk = marksAt(p.xz); vec2 ms = marksSlope(p.xz) * sandy; float pit = clamp((uMarks.y - mk.z) / uMarks.y, -0.5, 1.0) * sandy; N = normalize(N - vec3(ms.x, 0.0, ms.y) * 1.15); open *= 1.0 - 0.42 * (1.0 - mk.w) * sandy; g.col *= 1.0 - 0.10 * max(pit, 0.0);
        { float calm1 = smoothstep(0.35, 0.72, vnoise(p.xz * 0.12 + 3.0) * 0.7 + vnoise(p.xz * 0.41) * 0.3) * 0.72 * w[0]; N = normalize(mix(N, ln.xyz, calm1)); }
        // wet where the water has just been, and damp a little above that
        float n1 = vnoise(p.xz * 0.7) * 0.6 + vnoise(p.xz * 2.9) * 0.4, damp = (1.0 - smoothstep(0.42, 0.80, up + (n1 - 0.5) * 0.34)) * sandy, film = max(ff.b, smoothstep(0.0, 0.004, water)); wet = max(damp * 0.55, smoothstep(0.0, 0.7, film)) * (1.0 - 0.5 * w[3]); vec3 dry = g.col; g.col = mix(dry, mix(dry * dry * 0.62 + dry * 0.16, dry * 0.80, smoothstep(0.01, 0.12, water)), wet * sandy); N = normalize(mix(N, ln.xyz, damp * 0.55)); g.col = mix(g.col, dry * 0.5, wet * w[4]);
        gloss = wet * (sandy * (0.15 + 0.85 * smoothstep(0.35, 1.0, film)) + w[4] * 0.6); g.rough = mix(g.rough, 0.34, wet); N = normalize(mix(N, ln.xyz, sandy * smoothstep(0.4, 1.0, film) * 0.88 * (1.0 - smoothstep(0.02, 0.25, water)))); wet *= smoothstep(0.5, 1.0, film);
        if (water > 0.003) { gloss *= 1.0 - smoothstep(0.003, 0.03, water); vec3 down = exp(-uClearW * water / max(uSun.y, 0.25)); float cau = net(p.xz + uSun.xz / max(uSun.y, 0.2) * water, water, dist); sunK = down * mix(1.0, cau, smoothstep(0.02, 0.35, water) * (1.0 - smoothstep(12.0, 80.0, dist)) * smoothstep(5.0, 1.0, water) * 0.55) * (1.0 - 0.6 * ff.r); skyK = exp(-uClearW * water * 1.2) * (1.0 - 0.5 * ff.r); } }` });
    trace.wash(`${SHALLOWS(bay).replace(/uniform vec4 uSeaP;/, 'uniform vec4 uSeaP; uniform float uTime; float hash11(float p) { return fract(sin(p * 127.1) * 43758.5); } vec2 hash22(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5); }')} float washed(vec2 p) { vec2 q = shoreOf(p); if (q.x < ${(SHORE.d0 + 1).toFixed(1)}) return 0.0; vec4 s = texture(tSurf, simUv(q)); return smoothstep(0.004, 0.05, s.y) * (0.004 + 0.02 * length(s.zw)); }`, { ...sea.uniforms, uTime: air.uniforms.uTime });
    near.add(sea.mesh); g.back.add(sea.rim); const at = await things(`${dir}/things.bin.gz`, info.things), nursery = createNursery(THREE, g.base, max), plants = createPlants(THREE, renderer, { air, land, max }), [palms, bushes, trees] = await Promise.all([['palm', 'palm2', 'palm3'], ['bush', 'bush2'], ['jungle', 'jungle2', 'jungle3']].map((l) => Promise.all(l.map((n) => nursery.species(n)))));
    plants.add(palms, at.palm, { stiff: 1.6, gloss: 1.8, vary: 0.12, mirror: false }); plants.add(palms, at.farpalm, { flat: true, vary: 0.12 }); plants.add(palms, at.islepalm, { far: true, vary: 0.12 }); plants.add(bushes, at.shrub, { gloss: 2, near: [8, 30, 90], stiff: 0.35, mirror: false }); plants.add(trees, at.jungle, { flat: true, vary: 0.3 }); near.add(plants.group); g.back.add(plants.back);
    const map = await chart(THREE, `${dir}/grass.webp`), grass = createGrass(THREE, { air, land, trace, map, size: 256, outside: [0, 0.4, 0.2], max, kind: { tall: [0.08, 0.55], wide: 0.008, lean: 0.55, root: [0.040, 0.062, 0.016], tip: [0.17, 0.27, 0.060], dry: [0.50, 0.41, 0.20], dead: 0.10, thick: 0.8, tufts: 0.9 } }); near.add(grass.group);
    // ---------- what lies and stands about
    const props = createProps(THREE, { air, land, base: g.base, max }), spot = (d: number, t: number): [number, number] => { const a = t / R, r = R - d; return [bay.cx + r * (-S[1] * Math.sin(a) - S[0] * Math.cos(a)), bay.cz + r * (S[0] * Math.sin(a) - S[1] * Math.cos(a))]; }, out = (t: number) => { const a = t / R; return [S[0] * Math.cos(a) + S[1] * Math.sin(a), S[1] * Math.cos(a) - S[0] * Math.sin(a)]; }; near.add(props.group);
    const facing = (t: number, more = 0) => { const [x, z] = out(t); return Math.atan2(x, z) + more; }, put = (l: [number, number, number, number][]) => { const o: number[] = []; for (const [d, t, turn, size] of l) o.push(...spot(d, t), facing(t, turn), size); return o; }; let sd = 5; const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
    const wet = { head: 'float SEAL = -1.6;', look: 'float wt = 1.0 - smoothstep(0.15, 0.75, vP.y - SEAL + 0.3 * (vnoise(vP.xz * 1.7) - 0.5)); c *= mix(1.0, 0.42, wt); rough = mix(rough, 0.30, wt); gloss = mix(gloss, 1.0, wt); c = mix(c, c * vec3(0.72, 0.85, 0.42), 0.6 * wt * smoothstep(0.35, 0.7, vnoise(vP.xz * 0.9 + vP.y)));' }, reef: [number, number, number, number][] = []; for (let i = 0; i < 34; i++) { const t = (i % 2 ? 1 : -1) * (205 + rnd() * 90); reef.push([-7 + rnd() * 17, t, rnd() * 6.3, 1.2 + rnd() * 2.4]); } const few: [number, number, number, number][] = [[-3.5, 66, 0.4, 1.5], [0.5, 71, 2.2, 1.9], [-6.5, 73, 4.0, 1.1], [3.8, 76, 1.2, 1.6], [-1.5, 79, 5.1, 1.2]];
    const laid = Promise.all([
      props.add('seacrag', put([...reef.filter((_, i) => i % 3 === 0), ...few.slice(0, 2)]), { sink: 0.12, vary: 0.1, tint: [0.62, 0.60, 0.56], ...wet }), props.add('ledge', put([...reef.filter((_, i) => i % 3 === 1), few[3]]), { sink: 0.10, vary: 0.1, tint: [0.62, 0.60, 0.56], ...wet }), props.add('boulder', put([...reef.filter((_, i) => i % 3 === 2), ...few.slice(2, 3), few[4], [-14, 70, 2, 0.7], [-11, 76.5, 0.5, 0.5]]), { sink: 0.15, tilt: 0.5, vary: 0.1, tint: [0.70, 0.68, 0.66], ...wet }),
      props.add('driftlog', put([[-11.5, 44, 1.35, 0.95], [-14, -78, 1.8, 1.0]]), { sink: 0.10 }), props.add('driftwood', put(Array.from({ length: 34 }, () => [-9.6 - rnd() * 2.2, (rnd() - 0.5) * 190, rnd() * 6.3, 0.35 + rnd() * 0.75] as [number, number, number, number])), { sink: 0.05 }), props.add('shells', at.shell, { tilt: 0.7, lean: 1, vary: 0.25, fine: 1.4, mirror: false }), props.add('starfish', put([[-3.1, 3.2, 1, 1.1], [-4.4, -9, 2, 0.9], [-5.2, 12.4, 3, 1], [-2.6, 21, 4, 1.2], [-6.0, -21, 5, 1], [-4.0, 33, 6, 0.8]]), { lean: 1, sink: 0.1, mirror: false }),
      props.add('jetty', put([[-17, -44, Math.PI, 1], [7.071, -44, Math.PI, 1]]), { y: -0.46, lean: 0, look: `float wt = 1.0 - smoothstep(-0.2, 0.55, vP.y + 1.6 + 0.2 * vnoise(vP.xz * 7.0)); c *= mix(1.0, 0.40, wt); c = mix(c, vec3(0.03, 0.05, 0.02), 0.5 * wt * vnoise(vec2(vP.x * 9.0, vP.y * 5.0)));` }), props.add('boat', put([[-9.2, 27, 0.35, 1]]), { sink: 0.0, tilt: 0.16 }), props.add('parasol', put([[-13.6, 5.2, 0.4, 1]]), { lean: 0 }), props.add('lounger', put([[-13.9, 3.9, 0.10, 1], [-13.7, 6.5, -0.12, 1]]), { lean: 0.6 }), props.add('towel', put([[-11.3, 9.4, 0.3, 1]]), { lean: 1 }), props.add('surfboard', put([[-19.2, 15.3, 0.7, 1]]), { lean: 0, tilt: 0.12, sink: 0.12 }),
    ]);
    // ---------- what is alive
    const spray = createSpray(THREE, air, max ? 1600 : 500), gulls = createFlock(THREE, air, { look: GULL, count: max ? 11 : 7, centre: [18, 13, -52], roam: [58, 8, 46], speed: 8.5, floor: (x, z) => Math.max(land.height(x, z), -1.6) }), crabs = createCrabs(THREE, air, { homes: Array.from({ length: max ? 18 : 10 }, () => spot(-5.5 - rnd() * 6.5, -16 + rnd() * 52)), ground: (x, z) => land.height(x, z) + 0.002, wet: (x, z) => sea.at(x, z).depth });
    const fish = createSchool(THREE, air, { look: { long: 0.16, deep: 0.52, wide: 0.20, back: [0.02, 0.10, 0.30], side: [0.03, 0.22, 0.60], belly: [0.75, 0.62, 0.05], fin: [0.80, 0.60, 0.04] }, count: max ? 34 : 18, at: [...spot(17, 8), 0].map((v, i, a) => [a[0], -2.6, a[1]][i]) as [number, number, number], roam: 9, speed: 0.55, water: (x, z) => { const y = land.height(x, z); return [y + 0.02, Math.max(y, -1.75)]; } });
    const pod = createPod(THREE, air, { path: (q) => { const t = 60 - q * 1.25, a = t / R, r = R - 150; return [bay.cx + r * (-S[1] * Math.sin(a) - S[0] * Math.cos(a)), bay.cz + r * (S[0] * Math.sin(a) - S[1] * Math.cos(a))]; }, level: -1.6, every: 34, splash: (x, y, z, big) => spray.burst(x, y, z, 12, 3.2 * big, 1.6, 0.35) }); near.add(spray.mesh, gulls.herd.mesh, crabs.herd.mesh, fish.herd.mesh, pod.herd.mesh); let scare: [number, number, number] | null = null;
    await laid; await land.ready; await nursery.ready(); plants.settle(); let was: [number, number] | null = null, heading = 0;
    for (let i = 0; i < 90; i++) sea.update(1 / 30, g.camera);
    return {
      land, casts: true,
      knobs: [{ id: 'waves', label: 'Waves', min: 0.2, max: 2.2, step: 0.05, value: rough, show: (v) => (v < 0.45 ? 'calm' : v < 0.9 ? 'gentle' : v < 1.4 ? 'lively' : 'heavy') }, { id: 'wind', label: 'Wind', min: 0, max: 14, step: 0.5, value: 4.5, show: (v) => `${v} m/s` }],
      turn(id, v) { if (id === 'waves') { rough = v; sea.waves(v); } if (id === 'wind') air.set({ wind: [air.state.wind[0], air.state.wind[1], v] }); },
      water: (x, z, still) => { if (still) return land.height(x, z) < bay.level ? bay.level : -1e6; const w = sea.at(x, z); return w.depth > 0.03 ? w.y : -1e6; },
      splash(p, size, speed) { sea.splash(p[0], p[2], Math.min(1.6, 0.35 + size), -Math.min(0.5, 0.05 * speed * Math.sqrt(size)), 0, 0); spray.burst(p[0], p[1] + 0.05, p[2], Math.min(80, 6 + 10 * size * speed), 0.9 + 0.45 * speed, 0.5 + 0.22 * speed, 0.05 + 0.05 * size); },
      point(p, v, down) {
        scare = p; if (!p) { was = null; return; } const w = sea.at(p[0], p[2]), speed = Math.hypot(v[0], v[1]);
        if (w.depth > 0.03) { if (down || speed > 0.5) sea.splash(p[0], p[2], 0.55, down ? -0.10 : -0.03, v[0] * 0.05, v[1] * 0.05); was = null; return; }
        if (!down) { was = null; return; } if (was && Math.hypot(p[0] - was[0], p[2] - was[1]) > 0.05) { trace.stamp({ x: was[0], z: was[1], r: 0.055, deep: 0.03, to: [p[0], p[2]] }); was = [p[0], p[2]]; } else if (!was) { trace.stamp({ x: p[0], z: p[2], r: 0.06, deep: 0.03 }); was = [p[0], p[2]]; } heading = Math.atan2(v[1], v[0]); void heading;
      },
      update(dt) { sea.update(dt, g.camera); plants.update(g.camera); grass.update(g.camera); props.update(g.camera); const eye = g.camera.position; gulls.update(dt, eye); crabs.update(dt, eye, scare); fish.update(dt, scare); pod.update(dt); if (dt > 0) sea.breaking(max ? 26 : 9, (x, y, z, vx, vz, h) => { if ((x - eye.x) ** 2 + (z - eye.z) ** 2 < 14000) spray.burst(x, y + 0.05, z, 2, 1.0 + 2.2 * h, 0.9, 0.16 + 0.22 * h, vx * 0.75, vz * 0.75); }); spray.update(dt); },
      detail(m) { max = m; grass.detail(m); }, dispose() { spray.dispose(); gulls.dispose(); crabs.dispose(); fish.dispose(); pod.dispose(); props.dispose(); plants.dispose(); nursery.dispose(); grass.dispose(); map.dispose(); sea.dispose(); land.dispose(); },
    };
  },
};
export default kind;
