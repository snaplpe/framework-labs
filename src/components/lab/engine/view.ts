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
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { createSim, isMember, NS, PLATFORM, type Member, type Part, type Quat, type Vec3 } from './sim';
import { KINDS, MATERIALS, MEMBERS, SECTIONS, SOLIDS, isSolidKind, scaleSection, type MemberKind, type PartKind, type SolidKind } from './parts';
import { TEXTURES } from './textures';

export type ViewMode = 'material' | 'util' | 'tension';
export type Tone = 'ok' | 'warn' | 'bad';
export interface Row { label: string; value: string }
export interface Snapshot {
  count: number;
  selected: string | null;               // label of the selected part (the rotate bar acts on it)
  inspector: { eyebrow: string; name: string; status: string; tone: Tone; used: number; rows: Row[] } | null;
  weak: { label: string; where: string; pct: number; tone: Tone }[];
  tension: { label: string; where: string; mpa: string; pct: number; tone: Tone }[];
}
export interface LabOptions {
  canvas: HTMLCanvasElement;
  pins: HTMLElement;                     // overlay the engine fills with labels pinned to 3D points
  palette: () => HTMLElement | null;     // the parts panel: dropping a part back on it removes the part
  onState: (s: Snapshot) => void;
  onToast: (text: string, tone: Tone) => void;
}
// A part resized from its gear button: length in metres, and how much its height and width are stretched (loads: length, height, width).
export interface Custom { L?: number; scale?: [number, number, number] }
export interface Lab {
  spawn(kind: PartKind, e: { clientX: number; clientY: number; pointerId: number; target: EventTarget | null }, size?: Custom): void;
  turn(mode: 'yaw' | 'roll' | 'pitch', deg: number): void;
  removeSelected(): void;
  setView(mode: ViewMode): void;
  setPins(on: boolean): void;
  reset(): void;
  clear(): void;
  dispose(): void;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const fmt = (v: number, d = 1) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const tone = (u: number): Tone => (u < 0.5 ? 'ok' : u < 0.85 ? 'warn' : 'bad');

export async function createLab(opts: LabOptions): Promise<Lab> {
  const { canvas } = opts;
  await RAPIER.init();
  const sim = createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection });

  // ---------- renderer, camera, light ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.8;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  camera.position.set(6.4, 5.4, 10.8);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a96a2, 0.3));
  const sun = new THREE.DirectionalLight(0xfff3e2, 3.0);
  sun.position.set(5.5, 10, 4.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 34 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4;
  scene.add(sun);

  // ---------- materials (maps baked in Blender, see tools/lab) ----------
  // Maps load the first time a part that uses them is put down. Until they arrive the part shows the map's average colour.
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const texCache = new Map<string, { t: THREE.Texture; ready: boolean; wait: (() => void)[] }>();
  function tex(name: string, map: 'color' | 'normal' | 'orm', mirror: boolean, use: (t: THREE.Texture) => void) {
    const key = `${name}_${map}${mirror ? '~' : ''}`;
    let e = texCache.get(key);
    if (!e) {
      const made = { ready: false, wait: [] as (() => void)[], t: loader.load(`/textures/lab/${name}_${map}.webp`, () => { made.ready = true; made.wait.splice(0).forEach((f) => f()); }) };
      if (map === 'color') made.t.colorSpace = THREE.SRGBColorSpace;
      made.t.anisotropy = aniso;
      made.t.wrapS = /^(cfrp|checker|hessian|wovenpp)$/.test(name) ? THREE.RepeatWrapping : THREE.MirroredRepeatWrapping;     // a part made longer than its map mirrors it instead of showing a seam
      made.t.wrapT = mirror ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
      texCache.set(key, (e = made));
    }
    const entry = e;
    if (entry.ready) use(entry.t); else entry.wait.push(() => use(entry.t));
  }
  // red = ambient occlusion, green = roughness, blue = metalness
  const matCache = new Map<string, THREE.MeshStandardMaterial>();
  function pbr(name: string, o: { relief?: number; shine?: number; mirror?: boolean; ghost?: boolean; tint?: number } = {}): THREE.MeshStandardMaterial {
    if (name[0] === '#') return plain(parseInt(name.slice(1), 16), !!o.ghost, false);
    const key = `${name}|${o.relief ?? 1}|${o.shine ?? 1}|${o.mirror ? 1 : 0}|${o.ghost ? 1 : 0}|${o.tint ?? ''}`;
    let m = matCache.get(key);
    if (m) return m;
    const relief = o.relief ?? 1, metal = /steel|galv|stainless|alumin|iron|rebar|checker|lead/.test(name), tint = o.tint ?? 0xffffff;
    m = new THREE.MeshStandardMaterial({ color: TEXTURES[name]?.tint ?? 0x999999, roughness: metal ? 0.45 : 0.8, metalness: metal ? 0.9 : 0, envMapIntensity: o.shine ?? 1,
      transparent: !!o.ghost, opacity: o.ghost ? 0.5 : 1 });
    const mat = m, mirror = !!o.mirror;
    tex(name, 'color', mirror, (t) => { mat.map = t; mat.color.set(tint); mat.needsUpdate = true; });
    tex(name, 'normal', mirror, (t) => { mat.normalMap = t; mat.normalScale.set(relief, relief); mat.needsUpdate = true; });
    tex(name, 'orm', mirror, (t) => { mat.roughnessMap = mat.metalnessMap = mat.aoMap = t; mat.roughness = mat.metalness = 1; mat.needsUpdate = true; });
    matCache.set(key, m);
    return m;
  }
  const plain = (color: number, ghost: boolean, metal = true) => {
    const key = `#${color}|${ghost ? 1 : 0}|${metal ? 1 : 0}`;
    let m = matCache.get(key);
    if (!m) matCache.set(key, (m = new THREE.MeshStandardMaterial({ color, metalness: metal ? 1 : 0, roughness: metal ? 0.45 : 0.42, transparent: ghost, opacity: ghost ? 0.5 : 1 })));
    return m;
  };
  const glassMat = (ghost: boolean, edge: boolean, color: number) => {
    const key = `glass|${ghost ? 1 : 0}|${edge ? 1 : 0}|${color}`;
    let m = matCache.get(key);
    if (!m) matCache.set(key, (m = new THREE.MeshStandardMaterial({ color, metalness: 0, roughness: 0.03, envMapIntensity: 2.2,
      transparent: true, opacity: (edge ? 0.85 : 0.42) * (ghost ? 0.6 : 1), depthWrite: edge })));
    return m;
  };
  const stressMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 });

  // ---------- the platform and the lab floor ----------
  // Platform top: trowelled concrete with a painted survey grid, drawn once on a canvas.
  const PX = 200;                                         // texture pixels per metre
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
    g.fillText('Framework Labs  ·  platform 8 × 6 m  ·  grid 0.5 m', 30, h - 26);
    g.beginPath(); g.moveTo(30, h - 78); g.lineTo(30 + PX, h - 78); g.moveTo(30, h - 88); g.lineTo(30, h - 68); g.moveTo(30 + PX, h - 88); g.lineTo(30 + PX, h - 68); g.stroke();
    g.fillText('1 m', 30 + PX + 12, h - 68);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
    return t;
  })();
  const sideMat = new THREE.MeshStandardMaterial({ color: 0xa7adb6, roughness: 0.95 });
  const platform = new THREE.Mesh(new THREE.BoxGeometry(PLATFORM.x, PLATFORM.thick, PLATFORM.z),
    [sideMat, sideMat, new THREE.MeshStandardMaterial({ map: platformTop, roughness: 0.9 }), sideMat, sideMat, sideMat]);
  platform.position.y = -PLATFORM.thick / 2; platform.receiveShadow = true; platform.castShadow = true;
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
  const floor = new THREE.Mesh(new THREE.CircleGeometry(19, 64), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.y = -PLATFORM.thick; floor.receiveShadow = true;
  scene.add(floor);

  // The scene sits on the page's own background colour and follows the light / dark theme.
  const probe = document.createElement('span'); probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;color:hsl(var(--background))';
  canvas.parentElement?.appendChild(probe);
  function applyTheme() {
    const bg = new THREE.Color(getComputedStyle(probe).color || '#f4f6fa');
    scene.background = bg;
    const dark = bg.getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;
    floorMat.color.copy(bg).offsetHSL(0, 0, dark ? 0.05 : -0.045);
    scene.environmentIntensity = dark ? 0.42 : 0.5;
  }
  applyTheme();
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
  function solidLook(kind: SolidKind, dims: Vec3, ghost: boolean) {
    const K = SOLIDS[kind], sk = K.skin as { top: string; side?: string; end?: string; tint?: number; relief?: number; shine?: number };
    const names = K.shape === 'cyl' ? [sk.side ?? sk.top, sk.top, sk.top] : [sk.end ?? sk.side ?? sk.top, sk.end ?? sk.side ?? sk.top, sk.top, sk.top, sk.side ?? sk.top, sk.side ?? sk.top];
    const mats = names.map((n) => pbr(n.replace('!', ''), { relief: sk.relief, shine: sk.shine, tint: sk.tint, ghost }));
    const key = `${kind}|${dims.join('|')}`;
    let geo = solidGeo.get(key);
    if (!geo) {
      const size = (n: string) => TEXTURES[n.replace('!', '')] ?? { w: 1, h: 1 }, fit = (n: string) => n.endsWith('!');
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
          if (fit(n)) uv.setXY(i, a / da + 0.5, b / db + 0.5); else uv.setXY(i, (a + da / 2) / t.w + face * 0.37, (b + db / 2) / t.h + face * 0.23);
        }
      }
      solidGeo.set(key, geo);
    }
    return { geo, mats };
  }

  // How each kind of member is skinned: which material each surface gets and how the maps (laid out in metres) land on it.
  // Material slots: 0 the long surfaces, 1 the cut ends, 2 the narrow edges of a sheet, 3 the underside of a sheet.
  type UV = [number, number];
  type Edge = { m: number; uv(p: number[], run: number, x: number): UV };
  interface Look { mats: THREE.Material[]; ghost: THREE.Material[]; edge(a: number[], b: number[], perimeter: number): Edge; cap: { m: number; uv(p: number[]): UV } }
  const looks = new Map<MemberKind, Look>();
  function lookOf(kind: MemberKind): Look {
    let look = looks.get(kind);
    if (look) return look;
    const sk = KINDS[kind].skin, around = sk.panel || sk.paper ? 'true' : sk.around ?? 'mirror', mirror = around === 'mirror';
    const size = (n: string) => TEXTURES[n] ?? { w: 1, h: 1 };
    const make = (ghost: boolean): THREE.Material[] => {
      if (sk.glass) { const pane = glassMat(ghost, false, sk.tint ?? 0x9fd2c3), rim = glassMat(ghost, true, typeof sk.cap === 'number' ? sk.cap : 0x4f9c86); return [pane, rim, rim, pane]; }
      const face = pbr(sk.face, { relief: sk.relief, shine: sk.shine, mirror, ghost, tint: sk.tint });
      const cap = typeof sk.cap === 'number' ? plain(sk.cap, ghost) : pbr(sk.cap, { relief: sk.relief, ghost });
      const edge = sk.panel ? pbr(sk.panel.edge, { relief: sk.relief, shine: sk.shine, ghost, tint: sk.tint }) : face;
      return [face, cap, edge, sk.panel?.back ? pbr(sk.panel.back, { relief: sk.relief, shine: sk.shine, ghost }) : face];
    };
    const f = size(sk.face), c = typeof sk.cap === 'string' ? size(sk.cap) : { w: 1, h: 1 }, at = sk.capAt ?? [0, 0], v0 = sk.v0 ?? 0;
    let edge: Look['edge'];
    if (sk.paper)                                           // plasterboard: face paper on top, grey back paper underneath (the other half of the same map), paper-wrapped long edges
      edge = (a, b) => Math.abs(b[1] - a[1]) > 0.1 ? { m: 0, uv: (p, _r, x) => [x / 2.4, (a[0] > 0 ? 0 : 0.5) + (p[1] + 0.6) / 2.4] } : { m: 0, uv: (_p, _r, x) => [x / 2.4, 0.25] };
    else if (sk.panel) {
      const e = size(sk.panel.edge), bk = sk.panel.back ? size(sk.panel.back) : f;
      edge = (a, b) => Math.abs(b[1] - a[1]) > 0.1
        ? (a[0] < 0 && sk.panel!.back ? { m: 3, uv: (p, _r, x) => [x / bk.w, p[1] / bk.h + 0.5] } : { m: 0, uv: (p, _r, x) => [x / f.w, p[1] / f.h + 0.5] })
        : { m: 2, uv: (p, _r, x) => [x / e.w, p[0] / e.h + 0.5] };
    } else if (around === 'true') edge = () => ({ m: 0, uv: (_p, run, x) => [x / f.w, (run + v0) / f.h] });
    else if (around === 'fit') edge = (_a, _b, P) => ({ m: 0, uv: (_p, run, x) => [x / f.w, run / P] });
    else edge = (_a, _b, P) => { const k = 2 * Math.max(1, Math.round(P / (2 * f.h))) / P; return { m: 0, uv: (_p, run, x) => [x / f.w, run * k] }; };   // whole mirror periods round the profile: no seam anywhere
    look = { mats: make(false), ghost: make(true), edge, cap: { m: 1, uv: (p) => [(p[1] - at[0]) / c.w + 0.5, (p[0] - at[1]) / c.h + 0.5] } };
    looks.set(kind, look);
    return look;
  }

  interface PartView {
    o: Part; mesh: THREE.Mesh; stress: THREE.MeshStandardMaterial;
    geo?: THREE.BufferGeometry; vk?: Uint8Array; by?: Float32Array; bz?: Float32Array;   // members: station and rest position of every vertex
  }

  // A member is its cross-section swept along its length; each station's ring of vertices is moved every frame to show the bend.
  function buildMember(o: Member) {
    const style = lookOf(o.kind), loops = [o.sec.outer, ...o.sec.holes], n = NS + 1;
    const [sy, sz] = o.scale, raw = (p: number[]) => [p[0] / sy, p[1] / sz];        // maps are laid on the profile as designed, then stretch with it
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], vk: number[] = [], by: number[] = [], bz: number[] = [];
    const idx: number[][] = [[], [], [], []];
    const push = (k: number, y: number, z: number, nx: number, ny: number, nz: number, t: UV) => { pos.push(o.xs[k], y, z); nor.push(nx, ny, nz); uv.push(t[0], t[1]); vk.push(k); by.push(y); bz.push(z); return pos.length / 3 - 1; };
    for (const pts of loops) {
      const E = pts.length;
      const en = pts.map((a, j) => { const b = pts[(j + 1) % E], dy = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dy, dz); return [dz / l, -dy / l]; });   // outward normal of each edge
      // corners gentler than about 50 degrees are shaded as one rounded surface (fillets, eased arrises)
      const vn = pts.map((_, j) => { const p = en[(j + E - 1) % E], q = en[j]; if (p[0] * q[0] + p[1] * q[1] < 0.64) return null; const l = Math.hypot(p[0] + q[0], p[1] + q[1]); return [(p[0] + q[0]) / l, (p[1] + q[1]) / l]; });
      let run = 0, perimeter = 0;
      const base = pts.map(raw);
      for (let j = 0; j < E; j++) { const a = base[j], b = base[(j + 1) % E]; perimeter += Math.hypot(b[0] - a[0], b[1] - a[1]); }
      for (let j = 0; j < E; j++) {
        const a = pts[j], b = pts[(j + 1) % E], ua = base[j], ub = base[(j + 1) % E], len = Math.hypot(ub[0] - ua[0], ub[1] - ua[1]), st = style.edge(ua, ub, perimeter);
        const na = vn[j] ?? en[j], nb = vn[(j + 1) % E] ?? en[j];
        let prev = -1;
        for (let k = 0; k < n; k++) {
          const x = o.uo + o.xs[k] + o.L / 2;               // position along the original, unbroken member, so the grain carries across a break
          const ia = push(k, a[0], a[1], 0, na[0], na[1], st.uv(ua, run, x)); push(k, b[0], b[1], 0, nb[0], nb[1], st.uv(ub, run + len, x));
          if (prev >= 0) idx[st.m].push(prev, prev + 1, ia, prev + 1, ia + 1, ia);
          prev = ia;
        }
        run += len;
      }
    }
    // the two cut ends
    const flat = loops.flat();
    const tris = THREE.ShapeUtils.triangulateShape(loops[0].map((p) => new THREE.Vector2(p[0], p[1])), loops.slice(1).map((h) => h.map((p) => new THREE.Vector2(p[0], p[1]))));
    for (const [k, nx] of [[0, -1], [NS, 1]]) {
      const base = pos.length / 3;
      for (const p of flat) push(k, p[0], p[1], nx, 0, 0, style.cap.uv(raw(p)));
      for (const [a, b, c] of tris) {
        const s = (flat[b][0] - flat[a][0]) * (flat[c][1] - flat[a][1]) - (flat[b][1] - flat[a][1]) * (flat[c][0] - flat[a][0]);
        if ((s > 0) === (nx > 0)) idx[style.cap.m].push(base + a, base + b, base + c); else idx[style.cap.m].push(base + a, base + c, base + b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3));
    geo.setIndex(idx.flat());
    for (let m = 0, at = 0; m < idx.length; at += idx[m++].length) if (idx[m].length) geo.addGroup(at, idx[m].length, m);
    return { geo, vk: Uint8Array.from(vk), by: Float32Array.from(by), bz: Float32Array.from(bz) };
  }
  function updateMember(o: Member, v: PartView) {
    const geo = v.geo!, vk = v.vk!, by = v.by!, bz = v.bz!, pos = geo.attributes.position.array as Float32Array, col = geo.attributes.color.array as Float32Array;
    const ft = o.mat.strength, fc = o.mat.comp ?? ft;
    for (let i = 0, n = vk.length; i < n; i++) {
      const k = vk[i];
      pos[i * 3 + 1] = by[i] + o.v[k]; pos[i * 3 + 2] = bz[i] + o.w[k];
      if (viewMode === 'material') continue;
      if (viewMode === 'util') ramp(o.util[k]); else { const f = sim.fibreStress(o, k, by[i], bz[i]); diverge(f > 0 ? f / ft : f / fc); }
      col[i * 3] = tmpC.r; col[i * 3 + 1] = tmpC.g; col[i * 3 + 2] = tmpC.b;
    }
    geo.attributes.position.needsUpdate = true;
    if (viewMode !== 'material') geo.attributes.color.needsUpdate = true;
  }

  const views = new Map<number, PartView>();
  let viewMode: ViewMode = 'material', pinsOn = true;
  let selected: Part | null = null, hovered: Part | null = null;
  function makeView(o: Part): PartView {
    let v: PartView;
    if (isMember(o)) {
      const m = buildMember(o);
      v = { o, ...m, stress: stressMat, mesh: new THREE.Mesh(m.geo, lookOf(o.kind).mats) };
      v.mesh.frustumCulled = false;
    } else { const l = solidLook(o.kind, o.dims, false); v = { o, stress: new THREE.MeshStandardMaterial({ roughness: 0.62 }), mesh: new THREE.Mesh(l.geo, l.mats) }; }
    v.mesh.castShadow = v.mesh.receiveShadow = true;
    scene.add(v.mesh);
    return v;
  }
  function syncViews() {
    const seen = new Set<number>();
    for (const o of sim.objects) {
      let v = views.get(o.id);
      if (!v) views.set(o.id, (v = makeView(o)));
      seen.add(o.id);
      const t = o.body.translation(), q = o.body.rotation();
      v.mesh.position.set(t.x, t.y, t.z); v.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      v.mesh.material = viewMode !== 'material' && !o.ghost ? v.stress : isMember(o) ? (o.ghost ? lookOf(o.kind).ghost : lookOf(o.kind).mats) : solidLook(o.kind, o.dims, o.ghost).mats;
      v.mesh.castShadow = !o.ghost && !(isMember(o) && KINDS[o.kind].skin.glass);
      if (isMember(o)) updateMember(o, v);
      else if (viewMode === 'util') ramp(o.maxUtil, v.stress.color);
      else if (viewMode === 'tension') diverge(-o.maxUtil, v.stress.color);      // a block is only ever squeezed
    }
    views.forEach((v, id) => {
      if (seen.has(id)) return;
      scene.remove(v.mesh); v.geo?.dispose(); if (!isMember(v.o)) v.stress.dispose(); views.delete(id);
      if (selected === v.o) selected = null; if (hovered === v.o) hovered = null;
    });
  }

  // selection outline and force arrows
  const frameBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.9 }));
  frameBox.visible = false; scene.add(frameBox);
  const MAXA = 200;
  const arrows = new THREE.InstancedMesh(new THREE.LatheGeometry([[0, 0], [0.011, 0], [0.011, 0.7], [0.034, 0.7], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y)), 14),
    new THREE.MeshBasicMaterial({ color: 0xb5179e, depthTest: false, transparent: true, opacity: 0.92 }), MAXA);
  arrows.renderOrder = 6; arrows.frustumCulled = false; arrows.visible = false; scene.add(arrows);
  const m4 = new THREE.Matrix4(), qa = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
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
    return { x: clamp(P[0], -7, 7), y: P[1], z: clamp(P[2], -6, 6) };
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
    if (dragging) { sim.rotateHeld(mode, ang); retarget(); return; }
    const t = o.body.translation();
    sim.grab(o); sim.rotateHeld(mode, ang); lastAim = [t.x, t.z]; retarget(); sim.release();
  }
  function removePart(o: Part | null) {
    if (!o) return;
    if (o === sim.held && dragging) { dragging = false; controls.enabled = true; paletteState(false); }
    sim.remove(o); if (selected === o) selected = null;
  }
  function spawn(kind: PartKind, e: { clientX: number; clientY: number; pointerId: number; target: EventTarget | null }, size: Custom = {}) {
    const a = aim(e) || { x: 0, y: 0, z: 0 }, sc = size.scale ?? [1, 1, 1];
    const o = isSolidKind(kind) ? sim.addBlock([a.x, a.y + SOLIDS[kind].dims[1] * sc[1] / 2 + 0.3, a.z], undefined, kind, sc)
      : sim.addMember(kind, [a.x, a.y + 0.5, a.z], undefined, size.L ?? KINDS[kind].L, null, 0, [sc[1], sc[2]]);
    sim.grab(o); selected = o; dragging = true; off = [0, 0]; controls.enabled = false; leftPanel = false;
    if (e.target instanceof Element) { try { e.target.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } }
    steer(e);
  }

  const onWheel = (e: WheelEvent) => { if (!dragging) return; e.preventDefault(); e.stopImmediatePropagation(); turn('yaw', e.deltaY > 0 ? -15 : 15); };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const [o, d] = screenRay(e), hit = sim.raycast(o, d);
    if (!hit || !hit.obj || hit.obj.held) return;
    e.stopImmediatePropagation();
    sim.grab(hit.obj, hit.point); selected = hit.obj; dragging = true; controls.enabled = false; leftPanel = true;
    const t = hit.obj.body.translation(), a = aim(e);
    off = a ? [t.x - a.x, t.z - a.z] : [0, 0];
    canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing';
    steer(e);
  };
  // these two must be registered before OrbitControls adds its own listeners, so a grab never also orbits the camera
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onDown);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(-1.4, 0.5, -0.4); controls.enableDamping = !window.matchMedia('(prefers-reduced-motion: reduce)').matches; controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 1.2; controls.maxDistance = 26; controls.update();

  const onMove = (e: PointerEvent) => {
    if (dragging) { steer(e); const over = overPalette(e); if (!over) leftPanel = true; paletteState(over && leftPanel); return; }
    if (e.target !== canvas) { hovered = null; return; }
    const [o, d] = screenRay(e), hit = sim.raycast(o, d);
    hovered = hit ? hit.obj : null; canvas.style.cursor = hovered ? 'grab' : '';
  };
  const endDrag = (e: PointerEvent | null) => {
    if (!dragging) return;
    dragging = false; controls.enabled = true; canvas.style.cursor = ''; paletteState(false);
    if (sim.held && e && overPalette(e)) sim.remove(sim.held); else sim.release();
  };
  const onUp = (e: PointerEvent) => endDrag(e), onCancel = () => endDrag(null);
  const onKey = (e: KeyboardEvent) => {
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const rot = ({ q: ['yaw', 15], e: ['yaw', -15], r: ['yaw', 90], f: ['roll', 90], t: ['pitch', 90] } as const)[k as 'q' | 'e' | 'r' | 'f' | 't'];
    if (rot) turn(rot[0], rot[1]);
    else if (k === 'delete' || k === 'backspace') { const o = (dragging && sim.held) || selected || hovered; if (o) { removePart(o); e.preventDefault(); } }
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey);

  // ---------- scenery: a small timber cabin beside the platform ----------
  // It is solid (parts can lean on it or sit on its roof) but it is not one of the parts: it cannot be moved and is not stress-checked.
  (function house() {
    const W = 3.2, D = 2.6, H = 2.1, T = 0.09, pitch = 35 * Math.PI / 180, rise = D / 2 * Math.tan(pitch), over = 0.25;
    const g = new THREE.Group(); g.position.set(-6.4, -PLATFORM.thick, -1.7); scene.add(g);
    const clad = pbr('clt', { tint: 0xe9d7b4 }), trim = plain(0xf1f0ea, false, false), zinc = pbr('galv', { shine: 1.2, mirror: true });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], x: number, y: number, z: number, ry = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; g.add(m); return m;
    };
    const rect = (w: number, h: number, x = 0, y = 0) => { const p = new THREE.Path(); p.moveTo(x - w / 2, y); p.lineTo(x - w / 2, y + h); p.lineTo(x + w / 2, y + h); p.lineTo(x + w / 2, y); p.closePath(); return p; };
    // a wall: its outline with door and window holes, clad in vertical boards (the board map is 3 m of board by 1.2 m across)
    const wall = (outline: [number, number][], holes: THREE.Path[]) => {
      const sh = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))); sh.holes = holes;
      const geo = new THREE.ExtrudeGeometry(sh, { depth: T, bevelEnabled: false }), uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) / 3.0, uv.getX(i) / 1.2);
      return geo;
    };
    const box: [number, number][] = [[-W / 2, 0], [W / 2, 0], [W / 2, H], [-W / 2, H]];
    const gable: [number, number][] = [[-D / 2, 0], [D / 2, 0], [D / 2, H], [0, H + rise], [-D / 2, H]];
    const door = rect(0.82, 1.92, -0.75, 0.02), win = rect(0.95, 0.85, 0.65, 0.95), sideWin = rect(0.8, 0.8, 0, 1.0);
    add(new THREE.BoxGeometry(W + 0.5, 0.12, D + 0.5), pbr('concrete'), 0, 0.06, 0);
    const y0 = 0.12;
    add(wall(box, [door, win]), clad, 0, y0, D / 2 - T);
    add(wall(box, []), clad, 0, y0, -D / 2);
    add(wall(gable, [sideWin]), clad, W / 2, y0, 0, Math.PI / 2).position.x = W / 2 - T;
    add(wall(gable, []), clad, -W / 2, y0, 0, Math.PI / 2);
    // door, and windows: a white frame round a pane of glass
    const frame = (w: number, h: number) => { const sh = new THREE.Shape(); sh.moveTo(-w / 2 - 0.05, -0.05); sh.lineTo(w / 2 + 0.05, -0.05); sh.lineTo(w / 2 + 0.05, h + 0.05); sh.lineTo(-w / 2 - 0.05, h + 0.05); sh.closePath(); sh.holes = [rect(w - 0.08, h - 0.08, 0, 0.04)]; return new THREE.ExtrudeGeometry(sh, { depth: T + 0.03, bevelEnabled: false }); };
    add(new THREE.BoxGeometry(0.82, 1.92, 0.045), pbr('oak', { relief: 1.3, tint: 0x8d6a4c }), -0.75, y0 + 0.98, D / 2 - T / 2);
    add(frame(0.82, 1.92), trim, -0.75, y0 + 0.02, D / 2 - T - 0.015);
    add(new THREE.SphereGeometry(0.03, 12, 8), plain(0xb9bdc2, false), -0.45, y0 + 1.0, D / 2 + 0.01);
    const pane = glassMat(false, false, 0x9fc4d6);
    add(frame(0.95, 0.85), trim, 0.65, y0 + 0.95, D / 2 - T - 0.015); add(new THREE.BoxGeometry(0.9, 0.8, 0.012), pane, 0.65, y0 + 1.375, D / 2 - T / 2).castShadow = false;
    add(frame(0.8, 0.8), trim, W / 2 - T - 0.015, y0 + 1.0, 0, Math.PI / 2); add(new THREE.BoxGeometry(0.012, 0.75, 0.75), pane, W / 2 - T / 2, y0 + 1.4, 0).castShadow = false;
    // roof: real corrugated sheets (the same profile as the Corrugated sheet part), four each side, lapped at the ridge under a flashing
    const slope = (D / 2 + over) / Math.cos(pitch), prof = SECTIONS.corrugated.outer;
    const sheet = new THREE.ExtrudeGeometry(new THREE.Shape(prof.map((p) => new THREE.Vector2(p[1], p[0]))), { depth: slope, bevelEnabled: false, steps: 1 });
    { const uv = sheet.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3.0, uv.getY(i) / 0.6); }
    const ridge = y0 + H + rise + 0.03;
    for (const side of [1, -1]) for (let i = 0; i < 4; i++) {
      const m = add(sheet, zinc, (i - 1.5) * 0.915 * side, ridge, 0);
      m.rotation.order = 'YXZ'; m.rotation.set(pitch, side > 0 ? 0 : Math.PI, 0);
      const cap = add(new THREE.BoxGeometry(0.93, 0.012, 0.2), zinc, (i - 1.5) * 0.915, ridge + 0.016, side * 0.08);
      cap.rotation.x = side * pitch;
    }
    // what the physics sees: the pad, four walls and two roof slabs
    const at = (x: number, y: number, z: number): Vec3 => [g.position.x + x, g.position.y + y, g.position.z + z];
    sim.addFixedBox(at(0, 0.06, 0), [(W + 0.5) / 2, 0.06, (D + 0.5) / 2]);
    for (const sgn of [1, -1]) {
      sim.addFixedBox(at(0, y0 + H / 2, sgn * (D - T) / 2), [W / 2, H / 2, T / 2]);
      sim.addFixedBox(at(sgn * (W - T) / 2, y0 + (H + rise * 0.5) / 2, 0), [T / 2, (H + rise * 0.5) / 2, D / 2]);
      const c = slope / 2, a = sgn * pitch / 2;
      sim.addFixedBox(at(0, ridge - c * Math.sin(pitch), sgn * c * Math.cos(pitch)), [W / 2 + 0.25, 0.02, slope / 2], { x: Math.sin(a), y: 0, z: 0, w: Math.cos(a) });
    }
  })();

  // ---------- starter scene ----------
  const yaw = (a: number): Quat => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
  function starter() {
    sim.clear();
    sim.addBlock([-1.25, 0.25, 0.5]); sim.addBlock([1.25, 0.25, 0.5]);
    selected = sim.addMember('plank', [0, 0.53, 0.5]);
    sim.addBlock([0, 0.807, 0.5]);
    sim.addMember('beam', [-0.4, 0.05, -1.7], yaw(0.22));
    sim.addBlock([2.7, 0.25, -1.5], yaw(0.4));
    sim.addMember('tube', [1.7, 0.03, 2.3], yaw(0.12));
    sim.addMember('sheet', [-2.2, 0.01, 2.05], yaw(-0.08));
  }
  starter();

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
    if (isMember(o)) {
      if (o.piece) return 'Broken piece';
      if (o.buckled) return 'Buckled';
      if (o.set > 0.002) return 'Permanently bent';
      if (u >= 1) return o.mode === 'buckling' ? 'Past its buckling load' : o.mat.brittle ? 'Past its limit' : 'Yielding at the surface';
    }
    return u < 0.5 ? 'Within capacity' : u < 0.85 ? 'Working hard' : 'Close to its limit';
  }
  const upper = (t: string) => t[0].toUpperCase() + t.slice(1);
  function inspect(): Snapshot['inspector'] {
    const o = sim.held || hovered || selected || sim.objects[0];
    if (!o) return null;
    const u = o.maxUtil, mat = o.mat, mpa = (v: number, d = 1) => fmt(v / 1e6, d) + ' MPa', kn = (v: number) => fmt(v / 1000, 2) + ' kN';
    const rows: Row[] = [{ label: 'Material', value: mat.name }];
    if (!isMember(o)) {
      const d = o.dims.map((v) => Math.round(v * 1000));
      rows.push({ label: 'Size', value: o.shape === 'cyl' ? `Ø${d[0]} × ${d[1]} mm` : `${d[0]} × ${d[1]} × ${d[2]} mm` }, { label: 'Mass', value: fmt(o.mass, o.mass < 20 ? 1 : 0) + ' kg' },
        { label: 'Force passing through', value: kn(o.load) }, { label: 'Bearing pressure', value: o.sigma < 1e5 ? fmt(o.sigma / 1000, 1) + ' kPa' : mpa(o.sigma, 3) });
      if (o.checked) rows.push({ label: mat.comp ? 'Compressive strength' : upper(mat.limit), value: mpa(mat.comp ?? mat.strength, 0) }, { label: 'Used', value: fmt(u * 100, 2) + '%' });
    }
    else {
      const resized = o.scale[0] !== 1 || o.scale[1] !== 1;
      rows.push({ label: 'Section', value: resized ? `${Math.round(o.sec.box[3] * 2000)} × ${Math.round(o.sec.box[2] * 2000)} mm (resized)` : KINDS[o.kind].size }, { label: 'Mass', value: fmt(o.mass, o.mass < 20 ? 1 : 0) + ' kg' });
      if (o.mode === 'buckling') rows.push({ label: 'Axial load', value: kn(-o.axial) }, { label: 'Buckling load (Euler)', value: kn(o.Pcr) });
      else if (o.mode === 'shear') rows.push({ label: 'Peak shear stress', value: mpa(o.sigma) }, { label: 'Shear strength', value: mpa(o.cap) });
      else if (o.mode === 'compression') rows.push({ label: 'Peak compressive stress', value: mpa(o.sigma) }, { label: mat.comp ? 'Compressive strength' : upper(mat.limit), value: mpa(o.cap, 0) });
      else rows.push({ label: 'Peak bending stress', value: mpa(o.sigma) }, { label: upper(mat.limit), value: mpa(o.cap, 0) });
      rows.push({ label: 'Used', value: fmt(u * 100, 0) + '%' });
      if (o.tension > 0.02 * mat.strength) rows.push({ label: 'Peak tension', value: `${mpa(o.tension)} · ${faceOf(o)}` });
      if (o.mode !== 'buckling' && o.axial < -0.05 * o.Pcr) rows.push({ label: 'Buckling load used', value: fmt(-o.axial / o.Pcr * 100, 0) + '%' });
      rows.push({ label: 'Deflection', value: fmt(o.defl * 1000, 1) + ' mm' + (o.defl > 0.001 ? ` · L/${Math.round(o.L / o.defl)}` : '') });
      if (o.set > 0.0005) rows.push({ label: 'Permanent bend', value: fmt(o.set * 1000, 1) + ' mm' });
      rows.push({ label: 'Contact forces', value: kn(o.load) });
    }
    return { eyebrow: o === sim.held ? 'Carrying' : o === hovered ? 'Under the cursor' : 'Selected part', name: o.label + (isMember(o) ? ` · ${fmt(o.L, 2)} m` : ''),
      status: statusOf(o), tone: isMember(o) && o.set > 0.002 ? 'bad' : tone(u), used: clamp(u, 0, 1), rows };
  }
  const members = () => sim.objects.filter(isMember);
  const weakest = () => members().filter((o) => o.maxUtil > 0.03).sort((a, b) => b.maxUtil - a.maxUtil).slice(0, 3);
  const tensest = () => members().filter((o) => o.tension > 0.03 * o.mat.strength).sort((a, b) => b.tension / b.mat.strength - a.tension / a.mat.strength).slice(0, 3);
  const along = (o: Member, k: number) => `${fmt(o.xs[k] + o.L / 2, 2)} m from its end`;

  // labels pinned to points in the scene
  const mkPin = () => { const d = document.createElement('div'); d.className = 'lab-pin'; d.innerHTML = '<b></b><span></span>'; opts.pins.append(d); return d; };
  const pinEls = [mkPin(), mkPin(), mkPin()];
  const proj = new THREE.Vector3();
  function place(el: HTMLElement, p: Vec3, lift = 46) {
    proj.set(p[0], p[1], p[2]).project(camera);
    if (proj.z > 1) { el.style.display = 'none'; return; }
    el.style.display = 'flex';
    el.style.transform = `translate(${(proj.x * 0.5 + 0.5) * canvas.clientWidth}px,${(-proj.y * 0.5 + 0.5) * canvas.clientHeight}px) translate(-50%,-100%) translateY(-${lift - 24}px)`;
  }
  function updatePins(weak: Member[], tens: Member[]) {
    pinEls.forEach((el, i) => {
      const o = viewMode === 'tension' ? tens[i] : pinsOn ? weak[i] : undefined;
      if (!o) { el.style.display = 'none'; return; }
      const b = el.firstChild as HTMLElement, s = el.lastChild as HTMLElement;
      if (viewMode === 'tension') {
        el.className = 'lab-pin is-tension tone-' + tone(o.tension / o.mat.strength);
        b.textContent = fmt(o.tension / 1e6, 1) + ' MPa'; s.textContent = 'tension';
        place(el, sim.memberPoint(o, o.tensionK, o.tensionAt[0], o.tensionAt[1]));
      } else {
        el.className = 'lab-pin tone-' + tone(o.maxUtil);
        b.textContent = Math.round(o.maxUtil * 100) + '%'; s.textContent = fmt(o.sigma / 1e6, 1) + ' MPa';
        place(el, sim.memberPoint(o, o.maxK));
      }
    });
  }
  const flashes: { el: HTMLElement; point: Vec3; until: number }[] = [];
  function flash(text: string, point: Vec3, cls: string) {
    const p = document.createElement('div'); p.className = 'lab-pin is-flash ' + cls; p.innerHTML = `<b>${text}</b>`; opts.pins.append(p);
    flashes.push({ el: p, point, until: performance.now() + 2600 });
  }
  function handleEvents() {
    for (const ev of sim.events.splice(0)) {
      if (ev.type === 'fracture') {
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

  // ---------- frame loop ----------
  function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  const sizeWatch = new ResizeObserver(resize); sizeWatch.observe(canvas); resize();
  let last = performance.now(), tick = 0, raf = 0, alive = true;
  function frame(now: number) {
    if (!alive) return;
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    sim.step(dt);
    handleEvents();
    syncViews();
    updateArrows();
    const h = sim.held && sim.held.ghost ? sim.held : null;
    const f = h || (hovered && sim.objects.includes(hovered) ? hovered : selected && sim.objects.includes(selected) ? selected : null);
    frameBox.visible = !!f && !(h && !landing);
    if (f) {
      const v = views.get(f.id)!; frameBox.position.copy(v.mesh.position); frameBox.quaternion.copy(v.mesh.quaternion);
      if (h && landing) frameBox.position.set(landing[0], landing[1], landing[2]);     // outline of where it will land
      frameBox.position.add(va.set(f.off[0], f.off[1], f.off[2]).applyQuaternion(frameBox.quaternion));
      frameBox.scale.set(f.half[0] * 2 + 0.03, f.half[1] * 2 + 0.03, f.half[2] * 2 + 0.03);
      (frameBox.material as THREE.LineBasicMaterial).opacity = f === h || f === hovered ? 0.95 : 0.45;
    }
    controls.update();
    const weak = weakest(), tens = tensest();
    updatePins(weak, tens);
    if (tick++ % 6 === 0) {
      const sp = selected && sim.objects.includes(selected) ? selected : null;
      opts.onState({
        count: sim.objects.length, selected: sp ? sp.label : null, inspector: inspect(),
        weak: weak.map((o) => ({ label: o.label, where: `${along(o, o.maxK)} · ${fmt(o.sigma / 1e6, 1)} MPa ${o.mode}`, pct: Math.round(o.maxUtil * 100), tone: tone(o.maxUtil) })),
        tension: tens.map((o) => ({ label: o.label, where: `${faceOf(o)}, ${along(o, o.tensionK)}`, mpa: fmt(o.tension / 1e6, 1), pct: Math.round(o.tension / o.mat.strength * 100), tone: tone(o.tension / o.mat.strength) })),
      });
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  // a handle for automated checks and for poking at the simulation from the browser console
  (window as unknown as { __lab?: unknown }).__lab = { sim, camera, controls, renderer, scene };

  return {
    spawn, turn,
    removeSelected: () => removePart(selected),
    setView: (m) => { viewMode = m; },
    setPins: (on) => { pinsOn = on; },
    reset: starter,
    clear: () => { sim.clear(); selected = hovered = null; },
    dispose() {
      alive = false; cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel); window.removeEventListener('keydown', onKey);
      canvas.removeEventListener('wheel', onWheel); canvas.removeEventListener('pointerdown', onDown);
      media.removeEventListener('change', applyTheme); themeWatch.disconnect(); sizeWatch.disconnect(); controls.dispose();
      probe.remove(); opts.pins.replaceChildren();
      scene.traverse((n) => { if (n instanceof THREE.Mesh) n.geometry.dispose(); });
      pmrem.dispose(); renderer.dispose(); sim.free();
      delete (window as unknown as { __lab?: unknown }).__lab;
    },
  };
}
