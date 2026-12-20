"""Turn the raw Blender bakes into the texture files the site loads.

For every material: base colour (sRGB), a tangent-space normal map derived from
the baked height at its real depth, and a packed map with ambient occlusion in
red, roughness in green and metalness in blue. Saved as WebP.

Run:  python3 tools/lab/pack_textures.py      (needs numpy and Pillow)
Out:  public/textures/lab/<name>_color.webp, _normal.webp, _orm.webp
      src/components/lab/engine/textures.ts    (each map's size and average colour)
      tools/lab/out/sheet_<name>.png           (preview: colour next to a raking-light render)
"""
import os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'out', 'raw')
DEST = os.path.join(HERE, '..', '..', 'public', 'textures', 'lab')

# name: (metres wide, metres high, relief depth in metres, metalness, occlusion strength)
MAPS = {
    'steel': (3.0, 0.6, 0.00030, 0.88, 0.5),
    'aluminium': (3.0, 0.3, 0.00007, 1.0, 0.15),
    'timber': (3.0, 0.7, 0.00032, 0.0, 0.5),
    'timber_end': (0.30, 0.05, 0.00030, 0.0, 0.6),
    'plywood': (2.4, 1.2, 0.00022, 0.0, 0.4),
    'plywood_edge': (2.4, 0.018, 0.00014, 0.0, 0.6),
    'drywall': (2.4, 2.4, 0.00028, 0.0, 0.2),
    'drywall_core': (1.2, 0.0125, 0.00020, 0.0, 0.5),
    'concrete': (1.0, 1.0, 0.0012, 0.0, 0.9),
    'galv': (3.0, 0.6, 0.00008, 1.0, 0.15),
    'stainless': (3.0, 0.3, 0.00004, 1.0, 0.1),
    'castiron': (3.0, 0.6, 0.00045, 0.75, 0.7),
    'rebar': (3.0, 0.050265, 0.0011, 0.85, 0.8),
    'checker': (1.0, 1.0, 0.0016, 0.88, 0.8),
    'gfrp': (3.0, 0.6, 0.00008, 0.0, 0.2),
    'cfrp': (0.512, 0.192, 0.00006, 0.0, 0.3),
    'pvc': (3.0, 0.3, 0.00004, 0.0, 0.1),
    'precast': (3.0, 1.2, 0.0010, 0.0, 0.9),
    'sandstone': (2.0, 0.8, 0.00035, 0.0, 0.6),
    'oak': (3.0, 0.9, 0.00035, 0.0, 0.6),
    'oak_end': (0.30, 0.30, 0.00030, 0.0, 0.6),
    'endgrain': (0.30, 0.30, 0.00030, 0.0, 0.6),
    'pole': (3.0, 0.471239, 0.00032, 0.0, 0.5),
    'glulam': (3.0, 0.8048, 0.00028, 0.0, 0.5),
    'glulam_end': (0.09, 0.315, 0.00030, 0.0, 0.6),
    'lvl': (3.0, 0.6866, 0.00024, 0.0, 0.5),
    'lvl_end': (0.045, 0.30, 0.00020, 0.0, 0.6),
    'clt': (3.0, 1.2, 0.00032, 0.0, 0.5),
    'clt_edge': (3.0, 0.10, 0.00028, 0.0, 0.6),
    'clt_end': (1.2, 0.10, 0.00028, 0.0, 0.6),
    'osb': (2.4, 1.2, 0.00060, 0.0, 0.8),
    'osb_edge': (2.4, 0.018, 0.00030, 0.0, 0.6),
    'bamboo': (3.0, 0.314159, 0.0030, 0.0, 0.5),
    'bamboo_end': (0.10, 0.10, 0.00020, 0.0, 0.5),
    'wpc': (3.0, 0.3, 0.00030, 0.0, 0.5),
    'hessian': (0.6, 0.3, 0.0012, 0.0, 0.8),
    'wovenpp': (0.9, 0.9, 0.0005, 0.0, 0.6),
    'kraft': (0.5, 0.3, 0.0015, 0.0, 0.4),
    'brick': (0.43, 0.215, 0.0006, 0.0, 0.7),
    'brickpack': (0.9, 0.78, 0.006, 0.0, 0.9),
    'granite': (1.0, 1.0, 0.00010, 0.0, 0.3),
    'lead': (0.5, 0.5, 0.0006, 0.9, 0.4),
    'drum': (1.822, 0.88, 0.006, 0.6, 0.5),
    'ibc': (1.2, 1.16, 0.012, 0.3, 0.8),
    'packend': (1.2, 0.75, 0.004, 0.0, 0.9),
    'slabstack': (0.6, 0.5, 0.004, 0.0, 0.9),
    'spruce_ply': (2.4, 1.2, 0.00024, 0.0, 0.5),
    'mdf': (1.2, 1.2, 0.00006, 0.0, 0.2),
    'mdf_edge': (1.2, 0.018, 0.00020, 0.0, 0.4),
    'chipboard': (1.2, 1.2, 0.00020, 0.0, 0.4),
    'fibrecement': (1.2, 1.2, 0.00010, 0.0, 0.3),
    'foam': (1.2, 1.2, 0.00010, 0.0, 0.2),
    'render': (2.4, 1.2, 0.00030, 0.0, 0.3),
    'cladding': (2.4, 1.2, 0.012, 0.0, 0.9),
    'brickwork': (2.4, 1.2, 0.004, 0.0, 0.9),
    'membrane': (2.4, 1.2, 0.0015, 0.0, 0.4),
    'rooftile': (2.4, 1.2, 0.018, 0.0, 0.9),
    'claytile': (2.04, 1.2, 0.014, 0.0, 0.9),
    'blockwork': (1.8, 0.9, 0.003, 0.0, 0.8),
}

