# 3D Lab tools

Offline scripts behind the lab's assets and numbers. None of them run on the site or in CI.

| Script | Needs | What it does |
| --- | --- | --- |
| `sections.py` | Python with `gmsh` | Defines each part's real cross-section outline (root fillets, rounded corners, eased edges), meshes it with Gmsh and integrates area, second moments, elastic and plastic moduli. Rewrites the `SECTIONS` block in `src/components/lab/engine/sim.ts`, so the shape that is drawn is the shape that is analysed. |
| `bake_textures.py` | Blender's Python (`bpy`, Cycles) | Procedural, real-scale node graphs for steel, aluminium, timber, plywood, plasterboard and concrete, baked to raw colour / height / roughness arrays in `out/raw/`. |
| `pack_textures.py` | Python with `numpy`, `Pillow` | Turns the raw bakes into `public/textures/lab/*_color.webp`, `*_normal.webp` and `*_orm.webp` (occlusion, roughness, metalness), plus preview sheets in `out/`. |
| `fea_check.py` | The BlendTopo add-on's `core` package, `numpy` | Runs a 3D voxel finite-element model of the starter scene's loaded plank and compares it with beam theory. |
| `tests/physics.test.mjs` | Node 22.18+ | Runs the real engine headless and checks it against hand calculations: `npm run test:lab`. |

`out/` is scratch space and is not committed.

## Adding a part

1. Material data in `MATERIALS` (`sim.ts`): stiffness, strength, shear strength, density, friction, brittle or ductile.
2. Its outline in `sections.py`; run it to regenerate the section table. Add a `KINDS` entry.
3. A material graph in `bake_textures.py` (new parts look factory-new: no wear), an entry in `pack_textures.py`, and a skin in `view.ts` (`skins` and `STYLE`).
4. A card in `Lab.tsx` (`ICONS`, `SWATCH`, `GROUPS`).
5. Look at it in the lab next to the others before keeping it: added surface detail has to make it read better, not busier.

Stress, tension points, deflection, yielding, fracture, carrying and rotation all come from the shared engine code.

## Cross-check (starter scene: 3.0 m C24 plank, 2.0 m clear span, 300 kg block at mid-span)

| | Bending stress | Sag between supports |
| --- | --- | --- |
| Beam theory (hand calculation) | 9.03 MPa | 13.3 mm |
| 3D FEA, 184,320 hex elements | 8.95 MPa | 13.2 mm |
| Live solver in the lab | 9.11 MPa | 13.3 mm |
