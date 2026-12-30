// The 3D Lab's renderer and interaction: draws what sim.ts simulates and turns
// pointer and keyboard input into grabbing, carrying, turning and placing parts.
//
// Parts are generated here, not loaded as fixed meshes, because they have to
// bend and break: each member is its real cross-section (from sim.ts) swept
// along its length, with a row of vertices at every solver station that follows
// the solved shape each frame. Surfaces use material maps baked in Blender
// (tools/lab/bake_textures.py).

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createKitView, mapOf, type KitGeo } from './kitview';
import { newCar, type Car, type Dent } from './cars';
import { LOOKS, PIECES } from './pieces';
import { createStage, type Knob, type Stage } from '../places/stage';
import { loadPlace } from '../places/index';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { createSim, isChunk, isMember, NS, PLATFORM, type Block, type Break, type Chunk, type Member, type Part, type Quat, type Vec3, type Whole } from './sim';
import { CRACK, RULES, type Bond, type Cell, type Way } from './fracture.ts';
import { cutMesh, isHollow, noise, rod, roughMesh, stub, zonesOf, type Bar, type Dress, type Patchwork, type Source } from './shards';
import { bitOf, BITS, createDebris } from './debris';
import { createTorrent } from './torrent';
import { load as dustLoad } from './dust';
import { createSkyLight } from './sky';
import { BOARDS, FORMS } from './forms';
import { BONDS, laid } from './laid';
import { createPacker, packed } from './pack';
import { STYLES, design, type Style } from './architect';
import { qrot, hyp2, hyp3 } from './math';
import { createSwatches } from './swatch';
import { createMaps } from './maps';
import { coatKey, coatsKey, coatShader, createCoats, grainOf, stuffOf, type Coat, type Coats, type Stuff, type Treat } from './coat';
import { createPost } from './post';
import { Pool, type Slot } from './batch';
import { KINDS, MATERIALS, MEMBERS, SOLIDS, fixingFor, isSolidKind, scaleSection, type MemberKind, type PartKind, type SolidKind } from './parts';
import { TEXTURES } from './textures';
import { createTwins } from './twins';
import { createCrowd, type Seat } from './crowd';
import { createWarmer } from './warm';
import { PREBUILT, type Placed, type PrebuiltKind } from './prebuilt';
import { findSpot, planOf, setDown } from './plot';
import { createCalm, createDisplacer } from './calm';
import { createLamps, tubes } from './lamps';
import { createRig } from './rig';
import { createHazard, HAZARDS, type HazardKind, type HazardRun } from './hazards';
import { createEffects } from './effects';
import { load as loadScene, putBack, save as saveScene, saveOne, tieBack, type Saved, type SavedLink, type SavedPart } from './state';
import { createHistory, type Shot, type Steps } from './history';
import { createSound } from './sound';
import { createListener } from './listen';
import { createCraneView } from './crane';
import { woods } from '../places/kit/woods';
import { createHardware, createMarks } from './hardware';
import { createDoctor, type FixState, type Launch } from './doctor';
import { coolDown, createReplay, sceneKey, warmUp, type Replay, type ShowInfo } from './replay';
import type { LandGrid } from './sim.worker';
import { MOST_PIECES, goneSheet, rootOf, sheetOf, sheetText, type Pieces, type Sheet, type Trace } from './sheet';
import { createReceiver, createShipper } from './ship';
import { card as keptCard, extra as keptExtra, room as keptRoom, unsqueeze, VAULT_V, type Card as Kept } from './vault';
import { thaw } from './stash';

/** What the brush is over: which part, which of its surfaces, what that is made of (its map) and what is on it now. */
export interface Aim { part: string; surface: string; stuff: Stuff; map: string; coat: Coat | null; painted?: number }      // painted: a number that goes up with every click that paints
/** How far one stroke goes: that piece, everything of its kind in the same plane, or everything in the building made of the same thing. */
export type Reach = 'piece' | 'side' | 'all';
/** A surface of a part that can be painted by itself. */
export interface Surface { id: string; label: string; stuff: Stuff; share: number }
export type ViewMode = 'material' | 'util' | 'tension';
/** From where: all of it from the side one is on, the front, the right, above or a corner; or a close look at the selected part. */
export type Sight = 'all' | 'front' | 'side' | 'top' | 'corner' | 'part';
export type Tone = 'ok' | 'warn' | 'bad';
export interface Row { label: string; value: string }
export interface Snapshot {
  walking: boolean;                      // on foot
  count: number;
  selected: string | null;               // label of the selected part (the rotate bar acts on it)
  fixed: number;                         // how many fixings the selected part has
  live: { sheet: Sheet; whole: { name: string; can: boolean } | null; pieces: Pieces | null; graph: number[] | null; gone: boolean; at: number; total: number | null } | null;      // the part that is watched while a disaster goes on (or in what it left)
  cam: { mode: 'free' | 'orbit' | 'follow' | 'cuts'; saved: number };      // the camera on its own, and how many angles are kept
  shot: { on: boolean; blur: number; focused: boolean };                // photo mode
  inspector: { eyebrow: string; name: string; status: string; tone: Tone; used: number; rows: Row[] } | null;
  weak: { label: string; where: string; pct: number; tone: Tone }[];
  tension: { label: string; where: string; mpa: string; pct: number; tone: Tone }[];
  // the disaster being simulated: what it is, its live readings, and what it has done so far
  drawn: Drawing | null;                 // the last building the architect drew, for as long as there is anything left of it
  fix: FixState | null;                  // Auto fix, while it is open
  found: number;                         // how many things gave way in the last disaster: what there is for Auto fix to look into
  last: string | null;                   // and what that was
  steps: Steps;                          // what can be taken back, and what can be done again
  crowd: number;                         // of how many parts the structure is that the selected part belongs to
  tempo: number;                         // how fast time goes: 1 as it really does, 0 not at all
  hazard: { kind: HazardKind; title: string; canReset: boolean; running: boolean; readout: [string, string][]; damage: { broken: number; loose: number; glass: number; burnt: number; gone: number } } | null;
}
export interface LabOptions {
  canvas: HTMLCanvasElement;
  pins: HTMLElement;                     // overlay the engine fills with labels pinned to 3D points
  palette: () => HTMLElement | null;     // the parts panel: dropping a part back on it removes the part
  onState: (s: Snapshot) => void;
  onToast: (text: string, tone: Tone, key?: string) => void;      // key: it takes the place of the last one of that name
  detail?: Detail;                       // what the visitor chose; without it the lab starts with Max, or with Low on a phone or a computer without a graphics card
  onAim?: (a: Aim | null) => void;        // with the brush out: what it is over
  onPlace?: (p: Whereabouts) => void;     // it has gone somewhere, or something about the place has changed
  onDetail?: (d: Detail) => void;        // it has gone over to the light version by itself
  onShow?: (i: ShowInfo | null, over?: string) => void;  // a disaster that is worked out ahead of the picture: how far that is, and where the picture is in it (null: there is none any more)
}
// Low and Max are the same lab: the same parts, forces and breaks. They differ in the models, the textures, the light and how many crumbs and drops there are.
export type Detail = 'low' | 'max';
/** Where the lab stands: null on its slab, else one of the places; the time of day there; and what else can be changed. */
export interface Whereabouts { touch?: boolean; sea?: number; id: string | null; busy: string | null; hour: number; knobs: Knob[]; acts: { id: string; label: string }[] }
// A part resized from its gear button: length in metres, and how much its height and width are stretched (loads: length, height, width).
export interface Custom { L?: number; scale?: [number, number, number] }
/** A building the architect has drawn. full: there was no room for it, and nothing has been put up. */
export interface Drawing { style: Style; seed: number; name: string; note: string; parts: number; tonnes: number; full?: boolean }
export interface Lab {
  spawn(kind: PartKind, e: { clientX: number; clientY: number; pointerId: number; target: EventTarget | null }, size?: Custom): void;
  turn(mode: 'yaw' | 'roll' | 'pitch', deg: number): void;
  removeSelected(): void;
  place(what: PrebuiltKind, e: { clientX: number; clientY: number; pointerId: number; target: EventTarget | null }): void;   // drag a prebuilt assembly out of the panel
  putUp(what: PrebuiltKind, clear?: boolean): Promise<boolean>;    // or have it put where there is room for it; false: there is none (clear: take everything else away first)
  // A building nobody has seen before, put where there is room. swap: in place of the last one, if that still stands as it was put.
  generate(style: Style | null, how?: { seed?: number; swap?: boolean; clear?: boolean }): Promise<Drawing>;
  takeAway(): void;                      // the last one goes again
  fetchAhead(): void;                    // get what they are made of on its way
  setFrozen(on: boolean): void;          // freeze: nothing falls or moves until it is switched off
  simulate(kind: HazardKind, level: number, heading: number): void;   // start a disaster; it acts on everything in the scene
  expect(): void;                        // one is about to be chosen: what a fire is drawn with takes the graphics card a while to get ready
  stopSimulation(): void;
  showBack(s?: number): void;            // a disaster worked out ahead: the picture goes back so many seconds
  showSeek(t: number): void;             // ... or to that moment of it, s (as far as it has been worked out)
  showHold(on: boolean): void;           // the line of time is taken hold of: it stands still while it is held, and goes on as it was when it is let go
  showEnd(): void;                       // straight to how everything lies at the end, and the lab goes on from there
  showClose(): void;                     // leave it, and everything is as it was before
  showAgain(): void;                     // the same disaster once more, from how it was before
  showSave(): Promise<boolean>;          // put the disaster that is being shown (or has just been) by for later
  playSaved(id: string): Promise<boolean>;      // show one that was put by: its building is put there first (a step back brings back what stood there)
  setCache(on: boolean, gb?: number): void;      // keep what does not touch how a disaster turns out ready between disasters; and how much room saved disasters may take
  setAhead(on: boolean, preload?: number, smart?: boolean): void;      // work disasters out before they are shown (and how many seconds of one have to be there first)
  // Auto fix. open: look over what gave way (false: nothing did). mend: put right this one, or all of them. point: show where one is. again: the same disaster once more, just as it was.
  autofix: { open(): boolean; mend(id: number | null): void; undo(id: number): void; point(id: number | null, go?: boolean): void; again(): void; close(): void };
  attach(): void;                        // fix the selected part to whatever it is touching
  detach(): void;
  undo(): void; redo(): void;
  duplicate(all?: boolean): void;        // the selected part once more, or the whole structure it belongs to
  cancel(): boolean;                     // what is being carried goes back to where it was (false: nothing is)
  tempoNow(): number;                    // how fast time goes now (0: it stands still)
  setTempo(x: number): void;             // 1: as it really happens; less: slow motion; 0: everything stands still
  setSound(loud: number): void;          // how loud everything is, 0 to 1
  tickOnce(): void;                      // while it stands still: on by a sixtieth of a second
  look(at: Sight): void;                 // the camera goes and looks at it from there
  resetCamera(): void;                   // ... or back to where it was at the start, wherever it has got to
  likeSaved(id: string): Promise<boolean>; // the disaster of a saved one again, exactly, over what stands here now
  camGet(): { p: number[]; t: number[] }; camSet(p: number[], t: number[]): void;      // where the scene is seen from
  camMode(m: 'free' | 'orbit' | 'follow' | 'cuts'): void; camSave(): number; camClear(): void; camGo(k: number): void;      // the camera on its own during a disaster
  photoMode(on: boolean): void; photoSet(o: { blur?: number; focus?: null }): void;      // photo mode: everything still, how soft what is out of focus is
  film(fps?: number): MediaStream | null; // the picture as a stream, for filming it
  pick(id: number | null): void;         // during a disaster: watch this part (one of the pieces listed), or nothing
  pickWhole(): void;                     // ... or the part the watched piece came off
  sheetText(): string;                   // ... and everything known about it, as text
  photo(): Promise<Blob | null>;         // the picture as it is, large, without the panels
  still(w: number, h: number): string;   // and a small one, as a data URL
  scene(): { state: Saved; wreck: boolean; place: string | null; hour: number };      // what there is to keep. wreck: a disaster has been over it, and this is how it stood before that
  open(s: Saved, name: string, place: string | null, hour?: number): Promise<void>;      // everything else goes, and this takes its place
  setView(mode: ViewMode): void;
  setPins(on: boolean): void;
  // The brush: with it out, a click paints what it is over (null puts it away). `coats` says what goes on wood, on metal and so on; null there takes the finish off again.
  brush(b: { coats: Partial<Record<Stuff, Coat | null>>; reach: Reach } | null, again?: Stuff): void;      // again: what was painted last, if it is of this stuff, changes along
  unpaint(): boolean;                    // take back the last stroke
  swatch(map: string, stuff: Stuff, coat: Coat | null): Promise<string>;   // a picture of a finish on that surface
  go(id: string | null): Promise<boolean>;      // to a place, or back to the slab; everything that has been built comes along
  walk(on: boolean): void; stick(x: number, y: number): void;      // go about on foot; and the on-screen stick for that
  setHour(h: number): void; turnKnob(id: string, v: number): void; actHere(id: string): void; touchGround(on: boolean): void;      // the hour, what can be changed, and what can be set going
  detail: Detail;
  setDetail(d: Detail): void;
  reset(): void;                         // back to how the scene stood before the last simulation
  restart(): void;                       // the scene the lab opens with
  clear(): void;
  dispose(): void;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const digits: Intl.NumberFormat[] = [], fmt = (v: number, d = 1) => (digits[d] ??= new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })).format(v);
const tone = (u: number): Tone => (u < 0.5 ? 'ok' : u < 0.85 ? 'warn' : 'bad');

// The physics library comes in two builds. The quick one does its sums four at a time, which nearly every browser since 2021 can; the smallest
// program that uses such a sum says whether this one is among them.
async function physics(): Promise<typeof RAPIER_NS> {
  const four = (() => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; } })();
  // (in the Windows app it always is: the other build is not even packed)
  const R = ((process.env.NEXT_PUBLIC_FL_DESKTOP === '1' ? await import('@dimforge/rapier3d-simd-compat') : four ? await import('@dimforge/rapier3d-simd-compat') : await import('@dimforge/rapier3d-compat')) as unknown as { default: typeof RAPIER_NS }).default;
  simd4 = process.env.NEXT_PUBLIC_FL_DESKTOP === '1' || four; await R.init(); return R;
}
let simd4 = false;

