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

## Direction (what the user asked for, in their words, and what it means here)

- "make it as good and realistic as possible, make two versions of everything, low quality with max physics, and max quality insane detail max
  physics": every one of the 182 parts gets a Max and a Low model and texture set. The physics is the same in both.
- "have everything accurately flex and break and everything should work accurate to real life": every part bends as its own material and breaks as
  its own material; numbers are checked against textbook formulas, building codes and published tests, and the source is written next to the number.
- "doing everything includes redoing physics and quality of the disasters": all of them, except the look and behaviour of the fire ("perfect").
- Furniture and fittings come apart too: a table loses its legs, a cabinet its doors, a window its panes (kits made of named pieces with joints).
- The clay tile roof keeps its look; its tiles break one by one. Parts should come loose a little more easily than the catalogue strength (FIX = 0.7).
- The hidden "apple" hill stays. The two mystery disasters are never described to the user.
- Do not add new features on the way. Nothing goes live before the tests pass and the pictures have been looked at.

## How each disaster is to work

- **Earthquake** (done): real recordings (`quakes.py` -> `quakes.ts`), played as ground movement through a cubic spline; five levels from El Centro 1940 to
  Kobe (Takatori) at more than double strength. The house's own frequency in the model is 8 to 9.5 Hz with 10% damping, as measured in timber houses.
- **Wind, storm:** gusts as frozen turbulence with the natural mix of sizes (von Karman spectrum) carried along by the mean wind; pressures on
  faces from wind-tunnel coefficients (ASCE 7) with stronger suction near windward edges, corners and ridges; the pressure inside follows the
  openings: a window broken on the windward side pumps the house up, one on the lee side sucks it in. Rubble needs one drag force, not thirty points.
- **Tornado:** the same loads in a vortex with strong inflow near the ground, a core with its pressure drop, smaller vortices inside the big ones; size and strength
  grow together. To look at: a lit, moving volume of cloud and dust, not a cone.
- **Flood, tsunami, landslide:** the shallow-water solver (`water.ts`, C kernel in `tools/lab/wasm`): the grid lies along the flow; walls are barriers on cell edges and take
  the pressure of the water on both their sides; what floats is dragged and slows the water in return; doors and broken windows let it in. Drawn from the solver's own surface,
  with foam where it breaks, spray where it hits.
- **Cars:** fronts that fold (soft bodies), wheels on springs, new models.
- **Dust and smoke:** lit puffs from a Blender smoke simulation, coloured by what broke; never brown dots.

## Progress

- [x] Folder on the PC, progress page, branch
- [x] Live fix: parts can be dropped anywhere on the big slab
- [x] 1. Engine core: Rapier 0.21, clusters, structural solver, resting piles that cost nothing (`physics.test.mjs 1-25` passes)
- [x] 2. Breaking: shards, bonds, glass that goes to dice, splinters, mortar, bars, crumbs (`fracture.ts`, `shards.ts`, `batch.ts`, `debris.ts`, textures from `tools/lab/forge`). Left: furniture in pieces (with the models), chimney as brickwork, fire code with broken pieces
- [ ] 3. Impacts and cars
- [ ] 4. Flood / tsunami / landslide solver  <- being written now
- [ ] 5. Wind, storm, tornado
- [x] 6. Earthquake (recorded ground motions). Left: tests, dust
- [ ] 7. Mystery ones brought up to the same standard
- [ ] 8. Disaster visuals
- [ ] 9. Models and textures (Max), light versions (Low)
- [ ] 10. Low / Max switch, lighting, speed
- [ ] 11. Final checks, live
