'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// Updates for the Windows app (desktop/). The app answers a few requests of its own on /__app/ (and only to this page: it
// checks the header below); on the website there is no such thing, so nothing here shows.
const inApp = () => typeof navigator !== 'undefined' && navigator.userAgent.includes('FrameworkLabsDesktop');
const H = { 'X-FL-App': '1' };
type Info = { current: string; available: boolean; version?: string; error?: string };
type Prog = { state: string; done: number; total: number; message?: string };

export default function AppUpdate() {
  const [info, setInfo] = useState<Info | null>(null), [asked, setAsked] = useState(false), [prog, setProg] = useState<Prog | null>(null), [note, setNote] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const check = useCallback(async (manual: boolean) => {
    try {
      const j = (await (await fetch('/__app/update', { headers: H, cache: 'no-store' })).json()) as Info;
      setInfo(j);
      if (j.available) setAsked(true);
      else if (manual) setNote(j.error ? 'Could not look for updates just now. Try again in a moment.' : `You have the newest version (${j.current}).`);
    } catch { if (manual) setNote('Could not look for updates just now.'); }
  }, []);

  useEffect(() => {
    if (!inApp()) return;
    const first = window.setTimeout(() => check(false), 6000), on = () => check(true);
    window.addEventListener('fl-check-update', on);
    return () => { window.clearTimeout(first); window.removeEventListener('fl-check-update', on); if (timer.current) window.clearInterval(timer.current); };
  }, [check]);
  useEffect(() => { if (!note) return; const t = window.setTimeout(() => setNote(null), 5000); return () => window.clearTimeout(t); }, [note]);

  const install = async () => {
    setProg({ state: 'downloading', done: 0, total: 0 });
    try { await fetch('/__app/install', { method: 'POST', headers: H }); } catch { setProg({ state: 'error', done: 0, total: 0, message: 'The update could not start.' }); return; }
    timer.current = window.setInterval(async () => {
      try { const p = (await (await fetch('/__app/progress', { headers: H, cache: 'no-store' })).json()) as Prog; setProg(p); if (p.state === 'error' && timer.current) window.clearInterval(timer.current); } catch { /* the app is restarting */ }
    }, 600);
  };

  if (!inApp()) return null;
  const pct = prog && prog.total ? Math.min(100, Math.round(prog.done / prog.total * 100)) : 0;
  return (
    <>
      {note && <div className="lab-toast lab-panel tone-ok lab-upd-note" role="status">{note}</div>}
      {prog && prog.state !== 'error' && (
        <div className="lab-fixbar lab-panel lab-upd" role="status">
          <p><b>{prog.state === 'installing' ? 'Installing the update…' : `Downloading the update${pct ? ` · ${pct}%` : '…'}`}</b><br />The app restarts by itself when it is done. Your projects stay as they are.</p>
          <span className="lab-upd-bar"><i style={{ width: `${prog.state === 'installing' ? 100 : pct}%` }} /></span>
        </div>
      )}
      {prog?.state === 'error' && (
        <div className="lab-fixbar lab-panel lab-upd" role="alert">
          <p><b>The update did not go through.</b><br />{prog.message || 'Try again in a moment.'}</p>
          <button type="button" className="lab-sim-go" onClick={install}>Try again</button>
          <button type="button" className="lab-x" onClick={() => setProg(null)} aria-label="Close">×</button>
        </div>
      )}
      {!prog && asked && info?.available && (
        <div className="lab-fixbar lab-panel lab-upd" role="status">
          <p><b>A new version is ready</b> ({info.version}). You have {info.current}.</p>
          <button type="button" className="lab-sim-go" onClick={install}>Update now</button>
          <button type="button" className="lab-x" onClick={() => setAsked(false)} aria-label="Later">×</button>
        </div>
      )}
    </>
  );
}
