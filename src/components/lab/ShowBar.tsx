'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Lab as Engine, Snapshot } from './engine/view';
import { cards, VAULT_V, type Card } from './engine/vault';
import type { ShowInfo } from './engine/replay';

// A disaster is worked out before it is shown. Until enough of it is there, this is what stands in front of the scene; while it plays, the row of buttons for time; and at the end, what to do next.
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const ICON = {
  vs: 'M4.500 5.500h6v13h-6zM13.500 5.500h6v13h-6z',
  cam: 'M4 8.500h9.500a1.500 1.500 0 0 1 1.500 1.500v6a1.500 1.500 0 0 1-1.500 1.500H4a1.500 1.500 0 0 1-1.500-1.500v-6A1.500 1.500 0 0 1 4 8.500zM15 11.500l5.500-3v9l-5.500-3', rec: 'M12 7.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9z',
  back5: 'M12 6.200a6.800 6.800 0 1 1-6.300 4.300M12 3.200 8.800 6.200 12 9.200', fwd5: 'M12 6.200a6.800 6.800 0 1 0 6.300 4.300M12 3.200l3.200 3L12 9.200', speed: 'M4.500 16.500a8 8 0 1 1 15 0M12 13.500l3.600-4.600',
  pause: 'M8.500 5.500v13M15.500 5.500v13', play: 'M8 5.500v13l10.500-6.500z', back: 'M11.500 6 5 12l6.500 6M19 6l-6.500 6 6.500 6', end: 'M6 5.500v13l9.500-6.500zM18 5.500v13',
  close: 'M6.500 6.500l11 11M17.500 6.500l-11 11', keep: 'M7 4.500h10v15l-5-3.800-5 3.800z', again: 'M4.500 12a7.500 7.500 0 1 0 2.400-5.500M4.500 4.500V9H9', reset: 'M8.500 5 4 9.500 8.500 14M4 9.500h10a5.500 5.500 0 0 1 0 11h-3',
};
// The mark of the site, a cube seen from a corner, put up edge by edge like a frame: the ground first, then the posts, then the roof.
const EDGES = ['M4 17 12 21.500', 'M20 17 12 21.500', 'M4 17V7', 'M20 17V7', 'M12 21.500V12', 'M4 7l8 5', 'M20 7l-8 5', 'M4 7l8-4.500', 'M20 7l-8-4.500'];
export function Cube({ share, size = 76 }: { share: number; size?: number }) {
  const n = EDGES.length;
  return (
    <svg className="lab-cube" width={size} height={size} viewBox="0 0 24 24" fill="none" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      {EDGES.map((d) => <path key={`t${d}`} d={d} className="lab-cube-track" />)}
      {EDGES.map((d, i) => { const k = Math.min(1, Math.max(0, share * n - i)); return k > 0 ? <path key={d} d={d} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - k} className="lab-cube-edge" /> : null; })}
    </svg>
  );
}
const left = (s: number | null) => (s === null ? 'Working out the time left' : s < 1.5 ? 'Almost there' : s < 60 ? `About ${Math.max(1, Math.round(s))} seconds left` : `About ${Math.round(s / 60)} min left`);

export function ShowLoading({ info, cancel }: { info: ShowInfo; cancel(): void }) {
  const pct = Math.round(info.share * 100), small = info.state !== 'loading';
  return (
    <div className="lab-loading" data-small={small || undefined} role="status" aria-live="polite">
      <div className="lab-loading-box">
        <Cube share={info.state === 'ending' ? 1 : info.share} size={small ? 44 : 76} />
        <p className="lab-loading-title">{info.state === 'ending' ? 'Loading the end' : 'Loading Disaster'}</p>
        {info.state !== 'ending' && <p className="lab-loading-pct">{pct}<span>%</span></p>}
        <div className="lab-loading-bar" data-busy={info.state === 'ending' || undefined} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={info.state === 'ending' ? undefined : pct}><i style={{ width: `${info.state === 'ending' ? 100 : pct}%` }} /></div>
        <p className="lab-loading-left">{info.state === 'ending' ? `Letting everything come to rest · ${Math.round(info.loaded)} s done` : left(info.left)}</p>
        <button type="button" onClick={cancel}>Cancel</button>
      </div>
    </div>
  );
}

