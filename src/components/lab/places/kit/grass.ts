// Grass, blade by blade. A small square of ground with a few hundred blades on it is drawn over and over, turned and shifted so that nobody notices, wherever the eye looks; further off the
// squares get bigger and the blades fewer and wider. Every blade finds its own place on the land, belongs to a tuft that it leans away from, bends in the wind, and gives way to whatever
// touches it. All of that happens on the graphics card; here it is only decided which squares are to be drawn.
import type * as THREE_NS from 'three';
import { LIT, NOISE, OUT } from './glsl';
import type { Air, Uniforms } from './air';
import { LAND, type Land } from './land';
import { MARKS, type Trace } from './trace';

type T3 = typeof THREE_NS;
export interface GrassKind {
  tall: [number, number]; wide: number; lean: number;        // metres: how tall (least, most), how wide at the foot; how far it leans over
  root: [number, number, number]; tip: [number, number, number]; dry: [number, number, number];      // colours: at the foot, at the tip, and of the withered ones
  dead: number; thick: number;                               // share of withered blades; how densely it grows (1: a good meadow)
  tufts: number;                                             // how strongly it grows in tufts
}
export interface Grass { group: THREE_NS.Group; update(camera: THREE_NS.PerspectiveCamera): void; detail(max: boolean): void; dispose(): void; uniforms: Uniforms }

export const BLADE = `
  // where the grass is and how tall: from a map of the place (red: how thick it stands, green: how tall, blue: how withered)
  uniform sampler2D tGrass; uniform vec4 uGrassP; uniform vec4 uPoke; uniform vec2 uPokeV;
  vec4 grassAt(vec2 p) { vec2 u = p * uGrassP.x + 0.5; vec4 g = texture(tGrass, u); g.x = max(0.0, g.x - 0.03) * 1.031; vec2 e = min(u, 1.0 - u); return mix(vec4(uGrassP.y, uGrassP.z, uGrassP.w, 0.0), g, smoothstep(0.0, 0.06, min(e.x, e.y))); }
`;

