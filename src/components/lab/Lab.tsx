'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import Link from 'next/link';
import ThemeToggle from '@/components/theme/ThemeToggle';
import { CATALOGUE, KINDS, MATERIALS, SOLIDS, isSolidKind, type Material, type PartKind, type Section, type SolidSpec } from './engine/parts';
import { TEXTURES } from './engine/textures';
import { PLACES } from './places/index';
import type { Aim, Custom, Detail, Lab as Engine, Snapshot, Tone, ViewMode, Whereabouts } from './engine/view';
import BuildPanel from './BuildPanel';
import { HAZARDS, type HazardKind } from './engine/hazards';
import MendPanel, { FixBar, Wrench } from './MendPanel';
import PaintPanel from './PaintPanel';
import PlacePanel from './PlacePanel';
import ProjectPanel, { ago, keepScene, openScene, type Current } from './ProjectPanel';
import QuickBar, { TimeBar, ctrl } from './QuickBar';
import { EndBar, ShowBar, ShowLoading } from './ShowBar';
import LivePart from './LivePart';
import PhotoBar from './PhotoBar';
import type { ShowInfo } from './engine/replay';
import { room as keptRoom } from './engine/vault';
import { KEPT } from './SavedDisasters';
import HelpPanel from './HelpPanel';
import AppUpdate from './AppUpdate';
import { NOW, LAST, turnOver, type Card } from './store';
import './lab.css';

// The parts list is built from the catalogue in engine/parts.ts: a new part there shows up here with no further work.
const COUNT = CATALOGUE.reduce((n, t) => n + t.groups.reduce((m, g) => m + g.kinds.length, 0), 0);
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const tintOf = (map: string) => map[0] === '#' ? map : hex(TEXTURES[map.replace('!', '')]?.tint ?? 0x999999);
const solid = (k: PartKind): SolidSpec => SOLIDS[k as keyof typeof SOLIDS];
const SCALE: [number, number] = [0.5, 2];          // how far a part can be resized, as a share of its catalogue size
const MAX_L = 6;

// A member's card shows its real cross-section, drawn as a short length of the part seen from the end.
function profileIcon(sec: Section, sy = 1, sz = 1) {
  const thin = (pts: number[][]) => { const step = Math.ceil(pts.length / 56); return step > 1 ? pts.filter((_, i) => i % step === 0) : pts; };
  const cy = sec.box[0] * sy, cz = sec.box[1] * sz, by = sec.box[2] * sy, bz = sec.box[3] * sz, k = 25 / (2 * Math.max(by, bz)), dx = 9, dy = -7;
  const w = 2 * bz * k, h = 2 * by * k, ox = (44 - w - dx) / 2, oy = (44 - h + dy) / 2 - dy;
  const pt = (p: number[], back: boolean) => `${(ox + (p[1] * sz - cz + bz) * k + (back ? dx : 0)).toFixed(1)} ${(oy + (cy + by - p[0] * sy) * k + (back ? dy : 0)).toFixed(1)}`;
  const loop = (pts: number[][], back: boolean) => 'M' + pts.map((p) => pt(p, back)).join('L') + 'Z';
  const outer = thin(sec.outer), holes = sec.holes.map(thin);
  const body = loop(outer, true) + outer.map((p, i) => { const q = outer[(i + 1) % outer.length]; return `M${pt(p, false)}L${pt(q, false)}L${pt(q, true)}L${pt(p, true)}Z`; }).join('');
  return { body, front: loop(outer, false) + holes.map((hl) => loop(hl, false)).join('') };
}
// A load's card shows its proportions: a box or an upright cylinder.
function solidIcon(shape: 'box' | 'cyl', d: number[]) {
  const k = 26 / Math.max(d[0] + d[2] * 0.45, d[1] + d[2] * 0.35), w = d[0] * k, h = d[1] * k, dx = d[2] * 0.45 * k, dy = d[2] * 0.35 * k;
  const x = (44 - w - dx) / 2, y = (44 - h - dy) / 2 + dy, f = (v: number) => v.toFixed(1);
  if (shape === 'cyl') {
    const rx = w / 2, ry = Math.min(rx * 0.38, 5), cx = 22, top = (44 - h) / 2;
    return { body: `M${f(cx - rx)} ${f(top)}V${f(top + h)}A${f(rx)} ${f(ry)} 0 0 0 ${f(cx + rx)} ${f(top + h)}V${f(top)}Z`, front: `M${f(cx - rx)} ${f(top)}A${f(rx)} ${f(ry)} 0 0 0 ${f(cx + rx)} ${f(top)}A${f(rx)} ${f(ry)} 0 0 0 ${f(cx - rx)} ${f(top)}Z` };
  }
  return { body: `M${f(x)} ${f(y)}l${f(dx)} ${f(-dy)}h${f(w)}v${f(h)}l${f(-dx)} ${f(dy)}Z M${f(x + w)} ${f(y)}l${f(dx)} ${f(-dy)}`, front: `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z` };
}

const mm = (v: number) => Math.round(v * 1000);
const trim = (v: number, d = 2) => +v.toFixed(d);
function facts(kind: PartKind, c: Custom | undefined) {
  const sc = c?.scale ?? [1, 1, 1], changed = !!c;
  if (isSolidKind(kind)) {
    const K = solid(kind), d = K.dims.map((v, i) => v * sc[i]), m: Material | null = K.material ? MATERIALS[K.material] : null;
    const vol = K.shape === 'cyl' ? Math.PI * d[0] * d[0] / 4 * d[1] : d[0] * d[1] * d[2];
    return { label: K.label, material: m ? m.name : K.made ?? '', size: K.shape === 'cyl' ? `Ø${mm(d[0])} × ${mm(d[1])} mm` : `${mm(d[0])} × ${mm(d[1])} × ${mm(d[2])} mm`,
      mass: vol * K.density, limit: m && !K.model ? `crushes ${(m.comp ?? m.strength) / 1e6} MPa` : '', tint: K.skin.tint ? hex(K.skin.tint) : tintOf(K.skin.side ?? K.skin.top), icon: solidIcon(K.shape, d), changed };
  }
  const K = KINDS[kind], m: Material = MATERIALS[K.material], s = K.section, L = c?.L ?? K.L, w = s.box[3] * 2 * sc[2], h = s.box[2] * 2 * sc[1], wide = w >= 0.6;
  return { label: K.label, material: m.name, size: changed ? `${mm(w)} × ${mm(h)} mm · ${trim(L)} m` : `${K.size} · ${wide ? `${trim(w)} × ` : ''}${K.L} m`, mass: s.A * sc[1] * sc[2] * L * m.density,
    limit: `${m.brittle ? 'snaps' : 'yields'} ${m.strength / 1e6} MPa`, tint: K.skin.glass ? hex(K.skin.tint ?? 0xcfeee4) : K.skin.tint ? hex(K.skin.tint) : tintOf(K.skin.face), icon: profileIcon(s, sc[1], sc[2]), changed };
}
const matches = (kind: PartKind, q: string) => {
  if (!q) return true;
  const text = (isSolidKind(kind) ? `${solid(kind).label} ${solid(kind).made ?? ''} ${solid(kind).material ?? ''}` : `${KINDS[kind].label} ${MATERIALS[KINDS[kind].material].name} ${KINDS[kind].size}`).toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => text.includes(w));
};

