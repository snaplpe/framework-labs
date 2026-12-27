// The brackets, straps, screws and bands of a building that has been mended. Small things in large numbers: every kind, in every colour it comes in, is one model drawn as many times as there
// are of it, each where the part it sits on is just now. And the marks that point things out: a dot on every fixing that gave way, a dot on every bracket that has just gone in, both to be seen
// through walls; and the sheet of light that goes up through a building while it is being looked over.
import type * as THREE_NS from 'three';
import { LOOKS } from './pieces';
import { alias, shaded as shadeCopies } from './alias.ts';
import type { createKitView } from './kitview';
import type { Fit, Link, Member, Part, Vec3 } from './sim.ts';

interface One { o: Part; f: Fit; l: Link | null }
interface Bin { mesh: THREE_NS.InstancedMesh; list: One[]; cap: number; kind: string; ck: string; ready: boolean; colour: boolean }
export interface Hardware {
  update(objects: Part[], links: Link[], pose: (o: Part) => ArrayLike<number> | undefined, shade: ((l: Link) => THREE_NS.Color) | null, eye: { x: number; y: number; z: number }): boolean;      // shade: with the stresses showing, how hard each one is working; true: something has changed
  drop(): void; readonly count: number;
}
const isMember = (o: Part): o is Member => 'sec' in o, SHADOW = /pile|band/, SEEN = 300;       // SEEN: how many times its own size away one of them is still drawn (some four dots high on the screen there)

