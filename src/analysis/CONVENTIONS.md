# Analysis engine: conventions

These rules are fixed. Every file in `src/analysis` follows them, and every later session starts by reading this page.
If a rule has to change, change it here first, in the same commit as the code, and say so in `HANDOFF.md`.

## 1. What this engine is

A structural analysis engine, separate from the lab's physics (`src/components/lab/engine`).

- The lab's physics shows a building breaking and falling. It is not changed by anything here.
- This engine answers a different question: what are the forces, bending moments, deflections and reactions in the structure as built.
- It imports nothing from the lab, from three.js or from the browser. It runs the same in a browser, in a worker and under Node.
  The one bridge is `fromLab.ts`, which only reads the lab's saved data.
- Every number it gives is labelled as coming from "Analysis". A number from the lab's physics is never shown under that label.

What it does today: linear elastic, small displacements, static loads, on 3D frame members (beams, columns), truss bars and
flat plates (floors, walls, roof panels).
What it does not do yet is listed in `HANDOFF.md`.

## 2. Units

SI, with no exceptions inside the engine.

| Quantity | Unit |
|---|---|
| Length, displacement | m |
| Rotation | rad |
| Force | N |
| Moment | N·m |
| Load along a member | N/m |
| Stress, elastic modulus | Pa (N/m²) |
| Area | m² |
| Second moment of area, torsion constant | m⁴ |
| Density | kg/m³ |
| Acceleration | m/s² |

Converting to kN, mm, imperial and so on happens only where a number is shown to a person, never inside the engine.

## 3. Global axes

Right-handed, and the same as the lab and three.js: **X and Z are horizontal, Y is up.**

Gravity is an acceleration vector given with each load case. Standing on the ground it is `[0, -g, 0]`.
The lab uses g = 9.81 m/s²; the engine has no built-in value.

## 4. Degrees of freedom

Six at each node, always in this order:

`ux, uy, uz, rx, ry, rz`

Translations along, and right-handed rotations about, the global X, Y and Z axes. Rotations are small angles in radians.

A direction with no stiffness at all on it (for example the rotations of a joint where only truss bars meet) is left out of the
solve and reported as `inactive`, with a rotation or displacement of zero.

## 5. Members and plates

The engine has two kinds of piece: **members** (beams, columns, truss bars), described first, and **plates**, at the end of
this section.

A member runs in a straight line from its `from` node to its `to` node (or between the ends of its stiff arms, see below).

### Local axes

- **Local x** points from `from` to `to`.
- **Local y and z** are the axes of the cross-section. With `roll = 0`:
  - if the member is not vertical: local z is horizontal, `z = unit(x × Y)`, and local y = `z × x`, so y leans towards "up";
  - if the member is vertical (x within 1e-9 of ±Y): local z is the global Z axis and local y = `z × x`.
- **`roll`** turns y and z about local x by that angle, right-handed, in radians.

So for an ordinary horizontal beam with `roll = 0`, local y is straight up and local z is horizontal.

### Section properties

| Name | Meaning |
|---|---|
| `A` | area |
| `Iz` | second moment about local z: resists bending in the local x–y plane (for a beam with roll 0, ordinary vertical bending) |
| `Iy` | second moment about local y: resists bending in the local x–z plane (sideways bending) |
| `J` | torsion constant (St Venant) |
| `Asy`, `Asz` | shear areas for shear along local y and along local z. Optional. |

`Iy` and `Iz` are principal values. A section whose principal axes are not its y and z (an angle, a Z) is given by its principal
second moments and a `roll` that turns the member onto them.

### Shear deformation

If a shear area is given for a direction, bending in that direction includes shear deformation (Timoshenko beam).
If it is left out, that direction has none (Euler–Bernoulli beam). Both are exact at the nodes for the loads in section 7.

### Kinds

- `frame` (the default): carries axial force, shear both ways, bending both ways and torsion.
- `truss`: carries axial force only. Its ends are pins.

### Releases

Each end of a frame member can release any of its six local directions (`ux, uy, uz, rx, ry, rz` in local axes).
A released direction passes no force or moment from the member to the joint. A hinge is `rz` and `ry` released.

