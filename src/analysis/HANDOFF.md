# Analysis engine: hand-off note

Written at the end of solver session 2 (the evening of 1 January 2027; session 1 was that morning). Read this first, then
`CONVENTIONS.md`.

This folder is the **Analysis engine**: a structural solver of the kind engineers use, separate from the lab's own physics.
It is Stage 1 of the plan "Framework Labs: plan to an engineering-grade simulator". The rules of that plan apply to every
session that works here:

- Two engines, clearly labelled. Nothing in `src/components/lab` is changed by work in this folder, and nothing here is
  used by the lab yet. The lab's physics, breaking, models and fire stay exactly as they are.
- Nothing is called accurate until a benchmark says so. Tests are written first, seen to fail, then made to pass.
- Limits are stated, in the report the converter gives and in this note.
- Other solvers (some GPL) are only **run** to compare numbers. None of their code is here.
- Units are SI throughout; converting for display is the caller's job.

## What is here

| File | What it does |
|---|---|
| `CONVENTIONS.md` | Units, axes, signs, what every result means, and what each check against another program shows. The contract. |
| `model.ts` | The data: nodes, members, plates, supports, loads; and what a solve returns. |
| `solve.ts` | The solver: linear 3D analysis of members and plates by the direct stiffness method. |
| `frame.ts` | One member: local axes, stiffness (with shear deformation), fixed-end forces, releases. |
| `plate.ts` | One flat four-cornered plate: stiffness in its plane and in bending, loads, the forces inside it. |
| `laminate.ts` | A plate built in layers, each with a grain: what the layers add up to in stretching, bending and shear. |
| `sparse.ts` | The equation solver (sparse L·D·Lᵀ, nodes ordered by nested dissection). Names the joint that is free to move when a structure is a mechanism. |
| `skyline.ts` | The older band solver. Kept only as an independent check in the tests. |
| `results.ts` | Forces and deflections anywhere along a member; forces anywhere in a plate; the stress at a node and its principal values; how any place on the structure moves. |
| `torsion.ts` | Torsion constant J of any cross-section from its outline. |
| `lab/fromLab.ts` | **The converter**: a lab scene (parts and fixings) to an engineering model, with a plain-language report. |
| `lab/roles.ts` | Which lab parts are frame members, which are panels, which are only weight. |
| `lab/materials.ts` | Shear modulus and Poisson's ratio for every lab material (the lab's catalogue has E only). |
| `lab/timber.ts` | Cross-laminated timber: which lab materials are it, and the layers a panel of a given thickness is taken to have. |
| `lab/outline.ts` | Cuts a flat shape that is not a rectangle (a gable) into four-cornered plates. |
| `lab/meshCheck.ts` | Converts and solves a building at several mesh sizes and says how far the answers moved. |
| `benchmarks/catalog.ts` | 41 member problems with textbook answers. |
| `benchmarks/plates.ts` | 18 plate problems: patch tests, plates in bending, walls in their own plane, plates with a beam, grained and layered plates. |
| `benchmarks/nafems.ts` | The NAFEMS standard benchmarks LE1, LE5 and LE6, each on four meshes. |
| `crosscheck/` | Nine more models, six models out of the lab (`labModels.ts`), and the answers other programs give for all of them. |
| `tests/` | Everything above, tested. `labScenes.ts` builds the lab's ready-made buildings without a browser. |
| `tools/analysis/crosscheck/` (repo root) | Scripts that run the models in PyNite, OpenSees, Frame3DD and CalculiX. See its README. |
| `tools/analysis/` | `lab-report.ts` (what the converter makes of a building) and `mesh-check.ts`. |

Run the tests: `npm run test:analysis` (about 30 seconds). Type-check: `npx tsc --noEmit -p .`
See what the converter makes of a ready-made building: `node tools/analysis/lab-report.ts tower` (or `house`).
See how far its answers move with the mesh: `node tools/analysis/mesh-check.ts house`.

## What the solver can do

- Members in three dimensions: beams and columns (six directions per node) and truss bars.
- Shear deformation (Timoshenko) wherever a section gives shear areas.
- Hinges and other releases at member ends.
- **Stiff arms** at member ends: a beam that stops at the face of a column, or sits on top of another.
- **Plates**: flat four-cornered pieces of floor, wall or roof, of any shape without a dent, stretched and sheared in their
  plane and bent across it (thick-plate theory, so shear is always counted). A cored plate can bend as a thicker one than it
  stretches and weighs as.
