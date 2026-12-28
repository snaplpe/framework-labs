'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Lab as Engine } from './engine/view';
import { pack, unpack } from './engine/keep';
import { LAST, NOW, cards, drop, put, rename, scene, type Card } from './store';
import { PLACES } from './places/index';
import SavedDisasters from './SavedDisasters';

// The Projects tab: keep the scene under a name, open one again, and take one along as a file.
export interface Current { id: string; name: string }
export const ago = (t: number) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : s < 172800 ? 'yesterday' : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
const placeName = (id: string | null) => (id ? PLACES.find((p) => p.id === id)?.name ?? '' : ''), many = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'part' : 'parts'}`;

/** Puts the scene by under this id. Gives back whether it is how it stood before a disaster (rubble is not kept). */
export async function keepScene(engine: Engine, id: string, name: string): Promise<{ wreck: boolean; parts: number }> {
  const s = engine.scene(), p = pack(s.state, { name, place: s.place, hour: s.hour }); await put({ id, name, at: Date.now(), parts: p.parts.length, place: s.place, thumb: engine.still(320, 200) }, JSON.stringify(p)); return { wreck: s.wreck, parts: p.parts.length };
}
export async function openScene(engine: Engine, id: string) { const { state, about } = unpack(await scene(id)); await engine.open(state, about.name, about.place, about.hour); }
export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const save = (name: string, text: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = `${name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'Project'}.lab.json`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); };

export default function ProjectPanel({ engine, current, setCurrent, busy, say, focus }: { engine: Engine | null; current: Current | null; setCurrent(c: Current | null): void; busy: boolean; say(text: string, tone?: 'ok' | 'bad' | 'warn'): void; focus: number }) {
  const [list, setList] = useState<Card[] | null>(null), [name, setName] = useState(''), [asked, setAsked] = useState<string | null>(null), [naming, setNaming] = useState<{ id: string; name: string } | null>(null), [doing, setDoing] = useState(false), [off, setOff] = useState(false), field = useRef<HTMLInputElement>(null), file = useRef<HTMLInputElement>(null);
  const look = useCallback(() => cards().then((l) => setList(l.filter((c) => c.id !== NOW)), () => { setOff(true); setList([]); }), []);
  useEffect(() => { void look(); }, [look]); useEffect(() => { setName(current?.name ?? ''); }, [current]); useEffect(() => { if (focus) { field.current?.focus(); field.current?.select(); } }, [focus]);
  const work = async (f: () => Promise<void>) => { if (!engine || doing) return; setDoing(true); try { await f(); } catch (e) { say(e instanceof Error && e.message ? e.message : 'That did not work.', 'bad'); } finally { setDoing(false); void look(); } };
  const fresh = () => { const had = new Set((list ?? []).map((c) => c.name)); let n = 1; while (had.has(`Project ${n}`)) n++; return `Project ${n}`; };
  // (two projects do not get the same name: the second “House” is “House 2”)
  const own = (n: string) => { const had = new Set((list ?? []).map((c) => c.name)); if (!had.has(n)) return n; const root = n.replace(/ \d{1,3}$/, ''); let k = 2; while (had.has(`${root} ${k}`)) k++; return `${root} ${k}`; };
  const keep = (anew: boolean) => work(async () => { field.current?.blur(); const c = !anew && current ? { id: current.id, name: name.trim() || current.name } : { id: newId(), name: own(name.trim() || fresh()) }, r = await keepScene(engine!, c.id, c.name); setCurrent(c); say(r.wreck ? `Saved “${c.name}” as it stood before the disaster.` : `Saved “${c.name}”.`); });
  const open = (c: Card) => work(async () => { await openScene(engine!, c.id); setCurrent(c.id === LAST ? null : { id: c.id, name: c.name }); say(`Opened ${c.id === LAST ? 'your last scene' : `“${c.name}”`}. Undo takes you back.`); });
  const bring = (f: File | undefined) => { if (!f) return; void work(async () => { if (f.size > 40e6) throw new Error('This file is far too large to be a project.'); const { state, about } = unpack(await f.text()); await engine!.open(state, about.name, about.place, about.hour); setCurrent(null); setName(about.name); say(`Opened “${about.name}” from a file. Save it to keep it here.`); }); };
  const mine = (list ?? []).filter((c) => c.id !== LAST), last = list?.find((c) => c.id === LAST);
  const card = (c: Card, label: string) => (
    <li key={c.id} data-on={current?.id === c.id || undefined}>
      <button type="button" className="lab-proj-open" disabled={busy || doing || !engine} onClick={() => open(c)} title={`Open ${label}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {c.thumb ? <img src={c.thumb} alt="" draggable={false} /> : <span aria-hidden />}
        <span><b>{label}</b><small>{[many(c.parts), placeName(c.place), ago(c.at)].filter(Boolean).join(' · ')}</small></span>
      </button>
      {naming?.id === c.id ? (
        <form className="lab-proj-row" onSubmit={(e) => { e.preventDefault(); const n = naming.name.trim(); setNaming(null); if (n && n !== c.name) void work(async () => { await rename(c.id, n); if (current?.id === c.id) setCurrent({ id: c.id, name: n }); }); }}>
          <input className="lab-search" autoFocus value={naming.name} maxLength={80} aria-label="New name" onChange={(e) => setNaming({ id: c.id, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(null); } }} /><button type="submit" className="lab-tool">Rename</button>
        </form>
      ) : asked === c.id ? (
        <div className="lab-proj-row"><span>Delete it for good?</span><button type="button" className="lab-tool is-danger" onClick={() => { setAsked(null); void work(async () => { await drop(c.id); if (current?.id === c.id) setCurrent(null); }); }}>Delete</button><button type="button" className="lab-tool" onClick={() => setAsked(null)}>Keep it</button></div>
      ) : (
        <div className="lab-proj-row">
          {c.id !== LAST && <button type="button" className="lab-tool" onClick={() => setNaming({ id: c.id, name: c.name })}>Rename</button>}
          <button type="button" className="lab-tool" disabled={doing} onClick={() => work(async () => save(label, await scene(c.id)))}>Download</button>
          {c.id !== LAST && <button type="button" className="lab-tool" onClick={() => setAsked(c.id)}>Delete</button>}
        </div>
      )}
    </li>
  );
  return (
    <>
      <form className="lab-proj-new" onSubmit={(e) => { e.preventDefault(); keep(false); }}>
        <label htmlFor="lab-proj-name">{current ? 'This project' : 'Keep this scene as'}</label>
        <input ref={field} id="lab-proj-name" className="lab-search" value={name} maxLength={80} placeholder={fresh()} onChange={(e) => setName(e.target.value)} />
        <div><button type="submit" className="lab-simulate" disabled={!engine || doing || off}>{doing ? 'One moment…' : 'Save'}</button>{current && <button type="button" className="lab-tool" disabled={doing} onClick={() => keep(true)}>Save as a new one</button>}</div>
      </form>
      <div className="lab-pal-list" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); bring(e.dataTransfer.files[0]); }}>
        {off && <p className="lab-none">This browser does not let the lab keep anything (a private window, perhaps). You can still open a project from a file.</p>}
        {last && <section className="lab-group lab-projs"><h3>Last visit</h3><ul>{card(last, 'Your last scene')}</ul></section>}
        <section className="lab-group lab-projs"><h3>Your projects{mine.length > 0 && <small>{mine.length}</small>}</h3>
          {mine.length ? <ul>{mine.map((c) => card(c, c.name))}</ul> : list && !off && <p className="lab-none">Nothing saved yet. Give this scene a name and press Save.</p>}
        </section>
        <button type="button" className="lab-tool" disabled={!engine || doing || busy} onClick={() => file.current?.click()}>Open a project from a file</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { bring(e.target.files?.[0]); e.target.value = ''; }} />
        {!off && <SavedDisasters engine={engine} busy={busy} say={say} />}
      </div>
      <p className="lab-pal-foot">Projects are kept in this browser, on this computer. Download one to take it to another, or to give it to somebody.</p>
    </>
  );
}
