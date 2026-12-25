// The mountains in winter: a terrace deep in snow above a valley, woods bent under their load, and across the valley a wall of rock and ice.
import type { Ground, Place, PlaceKind } from './stage';
import { createLand, things, type LandInfo } from './kit/land';
import { MARKS } from './kit/trace';
import { createNursery, createPlants } from './kit/plants';
import { createProps } from './kit/props';
import { createMotes } from './kit/motes';

const SNOWY = { look: 'float up1 = N.y * 0.75 + G.y * 0.45 + 0.35 * (vnoise(vP.xz * 2.3 + vP.y) - 0.5) + 0.12 * (vnoise(vP.xz * 11.0) - 0.5), sn = smoothstep(0.52, 0.70, up1); c = mix(c, vec3(0.86, 0.88, 0.92), sn); N = normalize(mix(N, G, sn * 0.85)); rough = mix(rough, 0.75, sn); gloss *= 1.0 - 0.7 * sn; ao = mix(ao, 1.0, sn * 0.7);' };
const kind: PlaceKind = {
  air: { lat: 46.5, north: -40, tilt: -15, moon: 12.4, haze: 0.55, cover: 0.17, base: 3.1, top: 4.3, lumps: 9, wisps: 0.7, ground: [0.62, 0.65, 0.70], wind: [0.8, 0.5, 1.6], mist: [0.00035, -215, 38] },
  hour: 13.9, open: 1.08, snow: 0.85, soft: [0.15, 0.0006, 0.5], view: { turn: -35, up: 6, fill: 0.56 },
  async build(g: Ground): Promise<Place> {
    const { THREE, renderer, air, trace, near, dir } = g, info = (await (await fetch(`${dir}/place.json`)).json()) as LandInfo & { things: Record<string, [number, number]> }; let max = g.max;
    const land = await createLand(THREE, renderer, { info, dir, grounds: `${g.base}/ground`, max, air, reach: 1000, uniforms: { ...trace.uniforms }, head: MARKS,
      lift: 'if (max(abs(p.x), abs(p.z)) < 40.0) p.y += marksAt(p.xz).z;',
      paint: `{ float snowy = 1.0 - w[3] - 0.5 * w[4]; vec4 mk = marksAt(p.xz); vec2 ms = marksSlope(p.xz) * snowy; float pit = clamp((uMarks.y - mk.z) / uMarks.y, -0.5, 1.0) * snowy; N = normalize(N - vec3(ms.x, 0.0, ms.y) * 0.9); open *= 1.0 - 0.30 * max(pit, 0.0); g.col *= mix(vec3(1.0), vec3(0.93, 0.965, 1.0), max(pit, 0.0));
        N = normalize(mix(N, ln.xyz, 0.35 * snowy)); gloss = 0.25 * snowy; g.rough = 0.62; }`,
      // crystals that catch the sun, each at its own moment
      finish: `{ float nearby = smoothstep(26.0, 3.0, dist) * (1.0 - w[3]); if (nearby > 0.0) { for (int i = 0; i < 2; i++) { float fr = i == 0 ? 95.0 : 37.0; vec2 gc = floor(p.xz * fr); vec3 r3 = hash32(gc + float(i) * 91.0); vec3 gn = normalize(vec3(r3.x - 0.5, 0.42, r3.y - 0.5)); vec2 q = fract(p.xz * fr) - r3.zy * 0.6 - 0.2; float s = pow(max(dot(normalize(V + uSun), gn), 0.0), 900.0) * smoothstep(0.20, 0.02, dot(q, q) * 4.0); L += uSunCol * sh * s * nearby * 26.0; } } }`,
      // the rock over there: ledges and cracks finer than the map knows, as fine as the eye can tell from here
      farPaint: `{ float px = dist * 0.0008, st = 1.0 - N.y, rk1 = smoothstep(0.62, 0.30, dot(c, vec3(0.3333))) * smoothstep(0.10, 0.35, st), n1 = 0.0, a1 = 1.0; vec2 q = vec2(p.x * 0.8 + p.z * 0.6, p.y * 1.7) * 0.020; vec3 g1 = vec3(0.0); for (int i = 0; i < 4; i++) { float f = exp2(float(i)), vis = smoothstep(0.7, 2.2, 50.0 / f / px * 0.5); if (vis <= 0.0) break; float v0 = vnoise(q * f + vec2(p.z * 0.011 * f, 0.0)), v1 = vnoise((q + vec2(0.0, 0.05)) * f + vec2(p.z * 0.011 * f, 0.0)), v2 = vnoise((q + vec2(0.05, 0.0)) * f + vec2(p.z * 0.011 * f, 0.0)); n1 += (v0 - 0.5) * a1 * vis; g1 += vec3((v2 - v0) * 0.8, (v1 - v0) * 1.7, (v2 - v0) * 0.6) * a1 * vis; a1 *= 0.72; } c *= 1.0 + rk1 * n1 * 0.9; N = normalize(N - g1 * (0.9 * rk1 + 0.10)); float ledge = smoothstep(0.10, 0.34, n1 + 0.5 * (N.y - 0.45)) * smoothstep(0.05, 0.3, st); c = mix(c, vec3(0.84, 0.865, 0.91), ledge * rk1 * 0.85); }` });
    const nursery = createNursery(THREE, g.base, max), plants = createPlants(THREE, renderer, { air, land, max }), at = await things(`${dir}/things.bin.gz`, info.things), firs = await Promise.all(['spruce_snow', 'spruce_snow2', 'spruce_snow3'].map((n) => nursery.species(n)));
    plants.add(firs, at.spruce, { near: [20, 60, 150], stiff: 0.8, vary: 0.06, gloss: 0.3, thru: 0.5 }); plants.add(firs, at.forest, { flat: true, vary: 0.08, gloss: 0.3, thru: 0.5 }); plants.add(firs, at.farwood, { far: true, vary: 0.08, gloss: 0.3, thru: 0.5 }); near.add(plants.group); g.back.add(plants.back);
    const props = createProps(THREE, { air, land, base: g.base, max }), half = (k: number) => Array.from(at.stone).filter((_, i) => Math.floor(i / 4) % 2 === k); near.add(props.group); const laid = Promise.all([props.add('mossrocks', half(0), { sink: 0.10, tilt: 0.3, ...SNOWY }), props.add('greyrocks', half(1), { sink: 0.10, tilt: 0.3, ...SNOWY })]);
    const flakes = createMotes(THREE, air, { count: max ? 9000 : 3000, box: [46, 26, 46], size: [0.010, 0.030], fall: 0.85, drift: 0.7, stray: 0.35, look: 'soft', colour: [0.93, 0.95, 1.0], shine: 0.6, land }); flakes.amount = 0.10; near.add(flakes.mesh);
    await laid; await land.ready; await nursery.ready(); plants.settle(); let was: [number, number] | null = null, lying = 0.85;
    return {
      land, casts: true, snow: () => lying,
      knobs: [{ id: 'snow', label: 'Snowfall', min: 0, max: 1, step: 0.05, value: 0.1, show: (v) => (v < 0.02 ? 'none' : v < 0.25 ? 'a few flakes' : v < 0.6 ? 'snowing' : 'thick') }, { id: 'wind', label: 'Wind', min: 0, max: 12, step: 0.5, value: 1.5, show: (v) => `${v} m/s` }],
      turn(id, v) { if (id === 'snow') { flakes.amount = v; trace.heal = 0.0003 + v * 0.006; lying = 0.85 + 0.15 * v; air.set({ cover: 0.17 + 0.75 * Math.max(0, v - 0.1), mist: [0.00035 + 0.004 * Math.max(0, v - 0.1), v > 0.15 ? -40 : -215, v > 0.15 ? 300 : 38] }); } if (id === 'wind') air.set({ wind: [air.state.wind[0], air.state.wind[1], v] }); },
      point(p, v, down) { if (!p || !down) { was = null; return; } if (was && Math.hypot(p[0] - was[0], p[2] - was[1]) > 0.06) { trace.stamp({ x: was[0], z: was[1], r: 0.10, deep: 0.10, to: [p[0], p[2]] }); was = [p[0], p[2]]; } else if (!was) { trace.stamp({ x: p[0], z: p[2], r: 0.11, deep: 0.10 }); was = [p[0], p[2]]; } void v; },
      update(dt) { plants.update(g.camera); props.update(g.camera); flakes.update(dt, g.camera.position); },
      detail(m) { max = m; }, dispose() { flakes.dispose(); props.dispose(); plants.dispose(); nursery.dispose(); land.dispose(); },
    };
  },
};
export default kind;
