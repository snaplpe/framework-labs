'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import Link from 'next/link';
import ThemeToggle from '@/components/theme/ThemeToggle';
import { KINDS, MATERIALS, type Material, type PartKind } from './engine/sim';
import type { Lab as Engine, Snapshot, Tone, ViewMode } from './engine/view';
import './lab.css';

// The parts list is built from this catalogue, grouped by type. A new part is one more entry here plus its KINDS entry in the engine.
const ICONS: Record<PartKind, string> = {
  beam: 'M5 25h12v3h-4.5v7H17v3H5v-3h4.5v-7H5zM5 25 27 9h12L17 25M39 9v3L17 28M17 35l22-16v3L17 38',
  tube: 'M5 27h10v9H5zM8 30h4v3H8zM5 27 27 11h10L15 27M37 11v9L15 36',
  plank: 'M4 25 28 11l12 6-24 14zM4 25v4l12 6v-4M16 35l24-14v-4',
  ply: 'M3 23 25 8l16 8-22 15zM3 23v5l16 8v-5M19 36l22-15v-5M3 25.5l16 8 22-15',
  sheet: 'M3 24 25 9l16 8-22 15zM3 24v2l16 8v-2M19 34l22-15v-2',
  block: 'M22 6 37 13.5 22 21 7 13.5zM7 13.5v16L22 37V21M37 13.5v16L22 37',
};
// which baked colour map each card shows a patch of: [file, background-size, background-position]
const SWATCH: Record<PartKind, [string, string, string]> = {
  beam: ['steel', '900% auto', '30% 40%'],
  tube: ['aluminium', '900% auto', '40% 50%'],
  plank: ['timber', '1400% auto', '21% 78%'],
  ply: ['plywood', '700% auto', '50% 40%'],
  sheet: ['drywall', '400% auto', '30% 90%'],
  block: ['concrete', '260% auto', '30% 30%'],
};
const GROUPS: { name: string; note: string; kinds: PartKind[] }[] = [
  { name: 'Structure', note: 'spans between supports', kinds: ['beam', 'tube', 'plank'] },
  { name: 'Panels', note: 'thin sheets that sag', kinds: ['ply', 'sheet'] },
  { name: 'Loads', note: 'dead weight to stack', kinds: ['block'] },
];
const COUNT = GROUPS.reduce((n, g) => n + g.kinds.length, 0);

function facts(kind: PartKind) {
  if (kind === 'block') {
    const K = KINDS.block, m: Material = MATERIALS[K.material];
    return { label: K.label, material: m.name, size: `${K.size} m cube`, mass: K.size ** 3 * m.density, limit: `crushes ${m.strength / 1e6} MPa` };
  }
  const K = KINDS[kind], m: Material = MATERIALS[K.material], s = K.section;
  return { label: K.label, material: m.name, size: s.hz * 2 > 0.6 ? `${K.L} × ${s.hz * 2} m` : `${K.L.toFixed(1)} m`, mass: s.A * K.L * m.density,
    limit: `${m.brittle ? 'snaps' : 'yields'} ${m.strength / 1e6} MPa` };
}

const VIEWS: { id: ViewMode; label: string; hint: string }[] = [
  { id: 'material', label: 'Materials', hint: 'Show the real surfaces' },
  { id: 'util', label: 'Stress', hint: 'Colour every part by how much of its strength is in use' },
  { id: 'tension', label: 'Tension', hint: 'Show where each part is being stretched (red) or squeezed (blue)' },
];
const TURNS: { mode: 'yaw' | 'roll' | 'pitch'; deg: number; label: string; key: string; title: string }[] = [
  { mode: 'yaw', deg: 15, label: '↺ 15°', key: 'Q', title: 'Turn 15° anticlockwise' },
  { mode: 'yaw', deg: -15, label: '↻ 15°', key: 'E', title: 'Turn 15° clockwise' },
  { mode: 'yaw', deg: 90, label: 'Turn 90°', key: 'R', title: 'Turn a quarter turn' },
  { mode: 'roll', deg: 90, label: 'Flip on edge', key: 'F', title: 'Roll a quarter turn about its length' },
  { mode: 'pitch', deg: 90, label: 'Stand up', key: 'T', title: 'Tip it upright, or lay it back down' },
];

const EMPTY: Snapshot = { count: 0, selected: null, inspector: null, weak: [], tension: [] };

