"""Cuts the lab's sounds out of free recordings: loops that join up without a seam, and two strips of short ones (things breaking, footsteps) with a list of where each begins.
   python3 make.py <folder with the recordings of github.com/rafaelmardojai/blanket: data/resources/sounds> <folder with Kenney's impact sounds>
Writes public/sounds/*.mp3 and src/components/lab/engine/sounds.ts. Who recorded what is in HelpPanel.tsx."""
import json, os, subprocess, sys
import numpy as np
SR = 44100; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../..')); OUT = os.path.join(ROOT, 'public/sounds'); AMB, IMP = sys.argv[1:3]

def load(p, ch=1, speed=1.0):
    """speed: 0.5 plays it at half speed, an octave lower"""
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-f', 'f32le', '-ac', str(ch), '-ar', str(int(round(SR / speed))), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, ch).astype(np.float64)
def band(x, lo, hi, soft=0.25):
    """a gentle filter: everything from lo to hi, Hz"""
    n = len(x); F = np.fft.rfft(x, axis=0); f = np.fft.rfftfreq(n, 1 / SR); g = np.ones_like(f)
    if lo: g *= 1 / (1 + np.exp(-(np.log2(np.maximum(f, 1e-3) / lo)) / soft * 1.5))
    if hi: g *= 1 / (1 + np.exp((np.log2(np.maximum(f, 1e-3) / hi)) / soft * 1.5))
    return np.fft.irfft(F * g[:, None], n, axis=0)
def write(x, name, kbps):
    peak = np.abs(x).max(); x = x * min(1, 0.97 / peak); p = os.path.join(OUT, name + '.mp3')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'f32le', '-ac', str(x.shape[1]), '-ar', str(SR), '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', p], input=x.astype(np.float32).tobytes(), check=True); return os.path.getsize(p)
def calm(x, most=4.5):
    """a drop that lands next to the microphone is a crack in the speakers: nothing that short may be so many times louder than what is round it"""
    from scipy.ndimage import maximum_filter1d, minimum_filter1d, uniform_filter1d
    m = np.abs(x).max(axis=1); fast = maximum_filter1d(m, int(0.003 * SR)); slow = np.sqrt(uniform_filter1d(m ** 2, int(0.12 * SR))) + 1e-5; g = np.minimum(1, most * slow / np.maximum(fast, 1e-6)); g = uniform_filter1d(minimum_filter1d(g, int(0.003 * SR)), int(0.002 * SR)); return x * g[:, None]
MARGIN = 0.12
def loop(x, start, secs, fade, db, name, kbps):
    s, n, k = int(start * SR), int(secs * SR), int(fade * SR); seg = x[s:s + n + k]; assert len(seg) == n + k, (name, len(seg), n + k)
    t = np.linspace(0, 1, k, endpoint=False)[:, None]; y = seg[:n].copy(); y[:k] = y[:k] * np.sqrt(t) + seg[n:n + k] * np.sqrt(1 - t)
    y *= 10 ** (db / 20) / np.sqrt((y ** 2).mean()); y = np.tanh(y * 1.02) / 1.02; m = int(MARGIN * SR); size = write(np.concatenate([y[-m:], y, y[:m]]), name, kbps); print(f'{name:9s} {secs:5.1f} s  {size / 1024:4.0f} KB'); return [MARGIN, secs]
A = lambda n: os.path.join(AMB, n + '.ogg')
loops = {}
loops['wind'] = loop(band(load(A('wind'), 2), 35, None), 0.1, 12.4, 2.2, -20, 'wind', 80)
loops['rain'] = loop(band(load(A('rain'), 2), 90, None), 4, 13, 1.2, -23, 'rain', 96)
loops['fire'] = loop(band(load(A('fireplace')), 60, None), 1, 21, 1.5, -25, 'fire', 72)
loops['surf'] = loop(calm(band(load(A('waves'), 2), 40, None), 2.3), 26, 38, 3.5, -22, 'surf', 80)
loops['stream'] = loop(band(load(A('stream')), 80, None), 40, 14, 1.2, -23, 'stream', 72)
loops['birds'] = loop(band(load(A('birds')), 350, None), 10, 44, 2.5, -27, 'birds', 64)
loops['night'] = loop(band(load(A('summer-night')), 300, None), 2, 20, 1.5, -27, 'night', 56)
loops['rumble'] = loop(band(load(A('storm'), 1, 0.42), 24, 170), 8, 18, 4, -17, 'rumble', 56)
loops['diesel'] = loop(band(load(A('boat')), 40, 700), 8, 16, 2.5, -20, 'diesel', 48)

