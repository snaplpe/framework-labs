# Analysis engine: hand-off note

Written at the end of solver session 1 (1 January 2027). Read this first, then `CONVENTIONS.md`.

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
| `CONVENTIONS.md` | Units, axes, signs, what every result means. The contract. |
| `model.ts` | The data: nodes, members, plates, supports, loads; and what a solve returns. |
| `solve.ts` | The solver: linear 3D analysis of members and plates by the direct stiffness method. |
| `frame.ts` | One member: local axes, stiffness (with shear deformation), fixed-end forces, releases. |
| `plate.ts` | One flat four-cornered plate: stiffness in its plane and in bending, loads, the forces inside it. |
| `sparse.ts` | The equation solver (sparse L·D·Lᵀ, nodes ordered by nested dissection). Names the joint that is free to move when a structure is a mechanism. |
| `skyline.ts` | The older band solver. Kept only as an independent check in the tests. |
| `results.ts` | Internal forces and deflections anywhere along a member. |
| `torsion.ts` | Torsion constant J of any cross-section from its outline. |
| `lab/fromLab.ts` | **The converter**: a lab scene (parts and fixings) to an engineering model, with a plain-language report. |
| `lab/roles.ts` | Which lab parts are frame members, which are panels, which are only weight. |
| `lab/materials.ts` | Shear modulus and Poisson's ratio for every lab material (the lab's catalogue has E only). |
| `benchmarks/catalog.ts` | 41 member problems with textbook answers. |
| `benchmarks/plates.ts` | 12 plate problems: patch tests, plates in bending, walls in their own plane, plates with a beam. |
| `crosscheck/` | Six more models, and the answers three other solvers give for all of them. |
| `tests/` | Everything above, tested. `labScenes.ts` builds the lab's ready-made buildings without a browser. |
| `tools/analysis/crosscheck/` (repo root) | Scripts that run the models in PyNite, OpenSees and Frame3DD. See its README. |

Run the tests: `npm run test:analysis` (about 20 seconds). Type-check: `npx tsc --noEmit -p .`
See what the converter makes of a ready-made building: `node tools/analysis/lab-report.ts tower` (or `house`).

## What the solver can do

- Members in three dimensions: beams and columns (six directions per node) and truss bars.
- Shear deformation (Timoshenko) wherever a section gives shear areas.
- Hinges and other releases at member ends.
- **Stiff arms** at member ends: a beam that stops at the face of a column, or sits on top of another.
- **Plates**: flat four-cornered pieces of floor, wall or roof, stretched and sheared in their plane and bent across it
  (thick-plate theory, so shear is always counted). A cored plate can bend as a thicker one than it stretches and weighs as.
- Supports: fixed, pinned, any mix of directions, springs, and supports that sink or turn by a set amount.
- Loads: at nodes; point forces and moments along a member; spread loads over all or part of a member, uniform or varying;
  loads spread over a plate; self-weight. Several load cases in one solve.
- Results: how every node moves, reactions, member end forces, N, V, T, M and deflection at any point along a member, and
  the forces and moments at the middle of every plate.
- On every solve: a balance check (loads against reactions) and a residual. A structure that is free to move is refused
  with the name of the joint and direction, not given numbers.
- Size: a building of 7,000 nodes and 42,000 unknowns solves in about four seconds.

It is linear and static. No buckling, no second-order effects, no dynamics, no material limits. Those are later stages.

## What passes

`npm run test:analysis`: 543 checks at hand-off, all passing.

- **41 member benchmarks**, each within one part in a billion of the formula (two are within one in a million, where
  the formula leaves out something the model includes).
- **12 plate benchmarks.** Constant stress and constant curvature are exact on plates of any shape. A built-in or simply
  supported square plate cut 16 by 16 is within 0.1% of the textbook deflection; a wall bent in its own plane within 0.3%.
- **Three other solvers** on every benchmark and cross-check model each can represent.
  - PyNite 3.4.0: 44 load cases, largest difference 6 parts in a billion.
  - Frame3DD (20140514+): 33 load cases, 9 parts in a hundred million.
  - OpenSees 3.8.0: 63 load cases. 58 of them, plates in bending among them, agree to under one part in ten million.
    Five are compared more loosely, for reasons given in `CONVENTIONS.md` section 10: two walls bent in their own plane
    (movements agree to 1 part in 10,000), two meshes of odd-shaped plates (0.2%), and the glass tower.
