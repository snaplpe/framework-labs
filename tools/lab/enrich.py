"""The sharp versions of the structural maps, for Max.

`bake_textures.py --scale=2 --to=raw2` gives every material its design (rings, joints, courses, strands) at twice the size. Here each gets what makes a real piece of it look real:
fibres and flecks in wood, sand and pores in concrete, creases and burnt patches in brick, mill scale and a breath of rust on steel, spangle on zinc.
The overall colour stays that of the light version, so that the two look like the same thing.

    python3 enrich.py [name ...]        writes public/textures/lab/max/<name>_{color,normal,orm}.webp and marks the map in engine/textures.ts; pictures to look at in tools/lab/out/max
"""
import os, re, sys
import numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE + '/forge'); from pack import normal, raking, small, srgb, u8
from PIL import Image
RAW = HERE + '/out/raw2'; DEST = HERE + '/../../public/textures/lab/max'; SEE = HERE + '/out/max'; os.makedirs(SEE, exist_ok=True)
src = open(HERE + '/pack_textures.py').read(); MAPS = {m.group(1): tuple(float(x) for x in m.group(2).split(',')) for m in re.finditer(r"'(\w+)': \(([-\d., e]+)\)", src)}      # width, height (m), depth of the relief (m), metal, shade in the hollows

class Field:
    """Random fields on one map, asked for by the size of their features in metres (across x, across y)."""
    def __init__(s, shape, W, H): s.h, s.w = shape; s.W, s.H = W, H; s.fx = np.fft.rfftfreq(s.w, W / s.w)[None].astype(np.float32); s.fy = np.fft.fftfreq(s.h, H / s.h)[:, None].astype(np.float32); s.n = 0
    def band(s, lo, hi, ax=1.0, ay=1.0, slope=1.0):
        """Smooth noise whose bumps are between lo and hi across, stretched ax times along x and ay along y; about -2.5..2.5."""
        s.n += 1; r = np.random.default_rng(1000 + s.n * 77 + s.w); k = np.hypot(s.fx / ax, s.fy / ay); g = np.where(k > 0, np.maximum(k, 1e-6) ** -slope, 0) * np.exp(-(k * lo) ** 2 * 1.4) * (1 - np.exp(-(k * hi) ** 2)); a = np.fft.irfft2(np.fft.rfft2(r.standard_normal((s.h, s.w)).astype(np.float32)) * g, (s.h, s.w)).astype(np.float32); return a / max(a.std(), 1e-9)
    def specks(s, lo, hi, share, ax=1.0, ay=1.0, soft=0.25):
        """Small separate patches that cover this share of the surface, 0..1."""
        n = s.band(lo, hi, ax, ay, 0.4); t = np.quantile(n[::3, ::3], 1 - share); return np.clip((n - t) / soft, 0, 1)
    def lines(s, size, thin, share, ax=1.0, ay=1.0):
        """Fine cracks: where a slow field passes through nothing, and only in places."""
        n = s.band(size * 0.15, size, ax, ay, 1.6); gy, gx = np.gradient(n); g = np.hypot(gx, gy) + 1e-6; d = np.abs(n) / g; return np.clip(1.3 - d / thin, 0, 1) * s.specks(size * 0.6, size * 3, share, soft=0.6)
    def cells(s, size):
        """Which grain a point lies in (a number each), and how near its edge it is."""
        r = np.random.default_rng(5); n = int(s.W * s.H / size ** 2); P = np.stack([r.uniform(0, s.w, n), r.uniform(0, s.h, n)], 1).astype(np.float32); lab = np.zeros((s.h, s.w), np.uint8); im = np.full((s.h, s.w), 255, np.uint8); im[P[:, 1].astype(int).clip(0, s.h - 1), P[:, 0].astype(int).clip(0, s.w - 1)] = 0; d, l = cv2.distanceTransformWithLabels(im, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL); v = r.random(l.max() + 1).astype(np.float32); return v[l], d
def lum(c, k): return c * np.clip(1 + k, 0.05, 3)[..., None]
def tint(c, rgb, a): return c * (1 - a[..., None]) + np.array(rgb, np.float32) * a[..., None]
def lin(h): x = np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255; return np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)

