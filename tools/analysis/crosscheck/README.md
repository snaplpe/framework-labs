# Comparing the Analysis engine with other solvers

The engine in `src/analysis` is checked two ways: against textbook formulas (`benchmarks/catalog.ts`) and against other,
long-established solvers on the same models. This folder holds the scripts for the second.

The other solvers are only **run**, as separate programs, to compare numbers. None of their code is in this project.

| Solver | Licence | What it is compared on |
|---|---|---|
| [PyNite](https://github.com/JWock82/Pynite) | MIT | members: everything except shear deformation, which it does not have |
| [OpenSees](https://opensees.berkeley.edu) (through OpenSeesPy) | its own (free for research and education) | members: everything except springs, loads that vary along a member, and loads on truss bars. The only one with stiff arms. Plates, layered ones included, and both of the lab's buildings |
| [Frame3DD](https://hpgavin.github.io/frame3dd/) | GPL | frames with point, uniform and trapezoidal loads, self-weight, shear deformation, settlements |
| [CalculiX](http://www.calculix.de) | GPL | solid models of layered timber strips, which check what no plate program can check for another: how a layered plate shears |

Besides the benchmarks and the cross-check models, the export includes six models out of the lab, made by the converter
(`src/analysis/crosscheck/labModels.ts`):

- `LAB-tower-solid`: the glass tower (6,498 nodes, 1,412 members with stiff arms and shear deformation, 5,452 plates). Its
  hollow floor planks are taken as solid plates, because OpenSees cannot model a cored plate the way this engine does.
- `LAB-house`: the timber house, walls, roof and gables, every panel cross-laminated (1,416 nodes, 1,244 plates, 105 stiff links).
- `LAB-house-walls`: the same with its two gables left as weight, so that every plate is a rectangle.
- `LAB-gable-7500`, `-3750`, `-1875`: a gable on a wall panel, cut at 0.75, 0.375 and 0.1875 m.

Only OpenSees can represent these. For a model with thousands of nodes its answers at about three hundred of them, evenly
spread, are kept.

Their answers are kept in `src/analysis/crosscheck/reference/*.json`, so `npm run test:analysis` needs none of them installed.
Each file says which version made it and, for every model it was not run on, why.

## Making the reference files again

Do this when a model is added or changed, or to try a newer version of a solver.

```sh
# once
pip install PyNiteFEA openseespy
git clone https://github.com/hpgavin/frame3dd && git clone https://github.com/hpgavin/HPGnumlib
(cd frame3dd && mkdir -p obj && make)

# each time
node tools/analysis/crosscheck/export.mjs /tmp/models.json
cd tools/analysis/crosscheck
python3 run_pynite.py   /tmp/models.json ../../../src/analysis/crosscheck/reference/pynite.json
python3 run_opensees.py /tmp/models.json ../../../src/analysis/crosscheck/reference/opensees.json
python3 run_frame3dd.py /tmp/models.json ../../../src/analysis/crosscheck/reference/frame3dd.json /path/to/frame3dd/frame3dd "commit and date"

# see the differences
node tools/analysis/crosscheck/report.mjs src/analysis/crosscheck/reference/pynite.json

# the solid strips (needs CalculiX: apt install calculix-ccx)
node tools/analysis/crosscheck/calculix_layups.ts /tmp/layups.json
python3 calculix_strips.py /tmp/layups.json ../../../src/analysis/crosscheck/reference/calculix_strips.json
```

## What was learnt setting this up

- **Axes.** PyNite has Y up and the same local axes as this engine. OpenSees takes the local axes it is given. Frame3DD has Z up and
  its local y and z are this engine's -z and y, so the script turns each model a quarter turn and swaps Iy with Iz.
- **Frame3DD prints six decimals.** The script runs each case twice, the second time with the loads scaled so the largest movement
  prints with nine or ten figures, and the comparison allows for the last printed digit.
- **Frame3DD keeps only the last load line given for a node.** The script adds a node's loads up before writing them.
- **A point load inside a member that deforms in shear.** Frame3DD's answer differs from the other three by up to 1%. With the
  member cut at the load (model X4c) all four agree, and this engine gives the same answer cut or uncut. That one case is
  therefore compared in its cut form.
- **Stiff arms.** Only OpenSees has them (as "joint offsets"), so that is the one solver the stiff-arm models are compared with.
  Its Timoshenko element ignores them without saying so: a member with both shear deformation and arms is therefore given
  a node of its own at the end of each arm, tied rigidly to the joint. Done that way the two agree to thirteen figures.
- **Plates.** OpenSees has several four-node shells. `ShellMITC4` bends by the same rule as this engine's plate, but in its own
  plane it is the plain four-node element: bent in-plane with one element through the depth it is about 20% too stiff, where
  this engine's is within 0.03% of the closed form. `ASDShellQ4` bends by the same rule too and is right in its own plane,
  so that is the one used.
- **Rectangles and parallelograms: the same element.** One plate's 24 by 24 stiffness matrix agrees with ASDShellQ4's entry
  for entry, to sixteen figures: in its plane, in bending, in shear, and in how the turning of a corner in the plane of the
  plate is tied (this engine uses the same rule and constants: 0.233 of the in-plane shear stiffness, a hundredth of it
  taken at the four integration points and the rest at the middle). Every model of such plates agrees to 1e-9 or better:
  the tower to 2e-10.
- **Any other shape: not the same element, in three ways.** `experiments/odd_shapes.sh` works out one odd-shaped plate's
  stiffness matrix in both programs and in a scratch copy of this engine's plate with switches, part by part:

  | | as they are | this engine given OpenSees's shear rule | and no extra shapes, against OpenSees `-noeas` |
  |---|---|---|---|
  | shear through the thickness | 2 to 7% apart | 2e-16 | 2e-16 |
  | bending | 0.2 to 2% apart | the same | 1e-14 |
  | in the plane | 0.3 to 3% apart | the same | 2e-16 |

  So: (1) OpenSees turns the shear strains into x and y with the directions of the plate's natural lines taken at the
  plate's middle, this engine at each point; (2) their extra in-plane shapes are not the same ones (AGQ6-I against QM6);
  (3) with those shapes on, OpenSees uses the slopes of its in-plane formulation for bending too. (The last column also
  needs one quirk of OpenSees's `-noeas` path matched: for the part of the turning tie taken at the plate's middle it
  uses the plate's shape as left over from the last integration point.) A closed-form test referees the first: four
  odd-shaped plates on a constant slope (benchmark P18). This engine is exact there; OpenSees is 3.3% off. Both approach
  the same answer as the mesh is made finer: a gable on a wall differs by 1.4e-4, 3.2e-5, 1.5e-5 as it is cut finer.
- **Cored plates.** OpenSees's elastic shell section can be told to bend as a thicker plate, but it stiffens the plate in shear
  by the same factor. This engine leaves the shear as it is (`bendingThickness` in `CONVENTIONS.md`). With this engine changed,
  for a moment, to do as OpenSees does, the two agreed to eleven figures: so the difference is that choice and nothing else.
  The script leaves cored plates out, and says so.
- **Layered plates.** OpenSees's `LayeredShell` section takes each layer as one sheet at its middle, which loses the layer's own
  bending stiffness. The script puts each layer in as three sheets of a third of its thickness, the outer two 9/8 as stiff
  and the middle one 3/4: together exactly the layer. The grain goes in as the element's `-local` axis. For shear through
  the thickness that section has only the plain sum of G times thickness (no 5/6), found by trial on benchmarks P13 and P14;
  it is given the one shear modulus that makes that sum this engine's figure. Boards with nothing across their grain get a
  billionth there, because its material divides by it. Done so, a five-layer floor with its grain at 25 degrees (X7) agrees
  to thirteen figures and the timber house with its gables left out to 7e-11. What OpenSees does **not** check is the rule
  for a layered plate's shear stiffness: CalculiX's solids do.
- **A whole building with plates.** The tower: 3e-11 in movement, 2e-10 in reactions. The timber house: 7e-11 in movement
  with every plate a rectangle; with its gables cut into plates, 2e-5 in movement, 2e-3 in rotation and 9e-5 in reactions,
  which is the odd-shaped plates above.
- **A case whose loads balance among themselves** has reactions that are only rounding. They are measured against the loads,
  not against each other.
- **OpenSees stops dead if every direction of every node is held** (nothing to solve), taking the script with it. The script
  looks first and leaves such a model out, saying so.
- **OpenSees stops if no joint is free to move**, so the script cuts every member at its middle.

## CalculiX

- **Solids: the referee for layered plates.** `calculix_strips.py` models strips of each standard cross-laminated panel layer
  by layer in twenty-node bricks, both ways round, on spans of 10, 20 and 30 depths, with no plate theory anywhere in it.
  The engine's layered plates agree to 0.1% (30 depths), 0.4% (20) and 3.6% (10, where over half the sag is shear).
- **Shells: a second look, not a referee** (`run_calculix.py`). CalculiX has no plate of its own: its eight-node shell is
  blown up into one solid through the thickness.
  - It needs the node in the middle of each held side held too. A four-node plate's side stays straight between its ends;
    the eight-node shell's bulges. Without that a wall held along its foot came out 30%, 15% and 7% too soft as the mesh
    was halved; with it, 0.05% from the closed form at any mesh (`experiments/calculix_shell_wall.sh`).
  - For cross-laminated timber it is too stiff in shear through the thickness: against CalculiX's own solid, its shell
    sags 12% too little on a 160 mm panel spanning 3.2 m and 45% too little on a 100 mm panel spanning 1 m, where this
    engine's plate is within 0.04% and 3.0%.
  - Measured with that in mind: a gable on a wall is within 2 to 5.5% of this engine at three mesh sizes; the five-layer
    floor X7 is 9 to 11% stiffer in CalculiX.
  - Not run on the lab's buildings. Their panels are held together by stiff links, and those were tried in CalculiX as
    rigid bodies of two shell nodes: a roof panel linked to a gable came out loose (it moved 10^11 mm) and the house came
    out up to four times too soft. Why was not run down, so the script refuses models with links and does not guess.
    The tower's frame could not be put to it faithfully either: its beam elements take simple solid sections, not an
    I-section's own torsion constant and shear areas.

## The experiments folder

Scripts that showed what a difference was, kept so that it can be shown again. They are run by hand and are not part of
the tests: `odd_shapes.sh` (this engine's plate against ASDShellQ4 on plates that are not parallelograms) and
`calculix_shell_wall.sh` (a wall panel with a textbook answer in CalculiX's shells).
