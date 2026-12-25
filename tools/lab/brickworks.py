"""Bricks, blocks and mortar, one by one.

Every brick is made as a brick is made: thrown into a sanded mould or dragged through a die, so its face is creased, gritty and a little out of true; stacked in a kiln, so part of it is
flashed dark where the fire got at it and pale where its neighbour lay against it; then handled, so its arrises are rubbed and here and there a corner is gone and shows fresh clay.
No two on a map are the same. Mortar is sand: struck hollow between the bricks, open in places, and smeared over an edge now and then.

    python3 brickworks.py [name ...]        bricks (an atlas of single faces, for things built of modelled bricks), brickwork, brick, blockwork, mortar
                                            -> public/textures/lab/max/<name>_*.webp and the light ones in public/textures/lab; pictures in tools/lab/out/max; bricks also as numbers for the model maker
"""
import os, re, sys
import numpy as np, cv2
from enrich import Field, lum, tint, lin, blur, normal, small, srgb, u8, raking, HERE
from PIL import Image
LAB = HERE + '/../../public/textures/lab'; SEE = HERE + '/out/max'; cl = lambda x, a=0., b=1.: np.clip(x, a, b)
def step(a, b, x): t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t)
hexs = lambda *a: np.array([lin(h) for h in a], np.float32)

# what comes out of the kiln, and how much of each
RED = (hexs(0x9f5440, 0xa95e43, 0x92493a, 0x864337, 0xb06a4c, 0x773d35, 0x9b5e4c, 0x6a3b37, 0xa35a48, 0xb67a58, 0x5b3d3c), np.array([18, 14, 15, 12, 8, 8, 8, 5, 8, 3, 3], float))
GREY = (hexs(0x9b9a94, 0xa6a49c, 0x918f89, 0x9e9b91, 0x8b8a86), np.array([4, 3, 3, 3, 2], float))

def places(rects, W, H, w, h):
    """For every point: which face it is on, and where on it, in metres; faces are given as x, y, length, height."""
    idx = np.full((h, w), -1, np.int16); u = np.zeros((h, w), np.float32); v = np.zeros((h, w), np.float32); px, py = W / w, H / h
    for i, (x, y, l, t) in ((i, (q[0] - o, *q[1:])) for i, q in enumerate(rects) for o in ((0, W) if q[0] + q[2] > W + 1e-6 else (0,))):        # (one that runs off the side comes in again on the other)
        m = 0.004; a, b = max(0, int((x - m) / px)), min(w, int((x + l + m) / px) + 1); c, d = max(0, int((y - m) / py)), min(h, int((y + t + m) / py) + 1)
        if a >= b or c >= d: continue
        idx[c:d, a:b] = i; u[c:d, a:b] = ((np.arange(a, b) + .5) * px - x)[None]; v[c:d, a:b] = ((np.arange(c, d) + .5) * py - y)[:, None]
    return idx, u, v