export function createHardware(THREE: typeof THREE_NS, scene: THREE_NS.Scene, kits: ReturnType<typeof createKitView>, warm: (list: THREE_NS.Object3D[]) => Promise<void>): Hardware {
  const bins = new Map<string, Bin>(), B = new THREE.Matrix4(), P = new THREE.Matrix4(), M = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1); let was = -1, count = 0, shaded = false;
  const plain = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.05 });
  const look = (kind: string, ck: string, f: Fit, n: number) => { const d = LOOKS[kind]?.dims as Vec3 | undefined, g = d && kits.geometry(kind, d, n > 420 ? 'low' : undefined, f.coats, ck);      // (by the hundred, as in a tall building, they are the light ones)
    return g ? { geo: g.geo, mats: alias(kits.materials(g.mats), 'copies') } : null; };
  const away = (b: Bin) => { scene.remove(b.mesh); b.mesh.dispose(); };
  function sort(objects: Part[], links: Link[]) {
    bins.forEach((b) => { b.list.length = 0; }); count = 0; const put = (o: Part, l: Link | null, f: Fit) => {
      const ck = f.ck ?? '', key = `${f.kind}|${ck}`; let b = bins.get(key); if (!b) { const m = new THREE.InstancedMesh(new THREE.BufferGeometry(), plain, 1); bins.set(key, (b = { mesh: m, list: [], cap: 0, kind: f.kind, ck, ready: false, colour: false })); } b.list.push({ o, f, l }); count++;
    };
    for (const o of objects) if (o.fits) for (const f of o.fits) put(o, null, f); for (const l of links) if (l.fits) for (const f of l.fits) put(l.a, l, f); bins.forEach((b, k) => { if (!b.list.length) { away(b); bins.delete(k); } });
  }
  // the matrix of one of them: its axes in the part's frame, then the part's own place; on a part that bends it goes along with the bend
  function put(x: One, pose: ArrayLike<number>) {
    const m = x.f.m, p = x.f.p, o = x.o; let dx = 0, dy = 0, dz = 0; if (isMember(o) && o.defl > 2e-4) { const n = o.xs.length - 1, s = Math.max(0, Math.min(n - 1e-6, (p[0] - o.xs[0]) / (o.xs[n] - o.xs[0]) * n)), i = Math.floor(s), t = s - i; dx = o.u[i] + (o.u[i + 1] - o.u[i]) * t; dy = o.v[i] + (o.v[i + 1] - o.v[i]) * t; dz = o.w[i] + (o.w[i + 1] - o.w[i]) * t; }
    B.set(m[0], m[3], m[6], p[0] + dx, m[1], m[4], m[7], p[1] + dy, m[2], m[5], m[8], p[2] + dz, 0, 0, 0, 1); P.compose(v.set(pose[0], pose[1], pose[2]), q.set(pose[3], pose[4], pose[5], pose[6]).normalize(), one); return M.multiplyMatrices(P, B).elements;
  }
  return {
    get count() { return count; },
    update(objects, links, pose, shade, eye) {
      let sum = objects.length; for (const o of objects) if (o.fits) sum = (sum * 31 + o.id * 7 + o.fits.length) % 1e9; for (const l of links) if (l.fits) sum = (sum * 31 + l.id * 5 + l.fits.length) % 1e9;
      let news = false; if (sum !== was) { was = sum; news = true; sort(objects, links); } if (!count) return news; if (shaded !== !!shade) { shaded = !!shade; news = true; }
      bins.forEach((b) => {
        const l = look(b.kind, b.ck, b.list[0].f, b.list.length); if (!l) return;      // (its model is still on its way)
        if (b.cap < b.list.length || b.mesh.geometry !== l.geo) {
          away(b); const cap = Math.ceil(b.list.length * 1.3) + 8, m = new THREE.InstancedMesh(l.geo, l.mats, cap); m.frustumCulled = false; m.count = 0; m.receiveShadow = true; m.castShadow = SHADOW.test(b.kind); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); shadeCopies(THREE, m, 'copies'); b.mesh = m; b.cap = cap; b.ready = false;
          m.count = 1; m.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0)); void warm([m]).then(() => { if (b.mesh !== m) return; scene.add(m); b.ready = true; was = -1; });      // (its shaders first: a picture that has to wait for them stands still)
        }
        if (!b.ready) return; b.mesh.material = shade ? plain : l.mats; const a = b.mesh.instanceMatrix.array as Float32Array, d = LOOKS[b.kind].dims, far = (SEEN * Math.max(d[0], d[1], d[2]) * (count > 2500 ? 0.6 : 1)) ** 2; let n = 0, moved = false;
        for (const x of b.list) { const at = pose(x.o); if (!at) continue; const ex = at[0] - eye.x, ey = at[1] - eye.y, ez = at[2] - eye.z; if (ex * ex + ey * ey + ez * ez > far) continue; const e = put(x, at); for (let i = 0, k = 16 * n; i < 16; i++) { const f = Math.fround(e[i]); if (a[k + i] !== f) { a[k + i] = f; moved = true; } } if (shade) b.mesh.setColorAt(n, x.l ? shade(x.l) : v2); else if (b.colour) b.mesh.setColorAt(n, white); n++; }
        if (shade || b.colour) { if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true; b.colour = !!shade; } if (b.mesh.count !== n) { b.mesh.count = n; moved = true; } if (moved) { b.mesh.instanceMatrix.needsUpdate = true; news = true; }
      });
      return news;
    },
    drop() { bins.forEach(away); bins.clear(); was = -1; count = 0; },
  };
}
const white = { r: 1, g: 1, b: 1, isColor: true, toArray(a: number[], i = 0) { a[i] = a[i + 1] = a[i + 2] = 1; return a; } } as unknown as THREE_NS.Color, v2 = { r: 0.68, g: 0.71, b: 0.77, isColor: true, toArray(a: number[], i = 0) { a[i] = 0.68; a[i + 1] = 0.71; a[i + 2] = 0.77; return a; } } as unknown as THREE_NS.Color;