def wood(f, c, z, r, fibre=0.07, fleck=0.0, streak=0.05, deep=2.2e-5, checks=0.0, blot=0.03):
    a = f.band(2.5e-4, 1.6e-3, 0.018, 1, 0.7); b = f.band(1.5e-3, 1.2e-2, 0.03, 1, 0.8); m = f.band(0.05, 0.5, 0.5, 1); g = f.band(2.5e-4, 8e-4, 0.12, 1, 0.3); c = lum(c, fibre * 0.5 * a + streak * 0.5 * b + blot * 0.5 * m + 0.018 * g); z = z + deep * (a * 0.7 + 0.5 * b + 0.5 * g); r = r + 0.035 * a + 0.02 * b
    if fleck: k = f.specks(1.6e-4, 5e-4, fleck, 0.045, 1); c = lum(c, -0.42 * k); z = z - 6e-5 * k; r = r + 0.10 * k
    if checks: k = f.specks(3e-4, 9e-4, checks * 0.02, 0.012, 1, 0.5); c = lum(c, -0.45 * k); z = z - 1.6e-4 * k
    return c, z, r
def ends(f, c, z, r, saw=2.4e-3):
    a = f.band(2e-4, 1.2e-3, slope=0.4); y = f.H / f.h * np.arange(f.h)[:, None]; x = f.W / f.w * np.arange(f.w)[None]; s = np.sin((x * 0.97 + y * 0.24 + 3e-4 * f.band(5e-3, 5e-2)) * 2 * np.pi / saw); p = f.specks(1.5e-4, 5e-4, 0.05); return lum(c, 0.05 * a + 0.03 * s - 0.25 * p), z + 2.5e-5 * a + 1.6e-5 * s - 5e-5 * p, r + 0.03 * a
def mineral(f, c, z, r, sand=0.05, relief=7e-5, mottle=0.05, cloud=0.04, pits=0.004, pit=4e-4, cracks=0.0, lime=0.0, grit=0.0):
    a = f.band(3e-4, 1.6e-3, slope=0.4); b = f.band(2e-3, 1.4e-2); m = f.band(0.012, 0.09); g = f.band(0.10, 0.7); c = lum(c, 0.5 * sand * a + 0.35 * mottle * b + 0.5 * mottle * m + 0.5 * cloud * g); z = z + relief * (a + 0.8 * b); r = r + 0.03 * a + 0.03 * b - 0.03 * g
    if pits: k = f.specks(5e-4, 2.4e-3, pits, soft=0.5); c = lum(c, -0.5 * k); z = z - pit * k; r = r + 0.08 * k
    if grit: k = f.specks(4e-4, 1.2e-3, grit, soft=0.4); c = lum(c, 0.35 * k * np.sign(f.band(1e-3, 4e-3, slope=0.3)))
    if cracks: k = f.lines(0.12, 1.0, cracks); c = lum(c, -0.35 * k); z = z - 2e-4 * k
    if lime: k = np.clip(f.band(6e-3, 0.09) - 1.1, 0, 1) * lime; c = tint(c, (0.62, 0.60, 0.56), k); r = r + 0.05 * k
    return c, z, r

