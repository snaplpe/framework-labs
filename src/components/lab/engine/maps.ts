// The pictures things are covered with. Unpacking one the size of two thousand pixels square and giving it to the graphics card takes the page some fifty milliseconds, and at the start, when a building of
// forty new materials goes up, or on the way from Low to Max, dozens or hundreds of them are wanted at once: everything stood still until the last was there. Here they are fetched and unpacked by helpers
// beside the page (maps.worker.ts), and handed to the card in strips, a few in every picture. Until its own has come a texture is a single dab of about the right colour, or the picture it had before: it is
// changed for the new one when all of that is on the card, and a material never has to change its shader for it.
import type * as THREE_NS from 'three';
import { sizes } from './mips';
import { packerOf, type Job } from './pack';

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
interface Raw { w: number; h: number; d: Uint8Array }
interface Come extends Want { raw: Raw | null; img: HTMLImageElement | null; into?: THREE_NS.Texture; job?: Job | null; laid?: boolean; level: number; row: number; at: number }

export function createMaps(THREE: typeof THREE_NS, renderer: THREE_NS.WebGLRenderer): Maps {
  const wants: Want[] = [], here: Come[] = [], last = new Map<THREE_NS.Texture, string>(), shown = new Map<THREE_NS.Texture, string>(), dabs = new Map<number, HTMLCanvasElement>(), gl = renderer.getContext() as WebGL2RenderingContext, STRIP = 1 << 21; let busy = 0, off = false, healed = 0;
  const dabOf = (c: number) => { let e = dabs.get(c); if (!e) { e = document.createElement('canvas'); e.width = e.height = 1; const g = e.getContext('2d')!; g.fillStyle = `#${c.toString(16).padStart(6, '0')}`; g.fillRect(0, 0, 1, 1); dabs.set(c, e); } return e; };
  const plain = (url: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });

  // ---------- the helpers ----------
  const hands: Worker[] = [], waiting = new Map<number, (r: Raw | null) => void>(); let ids = 0;
  const alone = () => { hands.splice(0).forEach((w) => w.terminate()); waiting.forEach((f) => f(null)); waiting.clear(); };
  if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') try {
    for (let i = 0, n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) >> 2)); i < n; i++) {
      const w = new Worker(new URL('./maps.worker.ts', import.meta.url), { type: 'module' }); w.onerror = () => alone(); hands.push(w);
      w.onmessage = (e: MessageEvent) => { const m = e.data as { id: number; error?: string } & Raw, f = waiting.get(m.id); waiting.delete(m.id); f?.(m.error ? null : m); };
    }
  } catch { alone(); }
  const MANY = Math.max(4, 2 * hands.length);
  async function read(url: string): Promise<{ raw: Raw | null; img: HTMLImageElement | null }> {
    if (hands.length) { const id = ++ids, raw = await new Promise<Raw | null>((ok) => { waiting.set(id, ok); hands[id % hands.length].postMessage({ id, url: new URL(url, location.href).href, light: /_color\./.test(url) }); }); if (raw && Math.max(raw.w, raw.h) <= renderer.capabilities.maxTextureSize) return { raw, img: null }; }
    return { raw: null, img: await plain(url) };      // (no helpers, or it was too much for them: the old way)
  }
  function next() {
    while (!off && busy < MANY && here.length < 8 && wants.length) {
      const w = wants.shift()!; if (last.get(w.t) !== w.url) continue; busy++; read(w.url).then((r) => { if (off) return; here.push({ ...w, ...r, level: 0, row: 0, at: 0 }); if (document.hidden && !timer) timer = setTimeout(unseen, 0); }, () => { console.warn('3D Lab: no picture', w.url); w.ready?.(); }).finally(() => { busy--; next(); });
    }
  }
  // (nobody is looking, so no pictures are drawn that they could go along with)
  let timer: ReturnType<typeof setTimeout> | null = null; const unseen = () => { timer = null; if (off || !document.hidden || !here.length) return; step(4); timer = setTimeout(unseen, 0); };

  // ---------- onto the card ----------
  // Goes on with the first in the row; true when that is through.
  function some(c: Come): boolean {
    const { t, raw } = c; if (last.get(t) !== c.url) { if (c.job) packerOf(renderer)?.leave(c.job); c.into?.dispose(); return true; }      // (another one has been asked for since)
    if (!raw) { t.dispose(); t.source = new THREE.Source(c.img); t.flipY = t.generateMipmaps = true; t.mipmaps = []; t.needsUpdate = true; renderer.initTexture(t); done(c); return true; }
    if (!c.into) {      // room for it first
      const n = (c.into = t.clone()); n.flipY = n.generateMipmaps = false; n.mipmaps = sizes(raw.w, raw.h) as never; n.source = new THREE.Source({ width: raw.w, height: raw.h }); (n.source as unknown as { dataReady: boolean }).dataReady = false; n.needsUpdate = true; renderer.initTexture(n); c.job = packerOf(renderer)?.take() ?? null; return false;
    }
    const name = (renderer.properties.get(c.into) as { __webglTexture?: WebGLTexture }).__webglTexture; if (!name) { c.into = undefined; c.level = c.row = c.at = 0; return false; }
    renderer.state.bindTexture(gl.TEXTURE_2D, c.job ? c.job.P : name); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const all = c.into.mipmaps as unknown as { width: number; height: number }[]; let left = STRIP; while (left > 0 && c.level < all.length) {      // (the small ones go in one)
      const { width: w, height: h } = all[c.level], rows = Math.min(h - c.row, Math.max(1, Math.floor(left / (4 * w)))), n = 4 * w * rows; gl.texSubImage2D(gl.TEXTURE_2D, c.level, 0, c.row, w, rows, gl.RGBA, gl.UNSIGNED_BYTE, raw.d, c.at); left -= n; c.at += n; c.row += rows; if (c.row >= h) { c.row = 0; c.level++; }
    } renderer.state.unbindTexture(); if (c.level < all.length) return false;
    // (big ones are packed small: pack.ts. In a picture of its own, when the card is through with what it has been given)
    if (c.job && !c.laid) { c.laid = pause = true; return false; } if (c.job) { pause = true; renderer.state.bindTexture(gl.TEXTURE_2D, name); packerOf(renderer)!.finish(c.job); c.job = null; renderer.state.unbindTexture(); }
    // all there: the texture takes over what its double has on the card
    t.dispose(); t.flipY = t.generateMipmaps = false; t.mipmaps = c.into.mipmaps; t.source = c.into.source; t.needsUpdate = false; if (!t.version) t.version = 1; renderer.initTexture(t); c.into.dispose(); done(c); return true;
  }
  let pause = false; const done = (c: Come) => { shown.set(c.t, c.url); c.ready?.(); };
  function step(ms: number) { if (!here.length) return false; const until = performance.now() + ms; pause = false; do if (some(here[0])) here.shift(); while (here.length && !pause && performance.now() < until); next(); return true; }
  const ask = (t: THREE_NS.Texture, url: string, ready?: () => void) => { last.set(t, url); wants.push({ t, url, ready }); next(); };
  const dab = (t: THREE_NS.Texture, c: number) => { t.source = new THREE.Source(dabOf(c)); t.flipY = t.generateMipmaps = true; t.mipmaps = []; t.needsUpdate = true; };
  // The card has lost everything it had (the driver was restarted, say): what is not kept here is fetched again.
  const again = () => { here.forEach((c) => { c.into = undefined; c.job = null; c.laid = undefined; c.level = c.row = c.at = 0; }); shown.forEach((url, t) => { dab(t, 0x999999); ask(t, url); }); }; renderer.domElement.addEventListener('webglcontextrestored', again);
  return {
    load(url, c, ready) { const t = new THREE.Texture(); if (c !== null) dab(t, c); ask(t, url, ready); return t; },
    change(t, url) { if (last.get(t) !== url) ask(t, url); }, step,
    // (should something be drawn with it after all, it is fetched once more)
    drop(t) { const url = last.get(t), had = shown.has(t); last.delete(t); shown.delete(t); t.dispose(); if (!url || !had || off) return; dab(t, 0x999999); t.onUpdate = () => { t.onUpdate = null as never; healed++; ask(t, url); }; },
    get healed() { return healed; }, get coming() { return busy + wants.length + here.length; },
    dispose() { off = true; if (timer) clearTimeout(timer); alone(); renderer.domElement.removeEventListener('webglcontextrestored', again); here.forEach((c) => c.into?.dispose()); here.length = wants.length = 0; last.forEach((_, t) => t.dispose()); last.clear(); shown.clear(); },
  };
}
