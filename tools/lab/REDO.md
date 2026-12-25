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

## Done, and where it is

Live since 24 December, 3:39 pm; porch, finishes, bricks and plaster since 6:32 pm.

- **Physics** (`sim.ts`, `structure.ts`, `fracture.ts`): Rapier for what moves, a structural solver for what holds together. What is worth knowing:
  - A wheel or a foot pushes no harder than what lies under it can push back (`backing()`), or a loose panel is shot off by a car's springs.
  - Rubble that is wedged and only trembles goes to sleep after five seconds.
  - Fixings in burning timber weaken as EN 1995-1-2 6.2.2.1 has it (`charred()`); without that a burning house stood far too long.
  - A building carries everything that belongs to it when it is picked up (`company()`, `lot`).
  - What is small and loose does not count as ground for a building: it is taken along if it lies in it, and shoved out from under it when it is let down (`minor()`, `clearWay()`); otherwise
    a bit of a broken lamp under one corner racks the whole house apart.
  - The links of a bending member run into each other as blunt points (`linkOf()`). With square ends a load whose edge stood over a joint was squeezed sideways with ten times its weight, and
    the plank broke. A member sags no faster than its load can follow (`follow()`).
  - A fixing over a wide patch is spread over four corners (legs on a floor); brickwork is bedded all the way round its flue.
  - A skin of brick is held by wall ties (`FIXINGS.tie`): stiff across, soft along, so that house and brick can settle each in its own way.
- **Light in rooms** (`sky.ts`, `skywork.ts`, `sky.worker.ts`): how much sky every place sees, solved in a grid in a worker, one bounce. The eye adapts (`seeRooms`).
- **Shapes** (`forms.ts`, `laid.ts`): what a structural part has, in Max, that a plain length of its section does not show. Walls of brick are laid brick by brick.
- **Models** (`tools/lab/kit`): named pieces with weights and joints, in Max and Low. `python3 build.py [--phys] names; node pack.mjs`.

## Finishes (`coat.ts`, `paints.ts`, `swatch.ts`, `PaintPanel.tsx`)

A finish works on the surface that is there; none is a flat colour. One shader for structural parts and models, 23 finishes by what they go on: wood, metal, masonry, clay, cloth, plastic, glass.
It reads the grain out of the map under it (how light a place is against what is round it), how open it is (the ambient-occlusion channel) and where the edges are, and two maps of its own
(`plaster.py`): what a brush, roller or spray gun leaves, and how unevenly a coat lies and wears. On a part the colour, gloss and wear are uniforms; on a model they travel with the points, and
the model is dressed again from its packed file (`wearing()`), so any surface of any model can be painted by itself.

- A part keeps its finishes in `coats` (and as one word in `ck`, which is part of every cache key). Broken pieces inherit them, saving and restoring carries them.
- The brush finds its surface on the picture, not on the simpler bodies of the physics (`surfaceAt`). One stroke goes over the piece, everything of the same stuff in the same plane, or everything like it in the building.
- The colour cards are photographs of the finish on that very surface, one made per frame (`swatch.ts`).

## Bricks and plaster (`brickworks.py`, `plaster.py`, `kit/bricks.py`)

Every brick on a map is made for itself: creases, sand, kiln flashes, chipped arrises, and mortar with its own sand. Maps: `bricks` (single faces, for models built brick by brick), `brickwork`, `blockwork`, `mortar`.
The render is some six hundred strokes of a float, each flattening what lies under it. In numbers, not baked in Blender: a brick wall 2.4 m high at 0.4 mm a point is made in lengths, joined inside a joint.

## Speed

A frame at rest costs next to nothing: members are only bent again when they have moved by more than a fiftieth of a millimetre (`bentSince()`), and the shadow map is only drawn again when something has
moved, come, gone or changed its shape (`shaken`), with a look every 24 frames all the same. `scratch/shade.cjs` compares the picture with one whose shadows are fresh after everything that can change them.

In a disaster the physics is what counts. Models in a standing building are worked out every fourth step while the lab runs at 120 a second (`strainKit`), members far from their strength every other one,
which pieces of a model hold a fixing is found once (`gripOf`), and the structural solver stops when a hundredth of what was missing is left. What still does not fit into 22 ms of a frame is not caught up with:
everything then goes on smoothly in slightly slower motion (`toll` in `view.ts`). `scratch/qprof.mjs kind level seconds root from` shows where the time goes, `scratch/panic.mjs` looks for a run that breaks off.

## The camera

It opens on the whole house from its porch side, in the part of the window that the panels leave free (`overlook()`). It floats: rising water lifts it (`torrent.surface`). Steered under water it sees
a few metres of murk with light falling in from above (the end of `printMat` in `post.ts`).

## Tests

`node tests/physics.test.mjs [sections]`, `tests/kits.test.mjs`, `tests/structure.test.mjs`, `tests/frame.test.mjs`. In `scratch/`: `fit.mjs` (does anything in the house stand inside anything else, is everything fixed, what works hardest at rest),
`beat.mjs [old]` (what each disaster does to the house, now and on `main`), `detach.mjs` (every wall panel taken loose in turn), `carry.mjs`, `drop5.mjs`, `flier.mjs`.