- **Layered plates** (new in session 2): a plate built of layers, each with its own grain, such as cross-laminated timber.
  Stiffer one way than the other in stretching, bending and shear, with the grain at any angle to the plate's sides.
- Supports: fixed, pinned, any mix of directions, springs, and supports that sink or turn by a set amount.
- Loads: at nodes; point forces and moments along a member; spread loads over all or part of a member, uniform or varying;
  loads spread over a plate; self-weight. Several load cases in one solve.
- Results: how every node moves, reactions, member end forces, N, V, T, M and deflection at any point along a member. For
  plates (new in session 2): forces and moments at any place in a plate, the stress at a node on either face, its
  principal stresses, and the movement of any place on the structure.
- On every solve: a balance check (loads against reactions) and a residual. A structure that is free to move is refused
  with the name of the joint and direction, not given numbers.
- Size: a building of 6,000 nodes and 37,000 unknowns solves in under four seconds; 18,000 nodes in eighteen.

It is linear and static. No buckling, no second-order effects, no dynamics, no material limits. Those are later stages.

## What passes

`npm run test:analysis`: 720 checks at hand-off, all passing.

- **41 member benchmarks**, each within one part in a billion of the formula (two are within one in a million, where
  the formula leaves out something the model includes).
- **18 plate benchmarks.** Constant stretching, constant bending and constant shear through the thickness are exact on
  plates of any shape (P01, P02, P18). A square plate cut 16 by 16 is within 0.1% of the textbook deflection, and within
  0.3% when the plates are odd shapes. A wall one plate deep bent in its own plane is within 0.02% under a couple and 0.3%
  under an end load. Grained and layered plates (P13 to P17) match closed forms: exactly for a single plate, within 0.12%
  for a floor on four edges cut 16 by 16.
- **NAFEMS LE1, LE5, LE6**, the standard tests of a stress at a point: 0.3%, 1.7 to 2.4% and 0.8% from the published
  targets on the finest meshes. LE5's target is beam theory; plates of any program land 2 to 4% over it.
- **Other programs on the same models** (`CONVENTIONS.md` section 10 says what each does and does not show):
  - PyNite 3.4.0: 44 load cases, largest difference 6 parts in a billion.
  - Frame3DD (20140514+): 33 load cases, 9 parts in a hundred million.
  - OpenSees 3.8.0: 77 load cases. Members, and plates that are rectangles or parallelograms, layered ones included:
    one part in ten million or far better. Plates of other shapes: compared to what was measured, for the three proven
    reasons in `CONVENTIONS.md`.
  - CalculiX 2.21, solid models of 30 timber strips: the layered plate's bending and shear within 0.1% (span of 30
    depths), 0.4% (20) and 3.6% (10).
- **Torsion constant**: within 0.3% of closed-form answers for rectangles, round bar, tube, triangle and thin strip;
  within 0.4% (IPE 200), 2.3% (HEB 200) and 1.9% (SHS 100 × 5) of the makers' tables for the sections as the lab draws them.
- **Converter**: small scenes held against closed-form answers or against the same structure built by hand (a wall on the
  ground, two walls at a corner, a floor on two walls, a floor on two beams, a gable on a wall, a post on a gable), then
  the lab's two ready-made buildings. A wall held along its foot shortens by the textbook amount to nine figures at four
  different mesh sizes; so do three storeys of wall whose joints are at different places at each seam, at four.
- **Both buildings give the same answers at two mesh sizes**, within 1.5% (measured 0.3% and 0.5%): `tests/meshCheck.test.ts`.
- The tests were themselves tested: the code was broken on purpose in about 290 small ways in session 1 and about 270 more
  in session 2, and every breakage that changes an answer is caught. Code that no breakage could be made to matter in was
  removed.
- One departure from "tests first", in session 1: the converter's plate code was written before its tests. The tests were
  then written against structures built by hand, and each was shown to fail when the line it guards is broken.

### What a check against OpenSees is worth

OpenSees's plate and this engine's are the same theory with the same constants (that was done on purpose, so that a whole
building could be compared figure for figure). Agreement to eleven figures therefore shows that this engine **puts a
building together and solves it correctly**: thousands of plates, stiff arms, links, supports, loads. It does not show that
the plate theory suits the building. That rests on the checks that share nothing with it: the closed forms, the NAFEMS
targets, and CalculiX's solids.

