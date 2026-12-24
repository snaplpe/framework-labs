# 3D Lab redo: design and progress

Working notes for the full rebuild (branch `lab-redo`). Finished stages are merged to `main` and go live.
If the work is interrupted: read this file, look at the unticked boxes, carry on.

## Decisions (with the measurements behind them)

- **Rigid-body core: Rapier 0.21, SIMD build** (was 0.14). 480 convex shards falling: 11.0 -> 2.8 ms a step at 14 iterations. Resting contact
  impulse / (m g dt) = 1.000 (0.14 gave 1.25 and had to be calibrated). Falls back to the plain build where a browser has no WASM SIMD.
- **Buildings are clusters, not joints.** Parts fixed together share one rigid body (as NVIDIA Blast and Unreal's Chaos do). What passes
  through the fixings comes from our own structural solver, not from hundreds of physics joints: exact, no jitter, nearly free at rest.
- **Structural solver** (`structure.ts`): every part is a node with 6 degrees of freedom, every fixing a spring with a real slip modulus
  (Eurocode 5 for screws), a strength and a displacement at which it lets go. Block-sparse Cholesky, implicit time integration, so buildings
  sway at their own frequency in an earthquake and fixings yield, loosen and fail one after another. An anchored building rides the ground.
- **Breaking** (`fracture.ts`): panels, blocks, glass and tiles become convex Voronoi shards round the point of impact, held to each other
  by bonds of the material's own strength until those fail too. Members loaded slowly past their strength still snap in two.
- **Impacts:** the force a thing can put into what it hits is capped at what that thing can resist; the rest of the momentum stays with the striker.
- **Cars are soft bodies** (Rapier's own, with plastic flow). Tested: 1.5 t at 56 km/h into a rigid wall: 0.61 m crush, 34 g peak, 100 ms.
- **Flood, tsunami, debris flow:** a shallow-water solver on a grid (finite volumes) with the buildings in it, checked against Ritter's dam break
  and a Mantaflow run in Blender (front 8.7 m/s against 8.9 m/s in theory for a 2 m column).
- **Low and Max share all physics.** They differ only in models, textures, lighting and particles.
- **Fire stays as it is** (the user called it perfect). It only has to work with the new parts.

## Rules

- Keep the public shape of `Sim` (view, tests and hazards use it). `npm run test:lab` has to pass before anything is merged.
- Look at every new visual before keeping it.
- Update `C:\Users\Drkevin226\Desktop\Framework Labs 3D Lab` (progress page and pictures) as pieces land.

## Progress

- [x] Folder on the PC, progress page, branch
- [x] Live fix: parts can be dropped anywhere on the big slab
- [ ] 1. Engine core: Rapier 0.21, clusters, structural solver
- [ ] 2. Breaking: shards, bonds, glass, splinters, rubble budget
- [ ] 3. Impacts and cars
- [ ] 4. Flood / tsunami / landslide solver
- [ ] 5. Wind, storm, tornado
- [ ] 6. Earthquake (recorded ground motions)
- [ ] 7. Mystery ones brought up to the same standard
- [ ] 8. Disaster visuals
- [ ] 9. Models and textures (Max), light versions (Low)
- [ ] 10. Low / Max switch, lighting, speed
- [ ] 11. Final checks, live
