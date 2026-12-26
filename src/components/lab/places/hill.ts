// The hill: open grassland with a track winding up to the house, big oaks, dry-stone walls, wild flowers, sheep, and old farmland as far as one can see.
import type { Ground, Place, PlaceKind } from './stage';
import { chart, createLand, things, type LandInfo } from './kit/land';
import { createGrass } from './kit/grass';
import { createNursery, createPlants } from './kit/plants';
import { createProps } from './kit/props';
import { createBlooms } from './kit/blooms';
import { BUZZARD, SWALLOW, createButterflies, createFlock, createSheep } from './kit/life';
import { bow, along } from './kit/lines';

const MOSS = { look: 'float ms = smoothstep(0.35, 0.8, N.y * 0.6 + vnoise(vP.xz * 3.1 + vP.y * 2.0) * 0.7 - 0.25); c = mix(c, vec3(0.085, 0.105, 0.035) * (0.7 + 0.6 * vnoise(vP.xz * 21.0)), ms * 0.8); float lc = smoothstep(0.62, 0.75, vnoise(vP.xz * 7.0 + vP.yy * 5.0)); c = mix(c, vec3(0.42, 0.42, 0.36), lc * 0.35);' };
const WALL: [number, number][] = [[-86, 6], [-62, -14], [-36, -33], [-8, -41], [16, -44], [44, -41], [74, -30], [104, -10]], TRACK: [number, number][] = [[-9.2, 16], [-4.8, 22], [1.0, 28.5], [6.0, 37], [8.2, 47], [5.5, 58], [-2, 70]];
const kind: PlaceKind = {
  air: { lat: 47, north: -33, tilt: 19, moon: 12.4, haze: 1.1, cover: 0.26, base: 1.25, top: 2.7, lumps: 14, wisps: 0.55, ground: [0.075, 0.095, 0.032], wind: [0.85, 0.45, 3.6], mist: [0, -50, 30] },
  dust: [0.37, 0.29, 0.20], hour: 16.6, open: 1.35, soft: [0.03, 0.01, 0.30], view: { turn: -35, up: 7, fill: 0.62 },
  async build(g: Ground): Promise<Place> {
    const { THREE, renderer, air, trace, near, dir } = g, info = (await (await fetch(`${dir}/place.json`)).json()) as LandInfo & { things: Record<string, [number, number]> }; let max = g.max;
    const land = await createLand(THREE, renderer, { info, dir, grounds: `${g.base}/ground`, max, air, soak: 0.5, reach: 1000,
      // under the grass it is dim, and there is more earth to be seen than from afar
      paint: `{ float n1 = 1.0 - smoothstep(16.0, 70.0, dist); g.col *= mix(vec3(1.0), vec3(0.62, 0.60, 0.55), n1 * w[0]); open *= 1.0 - 0.35 * n1 * w[0]; }` });
    const map = await chart(THREE, `${dir}/grass.webp`), grass = createGrass(THREE, { air, land, trace, map, size: 256, outside: [0.95, 0.62, 0.3], max, kind: { tall: [0.05, 0.78], wide: 0.0062, lean: 0.62, root: [0.048, 0.068, 0.016], tip: [0.240, 0.300, 0.072], dry: [0.50, 0.41, 0.20], dead: 0.05, thick: 1, tufts: 0.8 } }); near.add(grass.group);
    const nursery = createNursery(THREE, g.base, max), plants = createPlants(THREE, renderer, { air, land, max }), at = await things(`${dir}/things.bin.gz`, info.things), kinds = [['oak', 'oak2'], ['oak', 'beech', 'beech2'], ['poplar', 'poplar2'], ['hedge', 'hedge2']], [oaks, woods, poplars, shrubs] = await Promise.all(kinds.map((l) => Promise.all(l.map((n) => nursery.species(n)))));
    plants.add(oaks, at.oak); plants.add(woods, at.wood, { vary: 0.24 }); plants.add(woods, at.farwood, { far: true, vary: 0.24 }); plants.add(shrubs, [...Array.from(at.hedge), ...Array.from(at.bush)], { near: [9, 34, 95], stiff: 0.5, vary: 0.22 });
    { const o: number[] = []; for (let i = 0; i < 17; i++) o.push(118 + i * 8.6 + Math.sin(i * 7.1) * 1.2, -150 - i * 4.4 + Math.sin(i * 3.3) * 1.2, i * 1.7, 0.88 + 0.2 * Math.abs(Math.sin(i * 2.3))); plants.add(poplars, o, { vary: 0.1 }); }      // a row of poplars where the lane runs by
    near.add(plants.group); g.back.add(plants.back);

    // ---------- walls, a gate, a fence along the track, stones, a bench under the oak
    const props = createProps(THREE, { air, land, base: g.base, max }), wall = along(bow(WALL), 1.94, (i) => i === 52 || i === 53), some = (a: ArrayLike<number>, f: (i: number) => boolean, k = 1) => Array.from(a).filter((_, i) => f(Math.floor(i / 4))).map((v, i) => (i % 4 === 3 ? v * k : v)); near.add(props.group);
    const laid = Promise.all([props.add('drywall', some(wall, (i) => i % 2 === 0), { lean: 0.8, sink: 0.05, ...MOSS }), props.add('drywall2', some(wall, (i) => i % 2 === 1), { lean: 0.8, sink: 0.05, ...MOSS }), props.add('fieldgate', [17.4, -44.0, 0.05, 1], { lean: 0.3 }), props.add('railfence', along(bow(TRACK), 2.7), { lean: 0.9, sink: 0.04 }), props.add('mossrocks', some(at.stone, (i) => i % 2 === 0, 0.55), { sink: 0.18, tilt: 0.3 }), props.add('greyrocks', some(at.stone, (i) => i % 2 === 1, 0.8), { sink: 0.16, tilt: 0.3 }), props.add('oldbench', [27.0, -20.2, -0.70, 1], { lean: 0.6, sink: 0.03 })]);

    // ---------- flowers, and what is alive
    const blooms = await createBlooms(THREE, { air, land, trace, base: g.base, map, size: 256, outside: [0.9, 0.5, 0.2], max, many: 20, poke: { uPoke: grass.uniforms.uPoke, uPokeV: grass.uniforms.uPokeV }, kinds: [{ name: 'daisy0', tall: [0.16, 0.42], size: 0.040, patch: 9, share: 0.46 }, { name: 'buttercup', tall: [0.20, 0.46], size: 0.028, patch: 12, share: 0.50 }, { name: 'poppy', tall: [0.30, 0.55], size: 0.075, patch: 14, share: 0.42, nod: 0.5, glow: 0.9 }, { name: 'cornflower', tall: [0.30, 0.55], size: 0.042, patch: 10, share: 0.40 }, { name: 'clover', tall: [0.12, 0.30], size: 0.030, patch: 6, share: 0.42, nod: 0.15 }, { name: 'yarrow', tall: [0.32, 0.55], size: 0.075, patch: 12, share: 0.38, nod: 0.12 }, { name: 'violet', tall: [0.10, 0.22], size: 0.028, patch: 7, share: 0.34, nod: 0.6 }] }); near.add(blooms.mesh);
    const clear = (l: ArrayLike<number>, x: number, z: number, r: number) => { for (let i = 0; i < l.length; i += 4) if ((l[i] - x) ** 2 + (l[i + 1] - z) ** 2 < r * r) return false; return true; }, free = (x: number, z: number) => !(Math.abs(x) < 22 && Math.abs(z) < 17) && clear(at.oak, x, z, 2.2) && clear(wall, x, z, 2);
    const flock = createSheep(THREE, air, { count: max ? 15 : 9, at: [30, -72], roam: 24, ground: land.height, free }), flies = createButterflies(THREE, air, { count: max ? 22 : 9, at: () => [(Math.random() - 0.5) * 60, (Math.random() - 0.5) * 56], ground: land.height, tints: [[0.90, 0.90, 0.84], [0.95, 0.62, 0.06], [0.16, 0.34, 0.85], [0.80, 0.26, 0.04]] });
    const swallows = createFlock(THREE, air, { look: SWALLOW, count: max ? 14 : 7, centre: [0, 9, -8], roam: [42, 6, 36], speed: 11, glide: 0.35, beat: 26, seed: 9, floor: land.height }), hawk = createFlock(THREE, air, { look: BUZZARD, count: 2, centre: [40, 48, -90], roam: [60, 9, 60], speed: 8, glide: 0.93, beat: 9, seed: 21 }); near.add(flock.herd.mesh, flies.herd.mesh, swallows.herd.mesh, hawk.herd.mesh);
    await laid; await land.ready; await nursery.ready(); plants.settle();
    const poke = grass.uniforms.uPoke.value as { set(x: number, y: number, z: number, w: number): void; w: number }, pv = grass.uniforms.uPokeV.value as { set(x: number, y: number): void };
    return {
      land, casts: true,
      point(p, v) { if (!p) { poke.w *= 0.8; return; } poke.set(p[0], p[1], p[2], Math.min(1, poke.w + 0.15)); pv.set(Math.max(-1.5, Math.min(1.5, v[0] * 0.12)), Math.max(-1.5, Math.min(1.5, v[1] * 0.12))); }, knobs: [{ id: 'wind', label: 'Wind', min: 0, max: 14, step: 0.5, value: 3.6, show: (v) => `${v} m/s` }],
      turn(id, v) { if (id === 'wind') air.set({ wind: [air.state.wind[0], air.state.wind[1], v] }); },
      update(dt) { grass.update(g.camera); plants.update(g.camera); props.update(g.camera); const eye = g.camera.position; flock.update(dt, eye); flies.update(dt, eye); swallows.update(dt, eye); hawk.update(dt, eye); },
      detail(m) { max = m; grass.detail(m); }, dispose() { flock.dispose(); flies.dispose(); swallows.dispose(); hawk.dispose(); blooms.dispose(); props.dispose(); plants.dispose(); nursery.dispose(); grass.dispose(); land.dispose(); map.dispose(); },
    };
  },
};
export default kind;
