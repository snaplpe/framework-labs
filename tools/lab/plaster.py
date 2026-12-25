"""Render, the way a plasterer leaves it, and the maps that paint is made of.

    python3 plaster.py [render coats]

render: a skim of sand and lime put on by hand: some hundreds of strokes of a steel float, each one a short arc that flattens what lies under it, drags its sand along, leaves a thin
        lip where the blade's edge ran and a crescent where it lifted off. Then the sand itself, the hollows a float jumps over, hairlines where it shrank, and years of rain.
coats:  coat_a  what a tool leaves in wet paint (red: which way the ridges of a brush lean, its strokes running along the map; green and blue: the stipple of a roller or a spray gun), 0.5 m of it
        coat_b  how unevenly it lies and wears (red: slow blotches, green: where it flakes first, blue: how much paint the brush had on it), 1.2 m of it"""
import sys, os
import numpy as np, cv2
from PIL import Image
from enrich import Field, lum, tint, lin, blur, normal, small, u8
from brickworks import write, step, cl, LAB

def strokes(w, h, px, n, r):
    """The surface after n strokes of a float, m. It joins up with itself on all sides."""
    f = Field((h, w), w * px, h * px); z = (0.0005 * f.band(0.03, 0.25) + 0.0004 * f.band(0.008, 0.04)).astype(np.float32); new = np.zeros((h, w), np.float32); edge = f.band(4e-3, 0.03).astype(np.float32); gate = f.band(0.01, 0.07).astype(np.float32); t1 = np.random.default_rng(3).standard_normal(4096).astype(np.float32); t1 = np.convolve(t1, np.hanning(5), 'same').astype(np.float32)
    for i in range(n):
        R = r.uniform(0.22, 0.75); l = r.uniform(0.16, 0.42); b = r.uniform(0.085, 0.15); a0 = r.uniform(0, 2 * np.pi); cx, cy = r.uniform(0, w * px), r.uniform(0, h * px); half = np.hypot(l, b) * 0.62; k = int(half / px) + 2; ix = np.arange(-k, k + 1); X = (ix * px)[None]; Y = (ix * px)[:, None]
        ox, oy = -R * np.sin(a0), R * np.cos(a0); dx, dy = X - ox, Y - oy; rad = np.sqrt(dx * dx + dy * dy); t = (rad - R).astype(np.float32); ang = np.arctan2(dy, dx) - np.arctan2(-oy, -ox); ang = (ang + np.pi) % (2 * np.pi) - np.pi; s = (ang * R).astype(np.float32); jj, ii = (int(cy / px) + ix) % h, (int(cx / px) + ix) % w; at = np.ix_(jj, ii); e = edge[at]; g = gate[at]
        ein = np.minimum(b / 2 - np.abs(t + 0.0016 * e), l / 2 - np.abs(s + 0.004 * e + 0.10 * b * (t / b) ** 2 * 4)); m = np.clip(ein / 0.0035, 0, 1); m = m * m * (3 - 2 * m)
        if m.max() <= 0: continue
        old = z[at]; q = max(3, int(0.05 / px)); lo = cv2.blur(old, (q, q)); drag = t1[np.clip(((t + 0.2) / 0.00085).astype(int), 0, 4095)] * (0.7 + 0.5 * np.sin(s * 25 + i)); flat = lo * 0.80 + old * 0.20 + r.normal(0, 0.00035) + r.normal(0, 0.014) * t + r.normal(0, 0.004) * s + 0.000034 * drag
        skip = np.clip(g * 0.9 - 0.75 + 0.5 * e, 0, 1) * 0.85                                   # the hollows the blade rides over
        press = m * (1 - skip) * r.uniform(0.7, 1.0); y = old * (1 - press) + flat * press; lip = np.exp(-((ein - 0.0002) / 0.0022) ** 2) * np.clip(0.55 + 0.6 * g + 0.3 * e, 0, 1.4); side = np.where(t > 0, r.uniform(0.2, 1), r.uniform(0.0, 0.7)); y = y + 0.00105 * lip * side; z[at] = y; new[at] = new[at] * (1 - press) + press
    return z - blur(z, 0.35 / px), new

