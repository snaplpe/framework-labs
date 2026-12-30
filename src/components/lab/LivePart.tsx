'use client';

// The part that is watched while a disaster goes on: everything about it, changing as it happens, and what it broke into.
import { useState } from 'react';
import type { Lab as Engine, Snapshot } from './engine/view';
import type { Sheet, SheetGroup } from './engine/sheet';

type Live = NonNullable<Snapshot['live']>;
const pct = (u: number) => (u > 9.99 ? 'over 1,000%' : u > 0 && u < 0.0995 ? `${(u * 100).toFixed(1)}%` : `${Math.round(u * 100)}%`), kg = (m: number) => (m < 0.995 ? `${Math.round(m * 1000)} g` : m < 995 ? `${m < 9.95 ? m.toFixed(1) : Math.round(m)} kg` : `${(m / 1000).toFixed(1)} t`);

function Groups({ groups, open, toggle }: { groups: SheetGroup[]; open: Record<string, boolean>; toggle(id: string, on: boolean): void }) {
  return (
    <>
      {groups.map((g) => { const on = open[g.id] ?? !!g.open; return (
        <details key={g.id} className="lab-live-group" open={on} onToggle={(e) => { const now = (e.currentTarget as HTMLDetailsElement).open; if (now !== on) toggle(g.id, now); }}>
          <summary>{g.title}<small>{g.rows.length}</small></summary>
          {on && <dl>{g.rows.map((r) => <div key={r.label} title={r.hint}><dt>{r.label}</dt><dd className={r.tone ? `tone-${r.tone}` : undefined}>{r.value}</dd></div>)}</dl>}
        </details>
      ); })}
    </>
  );
}
function Meter({ s }: { s: Sheet }) {
  const top = Math.max(1.25, Math.min(3, s.peak * 1.1)), at = (u: number) => `${Math.min(100, Math.max(0, u / top * 100))}%`;
  return (
    <div className="lab-live-use">
      <div className={`lab-live-meter tone-${s.tone}`} role="img" aria-label={`${pct(s.used)} of its strength in use, ${pct(s.peak)} at most so far`}>
        <div style={{ width: at(s.used) }} /><i className="is-limit" style={{ left: at(1) }} title="Its limit: 100%" />{s.peak > s.used + 0.01 && <i className="is-peak" style={{ left: at(s.peak) }} title={`Most so far: ${pct(s.peak)}`} />}
      </div>
      <p><b className={`tone-${s.tone}`}>{pct(s.used)}</b> of its strength in use<span>most so far {pct(s.peak)}</span></p>
    </div>
  );
}

export default function LivePart({ live, engine }: { live: Live; engine: Engine | null }) {
  const [open, setOpen] = useState<Record<string, boolean>>({}), [copied, setCopied] = useState(false), toggle = (id: string, on: boolean) => setOpen((o) => ({ ...o, [id]: on }));
  const { sheet: s, pieces, whole } = live;
  const copy = async () => { try { await navigator.clipboard.writeText(engine?.sheetText() ?? ''); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* the browser said no */ } };
  return (
    <section className="lab-live lab-panel" aria-label="The part being watched">
      <header>
        <p className="lab-eyebrow">{whole ? `Piece of ${whole.name.toLowerCase()}` : 'Watching this part'}</p>
        <button type="button" className="lab-x" aria-label="Stop watching this part" title="Stop watching this part" onClick={() => engine?.pick(null)}>×</button>
        <h2>{s.name}</h2>
        <p className="lab-live-what">{s.what}</p>
        <span className={`lab-status tone-${s.tone}`}>{s.status}</span>
      </header>
      {s.groups.some((g) => g.id === 'now') && <Meter s={s} />}
      {whole?.can && <button type="button" className="lab-live-link" onClick={() => engine?.pickWhole()}>See the whole part it came off</button>}
      <Groups groups={s.groups} open={open} toggle={toggle} />
      {pieces && (
        <div className="lab-live-pieces">
          <h3>{live.gone ? (pieces.many ? 'Broken into more than 5 pieces' : pieces.count === 1 ? 'Broken: one piece is left of it' : `Broken into ${pieces.count} pieces`) : pieces.many ? 'More than 5 pieces have broken off it' : pieces.count === 1 ? 'One piece has broken off it' : `${pieces.count} pieces have broken off it`}</h3>
          {pieces.many
            ? <p className="lab-note">{pieces.count} pieces, {kg(pieces.mass)} together. That is too many to list one by one: click any piece in the picture to see everything about it.</p>
            : pieces.list.map((p) => { const id = `piece${p.id}`, on = !!open[id]; return (
              <details key={p.id} className="lab-live-piece" open={on} onToggle={(e) => { const now = (e.currentTarget as HTMLDetailsElement).open; if (now !== on) toggle(id, now); }}>
                <summary><b>{p.name}</b><em className={`tone-${p.tone}`}>{p.status}</em><span>{p.what}</span></summary>
                {on && <><Meter s={p} /><button type="button" className="lab-live-link" onClick={() => { engine?.pick(p.id); engine?.look('part'); }}>Watch this piece and go to it</button><Groups groups={p.groups} open={open} toggle={toggle} /></>}
              </details>
            ); })}
        </div>
      )}
      <footer><button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy everything as text'}</button></footer>
    </section>
  );
}
