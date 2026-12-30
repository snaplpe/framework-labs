'use client';

// Photo mode: everything stands still, what is out of focus goes soft, and (out in the open) the hour can be chosen.
import type { Lab as Engine, Snapshot } from './engine/view';

const hourText = (h: number) => { const m = Math.round(h * 60) % 1440, hh = Math.floor(m / 60), mm = m % 60; return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`; };

export default function PhotoBar({ engine, shot, place, hour, take, done }: { engine: Engine | null; shot: Snapshot['shot']; place: boolean; hour: number; take(): void; done(): void }) {
  const blur = Math.round(shot.blur * 100);
  return (
    <div className="lab-photo lab-panel" role="group" aria-label="Photo mode">
      <label className="lab-photo-knob"><span>Depth of field<b>{blur ? blur : 'Off'}</b></span>
        <input type="range" min={0} max={100} step={1} value={blur} onChange={(e) => engine?.photoSet({ blur: +e.target.value / 100 })} aria-label="How soft what is out of focus is" /></label>
      {place && <label className="lab-photo-knob"><span>Time of day<b>{hourText(hour)}</b></span>
        <input type="range" min={0} max={24} step={0.1} value={hour} onChange={(e) => engine?.setHour(+e.target.value)} aria-label="Time of day" /></label>}
      <p className="lab-photo-note">{blur ? (shot.focused ? <>Sharp where you clicked. <button type="button" onClick={() => engine?.photoSet({ focus: null })}>Back to the middle</button></> : 'Click the picture to choose what stays sharp.') : place ? 'Turn the view to frame the photo.' : 'Turn the view to frame the photo. Time of day can be set at a place (Location tab).'}</p>
      <span className="lab-photo-go"><button type="button" className="is-main" onClick={take} title="Take the photo (C)">Take photo</button><button type="button" onClick={done} title="Leave photo mode (Esc)">Done</button></span>
    </div>
  );
}