def faces(rects, W, H, w, h, seed=1, clay=RED, block=False, worn=1.0):
    """The faces themselves: how far inside its edge each point is, its height, colour and roughness."""
    r = np.random.default_rng(seed); n = len(rects); f = Field((h, w), W, H); f.n = seed * 100; idx, u, v = places(rects, W, H, w, h); on = idx >= 0; I = np.where(on, idx, 0)
    L = np.array([q[2] for q in rects], np.float32); T = np.array([q[3] for q in rects], np.float32); pick = lambda a: np.asarray(a, np.float32)[I]; big = 1.7 if block else 1.0
    e = np.minimum(np.minimum(u, pick(L) - u), np.minimum(v, pick(T) - v)); cor = np.minimum(np.minimum(u, pick(L) - u) + np.minimum(v, pick(T) - v), 9)
    e = e + 0.00065 * big * f.band(4e-3, 0.03) + 0.00013 * big * f.band(1.2e-3, 4e-3); e = np.where(on, e, -0.004)
    R = pick(r.uniform(0.0022, 0.0048, n) * big) * (1 + 0.25 * f.band(0.01, 0.08)); q = cl(e / R); z = -R * 0.8 * (1 - np.sqrt(cl(1 - (1 - q) ** 2)))                    # arrises
    # out of true: each a little proud or shy, tilted, hollow
    z += pick(r.normal(0, 0.0007, n)) + pick(r.normal(0, 0.006, n)) * (u - pick(L) / 2) * 0.6 + pick(r.normal(0, 0.010, n)) * (v - pick(T) / 2) + 0.00038 * f.band(0.02, 0.10, 0.6, 1)
    kind = r.random(n); sandy = pick((kind < 0.62) * 1.0); drag = pick((kind >= 0.62) * (kind < 0.86) * 1.0); burnt = pick((kind >= 0.86) * 1.0)                         # sand-faced, wire-cut, overfired
    if block: sandy, drag, burnt = sandy * 0, drag * 0, burnt * 0
    a = f.band(4e-4, 1.5e-3, slope=0.3); b = f.band(1.5e-3, 7e-3, slope=0.6); d = f.band(6e-4, 4e-3, 0.10, 1, 0.8)
    grain, gd = f.cells(0.00075 if not block else 0.0016); grain = blur(grain, 0.7) - 0.5; coarse = blur(f.cells(0.0017)[0], 1.0) - 0.5          # sand
    fresh = np.zeros((h, w), np.float32)                                         # broken places, down to clean clay
    def chip(i, cx, cy, rx, ry, dep, ang, back=0):
        if not back and rects[i][0] + rects[i][2] > W + 1e-6: chip(i, cx, cy, rx, ry, dep, ang, W)
        x0, y0 = rects[i][0] + cx - back, rects[i][1] + cy; R1 = max(rx, ry) * 1.35; a0, a1 = max(0, int((x0 - R1) / W * w)), min(w, int((x0 + R1) / W * w) + 2); b0, b1 = max(0, int((y0 - R1) / H * h)), min(h, int((y0 + R1) / H * h) + 2)
        if a0 >= a1 or b0 >= b1: return
        X = (np.arange(a0, a1) + .5) * W / w - x0; Y = (np.arange(b0, b1) + .5) * H / h - y0; ca, sa = np.cos(ang), np.sin(ang); P = (X[None] * ca + Y[:, None] * sa) / rx; Q_ = (-X[None] * sa + Y[:, None] * ca) / ry; s = slice(b0, b1), slice(a0, a1)
        rho = np.sqrt(P * P + Q_ * Q_) * (1 + 0.16 * b[s] + 0.10 * a[s]); own = idx[s] == i; k = own & (rho < 1); fl = -dep * (1 - rho ** 1.7) * (1 + 0.12 * b[s]); zz = z[s]; deeper = k & (fl < zz); zz[deeper] = fl[deeper]; z[s] = zz; g = fresh[s]; g[deeper] = np.maximum(g[deeper], step(0, 0.18, 1 - rho[deeper])); fresh[s] = g
    for i, (x, y, l, t) in enumerate(rects):
        for _ in range(r.poisson(5.5 * worn * (l + t) / 0.28 * (0.55 if block else 1))):
            s = r.random() * 2 * (l + t); c = (s, 0) if s < l else (l, s - l) if s < l + t else (s - l - t, t) if s < 2 * l + t else (0, s - 2 * l - t); horiz = s < l or l + t < s < 2 * l + t; R0 = r.lognormal(np.log(0.0036), 0.55) * big; chip(i, c[0], c[1], *((R0 * r.uniform(1, 2.6), R0) if horiz else (R0, R0 * r.uniform(1, 2.0))), min(0.0055 * big, R0 * r.uniform(0.35, 0.8)), r.normal(0, 0.15))
        for c in ((0, 0), (l, 0), (l, t), (0, t)):
            if r.random() < 0.13 * worn: R0 = r.uniform(0.006, 0.016) * big; chip(i, *c, R0 * r.uniform(1, 1.5), R0, R0 * r.uniform(0.3, 0.55), r.uniform(-0.7, 0.7))
    whole = 1 - fresh
    if block:                                                                    # dense concrete: stones and the holes between them
        p1 = f.specks(1.6e-3, 6e-3, 0.085, soft=0.7); p2 = f.specks(6e-4, 2.2e-3, 0.05, soft=0.5); st, sd = f.cells(0.0042); st = blur(st, 0.7); z += 0.00032 * b + 0.00012 * a - 0.0019 * p1 * whole - 0.0008 * p2; cr = np.zeros_like(z); pits = cl(p1 + 0.6 * p2)
    else:
        cr = cl(f.lines(0.06, 3.2, 0.13, 0.45, 1) + 0.55 * f.lines(0.03, 2.4, 0.05, 0.4, 1)) * sandy * pick((np.random.default_rng(seed + 5).random(n) < 0.42) * 1.0); lip = blur(cr, 5) - 0.35 * blur(cr, 14)                               # folds in the clay, with a lip along them
        pits = cl(f.specks(9e-4, 3.4e-3, 0.010, soft=0.5) + burnt * f.specks(2e-3, 8e-3, 0.035, soft=0.6) + drag * f.specks(7e-4, 3e-3, 0.02, 0.3, 1, 0.5)); hair = f.lines(0.09, 1.2, 0.02) * pick(r.random(n) < 0.22)
        z += (0.00010 + 0.00026 * sandy + 0.00010 * burnt) * grain + (0.00006 + 0.00018 * sandy) * coarse + (0.00006 + 0.00005 * sandy) * b + 0.00002 * a + (0.00002 + 0.00015 * drag) * d - 0.00105 * cr * whole + 0.00050 * lip * whole - 0.0008 * pits - 0.0009 * hair * whole
    # ---- colour
    pal, wt = clay; base = pal[r.choice(len(pal), n, p=wt / wt.sum())] * r.uniform(0.86, 1.12, (n, 1)) * (1 + r.normal(0, 0.006 if block else 0.03, (n, 3))); c = base.astype(np.float32)[I]; m1 = f.band(0.006, 0.05); m2 = f.band(0.03, 0.22)
    if block:
        c = lum(c, 0.10 * a + 0.05 * b + 0.05 * m1 + 0.05 * m2 + 0.30 * (st - 0.5) * whole); c = tint(c, lin(0x6f665a), 0.55 * step(0.90, 0.97, st)); c = tint(c, lin(0xc9c3b4), 0.5 * step(0.07, 0.02, st)); c = lum(c, -0.55 * p1 - 0.35 * p2); rough = 0.93 + 0.02 * a; F = np.zeros_like(z)
    else:
        end = (u / np.maximum(pick(L), 1e-3) - 0.5) * pick(r.normal(0, 1.5, n)); F = step(0.35, 1.5, 0.75 * m2 + 0.35 * m1 + end + pick(r.normal(-0.55, 0.75, n))) * pick(r.uniform(0.25, 0.85, n)) * whole; F = cl(F + 0.55 * burnt * whole)                                  # flashed by the fire
        c = lum(c, (0.16 + 0.12 * sandy) * grain + 0.14 * coarse + 0.045 * b + 0.030 * d * (1 + drag) + 0.055 * m1 + 0.05 * m2); c = tint(c, lin(0x4c3a3b), 0.72 * F); P = step(0.6, 3.0, f.band(0.012, 0.10) + 0.45 * f.band(2e-3, 9e-3)) * whole * (1 - F); c = tint(c, lin(0xc09070), 0.30 * P)
        grit = f.specks(4e-4, 1.3e-3, 0.05, soft=0.5) * sandy * whole; c = tint(c, lin(0xd8b48e), 0.32 * grit); iron = f.specks(4e-4, 1.7e-3, 0.007, soft=0.35); c = lum(c, -0.72 * iron); lime = f.specks(4e-4, 1.6e-3, 0.0013, soft=0.35); c = tint(c, lin(0xded2bd), 0.8 * lime)
        c = lum(c, -0.42 * cr * whole - 0.50 * pits - 0.45 * hair); edge = step(0.0, 0.35, q) * step(1.05, 0.55, q); c = tint(c, lin(0xc27a55), (0.13 + 0.06 * b) * cl(edge) * (1 - 0.5 * F) * whole); c = tint(c, lin(0xb0684b), 0.50 * fresh)
        salt = pick((r.random(n) < 0.14) * r.uniform(0.2, 0.7, n)) * np.exp(-np.maximum(e, 0) / 0.013) * cl(0.35 + 0.6 * f.band(5e-3, 0.05) + 0.35 * f.band(1e-3, 6e-3)); c = tint(c, lin(0xc4b7a6), 0.42 * cl(salt)); rough = 0.92 + 0.025 * a - 0.20 * F - 0.12 * burnt + 0.04 * grit
    return dict(on=e > 0, e=e, z=z, c=cl(c, 0.002, 1), r=cl(rough, 0.45, 1), f=f, idx=idx, fresh=fresh)

