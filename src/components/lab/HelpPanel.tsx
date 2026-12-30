'use client';

import { useEffect, useRef } from 'react';
import { ctrl } from './QuickBar';

// Everything there is to press, and who recorded the sounds.
type Row = [keys: string[], what: string];
const list = (): { name: string; rows: Row[] }[] => [
  { name: 'Build', rows: [
    [['Drag'], 'Take a part out of the panel, or move one with all it is fixed to'], [['Alt', 'drag'], 'Take away a copy and leave the part where it is'], [['Wheel'], 'While you carry a part: turn it'], [['Q', 'E', 'R'], 'Turn left, turn right, quarter turn'], [['F', 'T'], 'Flip on edge, stand up'], [['Shift', '←', '↑', '↓', '→'], `Move the selected part 5 cm (with ${ctrl('').replace('+', '')} as well: 50 cm)`],
    [['L', 'U'], 'Attach it, or undo its fixings'], [[ctrl('D')], 'Copy the part'], [[ctrl('Shift+D')], 'Copy the whole structure'], [['Del'], 'Remove it'], [['Esc'], 'Put back what you are carrying'] ] },
  { name: 'Steps and projects', rows: [[[ctrl('Z')], 'Undo, disasters included'], [[ctrl('Y')], `Do it again (so does ${ctrl('Shift+Z')})`], [[ctrl('S')], 'Save the project'], [['Z'], 'Freeze, so that nothing falls while you build'], [['P'], 'Paint and finishes']] },
  { name: 'Look round', rows: [[['Drag'], 'On empty space: turn the view'], [['Right drag'], 'Shift the view'], [['Wheel'], 'Closer to what the pointer is on, or further away (with Shift: three times as far)'], [['Double click'], 'Go up to a part, or see everything'], [['0', '–', '5'], 'Everything, front, side, above, corner, selected part. The house button resets the camera'], [['W', 'A', 'S', 'D'], 'Go along (so do the arrows)'], [['V'], 'Walk around on foot'], [['H'], 'Hide the panels'], [['C'], 'Take a photo'], [['M'], 'Sound on or off']] },
  { name: 'Disasters', rows: [[['Space'], 'Pause and play'], [['←', '→'], 'Back and forward 5 seconds'], [[', <', '. >'], 'Slower and faster, from a tenth of the speed to four times'], [['Home', 'End'], 'On the line of time: its start, and the last of what is loaded'], [['Compare'], 'In the player, the two-panes button: a saved disaster is shown beside the same disaster over what stands here now, in step, with what broke on each side'], [['Camera'], 'In the player: let the camera orbit, follow what falls or cut between angles you keep, and film a video of it'], [['C'], 'A photo at once. The camera button at the top opens photo mode: everything stands still, with depth of field and, at a place, the time of day'], [['Click'], 'On a part while a disaster plays: watch it. Its forces, movement, measurements and the pieces it breaks into show on the left, and its strength in use is drawn under the line of time']] },
  { name: 'Out in the open', rows: [[['Shift', 'drag'], 'Draw in the sand, the snow, the grass or the water']] },
];
// The same for a phone or a tablet, where there is nothing to press but the screen.
const fingers = (): { name: string; rows: Row[] }[] => [
  { name: 'Build', rows: [[['Drag'], 'Take a part out of the list, or move one with all it is fixed to'], [['Tap'], 'Select a part. The bar under it turns it, fixes it, copies it or takes it away.']] },
  { name: 'Look round', rows: [[['One finger'], 'On empty space: turn the view'], [['Two fingers'], 'Shift the view, closer or further away'], [['Double tap'], 'Go up to a part, or see everything']] },
  { name: 'Steps and projects', rows: [[['Arrows'], 'At the top left: take back what you did, disasters included, and do it again'], [['Projects'], 'Keep a scene under a name, and open it again']] },
  { name: 'Disasters', rows: [[['Pause'], 'Hold everything still and look round.'], [['Line of time'], 'Drag it to any moment. The orange marks show when things broke.'], [['Speed'], 'From a tenth of the speed to four times as fast.']] },
  { name: 'Out in the open', rows: [[['Location'], 'Pick a place, then press “Touch the ground” to draw in the sand, the snow, the grass or the water']] },
];
const SOUNDS: [string, string, string, string][] = [
  ['Rain', 'alex36917', 'https://freesound.org/people/alex36917/sounds/524605/', 'CC BY'], ['Thunder', 'digifishmusic', 'https://freesound.org/people/digifishmusic/sounds/41739/', 'CC BY'], ['Surf', 'Luftrum', 'https://freesound.org/people/Luftrum/sounds/48412/', 'CC BY'],
  ['Wind', 'felix.blume', 'https://freesound.org/people/felix.blume/sounds/217506/', 'CC0'], ['Stream', 'gluckose', 'https://freesound.org/people/gluckose/sounds/333987/', 'CC0'], ['Fire', 'ezwa', 'https://soundbible.com/1543-Fireplace.html', 'public domain'], ['Birds', 'kvgarlic', 'https://freesound.org/people/kvgarlic/sounds/156826/', 'CC0'], ['Crickets', 'Lisa Redfern', 'https://soundbible.com/2083-Crickets-Chirping-At-Night.html', 'public domain'], ['Engines', 'Falcet', 'https://freesound.org/people/Falcet/sounds/439365/', 'CC0'], ['Things breaking, footsteps', 'Kenney', 'https://kenney.nl/assets/impact-sounds', 'CC0'],
];