### Stiff arms

A member need not reach its nodes. `offset.from` and `offset.to` are vectors, in global axes, from the node to where the
member itself begins or ends. Between the node and that point the structure is taken as perfectly stiff: the end of the
member moves with the node and is swung by the node's turning.

This is how a beam that stops at the face of a column is described (node on the column's centre line, arm of half the
column's depth), or a beam that sits on top of another (arm of half of each depth, straight up).

- The member's length, its local axes, and every distance along it (`a`, `b`, `x`) are measured on the member itself,
  from the end of one arm to the end of the other.
- A release is at the end of the member, between member and arm, not at the node.
- An arm has no weight.
- Member end forces and movements in the results are those at the ends of the member. At the node the moment differs by
  the end force times the arm.

### Plates

A plate is a flat piece of floor, wall or roof with four corners, each at a node. It has a thickness and a material, and does
two jobs: in its own plane it is stretched and sheared like a wall; across its plane it bends and twists like a floor.

- **Corners** are given in order round the edge. All four have to lie in one plane, and no corner may point inwards.
- **Local x** runs along the first side (from the first corner towards the second). **Local z** is square to the plate, on
  the side from which the corners are seen to run anticlockwise. **Local y** = `z × x`, in the plane.
- **Material**: `E`, `G` and Poisson's ratio `nu`. If `nu` is left out it is the one `E` and `G` imply (`E/2G − 1`), which
  has to lie between 0 and 0.5; for wood-like materials, where it does not, `nu` has to be given. In-plane shear and the
  shear across the thickness use `G`; the direct stresses use `E` and `nu`.
- **Theory**: thick-plate (Mindlin) bending, with a shear factor of 5/6, so shear deformation is always counted. It stays
  accurate for thin plates.
- **Cored plates.** `thickness` is what the plate stretches, shears and weighs as. A plate that bends more stiffly than a solid
  one of that thickness (a plank with hollow cores) also has `bendingThickness`: the thickness of the solid plate that bends
  as it does. Left out, it is the thickness. Both stand for a plate that is as stiff one way as the other: a sheet folded
  into ribs or waves is not one, and is not to be modelled as a plate.
- **Plates stiffer one way than the other, and plates built in layers.** A plate can be given `layers` (`laminate.ts`): from
  one face to the other, each with its thickness, its stiffness along its own direction 1 (`E1`) and across it (`E2`, which
  may be nought), `nu12`, its shear stiffness in its plane (`G12`) and through the thickness each way (`G13`, `G23`), and
  whether it lies `across`. The layers have to add up to the plate's thickness and be the same above and below its middle.
  `along` is the direction the layers call 1 (the grain of the outer layers), as a direction in the model's axes: its part in
  the plane of the plate is what counts; left out, it is the plate's own x. The plate's stiffness then comes from its layers
  and its material gives only its name and its weight (`density` times `thickness`).
  - in its plane and in bending: the classical sums over the layers (A and D);
  - in shear through the thickness: the stiffness that stores the same energy as the shear stress that beam theory puts
    through the layers. For one uniform layer this is the familiar 5/6·G·t (83% of G·t). For cross-laminated timber, whose
    cross layers roll, it comes to between 4% and 33% of G·t, depending on the layup and the direction. This rule is checked
    against solid models (section 10).
  A plate with layers cannot also have a `bendingThickness`.
- **Turning about the normal.** Each corner can turn about local z, and that turning is tied to the turning of the plate
  round the corner (half of dv/dx − du/dy) with a stiffness of 0.233 times the plate's in-plane shear stiffness (G·t, or A66
  of its layers). A hundredth of the tie is spread over the plate (taken at its four integration points) and the rest is
  taken at its middle. This is the rule of Hughes and Brezzi with the constants OpenSees's ASDShellQ4 uses, chosen so that
  the two programs can be compared figure for figure. It is weak: a beam that frames into a wall at one node finds little to
  resist its turning in the wall's plane, so join it to the wall at two nodes or more if it is to be held. The constants are
  a matter of choice, and a building whose parts meet at single points feels them. Measured, with the tie made ten times
  weaker and ten times stronger: the lab's tower's largest movement changes by less than 0.1%; the house's, all panels
  joined by links, by +0.8% and −2.2%, and how far its most-turned corner turns by a factor of five.
