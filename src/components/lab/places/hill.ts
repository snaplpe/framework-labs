// The hill: open grassland with a track winding up to the house, big trees, and farmland as far as one can see.
import type { Ground, Place, PlaceKind } from './stage';
import { createLand, type LandInfo } from './kit/land';
import { createGrass } from './kit/grass';
import { createNursery, createPlants } from './kit/plants';
import { things } from './kit/land';

const kind: PlaceKind = {
  air: { lat: 47, north: -33, tilt: 19, moon: 12.4, haze: 1.1, cover: 0.26, base: 1.25, top: 2.7, lumps: 14, wisps: 0.55, ground: [0.075, 0.095, 0.032], wind: [0.85, 0.45, 3.6], mist: [0, -50, 30] },
  hour: 17.2, soft: [0.03, 0.01, 0.30], view: { turn: -35, up: 7, fill: 0.62 },
  async build(g: Ground): Promise<Place> {
    const { THREE, renderer, air, trace, near, dir } = g, info = (await (await fetch(`${dir}/place.json`)).json()) as LandInfo & { things: Record<string, [number, number]> }; let max = g.max;
    const land = await createLand(THREE, renderer, { info, dir, grounds: `${g.base}/ground`, max, air, reach: 1000,
      // under the grass it is dim, and there is more earth to be seen than from afar
      paint: `{ float n1 = 1.0 - smoothstep(16.0, 70.0, dist); g.col *= mix(vec3(1.0), vec3(0.62, 0.60, 0.55), n1 * w[0]); open *= 1.0 - 0.35 * n1 * w[0]; }` });
    const map = await new THREE.TextureLoader().loadAsync(`${dir}/grass.webp`); map.colorSpace = THREE.NoColorSpace;
    const grass = createGrass(THREE, { air, land, trace, map, size: 256, outside: [0.95, 0.62, 0.3], max, kind: { tall: [0.05, 0.78], wide: 0.0062, lean: 0.62, root: [0.048, 0.068, 0.016], tip: [0.225, 0.285, 0.070], dry: [0.50, 0.41, 0.20], dead: 0.05, thick: 1, tufts: 0.8 } }); near.add(grass.group);
    const nursery = createNursery(THREE, g.base, max), plants = createPlants(THREE, renderer, { air, land, max }), at = await things(`${dir}/things.bin.gz`, info.things), oaks = await Promise.all(['oak', 'oak2'].map((n) => nursery.species(n)));
    plants.add(oaks, at.oak); plants.add(oaks, at.wood); plants.add(oaks, at.farwood, { far: true }); near.add(plants.group); g.back.add(plants.back);
    await land.ready; await new Promise((r) => { const f = () => (oaks.every((s) => Object.values(s.tex).every((t) => t.image)) ? r(0) : setTimeout(f, 30)); f(); }); plants.settle();
    (window as unknown as { __plants?: unknown }).__plants = plants;
    const poke = grass.uniforms.uPoke.value as { set(x: number, y: number, z: number, w: number): void; w: number }, pv = grass.uniforms.uPokeV.value as { set(x: number, y: number): void };
    return {
      land, casts: true,
      point(p, v) { if (!p) { poke.w *= 0.8; return; } poke.set(p[0], p[1], p[2], Math.min(1, poke.w + 0.15)); pv.set(Math.max(-1.5, Math.min(1.5, v[0] * 0.12)), Math.max(-1.5, Math.min(1.5, v[1] * 0.12))); }, knobs: [{ id: 'wind', label: 'Wind', min: 0, max: 14, step: 0.5, value: 3.6, show: (v) => `${v} m/s` }],
      turn(id, v) { if (id === 'wind') air.set({ wind: [air.state.wind[0], air.state.wind[1], v] }); },
      update(_dt, _eye) { grass.update(g.camera); plants.update(g.camera); },
      detail(m) { max = m; grass.detail(m); }, dispose() { plants.dispose(); nursery.dispose(); grass.dispose(); land.dispose(); map.dispose(); },
    };
  },
};
export default kind;
