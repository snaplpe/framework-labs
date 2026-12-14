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

// ---- tiny procedural PBR textures (canvas-based, no network assets) -------
function canvasTex(size: number, paint: (ctx: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  paint(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function woodTexture() {
  return canvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#b07a46';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 26; i++) {
      const y = (i / 26) * s + (Math.sin(i * 12.9) * 3);
      ctx.strokeStyle = `rgba(70,42,20,${0.12 + 0.1 * Math.abs(Math.sin(i))})`;
      ctx.lineWidth = 1 + Math.random() * 1.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= s; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * 2.2);
      ctx.stroke();
    }
  });
}

/** Soft round sprite for particle systems (fire, smoke) — avoids the hard-edged
 *  square look of an untextured THREE.PointsMaterial. */
function dotSprite(inner: string, outer: string) {
  return canvasTex(64, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.5, outer);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

function sidingTexture() {
  return canvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#ece6d8';
    ctx.fillRect(0, 0, s, s);
    const rows = 10;
    for (let i = 0; i <= rows; i++) {
      const y = (i / rows) * s;
      ctx.fillStyle = 'rgba(0,0,0,0.065)';
      ctx.fillRect(0, y - 1.5, s, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(0, y, s, 2);
    }
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = `rgba(90,80,60,${Math.random() * 0.04})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
  });
}

function shingleTexture() {
  return canvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#7a3a2c';
    ctx.fillRect(0, 0, s, s);
    const rows = 12, cols = 10;
    for (let r = 0; r < rows; r++) {
      const y = (r / rows) * s;
      const off = (r % 2) * (s / cols / 2);
      for (let c = -1; c <= cols; c++) {
        const x = off + (c / cols) * s;
        const shade = 0.82 + Math.random() * 0.22;
        ctx.fillStyle = `rgba(${Math.round(122 * shade)},${Math.round(58 * shade)},${Math.round(44 * shade)},1)`;
        ctx.fillRect(x, y, s / cols - 2, s / rows - 2);
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y); ctx.stroke();
    }
  });
}


function concreteTexture() {
  return canvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#9aa2ac';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 2200; i++) {
      const v = Math.random() * 40 - 20;
      ctx.fillStyle = `rgba(${150 + v},${156 + v},${166 + v},0.5)`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 1.4, 1.4);
    }
  });
}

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

// Real tangent-space normal maps, baked in Blender/Cycles from procedural
// bump sources (brick-row lap siding, voronoi+noise shingle scales, wave-
// distorted wood grain) rather than drawn — so grazing light actually
// catches board seams, shingle edges and grain instead of the surface
// reading flat under anything but head-on light.
function loadNormal(path: string, repeat: [number, number]) {
  const loader = new THREE.TextureLoader();
  const tex = loader.load(path);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(...repeat);
  return tex;
}

function buildMaterials() {
  const wood = woodTexture(); wood.repeat.set(1, 3);
  const siding = sidingTexture(); siding.repeat.set(2, 1);
  const shingle = shingleTexture(); shingle.repeat.set(2, 1.4);
  const concrete = concreteTexture(); concrete.repeat.set(2, 2);
  const woodN = loadNormal('/textures/wood_normal.png', [1, 3]);
  const sidingN = loadNormal('/textures/siding_normal.png', [2, 1]);
  const shingleN = loadNormal('/textures/shingle_normal.png', [2, 1.4]);
  return {
    concrete: new THREE.MeshStandardMaterial({ map: concrete, color: 0xd7dade, roughness: 0.92, envMapIntensity: 0.6 }),
    wood: new THREE.MeshStandardMaterial({
      map: wood, color: 0xffffff, roughness: 0.75, envMapIntensity: 0.5,
      normalMap: woodN, normalScale: new THREE.Vector2(0.6, 0.6),
    }),
    wall: new THREE.MeshStandardMaterial({
      map: siding, color: 0xffffff, roughness: 0.88, envMapIntensity: 0.5,
      normalMap: sidingN, normalScale: new THREE.Vector2(0.9, 0.9),
    }),
    roof: new THREE.MeshStandardMaterial({
      map: shingle, color: 0xffffff, roughness: 0.75, envMapIntensity: 0.6,
      normalMap: shingleN, normalScale: new THREE.Vector2(1.1, 1.1),
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x7fa8c9, roughness: 0.05, metalness: 0, transmission: 0.55, thickness: 0.05,
      envMapIntensity: 1.4, clearcoat: 0.6, clearcoatRoughness: 0.1,
    }),
  };
}
let MAT: ReturnType<typeof buildMaterials>;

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
  private glowWash!: THREE.PointLight;
  private sun!: THREE.DirectionalLight;
  private label?: (phase: string, index: number, progress: number) => void;
  private raf = 0;
  private t0 = performance.now();
  private last = 0;
  private phaseLock: number | null = null;
  private phaseLockStart = 0;
  // Easter egg: click the house to blow it apart, then it reassembles.
  private exploding = false;
  private explodeStart = 0;
  // Lightweight accumulation motion blur: render the scene to a texture, then
  // blend it over last frame's result (itself faded), both to the screen and
  // to a buffer that becomes "last frame" next time. Alpha fades along with
  // color so the trail dissolves back to full transparency in a few frames
  // instead of permanently darkening the panel's see-through background.
  private rtScene!: THREE.WebGLRenderTarget;
  private rtAccum: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private accumIndex = 0;
  private blurScene = new THREE.Scene();
  private blurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private blurMat!: THREE.ShaderMaterial;
  private motionBlurOK = true;

  constructor(canvas: HTMLCanvasElement, onPhase?: (phase: string, index: number, progress: number) => void) {
    this.label = onPhase;
    MAT = buildMaterials();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Filmic response + correct color management, like a real render pipeline.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.setupMotionBlur();

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    this.camera.position.set(7.2, 4.6, 9.2);
    this.camera.lookAt(0, 1.4, 0);

    // No scene fog: fog was there to fade geometry into a sky dome that no
    // longer exists (the panel's own CSS background shows through instead),
    // and at this camera angle its near/far planes created their own false
    // "horizon" line on the large water sheet — the same problem removing
    // the ground was meant to fix, just moved one step later.

    // Baked equirectangular sky (Blender/Cycles, Hosek-Wilkie) drives both the
    // environment reflections (glass, metal) and the ambient fill light.
    new THREE.TextureLoader().load('/textures/sky.jpg', (tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envRT = pmrem.fromEquirectangular(tex);
      this.scene.environment = envRT.texture;
      tex.dispose();
      pmrem.dispose();
    });

    // lighting: cool ambient + warm key, like the editor viewport
    this.scene.add(new THREE.HemisphereLight(0xbcd0ff, 0x30241c, 0.55));
    this.sun = new THREE.DirectionalLight(0xffe8c8, 2.2);
    this.sun.position.set(6, 9, 4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -8;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = 8;
    this.sun.shadow.bias = -0.0025;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun);
    // soft rim/fill so the shaded side of the house doesn't go flat black
    const fill = new THREE.DirectionalLight(0x9db8ff, 0.4);
    fill.position.set(-6, 4, -5);
    this.scene.add(fill);

    // No visible ground/sky — the panel's own CSS background shows through
    // (renderer is alpha:true, scene.background is never set). A shadow-only
    // catcher keeps the house grounded (a soft contact shadow) without
    // drawing any surface of its own.
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 48),
      new THREE.ShadowMaterial({ opacity: 0.38 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.251;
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
    // Radial alpha falloff so the water sheet dissolves into the panel's own
    // background instead of ending in a hard "horizon" edge. A gradual UV
    // gradient alone isn't enough here: at this grazing camera angle,
    // perspective foreshortening squeezes any finite-radius rim into just a
    // few screen pixels near the horizon, so even a soft fade still reads as
    // a hard line. Instead the disc is made large enough (60 units, vs. a
    // ~2-unit house) that its rim — and the fade zone leading up to it — sits
    // well outside the camera's frustum; only the uniform opaque core is
    // ever actually on screen, so no edge is visible at all.
    const fade = canvasTex(256, (ctx, s) => {
      const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.02, s / 2, s / 2, s / 2);
      g.addColorStop(0, '#fff');
      g.addColorStop(0.22, '#fff');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
    });
    fade.wrapS = fade.wrapT = THREE.ClampToEdgeWrapping;
    this.water = new THREE.Mesh(
      new THREE.CylinderGeometry(60, 60, 0.1, 64),
      new THREE.MeshPhysicalMaterial({
        color: 0x2a6a9e, transparent: true, opacity: 0.82, roughness: 0.4,
        envMapIntensity: 0.8, clearcoat: 0.5, clearcoatRoughness: 0.35,
        alphaMap: fade,
      })
    );
    this.water.visible = false;
    this.scene.add(this.water);
    const dGeo: THREE.BufferGeometry = new THREE.BoxGeometry(0.5, 0.12, 0.3);
    const dMat = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.9, transparent: true, opacity: 0 });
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
    const n = 220;
    const flameSprite = dotSprite('rgba(255,241,189,1)', 'rgba(255,110,24,0.9)');
    const smokeSprite = dotSprite('rgba(120,120,120,0.9)', 'rgba(60,60,60,0.35)');
    const flameGeo = new THREE.BufferGeometry();
    flameGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.flames = new THREE.Points(
      flameGeo,
      new THREE.PointsMaterial({
        color: 0xff9a3c, size: 0.42, map: flameSprite, transparent: true, opacity: 0,
        depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
      })
    );

    // Smoke gets its own tiny shader so every puff can fade in as it's born
    // and fade out again before it recycles, instead of the whole system
    // jumping to one flat opacity — that hard pop-in/out is what was reading
    // as a break in continuity.
    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    smokeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(n), 1));
    this.smoke = new THREE.Points(
      smokeGeo,
      new THREE.ShaderMaterial({
        uniforms: { uMap: { value: smokeSprite }, uOpacity: { value: 0 }, uSize: { value: 150 } },
        vertexShader: `
          attribute float aAlpha;
          varying float vAlpha;
          uniform float uSize;
          void main() {
            vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = uSize / -mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          uniform float uOpacity;
          varying float vAlpha;
          void main() {
            vec4 tex = texture2D(uMap, gl_PointCoord);
            float a = tex.a * vAlpha * uOpacity;
            if (a < 0.01) discard;
            gl_FragColor = vec4(tex.rgb, a);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
      })
    );
    this.flames.visible = this.smoke.visible = false;
    this.scene.add(this.flames, this.smoke);
    // Core light (bright, short range — the visible "ember") plus a softer
    // wash that spills warm light across the nearby walls/ground so the fire
    // reads from a distance, not just as a point source in the doorway.
    this.glow = new THREE.PointLight(0xff7a28, 0, 7, 2);
    this.glow.position.set(0, 1.5, 0.55);
    this.glowWash = new THREE.PointLight(0xff9a4a, 0, 5.5, 1.6);
    this.glowWash.position.set(0, 0.9, 1.1);
    this.scene.add(this.glow, this.glowWash);
  }

  private setupMotionBlur() {
    try {
      const opts: THREE.RenderTargetOptions = { colorSpace: THREE.SRGBColorSpace };
      this.rtScene = new THREE.WebGLRenderTarget(2, 2, opts);
      this.rtAccum = [new THREE.WebGLRenderTarget(2, 2, opts), new THREE.WebGLRenderTarget(2, 2, opts)];
      this.blurMat = new THREE.ShaderMaterial({
        uniforms: { uCurrent: { value: null }, uPrev: { value: null }, uDecay: { value: 0.42 } },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        vertexShader: `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = vec4(position, 1.0); }
        `,
        fragmentShader: `
          varying vec2 vUv;
          uniform sampler2D uCurrent;
          uniform sampler2D uPrev;
          uniform float uDecay;
          void main() {
            vec4 cur = texture2D(uCurrent, vUv);
            vec4 prev = texture2D(uPrev, vUv);
            // Fade last frame's ghost before compositing this frame over it,
            // "over"-style, so untouched pixels dissolve back to transparent
            // in a few frames instead of darkening permanently.
            float prevA = prev.a * uDecay;
            float outA = cur.a + prevA * (1.0 - cur.a);
            vec3 outRGB = (cur.rgb * cur.a + prev.rgb * prevA * (1.0 - cur.a)) / max(outA, 0.0001);
            gl_FragColor = vec4(outRGB, outA);
          }
        `,
      });
      this.blurScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurMat));
    } catch {
      // Older/weaker GPUs: skip the effect and render straight to the canvas.
      this.motionBlurOK = false;
    }
  }

  // ---- simulation ---------------------------------------------------------
  resize() {
    const c = this.renderer.domElement;
    const w = c.clientWidth || 480, h = c.clientHeight || 420;
    this.renderer.setSize(w, h, false);
    if (this.motionBlurOK && this.rtAccum) {
      const pr = this.renderer.getPixelRatio();
      const pw = Math.max(2, Math.round(w * pr)), ph = Math.max(2, Math.round(h * pr));
      this.rtScene.setSize(pw, ph);
      this.rtAccum[0].setSize(pw, ph);
      this.rtAccum[1].setSize(pw, ph);
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Render the scene at absolute time t (seconds). Pure function of t. */
  setTime(t: number) {
    const ct = t % CYCLE;
    const phase = Math.floor(ct / PHASE_LEN);
    const pt = ct - phase * PHASE_LEN; // 0..PHASE_LEN within phase
    const ramp = Math.min(pt / 1.2, 1) * Math.min((PHASE_LEN - pt) / 1.2, 1); // ease in/out
    this.label?.(PHASES[phase], phase, pt / PHASE_LEN);

    // sun per hazard (dimmer during the fire phase so the glow reads)
    this.sun.intensity = phase === 3 ? 0.7 : 1.4;

    // reset hazard visuals
    this.water.visible = phase === 0;
    this.debris.forEach((d) => (d.visible = phase === 0));
    // Rain spans both flood and wind as one continuous shower, so it gets its
    // own envelope (ease in once at the very start, ease out once at the very
    // end) rather than the per-phase `ramp`, which would wrongly dip it down
    // again at the flood->wind seam in the middle.
    const rainSpan = PHASE_LEN * 2;
    const rainEnv = ct < rainSpan ? Math.min(ct / 1.2, 1) * Math.min((rainSpan - ct) / 1.2, 1) : 0;
    this.rain.visible = rainEnv > 0.002;
    this.flames.visible = this.smoke.visible = phase === 3;
    this.glow.intensity = this.glowWash.intensity = 0;

    // external force per part, then damped spring toward home pose
    if (this.exploding) {
      const et = (performance.now() - this.explodeStart) / 1000;
      const OUT = 0.9, HOLD = 0.35, BACK = 0.55, TOTAL = OUT + HOLD + BACK;
      const f = Math.min(et, OUT);
      for (const p of this.parts) {
        const scatter = new THREE.Vector3(
          p.home.x + p.vel.x * f,
          p.home.y + p.vel.y * f - 2.2 * f * f,
          p.home.z + p.vel.z * f
        );
        if (et < OUT + HOLD) {
          p.mesh.position.copy(scatter);
          p.mesh.rotation.set(p.rot.x + p.avel.x * f, p.avel.y * f, p.rot.z + p.avel.z * f);
        } else if (et < TOTAL) {
          const ease = 1 - Math.pow(1 - (et - OUT - HOLD) / BACK, 3);
          p.mesh.position.lerpVectors(scatter, p.home, ease);
          p.mesh.rotation.set(
            THREE.MathUtils.lerp(p.rot.x + p.avel.x * f, p.rot.x, ease),
            THREE.MathUtils.lerp(p.avel.y * f, 0, ease),
            THREE.MathUtils.lerp(p.rot.z + p.avel.z * f, p.rot.z, ease)
          );
        } else {
          this.exploding = false;
          p.mesh.position.copy(p.home);
          p.mesh.rotation.copy(p.rot);
        }
      }
    } else
    for (const p of this.parts) {
      let dx = 0, dy = 0, dz = 0, rx = 0, rz = 0;
      if (phase === 0) {
        // flood: water level + buoyant bob on light parts near the waterline.
        // Opacity rides the same ease-in/out "ramp" as the motion, so the
        // sheet dissolves in and out instead of popping at full strength.
        const level = 0.25 + ramp * 0.85;
        this.water.position.y = level + Math.sin(t * 1.7) * 0.04;
        (this.water.material as THREE.MeshPhysicalMaterial).opacity = 0.82 * ramp;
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
      // All debris share one material instance, so this fades every block at once.
      (this.debris[0].material as THREE.MeshStandardMaterial).opacity = ramp;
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
      (this.rain.material as THREE.LineBasicMaterial).opacity = (phase === 1 ? 0.55 : 0.3) * rainEnv;
    }
    if (phase === 3) {
      this.glow.intensity = (3.4 + Math.sin(t * 19) * 1.1 + Math.sin(t * 7.3) * 0.6) * ramp;
      this.glowWash.intensity = (1.6 + Math.sin(t * 11 + 2) * 0.5) * ramp;
      const fa = this.flames.geometry.attributes.position.array as Float32Array;
      const sa = this.smoke.geometry.attributes.position.array as Float32Array;
      const sAlpha = this.smoke.geometry.attributes.aAlpha.array as Float32Array;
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
        // Each puff eases in from nothing, holds, then dissolves back to
        // nothing well before it recycles — no particle ever just appears
        // or vanishes mid-frame.
        const fadeIn = Math.min(sl / 0.18, 1);
        const fadeOut = Math.min((1 - sl) / 0.4, 1);
        sAlpha[i] = fadeIn * fadeOut;
      }
      this.flames.geometry.attributes.position.needsUpdate = true;
      this.smoke.geometry.attributes.position.needsUpdate = true;
      this.smoke.geometry.attributes.aAlpha.needsUpdate = true;
      (this.flames.material as THREE.PointsMaterial).opacity = Math.min(1, 0.6 + 0.5 * Math.sin(t * 23)) * ramp;
      (this.smoke.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.55 * ramp;
    }

    // slow orbit so the model reads as 3D
    const a = t * 0.1;
    this.camera.position.set(Math.sin(a) * 2 + 7.0, 4.6, Math.cos(a) * 2 + 8.6);
    this.camera.lookAt(0, 1.4, 0);

    if (this.motionBlurOK && this.rtAccum) {
      // 1) scene -> offscreen texture. 2) blend it over the faded previous
      // accum buffer, writing both to a fresh accum buffer (next frame's
      // "previous") and straight to the canvas (this frame's picture).
      this.renderer.setRenderTarget(this.rtScene);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);

      const prev = this.rtAccum[this.accumIndex];
      const next = this.rtAccum[1 - this.accumIndex];
      this.blurMat.uniforms.uCurrent.value = this.rtScene.texture;
      this.blurMat.uniforms.uPrev.value = prev.texture;

      this.renderer.setRenderTarget(next);
      this.renderer.clear();
      this.renderer.render(this.blurScene, this.blurCamera);

      this.renderer.setRenderTarget(null);
      this.renderer.clear();
      this.renderer.render(this.blurScene, this.blurCamera);

      this.accumIndex = 1 - this.accumIndex;
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private loop(now: number) {
    const t =
      this.phaseLock !== null
        ? this.phaseLock * PHASE_LEN + (((now - this.phaseLockStart) / 1000) % PHASE_LEN)
        : (now - this.t0) / 1000;
    // cap updates at ~30 fps to stay light next to the form; this.last < 0 forces an
    // immediate redraw right after a phase jump, even when t moves backwards.
    if (this.last < 0 || t - this.last >= 1 / 30) {
      this.last = t;
      this.setTime(t);
    }
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Jump to and hold on one hazard (carousel selection). Pass null to resume
   *  the normal auto-advancing cycle, continuing seamlessly from here. */
  setPhaseLock(index: number | null) {
    const now = performance.now();
    if (index === null) {
      if (this.phaseLock !== null) {
        const elapsed = (now - this.phaseLockStart) / 1000;
        const resumeAt = this.phaseLock * PHASE_LEN + (elapsed % PHASE_LEN);
        this.t0 = now - resumeAt * 1000;
      }
      this.phaseLock = null;
    } else {
      this.phaseLock = index;
      this.phaseLockStart = now;
    }
    this.last = -1;
  }

  /** Easter egg: call with a click's page coordinates. If it lands on the
   *  house, blows the pieces apart and reassembles them a moment later. */
  tryExplodeAt(clientX: number, clientY: number) {
    if (this.exploding) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    if (ray.intersectObjects(this.house.children, true).length === 0) return;

    this.exploding = true;
    this.explodeStart = performance.now();
    for (const p of this.parts) {
      const dir = new THREE.Vector3(p.home.x, 0, p.home.z);
      if (dir.lengthSq() < 1e-4) dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      dir.normalize();
      const speed = 2.3 + Math.random() * 2.4;
      p.vel.set(dir.x * speed, 2.1 + Math.random() * 2.3, dir.z * speed);
      p.avel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
    }
  }

  /** Stop the live loop (setTime still renders on demand). */
  pause() {
    cancelAnimationFrame(this.raf);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.rtScene?.dispose();
    this.rtAccum?.forEach((rt) => rt.dispose());
    this.blurMat?.dispose();
    this.renderer.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}