- **Torsion constant**: within 0.3% of closed-form answers for rectangles, round bar, tube, triangle and thin strip;
  within 0.4% (IPE 200), 2.3% (HEB 200) and 1.9% (SHS 100 × 5) of the makers' tables for the sections as the lab draws them.
- **Converter**: small scenes held against closed-form answers or against the same structure built by hand (a wall on the
  ground, two walls at a corner, a floor on two walls, a floor on two beams), then the lab's two ready-made buildings.
- The tests were themselves tested: the code was broken on purpose in about 290 small ways and every one that changes an
  answer is caught. Code that no breakage could be made to matter in was removed.
- One departure from "tests first": the converter's plate code was written before its tests. The tests were then written
  against structures built by hand, and each was shown to fail when the line it guards is broken.

## The lab's two ready-made buildings

**Glass tower** (546 parts, 592 tonnes). Converts in under a second and solves in about four.

- Analysed: 108 columns, 80 beams and 40 corner posts as members; 48 floor planks and 41 concrete core walls as 5,714
  plates. 7,072 nodes, 31 supports.
- Where the weight goes: the structure weighs 493 t and carries another 28 t (glazing, fittings). 68 t reaches the ground
  through the ground slabs and what stands only on them. 3.6 t of loose furniture is left out and listed. Every kilogram
  is accounted for, and the supports carry what the report says they carry.
- Under its own weight nothing moves more than 6 mm. The floors come down up to 5 mm and the roof leans 3 mm in 37 m
  (with the floors and core left out, as at the first push of this session, the top leaned 21 mm: that was the model's
  limit and is gone).
- OpenSees on the same model, with the hollow planks taken as solid plates (see `withSolidPlates`): movements agree to
  0.1% and reactions to 0.4% of the largest, at 308 nodes spread through the building (`tests/crosscheck.test.ts`, model
  `LAB-tower-solid`). The difference is how each program ties the turning of a plate in its own plane, which decides how
  far a corner post fixed to the edge of a floor swings. It is not a solver error in either, and it is the honest size of
  the uncertainty in this kind of model.

**Modern house** (145 parts, 44 tonnes). All panels, no beams or columns. At the first push it could not be converted
at all. Now its 22 walls and 6 roof panels are analysed as 850 plates; it stands, and the most any point moves under its
own weight is half a millimetre. Its two gables are left as weight (see limit 2). It is timber, and no other solver here
can take a timber plate, so the house has no cross-check yet.

## How the converter reads a lab scene

In full at the top of `lab/fromLab.ts`. The points a later session must know:

- A bar-shaped structural part becomes members along its centre line, with the lab's own section (A, I, shear areas) and a
  torsion constant worked out from the section's outline. Sections whose axes are not principal (angles, Z) are turned.
- A floor, wall or roof panel becomes a grid of plates on its middle surface, as thick as its material spread over its
  width, bending as its section does. Not every panel: folded sheets (corrugated, decking, piling) and gables stay as weight.
- Parts fixed together are joined **rigidly**. Fixing strength and stiffness are not looked at.
  - A fixing that touches a panel is joined at several points: the middle of each piece of it no longer or wider than the
    mesh size (0.75 m unless `mesh` is given). A fixing between two bars is joined at its middle.
  - A bar is joined at the point of its own centre line nearest the fixing, on a stiff arm.
  - Two panels at an angle are joined on the line where their middle surfaces cross. So a wall is carried up to the middle
    of the floor it holds, and a floor is cut back to the middle of the wall it sits on. Each keeps its weight.
  - Panels that do not meet in one place (face to face, either side of a beam) are joined by a stiff link: a short member
    that gives 1 m per 10¹² N and 1 radian per 10¹⁰ N m however short it is.
  - A panel's grid has a line through every joint. Joints within a fifth of the mesh size of each other share a line, put
    where most of them are. Joints of one panel that land on the same crossing of its grid become one joint.