def mortar(f, tone=0xb9b0a2, a=None):
    """Sand and lime: grains of all sorts, a few of them gone."""
    g, d = f.cells(0.00085); g = blur(g, 0.6); s = f.band(5e-4, 2.0e-3, slope=0.2); b = f.band(3e-3, 0.02); m = f.band(0.03, 0.25); hole = f.specks(8e-4, 3.0e-3, 0.018, soft=0.5); c = np.ones(s.shape + (3,), np.float32) * lin(tone).astype(np.float32)
    c = lum(c, 0.34 * (g - 0.5) + 0.05 * s + 0.05 * b + 0.07 * m); c = tint(c, lin(0x6d5a48), 0.6 * step(0.93, 0.98, g)); c = tint(c, lin(0xe6dfd2), 0.7 * step(0.06, 0.02, g)); c = tint(c, lin(0xb58a5e), 0.45 * step(0.80, 0.84, g) * step(0.89, 0.85, g)); c = lum(c, -0.5 * hole)
    return c, 0.00016 * s + 0.00020 * (g - 0.5) + 0.00030 * b - 0.0011 * hole, 0.95 + 0.02 * s
def together(B, deep=0.0042, tone=0xb9b0a2, smear=1.0):
    """Bricks bedded in mortar: struck hollow, a little higher where it was pressed out against them, dragged over an edge here and there."""
    f, e, z = B['f'], B['e'], B['z']; c, mz, mr = mortar(f, tone); away = cl(-blur(np.minimum(e, 0.0), 2) / 0.004); mz = mz - deep * (0.62 + 0.38 * away) + 0.0007 * f.band(0.01, 0.12); z = np.maximum(z, -0.0125); on = step(-0.0002, 0.0002, e) * (z > mz - 0.0002)
    sm = step(1.75, 2.6, f.band(6e-3, 0.06) + 0.3 * f.band(1.5e-3, 6e-3)) * np.exp(-np.maximum(e, 0) / 0.0065) * smear; k = on[..., None]; z1 = np.where(on > 0.5, z, mz); s2 = cl(1.2 * sm) * on; z1 = z1 + 0.0003 * s2; C = B['c'] * k + c * (1 - k); C = tint(C, lin(tone) * 1.02, 0.72 * s2); dirt = cl(blur(on.astype(np.float32), 4) - on) * 0.5; C = lum(C, -0.30 * dirt * (1 - on)); return C, z1, B['r'] * on + mr * (1 - on)

