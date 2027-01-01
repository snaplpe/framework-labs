# Comparing the Analysis engine with other solvers

The engine in `src/analysis` is checked two ways: against textbook formulas (`benchmarks/catalog.ts`) and against other,
long-established solvers on the same models. This folder holds the scripts for the second.

The other solvers are only **run**, as separate programs, to compare numbers. None of their code is in this project.

| Solver | Licence | What it is compared on |
|---|---|---|
| [PyNite](https://github.com/JWock82/Pynite) | MIT | everything except shear deformation, which it does not have |
| [OpenSees](https://opensees.berkeley.edu) (through OpenSeesPy) | its own (free for research and education) | everything except springs, loads that vary along a member, and loads on truss bars. The only one with stiff arms, and the only one the plates are compared with |
| [Frame3DD](https://hpgavin.github.io/frame3dd/) | GPL | frames with point, uniform and trapezoidal loads, self-weight, shear deformation, settlements |

Besides the benchmarks and the cross-check models, the export includes the lab's ready-made glass tower as the converter makes
it (`LAB-tower-solid`: 7,072 nodes, 968 members with stiff arms and shear deformation, 5,714 plates). Its hollow floor planks
are taken as solid plates for the comparison, because OpenSees cannot model a cored plate the way this engine does. Only
OpenSees can represent it, and only its answers at about three hundred nodes, evenly spread, are kept. The lab's house is
timber, which none of the three can take as a plate.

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
  this engine's is within 0.01% of the closed form. `ASDShellQ4` bends by the same rule too and is right in its own plane,
  so that is the one used. Bent or loaded across, on rectangular plates, the two programs agree to eleven figures or better.
  In their own plane they agree to 1 part in 10,000; on plates that are not parallelograms to 0.2%.
- **Cored plates.** OpenSees's elastic shell section can be told to bend as a thicker plate, but it stiffens the plate in shear
  by the same factor. This engine leaves the shear as it is (`bendingThickness` in `CONVENTIONS.md`). With this engine changed,
  for a moment, to do as OpenSees does, the two agreed to eleven figures: so the difference is that choice and nothing else.
  The script leaves cored plates out, and says so.
- **A whole building with plates.** On the tower the two programs agree to 0.1% on movement and 0.4% on reactions. How stiffly
  a plate resists being turned in its own plane at one corner is a choice each program makes differently, and members fixed
  to single corners of plates feel it. Changing this engine's own choice tenfold moves its answers by as much or more.
- **OpenSees stops if no joint is free to move**, so the script cuts every member at its middle.