- Anything fixed to the ground, or standing on a part that lies on the ground, is supported there (fixed by default). A
  panel lying on the ground no more than 0.6 m tall is a foundation, not a wall.
- Everything else is weight. Weight goes down to whatever a part rests on (or hangs from), shared by bearing size; a bar
  lying over several supports shares as a continuous beam does. On a panel it is put on the nearest nodes.
- A part of the structure standing on something that is not analysed is tied straight through it to the structure on the
  far side, if that is right behind.
- The converter returns a report: counts, where every kilogram went, and notes in plain words. Show those notes to the
  user whenever results are shown.

## Known limits, each a candidate for later work

1. **Every panel is as stiff one way as the other.** Right for a solid slab. Too stiff across the cores of a hollow
   plank and across the grain of a timber panel. Orthotropic plates are the fix.
2. **Gables and folded sheets are weight only.** A gable is a triangle, and a corrugated or decking sheet is nothing like
   a flat plate across its folds. A roof that bears on a gable is not held by it in the model.
3. **Panels are joined at points, not along lines.** Between two joints of a fixing the two panels can move apart by a
   hair. Where two panels' grids happen to have nodes at the same place away from a joint, they are not joined there.
4. **Turning in the plane of a plate** at a single joint is resisted only weakly (`CONVENTIONS.md`, Plates). A post fixed
   to the edge of a floor by one joint swings by an amount that depends on that choice.
5. **Joints are rigid.** Real fixings slip and turn. The lab knows each fixing's stiffness (`kn`, `ks` in `parts.ts`);
   turning that into joint springs is a natural next step.
6. **Loads sit on centre lines and nodes.** A weight fixed to the side of a beam does not twist it.
7. **Unsymmetrical sections** (angles, Z, channels): the shear centre is taken to be at the centroid, and shear stiffness
   is turned to the principal axes by a simple rule.
8. **Weight sharing for a lump on several supports is by bearing size**, not by where its centre of gravity is.
9. **Linear only.** A 36 m column line is reported as it is, with no warning about buckling.
10. **The mesh is coarse** (0.75 m). Deflections of a floor are a few percent off at that size; the stresses inside a plate
    more. Nothing yet reports how much an answer changes when the mesh is halved.

## Things learnt that are easy to lose

- Frame3DD prints six decimals and keeps only the last load line given for a node. Its answer for a point load inside a
  member with shear deformation differs from the other three solvers by up to 1%; with the member cut at the load all four
  agree (model X4c).
- OpenSees's Timoshenko element ignores joint offsets without saying so. OpenSees stops if no joint is free to move.
- OpenSees has several four-node shells. `ShellMITC4` is a fifth too stiff when a wall one plate deep is bent in its plane;
  `ASDShellQ4` is not, and is the one to compare with. Its section can make a plate bend as a thicker one, but it stiffens
  the shear by the same factor, which this engine does not: compare cored plates as solid ones.
- A plate's corner needs some stiffness against turning in the plate's own plane or the equations cannot be solved. Too
  much (the full shear modulus) makes a wall 8% too stiff in its plane; this engine uses a thousandth of it.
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
  allowed (no enums, no parameter properties).

## What comes next (rest of Stage 1)

In order of value:

1. **Orthotropic plates** (limit 1), then gables as plates (limit 2). With those the house is modelled as built.
2. **A mesh check**: solve at the mesh size and at half of it, and report how much the answers moved.
3. **Joint stiffness** from the lab's fixings (limit 5).
4. **A second opinion on plates in a whole building.** OpenSees is done for the tower. CalculiX (true shell or solid
   elements) would be an independent check that does not share this engine's plate theory; Frame3DD has no plates.
5. More load types the later stages need: temperature, pressure, loads that are not weight.

The gate for Stage 1 in the plan: at least 40 benchmarks each within a written tolerance (met: 53, plus cross-checks), and
agreement with Frame3DD and CalculiX on the two ready-made buildings. That second half is **not met**. What exists instead:
OpenSees on the tower, to 0.1% and 0.4%; nothing yet on the house. Frame3DD cannot model either building now that they
have plates.

Stage 2 (showing these results inside the lab) has not been started. Nothing in the lab calls this engine.
