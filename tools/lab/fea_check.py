"""Cross-check the lab's beam-theory stress solver against a 3D finite-element run.

Uses the voxel FEA core that ships inside the BlendTopo add-on (hex-8 elements,
multigrid-preconditioned conjugate gradients, numpy only). The case is the lab's
starter scene: a 3.0 m x 300 x 50 mm C24 timber plank bridging two supports with
a 300 kg concrete block (0.5 m square) sitting at mid-span.

A flexible plank on wide flat supports bears on their inner edges, so the FEA
supports are lines at the inner edges of the two support blocks (2.0 m apart).
A rigid block on a sagging plank bears along its two edges, so the load is two
lines 0.5 m apart, each carrying half the block's weight. That is also what the
lab's rigid-body contacts resolve, which makes the three numbers comparable:
beam theory, this FEA, and the live solver (tools/lab/tests/physics.test.mjs).

Run:  BLENDTOPO=/path/to/blendtopo python tools/lab/fea_check.py [voxel_mm]
"""
import os, sys, time
import numpy as np

if 'BLENDTOPO' not in os.environ:
    sys.exit('Set BLENDTOPO to the folder of the BlendTopo add-on (the one that contains core/fea.py).')
sys.path.insert(0, os.environ['BLENDTOPO'])
from core import fea, multigrid          # noqa: E402

h = float(sys.argv[1]) / 1000 if len(sys.argv) > 1 else 0.00625
L, T, B = 3.0, 0.05, 0.30                 # plank length, thickness, width (m)
E, NU, RHO, G = 11e9, 0.3, 450.0, 9.81
SPAN, PATCH, P = 2.0, 0.5, 300.0 * 9.81

nx, ny, nz = round(L / h), round(T / h), round(B / h)
node = lambda ix, iy, iz: ix + (nx + 1) * (iy + (ny + 1) * iz)
ndof = 3 * (nx + 1) * (ny + 1) * (nz + 1)
print(f'grid {nx} x {ny} x {nz} = {nx * ny * nz:,} elements, {ndof:,} unknowns, voxel {h * 1000:g} mm', flush=True)

# supports: lines across the bottom face at the inner edges of the two support blocks
ixl, ixr = round((L / 2 - SPAN / 2) / h), round((L / 2 + SPAN / 2) / h)
fixed = []
for iz in range(nz + 1):
    fixed += [3 * node(ixl, 0, iz) + 1, 3 * node(ixr, 0, iz) + 1]            # no vertical movement
fixed += [3 * node(ixl, 0, nz // 2) + 0, 3 * node(ixl, 0, nz // 2) + 2, 3 * node(ixr, 0, nz // 2) + 2]   # stop it sliding or spinning

f = np.zeros(ndof)
# self-weight: each element shares its weight between its 8 nodes
w_el = RHO * G * h ** 3
edof = fea.build_edof(nx, ny, nz)
np.add.at(f, edof[:, 1::3].ravel(), -w_el / 8)
# the block: two line loads across the top face, at the block's edges
wz = np.ones(nz + 1); wz[[0, -1]] = 0.5; wz *= (P / 2) / wz.sum()
for ix in (round((L / 2 - PATCH / 2) / h), round((L / 2 + PATCH / 2) / h)):
    for iz in range(nz + 1):
        f[3 * node(ix, ny, iz) + 1] -= wz[iz]

t0 = time.time()
solver = multigrid.MGSolver(nx, ny, nz, np.array(fixed), nu=NU, compute_mode='CPU')
Evec = np.full(nx * ny * nz, E * h)       # unit-cube stiffness scales with E * h
u = solver.solve(Evec, f, tol=1e-7, max_cg=4000)
print(f'solved in {time.time() - t0:.0f} s', flush=True)

# mid-span sag relative to the supports
mid = nx // 2
sag = -(np.mean([u[3 * node(mid, 0, iz) + 1] for iz in range(nz + 1)]))
# bending stress: centroid stresses through the thickness at mid-span, extended linearly to the bottom face
B0, C0 = fea._hex8_B_C(nu=NU)
el = lambda ix, iy, iz: (ix * ny + iy) * nz + iz          # build_edof uses meshgrid(indexing='ij').ravel()
sig = np.zeros(ny)
for iy in range(ny):
    s = []
    for ix in (mid - 1, mid):
        for iz in range(nz):
            ue = u[edof[el(ix, iy, iz)]]
            s.append((C0 @ (B0 @ ue))[0] * E / h)
    sig[iy] = np.mean(s)
yc = (np.arange(ny) + 0.5) * h - T / 2
slope, off = np.polyfit(yc, sig, 1)
bottom = slope * (-T / 2) + off

w = RHO * G * T * B; c = (L - SPAN) / 2; EI = E * B * T ** 3 / 12; S = B * T ** 2 / 6; arm = (SPAN - PATCH) / 2
M = w * (SPAN ** 2 / 8 - c ** 2 / 2) + P / 2 * arm
d = P / 2 * arm * (3 * SPAN ** 2 - 4 * arm ** 2) / (24 * EI) + 5 * w * SPAN ** 4 / (384 * EI) - w * c ** 2 * SPAN ** 2 / (16 * EI)
print(f'bending stress, bottom face at mid-span:  FEA {bottom / 1e6:.2f} MPa   beam theory {M / S / 1e6:.2f} MPa   ({(bottom / (M / S) - 1) * 100:+.1f}%)')
print(f'sag at mid-span:                          FEA {sag * 1000:.2f} mm    beam theory {d * 1000:.2f} mm    ({(sag / d - 1) * 100:+.1f}%)')