## The lab's two ready-made buildings

**The answers for both changed in session 2, and the old ones were wrong.** A mesh check (new) showed both buildings'
answers moving 4 to 20% every time the panels were cut finer. Three causes were found, each by experiment, and removed:

1. A fixing was joined at the middles of its pieces, which left its two ends loose. It is now joined from end to end.
2. A line of a panel's grid drawn through some other joint could cross a fixing between two of its joints, and the node
   there was left loose: about one node in five on the seams of both buildings. Every node of a panel that lies on a
   fixing is now joined across it.
3. The distance within which two joints count as one place was a fifth of the mesh size, so the same building cut finer
   was joined differently. It is now 150 mm whatever the mesh (for any mesh of 0.75 m or finer).

At the usual mesh the tower's largest movement was 5.9 mm and is 4.1 mm; the house's was 0.61 mm and is 0.51 mm.

**Glass tower** (546 parts, 592 tonnes). Converts in under a second and solves in under four.

- Analysed: 108 columns, 80 beams and 40 corner posts as members; 48 floor planks and 41 concrete core walls as 5,452
  plates. 6,498 nodes, 1,412 members (535 of them stiff links between panels), 38 supports.
- Where the weight goes: the structure weighs 493 t and carries another 28 t (glazing, fittings). 68 t reaches the ground
  through the ground slabs and what stands only on them. 3.6 t of loose furniture is left out and listed. Every kilogram
  is accounted for, and the supports carry what the report says they carry (520.8 t).
- Under its own weight nothing moves more than 4.1 mm (a point at the top, 36.6 m up: 3.9 mm one way sideways, 1.0 mm the
  other, and 1.1 mm down).
- OpenSees on the same model, with the hollow planks taken as solid plates (see `withSolidPlates`): movements, rotations
  and reactions agree to 2 parts in ten billion or better at 300-odd nodes spread through the building (model
  `LAB-tower-solid`). In session 1 the two differed by 0.1%, put down to "how each program ties the turning of a plate in
  its own plane". That was the cause, now proven and removed: this engine uses the same tie.
- With the mesh: 4.14, 4.16 and 4.21 mm at 0.75, 0.5 and 0.375 m (0.5%, then 1.1%). Before these three fixes, three mesh
  sizes gave 5.90, 5.65 and 4.85 mm.

**Modern house** (145 parts, 44 tonnes). All panels, no beams or columns.

- Analysed: all 30 of its panels (22 walls, 6 roof panels and, new in session 2, its 2 gables) as 1,244 plates of
  cross-laminated timber in layers. 1,416 nodes, 105 stiff links, 73 supports.
- 12.3 t of structure carrying 2.9 t of tiles, windows and fittings; 28 t goes to the ground through the slab, plinths
  and porch. The supports carry 15.2 t.
- Under its own weight nothing moves more than 0.51 mm (a point 4 m up, straight down).
- OpenSees on the same model: movements to 7 parts in a hundred billion, and everything to 5 parts in a billion, with the
  gables left as weight, so that every plate is a rectangle (`LAB-house-walls`). With the gables cut into plates (`LAB-house`): 2 parts in 100,000 in movement, 2 in 1,000
  in rotation, 1 in 10,000 in reactions, which is the two programs' proven difference on plates that are not rectangles.
- With the mesh: 0.509, 0.510 and 0.500 mm at 0.75, 0.375 and 0.19 m (0.3%, then 2.6% in one step at 0.3 m: limit 3). Before these three fixes,
  three mesh sizes gave 0.614, 0.559 and 0.522 mm.

## How the converter reads a lab scene

In full at the top of `lab/fromLab.ts`. The points a later session must know:

- A bar-shaped structural part becomes members along its centre line, with the lab's own section (A, I, shear areas) and a
  torsion constant worked out from the section's outline. Sections whose axes are not principal (angles, Z) are turned.
- A floor, wall or roof panel becomes a grid of plates on its middle surface, as thick as its material spread over its
  width, bending as its section does. A flat panel that is not a rectangle (a gable) is cut into four-cornered plates from
  its middle to the middle of each side (`lab/outline.ts`). Not every panel: folded sheets (corrugated, decking, piling)
  and flat shapes with a dent or a hole stay as weight.
