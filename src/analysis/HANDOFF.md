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
| `model.ts` | The data: nodes, members, supports, loads; and what a solve returns. |
| `solve.ts` | The solver: linear 3D frame and truss analysis by the direct stiffness method. |
| `frame.ts` | One member: local axes, stiffness (with shear deformation), fixed-end forces, releases. |
| `skyline.ts` | The equation solver (skyline L·D·Lᵀ). Names the joint that is free to move when a structure is a mechanism. |
| `results.ts` | Internal forces and deflections anywhere along a member. |
| `torsion.ts` | Torsion constant J of any cross-section from its outline. |
| `lab/fromLab.ts` | **The converter**: a lab scene (parts and fixings) to an engineering model, with a plain-language report. |
| `lab/roles.ts` | Which lab parts are frame members, which are panels, which are only weight. |
| `lab/materials.ts` | Shear modulus for every lab material (the lab's catalogue has E only). |
| `benchmarks/catalog.ts` | 41 problems with textbook answers. |
| `crosscheck/` | Six more models, and the answers three other solvers give for all of them. |
| `tests/` | Everything above, tested. `labScenes.ts` builds the lab's ready-made buildings without a browser. |
| `tools/analysis/crosscheck/` (repo root) | Scripts that run the models in PyNite, OpenSees and Frame3DD. See its README. |

Run the tests: `npm run test:analysis` (about 10 seconds). Type-check: `npx tsc --noEmit -p .`
See what the converter makes of a ready-made building: `node tools/analysis/lab-report.ts tower` (or `house`).

## What the solver can do

- Members in three dimensions: beams and columns (six directions per node) and truss bars.
- Shear deformation (Timoshenko) wherever a section gives shear areas.
- Hinges and other releases at member ends.
- **Stiff arms** at member ends: a beam that stops at the face of a column, or sits on top of another.
- Supports: fixed, pinned, any mix of directions, springs, and supports that sink or turn by a set amount.
- Loads: at nodes; point forces and moments along a member; spread loads over all or part of a member, uniform or varying;
  self-weight. Several load cases in one solve.
- Results: how every node moves, reactions, member end forces, and N, V, T, M and deflection at any point along a member.
- On every solve: a balance check (loads against reactions) and a residual. A structure that is free to move is refused
  with the name of the joint and direction, not given numbers.

It is linear and static. No buckling, no second-order effects, no plates, no dynamics, no material limits. Those are later
stages.

## What passes

`npm run test:analysis`: 409 checks at hand-off, all passing.

- **41 textbook benchmarks**, each within one part in a billion of the formula (two are within one in a million, where
  the formula leaves out something the model includes).
- **Three other solvers** on every benchmark and cross-check model each can represent. Largest difference anywhere:
  under one part in ten million.
  - PyNite 3.4.0: 44 load cases. OpenSees 3.8.0: 51, the lab's tower among them. Frame3DD (20140514+): 33.
- **Torsion constant**: within 0.3% of closed-form answers for rectangles, round bar, tube, triangle and thin strip;
  within 0.4% (IPE 200), 2.3% (HEB 200) and 1.9% (SHS 100 × 5) of the makers' tables for the sections as the lab draws them.
- **Converter**: small scenes with closed-form answers (which way up a section is, turned sections, an angle and a Z that
  lean as they bend, joints, weights, floors sharing load), then the lab's two ready-made buildings.
- The tests were themselves tested: the code was broken on purpose in about 150 small ways and every one that changes an
  answer is caught.

## The lab's two ready-made buildings

**Glass tower** (546 parts, 592 tonnes). Converts and solves in under a second.

- In the frame: 108 columns, 80 beams, 37 corner posts. 250 nodes, 314 members.
- Not analysed yet: 48 floor planks and 41 concrete core walls (panels).
- Where the weight goes: the steel frame carries 256 t (itself 47 t, floors and glazing 209 t). 332 t reaches the ground
  through the concrete core and the ground slabs. 3.6 t of loose furniture is left out and listed.
- Its answers agree with OpenSees at all 250 nodes and 16 supports, to better than one part in a hundred million
  (`tests/crosscheck.test.ts`, model `LAB-tower`). That shows the solver solves the converter's model correctly. It does
  not show the model is the right one for the building: see the warning below.
- **A warning about what the tower's numbers mean.** The floors are what tie this building together sideways, and floors
  are not in the model yet. Each line of columns therefore stands on its own in one direction, and the model shows the top
  leaning about 20 mm under its own weight. That is the model's limit, not a finding about the building.

**Modern house** (145 parts, 44 tonnes). It has no beams or columns at all: walls, floor slabs and roof panels. The
converter returns no model and says why. Nothing can be said about the house until plates exist.

## How the converter reads a lab scene

In full at the top of `lab/fromLab.ts`. The points a later session must know:

- A bar-shaped structural part becomes members along its centre line, with the lab's own section (A, I, shear areas) and a
  torsion constant worked out from the section's outline. Sections whose axes are not principal (angles, Z) are turned.
- Two frame parts fixed together are joined **rigidly**, each at the point of its own centre line nearest the fixing, with
  a stiff arm across the gap. Fixing strength and stiffness are not looked at.
- Anything fixed to the ground, or standing on a part that lies on the ground, is supported there (fixed by default).
- Panels and fittings are weight. Weight goes down to whatever a part rests on (or hangs from), shared by bearing size;
  a bar lying over several supports shares as a continuous beam does.
- A frame member standing on a panel is tied straight through it to the frame member underneath.
- The converter returns a report: counts, where every kilogram went, and notes in plain words. Show those notes to the
  user whenever results are shown.

## Known limits, each a candidate for later work

1. **No plates.** Floors, walls and roof panels are not structure yet. This is the largest gap: it decides whether the
   house can be analysed at all and whether the tower's sideways behaviour means anything.
2. **Joints are rigid.** Real fixings slip and turn. The lab knows each fixing's stiffness (`kn`, `ks` in `parts.ts`);
   turning that into joint springs is a natural next step.
3. **One joint per fixing**, at the middle of it. Two members fixed along a long overlap are joined at one point.
4. **Loads sit on centre lines.** A weight fixed to the side of a beam does not twist it.
5. **Unsymmetrical sections** (angles, Z, channels): the shear centre is taken to be at the centroid, and shear stiffness
   is turned to the principal axes by a simple rule.
6. **Weight sharing for a lump on several supports is by bearing size**, not by where its centre of gravity is.
7. **Linear only.** A 36 m column line with nothing bracing it is reported as it is, with no warning about buckling.

## Things learnt that are easy to lose

- Frame3DD prints six decimals and keeps only the last load line given for a node. Its answer for a point load inside a
  member with shear deformation differs from the other three solvers by up to 1%; with the member cut at the load all four
  agree (model X4c).
- OpenSees's Timoshenko element ignores joint offsets without saying so. OpenSees stops if no joint is free to move.
- A continuous-beam take-down with supports very close together produces huge push-pull pairs. Bearings closer than the
  bar's depth are merged, and a support the bar would lift off is dropped (unless only two are left).
- Deciding "who holds whom up" by the direction of a fixing alone goes wrong: a light fixed under a floor looks the same
  as a floor resting on a wall. The converter asks what *stands* on what (see `stands` in `fromLab.ts`).
- Node's own TypeScript support runs these files directly. Imports need the `.ts` ending, and only plain type syntax is
  allowed (no enums, no parameter properties).

## What comes next (rest of Stage 1)

In order of value:

1. **Plate and shell elements** for floors, walls and roof panels, with their own benchmarks (plate bending, in-plane
   stress, a folded box). Then the converter uses them instead of treating panels as weight, and the house can be analysed.
2. **Joint stiffness** from the lab's fixings.
3. **Frame3DD and CalculiX on the two ready-made buildings.** OpenSees is done for the tower. CalculiX is worth it once
   plates exist (for frames it expands beams into solids, which makes it a poor exact check).
4. More load types the later stages need: area loads on panels, temperature, pressure.

The gate for Stage 1 in the plan: at least 40 benchmarks each within a written tolerance (met: 41, plus cross-checks), and
agreement with Frame3DD and CalculiX on the two ready-made buildings (not met: needs items 1 and 3).

Stage 2 (showing these results inside the lab) has not been started. Nothing in the lab calls this engine.
