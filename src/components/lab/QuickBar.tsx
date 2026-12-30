'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Sight, Snapshot, Lab as Engine } from './engine/view';

// The small tools over the scene: take a step back or do it again, look at it from another side, a photo, sound, and the list of keys. And, while a disaster runs, the one for time.
export const mac = () => typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform), ctrl = (k: string) => (mac() ? `⌘${k}` : `Ctrl+${k}`);
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const ICON = {
  undo: 'M8.500 5 4 9.500 8.500 14M4 9.500h10a5.500 5.500 0 0 1 0 11h-3', redo: 'M15.500 5 20 9.500 15.500 14M20 9.500H10a5.500 5.500 0 0 0 0 11h3', view: 'M3.500 8.500v-5h5M20.500 8.500v-5h-5M3.500 15.500v5h5M20.500 15.500v5h-5M12 7.600l4 2.200v4.400l-4 2.200-4-2.200V9.800zM8 9.800l4 2.200 4-2.200M12 12v4.400',
  home: 'M4 11.200 12 4.500l8 6.700M6.300 9.800V19h4.200v-5.200h3V19h4.200V9.800',
  photo: 'M4 7.500h3.200L9 5h6l1.800 2.500H20v11.500H4zM12 9.700a3.300 3.300 0 1 0 0 6.600 3.300 3.300 0 1 0 0-6.600', sound: 'M4 9.500v5h3.500l4.500 4V5.500l-4.500 4zM15.500 9a4.300 4.300 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11', mute: 'M4 9.500v5h3.500l4.500 4V5.500l-4.500 4zM16 9.500l5 5M21 9.500l-5 5', help: 'M9.200 9.200a2.900 2.900 0 1 1 4.200 2.600c-.9.500-1.400 1.100-1.400 2.200M12 17.200v.1',
  gear: 'M4 7h8.500M16.500 7H20M4 12h3.500M11.500 12H20M4 17h10.500M18.500 17H20M14.500 5v4M9.500 10v4M16.500 15v4',
  pause: 'M8.500 5.500v13M15.500 5.500v13', play: 'M8 5.500v13l10.500-6.500z', step: 'M7 5.500v13l8.500-6.500zM18 5.500v13', stop: 'M7 7h10v10H7z',
};
const SIGHTS: { id: Sight; label: string; key: string }[] = [
  { id: 'all', label: 'See everything', key: '0' }, { id: 'front', label: 'From the front', key: '1' }, { id: 'side', label: 'From the side', key: '2' }, { id: 'top', label: 'From above', key: '3' }, { id: 'corner', label: 'From the corner', key: '4' }, { id: 'part', label: 'Go to the selected part', key: '5' },
];