export async function createLab(opts: LabOptions): Promise<Lab> {
  const { canvas } = opts, RAPIER = await physics();
  const sim = createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor });

  // ---------- renderer, camera, light ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.8;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  camera.position.set(4.4, 9.0, 21.5);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a96a2, 0.3);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff3e2, 3.0);
  sun.position.set(5.5, 10, 4.5);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -24, right: 18, top: 16, bottom: -13, near: 1, far: 54 });      // wide enough for the whole slab, house included
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4;
  scene.add(sun);

  const picture = createPost(THREE, renderer, '/textures/lab');
  // Every material that has no treatment of its own asks how much of the sky it sees; those that have one ask in it.
  const light = createSkyLight(THREE), untreated = THREE.Material.prototype.onBeforeCompile; THREE.Material.prototype.onBeforeCompile = function (sh) { light.give(sh as never); };

  // ---------- materials (maps baked in Blender, see tools/lab) ----------
  // Maps load the first time a part that uses them is put down. Until they arrive the part shows the map's average colour.
  const weak = (() => {                                      // a phone, or a machine that draws with its processor
    try { const gl = renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), name = x ? String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) : ''; if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return true; } catch { /* it will not say */ }
    return window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 820;
  })();
  if (!weak || /[?&]pack=1/.test(window.location.search)) createPacker(renderer);      // (a processor drawing by itself would be longer about the packing than it is worth)
  // (what a card can read in one go: three.js warns past sixteen, the least any of them does for the pixels alone; the shape of the land is read as well, which counts by itself)
  { const gl = renderer.getContext() as WebGL2RenderingContext; (renderer.capabilities as { maxTextures: number }).maxTextures = Math.max(renderer.capabilities.maxTextures, gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) as number); }
  let quality: Detail = opts.detail ?? (weak ? 'low' : 'max');
  const pics = createMaps(THREE, renderer);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const coats = createCoats(THREE, aniso, pics);
  const texCache = new Map<string, { t: THREE.Texture; name: string; map: string }>();
  const mapUrl = (name: string, map: string) => `/textures/lab/${quality === 'max' && TEXTURES[name]?.max ? 'max/' : ''}${name}_${map}.webp`;
  function tex(name: string, map: 'color' | 'normal' | 'orm', mirror: boolean, use: (t: THREE.Texture) => void) {
    const key = `${name}_${map}${mirror ? '~' : ''}`;
    let e = texCache.get(key);
    if (!e) {
      const dab = map === 'color' ? TEXTURES[name]?.tint ?? 0x999999 : map === 'normal' ? 0x8080ff : /steel|galv|stainless|alumin|iron|rebar|checker|lead/.test(name) ? 0xff73e6 : 0xffcc00, made = { name, map, t: pics.load(mapUrl(name, map), dab) };
      if (map === 'color') made.t.colorSpace = THREE.SRGBColorSpace;
      made.t.anisotropy = aniso;
      made.t.wrapS = /^(cfrp|checker|hessian|wovenpp|brickwork|blockwork|render)$/.test(name) ? THREE.RepeatWrapping : THREE.MirroredRepeatWrapping;     // a part made longer than its map mirrors it instead of showing a seam
      made.t.wrapT = mirror ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
      texCache.set(key, (e = made));
    }
    use(e.t);
  }
  // red = ambient occlusion, green = roughness, blue = metalness
  const matCache = new Map<string, THREE.MeshStandardMaterial>();
  function pbr(name: string, o: { relief?: number; shine?: number; mirror?: boolean; ghost?: boolean; tint?: number; own?: string; coat?: Coat } = {}): THREE.MeshStandardMaterial {
    const flat = name[0] === '#' ? parseInt(name.slice(1), 16) : -1; if (flat >= 0 && !o.coat) return plain(flat, !!o.ghost, false, o.own); if (flat >= 0) name = 'satin';      // (paint needs something to lie on)
    const grain = quality === 'max' ? grainOf(name) : null, key = `${name}|${o.relief ?? 1}|${o.shine ?? 1}|${o.mirror ? 1 : 0}|${o.ghost ? 1 : 0}|${o.tint ?? flat}|${o.own ?? ''}|${grain ?? ''}|${coatKey(o.coat)}`;
    let m = matCache.get(key);
    if (m) return m;
    const relief = o.relief ?? 1, metal = /steel|galv|stainless|alumin|iron|rebar|checker|lead/.test(name), bare = flat >= 0 ? flat : o.tint ?? 0xffffff, tint = o.coat ? 0xffffff : bare;
    m = new THREE.MeshStandardMaterial({ color: o.coat?.c ?? TEXTURES[name]?.tint ?? 0x999999, roughness: metal ? 0.45 : 0.8, metalness: metal ? 0.9 : 0, envMapIntensity: o.shine ?? 1,
      transparent: !!o.ghost, opacity: o.ghost ? 0.5 : 1, shadowSide: THREE.DoubleSide });
    const mat = m, mirror = !!o.mirror, t: Treat = { coat: o.coat?.k, grain, joints: /^brick(s|work)?$/.test(name) }, size = flat >= 0 ? { w: 1, h: 1 } : TEXTURES[name] ?? { w: 1, h: 1 };
    if (t.coat || t.grain) { mat.onBeforeCompile = (sh) => { coats.uniforms(sh as never, t, size, new THREE.Color(bare), o.coat); coatShader(sh as never, t); light.give(sh as never); }; mat.customProgramCacheKey = () => `pbr|${t.coat ?? ''}|${t.grain ?? ''}|${t.joints ? 1 : 0}`; }
    tex(name, 'color', mirror, (t) => { mat.map = t; mat.color.set(tint); mat.needsUpdate = true; });
    tex(name, 'normal', mirror, (t) => { mat.normalMap = t; mat.normalScale.set(relief, relief); mat.needsUpdate = true; });
    tex(name, 'orm', mirror, (t) => { mat.roughnessMap = mat.metalnessMap = mat.aoMap = t; mat.roughness = mat.metalness = 1; mat.needsUpdate = true; });
    matCache.set(key, m);
    return m;
  }
  const plain = (color: number, ghost: boolean, metal = true, own = '') => {
    const key = `#${color}|${ghost ? 1 : 0}|${metal ? 1 : 0}|${own}`;
    let m = matCache.get(key);
    if (!m) matCache.set(key, (m = new THREE.MeshStandardMaterial({ color, metalness: metal ? 1 : 0, roughness: metal ? 0.45 : 0.42, transparent: ghost, opacity: ghost ? 0.5 : 1 })));
    return m;
  };
  // film: a tint on the pane; its gloss says how clear it is, its wear how dark
  const glassMat = (ghost: boolean, edge: boolean, color: number, own = '', film?: Coat) => {
    if (film) color = film.c; const key = `glass|${ghost ? 1 : 0}|${edge ? 1 : 0}|${color}|${own}|${coatKey(film)}`;
    let m = matCache.get(key);
    if (!m) matCache.set(key, (m = new THREE.MeshStandardMaterial({ color, metalness: 0, roughness: film ? 0.02 + 0.6 * (1 - film.g) : 0.03, envMapIntensity: 2.2,
      transparent: true, opacity: (edge ? 0.85 : film ? 0.2 + 0.72 * film.w : 0.42) * (ghost ? 0.6 : 1), depthWrite: edge })));
    return m;
  };
  const stressMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 }), stressShard = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.05 });

  // ---------- the platform and the lab floor ----------
  // Platform top: trowelled concrete with a painted survey grid, drawn once on a canvas.
  const PX = 100;                                         // texture pixels per metre
  const platformTop = (() => {
    const w = PLATFORM.x * PX, h = PLATFORM.z * PX, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    const img = g.createImageData(w, h), d = img.data;
    let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const N = 64, lat = Float32Array.from({ length: N * N }, rnd);
    const noise = (x: number, y: number) => {                // smooth value noise, tiles every N cells
      const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const at = (i: number, j: number) => lat[((j % N + N) % N) * N + ((i % N + N) % N)];
      return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
    };
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      const v = 188 + (noise(x / 190, y / 190) - 0.5) * 30 + (noise(x / 37, y / 37) - 0.5) * 13 + (rnd() - 0.5) * 8;
      d[i] = v - 1; d[i + 1] = v; d[i + 2] = v + 3; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    g.strokeStyle = 'rgba(90,98,110,.10)'; g.lineWidth = 2;
    for (let i = 0; i < 60; i++) { const a = rnd() * 6; g.beginPath(); g.arc(-200 + rnd() * (w + 400), -200 + rnd() * (h + 400), 180 + rnd() * 340, a, a + 0.5 + rnd() * 1.1); g.stroke(); }   // trowel arcs
    for (let i = 0; i <= PLATFORM.x * 2; i++) { const major = i % 2 === 0; g.fillStyle = `rgba(37,99,235,${major ? 0.5 : 0.2})`; g.fillRect(i * PX / 2 - (major ? 1.5 : 0.75), 0, major ? 3 : 1.5, h); }
    for (let i = 0; i <= PLATFORM.z * 2; i++) { const major = i % 2 === 0; g.fillStyle = `rgba(37,99,235,${major ? 0.5 : 0.2})`; g.fillRect(0, i * PX / 2 - (major ? 1.5 : 0.75), w, major ? 3 : 1.5); }
    g.strokeStyle = 'rgba(37,99,235,.7)'; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = g.strokeStyle = 'rgba(30,64,150,.85)'; g.lineWidth = 3;
    g.font = '600 27px Inter, ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif';
    g.fillText('Framework Labs  ·  work slab 32 × 20 m  ·  grid 0.5 m', 30, h - 26);
    g.beginPath(); g.moveTo(30, h - 78); g.lineTo(30 + PX, h - 78); g.moveTo(30, h - 88); g.lineTo(30, h - 68); g.moveTo(30 + PX, h - 88); g.lineTo(30 + PX, h - 68); g.stroke();
    g.fillText('1 m', 30 + PX + 12, h - 68);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
    return t;
  })();
  // The slab is flush with the lab floor — paint on concrete, not a raised deck — so it can vanish under a simulation or another
  // scene without anything on it moving: the ground the physics stands on is the same with it or without it.
  const platform = new THREE.Mesh(new THREE.PlaneGeometry(PLATFORM.x, PLATFORM.z),
    new THREE.MeshStandardMaterial({ map: platformTop, roughness: 0.9 }));
  platform.rotation.x = -Math.PI / 2; platform.position.y = 0.0015; platform.receiveShadow = true;
  scene.add(platform);
  // The floor the platform stands on: catches shadows and anything that falls off, and fades out into the page.
  const fade = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d')!, r = g.createRadialGradient(128, 128, 30, 128, 128, 128);
    r.addColorStop(0, '#fff'); r.addColorStop(0.45, '#fff'); r.addColorStop(1, '#000');
    g.fillStyle = r; g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  })();
  const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.96, transparent: true, alphaMap: fade });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.set(-5, -0.001, 0); floor.receiveShadow = true;
  scene.add(floor);

  // The scene sits on the page's own background colour and follows the light / dark theme.
  const probe = document.createElement('span'); probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;color:hsl(var(--background))';
  canvas.parentElement?.appendChild(probe);
  const themeBg = new THREE.Color('#f4f6fa'); scene.background = themeBg.clone();
  function applyTheme() {
    const bg = new THREE.Color(getComputedStyle(probe).color || '#f4f6fa');
    themeBg.copy(bg); (scene.background as THREE.Color).copy(bg);
    const dark = bg.getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;
    floorMat.color.copy(bg).offsetHSL(0, 0, dark ? 0.05 : -0.045);
    labEnv = dark ? 0.42 : 0.5; if (!stage?.on) scene.environmentIntensity = labEnv;
  }
  let stage: Stage | null = null, labEnv = 0.5; applyTheme();
  const themeWatch = new MutationObserver(applyTheme);
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', applyTheme);

  // ---------- stress colours ----------
  const STOPS = ([[0, '#2f6fb3'], [0.25, '#22a39a'], [0.5, '#e3c22b'], [0.75, '#ee8a22'], [1, '#d7263d'], [1.25, '#6d0f2b']] as const).map(([t, c]) => [t, new THREE.Color(c)] as const);
  const tmpC = new THREE.Color();
  function ramp(u: number, out = tmpC) {                   // share of strength used: blue (idle) to red (at the limit)
    u = clamp(u, 0, 1.25);
    for (let i = 1; i < STOPS.length; i++) if (u <= STOPS[i][0]) return out.lerpColors(STOPS[i - 1][1], STOPS[i][1], (u - STOPS[i - 1][0]) / (STOPS[i][0] - STOPS[i - 1][0]));
    return out.copy(STOPS[STOPS.length - 1][1]);
  }
  const COMP = new THREE.Color('#1746d1'), ZERO = new THREE.Color('#aeb5c1'), TENS = new THREE.Color('#e11d2a');
  function diverge(s: number, out = tmpC) {                // signed fibre stress over strength: blue = squeezed, red = stretched
    const t = Math.pow(clamp(Math.abs(s), 0, 1), 0.5);
    return out.lerpColors(ZERO, s < 0 ? COMP : TENS, t);
  }

  // ---------- part meshes ----------
  // Loads: a box with eased edges or a cylinder, each face carrying its map at true scale (or stretched to fit, for maps drawn for one face).
  const solidGeo = new Map<string, THREE.BufferGeometry>();
  const kits = createKitView(THREE, { aniso, ready: (name) => arrived(name), light: light.give, coats, pics });
  // Until a model has arrived the bodies the physics knows stand in for it.
  const plainKit = (ghost: boolean) => plain(0xb9bcc0, ghost, false, 'kit');
  function standIn(kind: string, dims: Vec3): THREE.BufferGeometry {
    const key = `stand|${kind}|${dims.join('|')}`; let g = solidGeo.get(key); if (g) return g; const S = PIECES[kind], k = dims.map((d, i) => d / S.dims[i]), pos: number[] = []; for (const p of S.pieces) for (const [v, f] of p.h) for (const q of f) for (let i = 1; i + 1 < q.length; i++) for (const a of [q[0], q[i], q[i + 1]]) pos.push(v[3 * a] * k[0], v[3 * a + 1] * k[1], v[3 * a + 2] * k[2]);
    g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); solidGeo.set(key, g); return g;
  }
  function solidLook(kind: SolidKind, dims: Vec3, ghost: boolean, broken = false, worn?: Coats, ck = ''): { geo: THREE.BufferGeometry; mats: THREE.Material[]; kit?: KitGeo } {
    if (kind === 'raft') { const r = lifter.raft(dims); if (r) return { geo: r.geo, mats: kits.materials(r.mats, ghost) }; }      // (what a crane has let go of)
    if (PIECES[kind] || LOOKS[kind]) { const g = kits.geometry(kind, dims, undefined, worn, ck); if (g) return { geo: g.geo, mats: kits.materials(g.mats, ghost), kit: g }; if (PIECES[kind]) return { geo: standIn(kind, dims), mats: [plainKit(ghost)] }; }      // (until its model is here a plain load is drawn as its box)
    const K = SOLIDS[kind], sk = K.skin as { top: string; side?: string; end?: string; tint?: number; relief?: number; shine?: number };
    const names = K.shape === 'cyl' ? [sk.side ?? sk.top, sk.top, sk.top] : [sk.end ?? sk.side ?? sk.top, sk.end ?? sk.side ?? sk.top, sk.top, sk.top, sk.side ?? sk.top, sk.side ?? sk.top];
    const bare = (n: string) => n.replace(/[!^]/g, '');
    const mats = names.map((n) => pbr(bare(n), { relief: sk.relief, shine: sk.shine, tint: sk.tint, ghost, coat: worn?.face }));
    const bonded = quality === 'max' && !broken && K.shape !== 'cyl' && !!BONDS[bare(names[4])], key = `${kind}|${dims.join('|')}|${broken ? 1 : 0}|${bonded ? 1 : 0}`;
    let geo = solidGeo.get(key); if (!geo && bonded) solidGeo.set(key, (geo = masonry(dims, names)));
    if (!geo) {
      const size = (n: string) => TEXTURES[bare(n)] ?? { w: 1, h: 1 }, fit = (n: string) => n.endsWith('!'), turned = (n: string) => n.endsWith('^');     // ^: a wall map, drawn with x running up
      if (K.shape === 'cyl') {
        const r = dims[0] / 2, h = dims[1];
        geo = new THREE.CylinderGeometry(r, r, h, 48, 1);
        const uv = geo.attributes.uv, side = geo.groups[0].count, idx = geo.index!, seen = new Set<number>();
        for (let i = 0; i < idx.count; i++) {
          const v = idx.getX(i); if (seen.has(v)) continue; seen.add(v);
          const n = names[i < side ? 0 : 1], t = size(n);
          if (i < side) { if (!fit(n)) uv.setXY(v, uv.getX(v) * 2 * Math.PI * r / t.w, uv.getY(v) * h / t.h); }
          else uv.setXY(v, (uv.getX(v) - 0.5) * 2 * r / t.w, (uv.getY(v) - 0.5) * 2 * r / t.h);
        }
      } else {
        geo = new RoundedBoxGeometry(dims[0], dims[1], dims[2], 3, Math.min((K as { round?: number }).round ?? 0.005, Math.min(...dims) * 0.3));
        const uv = geo.attributes.uv, pos = geo.attributes.position, nor = geo.attributes.normal;
        for (let i = 0; i < uv.count; i++) {
          const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i), ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
          const face = ax >= ay && ax >= az ? (nx > 0 ? 0 : 1) : ay >= az ? (ny > 0 ? 2 : 3) : (nz > 0 ? 4 : 5);
          const a = face < 2 ? pos.getZ(i) : pos.getX(i), b = face === 2 || face === 3 ? pos.getZ(i) : pos.getY(i);
          const da = face < 2 ? dims[2] : dims[0], db = face === 2 || face === 3 ? dims[2] : dims[1], n = names[face], t = size(n);
          if (fit(n)) uv.setXY(i, a / da + 0.5, b / db + 0.5); else if (turned(n)) uv.setXY(i, (b + db / 2) / t.w, (a + da / 2) / t.h); else uv.setXY(i, (a + da / 2) / t.w + face * 0.37, (b + db / 2) / t.h + face * 0.23);
        }
      }
      solidGeo.set(key, geo);
    }
    return { geo, mats };
  }

  // A wall in Max: its four sides laid brick by brick (or block by block) in front of their mortar, its top and foot flat.
  function masonry(dims: Vec3, names: string[]): THREE.BufferGeometry {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[][] = [[], [], [], [], [], []], [X, Y, Z] = dims, size = (n: string) => TEXTURES[n.replace(/[!^]/g, '')] ?? { w: 1, h: 1 };
    const quad = (m: number, c: number[][], n: number[][], t: number[][]) => { const i = pos.length / 3; c.forEach((p, k) => { pos.push(...p); nor.push(...n[k]); uv.push(...t[k]); }); idx[m].push(i, i + 1, i + 2, i, i + 2, i + 3); };
    for (const m of [0, 1, 4, 5]) {
      const b = BONDS[names[m].replace(/[!^]/g, '')], t = size(names[m]), W = m < 2 ? Z : X, D = (m < 2 ? X : Z) / 2, s = m % 2 ? -1 : 1, turn = (m < 2 ? -1 : 1) * s;       // (seen from in front, along the wall runs +x at the front and -x at the back)
      const at = (a: number, v: number, h: number) => (m < 2 ? [s * (D - b.d + h), v - Y / 2, a - W / 2] : [a - W / 2, v - Y / 2, s * (D - b.d + h)]), dir = (a: number, v: number, h: number) => (m < 2 ? [s * h, v, a] : [a, v, s * h]), order = turn > 0 ? [0, 1, 2, 3] : [0, 3, 2, 1];
      const face = (c: number[][], n: number[][]) => quad(m, order.map((i) => at(c[i][0], c[i][1], c[i][2])), order.map((i) => dir(n[i][0], n[i][1], n[i][2])), order.map((i) => [c[i][1] / t.w, c[i][0] / t.h]));
      face([[b.d, 0, 0], [W - b.d, 0, 0], [W - b.d, Y, 0], [b.d, Y, 0]], [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]]); laid(b, 0, W, 0, Y, m > 3 ? 'eased' : 'open', face);
    }
    for (const s of [1, -1]) { const t = size(names[2]), e = 0.0013, x = X / 2 - e, z = Z / 2 - e, c = [[-x, z], [x, z], [x, -z], [-x, -z]]; quad(s > 0 ? 2 : 3, (s > 0 ? c : c.slice().reverse()).map(([a, b]) => [a, s * Y / 2, b]), c.map(() => [0, s, 0]), (s > 0 ? c : c.slice().reverse()).map(([a, b]) => [(a + X / 2) / t.w, (b + Z / 2) / t.h])); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx.flat()); let n = 0; idx.forEach((l, m) => { if (l.length) g.addGroup(n, l.length, m); n += l.length; }); return g;
  }

  // How each kind of member is skinned: which material each surface gets and how the maps (laid out in metres) land on it.
  // Material slots: 0 the long surfaces, 1 the cut ends, 2 the narrow edges of a sheet, 3 the underside of a sheet.
  type UV = [number, number];
  type Edge = { m: number; uv(p: number[], run: number, x: number): UV };
  interface Look { name: string; mats: THREE.Material[]; ghost: THREE.Material[]; shards: THREE.Material[]; edge(a: number[], b: number[], perimeter: number): Edge; cap: { m: number; uv(p: number[]): UV } }
  // Gables: a triangle of wall, its outside the +x end of the member, its inside the other. The plain one is rendered on both.
  const GABLE = /^gable(_|$)/, faced = (kind: string) => kind === 'gable_clad' || kind === 'gable_brick';
  const looks = new Map<string, Look>();
  const railhead = (ghost: boolean, own: string) => { const key = `railhead|${ghost ? 1 : 0}|${own}`; let m = matCache.get(key); if (!m) matCache.set(key, (m = new THREE.MeshStandardMaterial({ color: 0xc3c7cc, metalness: 1, roughness: 0.2, envMapIntensity: 1.25, transparent: ghost, opacity: ghost ? 0.5 : 1, shadowSide: THREE.DoubleSide }))); return m; };
  function lookOf(kind: MemberKind, worn?: Coats, ck = ''): Look {
    let look = looks.get(`${kind}|${ck}`);
    if (look) return look;
    const sk = KINDS[kind].skin, around = sk.panel || sk.paper ? 'true' : sk.around ?? 'mirror', mirror = around === 'mirror';
    const size = (n: string) => TEXTURES[n] ?? { w: 1, h: 1 };
    const make = (ghost: boolean, own = ''): THREE.Material[] => {
      if (sk.glass) { const pane = glassMat(ghost, false, sk.tint ?? 0x9fd2c3, own, worn?.glass), rim = glassMat(ghost, true, typeof sk.cap === 'number' ? sk.cap : 0x4f9c86, own); return kind === 'gable_glass' ? [rim, pane, rim, pane, rim] : [pane, rim, rim, pane, rim]; }
      const on = worn?.face, whole = !sk.panel?.back, end = on && (on.k === 'stain' || on.k === 'oil') ? { ...on, c: new THREE.Color(on.c).multiplyScalar(0.55).getHex() } : on;        // (end grain drinks more)
      const face = pbr(sk.face, { relief: sk.relief, shine: sk.shine, mirror, ghost, tint: sk.tint, own, coat: GABLE.test(kind) ? undefined : on });
      const roof = GABLE.test(kind), cap = typeof sk.cap === 'number' ? (on && whole ? pbr(`#${sk.cap.toString(16).padStart(6, '0')}`, { ghost, own, coat: on }) : plain(sk.cap, ghost, true, own)) : pbr(sk.cap, { relief: sk.relief, ghost, own, coat: roof ? on : whole ? end : undefined });
      const edge = kind === 'plinth' ? pbr('mortar', { ghost, own }) : sk.panel ? pbr(sk.panel.edge, { relief: sk.relief, shine: sk.shine, ghost, tint: sk.tint, own, coat: whole || sk.panel.edge === sk.face ? on : undefined }) : face;
      return [face, cap, edge, sk.panel?.back || faced(kind) ? pbr(sk.panel?.back ?? 'clt', { relief: sk.relief, shine: sk.shine, ghost, own, coat: worn?.back }) : face, kind === 'rail' ? railhead(ghost, own) : kind === 'scaffold_board' ? pbr('galv', { ghost, own, shine: 1.2 }) : kind === 'plinth' ? pbr('precast', { ghost, own, relief: 1.2, coat: worn?.trim }) : kind === 'ridge_clay' ? pbr('mortar', { ghost, own }) : face];
    };
    const f = size(sk.face), c = typeof sk.cap === 'string' ? size(sk.cap) : { w: 1, h: 1 }, at = sk.capAt ?? [0, 0], v0 = sk.v0 ?? 0;
    let edge: Look['edge'];
    if (sk.paper)                                           // plasterboard: face paper on top, grey back paper underneath (the other half of the same map), paper-wrapped long edges
      edge = (a, b) => Math.abs(b[1] - a[1]) > 0.1 ? { m: 0, uv: (p, _r, x) => [x / 2.4, (a[0] > 0 ? 0 : 0.5) + (p[1] + 0.6) / 2.4] } : { m: 0, uv: (_p, _r, x) => [x / 2.4, 0.25] };
    else if (sk.panel) {
      const e = size(sk.panel.edge), bk = sk.panel.back ? size(sk.panel.back) : f;
      edge = (a, b) => Math.abs(b[1] - a[1]) > 0.1 || (kind === 'wall_clad' && a[0] > 0.02 && b[0] > 0.02)      // the gaps between the boards belong to the cladding
        ? (a[0] < 0 && sk.panel!.back ? { m: 3, uv: (p, _r, x) => [x / bk.w, p[1] / bk.h + 0.5] } : { m: 0, uv: (p, _r, x) => [x / f.w, p[1] / f.h + 0.5] })
        : { m: 2, uv: (p, _r, x) => [x / e.w, p[0] / e.h + 0.5] };
    } else if (kind === 'plinth') {                          // brick in front, a stone capping over it, mortar behind
      const foot = Math.min(...KINDS.plinth.section.outer.map((p) => p[0])), face = Math.max(...KINDS.plinth.section.outer.filter((p) => p[0] < foot + 0.01).map((p) => p[1]));
      edge = (a, b) => (a[1] > face - 0.008 && b[1] > face - 0.008 && a[1] < face + 0.004 && b[1] < face + 0.004 && Math.abs(a[0] - b[0]) > 0.1 ? { m: 0, uv: (p, _r, x) => [(p[0] - foot) / f.w, x / f.h] } : Math.max(a[0], b[0]) > foot + 0.226 || (Math.min(a[0], b[0]) > foot + 0.22 && a[1] > 0) ? { m: 4, uv: (_p, run, x) => [x / TEXTURES.precast.w, run / TEXTURES.precast.h] } : { m: 2, uv: (_p, run, x) => [x / TEXTURES.mortar.w, run / TEXTURES.mortar.h] });
    } else if (around === 'true') edge = () => ({ m: 0, uv: (_p, run, x) => [x / f.w, (run + v0) / f.h] });
    else if (around === 'fit') edge = (_a, _b, P) => ({ m: 0, uv: (_p, run, x) => [x / f.w, run / P] });
    else if (kind === 'rail') { const top = Math.max(...KINDS.rail.section.outer.map((p) => p[0])); edge = (a, b, P) => { const k = 2 * Math.max(1, Math.round(P / (2 * f.h))) / P; return { m: a[0] > top - 0.0042 && b[0] > top - 0.0042 ? 4 : 0, uv: (_p, run, x) => [x / f.w, run * k] }; }; }     // where the wheels run it is worn bright
    else edge = (_a, _b, P) => { const k = 2 * Math.max(1, Math.round(P / (2 * f.h))) / P; return { m: 0, uv: (_p, run, x) => [x / f.w, run * k] }; };   // whole mirror periods round the profile: no seam anywhere
    look = { name: sk.face, mats: make(false), ghost: make(true), shards: make(false, 'shard'), edge, cap: { m: 1, uv: kind === 'plinth' ? (p) => [(p[0] + 0.1414) / f.w, (p[1] + 0.03) / f.h] : faced(kind) ? (p) => [p[0] / c.w, p[1] / c.h + 0.5] : (p) => [(p[1] - at[0]) / c.w + 0.5, (p[0] - at[1]) / c.h + 0.5] } };
    looks.set(`${kind}|${ck}`, look);
    return look;
  }

  // ---------- broken pieces ----------
  // What is inside a thing, where it has broken: a map laid on in metres, or a bare colour. `ply`: the map shows the layers across the thickness of a sheet.
  const CLT_IN = { map: 'clt_edge', relief: 2.6, ply: true }, WOOD_IN = { map: 'wood_broken' }, CONC_IN = { map: 'concrete_broken' };
  const INSIDE: Record<string, { map: string; relief?: number; tint?: number; ply?: boolean }> = {
    concrete: CONC_IN, precast: { map: 'concrete_broken', tint: 0xf6f3ee }, rc: CONC_IN, sandstone: { map: 'sandstone_broken' }, granite: { map: 'granite_broken' }, brick: { map: 'brick_broken' }, clay: { map: 'clay_broken' },
    fibrecem: { map: 'gypsum_broken', tint: 0xb9b7b0 }, gypsum: { map: 'gypsum_broken' }, studwall: { map: 'gypsum_broken' }, castiron: { map: '#6d6f73' },
    timber: WOOD_IN, oak: { map: 'wood_broken', tint: 0xd9b88c }, glulam: WOOD_IN, lvl: WOOD_IN, bamboo: { map: 'wood_broken', tint: 0xfff0c4 },
    plywood: { map: 'plywood_edge', relief: 2, ply: true }, softply: { map: 'plywood_edge', relief: 2, ply: true }, clt: CLT_IN, clt_render: CLT_IN, clt_brick: CLT_IN, clt_clad: CLT_IN, clt_tiles: CLT_IN,
    osb: { map: 'osb', relief: 2.4 }, chipboard: { map: 'chipboard', relief: 2.2 }, mdf: { map: '#b08a5e' }, hardboard: { map: '#6e4d33' }, xps: { map: 'foam_broken', tint: 0x9cc7e6 }, acrylic: { map: '#e8f1f4' }, pvc: { map: '#3a3c3f' }, gfrp: { map: '#c9ccc0' }, cfrp: { map: '#1b1c1f' }, wpc: { map: '#7d5f49' }, glass: { map: '#bfe3d8' },
  };
  // The steel in reinforced concrete: where the bars run, in the part's own frame.
  function barsOf(kind: PartKind, d: readonly number[]): Bar[] {
    const out: Bar[] = [], [x, y, z] = d;
    if (kind === 'floor_slab') for (const h of [-y / 2 + 0.035, y / 2 - 0.035]) { const nz = Math.round((z - 0.1) / 0.2), nx = Math.round((x - 0.1) / 0.2); for (let i = 0; i <= nz; i++) out.push({ axis: 0, at: [h, -z / 2 + 0.05 + (z - 0.1) * i / nz], r: 0.006 }); for (let i = 0; i <= nx; i++) out.push({ axis: 2, at: [-x / 2 + 0.05 + (x - 0.1) * i / nx, h + 0.012 * Math.sign(-h)], r: 0.005 }); }
    else if (kind === 'rc_column') { for (const i of [-1, 1]) for (const j of [-1, 1]) out.push({ axis: 0, at: [i * (y / 2 - 0.05), j * (z / 2 - 0.05)], r: 0.008 }); }
    else if (kind === 'rc_lintel') { for (const j of [-1, 1]) for (const i of [-1, 1]) out.push({ axis: 0, at: [i * (y / 2 - 0.032), j * (z / 2 - 0.028)], r: i < 0 ? 0.006 : 0.004 }); }
    else if (kind === 't_beam') out.push({ axis: 0, at: [-0.035, 0.02], r: 0.0045 }, { axis: 0, at: [-0.035, -0.02], r: 0.0045 }, { axis: 0, at: [0.05, 0], r: 0.0035 });
    else if (kind === 'hollowcore') for (let i = 0; i <= 6; i++) out.push({ axis: 0, at: [-y / 2 + 0.035, (i / 6 - 0.5) * (z - 0.1)], r: 0.0055 });
    return out;
  }
  const matKey = new Map<unknown, string>(); for (const [k, m] of Object.entries(MATERIALS)) matKey.set(m, k);
  interface Outfit extends Dress { mats: THREE.Material[]; way: Way }
  const outfits = new Map<string, Outfit>();
  function outfitOf(w: Whole): Outfit {
    const key = `${w.kind}|${w.dims.map((d) => d.toFixed(4)).join('|')}|${w.uo.toFixed(4)}|${w.scale.join('|')}|${w.ck ?? ''}`; let f = outfits.get(key); if (f) return f;
    const mk = matKey.get(w.mat) ?? '', way = (RULES[mk]?.way ?? 'grain') as Way, own = 'shard'; let mats: THREE.Material[], skin: Dress['skin'];
    if (isSolidKind(w.kind)) {
      const K = SOLIDS[w.kind], sk = K.skin as { top: string; side?: string; end?: string; tint?: number; relief?: number; shine?: number }, names = K.shape === 'cyl' ? [sk.top, sk.top, sk.side ?? sk.top] : [sk.end ?? sk.side ?? sk.top, sk.end ?? sk.side ?? sk.top, sk.top, sk.top, sk.side ?? sk.top, sk.side ?? sk.top], bare = (n: string) => n.replace(/[!^]/g, ''), dims = w.dims;
      mats = names.map((n) => pbr(bare(n), { relief: sk.relief, shine: sk.shine, tint: sk.tint, own, coat: w.coats?.face })); const size = (n: string) => TEXTURES[bare(n)] ?? { w: 1, h: 1 };
      skin = K.shape === 'cyl' ? (tag, p) => { const r = dims[0] / 2; if (tag < 2) { const t = size(names[0]); return { m: 0, uv: [p[0] / t.w, p[2] / t.h] }; } const n = names[2], t = size(n), a = Math.atan2(p[0], p[2]) / (2 * Math.PI) + 0.5, l = hyp2(p[0], p[2]) || 1; return { m: 2, uv: n.endsWith('!') ? [a, p[1] / dims[1] + 0.5] : [a * 2 * Math.PI * r / t.w, (p[1] + dims[1] / 2) / t.h], n: [p[0] / l, 0, p[2] / l] }; }
        : (face, p) => { const a = face < 2 ? p[2] : p[0], b = face === 2 || face === 3 ? p[2] : p[1], da = face < 2 ? dims[2] : dims[0], db = face === 2 || face === 3 ? dims[2] : dims[1], n = names[face], t = size(n); return { m: face, uv: n.endsWith('!') ? [a / da + 0.5, b / db + 0.5] : n.endsWith('^') ? [(b + db / 2) / t.w, (a + da / 2) / t.h] : [(a + da / 2) / t.w + face * 0.37, (b + db / 2) / t.h + face * 0.23] }; };
    } else {
      const kind = w.kind as MemberKind, style = lookOf(kind, w.coats, w.ck), sec = scaleSection(MEMBERS[kind].section, w.scale[0], w.scale[1]), [sy, sz] = w.scale, hull = sec.hull, outer = sec.outer; mats = style.shards;
      const runs = [0]; for (let j = 0; j < outer.length; j++) { const a = outer[j], b = outer[(j + 1) % outer.length]; runs.push(runs[j] + hyp2((b[0] - a[0]) / sy, (b[1] - a[1]) / sz)); } const P = runs[outer.length], rawAt = rawOf(kind, sy, sz), clt = size2('clt');
      skin = (tag, p) => {
        const x = w.uo + p[0] + w.L / 2, raw = rawAt([p[1], p[2]]); if (tag < 2) return tag === INNER && faced(kind) ? { m: 3, uv: [raw[0] / clt.w, raw[1] / clt.h + 0.5] } : { m: style.cap.m, uv: style.cap.uv(raw) };
        const i = Math.min(hull.length - 1, tag - 2), a = hull[i], b = hull[(i + 1) % hull.length], ua = [a[0] / sy, a[1] / sz], ub = [b[0] / sy, b[1] / sz], e = style.edge(ua, ub, P); let run = 0, best = Infinity;
        for (let j = 0; j < outer.length; j++) { const c = outer[j], d = outer[(j + 1) % outer.length], ex = d[0] - c[0], ey = d[1] - c[1], l2 = ex * ex + ey * ey || 1, t = Math.max(0, Math.min(1, ((p[1] - c[0]) * ex + (p[2] - c[1]) * ey) / l2)), q = hyp2(p[1] - c[0] - t * ex, p[2] - c[1] - t * ey); if (q < best - 1e-7) { best = q; run = runs[j] + t * (runs[j + 1] - runs[j]); } }
        return { m: e.m, uv: e.uv(raw, run, x) };
      };
    }
    if (way === 'dice') { const g = crazedMat(), t = TEXTURES.dice, thin = w.dims.indexOf(Math.min(...w.dims)), uv = (p: Vec3): UV => [p[(thin + 1) % 3] / t.w, p[(thin + 2) % 3] / t.h]; outfits.set(key, (f = { mats: [g, glassMat(false, true, 0xb5ddd0, own)], way, skin: (tag, p) => { void tag; return { m: 0, uv: uv(p) }; }, core: (p) => ({ m: 1, uv: uv(p) }) })); return f; }
    const inn = INSIDE[mk] ?? { map: '#9a9a96' }, glass = way === 'glass', at = mats.length; mats = [...mats, glass ? glassMat(false, true, 0x9fd8c8, own) : pbr(inn.map, { relief: inn.relief, tint: inn.tint, own: 'inside' })];
    const t = TEXTURES[inn.map] ?? { w: 1, h: 1 }, thin = w.dims.indexOf(Math.min(...w.dims)), H = w.dims[thin];
    const core: Dress['core'] = (p, n) => { if (inn.ply) return { m: at, uv: [(p[(thin + 1) % 3] + p[(thin + 2) % 3]) / t.w, p[thin] / H + 0.5] }; const a = Math.abs(n[0]) > 0.6 ? 0 : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2, u = p[(a + 1) % 3], v = p[(a + 2) % 3]; return { m: at, uv: way === 'wood' ? [p[0] / t.w, (p[1] + p[2]) / t.h] : [u / t.w + 0.31 * a, v / t.h] }; };
    if (w.wall) {                                            // a wall comes apart along its joints: those faces are mortar
      const inner = core, mo = mats.length, mt = TEXTURES.mortar_broken; mats = [...mats, pbr(mk === 'brick' ? 'mortar_broken' : 'mortar_block', { own: 'inside' })];
      const joint: Dress['core'] = (p, n) => { const a = Math.abs(n[0]) > 0.985 ? 0 : Math.abs(n[1]) > 0.985 ? 1 : Math.abs(n[2]) > 0.985 ? 2 : -1; if (a < 0) return inner(p, n); return { m: mo, uv: [p[(a + 1) % 3] / mt.w + 0.37 * a, p[(a + 2) % 3] / mt.h + 0.21 * a] }; }; outfits.set(key, (f = { mats, way, skin, core: joint })); return f;
    }
    const bars = mk === 'rc' ? barsOf(w.kind, w.dims) : [], steel = mats.length; if (bars.length) mats = [...mats, rusty()]; outfits.set(key, (f = { mats, way, skin, core, bars, steel })); return f;
  }
  // The shaders of the disasters: the water, the air with its dust and rain, and everything else as it is drawn when there is something in the air.
  let shadersMade = false;
  function shadersAhead() {
    if (shadersMade) return; shadersMade = true; const all = new THREE.Group(), sheet = new THREE.PlaneGeometry(2, 2); all.add(torrent.ahead()); for (const m of [picture.shaders.volumes, picture.shaders.crevices]) if (m) all.add(new THREE.Mesh(sheet, m));
    void warmer.warm([all], {}); void warmer.warm(null, {}); if (!stage!.on) void warmer.warm(null, { direct: true });
  }
  // The cars people run into things with most, there before anybody sends one: their models (three megabytes each at Max), their pictures and what they are painted with.
  let garaged: { q: Detail; key: Car | null } | null = null;
  async function carsAhead() {
    if (garaged?.q === quality) return; const mine = { q: quality, key: null as Car | null }; if (garaged?.key) kits.quit(garaged.key); garaged = mine; const list = ['car_hatch', 'car_sedan', 'car_suv'] as SolidKind[], off = () => !alive || garaged !== mine, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (const k of list) { kits.geometry(k, SOLIDS[k].dims as Vec3); for (let i = 0; i < 100 && kits.coming > 0; i++) { await wait(60); if (off()) return; } }
    mine.key = newCar(list[0], PIECES[list[0]] as never, 1, [0, 0, 0]); kits.hire(mine.key); const all = new THREE.Group(); for (const k of list) { const g = kits.geometry(k, SOLIDS[k].dims as Vec3); await wait(30); if (off()) return; if (!g) continue; all.add(new THREE.Mesh(g.geo, kits.livery(mine.key, g.mats)), new THREE.Mesh(g.geo, kits.depth(mine.key))); }
    await warmer.warm([all], {});
  }
  // What everything here looks like where it breaks, sent for before anything does.
  function ahead4() { const had = new Set<unknown>(); for (const o of sim.objects) { if (had.has(o.mat)) continue; had.add(o.mat); const mk = matKey.get(o.mat) ?? '', inn = INSIDE[mk]; if (inn && inn.map[0] !== '#') pbr(inn.map, { relief: inn.relief, tint: inn.tint, own: 'inside' }); if (mk === 'rc') rusty(); if (mk === 'brick') pbr('mortar_broken', { own: 'inside' }); } }
  let bar: THREE.MeshStandardMaterial | null = null;
  const rusty = () => { if (!bar) { const m = (bar = new THREE.MeshStandardMaterial({ color: 0x7d5a45, roughness: 0.82, metalness: 0.35 })); tex('rebar', 'normal', false, (t) => { m.normalMap = t; m.normalScale.set(1.4, 1.4); m.needsUpdate = true; }); } return bar; };
  // Toughened glass that has broken but not fallen apart: a white net of cracks round thousands of little blocks
  let crazed: THREE.MeshStandardMaterial | null = null;
  const crazedMat = () => {
    if (crazed) return crazed; const m = (crazed = new THREE.MeshStandardMaterial({ color: 0xdcf0ea, roughness: 0.12, metalness: 0, envMapIntensity: 1.9, transparent: true, opacity: 1 }));
    m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n float net = texture2D( map, vMapUv ).g; diffuseColor.rgb *= mix( 0.8, 1.0, net ); diffuseColor.a *= mix( 0.36, 0.96, net );\n#endif'); light.give(sh as never); };
    tex('dice', 'color', false, (t) => { m.map = t; m.needsUpdate = true; }); tex('dice', 'normal', false, (t) => { m.normalMap = t; m.needsUpdate = true; }); tex('dice', 'orm', false, (t) => { m.roughnessMap = t; m.roughness = 1; m.needsUpdate = true; }); return m;
  };
  const pools = new Map<THREE.Material, Pool>();
  const poolOf = (m: THREE.Material) => { let p = pools.get(m); if (!p) pools.set(m, (p = new Pool(scene, m, !m.transparent))); return p; };
  // the mesh a hollow or curved part was drawn with, for cutting its pieces out of
  const sources = new Map<number, Source>();
  function sourceOf(w: Whole): Source {
    let g = sources.get(w.id); if (g) return g; if (sources.size > 40) sources.clear();
    const m = buildMember({ kind: w.kind as MemberKind, sec: scaleSection(MEMBERS[w.kind as MemberKind].section, w.scale[0], w.scale[1]), scale: w.scale as [number, number], L: w.L, uo: w.uo, xs: Float32Array.from({ length: NS + 1 }, (_, k) => -w.L / 2 + w.L * k / NS), ends: [null, null] } as unknown as Member, 2);
    g = { pos: m.geo.attributes.position.array, nor: m.geo.attributes.normal.array, uv: m.geo.attributes.uv.array, idx: m.geo.index!.array, groups: m.geo.groups.map((q) => ({ start: q.start, count: q.count, m: q.materialIndex ?? 0 })) }; sources.set(w.id, g); return g;
  }
  function buildChunk(o: Chunk, fine: boolean): Slot[] {
    const f = outfitOf(o.from), parts = isHollow(o.from) ? cutMesh(sourceOf(o.from), zonesOf(o), o.home, f) : roughMesh(o, f.way, f, fine), out: Slot[] = [];
    parts.forEach((p, m) => { if (p.idx.length) out.push(poolOf(f.mats[m]).add(p)); }); return out;
  }

  // ---------- crumbs, splinters and dice ----------
  const diceMat = new THREE.MeshStandardMaterial({ color: 0xcfe8df, roughness: 0.07, metalness: 0, envMapIntensity: 2.6, transparent: true, opacity: 0.66 });
  const debris = createDebris(THREE, scene, (b) => (b === 'dice' ? diceMat : b === 'glass' ? glassMat(false, true, 0xbfe0d6, 'bit') : b === 'plastic' ? plain(0x3a3c3f, false, false, 'bit') : b === 'metal' ? plain(0x6d6f73, false, true, 'bit')
    : pbr(({ concrete: 'concrete_broken', sandstone: 'sandstone_broken', granite: 'granite_broken', brick: 'brick_broken', clay: 'clay_broken', plaster: 'gypsum_broken', wood: 'wood_broken', board: 'osb', foam: 'foam_broken' } as Record<string, string>)[b], { own: 'bit' })), 12000);
  const torrent = createTorrent(THREE, { scene, camera, renderer, base: '/textures/lab', most: 2600 });
  const groundWas: Vec3 = [0, 0, 0];
  function scatter(ev: (typeof sim.events)[number]) {
    const free = Math.max(60, debris.room - debris.shown);
    if (ev.type === 'smash' && !ev.area) return;            // (it came apart at a joint: nothing has broken)
    if (ev.type === 'smash' || ev.type === 'crush') {
      const hard = ev.type === 'crush' ? 1.6 : Math.min(8, ev.hard), v: Vec3 = ev.type === 'smash' ? [ev.dir[0] * ev.speed * 0.22, ev.dir[1] * ev.speed * 0.22, ev.dir[2] * ev.speed * 0.22] : [0, 0, 0], b = bitOf(matKey.get(ev.mat) ?? ''); let left = Math.min(1400, 0.35 * free);
      for (const o of ev.parts) if (o && isChunk(o) && left > 0) left -= debris.crumbs(o, b, hard, v, Math.min(left, 260));
    } else if (ev.type === 'crumble') debris.crumble(ev.cells, ev.home, ev.point, ev.rot, ev.vel, ev.spin, Math.min(0.5 * free, quality === 'max' ? 1400 : 260));
    else if (ev.type === 'fracture') {
      const o = ev.parts[0]; if (!o) return; const mk = matKey.get(ev.mat) ?? '', b = bitOf(mk); if (ev.mat.ductile && mk !== 'rc') return; const [, hy, hz] = o.half, v = o.body.linvel(), n = Math.min(160, 0.2 * free, BITS[b].many * 4 * hy * hz * 2.2 + 6);
      debris.burst(b, Math.round(n), ev.point, o.wr, [Math.min(0.12, 2 * Math.min(hy, hz)), hy, hz], [v.x, v.y, v.z], 1.1);
    } else if (ev.type === 'shatter') { const o = ev.part; if (!o) return; const d = o.dims, v = o.body.linvel(); debris.burst('glass', Math.round(Math.min(420, 0.3 * free, 190 * d[0] * Math.max(d[1], d[2]))), o.wp, o.wr, [0.44 * d[0], 0.42 * d[1], Math.max(0.02, 0.42 * d[2])], [v.x, v.y, v.z], 0.9, 1.5); }
  }

  interface PartView {
    sg?: unknown[]; calm?: boolean;                                  // what it was last made to look like from, and whether nothing is on its way to change that (see syncViews)
    o: Part; mesh: THREE.Mesh; rig?: Car | Dent; mats?: THREE.Material[]; caster?: THREE.Mesh; home?: Vec3; own?: boolean; lets?: boolean; slots?: Slot[]; laid?: boolean; shade?: string; stress: THREE.MeshStandardMaterial; broken?: boolean; turned?: boolean; burnt?: THREE.MeshStandardMaterial[]; burntOne?: boolean;
    twin?: boolean; off?: boolean;                                   // drawn together with others that look the same (twins.ts); not there yet, while a building goes up
    seat?: Seat | null; sat?: boolean; reach: number; cast?: boolean; paired?: boolean;      // drawn with everything else that wears the same (crowd.ts), all of it or all but its panes; how far out it goes; whether it throws a shadow; whether it is about to be drawn with its twins
    early?: boolean; gone?: number; now?: Float64Array; was?: Float64Array; to?: Float64Array | null;      // where it is drawn; and in slow motion, between where and where (place and turn, see `poses`)
    at?: Float64Array; bent?: Float32Array; shown?: ViewMode;        // where it was, how it was bent and in which colours when it was last drawn
    geo?: THREE.BufferGeometry; vk?: Uint8Array; vf?: Float32Array; bx?: Float32Array; by?: Float32Array; bz?: Float32Array; n0?: Float32Array;   // members: station and rest position of every vertex, and which way it faces unbent
  }

  // How ragged the end of a snapped member is: how far the break stands out from a straight cut at every point of the section. Both pieces ask
  // with the same number, so what sticks out of one is missing from the other. Timber tears in long splinters on the side that was stretched
  // and crumbles short on the side that was squeezed; sheets go ply by ply; stone and plaster leave a rough face; metal a thin torn lip.
  interface Ragged { at(y: number, z: number): number; most: number; step: number; wood: boolean; map: { w: number; h: number } }
  function raggedness(o: Member, e: Break): Ragged {
    const mk = matKey.get(o.mat) ?? '', way = RULES[mk]?.way, hy = o.sec.box[2], hz = o.sec.box[3], thin = Math.min(hy, hz), s = e.seed * 3.7 % 211, py = e.pull[0], pz = e.pull[1], side = (y: number, z: number) => Math.max(-1, Math.min(1, py * y / hy + pz * z / hz)), map = TEXTURES[lookOf(o.kind).name] ?? { w: 1, h: 1 };
    const sheet = way === 'layers' || (way === 'flakes' && thin < 0.02);
    if (way === 'wood') {
      const A = Math.min(0.11, 0.9 * Math.max(thin, 0.4 * Math.max(hy, hz))) * (0.65 + 0.6 * e.bang), f = 0.55 / Math.max(0.006, 0.16 * thin), g = 2.6 * f;
      return { at: (y, z) => { const t = (side(y, z) + 1) / 2, a = A * (0.25 + 0.75 * t); return a * (0.75 * noise(y * f + s, z * f, 1.7) + 0.55 * noise(y * g, z * g + s, 4.1) + 0.5 * noise(y * f * 0.25, z * f * 0.25 + s, 9)); }, most: 1.25 * A, step: Math.max(0.004, Math.min(0.012, thin / 6)), wood: true, map };
    }
    if (sheet) { const plies = way === 'layers' ? Math.max(3, 2 * Math.round(2 * hy / (hy > 0.03 ? 0.033 : 0.0025) / 2) + 1) : 5, A = Math.min(0.05, 2.2 * hy + 0.012); return { at: (y, z) => { const p = Math.floor((y / (2 * hy) + 0.5) * plies - 1e-6), w = p % 2 ? 0.45 : 1; return A * w * (0.6 * noise(z * 7 + s, p * 2.3, 0) + 0.55 * noise(z * 46, p * 5.1 + s, 3) + 0.35 * noise(z * 130 + s, p * 3.3, 6)); }, most: 1.5 * A, step: Math.max(0.0025, Math.min(0.014, 2 * hy / plies)), wood: false, map }; }
    if (o.mat.ductile && mk !== 'rc') { const A = Math.min(0.012, 1.5 * thin); return { at: (y, z) => A * (0.6 * noise(y * 60 + s, z * 60, 0) + 0.5 * noise(y * 190, z * 190 + s, 2)), most: 1.2 * A, step: 0.008, wood: false, map }; }
    const A = Math.min(0.05, 0.45 * Math.max(hy, 0.3 * hz)); return { at: (y, z) => A * (0.8 * noise(y * 9 + s, z * 9, 0) + 0.4 * noise(y * 30, z * 30 + s, 2) + 0.16 * noise(y * 95 + s, z * 95, 5)), most: 1.4 * A, step: Math.max(0.005, Math.min(0.02, thin / 4)), wood: false, map };
  }

  const size2 = (n: string) => TEXTURES[n] ?? { w: 1, h: 1 }, INNER = 1;
  // The outside of a gable in Max: bricks in their bond, or boards with a gap between them, each cut off along the slope of the roof.
  function gableFace(o: Member, tri: number[][], deep: number, put: (p: number[], n: number[], h: number) => number, fan: (i0: number, n: number) => void) {
    const y0 = Math.min(...tri.map((p) => p[0])), y1 = Math.max(...tri.map((p) => p[0])), z1 = Math.max(...tri.map((p) => p[1])), turn = tri.reduce((s, a, i) => { const b = tri[(i + 1) % 3]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) > 0 ? 1 : -1, sides = tri.map((a, i) => { const b = tri[(i + 1) % 3], l = hyp2(b[0] - a[0], b[1] - a[1]), n = [turn * (b[1] - a[1]) / l, -turn * (b[0] - a[0]) / l]; return { n, d: n[0] * a[0] + n[1] * a[1] }; });
    // a convex outline cut down to what lies inside a line
    const clip = (P: number[][], n: number[], d: number) => { const out: number[][] = []; P.forEach((a, i) => { const b = P[(i + 1) % P.length], da = n[0] * a[0] + n[1] * a[1] - d, db = n[0] * b[0] + n[1] * b[1] - d; if (da <= 0) out.push(a); if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }); return out; };
    const block = (a: number, b: number, c: number, d: number, h: number) => {                 // from a to b across, c to d up, standing h out
      let P: number[][] = [[c, a], [d, a], [d, b], [c, b]]; for (const s of sides) P = clip(P, s.n, s.d); if (P.length < 3) return; let A = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; A += p[0] * q[1] - q[0] * p[1]; }); if (Math.abs(A) < 8e-5) return; if (A < 0) P.reverse();
      const e = 0.0013, E = P.map((p, i) => { const q = P[(i + 1) % P.length], l = hyp2(q[0] - p[0], q[1] - p[1]) || 1; return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l]; }), top = P.map((p, i) => { const m = E[(i + P.length - 1) % P.length], n = E[i], k = Math.max(0.35, 1 + m[0] * n[0] + m[1] * n[1]); return [p[0] - (m[0] + n[0]) / k * e, p[1] - (m[1] + n[1]) / k * e]; });
      let i0 = -1; top.forEach((p, i) => { const v = put(p, [1, 0, 0], h); if (!i) i0 = v; }); fan(i0, P.length);
      P.forEach((p, i) => { const j = (i + 1) % P.length, q = P[j], n = [0.626, E[i][0] * 0.78, E[i][1] * 0.78], a0 = put(p, n, -deep); put(q, n, -deep); put(top[j], n, h); put(top[i], n, h); fan(a0, 4); });
    };
    const some = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
    if (o.kind === 'gable_brick') { const b = BONDS.brickwork; for (let j = 0; y0 + j * b.c < y1; j++) for (let i = -Math.ceil(z1 / b.l) - 1, off = j % 2 ? b.l / 2 : 0; i * b.l + off < z1; i++) block(i * b.l + off + b.j / 2, (i + 1) * b.l + off - b.j / 2, y0 + j * b.c + b.j / 2, y0 + (j + 1) * b.c - b.j / 2, 0.0011 * (some(i, j) - 0.5)); }
    else { const n = Math.round(z1 / 0.06), w = 2 * z1 / n; for (let i = 0; i < n; i++) block(-z1 + i * w + 0.0035, -z1 + (i + 1) * w, y0, y1, 0); }
  }
  // A member is its cross-section swept along its length; each station's ring of vertices is moved every frame to show the bend.
  // Sheets and panels are cut to width: whatever is drawn on them keeps its size, starting from one edge. (A profile is drawn out: its map goes with it.)
  const trueLay = (kind: MemberKind, sz: number) => { const sk = KINDS[kind].skin, hz = MEMBERS[kind].section.box[3]; if (kind === 'wall_clad') { const n = BOARDS(sz) * 0.12; return (z: number) => (z / (hz * sz) + 1) / 2 * n - hz; } return sk.panel ? (z: number) => z + hz * sz - hz : (z: number) => z / sz; };
  const rawOf = (kind: MemberKind, sy: number, sz: number) => { if (GABLE.test(kind)) return (p: number[]) => p; const lay = trueLay(kind, sz); return (p: number[]) => [p[0] / sy, lay(p[1])]; };
  function buildMember(o: Member, every = quality === 'max' ? 1 : 2) {
    const style = lookOf(o.kind), form = every === 1 && !(o.kind === 'rebar' && sim.objects.filter((q) => q.kind === 'rebar').length > 12) ? FORMS[o.kind] : undefined, loops = [form?.outline ? form.outline(o.sec.outer as [number, number][], o.scale) : o.sec.outer, ...o.sec.holes], vf: number[] = [];
    const [sy, sz] = o.scale, raw = rawOf(o.kind, sy, sz);        // maps are laid on the profile as designed, then stretch with it; sheets carry theirs at its own scale
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], vk: number[] = [], bx: number[] = [], by: number[] = [], bz: number[] = [];
    const idx: number[][] = [[], [], [], [], []];
    const push = (k: number, y: number, z: number, nx: number, ny: number, nz: number, t: UV, x = 0, f = 0) => { vf.push(f); pos.push(o.xs[k] + x, y, z); nor.push(nx, ny, nz); uv.push(t[0], t[1]); vk.push(k); bx.push(x); by.push(y); bz.push(z); return pos.length / 3 - 1; };
    // Where it has snapped off, the end is as ragged as its material leaves it: the regular rings of points stop short of that, at `from` and `to`.
    const torn = o.ends.map((e) => (e ? raggedness(o, e) : null)), dx = o.L / NS, from = torn[0] ? Math.min(NS >> 1, Math.ceil(torn[0].most / dx + 0.2)) : 0, to = torn[1] ? NS - Math.min((NS >> 1) - 1, Math.ceil(torn[1].most / dx + 0.2)) : NS;
    // ---- parts with a shape of their own along their length: rings of points where it changes, joined to the two stations each lies between
    const X0 = o.uo + o.L / 2, Lw = o.fullL, r0 = hyp2(o.sec.outer[0][0], o.sec.outer[0][1]);
    const stand = (X: number, y: number, z: number, side = 0): [number, number] => { if (form?.out) { const l = hyp2(y, z) || 1, d = form.out(X, (Math.atan2(z, y) / (2 * Math.PI) + 1) % 1, Lw, r0, side); return [y + y / l * d, z + z / l * d]; } return form?.lift ? [y + form.lift(X, y, side), z] : [y, z]; };
    interface Ring { X: number; k: number; x: number; f: number; side: number }
    function ringsOf(): Ring[] {
      const a = X0 + o.xs[from], b = X0 + o.xs[to], at: [number, number][] = []; for (let k = from; k <= to; k++) at.push([X0 + o.xs[k], 0]); for (const X of form!.rings?.(Lw) ?? []) if (X > a + 1e-6 && X < b - 1e-6) at.push([X, 0]); for (const X of form!.steps?.(Lw) ?? []) if (X > a + 1e-6 && X < b - 1e-6) at.push([X, -1], [X, 1]);
      at.sort((p, q) => p[0] - q[0] || p[1] - q[1]); const jumps = at.filter((p) => p[1]); return at.filter(([X, s], i) => s || (!jumps.some((p) => Math.abs(p[0] - X) < 2e-4) && (!i || X - at[i - 1][0] > 2e-4))).map(([X, s]): [number, number] => [X, s || (X < 1e-5 ? 1 : X > Lw - 1e-5 ? -1 : 0)]).map(([X, side]) => { const t = (X - X0 - o.xs[0]) / dx, k = Math.min(NS - 1, Math.max(0, Math.floor(t + 1e-6))), f = Math.min(1, Math.max(0, t - k)); return f > 0.9999 ? { X, k: k + 1, x: 0, f: 0, side } : { X, k, x: f * dx, f, side }; });
    }
    function shaped(pts: number[][]) {
      const E = pts.length, base = pts.map(raw), runs = [0]; for (let j = 0; j < E; j++) { const a = base[j], b = base[(j + 1) % E]; runs.push(runs[j] + hyp2(b[0] - a[0], b[1] - a[1])); } const P = runs[E], rs = ringsOf(), h = 4e-4;
      if (form!.out) {                                       // round ones: one skin, its slopes taken from the shape itself
        const st = style.edge(base[0], base[1], P); let prev = -1; for (const q of rs) {
          let first = -1; for (let j = 0; j <= E; j++) {
            const p = pts[j % E], l = hyp2(p[0], p[1]) || 1, c = p[0] / l, s = p[1] / l, at = stand(q.X, p[0], p[1]), u = stand(q.X + h, p[0], p[1]), v = stand(q.X - h, p[0], p[1]), w1 = stand(q.X, p[0] - s * h, p[1] + c * h), w0 = stand(q.X, p[0] + s * h, p[1] - c * h);
            const R = hyp2(at[0], at[1]), sx = (hyp2(u[0], u[1]) - hyp2(v[0], v[1])) / (2 * h), sa = (hyp2(w1[0], w1[1]) - hyp2(w0[0], w0[1])) / (2 * h) * l / R, m = hyp3(1, sx, sa);
            const i = push(q.k, at[0], at[1], -sx / m, (c + s * sa) / m, (s - c * sa) / m, st.uv(base[j % E], runs[j], q.X), q.x, q.f); if (!j) first = i; else if (prev >= 0) idx[st.m].push(prev + j - 1, prev + j, first + j - 1, prev + j, first + j, first + j - 1);
          } prev = first;
        } return;
      }
      for (let j = 0; j < E; j++) {                          // flat ones: side by side, with a riser at every step
        const a = pts[j], b = pts[(j + 1) % E], ua = base[j], ub = base[(j + 1) % E], st = style.edge(ua, ub, P), dy = b[0] - a[0], dz = b[1] - a[1], l = hyp2(dy, dz), ny = dz / l, nz = -dy / l; let prev = -1, was: Ring | null = null;
        for (const q of rs) {
          const pa = stand(q.X, a[0], a[1], q.side), pb = stand(q.X, b[0], b[1], q.side), X1 = q.X + (q.side < 0 ? -h : h), sl = (stand(X1, a[0], a[1], q.side)[0] - pa[0]) / (X1 - q.X), up = ny > 0.7 ? sl : 0, m = hyp2(1, up);
          if (was && q.side > 0 && was.side < 0) { const oa = stand(was.X, a[0], a[1], -1), ob = stand(was.X, b[0], b[1], -1); if (Math.abs(oa[0] - pa[0]) + Math.abs(ob[0] - pb[0]) > 1e-5 && Math.abs(dz) > 1e-4) { const e = 0.004, i = push(q.k, oa[0], oa[1], 1, 0, 0, st.uv(ua, runs[j], q.X - e), q.x, q.f); push(q.k, ob[0], ob[1], 1, 0, 0, st.uv(ub, runs[j + 1], q.X - e), q.x, q.f); push(q.k, pa[0], pa[1], 1, 0, 0, st.uv(ua, runs[j], q.X + e), q.x, q.f); push(q.k, pb[0], pb[1], 1, 0, 0, st.uv(ub, runs[j + 1], q.X + e), q.x, q.f); idx[st.m].push(i, i + 1, i + 2, i + 1, i + 3, i + 2); } prev = -1; }
          const i = push(q.k, pa[0], pa[1], -up / m, ny / m, nz / m, st.uv(ua, runs[j], q.X), q.x, q.f); push(q.k, pb[0], pb[1], -up / m, ny / m, nz / m, st.uv(ub, runs[j + 1], q.X), q.x, q.f); if (prev >= 0) idx[st.m].push(prev, prev + 1, i, prev + 1, i + 1, i); prev = i; was = q;
        }
      }
    }
    // rings standing out from the outline: sockets, clips, hoops
    function banded(pts: number[][]) {
      const E = pts.length, en = pts.map((a, j) => { const b = pts[(j + 1) % E], dy = b[0] - a[0], dz = b[1] - a[1], l = hyp2(dy, dz) || 1; return [dz / l, -dy / l]; }), mit = pts.map((_, j) => { const p = en[(j + E - 1) % E], q = en[j], d = 1 + p[0] * q[0] + p[1] * q[1]; return d < 0.3 ? q : [(p[0] + q[0]) / d, (p[1] + q[1]) / d]; }), base = pts.map(raw);
      for (const bd of form!.bands!(Lw)) {
        const x0 = bd.at - X0; if (x0 + bd.shape[0][0] < o.xs[from] || x0 + bd.shape[bd.shape.length - 1][0] > o.xs[to]) continue; let run = 0;
        for (let j = 0; j < E; j++) {
          const a = pts[j], b = pts[(j + 1) % E], na = mit[j], nb = mit[(j + 1) % E], ua = base[j], ub = base[(j + 1) % E], len = hyp2(ub[0] - ua[0], ub[1] - ua[1]), st = style.edge(ua, ub, 1), smooth = (n: number[], e: number[]) => (n[0] * e[0] + n[1] * e[1] > 0.95 ? n : e);
          for (let s = 1; s < bd.shape.length; s++) {
            const [xa, da] = bd.shape[s - 1], [xb, db] = bd.shape[s], l = hyp2(xb - xa, db - da) || 1, nx = -(db - da) / l, nr = (xb - xa) / l, i0 = pos.length / 3; for (const [x, d] of [[xa, da], [xb, db]]) { const t = (x0 + x - o.xs[0]) / dx, k = Math.min(NS - 1, Math.max(0, Math.floor(t))), f = t - k, X = bd.at + x; for (const [p, n, u, r] of [[a, na, ua, run], [b, nb, ub, run + len]] as [number[], number[], number[], number][]) { const m = smooth(n, en[j]); push(k, p[0] + n[0] * d, p[1] + n[1] * d, nx, m[0] * nr, m[1] * nr, bd.trim ? [X * 4, r * 4] : st.uv(u, r, X), f * dx, f); } }
            idx[bd.trim ? 4 : st.m].push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
          } run += len;
        }
      }
    }
    if (form?.bands) banded(loops[0]);
    if (form?.bed && o.fullL > 1.2) for (const s of [-1, 1]) for (let i = 1; i < form.bed.length; i++) {
      const [z0, y0] = form.bed[i - 1], [z1, y1] = form.bed[i], l = hyp2(z1 - z0, y1 - y0), ny = (z1 - z0) / l, nz = s * (y0 - y1) / l, M = TEXTURES.mortar; let prev = -1;
      for (let k = from; k <= to; k += every) { const X = o.uo + o.xs[k] + o.L / 2, a = push(k, y0 * sy, s * z0 * sz, 0, ny, nz, [X / M.w, y0 / M.h]); push(k, y1 * sy, s * z1 * sz, 0, ny, nz, [X / M.w, y1 / M.h]); if (prev >= 0) idx[4].push(...(s > 0 ? [prev, prev + 1, a, prev + 1, a + 1, a] : [prev, a, prev + 1, prev + 1, a, a + 1])); prev = a; }
    }
    if (form?.bond) {                                        // brick by brick: up a panel, or along a wall
      const a = X0 + o.xs[from], b = X0 + o.xs[to], put = (X: number, y: number, z: number, n: number[], t: UV) => { const x = X - X0, s = (x - o.xs[0]) / dx, k = Math.min(NS - 1, Math.max(0, Math.floor(s))), f = s - k; push(k, y, z, n[0], n[1], n[2], t, f * dx, f); }, close = (m: number, i0: number) => idx[m].push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
      if (form.along) { const y0 = Math.min(...loops[0].map((p) => p[0])), z0 = Math.max(...loops[0].filter((p) => p[0] < y0 + 0.01).map((p) => p[1])), t = TEXTURES[form.bond]; laid(BONDS[form.bond], a, b, 0, form.along * sy, 'square', (c, n) => { const i0 = pos.length / 3; c.forEach(([u, v, h], i) => put(u, y0 + v, z0 + h, n[i], [v / sy / t.w, u / t.h])); close(0, i0); }); }
      else { const y0 = Math.max(...loops[0].map((p) => p[0])), hz = o.sec.box[3], st = style.edge(raw([y0, -hz]), raw([y0, hz]), 1); laid(BONDS[form.bond], 0, 2 * hz, a, b, 'square', (c, n) => { const i0 = pos.length / 3; c.forEach(([u, v, h], i) => put(v, y0 + h, u - hz, [n[i][1], n[i][2], n[i][0]], st.uv(raw([y0, u - hz]), 0, v))); close(st.m, i0); }); }
    }
    for (const pts of loops) {
      const E = pts.length, own = pts === loops[0] && !!(form?.out || form?.lift); if (own) shaped(pts);
      const en = pts.map((a, j) => { const b = pts[(j + 1) % E], dy = b[0] - a[0], dz = b[1] - a[1], l = hyp2(dy, dz); return [dz / l, -dy / l]; });   // outward normal of each edge
      // corners gentler than about 50 degrees are shaded as one rounded surface (fillets, eased arrises)
      const vn = pts.map((_, j) => { const p = en[(j + E - 1) % E], q = en[j]; if (p[0] * q[0] + p[1] * q[1] < 0.64) return null; const l = hyp2(p[0] + q[0], p[1] + q[1]); return [(p[0] + q[0]) / l, (p[1] + q[1]) / l]; });
      let run = 0, perimeter = 0;
      const base = pts.map(raw);
      for (let j = 0; j < E; j++) { const a = base[j], b = base[(j + 1) % E]; perimeter += hyp2(b[0] - a[0], b[1] - a[1]); }
      for (let j = 0; j < E; j++) {
        const a = pts[j], b = pts[(j + 1) % E], ua = base[j], ub = base[(j + 1) % E], len = hyp2(ub[0] - ua[0], ub[1] - ua[1]), st = style.edge(ua, ub, perimeter);
        const na = vn[j] ?? en[j], nb = vn[(j + 1) % E] ?? en[j];
        let prev = -1;
        if (!own) for (let k = from; k <= to; k += every) {
          const x = o.uo + o.xs[k] + o.L / 2;               // position along the original, unbroken member, so the grain carries across a break
          const ia = push(k, a[0], a[1], 0, na[0], na[1], st.uv(ua, run, x)); push(k, b[0], b[1], 0, nb[0], nb[1], st.uv(ub, run + len, x));
          if (prev >= 0) idx[st.m].push(prev, prev + 1, ia, prev + 1, ia + 1, ia);
          prev = ia;
        }
        // the last stretch up to a broken end, its edge following the break
        for (const side of [0, 1]) {
          const h = torn[side]; if (!h) continue; const l = hyp2(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.round(l / h.step)), k0 = side ? to : from, ke = side ? NS : 0; let p0 = -1, p1 = -1;
          for (let i = 0; i <= m; i++) {
            const t = i / m, y = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, r = raw([y, z]), ny = na[0] + (nb[0] - na[0]) * t, nz = na[1] + (nb[1] - na[1]) * t, off = h.at(y, z), s0 = own ? stand(X0 + o.xs[k0], y, z) : [y, z], q0 = push(k0, s0[0], s0[1], 0, ny, nz, st.uv(r, run + len * t, o.uo + o.xs[k0] + o.L / 2)), q1 = push(ke, y, z, 0, ny, nz, st.uv(r, run + len * t, o.uo + o.xs[ke] + o.L / 2 + off), off);
            if (i) { if (side) idx[st.m].push(p0, q0, p1, q0, q1, p1); else idx[st.m].push(p1, q1, p0, q1, q0, p0); } p0 = q0; p1 = q1;
          }
        }
        run += len;
      }
    }
    // a broken end: the section covered with a surface that follows the break, rings of points from its outline inwards (or just its outline, for thin walls)
    function brokenEnd(h: Ragged, k: number, nx: number) {
      const solid = loops.length === 1 && o.sec.A > 0.6 * 4 * o.sec.box[2] * o.sec.box[3], pts: [number, number][] = [], tri: number[] = [], rings: number[][] = [];
      for (const lp of loops) { const ring: number[] = []; lp.forEach((a, j) => { const b = lp[(j + 1) % lp.length], m = Math.max(1, Math.round(hyp2(b[0] - a[0], b[1] - a[1]) / h.step)); for (let i = 0; i < m; i++) { ring.push(pts.length); pts.push([a[0] + (b[0] - a[0]) * i / m, a[1] + (b[1] - a[1]) * i / m]); } }); rings.push(ring); }
      if (solid) {
        let cy = 0, cz = 0; for (const p of pts) { cy += p[0] / pts.length; cz += p[1] / pts.length; } const outer = pts.slice(), m = outer.length, far = Math.min(o.sec.box[2], o.sec.box[3]), depth = Math.max(1, Math.min(9, Math.round(far / h.step))); let prev = rings[0];
        for (let r = 1; r < depth; r++) {
          const f = 1 - r / depth, keep = Math.max(3, Math.round(m * (0.35 + 0.65 * f))), now: number[] = []; for (let i = 0; i < keep; i++) { const g = outer[Math.floor(i * m / keep)]; now.push(pts.length); pts.push([cy + (g[0] - cy) * f, cz + (g[1] - cz) * f]); }
          let i = 0, j = 0; const a = prev.length, b = now.length; while (i < a || j < b) { if (j >= b || (i < a && (i + 1) / a <= (j + 1) / b)) { tri.push(prev[i % a], prev[(i + 1) % a], now[j % b]); i++; } else { tri.push(prev[i % a], now[(j + 1) % b], now[j % b]); j++; } } prev = now;
        }
        const c = pts.length; pts.push([cy, cz]); for (let i = 0; i < prev.length; i++) tri.push(prev[i], prev[(i + 1) % prev.length], c);
      } else { const v = (r: number[]) => r.map((i) => new THREE.Vector2(pts[i][0], pts[i][1])), flat = rings.flat(); for (const t of THREE.ShapeUtils.triangulateShape(v(rings[0]), rings.slice(1).map(v))) tri.push(flat[t[0]], flat[t[1]], flat[t[2]]); }
      const off = pts.map((p) => h.at(p[0], p[1])), nn = pts.map(() => [0, 0, 0]), keep: number[] = [];
      for (let i = 0; i < tri.length; i += 3) {
        let [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]]; const s0 = (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]); if (Math.abs(s0) < 1e-13) continue; if ((s0 > 0) !== (nx > 0)) [b, c] = [c, b]; keep.push(a, b, c);
        const e = [off[b] - off[a], pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]], f = [off[c] - off[a], pts[c][0] - pts[a][0], pts[c][1] - pts[a][1]], g = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; for (const q of [a, b, c]) for (let d = 0; d < 3; d++) nn[q][d] += g[d];
      }
      const base = pos.length / 3; pts.forEach((p, i) => { const l = hyp3(nn[i][0], nn[i][1], nn[i][2]) || 1, r = raw(p); push(k, p[0], p[1], nn[i][0] / l, nn[i][1] / l, nn[i][2] / l, h.wood ? [(o.uo + o.xs[k] + o.L / 2 + off[i]) / h.map.w, (r[0] + r[1]) / h.map.h] : style.cap.uv(r), off[i]); }); for (const q of keep) idx[h.wood ? 0 : style.cap.m].push(base + q);
    }
    // the two cut ends
    const flat = loops.flat();
    const tris = THREE.ShapeUtils.triangulateShape(loops[0].map((p) => new THREE.Vector2(p[0], p[1])), loops.slice(1).map((h) => h.map((p) => new THREE.Vector2(p[0], p[1]))));
    for (const [k, nx] of [[0, -1], [NS, 1]]) {
      const h = torn[k ? 1 : 0]; if (h) { brokenEnd(h, k, nx); continue; }
      const base = pos.length / 3, inner = nx < 0 && faced(o.kind), deep = nx > 0 && every === 1 && faced(o.kind) ? (o.kind === 'gable_brick' ? BONDS.brickwork.d : 0.011) : 0, clt = size2('clt'), slot = inner ? 3 : style.cap.m;
      if (deep) gableFace(o, loops[0], deep, (p, n, h) => push(k, p[0], p[1], n[0], n[1], n[2], style.cap.uv(p), h), (i0, n) => { for (let i = 1; i + 1 < n; i++) idx[style.cap.m].push(i0, i0 + i, i0 + i + 1); });
      flat.forEach((p, i) => { const q = form && i < loops[0].length ? stand(X0 + o.xs[k], p[0], p[1], k ? -1 : 1) : p, r = raw(p); push(k, q[0], q[1], nx, 0, 0, inner ? [r[0] / clt.w, r[1] / clt.h + 0.5] : style.cap.uv(r), -deep); });
      for (const [a, b, c] of tris) {
        const s = (flat[b][0] - flat[a][0]) * (flat[c][1] - flat[a][1]) - (flat[b][1] - flat[a][1]) * (flat[c][0] - flat[a][0]);
        if ((s > 0) === (nx > 0)) idx[slot].push(base + a, base + b, base + c); else idx[slot].push(base + a, base + c, base + b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3));
    geo.setIndex(idx.flat());
    for (let m = 0, at = 0; m < idx.length; at += idx[m++].length) if (idx[m].length) geo.addGroup(at, idx[m].length, m);
    return { geo, vf: vf.some((f) => f > 0) ? Float32Array.from(vf) : undefined, vk: Uint8Array.from(vk), bx: Float32Array.from(bx), by: Float32Array.from(by), bz: Float32Array.from(bz), n0: Float32Array.from(nor) };
  }
  // Has a member bent, or has what it carries changed enough to be seen in its colours, since it was last drawn? A fiftieth of a millimetre does not show.
  function bentSince(o: Member, v: PartView): boolean {
    const n = NS + 1, f = v.bent ??= new Float32Array(8 * n).fill(9e9), from = viewMode === 'material' ? 5 : 0; let far = v.shown !== viewMode; v.shown = viewMode; const lists = [o.u, o.v, o.w, o.a, o.b];
    for (let l = 0; l < 5 && !far; l++) { const a = lists[l], tol = l < 3 ? 2e-5 : 1e-4; for (let k = 0; k < n; k++) if (Math.abs(a[k] - f[l * n + k]) > tol) { far = true; break; } }
    if (!from && !far) { const c = viewMode === 'util' ? [o.util] : [o.N, o.Mz, o.My]; for (let l = 0; l < c.length && !far; l++) { const a = c[l]; let top = 1e-9; for (let k = 0; k < n; k++) top = Math.max(top, Math.abs(a[k])); const tol = viewMode === 'util' ? 0.002 : 0.004 * top; for (let k = 0; k < n; k++) if (Math.abs(a[k] - f[(5 + l) * n + k]) > tol) { far = true; break; } } }
    if (!far) return false; lists.forEach((a, l) => f.set(a, l * n)); if (viewMode === 'util') f.set(o.util, 5 * n); else if (viewMode === 'tension') { f.set(o.N, 5 * n); f.set(o.Mz, 6 * n); f.set(o.My, 7 * n); } return true;
  }
  function updateMember(o: Member, v: PartView) {
    if (!bentSince(o, v)) return; shaken = 2;
    const geo = v.geo!, vk = v.vk!, vf = v.vf, step = o.L / NS, bx = v.bx!, by = v.by!, bz = v.bz!, pos = geo.attributes.position.array as Float32Array, col = geo.attributes.color.array as Float32Array;
    const ft = o.mat.strength, fc = o.mat.comp ?? ft, nor = geo.attributes.normal.array as Float32Array, n0 = v.n0!, turned = o.defl > 0.012 || v.turned; v.turned = o.defl > 0.012;
    // which way the member runs at each station: the turn that takes its own x axis there, as three columns
    for (let k = 0; k <= NS; k++) {
      const a = o.a[k], b = o.b[k], th = hyp2(a, b), c = Math.cos(th), s = th > 1e-5 ? Math.sin(th) / th : 1, e = th > 1e-3 ? (1 - c) / (th * th) : 0.5, r = 9 * k;
      rot[r] = c; rot[r + 1] = s * a; rot[r + 2] = s * b; rot[r + 3] = -s * a; rot[r + 4] = 1 - e * a * a; rot[r + 5] = -e * a * b; rot[r + 6] = -s * b; rot[r + 7] = -e * a * b; rot[r + 8] = 1 - e * b * b;
    }
    for (let i = 0, n = vk.length; i < n; i++) {
      const k = vk[i], r = 9 * k, x = bx[i], y = by[i], z = bz[i], j = 3 * i;
      pos[j] = o.xs[k] + o.u[k] + rot[r] * x + rot[r + 3] * y + rot[r + 6] * z; pos[j + 1] = o.v[k] + rot[r + 1] * x + rot[r + 4] * y + rot[r + 7] * z; pos[j + 2] = o.w[k] + rot[r + 2] * x + rot[r + 5] * y + rot[r + 8] * z;
      if (vf && vf[i] > 0) { const f = vf[i], q = k + 1, r = 9 * q, X = x - step, a = 1 - f; pos[j] = a * pos[j] + f * (o.xs[q] + o.u[q] + rot[r] * X + rot[r + 3] * y + rot[r + 6] * z); pos[j + 1] = a * pos[j + 1] + f * (o.v[q] + rot[r + 1] * X + rot[r + 4] * y + rot[r + 7] * z); pos[j + 2] = a * pos[j + 2] + f * (o.w[q] + rot[r + 2] * X + rot[r + 5] * y + rot[r + 8] * z); }
      if (turned) { const p = n0[j], q = n0[j + 1], t = n0[j + 2]; nor[j] = rot[r] * p + rot[r + 3] * q + rot[r + 6] * t; nor[j + 1] = rot[r + 1] * p + rot[r + 4] * q + rot[r + 7] * t; nor[j + 2] = rot[r + 2] * p + rot[r + 5] * q + rot[r + 8] * t; }
      if (viewMode === 'material') continue;
      if (viewMode === 'util') ramp(o.util[k]); else { const f = sim.fibreStress(o, k, by[i], bz[i]); diverge(f > 0 ? f / ft : f / fc); }
      col[i * 3] = tmpC.r; col[i * 3 + 1] = tmpC.g; col[i * 3 + 2] = tmpC.b;
    }
    geo.attributes.position.needsUpdate = true; if (turned) geo.attributes.normal.needsUpdate = true;
    if (viewMode !== 'material') geo.attributes.color.needsUpdate = true;
  }
  const rot = new Float32Array(9 * (NS + 1));

  // Pieces show up plain and get their full roughness in the next few frames, so that a whole wall coming down does not stop the clock.
  const rough: PartView[] = [];
  function refine() {
    const t0 = performance.now(); while (rough.length && performance.now() - t0 < 5) { const v = rough.shift()!, o = v.o as Chunk; if (views.get(o.id) !== v) continue; const old = v.slots!; v.slots = buildChunk(o, true); old.forEach((s) => s.pool.remove(s)); v.laid = false; v.shade = undefined; syncChunk(o, v); }
  }
  const NOTHING = new THREE.Mesh(), MX = new THREE.Matrix4(), PS = new THREE.Vector3(), QT = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), WHITE = new THREE.Color(1, 1, 1);
  function syncChunk(o: Chunk, v: PartView) {
    if (!v.laid || !o.cl.asleep || v.to) { lay(o, v); v.laid = o.cl.asleep && !v.to; }
    // its shade: how hard it is working when that is being shown, or how charred it is
    const mode = viewMode === 'util' ? `u${Math.round(o.maxUtil * 40)}` : viewMode === 'tension' ? `t${Math.round(o.maxUtil * 40)}` : o.fire && o.fire.char > 0.0004 ? `c${Math.round(Math.min(1, o.fire.char / 0.004) * 12)}` : '';
    if (mode === (v.shade ?? '')) return; v.shade = mode; const c = mode === '' ? WHITE : viewMode === 'util' ? ramp(o.maxUtil) : viewMode === 'tension' ? diverge(-o.maxUtil) : tmpC.setScalar(1 - 0.93 * Math.min(1, o.fire!.char / 0.004)); for (const s of v.slots!) s.pool.mesh.setColorAt(s.at, c);
  }
  const views = new Map<number, PartView>();
  // ---------- painting ----------
  // The surfaces of a part that can be given a finish of their own: both sides of a wall, or everything a model is made of.
  const called = (id: string) => { const w = id.replace(/_[a-z]$/, '').split('_'), s = (w.length === 2 && /^(grey|oat|sand|navy|green|mustard|white|blue|black|red|cream|rust|sky|wine|raw|dark|light|wet|smoked|frost|mill|yellow|orange|silver|brown|pale)$/.test(w[1]) ? w.reverse() : w).join(' ').replace(/^char\b/, 'dark').replace(/^dark$/, 'dark metal'); return s[0].toUpperCase() + s.slice(1); };
  const NAMES: Record<Stuff, string> = { wood: 'Wood', metal: 'Metal', masonry: 'Stone', tile: 'Clay', cloth: 'Fabric', plastic: 'Plastic', glass: 'Glass' };
  function surfacesOf(kind: PartKind): Surface[] {
    if (PIECES[kind] || LOOKS[kind]) { const l = kits.skins(kind).filter((s) => s.share > 0.004), many = new Map<Stuff, number>(); return l.map(({ id, stuff, share }) => { const n = (many.get(stuff) ?? 0) + 1; many.set(stuff, n); const one = l.filter((q) => q.stuff === stuff).length === 1; return { id, stuff, share, label: one ? NAMES[stuff] : called(id) }; }); }
    if (isSolidKind(kind)) { const sk = SOLIDS[kind].skin as { top: string; side?: string }; return [{ id: 'face', label: 'Surface', stuff: stuffOf((sk.side ?? sk.top).replace(/[!^]/g, '')), share: 1 }]; }
    const sk = KINDS[kind].skin; if (sk.glass) return [{ id: 'glass', label: 'Glass', stuff: 'glass', share: 1 }]; if (kind === 'plinth') return [{ id: 'face', label: 'Bricks', stuff: 'masonry', share: 0.8 }, { id: 'trim', label: 'Stone cap', stuff: 'masonry', share: 0.2 }];
    if (kind === 'gable') return [{ id: 'face', label: 'Render', stuff: 'masonry', share: 1 }]; if (faced(kind)) return [{ id: 'face', label: 'Outside', stuff: stuffOf(String(sk.cap)), share: 0.5 }, { id: 'back', label: 'Inside', stuff: 'wood', share: 0.5 }];
    return sk.panel?.back && sk.panel.back !== sk.face ? [{ id: 'face', label: kind === 'roof_panel' ? 'Top' : 'Outside', stuff: stuffOf(sk.face), share: 0.5 }, { id: 'back', label: kind === 'roof_panel' ? 'Underside' : 'Inside', stuff: stuffOf(sk.panel.back), share: 0.5 }] : [{ id: 'face', label: 'Surface', stuff: stuffOf(sk.face), share: 1 }];
  }
  function paintPart(o: Part, id: string, c: Coat | null) {
    const was = isChunk(o) ? o.from : o, all: Coats = { ...was.coats }; if (c) all[id] = c; else if (id === '*') for (const k of Object.keys(all)) delete all[k]; else delete all[id]; const ck = coatsKey(all) || undefined, now = ck ? all : undefined;
    if (isChunk(o)) { const f = { ...o.from, coats: now, ck }; for (const q of sim.objects) if (isChunk(q) && q.from === was) { q.from = f; const v = views.get(q.id); if (v) lose(v, q.id); } return; }
    o.coats = now; o.ck = ck; const v = views.get(o.id); if (v?.burnt) { v.burnt.forEach((m) => m.dispose()); v.burnt = undefined; }
  }
  // The shadow of a detailed model is thrown by its light version: the same outline for a tenth of the work, all in one go.
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: THREE.DoubleSide });
  // The sun shines through glass: the panes of a model leave no shadow.
  const noShade = new THREE.MeshBasicMaterial({ visible: false }), pane = (k: string) => /\|glass/.test(k);
  function sunThrough(m: THREE.Mesh, keys: string[]) {
    if (!keys.some(pane)) return; const clear = keys.map(pane); m.onBeforeShadow = (_r, _o, _c, _s, _g, d, group) => { d.colorWrite = d.depthWrite = !(group && clear[(group as unknown as { materialIndex: number }).materialIndex]); }; m.onAfterShadow = (_r, _o, _c, _s, _g, d) => { d.colorWrite = d.depthWrite = true; };
  }
  function casts(v: PartView, geo: THREE.BufferGeometry, own = false, keys: string[] = []) { if (v.caster?.geometry === geo) return; shaken = 2; if (!v.caster) { v.caster = new THREE.Mesh(geo, unseen); v.caster.castShadow = true; v.caster.renderOrder = -1; v.mesh.add(v.caster); } v.caster.geometry = geo; v.caster.material = keys.some(pane) ? keys.map((k) => (pane(k) ? noShade : unseen)) : unseen; v.caster.userData.own = own; v.mesh.castShadow = false; }
  let moved4 = 0, stormy = -1e9;                             // when something last went anywhere, by more than anybody could see; and when there was last a disaster, whose sky takes a while to clear
  let shaken = 2;                                            // for how many more frames the shadows are drawn afresh
  function lose(v: PartView, id: number) {
    shaken = 2; moved4 = performance.now();
    crowd.leave(v); if (v.slots) v.slots.forEach((s) => s.pool.remove(s)); else scene.remove(v.mesh); v.geo?.dispose(); if (!isMember(v.o) && !(isChunk(v.o) && !v.home)) v.stress.dispose(); if (v.home) { kits.drop(v.mesh.geometry, !!v.own); if (v.caster) kits.drop(v.caster.geometry, !!v.caster.userData.own); } v.burnt?.forEach((m) => m.dispose()); if (v.rig) kits.quit(v.rig); views.delete(id);
  }
  // a model has come in, or a better version of it: what was drawn without it is drawn again
  function arrived(name: string) { if (name.startsWith('crane_')) views.forEach((v, id) => { if (v.o.kind === 'raft') lose(v, id); }); views.forEach((v, id) => { if (v.home && isChunk(v.o) && v.o.from.kind === name) lose(v, id); }); }
  let viewMode: ViewMode = 'material', pinsOn = true;
  // The brush. What it is over is found on the picture itself, not on the simpler bodies of the physics: between two slats of a bench it is over whatever shows there.
  let brush: { coats: Partial<Record<Stuff, Coat | null>>; reach: Reach } | null = null, over: { o: Part; s: Surface } | null = null, press: { x: number; y: number } | null = null, looked = 0;
  let coated: { list: [Part, string][]; stuff: Stuff } | null = null, clicks = 0; const swatches = createSwatches(THREE, renderer, { scene, exposure: () => renderer.toneMappingExposure, material: (map, coat) => pbr(map, { coat: coat ?? undefined }), loading: () => pics.coming > 0 });
  const wearsNow = (o: Part) => (isChunk(o) ? o.from.coats : o.coats), mapFor = (kind: PartKind, id: string) => { if (PIECES[kind] || LOOKS[kind]) return mapOf(id); if (isSolidKind(kind)) { const sk = SOLIDS[kind].skin as { top: string; side?: string }, n = (sk.side ?? sk.top).replace(/[!^]/g, ''); return n[0] === '#' ? 'satin' : n; } if (GABLE.test(kind)) return id === 'back' ? 'clt' : String(KINDS[kind].skin.cap); const sk = KINDS[kind].skin, n = id === 'back' ? sk.panel?.back ?? sk.face : id === 'trim' ? 'precast' : sk.face; return n[0] === '#' ? 'satin' : n; };
  function surfaceAt(e: { clientX: number; clientY: number }): { o: Part; s: Surface } | null {
    const [from, dir] = screenRay(e), hit = sim.raycast(from, dir), all: THREE.Object3D[] = [], of = new Map<THREE.Object3D, Part>(); views.forEach((v) => { if (!v.slots && !v.o.car) { all.push(v.mesh); of.set(v.mesh, v.o); } });
    const q = rc.intersectObjects(all, false)[0], near = hit?.obj ? hyp3(hit.point[0] - from[0], hit.point[1] - from[1], hit.point[2] - from[2]) : Infinity;
    if (!q || (hit?.obj && isChunk(hit.obj) && views.get(hit.obj.id)?.slots && near < q.distance - 0.02)) { const o = hit?.obj; if (!o || !isChunk(o) || o.from.kit) return null; const s = surfacesOf(o.kind)[0]; return s ? { o, s } : null; }
    const o = of.get(q.object)!, list = surfacesOf(o.kind); let id = 'face';
    if (PIECES[o.kind] || LOOKS[o.kind]) { const runs = isChunk(o) ? null : kits.geometry(o.kind, (o as Block).dims, undefined, o.coats, o.ck)?.runs, at = 3 * (q.faceIndex ?? 0); id = runs?.find((r) => at >= r.start && at < r.start + r.count)?.fin ?? list[0]?.id ?? ''; }
    else if (isMember(o)) { const m = q.face?.materialIndex ?? 0; id = KINDS[o.kind].skin.glass ? 'glass' : m === 3 && list.some((x) => x.id === 'back') ? 'back' : m === 4 && list.some((x) => x.id === 'trim') ? 'trim' : 'face'; }
    const s = list.find((x) => x.id === id); return s ? { o, s } : null;
  }
  // which way the flat of a part faces, and how far out that is
  const flatOf = (o: Part): [Vec3, number] => { const h = o.half, k = h[0] <= h[1] && h[0] <= h[2] ? 0 : h[1] <= h[2] ? 1 : 2, n = qrot(o.wr, [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0]); return [n, n[0] * o.wp[0] + n[1] * o.wp[1] + n[2] * o.wp[2]]; };
  function reached(o: Part, s: Surface, reach: Reach): [Part, string][] {
    if (reach === 'piece' || isChunk(o)) return [[o, s.id]]; const same = (q: Part) => !isChunk(q) && (o.lot !== undefined ? q.lot === o.lot : q.lot === undefined);
    const map = mapFor(o.kind, s.id), kit = !!(PIECES[o.kind] || LOOKS[o.kind]), [n, d] = flatOf(o), level = (q: Part) => { if (q === o) return true; const [m, e] = flatOf(q), c = m[0] * n[0] + m[1] * n[1] + m[2] * n[2]; return Math.abs(c) > 0.995 && Math.abs(e * Math.sign(c) - d) < 0.04; };
    return sim.objects.filter((q) => q === o || (same(q) && (reach === 'all' || (level(q) && (!kit || q.kind === o.kind))))).flatMap((q) => surfacesOf(q.kind).filter((x) => (kit ? x.id === s.id : x.stuff === s.stuff && mapFor(q.kind, x.id) === map && !(PIECES[q.kind] || LOOKS[q.kind]))).map((x): [Part, string] => [q, x.id]));
  }
  function stroke(o: Part, s: Surface) {
    if (!brush) return; const c = brush.coats[s.stuff]; if (c === undefined) return; const list = reached(o, s, brush.reach), was = hist.take(); if (!list.length) return; for (const [q, id] of list) paintPart(q, id, c); hist.push(c ? 'Paint' : 'Take off the finish', was); coated = c ? { list, stuff: s.stuff } : null; clicks++;
  }
  function repaint(o: Part, coats?: Coats) { const was = isChunk(o) ? o.from : o; for (const k of Object.keys(was.coats ?? {})) if (!coats?.[k]) paintPart(o, k, null); for (const k of Object.keys(coats ?? {})) paintPart(o, k, coats![k]); }
  const aimOf = (a: typeof over): Aim | null => (a ? { part: a.o.label, surface: a.s.label, stuff: a.s.stuff, map: mapFor(a.o.kind, a.s.id), coat: wearsNow(a.o)?.[a.s.id] ?? null } : null);
  let selected: Part | null = null, hovered: Part | null = null;
  function makeView(o: Part): PartView { const v = makeView1(o); v.reach = hyp3(o.half[0], o.half[1], o.half[2]) + hyp3(o.off[0], o.off[1], o.off[2]) + 0.4; return v; }
  function makeView1(o: Part): PartView {
    let v: PartView;
    if (isMember(o)) {
      const m = buildMember(o);
      v = { o, reach: 0, ...m, stress: stressMat, mesh: new THREE.Mesh(m.geo, lookOf(o.kind, o.coats, o.ck).mats) };
      v.mesh.frustumCulled = false;
    } else if (isChunk(o) && o.from.kit) {
      // (at Max the light model of it is drawn until the full one has been cut beside the page)
      const first = kits.quality === 'max' ? kits.pieces(o, 'low') : null, soon = !!first?.own && kits.later(o, () => alive && views.get(o.id) === v, (g) => {
        const was = v.mesh.geometry; v.mesh.geometry = g.geo; v.own = true; v.mats = v.mesh.material = o.car || o.dent ? kits.livery(o.car ?? o.dent!, g.mats) : kits.materials(g.mats); v.burnt?.forEach((m) => m.dispose()); v.burnt = undefined; casts(v, was, true, first.mats); if (v.rig && v.caster) { v.caster.customDepthMaterial = kits.depth(v.rig); v.caster.frustumCulled = false; } v.calm = false; shaken = 2;
      }), g = soon ? first : kits.pieces(o), low = soon || !g || kits.quality !== 'max' ? null : first;
      v = { o, reach: 0, stress: new THREE.MeshStandardMaterial({ roughness: 0.62 }), mesh: new THREE.Mesh(g?.geo ?? new THREE.BoxGeometry(...o.dims).translate(...o.home), g ? (o.car || o.dent ? kits.livery(o.car ?? o.dent!, g.mats) : kits.materials(g.mats)) : [plainKit(false)]), home: o.home, own: g?.own ?? true }; v.mats = v.mesh.material as THREE.Material[]; if (low) casts(v, low.geo, low.own, low.mats); else if (g) sunThrough(v.mesh, g.mats);
    } else if (isChunk(o)) { const v2: PartView = { o, reach: 0, stress: stressMat, mesh: NOTHING, slots: buildChunk(o, false) }; if (!isHollow(o.from)) rough.push(v2); return v2; }
    else { const l = solidLook(o.kind, o.dims, false, false, o.coats, o.ck); v = { o, reach: 0, stress: new THREE.MeshStandardMaterial({ roughness: 0.62 }), mesh: new THREE.Mesh(l.geo, l.mats) }; }
    v.mesh.castShadow = !v.caster; v.mesh.receiveShadow = true; const rig = isMember(o) ? null : o.car ?? o.dent; if (rig) { kits.hire(rig); v.rig = rig; v.mesh.customDepthMaterial = kits.depth(rig); v.mesh.frustumCulled = false; if (v.caster) { v.caster.customDepthMaterial = kits.depth(rig); v.caster.frustumCulled = false; } }
    scene.add(v.mesh);
    return v;
  }
  // When a step of the physics takes several pictures (`slow`), every part is drawn on its way from where it was drawn last to where that step has brought it: `blend` says how far along.
  let slow = false, blend = 1;
  function poses(o: Part, v: PartView) {
    const n = v.now, w = o.wp, q = o.wr; if (!slow) { const t = n ?? (v.now = new Float64Array(7)); t[0] = w[0]; t[1] = w[1]; t[2] = w[2]; t[3] = q.x; t[4] = q.y; t[5] = q.z; t[6] = q.w; v.to = null; return; }
    if (!n) { const u = o.body.linvel(); v.now = new Float64Array([w[0] - u.x / 60, w[1] - u.y / 60, w[2] - u.z / 60, q.x, q.y, q.z, q.w]); }      // (a piece that has just come off began where its whole was)
    const a = v.was ??= new Float64Array(7), b = v.to ??= new Float64Array(7); a.set(v.now!); const k = a[3] * q.x + a[4] * q.y + a[5] * q.z + a[6] * q.w < 0 ? -1 : 1; b[0] = w[0]; b[1] = w[1]; b[2] = w[2]; b[3] = k * q.x; b[4] = k * q.y; b[5] = k * q.z; b[6] = k * q.w;
    let far = 0; for (let i = 0; i < 7; i++) far += Math.abs(a[i] - b[i]); if (far < 1e-5) v.to = null;
  }
  // puts what is drawn of a part where `now` says
  function lay(o: Part, v: PartView) {
    const n = v.now!; if (v.slots && !v.home) { MX.compose(PS.set(n[0], n[1], n[2]), QT.set(n[3], n[4], n[5], n[6]), ONE); for (const s of v.slots) s.pool.mesh.setMatrixAt(s.at, MX); return; }
    v.mesh.position.set(n[0], n[1], n[2]); v.mesh.quaternion.set(n[3], n[4], n[5], n[6]).normalize(); if (v.home) v.mesh.position.sub(PS.set(v.home[0], v.home[1], v.home[2]).applyQuaternion(v.mesh.quaternion));
    const t = rising?.from.get(o.id), k = t === undefined ? 1 : clamp((rising!.t - t) / DOWN, 0, 1); v.off = k <= 0; v.mesh.visible = !v.off && !v.twin && !v.sat; if (k < 1) v.mesh.position.y += LIFT * Math.pow(1 - k, 3);
  }
  function glideViews(by: number) {
    blend = Math.min(1, blend + by); views.forEach((v) => {
      const a = v.was, b = v.to, n = v.now; if (!a || !b || !n) return; let l = 0; for (let i = 0; i < 7; i++) n[i] = a[i] + (b[i] - a[i]) * blend; for (let i = 3; i < 7; i++) l += n[i] * n[i]; l = 1 / Math.sqrt(l || 1); for (let i = 3; i < 7; i++) n[i] *= l; lay(v.o, v);
    });
  }
  const warmer = createWarmer(THREE, renderer, scene, camera, () => lamps.lights), twins = createTwins(THREE, scene, (list) => warmer.warm(list, {})), alike: PartView[] = [], crowded: PartView[] = [], crowd = createCrowd(THREE, scene, (list) => warmer.warm(list, {}), camera);
  // ---------- from one level of detail to the other ----------
  // Everything is drawn from other models then, in other materials. All in one picture that is a second's standstill; so what is new is fetched and its shaders are made ahead, and the parts are exchanged a few
  // in every picture, each of them for the whole of its other self. `stale`: those that are still to be.
  let stale: Set<number> | null = null, swap: Generator<void, void, void> | null = null;
  function* swapping(): Generator<void, void, void> {
    const t0 = performance.now(), all = new THREE.Group(), had = new Set<string>(); let ok = false;
    const probe = function* (keep: boolean): Generator<void, void, void> {
      had.clear(); for (const o of [...sim.objects]) {
        if (isChunk(o) || !stale!.has(o.id)) continue; const key = `${o.kind}|${isMember(o) ? '' : o.dims.join()}|${o.ck ?? ''}`; if (had.has(key)) continue; had.add(key);
        if (isMember(o)) { const g = views.get(o.id)?.mesh.geometry; if (keep && g) all.add(new THREE.Mesh(g, lookOf(o.kind, o.coats, o.ck).mats)); } else { const l = solidLook(o.kind, o.dims, false, o.broken, o.coats, o.ck); if (l.kit?.q === 'max') kits.geometry(o.kind, o.dims, 'low'); if (keep) all.add(new THREE.Mesh(l.geo, l.mats)); } yield;
      }
    };
    yield* probe(false); while (kits.coming > 0 && performance.now() - t0 < 8000) yield; looks.clear(); yield* probe(true);
    void warmer.warm([all], {}).then(() => { ok = true; }); while (!ok && performance.now() - t0 < 12000) yield;
    for (const id of [...stale!]) { const v = views.get(id); if (v && stale!.has(id)) { stale!.delete(id); lose(v, id); const o = sim.objects.find((q) => q.id === id); if (o) views.set(id, makeView(o)); yield; } }
    stale = null; hardware.drop(); kits.shed(); crowd.trim();
  }
  const goOnSwapping = (ms: number) => { const until = performance.now() + ms; while (swap && performance.now() < until) { if (swap.next().done) swap = null; else if (kits.coming > 0 || warmer.busy) break; } };
  // Cutting what has broken off out of its model takes some milliseconds a piece, and a crash makes ten at once. They are cut as many in a picture as there is time for; what they came off is shown for as long
  // as the last of them is wanting: that is for two or three pictures.
  let wanting = 0;
  function cutMore() { const t = performance.now(); for (const o of sim.objects) if (isChunk(o) && !views.has(o.id)) { const v = makeView(o); views.set(o.id, v); poses(o, v); if (v.home) lay(o, v); else syncChunk(o, v); shaken = 2; if (--wanting <= 0 || performance.now() - t > 5) return; } wanting = 0; }
  const FAR = new Float64Array([0, -4000, 0, 0, 0, 0, 1]); let early4 = true;
  function syncViews() {
    const cutFrom = performance.now(), hurry = tick < 30 || !sim.hazard, CUT = leapt4 || held4 || (show && !tempo) ? 14 : slow ? 5 : 8; let cut = 0; wanting = 0;
    if (swap) goOnSwapping(sim.hazard ? 2.5 : 5);
    const seen = new Set<number>(); alike.length = crowded.length = 0; if (slow) blend = 0;
    for (const o of sim.objects) {
      let v = views.get(o.id);
      if (!v) { if (cut && !hurry && performance.now() - cutFrom > CUT && isChunk(o)) { wanting++; continue; } views.set(o.id, (v = makeView(o))); if (isChunk(o)) cut++; }
      if (v.early) { v.early = false; v.now = undefined; v.was = undefined; v.to = null; }      // (it was made before it was there, and kept out of sight)
      v.gone = undefined;
      poses(o, v);
      { const p = v.at ??= new Float64Array(7).fill(9e9), t = o.wp, q = o.wr; if (Math.abs(t[0] - p[0]) + Math.abs(t[1] - p[1]) + Math.abs(t[2] - p[2]) + Math.abs(q.x - p[3]) + Math.abs(q.y - p[4]) + Math.abs(q.z - p[5]) + Math.abs(q.w - p[6]) > 2e-4) { p[0] = t[0]; p[1] = t[1]; p[2] = t[2]; p[3] = q.x; p[4] = q.y; p[5] = q.z; p[6] = q.w; shaken = 2; moved4 = performance.now(); } }
      seen.add(o.id); if (isChunk(o) && !v.home) { syncChunk(o, v); continue; }
      lay(o, v);
      // What a part looks like only depends on a few things. While none of them has changed (and no model is still on its way, and it is not burning) the lookup is skipped; every 128th picture it is made again all the same.
      const sg = (v.sg ??= []), ob = o as { dims?: number[]; broken?: boolean }, d = ob.dims, old = stale !== null && stale.has(o.id), calm = (old || kits.coming === 0) && v.calm === true && !o.fire && (old || ((tick + o.id) & 127) !== 0) && sg[0] === o.ghost && sg[1] === ob.broken && sg[2] === o.coats && sg[3] === o.ck && sg[4] === viewMode && sg[5] === (d ? d[0] : 0) && sg[6] === (d ? d[1] : 0) && sg[7] === (d ? d[2] : 0) && sg[8] === o.kind;
      if (!calm) {
      if (old) stale!.delete(o.id);
      let mats: THREE.Material | THREE.Material[];
      if (isMember(o)) mats = lookOf(o.kind, o.coats, o.ck)[o.ghost ? 'ghost' : 'mats']; else if (isChunk(o)) mats = v.mats!;
      else {
        const l = solidLook(o.kind, o.dims, o.ghost, o.broken, o.coats, o.ck); mats = l.mats; if (v.mesh.geometry !== l.geo) { shaken = 2; v.mesh.geometry = l.geo; v.burnt?.forEach((m) => m.dispose()); v.burnt = undefined; }
        if (l.kit?.q === 'max') { const low = kits.geometry(o.kind, o.dims, 'low'); if (low) { casts(v, low.geo, false, low.mats); if (v.rig && v.caster) { v.caster.customDepthMaterial = kits.depth(v.rig); v.caster.frustumCulled = false; } } }
        else if (l.kit && !v.lets) { v.lets = true; sunThrough(v.mesh, l.kit.mats); }
        if (v.rig && l.kit) mats = kits.livery(v.rig, l.kit.mats);
      }
      if (v.rig) kits.turnOut(v.rig); v.mesh.material = viewMode !== 'material' && !o.ghost && !v.rig ? v.stress : mats;
      // in a fire: charred black, glowing where it is hot enough
      const fs = o.fire;
      if (fs && viewMode === 'material' && !o.ghost && (fs.char > 0.0004 || fs.T > 420)) {
        if (!v.burnt) { const base = v.mesh.material as THREE.Material | THREE.Material[]; v.burnt = (Array.isArray(base) ? base : [base]).map((m) => { const c = m.clone() as THREE.MeshStandardMaterial; c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.userData.base = c.color ? c.color.clone() : null; return c; }); v.burntOne = !Array.isArray(base); }
        // timber goes black as it chars, with a dull ember glow while it burns; bare metal glows from dull red (550 C) to orange (950 C)
        const black = Math.min(1, fs.char / 0.004), heat = Math.min(1, Math.max(0, (fs.T - 520) / 430)), glowing = fs.burning ? 0.1 + 0.14 * heat : fs.char > 0 ? 0.04 * heat : 0.9 * heat * heat;
        for (const m of v.burnt) { const b = m.userData.base as THREE.Color | null; if (b) m.color.copy(b).multiplyScalar(1 - 0.93 * black); if (m.emissive) { m.emissive.setRGB(1, 0.16 + 0.3 * heat, 0.02); m.emissiveIntensity = glowing * (stage!.on ? 0.8 / stage!.exposure : 1); } }
        v.mesh.material = v.burntOne ? v.burnt[0] : v.burnt;
      }
      sg[0] = o.ghost; sg[1] = ob.broken; sg[2] = o.coats; sg[3] = o.ck; sg[4] = viewMode; sg[5] = d ? d[0] : 0; sg[6] = d ? d[1] : 0; sg[7] = d ? d[2] : 0; sg[8] = o.kind; v.calm = kits.coming === 0 && !o.fire;
      }
      const cast = !o.ghost && !(isMember(o) && KINDS[o.kind].skin.glass), plain = viewMode === 'material' && !o.ghost && !o.fire && !v.rig && !v.burnt; if (v.cast !== cast) { v.cast = cast; shaken = 2; } if (v.seat && !(plain && cast)) crowd.leave(v); if (!v.seat) { if (v.caster) v.caster.castShadow = cast; else v.mesh.castShadow = cast; } if (plain && cast && (isMember(o) || isChunk(o))) crowded.push(v);
      if (!isMember(o) && !isChunk(o)) { if (viewMode === 'material' && !v.rig && !o.ghost && !v.burnt && Array.isArray(v.mesh.material)) (v.seat ? crowded : alike).push(v); else if (v.twin) { v.twin = false; v.mesh.visible = !v.off; } }
      if (isMember(o)) updateMember(o, v);
      else if (viewMode === 'util') ramp(o.maxUtil, v.stress.color);
      else if (viewMode === 'tension') diverge(-o.maxUtil, v.stress.color);      // a block is only ever squeezed
    }
    twins.sort(alike); for (const v of alike) if (!v.twin && !v.paired) crowded.push(v); crowd.sort(crowded, sim.hazard ? 2 : 5); for (const v of alike) v.mesh.visible = !v.off && !v.twin && !v.sat; for (const v of crowded) v.mesh.visible = !v.off && !v.twin && !v.sat;
    kits.tick(sim.time); refine(); pools.forEach((p) => { const want = viewMode === 'material' ? p.skin : stressShard; if (p.mesh.material !== want) p.mesh.material = want; });
    // (a disaster worked out ahead: what is about to break off is cut out of its model before it does, out of sight)
    if (show) { const t = performance.now(), lots = show.info.state !== 'playing', fresh: THREE.Object3D[] = []; let all = true; for (const o of show.coming(lots ? 4 : 2.5)) { let v = views.get(o.id); if (!v) { if (performance.now() - t > (lots ? 9 : 2)) { all = false; break; } v = makeView(o); views.set(o.id, v); v.now = new Float64Array(FAR); v.early = true; lay(o, v); if (!(v.slots && !v.home) && v.mesh !== NOTHING) fresh.push(v.mesh); shaken = 2; } else park(v); /* (one that has been seen already, from a later moment of the show, is out of sight until it is there again) */ seen.add(o.id); } early4 = all; if (fresh.length) void warmer.warm(fresh, {}); }
    // What is not there any more. While the pieces of something that has just come apart are still being cut out of its model, it stands in for them: for a few pictures, and only where it has only just gone
    // (never after the picture was taken to another moment). In a show a part may be back when the picture goes back: what is drawn of it is kept, out of sight.
    const mine = show, keep = mine !== null && views.size < 7000;
    views.forEach((v, id) => {
      if (seen.has(id)) return; if (v.early && keep && mine!.has(v.o)) return;
      if (wanting && !leapt4 && !v.early && Math.abs(tick - (v.gone ??= tick)) <= 4) { if (v.mesh !== NOTHING) v.mesh.visible = !v.off; return; }
      if (keep && mine!.has(v.o)) park(v); else lose(v, id);
      if (selected === v.o) selected = null; if (hovered === v.o) hovered = null;
    });
    leapt4 = false;
  }
  /** What is drawn of a part goes out of sight, and stays ready for when the part is there again. */
  function park(v: PartView) { if (v.early) return; crowd.leave(v); v.twin = false; v.early = true; v.now = new Float64Array(FAR); v.was = undefined; v.to = null; v.laid = false; v.gone = undefined; v.at = undefined; lay(v.o, v); shaken = 2; moved4 = performance.now(); }

  // selection outline and force arrows
  const frameBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.9 }));
  frameBox.visible = false; scene.add(frameBox);
  const MAXA = 200;
  const arrows = new THREE.InstancedMesh(new THREE.LatheGeometry([[0, 0], [0.011, 0], [0.011, 0.7], [0.034, 0.7], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y)), 14),
    new THREE.MeshBasicMaterial({ color: 0xb5179e, depthTest: false, transparent: true, opacity: 0.92 }), MAXA);
  arrows.renderOrder = 6; arrows.frustumCulled = false; arrows.visible = false; scene.add(arrows);
  const m4 = new THREE.Matrix4(), qa = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  // every fixing shows as a small stud where the two parts meet, coloured by how hard it is working
  const MAXL = 256;
  const studs = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.034, 1), new THREE.MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.95 }), MAXL);
  studs.renderOrder = 7; studs.frustumCulled = false; studs.count = 0; scene.add(studs);
  const IDLE = new THREE.Color('#2563eb');
  function updateStuds() {
    let n = 0;
    const sel = selected && sim.objects.includes(selected) ? selected : null;
    for (const l of sim.links) {
      if (n >= MAXL) break;
      if (viewMode === 'material' && (sim.hazard || ((!sel || (l.a !== sel && l.b !== sel)) && l.util < 0.5))) continue;      // with the real surfaces showing, only the selected part's fixings and any that are working hard
      const p = sim.linkPoint(l);
      studs.setMatrixAt(n, m4.makeTranslation(p[0], p[1], p[2]));
      studs.setColorAt(n++, l.util < 0.05 ? IDLE : ramp(l.util));
    }
    studs.count = n; studs.instanceMatrix.needsUpdate = true; if (studs.instanceColor) studs.instanceColor.needsUpdate = true;
  }
  const names = (list: string[]) => list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  function attach() {
    const o = selected; if (!o || !sim.objects.includes(o) || o.held) return;
    const was = hist.take(), made = sim.attach(o); if (made.length) hist.push(`Attach ${o.label.toLowerCase()}`, was);
    if (!made.length) { opts.onToast(sim.links.some((l) => l.a === o || l.b === o) ? `${o.label} is already fixed to everything it touches.` : `${o.label} is not touching anything. Set it against another part, or down on the platform, then attach it.`, 'ok'); return; }
    opts.onToast(`${o.label} fixed to ${names(made.map((l) => `${l.b ? l.b.label.toLowerCase() : 'the platform'} (${l.count} ${l.fixing.name})`))}. It will hold until the force through a fixing passes what it can take.`, 'ok');
  }
  function detach() {
    const o = selected; if (!o || !sim.objects.includes(o)) return;
    const was = hist.take(), n = sim.detach(o); if (n) hist.push(`Detach ${o.label.toLowerCase()}`, was);
    opts.onToast(n ? `${o.label} is loose again: ${n} ${n === 1 ? 'fixing' : 'fixings'} undone.` : `${o.label} is not fixed to anything.`, 'ok');
  }
  function updateArrows() {
    arrows.visible = viewMode !== 'material'; if (!arrows.visible) return;
    let n = 0;
    for (const c of sim.contacts) {
      if (n >= MAXA || c.F < 20 || c.f[1] < -1e-3) continue;      // draw the supporting half of each action-reaction pair
      const len = clamp(0.1 + 0.2 * Math.sqrt(c.F / 1000), 0.1, 1.3), th = 0.8 + len;
      va.set(c.f[0], c.f[1], c.f[2]).normalize(); qa.setFromUnitVectors(UP, va);
      vb.set(c.p[0], c.p[1], c.p[2]).addScaledVector(va, -len);
      arrows.setMatrixAt(n++, m4.compose(vb, qa, va.set(th, len, th)));
    }
    arrows.count = n; arrows.instanceMatrix.needsUpdate = true;
  }

  // ---------- camera controls and picking ----------
  const rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let gest: { shot: Shot; name: string; fresh: boolean; at: Vec3; spun: boolean } | null = null;      // what is being carried: how it all was before, and whether it is something new
  let dragging = false, off: [number, number] = [0, 0], lastAim: [number, number] | null = null, landing: Vec3 | null = null;
  function screenRay(e: { clientX: number; clientY: number }): [Vec3, Vec3] {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    rc.setFromCamera(ndc, camera);
    return [rc.ray.origin.toArray() as Vec3, rc.ray.direction.toArray() as Vec3];
  }
  // Where the cursor points in the scene.
  function aim(e: { clientX: number; clientY: number }) {
    const [o, d] = screenRay(e), held = sim.held;
    const hit = sim.raycast(o, d, held);
    let P: Vec3;
    if (hit) { P = [hit.point[0], hit.point[1], hit.point[2]]; if (hit.normal.y < 0.6) { P[0] -= hit.normal.x * 0.05; P[2] -= hit.normal.z * 0.05; } }
    else if (d[1] < -1e-3) { const t = -o[1] / d[1]; P = [o[0] + d[0] * t, 0, o[2] + d[2] * t]; }
    else return null;
    return { x: clamp(P[0], -PLATFORM.x / 2 - 2, PLATFORM.x / 2 + 2), y: P[1], z: clamp(P[2], -PLATFORM.z / 2 - 2, PLATFORM.z / 2 + 2) };      // anywhere on the slab, and a step past its edge
  }
  function steer(e: { clientX: number; clientY: number }) {
    const a = aim(e); if (!a || !sim.held) return;
    lastAim = [a.x + off[0], a.z + off[1]]; retarget();
  }
  // Hover the carried part above the exact spot where it will come to rest; the outline shows that spot.
  function retarget() {
    const o = sim.held; if (!o || !lastAim) return;
    const [cx, cz] = lastAim, rest = sim.restHeight(o, cx, cz), ry = rest ?? sim.worldHalfHeight(o);
    sim.moveHeld([cx, ry + 0.22, cz], ry);
    landing = rest == null ? null : [cx, ry, cz];
  }
  // The parts panel turns into a bin while a part is held over it. A part dragged out of the panel has to leave it first.
  let leftPanel = true;
  const paletteState = (drop: boolean) => { opts.palette()?.classList.toggle('is-drop', drop); };
  const overPalette = (e: { clientX: number; clientY: number }) => { const p = opts.palette(); if (!p) return false; const r = p.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
  // Turn a part. A carried part turns in the hand; a resting part is lifted, turned and set back down.
  function turn(mode: 'yaw' | 'roll' | 'pitch', deg: number) {
    const o = dragging ? sim.held : selected; if (!o || !sim.objects.includes(o)) return;
    const ang = deg * Math.PI / 180;
    if (dragging) { sim.rotateHeld(mode, ang); if (gest) gest.spun = true; retarget(); return; }
    const was = hist.take(), t = o.body.translation(); goOn();
    sim.grab(o); sim.rotateHeld(mode, ang); lastAim = [t.x, t.z]; retarget(); sim.release(); hist.push(`Turn ${o.label.toLowerCase()}`, was, `turn${o.id}`);
  }
  function removePart(o: Part | null) {
    if (!o) return;
    const was = gest && dragging && o === sim.held ? gest : null, shot = was?.shot ?? hist.take(); if (o === sim.held && dragging) { dragging = false; controls.enabled = true; paletteState(false); gest = null; }
    sim.remove(o); if (selected === o) selected = null; if (!was?.fresh) hist.push(`Remove ${o.label.toLowerCase()}`, shot);
  }
  // What is being carried goes back to where it was; something new goes back into the panel.
  function cancel(): boolean {
    if (pending) { pending = null; controls.enabled = true; } if (!dragging || !gest) return false; const g = gest; gest = null; dragging = false; controls.enabled = true; canvas.style.cursor = ''; paletteState(false); hist.back(g.shot); return true;
  }
  // The selected part a little to the side, as one sees it: on, and along whichever way of the slab is nearest to that.
  const movable = () => picked && !!selected && sim.objects.includes(selected) && !dragging && !rig.walking && !sim.hazard; let nudged: { o: Part; at: [number, number]; t: number } | null = null;
  function nudge(right: number, away: number, by: number) {
    const o = selected; if (!o || !sim.objects.includes(o) || dragging || rig.walking || (o.held && nudged?.o !== o)) return false; const e = camera.matrixWorld.elements, x = e[0] * right - e[8] * away, z = e[2] * right - e[10] * away, now = performance.now(), was = hist.take(); goOn();
    const from: [number, number] = nudged?.o === o && now - nudged.t < 700 ? nudged.at : [o.wp[0], o.wp[2]], to: [number, number] = Math.abs(x) > Math.abs(z) ? [from[0] + Math.sign(x) * by, from[1]] : [from[0], from[1] + Math.sign(z) * by];
    sim.grab(o); lastAim = [...to]; retarget(); sim.release(); nudged = { o, at: to, t: now }; hist.push(`Move ${o.label.toLowerCase()}`, was, `nudge${o.id}`); return true;
  }
  // The same thing once more, beside the first: one part by itself, or a structure with all its fixings and what came with it, where there is room for it.
  const plainOnly = (o: Part) => !isChunk(o) && !o.held && o.kind !== 'raft';
  const asPlaced = (l: SavedPart[]) => l.map((p) => ({ ...p, scale: isSolidKind(p.kind as PartKind) ? p.scale : [1, p.scale[0], p.scale[1]] })) as unknown as Placed[];      // (plot.ts reads lists as the architect writes them)
  // all that stands and falls with it: what it was put up with, furniture and all, or what it is fixed to
  const crowdOf = (o: Part) => (o.lot !== undefined ? sim.objects.filter((q) => q.lot === o.lot) : sim.groupOf(o)).filter(plainOnly);
  function duplicate(all = false) {
    const o = selected; if (!o || !sim.objects.includes(o) || dragging || o.held) { opts.onToast('Click a part first, then copy it.', 'ok'); return; } if (!plainOnly(o)) { opts.onToast('That is a broken piece. Only whole parts can be copied.', 'warn'); return; } if (sim.hazard) { opts.onToast('Wait until the disaster is over, or stop it first.', 'ok'); return; }
    const was = hist.take(); goOn();
    if (!all) {
      const g = groundOf(o), e = camera.matrixWorld.elements, along = Math.abs(e[0]) >= Math.abs(e[2]), d = along ? g[1] - g[0] + 0.12 : g[3] - g[2] + 0.12, taken = sim.objects.map(groundOf);
      let to: [number, number] = along ? [o.wp[0] + Math.sign(e[0]) * d, o.wp[2]] : [o.wp[0], o.wp[2] + Math.sign(e[2]) * d]; const w = [(g[1] - g[0]) / 2, (g[3] - g[2]) / 2], off = [(g[0] + g[1]) / 2 - o.wp[0], (g[2] + g[3]) / 2 - o.wp[2]];
      // right beside it, unless something stands there: a part of a building goes to the nearest free piece of ground outside
      if (taken.some((t) => Math.min(t[1], to[0] + off[0] + w[0]) - Math.max(t[0], to[0] + off[0] - w[0]) > 0.02 && Math.min(t[3], to[1] + off[1] + w[1]) - Math.max(t[2], to[1] + off[1] - w[1]) > 0.02)) { const r = Math.max(w[0], w[1]), s = findSpot({ x0: -r, x1: r, z0: -r, z1: r, y1: 1 }, taken, SLAB, [camera.position.x, camera.position.z], to, 0.2); if (s) to = [s.x - off[0], s.z - off[1]]; }
      const c = putBack(sim, { ...saveOne(sim, o), lot: undefined }); sim.grab(c); lastAim = to; retarget(); sim.release(); selected = c; hovered = null; picked = true; hist.push(`Copy ${o.label.toLowerCase()}`, was); return;
    }
    const set = crowdOf(o), index = new Map(set.map((q, i) => [q, i])), full = saveScene(sim), parts = set.map((q) => saveOne(sim, q)), links = full.state.links.map((l) => ({ l, a: index.get(sim.objects[l.a]), b: l.b < 0 ? -1 : index.get(sim.objects[l.b]) })).filter((x) => x.a !== undefined && x.b !== undefined);
    const plan = planOf(asPlaced(parts)), taken = sim.objects.map(groundOf), eye: [number, number] = [camera.position.x, camera.position.z], mid = middle(set), spot = findSpot(plan, taken, SLAB, eye, mid) ?? findSpot(plan, taken, [SLAB[0] + 0.6, SLAB[1] + 0.6], eye, mid, 0.25); if (!spot) { opts.onToast('There is no room for another one of these on the slab.', 'warn'); return; }
    const cx = (plan.x0 + plan.x1) / 2, cz = (plan.z0 + plan.z1) / 2, cs = Math.round(Math.cos(spot.q * Math.PI / 2)), sn = Math.round(Math.sin(spot.q * Math.PI / 2)), spin = (v: Vec3): Vec3 => [cs * v[0] + sn * v[2], v[1], cs * v[2] - sn * v[0]], shift = (v: Vec3): Vec3 => { const q = spin([v[0] - cx, v[1], v[2] - cz]); return [q[0] + spot.x, q[1], q[2] + spot.z]; };
    const put = setDown(asPlaced(parts), plan, spot, 0); lots++; const made = parts.map((q, i) => putBack(sim, { ...q, pos: put[i].pos, quat: put[i].quat, lot: lots })); for (const x of links) { const l: SavedLink = { ...x.l, at: shift(x.l.at), n: spin(x.l.n), t: spin(x.l.t) }; tieBack(sim, l, made[x.a!], x.b! < 0 ? null : made[x.b!]); }
    shaken = 3; selected = made[index.get(o)!]; hovered = null; picked = true; if (sim.frozen) sim.setFrozen(true); hist.push('Copy the structure', was); measure(); raise(made); glideTo(made);
  }
  function spawn(kind: PartKind, e: { clientX: number; clientY: number; pointerId: number; target: EventTarget | null }, size: Custom = {}) {
    const was = hist.take(), a = aim(e) || { x: 0, y: 0, z: 0 }, sc = size.scale ?? [1, 1, 1]; goOn();
    const o = isSolidKind(kind) ? sim.addBlock([a.x, a.y + SOLIDS[kind].dims[1] * sc[1] / 2 + 0.3, a.z], undefined, kind, sc)
      : sim.addMember(kind, [a.x, a.y + 0.5, a.z], undefined, size.L ?? KINDS[kind].L, null, 0, [sc[1], sc[2]]);
    gest = { shot: was, name: `Add ${o.label.toLowerCase()}`, fresh: true, at: [...o.wp], spun: false }; sim.grab(o); selected = o; picked = true; dragging = true; off = [0, 0]; controls.enabled = false; leftPanel = false;
    if (e.target instanceof Element) { try { e.target.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } }
    steer(e);
  }

  const onWheel = (e: WheelEvent & { again?: boolean }) => {
    if (dragging) { e.preventDefault(); e.stopImmediatePropagation(); turn('yaw', e.deltaY > 0 ? -15 : 15); return; }
    // With Shift the wheel goes three times as far. (Many browsers turn a wheel with Shift into a sideways one: that is passed on as an ordinary turn of the wheel.)
    controls.zoomSpeed = e.shiftKey ? 3.2 : 1;
    if (e.shiftKey && !e.deltaY && e.deltaX && !e.again) { e.preventDefault(); e.stopImmediatePropagation(); const w: WheelEvent & { again?: boolean } = new WheelEvent('wheel', { deltaY: e.deltaX, deltaMode: e.deltaMode, clientX: e.clientX, clientY: e.clientY, shiftKey: true, bubbles: true, cancelable: true }); w.again = true; canvas.dispatchEvent(w); }
  };
  // Out in the open a drag can draw in the ground (sand, snow, gravel, grass, water) instead of turning the view: with the hand switched on, or with Shift held down.
  let touching = false, onGround = false;
  // While a disaster worked out ahead is shown the parts are only moved about like puppets, with nothing behind them for a ray to hit: the part under the pointer is found from
  // the boxes they are drawn in. A click picks it (to watch it: nothing can be moved then), and a drag turns the view as anywhere else.
  const pq = new THREE.Quaternion(), po = new THREE.Vector3(), pd = new THREE.Vector3(), pc = new THREE.Vector3();
  function pickShown(o: Vec3, d: Vec3): Part | null {
    let best: Part | null = null, near = 200; pickNear = 0;
    for (const q of sim.objects) {
      if (q.held || q.ghost) continue; pq.set(q.wr.x, q.wr.y, q.wr.z, q.wr.w); pc.set(q.off[0], q.off[1], q.off[2]).applyQuaternion(pq); pq.invert();
      po.set(o[0] - q.wp[0] - pc.x, o[1] - q.wp[1] - pc.y, o[2] - q.wp[2] - pc.z).applyQuaternion(pq); pd.set(d[0], d[1], d[2]).applyQuaternion(pq);
      let t0 = 0, t1 = near, hit = true;
      for (let k = 0; k < 3; k++) { const a = po.getComponent(k), b = pd.getComponent(k), h = Math.max(q.half[k], 0.012); if (Math.abs(b) < 1e-9) { if (Math.abs(a) > h) { hit = false; break; } continue; } let u = (-h - a) / b, v = (h - a) / b; if (u > v) { const w = u; u = v; v = w; } if (u > t0) t0 = u; if (v < t1) t1 = v; if (t0 > t1) { hit = false; break; } }
      if (hit && t0 < near) { near = t0; best = q; }
    }
    pickNear = near; return best;
  }
  let pressShown: { x: number; y: number } | null = null, pickNear = 0;
  const onDown = (e: PointerEvent) => {
    if (onGround) { onGround = false; controls.enabled = true; return; }      // (a second finger: back to looking round)
    if (e.button !== 0) return; if (stage?.on && (touching || e.shiftKey) && !brush) { onGround = true; controls.enabled = false; try { canvas.setPointerCapture(e.pointerId); } catch { /* it has gone again */ } return; } if (brush) { press = { x: e.clientX, y: e.clientY }; return; } if (rig.walking) return;      // (on foot a drag looks round, whatever is in the way; with the brush out a drag still turns the view: only a click paints)
    if (shot.on) { pressShot = { x: e.clientX, y: e.clientY }; return; }
    if (show) { pressShown = { x: e.clientX, y: e.clientY }; return; }
    const [o, d] = screenRay(e), hit = sim.raycast(o, d);
    if (!hit || !hit.obj || hit.obj.held) return;
    e.stopImmediatePropagation();
    // A press selects. The part is only picked up once the pointer has moved: a click on a wall of a house must not lift the house.
    selected = hit.obj; picked = true; controls.enabled = false;
    const t = hit.obj.body.translation(), a = aim(e);
    pending = { obj: hit.obj, point: hit.point, x: e.clientX, y: e.clientY, off: a ? [t.x - a.x, t.z - a.z] : [0, 0] };
    canvas.setPointerCapture(e.pointerId);
  };
  let pending: { obj: Part; point: Vec3; x: number; y: number; off: [number, number] } | null = null;
  const tap = { at: 0, x: 0, y: 0, down: 0, dx: 0, dy: 0, twice: 0 };
  const onTwice = (e: MouseEvent) => { if (brush || rig.walking || (touching && stage?.on) || performance.now() - tap.twice < 600) return; tap.twice = performance.now(); const [o, d] = screenRay(e), hit = show ? { obj: pickShown(o, d) } : sim.raycast(o, d); if (hit?.obj) { selected = hit.obj; picked = true; lookAt('part'); } else lookAt('all'); };
  canvas.addEventListener('dblclick', onTwice);
  // (not every phone says so when a finger taps twice)
  const onTap = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return; const now = performance.now(); if (e.type === 'pointerdown') { tap.down = e.isPrimary ? now : 0; tap.dx = e.clientX; tap.dy = e.clientY; return; }
    if (now - tap.down > 260 || hyp2(e.clientX - tap.dx, e.clientY - tap.dy) > 12) { tap.at = 0; return; } if (now - tap.at < 340 && hyp2(e.clientX - tap.x, e.clientY - tap.y) < 32) { tap.at = 0; onTwice(e); } else { tap.at = now; tap.x = e.clientX; tap.y = e.clientY; }
  };
  canvas.addEventListener('pointerdown', onTap); canvas.addEventListener('pointerup', onTap);
  // these two must be registered before OrbitControls adds its own listeners, so a grab never also orbits the camera
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onDown);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(-4.8, 0.4, -0.4); controls.enableDamping = !window.matchMedia('(prefers-reduced-motion: reduce)').matches; controls.dampingFactor = 0.08;
  controls.minDistance = 1.2; controls.maxDistance = 40; controls.zoomToCursor = true;      // (the wheel goes towards what the pointer is on)
  // on foot, doors open by themselves
  const DOORS = /^(door|slider|inner_door|gate|garage)$/, ajar = () => new Set(sim.objects.filter((o) => DOORS.test(o.kind)));
  const rig = createRig(THREE, camera, controls, canvas, { floor: (x, z) => (stage?.place ? stage.place.land.height(x, z) : 0) + sim.groundAt()[1], near: () => (stage?.place ? 0.35 : 0.12), bound: () => (stage?.on ? 200 : 60), button: () => (touching && stage?.on ? 2 : 0), calm: !controls.enableDamping, mine: () => movable(),
    under: (x, y, z) => { const h = sim.raycast([x, y, z], [0, -1, 0], ajar()); return h && h.normal.y > 0.3 ? h.point[1] : null; }, wall: (x, y, z, dx, dz, far) => { const h = sim.raycast([x, y, z], [dx, 0, dz], ajar()); return h && h.obj ? hyp2(h.point[0] - x, h.point[2] - z) : far + 9; } }); rig.update(0);
  let steering = false; controls.addEventListener('start', () => { steering = true; }); controls.addEventListener('end', () => { steering = false; });

  const onMove = (e: PointerEvent) => {
    if (onGround) return;
    if (pending && hyp2(e.clientX - pending.x, e.clientY - pending.y) > 5) {
      const p = pending; pending = null;
      if (sim.objects.includes(p.obj) && !p.obj.held) {
        // (with Alt held down the part stays where it is and one takes away another one like it)
        const was = hist.take(); let o = p.obj; const twin = e.altKey && plainOnly(o); goOn(); if (twin) { o = putBack(sim, { ...saveOne(sim, o), lot: undefined }); selected = o; } gest = { shot: was, name: `${twin ? 'Copy' : 'Move'} ${o.label.toLowerCase()}`, fresh: twin, at: [...o.wp], spun: false };
        sim.grab(o, p.point); dragging = true; leftPanel = true; off = p.off; canvas.style.cursor = 'grabbing'; }
      else controls.enabled = true;
    }
    if (pending) return;
    if (dragging) { steer(e); const over = overPalette(e); if (!over) leftPanel = true; paletteState(over && leftPanel); return; }
    if (e.target !== canvas) { hovered = null; if (brush && over) { over = null; opts.onAim?.(null); } return; }
    if (brush) {
      canvas.style.cursor = BRUSH; if (e.buttons || performance.now() - looked < 60) return; looked = performance.now(); const a = surfaceAt(e); hovered = a?.o ?? null; if (a?.o !== over?.o || a?.s.id !== over?.s.id) { over = a; opts.onAim?.(aimOf(a)); } return;
    }
    const [o, d] = screenRay(e), hit = sim.raycast(o, d);
    hovered = hit && !(touching && stage?.on) && !rig.walking ? hit.obj : null; canvas.style.cursor = hovered ? 'grab' : touching && stage?.on ? 'crosshair' : '';
  };
  const endDrag = (e: PointerEvent | null) => {
    if (onGround) { onGround = false; controls.enabled = true; hand.down = false; if (!e || e.pointerType === 'touch') hand.on = false; return; }
    if (pending) { pending = null; controls.enabled = true; }
    if (!dragging) return;
    dragging = false; controls.enabled = true; canvas.style.cursor = ''; paletteState(false);
    const h = sim.held, g = gest, bin = !!h && !!e && overPalette(e); gest = null; if (h && bin) sim.remove(h); else sim.release(); if (!g) return;
    if (bin) { if (!g.fresh) hist.push(g.name.replace(/^Move/, 'Remove'), g.shot); } else if (g.fresh || g.spun || (h && lastAim && hyp2(lastAim[0] - g.at[0], lastAim[1] - g.at[2]) > 0.02)) hist.push(g.name, g.shot);
  };
  const onUp = (e: PointerEvent) => { if (pressShot) { const p = pressShot; pressShot = null; if (shot.on && e.target === canvas && hyp2(e.clientX - p.x, e.clientY - p.y) < 6) focusAt(e); else unveil(); return; } if (pressShown) { const p = pressShown; pressShown = null; if (show && e.target === canvas && hyp2(e.clientX - p.x, e.clientY - p.y) < 6) { const [o, d] = screenRay(e), got = pickShown(o, d); if (got) { selected = got; picked = true; tick = 0; } } return; } if (brush && press) { const p = press; press = null; if (e.target === canvas && hyp2(e.clientX - p.x, e.clientY - p.y) < 6) { const a = surfaceAt(e); if (a) { stroke(a.o, a.s); over = a; opts.onAim?.({ ...aimOf(a)!, painted: clicks }); } } return; } endDrag(e); }, onCancel = () => { press = null; endDrag(null); };
  const BRUSH = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><path d="M4 24c4 0 7-1 8-4 .8-2.4-1.800-4.600-4-3.600C5.500 17.500 6 21 4 24z" fill="#2f6fed" stroke="#fff" stroke-width="1.400"/><path d="M10.500 16.500 21.500 4.500a2.200 2.200 0 0 1 3.200 3L13 18.800z" fill="#20242a" stroke="#fff" stroke-width="1.400"/></svg>')}") 4 24, crosshair`;
  const onKey = (e: KeyboardEvent) => {
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || e.altKey || show) return; const k = e.key.toLowerCase();      // (while a disaster worked out ahead is shown nothing in the scene can be changed)
    if (k.startsWith('arrow')) { if (e.shiftKey && movable() && nudge(k === 'arrowright' ? 1 : k === 'arrowleft' ? -1 : 0, k === 'arrowup' ? 1 : k === 'arrowdown' ? -1 : 0, e.ctrlKey || e.metaKey ? 0.5 : 0.05)) e.preventDefault(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (k.length === 1) { typed = (typed + k).slice(-5); if (typed === 'apple') { typed = ''; toMeadow(); } }
    if (k === 'l') { attach(); return; }
    if (k === 'u') { detach(); return; }
    const rot = ({ q: ['yaw', 15], e: ['yaw', -15], r: ['yaw', 90], f: ['roll', 90], t: ['pitch', 90] } as const)[k as 'q' | 'e' | 'r' | 'f' | 't'];
    if (rot) turn(rot[0], rot[1]);
    else if (k === 'delete' || k === 'backspace') { const o = (dragging && sim.held) || selected || hovered; if (o) { removePart(o); e.preventDefault(); } }
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey);

  // ---------- starter scene ----------
  const yaw = (a: number): Quat => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
  let hazard: HazardRun | null = null;               // the disaster being simulated (see further down)
  let picked = false;                                // has the user chosen a part themselves since the scene was set up?
  const DUSTY: Record<string, number> = { concrete: 1, brick: 1, clay: 0.85, plaster: 1, sandstone: 1, granite: 0.7, wood: 0.4, board: 0.45, foam: 0.12, glass: 0.08, dice: 0.08, plastic: 0.04, metal: 0.03 };       // how much of a cloud it makes when it breaks
  const hueOf = (m: unknown): 0 | 1 | 2 => { const k = matKey.get(m) ?? ''; return /brick|clay/.test(k) && !/clt/.test(k) ? 1 : /conc|rc|precast|stone|granite|gyps|stud|fibre|plaster/.test(k) ? 0 : 2; };
  const effects = createEffects(THREE, { scene, camera, sun, hemi, base: () => themeBg, target: () => controls.target, floorY: -PLATFORM.thick, floor: floorMat, renderer, post: picture, maps: '/textures/lab', drops: 9000, hueOf, dusty: (m) => DUSTY[bitOf(matKey.get(m) ?? '')] ?? 0.05,
    flashed: () => listener.flash(), open: () => !!stage?.on, eye: () => { if (!stage?.on) return { scale: 1, lab: 1, dark: 0 }; const e = stage.exposure; return { scale: Math.min(1, 1.6 / e), lab: 0.8 / e, dark: Math.min(1, Math.max(0, Math.log2(e / 2.6) / 3.2)), dust: stage.dust }; }, lamps: () => (stage?.on ? stage.light : { sun: 3, hemi: 0.3, env: labEnv }), mood: (m, left, sky, far, flash, air, run) => { if (!stage?.on) return false; const x = picture.unprint(sky); stage.mood(m, left, [x[0], x[1], x[2]], far, flash, effects.dome.visible, air ? air([controls.target.x, 3, controls.target.z]) : null, run && !run.done ? run.vortex ?? null : null); return true; } });
  // a disaster that is over, or is broken off, takes away what it brought along
  let aheadForce: boolean | null = null, craned4 = false, show: Replay | null = null, showNews = false, jumped4 = false, aheadOn = true, preload4 = 30, smart4 = true, lastRun: Launch | null = null, ending4 = false;
  // (a show that is gone back and on in) passT: the moment of it up to which what broke has left its crumbs; held4: the line of time is being held, and it stands still for as long; turn4: how far the picture has just been taken, s; mend4: what hangs in the air is to be put right for the moment it is at now (2: fully); leapt4: it has just been taken there, and nothing of where it was is to be seen any more
  let passT = 0, held4 = false, turn4 = 0, mend4 = 0, leapt4 = false;      // a disaster worked out ahead of the picture (replay.ts)
  function dismiss() { if (show) { show.close(); show = null; ending4 = false; opts.onShow?.(null); } if (!hazard) return; if (sim.hazard) { hazard.stop(); sim.hazard = null; } hazard.leave?.(); hazard = null; }
  function starter() {
    dismiss(); picked = false;
    sim.clear(); debris.clear(); effects.clear();
    sim.addBlock([-1.25, 0.25, 0.5]); sim.addBlock([1.25, 0.25, 0.5]);
    selected = sim.addMember('plank', [0, 0.53, 0.5]);
    sim.addBlock([0, 0.807, 0.5]);
    sim.addMember('beam', [-0.4, 0.05, -1.7], yaw(0.22));
    sim.addBlock([2.7, 0.25, -1.5], yaw(0.4));
    sim.addMember('tube', [1.7, 0.03, 2.3], yaw(0.12));
    sim.addMember('sheet', [-2.2, 0.01, 2.05], yaw(-0.08));
    // A modern single-storey house on the lab floor beside the platform, built only from catalogue parts and then fixed together
    // the way Attach does it, so it stands and carries as one. Detach a piece to take it apart.
    build(PREBUILT.house.build([-10.6, -PLATFORM.thick, -0.6]));
  }
  // put a list of parts into the scene and fix together the ones that touch
  let lots = 0;
  function build(list: Placed[]) {
    const made: Part[] = [];
    for (const p of list) {
      if (isSolidKind(p.kind)) made.push(sim.addBlock(p.pos, p.quat, p.kind, p.scale));
      else made.push(sim.addMember(p.kind as MemberKind, p.pos, p.quat, p.L ?? KINDS[p.kind as MemberKind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
    }
    sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); lots++; made.forEach((o, i) => { o.lot = lots; const c = list[i].coats; if (c) { o.coats = c; o.ck = coatsKey(c); } });
    return made;
  }
  // a prebuilt assembly dragged out of the panel: built where the cursor is and carried like a single part
  function placePrebuilt(what: PrebuiltKind, e: { clientX: number; clientY: number; pointerId: number; target: EventTarget | null }) {
    const was = hist.take(), a = aim(e) || { x: 0, y: 0, z: 0 }, made = build(PREBUILT[what].build([a.x, a.y + 3, a.z])); goOn(); gest = { shot: was, name: `Add ${PREBUILT[what].label.toLowerCase()}`, fresh: true, at: [a.x, a.y, a.z], spun: false };
    const o = made.reduce((best, p) => (sim.groupOf(p).length > sim.groupOf(best).length ? p : best), made[0]);
    sim.grab(o, null, made); selected = o; picked = true; dragging = true; off = [0, 0]; controls.enabled = false; leftPanel = false;
    if (e.target instanceof Element) { try { e.target.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } }
    steer(e);
  }
  starter();

  // ---------- whole buildings, put where there is room ----------
  // The ground every part takes up, so that a new building stands clear of all there is. The slab is the piece of ground that is level everywhere the lab can go.
  const SLAB: [number, number] = [PLATFORM.x / 2, PLATFORM.z / 2];
  const groundOf = (o: Part) => { PS.set(o.off[0], o.off[1], o.off[2]).applyQuaternion(QT.set(o.wr.x, o.wr.y, o.wr.z, o.wr.w)); let ex = 0, ez = 0; for (let k = 0; k < 3; k++) { va.set(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0).applyQuaternion(QT); ex += Math.abs(va.x) * o.half[k]; ez += Math.abs(va.z) * o.half[k]; } const x = o.wp[0] + PS.x, z = o.wp[2] + PS.z; return [x - ex, x + ex, z - ez, z + ez]; };
  interface Drawn { drawing: Drawing; lot: number }
  let drawn: Drawn | null = null;
  const lotOf = (n: number) => sim.objects.filter((o) => (o.lot ?? o.stem) === n);       // all that is left of a building, in one piece or not
  const middle = (parts: Part[]): [number, number] => { let x = 0, z = 0; for (const o of parts) { x += o.wp[0]; z += o.wp[2]; } return [clamp(x / parts.length, -SLAB[0], SLAB[0]), clamp(z / parts.length, -SLAB[1], SLAB[1])]; };
  function wipe(parts: Part[]) { if (parts.some((o) => o.lot === undefined)) debris.clear(); for (const o of parts) sim.remove(o); selected = hovered = null; }      // (a wreck goes with its crumbs)
  // Everything these parts are drawn with, sent for before they are put up, so that they do not go up bare. After eight seconds they go up all the same, and the rest comes in as it arrives.
  async function sendFor(list: Placed[]) {
    const t0 = performance.now(), had = new Set<string>(); for (const p of list) {
      const s = p.scale ?? [1, 1, 1], ck = p.coats ? coatsKey(p.coats) : '', key = `${p.kind}|${s}|${ck}`; if (had.has(key)) continue; had.add(key);
      if (isSolidKind(p.kind as PartKind)) { const d = SOLIDS[p.kind as SolidKind].dims; solidLook(p.kind as SolidKind, [d[0] * s[0], d[1] * s[1], d[2] * s[2]], false, false, p.coats, ck); } else void lookOf(p.kind as MemberKind, p.coats, ck).mats;
    }
    const coming = () => kits.coming > 0 || pics.coming > 0; for (let quiet = 0; alive && quiet < 2 && performance.now() - t0 < 8000;) { await new Promise((r) => setTimeout(r, 40)); if (coming()) quiet = 0; else quiet++; }
  }
  const roomFor = (list: Placed[], old: Part[], clear: boolean) => {
    const gone = new Set(old), plan = planOf(list), t = controls.target; const taken = clear ? [] : sim.objects.filter((o) => !gone.has(o)).map(groundOf), eye: [number, number] = [camera.position.x, camera.position.z], near: [number, number] = old.length ? middle(old) : [clamp(t.x, -SLAB[0], SLAB[0]), clamp(t.z, -SLAB[1], SLAB[1])];
    return { plan, spot: findSpot(plan, taken, SLAB, eye, near) ?? findSpot(plan, taken, [SLAB[0] + 0.6, SLAB[1] + 0.6], eye, near, 0.25) };      // (at a pinch closer together, and a step over the edge)
  };
  async function putDown(list: Placed[], old: () => Part[], clear: boolean, name = 'Add a building'): Promise<'up' | 'full' | 'off'> {
    if (!roomFor(list, old(), clear).spot) return 'full'; await sendFor(list); if (!alive || sim.hazard) return 'off';            // (off: a disaster was started before it was here)
    const was = old(), { plan, spot } = roomFor(list, was, clear); if (!spot) return 'full';                          // (somebody may have put something there in the meantime)
    const shot = hist.take(); if (clear) { doctor.forget(); dismiss(); sim.clear(); debris.clear(); effects.clear(); saved = savedShot = null; drawn = null; } else if (was.length) wipe(was);
    const parts = build(setDown(list, plan, spot, -PLATFORM.thick)); shaken = 3; measure(); selected = hovered = null; if (sim.frozen) sim.setFrozen(true); hist.push(name, shot); raise(parts); glideTo(parts); return 'up';
  }
  // The light models of everything the architect uses (2 MB), as soon as anybody looks at the panel.
  let ahead = false; const fetchAhead = () => { if (ahead) return; ahead = true; for (const k of Object.keys(STYLES) as Style[]) for (const n of [1, 2]) for (const p of design(k, n).parts) kits.fetch(p.kind); };
  // Left to choose the number itself it goes on until it has drawn one that there is room for.
  async function generate(style: Style | null, how: { seed?: number; swap?: boolean; clear?: boolean } = {}): Promise<Drawing> {
    const kinds = Object.keys(STYLES) as Style[], last = drawn, old = () => (how.swap && last ? lotOf(last.lot) : []), t0 = performance.now(); let drawing: Drawing;
    do {
      let kind = style ?? kinds[Math.floor(Math.random() * kinds.length)]; if (!style && last && kind === last.drawing.style) kind = kinds[(kinds.indexOf(kind) + 1 + Math.floor(Math.random() * (kinds.length - 1))) % kinds.length];
      const seed = how.seed ?? 1 + Math.floor(Math.random() * 99999), d = design(kind, seed); drawing = { style: kind, seed, name: d.name, note: d.note, parts: d.parts.length, tonnes: 0 };
      const done = await putDown(d.parts, old, !!how.clear, `Add a ${STYLES[kind].label.toLowerCase()}`); if (done === 'off') return drawing;
      if (done === 'up') { const made = lotOf(lots); drawing.tonnes = made.reduce((m, o) => m + o.mass, 0) / 1000; drawn = { drawing, lot: lots }; return drawing; }
    } while (!how.seed && performance.now() - t0 < 900);
    return { ...drawing, full: true };
  }
  // A new building is put together before one's eyes: every part comes down into its place, the lowest first. (It stands from the first moment as far as the physics goes.)
  let rising: { from: Map<number, number>; t: number; end: number; hold: number } | null = null; const DOWN = 0.6, LIFT = 1.7;      // hold: for how much longer it may wait for its shaders, s
  function raise(parts: Part[]) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const low = (o: Part) => { const g = sim.worldHalfHeight(o); return o.wp[1] - g; }, order = parts.map((o) => [low(o), o.id] as const).sort((a, b) => a[0] - b[0]), all = clamp(0.9 + parts.length * 0.006, 1.2, 4.2), from = new Map<number, number>();
    order.forEach(([, id], i) => from.set(id, all * Math.pow(i / order.length, 0.85))); const mine = rising = { from, t: 0, end: all + DOWN, hold: 5 };
    syncViews(); void warmer.warm(parts.flatMap((o) => views.get(o.id)?.mesh ?? []), {}).then(() => { mine.hold = 0; });
  }

  // ---------- readouts ----------
  const faceOf = (o: Member) => {                          // which face of the member the peak tension is on, in plain words
    if (!o.tensionAt[0] && !o.tensionAt[1]) return 'whole section';
    // the direction across the section in which the stress rises fastest
    const k = o.tensionK, s0 = sim.fibreStress(o, k, 0, 0), gy = sim.fibreStress(o, k, 1, 0) - s0, gz = sim.fibreStress(o, k, 0, 1) - s0;
    const q = o.body.rotation(), w = new THREE.Vector3(0, gy, gz).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)).normalize();
    return w.y < -0.5 ? 'underside' : w.y > 0.5 ? 'top face' : 'side face';
  };
  function statusOf(o: Part) {
    const u = o.maxUtil;
    if (sim.frozen) return 'Frozen';
    if (isChunk(o)) return o.cells.length > 1 ? 'Cracked' : 'Broken piece'; if (!isMember(o) && o.broken) return 'Broken';
    if (isMember(o)) {
      if (o.piece) return 'Broken piece';
      if (o.buckled) return 'Buckled';
      if (o.set > 0.002) return 'Permanently bent';
      if (u >= 1) return o.mode === 'buckling' ? 'Past its buckling load' : o.mat.brittle ? 'Past its limit' : 'Yielding at the surface';
    }
    return u < 0.5 ? 'Within capacity' : u < 0.85 ? 'Working hard' : 'Close to its limit';
  }
  const upper = (t: string) => t[0].toUpperCase() + t.slice(1);
  // with nothing picked out: all of it together
  function overall(): Snapshot['inspector'] {
    if (!sim.objects.length) return null; let mass = 0, whole = 0, bits = 0, top = 0, hard: Part | null = null; for (const o of sim.objects) { mass += o.mass; if (isChunk(o) || (isMember(o) && o.piece)) bits++; else whole++; if (!isChunk(o) && o.maxUtil > top) { top = o.maxUtil; hard = o; } }
    let work = 0, wl: (typeof sim.links)[number] | null = null, down = 0; for (const l of sim.links) { if (!l.b) down++; if (l.util > work) { work = l.util; wl = l; } } const u = Math.max(top, work), d = drawn && lotOf(drawn.lot).length ? drawn.drawing : null;
    const rows: Row[] = [{ label: 'Parts', value: bits ? `${whole} whole, ${bits} broken pieces` : String(whole) }, { label: 'Weight', value: mass < 1000 ? fmt(mass, 0) + ' kg' : fmt(mass / 1000, mass < 1e4 ? 1 : 0) + ' tonnes' }, { label: 'Fixings', value: sim.links.length ? `${sim.links.length}, ${down} of them to ${sim.links.some((l) => l.deck) ? 'the platform on the hook' : 'the ground'}` : 'None yet' }];
    if (hard) rows.push({ label: 'Hardest-working part', value: `${hard.label} · ${share(top)}` }); if (wl) rows.push({ label: 'Hardest-working fixing', value: `${wl.fixing.name} · ${share(work)}` });
    return { eyebrow: 'Everything here', name: d ? d.name : `${sim.objects.length} ${sim.objects.length === 1 ? 'part' : 'parts'}`, status: u >= 1 ? 'Something is overloaded' : u > 0.8 ? 'Close to its limit' : 'Within capacity', tone: tone(u), used: clamp(u, 0, 1), rows };
  }
  // (past its limit is past its limit: by how many times, in the instant something tears, is a number nobody can use)
  const share = (u: number, d = 0) => (u > 1 ? 'over 100%' : fmt(u * 100, d) + '%');
  function inspect(): Snapshot['inspector'] {
    const o = sim.held || hovered || selected;
    if (!o) return overall();
    const u = o.maxUtil, mat = o.mat, mpa = (v: number, d = 1) => fmt(v / 1e6, d) + ' MPa', kn = (v: number) => fmt(v / 1000, 2) + ' kN';
    const rows: Row[] = [{ label: 'Material', value: mat.name }];
    if (isChunk(o)) {
      rows.push({ label: 'Size', value: o.dims.map((v) => Math.round(v * 1000)).join(' × ') + ' mm' }, { label: 'Mass', value: fmt(o.mass, o.mass < 20 ? 1 : 0) + ' kg' }, { label: 'Broken off', value: o.from.label }); if (o.cuts.length) rows.push({ label: 'Used', value: share(u) });
    } else if (!isMember(o)) {
      const d = o.dims.map((v) => Math.round(v * 1000));
      rows.push({ label: 'Size', value: o.shape === 'cyl' ? `Ø${d[0]} × ${d[1]} mm` : `${d[0]} × ${d[1]} × ${d[2]} mm` }, { label: 'Mass', value: fmt(o.mass, o.mass < 20 ? 1 : 0) + ' kg' },
        { label: 'Force passing through', value: kn(o.load) }, { label: 'Bearing pressure', value: o.sigma < 1e5 ? fmt(o.sigma / 1000, 1) + ' kPa' : mpa(o.sigma, 3) });
      if (o.checked) rows.push({ label: mat.comp ? 'Compressive strength' : upper(mat.limit), value: mpa(mat.comp ?? mat.strength, 0) }, { label: 'Used', value: share(u, 2) });
    }
    else {
      const resized = o.scale[0] !== 1 || o.scale[1] !== 1;
      rows.push({ label: 'Section', value: resized ? `${Math.round(o.sec.box[3] * 2000)} × ${Math.round(o.sec.box[2] * 2000)} mm (resized)` : KINDS[o.kind].size }, { label: 'Mass', value: fmt(o.mass, o.mass < 20 ? 1 : 0) + ' kg' });
      if (o.mode === 'buckling') rows.push({ label: 'Axial load', value: kn(-o.axial) }, { label: 'Buckling load (Euler)', value: kn(o.Pcr) });
      else if (o.mode === 'shear') rows.push({ label: 'Peak shear stress', value: mpa(o.sigma) }, { label: 'Shear strength', value: mpa(o.cap) });
      else if (o.mode === 'compression') rows.push({ label: 'Peak compressive stress', value: mpa(o.sigma) }, { label: mat.comp ? 'Compressive strength' : upper(mat.limit), value: mpa(o.cap, 0) });
      else rows.push({ label: 'Peak bending stress', value: mpa(o.sigma) }, { label: upper(mat.limit), value: mpa(o.cap, 0) });
      rows.push({ label: 'Used', value: share(u) });
      if (o.tension > 0.02 * mat.strength) rows.push({ label: 'Peak tension', value: `${mpa(o.tension)} · ${faceOf(o)}` });
      if (o.mode !== 'buckling' && o.axial < -0.05 * o.Pcr) rows.push({ label: 'Buckling load used', value: share(-o.axial / o.Pcr) });
      rows.push({ label: 'Deflection', value: fmt(o.defl * 1000, 1) + ' mm' + (o.defl > 0.001 ? ` · L/${Math.round(o.L / o.defl)}` : '') });
      if (o.set > 0.0005) rows.push({ label: 'Permanent bend', value: fmt(o.set * 1000, 1) + ' mm' });
      rows.push({ label: 'Contact forces', value: kn(o.load) });
    }
    const mine = sim.links.filter((l) => l.a === o || l.b === o);
    if (mine.length) {
      const w = mine.reduce((a, l) => (l.util > a.util ? l : a));
      rows.push({ label: 'Fixed to', value: mine.length === 1 ? (w.a === o ? (w.b ? w.b.label : 'the platform') : w.a.label) : `${mine.length} parts` },
        { label: 'Hardest-working fixing', value: `${w.count} ${w.fixing.name} · ${share(w.util)}` });
    }
    return { eyebrow: o === sim.held ? 'Carrying' : o === hovered ? 'Under the cursor' : 'Selected part', name: o.label + (isMember(o) ? ` · ${fmt(o.L, 2)} m` : ''),
      status: statusOf(o), tone: isMember(o) && o.set > 0.002 ? 'bad' : tone(u), used: clamp(u, 0, 1), rows };
  }
  const members = () => sim.objects.filter(isMember);
  const ranked: { weak: Member[]; tens: Member[]; at: number } = { weak: [], tens: [], at: -9 };
  const weakest = () => members().filter((o) => o.maxUtil > 0.03).sort((a, b) => b.maxUtil - a.maxUtil).slice(0, 3);
  const tensest = () => members().filter((o) => o.tension > 0.03 * o.mat.strength).sort((a, b) => b.tension / b.mat.strength - a.tension / a.mat.strength).slice(0, 3);
  const along = (o: Member, k: number) => `${fmt(o.xs[k] + o.L / 2, 2)} m from its end`;

  // labels pinned to points in the scene
  const mkPin = () => { const d = document.createElement('div'); d.className = 'lab-pin'; d.innerHTML = '<b></b><span></span>'; opts.pins.append(d); return d; };
  const pinEls = [mkPin(), mkPin(), mkPin()];
  const proj = new THREE.Vector3();
  // (asking the page how big something is makes it lay itself out there and then, so the size is only asked for when it may have changed; and nothing is written that says what is there already)
  const told = new WeakMap<HTMLElement, { d: string; t: string; c: string }>(), sayOf = (el: HTMLElement) => { let x = told.get(el); if (!x) told.set(el, (x = { d: '', t: '', c: '' })); return x; };
  const show2 = (el: HTMLElement, d: string) => { const x = sayOf(el); if (x.d !== d) { x.d = d; el.style.display = d; } }, name2 = (el: HTMLElement, c: string) => { const x = sayOf(el); if (x.c !== c) { x.c = c; el.className = c; } }, write2 = (el: HTMLElement, t: string) => { const x = sayOf(el); if (x.t !== t) { x.t = t; el.textContent = t; } };
  const wide2 = { w: 0, h: 0, at: -1e9 };
  function place(el: HTMLElement, p: Vec3, lift = 46) {
    proj.set(p[0], p[1], p[2]).project(camera);
    if (proj.z > 1) { show2(el, 'none'); return; }
    show2(el, 'flex'); const n = performance.now(); if (n - wide2.at > 250) { wide2.at = n; wide2.w = canvas.clientWidth; wide2.h = canvas.clientHeight; }
    const t = `translate(${((proj.x * 0.5 + 0.5) * wide2.w).toFixed(1)}px,${((-proj.y * 0.5 + 0.5) * wide2.h).toFixed(1)}px) translate(-50%,-100%) translateY(-${lift - 24}px)`, x = sayOf(el); if (x.t !== t) { x.t = t; el.style.transform = t; }
  }
  function updatePins(weak: Member[], tens: Member[]) {
    pinEls.forEach((el, i) => {
      const o = viewMode === 'tension' ? tens[i] : pinsOn ? weak[i] : undefined;
      if (!o) { show2(el, 'none'); return; }
      const b = el.firstChild as HTMLElement, s = el.lastChild as HTMLElement;
      if (viewMode === 'tension') {
        name2(el, 'lab-pin is-tension tone-' + tone(o.tension / o.mat.strength));
        write2(b, fmt(o.tension / 1e6, 1) + ' MPa'); write2(s, 'tension');
        place(el, sim.memberPoint(o, o.tensionK, o.tensionAt[0], o.tensionAt[1]));
      } else {
        name2(el, 'lab-pin tone-' + tone(o.maxUtil));
        write2(b, share(o.maxUtil)); write2(s, fmt(o.sigma / 1e6, 1) + ' MPa');
        place(el, sim.memberPoint(o, o.maxK));
      }
    });
  }
  const flashes: { el: HTMLElement; point: Vec3; until: number }[] = [];
  function flash(text: string, point: Vec3, cls: string) {
    const p = document.createElement('div'); p.className = 'lab-pin is-flash ' + cls; p.innerHTML = `<b>${text}</b>`; opts.pins.append(p);
    flashes.push({ el: p, point, until: performance.now() + 2600 });
  }
  function tally(ev: (typeof sim.events)[number]) {
    const d = damage;
    if (ev.type === 'smash' && ev.area > 0 && /^(glass|float)$/.test(matKey.get(ev.mat) ?? '')) d.glass++; else if (ev.type === 'fracture' || ev.type === 'crush' || (ev.type === 'smash' && ev.first)) d.broken++; else if (ev.type === 'unlink') d.loose++; else if (ev.type === 'shatter') d.glass++; else if (ev.type === 'burnt') d.burnt++; else if (ev.type === 'lost') d.gone++;
  }
  function handleEvents() {
    for (const ev of sim.events.splice(0)) {
      scatter(ev); if (!show) listener.heard(ev); if (ev.type === 'crumble') continue;
      if (hazard) {                                        // in a disaster things break by the dozen: they are counted, not announced one by one
        tally(ev); continue;
      }
      if (ev.type === 'ignite' || ev.type === 'burnt' || ev.type === 'blast' || ev.type === 'strike') continue;
      if (ev.type === 'shatter') {
        opts.onToast(`${ev.label} broke: ${fmt(ev.force / 1000, 1)} kN was passing through it and it is good for ${fmt(ev.cap / 1000, 1)} kN. Its glass is gone.`, 'bad');
        flash('Broke', ev.point, 'tone-bad');
      } else if (ev.type === 'smash') {
        if (!ev.first) continue; opts.onToast(ev.speed > 0.5 ? `${ev.label} broke: struck at ${fmt(ev.speed, 1)} m/s, ${ev.hard < 1.5 ? 'just past' : `${fmt(ev.hard, 1)} times`} what it can take.` : `${ev.label} cracked through under its load.`, 'bad'); flash('Broke', ev.point, 'tone-bad');
      } else if (ev.type === 'crush') {
        opts.onToast(`${ev.label} was crushed at ${fmt(ev.sigma / 1e6, 1)} MPa and split. It can take ${fmt((ev.mat.comp ?? ev.mat.strength) / 1e6, 0)} MPa.`, 'bad');
        flash('Crushed', ev.point, 'tone-bad');
      } else if (ev.type === 'unlink') {
        const unit = ev.how === 'levered off' ? 'kN m' : 'kN';
        opts.onToast(`${ev.a} came away from ${ev.b.toLowerCase()}: its ${ev.count} ${ev.fixing.name} were ${ev.how} at ${fmt(ev.force / 1000, 1)} ${unit}. Together they hold ${fmt(ev.cap / 1000, 1)} ${unit}.`, 'bad');
        flash('Tore off', ev.point, 'tone-bad');
      } else if (ev.type === 'fracture') {
        if (ev.parts[0]) selected = ev.parts[0];
        const at = fmt(ev.sigma / 1e6, 1), cap = fmt(ev.cap / 1e6, ev.cap < 2e7 ? 1 : 0);
        opts.onToast(ev.mode === 'buckling' ? `${ev.label} buckled and snapped. A strut this slender bows sideways at ${cap} MPa, long before the material itself gives out.`
          : ev.mode === 'shear' ? `${ev.label} snapped at ${at} MPa. Its shear strength is ${cap} MPa.`
          : ev.mode === 'compression' ? `${ev.label} was crushed at ${at} MPa. It can take ${cap} MPa in compression.`
          : `${ev.label} snapped at ${at} MPa. Its ${ev.mat.limit} is ${cap} MPa.`, 'bad');
        flash(ev.mode === 'buckling' ? 'Buckled' : 'Snapped', ev.point, 'tone-bad');
      } else if (ev.type === 'yield') {
        opts.onToast(ev.mat.hingeAtLimit ? `${ev.label} has cracked and hinged: its reinforcement has yielded, so the bend stays.`
          : `${ev.label} has yielded. Past ${fmt(ev.mat.strength / 1e6, 0)} MPa it stretches for good, so the bend stays.`, 'warn');
        flash('Yielded', ev.point, 'tone-warn');
      } else if (ev.type === 'buckle') {
        opts.onToast(`${ev.label} has buckled under ${fmt(ev.force / 1000, 1)} kN. As a pin-ended strut it can carry ${fmt(ev.Pcr / 1000, 1)} kN; the bow is permanent.`, 'warn');
        flash('Buckled', ev.point, 'tone-warn');
      }
    }
    for (let i = flashes.length - 1; i >= 0; i--) { const s = flashes[i]; if (performance.now() > s.until) { s.el.remove(); flashes.splice(i, 1); } else place(s.el, s.point, 70); }
  }

  // ---------- how much detail ----------
  function settle() {                                        // what goes with the level of detail, apart from the models and the maps
    const max = quality === 'max', n = max ? 4096 : 2048; renderer.setPixelRatio(Math.min(window.devicePixelRatio, max ? 2 : 1)); kits.quality = quality;
    if (sun.shadow.mapSize.x !== n) { sun.shadow.mapSize.set(n, n); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    shaken = 2; picture.set({ ao: max ? 1 : 0, steps: max ? 56 : 28, samples: max ? 4 : 2 }); debris.room = max ? 12000 : 3500; torrent.room = max ? 2600 : 900; stage?.detail(max); resize();
  }
  function setDetail(d: Detail) {
    if (d === quality) return; quality = d; settle();
    // everything is drawn afresh from the other models, bit by bit, and the maps are changed under the materials that use them
    looks.clear(); outfits.clear(); stale = new Set(); views.forEach((v, id) => { if (!v.slots) stale!.add(id); }); swap = swapping();
    texCache.forEach((e) => { if (TEXTURES[e.name]?.max) pics.change(e.t, mapUrl(e.name, e.map)); });
  }
  // Max on a machine that cannot keep up with it goes over to Low by itself, once, unless the visitor has said which one it is to be. What counts is the time the drawing takes: the physics is the same in both.
  const spans = new Float32Array(75); let chosen = !!opts.detail, taken = 0, sums = 0, since = 0;
  function pace(gap: number, now: number) {
    if (chosen || quality === 'low' || document.hidden || gap > 600) { since = now; taken = 0; return; } if (!since) since = now; if (now - since < 5000) return;      // (the first seconds go into fetching the models)
    spans[taken++ % spans.length] = gap; if (taken < spans.length || taken % 15) return; const mid = Float32Array.from(spans).sort()[spans.length >> 1];
    if (mid > (sim.hazard ? 55 : 42) && !(gpu.timer && gov.gpuMs > 14 && gov.at < STEPS.length - 1)) { chosen = true; setDetail('low'); opts.onDetail?.('low'); opts.onToast('Switched to Low detail so that it runs smoothly here. The physics is exactly the same, and Max is one click away.', 'ok'); }
  }


  // ---------- what the graphics card can do ----------
  // The card is read once (its name, and what it says it can do), and from then on how long it really takes to draw a picture is measured. When it cannot keep up, the picture is drawn with fewer pixels and
  // stretched back up, sharpened (the way an upscaler does it); when it has room, it goes back to every pixel. The models, the physics and the number of things are not touched by this.
  const gpu = (() => {
    const g = renderer.getContext() as WebGL2RenderingContext, info = g.getExtension('WEBGL_debug_renderer_info'), name = String(info ? g.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'), n = name.toLowerCase();
    const weak = /intel|uhd|iris|hd graphics|mali|adreno|powervr|swiftshader|llvmpipe|microsoft basic|radeon\(tm\) graphics|radeon graphics|vega \d|apple a\d/.test(n) && !/arc|rtx|gtx/.test(n), strong = /rtx|gtx|geforce|radeon rx|radeon pro|apple m\d|arc /.test(n);
    return { name, tier: weak ? 'light' : strong ? 'strong' : 'middle', timer: g.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number; beginQueryEXT?: never } | null };
  })();
  const STEPS = [1, 0.85, 0.72, 0.6, 0.5], gov = { at: gpu.tier === 'light' ? 2 : 0, gpuMs: 0, cpuMs: 8, before: 0, stuck: 0, calm: 0, lastMove: performance.now() };
  const took4 = new Float32Array(24); let tookN = 0;      // (how long the last pictures took the card)
  const asked: WebGLQuery[] = []; let timing: WebGLQuery | null = null;
  function gpuBegin() { const e = gpu.timer; if (!e || timing || asked.length > 6) return; const g = renderer.getContext() as WebGL2RenderingContext; timing = g.createQuery(); g.beginQuery(e.TIME_ELAPSED_EXT, timing!); }
  function gpuEnd() {
    const e = gpu.timer, g = renderer.getContext() as WebGL2RenderingContext; if (!e) return; if (timing) { g.endQuery(e.TIME_ELAPSED_EXT); asked.push(timing); timing = null; }
    while (asked.length && g.getQueryParameter(asked[0], g.QUERY_RESULT_AVAILABLE)) { const q = asked.shift()!, bad = g.getParameter(e.GPU_DISJOINT_EXT); if (!bad) heard((g.getQueryParameter(q, g.QUERY_RESULT) as number) / 1e6); g.deleteQuery(q); }
  }
  // The clock on the card also runs while it waits for the page to send the next command, so what it says is at most how long it took: the quickest quarter of the last pictures come closest.
  function heard(ms: number) { took4[tookN++ % took4.length] = ms; if (tookN < 12) return; const n = Math.min(tookN, took4.length); gov.gpuMs = Float32Array.from(took4.subarray(0, n)).sort()[n >> 2]; }
  const busyCard = () => gov.gpuMs > 1.35 * gov.cpuMs + 1;                   // is it the card that takes the time, and not the sending?
  function govern(now: number) {
    if (document.hidden || posing) return; const T = 15.5, ms = gov.gpuMs; if (!ms || now - gov.lastMove < 2500) return; const move = (by: number) => { gov.at += by; gov.lastMove = now; gov.calm = 0; gov.gpuMs = 0; tookN = 0; };
    // (fewer pixels have not made it any quicker: then it is not the pixels, and it goes back to all of them for a while)
    if (gov.before) { const was = gov.before; gov.before = 0; if (ms > was * 0.94) { gov.stuck = now + 45000; move(-1); return; } }
    if (ms > T && busyCard() && now > gov.stuck && gov.at < STEPS.length - 1) { gov.before = ms; move(1); }
    else if (ms < T * 0.52 && gov.at > 0) { if (++gov.calm > 120) move(-1); } else gov.calm = 0;
  }

  // ---------- light in rooms ----------
  // what the light meets: every part as boxes, glass as next to nothing, leaves as half
  const SEE: Record<string, number> = { glass: 0.12, float: 0.12, acrylic: 0.12, leaf: 0.45, cloth: 0.9 };
  // The boxes of a piece never change while the piece does not, so they are measured once and only laid out where the piece is now: this list is asked for again and again while things move.
  interface Boxes { c: number[]; q: Quat | null; h: number[] }
  const bodies3 = new WeakMap<object, [number, number, number, number, number, number]>(), slices3 = new WeakMap<object, Boxes[]>(); let paper = new Float32Array(16 * 512), wrote = 0;
  const edges = (o: { v: Vec3[] }) => { let e = bodies3.get(o); if (!e) { e = [9e9, 9e9, 9e9, -9e9, -9e9, -9e9]; for (const v of o.v) for (let k = 0; k < 3; k++) { if (v[k] < e[k]) e[k] = v[k]; if (v[k] > e[3 + k]) e[3 + k] = v[k]; } bodies3.set(o, e); } return e; };
  function gable(f: { v?: Vec3[] }): Boxes[] {           // anything that is not a box, such as a gable, goes in as a pile of slices along its middle side
    let l = slices3.get(f); if (l) return l; l = []; const V = f.v!, a = [0, 1, 2].map((k) => Math.min(...V.map((v) => v[k]))), b = [0, 1, 2].map((k) => Math.max(...V.map((v) => v[k]))), ax = [0, 1, 2].sort((p, q) => (b[q] - a[q]) - (b[p] - a[p]))[1], n = Math.min(24, Math.ceil((b[ax] - a[ax]) / 0.12));
    for (let i = 0; i < n; i++) {
      const y = a[ax] + (b[ax] - a[ax]) * (i + 0.5) / n, lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let p = 0; p < V.length; p++) for (let q = p; q < V.length; q++) { const u = V[p][ax] - y, w = V[q][ax] - y; if (u * w > 0 || u === w) continue; const t = u / (u - w); for (let k = 0; k < 3; k++) { const x = V[p][k] + (V[q][k] - V[p][k]) * t; lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); } }
      if (lo[0] > hi[0]) continue; lo[ax] = y - (b[ax] - a[ax]) / n / 2; hi[ax] = y + (b[ax] - a[ax]) / n / 2; l.push({ c: [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2), q: null, h: [0, 1, 2].map((k) => (hi[k] - lo[k]) / 2) });
    } slices3.set(f, l); return l;
  }
  function putBox(o: Part, cx: number, cy: number, cz: number, q: Quat | null, h0: number, h1: number, h2: number, op: number) {
    if (wrote + 16 > paper.length) { const n = new Float32Array(paper.length * 2); n.set(paper); paper = n; } const P = paper, r = o.wr, w = wrote; wrote += 16;
    let tx = 2 * (r.y * cz - r.z * cy), ty = 2 * (r.z * cx - r.x * cz), tz = 2 * (r.x * cy - r.y * cx); P[w] = o.wp[0] + (cx + r.w * tx + r.y * tz - r.z * ty); P[w + 1] = o.wp[1] + (cy + r.w * ty + r.z * tx - r.x * tz); P[w + 2] = o.wp[2] + (cz + r.w * tz + r.x * ty - r.y * tx);
    let x = r.x, y = r.y, z = r.z, v = r.w; if (q) { tx = x * q.w + v * q.x + y * q.z - z * q.y; ty = y * q.w + v * q.y + z * q.x - x * q.z; tz = z * q.w + v * q.z + x * q.y - y * q.x; v = v * q.w - x * q.x - y * q.y - z * q.z; x = tx; y = ty; z = tz; }
    P[w + 3] = 1 - 2 * (y * y + z * z); P[w + 4] = 2 * (x * y + z * v); P[w + 5] = 2 * (x * z - y * v); P[w + 6] = 2 * (x * y - z * v); P[w + 7] = 1 - 2 * (x * x + z * z); P[w + 8] = 2 * (y * z + x * v); P[w + 9] = 2 * (x * z + y * v); P[w + 10] = 2 * (y * z - x * v); P[w + 11] = 1 - 2 * (x * x + y * y);
    P[w + 12] = h0; P[w + 13] = h1; P[w + 14] = h2; P[w + 15] = op;
  }
  function putCells(o: Part, cells: { s: { v: Vec3[] }; mat?: string }[], x: number, y: number, z: number) { for (const c of cells) { const e = edges(c.s); putBox(o, (e[0] + e[3]) / 2 - x, (e[1] + e[4]) / 2 - y, (e[2] + e[5]) / 2 - z, null, (e[3] - e[0]) / 2, (e[4] - e[1]) / 2, (e[5] - e[2]) / 2, SEE[c.mat ?? ''] ?? 1); } }
  function shades(): Float32Array {
    wrote = 0; for (const o of sim.objects) {
      if (o.ghost || Math.max(o.half[0], o.half[1], o.half[2]) < 0.12) continue;
      if (isChunk(o)) putCells(o, o.cells, o.home[0], o.home[1], o.home[2]);
      else if (!isMember(o) && o.kit && !o.car) putCells(o, o.kit.cells, 0, 0, 0);
      else {
        const op = isMember(o) && KINDS[o.kind].skin.glass ? 0.12 : 1; for (const f of o.feel) {
          if (!f.v || f.v.length < 5 || Math.max(f.h[0], f.h[1], f.h[2]) < 0.3) { putBox(o, f.c[0], f.c[1], f.c[2], f.q, f.h[0], f.h[1], f.h[2], op); continue; }
          for (const b of gable(f)) putBox(o, b.c[0], b.c[1], b.c[2], b.q, b.h[0], b.h[1], b.h[2], op);
        }
      }
    } return paper.slice(0, wrote);
  }
  function stirred() { let s = sim.objects.length; for (const o of sim.objects) { if (o.ghost || Math.max(o.half[0], o.half[1], o.half[2]) < 0.2) continue; s = (s * 31 + o.id * 7 + Math.round(o.wp[0] * 14) * 3 + Math.round(o.wp[1] * 14) * 5 + Math.round(o.wp[2] * 14) * 11) % 2147483647; } return s; }
  let used = 1; const NONE = new Float32Array(0);            // how far the eye has opened to the dark of a room
  function seeRooms(dt: number) {
    const at = sun.target.position; light.work(stirred() + (light.lamps > 0 ? 0.5 : 0), shades, [sun.position.x - at.x, sun.position.y - at.y, sun.position.z - at.z], performance.now() / 1000, quality === 'max', () => (light.lamps > 0 ? tubes(sim) : NONE));
    const e = camera.matrixWorld.elements, [v, here] = light.meter([camera.position.x, camera.position.y, camera.position.z], [-e[8], -e[9], -e[10]], [e[4], e[5], e[6]], 0.72 * Math.tan(camera.fov * Math.PI / 360)); used += (Math.min(quality === 'max' ? 6 : 8, Math.pow(v, -0.3 - (quality === 'max' ? 0.56 : 0.78) * Math.min(1, Math.max(0, (0.95 - here) / 0.3)))) - used) * Math.min(1, dt * 2.6);
  }

  // ---------- frame loop ----------
  function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  const sizeWatch = new ResizeObserver(resize); sizeWatch.observe(canvas);
  // ---------- simulated disasters ----------
  const ZERO3: Vec3 = [0, 0, 0];
  // ---------- somewhere else ----------
  stage = createStage({ THREE, scene, camera, renderer, sun, hemi, hide: [floor], base: '/places', load: loadPlace, max: quality === 'max', dome: effects.dome, blocked: (x, z) => sim.stands(x, z) });
  let alive = true; settle(); overlook();
  // The opening view: the whole house from its porch side, with the loaded plank beyond it, in the part of the window that the panels leave free. In a narrow window
  // the house has it to itself.
  function overlook(turn = -35, rise = 15, fill = 1) {
    const W = canvas.clientWidth, side = W > 600 ? 316 : 0, v = fitted(sim.objects.filter((o) => o.lot !== undefined || (W - side > 700 && hyp2(o.wp[0], o.wp[2]) < 1.6)), turn, rise, fill); if (!v) return;
    rig.walk(false); rig.reset(); controls.target.copy(v.at); camera.position.copy(v.at).addScaledVector(v.from, v.d); rig.update(0);
  }
  // where to stand, on that side and that high up, to have all of them in the free part of the window (top: how much sky there is over them, from 1 for none to -1)
  function fitted(near: Part[], turn: number, rise: number, fill: number, top = fill < 1 ? 0.16 : 0.9, more: Vec3[] = []): { at: THREE.Vector3; from: THREE.Vector3; d: number } | null {
    const W = canvas.clientWidth, H = canvas.clientHeight; if (W < 50 || H < 50 || !(near.length + more.length)) return null; const side = W > 600 ? 316 : 0, foot = W > 600 ? 104 : 0;
    const pts: THREE.Vector3[] = more.map((p) => new THREE.Vector3(...p)); for (const o of near) for (let c = 0; c < 8; c++) pts.push(new THREE.Vector3((c & 1 ? 1 : -1) * o.half[0] + o.off[0], (c & 2 ? 1 : -1) * o.half[1] + o.off[1], (c & 4 ? 1 : -1) * o.half[2] + o.off[2]).applyQuaternion(qa.set(o.wr.x, o.wr.y, o.wr.z, o.wr.w)).add(vb.set(o.wp[0], o.wp[1], o.wp[2])));
    const a = turn * Math.PI / 180, e = rise * Math.PI / 180, from = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)), right = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), up = new THREE.Vector3().crossVectors(from, right), at = new THREE.Vector3(-7, 1, 0), k = Math.tan(camera.fov * Math.PI / 360); let d = 24;
    let x0 = -0.95, x1 = 0.97 - 2 * side / W, y0 = -0.97 + 2 * foot / H, y1 = 0.9; if (fill < 1) { const m = (x0 + x1) / 2, w = (x1 - x0) / 2 * fill; x0 = m - w; x1 = m + w; y0 += 0.14; } y1 = top; for (let i = 0; i < 24; i++) {
      let l = 9, r = -9, b = 9, t = -9; for (const p of pts) { va.copy(p).sub(at); const z = d - va.dot(from), x = va.dot(right) / (z * k * camera.aspect), y = va.dot(up) / (z * k); l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); t = Math.max(t, y); }
      d = Math.min(controls.maxDistance - 1, d * Math.pow(Math.max((r - l) / (x1 - x0), (t - b) / (y1 - y0)), 0.7)); at.addScaledVector(right, 0.7 * ((l + r) / 2 - (x0 + x1) / 2) * k * camera.aspect * d).addScaledVector(up, 0.7 * ((b + t) / 2 - (y0 + y1) / 2) * k * d);
    }
    return { at, from, d };
  }
  // The camera goes over to something new by itself, and gives way the moment anybody takes hold of it.
  let glide: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; k: number } | null = null;
  function glideTo(parts: Part[]) {
    const t = controls.target, c = camera.position, turn = Math.atan2(c.x - t.x, c.z - t.z) * 180 / Math.PI, v = fitted(parts, turn, stage!.on ? 9 : 13, 0.96, stage!.on ? 0.62 : 0.86); if (!v) return; if (rig.walking) rig.walk(false);
    glide = { p0: c.clone(), p1: v.at.clone().addScaledVector(v.from, v.d), t0: t.clone(), t1: v.at.clone(), k: 0 };
  }
  // All of it from one side or from above, or one part close by.
  function lookAt(from: Sight) {
    const c = camera.position, t = controls.target, d = Math.max(0.1, c.distanceTo(t)), now = Math.atan2(c.x - t.x, c.z - t.z) * 180 / Math.PI, high = Math.asin(clamp((c.y - t.y) / d, -1, 1)) * 180 / Math.PI, one = from === 'part' ? (selected && sim.objects.includes(selected) ? selected : null) : null;
    if (from === 'part' && !one) { opts.onToast('Click a part first, then the camera can go up to it.', 'ok'); return; } const parts = one ? [one] : sim.objects.filter((o) => hyp2(o.wp[0], o.wp[2]) < 42 && !o.held); if (!parts.length) return; measure();
    const [turn, rise] = from === 'front' ? [0, 5] : from === 'side' ? [90, 5] : from === 'top' ? [Math.round(now / 90) * 90, 88.6] : from === 'corner' ? [-35, 15] : [now, clamp(high, one ? 4 : 8, 60)], v = fitted(parts, turn, rise, 0.97, 0.86); if (!v) return;
    if (one) v.d = Math.max(v.d, 1.5 + 1.3 * Math.max(one.half[0], one.half[1], one.half[2])); const to = v.at.clone().addScaledVector(v.from, v.d); if (stage!.on) to.y = Math.max(to.y, lieOf(to.x, to.z) + 1.1); if (rig.walking) rig.walk(false); chase = null;
    if (calmly()) { c.copy(to); t.copy(v.at); rig.update(0); } else glide = { p0: c.clone(), p1: to, t0: t.clone(), t1: v.at.clone(), k: 0 };
  }
  // While a crane is at work the camera goes along with it: what hangs on the hook and the place it will come down on stay in the picture. It stops the moment anybody takes hold of it.
  let chase: { turn: number; rise: number; v: THREE.Vector3; w: THREE.Vector3 } | null = null;
  // From which side, and from how high up, one sees most of what goes on there: from where the camera is, unless there are trees or a hill in the way. (seen: what there will be to see, if that is known yet)
  function openSide(at: Vec3, high: number, seen?: Vec3[]): { turn: number; rise: number } {
    const t = controls.target, p = camera.position, now = Math.atan2(p.x - t.x, p.z - t.z) * 180 / Math.PI, floor = -PLATFORM.thick; let best = { turn: now, rise: 9 }, least = Infinity; if (!stage!.on) return best;
    for (let d = 0; d <= 180; d += 12) for (const s of d % 180 ? [1, -1] : [1]) for (const [rise, dear] of [[9, 0], [15, 0.7], [22, 1.6]]) {
      const turn = now + s * d; let bad = 0.035 * d + dear; if (bad >= least) continue; const a = (turn + 180 + 55) * Math.PI / 180, c: Vec3 = [at[0] + 24 * Math.sin(a), floor, at[2] + 24 * Math.cos(a)];
      const see = seen ?? [-1, 1].flatMap((x) => [-1, 1].flatMap((z): Vec3[] => [[at[0] + 6 * x, floor, at[2] + 6 * z], [at[0] + 6 * x, floor + high + 14, at[2] + 6 * z], [c[0] + 6 * x, floor, c[2] + 6 * z], [c[0] + 3 * x, floor + 11, c[2] + 3 * z]])), v = fitted([], turn, rise, 1, 0.9, see); if (!v) return best;
      const e = va.copy(v.at).addScaledVector(v.from, v.d), ex = e.x, ey = e.y, ez = e.z, aims: [number, number, number, number][] = [[at[0], floor + 1.5, at[2], 1], [at[0], floor + high + 3, at[2], 0.9], [at[0], floor + 0.5 * high + 2, at[2], 0.7], [c[0], floor + 3, c[2], 0.35]]; if (ey < lieOf(ex, ez) + 1.8) bad += 10;
      for (const w of woods.list) {
        const D = hyp2(w.x - ex, w.z - ez), low = w.y + 0.12 * w.h, top = w.y + w.h; if (D < w.r + 3 && ey < top + 1) bad += 8 + 20 * (1 - D / (w.r + 3)); if (D > v.d + 12) continue;
        for (const [x, y, z, much] of aims) { const dx = x - ex, dz = z - ez, l2 = dx * dx + dz * dz, k = ((w.x - ex) * dx + (w.z - ez) * dz) / l2; if (k <= 0.02 || k > 0.93) continue; const off = Math.abs((w.x - ex) * dz - (w.z - ez) * dx) / Math.sqrt(l2), h = ey + (y - ey) * k; if (off < w.r + 1 && h > low && h < top) bad += much * (2.4 - 1.2 * k); }
      }
      if (bad < least) { least = bad; best = { turn, rise }; }
    } return best;
  }
  let away: { p: THREE.Vector3; t: THREE.Vector3 } | null = null;      // where it was before
  function follow(at: Vec3) { const c = hazard?.crane; if (!c) return; if (rig.walking) rig.walk(false); glide = null; away = { p: camera.position.clone(), t: controls.target.clone() }; measure(); chase = { ...openSide(at, c.high, [...c.sees, ...c.all.slice(-8)]), v: new THREE.Vector3(), w: new THREE.Vector3() }; }
  function chasing(dt: number) {
    if (!chase || !dt) return; const c = hazard?.crane; if (!c || !sim.hazard || glide || steering || rig.active || rig.walking || sim.held) { if (steering || rig.active || rig.walking) away = null; chase = null; return; }
    const s = fitted([], chase.turn, chase.rise, 1, 0.9, c.sees); if (!s) return; const h = Math.min(dt, 0.05); if (calmly()) { camera.position.copy(s.at).addScaledVector(s.from, s.d); controls.target.copy(s.at); chase = null; return; }
    // (a spring that does not overshoot)
    const pull = (x: THREE.Vector3, u: THREE.Vector3, to: THREE.Vector3, w0: number) => { u.addScaledVector(vb.copy(to).sub(x), w0 * w0 * h).multiplyScalar(1 / (1 + 2 * w0 * h)); x.addScaledVector(u, h); };
    pull(camera.position, chase.v, va.copy(s.at).addScaledVector(s.from, s.d), 2.1); pull(controls.target, chase.w, s.at, 2.6);
  }
  // ---------- the camera on its own ----------
  // Round the scene by itself, after whatever is falling, or from one kept angle to the next. A hand on the view always wins: it waits while it is being turned, and goes on from there.
  type Cine = 'free' | 'orbit' | 'follow' | 'cuts';
  const cine = { mode: 'free' as Cine, angles: [] as { p: THREE.Vector3; t: THREE.Vector3 }[], auto: [] as { p: THREE.Vector3; t: THREE.Vector3 }[], k: 0, since: 0, on: null as Part | null, held: 0 }, cv = new THREE.Vector3(), cw = new THREE.Vector3();
  function camMode(m: Cine) {
    if (rig.walking && m !== 'free') rig.walk(false); cine.mode = m; cine.since = 0; cine.k = 0; cine.on = null; cine.held = 0; tick = 0;
    if (m === 'cuts') { cine.k = -1; cine.since = performance.now() - 5000; const t = controls.target.clone(), o = camera.position.clone().sub(t), flat = Math.hypot(o.x, o.z) || 1, a0 = Math.atan2(o.x, o.z); cine.auto = [[0, 1, 1], [1.75, 0.82, 0.4], [3.5, 1.12, 1.5], [5.05, 0.9, 0.75]].map(([a, far, up]) => ({ t: t.clone(), p: new THREE.Vector3(t.x + Math.sin(a0 + a) * flat * far, t.y + Math.max(0.6, o.y * up), t.z + Math.cos(a0 + a) * flat * far) })); }
  }
  /** Keeps the angle the scene is seen from now, for cutting between them: four at most (a fifth takes the place of the first). The number kept. */
  function camSave(): number { cine.angles.push({ p: camera.position.clone(), t: controls.target.clone() }); if (cine.angles.length > 4) cine.angles.shift(); tick = 0; return cine.angles.length; }
  function camClear() { cine.angles = []; tick = 0; }
  function camGo(k: number) { const a = cine.angles[k]; if (!a) return; if (rig.walking) rig.walk(false); glide = null; camera.position.copy(a.p); controls.target.copy(a.t); cine.k = k; cine.since = performance.now(); rig.update(0); }
  function cinema(dt: number) {
    if (cine.mode === 'free') return; if (!show && !sim.hazard) { cine.mode = 'free'; tick = 0; return; }      // (it is for watching a disaster: once that is over the view is the visitor's again)
    if (!dt || rig.walking || glide || chase || sim.held || steering || rig.active) return; const t = controls.target, c = camera.position;
    if (cine.mode === 'orbit') { const a = 0.14 * dt, x = c.x - t.x, z = c.z - t.z, co = Math.cos(a), si = Math.sin(a); c.x = t.x + x * co + z * si; c.z = t.z - x * si + z * co; return; }
    if (cine.mode === 'follow') {
      let o = selected && sim.objects.includes(selected) ? selected : cine.on && sim.objects.includes(cine.on) ? cine.on : null;
      if (!(selected && o === selected)) { cine.held -= dt; if (!o || cine.held <= 0) {      // nothing chosen: whatever of some size is moving fastest, and that for a while
        let best: Part | null = null, top = 0.6; for (const q of sim.objects) { if (q.held || q.ghost || q.mass < 0.4) continue; const v = (show ? show.speedOf(q) : hyp3(q.pv[0], q.pv[1], q.pv[2])) * Math.min(1, 0.4 + q.mass / 20); if (v > top) { top = v; best = q; } }
        if (best) { o = best; cine.held = 2.5; } } }
      if (!o) return; cine.on = o; const k = 1 - Math.exp(-4 * dt); cv.set(o.wp[0], o.wp[1], o.wp[2]).sub(t).multiplyScalar(k); t.add(cv); c.add(cv);
      const d = c.distanceTo(t), want = Math.min(Math.max(d, 4), 15); if (Math.abs(d - want) > 0.01) c.lerp(cw.copy(c).sub(t).multiplyScalar(want / d).add(t), k * 0.6); return;
    }
    const list = cine.angles.length >= 2 ? cine.angles : cine.auto; if (!list.length) return; const now = performance.now(); if (!cine.since) cine.since = now;      // (by the clock on the wall: a cut comes every four seconds however fast the disaster is shown)
    if (now - cine.since > 4000) { cine.since = now; cine.k = (cine.k + 1) % list.length; const a = list[cine.k]; c.copy(a.p); t.copy(a.t); }
  }
  // ---------- photo mode ----------
  // Everything stands still, a click says what is to be sharp, and the rest goes soft as through a real lens: the scene is drawn many times from points all over the lens
  // opening, each time with the chosen distance held in place, and the pictures are laid over each other.
  const shot = { on: false, blur: 0, focus: null as Vec3 | null, samples: 48 }, lensR = new THREE.Vector3(), lensU = new THREE.Vector3(); let lensOn = false, veil: HTMLCanvasElement | null = null, veilT = 0, pressShot: { x: number; y: number } | null = null;
  function lensed(g: CanvasRenderingContext2D, W: number, H: number, n: number) {
    const F = shot.focus ?? (selected && sim.objects.includes(selected) ? selected.wp : null), p0 = camera.position.clone(), P0 = camera.projectionMatrix.clone(), I0 = camera.projectionMatrixInverse.clone(); camera.updateMatrixWorld(); camera.getWorldDirection(cw);
    const D = Math.max(0.4, F ? (F[0] - p0.x) * cw.x + (F[1] - p0.y) * cw.y + (F[2] - p0.z) * cw.z : p0.distanceTo(controls.target)), A = shot.blur * 0.024 * D; lensR.setFromMatrixColumn(camera.matrixWorld, 0); lensU.setFromMatrixColumn(camera.matrixWorld, 1);
    const was = posing; lensOn = true; posing = true;
    try {
      for (let i = 0; i < n; i++) { const r = A * Math.sqrt((i + 0.5) / n), a = i * 2.399963, x = r * Math.cos(a), y = r * Math.sin(a); camera.position.copy(p0).addScaledVector(lensR, x).addScaledVector(lensU, y);
        const e = camera.projectionMatrix.copy(P0).elements; e[8] -= e[0] * x / D; e[9] -= e[5] * y / D; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); advance(0, 0, 0, 0); g.globalAlpha = 1 / (i + 1); g.drawImage(canvas, 0, 0, W, H); }
    } finally { camera.position.copy(p0); camera.projectionMatrix.copy(P0); camera.projectionMatrixInverse.copy(I0); lensOn = false; posing = was; g.globalAlpha = 1; }
  }
  function unveil() { if (veil) veil.style.display = 'none'; window.clearTimeout(veilT); if (shot.on && shot.blur > 0.01) veilT = window.setTimeout(preview, 300); }
  function preview() {
    if (!alive || !shot.on || shot.blur <= 0.01) return; if (steering || rig.active || rig.moving || glide || pressShot) { veilT = window.setTimeout(preview, 200); return; }
    if (!veil) { veil = document.createElement('canvas'); veil.className = 'lab-veil'; veil.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none'; canvas.insertAdjacentElement('afterend', veil); }
    if (veil.width !== canvas.width || veil.height !== canvas.height) { veil.width = canvas.width; veil.height = canvas.height; } const g = veil.getContext('2d'); if (!g) return;
    lensed(g, veil.width, veil.height, 24); veil.style.display = 'block';
  }
  const onShotMove = () => { if (shot.on) unveil(); };
  /** Photo mode on or off: everything stands still while it is on. */
  function photoMode(on: boolean) {
    if (on === shot.on) return; shot.on = on; tick = 0;
    if (on) { if (cine.mode !== 'free') camMode('free'); setTempo(0); for (const e of ['pointerdown', 'wheel'] as const) canvas.addEventListener(e, onShotMove, { passive: true }); window.addEventListener('keydown', onShotMove); window.addEventListener('resize', onShotMove); unveil(); }
    else { for (const e of ['pointerdown', 'wheel'] as const) canvas.removeEventListener(e, onShotMove); window.removeEventListener('keydown', onShotMove); window.removeEventListener('resize', onShotMove); shot.focus = null; window.clearTimeout(veilT); if (veil) veil.style.display = 'none'; }
  }
  function photoSet(o: { blur?: number; focus?: null }) { if (o.blur !== undefined) shot.blur = Math.min(1, Math.max(0, o.blur)); if (o.focus === null) shot.focus = null; tick = 0; unveil(); }
  function focusAt(e: PointerEvent) {
    const [o, d] = screenRay(e); let at: Vec3 | null = null;
    if (show) { if (pickShown(o, d)) at = [o[0] + d[0] * pickNear, o[1] + d[1] * pickNear, o[2] + d[2] * pickNear]; } else at = sim.raycast(o, d)?.point ?? null;
    if (!at && d[1] < -1e-3) { const k = -o[1] / d[1]; if (k > 0 && k < 400) at = [o[0] + d[0] * k, 0, o[2] + d[2] * k]; }
    if (at) { shot.focus = at; tick = 0; unveil(); }
  }
  function gliding(dt: number) {
    if (!glide) return; if (steering || rig.active || rig.walking || sim.held) { glide = null; return; } glide.k = Math.min(1, glide.k + dt / 1.5); const k = glide.k, e = k * k * k * (k * (6 * k - 15) + 10);
    camera.position.lerpVectors(glide.p0, glide.p1, e); controls.target.lerpVectors(glide.t0, glide.t1, e); if (k >= 1) glide = null;
  }
  let typed = '';
  const tell = (busy: string | null = null) => opts.onPlace?.({ id: stage!.id, busy, hour: stage!.air?.state.hour ?? 12, knobs: stage!.place?.knobs.map((k) => ({ ...k })) ?? [], acts: stage!.place?.acts ?? [], sea: stage!.kind?.sea, touch: touching });
  // Out in the open the physics gets the lie of the land, and water finds its level by it: where the land falls away a flood lies lower, and over the sea it comes in on top of the sea.
  const dry = -1e6, lieOf = (x: number, z: number) => stage!.place?.land.height(x, z) ?? 0, rest = (x: number, z: number) => { const h = (lieOf(x, z) * 2 + lieOf(x + 5, z) + lieOf(x - 5, z) + lieOf(x, z + 5) + lieOf(x, z - 5)) / 6; return Math.max(Math.min(h, 0), stage!.place!.water?.(x, z, true) ?? dry); }, calm = createCalm(sim, createDisplacer({ MATERIALS, SOLIDS } as never));
  // How high what stands here reaches, in steps of a storey and a half: shadows are read from further up then, and one can go further back to see all of it.
  const cover = { top: 16, near: 1 }; let tall = 0;
  function measure() {
    const lifts = hazard?.crane ?? null; let h = 0; for (const o of sim.objects) if (!isChunk(o) && !o.held && o.wp[1] > 9 && (o.links.length || o.cl.anchored)) h = Math.max(h, sim.worldHalfHeight(o) + o.wp[1] - (stage!.on ? lieOf(o.wp[0], o.wp[2]) : 0)); h = h > 11 ? Math.min(66, Math.ceil(h / 6) * 6) : 0;
    if (h !== tall) { tall = h; stage!.tall = h; shaken = 3; } if (!rig.walking) controls.maxDistance = Math.max(stage!.kind?.view ? 110 : 40, tall * 2.7, lifts ? 150 : 0);
    stage!.wide = lifts ? Math.max(...lifts.all.map((p) => hyp2(p[0], p[2]))) + 3 : 0; if (stage!.on) return; const c = sun.shadow.camera, over = Math.max(0, tall - 9), k = { left: -24, right: 18, top: cover.top + over * 0.58, bottom: -13, near: cover.near - over, far: 54 };
    // (a crane stands further off and reaches higher than anything on the slab: its shadow is wanted too)
    if (lifts) { const z = new THREE.Vector3().copy(sun.position).sub(sun.target.position).normalize(), x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = new THREE.Vector3().copy(z).cross(x); for (const p of lifts.all) { va.set(p[0], p[1], p[2]).sub(sun.position); const X = va.dot(x), Y = va.dot(y), Z = -va.dot(z); k.left = Math.min(k.left, X - 1.5); k.right = Math.max(k.right, X + 1.5); k.bottom = Math.min(k.bottom, Y - 1.5); k.top = Math.max(k.top, Y + 1.5); k.near = Math.min(k.near, Z - 4); k.far = Math.max(k.far, Z + p[1] / Math.max(0.2, z.y) + 4); } }
    if (Object.entries(k).some(([q, x]) => Math.abs((c as unknown as Record<string, number>)[q] - x) > 0.01)) { Object.assign(c, k); c.updateProjectionMatrix(); shaken = 3; }
  }
  let marked = 1; const lamps = createLamps(THREE, scene, kits, () => quality === 'max');
  let dusk: { on: boolean; ok: boolean } | null = null;      // with the lamps on everything takes other shaders than without: those are made first
  const lampsReady = (on: boolean) => { if (!dusk || dusk.on !== on) { const d: { on: boolean; ok: boolean } = { on, ok: false }; dusk = d; void warmer.warm(null, { lamps: on }).then(() => { d.ok = true; }); } return dusk.ok; };
  // the lamps of what has been built come on as it gets dark; in the lab they always glow
  function evening(stirred: boolean) { const a = stage!.on ? stage!.air : null, night = a ? (a.uniforms.uLamp.value as number) : 0; lamps.update(night, sim, camera, stirred, lampsReady); light.lamps = Math.PI * night; if (a) { kits.dim(0.30 / stage!.exposure + 3.4 * night, Math.min(1, 1.1 / stage!.exposure)); const b = a.uniforms.uBulb.value as THREE.Vector4[]; for (let i = 0; i < 6; i++) { const l = lamps.bulbs[i]; if (l) b[8 + i].set(l.x, l.y, l.z, l.w); else b[8 + i].w = 0; } const f = effects.blaze, q = f.position; (a.uniforms.uBlaze.value as THREE.Vector4).set(q.x, q.y, q.z, f.intensity > 0.002 ? f.intensity / Math.PI * 3 : 0); } else kits.dim(3.2, 1);
    const k = a ? 0.8 / stage!.exposure : 1; if (k !== marked) { marked = k; (frameBox.material as THREE.LineBasicMaterial).color.set(0x2563eb).multiplyScalar(k); (arrows.material as THREE.MeshBasicMaterial).color.set(0xb5179e).multiplyScalar(k); } }
  function settleIn() { const h = stage!.place ? lieOf : null; sim.setLand(h); debris.setLand(h); landed = null; }
  // The place as the helper beside the page is told of it (sim.worker.ts): the land on the grid the physics lays over it, and where water comes to rest and stands, on a coarser one.
  let landed: { where: string; land: LandGrid } | null = null;
  function landNow(): { where: string; land: LandGrid | null } {
    const here = stage!.place; if (!here) return { where: '', land: null }; const where = `${stage!.id}|${here.knobs.map((k) => k.value).join(',')}`; if (landed?.where === where) return landed;
    const n = 300, size = 350, m = 140, H = new Float32Array((n + 1) * (n + 1)), R = new Float32Array((m + 1) * (m + 1)), W = here.water ? new Float32Array((m + 1) * (m + 1)) : null;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) H[j * (n + 1) + i] = lieOf((j / n - 0.5) * size, (i / n - 0.5) * size);
    for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) { const x = (j / m - 0.5) * size, z = (i / m - 0.5) * size; R[j * (m + 1) + i] = rest(x, z); if (W) W[j * (m + 1) + i] = here.water!(x, z, true); }
    return (landed = { where, land: { n, size, H, m, R, W } });
  }
  async function go(id: string | null): Promise<boolean> {
    if (id === stage!.id && !stage!.busy) return true; tell(id ?? 'lab');
    try {
      if (!await stage!.go(id)) return false; touching = false; controls.mouseButtons.RIGHT = THREE.MOUSE.PAN; settleIn(); const v = stage!.kind?.view; measure(); if (v) overlook(v.turn, v.up, v.fill); else overlook(); shaken = 3;
      if (id) await drawnOnce(10); if (stage!.id !== id) return false; tell(); return true;      // (the first few pictures of a place take the graphics card seconds, while it gets its shaders ready: the curtain stays down for those)
    } catch (e) { console.error('3D Lab: that place did not open.', e); opts.onToast('That place could not be loaded. Check the connection and try again.', 'bad'); tell(); return false; }
  }
  const toMeadow = () => { const back = stage!.id === 'hill'; void go(back ? null : 'hill').then((ok) => { if (ok) opts.onToast(back ? 'Back in the lab.' : 'You found the hill.', 'ok'); }); };
  let damage = { broken: 0, loose: 0, glass: 0, burnt: 0, gone: 0 };
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  function summary() {
    const d = damage, out = [d.broken && plural(d.broken, 'part broke', 'parts broke'), d.loose && plural(d.loose, 'fixing let go', 'fixings let go'), d.glass && plural(d.glass, 'pane of glass went', 'panes of glass went'),
      d.burnt && plural(d.burnt, 'part burnt away', 'parts burnt away'), d.gone && plural(d.gone, 'part was carried off', 'parts were carried off')].filter(Boolean) as string[];
    return out.length ? names(out) + '.' : 'Nothing broke.';
  }
  // The scene as it stood when a simulation was started, so that Reset can put it back.
  let saved: Saved | null = null;
  function restore(s: Saved): Part[] {
    doctor.settle(); dismiss(); sim.clear(); debris.clear(); effects.clear(); selected = hovered = null; picked = false; shaken = 3; return loadScene(sim, s);
  }
  let savedShot: Shot | null = null, mended: Shot | null = null;      // the same as a step; and how it was before Auto fix put anything in
  const hist = createHistory({ sim, whole: restore, repaint, picked: () => (picked && selected && sim.objects.includes(selected) ? selected : null), pick: (o) => { selected = o; picked = !!o; hovered = null; }, changed: () => { shaken = 3; tick = 0; measure(); } });
  // Back to how it stood before the last disaster. That is the same as taking back the disaster and all that was done after it. A camera that had gone along with the crane goes home again.
  const wrecked = () => !!savedShot && hist.era !== savedShot.era;
  function reset(): boolean {
    if (!savedShot) return false; const was = savedShot, h = away; doctor.close(); savedShot = was; saved = was.state; hist.until(was, 'Reset scene'); goOn(); if (h) { glide = { p0: camera.position.clone(), p1: h.p, t0: controls.target.clone(), t1: h.t, k: calmly() ? 0.999 : 0 }; away = null; } return true;
  }
  // after a step back or forward: if it is not known any more what Reset would go back to, the steps know
  const settled = () => { if (!savedShot) { savedShot = hist.lastTurn(); saved = savedShot?.state ?? null; } };
  const said = (text: string) => opts.onToast(text, 'ok', 'step'), small = (t: string) => t[0].toLowerCase() + t.slice(1);
  function undo() {
    if (cancel()) return; if (doctor.busy) { const n = hist.topShot(); doctor.close(); if (hist.topShot() === n) return; } coated = null; const name = hist.top(); if (!name) { said('There is nothing left to undo.'); return; }
    if (savedShot && hist.topShot() === savedShot) reset(); else hist.undo(); settled(); goOn(); said(`Undone: ${small(name)}.`);
  }
  function redo() { if (cancel() || doctor.busy || sim.hazard) return; coated = null; const name = hist.redo(); settled(); said(name ? `Done again: ${small(name)}.` : 'There is nothing to do again.'); }
  function stopSimulation() { if (show) { showEnd(); return; } goOn(); if (hazard && sim.hazard) { hazard.stop(); sim.hazard = null; opts.onToast(`${HAZARDS[hazard.kind].reveal ?? HAZARDS[hazard.kind].label} stopped. ${summary()}`, 'ok'); } }
  function simulate(kind: HazardKind, level: number, heading = 0) {
    // it is aimed at the selected part, or else at the biggest thing that has been built
    let at: Vec3 | null = null;
    const sel = picked && selected && sim.objects.includes(selected) ? selected : null;
    if (sel) { const t = sel.body.translation(); at = [t.x, 0, t.z]; }
    else {
      let best: Part[] = [];
      const done = new Set<Part>();
      for (const o of sim.objects) { if (done.has(o)) continue; const grp = sim.groupOf(o); grp.forEach((p) => done.add(p)); if (grp.length > best.length) best = grp; }
      if (best.length > 1) { at = [0, 0, 0]; for (const p of best) { const t = p.body.translation(); at[0] += t.x / best.length; at[2] += t.z / best.length; } }
    }
    if (kind === 'crane') { if (!sim.objects.length) { opts.onToast('There is nothing here to pick up yet.', 'warn'); return; } const a = openSide(at ?? [0, 0, 0], HAZARDS.crane.levels[level].h as number).turn * Math.PI / 180; heading = Math.round(Math.atan2(-Math.cos(a), -Math.sin(a)) * 180 / Math.PI); }      // (it stands on the far side, somewhat out of the way)
    launch({ kind, level, heading, at, seed: Math.floor(Math.random() * 1e9), title: `${HAZARDS[kind].reveal ?? HAZARDS[kind].label} · ${HAZARDS[kind].levels[level].name}` });
  }
  // ---------- the part that is watched while a disaster goes on ----------
  // Clicked during a simulation (or in what it left behind), a part shows everything there is to know about it, as it changes (sheet.ts). If it breaks, what it broke into is
  // listed with it: every piece with a sheet of its own, up to five; past that it only says how many there are.
  type Kin = Part & { of?: Part };                                  // of: the part it is a piece of, where a disaster is being shown (record.ts)
  const homes = new Map<number, Float32Array>(), links0 = new Map<number, number>(), traces = new Map<number, Trace & { at: number }>();
  let watch: { obj: Part; gone: boolean } | null = null, sameSim = false, traceAt = 0;
  function markStart() {
    homes.clear(); links0.clear(); traces.clear(); watch = null; for (const o of sim.objects) homes.set(o.id, Float32Array.of(o.wp[0], o.wp[1], o.wp[2], o.wr.x, o.wr.y, o.wr.z, o.wr.w));
    for (const l of sim.links) { links0.set(l.a.id, (links0.get(l.a.id) ?? 0) + 1); if (l.b) links0.set(l.b.id, (links0.get(l.b.id) ?? 0) + 1); }
  }
  const pieceLike = (o: Part) => isChunk(o) || (isMember(o) && o.piece), kinKnown = () => !!show || sameSim;
  const wholeId = (o: Kin): number => (show ? (o.of ?? o).id : pieceLike(o) ? rootOf(o) : o.id);
  const piecesOf = (id: number, but: Part | null) => sim.objects.filter((q) => q !== but && pieceLike(q) && wholeId(q) === id).sort((a, b) => b.mass - a.mass);
  function traceOf(o: Kin, now: number): Trace {
    let t = traces.get(o.id); if (!t) traces.set(o.id, (t = { home: homes.get(o.id) ?? homes.get(wholeId(o)) ?? null, speed: 0, peakSpeed: 0, peak: 0, links0: links0.get(o.id) ?? 0, at: now }));
    const v = show ? show.speedOf(o) : hyp3(o.pv[0], o.pv[1], o.pv[2]); if (now !== t.at || !show) t.speed = v; t.at = now; if (v > t.peakSpeed) t.peakSpeed = v; if (o.maxUtil > t.peak) t.peak = o.maxUtil; return t;
  }
  function liveNow(): Snapshot['live'] {
    if (!(show ? show.info.state !== 'loading' : sim.hazard || wrecked())) { watch = null; return null; }
    const now = show ? show.at : sim.time; if (now < traceAt - 0.3) traces.clear(); traceAt = now;      // (gone back in time: what was the most so far starts again)
    let o: Kin | null = selected && sim.objects.includes(selected) ? selected : null;
    if (o) watch = { obj: o, gone: false };
    else if (watch) { const w = watch.obj; if (sim.objects.includes(w)) { if (watch.gone) { selected = o = w; watch.gone = false; } else { watch = null; return null; } } else watch.gone = true; }
    if (!watch) return null;
    const hz = sim.hazard ? hazard : null, known = kinKnown(), w = watch.obj as Kin, id = wholeId(w), isPiece = !watch.gone && pieceLike(w);
    const rest = known || isPiece ? piecesOf(id, isPiece ? null : w) : [], many = rest.length > MOST_PIECES;
    let sheet: Sheet, whole: { name: string; can: boolean } | null = null, list: Part[] = [];
    if (watch.gone) { sheet = goneSheet(sheetOf(w, sim, hz, null), rest.length); list = rest; }
    else if (isPiece) { const n = rest.indexOf(w) + 1, name = isChunk(w) ? w.from.label : (w.of?.label ?? w.label); sheet = sheetOf(w, sim, hz, traceOf(w, now), rest.length > 1 ? { n: Math.max(1, n), of: rest.length, whole: name } : undefined); whole = { name, can: !!w.of }; }
    else { sheet = sheetOf(w, sim, hz, traceOf(w, now)); list = rest; }
    const graph = show ? show.series(watch.gone || !isPiece ? [w, ...rest] : [w, ...(w.of ? [w.of] : [])]) : null; if (graph && !watch.gone) { let top = 0; for (let k = 0; k <= Math.min(graph.length - 1, Math.floor(now)); k++) if (graph[k] > top) top = graph[k]; if (top > sheet.peak) sheet = { ...sheet, peak: top }; }
    const name = w.label;
    const pieces: Pieces | null = list.length ? { count: list.length, mass: list.reduce((a, q) => a + q.mass, 0), many, list: many ? [] : list.map((q, i) => sheetOf(q, sim, hz, traceOf(q, now), { n: i + 1, of: list.length, whole: name })) } : null;
    return { sheet, whole, pieces, graph, gone: watch.gone, at: now, total: show ? show.info.total ?? show.info.loaded : null };
  }
  /** Picks out a part by its number (one of the pieces listed, say); nothing: lets go of what is watched. */
  function pick(id: number | null) { if (id === null) { selected = null; watch = null; tick = 0; return; } const o = sim.objects.find((q) => q.id === id); if (o) { selected = o; picked = true; } tick = 0; }
  /** From a piece to the part it came off. */
  function pickWhole() { const o = selected as Kin | null; if (!o?.of) return; if (sim.objects.includes(o.of)) selected = o.of; else { selected = null; watch = { obj: o.of, gone: true }; } tick = 0; }
  function sheetNow(): string { const l = liveNow(); return l ? sheetText(l.sheet, l.pieces) : ''; }

  /** Crumbs come off at the moment of the show that is being shown: any that were kept from a time it went through these steps before go, and come off afresh. */
  function crumbsNow() { const t = sim.time; if (t > passT) debris.forget(passT, t); debris.time = t; passT = t; }
  /** After the picture was taken to another moment: what hangs in the air there. Flames and smoke are let burn for a moment out of sight, the dust of what broke in the seconds before is raised again, and the sky,
   *  the rain, the wet on the ground and the funnel are as far along as they were. (While the line of time is being held this is done lightly, picture by picture, and fully when it is let go.) */
  function mend(full: boolean) {
    const s = show; if (!s) return; const run = sim.hazard && hazard && !hazard.done ? hazard : null;
    if (full) { effects.clear(); effects.begin(lastRun?.at ?? [0, 0, 0]); }
    effects.snap(s.eased()); if (full) effects.echo(s.recent(15), run); for (let k = full ? 90 : 6; k > 0; k--) effects.update(run, sim, 0.05, 0);
    effects.snap(s.eased()); if (full) effects.dust.rush(36);
  }
  function showHold(on: boolean) { if (on === held4) return; held4 = on; tick = 0; if (!on && show) mend4 = 2; }
  function launch(l: Launch, stored?: Kept) {
    if (show) { opts.onToast('End or close the simulation that is running first.', 'warn'); return; }
    markStart(); sameSim = false;
    ahead4(); dismiss(); if (sim.frozen) sim.setFrozen(false);
    if (!tempo) tempo = 1; away = null;
    damage = { broken: 0, loose: 0, glass: 0, burnt: 0, gone: 0 }; savedShot = hist.take(); saved = savedShot.state; doctor.begin(l, savedShot.state, savedShot.ids); hist.push(l.title, savedShot); hist.turn();
    lastRun = l; if ((stored || (aheadForce ?? aheadOn)) && AHEAD.has(l.kind) && typeof Worker !== 'undefined') { beginShow(l, stored); return; }
    sameSim = true;
    hazard = createHazard(RAPIER, sim, { MATERIALS, SOLIDS }, { kind: l.kind as HazardKind, level: l.level, heading: l.heading, floorY: -PLATFORM.thick, at: l.at ?? undefined, seed: l.seed, still: stage!.place ? rest : undefined, trees: woods.list });
    sim.hazard = hazard; effects.begin(l.at ?? [0, 0, 0]); chase = null; if (hazard.crane) follow(l.at ?? [0, 0, 0]);
  }
  // ---------- a disaster worked out ahead ----------
  // The physics of it runs beside the page and stays ahead of the picture, which only has to show it. Until enough of it is there nothing moves.
  const AHEAD = new Set<string>(['earthquake', 'wind', 'storm', 'tornado', 'cars', 'landslide', 'flood', 'fire', 'crane', 'mystery', 'mystery2']);
  const practised = new Set<string>(); let cacheOn = false, mostKept = 2e9, lastShow: Replay | null = null;
  const sceneNow = (state: Saved) => { const enc = createShipper(() => undefined).keep(state); return { enc, raw: state, key: sceneKey(enc), soft: sim.soft, ...landNow() }; };
  function beginShow(l: Launch, stored?: Kept) {
    const first = [...sim.objects], at = l.at ?? [0, 0, 0] as Vec3, state = savedShot!.state; if (sim.held) cancel(); selected = hovered = null; picked = false; lastShow = null; debris.rebase(); passT = 0; held4 = false; turn4 = 0; mend4 = 0;
    try {
      const sc = sceneNow(state), drill = `${l.kind}|${quality}`, practise = !(cacheOn && practised.has(drill));
      const s = createReplay({ sim, enc: sc.enc, raw: sc.raw, key: sc.key, where: sc.where, land: sc.land, first, stored, practise, hazard: { kind: l.kind as HazardKind, level: l.level, heading: l.heading, floorY: -PLATFORM.thick, at: l.at ?? undefined, seed: l.seed, trees: woods.list }, preload: preload4, smart: smart4, simd: simd4, soft: sim.soft,
        ready: () => early4 && kits.coming === 0 && warmer.busy === 0, onInfo: (i) => { if (i.state === 'playing') practised.add(drill); if (show === s) opts.onShow?.(i); },
        // The picture is taken to another moment. The parts are as they were then (replay.ts). The crumbs that came off later are out of sight and those from before lie where they came to lie; what hangs in the air
        // (dust, smoke, flames, spray) is cleared and made anew for that moment (see `mend`); and what is counted is counted afresh.
        onJump: (by, first) => { passT = sim.time; debris.time = passT; if (first) debris.forget(-1, Infinity); debris.show(passT); effects.clear(); effects.begin(at); torrent.hush(); turn4 += by; mend4 = Math.max(mend4, 1); leapt4 = true; jumped4 = true; early4 = false; shaken = 3; damage = { broken: 0, loose: 0, glass: 0, burnt: 0, gone: 0 }; for (const ev of show?.past() ?? []) { const e = ev as (typeof sim.events)[number]; if (e.type !== 'crumble') tally(e); } },
        onPass: (dt) => { crumbsNow(); for (const ev of sim.events.splice(0)) scatter(ev); debris.step(dt, sim, null, ZERO3, s.solid); },
        onMissed: (t, ev) => { if (t > passT) debris.forget(passT, t); debris.time = t; passT = t; scatter(ev as (typeof sim.events)[number]); }, onSettled: () => { for (let k = 0; k < 30; k++) debris.step(1 / 15, sim, null, ZERO3, s.solid); },
        onOver: () => { if (show === s) showEnd(); },
        onFail: () => { if (show !== s) return; const again = lastRun; if (stored) { reset(); opts.onToast('This saved disaster could not be read.', 'warn'); return; } aheadOn = false; reset(); opts.onToast('This disaster is being worked out as it goes.', 'ok'); if (again) launch(again); } });
      craned4 = false; show = s; hazard = s.shown; sim.hazard = hazard; effects.begin(at); chase = null; opts.onShow?.(s.info);
      if (cacheOn && !stored) setTimeout(() => { if (alive && cacheOn) warmUp(simd4, sc); }, 4000);      // (the same building is set up beside the page again at once: if the disaster is run once more, it is there)
    } catch (e) { console.error('3D Lab: the disaster is worked out as it goes.', e); show = null; hazard = createHazard(RAPIER, sim, { MATERIALS, SOLIDS }, { kind: l.kind as HazardKind, level: l.level, heading: l.heading, floorY: -PLATFORM.thick, at: l.at ?? undefined, seed: l.seed, still: stage!.place ? rest : undefined, trees: woods.list }); sim.hazard = hazard; effects.begin(at); }
  }
  // Put by for later: everything that was written down of it, with its building and its end, in the visitor's own browser.
  async function showSave(): Promise<boolean> {
    const s = show ?? lastShow, l = lastRun; if (!s || !l) return false; if (s.card?.saved) { opts.onToast('This disaster is saved already.', 'ok', 'saved'); return true; }
    try {
      const room = await keptRoom().catch(() => ({ saved: 0, count: 0 })), when = new Date().toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      const c = await s.save({ kind: l.kind, level: l.level, title: l.title, name: `${l.title}, ${when}`, parts: savedShot?.state.parts.length ?? 0, launch: { kind: l.kind, level: l.level, heading: l.heading, at: l.at ?? null, seed: l.seed, title: l.title }, place: stage!.id }, mostKept - room.saved);
      opts.onToast(`Saved “${c.name}”. It is in the Projects tab, under Saved disasters.`, 'ok', 'saved'); if (typeof window !== 'undefined') window.dispatchEvent(new Event('lab-kept')); if (show === s) opts.onShow?.(s.info); return true;
    } catch (e) { opts.onToast(e instanceof Error && e.message ? e.message : 'It could not be saved.', 'warn', 'saved'); return false; }
  }
  async function playSaved(id: string): Promise<boolean> {
    if (show) { opts.onToast('End or close the simulation that is running first.', 'warn', 'show'); return false; }
    try {
      const c = await keptCard(id), sb = c && c.whole && c.v === VAULT_V ? await keptExtra(id, 'scene') : null; if (!c || !sb) throw new Error('This saved disaster cannot be shown any more.');
      const state = createReceiver(() => null).open(thaw(await unsqueeze(sb))) as Saved; if (show) return false;
      if ((c.place ?? null) !== stage!.id && !(await go(c.place ?? null))) throw new Error('The place this disaster happened at could not be opened.'); if (show) return false;      // (it is shown where it happened)
      const before = hist.take(); doctor.close(); dismiss(); if (sim.held) cancel(); sim.clear(); debris.clear(); effects.clear(); selected = hovered = null; picked = false; shaken = 3; loadScene(sim, state); hist.push('Open a saved disaster', before); syncViews();
      launch({ kind: c.launch.kind as HazardKind, level: c.launch.level, heading: c.launch.heading, at: c.launch.at, seed: c.launch.seed, title: c.launch.title } as Launch, c); return true;
    } catch (e) { opts.onToast(e instanceof Error && e.message ? e.message : 'This saved disaster could not be opened.', 'warn'); return false; }
  }
  // The disaster of a saved one once more, exactly as it was (the same strength, heading and chance), over what stands here now: so that the two can be shown side by side.
  async function likeSaved(id: string): Promise<boolean> {
    try {
      const c = await keptCard(id); if (!c || !c.whole) throw new Error('This saved disaster cannot be shown any more.'); const L = c.launch, r = lastRun;
      if (show && r && r.kind === L.kind && r.level === L.level && r.heading === L.heading && r.seed === L.seed && JSON.stringify(r.at ?? null) === JSON.stringify(L.at ?? null)) return true;
      if ((c.place ?? null) !== stage!.id) throw new Error('That disaster happened at another place. Go there first (Location tab).');
      if (!AHEAD.has(L.kind) || typeof Worker === 'undefined') throw new Error('This disaster cannot be compared.');
      if ((show || sim.hazard) && !reset()) return false; const was = aheadForce; aheadForce = true;
      try { launch({ kind: L.kind as HazardKind, level: L.level, heading: L.heading, at: L.at, seed: L.seed, title: L.title } as Launch); } finally { aheadForce = was; } return !!show;
    } catch (e) { opts.onToast(e instanceof Error && e.message ? e.message : 'That could not be compared.', 'warn'); return false; }
  }
  const camGet = () => ({ p: camera.position.toArray(), t: controls.target.toArray() });
  function camSet(p: number[], t: number[]) { if (rig.walking || p.length < 3 || t.length < 3) return; glide = null; camera.position.set(p[0], p[1], p[2]); controls.target.set(t[0], t[1], t[2]); rig.update(0); }
  // To the end: the scene as it lies when everything has come to rest is put there for real, and the lab goes on from it.
  function showEnd() {
    const s = show; if (!s || ending4) return; ending4 = true; goOn();
    void s.toEnd().then((fin) => {
      if (show !== s) return; lastShow = s; const run = hazard!; for (const ev of s.unseen()) { const e = ev as (typeof sim.events)[number]; if (e.type !== 'crumble') tally(e); } s.close(); show = null; ending4 = false; sim.hazard = null; sim.clear(); debris.clear(); effects.clear(); selected = hovered = null; picked = false; shaken = 3; tick = 0;
      loadScene(sim, fin.state); sim.faults.length = 0; for (const f of fin.faults) sim.faults.push(f); syncViews();      // (drawn as it lies before the screen that hid it goes) run.done = true; run.flow = null; run.water = null; run.air = null; run.rain = 0; run.vortex = null; run.flames = null; run.ufos = undefined; run.crane = undefined;
      opts.onShow?.(null, HAZARDS[run.kind].reveal ?? HAZARDS[run.kind].label); opts.onToast(`${HAZARDS[run.kind].reveal ?? HAZARDS[run.kind].label} over. ${summary()}`, 'ok'); measure();
    });
  }
  function showClose() { if (!show) return; if (reset()) opts.onToast('Simulation closed. Everything is as it was before.', 'ok', 'step'); else dismiss(); }
  function showAgain() { const l = lastRun; if (!l || !savedShot) return; if (show) { goOn(); if (show.again()) return; reset(); launch(l); return; } const kept = lastShow?.card?.saved ? lastShow.card : undefined; if (wrecked()) reset(); launch(kept ? l : { ...l, seed: (Math.random() * 0x7fffffff) | 0 }, kept); }      // (what was only just watched is run anew, and comes out a little differently; one that is kept is the same again)
  const calmly = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // a close look at one spot, from outside the building it is on
  function goTo(p: Vec3, from: Vec3) {
    const c = camera.position, t = controls.target, a = va.set(p[0] - from[0], 0, p[2] - from[2]); if (a.length() < 0.8) a.set(c.x - t.x, 0, c.z - t.z); a.normalize(); const b = vb.set(c.x - t.x, 0, c.z - t.z).normalize(); if (a.dot(b) > 0.2) a.lerp(b, 0.5).normalize(); const far = 6.2, up = p[1] > 2.4 ? 3.4 : 2.1;
    const to = new THREE.Vector3(p[0] + a.x * far, Math.max(p[1] + up, 1.3), p[2] + a.z * far); if (rig.walking) rig.walk(false); if (calmly()) { camera.position.copy(to); t.set(p[0], p[1], p[2]); return; } glide = { p0: c.clone(), p1: to, t0: t.clone(), t1: new THREE.Vector3(p[0], p[1], p[2]), k: 0 };
  }
  const sound = createSound('/sounds'), listener = createListener({ sound, sim, camera, keyOf: (m) => matKey.get(m) ?? '', where: () => { const a = stage!.on ? stage!.air : null; if (!a) return null; const w = stage!.place!.knobs.find((k) => k.id === 'waves' || k.id === 'sea'); return { id: stage!.id!, hour: a.state.hour, wind: a.state.wind[2], sea: w ? (w.value - w.min) / Math.max(1e-6, w.max - w.min) : 0 }; } });
  const marks = createMarks(THREE, scene), hardware = createHardware(THREE, scene, kits, (l) => warmer.warm(l, {})), lifter = createCraneView(THREE, scene, kits, (l) => warmer.warm(l, {}));
  const doctor = createDoctor({ sim, marks, pins: opts.pins, place: (el, p, lift) => place(el, p, lift), back: () => { if (!savedShot) return { parts: [], links: [] }; if (wrecked()) hist.until(savedShot, 'Reset scene'); return hist.here(savedShot); }, launch, keep: () => { if (mended) hist.push('Auto fix', mended); mended = null; saved = savedShot = null; }, look: (parts) => glideTo(parts), goTo, changed: () => { tick = 0; shaken = 3; }, still: calmly });
  // where the pointer is, for grass that parts and sand that takes a line
  const hand = { at: new THREE.Vector2(), on: false, down: false, busy: () => dragging || (!controls.enabled && !onGround) };
  const onHand = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); hand.on = e.type !== 'pointerleave' && (e.pointerType !== 'touch' || onGround); hand.down = (e.buttons & 1) > 0 && (onGround || e.type !== 'pointerup'); hand.at.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); };
  canvas.addEventListener('pointermove', onHand); canvas.addEventListener('pointerleave', onHand); canvas.addEventListener('pointerdown', onHand); canvas.addEventListener('pointerup', onHand);
  let last = performance.now(), toll = 0, tick = 0,                       // (toll: what a second of physics has been costing, in ms)
    raf = 0, sunWas = NaN, bitsWere = 0, slips = 0;
  let manual = false, post: (() => void) | null = null;
  // resolves once so many more frames have been drawn (at once when something else drives the lab, as the checks do)
  let owed = 0, paid: (() => void) | null = null; const drawnOnce = (n: number) => (manual ? Promise.resolve() : new Promise<void>((r) => { paid?.(); owed = n; paid = r; }));
  function frame(now: number) {
    if (!alive) return; if (paid && owed-- <= 0) { const f = paid; paid = null; f(); }
    // Nothing has moved for a while and nobody is touching anything: some twenty pictures a second do then, and the card and the processor rest. (Whatever is still in motion, a flame, say, goes on looking right.)
    const quiet = still4(now); if (quiet && now - last < 46) { raf = requestAnimationFrame(frame); return; }
    const gap = now - last; last = now; resting = quiet || restedLast; restedLast = quiet; if (!manual) live(gap, now);
    raf = requestAnimationFrame(frame);
  }
  let resting = false, restedLast = false, touched = performance.now(); const touch4 = () => { touched = performance.now(); }, SIGNS = ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'touchstart', 'touchmove', 'resize', 'focus', 'dragover'] as const;
  for (const e of SIGNS) window.addEventListener(e, touch4, { passive: true, capture: true });
  function still4(now: number): boolean {
    if (cine.mode !== 'free' || sim.hazard || hazard?.flow || sim.held || debris.busy || rising || swap || wanting || glide || chase || rig.moving || rig.active || steering || stage!.on || stage!.busy || doctor.busy || pics.coming > 0 || kits.coming > 0 || warmer.busy > 0 || (tempo > 0 && tempo < 1) || sim.midway || torrent.murk) moved4 = now;
    if (sim.hazard) stormy = now; return now - stormy > 12000 && now - moved4 > 1500 && now - touched > 1500;
  }
  // How fast time goes. Slower than it really does, every step of a sixtieth of a second is spread over so many more pictures, and what is drawn glides from one to the next.
  let tempo = 1; const setTempo = (x: number) => { if (!show) x = Math.min(x, 1); if (x === tempo) return; if (x > 0 && !tempo) taken4 = waited = 0; tempo = x; tick = 0; }, goOn = () => { if (tempo !== 1) setTempo(1); };
  let ripe = false, waited = 0, lasts = 0;                   // the next step has been worked out; pictures since the last one was shown; and how many it is to stay
  function live(gap: number, now: number) {
    const began = performance.now(); let dt = Math.max(0, Math.min(gap / 1000, 0.1));       // (the first frame may carry a time from before the lab was there)
    // A picture is due every time the screen is drawn anew. What is left of that time when everything else is done goes to the physics, and as long as that is enough all of it happens as fast as it
    // really does. When hundreds of pieces are in motion and it is not, the lab does not fall behind and then stutter to catch up: a step is spread over as many pictures as it needs and what is seen
    // glides from one to the next, so that it goes on smoothly, in slower motion if need be. Only when that would be much too slow are pictures given up for it.
    const eye = dt; if (!resting) { if (gap < 400) gapAvg += (gap - gapAvg) * 0.05; dustLoad.heavy = gapAvg > 19; pace(gap - sums, now); if (gap < 400) others += (gap - sums - others) * 0.12; beatOf(gap); } const share = shareOf(toll / 60);
    if (!sim.midway && !ripe) { const w = toll / 60, was = slow; slow = (tempo > 0 && tempo < 1) || (slow ? w > 0.7 * share : w > 1.2 * share); if (slow && !was) { spread = clamp(w / share, 1, 12); taken4 = waited = 0; } }
    try {
      if (!show && tempo > 1) tempo = 1;
      if (show?.lull) { show.step(0); sums = 0; return; }      // (nothing to draw while it is being worked out: the processor is the helper's)
      if (show && mend4) { mend(mend4 > 1 || !held4); mend4 = 0; }
      if (show) { const r = show.step(tempo && !held4 ? dt * tempo : 0); if (hazard?.crane && !chase && !craned4 && r.dt > 0) { craned4 = true; follow(lastRun?.at ?? [0, 0, 0]); } showNews = r.news || r.dt === 0 || jumped4; jumped4 = false; slow = r.dt > 0 && r.by < 0.999; spread = slow ? 1 / r.by : 1; lasts = 0; sums = 0; advance(r.dt, r.dt, 0, eye); return; }
      if (!tempo) { sums = 0; advance(0, 0, 0, eye); return; }
      const one = Math.max(1 / 60, sim.pace); lasts = tempo < 1 ? clamp(one / Math.max(1e-3, dt * tempo), 1, 60) : 0;
      if (slow) {
        const d = one / Math.max(spread, lasts); fresh4 = false; advance(d, d, share, eye);
        // (what is left of its time once a step has been shown goes into the next one: two thirds of a step more or less in every picture add up)
        if (fresh4 && tempo === 1 && slow && !ripe) { const left = share - sums, t = performance.now(); if (left > 1.5) { ripe = sim.slice(one, left); spent += performance.now() - t; sums += performance.now() - t; if (ripe) { toll += (spent / one - toll) * 0.2; taken4 += left / share; spread += (taken4 - spread) * 0.3; taken4 = spent = 0; } else taken4 += left / share; } }
      } else { if (toll > 0) dt = Math.min(dt, Math.max(1 / 60, Math.max(22, share) / toll)); patient = Math.max(20, 1.7 * toll * dt); advance(dt); patient = 0; if (dt > 0 && !slow) toll += (sums / Math.min(dt, 0.05) - toll) * (toll ? 0.2 : 1); }
      const mine = performance.now() - began - sums; if (mine < 200) drawing += (mine - drawing) * 0.1;
    } catch (e) { patient = 0; if (slips++ < 5) console.error('3D Lab: a frame went wrong.', e); }      // (one frame lost, and not the lab)
  }
  // How often the screen is drawn anew, ms: the shortest that pictures have lately been apart.
  const gaps4 = new Float32Array(90).fill(16.7); let gapN = 0, beat4 = 16.7, drawing = 8, patient = 0, fresh4 = false;
  function beatOf(gap: number) { gaps4[gapN++ % gaps4.length] = gap; if (gapN % 30) return; const l = Float32Array.from(gaps4).sort(); beat4 = clamp(l[9], 4, 16.8); }
  // How much of a picture the physics may have, when a step takes it `w` ms. drawing: what everything else takes, measured by the clock and not by when the next picture came: some of that is waiting.
  function shareOf(w: number): number {
    const card = busyCard() ? Math.max(drawing, gov.gpuMs) : drawing; let best = 0; for (let k = 1; k * beat4 < 27; k++) { const T = Math.max(k * beat4, card), left = T - drawing - 2.6; if (left < 3) continue; best = left; if (left / Math.max(w, 0.1) * 16.7 / T >= 0.5) return clamp(left, 3, 24); }
    return clamp(Math.max(best, 26 - others, 0.55 * others), 7, 20);
  }
  const under: Vec3 = [0, 0, 0]; let others = 12, gapAvg = 16;          // what a picture takes without the physics, ms
  let spread = 3, taken4 = 0, spent = 0;      // how many pictures one step has been taking, how many this one has taken so far, and how much time
  // While a disaster worked out ahead is shown, what goes into water that is simply there (the sea, a lake) still makes its splash: the floating itself was worked out with the rest.
  const dipped = new Map<number, { y: number; wet: boolean }>();
  function dips(here: NonNullable<typeof stage>['place'] & object, dt: number) {
    for (const o of sim.objects) {
      if (o.held || o.ghost || o.cl.anchored) continue; const was = dipped.get(o.id), y = o.wp[1], top = here.water!(o.wp[0], o.wp[2]), wet = top > -5e5 && y - 0.3 * Math.min(o.half[0], o.half[1], o.half[2]) < top;
      if (was && wet && !was.wet) { const v = (was.y - y) / dt; if (v > 0.8) here.splash?.([o.wp[0], top, o.wp[2]], Math.min(2.5, Math.hypot(o.half[0], o.half[1], o.half[2])), v); }
      if (was) { was.y = y; was.wet = wet; } else dipped.set(o.id, { y, wet });
    }
    if (dipped.size > sim.objects.length + 400) { const live = new Set(sim.objects.map((o) => o.id)); for (const id of dipped.keys()) if (!live.has(id)) dipped.delete(id); }
  }
  // One frame of the lab: dt of physics, fx of weather and particles (they differ only when something is filming it in slow motion). ms: the physics may take no longer than that of
  // this picture, and goes on with the same step of a sixtieth of a second in the next; dt is then how much of it this picture stands for.
  const prof: Record<string, number> = {}, cur: Record<string, number> = {}; let pt = 0; const mk = (n: string) => { const t = performance.now(); cur[n] = (cur[n] ?? 0) + t - pt; pt = t; };      // (where a picture's time goes: a running average, in ms, kept for looking at)
  function advance(dt: number, fx = dt, ms = 0, eye = fx) {
    renderer.toneMappingExposure = stage!.on ? stage!.exposure : 0.8; const t0 = performance.now(), here = stage!.place, whole = ms ? Math.max(1 / 60, sim.pace) : dt; let news = true; sim.coarse = slow || toll > 900; if (!ms && !show) { sim.finish(); slow = false; } if (here?.water && show) { if (showNews && dt > 0) dips(here, dt); } else if (here?.water && dt > 0 && !(ms && sim.midway)) { const f = sim.hazard && hazard ? hazard.flow : null; calm(whole, f ? (x, z) => { const X = x - f.centre[0], Z = z - f.centre[2], s = X * f.dir[0] + Z * f.dir[2] - f.s0, t = X * f.side[0] + Z * f.side[2] - f.t0; return s > 0 && t > 0 && s < f.nx * f.dx && t < f.ny * f.dx ? dry : here.water!(x, z); } : here.water, 1010, (p, size, speed) => here.splash?.(p, size, speed)); }
    pt = performance.now();
    if (show) news = showNews; else if (ms) { waited++; if (!ripe) { ripe = sim.slice(whole, ms); taken4++; spent += performance.now() - t0; if (ripe) { spread += (taken4 - spread) * 0.3; toll += (spent / whole - toll) * 0.2; taken4 = spent = 0; } } news = ripe && waited >= lasts - 0.5; if (news) { ripe = false; waited = 0; } fresh4 = news; } else {
      // (a step that takes much longer than they lately have, as when a wall comes apart: what is seen waits for it a picture or two, and the page does not)
      ripe = false; if (dt > 0) { if (!patient) sim.step(dt); else if (!sim.slice(dt, patient)) { slow = true; news = false; blend = 1; waited = 0; taken4 = 1; spread = 2; spent = performance.now() - t0; } }
    } sums = performance.now() - t0; const wide4 = Math.max(spread, lasts);
    mk('physics');
    // (the ground glides along with everything else)
    { const g = sim.groundAt(); if (!slow) { under[0] = g[0]; under[1] = g[1]; under[2] = g[2]; } else for (let k = 0, f = 1 / Math.max(1, (1 - (news ? 0 : blend)) * wide4); k < 3; k++) under[k] += (g[k] - under[k]) * f; }
    mk('ground');
    { const g = under; debris.step(dt, sim, sim.hazard && hazard && !(show && hazard.done) ? hazard.air : null, [g[0] - groundWas[0], g[1] - groundWas[1], g[2] - groundWas[2]], show ? show.solid : null); groundWas[0] = g[0]; groundWas[1] = g[1]; groundWas[2] = g[2]; }
    mk('debris');
    if (news && hazard && hazard.done && sim.hazard && !show) { sim.hazard = null; hazard.stop(); goOn(); opts.onToast(`${HAZARDS[hazard.kind].reveal ?? HAZARDS[hazard.kind].label} over. ${summary()}`, 'ok'); }
    const turned = fx + turn4; turn4 = 0; effects.update(sim.hazard && !(show && hazard?.done) ? hazard : null, sim, fx, turned); if (stage!.on) { const a = effects.air(); stage!.rained(a?.wet ?? 0, a?.rain ?? 0); } torrent.update(hazard && (sim.hazard || hazard.done) ? hazard.flow : null, fx, hazard?.kind === 'landslide', ZERO3, () => effects.skyLight(), slow ? 1 / Math.max(1, (1 - (news ? 0 : blend)) * wide4) : 1, turned);
    mk('effects');
    const g = under;
    platform.position.set(g[0], g[1] + 0.0015, g[2]); floor.position.set(g[0] - 5, g[1] - 0.001, g[2]);
    platform.visible = !sim.hazard && !stage!.on;   // the slab steps aside for a simulation or another scene; being paint, nothing stands on it
    if (news) { if (show) crumbsNow(); handleEvents(); if (dt > 0 && !show) listener.stepped(); } listener.frame(eye, tempo, sim.hazard && !show ? hazard : null, rig.walking);
    if (rising && rising.hold > 0) rising.hold -= fx; else if (rising) { rising.t += fx; shaken = 2; if (rising.t >= rising.end || sim.hazard || sim.held) rising = null; }
    if (news) { syncViews(); updateArrows(); updateStuds(); } else if (wanting) cutMore(); if (slow) glideViews(1 / wide4);
    mk('sync');
    if (hardware.update(sim.objects, sim.links, (o) => views.get(o.id)?.now ?? undefined, viewMode === 'material' ? null : (l) => (viewMode === 'util' ? ramp(l.util) : ZERO), camera.position) && sim.hazard) shaken = 2; if (lifter.update(hazard?.crane ?? null, lieOf)) shaken = 2; marks.update(Math.min(0.05, fx || 1 / 60), marked, canvas.height); doctor.update(sim.hazard ? 2 : 9);
    mk('hardware');
    const h = sim.held && sim.held.ghost ? sim.held : null;
    const f = h || (hovered && sim.objects.includes(hovered) ? hovered : selected && sim.objects.includes(selected) ? selected : null);
    frameBox.visible = !!f && !(h && !landing) && !posing;
    if (f) {
      frameBox.position.set(f.wp[0], f.wp[1], f.wp[2]); frameBox.quaternion.set(f.wr.x, f.wr.y, f.wr.z, f.wr.w);
      if (h && landing) frameBox.position.set(landing[0], landing[1], landing[2]);     // outline of where it will land
      frameBox.position.add(va.set(f.off[0], f.off[1], f.off[2]).applyQuaternion(frameBox.quaternion));
      frameBox.scale.set(f.half[0] * 2 + 0.03, f.half[1] * 2 + 0.03, f.half[2] * 2 + 0.03);
      (frameBox.material as THREE.LineBasicMaterial).opacity = f === h || f === hovered ? 0.95 : 0.45;
    }
    // The camera floats: when water rises over the place it looks from, it goes up with it. Only whoever steers it down there sees the murk below.
    if (!manual && !steering && !rig.active && !rig.moving) { const top = torrent.surface(camera.position.x, camera.position.z, 5) + 1.4; if (camera.position.y < top) camera.position.y += (top - camera.position.y) * (1 - Math.exp(-7 * fx)); }
    if (!lensOn) { gliding(eye); chasing(eye); cinema(eye); rig.update(eye); }
    // (the two lists of what is most loaded change slowly: they are worked out every fourth picture, and in between the same parts are checked to still be there)
    if (rising || doctor.busy) { ranked.weak = []; ranked.tens = []; ranked.at = -9; } else if (tick - ranked.at >= 4 || tick < ranked.at) { ranked.weak = weakest(); ranked.tens = tensest(); ranked.at = tick; }
    const weak = ranked.weak.filter((o) => sim.objects.includes(o)), tens = ranked.tens.filter((o) => sim.objects.includes(o)); if (news || !slow) updatePins(show ? [] : weak, show ? [] : tens);
    if (tick % 30 === 0) measure(); if (tick++ % (sim.hazard ? 10 : 6) === 0) {
      const sp = selected && sim.objects.includes(selected) ? selected : null;
      opts.onState({
        walking: rig.walking, count: sim.objects.length, drawn: drawn && lotOf(drawn.lot).length ? drawn.drawing : null, selected: sp ? sp.label : null, fixed: sp ? sim.links.filter((l) => l.a === sp || l.b === sp).length : 0, inspector: inspect(), live: liveNow(), cam: { mode: cine.mode, saved: cine.angles.length }, shot: { on: shot.on, blur: shot.blur, focused: !!shot.focus },
        weak: [...weak.map((o) => ({ label: o.label, where: `${along(o, o.maxK)} · ${fmt(o.sigma / 1e6, 1)} MPa ${o.mode}`, pct: Math.round(o.maxUtil * 100), tone: tone(o.maxUtil) })),
          ...sim.links.filter((l) => l.util > 0.03).map((l) => ({ label: `${l.count} ${l.fixing.name}`, where: `${l.a.label} to ${l.b ? l.b.label.toLowerCase() : 'the platform'} · ${fmt(Math.max(l.tension, l.shear) / 1000, 2)} kN`, pct: Math.round(l.util * 100), tone: tone(l.util) }))].sort((a, b) => b.pct - a.pct).slice(0, 3),
        fix: doctor.state(), found: doctor.found, last: doctor.title, steps: hist.steps, crowd: sp && plainOnly(sp) ? crowdOf(sp).length : 0, tempo, hazard: hazard ? { kind: hazard.kind, title: `${HAZARDS[hazard.kind].reveal ?? HAZARDS[hazard.kind].label} · ${hazard.level.name}`, canReset: !!saved, running: !!sim.hazard, readout: hazard.readout(), damage: { ...damage } } : null,
        tension: tens.map((o) => ({ label: o.label, where: `${faceOf(o)}, ${along(o, o.tensionK)}`, mpa: fmt(o.tension / 1e6, 1), pct: Math.round(o.tension / o.mat.strength * 100), tone: tone(o.tension / o.mat.strength) })),
      });
    }
    mk('state+pins');
    if (post) post();
    if (stage!.on) { stage!.point(hand.on && !hand.busy() ? hand.at : null, hand.down, fx); stage!.update(fx, shaken > 0 || !!sim.hazard || !!debris.busy || !!sim.held); } evening(shaken > 0 || !!sim.hazard || !!debris.busy || !!sim.held);
    seeRooms(eye); const open = renderer.toneMappingExposure; renderer.toneMappingExposure = open * used;
    // The sun's view of the scene, which the shadows are read from, is as much work as the picture itself. While nothing in it moves it is kept (and checked now and then all the same).
    { const s = sun.position, c = sun.shadow.camera, now = s.x + 3 * s.y + 7 * s.z + 11 * c.left + 13 * c.top + sun.target.position.x; if (now !== sunWas || sim.hazard || debris.busy || debris.count !== bitsWere) shaken = 2; sunWas = now; bitsWere = debris.count; renderer.shadowMap.autoUpdate = false; if ((shaken > 0 && !((slow || gapAvg > 19) && tick & 1)) || tick % 24 === 0) { shaken--; renderer.shadowMap.needsUpdate = true; } }
    mk('shadow/misc');
    govern(performance.now()); picture.set({ scale: posing ? 1 : STEPS[gov.at] });
    debris.flush(); { const some = pics.step(slow ? 1.5 : warmer.busy ? 3 : 5); warmer.step(slow || some ? 2.5 : 6); } gpuBegin(); const sent = performance.now(); twins.move(); crowd.move(); const vista = stage!.vista; if (effects.plain() && !torrent.murk) { if (vista) { effects.hide(true); picture.render(scene, camera, null, null, vista); effects.hide(false); const d = picture.depth(); if (d) effects.over(d); } else { renderer.setRenderTarget(null); renderer.render(scene, camera); } } else picture.render(scene, camera, effects.air(), torrent.murk, vista); gpuEnd(); { const ms = performance.now() - sent; gov.cpuMs += (ms - gov.cpuMs) * 0.08; } swatches.work();
    mk('render'); for (const k in cur) { prof[k] = (prof[k] ?? 0) + (cur[k] - (prof[k] ?? 0)) * 0.1; cur[k] = 0; }
    renderer.toneMappingExposure = open;
  }
  raf = requestAnimationFrame(frame);
  // The picture as it is, at up to 4K, without outlines. It is drawn that large once, and copied before the next one is.
  let posing = false;
  function photo(): Promise<Blob | null> {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return Promise.resolve(null); const long = Math.min(renderer.capabilities.maxTextureSize, quality === 'max' && !window.matchMedia('(pointer: coarse)').matches ? 3840 : 2560), k = Math.max(1, long / Math.max(w, h)), ratio = renderer.getPixelRatio();
    posing = true; renderer.setPixelRatio(1); renderer.setSize(2 * Math.round(w * k / 2), 2 * Math.round(h * k / 2), false); let made: Promise<Blob | null> = Promise.resolve(null);
    try {
      const c = shot.on && shot.blur > 0.01 ? document.createElement('canvas') : null, g = c ? ((c.width = canvas.width), (c.height = canvas.height), c.getContext('2d')) : null;
      if (c && g) { lensed(g, c.width, c.height, shot.samples); made = new Promise((r) => c.toBlob(r, 'image/png')); } else { advance(0, 0, 0, 0); made = new Promise((r) => canvas.toBlob(r, 'image/png')); }
    } finally { posing = false; renderer.setPixelRatio(ratio); resize(); advance(0, 0, 0, 0); } return made;
  }
  function still(w: number, h: number): string {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); if (!g) return ''; posing = true; try { advance(0, 0, 0, 0); } finally { posing = false; }
    const W = canvas.width, H = canvas.height, free = canvas.clientWidth > 600 ? (canvas.clientWidth - 250) / canvas.clientWidth : 1, X = W * free, k = Math.max(w / X, h / H), a = w / k, b = h / k; g.drawImage(canvas, (X - a) / 2, (H - b) / 2, a, b, 0, 0, w, h); return c.toDataURL('image/jpeg', 0.82);
  }
  // ---------- projects ----------
  async function open(st: Saved, name: string, place: string | null, hour?: number) {
    const was = hist.take(); goOn(); doctor.forget(); saved = savedShot = null; drawn = null; restore(st); hist.turn(); hist.push(`Open ${name}`, was); for (const q of st.parts) lots = Math.max(lots, q.lot ?? 0); measure(); if (place !== stage!.id) await go(place); else overlook(); if (hour !== undefined && stage!.on) { stage!.hour(hour); tell(); }
  }

  // a handle for automated checks and for poking at the simulation from the browser console
  (window as unknown as { __lab?: unknown }).__lab = { camMode, camSave, cine, photoMode, photoSet, shot, watch: pick, watchWhole: pickWhole, watched: liveNow, selId: () => selected?.id ?? null, ahead: (on: boolean, pre?: number, smart?: boolean) => { aheadForce = on; if (pre) preload4 = pre; if (smart !== undefined) smart4 = smart; }, sceneText: () => JSON.stringify(hist.take().state, (_k, x: unknown) => (typeof x === 'number' ? Math.round(x * 1e4) / 1e4 : ArrayBuffer.isView(x) ? Array.from(x as unknown as ArrayLike<number>, (n) => Math.round(n * 1e4) / 1e4) : x)), showSeek: (t: number) => show?.seek(t), showHold, cam: () => ({ p: camera.position.toArray(), t: controls.target.toArray(), max: controls.maxDistance }), show: () => show, showBack: (x = 5) => show?.back(x), showEnd, showClose, showAgain, prof, gpu: { info: gpu, gov, steps: STEPS }, packed, warmer, twins, crowd, design, generate, putDown, stage, go, rig, kinds: KINDS, surfacesOf, paintPart, surfaceAt, swatches, pics, swapping: () => !!swap, asleep: () => still4(performance.now()), loading: () => kits.coming > 0 || pics.coming > 0, light, eye: () => { seeRooms(9); return used; }, setDetail, get detail() { return quality; }, restart: () => { saved = savedShot = null; doctor.forget(); starter(); }, doctor, sound, hist, undo, redo, duplicate, nudge, cancel, setTempo, lookAt, photo, still, open, get tempo() { return tempo; }, pick: (o: Part | null) => { selected = o; picked = !!o; }, marks, hardware, effects, picture, kits, sim, camera, controls, renderer, scene, THREE, sun, hemi, floor, platform, views, build, simulate, stopSimulation, tick: advance, live: (gap: number) => { live(gap, performance.now()); return { slow, spread, toll, sums }; }, hold: (on: boolean) => { manual = on; }, setView: (m: ViewMode) => { viewMode = m; }, setPins: (on: boolean) => { pinsOn = on; }, setPost: (f: (() => void) | null) => { post = f; }, floorMat, studs, frameBox, get hazard() { return hazard; }, restore: () => { reset(); }, clear: () => { sim.clear(); debris.clear(); effects.clear(); selected = hovered = null; }, debris,
    mirror: (keep = 0.7, tint = 0x9aa0a8) => { const m = new Reflector(new THREE.CircleGeometry(120, 64), { textureWidth: 1280, textureHeight: 720, color: tint, clipBias: 0.003 }); m.rotation.x = -Math.PI / 2; m.position.set(-5, -PLATFORM.thick - 0.01, 0); scene.add(m); floorMat.alphaMap = null; floorMat.opacity = keep; floorMat.roughness = 0.6; floorMat.needsUpdate = true; floor.scale.setScalar(4); return m; } };

  const lab: Lab = {
    showBack: (sec = 5) => show?.back(sec), showSeek: (t) => show?.seek(t), showHold, showEnd, showClose, showAgain, showSave, playSaved, setCache: (on, gb) => { cacheOn = on; if (gb) mostKept = clamp(gb, 0.1, 64) * 1e9; if (!on) { coolDown(); practised.clear(); } }, setAhead: (on, pre, smart) => { aheadOn = on; if (pre) preload4 = clamp(pre, 5, 120); if (smart !== undefined) smart4 = smart; },
    spawn, turn, undo, redo, duplicate, cancel, setTempo, tickOnce: () => { if (!tempo) advance(1 / 60); }, setSound: (x) => sound.set(x), tempoNow: () => (held4 ? 0 : tempo), likeSaved, camGet, camSet, camMode, camSave, camClear, camGo, photoMode, photoSet, film: (fps = 60) => { try { return canvas.captureStream(fps); } catch { return null; } }, pick, pickWhole, sheetText: sheetNow, look: lookAt, resetCamera: () => { rig.walk(false); rig.reset(); controls.target.set(-4.8, 0.4, -0.4); camera.position.set(4.4, 9.0, 21.5); const v = stage!.kind?.view; if (v) overlook(v.turn, v.up, v.fill); else overlook(); rig.update(0); tell(); }, photo, still, open,
    scene: () => { const w = wrecked(); return { state: w ? saved! : saveScene(sim).state, wreck: w, place: stage!.id, hour: stage!.air?.state.hour ?? 12 }; },
    removeSelected: () => removePart(selected),
    attach, detach, place: placePrebuilt, putUp: async (what, clear) => await putDown(PREBUILT[what].build([0, 0, 0]), () => [], !!clear, `Add ${PREBUILT[what].label.toLowerCase()}`) !== 'full', fetchAhead, generate, takeAway: () => { if (drawn) { const was = hist.take(); wipe(lotOf(drawn.lot)); hist.push('Take the building away', was); } drawn = null; }, simulate, stopSimulation, expect: () => { if (aheadOn && !show) warmUp(simd4, cacheOn && !stage!.on && !sim.hazard ? sceneNow(saveScene(sim).state) : undefined); ahead4(); void carsAhead(); shadersAhead(); },
    setFrozen: (on) => { sim.setFrozen(on); opts.onToast(on ? 'Frozen. Nothing falls or moves: carry parts into place, attach them, then unfreeze to let the weight come on.' : 'Unfrozen. Gravity is back on.', 'ok'); },
    setView: (m) => { viewMode = m; },
    setPins: (on) => { pinsOn = on; },
    brush: (b, again) => { const was = !!brush; brush = b; if (b && again && coated?.stuff === again) for (const [o, id] of coated.list) if (sim.objects.includes(o)) paintPart(o, id, b.coats[again] ?? null); if (!b) { coated = null; over = null; press = null; canvas.style.cursor = ''; if (was) opts.onAim?.(null); } },
    unpaint: () => { coated = null; if (!/^Paint|finish$/.test(hist.top() ?? '')) return false; hist.undo(); return true; },
    swatch: (map, stuff, coat) => swatches.ask(map, stuff, coat),
    walk: (on) => { if (on && !rig.walking) { const c = camera.position, t = controls.target; const d = va.copy(c).sub(t).setY(0); if (d.length() > 14) { d.setLength(14); rig.walk(true, [t.x + d.x, 3, t.z + d.z]); } else rig.walk(true); } else rig.walk(on); }, stick: (x, y) => rig.stick(x, y),
    go, setHour: (h) => { stage!.hour(h); tell(); if (shot.on) unveil(); }, turnKnob: (id, v) => { stage!.turn(id, v); landed = null; tell(); }, actHere: (id) => { stage!.act(id); tell(); }, touchGround: (on) => { touching = on; controls.mouseButtons.RIGHT = on ? null as never : THREE.MOUSE.PAN; canvas.style.cursor = ''; tell(); },
    get detail() { return quality; }, setDetail: (d) => { chosen = true; setDetail(d); },
    // Reset scene: back to how it stood before the last simulation. Restart: the scene the lab opens with.
    reset: () => { if (reset()) opts.onToast('Back to how it was before the simulation.', 'ok', 'step'); else opts.onToast('Nothing to reset: no simulation has been run on this scene. Restart project starts again from the beginning.', 'ok'); },
    restart: () => { const was = hist.take(); goOn(); saved = savedShot = null; doctor.forget(); starter(); hist.push('Restart the project', was); opts.onToast('Project restarted. Undo brings back what you had.', 'ok', 'step'); },
    clear: () => { const was = hist.take(), n = sim.objects.length; goOn(); doctor.forget(); dismiss(); saved = savedShot = null; sim.clear(); debris.clear(); effects.clear(); selected = hovered = null; if (n) { hist.push('Clear all', was); opts.onToast('Everything is gone. Undo brings it back.', 'ok', 'step'); } },
    autofix: { open: () => { mended = null; return doctor.open(); }, mend: (id) => { mended ??= hist.take(); doctor.fix(id); }, undo: (id) => doctor.undo(id), point: (id, go) => doctor.point(id, go), again: () => doctor.again(), close: () => doctor.close() },
    dispose() {
      alive = false; cancelAnimationFrame(raf); if (show) { show.close(); show = null; } lastShow = null; coolDown(); sound.dispose();
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel); window.removeEventListener('keydown', onKey);
      canvas.removeEventListener('pointermove', onHand); canvas.removeEventListener('pointerleave', onHand); canvas.removeEventListener('pointerdown', onHand); canvas.removeEventListener('pointerup', onHand);
      canvas.removeEventListener('wheel', onWheel); canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('dblclick', onTwice); canvas.removeEventListener('pointerdown', onTap); canvas.removeEventListener('pointerup', onTap);
      media.removeEventListener('change', applyTheme); themeWatch.disconnect(); sizeWatch.disconnect(); rig.dispose(); controls.dispose();
      probe.remove(); opts.pins.replaceChildren();
      scene.traverse((n) => { if (n instanceof THREE.Mesh) n.geometry.dispose(); });
      THREE.Material.prototype.onBeforeCompile = untreated; light.dispose(); swatches.dispose(); pools.forEach((p) => p.dispose()); kits.dispose(); pics.dispose(); for (const e of SIGNS) window.removeEventListener(e, touch4, { capture: true }); debris.dispose(); torrent.dispose(); stage!.dispose(); effects.dispose(); picture.dispose(); pmrem.dispose(); renderer.dispose(); sim.free();
      warmer.dispose(); twins.dispose(); crowd.dispose(); hardware.drop(); lifter.drop(); delete (window as unknown as { __lab?: unknown }).__lab;
    },
  };
  // While a disaster that was worked out ahead is being shown, the scene is not the physics' own: nothing may be added to it, taken from it or moved in it until it is left.
  { const busy = (): boolean => { if (!show) return false; opts.onToast('End or close the simulation first.', 'warn', 'show'); return true; }, L = lab as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const k of ['spawn', 'turn', 'removeSelected', 'place', 'takeAway', 'setFrozen', 'attach', 'detach', 'redo', 'duplicate', 'tickOnce', 'unpaint', 'restart', 'clear']) { const f = L[k]; L[k] = (...a) => (busy() ? undefined : f(...a)); }
    for (const k of ['putUp', 'go']) { const f = L[k]; L[k] = (...a) => (busy() ? Promise.resolve(false) : f(...a)); }
    { const f = L.open; L.open = (...a) => (busy() ? Promise.resolve() : f(...a)); } { const f = L.brush; L.brush = (...a) => (a[0] && busy() ? undefined : f(...a)); } { const f = L.generate; L.generate = (...a) => (show ? Promise.reject(new Error('a simulation is running')) : f(...a)); }
    const fix = lab.autofix as unknown as Record<string, (...a: unknown[]) => unknown>; for (const k of ['open', 'mend', 'again']) { const f = fix[k]; fix[k] = (...a) => (busy() ? false : f(...a)); } }
  return lab;
}
