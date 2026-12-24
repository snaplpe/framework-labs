"""Turn what forge makes into the files the site loads.

  python3 pack.py RAW DEST SIZE [name ...]      SIZE: how many points wide the finished maps are

<name>_color.webp (sRGB), <name>_normal.webp, <name>_orm.webp (red: shade in the hollows, green: roughness, blue: metal), and RAW/<name>_sheet.jpg to look at.
"""
import os, sys, json
import numpy as np, cv2
from PIL import Image

def srgb(x):
    x = np.clip(x, 0, 1); return np.where(x <= .0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - .055)
def u8(x): return (np.clip(x, 0, 1) * 255 + .5).astype(np.uint8)
def load(p):
    a = np.fromfile(p, np.float32); w, h, W, H = int(a[0]), int(a[1]), a[2], a[3]; n = w * h; a = a[4:]
    return W, H, a[:n].reshape(h, w), a[n:4 * n].reshape(h, w, 3), a[4 * n:5 * n].reshape(h, w), a[5 * n:6 * n].reshape(h, w)
def small(a, w): h = max(4, int(round(a.shape[0] * w / a.shape[1]))); return a if a.shape[1] == w else cv2.resize(a, (w, h), interpolation=cv2.INTER_AREA)
def normal(z, W, H, k=1.):
    gx = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) * k * z.shape[1] / (2 * W); gy = (np.roll(z, -1, 0) - np.roll(z, 1, 0)) * k * z.shape[0] / (2 * H)      # rows run up the wall
    n = np.dstack([-gx, -gy, np.ones_like(z)]); return n / np.linalg.norm(n, axis=2, keepdims=True)
def raking(col, n, ao, r):
    l = np.array([-.62, .45, .64]); l = l / np.linalg.norm(l); d = np.clip((n * l).sum(2), 0, 1); hv = l + np.array([0, 0, 1.]); hv /= np.linalg.norm(hv); s = np.clip((n * hv).sum(2), 0, 1) ** (2 / np.maximum(r, .08) ** 2) * (.25 * (1 - r)); return srgb(col * (1.25 * d + .30 * ao)[..., None] + s[..., None])
def write(name, dest, W, H, z, c, r, ao, metal, size, sheet, crop=None, q=86):
    n = normal(z, W, H); n = small(n.astype(np.float32), size); n /= np.linalg.norm(n, axis=2, keepdims=True); c, r, ao = small(c, size), small(r, size), small(ao, size); mt = metal if np.isscalar(metal) else small(metal, size)
    f = lambda a: Image.fromarray(a[::-1])                     # pictures are stored top row first, maps count from the bottom
    os.makedirs(dest, exist_ok=True); f(u8(srgb(c))).save(f'{dest}/{name}_color.webp', quality=q, method=5); f(u8(n * .5 + .5)).save(f'{dest}/{name}_normal.webp', quality=q - 6, method=6); f(u8(np.dstack([ao, r, np.zeros_like(r) + mt]))).save(f'{dest}/{name}_orm.webp', quality=q - 4, method=5)
    if sheet: p = raking(c, n, ao, r); k = min(size, 1000); Image.fromarray(u8(np.hstack([srgb(c)[-k:, :k], p[-k:, :k]]))[::-1]).save(sheet, quality=90)
    a = srgb(c.reshape(-1, 3).mean(0)); return '0x%02x%02x%02x' % tuple(int(round(x * 255)) for x in a)
if __name__ == '__main__':
    raw, dest, size = sys.argv[1], sys.argv[2], int(sys.argv[3]); names = sys.argv[4:] or [f[:-4] for f in sorted(os.listdir(raw)) if f.endswith('.f32')]
    for n in names:
        W, H, z, c, r, ao = load(f'{raw}/{n}.f32'); t = write(n, dest, W, H, z, c, r, ao, 0., size, f'{raw}/{n}_sheet.jpg'); print(f"  {n}: {{ w: {W:g}, h: {H:g}, tint: {t} }},")