// ---------- pointing things out ----------
export interface Dot { p: Vec3; tone: 'bad' | 'warn' | 'new'; at?: number }      // at: when it comes up, s from now
export interface Marks {
  show(list: Dot[], fade?: number): void;               // fade: gone again after so many seconds
  sweep(lo: Vec3, hi: Vec3, secs?: number): void;       // the sheet of light, up through this box
  update(dt: number, dim: number, height: number): boolean;    // dim: how the colours are to be toned down for the light there is; height: of the picture, px; true while something is moving
  clear(): void; readonly sweeping: number;                 // how far up the sheet is, 0 to 1; 1 when it is through
}
export function createMarks(THREE: typeof THREE_NS, scene: THREE_NS.Scene): Marks {
  const MAX = 3000, pos = new Float32Array(3 * MAX), tint = new Float32Array(3 * MAX), born = new Float32Array(MAX), geo = new THREE.BufferGeometry(); const TONES = { bad: new THREE.Color('#ef2f3c'), warn: new THREE.Color('#f59e0b'), new: new THREE.Color('#2f7bff') };
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 3)); geo.setAttribute('aBorn', new THREE.BufferAttribute(born, 1)); geo.setDrawRange(0, 0);
  const uni = { uT: { value: 0 }, uDim: { value: 1 }, uFade: { value: 0 }, uH: { value: 900 } };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: uni,
    vertexShader: `attribute vec3 aTint; attribute float aBorn; uniform float uT, uFade, uH; varying vec3 vC; varying float vA; varying float vPop;
      void main(){ float t = uT - aBorn, up = smoothstep(0., .16, t), pop = exp(-5. * max(t, 0.)); vC = aTint; vPop = pop; vA = t < 0. ? 0. : up * (uFade > 0. ? 1. - smoothstep(uFade * .55, uFade, t) : 1.);
        vec4 e = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * e; float near = clamp(9. / max(-e.z, .1), .55, 1.7); gl_PointSize = (uH / 900.) * near * (13.5 + 17. * pop); }`,
    fragmentShader: `varying vec3 vC; varying float vA; varying float vPop; uniform float uDim;
      void main(){ float r = length(gl_PointCoord - .5) * 2., w = fwidth(r) * 1.2; float core = 1. - smoothstep(.52 - w, .52, r), ring = smoothstep(.52 - w, .52, r) * (1. - smoothstep(.74 - w, .74, r)), halo = (1. - smoothstep(.7, 1., r)) * .28; float a = vA * max(max(core, ring), halo); if (a < .004) discard;
        vec3 c = mix(vC, vec3(1.), ring * .92); c = mix(c, vec3(1.), .5 * vPop * core); gl_FragColor = vec4(c * uDim, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dots = new THREE.Points(geo, mat); dots.frustumCulled = false; dots.renderOrder = 8; dots.visible = false; scene.add(dots); let n = 0, fade = 0, latest = 0;
  // the sheet: a level grid with a bright rim where it leaves the building, brightest at its edge and fading out beyond
  const sheetUni = { uDim: { value: 1 }, uK: { value: 0 }, uHalf: { value: new THREE.Vector2(1, 1) } }, sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: sheetUni, vertexShader: 'uniform vec2 uHalf; varying vec2 vP; void main(){ vP = position.xz * uHalf; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uDim, uK; uniform vec2 uHalf; varying vec2 vP;
      void main(){ vec2 g = abs(fract(vP * 2. + .5) - .5) / fwidth(vP * 2.); float line = 1. - min(min(g.x, g.y), 1.); vec2 d = uHalf - abs(vP); float edge = smoothstep(0., 1.3, min(d.x, d.y)); float a = (.16 + .5 * line) * edge * smoothstep(0., .06, uK) * (1. - smoothstep(.93, 1., uK));
        gl_FragColor = vec4(mix(vec3(.05, .28, 1.), vec3(.55, .8, 1.), line) * uDim, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })); sheet.visible = false; sheet.renderOrder = 7; sheet.frustumCulled = false; scene.add(sheet); let y0 = 0, y1 = 1, run = 0, long = 1.6;
  return {
    get sweeping() { return sheet.visible ? run / long : 1; },
    show(list, gone = 0) {
      n = Math.min(MAX, list.length); fade = gone; uni.uFade.value = gone; uni.uT.value = 0; latest = 0; for (let i = 0; i < n; i++) { const d = list[i], c = TONES[d.tone]; pos.set(d.p, 3 * i); tint[3 * i] = c.r; tint[3 * i + 1] = c.g; tint[3 * i + 2] = c.b; born[i] = d.at ?? 0; latest = Math.max(latest, born[i]); }
      for (const a of ['position', 'aTint', 'aBorn']) geo.attributes[a].needsUpdate = true; geo.setDrawRange(0, n); dots.visible = n > 0;
    },
    sweep(lo, hi, secs = 1.6) { const pad = 1.6; sheet.position.set((lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2); sheet.scale.set((hi[0] - lo[0]) / 2 + pad, 1, (hi[2] - lo[2]) / 2 + pad); sheetUni.uHalf.value.set(sheet.scale.x, sheet.scale.z); y0 = lo[1]; y1 = hi[1] + 0.15; run = 0; long = secs; sheet.visible = true; },
    update(dt, dim, height) {
      let busy = false; uni.uDim.value = sheetUni.uDim.value = dim; uni.uH.value = height; if (dots.visible) { uni.uT.value += dt; if (fade && uni.uT.value > latest + fade) dots.visible = false; busy = true; }
      if (sheet.visible) { run += dt; const k = Math.min(1, run / long); sheetUni.uK.value = k; sheet.position.y = y0 + (y1 - y0) * k; if (k >= 1) sheet.visible = false; busy = true; } return busy;
    },
    clear() { n = 0; dots.visible = false; sheet.visible = false; },
  };
}