// What the gear button lets you change for a part: each row is one dimension, in the units people buy it in.
interface Field { label: string; unit: string; min: number; max: number; step: number; value: number; set(v: number): Custom }
function fields(kind: PartKind, c: Custom | undefined): Field[] {
  const sc = c?.scale ?? [1, 1, 1];
  const dim = (label: string, base: number, axes: number[]): Field => ({ label, unit: 'mm', min: Math.max(1, Math.round(base * SCALE[0] * 1000)), max: Math.round(base * SCALE[1] * 1000), step: 1,
    value: Math.round(base * sc[axes[0]] * 1000), set: (v) => { const n = [...sc] as [number, number, number]; for (const a of axes) n[a] = v / 1000 / base; return { ...c, scale: n }; } });
  if (isSolidKind(kind)) {
    const K = solid(kind);
    return K.shape === 'cyl' ? [dim('Diameter', K.dims[0], [0, 2]), dim('Height', K.dims[1], [1])] : [dim('Length', K.dims[0], [0]), dim('Height', K.dims[1], [1]), dim('Width', K.dims[2], [2])];
  }
  const K = KINDS[kind], s = K.section, round = s.pieces.length === 1 && s.pieces[0][0] === 'round';
  const length: Field = { label: 'Length', unit: 'm', min: trim(Math.max(0.5, K.L * 0.25), 1), max: MAX_L, step: 0.05, value: c?.L ?? K.L, set: (v) => ({ ...c, L: v }) };
  return round ? [length, dim('Diameter', s.box[2] * 2, [1, 2])] : [length, dim('Height', s.box[2] * 2, [1]), dim('Width', s.box[3] * 2, [2])];
}
const GEAR = 'M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4zM13 15.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4z';
const load = <T,>(key: string, fallback: T): T => { try { const v = window.localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const mirrorId = () => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('mirror'));      // (shown inside another lab, to compare: it plays one saved disaster, follows that lab, and keeps nothing)
const save = (key: string, v: unknown) => { if (mirrorId()) return; try { window.localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode: the choice just lasts for this visit */ } };

// On foot: what to press, a stick for thumbs on a touch screen, and the way back.
function WalkBar({ engine, stop }: { engine: Engine | null; stop(): void }) {
  const [at, setAt] = useState<[number, number]>([0, 0]), touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  const move = (e: React.PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 2 - 1, y = 1 - (e.clientY - r.top) / r.height * 2, l = Math.max(1, Math.hypot(x, y)); setAt([x / l, y / l]); engine?.stick(x / l, y / l); }, rest = () => { setAt([0, 0]); engine?.stick(0, 0); };
  return (
    <>
      <div className="lab-walk lab-panel" role="status">
        <span>{touch ? 'Drag to look round. The stick walks.' : <>Drag to look round. <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> to walk, <kbd>Shift</kbd> to run.</>}</span>
        <button type="button" onClick={stop}>Stop walking{touch ? '' : <> <kbd>V</kbd></>}</button>
      </div>
      {touch && <div className="lab-stick" aria-label="Walk" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e); }} onPointerUp={rest} onPointerCancel={rest}><i style={{ transform: `translate(${at[0] * 34}px, ${-at[1] * 34}px)` }} /></div>}
    </>
  );
}
const VIEWS: { id: ViewMode; label: string; hint: string }[] = [
  { id: 'material', label: 'Materials', hint: 'Show the real surfaces' },
  { id: 'util', label: 'Stress', hint: 'Colour every part by how much of its strength is in use' },
  { id: 'tension', label: 'Tension', hint: 'Show where each part is being stretched (red) or squeezed (blue)' },
];
const DETAILS: { id: Detail; label: string; hint: string }[] = [
  { id: 'low', label: 'Low', hint: 'Lighter models, textures and light, for slower computers and phones. The physics is exactly the same.' },
  { id: 'max', label: 'Max', hint: 'The full models, down to the screws, with the sharpest textures and light. The physics is exactly the same.' },
];
const TURNS: { mode: 'yaw' | 'roll' | 'pitch'; deg: number; label: string; key: string; title: string }[] = [
  { mode: 'yaw', deg: 15, label: '↺ 15°', key: 'Q', title: 'Turn 15° anticlockwise' },
  { mode: 'yaw', deg: -15, label: '↻ 15°', key: 'E', title: 'Turn 15° clockwise' },
  { mode: 'yaw', deg: 90, label: '90°', key: 'R', title: 'Turn a quarter turn' },
  { mode: 'roll', deg: 90, label: 'Flip', key: 'F', title: 'Roll a quarter turn about its length' },
  { mode: 'pitch', deg: 90, label: 'Stand up', key: 'T', title: 'Tip it upright, or lay it back down' },
];

const EMPTY: Snapshot = { walking: false, count: 0, selected: null, fixed: 0, inspector: null, live: null, cam: { mode: 'free', saved: 0 }, shot: { on: false, blur: 0, focused: false }, weak: [], tension: [], drawn: null, fix: null, found: 0, last: null, steps: { undo: null, redo: null, n: 0 }, crowd: 0, tempo: 1, hazard: null };

const HAZARD_ORDER: HazardKind[] = ['earthquake', 'wind', 'storm', 'tornado', 'flood', 'landslide', 'fire', 'cars', 'crane', 'mystery', 'mystery2'];
const HAZARD_ICON: Record<HazardKind, string> = {
  earthquake: 'M3 13h3l2-6 3 12 3-16 3 14 2-4h2',
  wind: 'M3 9h10a3 3 0 1 0-3-3M3 13h14a3 3 0 1 1-3 3M3 17h7',
  storm: 'M7 15a4 4 0 0 1 .5-8 5.5 5.5 0 0 1 10.5 1.5A3.5 3.5 0 0 1 17 15M12 12l-2.5 4.5H13L10.5 21',
  tornado: 'M4 5h16M6 9h12M8.5 13h8M10.5 17h5M12.5 21h2',
  flood: 'M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 19c2-2 4-2 6 0s4 2 6 0 4-2 6 0M6 11V6l6-3 6 3v5',
  fire: 'M12 3c1 3.5 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4.5.5 1.5 1 2 2 2C12 8 11 6 12 3z',
  cars: 'M3 15v-3l2.2-4.5h9.6L17 12l3.5 1v2.5M3 15.5h1.5M9.5 15.5h5M7 15.5a1.8 1.8 0 1 0 0 .1M17 15.5a1.8 1.8 0 1 0 0 .1M6 12h10',
  crane: 'M3 20.5h11M5 20.5v-4h7v4M9.5 16.5 18 3.5M18 3.5v8.2M18 11.7a2.1 2.1 0 1 1-2.1 2.1M5 16.5 10 9.5',
  mystery: 'M9 9a3 3 0 1 1 4.2 2.8c-.8.4-1.2 1-1.2 2.2M12 17.5v.5',
  mystery2: 'M9 9a3 3 0 1 1 4.2 2.8c-.8.4-1.2 1-1.2 2.2M12 17.5v.5',
  landslide: 'M3 19 10 6l4 5 2-2 5 10zM6.5 15.5h.1M11 13.5h.1M15 16h.1M9 17.5h.1',
};
// which way something is travelling, as seen from the usual camera
const toward = (deg: number) => ['right', 'front right', 'the front', 'front left', 'left', 'back left', 'the back', 'back right'][Math.round(deg / 45) % 8];

