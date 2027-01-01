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

What it does today: linear elastic, small displacements, static loads, on 3D frame members (beams, columns) and truss bars.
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

## 5. Members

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
| Self-weight | a gravity vector for the case. Each member then carries `density × A × gravity` per metre. |

A line load is per metre measured along the member, whatever direction it acts in.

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

## 10. Benchmarks

`benchmarks/catalog.ts` holds the problems the engine is checked against: each with where its answer comes from and the
tolerance it has to meet. `npm run test:analysis` runs them all. A feature is not called accurate until a benchmark says so.

Tolerances:

- against a closed-form answer for a model the method solves exactly: relative error 1e-9
- against another solver (Frame3DD, PyNite, OpenSees): relative error 1e-6, or the number of digits that solver prints

Other solvers are run only to compare numbers. None of their code is copied into this project.