// ---------- the player: a line of time to take hold of, and under it what one does with time ----------
const SPEEDS: [number, string, string][] = [[0.1, '0.1×', 'Very slow'], [0.25, '¼×', 'Slow motion'], [0.5, '½×', 'Half speed'], [1, '1×', 'As it really happens'], [2, '2×', 'Twice as fast'], [4, '4×', 'Four times as fast']];
const clock = (s: number) => { const t = Math.max(0, Math.floor(s + 1e-6)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

/** The line of time. What has been worked out is drawn in, what broke is marked on it second by second, and it can be taken hold of anywhere. */
function Timeline({ info, seek, hold, trace }: { info: ShowInfo; seek(t: number): void; hold(on: boolean): void; trace: { name: string; graph: number[] } | null }) {
  const bar = useRef<HTMLDivElement>(null), [drag, setDrag] = useState<number | null>(null), [hover, setHover] = useState<number | null>(null), due = useRef<number | null>(null), raf = useRef(0);
  const end = Math.max(info.total ?? info.loaded, 1), at = drag ?? info.at, pc = (t: number) => `${Math.min(100, Math.max(0, t / end * 100))}%`;
  const timeAt = (x: number) => { const r = bar.current!.getBoundingClientRect(); return Math.min(Math.max(info.from, Math.min(1, Math.max(0, (x - r.left) / Math.max(1, r.width))) * end), Math.max(info.from, info.loaded - 0.05)); };
  // (the picture follows the hand, but no more often than it is drawn)
  const go = (t: number) => { due.current = t; if (!raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0; const d = due.current; due.current = null; if (d !== null) seek(d); }); };
  // (while the line is held the simulation stands still, and what it shows follows the hand; let go, it plays on as it was)
  const held = useRef(false), letGo = () => { if (raf.current) { cancelAnimationFrame(raf.current); raf.current = 0; const d = due.current; due.current = null; if (d !== null) seek(d); } if (held.current) { held.current = false; hold(false); } setDrag(null); };
  useEffect(() => () => { cancelAnimationFrame(raf.current); if (held.current) { held.current = false; hold(false); } }, []);      // eslint-disable-line react-hooks/exhaustive-deps
  const top = useMemo(() => Math.max(3, ...info.marks), [info.marks, info.marks.length, info.loaded]);      // eslint-disable-line react-hooks/exhaustive-deps
  const step = (by: number) => seek(Math.min(Math.max(info.from, info.at + by), Math.max(info.from, info.loaded - 0.05)));
  return (
    <div className="lab-line">
      <span className="lab-line-t" aria-hidden>{clock(at)}</span>
      <div ref={bar} className="lab-line-bar" data-graph={trace ? '' : undefined} data-drag={drag !== null || undefined} role="slider" tabIndex={0} aria-label="Moment of the simulation" aria-valuemin={0} aria-valuemax={Math.round(end)} aria-valuenow={Math.round(at)} aria-valuetext={`${clock(at)} of ${clock(end)}`}
        onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); const t = timeAt(e.clientX); if (!held.current) { held.current = true; hold(true); } setDrag(t); go(t); }}
        onPointerMove={(e) => { const t = timeAt(e.clientX); setHover(t); if (drag !== null) { setDrag(t); go(t); } }}
        onPointerUp={letGo} onPointerCancel={letGo} onLostPointerCapture={letGo} onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => { if (e.key === 'Home') { e.preventDefault(); seek(info.from); } else if (e.key === 'End') { e.preventDefault(); step(1e9); } else if (e.key === 'PageUp') { e.preventDefault(); step(30); } else if (e.key === 'PageDown') { e.preventDefault(); step(-30); } }}>
        <div className="lab-line-track">
          <i className="lab-line-loaded" style={{ width: pc(info.loaded) }} />
          {info.from > 0.05 && <i className="lab-line-gone" style={{ width: pc(info.from) }} title="The start of this long simulation is no longer kept" />}
          <i className="lab-line-done" style={{ width: pc(at) }} />
        </div>
        <div className="lab-line-marks" aria-hidden>{info.marks.map((n, k) => (n > 0 && k < end ? <i key={k} style={{ left: pc(k), width: `max(2px, ${100 / end}%)`, opacity: 0.35 + 0.65 * Math.min(1, n / top) }} /> : null))}</div>
        <b className="lab-line-thumb" style={{ left: pc(at) }} />
        {trace && trace.graph.length > 1 && (() => {      // (how much of its strength the watched part had in use, second by second, on the same line of time)
          const g = trace.graph, top = Math.max(0.02, Math.min(4, Math.max(...g) * 1.15)), y = (u: number) => 100 - Math.min(100, u / top * 100), x = (k: number) => Math.min(100, (k + 0.5) / end * 100);
          const pts = g.map((u, k) => `${x(k).toFixed(2)},${y(u).toFixed(1)}`).join(' ');
          return <svg className="lab-line-graph" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><polygon points={`${x(0).toFixed(2)},100 ${pts} ${x(g.length - 1).toFixed(2)},100`} /><polyline points={pts} />{top >= 1 && <line x1="0" x2="100" y1={y(1)} y2={y(1)} />}</svg>;
        })()}
        {hover !== null && <span className="lab-line-tip" style={{ left: pc(drag ?? hover) }}>{clock(drag ?? hover)}{(info.marks[Math.floor(drag ?? hover)] ?? 0) > 0 ? ` · ${info.marks[Math.floor(drag ?? hover)]} broke` : ''}{trace && trace.graph[Math.floor(drag ?? hover)] !== undefined ? ` · ${Math.round(trace.graph[Math.floor(drag ?? hover)] * 100)}% in use` : ''}</span>}
      </div>
      <span className="lab-line-t lab-line-end" aria-hidden title={info.total === null ? 'Still being worked out: this much is ready' : 'How long the simulation is'}>{clock(end)}{info.total === null && <em>+</em>}</span>
    </div>
  );
}