- **Plates that are not rectangles.** Any four-cornered shape without a dent is taken. A field of constant stretching,
  constant bending or constant shear through the thickness is reproduced exactly whatever the shapes (the patch tests P01,
  P02 and P18). The shear strains are turned into x and y with the plate's shape as it is at each point, not as it is at
  the plate's middle: that is what makes P18 exact.
- A plate's answer depends on how finely the floor or wall is cut into plates. The benchmarks say what a stated mesh has to
  reach (section 10), and `lab/meshCheck.ts` measures it for a whole building.

## 6. Supports

A support holds chosen global directions of one node at zero (or at a given settlement), or holds them through a spring
(N/m for translations, N·m/rad for rotations).

## 7. Loads

Loads are grouped in load cases. A combination is a sum of cases, each times a factor (the analysis is linear, so results add).

| Load | Given as |
|---|---|
| Node load | force `[Fx, Fy, Fz]` in N and moment `[Mx, My, Mz]` in N·m, global axes |
| Point load on a member | distance `a` from the `from` end in m, force and moment vectors, in `global` or `local` axes |
| Line load on a member | from distance `a` to distance `b`, force per metre of member `w1` at `a` varying in a straight line to `w2` at `b`, in `global` or `local` axes |
| Area load on a plate | force per square metre `q`, spread evenly over the plate, in `global` axes or the plate's `local` ones (where z is square to it) |
| Self-weight | a gravity vector for the case. Each member then carries `density × A × gravity` per metre, each plate `density × thickness × gravity` per square metre. |

A line load is per metre measured along the member, whatever direction it acts in. An area load is per square metre of plate,
whatever direction it acts in.

## 8. Results and their signs

### Node results (global axes)

- **Displacements**: `ux, uy, uz, rx, ry, rz` of each node.
- **Reactions**: the force and moment the support puts **on the structure**. Under a downward load a reaction points up (positive Y).

### Member end forces (local axes)

The force and moment the joint puts **on the member end**, at each end, in the member's local axes.

### Internal forces along a member (local axes)

Cut the member at distance x from its `from` end. The internal forces are the force and moment that the part beyond the cut
(the `to` side) puts on the part before it, in local axes. In other words, the resultant on the face whose outward normal is +x.

| Name | Positive when |
|---|---|
| `N` | the member is in tension |
| `Vy`, `Vz` | that force on the +x face points along +y, +z |
| `T` | that torque on the +x face is right-handed about +x |
| `Mz` | the +y fibres are in compression. A beam sagging under load along −y has positive `Mz`. |
| `My` | the +z fibres are in tension. A beam sagging under load along −z has negative `My`. |

Consequences, used by the tests:

- `dN/dx = -wx`, `dVy/dx = -wy`, `dVz/dx = -wz`, where w is the load per metre in local axes
- `dMz/dx = -Vy` and `dMy/dx = +Vz`
- bending stress at a point (y, z) of the section: `σ = N/A − Mz·y/Iz + My·z/Iy`

Textbooks often draw shear with the opposite sign to `Vy`. Moments agree with the usual "sagging is positive" for `Mz`.

### Deflections along a member

`ux, uy, uz` of each station in the member's local axes, measured from where the member was before loading (so they include the
movement of its ends), and the same as a global vector.

### Inside a plate (local axes)

Per metre of width. `N`, `M` and `Q` of a plate's result are at its middle. `at` holds the same at its four integration
points, which lie 1/√3 of the way from the middle towards each corner, in the order of the corners.

| Name | What it is | Positive when |
|---|---|---|
| `N = [Nx, Ny, Nxy]` | forces in the plate's plane, N/m | the plate is stretched along x, along y; sheared so that a square leans towards +x at its +y side |
| `M = [Mx, My, Mxy]` | bending along x, bending along y, twist, N·m/m | the face on the **+z side is in tension** along x (or y) |
| `Q = [Qx, Qy]` | shear forces across the plate, on the faces square to x and to y, N/m | that force on the +x (or +y) face points along +z |

