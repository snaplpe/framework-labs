# 3D Lab tools

Offline scripts behind the lab's assets and numbers. None of them run on the site or in CI.

| Script | Needs | What it does |
| --- | --- | --- |
| `sections.py` | Python with `gmsh` | Defines each part's real cross-section outline (root fillets, corner radii, eased edges, hollow cores, corrugations), meshes it with Gmsh and integrates area, second moments, product of inertia, elastic and plastic moduli, plus the convex outline and the collision pieces. Rewrites the `SECTIONS` block in `src/components/lab/engine/parts.ts`, so the shape that is drawn is the shape that is analysed. `--check` compares the rolled-steel sections with their published catalogue values. |
| `bake_textures.py` | Blender's Python (`bpy`, Cycles) | Procedural, real-scale node graphs for every material (steels, zinc, stainless, cast iron, aluminium, softwood, oak, glulam, LVL, CLT, OSB, bamboo, composites, concrete, sandstone ...), baked to raw colour / height / roughness arrays in `out/raw/`. |
| `pack_textures.py` | Python with `numpy`, `Pillow` | Turns the raw bakes into `public/textures/lab/*_color.webp`, `*_normal.webp` and `*_orm.webp` (occlusion, roughness, metalness), plus preview sheets in `out/`, and writes `engine/textures.ts` (each map's real size and average colour). |
| `fea_check.py` | The BlendTopo add-on's `core` package, `numpy` | Runs a 3D voxel finite-element model of the starter scene's loaded plank and compares it with beam theory. |
| `tests/rest.test.mjs` | Node 22.18+ | Puts every model that is made of pieces down on the ground eight ways: nothing may break or work near its limit just from standing there. `kit/strengthen.mjs` finds how strong a weak joint has to be and writes it to `kit/strength.json`, which `kit/pack.mjs` multiplies in. |
| `tests/physics.test.mjs` | Node 22.18+ | Runs the real engine headless and checks it against hand calculations: `npm run test:lab`. |

`out/` is scratch space and is not committed.

## Adding a part

1. Material data in `MATERIALS` (`engine/parts.ts`), if it is new: stiffness, strength (and compressive strength where it differs), shear strength, density, friction, brittle or ductile.
2. Its outline in `sections.py`; run it to regenerate the section table.
3. A material graph in `bake_textures.py` if it needs a new surface (new parts look factory-new: no wear), an entry in `pack_textures.py`, then run both.
4. One entry in `MEMBERS` and its place in `CATALOGUE` (`engine/parts.ts`). The card in the parts list, its profile icon, its size editor and its skin all come from that entry.
   A load is one entry in `SOLIDS` instead: a box or cylinder with a density, and the maps for its faces.
5. Look at it in the lab next to the others before keeping it: added surface detail has to make it read better, not busier.

Stress, tension points, deflection, buckling, yielding, fracture, carrying and rotation all come from the shared engine code.

## What the solver checks

- Bending about both axes plus axial force, at the corners of the section's convex outline. Sections with a product of inertia (angles, Z-purlins) use the unsymmetric-bending form, so they also deflect sideways.
- Tension against the material's tensile / bending strength and compression against its compressive strength (they differ for concrete, stone, cast iron and glass).
- Shear, V / Av.
- Euler buckling of members in compression, pi^2 E Imin / L^2, as a pin-ended strut.

Checked by `npm run test:lab`: every part's mass and rest state, reported stress against M y / I from its own moment diagram, the sideways lean of the angle and Z-purlin against the principal-axis solution, strut loads against Euler, and tension-governed failure of stone.

Parts resized from the gear button have their profile stretched in height and width (`scaleSection`): every section property follows exactly from the stretch, with wall thicknesses stretching too. Loads are rigid; those made of one material report their bearing stress against its crushing strength.

Fixings (Attach): two touching parts are joined rigidly, with fasteners chosen by the weaker material (`fixingFor` in `parts.ts`) and counted from how long the parts touch. Each frame the force and moment through every fixing are found from the balance of each part (weight, contact forces, acceleration), solved together by least squares; a fixing lets go when tension and shear against its fasteners, plus its moment, pass capacity. Fixing forces feed the member stress solver, so a plank fixed at one end is a cantilever. Checked in `npm run test:lab` against a cantilever and a hanging weight. Fastener strengths are typical working values, not design values for a particular product.

Where two fixed parts press together, friction takes shear and the bearing pressure resists moment before any fastener is loaded. A fixing also lets go once the parts have been dragged 12 mm out of line. Each part's balance is weighted by the size of the forces on it, so the uncertainty in a ten-tonne slab's contact forces does not end up in the fixings of a light board.

The house in the starter scene (`engine/prebuilt.ts`) is a list of 61 catalogue parts, fixed together where they touch (`sim.assemble`): walls, gable panels, a pitched roof of tiled panels with ridge tiles, gutters, downpipes and solar panels, and a free-standing deck. The Prebuilt tab places the same list. Windows, doors, the garage door and the solar panel are rigid units drawn from their real pieces (`unitModel` in `view.ts`).

What breaks, and how:

| | Breaks when | What happens |
| --- | --- | --- |
| Brittle member (timber, glass, concrete, masonry) | fibre stress, shear or buckling passes its strength for 0.1 s | snaps in two at the worst section; each piece keeps its fixings |
| Ductile member (steel, aluminium, PVC, lead) | the whole section yields | a plastic hinge forms and folds faster the more it is overloaded; a hard blow kinks it on the spot. When the hinge has turned through about four times the material's elongation at break (0.8 rad mild steel, 0.4 rad aluminium, 0.5 rad PVC) the metal at the outside of the bend has no stretch left and it tears there |
| Strut | axial load passes the Euler load for 0.25 s | kinks at mid-height (ductile) or snaps (brittle) |
| Fixing | tension, shear and moment pass the fasteners' capacity for 0.2 s, or the parts are dragged 12 mm out of line | lets go; the parts are free |
| Window, door, solar panel | the force through it passes its rating (`breaks` in `parts.ts`) for 0.2 s | its glass goes; the frame stays |
| Brick, block, stone | bearing stress passes its crushing strength for 0.2 s | splits in two |

Freeze (`sim.setFrozen`) makes every body fixed; a carried part is dynamic while it is held and fixed again when it is set down. No fixing forces are worked out while frozen.

Three things keep the physics steady, all checked in `npm run test:lab`:

- Mass and inertia of each member are calculated from its section and given to the body directly. Rapier 0.14 gets the inertia about the long axis of a row of colliders wrong by orders of magnitude, and fixed joints between such bodies diverge.
- Contacts are stiff (`CONTACT_HZ` 480), so a brick under a tonne sinks 1.5 mm, not through the floor. The contact forces Rapier reports are scaled per part to satisfy Newton's second law where that is unambiguous (`weigh`).
- A member's collision shape follows its bend no faster than 0.3 m/s and never into what it is lying on.

Round bars have rolling resistance (3% of weight). Nothing is put to sleep or held still artificially: a plank leaning five degrees falls over.

## Simulated disasters (`engine/hazards.ts`)

Each one loads the scene the way the real thing loads a building. Nothing is scripted to fall down: a part breaks or comes away only when the engine above says it does.

| | What it does to the parts | Settings |
| --- | --- | --- |
| Earthquake | Moves the ground (one kinematic body) along a synthetic record: a sum of sines with a Kanai-Tajimi acceleration spectrum, enveloped, scaled so its peak is the peak ground acceleration asked for, with a vertical component. A building shakes harder higher up: each part gets a further force of 2.75 z/h times its mass times the ground acceleration (the first-mode shape, as in ASCE 7's 1 + 2z/h with spectral amplification). Fixings work loose under the reversals (below). | 0.3, 0.6, 1.0, 1.8 g |
| Wind | Pressure q = ½ρv² on every face, sampled at five points: +0.8 on a face turned into the wind with nothing within 8 m upstream, −0.5 on a face turned away with an open wake, −0.7 on a face the wind runs along that has open air outside and a closed space behind (a roof, a side wall), −0.45 on the top of anything lying on the ground. Speed follows a power law with height and gusts. Once a window or door has gone, everything enclosing the building within 9 m of it gets +0.55 internal pressure. | 90 to 260 km/h sustained |
| Storm | The same wind in squalls that swing through tens of degrees; downbursts (air dropping and spreading outwards along the ground from a random point); lightning to the highest part near where it lands, which splits timber, breaks glass and throws what is close. | gusts to 120, 180, 240 km/h |
| Tornado | A Rankine vortex crossing the scene: tangential wind rising to the core radius and falling off beyond it, inflow, updraft, its own forward speed, and half the cyclostrophic pressure drop across anything enclosed. Core radius and forward speed scale with the rating, so a strong one is over a building for longer. | EF1, EF2, EF3, EF5 (to 430 km/h) |
| Flood | The front of a bore is a thin tongue running ahead of a steep face 1.6 depths long. Archimedes on the submerged share of each part's solid volume, heave damping, drag from the current. Water gets into a building slower than it rises outside (time constant 9 s, 14 s for a bore, under a second once glass has gone), and the walls and glass carry ρg times the difference in depth. A flash flood or tsunami arrives as a bore, deepest and fastest just behind its front, with a second surge. | 1.2 to 4 m, 0.6 to 9 m/s |
| Fire | Each part heats towards the gas round it (as hot as the hottest flame near it, following ISO 834; heat reaches a metre sideways and three up) at a rate set by how thick it is. Timber and board ignite at 300 °C and char at 0.5 to 1.0 mm a minute; what is left carries the load. Steel, aluminium, concrete, masonry, gypsum and glass lose strength and stiffness by the Eurocode curves; glass cracks at about 180 °C; aluminium is gone at 660 °C. Shown 90 times faster than life. | one ignition, several, a wildfire front |
| Car crashes | Vehicles at kerb weight (hatchback 1.15 t to bus 13 t), driven at speed until they first hit something, then free bodies with brakes on. A suspension model lifts them over kerbs up to knee height. | 1 to 10 vehicles, 50 to 130 km/h |
| Landslide | A debris flow, run by the same code as the flood with different numbers: bulk density 2000 kg/m³, a dynamic pressure of 1.5 ρv² on what it meets (Hungr 1984; Hong Kong GEO TGN 52), deepest at its head and thinning behind, with granite boulders riding at the head. It slows, stops and sets, and what is in it stays there. | 0.8 to 4 m deep, 3 to 15 m/s, boulders 0.4 to 2.2 m |
| ??? | Press it and see. | |
| ??? | Press this one and see, too. | |

Roof coverings. Clay pantiles are a section of their own (six rolls and pans, meshed by Gmsh like every other profile) with a baked clay map; the starter house carries 32 courses of them on four deck panels, each course a separate part held by tile nails and clips (360 N each in tension). A covering fixed over a roof takes the local peak suction (ASCE 7 components and cladding, GCp about -1.1 over 27 degrees) and 0.7 of a tornado's pressure drop, and comes off when that lift beats its weight and its nails for a quarter of a second. Checked on the house: a thunderstorm and a category 1 hurricane leave the roof alone, category 3 strips the tiles and leaves the walls, an EF1 tornado takes most of the tiles, EF2 the tiles and most walls. PVC gutters and downpipes are brittle: they snap into lengths, they do not fold.

Fittings and furniture (51 of them) are modelled in Blender by `tools/lab/kits_bake.py`: bevelled, rounded and turned solids at real size, with ambient occlusion baked into vertex colours by Cycles, written to `public/models/lab/kits.bin` (1.6 MB) and loaded in the background (the simple solids in `kits.ts` stand in until it arrives). The same script writes each one's size, mass and collision boxes into `parts.ts`: a table is a top on four legs, a parasol a base, a pole and a canopy, so things go under and between them. Glass ones break at a set force.

Typing `apple` in the lab stands the scene on a grassy hill at golden hour (`meadow.ts`): 190,000 instanced blades that lean with travelling gusts, a sky dome that also lights the reflections, long shadows. It is drawing only; the ground the physics uses does not change.

Earthquake: the P wave arrives first, mostly vertical; the S waves follow 7% of the duration later; vertical peak is two thirds of horizontal (Newmark and Hall); the two strongest levels add a single out-and-back lurch of 0.25 or 0.5 m over 2 s, the near-fault pulse. Flood: a surge carries silt at 1100 kg/m³ and its leading edge hits 1.5 times as hard as the steady flow behind it (ASCE 7 chapter 6); a fifth level, Great tsunami, is 10 m deep at 12 m/s.

Reported utilisation stops at what a part can carry: 115% for a ductile member (plastic capacity plus strain hardening; what the load asks beyond that goes into folding it) and 500% for anything else (past that it is breaking, not carrying). The far end of a tumbling part never sweeps faster than 30 m/s, so long things turn slowly.

Loose things and the wind. A sheet lying flat is lifted by ½ρU²·0.3 plus 15% of a tornado's pressure drop, which puts take-off where Wills, Lee and Wyatt (2002) put it: when ½ρU²·C_F passes its weight per square metre. Checked: 12 mm plywood flies in a gale's gusts, a 300 kg concrete block does not move in an EF1 tornado, paving flags stay down below EF3, a 5 t slab goes only at EF5. Wall and roof panels carry the weight of their finish (render 36, brick slips 45, cladding 12, tiles 55 kg/m²) on top of their timber.

Earthquake sway (the extra shaking up a building, up to 3.2 times the ground's at roof height) is applied only to parts fixed into a structure, scaled by their height in it. Something loose, or a piece already falling, rides the ground.

Published figures used to check outcomes on the starter house: EF-scale degrees of damage for one- and two-family residences (roof covering and gutters go first, then glass, roof deck, walls; slab swept clean at EF5), ASCE 7 component amplification, GEO debris-flow design pressures, Eurocode strength curves for fire.

Blows (`strike` in `sim.ts`). Most of a collision is over inside one physics step, so it is caught there: Rapier reports contact forces above 15 times a part's weight, and those on a body whose speed changed by more than 1 m/s in that step are kept as hits. A hit on a member is a point load on a beam; past three times its strength it breaks at once, into several pieces (a second break along its length; a panel splits down its width as well). A hit on a brittle block breaks it across its longest side, and across the next if it was hard enough. A hit tears out the fixings of the part it lands on if their share of it is past three times their capacity. When what was struck breaks or comes away, it has not stopped what struck it: the two leave with the striker's momentum shared between them (m₁v = (m₁ + m₂)v′). A part much heavier than what hit it (four times) does not notice.

Overloads below that add up as a dose: time over capacity, weighted by the square of the overload, so twice the capacity breaks in a quarter of the time.

Fixings: capacities are 0.7 of the fasteners' catalogue values. In an earthquake, wind, storm or tornado each fixing also loses capacity at a rate set by the square of the changing part of its load (what it carries now against its two-second average), as screws and nails in timber do under reversed loading. The rates are set so that the house as built behaves as described below; they are a calibration, not a measurement.

Forces from wind and water go to the bodies and, as point loads, into the same stress and fixing calculations as contacts (`Part.ext`). Fire lowers each part's `k.s` and `k.e`; fixings are limited by the weaker of the two parts they are in. Overloads accumulate (a fixing loosened by one gust is nearer to going in the next).

A foundation (`founded` in `prebuilt.ts`) is fixed to the ground, and is fixed down again when a carried building is set down. The house's slabs and deck joists are founded.

What the house does, as built (160 mm cross-laminated timber, screwed at 150 mm, on founded slabs):

| | Lowest setting | Highest setting |
| --- | --- | --- |
| Earthquake | 0.3 g: stands | 1.0 g and over: shaken apart |
| Wind | to category 1: stands | category 5: gone |
| Storm | some roof panels | gone |
| Tornado | EF1: a few fixings; EF2: the roof | EF3 and EF5: nothing standing |
| Flood | rising water: afloat debris, the glass | tsunami: gone |
| Fire | down in an hour and a half to two hours | |
| Cars | one hatchback: a wall panel | derby: wreckage |

Not modelled: crumple zones (a vehicle is rigid, so it stops harder than a real one), real flowing water, flame spread through air (fire spreads part to part), soil failure, torsion, local buckling of thin walls (purlins, decking, tubes), lateral-torsional buckling, creep. Reinforced and prestressed concrete parts are treated as one material with an equivalent bending strength. Strengths are typical published values for the named grade, not design values.

## Generated buildings (`engine/architect.ts`, `engine/works.ts`, `engine/plot.ts`)

`design(style, number)` draws a building and returns nothing but catalogue parts with a place and a coat of paint; the lab fixes them together where they touch, so a generated house
stands, sways and comes apart like anything put together by hand. The same number always gives the same building.

- **`architect.ts`** holds the rules of each kind: how wide such houses are and in what steps (panels are not cut where a builder would not cut them), roof pitch and overhang, how openings
  line up from floor to floor, which facings and colours belong together, where the chimney, the porch, the stairs and the furniture go. The number settles whatever the rules leave open.
- **`works.ts`** is the building trade: walls with openings and what goes round them, gables, roofs in panels, tiles or sheet metal, floors, stairs, chimneys, shutters, porches, gutters,
  steel frames with planks, shafts and façades. It knows where every part's fixing face is. New kinds of building should need rules, not new trade.
- **`plot.ts`** finds room: on the slab between what already stands there, or in a place the level spot, turned until it fits. With no room it says so and builds nothing.

Adding a kind: an entry in `STYLES`, its rules in `architect.ts`, then `architect.test.mjs <kind> 1 24` until all of them stand.

| Test | What it holds |
| --- | --- |
| `tests/architect.test.mjs [kind\|all] [first] [many]` | Every part is fixed to something, none stands inside another, nothing works near its limit, moves or gives way in three seconds of standing. |
| `tests/plot.test.mjs` | Buildings are put down only where there is room, and never into one another. |
| `tests/frame.test.mjs` | The structural solver in WebAssembly (`wasm/frame.c`) and the one written out in `structure.ts` give the same answers. |

## Cross-check (starter scene: 3.0 m C24 plank, 2.0 m clear span, 300 kg block at mid-span)

| | Bending stress | Sag between supports |
| --- | --- | --- |
| Beam theory (hand calculation) | 9.03 MPa | 13.3 mm |
| 3D FEA, 184,320 hex elements | 8.95 MPa | 13.2 mm |
| Live solver in the lab | 9.11 MPa | 13.3 mm |
