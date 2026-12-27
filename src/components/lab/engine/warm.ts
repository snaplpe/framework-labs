// Before it can draw with it the graphics card has to make a program out of every shader, and each takes it a tenth of a second or so. What programs a scene needs depends on what is in
// it, on how many lights shine and on where the picture goes: when dusk fell and the lamps came on, or a building of forty new materials went up, all of them were asked for at once and
// the lab stood still. Here they are made ahead for what is about to happen, a few in every picture, and nothing is drawn with them until they are there.
import type * as THREE_NS from 'three';

/** How it is going to be drawn: straight onto the screen (a fire in the lab is) or not; with the lamps on or not. */
export interface Look { direct?: boolean; lamps?: boolean }
export interface Warmer {
  /** Makes ready what these are drawn with, or everything there is. Resolves when it is. */
  warm(list: THREE_NS.Object3D[] | null, look: Look): Promise<void>;
  step(ms: number): void;                    // goes on with it for about so long: once a picture
  readonly busy: number; dispose(): void;
}
interface Program { isReady(): boolean; getUniforms(): unknown; getAttributes(): unknown }
interface Job { list: THREE_NS.Mesh[]; at: number; look: Look; wait: Set<Program>; done: () => void; all: boolean }

export function createWarmer(THREE: typeof THREE_NS, renderer: THREE_NS.WebGLRenderer, scene: THREE_NS.Scene, camera: THREE_NS.Camera, lamps: () => THREE_NS.Light[]): Warmer {
  const FEW = 6;                             // so many at a time: whoever asks the card something in the meantime has to wait until it is through with them
  const jobs: Job[] = [], other = new THREE.Scene(), into = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), marks = new WeakMap<THREE_NS.BufferGeometry, string>();
  const markOf = (g: THREE_NS.BufferGeometry) => { let m = marks.get(g); if (!m) { m = Object.keys(g.attributes).sort().join() + (Object.keys(g.morphAttributes).length ? '+' : ''); marks.set(g, m); } return m; };
  // one of each: what a program is made for is a material, the kind of shape it lies on, and whether there are copies of it
  function kinds(from: THREE_NS.Object3D[]) {
    const had = new Set<string>(), list: THREE_NS.Mesh[] = []; for (const o of from) o.traverse((x) => {
      const m = x as THREE_NS.Mesh; if (!(m.isMesh || (x as unknown as THREE_NS.Points).isPoints || (x as unknown as THREE_NS.Line).isLine) || !m.material || !m.geometry) return; const M = Array.isArray(m.material) ? m.material : [m.material], k = `${markOf(m.geometry)}|${(m as THREE_NS.InstancedMesh).isInstancedMesh ? ((m as THREE_NS.InstancedMesh).instanceColor ? 2 : 1) : 0}`; let news = false;
      for (const q of M) { const key = `${q.id}|${k}`; if (!had.has(key)) { had.add(key); news = true; } } if (news) list.push(m);
    }); return list;
  }
  // The programs are asked for in the name of another scene that has the same lights and the same surroundings, so that the count the renderer keeps of the real one is left alone.
  function ask(job: Job, until: number) {
    const lit = lamps(), was = renderer.getRenderTarget(), on = job.look.lamps ?? lit[0]?.visible ?? false, here: THREE_NS.Object3D[] = []; for (const o of scene.children) if (!lit.includes(o as THREE_NS.Light)) o.traverseVisible((x) => { if ((x as THREE_NS.Light).isLight) here.push(x); });
    const seen = lit.map((l) => l.visible); if (on) { lit.forEach((l) => { l.visible = true; }); here.push(...lit); } other.children = here; other.environment = scene.environment; other.environmentIntensity = scene.environmentIntensity; other.environmentRotation.copy(scene.environmentRotation); other.fog = scene.fog; renderer.setRenderTarget(job.look.direct ? null : into);
    try {
      do {
        const m = job.list[job.at++], up = m.parent; if (!up && !(m as THREE_NS.InstancedMesh).isInstancedMesh && !(m as unknown as THREE_NS.BatchedMesh).isBatchedMesh) continue;                    // (gone in the meantime)
        for (const q of renderer.compile(m, camera, other as unknown as THREE_NS.Scene) as unknown as Set<THREE_NS.Material>) { const p = (renderer.properties.get(q) as unknown) as { programs?: Map<string, Program>; lightsStateVersion: number }; p.programs?.forEach((x) => job.wait.add(x)); p.lightsStateVersion = -1; }
      } while (job.at < job.list.length && job.wait.size < FEW && performance.now() < until);
    } finally { other.children = []; lit.forEach((l, i) => { l.visible = seen[i]; }); renderer.setRenderTarget(was); }
  }
  return {
    get busy() { return jobs.length; },
    warm(list, look) { return new Promise((done) => { const j: Job = { list: list ? kinds(list) : [], at: list ? 0 : -1, look, wait: new Set(), done, all: !list }, i = list ? jobs.findIndex((q) => q.all) : -1; if (i >= 0) jobs.splice(i, 0, j); else jobs.push(j); }); },      // (somebody is waiting for what is asked for by name; everything there is can wait)
    step(ms) {
      const until = performance.now() + ms; while (jobs.length) {
        const j = jobs[0]; if (j.at < 0) { j.list = kinds(scene.children); j.at = 0; } if (j.at < j.list.length && j.wait.size < FEW) ask(j, until);
        // (what the program wants to know is asked for here too, as soon as it is there: that is an errand to the driver of its own)
        for (const p of j.wait) { if (performance.now() > until) return; if (p.isReady()) { p.getUniforms(); p.getAttributes(); j.wait.delete(p); } }
        if (j.at < j.list.length || j.wait.size) return; jobs.shift(); j.done();
      }
    },
    dispose() { for (const j of jobs.splice(0)) j.done(); into.dispose(); },
  };
}
