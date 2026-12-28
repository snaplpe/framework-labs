'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Lab as Engine } from './engine/view';
import { cards, drop, fromFile, sweep, toFile, type Card } from './engine/vault';
import { ago } from './ProjectPanel';

// Disasters that were put by for later: each is the whole of one as it happened, with the building it happened to. Shown again, it is exactly what it was.
const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
export const KEPT = 'lab-kept';                    // said on the window when one has been saved, so that the list is read again

export default function SavedDisasters({ engine, busy, say }: { engine: Engine | null; busy: boolean; say(text: string, tone?: 'ok' | 'bad' | 'warn'): void }) {
  const [list, setList] = useState<Card[] | null>(null), [asked, setAsked] = useState<string | null>(null), [doing, setDoing] = useState<string | null>(null), file = useRef<HTMLInputElement>(null);
  const look = useCallback(() => cards().then((l) => setList(l.filter((c) => c.saved && c.whole)), () => setList([])), []);
  useEffect(() => { void sweep().catch(() => undefined).then(look); const again = () => void look(); window.addEventListener(KEPT, again); return () => window.removeEventListener(KEPT, again); }, [look]);
  const work = async (id: string, f: () => Promise<void>) => { if (doing) return; setDoing(id); try { await f(); } catch (e) { say(e instanceof Error && e.message ? e.message : 'That did not work.', 'bad'); } finally { setDoing(null); void look(); } };
  const down = (c: Card) => work(c.id, async () => { const b = await toFile(c.id); if (!b) throw new Error('This saved disaster is not whole any more.'); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${c.name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'Disaster'}.fldisaster`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); });
  const bring = (f: File | undefined) => { if (f) void work('file', async () => { const c = await fromFile(f, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`); say(`“${c.name}” is among your saved disasters now.`); }); };
  const total = (list ?? []).reduce((a, c) => a + c.bytes, 0);
  return (
    <section className="lab-group lab-kept"><h3>Saved disasters{!!list?.length && <small>{list.length} · {size(total)}</small>}</h3>
      {list?.length ? <ul>{list.map((c) => (
        <li key={c.id}>
          <div><b>{c.name}</b><span>{c.parts.toLocaleString('en-US')} parts · {Math.round(c.steps / 60)} s · {size(c.bytes)} · {ago(c.made)}</span></div>
          <p>
            <button type="button" className="lab-tool is-go" disabled={!engine || busy || !!doing} onClick={() => work(c.id, async () => { await engine!.playSaved(c.id); })}>Play</button>
            <button type="button" className="lab-tool" disabled={!!doing} onClick={() => down(c)}>{doing === c.id ? 'One moment…' : 'Download'}</button>
            {asked === c.id ? <button type="button" className="lab-tool is-bad" disabled={!!doing} onClick={() => { setAsked(null); void work(c.id, () => drop(c.id)); }}>Really delete</button> : <button type="button" className="lab-tool" disabled={!!doing} onClick={() => setAsked(c.id)}>Delete</button>}
          </p>
        </li>))}</ul> : list && <p className="lab-none">None yet. While a disaster plays, or at its end, press Save disaster.</p>}
      <button type="button" className="lab-tool" disabled={!!doing} onClick={() => file.current?.click()}>Open a saved disaster from a file</button>
      <input ref={file} type="file" accept=".fldisaster" hidden onChange={(e) => { bring(e.target.files?.[0]); e.target.value = ''; }} />
    </section>
  );
}