export default function HelpPanel({ close }: { close(): void }) {
  const box = useRef<HTMLDivElement>(null), touch = window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
  useEffect(() => { const was = document.activeElement as HTMLElement | null; box.current?.focus(); const key = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); e.stopImmediatePropagation(); close(); } else if (!e.ctrlKey && !e.metaKey) e.stopImmediatePropagation(); };      // (nothing is built or run behind the list)
    window.addEventListener('keydown', key, true); return () => { window.removeEventListener('keydown', key, true); was?.focus?.(); }; }, [close]);
  return (
    <div className="lab-help-back" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={box} className="lab-help lab-panel" role="dialog" aria-modal="true" aria-labelledby="lab-help-title" tabIndex={-1}>
        <header><h2 id="lab-help-title">{touch ? 'Controls' : 'Keys and controls'}</h2><button type="button" className="lab-x" aria-label="Close" onClick={close}>×</button></header>
        <div className="lab-help-cols">
          {(touch ? fingers() : list()).map((g) => <section key={g.name}><h3>{g.name}</h3><dl>{g.rows.map(([keys, what]) => <div key={what}><dt>{keys.map((k) => (k === '–' ? <span key={k}>to</span> : <kbd key={k}>{k}</kbd>))}</dt><dd>{what}</dd></div>)}</dl></section>)}
          {navigator.userAgent.includes('FrameworkLabsDesktop') && <section className="lab-help-credits"><h3>Windows app</h3><p>Updates come from the website when you press the button. <button type="button" className="lab-help-update" onClick={() => window.dispatchEvent(new Event('fl-check-update'))}>Check for updates</button></p></section>}
          {!navigator.userAgent.includes('FrameworkLabsDesktop') && <section className="lab-help-credits"><h3>Windows app</h3><p>Want the whole lab on your own computer, no browser and no internet needed? <a href="/download">Download Framework Labs for Windows</a>.</p></section>}
          <section className="lab-help-credits"><h3>Sounds</h3><p>All of them are recordings, not synthesised: {SOUNDS.map(([what, who, url, how], i) => <span key={what}>{i ? ', ' : ''}{what.toLowerCase()} by <a href={url} target="_blank" rel="noreferrer">{who}</a> ({how})</span>)}. They were cut and blended for the lab.</p></section>
        </div>
      </div>
    </div>
  );
}
