'use client';

import { useEffect, useState } from 'react';
import { PREBUILT, type PrebuiltKind } from './engine/prebuilt';
import { STYLES, type Style } from './engine/architect';
import type { Drawing, Lab as Engine } from './engine/view';

// The Prebuilt tab: buildings that are ready to put up, and the architect, who draws a new one every time.
const KINDS = Object.keys(STYLES) as Style[];
type Ask = { style: Style | null; seed?: number } | { ready: PrebuiltKind };

export default function BuildPanel({ engine, busy, last }: { engine: Engine | null; busy: boolean; last: Drawing | null }) {
  const [style, setStyle] = useState<Style | null>(null), [no, setNo] = useState(''), [full, setFull] = useState<Ask | null>(null), [drawing, setDrawing] = useState(false);
  useEffect(() => { engine?.fetchAhead(); }, [engine]);
  // The page says that it is at work before it is: what a building is drawn with has to be fetched, and putting up two hundred parts takes a moment.
  const soon = (f: () => Promise<void>) => { setDrawing(true); setFull(null); requestAnimationFrame(() => requestAnimationFrame(() => { f().catch((e) => console.error('3D Lab: that building did not go up.', e)).finally(() => setDrawing(false)); })); };
  const draw = (want: Style | null, how: { seed?: number; swap?: boolean; clear?: boolean } = {}) => soon(async () => {
    if (!engine) return; const d = await engine.generate(want, how); if (d.full) setFull({ style: d.style, seed: d.seed }); else setNo('');
  });
  const ready = (k: PrebuiltKind, clear = false) => soon(async () => { if (engine && !await engine.putUp(k, clear)) setFull({ ready: k }); });
  const clearAndBuild = () => { if (!full) return; if ('ready' in full) ready(full.ready, true); else draw(full.style, { seed: full.seed, clear: true }); };
  const off = !engine || busy || drawing, number = Number(no);
  return (
    <>
      <div className="lab-pal-list lab-build">
        <h3>Ready-made</h3>
        {(Object.keys(PREBUILT) as PrebuiltKind[]).map((k) => (
          <div key={k} className="lab-card lab-ready">
            <div className="lab-part lab-prebuilt" data-prebuilt={k} role="button" tabIndex={0} title={`${PREBUILT[k].label}. Drag it into the scene.`}
              onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); engine?.place(k, e); } }} onKeyDown={(e) => { if (e.key === 'Enter' && !off) ready(k); }}>
              <svg viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden><path d="M5 22 22 9l17 13M9 20v15h26V20M18 35v-9h8v9" /></svg>
              <span><b>{PREBUILT[k].label}</b><small>{PREBUILT[k].note}</small></span>
            </div>
            <button type="button" className="lab-ready-add" disabled={off} onClick={() => ready(k)}>Add</button>
          </div>
        ))}
        <h3>A new building every time</h3>
        <p>Pick a kind and the lab designs one that nobody has seen before, by the rules real ones are built to.</p>
        <div className="lab-kinds" role="radiogroup" aria-label="Kind of building">
          {[null, ...KINDS].map((k) => <button key={k ?? 'any'} type="button" role="radio" aria-checked={style === k} title={k ? STYLES[k].note : 'Whatever comes up'} onClick={() => setStyle(k)}>{k ? STYLES[k].label : 'Surprise me'}</button>)}
        </div>
        <button type="button" className="lab-generate" disabled={off} onClick={() => draw(style)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 11.500 12 5l8 6.500M6 10v9h12v-9M10 19v-5h4v5M18.500 2.500l.7 1.600 1.600.7-1.600.7-.7 1.600-.7-1.600-1.600-.7 1.600-.7z" /></svg>
          {drawing ? 'Building…' : 'Generate'}
        </button>
        {full && (
          <div className="lab-full" role="alert">
            <p>There is no room left on the slab for that one.</p>
            <button type="button" disabled={off} onClick={clearAndBuild}>Clear the slab and build it</button>
          </div>
        )}
        {last && (
          <div className="lab-drawn">
            <b>{last.name}</b>
            <p>{last.note}</p>
            <small>{last.parts} parts · {last.tonnes < 10 ? last.tonnes.toFixed(1) : Math.round(last.tonnes)} tonnes · {STYLES[last.style].label} no. {last.seed}</small>
            <div>
              <button type="button" disabled={off} onClick={() => draw(style, { swap: true })}>Swap for another</button>
              <button type="button" disabled={off} onClick={() => { engine?.takeAway(); setFull(null); }}>Take it away</button>
            </div>
          </div>
        )}
        <form className="lab-number" onSubmit={(e) => { e.preventDefault(); if (number > 0) draw(style ?? last?.style ?? 'cottage', { seed: Math.floor(number) }); }}>
          <label htmlFor="lab-no">Build a number again</label>
          <input id="lab-no" className="lab-search" inputMode="numeric" placeholder={last ? String(last.seed) : 'For example 1024'} value={no} onChange={(e) => setNo(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <button type="submit" disabled={off || !(number > 0)}>Build</button>
        </form>
      </div>
      <p className="lab-pal-foot">Every building is made of catalogue parts, fixed together the way Attach fixes them. Drag it, paint it, take parts off it, or run a disaster on it. The same kind and number always give the same building.</p>
    </>
  );
}