def concrete(f, c, z, r): c, z, r = mineral(f, c, z, r, 0.055, 6e-5, 0.07, 0.09, 0.003, 7e-4, 0.10, 0.10, 0.010); d = np.clip(f.band(0.02, 0.30, 1, 0.35) - 0.6, 0, 1.5); return lum(c, -0.055 * d), z, r - 0.06 * d
def precast(f, c, z, r): return mineral(f, c, z, r, 0.05, 5e-5, 0.045, 0.05, 0.0018, 5e-4, 0.03, 0.05, 0.006)
def brick(f, c, z, r, joints=None):
    a = f.band(2.5e-4, 1.2e-3, slope=0.4); y = f.band(8e-4, 6e-3, 0.18, 1, 0.8); b = f.band(4e-3, 0.03); k = f.specks(4e-4, 1.6e-3, 0.012, 0.4, 1); w = f.specks(3e-4, 9e-4, 0.003); burnt = np.clip(f.band(0.03, 0.22) - 0.75, 0, 1.2); m = 1.0 if joints is None else 1 - joints
    c = lum(c, m * (0.045 * a + 0.028 * y + 0.045 * b - 0.30 * k - 0.20 * burnt)); c = tint(c, (0.66, 0.60, 0.52), 0.75 * w * m); z = z + m * (3.5e-5 * a + 6.5e-5 * y + 6e-5 * b - 3.0e-4 * k); r = r + m * (0.04 * a + 0.05 * y - 0.05 * burnt)
    if joints is not None: s = f.band(3e-4, 1.4e-3, slope=0.3); e = f.specks(4e-4, 1.4e-3, 0.02); c = lum(c, joints * (0.09 * s + 0.05 * f.band(0.01, 0.12) - 0.30 * e)); z = z + joints * (1.0e-4 * s - 4e-4 * e); sm = f.specks(4e-3, 0.03, 0.02, soft=0.8) * m; c = tint(c, (0.50, 0.47, 0.42), 0.30 * sm)
    return c, z, r
def joints_of(c, grey):
    """Where the mortar is: greyer than the bricks."""
    s = c.max(2) - c.min(2); return np.clip((grey - s) / (grey * 0.5), 0, 1).astype(np.float32)
def brickwork(f, c, z, r): return brick(f, c, z, r, joints_of(c, 0.12))
def blockwork(f, c, z, r): return mineral(f, c, z, r, 0.09, 1.3e-4, 0.05, 0.04, 0.012, 6e-4, 0, 0.05, 0.02)
def steel(f, c, z, r):
    a = f.band(3e-4, 2e-3, 0.12, 1, 0.5); s = f.band(2e-3, 0.02, 0.05, 1); b = f.band(0.02, 0.25); patch = np.clip(f.band(2e-3, 0.05) + 0.9 * f.band(0.08, 0.6) - 1.7, 0, 1.4) / 1.4; dots = f.specks(4e-4, 1.6e-3, 0.004); rust = np.clip(0.55 * patch + 0.6 * dots, 0, 1); bright = f.specks(1.2e-4, 4e-4, 0.0016, 0.02, 1, 0.3) + f.specks(1.2e-4, 4e-4, 0.0008, 1, 0.03, 0.3)
    c = lum(c, 0.05 * a + 0.08 * s + 0.07 * b); c = tint(c, (0.155, 0.062, 0.026), 0.72 * rust); c = tint(c, (0.42, 0.43, 0.45), 0.55 * np.clip(bright, 0, 1)); return c, z + 1.2e-5 * a + 5e-6 * s + 4e-5 * rust, r + 0.04 * a + 0.06 * s + 0.30 * rust - 0.12 * bright, 1 - 0.75 * rust
