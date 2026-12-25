// A picture of a scene as a light sees it, taken when it is asked for and not with every frame: three.js's own shadow pass, borrowed for lights that are not in the scene.
import type * as THREE_NS from 'three';
// (three.js draws the far sides of things into its shadow pictures. Where the near side is wanted, what lies highest or reaches lowest, the camera is given its left and right swapped: then all faces turn over.)
export type Cast = (light: THREE_NS.DirectionalLight, scene: THREE_NS.Object3D, eyes: THREE_NS.Camera) => void;
export function createCast(THREE: typeof THREE_NS, renderer: THREE_NS.WebGLRenderer): { cast: Cast; dispose(): void } {
  // the shadow pass only works while something is being drawn, so something is: nothing much, into a corner of nowhere
  const stage = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), speck = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false })), nowhere = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }); speck.frustumCulled = false; stage.add(speck); let job: (() => void) | null = null; speck.onBeforeRender = () => { const j = job; job = null; j?.(); };
  return {
    cast(light, scene, eyes) {
      const S = renderer.shadowMap, asked = S.needsUpdate, auto = S.autoUpdate, was = renderer.getRenderTarget(); light.updateMatrixWorld(true); light.target.updateMatrixWorld(true);
      job = () => { S.autoUpdate = false; S.needsUpdate = true; S.render([light], scene as THREE_NS.Scene, eyes); S.needsUpdate = false; }; S.needsUpdate = false; S.autoUpdate = false; renderer.setRenderTarget(nowhere); renderer.render(stage, cam); renderer.setRenderTarget(was); S.needsUpdate = asked; S.autoUpdate = auto;
    },
    dispose() { nowhere.dispose(); speck.geometry.dispose(); (speck.material as THREE_NS.Material).dispose(); },
  };
}