So a floor slab whose corners are ordered to face upwards (z up), sagging under its own weight, has **negative** Mx and My:
its top is squeezed. `Mx` is the moment that goes with stress along x, which is bending about the local y axis.
The stress at the faces is `σx = Nx/t ± 6·Mx/t²` (plus at the +z face).

Away from the middle (`results.ts`):

- `plateAt(plate result, xi, eta)`: N, M and Q at any place in the plate. xi and eta run from −1 to 1 across it: (−1, −1) is
  its first corner, xi grows towards the second and eta towards the fourth. The values at the four integration points, where
  a plate's forces are most accurate, are carried to the place by a straight-line fit. At a corner that is reading on past
  the points, which is how the stress at the corner of a four-node plate is usually taken.
- `stressAtNode(model, case result, node, 'top' | 'middle' | 'bottom')`: the stress at a node, as the mean of what each plate
  that meets there has at that corner, given as a symmetric tensor in the model's axes. `top` is the face the first plate's z
  points to. For solid plates of one material: a layered plate has a stress in each layer, and a cored one has no one face
  stress. Where the plates at a node do not lie in one plane (a fold), the ones to take have to be named.
- `principal(stress)`: its three principal stresses, largest first.
- `movementAt(model, case result, place)`: how any place on a plate or along a member moves.

A four-node plate has one bending moment along each of its directions (it varies only across), so the stress at the very
end of a cantilever comes out as the stress at the middle of its first plate: low by half a plate's share of the moment.
Averaged at a node between two plates it is right to the order of the mesh (section 10, and the NAFEMS benchmarks).

## 9. Checks made on every solve

A solve never returns numbers silently when something is wrong.

- **A structure that can move freely** (a mechanism, or no supports) is an error. The error names the node and direction where
  the solver found it.
- **Balance**: the sum of all applied loads and all reactions, as a force and as a moment about the origin, is reported for
  every case as a share of the total load. It should be at rounding level (below 1e-9).
- **Residual**: the largest force left unbalanced at any joint that is free to move, as a share of the largest forces that meet
  at such a joint. It should be at rounding level too. The solver works it out from the members' own stiffnesses, not from the
  factored matrix, and uses it to correct the answer once or twice before reporting.
- **Conditioning**: the ratio of the largest to the smallest pivot is reported. A very large ratio means the answer may have
  lost digits; it is a warning, not an error.

## 10. Benchmarks and checks against other programs

The problems the engine is checked against, each with where its answer comes from and the tolerance it has to meet.
`npm run test:analysis` runs them all. A feature is not called accurate until a benchmark says so.

| Where | What | How many |
|---|---|---|
| `benchmarks/catalog.ts` | members: beams, frames, trusses, releases, shear deformation, stiff arms, springs, settlements | 41 |
| `benchmarks/plates.ts` | plates: patch tests, strips, textbook floors, grained and layered plates | 18 |
| `benchmarks/nafems.ts` | the standard NAFEMS benchmarks LE1, LE5 and LE6, each on four meshes | 3 |
| `crosscheck/` | in other programs: those 59 benchmarks, 9 models made to compare, and 6 out of the lab (its two buildings, and a gable on a wall at three mesh sizes) | 74 models |

Tolerances:

- against a closed-form answer for a model the method solves exactly: relative error 1e-9
- against another solver on the same model (Frame3DD, PyNite, OpenSees): relative error 1e-6, or the number of digits that
  solver prints
- plates (`benchmarks/plates.ts`): a field of constant stress, constant curvature or constant shear is met to 1e-9 whatever
  the shape of the plates (the patch tests). A textbook plate is only approached as the mesh is made finer, so each of those
  benchmarks states its mesh and what that mesh has to reach: 0.2% or better for the deflection of a square plate cut 16 by 16.
- NAFEMS (`benchmarks/nafems.ts`): a stress at a point, the hardest thing to get from four-cornered plates. LE1 (elliptic
  membrane, target 92.7 MPa): within 2% on the finest mesh, measured 0.3%. LE5 (Z-section cantilever, −108 MPa by beam
  theory): within 4% on every mesh, measured 1.7 to 2.4%, where commercial programs' plates give 2 to 4%. LE6 (skew plate,
  0.802 MPa): within 3% on the finest mesh, measured 0.8%.

