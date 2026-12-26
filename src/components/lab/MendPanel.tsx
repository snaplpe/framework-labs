'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import type { FixState } from './engine/doctor';
import type { Lab as Engine, Snapshot } from './engine/view';

export const WRENCH = 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z';
export const Wrench = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={WRENCH} /></svg>;
const Tick = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const count = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'thing' : 'things'} gave way`;

/** What comes up when a disaster is over and something gave way. */
export function FixBar({ title, found, open, hide }: { title: string; found: number; open(): void; hide(): void }) {
  return (
    <div className="lab-fixbar lab-panel" role="status">
      <p><b>{title} is over.</b> {count(found)}.</p>
      <button type="button" className="lab-sim-go" onClick={open} title="Find out what was too weak, and put it right"><Wrench />Auto fix</button>
      <button type="button" className="lab-x" onClick={hide} aria-label="Not now">×</button>
    </div>
  );
}

/** Auto fix: what was too weak, first things first, what would put it right, and what that is worth. */
export default function MendPanel({ engine, fix, hazard }: { engine: Engine | null; fix: FixState; hazard: Snapshot['hazard'] }) {
  const row = useRef<HTMLLIElement>(null), a = engine?.autofix;
  useEffect(() => { row.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [fix.active]);
  const head = (title: string, sub: ReactNode) => (
    <header>
      <div><p className="lab-eyebrow">Auto fix</p><h2>{title}</h2><p className="lab-fix-sub">{sub}</p></div>
      <button type="button" className="lab-x" onClick={() => a?.close()} aria-label="Close Auto fix">×</button>
    </header>
  );
  if (fix.phase === 'scan') return <section className="lab-fix lab-panel" aria-label="Auto fix">{head('Looking it over', `${fix.title}. ${count(fix.before)}.`)}<div className="lab-scan" role="progressbar" aria-label="Going over every fixing"><i /></div></section>;
  if (fix.phase === 'again') return (
    <section className="lab-fix lab-panel" aria-label="Auto fix">
      <header><div><p className="lab-eyebrow">The same again, with the repairs in</p><h2>{fix.title}</h2></div></header>
      {hazard && <dl>{hazard.readout.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      <button type="button" className="lab-sim-go is-stop" onClick={() => engine?.stopSimulation()}>Stop</button>
    </section>
  );
  if (fix.phase === 'result') {
    const now = fix.after ?? 0, top = Math.max(1, fix.before, now), much = fix.before > 20 && now > 0.55 * fix.before;
    return (
      <section className="lab-fix lab-panel" aria-label="Auto fix">
        {head(now === 0 ? 'Nothing gave way this time' : now < fix.before ? `${now.toLocaleString('en-US')} instead of ${fix.before.toLocaleString('en-US')}` : 'It was too much for it', fix.title)}
        <div className="lab-versus">
          <div><span>Before</span><i style={{ width: `${Math.max(1.5, 100 * fix.before / top)}%` }} /><b>{fix.before.toLocaleString('en-US')}</b></div>
          <div data-now><span>Repaired</span><i style={{ width: `${Math.max(1.5, 100 * now / top)}%` }} /><b>{now.toLocaleString('en-US')}</b></div>
        </div>
        <p className="lab-fix-sub">{much ? 'Things that gave way, in the same disaster. This one is more than repairs can take: what stands up to it is a different building, lower, heavier or somewhere else.' : 'Things that gave way, in the same disaster at the same strength.'}</p>
        <div className="lab-fix-foot">
          {now > 0 && <button type="button" className="lab-sim-go" onClick={() => a?.open()}><Wrench />Fix what is left</button>}
          <button type="button" className={`lab-sim-go${now > 0 ? ' is-stop' : ''}`} onClick={() => { a?.close(); engine?.reset(); }}>{now > 0 ? 'Leave it, and put the scene back' : 'Done, and put the scene back'}</button>
        </div>
      </section>
    );
  }
  const done = fix.items.length - fix.left;
  return (
    <section className="lab-fix lab-panel" aria-label="Auto fix">
      {head(fix.items.length === 1 ? 'One weak spot' : `${fix.items.length} weak spots`, <>{fix.title}: {count(fix.before)}. <span>The scene is back to how it stood before, and what went first is at the top.</span></>)}
      <ol>
        {fix.items.map((x) => {
          const on = fix.active === x.id; return (
            <li key={x.id} ref={on ? row : undefined} data-on={on || undefined} data-state={x.done ? 'done' : x.held ? 'held' : 'bad'}>
              <button type="button" className="lab-fix-row" aria-expanded={on} onClick={() => a?.point(on ? null : x.id, true)}><em>{x.done ? <Tick /> : x.id + 1}</em><b>{x.title}</b><small>{x.done ? 'fixed' : x.went}</small></button>
              {on && <div className="lab-fix-more">
                <p>{x.why}</p>
                <p data-cure><Wrench /><span>{x.cure}</span></p>
                {x.done ? <button type="button" className="lab-tool" onClick={() => a?.undo(x.id)}>Take it out again</button> : <button type="button" className="lab-sim-go" onClick={() => a?.mend(x.id)}>Fix this</button>}
              </div>}
            </li>
          );
        })}
      </ol>
      <div className="lab-fix-foot">
        {fix.left > 0 && <button type="button" className="lab-sim-go" onClick={() => a?.mend(null)}><Wrench />{done ? `Fix the other ${fix.left === 1 ? 'one' : fix.left}` : fix.left === 1 ? 'Fix it' : `Fix all ${fix.left}`}</button>}
        {done > 0 && <button type="button" className={`lab-sim-go${fix.left > 0 ? ' is-stop' : ''}`} onClick={() => a?.again()}>Run the same one again</button>}
      </div>
    </section>
  );
}