- **Cross-laminated timber** (the lab's `clt` materials) is taken in layers (`lab/timber.ts`): the makers' usual layup for
  the nearest standard thickness (100 mm as 30-40-30, 120 as 40-40-40, 140 as 40-20-20-20-40, 160 as 40-20-40-20-40, 200 as
  five 40s), scaled to the panel's own thickness, outer boards along the panel's length (upright in a gable). Boards carry
  nothing across their grain; in the plane of the panel they have 0.7 of their shear stiffness; rolling shear is E/220
  (50 N/mm² for the lab's timber). These are the assumptions of the makers' own design guides, and the report states them.
  Every other panel is as stiff one way as the other.
- Parts fixed together are joined **rigidly**. Fixing strength and stiffness are not looked at.
  - **A fixing that touches a panel is joined from end to end.** Along its length, and across its width: if it is no longer
    than 150 mm (`ONE_PLACE`) it is joined at its middle; otherwise at its two ends and at each cut between its pieces,
    the pieces being equal, no longer than the mesh size (0.75 m unless `mesh` is given) and no shorter than 300 mm. A
    fixing between two bars is joined at its middle.
  - **Every node of a panel that lies on a fixing is joined across it too**, as the fixing's own joints are: to the other
    panel (which gets a line through the place, or uses one it has within a fifth of the mesh size), to the bar (which
    is cut there), or to the ground. That goes on until no node is left loose. It applies to a fixing that runs along
    the lines of the panel's grid, and along the sides of a gable; a bar lying slantwise across a floor is joined where it
    is fixed and nowhere else.
  - **One place is 150 mm.** Two joints of a panel closer together than that are one joint, whatever the mesh (on a mesh
    coarser than 0.75 m: a fifth of the mesh size). It is a length of the building, about what a panel is thick.
  - A bar is joined at the point of its own centre line nearest the fixing, on a stiff arm.
  - Two panels at an angle are joined on the line where their middle surfaces cross. So a wall is carried up to the middle
    of the floor it holds, and a floor is cut back to the middle of the wall it sits on. Each keeps its weight.
  - Panels that do not meet in one place (face to face, either side of a beam, a roof panel on a gable's slope) are joined
    by a stiff link: a short member that gives 1 m per 10¹² N and 1 radian per 10¹⁰ N m however short it is.
  - A panel's grid has a line through every joint. Joints within 150 mm of each other share a line, put where most of
    them are. Joints of one panel that land on the same crossing of its grid become one joint.
- Anything fixed to the ground, or standing on a part that lies on the ground, is supported there (fixed by default). A
  panel lying on the ground no more than 0.6 m tall is a foundation, not a wall.
- Everything else is weight. Weight goes down to whatever a part rests on (or hangs from), shared by bearing size; a bar
  lying over several supports shares as a continuous beam does. On a panel it is taken at the middles of mesh-sized pieces
  of the fixing, and each of those is shared among the four corners of the plate it falls on, so that it acts exactly where
  it is.
- A part of the structure standing on something that is not analysed is tied straight through it to the structure on the
  far side, if that is right behind.
- A mesh size has to be a length above nought; anything else is refused.
- The converter returns a report: counts, where every kilogram went, and notes in plain words. Show those notes to the
  user whenever results are shown.

## Known limits, each a candidate for later work

1. **Only cross-laminated timber is stiffer one way than the other.** A hollow plank is still as stiff across its cores as
   along them (too stiff across), and plywood and boards have no grain.
2. **Folded sheets, and flat shapes with a dent or a hole, are weight only.** A corrugated or decking sheet is nothing like
   a flat plate across its folds.
3. **What is left of the mesh's effect.** From the usual 0.75 m to half that, the house's answers move 0.3% and the
   tower's 0.5 to 1.1%; a gable on a wall 0.3 to 0.6% per halving. Three things are not closed:
   - At a mesh of 0.3 m the house's answers step by 2.6% (0.510 to 0.500 mm), and then stay put: 0.25, 0.21 and 0.19 m
     are all within 0.5% of that. Cause, found by experiment: a long fixing's own joints are kept at least 300 mm apart,
     and on a mesh of 0.3 m or finer they are exactly that; every other joint of the panel is then within 150 mm of one of
     them and is moved onto its line. (It is not the distance at which nodes joined later are matched: with 20 mm in
     place of a fifth of the mesh size the step is the same.) Tried, and not adopted at the end of a session: joining a
     fixing at its two ends only and letting the mesh's own nodes between them be tied. The house then gives 0.499 to
     0.505 mm at five mesh sizes with no step, and the tower 4.03 to 4.09 mm at three. But six converter tests and the
     gable-on-wall mesh check fail with it as they stand, and it moves the tower's answer by 3%. Start there next time.
     That 3% is also the honest size of what the rules for placing joints leave open in a whole building.
   - A part tied *through* a part that is not analysed (a floor on packers, a wall on decking) is tied at whichever of
     its nodes fall within reach of what is behind, and how many do depends on the mesh. Neither building leans on this,
     but the house with its gables left as weight (used only for the OpenSees comparison) does: its answers move 10%
     from 0.75 to 0.375 m.
   - A fixing that does not run along the lines of a panel's grid (a bar lying slantwise on a floor), and the second row
     of a two-row fixing along a gable's side, are joined at the fixing's own joints only.
4. **Turning in the plane of a plate** at a single joint is resisted only weakly, by a rule with chosen constants
   (`CONVENTIONS.md`, Plates). Where parts meet at single points the answer depends on them. Measured with the constant
   ten times smaller and ten times larger: the tower's largest movement changes by less than 0.1%; the house's by +0.8%
   and −2.2%.
5. **Joints are rigid.** Real fixings slip and turn. The lab knows each fixing's stiffness (`kn`, `ks` in `parts.ts`);
   turning that into joint springs is a natural next step.
6. **Loads sit on centre lines and nodes.** A weight fixed to the side of a beam does not twist it.
7. **Unsymmetrical sections** (angles, Z, channels): the shear centre is taken to be at the centroid, and shear stiffness
   is turned to the principal axes by a simple rule.
8. **Weight sharing for a lump on several supports is by bearing size**, not by where its centre of gravity is.
9. **Linear only.** A 36 m column line is reported as it is, with no warning about buckling.
10. **Timber panels are an assumed layup.** The lab says a panel is cross-laminated timber and how thick; the layers are
    the usual ones for the nearest standard thickness. A maker's panel may differ, and whether its boards are glued edge to
    edge is not known.
11. **Stresses are for solid plates of one material.** `stressAtNode` refuses layered and cored plates: a layered plate has
    a stress in each layer, and that is not worked out yet. The stress at the very end of a cantilever of plates is low by
    half a plate's share of the moment.
12. **Plates that are not rectangles or parallelograms** differ from OpenSees's by the three proven differences in
    `CONVENTIONS.md`. Both approach the same answer as the mesh is made finer. On the one closed-form test of the matter
    (P18) this engine is exact.
13. **Checks not made.** Neither building has been run in a program of a different plate theory. Frame3DD has no plates.
    CalculiX's shells were tried on the house and came out up to four times too soft, with the panels' stiff links put in
    as rigid bodies; a small test showed a linked panel left loose. The cause was not run down (see the cross-check README).

## Things learnt that are easy to lose

- Frame3DD prints six decimals and keeps only the last load line given for a node. Its answer for a point load inside a
  member with shear deformation differs from the other three solvers by up to 1%; with the member cut at the load all four
  agree (model X4c).
- OpenSees's Timoshenko element ignores joint offsets without saying so. OpenSees stops dead, taking the script with it,
  if every direction of every node is held.
- OpenSees has several four-node shells. `ShellMITC4` is a fifth too stiff when a wall one plate deep is bent in its plane;
  `ASDShellQ4` is not, and is the one to compare with. Its section can make a plate bend as a thicker one, but it stiffens
  the shear by the same factor, which this engine does not: compare cored plates as solid ones.
- OpenSees's `LayeredShell` takes each layer as one sheet at its middle (so put each layer in as three sheets), and for
  shear through the thickness has only the plain sum of G times thickness, with no 5/6.
- **A difference from another program is not explained until it has been made to vanish.** Session 1 put the tower's 0.1%
  down to one cause by argument; session 2 found the tie rule was indeed the cause only by adopting OpenSees's rule and
  seeing eleven figures. The first account of the odd-shaped plates named one difference; comparing one plate's matrix part
  by part found three.
- **When another program disagrees, suspect the model given to it first.** CalculiX's shell was 30% out on a wall held along
  its foot, and was nearly written down as a fault in CalculiX. It was the input: the nodes in the middle of the held sides
  had been left free.
- A plate's corner needs some stiffness against turning in the plate's own plane or the equations cannot be solved. Felt
  everywhere at full strength it makes a wall 8% too stiff in its plane; see `TURNING` and `SPREAD` in `plate.ts`.
- **Joining a fixing at the middles of its pieces leaves its ends loose**, and the answer then depends on the mesh. Join it
  at its ends. The mesh check is what found this; run it after any change to how parts are joined.
- **A seam gapes at any node that is not tied across it.** In a grid of lines, a line drawn for one joint runs right across
  the panel and through every other seam. Each such crossing is a node of one panel with nothing opposite it. One in five
  of the seam nodes of both buildings was like that, and it cost 4 to 7% per halving of the mesh.
- **Joints a panel's thickness apart are one place, and that has to be a length of the building.** As a share of the mesh
  size it made a different building of every mesh. But nodes of the mesh itself (as against joints of fixings) may be
  closer together than that: they are matched within a fifth of the mesh size. Mixing the two up links nodes that are
  not in the same place.
- **A point joint is not something a fine mesh converges on.** Held at points 0.75 m apart and cut finer and finer between
  them, the house got softer without limit (0.54, 0.71, 0.82 mm). A line has to be joined as a line.
- Putting a carried weight on the nearest node is lopsided as soon as two nodes are equally near. Share it among the
  corners of the plate it is on.
- The Z-section of NAFEMS LE5 has the same stress on both free edges (it maps onto itself by a half turn), not opposite
  ones. The published target caught a wrong expectation in the test before any code was judged by it.
- A stiff link made as "a block of steel as wide as it is long" gets softer the shorter it is. The links here are given a
  stiffness that does not depend on their length (see `LINK`, `TURN` in `fromLab.ts`).
- Joining two panels where their middle planes cross goes wrong when they are nearly parallel or not touching: the crossing
  can be metres away. The converter uses it only when it is within the two thicknesses of the fixing.
- "Tied through a part that is not analysed" has to mean the far side of it. Two parts fixed to the same face of a third
  are not tied through it.
- A continuous-beam take-down with supports very close together produces huge push-pull pairs. Bearings closer than the
  bar's depth are merged, and a support the bar would lift off is dropped (unless only two are left).
- Deciding "who holds whom up" by the direction of a fixing alone goes wrong: a light fixed under a floor looks the same
  as a floor resting on a wall. The converter asks what *stands* on what (see `stands` in `fromLab.ts`).
- The torsion grid measures how much of each cell the section covers along two lines per row. One line is not enough for
  sloping sides (it was tried, and the triangle stopped converging).
- Node's own TypeScript support runs these files directly. Imports need the `.ts` ending, and only plain type syntax is
  allowed (no enums, no parameter properties). `tsconfig.json` takes in `tools/`, so a file there that is not a module must
  not end in `.ts`.
- A mutation run that can loop for ever needs a time limit on each test run, or it leaves processes behind.

## What comes next (rest of Stage 1)

In order of value:

1. **Joint stiffness** from the lab's fixings (limit 5). With seams now joined as lines, this is the largest thing
   between the model and a real building.
2. What is left of limit 3: joining a fixing at its ends only (tried, promising, not finished), and parts tied through
   parts that are not analysed.
3. **Stresses in the layers of a timber panel** (limit 11), and hollow planks stiffer along their cores (limit 1).
4. More load types the later stages need: wind and other pressure, temperature, loads that are not weight.
5. An independent plate theory on a whole building (limit 13), if a program that can take one is found.

The gate for Stage 1 in the plan has two halves.

- "At least 40 benchmark problems pass automatically, each within a tolerance written down beside it": **met**, with 62
  (41 member, 18 plate, 3 NAFEMS).
- "The results agree with Frame3DD and CalculiX on the lab's two ready-made buildings": **not met as written, and it cannot
  be with these two programs.** Frame3DD has no plates, and the attempt to put the house to CalculiX's shells failed for a
  reason not yet run down (limit 13). What exists instead: OpenSees on
  both buildings, to eleven figures on the tower and on the house's rectangular plates and to 2 parts in 100,000 on the
  whole house; and CalculiX's solid elements confirming the one rule OpenSees cannot check. Whether that is accepted in
  place of the gate as written is the owner's decision.

Stage 2 (showing these results inside the lab) has not been started. Nothing in the lab calls this engine.
