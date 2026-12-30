// What a flood, a tsunami or a mudslide looks like. The surface is the solver's own (water.ts), handed to the graphics card as a picture every frame: how
// high it stands, how deep and how fast it is, and how much of it is foam. Ripples and foam are carried along by the current. Where it breaks on
// something it throws spray.
import type * as THREE_NS from 'three';
import type { Water } from './water';
import { hyp2 } from './math.ts';

type Vec3 = [number, number, number];
export interface Murk { col: number; thick: number }                      // what the camera sees when it is under water: the colour of it, and how fast it swallows things, per metre
export interface Torrent { murk: Murk | null; surface(x: number, z: number, round: number): number; update(flow: Water | null, dt: number, mud: boolean, ground: number[], sky?: () => THREE_NS.Texture | null, ease?: number, turn?: number): void; hush(): void; room: number; ahead(): THREE_NS.Mesh; dispose(): void }
export function createTorrent(THREE: typeof THREE_NS, o: { scene: THREE_NS.Scene; camera: THREE_NS.Camera; renderer: THREE_NS.WebGLRenderer; base: string; most: number }): Torrent {
  const { scene } = o, loader = new THREE.TextureLoader(), wrap = (t: THREE_NS.Texture) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  let skin: THREE_NS.Texture | null = null, drop: THREE_NS.Texture | null = null, mesh: THREE_NS.Mesh | null = null, mat: THREE_NS.MeshStandardMaterial | null = null, now: Water | null = null, A: THREE_NS.DataTexture | null = null, B: THREE_NS.DataTexture | null = null, clock = 0;
  const U = { tA: { value: null as THREE_NS.Texture | null }, tB: { value: null as THREE_NS.Texture | null }, tSkin: { value: null as THREE_NS.Texture | null }, grid: { value: new THREE.Vector4() }, mid: { value: new THREE.Vector2() }, along: { value: new THREE.Vector2(1, 0) }, floorY: { value: 0 }, time: { value: 0 }, mud: { value: 0 }, silt: { value: 0 }, open: { value: 0 } };
  const half = (() => { const t = THREE.DataUtils; return (x: number) => t.toHalfFloat(Math.max(-6e4, Math.min(6e4, x))); })();
  // ---- the surface
  // (what it is drawn with is made once and kept: it takes the graphics card half a second)
  function make(): THREE_NS.MeshStandardMaterial {
    if (mat) return mat;
    mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0, transparent: true, side: THREE.DoubleSide, envMapIntensity: 1.15 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = `uniform sampler2D tA, tB; uniform vec4 grid; uniform vec2 mid, along; uniform float floorY, time, mud; attribute float lay; varying vec2 vST; varying float vDeep;
        ${sh.vertexShader}`.replace('#include <begin_vertex>', `vST = position.xz; vec2 q = (position.xz - grid.xy) * grid.zw; vec4 a = texture2D(tA, q), b = texture2D(tB, q); float sp = length(b.xy); vec2 g = grid.zw * 0.4;
        a.r = 0.4 * a.r + 0.15 * (texture2D(tA, q + vec2(g.x, 0.0)).r + texture2D(tA, q - vec2(g.x, 0.0)).r + texture2D(tA, q + vec2(0.0, g.y)).r + texture2D(tA, q - vec2(0.0, g.y)).r);
        // short waves ride on it, bigger where it runs faster
        float ph = time * 2.2, w = (0.012 + 0.006 * min(sp, 9.0)) * min(1.0, a.g * 1.6) * (1.0 - 0.8 * mud); vec2 m = position.xz - b.xy * time * 0.0;
        float lift = w * (sin(m.x * 2.1 - ph * 1.7 + m.y * 0.7) + 0.7 * sin(m.x * 1.1 - ph + m.y * 2.3) + 0.5 * sin(m.x * 4.3 - ph * 2.9 - m.y * 1.9));
        // where it is breaking it heaps up and tumbles
        vec2 r = position.xz - b.xy * 0.5 * time; float tum = sin(r.x * 3.1 + 1.7 * sin(r.y * 1.3 + time * 2.0)) * sin(r.y * 2.7 + 1.9 * sin(r.x * 0.9 - time * 2.6)) + 0.6 * sin(r.x * 6.3 + r.y * 4.1 + time * 6.0) * sin(r.y * 7.7 - time * 4.3); lift += (1.0 - mud * 0.6) * 0.20 * a.b * a.b * min(a.g, 1.6) * tum;
        vec2 wp = mid + along * position.x + vec2(-along.y, along.x) * position.z; vDeep = a.g; vec3 transformed = vec3(wp.x, floorY + a.r + lay + lift * step(0.02, a.g), wp.y);`);
      sh.fragmentShader = `uniform sampler2D tA, tB, tSkin; uniform vec4 grid; uniform vec2 along; uniform float time, mud, silt, open; varying vec2 vST; varying float vDeep; float gFoam; vec3 gFlowN;
        ${sh.fragmentShader}`
        .replace('#include <map_fragment>', `
        vec2 q = (vST - grid.xy) * grid.zw, e = grid.zw * 0.35; vec4 a = texture2D(tA, q); vec2 vel = texture2D(tB, q).xy; float sp = length(vel); if (a.g < 0.006) discard;
        vec2 slope = vec2(texture2D(tA, q + vec2(e.x, 0.0)).r - texture2D(tA, q - vec2(e.x, 0.0)).r, texture2D(tA, q + vec2(0.0, e.y)).r - texture2D(tA, q - vec2(0.0, e.y)).r) / (0.7);
        // two copies of the ripples take turns being carried off by the current, so that they never stretch far
        float T = 0.9, p0 = fract(time / T), p1 = fract(time / T + 0.5), k = abs(2.0 * p0 - 1.0); vec2 o0 = vel * (p0 - 0.5) * T, o1 = vel * (p1 - 0.5) * T;
        vec3 s0 = mix(texture2D(tSkin, (vST - o0) * 0.17).rgb, texture2D(tSkin, (vST - o1) * 0.17 + 0.37).rgb, k), s1 = mix(texture2D(tSkin, (vST - o0 * 0.8) * 0.052 + vec2(0.0, time * 0.006)).rgb, texture2D(tSkin, (vST - o1 * 0.8) * 0.052 + 0.71).rgb, k), s2 = mix(texture2D(tSkin, (vST - o0) * 0.6).rgb, texture2D(tSkin, (vST - o1) * 0.6 + 0.13).rgb, k);
        float rough = (0.35 + 0.10 * min(sp, 8.0)) * smoothstep(0.0, 0.25, a.g); vec2 rip = ((s0.xy - 0.5) * 1.1 + (s1.xy - 0.5) * 1.3 + (s2.xy - 0.5) * 0.5) * rough * (1.0 - 0.55 * mud);
        vec2 lean = clamp(slope, -2.5, 2.5) - rip; vec2 lw = along * lean.x + vec2(-along.y, along.x) * lean.y; gFlowN = normalize(vec3(-lw.x, 1.0, -lw.y));
        float lace = mix(s0.b, s2.b, 0.35), f = a.b * (1.0 - mud), rim = smoothstep(0.10, 0.0, a.g) * smoothstep(0.4, 2.0, sp) * 0.6 * (1.0 - mud); f = max(f, rim); gFoam = smoothstep(lace - 0.06, lace + 0.16, f * 0.80) * smoothstep(0.02, 0.12, f) * (0.80 + 0.20 * s1.b);
        // the water itself: thick with silt, paler where it is churned up or shallow; mud: dull, streaked and full of stones
        vec3 river = mix(vec3(0.235, 0.175, 0.095), vec3(0.105, 0.080, 0.045), smoothstep(0.1, 2.0, a.g)), sea = mix(vec3(0.115, 0.118, 0.095), vec3(0.030, 0.038, 0.036), smoothstep(0.1, 3.5, a.g)); vec3 body = mix(river, sea, silt); if (open > 0.0) body = mix(body, vec3(0.150, 0.138, 0.108), 0.62 * silt); body *= 0.82 + 0.5 * s1.b; body = mix(body, vec3(0.30, 0.27, 0.21), 0.35 * smoothstep(0.15, 0.9, a.b));
        float grit = smoothstep(0.55, 0.75, s0.b) * 0.35 + smoothstep(0.62, 0.7, s2.b) * 0.3; body = mix(body, vec3(0.150, 0.108, 0.070) * (0.75 + 0.6 * s1.b + 0.5 * grit), mud);
        diffuseColor.rgb = mix(body, vec3(0.72, 0.71, 0.67) * (0.62 + 0.55 * (1.0 - s2.b)), gFoam); float clear = 1.0 - exp(-a.g * mix(9.0, 60.0, mud)); diffuseColor.a = max(clear, gFoam * smoothstep(0.006, 0.03, a.g)) * smoothstep(0.006, 0.018, a.g); if (open > 0.0) { vec2 off = max(abs(q - 0.5) - 0.5, 0.0) / grid.zw; diffuseColor.a *= 1.0 - smoothstep(40.0, 150.0, length(off)); }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(0.09, 0.62, mud), 0.85, gFoam);')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gFlowN, 0.0)).xyz) * (gl_FrontFacing ? 1.0 : -1.0);');
    };
    return mat;
  }
  function build(f: Water) {
    skin ??= wrap(loader.load(`${o.base}/water_skin.webp`)); const nx = f.nx, ny = f.ny, data = () => { const t = new THREE.DataTexture(new Uint16Array(nx * ny * 4), nx, ny, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };
    A = data(); B = data(); U.tA.value = A; U.tB.value = B; U.tSkin.value = skin; U.grid.value.set(f.s0, f.t0, 1 / (nx * f.dx), 1 / (ny * f.dx)); U.mid.value.set(f.centre[0], f.centre[2]); U.along.value.set(f.dir[0], f.dir[2]);
    // points a quarter of a metre apart where the water is worked out, and a skirt out to the horizon
    const sx = nx * 2, sy = ny * 2, xs: number[] = [], ys: number[] = [], W = nx * f.dx, H = ny * f.dx, far = [420, 160, 70, 30, 14, 6, 2.5, 1]; for (const d of far) { xs.push(-d); ys.push(-d); } for (let i = 0; i <= sx; i++) xs.push(W * i / sx); for (let j = 0; j <= sy; j++) ys.push(H * j / sy); for (const d of [...far].reverse()) { xs.push(W + d); ys.push(H + d); }
    const pos = new Float32Array(xs.length * ys.length * 3), idx = new Uint32Array((xs.length - 1) * (ys.length - 1) * 6); let k = 0, q = 0; for (const y of ys) for (const x of xs) { pos[k++] = x + f.s0; pos[k++] = 0; pos[k++] = y + f.t0; }
    for (let j = 0; j + 1 < ys.length; j++) for (let i = 0; i + 1 < xs.length; i++) { const a = j * xs.length + i, b = a + 1, c = a + xs.length, d = c + 1; idx.set([a, c, b, b, c, d], q); q += 6; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const lay = new Float32Array(pos.length / 3); let open = 0; for (let i = 0; i < lay.length; i++) { const s = pos[3 * i], t = pos[3 * i + 2]; lay[i] = f.still(f.centre[0] + f.dir[0] * s + f.side[0] * t, f.centre[2] + f.dir[2] * s + f.side[2] * t); if (lay[i]) open = 1; } geo.setAttribute('lay', new THREE.BufferAttribute(lay, 1)); U.open.value = open;      // where the land falls away the water lies lower
    mesh = new THREE.Mesh(geo, make()); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.renderOrder = 2; scene.add(mesh);
  }
  const clean = () => { if (!mesh) return; scene.remove(mesh); mesh.geometry.dispose(); mat!.envMap = null; A!.dispose(); B!.dispose(); mesh = null; };
  let seen: Float32Array | null = null;      // the surface as it is drawn: on its way to where the last step has brought it, when that is drawn in several pictures
  function load(f: Water, ease: number) {
    if (!seen || seen.length !== f.eta.length || ease >= 1) (seen ??= new Float32Array(f.eta.length)).length === f.eta.length ? seen.set(f.eta) : (seen = Float32Array.from(f.eta)); else for (let k = 0; k < seen.length; k++) seen[k] += (f.eta[k] - seen[k]) * ease;
    const { nx, ny, zb, U: u, V: v, foam } = f, eta = seen, a = A!.image.data as unknown as Uint16Array, b = B!.image.data as unknown as Uint16Array;
    for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
      let e = eta[k], h = e - zb[k]; if (h < 0.004) { let s = 0, n = 0; h = 0; for (const m of [i ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j ? k - nx : -1, j < ny - 1 ? k + nx : -1]) if (m >= 0 && eta[m] - zb[m] > 0.03) { s += eta[m]; n++; } if (n) e = s / n; }          // (its surface goes on level into the wall it stands against)
      const q = 4 * k; a[q] = half(e); a[q + 1] = half(h); a[q + 2] = half(foam[k]); b[q] = half(u[k]); b[q + 1] = half(v[k]);
    } A!.needsUpdate = B!.needsUpdate = true;
  }
  // ---- spray: sheets of drops thrown up where it hits, that rise, spread and fall back
  let most = o.most; const off = new Float32Array(most * 4), vel = new Float32Array(most * 4), look = new Float32Array(most * 4); let n = 0; interface Drop { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; life: number; size: number; spin: number; form: number; a: number } const live: Drop[] = [];
  const quad = new THREE.InstancedBufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]); const iOff = new THREE.InstancedBufferAttribute(off, 4), iVel = new THREE.InstancedBufferAttribute(vel, 4), iLook = new THREE.InstancedBufferAttribute(look, 4); for (const t of [iOff, iVel, iLook]) t.setUsage(THREE.DynamicDrawUsage); quad.setAttribute('off', iOff); quad.setAttribute('vel', iVel); quad.setAttribute('look', iLook);
  const sprayMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { tDrop: { value: null }, light: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: `attribute vec4 off, vel, look; varying vec2 vUv; varying float vA; void main() { float c = cos(look.x), s = sin(look.x); vec2 p = mat2(c, s, -s, c) * position.xy; vUv = position.xy * 0.5 + 0.25 + vec2(mod(look.y, 2.0), floor(look.y / 2.0)) * 0.5; vA = look.z;
      vec4 mv = viewMatrix * vec4(off.xyz, 1.0); mv.xy += p * off.w * vec2(1.0, look.w); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D tDrop; uniform vec3 light; varying vec2 vUv; varying float vA; void main() { float a = texture2D(tDrop, vUv).r * vA; if (a < 0.004) discard; gl_FragColor = vec4(light * 0.93, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
  const spray = new THREE.Mesh(quad, sprayMat); spray.frustumCulled = false; spray.renderOrder = 5; spray.visible = false; scene.add(spray); const R = Math.random, rr = (a: number, b: number) => a + (b - a) * R(); let owed = 0;
  const throwUp = (p: Vec3, vx: number, vy: number, vz: number, size: number, a: number, life: number) => { if (live.length < most) live.push({ x: p[0], y: p[1], z: p[2], vx, vy, vz, t: 0, life, size, spin: rr(-0.5, 0.5), form: Math.floor(R() * 4), a }); };
  function spatter(f: Water, dt: number, mud: boolean) {
    const hits = f.hits; if (hits.length) { let P = 0; for (const h of hits) P += h.v * h.v * Math.min(h.h, 2); owed += Math.min(420, P * 3.2) * dt; while (owed >= 1) { owed--; let x = R() * P, h = hits[0]; for (const c of hits) { x -= c.v * c.v * Math.min(c.h, 2); if (x <= 0) { h = c; break; } } const v = h.v, big = Math.min(1, h.h / 1.5); throwUp([h.p[0] + rr(-0.2, 0.2) + h.n[0] * 0.15, h.p[1] + rr(-0.1, 0.15), h.p[2] + rr(-0.2, 0.2) + h.n[2] * 0.15], h.n[0] * v * rr(0.02, 0.35) + rr(-0.5, 0.5), v * rr(0.35, 1.15), h.n[2] * v * rr(0.02, 0.35) + rr(-0.5, 0.5), rr(0.5, 1.1) * (0.6 + 1.5 * big) * (0.5 + 0.09 * Math.min(v, 9)), mud ? 0.55 : 0.8, rr(0.6, 1.3)); } }
    // and off the front of a wave as it tumbles
    const { nx, ny, dx } = f; for (let i = 0; i < Math.min(900, nx * ny * dt * 3); i++) { const k = 1 + Math.floor(R() * (ny - 2)) * nx + Math.floor(R() * (nx - 2)); if (f.foam[k] < 0.55 || mud) continue; const h = f.eta[k] - f.zb[k], sp = hyp2(f.U[k], f.V[k]), step = Math.abs(f.eta[k + 1] - f.eta[k]) / dx; if (sp < 2.5 || step < 0.22 || h < 0.1) continue; const s = (k % nx + R()) * dx + f.s0, t = (Math.floor(k / nx) + R()) * dx + f.t0, x = f.centre[0] + f.dir[0] * s + f.side[0] * t, z = f.centre[2] + f.dir[2] * s + f.side[2] * t; throwUp([x, f.floor + f.eta[k] + f.still(x, z) + 0.05, z], f.dir[0] * f.U[k] * rr(0.9, 1.25) + rr(-0.6, 0.6), rr(0.3, 0.16 * sp + 0.9), f.dir[2] * f.U[k] * rr(0.9, 1.25) + rr(-0.6, 0.6), rr(0.5, 1.2) * (0.6 + 0.35 * Math.min(h, 4)), 0.6, rr(0.5, 1.0)); }
  }
  function fly(dt: number) {
    n = 0; for (let i = 0; i < live.length; i++) { const p = live[i]; p.t += dt; if (p.t >= p.life) continue; const drag = Math.exp(-0.9 * dt); p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag - 9.81 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const k = p.t / p.life, s = p.size * (0.55 + 1.3 * Math.sqrt(k)), j = 4 * n; off[j] = p.x; off[j + 1] = p.y + 0.2 * s; off[j + 2] = p.z; off[j + 3] = s; look[j] = p.spin; look[j + 1] = p.form; look[j + 2] = p.a * Math.min(1, k * 9) * (1 - k) * (1 - 0.4 * k); look[j + 3] = 1 + 0.05 * Math.abs(p.vy); live[n++] = p; } live.length = n; quad.instanceCount = n; iOff.needsUpdate = iLook.needsUpdate = true; spray.visible = n > 0;
  }
  const early = setTimeout(() => { skin ??= wrap(loader.load(`${o.base}/water_skin.webp`)); drop ??= loader.load(`${o.base}/splash.webp`); }, 1500);        // there before anybody asks for a flood
  let murk: Murk | null = null;
  return {
    /** What a flood is drawn with, to have its shaders made ahead. */
    ahead() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(9), 3)); g.setAttribute('lay', new THREE.Float32BufferAttribute(new Float32Array(3), 1)); const m = new THREE.Mesh(g, make()); m.receiveShadow = true; return m; },
    get murk() { return murk; },
    // how high the water stands here and within so many metres (minus infinity where there is none)
    surface(x, z, round) { if (!now) return -Infinity; let top = -Infinity; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const w = now.at(x + i * round, z + j * round); if (w.h > 0.05) top = Math.max(top, now.floor + w.eta + w.lie); } return top; },
    get room() { return most; }, set room(x: number) { most = Math.min(o.most, x); live.length = Math.min(live.length, most); },
    /** The spray that is in the air goes: the picture has been taken to another moment. */
    hush() { if (live.length) { live.length = 0; fly(0); } },
    update(flow, dt, mud, ground, sky, ease = 1, turn = dt) {      // (turn: how far the moment shown has moved, back or on: the ripples go with it)
      if (flow !== now) { clean(); now = flow; if (flow) { build(flow); owed = 0; } } if (!flow) { murk = null; if (live.length) fly(dt); return; }
      if (mat && !mat.envMap && sky) { const t = sky(); if (t) { mat.envMap = t; mat.envMapIntensity = mud ? 0.8 : 1.35; mat.needsUpdate = true; } }
      clock += turn; U.time.value = clock; U.mud.value = mud ? 1 : 0; U.silt.value = flow.sea ? 1 : 0; U.floorY.value = flow.floor + ground[1]; load(flow, ease);
      const c = o.camera.position, w = flow.at(c.x, c.z); murk = w.h > 0.05 && c.y < flow.floor + w.eta + w.lie ? (mud ? { col: 0x3b2c1c, thick: 5 } : flow.sea ? { col: 0x4d5f57, thick: 0.3 } : { col: 0x6a5636, thick: 0.75 }) : null;
      drop ??= loader.load(`${o.base}/splash.webp`); sprayMat.uniforms.tDrop.value = drop; if (mud) (sprayMat.uniforms.light.value as THREE_NS.Color).setRGB(0.24, 0.18, 0.12); else (sprayMat.uniforms.light.value as THREE_NS.Color).setRGB(0.8, 0.8, 0.79); if (dt > 0) spatter(flow, dt, mud); fly(dt);
    },
    dispose() { clearTimeout(early); clean(); mat?.dispose(); scene.remove(spray); quad.dispose(); sprayMat.dispose(); skin?.dispose(); drop?.dispose(); },
  };
}
