'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { COATS, type Coat, type CoatKind, type Stuff } from './engine/coat';
import { PAINTS, STUFF, starting } from './engine/paints';
import type { Aim, Lab as Engine, Reach } from './engine/view';

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const ORDER = Object.keys(STUFF) as Stuff[];
// what the colour cards show until something of that kind has been clicked
const SHOWN: Record<Stuff, string> = { wood: 'timber', metal: 'steel', masonry: 'brickwork', tile: 'terracotta', cloth: 'cloth_linen', plastic: 'moulded', glass: '' };
const REACH: { id: Reach; label: string; hint: string }[] = [
  { id: 'piece', label: 'This piece', hint: 'Only the piece you click' },
  { id: 'side', label: 'Whole side', hint: 'Every piece like it in the same plane: a whole wall, a whole slope of the roof, the whole porch floor' },
  { id: 'all', label: 'All like it', hint: 'Everything in the building made of the same thing' },
];

// A colour card: a picture of the finish on the real surface, made by the lab itself. Until it is ready it is the plain colour.
function Card({ engine, map, stuff, coat, label, on, big, pick }: { engine: Engine | null; map: string; stuff: Stuff; coat: Coat; label: string; on: boolean; big?: boolean; pick(): void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!engine || !map) { setUrl(''); return; }
    let live = true; const t = setTimeout(() => { void engine.swatch(map, stuff, coat).then((u) => { if (live) setUrl(u); }); }, 140);
    return () => { live = false; clearTimeout(t); };
  }, [engine, map, stuff, coat.k, coat.c, coat.g, coat.w]);        // eslint-disable-line react-hooks/exhaustive-deps
  const glass = stuff === 'glass' ? { background: `linear-gradient(135deg, rgb(255 255 255 / ${0.75 * coat.g}) 0 12%, transparent 34%), ${hex(coat.c)}`, opacity: 0.45 + 0.55 * coat.w } : { background: hex(coat.c) };
  return (
    <button type="button" className={big ? 'lab-finish' : 'lab-shade'} aria-pressed={on} aria-label={label} title={label} onClick={pick}>
      <i style={(url ? { backgroundImage: `url(${url})` } : glass) as CSSProperties} />{big && <span>{label}</span>}
    </button>
  );
}