export default function QuickBar({ engine, snap, sound, photo, help, smart, setSmart, preload, setPreload, cache, setCache }: { smart: boolean; setSmart(on: boolean): void; engine: Engine | null; snap: Snapshot; sound: { on: boolean; loud: number; toggle(): void; set(v: number): void }; photo(): void; help(): void; preload: number; setPreload(s: number): void; cache: { on: boolean; gb: number; used: number | null }; setCache(on: boolean, gb: number): void }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), [sets, setSets] = useState(false), setBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!sets) return; const shut = (e: Event) => { if (!(e instanceof KeyboardEvent ? e.key === 'Escape' : !setBox.current?.contains(e.target as Node))) return; setSets(false); if (e instanceof KeyboardEvent && document.activeElement instanceof HTMLElement && setBox.current?.contains(document.activeElement)) document.activeElement.blur(); }; window.addEventListener('pointerdown', shut, true); window.addEventListener('keydown', shut); return () => { window.removeEventListener('pointerdown', shut, true); window.removeEventListener('keydown', shut); }; }, [sets]);
  useEffect(() => { if (!open) return; const shut = (e: Event) => { if (!(e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node))) return; setOpen(false); }; window.addEventListener('pointerdown', shut, true); window.addEventListener('keydown', shut); return () => { window.removeEventListener('pointerdown', shut, true); window.removeEventListener('keydown', shut); }; }, [open]);
  const { undo, redo } = snap.steps, b = (name: keyof typeof ICON, label: string, act: () => void, more: { off?: boolean; on?: boolean; pop?: boolean } = {}): ReactNode => <button type="button" title={label} aria-label={label} disabled={more.off} aria-pressed={more.on} aria-expanded={more.pop} onClick={act}><Icon d={ICON[name]} /></button>;
  return (
    <div className="lab-quick lab-panel" role="toolbar" aria-label="Scene tools">
      {b('undo', undo ? `Undo: ${undo} (${ctrl('Z')})` : 'Nothing to undo', () => engine?.undo(), { off: !undo })}
      {b('redo', redo ? `Redo: ${redo} (${ctrl('Y')})` : 'Nothing to redo', () => engine?.redo(), { off: !redo || !!snap.hazard?.running })}
      <i />
      <div ref={box} className="lab-sights">
        {b('view', 'Camera views', () => setOpen((o) => !o), { pop: open })}
        {open && <div className="lab-pop lab-panel" role="menu">{SIGHTS.map((s) => <button key={s.id} type="button" role="menuitem" disabled={s.id === 'part' && !snap.selected} onClick={() => { engine?.look(s.id); setOpen(false); }}>{s.label}<kbd>{s.key}</kbd></button>)}</div>}
      </div>
      {b('home', 'Reset the camera: back to the whole scene, wherever you have got to (0)', () => engine?.resetCamera())}
      {b('photo', 'Photo mode: everything stands still while you frame it, with depth of field and time of day. C takes a photo at once', photo)}
      <div className="lab-sound" data-on={sound.on || undefined}>
        {b(sound.on ? 'sound' : 'mute', sound.on ? 'Sound is on (M)' : 'Sound is off (M)', sound.toggle, { on: sound.on })}
        {sound.on && <input type="range" min={0} max={1} step={0.05} value={sound.loud} aria-label="How loud" onChange={(e) => sound.set(+e.target.value)} />}
      </div>
      {b('help', 'Keys and controls (?)', help)}
      <div ref={setBox} className="lab-sights">
        {b('gear', 'Settings', () => setSets((o) => !o), { pop: sets })}
        {sets && <div className="lab-pop lab-panel lab-settings" role="dialog" aria-label="Settings">
          <b>Settings</b>
          <label htmlFor="lab-preload">Disaster loading<small>Seconds of a disaster that are loaded before it starts{smart ? ', at most' : ''}</small></label>
          <div className="lab-settings-row"><input id="lab-preload" type="range" min={5} max={90} step={5} value={preload} onChange={(e) => setPreload(+e.target.value)} /><output>{preload} s</output></div>
          <label className="lab-settings-check lab-settings-sub"><input type="checkbox" checked={smart} onChange={(e) => setSmart(e.target.checked)} /><span>Start sooner when possible<small>If this computer works a disaster out faster than it plays, it starts once a safe head start is loaded.</small></span></label>
          <hr />
          <label className="lab-settings-check"><input type="checkbox" checked={cache.on} onChange={(e) => setCache(e.target.checked, cache.gb)} /><span>Cache<small>Keeps the physics helper, your building and the graphics ready between disasters, so loading is a little quicker. Off each time the lab is opened.</small></span></label>
          <p className="lab-settings-note"><strong>Same physics, same runs.</strong> The cache only gets things ready sooner. Every disaster is worked out by the same physics and breaks and plays in the same way, with the cache on or off.</p>
          <hr />
          <label htmlFor="lab-kept-gb">Saved disasters<small>How much room they may take on this computer{cache.used !== null ? `. Now: ${cache.used >= 1e9 ? `${(cache.used / 1e9).toFixed(1)} GB` : `${Math.round(cache.used / 1e6)} MB`}` : ''}</small></label>
          <div className="lab-settings-row"><input id="lab-kept-gb" type="range" min={0.5} max={10} step={0.5} value={cache.gb} onChange={(e) => setCache(cache.on, +e.target.value)} /><output>{cache.gb} GB</output></div>
        </div>}
      </div>
    </div>
  );
}

const SPEEDS: [number, string][] = [[1, '1×'], [0.5, '½×'], [0.25, '¼×'], [0.1, '0.1×']];
export function TimeBar({ engine, tempo, pause, running }: { engine: Engine | null; tempo: number; pause(): void; running: boolean }) {
  return (
    <div className="lab-time lab-panel" role="group" aria-label="Time">
      <button type="button" className="is-main" onClick={pause} aria-pressed={!tempo} title={tempo ? 'Hold everything still and look round (Space)' : 'Let it go on (Space)'}><Icon d={tempo ? ICON.pause : ICON.play} />{tempo ? 'Pause' : 'Go on'}<kbd>Space</kbd></button>
      {!tempo && <button type="button" onClick={() => engine?.tickOnce()} title="On by a sixtieth of a second (.)"><Icon d={ICON.step} />One step</button>}
      <span className="lab-tabs">{SPEEDS.map(([x, l]) => <button key={x} type="button" aria-pressed={tempo === x} title={x === 1 ? 'As fast as it really happens' : `Slow motion, ${l} (, and . go slower and faster)`} onClick={() => engine?.setTempo(x)}>{l}</button>)}</span>
      {running && <button type="button" onClick={() => engine?.stopSimulation()} title="End the disaster here and leave everything as it is"><Icon d={ICON.stop} />Stop</button>}
    </div>
  );
}