def to_srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)

def u8(x):
    return (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)

def box_blur(a, r):
    """Three box passes (close to a Gaussian), edges clamped."""
    for axis in (0, 1):
        k = max(1, min(int(r), a.shape[axis] // 2))
        for _ in range(3):
            p = np.concatenate([np.repeat(np.take(a, [0], axis), k, axis), a, np.repeat(np.take(a, [-1], axis), k, axis)], axis)
            c = np.cumsum(np.insert(p, 0, 0, axis=axis), axis=axis)
            n = a.shape[axis]
            a = (np.take(c, range(2 * k + 1, 2 * k + 1 + n), axis) - np.take(c, range(0, n), axis)) / (2 * k + 1)
    return a

def pack(name):
    w_m, h_m, depth, metal, occ = MAPS[name]
    col = np.load(os.path.join(RAW, f'{name}_col.npy')); dat = np.load(os.path.join(RAW, f'{name}_dat.npy'))
    h, w = col.shape[:2]
    height, rough = dat[:, :, 0].astype(np.float64), dat[:, :, 1]
    dy, dx = np.gradient(height * depth, h_m / h, w_m / w)          # row 0 is the bottom of the image, so +row is +v
    n = np.stack([-dx, -dy, np.ones_like(dx)], axis=2); n /= np.linalg.norm(n, axis=2, keepdims=True)
    blur = box_blur(height, max(2, min(w, h) // 120))
    ao = np.clip(1 - occ * np.clip(blur - height, 0, 1) * 4, 0.45, 1)
    orm = np.stack([ao, rough, np.full_like(rough, metal)], axis=2)
    os.makedirs(DEST, exist_ok=True)
    flip = lambda a: a[::-1]
    Image.fromarray(flip(u8(to_srgb(col)))).save(os.path.join(DEST, f'{name}_color.webp'), quality=90, method=6)
    Image.fromarray(flip(u8(n * 0.5 + 0.5))).save(os.path.join(DEST, f'{name}_normal.webp'), quality=92, method=6)
    Image.fromarray(flip(u8(orm))).save(os.path.join(DEST, f'{name}_orm.webp'), quality=88, method=6)
    # preview sheet: flat colour on top, the same surface under a low raking light below
    L = np.array([-0.55, 0.45, 0.70]); L /= np.linalg.norm(L)
    slope = np.stack([-dx * 6, -dy * 6, np.ones_like(dx)], axis=2); slope /= np.linalg.norm(slope, axis=2, keepdims=True)   # relief exaggerated 6x so it can be judged
    lit = to_srgb(col * (0.25 + 0.95 * np.clip(slope @ L, 0, 1) / L[2])[:, :, None] * ao[:, :, None])
    sheet = np.concatenate([flip(u8(to_srgb(col))), flip(u8(lit))], axis=0)
    im = Image.fromarray(sheet)
    if im.height < 160: im = im.resize((im.width, im.height * 6), Image.NEAREST)
    im.save(os.path.join(HERE, 'out', f'sheet_{name}.png'))
    sizes = [os.path.getsize(os.path.join(DEST, f'{name}_{k}.webp')) // 1024 for k in ('color', 'normal', 'orm')]
    print(f'{name:13s} {w}x{h}  colour {sizes[0]} KB  normal {sizes[1]} KB  orm {sizes[2]} KB  rough {rough.min():.2f}-{rough.max():.2f}  slope max {np.abs(np.stack([dx, dy])).max():.2f}')
    return sum(sizes)

def write_table():
    """The size of every map in metres and its average colour, for the renderer and the parts list."""
    rows = []
    for name, (w_m, h_m, *_) in MAPS.items():
        c = u8(to_srgb(np.load(os.path.join(RAW, f'{name}_col.npy')).reshape(-1, 3).mean(axis=0)))
        rows.append(f"  {name}: {{ w: {w_m:g}, h: {h_m:g}, tint: 0x{c[0]:02x}{c[1]:02x}{c[2]:02x} }},\n")
    path = os.path.join(HERE, '..', '..', 'src', 'components', 'lab', 'engine', 'textures.ts')
    with open(path, 'w') as f:
        f.write('// Generated by tools/lab/pack_textures.py: the real size each baked map covers (metres) and its average colour.\n'
                'export const TEXTURES: Record<string, { w: number; h: number; tint: number }> = {\n' + ''.join(rows) + '};\n')
    print('wrote', os.path.normpath(path))

if __name__ == '__main__':
    total = sum(pack(n) for n in (sys.argv[1:] or list(MAPS)))
    print('total', total, 'KB')
    write_table()
