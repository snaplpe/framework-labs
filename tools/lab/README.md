# 3D Lab tools

Offline scripts behind the lab's assets and numbers. None of them run on the site or in CI.

| Script | Needs | What it does |
| --- | --- | --- |
| `sections.py` | Python with `gmsh` | Defines each part's real cross-section outline (root fillets, corner radii, eased edges, hollow cores, corrugations), meshes it with Gmsh and integrates area, second moments, product of inertia, elastic and plastic moduli, plus the convex outline and the collision pieces. Rewrites the `SECTIONS` block in `src/components/lab/engine/parts.ts`, so the shape that is drawn is the shape that is analysed. `--check` compares the rolled-steel sections with their published catalogue values. |
| `bake_textures.py` | Blender's Python (`bpy`, Cycles) | Procedural, real-scale node graphs for every material (steels, zinc, stainless, cast iron, aluminium, softwood, oak, glulam, LVL, CLT, OSB, bamboo, composites, concrete, sandstone ...), baked to raw colour / height / roughness arrays in `out/raw/`. |
| `pack_textures.py` | Python with `numpy`, `Pillow` | Turns the raw bakes into `public/textures/lab/*_color.webp`, `*_normal.webp` and `*_orm.webp` (occlusion, roughness, metalness), plus preview sheets in `out/`, and writes `engine/textures.ts` (each map's real size and average colour). |
| `fea_check.py` | The BlendTopo add-on's `core` package, `numpy` | Runs a 3D voxel finite-element model of the starter scene's loaded plank and compares it with beam theory. |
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
| Ductile member (steel, aluminium) | the whole section yields | a plastic hinge forms and keeps folding while the overload lasts |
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

Not modelled: impact (a short jolt does not break anything, only a load that stays), torsion, local buckling of thin walls (purlins, decking, tubes), lateral-torsional buckling, creep. Reinforced and prestressed concrete parts are treated as one material with an equivalent bending strength. Strengths are typical published values for the named grade, not design values.

## Cross-check (starter scene: 3.0 m C24 plank, 2.0 m clear span, 300 kg block at mid-span)

| | Bending stress | Sag between supports |
| --- | --- | --- |
| Beam theory (hand calculation) | 9.03 MPa | 13.3 mm |
| 3D FEA, 184,320 hex elements | 8.95 MPa | 13.2 mm |
| Live solver in the lab | 9.11 MPa | 13.3 mm |