def shade(z, px, k=(0.0012, 0.004, 0.011)):
    """How much of the sky a hollow sees."""
    o = np.ones_like(z)
    for s in k: o *= 1 - 0.42 * cl((blur(z, max(0.8, s / px)) - z) / (0.9 * s))
    return cl(o, 0.30, 1)
def write(name, W, H, c, z, r, size, light, q=(82, 74, 80), once=False, cut=0.6):
    """All the maps, at full size for Max and small for Low, and the line in the table."""
    px = W / z.shape[1]; ao = shade(z, px); n = normal(z, W, H); fl = lambda a: Image.fromarray(a[::-1]); tot = 0
    for dest, s, half, qq in ((LAB + '/max', size, size // 2, q), (LAB, light, light // 2, (84, 80, 80))):
        cc = small(c.astype(np.float32), s); nn = small(n.astype(np.float32), s); nn /= np.linalg.norm(nn, axis=2, keepdims=True); sh = small(ao.astype(np.float32), s)
        cc = cc * (0.55 + 0.45 * sh)[..., None]                                 # (the smallest hollows are dark whatever light there is)
        fl(u8(srgb(cc))).save(f'{dest}/{name}_color.webp', quality=qq[0], method=5); fl(u8(nn * .5 + .5)).save(f'{dest}/{name}_normal.webp', quality=qq[1], method=5); fl(u8(np.dstack([small(x.astype(np.float32), half) for x in (ao, r, np.zeros_like(r))]))).save(f'{dest}/{name}_orm.webp', quality=qq[2], method=5)
        tot += sum(os.path.getsize(f'{dest}/{name}_{k}.webp') for k in ('color', 'normal', 'orm'))
        if s == size: p = raking(cc, nn, sh, small(r.astype(np.float32), s)); k = min(s, cc.shape[0], 1100); Image.fromarray(u8(np.hstack([srgb(cc)[-k:, :k], p[-k:, :k]]))[::-1]).save(f'{SEE}/{name}.jpg', quality=92)
    a = srgb(c.reshape(-1, 3).mean(0)); t = '0x%02x%02x%02x' % tuple(int(round(x * 255)) for x in a); line = f"  {name}: {{ w: {W:g}, h: {H:g}, tint: {t}, max: true{', once: true' if once else ''} }},"; p = HERE + '/../../src/components/lab/engine/textures.ts'; s = open(p).read(); s, k = re.subn(rf'^  {name}: \{{.*$', line, s, flags=re.M)
    if not k: s = s.replace('\n  brickwork:', f'\n{line}\n  brickwork:', 1)
    open(p, 'w').write(s); print(f'{name:12s} {tot // 1024} KB  {line.strip()}', flush=True)

# ---------- the maps
ATLAS = 0.9
def atlas():
    """Single faces: seven rows of four long sides, two of eight ends, two of four beds, each in the middle of its own field."""
    R = [(i * 0.225 + 0.005, j * 0.075 + 0.005, 0.215, 0.065) for j in range(7) for i in range(4)] + [(i * 0.1125 + 0.005, 0.525 + j * 0.075 + 0.005, 0.1025, 0.065) for j in range(2) for i in range(8)] + [(i * 0.225 + 0.005, 0.675 + j * 0.1125 + 0.005, 0.215, 0.1025) for j in range(2) for i in range(4)]; return R
def fill(B, px):
    """Past the edge of each face the colour runs on, so that a rounded arris never picks up anything else."""
    on = (B['e'] > 0.0006).astype(np.float32); c = B['c']; z = np.where(on > 0, B['z'], 0); s = max(2, 0.0022 / px); a, b = blur(on, s) + 1e-4, blur(c * on[..., None], s); c = np.where(on[..., None] > 0, c, b / a[..., None]); z = np.where(on > 0, z, blur(z * on, s) / a); return c, z, np.where(on > 0, B['r'], 0.93)
def strips(R, W, H, w, h, cuts, seed, done, **k):
    """Made in lengths, a few courses at a time (cut along the middle of a joint), and put one on top of the other."""
    at = [0] + list(cuts) + [H]; px = H / h; m = int(round(0.0045 / px)); full = None
    for i, (a, b) in enumerate(zip(at, at[1:])):
        A, Z = int(round(a / px)) - (m if i else 0), int(round(b / px)) + (m if i < len(cuts) else 0); a0 = A * px; Q = [(x, y - a0, l, t) for x, y, l, t in R if a - 1e-6 <= y and y + t <= b + 1e-6]; B = faces(Q, W, (Z - A) * px, w, Z - A, seed + 7 * i, **k); o = [np.asarray(x, np.float32) for x in done(B)]; del B
        if full is None: full = [np.zeros((h,) + x.shape[1:], np.float32) for x in o]
        for f, x in zip(full, o):
            if i: g = np.linspace(0, 1, 2 * m, dtype=np.float32).reshape((-1,) + (1,) * (x.ndim - 1)); x[:2 * m] = x[:2 * m] * g + f[A:A + 2 * m] * (1 - g)          # (one runs into the other inside the joint)
            f[A:Z] = x
        del o; print('.', end='', flush=True)
    return full
def do_bricks():
    w = 3000; c, z, r, zz = strips(atlas(), ATLAS, ATLAS, w, w, (0.3, 0.6), 3, lambda B: (*fill(B, ATLAS / w), B['z'])); np.savez_compressed(HERE + '/kit/bricks.npz', z=small(zz, 1024).astype(np.float16)); del zz; write('bricks', ATLAS, ATLAS, c, z, r, w, 1024)
def do_brickwork():
    W, H = 1.2, 2.4; w, h = 3072, 6144; pl = 0.24; ph = 0.075; R = [(i * pl + (0.5 * pl if j % 2 else 0) + 0.005, j * ph + 0.005, pl - 0.010, ph - 0.010) for j in range(32) for i in range(5)]; c, z, r = strips(R, W, H, w, h, [0.3 * i for i in range(1, 8)], 11, together); T = lambda a: np.swapaxes(a, 0, 1); write('brickwork', H, W, T(c), T(z), T(r), 6144, 2048)      # (x runs up the wall)
def do_brick():
    R = [(0.0005, 0.0005, 0.429, 0.214)]; w = 2048; B = faces(R, 0.43, 0.215, w, w // 2, 23, worn=0.0); c = B['c']; write('brick', 0.43, 0.215, c, np.where(B['e'] > 0.004, B['z'], 0), B['r'], w, 768, once=True)
def do_blockwork():
    W, H = 0.9, 1.8; w, h = 2048, 4096; pl, ph = 0.45, 0.225; R = [(i * pl + (0.5 * pl if j % 2 else 0) + 0.005, j * ph + 0.005, pl - 0.010, ph - 0.010) for j in range(8) for i in range(2)]; c, z, r = strips(R, W, H, w, h, [0.45, 0.9, 1.35], 31, lambda B: together(B, 0.005, 0xa9a59b, 0.8), clay=GREY, block=True, worn=0.8); T = lambda a: np.swapaxes(a, 0, 1); write('blockwork', H, W, T(c), T(z), T(r), 4096, 1280)
def do_mortar(): w = 1536; f = Field((w, w), 0.4, 0.4); f.n = 700; c, z, r = mortar(f); write('mortar', 0.4, 0.4, c, z, r, w, 512)
def do_grit():
    """What the big maps are too coarse to show: sand (0.25 m of it) and wood fibre (0.25 m), laid over them close to. Red and green: which way it leans; blue: lighter or darker."""
    for name, wood in (('grit', False), ('fibre', True)):
        w, W = 1024, 0.25; f = Field((w, w), W, W); f.n = 900 + wood
        if wood: a = f.band(3e-4, 1.3e-3, 0.02, 1, 0.5); b = f.band(9e-4, 5e-3, 0.03, 1, 0.8); p = f.specks(2.5e-4, 6e-4, 0.03, 0.05, 1); z = 0.6 * a + 0.5 * b - 1.2 * p; c = 0.5 * a + 0.35 * b - 1.6 * p + 0.25 * f.band(3e-4, 9e-4, 0.3, 1, 0.3)
        else: a = f.band(3.5e-4, 1.0e-3, slope=0.15); b = f.band(8e-4, 2.4e-3, slope=0.2); m = f.band(2e-3, 7e-3); p = f.specks(4e-4, 1.3e-3, 0.02, soft=0.5); z = 0.75 * a + 0.8 * b + 0.3 * m - 1.4 * p; c = 0.55 * f.band(3.5e-4, 1.1e-3, slope=0.15) + 0.35 * b + 0.25 * m - 1.3 * p
        n = normal(z * 1.35e-4, W, W); s = 0.55; im = np.dstack([n[..., 0] / s * .5 + .5, n[..., 1] / s * .5 + .5, cl(c / 7 + .5)]); Image.fromarray(u8(im)[::-1]).save(f'{LAB}/max/detail_{name}.webp', quality=84, method=5); print(name, os.path.getsize(f'{LAB}/max/detail_{name}.webp') // 1024, 'KB', 'slopes', float(np.abs(n[..., 0]).mean()))
if __name__ == '__main__':
    for n in sys.argv[1:] or ['bricks', 'brickwork', 'brick', 'blockwork', 'mortar']: globals()['do_' + n]()