def do_render():
    W, H = 1.2, 2.4; w, h = 3072, 6144; px = W / w; r = np.random.default_rng(12); z2, burn = strokes(w // 2, h // 2, 2 * px, 620, r); print('strokes', float(z2.std()), flush=True); up = lambda a: cv2.resize(a, (w, h), interpolation=cv2.INTER_CUBIC); f = Field((h, w), W, H); f.n = 4000
    z = up(z2); burn = up(burn); hol = cl((blur(z, 12) - z) / 0.0005, -1, 1)
    a = f.band(5e-4, 1.5e-3, slope=0.25); z += (0.000062 + 0.00005 * cl(hol + 0.4)) * a; b = f.band(1.3e-3, 4e-3, slope=0.4); z += 0.00006 * b; col = 0.030 * a + 0.016 * b
    p = f.specks(9e-4, 3.2e-3, 0.010, soft=0.5); z -= 0.00055 * p; col -= 0.30 * p; g = f.specks(8e-4, 2.0e-3, 0.018, soft=0.5) * cl(hol + 0.6); z += 0.00030 * g; del a, b
    drg = f.specks(1.0e-3, 2.4e-3, 0.006, 6, 1, 0.5); z -= 0.00035 * drg; col -= 0.12 * drg; crz = f.lines(0.16, 0.8, 0.02); col -= 0.16 * crz; z -= 0.00015 * crz; del p, g, drg, crz
    m = f.band(0.03, 0.25); c2 = f.band(0.25, 1.1); rain = f.band(0.008, 0.07, 1, 14, 0.8); c = np.ones((h, w, 3), np.float32) * lin(0xeeebe2).astype(np.float32); c = lum(c, col + 0.022 * m + 0.022 * c2 - 0.075 * cl(hol) + 0.018 * cl(-hol) - 0.030 * step(0.3, 2.2, rain)); del col
    c = tint(c, lin(0xcfc8b8), 0.12 * step(0.4, 2.4, 0.8 * m + 0.6 * rain) + 0.22 * cl(hol) * step(-0.4, 1.6, c2)); rough = 0.93 - 0.10 * burn * cl(-hol + 0.2) + 0.02 * m; T = lambda q: np.swapaxes(q, 0, 1); write('render', H, W, T(cl(c, 0.01, 1)), T(z), T(cl(rough, 0.5, 1)), 6144, 2048, q=(82, 76, 80))

def do_coats():
    w = 1024; f = Field((w, w), 0.5, 0.5); f.n = 5000; hgt = 0.8 * f.band(9e-4, 3.6e-3, 0.014, 1, 0.5) + 0.7 * f.band(2.6e-3, 0.010, 0.03, 1, 0.8) + 0.25 * f.band(1.2e-3, 5e-3, 0.2, 1, 0.6); st = f.band(1.7e-3, 5.5e-3, slope=0.2) + 0.5 * f.band(4e-3, 0.02, slope=0.8)
    sl = lambda a, ax: (np.roll(a, -1, ax) - np.roll(a, 1, ax)); enc = lambda a: cl(a / (3.2 * a.std()) * .5 + .5); im = np.dstack([enc(-sl(hgt, 0)), enc(-sl(st, 1)), enc(-sl(st, 0))]); Image.fromarray(u8(im)[::-1]).save(f'{LAB}/coat_a.webp', quality=86, method=5)
    f = Field((w, w), 1.2, 1.2); f.n = 5100; e3 = lambda a: cl(a / (2.8 * a.std()) * .5 + .5); im = np.dstack([e3(f.band(0.045, 0.6, slope=1.0)), e3(f.band(3.2e-3, 0.09, slope=0.75)), e3(f.band(2.4e-3, 0.03, 0.035, 1, 0.5))]); Image.fromarray(u8(im)[::-1]).save(f'{LAB}/coat_b.webp', quality=86, method=5)
    for n in 'ab': print(f'coat_{n}', os.path.getsize(f'{LAB}/coat_{n}.webp') // 1024, 'KB')
if __name__ == '__main__':
    for n in sys.argv[1:] or ['render', 'coats']: globals()['do_' + n]()
