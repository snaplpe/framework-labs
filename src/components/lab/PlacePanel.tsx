'use client';

import type { Lab as Engine, Whereabouts } from './engine/view';
import { PLACES } from './places/index';

// The Location tab: a card for every place, and under the one the lab stands in now what can be changed there.
const clock = (h: number) => { const m = Math.round((((h % 24) + 24) % 24) * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const part = (h: number) => (h < 4.5 ? 'Night' : h < 7 ? 'Dawn' : h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 17.5 ? 'Afternoon' : h < 20.5 ? 'Evening' : 'Night');

export default function PlacePanel({ engine, where }: { engine: Engine | null; where: Whereabouts }) {
  const go = (id: string | null) => { if (engine && !where.busy) void engine.go(id); };
  const card = (id: string | null, name: string, line: string, picture: string | null) => {
    const on = where.id === id, busy = where.busy === (id ?? 'lab');
    return (
      <div key={id ?? 'lab'} className="lab-place" data-on={on || undefined}>
        <button type="button" aria-pressed={on} disabled={!engine || !!where.busy} onClick={() => go(id)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {picture ? <img src={picture} alt="" loading="lazy" draggable={false} /> : <span className="lab-place-slab" aria-hidden />}
          <span className="lab-place-name"><b>{name}</b><small>{busy ? 'Opening…' : line}</small></span>
        </button>
        {on && id && (
          <div className="lab-place-set">
            <label>
              <span>Time of day<em>{clock(where.hour)} · {part(where.hour)}</em></span>
              <input type="range" min={0} max={24} step={0.1} value={where.hour} onChange={(e) => engine?.setHour(+e.target.value)} />
            </label>
            {where.knobs.map((k) => (
              <label key={k.id}>
                <span>{k.label}<em>{k.show ? k.show(k.value) : k.value}</em></span>
                <input type="range" min={k.min} max={k.max} step={k.step} value={k.value} onChange={(e) => engine?.turnKnob(k.id, +e.target.value)} />
              </label>
            ))}
            <button type="button" className="lab-place-hand" aria-pressed={!!where.touch} onClick={() => engine?.touchGround(!where.touch)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M8 12.5V5.6a1.6 1.6 0 0 1 3.2 0V11m0-1.200V4.300a1.600 1.600 0 0 1 3.200 0V11m0-4.700a1.600 1.600 0 0 1 3.200 0v7.200a6.500 6.500 0 0 1-6.500 6.500c-2.700 0-4-1.100-5.300-3.200L3.700 13.600a1.500 1.500 0 0 1 2.500-1.700L8 14" /></svg>
              <span><b>{where.touch ? 'Your hand is on the ground' : 'Touch the ground'}</b><small>{where.touch ? 'Drag to draw, brush or splash. Right drag looks round.' : 'Or hold Shift and drag'}</small></span>
            </button>
            {where.acts.length > 0 && <div className="lab-place-acts">{where.acts.map((a) => <button key={a.id} type="button" onClick={() => engine?.actHere(a.id)}>{a.label}</button>)}</div>}
            <ul>{PLACES.find((p) => p.id === id)?.tries.map((t) => <li key={t}>{t}</li>)}</ul>
          </div>
        )}
      </div>
    );
  };
  return (
    <>
      <div className="lab-pal-list lab-places">
        {card(null, 'The lab', 'The work slab, with nothing round it', null)}
        {PLACES.map((p) => card(p.id, p.name, p.line, `/places/${p.id}/card.webp`))}
      </div>
      <p className="lab-pal-foot">Everything you have built comes along, and every simulation works everywhere. The physics is the same in all of them.</p>
    </>
  );
}