def cast(f, c, z, r): a = f.band(5e-4, 2.6e-3, slope=0.5); b = f.band(4e-3, 0.03); p = f.specks(5e-4, 1.8e-3, 0.006); return lum(c, 0.08 * a + 0.06 * b - 0.3 * p), z + 1.1e-4 * a + 1.2e-4 * b - 4e-4 * p, r + 0.04 * a + 0.04 * b
def galv(f, c, z, r): v, d = f.cells(0.013); q, _ = f.cells(0.005); a = f.band(3e-4, 2e-3, 0.4, 1); m = f.band(0.05, 0.5); return lum(c, 0.26 * (v - 0.5) + 0.07 * (q - 0.5) + 0.03 * a + 0.05 * m), z + 4e-6 * a, r + 0.16 * (v - 0.5) + 0.03 * a
def drawn(f, c, z, r): a = f.band(1.6e-4, 9e-4, 0.008, 1, 0.5); b = f.band(1e-3, 0.01, 0.01, 1); m = f.band(0.05, 0.6); d = f.specks(1.2e-4, 4e-4, 0.0015, 0.3, 0.3); return lum(c, 0.035 * a + 0.03 * b + 0.03 * m), z + 5e-6 * a - 2e-5 * d, r + 0.05 * a + 0.03 * b
def lead(f, c, z, r): a = f.band(4e-4, 3e-3); b = f.band(0.01, 0.09); s = f.specks(1.5e-4, 5e-4, 0.004, 0.05, 1) + f.specks(1.5e-4, 5e-4, 0.003, 1, 0.05); return lum(c, 0.04 * a + 0.045 * b + 0.25 * s), z + 2.5e-5 * a + 7e-5 * b - 3e-5 * s, r + 0.04 * b - 0.12 * s
def board(f, c, z, r): return mineral(f, c, z, r, 0.03, 1.6e-5, 0.02, 0.02, 0, 0)
def plastic(f, c, z, r): a = f.band(4e-4, 2.5e-3); b = f.band(0.02, 0.3); s = f.specks(1.2e-4, 4e-4, 0.0008, 0.03, 1); return lum(c, 0.015 * a + 0.03 * b + 0.10 * s), z + 8e-6 * a - 8e-6 * s, r + 0.04 * a + 0.05 * b
def strands(f, c, z, r): return wood(f, c, z, r, 0.07, 0.010, 0.04, 3.0e-5, 0, 0.03)
def cloth(f, c, z, r): a = f.band(2.5e-4, 9e-4, slope=0.2); b = f.band(0.02, 0.2); return lum(c, 0.07 * a + 0.05 * b), z + 2.5e-5 * a, r + 0.03 * a
def paper(f, c, z, r): a = f.band(3e-4, 1.5e-3, 0.5, 1); b = f.band(0.01, 0.12); k = f.specks(3e-4, 1e-3, 0.006); return lum(c, 0.03 * a + 0.04 * b - 0.10 * k), z + 1.2e-5 * a + 6e-5 * b, r + 0.03 * a
def render(f, c, z, r): a = f.band(5e-4, 2.4e-3, slope=0.3); b = f.band(4e-3, 0.03); s = f.band(0.01, 0.10, 0.4, 0.4); m = f.band(0.15, 0.9); return lum(c, 0.018 * a + 0.010 * b + 0.022 * m), z + 1.15e-4 * a + 6e-5 * b + 9e-5 * s, r + 0.03 * a
def clay(f, c, z, r): a = f.band(3e-4, 1.4e-3, slope=0.4); b = f.band(3e-3, 0.03); k = f.specks(5e-4, 1.8e-3, 0.004); m = f.band(0.04, 0.3); return lum(c, 0.045 * a + 0.05 * b + 0.05 * m - 0.30 * k), z + 3e-5 * a + 3e-5 * b - 2e-4 * k, r + 0.04 * a + 0.03 * b
def stone(f, c, z, r): return mineral(f, c, z, r, 0.09, 9e-5, 0.06, 0.05, 0.006, 4e-4, 0.03, 0, 0.012)
def polished(f, c, z, r): a = f.band(4e-4, 1.6e-3, slope=0.3); b = f.band(3e-3, 0.02); return lum(c, 0.10 * a + 0.07 * b), z + 3e-5 * a, r + 0.06 * a + 0.05 * b
def oak(f, c, z, r): return wood(f, c, z, r, 0.07, 0.03, 0.06, 2.6e-5, 0.05)
def soft(f, c, z, r): return wood(f, c, z, r, 0.075, 0.004, 0.06, 2.4e-5, 0.05)
def ply(f, c, z, r): a = f.band(0.004, 0.05, 0.10, 1, 1.2); c, z, r = wood(f, c, z, r, 0.055, 0.012, 0.05, 1.8e-5, 0, 0.04); return lum(c, 0.05 * a), z, r
def stained(f, c, z, r): return wood(f, c, z, r, 0.16, 0.012, 0.12, 5e-5, 0.03)

KINDS = dict(steel=steel, checker=steel, rebar=steel, aluminium=drawn, stainless=drawn, galv=galv, castiron=cast, lead=lead, timber=soft, glulam=soft, lvl=soft, clt=soft, spruce_ply=ply, plywood=ply, oak=oak, pole=soft, bamboo=soft, wpc=soft, cladding=stained, osb=strands, chipboard=strands, timber_end=ends, oak_end=ends, endgrain=ends, glulam_end=ends, lvl_end=ends, clt_edge=ends, clt_end=ends, plywood_edge=ends, osb_edge=ends, bamboo_end=ends, mdf_edge=ends,
  concrete=concrete, precast=precast, slabstack=precast, render=render, fibrecement=board, drywall=paper, drywall_core=board, mdf=board, blockwork=blockwork, brick=brick, brickwork=brickwork, brickpack=brick, sandstone=stone, granite=polished, claytile=clay, rooftile=clay, membrane=plastic, foam=board, pvc=plastic, gfrp=plastic, cfrp=plastic, hessian=cloth, wovenpp=cloth, kraft=paper, drum=plastic, ibc=plastic, packend=ends)