export default function PaintPanel({ engine, aim, close }: { engine: Engine | null; aim: Aim | null; close(): void }) {
  const [stuff, setStuff] = useState<Stuff>('masonry');
  const [coats, setCoats] = useState<Record<Stuff, Coat>>(() => Object.fromEntries(ORDER.map((s) => [s, starting(COATS[s][0])])) as Record<Stuff, Coat>);
  const [strip, setStrip] = useState(false);
  const [reach, setReach] = useState<Reach>('side');
  const [maps, setMaps] = useState(SHOWN);
  const [cards, setCards] = useState({ g: PAINTS.masonry.g, w: PAINTS.masonry.w });      // the cards follow the sliders once these are let go
  const coat = coats[stuff], P = PAINTS[coat.k], shade = P.shades.find(([, c]) => c === coat.c), changed = useRef(false);

  // the brush follows the choices, and so does whatever was painted last
  useEffect(() => { engine?.brush({ coats: strip ? Object.fromEntries(ORDER.map((s) => [s, null])) : coats, reach }, changed.current ? stuff : undefined); changed.current = false; }, [engine, coats, strip, reach, stuff]);
  useEffect(() => () => engine?.brush(null), [engine]);
  useEffect(() => { const t = setTimeout(() => setCards({ g: coat.g, w: coat.w }), 260); return () => clearTimeout(t); }, [coat.g, coat.w]);
  // a click in the scene brings up the finishes for what was clicked
  const hit = aim?.painted; useEffect(() => { if (!hit || !aim) return; setStuff(aim.stuff); if (aim.map) setMaps((m) => (m[aim.stuff] === aim.map ? m : { ...m, [aim.stuff]: aim.map })); }, [hit]);      // eslint-disable-line react-hooks/exhaustive-deps

  const set = (c: Partial<Coat>) => { changed.current = true; setStrip(false); setCoats((all) => ({ ...all, [stuff]: { ...all[stuff], ...c } })); };
  const kind = (k: CoatKind) => { if (k !== coat.k) { const s = starting(k), near = PAINTS[k].shades.find(([n]) => n === shade?.[0]); set(near ? { ...s, c: near[1] } : s); } };
  const map = maps[stuff], will = aim && coats[aim.stuff], name = will ? PAINTS[will.k].shades.find(([, c]) => c === will.c)?.[0] ?? 'your colour' : '';
  const slider = (label: string, ends: [string, string], v: number, put: (v: number) => void) => (
    <label className="lab-coat"><span>{ends[0]}</span><input type="range" min={0} max={1} step={0.01} value={v} aria-label={label} onChange={(e) => put(+e.target.value)} /><span>{ends[1]}</span></label>
  );
  return (
    <section className="lab-sim lab-paint lab-panel" aria-label="Paint and finishes">
      <header><h2>Paint</h2><button type="button" className="lab-tool" onClick={close}>Done</button></header>
      <p className="lab-paint-aim" role="status">{aim ? <><b>{aim.part}</b>, {aim.surface.toLowerCase()}. {strip ? 'Click to strip it.' : `Click for ${PAINTS[will!.k].name.toLowerCase()}, ${name.toLowerCase()}.`}</> : 'Point at anything in the scene and click to paint it. Drag to look round.'}</p>
      <div className="lab-stuff" role="group" aria-label="What you are painting">
        {ORDER.map((s) => <button key={s} type="button" aria-pressed={stuff === s} onClick={() => setStuff(s)}>{STUFF[s]}</button>)}
      </div>
      {COATS[stuff].length > 1 && (
        <div className="lab-finishes" role="group" aria-label="Finish">
          {COATS[stuff].map((k) => { const s = k === coat.k ? { ...coat, g: cards.g, w: cards.w } : starting(k); return <Card key={k} big engine={engine} map={map} stuff={stuff} coat={s} label={PAINTS[k].name} on={!strip && coat.k === k} pick={() => { setStrip(false); kind(k); }} />; })}
        </div>
      )}
      <p className="lab-sim-note">{P.note}</p>
      <div className="lab-shades" role="group" aria-label="Colour">
        {P.shades.map(([n, c]) => <Card key={n} engine={engine} map={map} stuff={stuff} coat={{ k: coat.k, c, ...cards }} label={n} on={!strip && c === coat.c} pick={() => set({ c })} />)}
        <label className="lab-shade lab-own" title="Your own colour" data-on={(!strip && !shade) || undefined}><i style={{ background: shade ? undefined : hex(coat.c) }} /><input type="color" value={hex(coat.c)} aria-label="Your own colour" onChange={(e) => set({ c: parseInt(e.target.value.slice(1), 16) })} /></label>
      </div>
      <p className="lab-paint-name">{strip ? 'Nothing: back to the bare material' : `${P.name}, ${(shade?.[0] ?? `your own colour ${hex(coat.c)}`).toLowerCase()}`}</p>
      {P.gloss && slider('Gloss', P.gloss, coat.g, (g) => set({ g }))}
      {P.wear && slider('Wear', P.wear, coat.w, (w) => set({ w }))}
      <div className="lab-tabs" role="group" aria-label="How much one click paints">
        {REACH.map((r) => <button key={r.id} type="button" aria-pressed={reach === r.id} title={r.hint} onClick={() => setReach(r.id)}>{r.label}</button>)}
      </div>
      <div className="lab-tool-row">
        <button type="button" className="lab-tool" aria-pressed={strip} title="Clicks take the finish off again, down to the bare material" onClick={() => setStrip((s) => !s)}><i />Strip finish</button>
        <button type="button" className="lab-tool" title="Take back the last stroke (Ctrl+Z)" onClick={() => engine?.unpaint()}>Undo</button>
      </div>
    </section>
  );
}