function Speed({ tempo, set }: { tempo: number; set(x: number): void }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLSpanElement>(null), now = tempo || 1, label = SPEEDS.find(([x]) => x === now)?.[1] ?? `${now}×`;
  useEffect(() => {
    if (!open) return; const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); box.current?.querySelector('button')?.blur(); } };
    window.addEventListener('pointerdown', out, true); window.addEventListener('keydown', key, true); return () => { window.removeEventListener('pointerdown', out, true); window.removeEventListener('keydown', key, true); };
  }, [open]);
  return (
    <span className="lab-speed" ref={box}>
      <button type="button" className="lab-speed-now" data-off={now === 1 || undefined} aria-haspopup="menu" aria-expanded={open} title="Playback speed" onClick={() => setOpen((v) => !v)}><Icon d={ICON.speed} />{label}</button>
      {open && <span className="lab-speed-menu lab-panel" role="menu">
        <b>Speed</b>
        {SPEEDS.map(([x, l, what]) => <button key={x} type="button" role="menuitemradio" aria-checked={now === x} onClick={(e) => { set(x); setOpen(false); e.currentTarget.blur(); }}><span>{l}</span><small>{what}</small></button>)}
      </span>}
    </span>
  );
}

/** Before and after: a saved disaster of the same kind, shown beside this one. */
function Versus({ kind, versus, compare }: { kind: string | null; versus: string | null; compare(id: string | null): void }) {
  const [open, setOpen] = useState(false), [list, setList] = useState<Card[] | null>(null), box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return; void cards().then((l) => setList(l.filter((c) => c.saved && c.whole && c.v === VAULT_V && (!kind || c.kind === kind))), () => setList([]));
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('pointerdown', out, true); window.addEventListener('keydown', key, true); return () => { window.removeEventListener('pointerdown', out, true); window.removeEventListener('keydown', key, true); };
  }, [open, kind]);
  if (versus) return <button type="button" className="lab-speed-now lab-vs-on" aria-pressed onClick={() => compare(null)} title="Stop comparing: back to one picture" aria-label="Stop comparing"><Icon d={ICON.vs} /></button>;
  return (
    <span className="lab-speed lab-cam lab-vs" ref={box}>
      <button type="button" className="lab-speed-now" data-off="" aria-haspopup="menu" aria-expanded={open} title="Before and after: show a saved disaster beside this one" aria-label="Compare with a saved disaster" onClick={() => setOpen((v) => !v)}><Icon d={ICON.vs} /></button>
      {open && <span className="lab-speed-menu lab-cam-menu lab-panel" role="menu">
        <b>Compare with a saved disaster</b>
        {list === null ? <p className="lab-vs-note">Looking…</p> : list.length ? list.map((c) => <button key={c.id} type="button" role="menuitem" onClick={() => { setOpen(false); compare(c.id); }}><span>{c.name}</span><small>{c.parts} parts</small></button>)
          : <p className="lab-vs-note">Nothing to compare with yet. Save a disaster, change the building, run the disaster again and come back here.</p>}
        {list && list.length > 0 && <p className="lab-vs-note">The same disaster is run over what stands here now, and the two are shown side by side.</p>}
      </span>}
    </span>
  );
}

