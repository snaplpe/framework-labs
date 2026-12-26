// The mountains in winter: a terrace deep in snow above a valley, woods bent under their load, and across the valley a wall of rock and ice.
import type { Ground, Place, PlaceKind } from './stage';
import { createLand, things, type LandInfo } from './kit/land';
import { MARKS } from './kit/trace';
import { createNursery, createPlants } from './kit/plants';
import { createProps } from './kit/props';
import { createMotes } from './kit/motes';
import { CHOUGH, createFlock } from './kit/life';
import { along, bow, strolled, type P2 } from './kit/lines';

// snow lies on whatever is flat enough to hold it
const SNOWY = { look: 'float up1 = N.y * 0.75 + G.y * 0.45 + 0.35 * (vnoise(vP.xz * 2.3 + vP.y) - 0.5) + 0.12 * (vnoise(vP.xz * 11.0) - 0.5), sn = smoothstep(0.52, 0.70, up1); c = mix(c, vec3(0.86, 0.88, 0.92), sn); N = normalize(mix(N, G, sn * 0.85)); rough = mix(rough, 0.75, sn); gloss *= 1.0 - 0.7 * sn; ao = mix(ao, 1.0, sn * 0.7);' };
// the soft snow is not even: the wind has left it in low waves
const DRIFT = 'float drift(vec2 p) { return 0.60 * vnoise(p * 0.19 + vec2(3.0, 8.0)) + 0.28 * vnoise(vec2(p.x * 0.62 + p.y * 0.25, p.y * 0.40 - p.x * 0.16)) + 0.12 * vnoise(p * 1.7); }';
const HUTS: [number, number, number, number][] = [[47, -47, -0.75, 1.0], [-49, -58, 0.35, 1.05], [96, -20, -1.2, 0.95]], LAMPS: P2[] = [[-8.4, 15.6], [4.2, 20.6], [16.4, 24.6], [30.4, 24.4]];
const kind: PlaceKind = {
  air: { lat: 46.5, north: -40, tilt: -15, moon: 12.4, haze: 0.55, cover: 0.17, base: 3.1, top: 4.3, lumps: 9, wisps: 0.7, ground: [0.62, 0.65, 0.70], wind: [0.8, 0.5, 1.6], mist: [0.00035, -215, 38] },
  dust: [0.84, 0.87, 0.92], hour: 14.9, open: 1.02, snow: 0.85, soft: [0.16, 0.0006, 0.5], view: { turn: -35, up: 6, fill: 0.56 },
  async build(g: Ground): Promise<Place> {
    const { THREE, renderer, air, trace, near, dir } = g, info = (await (await fetch(`${dir}/place.json`)).json()) as LandInfo & { things: Record<string, [number, number]> }; let max = g.max;
    const land = await createLand(THREE, renderer, { info, dir, grounds: `${g.base}/ground`, max, air, soak: 0, reach: 1000, uniforms: { ...trace.uniforms }, head: `${MARKS} ${DRIFT}`,
      lift: 'if (max(abs(p.x), abs(p.z)) < 60.0) p.y += marksAt(p.xz).z * (0.42 + 0.58 * drift(p.xz));',
      paint: `{ float snowy = 1.0 - w[3] - 0.5 * w[4]; vec4 mk = marksAt(p.xz); float d0 = drift(p.xz), e = 0.12; vec2 dg = vec2(drift(p.xz + vec2(e, 0.0)) - drift(p.xz - vec2(e, 0.0)), drift(p.xz + vec2(0.0, e)) - drift(p.xz - vec2(0.0, e))) / (2.0 * e), ms = (marksSlope(p.xz) * (0.42 + 0.58 * d0) + mk.z * 0.58 * dg * smoothstep(60.0, 40.0, max(abs(p.x), abs(p.z)))) * snowy; float pit = clamp((uMarks.y - mk.z) / uMarks.y, -0.5, 1.0) * snowy;
        N = normalize(mix(N, ln.xyz, 0.45 * snowy)); N = normalize(N - vec3(ms.x, 0.0, ms.y)); open = mix(open, ln.w, 0.85 * snowy) * (1.0 - 0.32 * (1.0 - mk.w) * snowy); g.col *= mix(vec3(1.0), vec3(0.93, 0.965, 1.0), max(pit, 0.0)); gloss = 0.25 * snowy; g.rough = 0.62; }`,
      // crystals that catch the sun, each at its own moment
      finish: `{ float nearby = smoothstep(26.0, 3.0, dist) * (1.0 - w[3]); if (nearby > 0.0) { for (int i = 0; i < 2; i++) { float fr = i == 0 ? 95.0 : 37.0; vec2 gc = floor(p.xz * fr); vec3 r3 = hash32(gc + float(i) * 91.0); vec3 gn = normalize(vec3(r3.x - 0.5, 0.42, r3.y - 0.5)); vec2 q = fract(p.xz * fr) - r3.zy * 0.6 - 0.2; float s = pow(max(dot(normalize(V + uSun), gn), 0.0), 900.0) * smoothstep(0.20, 0.02, dot(q, q) * 4.0); L += uSunCol * sh * s * nearby * 26.0; } } }`,
      // the rock over there, a little crisper than its map
      farPaint: `{ float px = dist * 0.0007, bare = smoothstep(0.60, 0.25, dot(c, vec3(0.3333))) * smoothstep(0.12, 0.4, 1.0 - N.y), see = smoothstep(9.0, 3.0, px); if (bare * see > 0.0) { vec2 q = vec2(p.x * 0.8 + p.z * 0.6, p.y * 1.5) * 0.085; float a0 = vnoise(q), a1 = vnoise(q + vec2(0.0, 0.25)), a2 = vnoise(q + vec2(0.25, 0.0)); c *= 1.0 + bare * see * (a0 - 0.5) * 0.5; N = normalize(N - vec3((a2 - a0) * 0.8, (a1 - a0) * 1.4, (a2 - a0) * 0.6) * bare * see * 0.9); } }` });
    const nursery = createNursery(THREE, g.base, max), plants = createPlants(THREE, renderer, { air, land, max }), at = await things(`${dir}/things.bin.gz`, info.things), firs = await Promise.all(['spruce_snow', 'spruce_snow2', 'spruce_snow3'].map((n) => nursery.species(n)));
    plants.add(firs, at.spruce, { near: [20, 60, 150], stiff: 0.8, vary: 0.06, gloss: 0.3, thru: 0.5 }); plants.add(firs, at.forest, { flat: true, vary: 0.08, gloss: 0.3, thru: 0.5 }); plants.add(firs, at.farwood, { far: true, vary: 0.08, gloss: 0.3, thru: 0.5 }); near.add(plants.group); g.back.add(plants.back);
    const props = createProps(THREE, { air, land, base: g.base, max }), half = (k: number) => Array.from(at.stone).filter((_, i) => Math.floor(i / 4) % 2 === k); near.add(props.group);
    const laid = Promise.all([props.add('mossrocks', half(0), { sink: 0.10, tilt: 0.3, ...SNOWY }), props.add('greyrocks', half(1), { sink: 0.10, tilt: 0.3, ...SNOWY }),
      props.add('hut', HUTS.flat(), { sink: 0.03, lean: 0, fine: 1.4 }), props.add('lantern', LAMPS.flatMap(([x, z], i) => [x, z, 2.2 + i * 0.7, 1]), { lean: 0, ...SNOWY }), props.add('snowman', [-4.6, 16.2, -0.95, 1], { lean: 0, sink: 0.01 }), props.add('sled', [-2.4, 17.6, 2.3, 1], { sink: -0.35 }), props.add('skis', [-18.7, 6.6, 0.5, 1], { lean: 0 }), props.add('woodpile', [-19.4, -2.2, 1.62, 1], { lean: 0.5 }), props.add('signpost', [18.9, 26.4, 0.4, 1], { lean: 0, ...SNOWY }), props.add('oldbench', [27.2, -8.6, 2.2, 1], { ...SNOWY }),
      props.add('railfence', [...along(bow([[-58, -20], [-34, -39], [-6, -47], [22, -45]]), 2.7), ...along(bow([[29, -43], [50, -34], [66, -16]]), 2.7)], { ...SNOWY })]);
    const birds = createFlock(THREE, air, { look: CHOUGH, count: 16, centre: [14, 21, -46], roam: [46, 9, 30], speed: 8.5, seed: 4, glide: 0.6, beat: 3.4, floor: (x, z) => land.height(x, z) + 6 }); near.add(birds.herd.mesh);
    const flakes = createMotes(THREE, air, { count: max ? 9000 : 3000, box: [46, 26, 46], size: [0.010, 0.030], fall: 0.85, drift: 0.7, stray: 0.35, look: 'soft', colour: [0.93, 0.95, 1.0], shine: 0.6, land }); flakes.amount = 0.10; near.add(flakes.mesh);
    const bulbs = air.uniforms.uBulb.value as { set(x: number, y: number, z: number, w: number): void }[]; LAMPS.forEach(([x, z], i) => { const a = 2.2 + i * 0.7; bulbs[i].set(x + 0.42 * Math.cos(a), land.height(x, z) + 1.60, z - 0.42 * Math.sin(a), 1.5); }); HUTS.forEach(([x, z, a, s], i) => bulbs[4 + i].set(x + Math.sin(a) * 4.0 * s, land.height(x, z) + 2.0, z + Math.cos(a) * 4.0 * s, 3.5));
    // whoever built the snowman has walked about, and pulled the sled
    strolled(trace, [[-9.4, 5.2], [-9.0, 8.6], [-6.4, 13.2], [-5.2, 15.0]]); strolled(trace, [[-4.0, 15.4], [-3.0, 13.0], [2.0, 12.4], [7.0, 14.0], [12.5, 19.4]]); strolled(trace, [[-14.8, 5.0], [-17.0, 6.6], [-18.2, 3.6], [-18.5, 0.2]]); { const l = bow([[16.0, 20.4], [9.0, 17.0], [3.0, 17.6], [-1.6, 17.4]]); for (const s of [-0.15, 0.15]) for (let i = 0; i + 1 < l.length; i++) trace.stamp({ x: l[i][0], z: l[i][1] + s, r: 0.022, deep: 0.035, to: [l[i + 1][0], l[i + 1][1] + s] }); }
    await laid; await land.ready; await nursery.ready(); plants.settle(); let was: [number, number] | null = null, lying = 0.85;
    return {
      land, casts: true, snow: () => lying,
      knobs: [{ id: 'snow', label: 'Snowfall', min: 0, max: 1, step: 0.05, value: 0.1, show: (v) => (v < 0.02 ? 'none' : v < 0.25 ? 'a few flakes' : v < 0.6 ? 'snowing' : 'thick') }, { id: 'wind', label: 'Wind', min: 0, max: 12, step: 0.5, value: 1.5, show: (v) => `${v} m/s` }],
      turn(id, v) { if (id === 'snow') { flakes.amount = v; trace.heal = 0.0003 + v * 0.006; lying = 0.85 + 0.15 * v; air.set({ cover: 0.17 + 0.75 * Math.max(0, v - 0.1), mist: [0.00035 + 0.004 * Math.max(0, v - 0.1), v > 0.15 ? -40 : -215, v > 0.15 ? 300 : 38] }); } if (id === 'wind') air.set({ wind: [air.state.wind[0], air.state.wind[1], v] }); },
      point(p, v, down) { if (!p || !down) { was = null; return; } if (was && Math.hypot(p[0] - was[0], p[2] - was[1]) > 0.06) { trace.stamp({ x: was[0], z: was[1], r: 0.10, deep: 0.10, to: [p[0], p[2]] }); was = [p[0], p[2]]; } else if (!was) { trace.stamp({ x: p[0], z: p[2], r: 0.11, deep: 0.10 }); was = [p[0], p[2]]; } void v; },
      update(dt) { plants.update(g.camera); props.update(g.camera); flakes.update(dt, g.camera.position); birds.update(dt, g.camera.position); },
      detail(m) { max = m; }, dispose() { flakes.dispose(); birds.dispose(); props.dispose(); plants.dispose(); nursery.dispose(); land.dispose(); },
    };
  },
};
export default kind;