export function createGrass(THREE: T3, o: { air: Air; land: Land; trace: Trace | null; map: THREE_NS.Texture; size: number; outside: [number, number, number]; kind: GrassKind; max: boolean; reach?: number; seed?: number }): Grass {
  const group = new THREE.Group(), { kind } = o; let max = o.max;
  const own: Uniforms = { tGrass: { value: o.map }, uGrassP: { value: new THREE.Vector4(1 / o.size, ...o.outside) }, uPoke: { value: new THREE.Vector4(0, -99, 0, 0) }, uPokeV: { value: new THREE.Vector2() }, uTall: { value: new THREE.Vector4(kind.tall[0], kind.tall[1], kind.wide, kind.lean) }, uRoot: { value: new THREE.Color(...kind.root) }, uTip: { value: new THREE.Color(...kind.tip) }, uDry: { value: new THREE.Color(...kind.dry) }, uHow: { value: new THREE.Vector4(kind.dead, kind.thick, kind.tufts, 0) } };
  // [square, blades in it, joints, from, to, how much wider the blades are]
  const sets = () => (max ? [[1, 1000, 4, 0, 11, 1], [2, 1300, 3, 9, 26, 1.7], [4, 1500, 2, 22, 62, 3.1], [8, 1500, 1, 54, o.reach ?? 135, 6.2]] : [[1, 330, 3, 0, 8, 1.7], [2, 420, 2, 6, 20, 2.9], [4, 460, 1, 17, 48, 5.4], [8, 420, 1, 42, (o.reach ?? 135) * 0.8, 10.5]]) as [number, number, number, number, number, number][];
  interface Ring { mesh: THREE_NS.InstancedMesh | THREE_NS.Mesh; geo: THREE_NS.InstancedBufferGeometry; at: THREE_NS.InstancedBufferAttribute; most: number; S: number; from: number; to: number; mat: THREE_NS.ShaderMaterial }
  let rings: Ring[] = [];
  function build() {
    clear(); let seed = o.seed ?? 11; const R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (const [S, n, j, from, to, fat] of sets()) {
      const V = 2 * j + 1, P = new Float32Array(n * V * 4), Q = new Float32Array(n * V * 2), I = new Uint32Array(n * (2 * j - 1) * 3); let v = 0, q = 0, k = 0; const side = Math.ceil(Math.sqrt(n));
      for (let b = 0; b < n; b++) {
        const x = ((b % side) + R()) / side, z = (Math.floor(b / side) + R()) / side, a = R(), c = R(), first = v / 4;      // spread evenly, not thrown
        for (let s = 0; s <= j; s++) for (let e = 0; e < (s === j ? 1 : 2); e++) { P[v++] = x * S; P[v++] = z * S; P[v++] = a; P[v++] = c; Q[q++] = s / j; Q[q++] = s === j ? 0 : e * 2 - 1; }
        for (let s = 0; s < j; s++) { const i = first + 2 * s; if (s === j - 1) { I[k++] = i; I[k++] = i + 1; I[k++] = i + 2; } else { I[k++] = i; I[k++] = i + 1; I[k++] = i + 3; I[k++] = i; I[k++] = i + 3; I[k++] = i + 2; } }
      }
      const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('blade', new THREE.BufferAttribute(P, 4)); geo.setAttribute('along', new THREE.BufferAttribute(Q, 2)); geo.setIndex(new THREE.BufferAttribute(I, 1)); const cells = Math.ceil(Math.PI * (to + 2 * S) ** 2 / (S * S)) + 40, at = new THREE.InstancedBufferAttribute(new Float32Array(cells * 3), 3).setUsage(THREE.DynamicDrawUsage); geo.setAttribute('square', at); geo.instanceCount = 0;
      const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, defines: { ...(max && from === 0 ? { SOFT: '' } : {}) }, uniforms: { ...o.air.uniforms, ...o.land.uniforms, ...(o.trace?.uniforms ?? {}), ...own, uRing: { value: new THREE.Vector4(S, from, to, fat) } } as never,
        vertexShader: `#include <packing>
          ${NOISE} uniform vec4 uTall, uHow, uRing; ${LIT} ${LAND} ${o.trace ? MARKS : ''} ${BLADE} uniform vec3 uRoot, uTip, uDry; attribute vec4 blade; attribute vec2 along; attribute vec3 square; varying vec3 vP, vN, vC, vA; varying float vT, vS;
          void main() {
            // the square is turned by quarters, and each blade keeps numbers of its own
            vec4 b = blade; float S = uRing.x, t = along.x; vec2 h0 = b.xy - 0.5 * S; float tq = square.z * 1.5707963; h0 = mat2(cos(tq), sin(tq), -sin(tq), cos(tq)) * h0; vec2 r = square.xy + 0.5 * S + h0; vec4 rn = hash42(floor(square.xy / S + 0.5) * 1.37 + b.zw * 91.7);
            float dist = distance(vec3(r.x, 0.0, r.y), vec3(uEye.x, 0.0, uEye.z)); vec4 g = grassAt(r); float keep = step(rn.x + 0.004, g.r * uHow.y);
            // blades come up as the eye nears and go as it leaves, each at its own distance, while those of the next ring do the opposite
            float w0 = uRing.z - uRing.y, a0 = uRing.y > 0.0 ? smoothstep(uRing.y, uRing.y + 0.18 * w0, dist - 0.10 * w0 * (rn.y - 0.5)) : 1.0, a1 = 1.0 - smoothstep(uRing.z - 0.20 * w0, uRing.z, dist + 0.10 * w0 * (rn.y - 0.5)), show = keep * a0 * a1;
            if (show <= 0.001) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vP = vN = vC = vA = vec3(0.0); vT = vS = 0.0; return; }
            // its tuft: the nearest of the points that are strewn over the ground
            vec2 cell = r / 0.42, ci = floor(cell), best = vec2(0.0), cid = vec2(0.0); float bd = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o1 = ci + vec2(float(x), float(y)), c1 = o1 + 0.5 + 0.8 * (hash22(o1) - 0.5); float d = dot(c1 - cell, c1 - cell); if (d < bd) { bd = d; best = c1; cid = o1; } }
            vec4 cn = hash42(cid + 19.3); vec2 out1 = (cell - best) * 0.42; float ol = length(out1); float tuft = uHow.z * smoothstep(0.0, 0.2, g.g + 0.2);
            float a = 6.2831853 * mix(rn.z, cn.x + 0.35 * (rn.z - 0.5), 0.35 * tuft), H = mix(uTall.x, uTall.y, clamp(g.g * (0.62 + 0.5 * rn.w) + tuft * 0.42 * (cn.y - 0.5) * g.g, 0.0, 1.3)) * show; vec2 dir = normalize(vec2(cos(a), sin(a)) + out1 / max(ol, 0.02) * tuft * smoothstep(0.02, 0.2, ol) * 0.9);
            float lean = uTall.w * (0.35 + 0.9 * rn.w) * (1.0 + 0.5 * tuft * ol * 4.0);
            vec3 base = vec3(r.x, groundY(r), r.y);
            vec3 wd = windAt(r); float gust = length(wd.xy), stiff = 0.30 / (0.30 + H); vec2 push = wd.xy * (0.020 + 0.020 * wd.z) * (1.0 - 0.5 * stiff) * (0.7 + 0.6 * rn.y), flut = vec2(-wd.y, wd.x) / max(gust, 0.1) * sin(uTime * (5.0 + 4.0 * rn.y) + rn.z * 40.0 + r.x * 1.3) * 0.030 * min(gust, 9.0) * 0.5;
            vec2 tipv = dir * lean + push * 2.2 + flut; float press = 0.0;
            // the hand (the pointer) parts it
            vec2 pk = r - uPoke.xz; float pd = length(pk), pq = uPoke.w * exp(-pd * pd / 0.16); tipv += (pk / max(pd, 0.05) * 1.6 + uPokeV * 0.5) * pq; press += 0.45 * pq;
            ${o.trace ? `vec4 mk = marksAt(r); if (mk.x < H) { vec2 gd = marksLean(r); tipv += gd * 1.5; press += 1.0 - max(mk.x, 0.0) / H; } if (mk.y < 0.06) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vP = vN = vC = vA = vec3(0.0); vT = vS = 0.0; return; }` : ''}
            float tl = length(tipv), bend = tl / (1.0 + 0.45 * tl); vec2 bd2 = tipv / max(tl, 1e-3); float up1 = sqrt(max(0.06, 1.0 - bend * bend * 0.72)) * (1.0 - 0.85 * clamp(press, 0.0, 1.0));
            vec3 p1 = vec3(bd2.x * bend * 0.28, 0.62 * up1 + 0.10, bd2.y * bend * 0.28) * H, p2 = vec3(bd2.x * bend, up1, bd2.y * bend) * H, c = mix(mix(vec3(0.0), p1, t), mix(p1, p2, t), t), tg = normalize(mix(p1, p2 - p1, t) + 1e-4);
            vec3 sd = normalize(vec3(-dir.y, 0.0, dir.x) + 0.25 * vec3(rn.x - 0.5, 0.0, rn.y - 0.5)), eyeDir = normalize(uEye - base); float thin = abs(dot(sd, eyeDir)); sd = normalize(mix(sd, normalize(cross(tg, eyeDir) * sign(dot(cross(tg, eyeDir), sd) + 1e-4)), 0.65 * thin));      // (a blade seen edge on turns a little, or there would be nothing of it)
            float wd1 = uTall.z * uRing.w * (0.65 + 0.7 * rn.z) * (1.0 - 0.92 * pow(t, 1.6)) * smoothstep(0.0, 0.25, show); vec3 p = base + c + sd * along.y * wd1 * 0.5; p.y -= 0.01;
            vec3 n = normalize(cross(sd, tg)); if (dot(n, eyeDir) < 0.0) n = -n; vN = normalize(n + sd * along.y * 0.55); vec3 gn = leanAt(r).xyz; vN = normalize(mix(vN, gn, 0.25 + 0.65 * smoothstep(8.0, 60.0, dist)));
            float dry = step(rn.w * 0.6 + rn.x * 0.4, uHow.x + g.b * 0.75); vec3 tipc = mix(uTip, uDry, dry), rootc = mix(uRoot, uDry * 0.55, 0.6 * dry); vC = tipc * (0.78 + 0.44 * cn.z) * mix(vec3(1.0), vec3(1.10, 1.0, 0.72), 0.55 * cn.w) * (0.86 + 0.28 * rn.y); vA = rootc * (0.8 + 0.4 * cn.z);
            vT = t; vP = p; vS = 1.0 - 0.5 * clamp(press, 0.0, 1.0); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `#include <packing>
          ${NOISE} ${LIT} varying vec3 vP, vN, vC, vA; varying float vT, vS;
          void main() {
            vec3 N = normalize(vN), V = normalize(uEye - vP); float t = vT, sh = sunShade(vP, vec3(0.0, 1.0, 0.0)); vec3 c = mix(vA, vC, smoothstep(0.0, 0.85, t)); float deep = mix(0.22, 1.0, smoothstep(0.0, 0.9, t)) * vS;
            float nl = dot(N, uSun), lit = max(nl, 0.0) * 0.85 + 0.15 * max(0.0, nl * 0.5 + 0.5), back = max(-nl, 0.0) * 0.6 + 0.4 * pow(max(dot(-V, uSun), 0.0), 3.0); vec3 thr = vec3(c.r * 1.25, c.g * 1.35, c.b * 0.55);
            vec3 L = (c * lit + thr * back * 0.85) * uSunCol * sh * mix(0.45, 1.0, deep) + c * skyIrr(normalize(N + vec3(0.0, 0.7, 0.0))) * deep; vec3 H = normalize(V + uSun); L += uSunCol * sh * 0.05 * pow(max(dot(N, H), 0.0), 22.0) * (0.3 + t) + skyIrr(reflect(-V, N)) * 0.05 * pow(1.0 - max(dot(N, V), 0.0), 3.0) * deep; L += c * lampIrr(vP, normalize(N + vec3(0.0, 0.7, 0.0))) * deep;
            gl_FragColor = vec4(L, 1.0); ${OUT} }` });
      const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 1 + rings.length * 0.1; group.add(mesh); rings.push({ mesh, geo, at, most: cells, S, from, to, mat });
    }
  }
  function clear() { for (const r of rings) { group.remove(r.mesh); r.geo.dispose(); r.mat.dispose(); } rings = []; }
  build();
  const fr = new THREE.Frustum(), m4 = new THREE.Matrix4(), ball = new THREE.Sphere(new THREE.Vector3(), 1);
  return {
    group, uniforms: own, detail(m) { if (m !== max) { max = m; build(); } },
    update(camera) {
      m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); fr.setFromProjectionMatrix(m4); const ex = camera.position.x, ez = camera.position.z;
      for (const r of rings) {
        const { S, from, to } = r, a = r.at.array as Float32Array, d = S * 0.75, x0 = Math.floor((ex - to) / S), x1 = Math.ceil((ex + to) / S), z0 = Math.floor((ez - to) / S), z1 = Math.ceil((ez + to) / S); let n = 0;
        for (let j = z0; j < z1; j++) for (let i = x0; i < x1; i++) { const cx = (i + 0.5) * S, cz = (j + 0.5) * S, q = Math.hypot(cx - ex, cz - ez); if (q > to + d || q < from - d || n >= r.most) continue; ball.center.set(cx, o.land.height(cx, cz) + 0.3, cz); ball.radius = d + 0.6 + S * 0.25; if (!fr.intersectsSphere(ball)) continue; a[3 * n] = i * S; a[3 * n + 1] = j * S; a[3 * n + 2] = ((i * 7919 + j * 104729) >>> 0) & 3; n++; }
        r.geo.instanceCount = n; r.at.clearUpdateRanges(); r.at.addUpdateRange(0, n * 3); r.at.needsUpdate = true; r.mesh.visible = n > 0;
      }
    },
    dispose() { clear(); },
  };
}
