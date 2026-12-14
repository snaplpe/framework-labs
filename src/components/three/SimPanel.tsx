'use client';

import { useEffect, useRef, useState } from 'react';

const NAMES = ['Flood', 'High winds', 'Earthquake', 'Fire'];
const ICONS: Record<string, string> = {
  Flood: '〜',
  'High winds': '≋',
  Earthquake: '⌁',
  Fire: '◆',
};
const RESUME_AFTER = 6000; // ms of no interaction before the carousel auto-advances again

type Sim = {
  resize: () => void;
  dispose: () => void;
  setPhaseLock: (i: number | null) => void;
  tryExplodeAt: (clientX: number, clientY: number) => void;
};

/** Live hazard demo for the login brand panel: a small house tested against
 *  flood, wind, earthquake and fire. Auto-advances like a slideshow; clicking a
 *  dot or swiping jumps straight to that hazard, then autoplay resumes on its own. */
export default function SimPanel() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<Sim | null>(null);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchX = useRef<number | null>(null);
  const [phase, setPhase] = useState('');
  const [index, setIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Mirrors the CSS breakpoint that hides .login-brand on mobile (login.css,
    // `@media (max-width: 900px)`). The panel is display:none there, but without
    // this guard the WebGL sim would still spin up invisibly and burn battery/data.
    if (!window.matchMedia('(min-width: 901px)').matches) return;

    let obs: ResizeObserver | undefined;
    let dead = false;

    import('./houseSim')
      .then(({ HouseSim }) => {
        if (dead) return;
        const sim = new HouseSim(canvas, (p, i, prog) => {
          setPhase(p);
          setIndex(i);
          setProgress(prog);
        });
        simRef.current = sim;
        setReady(true);
        obs = new ResizeObserver(() => sim.resize());
        obs.observe(canvas);
      })
      .catch(() => {
        /* WebGL unavailable: panel just stays empty */
      });

    return () => {
      dead = true;
      obs?.disconnect();
      simRef.current?.dispose();
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    };
  }, []);

  const select = (i: number) => {
    const n = ((i % NAMES.length) + NAMES.length) % NAMES.length;
    simRef.current?.setPhaseLock(n);
    setIndex(n);
    setPhase(NAMES[n]);
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = setTimeout(() => simRef.current?.setPhaseLock(null), RESUME_AFTER);
  };

  return (
    <div className={`sim-panel ${ready ? 'is-ready' : ''}`}>
      <canvas
        ref={canvasRef}
        className="sim-canvas"
        aria-label="Live demo: a small house tested against flood, high winds, earthquake and fire. Use the dots below to pick one. Click the house for a surprise."
        onClick={(e) => simRef.current?.tryExplodeAt(e.clientX, e.clientY)}
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (Math.abs(dx) > 36) select(index + (dx < 0 ? 1 : -1));
        }}
      />
      <div className="sim-vignette" aria-hidden />
      {phase && (
        <>
          <div className="sim-hud">
            <span className="sim-icon" aria-hidden>
              {ICONS[phase]}
            </span>
            Stress-testing: {phase}
          </div>
          <div className="sim-progress" aria-hidden>
            <div className="sim-progress-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <div className="sim-dots" role="tablist" aria-label="Choose a hazard to preview">
            {NAMES.map((n, i) => (
              <button
                key={n}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={n}
                className={`sim-dot ${i === index ? 'is-active' : ''}`}
                onClick={() => select(i)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