### Plates in OpenSees

OpenSees's `ASDShellQ4` bends by the same rule as this engine's plate (MITC4), has extra ways of deforming in its own
plane as this engine's has, and ties the turning of a corner in the plane of the plate by the same rule. **On plates that
are rectangles or parallelograms the two are the same element**: one plate's stiffness matrix agrees entry for entry to
sixteen figures, and every model of such plates agrees like any other model: the benchmarks to 4e-11 or better, the lab's tower
(5,450 plates, 1,400 members) to 2e-10, the timber house with its gables left out to 7e-11 in movement.

**On plates of any other shape they are not the same element.** Three differences, each isolated on one plate's stiffness
matrix (`tools/analysis/crosscheck/experiments/odd_shapes.sh`):

1. shear through the thickness: OpenSees turns the shear strains into x and y with the directions of the plate's natural
   lines taken at its middle; this engine takes them at each point. With OpenSees's rule put into a scratch copy of this
   engine's plate, the shear parts of the two matrices agree to sixteen figures. On the closed-form test of this (P18, four
   odd-shaped plates on a constant slope) this engine is exact and OpenSees is 3.3% off.
2. in the plane: OpenSees's extra shapes are those of the area-coordinate element AGQ6-I; this engine's are the two
   incompatible bending shapes (QM6). With OpenSees's switched off (`-noeas`) and this engine's left out, the in-plane parts
   agree to sixteen figures.
3. bending: with its extra shapes on, OpenSees uses the slopes of that in-plane formulation for curvature as well; this
   engine uses the plain ones. With `-noeas` the bending parts agree to fourteen figures.

Both approach the same answer as the mesh is made finer. On a gable on a wall the two differ by 1.4e-4, 3.2e-5 and 1.5e-5 as
it is cut at 0.75, 0.375 and 0.19 m. The tests hold models with such plates to what was measured, with room to spare
(`ODD_SHAPED` in `tests/crosscheck.test.ts`): the whole timber house, gables and all, to 1e-4 in movement.

OpenSees cannot model a cored plate the way this engine does (it stiffens the shear along with the bending), so a building
with hollow planks is compared with the planks taken as solid; `bendingThickness` itself is checked against closed forms.
Its layered section sums the layers for stretching and bending as this engine does (each layer goes in as three sheets that
together have exactly its stiffness), but for shear through the thickness it has only the plain sum of G times thickness:
there it is given this engine's own figure, so OpenSees checks how a layered plate stretches, bends, turns its grain and is
assembled, not the rule for its shear stiffness.

### Layered plates against solids (CalculiX)

The rule for how a layered plate shears is checked where no plate theory is involved: CalculiX models strips of each of
the lab's standard cross-laminated panels as solids, every layer in bricks (`tools/analysis/crosscheck/calculix_strips.py`;
results in `crosscheck/reference/calculix_strips.json`). The engine's own strip of layered plates sags as the solid does:
within 0.1% on a span of 30 depths, 0.4% at 20, and 3.6% at 10, where more than half the sag is shear (`tests/solidStrips.test.ts`).
Without shear the plates would be up to 54% out.

### How fine a mesh

`lab/meshCheck.ts` converts and solves a building at several mesh sizes and reports how far the answers move
(`node tools/analysis/mesh-check.ts house`). Measured on the lab's two buildings: the house's largest movement is 0.509,
0.510 and 0.500 mm at 0.75, 0.375 and 0.19 m; the tower's is 4.14, 4.16 and 4.21 mm at 0.75, 0.5 and 0.375 m. So from the
usual mesh to half of it a whole building's answer moves by about half a percent (the tests hold both buildings to
1.5%), and the house's moves another 2.6% in one step at 0.3 m, whose cause is known and not yet removed (`HANDOFF.md`,
limit 3). A single panel is closer still: a wall held along its foot is exact at any mesh, and so are three storeys of wall.

Other solvers are run only to compare numbers. None of their code is copied into this project.