export default function Lab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pinsRef = useRef<HTMLDivElement>(null);
  const paletteRef = useRef<HTMLElement>(null);
  const engine = useRef<Engine | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [snap, setSnap] = useState<Snapshot>(EMPTY);
  const [show, setShow] = useState<ShowInfo | null>(null), [ended, setEnded] = useState<string | null>(null), showing = useRef(false), showNow = useRef<ShowInfo | null>(null); showNow.current = show; showing.current = show?.state === 'playing' || show?.state === 'waiting';      // a disaster that is worked out ahead of the picture; and the one that has just been watched to its end
  const [view, setView] = useState<ViewMode>('material');
  const [pins, setPins] = useState(true);
  const lastSnap = useRef('');
  const [detail, setDetail] = useState<Detail>('max');                   // which models and light: the physics is the same in both
  const [library, setLibrary] = useState<'Custom' | 'Prebuilt' | 'Location' | 'Projects'>('Custom');
  const [where, setWhere] = useState<Whereabouts>({ id: null, busy: null, hour: 12, knobs: [], acts: [] });      // where the lab stands
  const [trip, setTrip] = useState<string | null>(null); useEffect(() => { if (where.busy) setTrip(where.busy); }, [where.busy]);      // (where to: it stays on the curtain while that fades)
  const [group, setGroup] = useState('All');
  const [query, setQuery] = useState('');
  const [dock, setDock] = useState<number | null>(null);                 // width of the parts panel in px; null = a quarter of the window
  const [sizes, setSizes] = useState<Record<string, Custom>>({});        // parts resized with the gear button
  const [editing, setEditing] = useState<PartKind | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string; tone: Tone; key?: string }[]>([]);
  const toastId = useRef(0);
  const say = useCallback((text: string, tone: Tone = 'ok', key?: string) => { const id = ++toastId.current; setToasts((t) => [...t.filter((x) => !key || x.key !== key).slice(-2), { id, text, tone, key }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000); }, []);
  const hinted = useRef(false); useEffect(() => { if (show?.state === 'playing' && !hinted.current && window.innerWidth > 760) { hinted.current = true; say('Click any part to watch what the disaster does to it.', 'ok', 'watch-hint'); } }, [show?.state, say]);
  const [bare, setBare] = useState(false), [help, setHelp] = useState(false);      // (bare: nothing but the scene)
  const [current, setCurrent] = useState<Current | null>(null), [asking, setAsking] = useState(0), [offer, setOffer] = useState<Card | null>(null);      // the project that is open; Save has asked for a name so many times; the scene of the last visit, while it is on offer

  useEffect(() => { setDock(load<number | null>('lab-dock', null)); setSizes(load('lab-sizes', {})); }, []);
  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current, pinLayer = pinsRef.current;
    if (!canvas || !pinLayer) return;
    const asked = new URLSearchParams(window.location.search).get('detail') ?? load<string | null>('lab-detail', null), wanted: Detail | undefined = asked === 'low' || asked === 'max' ? asked : undefined;
    import('./engine/view')
      .then(({ createLab }) => createLab({
        canvas, pins: pinLayer, palette: () => paletteRef.current, detail: wanted,
        onDetail: (d) => { if (!cancelled) setDetail(d); },
        onShow: (i, over) => { if (cancelled) return; setShow(i); setEnded(over ?? null); },
        onState: (s) => { if (cancelled) return; const key = JSON.stringify(s); if (key === lastSnap.current) return; lastSnap.current = key; setSnap(s); },      // (nothing is drawn again for a report that says what the last one said)
        onAim: (a) => { if (!cancelled) setAim(a); },
        onPlace: (w) => { if (!cancelled) setWhere(w); },
        onToast: (text, tone, key) => { if (!cancelled) say(text, tone, key); },
      }))
      .then((lab) => {
        if (cancelled) { lab.dispose(); return; }
        engine.current = lab; setDetail(lab.detail);
        if (new URLSearchParams(window.location.search).get('view') === 'stress') { lab.setView('util'); setView('util'); }
        setPhase('ready'); { const m = mirrorId(); if (m) void lab.playSaved(m); }
      })
      .catch((e) => { console.error('3D Lab:', e); if (!cancelled) setPhase('failed'); });
    return () => { cancelled = true; engine.current?.dispose(); engine.current = null; };
  }, [say]);

  const chooseView = (m: ViewMode) => { setView(m); engine.current?.setView(m); };
  const chooseDetail = (d: Detail) => { setDetail(d); save('lab-detail', d); engine.current?.setDetail(d); };
  const togglePins = () => setPins((on) => !on);
  // ---- projects: the scene of this visit is kept by itself, a moment after every step, and offered again at the next one
  useEffect(() => { if (mirrorId()) return; let on = true; turnOver().then((c) => { if (on && c && c.parts > 0 && Date.now() - c.at < 90 * 864e5) setOffer(c); }, () => {}); return () => { on = false; }; }, []);
  const touched = snap.steps.undo, stamp = snap.steps.n, keepNow = useRef<() => void>(() => {}); keepNow.current = () => { const e = engine.current; if (e && !mirrorId() && touched && !snap.hazard?.running && snap.count > 0) keepScene(e, NOW, 'Your last scene').catch(() => {}); };
  useEffect(() => { if (!touched) return; setOffer(null); const t = setTimeout(() => keepNow.current(), 2500); return () => clearTimeout(t); }, [stamp, touched]);
  useEffect(() => { const gone = () => { if (document.visibilityState === 'hidden') keepNow.current(); }; document.addEventListener('visibilitychange', gone); return () => document.removeEventListener('visibilitychange', gone); }, []);
  const saveProject = async () => { const e = engine.current; if (!e) return; if (!current) { setBare(false); setLibrary('Projects'); setAsking((n) => n + 1); return; } try { const r = await keepScene(e, current.id, current.name); say(r.wreck ? `Saved “${current.name}” as it stood before the disaster.` : `Saved “${current.name}”.`, 'ok', 'save'); } catch { say('It could not be saved in this browser. Download it from the Projects tab instead.', 'bad', 'save'); } };
  const takeUp = async () => { const e = engine.current; if (!e) return; setOffer(null); try { await openScene(e, LAST); } catch (x) { say(x instanceof Error ? x.message : 'That scene could not be opened.', 'bad'); } };
  const [flash, setFlash] = useState(0), photo = async () => {
    const e = engine.current; if (!e) return; setFlash((n) => n + 1); const b = await e.photo(); if (!b) { say('The photo could not be taken.', 'bad'); return; } const name = `3D Lab ${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '.')}.png`, f = new File([b], name, { type: 'image/png' });
    if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (x) { if ((x as Error).name === 'AbortError') return; } } const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); say('Photo saved to your downloads.', 'ok', 'photo');
  };
  // ---- time
  const was = useRef(1), hold = () => { const e = engine.current; if (!e) return; if (snap.tempo) { was.current = snap.tempo; e.setTempo(0); } else e.setTempo(was.current); }, speed = (d: number) => { const l = show ? [0.1, 0.25, 0.5, 1, 2, 4] : [0.1, 0.25, 0.5, 1], i = l.indexOf(snap.tempo || (show ? was.current : 0)); if (!snap.tempo) { if (show) { was.current = l[Math.max(0, Math.min(l.length - 1, (i < 0 ? 3 : i) + d))]; setPace(was.current); } else if (d > 0) engine.current?.tickOnce(); return; } engine.current?.setTempo(l[Math.max(0, Math.min(l.length - 1, (i < 0 ? 3 : i) + d))]); };
  // (in a simulation that is shown, a speed chosen while it stands still is the speed it goes on at)
  const [pace, setPace] = useState(1), setSpeed = (x: number) => { setPace(x); if (snap.tempo) engine.current?.setTempo(x); else was.current = x; }; useEffect(() => { if (!show) setPace(1); }, [!show]);      // eslint-disable-line react-hooks/exhaustive-deps
  // the Simulate panel
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [simOpen, setSimOpen] = useState(false), [toolsOpen, setToolsOpen] = useState(false);      // (toolsOpen: on a phone, where there is no room to have them out all the time)
  const [painting, setPainting] = useState(false);                       // the brush is out
  const [waved, setWaved] = useState(false); const running = !!snap.hazard?.running, fixing = snap.fix !== null; useEffect(() => { if (running) setWaved(false); }, [running]); useEffect(() => { if (fixing) setWaved(true); }, [fixing]);      // (waved: no thanks to the offer that comes up after a disaster)
  const fresh = !!snap.last && (snap.steps.undo === snap.last || snap.steps.redo === snap.last);      // (the offer goes once one has gone on building; the button in the panel stays)
  const openFix = () => { setPainting(false); setToolsOpen(false); if (frozen) toggleFreeze(); if (view !== 'material') chooseView('material'); engine.current?.autofix.open(); };
  const [aim, setAim] = useState<Aim | null>(null);
  useEffect(() => { if (where.sea !== undefined) setHzDir(where.sea); }, [where.id, where.sea]);      // by the sea, waves come from the sea
  const togglePaint = useCallback(() => setPainting((on) => { if (!on) { setSimOpen(false); setView('material'); engine.current?.setView('material'); } return !on; }), []);
  const [hzKind, setHzKind] = useState<HazardKind>('earthquake');
  const [hzLevel, setHzLevel] = useState<Record<string, number>>({});
  const [hzDir, setHzDir] = useState(0);
  useEffect(() => { engine.current?.setPins(pins && !painting); }, [pins, painting, phase]);       // (the weak points would only be in the way of the brush)
  const hz = HAZARDS[hzKind], level = Math.min(hzLevel[hzKind] ?? 1, hz.levels.length - 1);
  const [frozen, setFrozen] = useState(false);
  const walking = useRef(false); walking.current = snap.walking; const toggleWalk = useCallback(() => engine.current?.walk(!walking.current), []);
  const doing = useRef({ saveProject, hold, speed, photo }); doing.current = { saveProject, hold, speed, photo };
  const [preload, setPreload] = useState(30); useEffect(() => { const v = load('lab-preload', 30); setPreload(typeof v === 'number' && v >= 5 && v <= 90 ? v : 30); }, []); const [smart, setSmart] = useState(true); useEffect(() => { setSmart((load('lab-smart', true) as boolean) !== false); }, []); useEffect(() => { engine.current?.setAhead(true, preload, smart); }, [preload, smart, phase]);      // how many seconds of a disaster are worked out before it is shown
  const [cache, setCacheState] = useState<{ on: boolean; gb: number; used: number | null }>({ on: false, gb: 2, used: null }); useEffect(() => { const gb = load('lab-kept-gb', 2) as number; setCacheState((c) => ({ ...c, gb: typeof gb === 'number' && gb >= 0.5 && gb <= 10 ? gb : 2 })); const count = () => void keptRoom().then((r) => setCacheState((c) => ({ ...c, used: r.saved })), () => undefined); count(); window.addEventListener(KEPT, count); return () => window.removeEventListener(KEPT, count); }, []); useEffect(() => { engine.current?.setCache(cache.on, cache.gb); }, [cache.on, cache.gb, phase]);      // what is kept ready between disasters, and how much room saved disasters may take
  const [noise, setNoise] = useState({ on: true, loud: 0.7 }); useEffect(() => { setNoise(load('lab-sound', { on: true, loud: 0.7 })); }, []); useEffect(() => { engine.current?.setSound(noise.on && !mirrorId() ? noise.loud : 0); }, [noise, phase]);
  const sound = useMemo(() => ({ toggle: () => setNoise((n) => { const v = { ...n, on: !n.on }; save('lab-sound', v); return v; }), set: (loud: number) => setNoise((n) => { const v = { ...n, loud }; save('lab-sound', v); return v; }) }), []);
  const toggleFreeze = useCallback(() => setFrozen((was) => { engine.current?.setFrozen(!was); return !was; }), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      const k = e.key.toLowerCase(), lab = engine.current, typing = (t instanceof HTMLInputElement && t.type !== 'range') || t instanceof HTMLTextAreaElement; if (!lab) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (k === 's') { e.preventDefault(); void doing.current.saveProject(); return; } if (typing) return;
        if (k === 'z' && !e.shiftKey) { e.preventDefault(); lab.undo(); } else if (k === 'y' || k === 'z') { e.preventDefault(); lab.redo(); } else if (k === 'd') { e.preventDefault(); lab.duplicate(e.shiftKey); } return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ') { if (t instanceof HTMLElement && t.matches('button:focus-visible, a:focus-visible, [role=button]:focus-visible')) return; e.preventDefault(); if (t instanceof HTMLElement) t.blur(); if (!e.repeat) doing.current.hold(); return; }      // (a button that was clicked keeps the keyboard; the space bar would press it once more)
      if (e.key === 'ArrowLeft' && showing.current) { e.preventDefault(); lab.showBack(5); return; }
      if (e.key === 'ArrowRight' && showing.current) { e.preventDefault(); lab.showSeek((showNow.current?.at ?? 0) + 5); return; }
      if (k === 'z') toggleFreeze(); else if (k === 'v') toggleWalk(); else if (k === 'p') togglePaint(); else if (k === 'h') setBare((b) => !b); else if (k === 'c') void doing.current.photo(); else if (k === 'm') sound.toggle(); else if (k === '?') setHelp(true); else if (k === ',') doing.current.speed(-1); else if (k === '.') doing.current.speed(1);
      else if (/^[0-5]$/.test(k)) lab.look((['all', 'front', 'side', 'top', 'corner', 'part'] as const)[+k]);
      else if (e.key === 'Escape') { lab.photoMode(false); if (lab.cancel()) return; setBare(false); setPainting(false); if (walking.current) lab.walk(false); else lab.autofix.close(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleFreeze, togglePaint, toggleWalk, sound]);
  const grab = useCallback((kind: PartKind, e: ReactPointerEvent<HTMLElement>, size: Custom | undefined) => {
    if (e.button !== 0 || !engine.current) return;
    e.preventDefault();
    engine.current.spawn(kind, { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, target: e.currentTarget }, size);
  }, []);
  const resize = useCallback((kind: PartKind, c: Custom | null) => setSizes((all) => {
    const next = { ...all };
    if (c) next[kind] = c; else delete next[kind];
    save('lab-sizes', next);
    return next;
  }), []);
  // the divider between the parts panel and the scene
  const slide = (e: ReactPointerEvent<HTMLDivElement>) => {
    const bar = e.currentTarget; bar.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setDock(Math.round(Math.max(250, Math.min(window.innerWidth * 0.6, ev.clientX))));
    const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); setDock((w) => { save('lab-dock', w); return w; }); };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  };
  const nudge = (by: number) => setDock((w) => { const n = Math.round(Math.max(250, Math.min(window.innerWidth * 0.6, (w ?? window.innerWidth / 4) + by))); save('lab-dock', n); return n; });

  const insp = snap.inspector;
  const list = view === 'tension' ? snap.tension : snap.weak;
  // The list is rebuilt only when what it shows changes, not on every reading from the scene.
  const partList = useMemo(() => {
    const shown = CATALOGUE.filter((t) => group === 'All' || t.tab === group);
    return (
      <div className="lab-pal-list">
        {shown.map((t) => t.groups.map((g) => {
          const kinds = g.kinds.filter((k) => matches(k, query));
          if (!kinds.length) return null;
          return (
            <section key={t.tab + g.name} className="lab-group">
              <h3>{g.name}<small>{kinds.length}</small></h3>
              {kinds.map((k) => {
                const c = sizes[k], f = facts(k, c), open = editing === k;
                return (
                  <div key={k} className={`lab-card${open ? ' is-open' : ''}`}>
                    <div className="lab-part" data-kind={k} role="button" tabIndex={0} onPointerDown={(e) => grab(k, e, c)} title={`${f.label}: ${f.material}. Drag it onto the platform.`}>
                      <span className="lab-ico">
                        <svg viewBox="0 0 44 44" aria-hidden><path d={f.icon.body} fill={f.tint} stroke="currentColor" strokeWidth="0.9" strokeLinejoin="round" opacity="0.55" /><path d={f.icon.front} fill={f.tint} fillRule="evenodd" stroke="currentColor" strokeWidth="0.9" strokeLinejoin="round" /></svg>
                      </span>
                      <span>
                        <b><i style={{ background: f.tint }} /><span>{f.label}</span></b>
                        <span className="lab-chips"><span className={f.changed ? 'is-custom' : undefined}>{f.size}</span><span>{f.mass < 10 ? f.mass.toFixed(1) : Math.round(f.mass).toLocaleString('en-US')} kg</span>{f.limit && <span className="is-limit">{f.limit}</span>}</span>
                      </span>
                    </div>
                    <button type="button" className="lab-gear" aria-pressed={open} aria-label={`Change the size of ${f.label}`} title="Change its size" data-custom={f.changed || undefined} onClick={() => setEditing(open ? null : k)}>
                      <svg viewBox="0 0 26 26" fill="currentColor" fillRule="evenodd" aria-hidden><path d={GEAR} /></svg>
                    </button>
                    {open && (
                      <div className="lab-size">
                        {fields(k, c).map((fl) => (
                          <label key={fl.label}>
                            <span>{fl.label}</span>
                            <input type="range" min={fl.min} max={fl.max} step={fl.step} value={fl.value} onChange={(e) => resize(k, fl.set(+e.target.value))} />
                            <input type="number" min={fl.min} max={fl.max} step={fl.step} value={fl.value} onChange={(e) => { const v = +e.target.value; if (v >= fl.min && v <= fl.max) resize(k, fl.set(v)); }} />
                            <em>{fl.unit}</em>
                          </label>
                        ))}
                        <p>
                          <span>{isSolidKind(k) ? 'Weight follows the size.' : 'The profile stretches to fit, wall thickness included; strength and stiffness follow.'}</span>
                          <button type="button" disabled={!c} onClick={() => resize(k, null)}>Reset</button>
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          );
        }))}
        {query && !shown.some((t) => t.groups.some((g) => g.kinds.some((k) => matches(k, query)))) && <p className="lab-none">No part matches “{query}”.</p>}
      </div>
    );
  }, [group, query, sizes, editing, grab, resize]);

  // ---------- before and after: a saved disaster beside the one that is shown ----------
  const [versus, setVersus] = useState<string | null>(null), [other, setOther] = useState<{ state: string; at: number; share: number; broke: number; name: string } | null>(null), pane = useRef<HTMLIFrameElement>(null), [mirror, setMirror] = useState(false);
  useEffect(() => { setMirror(!!mirrorId()); }, []);
  const brokeBy = (i: ShowInfo | null) => { if (!i) return 0; let n = 0; for (let k = 0; k <= Math.min(i.marks.length - 1, Math.floor(i.at)); k++) n += i.marks[k] ?? 0; return n; };
  useEffect(() => { if (!show && versus) { setVersus(null); setOther(null); } }, [show, versus]);
  useEffect(() => {      // (the lab that shows: it says where it is, some ten times a second, and hears how far the other one has got)
    if (!versus) return; const hear = (e: MessageEvent) => { if (e.origin !== window.location.origin || e.source !== pane.current?.contentWindow || e.data?.lab !== 'mirror') return; setOther(e.data.info); };
    const t = window.setInterval(() => { const w = pane.current?.contentWindow, e = engine.current, i = showNow.current; if (!w || !e || !i) return; w.postMessage({ lab: 'sync', at: i.at, go: i.state === 'playing' ? e.tempoNow() : 0, cam: e.camGet() }, window.location.origin); }, 100);
    window.addEventListener('message', hear); return () => { window.clearInterval(t); window.removeEventListener('message', hear); };
  }, [versus]);
  useEffect(() => {      // (the lab that is shown beside: it follows)
    if (!mirror) return; const hear = (e: MessageEvent) => { if (e.origin !== window.location.origin || e.source !== window.parent || e.data?.lab !== 'sync') return; const lab = engine.current, i = showNow.current; if (!lab) return; lab.camSet(e.data.cam.p, e.data.cam.t); if (!i || i.state === 'loading') return;
      const far = Math.max(i.from, Math.min(e.data.at, (i.total ?? i.loaded) - 0.05)); if (Math.abs(far - i.at) > (e.data.go ? 0.4 : 0.05)) lab.showSeek(far); lab.setTempo(e.data.go); };
    window.addEventListener('message', hear); return () => window.removeEventListener('message', hear);
  }, [mirror]);
  useEffect(() => { if (mirror && window.parent !== window) window.parent.postMessage({ lab: 'mirror', info: show ? { state: show.state, at: show.at, share: show.share, broke: brokeBy(show), name: '' } : { state: 'opening', at: 0, share: 0, broke: 0, name: '' } }, window.location.origin); }, [mirror, show]);
  const compare = async (id: string | null) => { if (!id) { setVersus(null); setOther(null); return; } const e = engine.current; if (e && await e.likeSaved(id)) { setOther(null); setVersus(id); } };
  const away = !!show || !!snap.hazard?.running, liveSide = !!snap.live && !away;      // (while a disaster goes on the list of parts makes room, and a watched part has its place; afterwards it is shown on the right)
  return (
    <div className="lab" data-mirror={mirror || undefined} data-versus={(versus && show) ? '' : undefined} data-photo={snap.shot.on || undefined} data-bare={bare || undefined} data-tools={toolsOpen || undefined} style={(dock ? { '--dock': `${dock}px` } : undefined) as CSSProperties | undefined}>
      <aside ref={paletteRef} className="lab-dock" aria-label="Parts" data-away={away || undefined} inert={away || undefined}>
        <header className="lab-title">
          <Link href="/" className="lab-mark" aria-label="Framework Labs start page">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
              <path d="M12 2.5 20 7v10l-8 4.5L4 17V7z" /><path d="M12 12 4 7M12 12l8-5M12 12v9.5" />
            </svg>
          </Link>
          <div>
            <h1>Create <span>·</span> 3D Lab <em>Testing</em></h1>
            <p>Live physics · beam-theory stress and buckling</p>
          </div>
        </header>
        <div className="lab-pal-head"><h2>{library === 'Location' || library === 'Projects' ? library : 'Parts'}</h2><span>{library === 'Custom' ? `${COUNT} models` : ''}</span></div>
        <div className="lab-tabs lab-tabs-top" role="group" aria-label="Library">
          {(['Custom', 'Prebuilt', 'Location', 'Projects'] as const).map((n) => <button key={n} type="button" aria-pressed={library === n} onClick={() => setLibrary(n)}>{n}</button>)}
        </div>
        {library === 'Location' ? <PlacePanel engine={engine.current} where={where} /> : library === 'Projects' ? <ProjectPanel engine={engine.current} current={current} setCurrent={setCurrent} busy={!!snap.hazard?.running || !!where.busy} say={say} focus={asking} /> : library === 'Custom' ? (
          <>
            <div className="lab-tabs" role="group" aria-label="Part type">
              {['All', ...CATALOGUE.map((t) => t.tab)].map((n) => <button key={n} type="button" aria-pressed={group === n} onClick={() => setGroup(n)}>{n}</button>)}
            </div>
            <input className="lab-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search parts or materials" aria-label="Search parts" />
            {partList}
            <p className="lab-pal-foot">Drag a part onto the platform. The gear changes its size first. Select a part and press Attach to fix it to what it touches. Drop a part back here to remove it.</p>
          </>
        ) : (
          <BuildPanel engine={engine.current} busy={!!snap.hazard?.running} last={snap.drawn} />
        )}
      </aside>
      {snap.live && away && <aside className="lab-watch" aria-label="The part being watched"><LivePart live={snap.live} engine={engine.current} /></aside>}
      <div className="lab-split" data-away={away || undefined} role="separator" aria-orientation="vertical" aria-label="Resize the parts panel" tabIndex={0} title="Drag to resize. Double-click to reset."
        onPointerDown={slide} onDoubleClick={() => { setDock(null); save('lab-dock', null); }}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft') nudge(-24); else if (e.key === 'ArrowRight') nudge(24); }} />

      <div className="lab-stage">
        {versus && show && <><iframe ref={pane} className="lab-versus" title="The saved disaster, for comparison" src={`${window.location.pathname}?mirror=${encodeURIComponent(versus)}&detail=${detail}`} />
          <p className="lab-versus-tag is-a"><b>Before</b>{!other || other.state === 'opening' ? 'Opening' : other.state === 'loading' ? `Loading ${Math.round(other.share * 100)}%` : `${other.broke} broke so far`}</p>
          <p className="lab-versus-tag is-b"><b>Now</b>{show.state === 'loading' ? 'Loading' : `${brokeBy(show)} broke so far`}</p></>}
        <canvas ref={canvasRef} className="lab-view" aria-label="3D platform. Drag parts onto it; drag empty space to orbit." />
        {show && (show.state === 'loading' || show.state === 'ending') && <ShowLoading info={show} cancel={() => engine.current?.showClose()} />}
        <div className="lab-travel" data-on={where.busy ? true : undefined} role="status">{trip && <p><b>{trip === 'lab' ? 'Back to the lab' : PLACES.find((p) => p.id === trip)?.name}</b><i /></p>}</div>
        <div ref={pinsRef} className="lab-pins" aria-hidden />
        {flash > 0 && <div key={flash} className="lab-flash" aria-hidden />}
        {phase === 'ready' && <QuickBar engine={engine.current} snap={snap} sound={{ ...noise, ...sound }} photo={() => engine.current?.photoMode(!snap.shot.on)} help={() => setHelp(true)} smart={smart} setSmart={(v) => { setSmart(v); save('lab-smart', v); }} preload={preload} setPreload={(v) => { setPreload(v); save('lab-preload', v); }} cache={cache} setCache={(on, gb) => { setCacheState((c) => ({ ...c, on, gb })); save('lab-kept-gb', gb); }} />}
        {bare && <button type="button" className="lab-unbare" onClick={() => setBare(false)}>Show the panels <kbd>H</kbd></button>}
        {help && <HelpPanel close={() => setHelp(false)} />}
      <div className="lab-side">
          <div className="lab-top">
            <Link href="/" className="lab-home">← Start page</Link>
            <button type="button" className="lab-more" aria-expanded={toolsOpen} aria-label={toolsOpen ? 'Hide the tools' : 'Show the tools'} onClick={() => setToolsOpen((o) => !o)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>{toolsOpen ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h10M18 7h2M4 12h2M10 12h10M4 17h8M16 17h4M16 5v4M8 10v4M14 15v4" />}</svg>
            </button>
            <ThemeToggle />
          </div>
          {!painting && !fixing && <div className="lab-tools lab-panel" data-open={toolsOpen || undefined}>
            <div className="lab-tabs" role="group" aria-label="What to show">
              {VIEWS.map((v) => <button key={v.id} type="button" aria-pressed={view === v.id} title={v.hint} onClick={() => chooseView(v.id)}>{v.label}</button>)}
            </div>
            <div className="lab-detail">
              <span id="lab-detail-label">Detail</span>
              <div className="lab-tabs" role="group" aria-labelledby="lab-detail-label">
                {DETAILS.map((d) => <button key={d.id} type="button" aria-pressed={detail === d.id} title={d.hint} onClick={() => chooseDetail(d.id)}>{d.label}</button>)}
              </div>
            </div>
            <button type="button" className="lab-simulate" aria-pressed={simOpen} onClick={() => { setPainting(false); if (!simOpen) engine.current?.expect(); setSimOpen((o) => !o); if (window.matchMedia('(max-width: 860px)').matches) setToolsOpen(false); }} title="Run an earthquake, wind, storm, tornado, flood or fire on everything in the scene">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>
              {snap.hazard?.running ? `${snap.hazard.title} running` : 'Simulate a disaster'}
            </button>
            {snap.found > 0 && !running && <button type="button" className="lab-simulate lab-paintbtn" onClick={openFix} title="Find out what was too weak in the last disaster, and put it right"><Wrench />Auto fix what gave way</button>}
            <button type="button" className="lab-simulate lab-paintbtn" aria-pressed={painting} onClick={togglePaint} title="Paint, stain, limewash or weather anything in the scene (P)">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3.500 20.500c3 0 6-.8 6.800-3.500.6-2-1.300-3.900-3.300-3.200-2.400.9-1.500 4-3.500 6.700zM9.500 13.500l8.700-9.300a2 2 0 0 1 2.800 2.800l-9.300 8.700" /></svg>
              Paint and finishes
            </button>
            <div className="lab-tool-row">
              <button type="button" className="lab-tool" aria-pressed={pins} onClick={togglePins} disabled={view === 'tension'} title="Pin the three most loaded points in the scene"><i />Weak points</button>
              <button type="button" className="lab-tool" aria-pressed={frozen} onClick={toggleFreeze} title="Freeze everything in place so you can build without parts falling. Press again to let the weight come on. (Z)"><i />Freeze</button>
              <button type="button" className="lab-tool" onClick={() => engine.current?.reset()} title="Put the scene back to how it stood before the last simulation. Everything you built stays.">Reset scene</button>
              {confirmRestart ? (
                <span className="lab-confirm" role="group" aria-label="Restart the project?">
                  <button type="button" className="lab-tool is-danger" onClick={() => { setConfirmRestart(false); engine.current?.restart(); }}>Yes, restart</button>
                  <button type="button" className="lab-tool" onClick={() => setConfirmRestart(false)}>Cancel</button>
                </span>
              ) : <button type="button" className="lab-tool" onClick={() => setConfirmRestart(true)} title="Throw everything away and start again with the scene the lab opens with">Restart project</button>}
              <button type="button" className="lab-tool" aria-pressed={snap.walking} onClick={toggleWalk} title="Go about on foot, at eye height, up the steps and through the doors. Drag to look round, W A S D to walk, Shift to run. (V)"><i />Walk around</button>
              <button type="button" className="lab-tool" onClick={() => engine.current?.clear()}>Clear all</button>
            </div>
          </div>}

          {painting && <PaintPanel engine={engine.current} aim={aim} close={() => setPainting(false)} />}
          {fixing && !painting && <MendPanel engine={engine.current} fix={snap.fix!} hazard={snap.hazard} />}
          {simOpen && !painting && !fixing && (
            <section className="lab-sim lab-panel" aria-label="Simulate a disaster">
              <header className="lab-sim-head"><b>{running ? 'Under way' : 'Simulate a disaster'}</b><button type="button" className="lab-x" aria-label="Close" onClick={() => setSimOpen(false)}>×</button></header>
              {snap.hazard?.running ? (
                <>
                  <p className="lab-eyebrow">Simulating</p>
                  <h2>{snap.hazard.title}</h2>
                  <dl>{snap.hazard.readout.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
                  <div className="lab-damage">
                    {([['broken', 'broken'], ['loose', 'fixings gone'], ['glass', 'glass'], ['burnt', 'burnt'], ['gone', 'carried off']] as const).map(([k, label]) => (
                      <span key={k} data-on={snap.hazard!.damage[k] > 0 || undefined}><b>{snap.hazard!.damage[k]}</b>{label}</span>
                    ))}
                  </div>
                  {!show && <button type="button" className="lab-sim-go is-stop" onClick={() => engine.current?.stopSimulation()}>Stop</button>}
                </>
              ) : (
                <>
                  <div className="lab-sim-body">
                  <div className="lab-sim-kinds" role="group" aria-label="Disaster">
                    {HAZARD_ORDER.map((k) => (
                      <button key={k} type="button" data-wide={k === 'crane' || undefined} aria-pressed={hzKind === k} onClick={() => setHzKind(k)}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={HAZARD_ICON[k]} /></svg>
                        {HAZARDS[k].label}
                      </button>
                    ))}
                  </div>
                  <p className="lab-sim-blurb">{hz.blurb}</p>
                  <div className="lab-sim-levels" role="group" aria-label="How strong">
                    {hz.levels.map((l, i) => (
                      <button key={l.name} type="button" aria-pressed={level === i} onClick={() => setHzLevel((m) => ({ ...m, [hzKind]: i }))}><b>{l.name}</b><span>{l.note}</span></button>
                    ))}
                  </div>
                  {(hz.aim === 'from' || hz.aim === 'path' || (hzKind === 'fire' && level === 2)) && (
                    <label className="lab-sim-dir">
                      <span>Heading towards {toward(hzDir)}</span>
                      <svg viewBox="-12 -12 24 24" aria-hidden style={{ transform: `rotate(${hzDir}deg)` }}><circle r="10.5" fill="none" stroke="currentColor" strokeOpacity="0.25" /><path d="M-6 0H6M2-4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      <input type="range" min={0} max={345} step={15} value={hzDir} onChange={(e) => setHzDir(+e.target.value)} aria-label="Direction of travel" />
                    </label>
                  )}
                  <p className="lab-sim-note">{!!hz.reveal ? 'Reset scene afterwards puts everything back.' : hzKind === 'crane' ? 'Picks up the selected part with all that it is fixed to, or else the biggest thing you have built. Reset scene afterwards puts everything back.' : hz.aim === 'point' && level !== 2 ? 'Starts at the selected part, or in the biggest thing you have built.' : hz.aim === 'path' ? 'Aimed at the selected part, or the biggest thing you have built. Reset scene afterwards puts everything back.' : 'Acts on every part in the scene. What is fixed down and braced stands; what is not, goes.'}</p>
                  {snap.hazard && !snap.hazard.running && <p className="lab-sim-last">Last run: {snap.hazard.title}. {snap.hazard.damage.broken} broken, {snap.hazard.damage.loose} fixings gone, {snap.hazard.damage.burnt} burnt, {snap.hazard.damage.gone} carried off.</p>}
                  </div>
                  <button type="button" className="lab-sim-go" onClick={() => { if (frozen) setFrozen(false); setToolsOpen(false); engine.current?.simulate(hzKind, level, hzDir); }}>{!!hz.reveal ? 'Press it' : `Start ${hz.label.toLowerCase()}`}</button>
                </>
              )}
            </section>
          )}

          {liveSide && snap.live && !simOpen && !painting && !fixing && <LivePart live={snap.live} engine={engine.current} />}
          {!snap.live && !simOpen && !painting && !fixing && <section className="lab-inspect lab-panel">
            <p className="lab-eyebrow">{insp ? insp.eyebrow : 'Selected part'}</p>
            <h2>{insp ? insp.name : 'Nothing placed'}</h2>
            <span className={`lab-status tone-${insp ? insp.tone : 'ok'}`}>{insp ? insp.status : 'Drag a part onto the platform'}</span>
            <div className={`lab-meter tone-${insp ? insp.tone : 'ok'}`}><div style={{ width: `${(insp ? insp.used : 0) * 100}%` }} /></div>
            <dl>{insp?.rows.map((r) => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}</dl>
          </section>}

          {(view === 'tension' || pins) && !liveSide && !simOpen && !painting && !fixing && (
            <section className="lab-weak lab-panel">
              <p className="lab-eyebrow">{view === 'tension' ? 'Highest tension · share of strength' : 'Weak points · highest first'}</p>
              {list.length ? (
                <ol>
                  {list.map((w, i) => (
                    <li key={i}><em>{i + 1}</em><div><b>{w.label}</b><small>{'mpa' in w ? `${w.mpa} MPa · ${w.where}` : w.where}</small></div><strong className={`tone-${w.tone}`}>{w.pct > 100 ? 'over 100%' : `${w.pct}%`}</strong></li>
                  ))}
                </ol>
              ) : (
                <p className="lab-none">{view === 'tension' ? 'Nothing is being stretched yet. Bridge a plank across two blocks and load it: its underside goes into tension.' : 'Nothing is under meaningful stress. Bridge a plank across two blocks and load it.'}</p>
              )}
            </section>
          )}

          {!liveSide && !painting && !fixing && !(simOpen && view === 'material') && <section className="lab-legend lab-panel">
            {view === 'tension' ? (
              <>
                <p className="lab-eyebrow">Fibre stress vs material strength</p>
                <div className="lab-bar is-diverging" />
                <div className="lab-ticks"><span>squeezed</span><span>none</span><span>stretched</span></div>
                <p className="lab-note">Brittle parts crack from the stretched side first. The pins mark the highest tension in the scene.</p>
              </>
            ) : (
              <>
                <p className="lab-eyebrow">Stress vs material strength</p>
                <div className="lab-bar" />
                <div className="lab-ticks"><span>0%</span><span>50%</span><span>100%</span></div>
                <p className="lab-note">{view === 'util' ? <><span className="lab-arrow" />Arrows are contact forces, sized by load.</> : 'Switch to Stress or Tension to see the forces inside each part.'}</p>
              </>
            )}
          </section>}
        </div>

        {/* all that comes up from the bottom edge, one above the other */}
        <div className="lab-foot">
          <AppUpdate />
          {snap.shot.on && <PhotoBar engine={engine.current} shot={snap.shot} place={!!where.id} hour={where.hour} take={() => void photo()} done={() => engine.current?.photoMode(false)} />}
          <div className="lab-toasts" role="status" aria-live="polite">
            {toasts.map((t) => <div key={t.id} className={`lab-toast lab-panel tone-${t.tone}`}>{t.text}</div>)}
          </div>
          {snap.found > 0 && fresh && !running && !fixing && !painting && !waved && !where.busy && <FixBar title={snap.hazard?.title ?? snap.last ?? 'The disaster'} found={snap.found} open={openFix} hide={() => setWaved(true)} />}
          {offer && phase === 'ready' && !running && !where.busy && (
            <div className="lab-offer lab-panel" role="status">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {offer.thumb && <img src={offer.thumb} alt="" />}
              <p><b>Go on where you left off?</b><small>{offer.parts.toLocaleString('en-US')} parts · {ago(offer.at)}</small></p>
              <button type="button" className="lab-sim-go" onClick={() => void takeUp()}>Open</button><button type="button" className="lab-x" aria-label="No thanks" onClick={() => setOffer(null)}>×</button>
            </div>
          )}
          {ended && !show && !running && !fixing && !painting && snap.tempo === 1 && snap.hazard?.canReset && <EndBar engine={engine.current} title={ended} hide={() => setEnded(null)} />}
          {show ? (show.state === 'playing' || show.state === 'waiting') && !fixing && !painting && <ShowBar engine={engine.current} kind={snap.hazard?.kind ?? null} versus={versus} compare={(id) => void compare(id)} cam={snap.cam} trace={snap.live?.graph ? { name: snap.live.sheet.name, graph: snap.live.graph } : null} tempo={snap.tempo} speed={snap.tempo || pace} setSpeed={setSpeed} pause={hold} info={show} /> : (running || snap.tempo !== 1) && !fixing && !painting && <TimeBar engine={engine.current} tempo={snap.tempo} pause={hold} running={running} />}
          {snap.walking && <WalkBar engine={engine.current} stop={toggleWalk} />}
          {!painting && !fixing && !snap.walking && !running && snap.tempo === 1 && <div className="lab-partbar lab-panel" data-idle={snap.selected ? undefined : true} role="group" aria-label="Rotate the selected part">
            <span>{snap.selected ?? 'Click a part to select it'}</span>
            {TURNS.map((t) => (
              <button key={t.label} type="button" title={t.title} disabled={!snap.selected} onClick={() => engine.current?.turn(t.mode, t.deg)}>{t.label} <kbd>{t.key}</kbd></button>
            ))}
            <button type="button" className="is-attach" title="Fix it to every part it is touching (or, touching none, to the platform), the way it would be fixed on site" disabled={!snap.selected} onClick={() => engine.current?.attach()}>Attach <kbd>L</kbd></button>
            <button type="button" title="Undo its fixings" disabled={!snap.fixed} onClick={() => engine.current?.detach()}>Detach{snap.fixed ? ` (${snap.fixed})` : ''} <kbd>U</kbd></button>
            <button type="button" title={`Put another one of these beside it (${ctrl('D')}, or drag it with Alt held down)`} disabled={!snap.selected} onClick={() => engine.current?.duplicate()}>Copy</button>
            {snap.crowd > 1 && <button type="button" title={`Put the whole structure up once more, where there is room (${ctrl('Shift+D')})`} onClick={() => engine.current?.duplicate(true)}>Copy all {snap.crowd}</button>}
            <button type="button" className="is-remove" title="Remove this part" disabled={!snap.selected} onClick={() => engine.current?.removeSelected()}>Remove <kbd>Del</kbd></button>
          </div>}
        </div>

        {phase !== 'ready' && (
          <div className="lab-loading" role="status">
            {phase === 'loading' ? 'Starting physics…' : 'The 3D Lab could not start in this browser. Reload the page, or open it in a current version of Chrome, Edge, Firefox or Safari.'}
          </div>
        )}
      </div>
    </div>
  );
}