def strip(items, name, kbps, gap=0.09):
    """items: [(group, samples)]"""
    out, at, t = [], {}, 0.02; out.append(np.zeros(int(0.02 * SR)))
    for g, x in items: at.setdefault(g, []).append([round(t, 4), round(len(x) / SR, 4)]); out += [x, np.zeros(int(gap * SR))]; t += (len(x) + int(gap * SR)) / SR
    size = write(np.concatenate(out)[:, None], name, kbps); print(f'{name:9s} {t:5.1f} s  {size / 1024:4.0f} KB, {len(items)} sounds'); return at
def trim(x, most):
    x = x[:, 0]; e = np.abs(x); lim = max(e.max() * 0.004, 2e-4); on = np.nonzero(e > lim)[0]; a, b = max(0, on[0] - int(0.002 * SR)), min(len(x), on[-1] + int(0.02 * SR), on[0] + int(most * SR)); y = x[a:b].copy(); k = min(len(y) // 3, int(0.05 * SR)); y[-k:] *= np.linspace(1, 0, k) ** 1.5; return y
def group(pattern, most=1.1, peak=0.85):
    xs = [trim(load(os.path.join(IMP, f'{pattern}_{i:03d}.ogg')), most) for i in range(5)]; k = peak / max(np.abs(x).max() for x in xs); return [x * k for x in xs]
HITS = {'woodL': 'impact_wood_heavy', 'woodM': 'impact_wood_medium', 'woodS': 'impact_wood_light', 'plank': 'impact_plank_medium', 'metalL': 'impact_metal_heavy', 'metalM': 'impact_metal_medium', 'metalS': 'impact_metal_light', 'plateL': 'impact_plate_heavy', 'plateM': 'impact_plate_medium', 'tin': 'impact_tin_medium',
        'glassL': 'impact_glass_heavy', 'glassM': 'impact_glass_medium', 'glassS': 'impact_glass_light', 'stone': 'impact_mining', 'thud': 'impact_soft_heavy', 'punch': 'impact_punch_heavy', 'soft': 'impact_soft_medium'}
hits = strip([(g, x) for g, p in HITS.items() for x in group(p)], 'hits', 88)
steps = strip([(g, x) for g in ['concrete', 'wood', 'grass', 'snow', 'carpet'] for x in group('footstep_' + g, 0.5, 0.7)], 'steps', 72)
st = band(load(A('storm')), 28, None)[:, 0]
def clap(a, b, fade):
    x = st[int(a * SR):int(b * SR)].copy(); k = int(0.04 * SR); x[:k] *= np.linspace(0, 1, k); k = int(fade * SR); x[-k:] *= np.linspace(1, 0, k) ** 2; x *= 0.95 / np.abs(x).max(); return np.tanh(1.3 * x) / np.tanh(1.3)
thunder = strip([('clap', clap(4.0, 11.6, 3.0)), ('clap', clap(13.2, 18.6, 2.5)), ('clap', clap(20.2, 25.4, 2.0))], 'thunder', 72, 0.2)
ts = f"""// Made by tools/lab/sound/make.py: where the loops begin and how long they are, and where in its strip each short sound lies, in seconds.
export const LOOPS = {json.dumps(loops)} as const;
export const HITS = {json.dumps(hits)} as const;
export const STEPS = {json.dumps(steps)} as const;
export const CLAPS = {json.dumps(thunder['clap'])} as const;
"""
open(os.path.join(ROOT, 'src/components/lab/engine/sounds.ts'), 'w').write(ts)
