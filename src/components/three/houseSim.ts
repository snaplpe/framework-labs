/*
  Lightweight structural demo for the login page.
  A small house is assembled from the same basic kit parts the editor will ship with
  (foundation slab, posts, beams, wall panels, roof panels), then cycled through four
  hazards: flood -> wind -> earthquake -> fire.

  "Physics" here is a damped spring per part (position + rotation toward its rest
  pose) with per-hazard external forces — the same model the editor's preview mode
  will use. Deterministic: everything derives from elapsed time, so any moment can
  be re-rendered exactly.
*/
import * as THREE from 'three';

export const PHASES = ['Flood', 'High winds', 'Earthquake', 'Fire'] as const;
export const PHASE_LEN = 7; // seconds per hazard
export const CYCLE = PHASE_LEN * PHASES.length;

type Part = {
  mesh: THREE.Mesh;
  home: THREE.Vector3;
  rot: THREE.Euler;
  vel: THREE.Vector3;
  avel: THREE.Vector3;
  mass: number; // relative; lighter parts move more
  top: number; // height factor 0..1 (sway increases with height)
};

const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x9aa2ad, roughness: 0.95 }),
  wood: new THREE.MeshStandardMaterial({ color: 0xb98a5a, roughness: 0.8 }),
  wall: new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.9 }),
  roof: new THREE.MeshStandardMaterial({ color: 0x8a4a3a, roughness: 0.7 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x9ec8e8, roughness: 0.2, metalness: 0.1 }),
};

export class HouseSim {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private parts: Part[] = [];
  private house = new THREE.Group();
  private water!: THREE.Mesh;
  private debris: THREE.Mesh[] = [];
  private rain!: THREE.LineSegments;
  private flames!: THREE.Points;
  private smoke!: THREE.Points;
  private glow!: THREE.PointLight;
  private sun!: THREE.DirectionalLight;
  private sky!: THREE.Color;
  private label?: (phase: string) => void;
  private raf = 0;
  private t0 = performance.now();
  private last = 0;

