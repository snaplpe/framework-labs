// The pictures things are covered with. Reading one the size of two thousand pixels square takes the page some thirty milliseconds, and at the start, or when a building of forty new materials goes up, dozens
// of them are asked for at once: everything stood still until the last had been read. Here they are fetched and unpacked beside the page, a few at a time, and handed to the graphics card one or two in a
// picture. Until its own has come a texture is a single dab of about the right colour, so that a material never has to change its shader when the pictures arrive.
import type * as THREE_NS from 'three';

export interface Maps {
  /** A new texture with a dab of this colour on it (or nothing), which the picture replaces when it is there. */
  load(url: string, dab: number | null, ready?: () => void): THREE_NS.Texture;
  /** Another picture for one that there is already: the old one stays until the new one is on the card. */
  change(t: THREE_NS.Texture, url: string): void;
  /** Hands some of what has come in to the card, for about so many ms: once a picture. */
  step(ms: number): boolean;
  /** It is not wanted any longer. */
  drop(t: THREE_NS.Texture): void;
  readonly coming: number; readonly healed: number; dispose(): void;
}
interface Want { t: THREE_NS.Texture; url: string; ready?: () => void }
interface Come extends Want { img: ImageBitmap | HTMLImageElement }

export function createMaps(THREE: typeof THREE_NS, renderer: THREE_NS.WebGLRenderer): Maps {
  const MANY = 6, wants: Want[] = [], here: Come[] = [], last = new Map<THREE_NS.Texture, string>(), shown = new Map<THREE_NS.Texture, string>(), dabs = new Map<number, HTMLCanvasElement>(); let busy = 0, off = false, healed = 0;
  const dabOf = (c: number) => { let e = dabs.get(c); if (!e) { e = document.createElement('canvas'); e.width = e.height = 1; const g = e.getContext('2d')!; g.fillStyle = `#${c.toString(16).padStart(6, '0')}`; g.fillRect(0, 0, 1, 1); dabs.set(c, e); } return e; };
  const plain = (url: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
  async function read(url: string): Promise<ImageBitmap | HTMLImageElement> {
    if (typeof createImageBitmap === 'function') try { const r = await fetch(url); if (r.ok) return await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } catch { /* (read the old way then) */ }
    return plain(url);
  }
  function put(c: Come) {
    const { t, img } = c, flat = typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap; if (off || last.get(t) !== c.url) { if (flat) (img as ImageBitmap).close(); return; }      // (another one has been asked for since)
    t.dispose(); t.flipY = !flat; t.image = img; t.needsUpdate = true; renderer.initTexture(t); shown.set(t, c.url);
    if (flat) { const size = { width: img.width, height: img.height }; (img as ImageBitmap).close(); t.image = size; } c.ready?.();      // (it is on the card now, and need not be kept here as well)
  }
  const flush = () => { while (here.length) put(here.shift()!); };
  function next() {
    while (!off && busy < MANY && wants.length) { const w = wants.shift()!; if (last.get(w.t) !== w.url) continue; busy++; read(w.url).then((img) => { here.push({ ...w, img }); if (document.hidden) flush(); }, () => { console.warn('3D Lab: no picture', w.url); w.ready?.(); }).finally(() => { busy--; next(); }); }
  }
  const ask = (t: THREE_NS.Texture, url: string, ready?: () => void) => { last.set(t, url); wants.push({ t, url, ready }); next(); };
  // The card has lost everything it had (the driver was restarted, say): whatever is not kept here is fetched again.
  const again = () => { shown.forEach((url, t) => { t.flipY = true; t.image = dabOf(0x999999); t.needsUpdate = true; ask(t, url); }); }; renderer.domElement.addEventListener('webglcontextrestored', again);
  return {
    load(url, dab, ready) { const t = new THREE.Texture(); if (dab !== null) { t.image = dabOf(dab); t.needsUpdate = true; } ask(t, url, ready); return t; },
    change(t, url) { if (last.get(t) !== url) ask(t, url); },
    step(ms) { if (!here.length) return false; const until = performance.now() + ms; do put(here.shift()!); while (here.length && performance.now() < until); return true; },
    // (should something be drawn with it after all, it is fetched once more)
    drop(t) { const url = last.get(t), had = shown.has(t); last.delete(t); shown.delete(t); t.dispose(); if (!url || !had || off) return; t.flipY = true; t.image = dabOf(0x999999); t.onUpdate = () => { t.onUpdate = null as never; healed++; ask(t, url); }; },
    get healed() { return healed; },
    get coming() { return busy + wants.length + here.length; },
    dispose() { off = true; renderer.domElement.removeEventListener('webglcontextrestored', again); flush(); wants.length = 0; last.forEach((_, t) => t.dispose()); last.clear(); shown.clear(); },
  };
}
