'use client';

import { useState } from 'react';
import type { Lab as Engine } from './engine/view';
import type { ShowInfo } from './engine/replay';

// A disaster is worked out before it is shown. Until enough of it is there, this is what stands in front of the scene; while it plays, the row of buttons for time; and at the end, what to do next.
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const ICON = {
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

const SPEEDS: [number, string][] = [[1, '1×'], [0.5, '½×'], [0.25, '¼×'], [0.1, '0.1×']];
export function ShowBar({ engine, tempo, pause, info }: { engine: Engine | null; tempo: number; pause(): void; info: ShowInfo }) {
  return (
    <div className="lab-time lab-show lab-panel" role="group" aria-label="Simulation">
      <button type="button" onClick={() => engine?.showBack(5)} disabled={info.at < 0.05} title="Go back 5 seconds (Left arrow)"><Icon d={ICON.back} />5 sec</button>
      <button type="button" className="is-main" onClick={pause} aria-pressed={!tempo} title={tempo ? 'Pause (Space)' : 'Play (Space)'}><Icon d={tempo ? ICON.pause : ICON.play} />{tempo ? 'Pause' : 'Play'}<kbd>Space</kbd></button>
      <span className="lab-tabs">{SPEEDS.map(([x, l]) => <button key={x} type="button" aria-pressed={(tempo || 1) === x && tempo !== 0} title={x === 1 ? 'As fast as it really happens' : `Slow motion, ${l}`} onClick={() => engine?.setTempo(x)}>{l}</button>)}</span>
      <i />
      <button type="button" onClick={() => void engine?.showSave()} disabled={info.saved || info.saving !== null} title={info.saved ? 'This disaster is saved' : 'Keep this disaster to play again any time. It goes to the Projects tab'}><Icon d={ICON.keep} />{info.saving !== null ? `Saving ${Math.round(info.saving * 100)}%` : info.saved ? 'Saved' : 'Save'}</button>
      <button type="button" onClick={() => engine?.showEnd()} title="Go to the end, when everything has come to rest, and carry on building from there"><Icon d={ICON.end} />End of Simulation</button>
      <button type="button" onClick={() => engine?.showClose()} title="Leave the simulation. Everything is put back as it was before"><Icon d={ICON.close} />Close Simulation</button>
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