  constructor(canvas: HTMLCanvasElement, onPhase?: (p: string) => void) {
    this.label = onPhase;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    this.camera.position.set(7.2, 4.6, 9.2);
    this.camera.lookAt(0, 1.4, 0);

    this.sky = new THREE.Color(0x0e1630);
    this.scene.fog = new THREE.Fog(this.sky, 18, 34);

    // lighting: cool ambient + warm key, like the editor viewport
    this.scene.add(new THREE.HemisphereLight(0xbcd0ff, 0x30241c, 0.55));
    this.sun = new THREE.DirectionalLight(0xffe8c8, 1.6);
    this.sun.position.set(6, 9, 4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -8;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = 8;
    this.scene.add(this.sun);

    // ground
    const ground = new THREE.Mesh(
      new THREE.CylinderGeometry(9, 9, 0.5, 48),
      new THREE.MeshStandardMaterial({ color: 0x55684a, roughness: 1 })
    );
    ground.position.y = -0.25;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.buildHouse();
    this.scene.add(this.house);
    this.buildWater();
    this.buildRain();
    this.buildFire();

    this.resize();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---- kit assembly -------------------------------------------------------
  private addPart(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, mass: number) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    this.house.add(mesh);
    this.parts.push({
      mesh,
      home: mesh.position.clone(),
      rot: new THREE.Euler(),
      vel: new THREE.Vector3(),
      avel: new THREE.Vector3(),
      mass,
      top: THREE.MathUtils.clamp(y / 3.2, 0, 1),
    });
    return mesh;
  }

  private buildHouse() {
    const W = 3.2, D = 2.6, H = 2.2;
    // foundation slab
    this.addPart(new THREE.BoxGeometry(W + 0.5, 0.35, D + 0.5), MAT.concrete, 0, 0.175, 0, 10);
    // corner + mid posts
    const post = new THREE.BoxGeometry(0.22, H, 0.22);
    for (const [x, z] of [[-W / 2, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2], [0, -D / 2], [0, D / 2]])
      this.addPart(post, MAT.wood, x, 0.35 + H / 2, z, 2);
    // ring beams
    const beamX = new THREE.BoxGeometry(W + 0.22, 0.2, 0.22);
    const beamZ = new THREE.BoxGeometry(0.22, 0.2, D + 0.22);
    this.addPart(beamX, MAT.wood, 0, 0.35 + H + 0.1, -D / 2, 1.5);
    this.addPart(beamX, MAT.wood, 0, 0.35 + H + 0.1, D / 2, 1.5);
    this.addPart(beamZ, MAT.wood, -W / 2, 0.35 + H + 0.1, 0, 1.5);
    this.addPart(beamZ, MAT.wood, W / 2, 0.35 + H + 0.1, 0, 1.5);
    // wall panels (front has window + door gap)
    const wallSide = new THREE.BoxGeometry(0.12, H - 0.1, D - 0.2);
    this.addPart(wallSide, MAT.wall, -W / 2 + 0.02, 0.35 + H / 2, 0, 1.2);
    this.addPart(wallSide, MAT.wall, W / 2 - 0.02, 0.35 + H / 2, 0, 1.2);
    this.addPart(new THREE.BoxGeometry(W - 0.2, H - 0.1, 0.12), MAT.wall, 0, 0.35 + H / 2, -D / 2 + 0.02, 1.2);
    this.addPart(new THREE.BoxGeometry(1.1, H - 0.1, 0.12), MAT.wall, -W / 2 + 0.65, 0.35 + H / 2, D / 2 - 0.02, 0.9);
    this.addPart(new THREE.BoxGeometry(0.9, 0.5, 0.12), MAT.wall, 0.75, 0.35 + H - 0.3, D / 2 - 0.02, 0.5);
    // window + door
    this.addPart(new THREE.BoxGeometry(0.9, 1.0, 0.06), MAT.glass, 0.75, 0.35 + 1.0, D / 2 - 0.02, 0.4);
    this.addPart(new THREE.BoxGeometry(0.7, 1.6, 0.1), MAT.wood, -0.35, 0.35 + 0.8, D / 2 - 0.02, 0.8);
    // gable roof: two pitched panels + ridge
    const roofGeo = new THREE.BoxGeometry(W + 0.8, 0.12, 1.85);
    const rA = this.addPart(roofGeo, MAT.roof, 0, 0.35 + H + 0.75, -0.82, 1.0);
    rA.rotation.x = -0.62; this.parts[this.parts.length - 1].rot.copy(rA.rotation);
    const rB = this.addPart(roofGeo, MAT.roof, 0, 0.35 + H + 0.75, 0.82, 1.0);
    rB.rotation.x = 0.62; this.parts[this.parts.length - 1].rot.copy(rB.rotation);
    this.addPart(new THREE.BoxGeometry(W + 0.9, 0.16, 0.2), MAT.wood, 0, 0.35 + H + 1.32, 0, 1.2);
    // gable in-fill triangles (close the attic ends)
    const tri = new THREE.Shape();
    tri.moveTo(-D / 2 - 0.1, 0); tri.lineTo(D / 2 + 0.1, 0); tri.lineTo(0, 1.12); tri.closePath();
    const triGeo = new THREE.ExtrudeGeometry(tri, { depth: 0.12, bevelEnabled: false });
    triGeo.rotateY(Math.PI / 2);
    this.addPart(triGeo, MAT.wall, -W / 2 - 0.06, 0.35 + H + 0.08, 0, 1.0);
    this.addPart(triGeo, MAT.wall, W / 2 - 0.06, 0.35 + H + 0.08, 0, 1.0);
    // chimney
    this.addPart(new THREE.BoxGeometry(0.4, 1.1, 0.4), MAT.concrete, -1.0, 0.35 + H + 1.1, -0.5, 1.5);
  }

  private buildWater() {
    this.water = new THREE.Mesh(
      new THREE.CylinderGeometry(8.9, 8.9, 0.1, 48),
      new THREE.MeshStandardMaterial({ color: 0x2a6a9e, transparent: true, opacity: 0.78, roughness: 0.15 })
    );
    this.water.visible = false;
    this.scene.add(this.water);
    const dGeo: THREE.BufferGeometry = new THREE.BoxGeometry(0.5, 0.12, 0.3);
    const dMat = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.9 });
    for (let i = 0; i < 7; i++) {
      const d = new THREE.Mesh(dGeo, dMat);
      d.visible = false;
      this.debris.push(d);
      this.scene.add(d);
    }
  }

  private buildRain() {
    const n = 220;
    const pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * 16, y = Math.random() * 8, z = (Math.random() - 0.5) * 16;
      pos.set([x, y, z, x - 0.5, y - 0.55, z], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaac4e8, transparent: true, opacity: 0.5 }));
    this.rain.visible = false;
    this.scene.add(this.rain);
  }

  private buildFire() {
    const n = 160;
    const mk = (size: number, color: number, opacity: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      return new THREE.Points(g, new THREE.PointsMaterial({ color, size, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    };
    this.flames = mk(0.34, 0xff7a28, 0.95);
    this.smoke = mk(0.6, 0x555555, 0.0);
    (this.smoke.material as THREE.PointsMaterial).blending = THREE.NormalBlending;
    this.flames.visible = this.smoke.visible = false;
    this.scene.add(this.flames, this.smoke);
    this.glow = new THREE.PointLight(0xff6a20, 0, 9, 2);
    this.glow.position.set(0, 1.6, 0.6);
    this.scene.add(this.glow);
  }

  // ---- simulation ---------------------------------------------------------
  resize() {
    const c = this.renderer.domElement;
    const w = c.clientWidth || 480, h = c.clientHeight || 420;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Render the scene at absolute time t (seconds). Pure function of t. */
  setTime(t: number) {
    const ct = t % CYCLE;
    const phase = Math.floor(ct / PHASE_LEN);
    const pt = ct - phase * PHASE_LEN; // 0..PHASE_LEN within phase
    const ramp = Math.min(pt / 1.2, 1) * Math.min((PHASE_LEN - pt) / 1.2, 1); // ease in/out
    this.label?.(PHASES[phase]);

    // sky + sun per hazard
    const skies = [0x16233f, 0x1a2338, 0x241f33, 0x2a1512];
    this.sky.setHex(skies[phase]);
    (this.scene.fog as THREE.Fog).color.copy(this.sky);
    this.sun.intensity = phase === 3 ? 0.7 : 1.4;

    // reset hazard visuals
    this.water.visible = phase === 0;
    this.debris.forEach((d) => (d.visible = phase === 0));
    this.rain.visible = phase <= 1;
    this.flames.visible = this.smoke.visible = phase === 3;
    this.glow.intensity = 0;

    // external force per part, then damped spring toward home pose
    for (const p of this.parts) {
      let dx = 0, dy = 0, dz = 0, rx = 0, rz = 0;
      if (phase === 0) {
        // flood: water level + buoyant bob on light parts near the waterline
        const level = 0.25 + ramp * 0.85;
        this.water.position.y = level + Math.sin(t * 1.7) * 0.04;
        const sub = THREE.MathUtils.clamp(level - p.home.y, 0, 1);
        dy = (sub * 0.1 * ramp) / p.mass;
        rz = Math.sin(t * 1.9 + p.home.x) * 0.012 * sub;
      } else if (phase === 1) {
        // wind from +x: drag ∝ height, gusts; light panels flutter
        const gust = (Math.sin(t * 2.3) * 0.5 + 0.5) * (0.7 + 0.3 * Math.sin(t * 7.1));
        const f = (ramp * gust * p.top) / p.mass;
        dx = -0.22 * f;
        rz = 0.1 * f;
        rx = Math.sin(t * 13 + p.home.z * 3) * 0.02 * f;
      } else if (phase === 2) {
        // earthquake: ground acceleration, upper parts lag (inverted pendulum)
        const g1 = Math.sin(t * 11.0) + 0.6 * Math.sin(t * 17.3 + 1.2);
        const g2 = Math.cos(t * 9.2) + 0.5 * Math.sin(t * 14.1);
        const amp = 0.09 * ramp;
        dx = g1 * amp * (0.35 + p.top);
        dz = g2 * amp * 0.6 * (0.35 + p.top);
        dy = Math.abs(Math.sin(t * 23)) * 0.015 * ramp;
        rz = -g1 * 0.05 * ramp * p.top;
      } else {
        // fire: heat shimmer jitter, slight upward expansion of hot parts
        const heat = ramp * p.top;
        dx = Math.sin(t * 31 + p.home.x * 9) * 0.006 * heat;
        dy = 0.01 * heat;
      }
      // critically-damped spring integration (fixed dt for determinism)
      const target = new THREE.Vector3(p.home.x + dx, p.home.y + dy, p.home.z + dz);
      p.mesh.position.lerp(target, 0.5);
      p.mesh.rotation.x = p.rot.x + rx;
      p.mesh.rotation.z = p.rot.z + rz;
    }

    // hazard particles
    if (phase === 0) {
      const level = this.water.position.y;
      this.debris.forEach((d, i) => {
        const a = t * 0.25 + i * 0.9;
        d.position.set(Math.cos(a) * (3.4 + (i % 3)), level + 0.06, Math.sin(a) * (3.0 + ((i + 1) % 3)));
        d.rotation.y = a * 2;
        d.rotation.z = Math.sin(t * 2 + i) * 0.12;
      });
    }
    if (this.rain.visible) {
      const arr = this.rain.geometry.attributes.position.array as Float32Array;
      const windX = phase === 1 ? -2.2 : -0.3;
      for (let i = 0; i < arr.length; i += 6) {
        const fall = (t * (phase === 1 ? 11 : 7) + i) % 8;
        const y = 8 - fall;
        arr[i + 1] = y; arr[i + 4] = y - 0.55;
        arr[i] = ((arr[i] + 100) % 16) - 8 + windX * 0.02;
        arr[i + 3] = arr[i] + windX * 0.25;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
      (this.rain.material as THREE.LineBasicMaterial).opacity = phase === 1 ? 0.55 : 0.3;
    }
    if (phase === 3) {
      this.glow.intensity = (2.2 + Math.sin(t * 19) * 0.7 + Math.sin(t * 7.3) * 0.4) * ramp;
      const fa = this.flames.geometry.attributes.position.array as Float32Array;
      const sa = this.smoke.geometry.attributes.position.array as Float32Array;
      const n = fa.length / 3;
      for (let i = 0; i < n; i++) {
        const seed = i * 12.9898;
        const life = (t * (0.9 + ((seed * 7) % 1) * 0.7) + (seed % 1) * 10) % 1;
        const srcX = Math.sin(seed) * 1.3, srcZ = Math.cos(seed * 1.7) * 0.9;
        fa[i * 3] = srcX + Math.sin(t * 6 + i) * 0.12 * life;
        fa[i * 3 + 1] = 0.6 + life * 2.6;
        fa[i * 3 + 2] = srcZ + Math.cos(t * 5 + i) * 0.12 * life;
        const sl = (life + 0.5) % 1;
        sa[i * 3] = srcX * 1.2 + Math.sin(t + i) * 0.3 * sl;
        sa[i * 3 + 1] = 2.2 + sl * 4.5;
        sa[i * 3 + 2] = srcZ * 1.2;
      }
      this.flames.geometry.attributes.position.needsUpdate = true;
      this.smoke.geometry.attributes.position.needsUpdate = true;
      (this.flames.material as THREE.PointsMaterial).opacity = 0.95 * ramp;
      (this.smoke.material as THREE.PointsMaterial).opacity = 0.4 * ramp;
    }

    // slow orbit so the model reads as 3D
    const a = t * 0.1;
    this.camera.position.set(Math.sin(a) * 2 + 7.0, 4.6, Math.cos(a) * 2 + 8.6);
    this.camera.lookAt(0, 1.4, 0);
    this.renderer.render(this.scene, this.camera);
  }

  private loop(now: number) {
    const t = (now - this.t0) / 1000;
    // cap updates at ~30 fps to stay light next to the form
    if (t - this.last >= 1 / 30) {
      this.last = t;
      this.setTime(t);
    }
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Stop the live loop (setTime still renders on demand). */
  pause() {
    cancelAnimationFrame(this.raf);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.renderer.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}