const CAMS: ['free' | 'orbit' | 'follow' | 'cuts', string, string][] = [['free', 'Free', 'You steer'], ['orbit', 'Orbit', 'Slowly round the scene'], ['follow', 'Follow', 'Stays with the selected part, or whatever is falling'], ['cuts', 'Cut', 'A new angle every 4 seconds']];
const KINDS = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
/** The camera on its own, the angles kept for it, and the film of what it sees. */
function Camera({ engine, cam, info, tempo, play }: { engine: Engine | null; cam: Snapshot['cam']; info: ShowInfo; tempo: number; play(): void }) {
  const [open, setOpen] = useState(false), [secs, setSecs] = useState<number | null>(null), box = useRef<HTMLSpanElement>(null), film = useRef<{ rec: MediaRecorder; parts: Blob[]; kind: string; from: number } | null>(null);
  useEffect(() => {
    if (!open) return; const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('pointerdown', out, true); window.addEventListener('keydown', key, true); return () => { window.removeEventListener('pointerdown', out, true); window.removeEventListener('keydown', key, true); };
  }, [open]);
  const stop = () => { const f = film.current; if (f && f.rec.state !== 'inactive') f.rec.stop(); };
  const start = () => {
    setOpen(false); const stream = engine?.film(60), kind = typeof MediaRecorder === 'undefined' ? undefined : KINDS.find((k) => MediaRecorder.isTypeSupported(k)); if (!stream || !kind) { window.alert('This browser cannot film the picture.'); return; }
    const rec = new MediaRecorder(stream, { mimeType: kind, videoBitsPerSecond: 16e6 }), f = { rec, parts: [] as Blob[], kind, from: performance.now() }; film.current = f;
    rec.ondataavailable = (e) => { if (e.data.size) f.parts.push(e.data); };
    rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); film.current = null; setSecs(null); if (!f.parts.length) return; const ext = kind.startsWith('video/mp4') ? 'mp4' : 'webm', a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(f.parts, { type: kind.split(';')[0] })); a.download = `3D Lab disaster ${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '.')}.${ext}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
    if (info.total !== null && info.at > info.total - 1) engine?.showSeek(info.from); if (!tempo) play(); rec.start(1000); setSecs(0);
  };
  // (the film stops by itself at the end of the disaster, and waits while more of it is being loaded)
  const on = secs !== null, over = on && info.total !== null && info.at >= info.total - 0.08, waiting = info.state === 'waiting';
  useEffect(() => { if (over) stop(); }, [over]);
  useEffect(() => { const r = film.current?.rec; if (!r) return; if (waiting && r.state === 'recording') r.pause(); else if (!waiting && r.state === 'paused') r.resume(); }, [waiting]);
  useEffect(() => { if (!on) return; const t = window.setInterval(() => { const f = film.current; if (f && f.rec.state === 'recording') setSecs((n) => (n ?? 0) + 0.5); }, 500); return () => window.clearInterval(t); }, [on]);
  useEffect(() => stop, []);
  if (on) return <button type="button" className="lab-rec" onClick={stop} title="Stop filming and save the video"><i />{clock(secs ?? 0)}<span>Stop</span></button>;
  return (
    <span className="lab-speed lab-cam" ref={box}>
      <button type="button" className="lab-speed-now" data-off={cam.mode === 'free' || undefined} aria-haspopup="menu" aria-expanded={open} title="Camera: let it move by itself, keep angles, film a video" aria-label="Camera" onClick={() => setOpen((v) => !v)}><Icon d={ICON.cam} />{cam.mode !== 'free' && <span className="lab-wide">{CAMS.find(([m]) => m === cam.mode)![1]}</span>}</button>
      {open && <span className="lab-speed-menu lab-cam-menu lab-panel" role="menu">
        <b>Camera</b>
        {CAMS.map(([m, l, what]) => <button key={m} type="button" role="menuitemradio" aria-checked={cam.mode === m} onClick={() => engine?.camMode(m)}><span>{l}</span><small>{what}</small></button>)}
        <b>Kept angles</b>
        <span className="lab-cam-angles">
          {Array.from({ length: cam.saved }, (_, k) => <button key={k} type="button" title={`Go to kept angle ${k + 1}`} onClick={() => engine?.camGo(k)}>{k + 1}</button>)}
          <button type="button" className="is-add" onClick={() => engine?.camSave()} title="Keep the angle the scene is seen from now. Cut goes between the kept ones (four at most)">+ Keep this angle</button>
          {cam.saved > 0 && <button type="button" className="is-clear" onClick={() => engine?.camClear()} title="Forget the kept angles">Clear</button>}
        </span>
        <b>Video</b>
        <button type="button" role="menuitem" className="lab-cam-film" onClick={start}><span><i />Film a video</span><small>{info.total !== null && info.at > info.total - 1 ? 'From the start' : 'From here'} to the end</small></button>
      </span>}
    </span>
  );
}

export function ShowBar({ engine, tempo, speed, setSpeed, pause, info, trace, cam, kind, versus, compare }: { cam: Snapshot['cam']; kind: string | null; versus: string | null; compare(id: string | null): void; engine: Engine | null; tempo: number; speed: number; setSpeed(x: number): void; pause(): void; info: ShowInfo; trace: { name: string; graph: number[] } | null }) {
  const far = Math.max(info.from, info.loaded - 0.05);
  return (
    <div className="lab-show lab-player lab-panel" role="group" aria-label="Simulation">
      <Timeline info={info} seek={(t) => engine?.showSeek(t)} hold={(on) => engine?.showHold(on)} trace={trace} />
      {trace && <p className="lab-line-cap"><i />Strength in use: {trace.name}<span>{Math.max(...trace.graph) >= 1 / 1.15 ? 'dashed line: its limit' : `highest ${Math.max(...trace.graph) < 0.0995 ? (Math.max(...trace.graph) * 100).toFixed(1) : Math.round(Math.max(...trace.graph) * 100)}% of its limit`}</span></p>}
      <div className="lab-player-row">
        <button type="button" className="lab-ic" onClick={() => engine?.showBack(5)} disabled={info.at - info.from < 0.05} title="Back 5 seconds (Left arrow)" aria-label="Back 5 seconds"><Icon d={ICON.back5} /><em>5</em></button>
        <button type="button" className="is-main" onClick={pause} aria-pressed={!tempo} title={tempo ? 'Pause (Space)' : 'Play (Space)'}><Icon d={tempo ? ICON.pause : ICON.play} /><span>{tempo ? 'Pause' : 'Play'}</span></button>
        <button type="button" className="lab-ic" onClick={() => engine?.showSeek(Math.min(info.at + 5, far))} disabled={info.at >= far - 0.2} title="Forward 5 seconds (Right arrow)" aria-label="Forward 5 seconds"><Icon d={ICON.fwd5} /><em>5</em></button>
        <Speed tempo={speed} set={setSpeed} />
        <Camera engine={engine} cam={cam} info={info} tempo={tempo} play={pause} />
        <Versus kind={kind} versus={versus} compare={compare} />
        {info.state === 'waiting' && <span className="lab-player-wait" role="status"><i />Loading more</span>}
        <span className="lab-player-gap" />
        <button type="button" onClick={() => void engine?.showSave()} disabled={info.saved || info.saving !== null} title={info.saved ? 'This disaster is saved' : 'Keep this disaster to play again any time. It goes to the Projects tab'}><Icon d={ICON.keep} /><span>{info.saving !== null ? `Saving ${Math.round(info.saving * 100)}%` : info.saved ? 'Saved' : 'Save'}</span></button>
        <button type="button" onClick={() => engine?.showEnd()} title="Go to the end, when everything has come to rest, and carry on building from there"><Icon d={ICON.end} /><span className="lab-wide">End of Simulation</span><span className="lab-mid">End</span></button>
        <button type="button" className="lab-player-close" onClick={() => engine?.showClose()} title="Leave the simulation. Everything is put back as it was before"><Icon d={ICON.close} /><span className="lab-wide">Close Simulation</span><span className="lab-mid">Close</span></button>
      </div>
    </div>
  );
}

export function EndBar({ engine, title, hide }: { engine: Engine | null; title: string; hide(): void }) {
  const [kept, setKept] = useState<'no' | 'busy' | 'yes'>('no');
  return (
    <div className="lab-time lab-show lab-endbar lab-panel" role="group" aria-label="After the simulation">
      <span className="lab-show-note">End of {title.toLowerCase()}</span>
      <button type="button" disabled={kept !== 'no'} onClick={() => { setKept('busy'); void engine?.showSave().then((ok) => setKept(ok ? 'yes' : 'no'), () => setKept('no')); }} title="Keep this disaster to play again any time. It goes to the Projects tab"><Icon d={ICON.keep} />{kept === 'busy' ? 'Saving…' : kept === 'yes' ? 'Saved' : 'Save disaster'}</button>
      <button type="button" onClick={() => engine?.showAgain()} title="Run this disaster again from the start"><Icon d={ICON.again} />Replay</button>
      <button type="button" onClick={() => engine?.reset()} title="Put everything back as it was before the simulation"><Icon d={ICON.reset} />Reset Prior to Simulation</button>
      <button type="button" className="lab-x" aria-label="Hide" onClick={hide}>×</button>
    </div>
  );
}