def save(name, W, H, z, c, r, ao, metal, size):
    """The colour and the relief at full size; shade, roughness and metal, which change more slowly, at half of it."""
    n = normal(z, W, H); flip = lambda a: Image.fromarray(a[::-1]); c, n = small(c, size), small(n.astype(np.float32), size); n /= np.linalg.norm(n, axis=2, keepdims=True); half = max(64, size // 2) if c.shape[0] > 256 else size; mt = np.full_like(r, metal) if np.isscalar(metal) else metal.astype(np.float32)
    flip(u8(srgb(c))).save(f'{DEST}/{name}_color.webp', quality=80, method=5); flip(u8(n * .5 + .5)).save(f'{DEST}/{name}_normal.webp', quality=70, method=5); flip(u8(np.dstack([small(x.astype(np.float32), half) for x in (ao, r, mt)]))).save(f'{DEST}/{name}_orm.webp', quality=78, method=5)
    p = raking(c, n, small(ao.astype(np.float32), size), small(r.astype(np.float32), size)); k = min(size, 1000); Image.fromarray(u8(np.hstack([srgb(c)[-k:, :k], p[-k:, :k]]))[::-1]).save(f'{SEE}/{name}.jpg', quality=90)
SIZE = dict(wovenpp=2048, hessian=1024, chipboard=2048, sandstone=3072, castiron=2048, gfrp=2048, pole=3072, galv=2048, steel=3072, aluminium=2048, blockwork=3072, membrane=1024, drywall=1024, rooftile=3072)

def blur(a, k): return cv2.GaussianBlur(a, (0, 0), k)
def one(name):
    W, H, dep, metal, occ = MAPS[name]; c = np.load(f'{RAW}/{name}_col.npy').astype(np.float32); d = np.load(f'{RAW}/{name}_dat.npy').astype(np.float32); h, w = c.shape[:2]; mean = c.reshape(-1, 3).mean(0); z = d[..., 0] * dep; r = d[..., 1]; f = Field((h, w), W, H)
    got = KINDS[name](f, c, z, r); c, z, r = got[:3]; m = metal * got[3] if len(got) > 3 else metal; c = np.clip(c * (mean / np.maximum(c.reshape(-1, 3).mean(0), 1e-5)), 0, 1); r = np.clip(r, 0.05, 1)
    px = W / w; s = max(1.0, 0.004 / px); rel = max(dep, 4e-4); ao = np.clip(1 - occ * np.clip(blur(z, s) - z, 0, None) / rel * 1.8, 0.45, 1)      # hollows a few millimetres across see less light
    save(name, W, H, z, c, r, ao, m, min(w, SIZE.get(name, w)))
if __name__ == '__main__':
    names = sys.argv[1:] or list(KINDS); tot = 0
    for n in names:
        if not os.path.exists(f'{RAW}/{n}_dat.npy'): print('not baked', n); continue
        one(n); k = sum(os.path.getsize(f'{DEST}/{n}_{x}.webp') for x in ('color', 'normal', 'orm')); tot += k; print(f'{n:14s} {k // 1024} KB', flush=True)
    print('in all', tot // 1024, 'KB'); p = HERE + '/../../src/components/lab/engine/textures.ts'; t = open(p).read()
    for n in names:
        if os.path.exists(f'{DEST}/{n}_color.webp'): t = re.sub(rf'^(  {n}: \{{ w: [\d.]+, h: [\d.]+, tint: 0x[0-9a-f]+)(?:, max: true, once: true)? \}}', r'\1, max: true, once: true }', t, flags=re.M)
    open(p, 'w').write(t)
