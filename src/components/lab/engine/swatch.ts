// The colour cards on the paint shelf. Each is a photograph of the real thing: a small, slightly curved piece of the surface in question with the finish on it, lit from one side, so that
// what is on the card is what the part will look like. They are made one at a time, between frames.
import type * as THREE_NS from 'three';
import { TEXTURES } from './textures.ts';
import type { Coat, Stuff } from './coat.ts';

const UPRIGHT = /^(brickwork|blockwork|render)$/, WIDE: Record<Stuff, number> = { wood: 0.20, metal: 0.16, masonry: 0.42, tile: 0.30, cloth: 0.075, plastic: 0.14, glass: 0.2 };       // how much of it is on a card, m
const clamp = (x: number) => Math.min(1, Math.max(0, x)), screen = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
// the film the whole lab is printed on (three.js's ACES), done by hand because a card is read back before it is printed
function print(r: number, g: number, b: number, k: number): [number, number, number] {
  r *= k / 0.6; g *= k / 0.6; b *= k / 0.6; const a = [0.59719 * r + 0.35458 * g + 0.04823 * b, 0.076 * r + 0.90834 * g + 0.01566 * b, 0.0284 * r + 0.13383 * g + 0.83777 * b].map((v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081));
  return [1.60475 * a[0] - 0.53108 * a[1] - 0.07367 * a[2], -0.10208 * a[0] + 1.10813 * a[1] - 0.00605 * a[2], -0.00327 * a[0] - 0.07276 * a[1] + 1.07602 * a[2]].map((v) => Math.round(255 * screen(clamp(v)))) as [number, number, number];
}
export interface Swatches { ask(map: string, stuff: Stuff, coat: Coat | null): Promise<string>; work(): void; dispose(): void }
export function createSwatches(THREE: typeof THREE_NS, renderer: THREE_NS.WebGLRenderer, env: { scene: THREE_NS.Scene; exposure: () => number; material(map: string, coat: Coat | null): THREE_NS.Material; loading(): boolean }): Swatches {
  const S = 104, rt = new THREE.WebGLRenderTarget(S, S, { type: THREE.HalfFloatType, samples: 4 }), stage = new THREE.Scene(), eye = new THREE.PerspectiveCamera(24, 1, 0.1, 10), light = new THREE.DirectionalLight(0xfff3e2, 3.4), sky = new THREE.HemisphereLight(0xffffff, 0x8a96a2, 0.35), card = new THREE.Mesh();
  // (far above the scene, where the light of its rooms does not reach)
  const Y = 400; eye.position.set(0, Y, 2.36); light.position.set(-1.5, Y + 1.7, 1.7); light.target.position.set(0, Y, 0); light.castShadow = true; light.shadow.mapSize.set(8, 8); card.position.set(0, Y, 0); stage.add(light, light.target, sky, card); stage.background = null;
  const shapes = new Map<string, THREE_NS.BufferGeometry>(), done = new Map<string, Promise<string>>(), queue: { map: string; stuff: Stuff; coat: Coat | null; give(url: string): void; built: boolean; since: number }[] = [];
  function shape(map: string, stuff: Stuff) {
    const key = `${map}|${stuff}`; let g = shapes.get(key); if (g) return g; const n = 20, t = TEXTURES[map] ?? { w: 0.3, h: 0.3 }, w = WIDE[stuff], pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], up = UPRIGHT.test(map);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = i / n - 0.5, y = j / n - 0.5, b = 0.5, nx = b * 2 * x * 0.9, ny = b * 2 * y * 0.55, l = Math.hypot(nx, ny, 1); pos.push(x * 1.02, y * 1.02, -0.22 * (x * x * 0.9 + y * y * 0.55)); nor.push(nx / l, ny / l, 1 / l);
      const a = (x + 0.63) * w, c = (y + 0.57) * w; uv.push(...(up ? [c / t.w, a / t.h] : [a / t.w, c / t.h]));
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; idx.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1); }
    g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); shapes.set(key, g); return g;
  }
  const half = (h: number) => { const e = (h >> 10) & 31, m = h & 1023; return (h & 0x8000 ? -1 : 1) * (e ? Math.pow(2, e - 15) * (1 + m / 1024) : m * Math.pow(2, -24)); };
  let alive = true, busy = false;
  function shoot(q: (typeof queue)[number]): string {
    const was = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate; card.geometry = shape(q.map, q.stuff); card.material = env.material(q.map, q.coat); stage.environment = env.scene.environment; stage.environmentIntensity = 0.62; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(stage, eye); const px = new Uint16Array(4 * S * S); renderer.readRenderTargetPixels(rt, 0, 0, S, S, px); renderer.setRenderTarget(was); renderer.shadowMap.autoUpdate = auto;
    const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!, im = g.createImageData(S, S), k = env.exposure(); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = 4 * ((S - 1 - y) * S + x), o = 4 * (y * S + x), p = print(half(px[i]), half(px[i + 1]), half(px[i + 2]), k); im.data[o] = p[0]; im.data[o + 1] = p[1]; im.data[o + 2] = p[2]; im.data[o + 3] = 255; }
    g.putImageData(im, 0, 0); return c.toDataURL('image/jpeg', 0.9);
  }
  return {
    ask(map, stuff, coat) {
      const key = `${map}|${stuff}|${coat ? `${coat.k}:${coat.c}:${coat.g.toFixed(2)}:${coat.w.toFixed(2)}` : ''}`; let p = done.get(key); if (p) return p; if (done.size > 400) done.clear();
      p = new Promise((give) => queue.push({ map, stuff, coat, give, built: false, since: performance.now() })); done.set(key, p); return p;
    },
    // called once a frame: one card at the most, and only when its maps are in and its program is ready
    work() {
      const q = queue[0]; if (!q || busy) return; if (!q.built) {
        const was = renderer.getRenderTarget(); card.geometry = shape(q.map, q.stuff); card.material = env.material(q.map, q.coat); if (env.loading() && performance.now() - q.since < 9000) return; stage.environment = env.scene.environment; renderer.setRenderTarget(rt); busy = true;
        const ready = renderer.compileAsync(stage, eye); renderer.setRenderTarget(was); ready.catch(() => undefined).then(() => { q.built = true; busy = false; }); return;
      }
      queue.shift(); if (alive) q.give(shoot(q));
    },
    dispose() { alive = false; queue.length = 0; rt.dispose(); shapes.forEach((g) => g.dispose()); light.shadow.dispose(); },
  };
}