export default function Lab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pinsRef = useRef<HTMLDivElement>(null);
  const paletteRef = useRef<HTMLElement>(null);
  const engine = useRef<Engine | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [snap, setSnap] = useState<Snapshot>(EMPTY);
  const [view, setView] = useState<ViewMode>('material');
  const [pins, setPins] = useState(true);
  const [library, setLibrary] = useState<'Custom' | 'Prebuilt'>('Custom');
  const [group, setGroup] = useState('All');
  const [toasts, setToasts] = useState<{ id: number; text: string; tone: Tone }[]>([]);
  const toastId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current, pinLayer = pinsRef.current;
    if (!canvas || !pinLayer) return;
    import('./engine/view')
      .then(({ createLab }) => createLab({
        canvas, pins: pinLayer, palette: () => paletteRef.current,
        onState: (s) => { if (!cancelled) setSnap(s); },
        onToast: (text, tone) => {
          if (cancelled) return;
          const id = ++toastId.current;
          setToasts((t) => [...t.slice(-2), { id, text, tone }]);
          setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
        },
      }))
      .then((lab) => {
        if (cancelled) { lab.dispose(); return; }
        engine.current = lab;
        if (new URLSearchParams(window.location.search).get('view') === 'stress') { lab.setView('util'); setView('util'); }
        setPhase('ready');
      })
      .catch(() => { if (!cancelled) setPhase('failed'); });
    return () => { cancelled = true; engine.current?.dispose(); engine.current = null; };
  }, []);

  const chooseView = (m: ViewMode) => { setView(m); engine.current?.setView(m); };
  const togglePins = () => { const on = !pins; setPins(on); engine.current?.setPins(on); };
  const grab = useCallback((kind: PartKind, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !engine.current) return;
    e.preventDefault();
    engine.current.spawn(kind, { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, target: e.currentTarget });
  }, []);

  const insp = snap.inspector;
  const list = view === 'tension' ? snap.tension : snap.weak;

  return (
    <div className="lab">
      <canvas ref={canvasRef} className="lab-view" aria-label="3D platform. Drag parts onto it; drag empty space to orbit." />
      <div ref={pinsRef} className="lab-pins" aria-hidden />

      <header className="lab-title">
        <Link href="/" className="lab-mark" aria-label="Framework Labs start page">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
            <path d="M12 2.5 20 7v10l-8 4.5L4 17V7z" /><path d="M12 12 4 7M12 12l8-5M12 12v9.5" />
          </svg>
        </Link>
        <div>
          <h1>Create <span>·</span> 3D Lab <em>Testing</em></h1>
          <p>8 × 6 m platform · live physics · beam-theory stress</p>
        </div>
      </header>

      <aside ref={paletteRef} className="lab-palette lab-panel" aria-label="Parts">
        <div className="lab-pal-head"><h2>Parts</h2><span>{library === 'Custom' ? `${COUNT} models` : ''}</span></div>
        <div className="lab-tabs lab-tabs-top" role="group" aria-label="Library">
          {(['Custom', 'Prebuilt'] as const).map((n) => <button key={n} type="button" aria-pressed={library === n} onClick={() => setLibrary(n)}>{n}</button>)}
        </div>
        {library === 'Custom' ? (
          <>
            <div className="lab-tabs" role="group" aria-label="Part type">
              {['All', ...GROUPS.map((g) => g.name)].map((n) => <button key={n} type="button" aria-pressed={group === n} onClick={() => setGroup(n)}>{n}</button>)}
            </div>
            <div className="lab-pal-list">
              {GROUPS.filter((g) => group === 'All' || g.name === group).map((g) => (
                <section key={g.name} className="lab-group">
                  <h3>{g.name}<small>{g.note}</small></h3>
                  {g.kinds.map((k) => {
                    const f = facts(k), [file, size, at] = SWATCH[k];
                    return (
                      <button key={k} type="button" className="lab-part" data-kind={k} onPointerDown={(e) => grab(k, e)} title={`${f.label}: ${f.material}`}>
                        <span className="lab-ico"><svg viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden><path d={ICONS[k]} /></svg></span>
                        <span>
                          <b><i style={{ backgroundImage: `url(/textures/lab/${file}_color.webp)`, backgroundSize: size, backgroundPosition: at }} />{f.label}</b>
                          <span className="lab-chips"><span>{f.size}</span><span>{Math.round(f.mass)} kg</span><span className="is-limit">{f.limit}</span></span>
                        </span>
                      </button>
                    );
                  })}
                </section>
              ))}
            </div>
            <p className="lab-pal-foot">Drag a part onto the platform. It turns solid when you let go. Drop it back here to remove it.</p>
          </>
        ) : (
          <div className="lab-empty">
            <svg viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden><path d="M6 30 22 21l16 9M6 30v-9l16-9 16 9v9M6 21l16 9 16-9M22 12v9" /></svg>
            <p><b>Prebuilt is empty for now</b>Ready-made walls, floors and other assemblies will live here. You will drop them in like any part.</p>
          </div>
        )}
      </aside>

      <div className="lab-side">
        <div className="lab-top">
          <Link href="/" className="lab-home">← Start page</Link>
          <ThemeToggle />
        </div>
        <div className="lab-tools lab-panel">
          <div className="lab-tabs" role="group" aria-label="What to show">
            {VIEWS.map((v) => <button key={v.id} type="button" aria-pressed={view === v.id} title={v.hint} onClick={() => chooseView(v.id)}>{v.label}</button>)}
          </div>
          <div className="lab-tool-row">
            <button type="button" className="lab-tool" aria-pressed={pins} onClick={togglePins} disabled={view === 'tension'} title="Pin the three most loaded points in the scene"><i />Weak points</button>
            <button type="button" className="lab-tool" onClick={() => engine.current?.reset()}>Reset scene</button>
            <button type="button" className="lab-tool" onClick={() => engine.current?.clear()}>Clear all</button>
          </div>
        </div>

        <section className="lab-inspect lab-panel">
          <p className="lab-eyebrow">{insp ? insp.eyebrow : 'Selected part'}</p>
          <h2>{insp ? insp.name : 'Nothing placed'}</h2>
          <span className={`lab-status tone-${insp ? insp.tone : 'ok'}`}>{insp ? insp.status : 'Drag a part onto the platform'}</span>
          <div className={`lab-meter tone-${insp ? insp.tone : 'ok'}`}><div style={{ width: `${(insp ? insp.used : 0) * 100}%` }} /></div>
          <dl>{insp?.rows.map((r) => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}</dl>
        </section>

        {(view === 'tension' || pins) && (
          <section className="lab-weak lab-panel">
            <p className="lab-eyebrow">{view === 'tension' ? 'Highest tension · share of strength' : 'Weak points · highest first'}</p>
            {list.length ? (
              <ol>
                {list.map((w, i) => (
                  <li key={i}><em>{i + 1}</em><div><b>{w.label}</b><small>{'mpa' in w ? `${w.mpa} MPa · ${w.where}` : w.where}</small></div><strong className={`tone-${w.tone}`}>{w.pct}%</strong></li>
                ))}
              </ol>
            ) : (
              <p className="lab-none">{view === 'tension' ? 'Nothing is being stretched yet. Bridge a plank across two blocks and load it: its underside goes into tension.' : 'Nothing is under meaningful stress. Bridge a plank across two blocks and load it.'}</p>
            )}
          </section>
        )}

        <section className="lab-legend lab-panel">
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
        </section>
      </div>

      <div className="lab-toasts" role="status" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`lab-toast lab-panel tone-${t.tone}`}>{t.text}</div>)}
      </div>

      <div className="lab-partbar lab-panel" role="group" aria-label="Rotate the selected part">
        <span>{snap.selected ?? 'Click a part to select it'}</span>
        {TURNS.map((t) => (
          <button key={t.label} type="button" title={t.title} disabled={!snap.selected} onClick={() => engine.current?.turn(t.mode, t.deg)}>{t.label} <kbd>{t.key}</kbd></button>
        ))}
        <button type="button" className="is-remove" title="Remove this part" disabled={!snap.selected} onClick={() => engine.current?.removeSelected()}>Remove <kbd>Del</kbd></button>
      </div>

      {phase !== 'ready' && (
        <div className="lab-loading" role="status">
          {phase === 'loading' ? 'Starting physics…' : 'The 3D Lab could not start in this browser. Reload the page, or open it in a current version of Chrome, Edge, Firefox or Safari.'}
        </div>
      )}
    </div>
  );
}
